// fixtures.mjs — synthetic data for the browser tests. Every number is made up.
// Builds: a v1 database seed, Strava API responses, and a WTH1 Health export.

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min, 0);
const M_PER_MI = 1609.344;

// ── deterministic noise ─────────────────────────────────────────────
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const jitter = (x, frac) => x * (1 + (rnd() * 2 - 1) * frac);

// ── route shapes (Google-encoded polylines) ─────────────────────────
function encodePolyline(pts) {
  const enc = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let out = ""; while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return out + String.fromCharCode(v + 63); };
  let out = "", plat = 0, plng = 0;
  for (const [lat, lng] of pts) { const a = Math.round(lat * 1e5), b = Math.round(lng * 1e5); out += enc(a - plat) + enc(b - plng); plat = a; plng = b; }
  return out;
}
/** A made-up loop near a public landmark (Spokane's Riverfront Park) about `meters` around; the shape varies with k. No random draws. */
function loopRoute(meters, k) {
  const lat0 = 47.6608 + Math.sin(k * 1.7) * 0.004, lng0 = -117.4212 + Math.cos(k * 1.3) * 0.006;
  const R = Math.max(150, meters / (2 * Math.PI)), pts = [];
  for (let i = 0; i <= 48; i++) {
    const th = (i / 48) * 2 * Math.PI, r = R * (1 + 0.28 * Math.sin(3 * th + k) + 0.12 * Math.sin(7 * th + 2 * k));
    pts.push([lat0 + (r * Math.sin(th)) / 111320, lng0 + (r * Math.cos(th) * 1.35) / (111320 * Math.cos((lat0 * Math.PI) / 180))]);
  }
  return encodePolyline(pts);
}

// ── Strava activities ───────────────────────────────────────────────
export function stravaActivities(today = new Date()) {
  const acts = [];
  let id = 16000000000;
  const add = (o) => {
    const start = o.start;
    const localZ = `${iso(start)}T${pad(start.getHours())}:${pad(start.getMinutes())}:00Z`; // Strava's "local with a fake Z"
    acts.push({
      id: ++id, name: o.name, type: o.sport, sport_type: o.sport,
      start_date: start.toISOString().replace(/\.\d+Z$/, "Z"), start_date_local: localZ, timezone: "(GMT-05:00) America/New_York",
      distance: Math.round(o.dist || 0), moving_time: Math.round(o.moving), elapsed_time: Math.round(o.elapsed || o.moving * 1.03),
      total_elevation_gain: o.elev ?? 0, average_heartrate: o.hr ?? null, max_heartrate: o.maxHr ?? (o.hr ? o.hr + 14 : null), has_heartrate: !!o.hr,
      average_speed: o.dist ? o.dist / o.moving : 0, max_speed: o.dist ? (o.dist / o.moving) * 1.5 : 0, average_cadence: o.sport === "Run" ? 81 : null,
      suffer_score: o.suffer ?? null, workout_type: o.workoutType ?? (o.sport === "Run" ? 0 : null), trainer: !!o.trainer, device_name: "Apple Watch Ultra",
      map: { summary_polyline: (o.sport === "Run" || o.sport === "Walk") && !o.trainer ? loopRoute(o.dist || 3000, id % 97) : "" },
      _detail: o.detail || null,
    });
  };
  const start = at(2026, 9, 28);
  for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const day = new Date(d);
    const dow = (day.getDay() + 6) % 7; // Mon=0
    const ds = iso(day);
    // morning husky walk most days
    if (rnd() < 0.9 && !(dow === 1 || dow === 3) || ds === "2026-11-27") add({ name: "Morning Walk", sport: "Walk", start: at(day.getFullYear(), day.getMonth() + 1, day.getDate(), 6, 40), dist: jitter(2900, 0.15), moving: jitter(2100, 0.15), hr: Math.round(jitter(98, 0.05)), elev: 30 });
    if (ds === "2026-10-04") add({ name: "Autumn 5K", sport: "Run", start: at(2026, 10, 4, 9, 0), dist: 5030, moving: 1480, elapsed: 1480, hr: 170, maxHr: 182, elev: 30, suffer: 90, workoutType: 1,
      detail: { best_efforts: [{ name: "1 mile", distance: M_PER_MI, elapsed_time: 462, moving_time: 462 }, { name: "5k", distance: 5000, elapsed_time: 1471, moving_time: 1471 }] } });
    if (ds === "2026-11-26") add({ name: "Holiday 10K", sport: "Run", start: at(2026, 11, 26, 8, 15), dist: 10020, moving: 3310, elapsed: 3315, hr: 168, maxHr: 180, elev: 50, suffer: 160, workoutType: 1,
      detail: { best_efforts: [{ name: "1 mile", distance: M_PER_MI, elapsed_time: 515, moving_time: 515 }, { name: "5k", distance: 5000, elapsed_time: 1650, moving_time: 1650 }, { name: "10k", distance: 10000, elapsed_time: 3305, moving_time: 3305 }] } });
    if (ds >= "2026-11-02" && ds <= "2026-11-24" && (dow === 1 || dow === 3)) add({ name: "Husky run-walk", sport: "Run", start: at(day.getFullYear(), day.getMonth() + 1, day.getDate(), 6, 35), dist: jitter(4300, 0.1), moving: jitter(1900, 0.08), hr: Math.round(jitter(143, 0.03)), elev: 40, suffer: 22 });
    // Easy and long runs get a little faster through the autumn at the same heart rate (fitness building), for the Lab's model.
    const fitter = 1 + 0.003 * Math.round((day - at(2026, 10, 1)) / 86400000);
    if (ds >= "2026-10-06" && ds < "2026-11-01" && (dow === 1 || dow === 3)) add({ name: "Easy run", sport: "Run", start: at(day.getFullYear(), day.getMonth() + 1, day.getDate(), 6, 30), dist: jitter(5200, 0.1) * fitter, moving: jitter(2700, 0.08), hr: Math.round(jitter(149, 0.03)), elev: 45, suffer: 35 });
    if (ds >= "2026-10-10" && ds <= "2026-11-21" && dow === 5) add({ name: ds === "2026-11-21" ? "Threshold 2 × 8" : ds === "2026-11-14" ? "Fartlek 8 × 1" : "Saturday hills", sport: "Run", start: at(day.getFullYear(), day.getMonth() + 1, day.getDate(), 8, 30), dist: jitter(6400, 0.08), moving: jitter(2550, 0.05), hr: Math.round(jitter(156, 0.02)), elev: 70, suffer: 62 });
    if (ds >= "2026-10-11" && ds <= "2026-11-29" && dow === 6 && ds !== "2026-11-29") add({ name: "Sunday long run", sport: "Run", start: at(day.getFullYear(), day.getMonth() + 1, day.getDate(), 8, 0), dist: jitter(8900, 0.06) * fitter, moving: jitter(3050, 0.04), hr: Math.round(jitter(147, 0.02)), elev: 95, suffer: 58 });
    if (ds >= "2026-11-02" && (dow === 0 || dow === 2) && ds <= "2026-11-25") add({ name: "Evening Strength", sport: "WeightTraining", start: at(day.getFullYear(), day.getMonth() + 1, day.getDate(), 19, 30), moving: jitter(2600, 0.1), hr: 112 });
    if (ds >= "2026-11-03" && dow === 1 && ds <= "2026-11-24") add({ name: "BikeErg", sport: "VirtualRide", start: at(day.getFullYear(), day.getMonth() + 1, day.getDate(), 18, 45), dist: jitter(13500, 0.05), moving: 1800, hr: 128, trainer: true });
    if (ds === "2026-11-28") add({ name: "Pilates", sport: "Pilates", start: at(2026, 11, 28, 10, 0), moving: 600, hr: 92 });
  }
  return acts.sort((a, b) => b.start_date.localeCompare(a.start_date));
}

/** /activities/{id} detail: adds laps, mile splits, best efforts. */
export function stravaDetail(a) {
  const d = { ...a, calories: Math.round(a.moving_time / 60 * 11), description: "" };
  delete d._detail;
  if (a.sport_type === "Run") {
    const miles = Math.floor(a.distance / M_PER_MI);
    const spd = a.average_speed;
    d.splits_standard = Array.from({ length: miles }, (_, i) => ({ split: i + 1, distance: M_PER_MI, moving_time: Math.round(M_PER_MI / spd * jitter(1, 0.03)), elapsed_time: Math.round(M_PER_MI / spd * 1.01),
      elevation_difference: Math.round(jitter(4, 2)), average_speed: spd * jitter(1, 0.03), average_grade_adjusted_speed: spd * jitter(1.01, 0.02), average_heartrate: (a.average_heartrate || 140) + i * 0.8 }));
    d.laps = d.splits_standard.map((s, i) => ({ lap_index: i + 1, name: `Lap ${i + 1}`, distance: s.distance, moving_time: s.moving_time, elapsed_time: s.elapsed_time, average_speed: s.average_speed,
      average_heartrate: s.average_heartrate, max_heartrate: Math.round(s.average_heartrate + 6), total_elevation_gain: 10, start_index: i * 100, end_index: i * 100 + 99, average_cadence: 81 }));
    d.best_efforts = a._detail?.best_efforts || (a.distance >= 5000 ? [{ name: "1 mile", distance: M_PER_MI, elapsed_time: Math.round(M_PER_MI / spd * 0.97), moving_time: Math.round(M_PER_MI / spd * 0.97) }] : []);
  }
  return d;
}

/**
 * A strength workout's heart rate: a set every 150 s from the first at 90 s, climbing to ~138 by the set's end
 * (logged 135 s + 150 s·k in), then easing back to ~100 through the rest.
 */
function liftStream(a) {
  const t = [], hr = [];
  for (let sec = 0; sec <= a.moving_time; sec += 5) {
    const ph = ((sec - 90) % 150 + 150) % 150;
    t.push(sec);
    hr.push(sec < 90 ? 98 : Math.round(ph < 45 ? 100 + (ph / 45) * 38 : ph < 75 ? 138 - ((ph - 45) / 30) * 30 : 108 - ((ph - 75) / 75) * 8));
  }
  return { time: { data: t }, heartrate: { data: hr } };
}

/** /activities/{id}/streams?key_by_type=true at 5 s resolution. */
export function stravaStreams(a) {
  if (a.sport_type === "WeightTraining") return liftStream(a);
  const n = Math.max(2, Math.floor(a.moving_time / 5));
  const t = [], dist = [], hr = [], alt = [], v = [], moving = [], cad = [], grade = [];
  let dd = 0;
  const race = a.workout_type === 1;
  for (let i = 0; i < n; i++) {
    const sec = i * 5;
    const frac = i / n;
    const hill = Math.sin(frac * Math.PI * 6) * 12;
    const speed = a.average_speed * (1 - hill / 120) * jitter(1, 0.02);
    dd += speed * 5;
    t.push(sec); dist.push(Math.round(dd * 10) / 10); v.push(Math.round(speed * 100) / 100); alt.push(Math.round((60 + hill) * 10) / 10);
    const base = a.average_heartrate || 140;
    const h = race ? base - 12 + frac * 22 : Math.min(base + 10, base - 8 + Math.min(1, sec / 600) * 10 + hill * 0.35 + frac * 4);
    hr.push(Math.round(h * jitter(1, 0.01))); moving.push(true); cad.push(81); grade.push(Math.round(Math.cos(frac * Math.PI * 6) * 30) / 10);
  }
  return { time: { data: t }, distance: { data: dist }, heartrate: { data: hr }, altitude: { data: alt }, velocity_smooth: { data: v }, moving: { data: moving }, cadence: { data: cad }, grade_smooth: { data: grade } };
}

// ── Apple Health (WTH1 text) ────────────────────────────────────────
export function healthText(today = new Date()) {
  const out = ["WTH1"];
  const dates = [], rhr = [], hrv = [], steps = [], energy = [], stepDates = [];
  for (let i = 44; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i); d.setHours(6, 50, 0, 0);
    dates.push(d.toISOString());
    // after the 10K race: resting HR up ~9, HRV down
    const post = i <= 2;
    rhr.push(post ? [67, 68, 66][i] : Math.round(jitter(58, 0.03)));
    hrv.push(post ? [38, 37, 39][i] : Math.round(jitter(52, 0.08)));
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    stepDates.push(`${day.toLocaleString("en-US", { month: "short" })} ${day.getDate()}, ${day.getFullYear()} at 12:00 AM`);
    steps.push(String(Math.round(jitter(9800, 0.25))));
    energy.push(`${Math.round(jitter(720, 0.2))} kcal`);
  }
  out.push("#rhr.date", ...dates, "#rhr.value", ...rhr.map((x) => `${x}`));
  out.push("#hrv.date", ...dates, "#hrv.value", ...hrv.map((x) => `${x}`));
  const vDates = [], vVals = [], wDates = [], wVals = [], wUnits = [], bf = [];
  [56, 42, 28, 14, 3].forEach((i, k) => { const d = new Date(today); d.setDate(d.getDate() - i); d.setHours(7, 5, 0, 0); vDates.push(d.toISOString()); vVals.push([44.6, 44.9, 45.1, 45.4, 45.6][k]); });
  [40, 30, 20, 10, 2].forEach((i, k) => { const d = new Date(today); d.setDate(d.getDate() - i); d.setHours(6, 45, 0, 0); wDates.push(d.toISOString()); wVals.push([181.2, 180.6, 180.4, 179.8, 179.4][k]); wUnits.push("lb"); bf.push([19.4, 19.2, 19.1, 18.9, 18.8][k]); });
  out.push("#vo2.date", ...vDates, "#vo2.value", ...vVals.map(String));
  out.push("#weight.date", ...wDates, "#weight.value", ...wVals.map(String), "#weight.unit", ...wUnits);
  out.push("#bodyfat.date", ...wDates, "#bodyfat.value", ...bf.map((x) => `${x}%`));
  out.push("#steps.date", ...stepDates, "#steps.value", ...steps);
  out.push("#energy.date", ...stepDates, "#energy.value", ...energy);
  const ss = [], se = [], sv = [];
  for (let i = 20; i >= 0; i--) {
    const night = new Date(today); night.setDate(night.getDate() - i - 1); night.setHours(22, 50, 0, 0);
    let tcur = new Date(night);
    const short = i === 0 ? 0.82 : 1;
    for (const [stage, min] of [["Core", 70], ["Deep", 45], ["Core", 60], ["REM", 30], ["Awake", 6], ["Core", 80], ["REM", 40], ["Deep", 20], ["Core", 55]]) {
      const end = new Date(tcur.getTime() + min * short * 60000);
      ss.push(tcur.toISOString()); se.push(end.toISOString()); sv.push(stage);
      tcur = end;
    }
  }
  out.push("#sleep.start", ...ss, "#sleep.end", ...se, "#sleep.value", ...sv);
  return out.join("\n");
}

// ── a v1 database as the old app left it ───────────────────────────
export function v1Seed() {
  const lib = [
    { name: "Dumbbell Bench Press", primary: "Chest", equipment: "Dumbbell", category: "Compound" },
    { name: "Pendlay Barbell Row", primary: "Back", equipment: "Barbell", category: "Compound" },
    { name: "Seated Dumbbell Shoulder Press", primary: "Shoulders", equipment: "Dumbbell", category: "Compound" },
    { name: "Dumbbell Lateral Raise", primary: "Shoulders", equipment: "Dumbbell", category: "Isolation" },
    { name: "Hammer Curl", primary: "Biceps", equipment: "Dumbbell", category: "Isolation" },
    { name: "Goblet Squat", primary: "Legs", equipment: "Kettlebell", category: "Compound" },
  ];
  const item = (order, exercise, targetSets, targetReps, targetWeight, restSec, notes = "") => ({ order, exercise, targetSets, targetReps, targetWeight, restSec, notes });
  const runnersUpper = {
    "Upper A": [item(1, "Dumbbell Bench Press", "3", "8-10", "60", 90), item(2, "Pendlay Barbell Row", "3", "8-10", "115", 90), item(3, "Dumbbell Lateral Raise", "3", "12-15", "20", 60)],
    "Upper B": [item(1, "Seated Dumbbell Shoulder Press", "3", "8-10", "45", 90), item(2, "Hammer Curl", "3", "10-12", "35", 60)],
  };
  const recentLog = [];
  const sess = (date, name, rows) => rows.forEach(([ex, sets]) => sets.forEach(([w, r, rpe], i) => recentLog.push({ date, exercise: ex, workoutName: name, reps: r, weight: w, rpe, setNum: i + 1, notes: "" })));
  sess("2026-11-02", "Upper A", [["Dumbbell Bench Press", [[55, 10, 7], [55, 10, 8]]], ["Pendlay Barbell Row", [[105, 10, 7], [105, 10, 8]]]]);
  sess("2026-11-04", "Upper B", [["Seated Dumbbell Shoulder Press", [[40, 10, 8], [40, 9, 8.5]]], ["Hammer Curl", [[30, 12, 8], [30, 11, 8.5]]]]);
  sess("2026-11-09", "Upper A", [["Dumbbell Bench Press", [[60, 8, 8], [60, 8, 8], [60, 7, 9]]], ["Pendlay Barbell Row", [[115, 8, 8], [115, 8, 8.5], [115, 7, 9]]], ["Dumbbell Lateral Raise", [[20, 14, 8], [20, 13, 8.5], [20, 12, 9]]]]);
  sess("2026-11-11", "Upper B", [["Seated Dumbbell Shoulder Press", [[45, 8, 8], [45, 8, 8.5], [45, 7, 9]]], ["Hammer Curl", [[35, 10, 8], [35, 10, 8.5], [35, 9, 9]]]]);
  sess("2026-11-16", "Upper A", [["Dumbbell Bench Press", [[60, 9, 8], [60, 9, 8], [60, 8, 9]]], ["Pendlay Barbell Row", [[115, 9, 8], [115, 9, 8.5], [115, 8, 9]]], ["Dumbbell Lateral Raise", [[20, 15, 8], [20, 14, 8.5], [20, 13, 9]]]]);
  sess("2026-11-18", "Upper B", [["Seated Dumbbell Shoulder Press", [[45, 9, 8], [45, 9, 8.5], [45, 8, 9]]], ["Hammer Curl", [[35, 11, 8], [35, 11, 8.5], [35, 10, 9]]]]);
  const snapshot = { generated: "2026-11-20T21:00:00", windowDays: 90, library: lib, plans: { "Runners Upper": runnersUpper },
    recentLog, allTimePRs: [{ exercise: "Pendlay Barbell Row", e1rm: 145.7, weight: 115, reps: 8, date: "2026-11-16" }] };
  // Sets the v1 app logged itself: Nov 23 evening (UTC date bug → stamped Nov 24) — not yet exported.
  const eve = new Date(2026, 10, 23, 20, 15).getTime();
  const v1sets = [
    { date: "2026-11-24", workoutName: "Upper A", exercise: "Dumbbell Bench Press", setNum: 1, reps: 10, weight: 60, rpe: 8, notes: "", synced: 0, loggedAt: eve },
    { date: "2026-11-24", workoutName: "Upper A", exercise: "Dumbbell Bench Press", setNum: 2, reps: 9, weight: 60, rpe: 8.5, notes: "", synced: 0, loggedAt: eve + 180000 },
    { date: "2026-11-24", workoutName: "Upper A", exercise: "Pendlay Barbell Row", setNum: 1, reps: 10, weight: 115, rpe: 8, notes: "", synced: 0, loggedAt: eve + 360000, pr: 1 },
    // exported already (synced) with the UTC date — must stay as-is to match the workbook
    { date: "2026-11-19", workoutName: "Upper B", exercise: "Hammer Curl", setNum: 4, reps: 12, weight: 35, rpe: 9, notes: "", synced: 1, loggedAt: new Date(2026, 10, 18, 21, 30).getTime() },
  ];
  const seeded = recentLog.map((r) => ({ ...r, synced: 1, fromSnapshot: 1, loggedAt: new Date(`${r.date}T12:00:00`).getTime() }));
  return {
    sets: [...seeded, ...v1sets],
    kv: {
      settings: { theme: "paper", weightIncrement: 5, repIncrement: 1, defaultRPE: "", restAdjust: 0, units: "lbs", haptic: "on" },
      snapshot,
      planEdits: { "Runners Upper": runnersUpper, "Old PPL": null },
      bodyWeights: [{ date: "2026-11-02", weight: 181.0, synced: 1 }, { date: "2026-11-23", weight: 180.0, synced: 0 }],
      activeSession: { planName: "Runners Upper", dayName: "Upper B", date: "2026-11-28", startedAt: Date.now() - 600000, notes: "",
        exercises: runnersUpper["Upper B"].map((e, i) => ({ ...e, open: i === 0, sets: [{ reps: "8", weight: "45", rpe: "", done: i === 0 }, { reps: "", weight: "", rpe: "", done: false }] })) },
      strava: { clientId: "123456", clientSecret: "test-secret-not-real" },
    },
  };
}
