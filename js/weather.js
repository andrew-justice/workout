// weather.js — run-day weather from Open-Meteo (free, no key). The location you pick stays on this
// phone; only its coordinates, rounded to about a kilometer, go to Open-Meteo. Today uses this to flag
// ice, snow, storms, heavy rain or a dangerous wind chill during the hours you usually run, and offers
// the BikeErg or a drier day that week.
import { kv } from "./db.js";
import { addDays, weekday, weekStart, localDate, median, sum, round } from "./util.js";
import { isRun, completion } from "./analytics.js";
import { sessionsFor } from "./plans/run-plan.js";
import { moveTargets } from "./plans/adapt.js";

const FORECAST = "https://api.open-meteo.com/v1/forecast";
const GEOCODE = "https://geocoding-api.open-meteo.com/v1/search";
const MAX_AGE = 60 * 60 * 1000; // refresh hourly

// ── location ───────────────────────────────────────────────────────
export const getLocation = async () => (await kv.get("weatherLoc")) || null;
export async function setLocation(loc) {
  if (loc) await kv.set("weatherLoc", { name: String(loc.name || "Your location"), lat: round(+loc.lat, 2), lon: round(+loc.lon, 2) });
  else { await kv.del("weatherLoc"); await kv.del("weather"); }
}

/** Places matching a town name or ZIP code, for the Settings search. */
export async function searchPlaces(q) {
  const u = new URL(GEOCODE);
  u.search = new URLSearchParams({ name: q, count: "6", language: "en", format: "json" });
  const res = await fetch(u);
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const j = await res.json();
  return (j.results || []).map((r) => ({
    name: [r.name, r.admin1, r.country_code === "US" ? null : r.country].filter(Boolean).join(", "),
    lat: r.latitude, lon: r.longitude,
  }));
}

// ── forecast ───────────────────────────────────────────────────────
/** The forecast on file for the current location (any age), or null. */
export async function cachedForecast() {
  const [loc, fc] = await Promise.all([getLocation(), kv.get("weather")]);
  return loc && fc && fc.lat === loc.lat && fc.lon === loc.lon ? fc : null;
}

/** A forecast no more than an hour old: fetched when needed, else the one on file (null if none). */
export async function refreshForecast({ force = false } = {}) {
  const loc = await getLocation();
  if (!loc) return null;
  const have = await cachedForecast();
  if (have && !force && Date.now() - have.at < MAX_AGE) return have;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return have;
  const u = new URL(FORECAST);
  u.search = new URLSearchParams({
    latitude: String(loc.lat), longitude: String(loc.lon),
    hourly: "temperature_2m,apparent_temperature,precipitation_probability,precipitation,snowfall,weather_code",
    temperature_unit: "fahrenheit", precipitation_unit: "inch", timezone: "auto", past_days: "1", forecast_days: "5",
  });
  try {
    const res = await fetch(u, { cache: "no-store" });
    if (!res.ok) throw new Error(`Forecast failed (${res.status})`);
    const h = (await res.json()).hourly || {};
    const hours = (h.time || []).map((t, i) => ({
      t, temp: h.temperature_2m?.[i] ?? null, feels: h.apparent_temperature?.[i] ?? null, pop: h.precipitation_probability?.[i] ?? null,
      precip: h.precipitation?.[i] || 0, snow: h.snowfall?.[i] || 0, code: h.weather_code?.[i] ?? 0,
    })).filter((x) => x.temp != null);
    const fc = { at: Date.now(), lat: loc.lat, lon: loc.lon, place: loc.name, hours };
    await kv.set("weather", fc);
    return fc;
  } catch (e) {
    console.warn("[weather]", e);
    return have;
  }
}

// ── when you run ───────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
/** "2026-12-01T06:00" for a date plus minutes after its midnight (negative or past midnight is fine). */
export function stamp(iso, min) {
  const m = Math.round(min), into = ((m % 1440) + 1440) % 1440;
  return `${addDays(iso, Math.floor(m / 1440))}T${pad(Math.floor(into / 60))}:${pad(into % 60)}`;
}

/** When runs usually start (minutes after midnight), weekdays and weekends, from the last 8 weeks. */
export function usualStarts(acts, date = localDate()) {
  const since = addDays(date, -56);
  const starts = (weekend) => acts.filter((a) => isRun(a) && a.date >= since && a.date <= date && (weekday(a.date) >= 5) === weekend && a.start)
    .map((a) => +a.start.slice(11, 13) * 60 + +a.start.slice(14, 16));
  const wd = starts(false), we = starts(true);
  return { weekday: wd.length >= 3 ? median(wd) : 6 * 60, weekend: we.length >= 2 ? median(we) : 8 * 60 + 30 };
}

/** The hours a planned run is likely to fill: the usual start that day for the session's length.
 *  Today, once that time is past, the next two hours instead. */
export function runWindow(session, starts, now = new Date()) {
  const day = session.date;
  let a = Math.round((weekday(day) >= 5 ? starts.weekend : starts.weekday) / 5) * 5;
  let b = a + Math.ceil(Math.max(30, (session.mins || session.run || 40) + 10) / 5) * 5;
  if (day === localDate(now)) {
    const n = now.getHours() * 60 + now.getMinutes();
    if (n > b) { a = n; b = n + 120; } else if (n > a) a = n;
  }
  // Precipitation is the total for the hour before each stamp, so the window runs to the stamp after the end.
  return { day, a, b, from: stamp(day, Math.floor(a / 60) * 60), to: stamp(day, Math.ceil(b / 60) * 60), before: stamp(day, Math.floor(a / 60) * 60 - 12 * 60) };
}

// ── what counts as bad ─────────────────────────────────────────────
// WMO weather codes: 56/57 freezing drizzle, 66/67 freezing rain, 73/75 snow, 86 heavy snow showers,
// 65 heavy rain, 82 violent showers, 95–99 thunderstorms.
const ICE = new Set([56, 57, 66, 67]), STORM = new Set([95, 96, 99]), HEAVY_SNOW = new Set([73, 75, 86]), HEAVY_RAIN = new Set([65, 82]);
const inch = (x) => String(x >= 0.95 ? round(x, 1) : round(x, 2));

/** The worst run-stopper in a window, or null when it's runnable. */
export function assess(hours, win) {
  const inWin = hours.filter((h) => h.t >= win.from && h.t <= win.to);
  if (!inWin.length) return null;
  const before = hours.filter((h) => h.t >= win.before && h.t < win.from);
  const has = (set, list = inWin) => list.some((h) => set.has(h.code));
  const lo = Math.min(...inWin.map((h) => h.temp)), feels = Math.min(...inWin.map((h) => h.feels ?? h.temp));
  const snow = sum([...before, ...inWin].map((h) => h.snow));
  const rainBefore = sum(before.map((h) => Math.max(0, h.precip - h.snow / 7)));    // snowfall ≈ 7× its water
  const wettest = Math.max(...inWin.map((h) => (h.pop == null || h.pop >= 50 ? h.precip : 0)));
  const flags = [];
  if (has(ICE) || has(ICE, before.slice(-6))) flags.push({ kind: "ice", sev: 5, label: "Freezing rain", why: "icy roads and sidewalks" });
  if (has(STORM)) flags.push({ kind: "storm", sev: 4, label: "Thunderstorms", why: "lightning" });
  if (snow >= 1 || has(HEAVY_SNOW)) flags.push({ kind: "snow", sev: 3, label: snow >= 1 ? `${inch(snow)} in of snow` : "Heavy snow", why: "snow-covered, slick footing" });
  if (lo <= 32 && rainBefore >= 0.05) flags.push({ kind: "refreeze", sev: 3, label: "Rain, then a freeze", why: "black ice likely" });
  if (wettest >= 0.2 || has(HEAVY_RAIN)) flags.push({ kind: "rain", sev: 2, label: "Heavy rain", why: wettest >= 0.2 ? `up to ${inch(wettest)} in an hour` : "downpours" });
  if (feels <= 0) flags.push({ kind: "cold", sev: 1, label: `Wind chill ${Math.round(feels)}°F`, why: "frostbite risk on bare skin" });
  if (!flags.length) return null;
  flags.sort((x, y) => y.sev - x.sev);
  return { ...flags[0], all: flags, lo: Math.round(lo), feels: Math.round(feels) };
}

/** A few words on a runnable window: "38–41°F, dry". */
export function brief(hours, win) {
  const inWin = hours.filter((h) => h.t >= win.from && h.t <= win.to);
  if (!inWin.length) return "";
  const lo = Math.round(Math.min(...inWin.map((h) => h.temp))), hi = Math.round(Math.max(...inWin.map((h) => h.temp)));
  const wet = Math.max(...inWin.map((h) => h.precip)), snowy = inWin.some((h) => h.snow > 0);
  return `${lo === hi ? lo : `${lo}–${hi}`}°F, ${snowy ? "flurries" : wet >= 0.1 ? "rain" : wet >= 0.02 ? "light rain" : "dry"}`;
}

/**
 * Weather fit for a fast run (2.5, the PR window): 30–68°F with a wind chill no lower than 25, dry (under
 * 0.02 in an hour, or under a 40% chance), and nothing a run-stopper. {ok, text} or null past the forecast.
 */
export function fairWeather(hours, win) {
  const inWin = hours.filter((h) => h.t >= win.from && h.t <= win.to);
  if (!inWin.length) return null;
  const lo = Math.min(...inWin.map((h) => h.temp)), hi = Math.max(...inWin.map((h) => h.temp)), feels = Math.min(...inWin.map((h) => h.feels ?? h.temp));
  const wet = inWin.some((h) => h.precip >= 0.02 && (h.pop == null || h.pop >= 40));
  const ok = !assess(hours, win) && lo >= 30 && hi <= 68 && feels >= 25 && !wet;
  return { ok, text: brief(hours, win), lo: Math.round(lo), hi: Math.round(hi) };
}

const clock = (min) => { const h = Math.floor(min / 60) % 24, m = Math.round(min % 60); return `${h % 12 || 12}${m ? `:${pad(m)}` : ""}`; };
const half = (min) => (Math.floor(min / 60) % 24 < 12 ? "AM" : "PM");
/** "5:30–7 AM" */
export const spanText = (a, b) => (half(a) === half(b) ? `${clock(a)}–${clock(b)} ${half(b)}` : `${clock(a)} ${half(a)}–${clock(b)} ${half(b)}`);

// ── planned runs at risk ───────────────────────────────────────────
/** A drier day that week (from tomorrow) to move a run to, or null. Easy runs only go to days without a run. */
function drierDay(data, fc, s, starts, date) {
  const end = addDays(weekStart(s.date), 6);
  const first = addDays(date, 1) > weekStart(s.date) ? addDays(date, 1) : weekStart(s.date);
  if (first > end) return null;
  const t = moveTargets(data, first, s);
  const last = fc.hours.at(-1)?.t || "";
  for (const day of [...t.best, ...t.ok]) {
    if (!s.key && sessionsFor(day).some((x) => x.kind === "run" || x.kind === "race")) continue;
    const win = runWindow({ ...s, date: day }, starts, new Date(0));
    if (win.to > last) continue;                       // past the forecast
    if (!assess(fc.hours, win)) return { day, brief: brief(fc.hours, win) };
  }
  return null;
}

/** Planned runs over the next few days (today first, not done or skipped, not kept) that bad weather threatens. */
export function weatherFlags(data, fc, { date = localDate(), days = 3, now = new Date(), keep = {} } = {}) {
  if (!fc?.hours?.length) return [];
  const starts = usualStarts(data.acts, date);
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(date, i);
    for (const s of sessionsFor(day)) {
      if (s.kind !== "run" || keep[s.id]) continue;
      if (completion(s, data.actsByDate.get(day) || [], data.setsByDate.get(day) || [], data.checks)) continue;
      const win = runWindow(s, starts, now);
      const bad = assess(fc.hours, win);
      if (bad) out.push({ session: s, day, win, bad, alt: drierDay(data, fc, s, starts, date) });
    }
  }
  return out;
}
