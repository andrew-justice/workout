// run.mjs — end-to-end checks in Chromium at phone size.
//   node tests/run.mjs [--shots]     (--shots also writes screenshots to tests/out/)
// Seeds a v1 database, mocks Strava, pastes a Health export, and walks every tab.
import { createRequire } from "node:module";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "./server.mjs";
import { stravaActivities, stravaDetail, stravaStreams, healthText, v1Seed } from "./fixtures.mjs";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/npm-tools/node_modules/playwright")); }

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const SHOTS = process.argv.includes("--shots");
const THEMES = ["paper", "carbon", "forest", "iron", "midnight", "amber", "crimson", "slate", "obsidian", "graphite", "moss", "aurora", "nightshift"];
let failures = 0, passes = 0;
const ok = (cond, msg) => { if (cond) { passes++; console.log(`  ✓ ${msg}`); } else { failures++; console.log(`  ✖ ${msg}`); } };

await mkdir(OUT, { recursive: true });

// ── 0. the service worker precaches every app file ─────────────────
console.log("\n0. Service worker");
{
  const { readdir } = await import("node:fs/promises");
  const ROOT = join(HERE, "..");
  const walk = async (dir) => (await Promise.all((await readdir(join(ROOT, dir), { withFileTypes: true })).map((d) =>
    d.isDirectory() ? walk(`${dir}/${d.name}`) : [`./${dir}/${d.name}`]))).flat();
  const sw = await readFile(join(ROOT, "sw.js"), "utf8");
  const listed = new Set([...sw.matchAll(/"(\.\/[^"]+)"/g)].map((m) => m[1]));
  const files = [...await walk("js"), ...await walk("css"), "./index.html", "./manifest.webmanifest"];
  const missing = files.filter((f) => !listed.has(f));
  ok(!missing.length, `sw.js SHELL lists every app file${missing.length ? ` (missing: ${missing.join(", ")})` : ""}`);
  const swVer = sw.match(/VERSION = "wt-v([\d.]+)"/)?.[1];
  const appVer = (await readFile(join(ROOT, "js/actions.js"), "utf8")).match(/APP_VERSION = "([\d.]+)"/)?.[1];
  ok(swVer && swVer === appVer, `sw.js VERSION matches APP_VERSION (${swVer} / ${appVer})`);
}
const { server, port } = await serve();
const BASE = `http://127.0.0.1:${port}/workout/`;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, timezoneId: "America/New_York",
  hasTouch: true, isMobile: true, acceptDownloads: true, serviceWorkers: "block" });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://127.0.0.1:${port}` });
await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));

// ── Strava mock ─────────────────────────────────────────────────────
const ACTS = stravaActivities(new Date());
const strip = ({ _detail, ...a }) => a;
const calls = [];
await context.route(/https:\/\/(www\.strava\.com|api-v3\.strava\.com)\/.*/, async (route) => {
  const url = new URL(route.request().url());
  calls.push(`${route.request().method()} ${url.pathname}`);
  const json = (o, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
  if (url.pathname.endsWith("/oauth/token")) {
    const body = new URLSearchParams(route.request().postData() || "");
    if (body.get("client_secret") !== "test-secret-not-real") return json({ message: "Bad Request" }, 400);
    return json({ token_type: "Bearer", access_token: `acc-${Date.now()}`, refresh_token: "ref-1", expires_at: Math.floor(Date.now() / 1000) + 21600,
      expires_in: 21600, athlete: body.get("grant_type") === "authorization_code" ? { id: 1, firstname: "Test", lastname: "Runner" } : undefined });
  }
  if (!/^Bearer acc-/.test(route.request().headers().authorization || "")) return json({ message: "Authorization Error" }, 401);
  if (url.pathname.endsWith("/athlete/activities")) {
    const after = +url.searchParams.get("after") || 0, page = +url.searchParams.get("page") || 1, per = +url.searchParams.get("per_page") || 30;
    const list = ACTS.filter((a) => Date.parse(a.start_date) / 1000 > after);
    return json(list.slice((page - 1) * per, page * per).map(strip));
  }
  let m = url.pathname.match(/\/activities\/(\d+)\/streams$/);
  if (m) { const a = ACTS.find((x) => String(x.id) === m[1]); return a ? json(stravaStreams(a)) : json({ message: "Not Found" }, 404); }
  m = url.pathname.match(/\/activities\/(\d+)$/);
  if (m) { const a = ACTS.find((x) => String(x.id) === m[1]); return a ? json(stravaDetail(a)) : json({ message: "Not Found" }, 404); }
  if (url.pathname.endsWith("/oauth/deauthorize")) return json({});
  return json({ message: "Not Found" }, 404);
});

// ── Open-Meteo mock: freezing rain today and the next two days, then dry ──
const nyDate = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
let wxCalls = 0;
await context.route(/https:\/\/(api|geocoding-api)\.open-meteo\.com\/.*/, async (route) => {
  const url = new URL(route.request().url());
  const json = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
  if (url.host.startsWith("geocoding")) return json({ results: [{ name: "Spokane", admin1: "Washington", country: "United States", country_code: "US", latitude: 47.65966, longitude: -117.42908 }] });
  wxCalls++;
  const H = { time: [], temperature_2m: [], apparent_temperature: [], precipitation_probability: [], precipitation: [], snowfall: [], weather_code: [] };
  for (let k = -1; k <= 4; k++) {
    const icy = k >= 0 && k <= 2;
    for (let h = 0; h < 24; h++) {
      H.time.push(`${nyDate(k)}T${String(h).padStart(2, "0")}:00`);
      H.temperature_2m.push(icy ? 30 : 41); H.apparent_temperature.push(icy ? 22 : 37); H.precipitation_probability.push(icy ? 90 : 5);
      H.precipitation.push(icy ? 0.06 : 0); H.snowfall.push(0); H.weather_code.push(icy ? 66 : 1);
    }
  }
  return json({ timezone: "America/New_York", hourly: H });
});

const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|favicon/.test(m.text())) errors.push(`console: ${m.text()}`); });
const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(450); };
const text = (sel = "#app") => page.locator(sel).innerText();
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true }); };
const noOverflow = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const idb = (fn, arg) => page.evaluate(fn, arg);

// ── 1. seed a v1 database, exactly as the old app built it ─────────
console.log("\n1. v1 → v2 migration");
await page.goto(`${BASE}icons/icon-192.png`);
const seed = v1Seed();
await idb(async (seed) => {
  await new Promise((resolve, reject) => {
    const req = indexedDB.open("workout-tracker", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      const s = db.createObjectStore("sets", { keyPath: "id", autoIncrement: true });
      s.createIndex("date", "date"); s.createIndex("synced", "synced");
      db.createObjectStore("kv");
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["sets", "kv"], "readwrite");
      for (const r of seed.sets) tx.objectStore("sets").add(r);
      for (const [k, v] of Object.entries(seed.kv)) tx.objectStore("kv").put(v, k);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}, seed);

// Land as if Strava just redirected back (OAuth code exchange happens at boot).
await page.goto(`${BASE}?state=wt-strava&code=test-code&scope=read,activity:read,activity:read_all#today`);
await page.waitForFunction(() => document.querySelector(".page-title"), null, { timeout: 8000 });
await page.waitForFunction(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const n = await new Promise((r) => { const q = db.transaction("activities").objectStore("activities").count(); q.onsuccess = () => r(q.result); });
  db.close(); return n > 30;
}, null, { timeout: 20000, polling: 500 });
await page.waitForTimeout(2500); // details + streams

const dbState = await idb(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const get = (store, key) => new Promise((r) => { const q = db.transaction(store).objectStore(store).get(key); q.onsuccess = () => r(q.result); });
  const all = (store) => new Promise((r) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); });
  const out = { version: db.version, stores: [...db.objectStoreNames], sets: await all("sets"), planEdits: await get("kv", "planEdits"), active: await get("kv", "activeSession"),
    strava: await get("kv", "strava"), acts: (await all("activities")).length, detailed: (await all("activities")).filter((a) => a.detailAt).length, streams: (await all("streams")).length, url: location.href };
  db.close(); return out;
});
ok(dbState.version === 3 && dbState.stores.includes("photos"), `database upgraded in place to v3 (stores: ${dbState.stores.join(", ")})`);
ok(dbState.sets.length === seed.sets.length, `all ${seed.sets.length} v1 sets kept`);
const eve = dbState.sets.filter((s) => s.loggedAt === new Date(2026, 10, 23, 20, 15).getTime() || s.dateRepairedFrom);
ok(eve.length >= 1 && eve.every((s) => s.date === "2026-11-23"), "unsynced evening sets re-dated from the UTC day (11/24) to the local day (11/23)");
ok(dbState.sets.find((s) => s.synced === 1 && !s.fromSnapshot)?.date === "2026-11-19", "already-exported sets keep their workbook date");
ok(dbState.planEdits["Runners Upper"] && dbState.planEdits["Upper Hypertrophy (Run Block)"] && dbState.planEdits["Old PPL"] === null, "existing plans kept, deleted plan stays deleted, new hypertrophy plan added");
ok(dbState.planEdits["Lower Body & Core"] && Object.keys(dbState.planEdits["Lower Body & Core"]).length === 4, "the lower body & core plan arrives too (4 days)");
ok((await page.locator(".setup-card").count()) === 0, "a phone with history skips the first-run program chooser");
ok(dbState.active?.id && dbState.active.exercises?.every((e) => "warm" in e), "v1 in-progress session normalized");
ok(dbState.strava?.refreshToken === "ref-1" && dbState.strava?.athlete?.firstname === "Test", "Strava OAuth code exchanged at boot");
ok(!/code=/.test(dbState.url), "OAuth code removed from the address bar");
ok(dbState.acts === ACTS.length, `Strava sync stored ${dbState.acts}/${ACTS.length} activities`);
ok(dbState.detailed >= 10 && dbState.streams >= 3, `run details (${dbState.detailed}) and streams (${dbState.streams}) fetched`);
ok(calls.some((c) => /oauth\/token/.test(c)), "token endpoint called");

// ── 2. Apple Health paste ───────────────────────────────────────────
console.log("\n2. Health import");
await go("#today");
await page.evaluate((t) => navigator.clipboard.writeText(t), healthText(new Date()));
await page.getByRole("button", { name: /Paste Health/ }).first().click();
await page.waitForTimeout(1200);
const today = await text();
ok(/Recover/i.test(today), "readiness flags a recovery day (resting HR 5+ over baseline for 3 days)");
ok(/Resting HR\s*\n?\s*6[6-8]/i.test(today) && /HRV/i.test(today) && /Sleep/i.test(today), "readiness tiles show resting HR, HRV and sleep");
const hcount = await idb(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const all = await new Promise((r) => { const q = db.transaction("health").objectStore("health").getAll(); q.onsuccess = () => r(q.result); });
  db.close(); return { n: all.length, w: all.find((d) => d.weight)?.weight, sleep: all.at(-1)?.sleepMin, vo2: all.filter((d) => d.vo2).at(-1)?.vo2 };
});
ok(hcount.n >= 45 && hcount.w > 170 && hcount.sleep > 300 && hcount.vo2 === 45.6, `Health days stored (${hcount.n}; weight ${hcount.w} lb, last sleep ${hcount.sleep} min, VO₂ ${hcount.vo2})`);
await shot("01-today");
ok(await noOverflow(), "Today fits the phone width");

// ── 2b. what real shortcuts produce: other date formats, pipe lines, codes ──
console.log("\n2b. Health formats");
const hf = await page.evaluate(async () => {
  const h = await import(new URL("js/health.js", location.href).href);
  const now = new Date(2026, 10, 28, 9, 0);
  const iso = (d) => (d ? d.toISOString() : null);
  const dates = {
    isoOffset: iso(h.parseShortcutDate("2026-11-28T06:51:00-05:00")),
    spaced: iso(h.parseShortcutDate("2026-11-28 06:51")),
    rfc: iso(h.parseShortcutDate("2025-03-07 07:03:49 -0700")),
    medium: iso(h.parseShortcutDate("Nov 28, 2026 at 6:51 AM")),
    long: iso(h.parseShortcutDate("Saturday, November 28, 2026 at 6:51 PM")),
    numeric: iso(h.parseShortcutDate("11/28/26, 6:51 AM")),
    today: iso(h.parseShortcutDate("Today at 6:51 AM", now)),
    yesterday: iso(h.parseShortcutDate("Yesterday at 11:02 PM", now)),
    dateOnly: iso(h.parseShortcutDate("2026-11-28")),
  };
  const nums = ["10,234", "52 count/min", "52,3", "1,234.5 kcal", "0.188"].map(h.parseNumber);
  const stages = ["Core", "Deep", "REM", "Awake", "In Bed", "Asleep", "Asleep (Unspecified)", "0", "1", "2", "3", "4", "5", "Nonsense"].map(h.sleepStage);
  // A Repeat-with-Each sleep export (pipe lines, default date format), and a metric as pipe lines.
  const night = ["Nov 27, 2026 at 11:00 PM | Nov 28, 2026 at 1:00 AM | Core", "Nov 28, 2026 at 1:00 AM | Nov 28, 2026 at 2:00 AM | Deep",
    "Nov 28, 2026 at 2:00 AM | Nov 28, 2026 at 2:10 AM | Awake", "Nov 28, 2026 at 2:10 AM | Nov 28, 2026 at 6:10 AM | REM"];
  const piped = h.aggregate(h.parseWTH(["WTH1", "#sleep", ...night, "#rhr", "2026-11-28T06:51:00-05:00 | 52 count/min", "2026-11-27T06:40:00-05:00 | 54 count/min"].join("\n")));
  const bare = h.aggregate(h.parseWTH(["WTH1", ...night].join("\n")));
  // The same night from two sources, one written as HealthKit codes: counted once.
  const codes = night.map((l) => l.replace("Core", "3").replace("Deep", "4").replace("Awake", "2").replace("REM", "5").replace(" at 11:00 PM", " at 11:05 PM"));
  const twice = h.aggregate(h.parseWTH(["WTH1", "#sleep", ...night, ...codes].join("\n")));
  const d28 = (r) => r.days.find((x) => x.date === "2026-11-28") || {};
  return { dates, nums, stages, piped: d28(piped), rhr: piped.days.map((x) => x.rhr).filter(Boolean), bare: d28(bare), twice: d28(twice) };
});
const D = hf.dates;
ok(D.isoOffset === "2026-11-28T11:51:00.000Z" && D.spaced === "2026-11-28T11:51:00.000Z" && D.rfc === "2025-03-07T14:03:49.000Z",
  `ISO-style dates, with and without offsets (${D.isoOffset}, ${D.spaced}, ${D.rfc})`);
ok(D.medium === "2026-11-28T11:51:00.000Z" && D.long === "2026-11-28T23:51:00.000Z" && D.numeric === "2026-11-28T11:51:00.000Z",
  `Shortcuts' default date formats, incl. the narrow space before AM (${D.medium}, ${D.long}, ${D.numeric})`);
ok(D.today === "2026-11-28T11:51:00.000Z" && D.yesterday === "2026-11-28T04:02:00.000Z" && D.dateOnly === "2026-11-28T17:00:00.000Z",
  `"Today/Yesterday at …" and date-only values (${D.today}, ${D.yesterday}, ${D.dateOnly})`);
ok(JSON.stringify(hf.nums) === JSON.stringify([10234, 52, 52.3, 1234.5, 0.188]), `numbers with separators and units (${hf.nums.join(", ")})`);
ok(hf.stages.join() === "core,deep,rem,awake,inbed,asleep,asleep,inbed,asleep,awake,core,deep,rem,", `sleep stage names and HealthKit codes 0–5 (${hf.stages.join(" ")})`);
ok(hf.piped.sleepMin === 420 && hf.piped.deepMin === 60 && hf.piped.remMin === 240 && hf.piped.awakeMin === 10 && hf.bare.sleepMin === 420,
  `"start | end | value" sleep lines, with or without a #sleep header (${hf.piped.sleepMin} / ${hf.bare.sleepMin} min)`);
ok(hf.rhr.join() === "54,52", `"date | value" metric lines (${hf.rhr.join(", ")})`);
ok(hf.twice.sleepMin === 420 && hf.twice.deepMin + hf.twice.remMin + hf.twice.coreMin <= 421, `a night written by two sources counts once (${hf.twice.sleepMin} min)`);

// VO₂ max: Shortcuts can't read it, so Settings takes it by hand.
await go("#settings");
const healthCard = (await page.locator("#health").textContent()) || "";
ok(/Allow Sharing Large Amounts of Data/.test(healthCard) && /Active Calories/.test(healthCard) && /not “Sleep Analysis”/.test(healthCard) && !/VO2 Max ›/.test(healthCard),
  "shortcut guide uses Shortcuts' type names (Sleep, Active Calories) and the large-data setting");
ok(!/Not in the last paste/.test(healthCard), "no missing-metric warning after a full paste");
const vo2Date = await page.locator("#vo2 input[type=date]").inputValue();
await page.locator("#vo2 input[type=number]").fill("46.1");
await page.locator("#vo2 button", { hasText: "Add" }).click();
await page.waitForTimeout(700);
const vo2Row = await idb(async (d) => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const row = await new Promise((r) => { const q = db.transaction("health").objectStore("health").get(d); q.onsuccess = () => r(q.result); });
  db.close(); return row;
}, vo2Date);
ok(vo2Row?.vo2 === 46.1 && vo2Row?.rhr != null, `VO₂ max typed in Settings lands on that day's Health row (${vo2Row?.vo2}, resting HR kept: ${vo2Row?.rhr})`);
ok(/46\.1 ml\/kg\/min/.test(await text()), "the reading is listed under VO₂ max");

// ── 2c. 2.1: one lift counted once, training load, recovery score, insights, gear, plan moves, body ──
console.log("\n2c. Load, recovery, insights, gear, plan moves, body");
const mod = (path) => `new URL(${JSON.stringify(path)}, location.href).href`;
await page.waitForTimeout(600);
const drv = await idb(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const all = await new Promise((r) => { const q = db.transaction("activities").objectStore("activities").getAll(); q.onsuccess = () => r(q.result); });
  db.close(); return { n: all.length, withLoad: all.filter((a) => a.drv?.load > 0).length, withEf: all.filter((a) => a.drv?.ef).length, streamed: all.filter((a) => a.drv?.stream).length };
});
ok(drv.withLoad === drv.n && drv.withEf > 5, `every activity carries a training load (${drv.withLoad}/${drv.n}); ${drv.withEf} easy runs have an efficiency figure, ${drv.streamed} from heart-rate streams`);
const lifts = await page.evaluate(async () => {
  const { loadAll } = await import(new URL("js/data.js", location.href).href);
  const { matchLifts } = await import(new URL("js/insights.js", location.href).href);
  const data = await loadAll(true);
  const m = matchLifts(data.acts, data.sets);
  return { matched: [...m.byAct.values()].map((x) => x.date).sort(), liftActs: data.acts.filter((a) => a.sport === "WeightTraining").length };
});
ok(lifts.matched.includes("2026-11-23") && lifts.matched.includes("2026-11-02") && lifts.matched.length === 7,
  `watch-recorded lifts pair with logged sessions (${lifts.matched.length} of ${lifts.liftActs}: by set times on 11/23, by day for imported history)`);
const generic = await page.evaluate(async () => {
  const { matchLifts, dailyLoads, actLoad } = await import(new URL("js/insights.js", location.href).href);
  const t = (h, m) => new Date(2026, 11, 1, h, m).getTime();
  const set = (workoutName, h, m) => ({ date: "2026-12-01", workoutName, exercise: "DB Bench Press", reps: 10, weight: 60, loggedAt: t(h, m) });
  const sets = [set("Upper A", 18, 10), set("Upper A", 18, 25), set("Upper A", 18, 40), set("Core", 18, 45), set("Core", 18, 48)];
  const act = (id, h, m, min) => ({ id, sport: "Workout", name: "Workout", date: "2026-12-01", startEpoch: t(h, m) / 1000, elapsed: min * 60, moving: min * 60, avgHr: 118 });
  const acts = [act("evening", 18, 0, 52), act("yard", 9, 0, 90)];
  const m = matchLifts(acts, sets);
  const loads = dailyLoads(acts, sets, 52, 185);
  return { matched: [...m.byAct.keys()], keys: [...m.byKey.keys()].sort(), load: loads.get("2026-12-01"), acts: actLoad(acts[0], 52, 185) + actLoad(acts[1], 52, 185) };
});
ok(generic.matched.join() === "evening" && generic.keys.join() === "2026-12-01|Core,2026-12-01|Upper A" && Math.abs(generic.load - generic.acts) < 1e-9,
  "a catch-all watch workout pairs only when sets were logged while it ran, and both plans logged inside it count once");
await go("#log/day/2026-11-23");
const day23 = await text();
ok(/Watch: \d+:\d+/.test(day23) && !/Evening Strength/.test(day23), "a lift the watch also recorded shows once, with the watch's time and heart rate");
await go("#log");
ok((await page.locator(".feed .chip.small", { hasText: "watch" }).count()) >= 2, "the Log marks lifts the watch also recorded");
await go("#today");
const score = +(await page.locator(".score-num").first().innerText().catch(() => "0"));
ok(score >= 1 && score <= 33 && /Recovery score/.test(await text()), `Today shows a recovery score, capped by the Recover rule (${score})`);
await go("#stats");
const st21 = await text();
ok(/Training load/i.test(st21) && /Fitness/i.test(st21) && /Fatigue/i.test(st21) && /Form, projected to/.test(st21) && /Race day: form [+−]?\d+/.test(st21), "Stats has fitness, fatigue, form and race-day form");
ok(/Aerobic efficiency/.test(st21) && /Cadence/.test(st21) && /BikeErg and RowErg/.test(st21), "efficiency, cadence and erg cards");
ok(/Set quality, last 4 weeks/.test(st21) && /Pull : push/i.test(st21) && (await page.locator("#strength .muscle-map").count()) === 1, "set quality, push:pull and the muscle map");
ok(/Recovery score/.test(st21) && /Spike check/i.test(st21), "recovery score trend and the running load spike check");
ok(/Strength for your weight/i.test(st21) && /\d\.\d\d×/.test(st21) && /per pound/i.test(st21), "strength for your weight: estimated max per pound of body weight");
if (SHOTS) await page.locator(".chart-card", { hasText: "Strength for your weight" }).screenshot({ path: join(OUT, "12-strength-weight.png") });
await shot("08-stats-load");
await go("#lift");
ok((await page.locator(".muscle-map path, .muscle-map rect, .muscle-map ellipse").count()) > 30, "Lift shows this week's muscle map");
await go("#run");
ok(/Projection by week/.test(await text()), "race projection trend by week");
await page.locator("details.splits summary").click();
const splits = await page.evaluate(() => [...document.querySelectorAll("details.splits tbody tr:not(.split-note)")].map((tr) => [...tr.children].map((td) => td.textContent)));
const secs = (t) => t.split(":").reduce((a, x) => a * 60 + +x, 0);
ok(splits.length === 8 && splits.at(-1)[3] === "1:03:00" && secs(splits[4][1]) > secs(splits[2][1]) + 5,
  `race-day splits finish on the 1:03:00 goal, slowest on the Doomsday mile (${splits.map((r) => r[1]).join(" ")})`);
await shot("08-run-splits");
const unit = await page.evaluate(async () => {
  const a = await import(new URL("js/analytics.js", location.href).href);
  const e = await import(new URL("js/equipment.js", location.href).href);
  const i = await import(new URL("js/insights.js", location.href).href);
  const u = await import(new URL("js/util.js", location.href).href);
  const hist = (w, reps) => [{ date: "2026-11-20", sets: reps.map((r, k) => ({ weight: w, reps: r, rpe: 8, setNum: k + 1 })), top: { weight: w, reps: reps[0] } }];
  const item = { targetReps: "8-12", targetSets: "3" };
  const loads = new Map(); let d = "2026-01-01";
  for (let k = 0; k < 200; k++) { loads.set(d, 50); d = u.addDays(d, 1); }
  const last = i.pmc(loads, "2026-07-01", u.addDays(d, -1)).at(-1);
  const days = Array.from({ length: 30 }, (_, k) => ({ date: `2026-10-${String(k + 1).padStart(2, "0")}`, rhr: 55, hrv: 50, sleepMin: 450, resp: k === 29 ? 16.1 : 14.2, wtemp: k === 29 ? 98.0 : 96.8 }));
  return {
    kind: ["Dumbbell Bench Press", "Pendlay Barbell Row", "Hammer Curl", "Kettlebell Swing", "Push-Up"].map(e.equipFor),
    up: a.nextTarget(item, hist(60, [12, 12, 12]), 5, { equip: "db" }), cap: a.nextTarget(item, hist(90, [12, 12, 12]), 5, { equip: "db" }),
    kb: a.nextTarget(item, hist(12, [12, 12, 12]), 5, { equip: "kb" }), deload: a.nextTarget(item, hist(115, [8, 8, 7]), 5, { equip: "bb", deload: true }),
    easy: a.nextTarget(item, hist(60, [12, 12, 12]), 5, { equip: "db", ready: "easy" }), rec: a.nextTarget(item, hist(60, [10, 10, 10]), 5, { equip: "db", ready: "recover" }),
    ctl: last.ctl, tsb: last.tsb, ill: a.readiness(days, [], "2026-10-30", { easyCap: 145, thrHi: 168 }).illness,
  };
});
ok(unit.easy.weight === 60 && unit.easy.ready && unit.rec.weight === 55 && /10% lighter/.test(unit.rec.text),
  `low readiness holds the weight (Go easy: ${unit.easy.weight}) or lightens it (Recover: 60 → ${unit.rec.weight})`);
const wxUnit = await page.evaluate(async () => {
  const w = await import(new URL("js/weather.js", location.href).href);
  const day = "2026-12-01";
  const hrs = (over) => Array.from({ length: 48 }, (_, k) => ({ t: w.stamp("2026-11-30", k * 60), temp: 40, feels: 36, pop: 10, precip: 0, snow: 0, code: 1, ...over(k) }));
  const s = { date: day, mins: 40 };
  const win = w.runWindow(s, { weekday: 330, weekend: 510 }, new Date(2026, 10, 29, 12));
  const at = (k) => k >= 24 + 5 && k <= 24 + 7;                        // 5–7 AM on Dec 1
  return {
    win, span: w.spanText(win.a, win.b),
    ice: w.assess(hrs((k) => (at(k) ? { code: 66, temp: 31 } : {})), win)?.kind,
    rain: w.assess(hrs((k) => (at(k) ? { code: 63, precip: 0.3, pop: 80 } : {})), win)?.kind,
    light: w.assess(hrs((k) => (at(k) ? { code: 61, precip: 0.05, pop: 80 } : {})), win),
    refreeze: w.assess(hrs((k) => (k >= 12 && k <= 20 ? { code: 63, precip: 0.1 } : at(k) ? { temp: 29 } : {})), win)?.kind,
    cold: w.assess(hrs((k) => (at(k) ? { temp: 8, feels: -6 } : {})), win)?.label,
    clear: w.assess(hrs(() => ({})), win), brief: w.brief(hrs(() => ({})), win),
    late: w.runWindow({ date: "2026-11-29", mins: 40 }, { weekday: 330, weekend: 510 }, new Date(2026, 10, 29, 15, 10)),
  };
});
ok(wxUnit.win.from === "2026-12-01T05:00" && wxUnit.win.to === "2026-12-01T07:00" && wxUnit.span === "5:30–6:20 AM",
  `a weekday run is checked over its usual hours (${wxUnit.span}: ${wxUnit.win.from} → ${wxUnit.win.to})`);
ok(wxUnit.ice === "ice" && wxUnit.rain === "rain" && wxUnit.light === null && wxUnit.refreeze === "refreeze" && wxUnit.cold === "Wind chill -6°F" && wxUnit.clear === null && wxUnit.brief === "40°F, dry",
  `freezing rain, heavy rain, a refreeze and wind chill are flagged; light rain and dry hours aren't (${wxUnit.brief})`);
ok(wxUnit.late.a === 15 * 60 + 10 && wxUnit.late.b === 17 * 60 + 10, "today, after the usual run time, the next two hours are checked instead");
ok(unit.kind.join() === "db,bb,db,kb," && unit.up.weight === 65, `gear read from the exercise name (${unit.kind.join(", ")}); 60 → ${unit.up.weight} on the dumbbells`);
ok(unit.cap.weight === 90 && unit.cap.cap && /most your dumbbells go/.test(unit.cap.text), `at 90 lb the target turns to reps and tempo (${unit.cap.text})`);
ok(unit.kb.weight === 20 && unit.deload.weight === 105 && unit.deload.deload, `kettlebell steps to its next setting (12 → ${unit.kb.weight}); a stalled lift gets a reset week (115 → ${unit.deload.weight})`);
ok(Math.abs(unit.ctl - 49.6) < 1 && Math.abs(unit.tsb) < 1, `steady daily load of 50 settles fitness at ${unit.ctl.toFixed(1)}, form near 0`);
ok(unit.ill.length === 2 && /Breathing rate/.test(unit.ill[0]) && /1\.2 °F/.test(unit.ill[1]), `illness signals from breathing rate and wrist temperature (${unit.ill.join(" ")})`);
const adapt = await page.evaluate(async () => {
  const { loadAll } = await import(new URL("js/data.js", location.href).href);
  const ad = await import(new URL("js/plans/adapt.js", location.href).href);
  const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
  const data = await loadAll(true);
  const missed = ad.missedKeyRuns(data, "2026-12-17");
  const t = missed[0] ? ad.moveTargets(data, "2026-12-17", missed[0]) : null;
  if (missed[0] && t?.best[0]) await ad.moveSession(missed[0].id, t.best[0]);
  const there = rp.sessionsFor(t?.best[0] || "2026-12-17").map((x) => ({ title: x.title, movedFrom: x.movedFrom || null }));
  const origin = rp.sessionsFor("2026-12-15").map((x) => x.title);
  if (missed[0]) await ad.moveSession(missed[0].id, null);
  return { missed: missed.map((x) => `${x.date} ${x.title}`), best: t?.best || [], there, origin, back: rp.sessionsFor("2026-12-15").map((x) => x.title) };
});
ok(adapt.missed[0] === "2026-12-15 Husky fartlek 6 × 1 min" && adapt.best[0] === "2026-12-17", `a missed key run is offered a free day later that week (${adapt.missed[0]} → ${adapt.best[0]})`);
ok(adapt.there.some((x) => x.movedFrom === "2026-12-15") && !adapt.there.some((x) => /Husky easy run/.test(x.title)) && !adapt.origin.some((x) => /fartlek/.test(x)) && adapt.back.some((x) => /fartlek/.test(x)),
  `moving it replaces that day's easy run instead of stacking, and it can go back (${adapt.there.map((x) => x.title).join(" + ")})`);

// plan changes from the weekly review (2.3)
const adj = await page.evaluate(async () => {
  const ad = await import(new URL("js/plans/adapt.js", location.href).href);
  const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
  const t = (d) => rp.sessionsFor(d).map((x) => x.title).join(" + ");
  const wk = () => ({ mon: t("2026-12-14"), tue: t("2026-12-15"), sat: t("2026-12-19"), sun: t("2026-12-20"), min: rp.plannedRunMinutes("2026-12-14") });
  const before = wk();
  await ad.adjustWeek("2026-12-14", { type: "ease" });
  const eased = { ...wk(), reps: rp.sessionsFor("2026-12-15").find((x) => x.key).steps.filter((x) => x.kind === "work").length };
  await ad.adjustWeek("2026-12-14", { type: "longer" });
  const longer = t("2026-12-20");
  await ad.adjustWeek("2026-12-14", null);
  await ad.adjustWeek("2026-11-30", { type: "swap", from: "2026-12-07" });
  const swap = { down: rp.weekFor("2026-11-30").down, sat: t("2026-12-05"), later: t("2026-12-12"), laterDown: rp.weekFor("2026-12-07").down };
  await ad.adjustWeek("2026-11-30", null);
  const undone = { sat: t("2026-12-05"), down: rp.weekFor("2026-11-30").down, laterDown: rp.weekFor("2026-12-07").down };
  await ad.adjustWeek("2026-12-21", { type: "repeat", from: "2026-12-14" });
  const repeat = t("2026-12-22");
  await ad.adjustWeek("2026-12-21", null);
  // suggestions from made-up weeks: nothing done; Recover all week; everything done and easy
  const u = await import(new URL("js/util.js", location.href).href);
  const s = { easyCap: 145, thrLo: 158, thrHi: 168, k5Lo: 165, k5Hi: 175, maxHR: 184 };
  const days = (rhrLate) => Array.from({ length: 50 }, (_, k) => { const date = u.addDays("2026-11-01", k); return { date, rhr: date >= "2026-12-14" ? rhrLate : 55, hrv: 50, sleepMin: 450 }; });
  const pack = (acts, ds) => ({ acts, sets: [], days: ds, checks: {}, actsByDate: u.groupBy(acts, (a) => a.date), setsByDate: new Map() });
  const run = (date, min, hr) => ({ id: `r${date}`, sport: "Run", name: "Run", date, start: `${date}T07:00:00`, startEpoch: 0, moving: min * 60, elapsed: min * 60, distance: min * 160, avgHr: hr });
  const sug = (data) => ad.suggestAdjustments(data, "2026-12-14", "2026-12-20", s).map((x) => `${x.type}${x.from ? `:${x.from}` : ""}`).join();
  return {
    before, eased, longer, swap, undone, repeat,
    missed: sug(pack([], days(55))), strained: sug(pack([], days(64))),
    good: sug(pack([run("2026-12-15", 30, 150), run("2026-12-19", 40, 160), run("2026-12-20", 58, 138)], days(55))),
  };
});
ok(adj.eased.mon === "Lift A · 2 sets" && /Husky fartlek 4 × 1 min/.test(adj.eased.tue) && adj.eased.reps === 4 && /5K-pace reps · 4 × 2 min/.test(adj.eased.sat) && /Long run 45 min/.test(adj.eased.sun) && adj.eased.min < adj.before.min,
  `an eased week: 2-set lifts, two thirds of the reps, a 20% shorter long run (${adj.before.min} → ${adj.eased.min} run min)`);
ok(/Long run 60 min/.test(adj.longer) && /Husky fartlek 6 × 1 min/.test(adj.repeat), `“longer” adds 5 min (${adj.longer.split(" + ")[0]}); “repeat” runs the earlier week again (${adj.repeat})`);
ok(adj.swap.down && /Aerobic check/.test(adj.swap.sat) && /Threshold · 15 min/.test(adj.swap.later) && !adj.swap.laterDown && /Threshold · 15 min/.test(adj.undone.sat) && !adj.undone.down && adj.undone.laterDown,
  "bringing the down week forward swaps the two weeks, and undo restores both");
ok(adj.missed === "repeat:2026-12-14" && adj.strained === "swap:2027-01-04" && adj.good === "longer",
  `suggestions: missed key runs → ${adj.missed}; a week of Recover days → ${adj.strained}; all done and easy → ${adj.good}`);
const erg = await page.evaluate(async () => {
  const { loadAll } = await import(new URL("js/data.js", location.href).href);
  const ec = await import(new URL("js/ergcoach.js", location.href).href);
  const ad = await import(new URL("js/plans/adapt.js", location.href).href);
  const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
  const coach = await import(new URL("js/views/coach.js", location.href).href);
  const { state } = await import(new URL("js/store.js", location.href).href);
  const data = await loadAll(true), s = state.settings;
  const base = ec.easyWatts(data.acts, s);
  const easy = ec.ergCoachSession(rp.sessionsFor("2026-12-01").find((x) => x.kind === "erg"), data.acts, s);
  await ad.swapSession("2026-12-26#0", "Thunderstorms");
  const hills = ec.ergCoachSession(rp.sessionsFor("2026-12-26").find((x) => x.kind === "erg"), data.acts, s);
  await ad.swapSession("2026-12-26#0", null);
  await ad.moveSession("2026-12-15#0", "2026-12-17");
  const moved = coach.resolveSession("2026-12-15#0");
  await ad.moveSession("2026-12-15#0", null);
  return { base, easy: { labels: easy.steps.map((x) => x.label), secs: easy.steps.reduce((a, x) => a + x.sec, 0), pm5: easy.pm5 },
    hills: { work: hills.steps.filter((x) => /^Hill/.test(x.label)).map((x) => x.target), sprint: hills.steps.find((x) => /^Sprint/.test(x.label))?.target, pm5: hills.pm5, title: hills.title },
    moved: moved && { date: moved.date, title: moved.title } };
});
ok(erg.base.n >= 3 && erg.base.w >= 120 && erg.base.w <= 170, `easy watts from your BikeErg rides, from pace when Strava has no power (${erg.base.w} W at ${erg.base.hr} bpm, ${erg.base.n} rides)`);
ok(erg.easy.secs === 1800 && erg.easy.labels[0] === "Warm-up spin" && erg.easy.labels.includes("Easy ride · 15 min in") && /^Single time: 30:00/.test(erg.easy.pm5[0]),
  `an easy erg session becomes a timed ride with a cue every 10 min (${erg.easy.labels.join(" · ")})`);
ok(erg.hills.work.length === 7 && erg.hills.work.every((t) => /Damper 7–8, 70–80 rpm · ~\d+ W · HR 158–165/.test(t)) && /All-out/.test(erg.hills.sprint) && erg.hills.pm5.some((l) => /Intervals: Time — 7 × 1:00 work, 1:36 rest/.test(l)),
  `a run swapped to the BikeErg keeps its reps: ${erg.hills.work[0]}; PM5: ${erg.hills.pm5[1]}`);
ok(erg.moved?.date === "2026-12-17" && /fartlek/.test(erg.moved.title), "the coach finds a run that was moved to another day");

// weather: pick a place in Settings, then Today flags runs in freezing rain
await go("#settings");
await page.locator('input[aria-label="Town or ZIP code"]').fill("Spokane");
await page.getByRole("button", { name: "Search", exact: true }).click(); await page.waitForTimeout(500);
await page.getByRole("button", { name: "Spokane, Washington" }).click(); await page.waitForTimeout(1000);
const wxLoc = await idb(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const v = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("weatherLoc"); q.onsuccess = () => r(q.result); });
  db.close(); return v;
});
if (SHOTS) await page.locator("section.section", { hasText: "Open-Meteo" }).first().screenshot({ path: join(OUT, "12-settings-weather.png") });
ok(wxLoc?.name === "Spokane, Washington" && wxLoc.lat === 47.66 && wxLoc.lon === -117.43 && wxCalls >= 1, `the weather place is kept on the phone, rounded (${wxLoc?.name} ${wxLoc?.lat}, ${wxLoc?.lon})`);
await go("#today"); await page.waitForTimeout(500);
const wxCards = page.locator(".card.weather");
const wxN = await wxCards.count();
ok(wxN >= 1 && /Freezing rain: icy roads/.test(await wxCards.first().innerText()), `Today flags ${wxN} planned run${wxN === 1 ? "" : "s"} in freezing rain (${(await wxCards.first().locator(".card-title").innerText().catch(() => ""))})`);
ok(await noOverflow(), "Today with weather cards fits the phone width");
await shot("10-weather");
const wxTitle = await wxCards.first().locator(".card-title").innerText();
await wxCards.first().getByRole("button", { name: "BikeErg instead" }).click(); await page.waitForTimeout(700);
const findSwap = (t) => page.evaluate(async (t) => {
  const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
  const u = await import(new URL("js/util.js", location.href).href);
  for (let i = 0; i < 3; i++) for (const s of rp.sessionsFor(u.addDays(u.today(), i))) if (s.swap?.title === t || (s.title === t && s.kind === "run")) return { id: s.id, date: s.date, kind: s.kind, title: s.title, reason: s.swap?.reason || null };
  return null;
}, t);
const sw = await findSwap(wxTitle);
ok(sw?.kind === "erg" && /^BikeErg \d+ min · for /.test(sw.title) && sw.reason === "Freezing rain", `“BikeErg instead” makes it a BikeErg session (${sw?.title})`);
if (sw?.date === nyDate(0)) ok((await page.locator(".card.session.kind-erg a", { hasText: "Coach me" }).count()) === 1, "the BikeErg session on Today has a Coach me button");
const runAgain = page.getByRole("button", { name: "Run it after all" });
if (sw?.date === nyDate(0) && await runAgain.count()) await runAgain.first().click();
else await page.evaluate(async (id) => (await import(new URL("js/plans/adapt.js", location.href).href)).swapSession(id, null), sw?.id);
await page.waitForTimeout(600);
ok((await findSwap(wxTitle))?.kind === "run", "and it can go back to a run");
await go("#today");
const mvBtn = page.locator(".card.weather").getByRole("button", { name: /^Move to / });
if (await mvBtn.count()) {
  const label = await mvBtn.first().innerText();
  await mvBtn.first().click(); await page.waitForTimeout(700);
  const mv = await page.evaluate(async () => {
    const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    for (let i = 0; i < 8; i++) for (const s of rp.sessionsFor(u.addDays(u.today(), i))) if (s.movedFrom) return { id: s.id, to: s.date, from: s.movedFrom };
    return null;
  });
  ok(mv && mv.to > mv.from && mv.to >= nyDate(3), `“${label}” moves the run to a dry day that week (${mv?.from} → ${mv?.to})`);
  if (mv) await page.evaluate(async (id) => (await import(new URL("js/plans/adapt.js", location.href).href)).moveSession(id, null), mv.id);
} else {
  // The mock's rain covers today through day +2, so late in the week no dry, free day is left before Sunday.
  const anyAlt = await page.evaluate(async () => {
    const w = await import(new URL("js/weather.js", location.href).href);
    const dt = await import(new URL("js/data.js", location.href).href);
    const { kv } = await import(new URL("js/db.js", location.href).href);
    return w.weatherFlags(await dt.loadAll(), await w.cachedForecast(), { keep: (await kv.get("weatherKeep")) || {} }).some((f) => f.alt);
  });
  ok(!anyAlt, "no drier day is left in the flagged runs' week, and no weather card offers one");
}
await go("#log"); await go("#today");   // redraw: the move above was undone behind the page's back
const wxBefore = await page.locator(".card.weather").count();
await page.locator(".card.weather").first().getByRole("button", { name: "Keep it" }).click(); await page.waitForTimeout(700);
ok((await page.locator(".card.weather").count()) === wxBefore - 1, "“Keep it” dismisses the warning for that run");
await page.evaluate(async () => { const { kv } = await import(new URL("js/db.js", location.href).href); await kv.del("weatherKeep"); });

// ── 2.4: sleep score and need, strain, journal, usual ranges, fitness age ──
const s24 = await page.evaluate(async () => {
  const sl = await import(new URL("js/sleep.js", location.href).href);
  const i = await import(new URL("js/insights.js", location.href).href);
  const j = await import(new URL("js/journal.js", location.href).href);
  const { loadAll } = await import(new URL("js/data.js", location.href).href);
  const u = await import(new URL("js/util.js", location.href).href);
  const data = await loadAll(true);
  const at = (date, h, m) => new Date(`${date}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`).getTime();
  // five steady nights, 10:30 PM → 6:30 AM, then a short, late one
  const days = [];
  for (let k = 0; k < 6; k++) {
    const date = u.addDays("2026-11-10", k), prev = u.addDays(date, -1), late = k === 5;
    days.push({ date, sleepMin: late ? 330 : 450, deepMin: 70, remMin: 100, coreMin: late ? 160 : 280, awakeMin: 20, bedAt: at(prev, late ? 23 : 22, late ? 55 : 30), wakeAt: at(date, late ? 5 : 6, 30) });
  }
  const nights = sl.sleepNights(days, () => 0, { sleepNeed: 480 }, "2026-11-11", "2026-11-15");
  const plan = sl.bedtimePlan(days, nights, 15, { sleepNeed: 480 }, { date: "2026-11-15", runStart: 5 * 60 + 30 });
  const journal = {};
  for (let k = 0; k < 12; k++) journal[u.addDays("2026-10-01", k)] = k % 3 === 0 ? ["alcohol"] : [];
  const eff = j.tagEffects(journal, (date) => ({ recovery: journal[date]?.includes("alcohol") ? 50 : 70, hrv: journal[date]?.includes("alcohol") ? 45 : 50, rhr: 55, sleep: 80 }), { date: "2026-10-20" });
  return {
    steady: nights[3].score, steadyParts: nights[3].parts.map((p) => p.key).join(","), short: nights[4], plan,
    strain: [i.strainOf(0), i.strainOf(80), i.strainOf(150)], targets: ["good", "warn", "bad"].map((l) => i.strainTarget(l)),
    fa: [i.fitnessAge(50, "male"), i.fitnessAge(47, "male"), i.fitnessAge(60, "male"), i.fitnessAge(40, "female")], norm: Math.round(i.vo2Norm(33, "male") * 10) / 10,
    range: i.usualRange(Array.from({ length: 20 }, (_, k) => ({ x: u.addDays("2026-10-01", k), y: 50 + (k % 2 ? 2 : -2) })), "2026-10-21"),
    eff: eff[0], health: data.days.filter((x) => x.bedAt && x.wakeAt).length,
  };
});
ok(s24.steady >= 85 && s24.steadyParts === "hours,eff,cons,rest" && s24.short.score < s24.steady - 15 && s24.short.parts.find((p) => p.key === "cons").score === 0,
  `sleep score: a steady 7½-hour night scores ${s24.steady}; a short, late one ${s24.short.score} (${s24.short.parts.map((p) => `${p.label} ${p.score}`).join(", ")})`);
ok(s24.plan.forRun && s24.plan.wake === 300 && s24.plan.need > 480 && s24.plan.bed === Math.floor((300 - s24.plan.need - 15) / 5) * 5,
  `bedtime: up at 5:00 for a 5:30 run, need ${s24.plan.need} min (debt ${s24.plan.debt}, hard day +${s24.plan.extra}) → in bed ${s24.plan.bed} min from midnight`);
ok(s24.strain.join() === "0,13.3,17.8" && s24.targets.map((t) => `${t.lo}-${t.hi}`).join() === "14-18,10-14,0-10", `strain 0–21 from load (0, 80, 150 → ${s24.strain.join(", ")}) and a target by recovery`);
ok(s24.fa.join() === "33,45,20,35" && s24.norm === 50, `fitness age from VO₂ max (men 50 → ${s24.fa[0]}, 47 → ${s24.fa[1]}; women 40 → ${s24.fa[3]}); the HUNT average at 33 is ${s24.norm}`);
ok(Math.abs(s24.range.lo - 48) < 0.3 && Math.abs(s24.range.hi - 52) < 0.3, `usual range = 60-day mean ± 1 SD (${s24.range.lo.toFixed(1)}–${s24.range.hi.toFixed(1)})`);
ok(s24.eff?.key === "alcohol" && s24.eff.n === 4 && Math.round(s24.eff.recovery) === -20 && Math.round(s24.eff.hrv) === -10, `journal effect: alcohol → recovery ${s24.eff?.recovery}, HRV ${Math.round(s24.eff?.hrv)}%`);
ok(s24.health >= 10, `the Health import keeps bed and wake times (${s24.health} nights)`);
await go("#today");
const dialsTxt = await page.locator(".card.dials").innerText().catch(() => "");
ok(/Sleep/.test(dialsTxt) && /Strain/.test(dialsTxt) && /Target \d+–\d+/.test(dialsTxt) && /Tonight: in bed by \d+:\d\d (AM|PM)/.test(dialsTxt),
  `Today: last night's sleep score, strain against a target, tonight's bedtime (${(dialsTxt.match(/Tonight[^.]*\./) || [""])[0]})`);
if (SHOTS) await page.locator(".card.dials").screenshot({ path: join(OUT, "15-dials.png") });
const jc = page.locator(".card.journal");
await jc.getByRole("button", { name: "Alcohol" }).click(); await page.waitForTimeout(300);
const jr = await page.evaluate(async () => (await import(new URL("js/journal.js", location.href).href)).getJournal());
const jDay = Object.keys(jr).find((k) => jr[k].includes("alcohol"));
ok(!!jDay && (await jc.getByRole("button", { name: "Alcohol" }).getAttribute("aria-pressed")) === "true", `journal: a tap saves the tag for ${jDay}`);
await jc.getByRole("button", { name: "Alcohol" }).click(); await page.waitForTimeout(300);
ok(/Logged: nothing to note/.test(await jc.innerText()), "tapping it again leaves the day logged with nothing to note");
if (SHOTS) await jc.screenshot({ path: join(OUT, "15-journal.png") });
await page.evaluate(async () => {
  const u = await import(new URL("js/util.js", location.href).href);
  const { kv } = await import(new URL("js/db.js", location.href).href);
  const j = (await kv.get("journal")) || {};
  for (let k = 3; k <= 26; k++) j[u.addDays(u.today(), -k)] = k % 4 === 0 ? ["alcohol", "lateMeal"] : k % 5 === 0 ? ["caffeine"] : [];
  await kv.set("journal", j); u.emit("data");
});
await go("#settings");
const you = page.locator("#you");
await you.locator("input").first().fill("1990"); await you.locator("input").first().dispatchEvent("change");
await you.locator("select").first().selectOption("male"); await page.waitForTimeout(300);
if (SHOTS) await you.screenshot({ path: join(OUT, "15-settings-you.png") });
await go("#stats"); await page.waitForTimeout(700);
const st24 = await text();
ok(/Sleep score/.test(st24) && /Sleep against need/.test(st24) && /Sleep stages/.test(st24) && /Bed and wake times/.test(st24), "Stats → Sleep: score, sleep against need, stages, bed and wake times");
ok(/Recovery calendar/.test(st24) && /Recovery and strain/.test(st24) && /usual range/i.test(st24), "a recovery calendar, recovery against strain, and usual-range bands");
ok(/What affects your recovery/.test(st24) && /Alcohol/.test(st24) && /Recovery [−+]?\d+/.test(st24), "journal tags show what they do to the next morning");
ok(/Fitness age/.test(st24) && new RegExp(`you're ${new Date().getFullYear() - 1990}`).test(st24), "fitness age from VO₂ max once birth year and sex are set");
ok(await noOverflow(), "Stats with the new cards fits the phone width");
if (SHOTS) for (const t of ["Recovery calendar", "Recovery and strain", "Sleep score", "Sleep stages", "Bed and wake times", "What affects your recovery", "Fitness age"]) {
  await page.locator(".chart-card", { hasText: t }).first().screenshot({ path: join(OUT, `16-${t.toLowerCase().replace(/\s+/g, "-")}.png`) });
}
await go("#body");
const mIn = page.locator(".card.form input[type=number]");
await mIn.nth(0).fill("49.5"); await mIn.nth(1).fill("42"); await mIn.nth(2).fill("15.25"); await mIn.nth(3).fill("34");
await page.getByRole("button", { name: "Save" }).click(); await page.waitForTimeout(700);
ok(/49\.5/.test(await text()) && /Shoulders/.test(await text()), "measurements saved and listed");
const png = await page.screenshot({ clip: { x: 0, y: 0, width: 120, height: 160 } });
const photoPath = join(OUT, "photo.png");
await writeFile(photoPath, png);
for (let k = 0; k < 2; k++) {
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Add photo" }).click()]);
  await fc.setFiles(photoPath);
  await page.waitForFunction((n) => document.querySelectorAll(".photo-thumb").length >= n, k + 1, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(300);
}
ok((await page.locator(".photo-thumb").count()) === 2 && (await page.locator(".compare-pair img").count()) === 2, "progress photos save and compare side by side");
ok(await noOverflow(), "Body fits the phone width");
await shot("09-body");
await go("#stats");
ok(/Measurements/.test(await text()) && /Measurements and progress photos/.test(await text()), "Stats shows the measurements and links to photos");

// ── 2.5: the Lab — fitness model, crossover, heart rate by set, PR window, experiments ──
console.log("\n2.5 Lab");
{
  const { pathToFileURL } = await import("node:url");
  const mod = (f) => import(pathToFileURL(join(HERE, "..", f)).href);
  const M = await mod("js/model.js"), LB = await mod("js/lab.js"), U = await mod("js/util.js");
  // The fit recovers time constants it was built from (a year of build/down weeks and a break, three runs a week).
  let sd = 3;
  const rnd = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
  const synth = (t1, t2, noise) => {
    const loads = new Map(), marks = [], a = 1 - Math.exp(-1 / t1), b = 1 - Math.exp(-1 / t2);
    let F = 0, G = 0;
    for (let i = 0; i < 300; i++) {
      const d = U.addDays("2026-01-05", i), wk = Math.floor(i / 7), dow = i % 7, build = 40 + wk * 1.2 - (wk % 4 === 3 ? 20 : 0);
      let L = [0, build, 20, build * 1.4, 0, 30, build * 2][dow] * (0.8 + 0.4 * rnd());
      if (i > 150 && i < 165) L = 5;
      if ([1, 2, 5].includes(dow) && i > 20) marks.push({ date: d, y: (1 + 0.004 * F - 0.005 * G) * (1 + noise * (rnd() - 0.5) * 2) });
      loads.set(d, L); F += (L - F) * a; G += (L - G) * b;
    }
    return { loads, marks };
  };
  const f1 = synth(35, 5, 0.004), m1 = M.fitModel(f1.loads, f1.marks);
  const f2 = synth(21, 3, 0.008), m2 = M.fitModel(f2.loads, f2.marks);
  ok(m1.fitted && m1.t1 === 35 && m1.t2 === 5 && m2.t1 === 21 && m2.t2 === 3 && m1.r2 > m1.r2Std,
    `the model fits your own time constants (built 35/5 → fitted ${m1.t1}/${m1.t2}, R² ${m1.r2.toFixed(2)} vs textbook ${m1.r2Std.toFixed(2)}; 21/3 → ${m2.t1}/${m2.t2})`);
  const short = M.fitModel(f1.loads, f1.marks.slice(0, 10));
  ok(short.ok && !short.fitted && short.t1 === 42 && short.t2 === 7, "with too little history it keeps the textbook 42/7");
  const last = f1.marks.at(-1).date, race = U.addDays(last, 120);
  const sessionsFor = (d) => { const w = new Date(`${d}T12:00`).getDay(); return w === 0 ? [{ kind: "run", type: "long", run: 70 }] : w === 3 ? [{ kind: "run", type: "threshold", run: 45 }] : w === 2 || w === 5 ? [{ kind: "run", type: "easy", run: 35 }] : []; };
  const rates = { easy: 1.4, quality: 2.1, lift: 0.45, erg: 1.2, background: 6 };
  const plannedLoad = (ss) => rates.background + ss.reduce((x, s) => x + (s.run || 0) * (["easy", "long"].includes(s.type) ? rates.easy : rates.quality), 0);
  const w = M.whatIfs(m1, f1.loads, { today: last, race, nowSec: 4069, plan: { sessionsFor, weekFor: () => null, plannedLoad, rates } });
  const by = Object.fromEntries(w.rows.map((r) => [r.id, r]));
  ok(by.plan.delta === 0 && by.tempo.delta < 0 && by.more.delta < 0 && by.less.delta > 0 && by.off.delta > 0 && w.rows.every((r) => Math.abs(r.time / 4069 - 1) <= 0.1 + 1e-9),
    `what-ifs move race day the right way (tempo ${Math.round(by.tempo.delta)} s, +10% ${Math.round(by.more.delta)} s, −10% +${Math.round(by.less.delta)} s, two weeks off +${Math.round(by.off.delta)} s)`);
  const tp = M.bestTaper(m1, f1.loads, { today: last, race, planLoad: (d) => plannedLoad(sessionsFor(d)) });
  ok(tp && tp.days >= 7 && tp.days <= 21 && tp.options.find((o) => o.days === 0).p < tp.options.find((o) => o.days === tp.days).p, `the best taper for a 35/5 athlete is ${tp?.days} days`);
  // Comparisons, set-by-set heart rate, PR targets, the window, experiments
  const c1 = LB.compare([1.05, 1.06, 1.04, 1.07, 1.05], [1, 0.99, 1.01, 1, 0.98]), c2 = LB.compare([1.02, 0.99, 1.04], [1, 0.98, 1.01]), c3 = LB.compare([1, 2], [1, 2, 3]);
  ok(c1.verdict === "clear" && c2.verdict === "leaning" && !c3.ready, "a difference reads clear only when it's twice its noise with 5+ each");
  const act = { startEpoch: 1_800_000_000 }, t = [], hr = [];
  for (let x = 0; x <= 2400; x += 5) { const ph = ((x - 90) % 150 + 150) % 150; t.push(x); hr.push(x < 90 ? 98 : Math.round(ph < 45 ? 100 + (ph / 45) * 38 : ph < 75 ? 138 - ((ph - 45) / 30) * 30 : 108 - ((ph - 75) / 75) * 8)); }
  const hset = Array.from({ length: 8 }, (_, k) => ({ exercise: k % 2 ? "Pendlay Barbell Row" : "Dumbbell Bench Press", reps: 9, weight: 60, loggedAt: (act.startEpoch + 135 + 150 * k) * 1000 }));
  const sh = LB.setHeartRates(hset, act, { t, hr });
  ok(sh && sh.rows.length === 8 && sh.rows.every((r) => r.peak === 138) && sh.rows.slice(1).every((r) => r.low <= 101 && r.gap === 150) && sh.rows[2].cycle === 300,
    `heart rate by set: each set's peak (${sh?.rows[1].peak}), the low before it (${sh?.rows[1].low}), ${sh?.gap} s set to set`);
  const lh = [];
  const add = (date, wt, reps) => reps.forEach((r, i) => lh.push({ date, exercise: "Dumbbell Bench Press", workoutName: "Upper A", reps: r, weight: wt, rpe: 8, setNum: i + 1 }));
  add("2026-10-20", 55, [10, 10, 9]); add("2026-11-02", 55, [10, 10]); add("2026-11-09", 60, [8, 8, 7]); add("2026-11-16", 60, [9, 9, 8]); add("2026-11-23", 60, [10, 9, 9]);
  const pt = LB.liftPrTargets(lh, [{ exercise: "Dumbbell Bench Press", targetSets: "3", targetReps: "8-10", targetWeight: "60" }], { date: "2026-11-30" });
  ok(pt.length === 1 && pt[0].weight === 60 && pt[0].reps === 11 && pt[0].best === 10 && pt[0].kind === "both", `a PR target on a climbing lift: 60 × ${pt[0]?.reps} (best ${pt[0]?.best})`);
  const rt = LB.runPrTarget([{ sport: "Run", date: "2026-11-26", bestEfforts: [{ name: "10k", time: 3000 }] }, { sport: "Run", date: "2026-06-01", bestEfforts: [{ name: "1 mile", time: 470 }, { name: "5k", time: 1530 }] }],
    3000 * 1.2 ** 1.06 + 60, { raceKm: 12, hillPenaltySec: 60 }, "2026-11-29");
  ok(rt?.label === "Mile" && Math.round(rt.pred) === 433, `a time trial to beat: the ${rt?.label} in ${Math.round(rt?.pred)} s against a best of ${rt?.best}`);
  ok(LB.prWindow({ recovery: 72, sleep: null, form: 4 }).open && !LB.prWindow({ recovery: 72, sleep: 60, form: 4 }).open && !LB.prWindow({ recovery: 60, sleep: 90, form: 4 }).open && !LB.prWindow({ recovery: 80, sleep: 90, form: -14 }).open,
    "the PR window opens on recovery 67+, form −10…+25, and no short sleep");
  const kinds = (d) => ({ lift: [0, 2].includes((new Date(`${d}T12:00`).getDay() + 6) % 7) });
  const ex = { id: "x", kind: "caffeine", start: "2026-11-30", end: "2027-01-10", log: {} };
  const arms = [];
  for (let d = "2026-11-30"; d <= "2026-12-20"; d = U.addDays(d, 1)) { const a = LB.assignment(ex, d, kinds); if (a) { arms.push(a); ex.log[d] = { did: a === "a" }; } }
  const liftsOn = new Map(Object.keys(ex.log).map((d, k) => [d, [{ ratio: ex.log[d].did ? 1.03 + k * 0.001 : 0.99 + k * 0.001 }]]));
  const res = LB.experimentResults(ex, { runsOn: new Map(), liftsOn, ergsOn: new Map(), actsOn: new Map(), nextRecovery: () => null, nextSleep: (d) => (ex.log[d]?.did ? 70 : 78) }, "2026-12-21");
  const liftM = res.metrics.find((x) => x.key === "lift"), sleepM = res.metrics.find((x) => x.key === "sleep");
  ok(arms.join("") === "ababab" && res.n.a === 3 && res.n.b === 3 && liftM.better === "a" && sleepM.better === "b" && liftM.cmp.verdict !== "none",
    `experiments alternate the days (${arms.join("")}) and read both sides: top sets favor caffeine, sleep favors none (${sleepM.cmp.verdict})`);
}
{
  // A watch-recorded lift with its sets logged here: heart rate by set on the day's log.
  const wt = ACTS.find((a) => a.sport_type === "WeightTraining" && a.start_date_local.startsWith("2026-11-25"));
  const start = Date.parse(wt.start_date);
  await page.evaluate(async ({ start }) => {
    const { sets } = await import(new URL("js/db.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    await sets.bulkPut(Array.from({ length: 10 }, (_, k) => ({ date: "2026-11-25", workoutName: "Upper A", exercise: k % 2 ? "Pendlay Barbell Row" : "Dumbbell Bench Press",
      setNum: Math.floor(k / 2) + 1, reps: 9, weight: k % 2 ? 115 : 60, rpe: 8, notes: "", synced: 0, loggedAt: start + (135 + 150 * k) * 1000, testHr: 1 })));
    u.emit("data");
  }, { start });
  await go("#log/day/2026-11-25"); await page.waitForTimeout(1500);
  const hrCard = page.locator(".chart-card", { hasText: "Heart rate by set" });
  ok((await hrCard.count()) === 1 && /averaged 138 bpm at the top/.test(await hrCard.innerText()) && (await hrCard.locator("circle.mark").count()) === 10,
    `the day's log charts heart rate through the lift with each set marked (${(await hrCard.innerText().catch(() => "")).split("\n")[1] || "none"})`);
  if (SHOTS) await hrCard.screenshot({ path: join(OUT, "17-hr-by-set.png") });
  await go("#lab"); await page.waitForTimeout(1200);
  const lab = await text();
  ok(/PR window/.test(lab) && /The week ahead/.test(lab) && /Experiments/.test(lab) && /Your fitness model/.test(lab) && /What if/.test(lab) && /Lifting ↔ running/.test(lab),
    "the Lab: PR window and the week ahead, experiments, your fitness model, what-ifs, lifting ↔ running");
  ok(/Runs the day after lifting/.test(lab) && /Lifts after a hard run/.test(lab) && /Two sessions in a day/.test(lab), "crossover findings: runs after lifts, lifts after hard runs, which goes first");
  ok(/Heart rate by set/.test(lab) && /Dumbbell Bench Press\s*\n?\s*138/.test(lab) && /Set to set/.test(lab), "the hardest exercises by peak heart rate, and set-to-set times");
  ok(/Fitness\s*\n\s*\d+\s*\n\s*days/.test(lab) && /Fatigue\s*\n\s*\d+\s*\n\s*days/.test(lab) && /The plan as written/.test(lab) && /Two weeks off now/.test(lab), "the fitness model's time constants and the what-if list");
  ok(await noOverflow(), "the Lab fits the phone width");
  await page.getByRole("radio", { name: /10% more running/ }).click(); await page.waitForTimeout(400);
  ok((await page.getByRole("radio", { name: /10% more running/ }).getAttribute("aria-checked")) === "true" && (await page.locator(".card.whatif .legend").innerText()).includes("10% more running"),
    "picking a what-if draws it against the plan");
  await shot("18-lab");
  // Start two experiments from the sheet: a listed one and your own.
  await page.getByRole("button", { name: "Start an experiment" }).click(); await page.waitForTimeout(300);
  await page.locator(".exp-pick", { hasText: "Caffeine before lifting" }).getByRole("button", { name: "Start" }).click(); await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Start an experiment" }).click(); await page.waitForTimeout(300);
  await page.locator(".sheet input.text-input").fill("Stretch 10 min after runs");
  await page.getByRole("button", { name: "Start it" }).click(); await page.waitForTimeout(700);
  const lab2 = await text();
  ok(/Caffeine before lifting/.test(lab2) && /Stretch 10 min after runs/.test(lab2) && (lab2.match(/Week 1 of 6/g) || []).length === 2, "experiments start from the Lab (a listed one and your own)");
  if (SHOTS) await page.locator("#experiments").screenshot({ path: join(OUT, "18-experiments.png") });
  await go("#today"); await page.waitForTimeout(500);
  const xc = page.locator(".card.experiment", { hasText: "Stretch 10 min after runs" });
  ok((await xc.count()) === 1 && /Today:/.test(await xc.innerText()), "Today asks about an experiment that applies today");
  await xc.getByRole("button", { name: "Yes" }).click(); await page.waitForTimeout(300);
  const xs = await page.evaluate(async () => (await import(new URL("js/lab.js", location.href).href)).getExperiments());
  const own = xs.find((e) => e.kind === "custom");
  ok(/Logged: did it/.test(await xc.innerText()) && own?.log?.[nyDate(0)]?.did === true, "a tap logs today's answer");
  const prTxt = await page.evaluate(async () => {
    const { prCard } = await import(new URL("js/views/lab.js", location.href).href);
    const c = prCard({ open: true, conds: [{ key: "recovery", label: "Recovery", ok: true, value: 78 }, { key: "sleep", label: "Sleep", ok: true, value: 84 }, { key: "form", label: "Form", ok: true, value: 6 }],
      lifts: [{ exercise: "Dumbbell Bench Press", weight: 60, reps: 11, best: 10, kind: "both", e1rm: 82, bestE1rm: 80 }], run: null });
    document.querySelector("#app").prepend(c);
    return c.innerText;
  });
  ok(/PR window/.test(prTxt) && /Open/.test(prTxt) && /Recovery 78/.test(prTxt) && /Dumbbell Bench Press 60 × 11/.test(prTxt) && /best at 60 is 10/.test(prTxt), "the Today PR card names the lift and the rep to beat");
  if (SHOTS) await page.locator(".card.pr").first().screenshot({ path: join(OUT, "19-pr-card.png") });
  await go("#log"); await page.waitForTimeout(600);
  ok((await page.locator(".feed-item .fi-route svg.route").count()) >= 3 && /Distance/.test(await text()) && /Pace/.test(await text()), "the log shows Strava-style stats and each outdoor route's shape");
  await page.evaluate(async () => {
    const { sets } = await import(new URL("js/db.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    for (const s of (await sets.all()).filter((x) => x.testHr)) await sets.del(s.id);
    u.emit("data");
  });
}

// ── 3. every tab renders ───────────────────────────────────────────
console.log("\n3. Tabs");
for (const [hash, expect] of [["#lift", /Up next|Today/i], ["#run", /Race projection/i], ["#stats", /Running minutes per week/i], ["#log", /Holiday 10K/i], ["#settings", /Connected/i]]) {
  await go(hash);
  await page.waitForTimeout(400);
  const t = await text();
  ok(expect.test(t), `${hash} renders (${expect})`);
  ok(await noOverflow(), `${hash} fits the phone width`);
  await shot(`02-${hash.slice(1)}`);
}
await go("#run");
const runTxt = await text();
ok(/Projected now/i.test(runTxt) && /1:\d\d:\d\d/.test(runTxt), "race projection computed from Strava best efforts");
await go("#stats");
const statsTxt = (await text()).toLowerCase();
for (const t of ["Resting heart rate", "Heart-rate variability", "Sleep", "VO₂ max", "Upper-body hard sets per week", "Lift trends", "Body weight", "Training calendar"]) ok(statsTxt.includes(t.toLowerCase()), `Stats shows “${t}”`);
const tableBtn = page.locator(".chart-card .link-btn").first();
await tableBtn.click();
ok(await page.locator(".chart-card .data-table").first().isVisible(), "chart → table toggle works");

// ── 4. run detail + grading ────────────────────────────────────────
console.log("\n4. Run detail");
const tenK = ACTS.find((a) => a.name === "Holiday 10K");
await go(`#run/a/${tenK.id}`);
await page.waitForTimeout(1500);
const rd = await text();
ok(/Race/i.test(rd) && /★/.test(rd), "race graded ★ with race verdict");
ok(/Mile splits/i.test(rd) && /Grade-adj/i.test(rd), "mile splits with grade-adjusted pace");
ok(/Time in zones/i.test(rd) && (await page.locator(".segbar .seg").count()) >= 2, "time-in-zone bar");
ok(await page.locator(".chart svg path.line").count() >= 1, "HR-over-time chart drawn");
await shot("03-run-detail");
const easy = ACTS.find((a) => a.name === "Sunday long run");
await go(`#run/a/${easy.id}`);
await page.waitForTimeout(1500);
ok(/Long run|Easy|Mostly easy|moderate/i.test(await text()) && (await page.locator(".grade").count()) === 1, "easy long run graded against the cap");

// ── 5. lift session: check / uncheck never duplicates ──────────────
console.log("\n5. Lift session");
await go("#lift");
await page.getByRole("button", { name: "Start", exact: true }).first().click();
await page.waitForTimeout(300);
if (await page.locator(".sheet").count()) await page.getByRole("button", { name: "Start new" }).click();
await page.waitForFunction(() => location.hash === "#lift/session");
await page.waitForTimeout(400);
const sessId = await idb(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const v = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("activeSession"); q.onsuccess = () => r(q.result); });
  db.close(); return v.id;
});
const countSession = () => idb(async (sid) => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const all = await new Promise((r) => { const q = db.transaction("sets").objectStore("sets").getAll(); q.onsuccess = () => r(q.result); });
  db.close(); return all.filter((s) => s.sessionId === sid).length;
}, sessId);
// Today's readiness is Recover, so the session starts trimmed; the banner switches to the full session and back.
const trimmed = () => idb(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const v = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("activeSession"); q.onsuccess = () => r(q.result); });
  db.close();
  const lifts = v.exercises.filter((e) => !e.warm);
  return { ready: v.ready, sets: lifts.map((e) => e.sets.length), full: lifts.map((e) => e.alt?.full?.n ?? e.sets.length), trim: lifts.map((e) => e.alt?.trim?.n ?? e.sets.length) };
});
const rt0 = await trimmed();
ok(rt0.ready?.level === "recover" && rt0.sets.every((n) => n <= 2) && /Recovery day: at most 2 sets/.test(await page.locator(".ready-banner").innerText().catch(() => "")),
  `a Recover day trims the lift to 2 sets per exercise (${rt0.sets.join(",")})`);
await page.getByRole("button", { name: "Use full session" }).click(); await page.waitForTimeout(300);
const rt1 = await trimmed();
await page.getByRole("button", { name: "Trim it again" }).click(); await page.waitForTimeout(300);
const rt2 = await trimmed();
// The plan's own set count changes week to week (down weeks are 2 sets already), so compare against it.
ok(rt1.sets.join() === rt1.full.join() && rt2.sets.join() === rt2.trim.join() && rt1.full.every((n, i) => n >= rt1.trim[i]),
  `the logger switches to the full session and back (${rt1.sets.join(",")} → ${rt2.sets.join(",")}; this week's plan: ${rt1.full.join(",")})`);
const firstCheck = () => page.locator(".ex.open .check-btn").first();
await page.locator(".ex.open .set-row").first().locator("input").first().fill("8");
await page.locator(".ex.open .set-row").first().locator("input").first().dispatchEvent("change");
await firstCheck().click(); await page.waitForTimeout(300);
const n1 = await countSession();
// the bench is A1 of a superset (no rest) → the row should now be open
await page.locator(".ex-head", { hasText: "Dumbbell Bench Press" }).click(); await page.waitForTimeout(200);
await page.locator(".ex.open .check-btn.done").first().click(); await page.waitForTimeout(300);
const n2 = await countSession();
await page.locator(".ex.open .check-btn").first().click(); await page.waitForTimeout(300);
const n3 = await countSession();
ok(n1 === 1 && n2 === 0 && n3 === 1, `check → uncheck → check leaves exactly one record (${n1}, ${n2}, ${n3})`);
// log the paired row to trigger the rest timer
const rowOpen = await page.locator(".ex.open .ex-name").first().innerText().catch(() => "");
if (!/Pendlay/.test(rowOpen)) await page.locator(".ex-head", { hasText: "Pendlay" }).click();
await page.waitForTimeout(200);
await page.locator(".ex.open .check-btn").first().click(); await page.waitForTimeout(400);
ok(await page.locator("#rest-bar").isVisible(), "rest timer starts after the superset pair");
await shot("04-session");
await page.locator("#rest-skip").click();
// 2.5.1: with the keyboard up, the bottom bars step aside; logging the set puts the keyboard away (iOS keeps
// focus in the field when a button is tapped, so the click here doesn't move focus) without moving the page.
{
  const exName = (await page.locator(".ex.open .ex-name").first().innerText()).replace(/^[A-D][1-3]\s*/, "").trim();
  const repsIn = page.locator(".ex.open .set-row:not(.done) input").first();
  await repsIn.fill("8"); await repsIn.dispatchEvent("change");
  await page.evaluate(() => window.scrollTo(0, 260));
  await repsIn.focus(); await page.waitForTimeout(250);
  const up = await page.evaluate(() => ({ typing: document.body.classList.contains("typing"), tab: getComputedStyle(document.querySelector(".tabbar")).visibility, y: window.scrollY }));
  ok(up.typing && up.tab === "hidden", "a field with the keyboard up sends the tab bar and rest timer aside");
  await page.evaluate(() => document.querySelector(".ex.open .set-row:not(.done) .check-btn").click()); await page.waitForTimeout(700);
  const down = await page.evaluate(() => ({ input: document.activeElement?.tagName === "INPUT", typing: document.body.classList.contains("typing"), tab: getComputedStyle(document.querySelector(".tabbar")).visibility, y: window.scrollY }));
  ok(!down.input && !down.typing && down.tab === "visible" && Math.abs(down.y - up.y) <= 2,
    `logging the set puts the keyboard away and the bars back, and the page stays put (scroll ${up.y} → ${down.y})`);
  // Undo that set so the session's count stays as it was.
  if (!(await page.locator(".ex.open .ex-name", { hasText: exName }).count())) await page.locator(".ex-head", { hasText: exName }).click();
  await page.waitForTimeout(200);
  await page.locator(".ex.open", { hasText: exName }).locator(".set-row.done .check-btn").last().click(); await page.waitForTimeout(400);
  await page.locator("#rest-skip").click({ timeout: 1500 }).catch(() => {});
  // A viewport iOS left short gets re-measured in place: same scroll, tab bar back at the bottom.
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.setViewportSize({ width: 390, height: 600 }); await page.waitForTimeout(300);
  const hv = await page.evaluate(async () => {
    const v = await import(new URL("js/viewport.js", location.href).href);
    const y0 = window.scrollY, did = v.heal({ always: true }), tb = document.querySelector(".tabbar").getBoundingClientRect();
    return { did, y0, y1: window.scrollY, display: document.body.style.display, bottom: Math.round(tb.bottom), h: window.innerHeight };
  });
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
  ok(hv.did && hv.y1 === hv.y0 && hv.display === "" && hv.bottom === hv.h, `a short viewport is re-measured in place (scroll kept at ${hv.y1}, tab bar at the bottom)`);
}
await page.getByRole("button", { name: "Finish workout" }).click();
await page.waitForTimeout(400);
ok(/Workout saved/i.test(await page.locator(".sheet").innerText()), "finish shows the summary");
await page.getByRole("button", { name: "Done" }).click();
await page.waitForTimeout(400);
ok((await countSession()) === 2, "two sets saved for the session");
const dayTxt = await (async () => { await go(`#log/day/${new Date().toLocaleDateString("en-CA")}`); return text(); })();
ok(/Dumbbell Bench Press/.test(dayTxt) && /Pendlay/.test(dayTxt), "the day log lists the new sets");

// ── weekly review ──
await go("#review");
const rv = await text();
ok(/Week (\d+ )?review/i.test(rv) && /\bPlan\b/i.test(rv) && /Running/i.test(rv) && /Lifting/i.test(rv) && /Load and recovery/i.test(rv) && /Share summary/i.test(rv),
  "the weekly review covers the plan, running, lifting, load and recovery");
ok(await noOverflow(), "the review fits the phone width");
await shot("11-review");
await page.getByRole("link", { name: "‹ Week before" }).click(); await page.waitForTimeout(500);
ok(/^#review\/\d{4}-\d{2}-\d{2}$/.test(await page.evaluate(() => location.hash)) && /review/i.test(await text()), "the review steps back a week");
if ([0, 1].includes(new Date(`${nyDate(0)}T12:00:00`).getDay())) {
  await go("#today");
  ok((await page.locator("a.review-link").count()) === 1, "on Sundays and Mondays, Today links to the weekly review");
}
// accept a change for the week ahead (as the review would), see it in the review, then undo it there
const nextMon = await page.evaluate(async () => {
  const u = await import(new URL("js/util.js", location.href).href);
  const ad = await import(new URL("js/plans/adapt.js", location.href).href);
  const { defaultWeek } = await import(new URL("js/views/review.js", location.href).href);
  const mon = u.addDays(defaultWeek(u.today()), 7);
  await ad.adjustWeek(mon, { type: "ease", reason: "Test: recovery was low." }); u.emit("data");
  return mon;
});
await go("#log"); await go("#review"); await page.waitForTimeout(300);
const chg = page.locator(".card.suggest.done");
ok((await chg.count()) === 1 && /Eased week/.test(await chg.innerText()) && /Test: recovery was low/.test(await chg.innerText()), `the review shows the change for the week of ${nextMon}`);
await shot("13-review-change");
await chg.getByRole("button", { name: "Undo" }).click(); await page.waitForTimeout(700);
ok(!(await page.evaluate(async (m) => (await import(new URL("js/plans/run-plan.js", location.href).href)).weekFor(m).adjusted, nextMon)), "Undo puts the week back as written");

// ── BikeErg coach ──
const ergId = await page.evaluate(async () => {
  const u = await import(new URL("js/util.js", location.href).href);
  const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
  for (let i = 0; i < 10; i++) { const s = rp.sessionsFor(u.addDays(u.today(), i)).find((x) => x.kind === "erg"); if (s) return s.id; }
  return null;
});
await go(`#run/coach/${encodeURIComponent(ergId)}`); await page.waitForTimeout(600);
const ergBrief = await text();
ok(/On the PM5 or in ErgData/i.test(ergBrief) && /Single time/.test(ergBrief) && /Watts start from your easy rides: \d+ W/.test(ergBrief) && /Start the piece in ErgData/.test(ergBrief),
  "the erg coach brief: PM5 / ErgData setup and watts from your own rides");
await shot("14-erg-brief");
await page.getByRole("button", { name: /Start/ }).click(); await page.waitForTimeout(600);
ok(/Warm-up spin/.test(await page.locator(".coach-label").innerText()) && /W · spin easy/.test(await page.locator(".coach-target").innerText()), "the coach rides it: warm-up spin with a watt target");
await page.getByRole("button", { name: "End session" }).click();
await page.getByRole("button", { name: "End", exact: true }).click(); await page.waitForTimeout(500);
ok(/Coached ride complete/i.test(await text()), "end → ride complete");
await page.getByRole("button", { name: "Close" }).click(); await page.waitForTimeout(300);

// ── 6. run coach ───────────────────────────────────────────────────
console.log("\n6. Run coach");
await go("#run");
await page.getByRole("link", { name: /Coach me/ }).first().click();
await page.waitForTimeout(400);
await page.getByRole("button", { name: /Start/ }).click();
await page.waitForTimeout(600);
const t1 = await page.locator(".coach-time").innerText();
await page.waitForTimeout(1600);
const t2 = await page.locator(".coach-time").innerText();
ok(t1 !== t2, `coach clock runs (${t1} → ${t2})`);
const l1 = await page.locator(".coach-label").innerText();
await page.getByRole("button", { name: "Next step" }).click(); await page.waitForTimeout(300);
const l2 = await page.locator(".coach-label").innerText();
ok(l1 !== l2 || /2 of/i.test(await page.locator(".coach-step-n").innerText()), `Next advances (${l1} → ${l2})`);
await page.getByRole("button", { name: "Pause" }).click(); await page.waitForTimeout(300);
ok(await page.locator(".coach-paused").isVisible(), "pause");
await shot("05-coach");
// state survives a reload
await page.reload(); await page.waitForTimeout(1200);
ok(/step 2 of/i.test(await page.locator(".coach-step-n").innerText()), "coach state survives a reload");
await page.getByRole("button", { name: "Resume" }).click(); await page.waitForTimeout(200);
await page.getByRole("button", { name: "End session" }).click();
await page.getByRole("button", { name: "End", exact: true }).click(); await page.waitForTimeout(500);
ok(/Coached run complete/i.test(await text()), "end → completion card");
await page.getByRole("button", { name: "Close" }).click(); await page.waitForTimeout(300);

// ── 7. CSV backup → restore on a fresh phone ───────────────────────
console.log("\n7. CSV backup and restore");
const countAll = (pg) => pg.evaluate(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const n = (st) => new Promise((r) => { const q = db.transaction(st).objectStore(st).count(); q.onsuccess = () => r(q.result); });
  const plans = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("planEdits"); q.onsuccess = () => r(q.result); });
  const ms = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("measurements"); q.onsuccess = () => r(q.result); });
  const jn = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("journal"); q.onsuccess = () => r(q.result); });
  const ex = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("experiments"); q.onsuccess = () => r(q.result); });
  const hs = await new Promise((r) => { const q = db.transaction("health").objectStore("health").getAll(); q.onsuccess = () => r(q.result); });
  const out = { sets: await n("sets"), activities: await n("activities"), health: await n("health"), measurements: (ms || []).length, plans: Object.keys(plans || {}).filter((k) => plans[k]).sort(),
    journal: Object.keys(jn || {}).length, beds: hs.filter((h) => h.bedAt && h.wakeAt).length,
    experiments: (ex || []).map((e) => `${e.kind}:${e.start}:${Object.keys(e.log || {}).length}`).sort().join(",") };
  db.close(); return out;
});
await go("#settings");
const before7 = await countAll(page);
const [zipDl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV backup" }).click()]);
const zipPath = join(OUT, zipDl.suggestedFilename());
await zipDl.saveAs(zipPath);
ok(/^workout_backup_\d{4}-\d{2}-\d{2}\.zip$/.test(zipDl.suggestedFilename()), `backup file ${zipDl.suggestedFilename()} (a .zip of CSVs where the share sheet isn't available)`);
const { spawnSync } = await import("node:child_process");
const py = spawnSync("python3", ["-c", "import sys,zipfile,csv,io,json; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: len(list(csv.reader(io.StringIO(z.read(n).decode('utf-8'))))) for n in z.namelist()}))", zipPath], { encoding: "utf8" });
if (py.status === 0) {
  const listing = JSON.parse(py.stdout);
  const names = Object.keys(listing).map((n) => n.replace(/_\d{4}-\d{2}-\d{2}\.csv$/, ""));
  ok(["workout_lifts", "workout_activities", "workout_health", "workout_bodyweight", "workout_measurements", "workout_plans", "workout_journal", "workout_experiments"].every((n) => names.includes(n)), `zip opens with Python and holds 8 CSVs (${names.join(", ")})`);
  const rowsOf = (prefix) => listing[Object.keys(listing).find((n) => n.startsWith(prefix))] - 1;
  ok(rowsOf("workout_lifts") === before7.sets && rowsOf("workout_activities") === before7.activities && rowsOf("workout_health") === before7.health,
    `CSV rows match the phone: ${rowsOf("workout_lifts")} sets, ${rowsOf("workout_activities")} activities, ${rowsOf("workout_health")} Health days`);
} else console.log("  · python3 not available — skipped the independent zip check");
const zipText = await readFile(zipPath);
ok(!zipText.includes(Buffer.from("test-secret-not-real")) && !zipText.includes(Buffer.from("ref-1")), "no Strava secret or token in the backup");
await page.waitForTimeout(300);
ok(/Last CSV backup just now/i.test(await text()), "Settings shows when the last backup ran");
await page.locator("#data").scrollIntoViewIfNeeded(); await shot("07-settings");

// a brand-new phone: empty storage, restore from the zip
const ctxR = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "America/New_York", serviceWorkers: "block" });
await ctxR.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
const pR = await ctxR.newPage();
pR.on("pageerror", (e) => errors.push(`pageerror (restore): ${e.message}`));
await pR.goto(`${BASE}#settings`); await pR.waitForTimeout(1000);
const pick = async (paths) => { const [fc] = await Promise.all([pR.waitForEvent("filechooser"), pR.getByRole("button", { name: "Restore from CSV" }).click()]); await fc.setFiles(paths); await pR.waitForTimeout(1500); };
await pick([zipPath]);
const after7 = await countAll(pR);
ok(after7.sets === before7.sets && after7.activities === before7.activities && after7.health === before7.health && after7.measurements === before7.measurements && before7.measurements > 0,
  `restore on an empty phone brings everything back (${after7.sets} sets, ${after7.activities} activities, ${after7.health} Health days, ${after7.measurements} measurement days)`);
ok(before7.plans.every((n) => after7.plans.includes(n)), `plans restored (${after7.plans.join(", ")})`);
ok(after7.journal === before7.journal && before7.journal > 10 && after7.beds === before7.beds && before7.beds > 10, `the journal and bed and wake times come back too (${after7.journal} journal days, ${after7.beds} nights)`);
ok(after7.experiments === before7.experiments && /custom:\d{4}-\d{2}-\d{2}:1/.test(after7.experiments), `experiments and their answers come back (${after7.experiments})`);
await pick([zipPath]);
const again7 = await countAll(pR);
ok(again7.sets === after7.sets && again7.activities === after7.activities && again7.health === after7.health && again7.experiments === after7.experiments, "restoring the same backup twice adds nothing");
// the workbook's Workout Log sheet saved as CSV (its own column names and US dates)
const wbCsv = join(OUT, "Workout Log.csv");
await writeFile(wbCsv, "Date,Workout Name,Exercise,Set #,Reps,Weight (lbs),RPE,Notes,Volume,e1RM\r\n8/3/2026,Upper A,Dumbbell Bench Press,1,10,50,7,,500,66.7\r\n8/3/2026,Upper A,Dumbbell Bench Press,2,9,50,8,\"felt good, slow lower\",450,65\r\n,,,,,,,,,\r\n");
await pick([wbCsv]);
const wb7 = await countAll(pR);
ok(wb7.sets === again7.sets + 2, "a workbook Workout Log CSV imports (2 rows, blank rows skipped)");
await pR.goto(`${BASE}#stats`); await pR.waitForTimeout(1200);
const st7 = (await pR.locator("#app").innerText()).toLowerCase();
ok(st7.includes("best lifts, all time") && st7.includes("volume per week") && st7.includes("recent sessions") && st7.includes("this week so far"), "restored data drives Stats (records, weekly volume, recent sessions, week vs week)");
await ctxR.close();

// one lift's history
await go(`#stats/ex/${encodeURIComponent("dumbbell bench press")}`);
await page.waitForTimeout(700);
const ex7 = await text();
if (!/Every session/i.test(ex7)) console.log("    [debug] exercise page:", ex7.slice(0, 400).replace(/\n+/g, " | "));
ok(/Best e1RM/i.test(ex7) && /Every session/i.test(ex7) && (await page.locator(".chart svg path.line").count()) >= 1, "exercise history page: bests, e1RM chart, every session");
ok(/Next time:/.test(ex7), "exercise page shows the next target from the plan");
await shot("07-exercise");

// ── 7b. plan editor, quick log, set edit ───────────────────────────
console.log("\n7b. Plans, quick log, edits");
const kvGet = (k) => idb(async (k) => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const v = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => r(q.result); });
  db.close(); return v;
}, k);
const setCount = () => idb(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const n = await new Promise((r) => { const q = db.transaction("sets").objectStore("sets").count(); q.onsuccess = () => r(q.result); });
  db.close(); return n;
});
await go("#lift/plans");
const dayName = page.locator(".day-name").first();
await dayName.fill("Upper A · Press, Row & Arms"); await dayName.dispatchEvent("change"); await page.waitForTimeout(900);
const pe = await kvGet("planEdits");
ok(Object.keys(pe["Upper Hypertrophy (Run Block)"] || {})[0] === "Upper A · Press, Row & Arms", "plan editor renames a day");
const before = await setCount();
await go("#lift/quick");
const qName = page.locator(".ac-wrap input").first();
await qName.fill("Hammer Curl"); await qName.dispatchEvent("change");
const qInputs = page.locator(".set-row.ql input");
await qInputs.nth(0).fill("10"); await qInputs.nth(0).dispatchEvent("change");
await qInputs.nth(1).fill("35"); await qInputs.nth(1).dispatchEvent("change");
await page.getByRole("button", { name: "Save", exact: true }).click(); await page.waitForTimeout(500);
ok((await setCount()) === before + 1, "quick log saves a set");
await go(`#log/day/${new Date().toLocaleDateString("en-CA")}`);
await page.locator(".set-chip", { hasText: "35×10" }).first().click(); await page.waitForTimeout(200);
const repsIn = page.locator(".sheet .grid3 input").first();
await repsIn.fill("12");
await page.locator(".sheet").getByRole("button", { name: "Save" }).click(); await page.waitForTimeout(500);
ok(await page.locator(".set-chip", { hasText: "35×12" }).count() === 1, "a logged set can be edited from the day log");
await go("#run/coach/free-easy-35");
ok(/Easy run 35 min/.test(await text()), "recovery swap (easy 35) is coachable");

// Strava sends the code to a browser without the app keys (e.g. Safari): the app shows the code to copy.
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
await ctx2.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
const p2 = await ctx2.newPage();
await p2.goto(`${BASE}?state=wt-strava&code=abc123&scope=read,activity:read_all`);
await p2.waitForTimeout(1200);
ok(/Finish connecting Strava/.test(await p2.locator(".sheet").innerText().catch(() => "")) && /abc123/.test(await p2.locator(".sheet").innerText()), "code-copy fallback when the redirect lands outside the app");
await ctx2.close();

// ── 8. themes ──────────────────────────────────────────────────────
console.log("\n8. Themes");
for (const t of THEMES) {
  await page.evaluate(async (t) => {
    const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
    const s = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("settings"); q.onsuccess = () => r(q.result); });
    await new Promise((r) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put({ ...s, theme: t }, "settings"); tx.oncomplete = r; });
    db.close(); localStorage.setItem("wt.theme", t);
  }, t);
  await page.goto(`${BASE}?theme=${t}#today`); await page.waitForTimeout(900);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok((await page.evaluate(() => document.documentElement.dataset.theme)) === t && bg !== "rgba(0, 0, 0, 0)", `${t}: applied (body ${bg})`);
  ok(await noOverflow(), `${t}: Today fits 390 px`);
  if (SHOTS && ["paper", "carbon", "midnight", "obsidian", "nightshift"].includes(t)) {
    await shot(`06-today-${t}`); await go("#stats"); await page.waitForTimeout(500); await shot(`06-stats-${t}`);
    if (["carbon", "obsidian"].includes(t)) for (const h of ["#lab", "#log"]) { await go(h); await page.waitForTimeout(900); await shot(`06-${h.slice(1)}-${t}`); }
  }
}
// Auto: a light theme by day, a dark one by night, following the system appearance
await page.evaluate(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("workout-tracker"); q.onsuccess = () => r(q.result); });
  const s = await new Promise((r) => { const q = db.transaction("kv").objectStore("kv").get("settings"); q.onsuccess = () => r(q.result); });
  await new Promise((r) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put({ ...s, theme: "auto", themeDay: "paper", themeNight: "obsidian" }, "settings"); tx.oncomplete = r; });
  db.close();
});
await page.emulateMedia({ colorScheme: "dark" });
await page.goto(`${BASE}?auto=1#today`); await page.waitForTimeout(900);
const autoDark = await page.evaluate(() => document.documentElement.dataset.theme);
await page.emulateMedia({ colorScheme: "light" }); await page.waitForTimeout(400);
const autoLight = await page.evaluate(() => document.documentElement.dataset.theme);
ok(autoDark === "obsidian" && autoLight === "paper", `Auto follows the iPhone's appearance, live (dark → ${autoDark}, light → ${autoLight})`);
await go("#settings");
ok(/Follow the iPhone/i.test(await text()) && (await page.locator(".swatch").count()) === 14, "Settings offers 13 themes plus Auto");
await page.setViewportSize({ width: 375, height: 812 });
for (const h of ["#today", "#lift", "#run", "#stats", "#lab", "#log", "#settings", "#lift/plans"]) { await go(h); ok(await noOverflow(), `${h} fits 375 px`); }

// ── 9. offline: the service worker serves the whole app ────────────
console.log("\n9. Offline");
{
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx3.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  const p3 = await ctx3.newPage();
  await p3.goto(`${BASE}#today`);
  await p3.evaluate(() => navigator.serviceWorker.ready);
  await p3.waitForTimeout(800);
  const cached = await p3.evaluate(async () => (await (await caches.open((await caches.keys()).find((k) => k.startsWith("wt-")))).keys()).length);
  ok(cached >= 30, `service worker precached ${cached} files`);
  await ctx3.setOffline(true);
  await p3.reload(); await p3.waitForTimeout(1200);
  ok(/Week \d+|Today/i.test(await p3.locator("#app").innerText()), "app opens offline");
  await p3.goto(`${BASE}?state=wt-strava&code=zzz#run`).catch(() => {}); await p3.waitForTimeout(1000);
  ok(/Run/i.test(await p3.locator(".page-title").first().innerText().catch(() => "")), "navigations with a query string are served from cache");
  const erg = await p3.goto(`${BASE}erg-race/`).then((r) => r?.status() ?? 0).catch(() => -1);
  ok(erg !== 200, "the sibling Erg Race app is left to its own worker");
  await ctx3.close();
}

// ── 10. lifting only: a second phone set up for the lower body & core plan ──
console.log("\n10. Lifting only (a new phone)");
{
  const ctx4 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, timezoneId: "America/New_York",
    hasTouch: true, isMobile: true, serviceWorkers: "block" });
  await ctx4.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  const p4 = await ctx4.newPage();
  p4.on("pageerror", (e) => errors.push(`pageerror (lift only): ${e.message}`));
  p4.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|favicon/.test(m.text())) errors.push(`console (lift only): ${m.text()}`); });
  const go4 = async (h) => { await p4.evaluate((x) => { location.hash = x; }, h); await p4.waitForTimeout(600); };
  const t4 = () => p4.locator("#app").innerText();
  const shot4 = async (name) => { if (SHOTS) await p4.screenshot({ path: join(OUT, `${name}.png`), fullPage: true }); };
  const fits4 = () => p4.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  await p4.goto(`${BASE}#today`); await p4.waitForTimeout(1200);
  ok((await p4.locator(".setup-card").count()) === 1 && /Lower body & core/.test(await t4()) && /Bloomsday run plan/.test(await t4()), "a brand-new phone asks which program Today follows");
  ok(await fits4(), "the setup card fits the phone width");
  await shot4("15-lift-only-setup");
  await p4.locator(".setup-opt", { hasText: "Lower body & core" }).click(); await p4.waitForTimeout(300);
  const on4 = await p4.locator(".sheet .day-chips .chip.on").allInnerTexts();
  ok(on4.join(",") === "Mon,Tue,Thu,Fri", `the lift days default to ${on4.join(", ")}`);
  if (SHOTS) await p4.locator(".sheet").screenshot({ path: join(OUT, "15-lift-only-setup-days.png") });
  await p4.getByRole("button", { name: "Start the plan" }).click(); await p4.waitForTimeout(900);
  const st4 = await p4.evaluate(async () => {
    const { state } = await import(new URL("js/store.js", location.href).href);
    const { kv } = await import(new URL("js/db.js", location.href).href);
    const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const s = state.settings, days = [];
    for (let i = 0; i < 42; i++) { const d = u.addDays(u.today(), i); for (const x of rp.sessionsFor(d)) days.push({ d, dow: u.weekday(d), kind: x.kind, lift: x.lift, sets: x.sets, week: x.week, title: x.title, detail: x.detail, down: x.down }); }
    return { program: s.program, plan: s.liftPlan, liftDays: s.liftDays, start: s.programStart, setup: await kv.get("setup"), days, expectStart: rp.suggestedStart([0, 1, 3, 4]),
      plans: Object.keys(state.planEdits || {}) };
  });
  ok(st4.program === "lift" && st4.plan === "Lower Body & Core" && st4.liftDays.join() === "0,1,3,4" && st4.start === st4.expectStart && st4.setup?.program === "lift",
    `settings: lifting only, ${st4.plan}, Mon/Tue/Thu/Fri, starting ${st4.start}`);
  ok(st4.plans.includes("Lower Body & Core") && st4.plans.includes("Upper Hypertrophy (Run Block)"), "a new phone gets both built-in plans");
  const lifts4 = st4.days.filter((x) => x.kind === "lift");
  ok(st4.days.length > 0 && st4.days.every((x) => x.kind === "lift" && [0, 1, 3, 4].includes(x.dow) && x.d >= st4.start), `only lifts, only on the lift days, none before the start (${lifts4.length} in the next 6 weeks)`);
  ok(lifts4.slice(0, 8).map((x) => x.lift).join("") === "ABCDABCD", `the plan's days run in order (${lifts4.slice(0, 8).map((x) => x.lift).join("")})`);
  const wk4 = (n) => lifts4.filter((x) => x.week === n);
  ok(wk4(1).length && wk4(1).every((x) => x.sets === 2) && wk4(2).length && wk4(2).every((x) => x.sets === 3) && wk4(5).length && wk4(5).every((x) => x.sets === 2 && x.down),
    `week 1 is two sets, week 2 three, week 5 a two-set down week (${[1, 2, 3, 4, 5].map((n) => wk4(n)[0]?.sets ?? "-").join(" ")})`);
  ok(/^Lower A · 2 sets$/.test(lifts4[0].title) && /waist and hips/i.test(lifts4[0].detail) && /waist and hips/i.test(wk4(5)[0].detail), `the first session is “${lifts4[0].title}”, with a tape-measure day to start and in the down week`);

  await go4("#today");
  const td4 = await t4();
  ok((await p4.locator(".setup-card").count()) === 0 && /Lower Body & Core/.test(td4) && !/Bloomsday|husky|Doomsday/i.test(td4), "Today follows the lift plan: no setup card, no run plan, no race");
  ok(await fits4(), "Today (lifting only) fits the phone width");
  ok(!(await p4.locator('.tabbar a[data-tab="run"]').isVisible()) && (await p4.locator(".tabbar a:visible").count()) === 4 && !/Strava/.test(await p4.locator(".pipes").innerText()),
    "no Strava on this phone: no Run tab, no Connect Strava nag; Apple Health stays");
  await shot4("15-lift-only-today-lift");

  await go4("#lift");
  const lf4 = await t4();
  ok(/Glutes, legs and core/.test(lf4) && /Lower A · Glutes & Hamstrings/.test(lf4) && /Barbell Hip Thrust/.test(lf4) && !/Lower A · Lower A/.test(lf4), "Lift: the plan's own description, and Lower A up next");
  ok(/Glutes/.test(lf4) && /Quads/.test(lf4) && /Hamstrings/.test(lf4) && /Core/.test(lf4) && !/Biceps/.test(lf4), "this week's sets track glutes, quads, hamstrings and core");
  ok(await fits4(), "Lift (lifting only) fits the phone width");
  await shot4("15-lift-only-lift");
  await p4.locator(".up-next").getByRole("button", { name: "Start" }).click();
  await p4.waitForFunction(() => location.hash === "#lift/session"); await p4.waitForTimeout(500);
  const ss4 = await p4.evaluate(async () => (await import(new URL("js/store.js", location.href).href)).state.activeSession);
  const ht4 = ss4.exercises.find((e) => e.exercise === "Barbell Hip Thrust"), dbg4 = ss4.exercises.find((e) => e.exercise === "Dead Bug");
  ok(ss4.dayName === "Lower A · Glutes & Hamstrings" && ss4.exercises[0].warm && ht4?.sets.length === 2 && ht4.sets[0].weight === "45" && dbg4?.sets[0].weight === "",
    `the session: ${ss4.exercises.length} exercises, hip thrust ${ht4?.sets.length} × ${ht4?.sets[0].weight}, dead bug at body weight`);
  await shot4("15-lift-only-session");
  await p4.locator(".ex", { hasText: "Side Plank" }).first().locator(".ex-head").click(); await p4.waitForTimeout(250);
  ok(/A1/.test(await t4()) && /A2/.test(await t4()) && /secs/i.test(await p4.locator(".ex", { hasText: "Side Plank" }).first().innerText()), "supersets are tagged and the side plank logs seconds");
  const card4 = (name) => p4.locator(".ex").filter({ has: p4.locator(".ex-name", { hasText: name }) }).first(); // not a card whose note mentions it
  const open4 = async (name) => { const c = card4(name); if (!(await c.evaluate((n) => n.classList.contains("open")))) { await c.locator(".ex-head").click(); await p4.waitForTimeout(200); } return card4(name); };
  const logAll4 = async (name, max = 4) => {
    for (let k = 0; k < max; k++) {
      const card = await open4(name);
      const btn = card.locator(".check-btn:not(.done)");
      if (!(await btn.count())) break;
      await btn.first().click(); await p4.waitForTimeout(250);
    }
  };
  const sess4 = () => p4.evaluate(async () => (await import(new URL("js/store.js", location.href).href)).state.activeSession);
  const planDay4 = (day) => p4.evaluate(async (dn) => (await import(new URL("js/store.js", location.href).href)).activePlans()["Lower Body & Core"][dn].map((it) => it.exercise), day);
  // 2.7: form help
  await (await open4("Barbell Hip Thrust")).locator(".tool-btn", { hasText: "How" }).click(); await p4.waitForTimeout(250);
  const how4 = await p4.locator(".sheet").innerText();
  const demo4 = await p4.locator(".sheet a", { hasText: "Watch a demo" }).getAttribute("href");
  ok((await p4.locator(".sheet .how-cues li").count()) >= 3 && /glutes/i.test(how4) && /youtube\.com\/results\?search_query=Barbell%20Hip%20Thrust/.test(demo4 || ""), "How: form cues, the muscles it works and a demo link");
  if (SHOTS) await p4.locator(".sheet").screenshot({ path: join(OUT, "16-how.png") });
  await p4.locator(".sheet").getByRole("button", { name: "Done" }).click(); await p4.waitForTimeout(200);
  // 2.7: swap for today, the plan untouched
  await (await open4("Dumbbell Reverse Lunge")).locator(".tool-btn", { hasText: "Swap" }).click(); await p4.waitForTimeout(250);
  const opts4 = await p4.locator(".sheet .swap-row strong").allInnerTexts();
  ok(opts4.slice(0, 3).join(" | ") === "Dumbbell Step-Up | Bulgarian Split Squat | Walking Lunge (Dumbbell)" && !opts4.includes("Barbell Hip Thrust"), `Swap offers same-muscle moves first: ${opts4.slice(0, 4).join(", ")}`);
  if (SHOTS) await p4.locator(".sheet").screenshot({ path: join(OUT, "16-swap.png") });
  await p4.locator(".sheet .swap-row", { hasText: "Dumbbell Step-Up" }).click(); await p4.waitForTimeout(400);
  const sw4 = await sess4();
  const at4 = sw4.exercises.findIndex((e) => e.exercise === "Dumbbell Step-Up");
  ok(at4 === 5 && !sw4.exercises.some((e) => e.exercise === "Dumbbell Reverse Lunge") && sw4.exercises[at4].swappedFrom === "Dumbbell Reverse Lunge" && sw4.exercises[at4].sets.length === 2
    && (await planDay4("Lower A · Glutes & Hamstrings")).includes("Dumbbell Reverse Lunge") && /In for Dumbbell Reverse Lunge today/.test(await card4("Dumbbell Step-Up").innerText()),
    "the swap takes the lunge's place for today; the plan keeps the lunge");
  // a swap after a logged set keeps that set and moves the rest
  await logAll4("Dumbbell Romanian Deadlift", 1);
  await (await open4("Dumbbell Romanian Deadlift")).locator(".tool-btn", { hasText: "Swap" }).click(); await p4.waitForTimeout(250);
  ok(/your 1 logged set stays/.test(await p4.locator(".sheet").innerText()), "the swap sheet says the logged set stays");
  await p4.locator(".sheet .swap-row", { hasText: "Barbell Romanian Deadlift" }).click(); await p4.waitForTimeout(400);
  const sw4b = await sess4();
  const rdl4 = sw4b.exercises.findIndex((e) => e.exercise === "Dumbbell Romanian Deadlift"), bb4 = sw4b.exercises[rdl4 + 1];
  ok(sw4b.exercises[rdl4].sets.length === 1 && sw4b.exercises[rdl4].sets[0].done && bb4?.exercise === "Barbell Romanian Deadlift" && bb4.sets.length === 1 && bb4.sets[0].weight === "45" && /^B1 · /.test(bb4.notes),
    `logged set kept; the barbell RDL takes the other set at ${bb4?.sets[0].weight} (20 lb dumbbells × 2.2, on the bar's steps), still B1`);
  await logAll4("Barbell Hip Thrust"); await logAll4("Dead Bug");
  await p4.getByRole("button", { name: "Finish workout" }).click(); await p4.waitForTimeout(500);
  const fin4 = await p4.locator(".sheet").innerText();
  ok(/Workout saved/.test(fin4) && /Glutes/.test(fin4) && /Core/.test(fin4) && !/Biceps/.test(fin4), "the summary shows this week's glute and core sets");
  await p4.getByRole("button", { name: "Done" }).click(); await p4.waitForTimeout(500);
  const ws4 = await p4.evaluate(async () => {
    const { sets } = await import(new URL("js/db.js", location.href).href);
    const a = await import(new URL("js/analytics.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const all = await sets.all();
    return { n: all.length, m: a.muscleSets(all, u.weekStart(u.today()), u.today()) };
  });
  ok(ws4.n === 5 && ws4.m.glutes === 2.5 && ws4.m.hams === 2 && ws4.m.core === 2, `5 sets saved: glutes ${ws4.m.glutes}, hamstrings ${ws4.m.hams} (an RDL plus half of each thrust), core ${ws4.m.core}`);

  // 2.7: a mastered body-weight move offers its next version (today's dead bugs at 8/8, and a session before that)
  await p4.evaluate(async () => {
    const { sets } = await import(new URL("js/db.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const d = u.addDays(u.today(), -9);
    await sets.bulkAdd([1, 2].map((n) => ({ date: d, workoutName: "Lower A · Glutes & Hamstrings", exercise: "Dead Bug", setNum: n, reps: 8, weight: 0, rpe: null, notes: "", synced: 0, loggedAt: Date.parse(`${d}T18:0${n}:00`) })));
    const { startSession } = await import(new URL("js/views/session.js", location.href).href);
    await startSession("Lower Body & Core", "Lower A · Glutes & Hamstrings");
  });
  await p4.waitForFunction(() => location.hash === "#lift/session"); await p4.waitForTimeout(600);
  const lvl4 = await (await open4("Dead Bug")).innerText();
  ok(/Next version: Dead Bug \(Straight Legs\)/.test(lvl4) && /Mastered/.test(lvl4), "dead bug at the top of its range twice: the next version is offered");
  if (SHOTS) await card4("Dead Bug").screenshot({ path: join(OUT, "16-level-up.png") });
  await card4("Dead Bug").getByRole("button", { name: "Move up" }).click(); await p4.waitForTimeout(250);
  await p4.locator(".sheet").getByRole("button", { name: "From now on" }).click(); await p4.waitForTimeout(500);
  const up4 = await sess4(), plan4 = await planDay4("Lower A · Glutes & Hamstrings");
  const nu4 = up4.exercises.find((e) => e.exercise === "Dead Bug (Straight Legs)");
  ok(nu4 && /^A2 · Moved up from Dead Bug\./.test(nu4.notes) && nu4.targetReps === "8 each" && plan4.includes("Dead Bug (Straight Legs)") && !plan4.includes("Dead Bug"),
    "From now on: today's session and the plan both move up to the straight-leg dead bug, still A2");
  await (await open4("Dead Bug (Straight Legs)")).locator(".tool-btn", { hasText: "How" }).click(); await p4.waitForTimeout(250);
  ok(/Versions, easiest first: Dead Bug → Dead Bug \(Straight Legs\) → Dead Bug \(Dumbbell\)/.test(await p4.locator(".sheet").innerText()), "How shows where it sits among the versions");
  await p4.locator(".sheet").getByRole("button", { name: "Done" }).click(); await p4.waitForTimeout(200);

  // 2.7: Apple Health only (no Strava): walks count as load, steps get a goal, and an unbacked-up phone is nudged
  await p4.evaluate(async () => {
    const { health, kv } = await import(new URL("js/db.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const recs = [];
    for (let i = 20; i >= 0; i--) { const walk = i % 3 === 0; recs.push({ date: u.addDays(u.today(), -i), steps: walk ? 11200 : 5400 + (i % 4) * 300, energy: walk ? 640 : 280 + (i % 4) * 25, rhr: 58, hrv: 45 }); }
    await health.bulkPut(recs);
    await kv.set("healthMeta", { at: Date.now(), from: recs[0].date, to: u.today(), days: recs.length, metrics: ["rhr", "hrv", "steps", "energy"] });
    u.emit("data"); // as a Health paste would: drop the cached data
  });
  const ld4 = await p4.evaluate(async () => {
    const { loadAll } = await import(new URL("js/data.js", location.href).href);
    const { trainingContext } = await import(new URL("js/insights.js", location.href).href);
    const { state } = await import(new URL("js/store.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const ctx = trainingContext(await loadAll(), state.settings, u.today(), 30);
    return { fromEnergy: ctx.fromEnergy, walk: ctx.loads.get(u.addDays(u.today(), -3)) || 0, rest: ctx.loads.get(u.addDays(u.today(), -2)) || 0 };
  });
  ok(ld4.fromEnergy && ld4.walk > 25 && ld4.rest < 8, `no Strava: a 640-calorie walking day counts ${Math.round(ld4.walk)} load, an ordinary day ${Math.round(ld4.rest)}`);
  await go4("#today");
  ok((await p4.locator(".steps-card").count()) === 1 && /Pick a daily step goal/.test(await p4.locator(".steps-card").innerText()), "steps but no goal: Today asks for one");
  await p4.locator(".steps-card .chip", { hasText: "8,000" }).click(); await p4.waitForTimeout(600);
  const st4b = await p4.locator(".steps-card").innerText();
  ok(/11\.2k/.test(st4b) && /of 8,000 ✓/.test(st4b) && /This week/.test(st4b) && (await p4.evaluate(async () => (await import(new URL("js/store.js", location.href).href)).state.settings.stepGoal)) === 8000,
    "the goal is set: today's 11,200 steps against 8,000, and this week's days at goal");
  // The week tiles show once the plan is under way: start it a week back for a look, then put it back.
  const start4 = await p4.evaluate(async () => {
    const { state, saveSettings } = await import(new URL("js/store.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const { resetPlanCache } = await import(new URL("js/plans/run-plan.js", location.href).href);
    const was = state.settings.programStart;
    await saveSettings({ programStart: u.addDays(u.weekStart(u.today()), -7) }); resetPlanCache(); u.emit("data");
    return was;
  });
  await go4("#today");
  const tl4 = (await p4.locator(".tiles").allInnerTexts()).join(" ");
  ok(/Steps/.test(tl4) && /kcal a day/.test(tl4) && !/Walks/.test(tl4), "the week tiles show steps and active calories instead of Strava walks and runs");
  await p4.evaluate(async (was) => {
    const { saveSettings } = await import(new URL("js/store.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const { resetPlanCache } = await import(new URL("js/plans/run-plan.js", location.href).href);
    await saveSettings({ programStart: was }); resetPlanCache(); u.emit("data");
  }, start4);
  await go4("#today");
  ok(/never been backed up/.test(await p4.locator(".backup-card").innerText().catch(() => "")), "a phone with history and no backup gets the backup nudge");
  if (SHOTS) { await p4.locator(".steps-card").screenshot({ path: join(OUT, "16-steps.png") }); await p4.locator(".backup-card").screenshot({ path: join(OUT, "16-backup.png") }); }
  await p4.locator(".backup-card").getByRole("button", { name: "Later" }).click(); await p4.waitForTimeout(500);
  ok((await p4.locator(".backup-card").count()) === 0, "Later puts the nudge away for a week");

  await go4("#run");
  const rn4 = await t4();
  ok(!/Race projection|Bloomsday|prescribed/i.test(rn4) && /Recent runs/.test(rn4), "Run: no run plan and no race projection, just your runs");
  await go4("#stats");
  const sx4 = await t4();
  ok(/Lower-body and core hard sets per week/.test(sx4) && !/Form, projected to/.test(sx4) && !/Pull : push/.test(sx4), "Stats: lower-body and core sets, no race-day form, no push:pull");
  ok(/No Strava on this phone: load is your logged lifts plus Apple Health's active calories/.test(sx4), "Stats says where the load comes from without Strava");
  ok(await fits4(), "Stats (lifting only) fits the phone width");
  await go4("#lab");
  ok(!/What if/.test(await p4.locator(".chips-row.jump").innerText().catch(() => "")) && !(await p4.locator("#whatif").count()), "Lab: no race what-if");
  await go4("#body");
  const bd4 = (await p4.locator(".field-label").allInnerTexts()).map((l) => l.toLowerCase());
  ok(["waist (in)", "lower belly (in)", "hips (in)", "thigh (in)"].every((l) => bd4.includes(l)) && !bd4.includes("arm (flexed) (in)"), `Body measures ${bd4.filter((l) => /\(in\)/.test(l)).join(", ")}`);
  await go4("#settings");
  const se4 = await t4();
  ok(/Program/.test(se4) && (await p4.locator("#program .chip.on").first().innerText()) === "Lifting only" && (await p4.locator("#program .day-chips .chip.on").count()) === 4 && !/Goal race/.test(se4),
    "Settings: Program shows lifting only and the four days; no goal race");
  ok(await fits4(), "Settings (lifting only) fits the phone width");
  if (SHOTS) await p4.locator("#program").screenshot({ path: join(OUT, "15-lift-only-settings-program.png") });
  // a fifth day rotates the plan instead of repeating a weekday
  await p4.locator("#program .day-chips .chip", { hasText: "Sat" }).click(); await p4.waitForTimeout(600);
  const rot4 = await p4.evaluate(async () => {
    const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    const { state } = await import(new URL("js/store.js", location.href).href);
    const out = [];
    for (let i = 0; i < 21; i++) for (const x of rp.sessionsFor(u.addDays(state.settings.programStart, i))) out.push(x.lift);
    return out.join("");
  });
  ok(rot4.startsWith("ABCDA") && rot4.length >= 13, `five lift days rotate through the four plan days (${rot4})`);
  await p4.locator("#program .day-chips .chip", { hasText: "Sat" }).click(); await p4.waitForTimeout(400);
  // and back to the run plan
  await p4.locator("#program .chip", { hasText: "Run plan + lifts" }).click(); await p4.waitForTimeout(600);
  const back4 = await p4.evaluate(async () => {
    const { state } = await import(new URL("js/store.js", location.href).href);
    const rp = await import(new URL("js/plans/run-plan.js", location.href).href);
    const u = await import(new URL("js/util.js", location.href).href);
    let runs = 0;
    for (let i = 0; i < 7; i++) runs += rp.sessionsFor(u.addDays(u.today(), i)).filter((x) => x.kind === "run" || x.kind === "race").length;
    return { program: state.settings.program, plan: state.settings.liftPlan, runs };
  });
  await go4("#today");
  ok(back4.program === "run" && back4.plan === "Upper Hypertrophy (Run Block)" && back4.runs > 0 && /Bloomsday/.test(await t4()) && await p4.locator('.tabbar a[data-tab="run"]').isVisible(),
    "switching back brings the run plan, the upper-body lifts and the Run tab");
  await ctx4.close();
}

console.log(`\nErrors in the page: ${errors.length ? "\n  " + errors.join("\n  ") : "none"}`);
ok(errors.length === 0, "no page errors");
await browser.close(); server.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
