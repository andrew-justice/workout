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
const THEMES = ["paper", "carbon", "forest", "iron", "midnight", "amber", "crimson", "slate"];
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
ok(dbState.version === 2, `database upgraded in place to v2 (stores: ${dbState.stores.join(", ")})`);
ok(dbState.sets.length === seed.sets.length, `all ${seed.sets.length} v1 sets kept`);
const eve = dbState.sets.filter((s) => s.loggedAt === new Date(2026, 10, 23, 20, 15).getTime() || s.dateRepairedFrom);
ok(eve.length >= 1 && eve.every((s) => s.date === "2026-11-23"), "unsynced evening sets re-dated from the UTC day (11/24) to the local day (11/23)");
ok(dbState.sets.find((s) => s.synced === 1 && !s.fromSnapshot)?.date === "2026-11-19", "already-exported sets keep their workbook date");
ok(dbState.planEdits["Runners Upper"] && dbState.planEdits["Upper Hypertrophy (Run Block)"] && dbState.planEdits["Old PPL"] === null, "existing plans kept, deleted plan stays deleted, new hypertrophy plan added");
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
await page.getByRole("button", { name: "Finish workout" }).click();
await page.waitForTimeout(400);
ok(/Workout saved/i.test(await page.locator(".sheet").innerText()), "finish shows the summary");
await page.getByRole("button", { name: "Done" }).click();
await page.waitForTimeout(400);
ok((await countSession()) === 2, "two sets saved for the session");
const dayTxt = await (async () => { await go(`#log/day/${new Date().toLocaleDateString("en-CA")}`); return text(); })();
ok(/Dumbbell Bench Press/.test(dayTxt) && /Pendlay/.test(dayTxt), "the day log lists the new sets");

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
  const out = { sets: await n("sets"), activities: await n("activities"), health: await n("health"), plans: Object.keys(plans || {}).filter((k) => plans[k]).sort() };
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
  ok(["workout_lifts", "workout_activities", "workout_health", "workout_bodyweight", "workout_plans"].every((n) => names.includes(n)), `zip opens with Python and holds 5 CSVs (${names.join(", ")})`);
  const rowsOf = (prefix) => listing[Object.keys(listing).find((n) => n.startsWith(prefix))] - 1;
  ok(rowsOf("workout_lifts") === before7.sets && rowsOf("workout_activities") === before7.activities && rowsOf("workout_health") === before7.health,
    `CSV rows match the phone: ${rowsOf("workout_lifts")} sets, ${rowsOf("workout_activities")} activities, ${rowsOf("workout_health")} Health days`);
} else console.log("  · python3 not available — skipped the independent zip check");
const zipText = await readFile(zipPath);
ok(!zipText.includes(Buffer.from("test-secret-not-real")) && !zipText.includes(Buffer.from("ref-1")), "no Strava secret or token in the backup");
await page.waitForTimeout(300);
ok(/Last backup just now/i.test(await text()), "Settings shows when the last backup ran");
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
ok(after7.sets === before7.sets && after7.activities === before7.activities && after7.health === before7.health,
  `restore on an empty phone brings everything back (${after7.sets} sets, ${after7.activities} activities, ${after7.health} Health days)`);
ok(before7.plans.every((n) => after7.plans.includes(n)), `plans restored (${after7.plans.join(", ")})`);
await pick([zipPath]);
const again7 = await countAll(pR);
ok(again7.sets === after7.sets && again7.activities === after7.activities && again7.health === after7.health, "restoring the same backup twice adds nothing");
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
  if (SHOTS && ["paper", "carbon", "midnight"].includes(t)) { await shot(`06-today-${t}`); await go("#stats"); await page.waitForTimeout(500); await shot(`06-stats-${t}`); }
}
await page.setViewportSize({ width: 375, height: 812 });
for (const h of ["#today", "#lift", "#run", "#stats", "#log", "#settings", "#lift/plans"]) { await go(h); ok(await noOverflow(), `${h} fits 375 px`); }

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

console.log(`\nErrors in the page: ${errors.length ? "\n  " + errors.join("\n  ") : "none"}`);
ok(errors.length === 0, "no page errors");
await browser.close(); server.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
