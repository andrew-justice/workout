// health.js — Apple Health import.
//
// A home-screen web app can't read HealthKit, so an iOS Shortcut ("Health → Workout")
// gathers samples and copies plain text to the clipboard. The format is deliberately
// easy to build with one Shortcuts "Text" action — sections of one-value-per-line lists:
//
//   WTH1
//   #rhr.date      ← Health Samples › Start Date, one per line
//   #rhr.value     ← Health Samples › Value, one per line (units after the number are fine)
//   #hrv.date / #hrv.value / #weight.* / #bodyfat.* / #lean.* / #vo2.*
//   #steps.date / #steps.value     (Find Health Samples "Steps", grouped by Day)
//   #energy.date / #energy.value   ("Active Calories", grouped by Day)
//   #sleep.start / #sleep.end / #sleep.value  ("Sleep" samples, not grouped)
//   optional #weight.unit etc. (Health Sample › Unit) so kg/lb is never guessed
//   optional #resp.* (Respiratory Rate), #wtemp.* (Wrist Temperature), #hrr.* (Cardio Recovery)
//
// Also accepted, for shortcuts built with Repeat with Each:
//   #sleep   then lines of  start | end | value   (pipe lines straight after WTH1 count as sleep too)
//   #rhr     then lines of  date | value [| unit]  (any metric)
//
// Dates: ISO 8601 is best; "2026-11-28 06:51", "Nov 28, 2026 at 6:51 AM", "11/28/26, 6:51 AM"
// and "Today at 6:51 AM" work too. Sleep values: Core / Deep / REM / Awake / In Bed / Asleep,
// or HealthKit's codes 0–5. Shortcuts can't read VO₂ max, so Settings takes it by hand
// (saveHealthValue). Everything is aggregated to one row per local calendar day.

import { localDate, addDays, median, mean } from "./util.js";
import { health as healthDB, kv } from "./db.js";

const METRICS = ["rhr", "hrv", "vo2", "weight", "bodyfat", "lean", "steps", "energy", "resp", "wtemp", "hrr", "walkhr"];
export const METRIC_LABEL = { rhr: "resting HR", hrv: "HRV", vo2: "VO₂ max", weight: "weight", bodyfat: "body fat", lean: "lean mass",
  steps: "steps", energy: "active calories", resp: "respiratory rate", wtemp: "wrist temperature", hrr: "cardio recovery", walkhr: "walking HR", sleep: "sleep" };
/** What the shortcut should bring every time (the rest depend on a scale). */
export const CORE_METRICS = ["rhr", "hrv", "sleep", "steps", "energy"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SPACES = /[    ]/g; // iOS puts a narrow no-break space before AM/PM

/** "6:51 AM", "18:05", "6:51:30 p.m." anywhere in the string → [h, m, s]. */
function clock(rest) {
  const t = String(rest || "").match(/(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?\s*m\b\.?)?/i);
  if (!t) return null;
  let h = +t[1];
  if (t[4]) { const pm = /p/i.test(t[4]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
  return [h, +t[2], +(t[3] || 0)];
}
const localAt = (y, mo, d, rest) => { const c = clock(rest); return c ? new Date(y, mo, d, c[0], c[1], c[2]) : new Date(y, mo, d, 12); };

/** Parse a date written by Shortcuts. A date with no time lands at noon (so it can't slip a day). */
export function parseShortcutDate(raw, now = new Date()) {
  if (raw == null) return null;
  const s = String(raw).replace(SPACES, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  // ISO 8601 and friends: 2026-11-28 · 2026-11-28T06:51:00-05:00 · 2026-11-28 06:51 · 2025-03-07 07:03:49 -0700
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i);
  if (m) {
    const [, y, mo, d, h, mi, se, tz] = m;
    if (h == null) return new Date(+y, +mo - 1, +d, 12);
    if (!tz) return new Date(+y, +mo - 1, +d, +h, +mi, +(se || 0));
    let off = 0;
    if (!/^z$/i.test(tz)) { const dg = tz.slice(1).replace(":", ""); off = (tz[0] === "-" ? -1 : 1) * (+dg.slice(0, 2) * 60 + +(dg.slice(2, 4) || 0)); }
    return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +(se || 0)) - off * 60000);
  }
  // Month name first: "Nov 28, 2026 at 6:51 AM" · "Saturday, November 28, 2026, 6:51 AM"
  m = s.match(/^(?:[A-Za-z]+,\s*)?([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(.*)$/);
  if (m && MONTHS.includes(m[1].slice(0, 3).toLowerCase())) return localAt(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), +m[2], m[4]);
  // Day first: "28 Nov 2026 at 06:51"
  m = s.match(/^(?:[A-Za-z]+,\s*)?(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})(.*)$/);
  if (m && MONTHS.includes(m[2].slice(0, 3).toLowerCase())) return localAt(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), +m[1], m[4]);
  // US numeric: "11/28/26, 6:51 AM" · "11/28/2026 06:51"
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b(.*)$/);
  if (m) return localAt(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2], m[4]);
  // Relative: "Today at 6:51 AM" · "Yesterday at 11:02 PM"
  m = s.match(/^(today|yesterday)\b(.*)$/i);
  if (m) { const b = new Date(now); if (/^y/i.test(m[1])) b.setDate(b.getDate() - 1); return localAt(b.getFullYear(), b.getMonth(), b.getDate(), m[2]); }
  const d = new Date(s); return isNaN(d) ? null : d;
}

/** "10,234" → 10234 · "52 count/min" → 52 · "52,3" → 52.3 */
export function parseNumber(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(SPACES, " ").trim()
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")  // thousands separators
    .replace(/(\d),(\d)/g, "$1.$2");          // decimal comma
  const m = s.match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

/** HealthKit's HKCategoryValueSleepAnalysis codes, 0–5. */
const SLEEP_CODES = ["inbed", "asleep", "awake", "core", "deep", "rem"];
export function sleepStage(raw) {
  const v = String(raw ?? "").trim().toLowerCase();
  if (/^\d$/.test(v)) return SLEEP_CODES[+v] || null;
  return /deep/.test(v) ? "deep" : /rem/.test(v) ? "rem" : /core|light/.test(v) ? "core" : /awake/.test(v) ? "awake"
    : /in ?bed/.test(v) ? "inbed" : /asleep|sleep|unspecified/.test(v) ? "asleep" : null;
}

/** → { "rhr.date": [...], "rhr.value": [...], "sleep.lines": [...], ... } */
export function parseWTH(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  if (!lines.some((l) => l.trim().toUpperCase() === "WTH1")) throw new Error("This isn't a Health export (missing WTH1 header).");
  const lists = {};
  let cur = null;
  for (const raw of lines) {
    const line = raw.replace(SPACES, " ").trim();
    if (!line || line.toUpperCase() === "WTH1") continue;
    const h = line.match(/^#\s*([a-z0-9]+)(?:\.([a-z]+))?\s*$/i);
    if (h) { cur = `${h[1].toLowerCase()}.${(h[2] || "lines").toLowerCase()}`; lists[cur] ||= []; continue; }
    if (cur) lists[cur].push(line);
    else if (line.split("|").length === 3) (lists["sleep.lines"] ||= []).push(line);
  }
  return lists;
}

/** Minutes covered by a set of intervals, overlaps counted once. */
function unionMinutes(items) {
  const iv = items.map((x) => [x.a.getTime(), x.b.getTime()]).sort((p, q) => p[0] - q[0]);
  let total = 0, s = null, e = null;
  for (const [a, b] of iv) {
    if (s != null && a <= e) { if (b > e) e = b; continue; }
    if (s != null) total += e - s;
    s = a; e = b;
  }
  if (s != null) total += e - s;
  return total / 60000;
}

/** Turn parsed lists into daily rows. */
export function aggregate(lists) {
  const byDay = new Map();
  const row = (d) => { if (!byDay.has(d)) byDay.set(d, { date: d }); return byDay.get(d); };
  const notes = [];
  const split = (line) => line.split("|").map((x) => x.trim());

  const pairs = (key) => {
    const ds = lists[`${key}.date`] || [], vs = lists[`${key}.value`] || [], us = lists[`${key}.unit`] || [];
    if (ds.length !== vs.length && (ds.length || vs.length)) notes.push(`${key}: ${ds.length} dates vs ${vs.length} values; matched the first ${Math.min(ds.length, vs.length)}.`);
    const out = [];
    // An optional unit (the "#key.unit" list, or a third "|" field) disambiguates kg vs lb.
    const add = (d, v, u) => { const t = parseShortcutDate(d), n = parseNumber(v); if (t && n != null) out.push({ t, v: n, raw: u ? `${v} ${u}` : String(v) }); };
    for (let i = 0; i < Math.min(ds.length, vs.length); i++) add(ds[i], vs[i], us[i]);
    for (const line of lists[`${key}.lines`] || []) { const [d, v, u] = split(line); if (v != null) add(d, v, u); }
    return out;
  };

  const perDay = (key, how, transform = (v) => v) => {
    const groups = new Map();
    for (const { t, v, raw } of pairs(key)) {
      const d = localDate(t);
      const val = transform(v, raw);
      if (val == null || !isFinite(val)) continue;
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push({ t, val });
    }
    for (const [d, arr] of groups) {
      const vals = arr.map((a) => a.val);
      let out;
      if (how === "sum") out = vals.reduce((a, b) => a + b, 0);
      else if (how === "last") out = arr.sort((a, b) => a.t - b.t).at(-1).val;
      else if (how === "median") out = median(vals);
      else out = mean(vals);
      row(d)[key] = Math.round(out * 10) / 10;
    }
  };

  perDay("rhr", "mean");
  perDay("hrv", "mean");
  perDay("vo2", "last");
  perDay("resp", "mean");
  perDay("wtemp", "mean");
  perDay("hrr", "mean");
  perDay("walkhr", "mean");
  perDay("weight", "last", (v, raw) => (/kg/i.test(raw) ? v * 2.20462 : v));
  perDay("lean", "last", (v, raw) => (/kg/i.test(raw) ? v * 2.20462 : v));
  perDay("bodyfat", "last", (v, raw) => (v <= 1 && !/%/.test(raw) ? v * 100 : v));
  perDay("steps", "sum");
  perDay("energy", "sum");

  // Sleep: chain samples into sessions (gaps under 2 h), and credit each session to the day it ended,
  // so the 11 pm segments count for the next morning. Stage samples win over a generic "Asleep".
  const raw = [];
  const ss = lists["sleep.start"] || [], se = lists["sleep.end"] || [], sv = lists["sleep.value"] || [];
  if (ss.length !== sv.length || se.length !== sv.length) notes.push(`sleep: ${ss.length} starts, ${se.length} ends, ${sv.length} values.`);
  for (let i = 0; i < Math.min(ss.length, se.length, sv.length); i++) raw.push([ss[i], se[i], sv[i]]);
  for (const line of lists["sleep.lines"] || []) { const p = split(line); if (p.length >= 3) raw.push(p); }
  const samples = [], seen = new Set();
  for (const [s1, s2, val] of raw) {
    const a = parseShortcutDate(s1), b = parseShortcutDate(s2), stage = sleepStage(val);
    if (!a || !b || !stage || b <= a || (b - a) / 60000 > 16 * 60) continue;
    const k = `${+a}|${+b}|${stage}`;
    if (seen.has(k)) continue;
    seen.add(k);
    samples.push({ a, b, stage, minutes: (b - a) / 60000 });
  }
  if (raw.length && !samples.length) notes.push("sleep: no rows had two readable dates and a stage.");
  samples.sort((x, y) => x.a - y.a);
  const sessions = [];
  for (const smp of samples) {
    const cur = sessions.at(-1);
    if (cur && smp.a - cur.end <= 2 * 3600 * 1000) { cur.items.push(smp); if (smp.b > cur.end) cur.end = smp.b; }
    else sessions.push({ start: smp.a, end: smp.b, items: [smp] });
  }
  const nights = new Map(), mains = new Map();
  const asleepIn = (sess) => unionMinutes(sess.items.filter((x) => x.stage !== "awake" && x.stage !== "inbed"));
  for (const sess of sessions) {
    const night = localDate(sess.end);
    if (!nights.has(night)) nights.set(night, []);
    nights.get(night).push(...sess.items);
    // The night's main session (not a nap) gives bedtime and wake time.
    if (!mains.has(night) || asleepIn(sess) > asleepIn(mains.get(night))) mains.set(night, sess);
  }
  for (const [d, items] of nights) {
    const of = (st) => items.filter((x) => x.stage === st);
    const staged = items.filter((x) => x.stage === "deep" || x.stage === "rem" || x.stage === "core");
    // Overlaps (two apps writing the same night) count once; the stage split is scaled to match.
    const asleep = unionMinutes(staged.length ? staged : of("asleep"));
    if (asleep <= 0) continue;
    const sum = (st) => of(st).reduce((a, x) => a + x.minutes, 0);
    const deep = sum("deep"), rem = sum("rem"), core = sum("core");
    const k = deep + rem + core > asleep ? asleep / (deep + rem + core) : 1;
    Object.assign(row(d), {
      sleepMin: Math.round(asleep), deepMin: Math.round(deep * k), remMin: Math.round(rem * k), coreMin: Math.round(core * k),
      awakeMin: Math.round(unionMinutes(of("awake"))),
      bedAt: +mains.get(d).start, wakeAt: +mains.get(d).end,
    });
  }
  return { days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)), notes };
}

/** Import text (clipboard or file). Merges into stored days metric-by-metric. */
export async function importHealthText(text) {
  const lists = parseWTH(text);
  const { days, notes } = aggregate(lists);
  if (!days.length) throw new Error(notes.length ? `No Health samples could be read (${notes[0]})` : "No Health samples found in that text.");
  const existing = new Map((await healthDB.all()).map((r) => [r.date, r]));
  const merged = days.map((d) => ({ ...(existing.get(d.date) || {}), ...d, importedAt: Date.now() }));
  await healthDB.bulkPut(merged);
  const meta = { at: Date.now(), days: days.length, from: days[0].date, to: days.at(-1).date,
    metrics: METRICS.filter((m) => days.some((d) => d[m] != null)).concat(days.some((d) => d.sleepMin) ? ["sleep"] : []), notes };
  await kv.set("healthMeta", meta);
  return meta;
}

/** One number typed in by hand (VO₂ max — Shortcuts can't read it). `null` clears it. */
export async function saveHealthValue(date, key, value) {
  const row = (await healthDB.get(date)) || { date };
  if (value == null) delete row[key]; else row[key] = value;
  if (Object.keys(row).some((k) => k !== "date" && k !== "importedAt" && row[k] != null)) await healthDB.put(row);
  else await healthDB.del(date);
}

export async function healthDays() {
  return (await healthDB.all()).sort((a, b) => a.date.localeCompare(b.date));
}

/** Latest non-null value of a metric on or before `date` (within `maxAge` days). */
export function latest(days, key, date = localDate(), maxAge = 3650) {
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.date > date) continue;
    if (d[key] != null) return addDays(d.date, maxAge) >= date ? d : null;
  }
  return null;
}

/** Text a person can paste to try the import without the Shortcut (used by tests and the demo button). */
export function sampleText() {
  const out = ["WTH1"];
  const base = new Date(); base.setHours(6, 30, 0, 0);
  const iso = (d) => d.toISOString();
  const dates = [], rhr = [], hrv = [], steps = [];
  for (let i = 20; i >= 0; i--) { const d = new Date(base); d.setDate(d.getDate() - i); dates.push(iso(d)); rhr.push(52 + (i % 4)); hrv.push(44 + (i % 6)); steps.push(6500 + i * 90); }
  out.push("#rhr.date", ...dates, "#rhr.value", ...rhr.map((v) => `${v} count/min`));
  out.push("#hrv.date", ...dates, "#hrv.value", ...hrv.map((v) => `${v} ms`));
  out.push("#steps.date", ...dates, "#steps.value", ...steps.map(String));
  return out.join("\n");
}
