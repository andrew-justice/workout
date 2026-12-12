// backup.js — everything lives in the app; this is the optional CSV backup and restore.
// Export: one CSV per kind of data (lifts, activities, Health days, body weight, measurements, plans, journal, experiments), shared
// together so iOS can "Save to Files" in one go; a .zip of the same CSVs where sharing isn't there.
// Restore: pick any of those CSVs (or the .zip, or a workbook "Workout Log" sheet saved as CSV);
// it adds what's missing and never duplicates.
import { el, toast, emit, today, round } from "./util.js";
import { sets as setsDB, activities as actDB, health as healthDB, kv } from "./db.js";
import { state, savePlans } from "./store.js";
import { e1rm } from "./analytics.js";
import { toCsv, csvObjects, zipFiles, unzipCsv } from "./csv.js";

const M_PER_MI = 1609.344, FT_PER_M = 3.28084;
const num = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : null; };
const iso = (d) => { const s = String(d || "").trim(); const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/) || s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  if (s.includes("/")) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return `${y}-${String(m[1]).padStart(2, "0")}-${String(m[2]).padStart(2, "0")}`; }
  return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`; };
const paceTxt = (secPerMi) => (secPerMi > 0 && secPerMi < 3600 ? `${Math.floor(secPerMi / 60)}:${String(Math.round(secPerMi % 60)).padStart(2, "0")}` : "");
/** "2026-11-28 22:50" → ms (local time), or null. */
const stampMs = (v) => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null; };
const localStamp = (ms) => { if (!ms) return ""; const d = new Date(ms); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

// ── export ─────────────────────────────────────────────────────────
export async function buildCsvFiles() {
  const d = today();
  const [allSets, acts, days, bw, ms, journal, exps] = await Promise.all([setsDB.all(), actDB.all(), healthDB.all(), kv.get("bodyWeights"), kv.get("measurements"), kv.get("journal"), kv.get("experiments")]);
  const files = [];

  const lifts = allSets.filter((s) => s.exercise).sort((a, b) => a.date.localeCompare(b.date) || (a.loggedAt || 0) - (b.loggedAt || 0) || (a.setNum || 0) - (b.setNum || 0));
  files.push({ name: `workout_lifts_${d}.csv`, text: toCsv(
    ["Date", "Workout", "Exercise", "Set", "Reps", "Weight (lb)", "RPE", "Notes", "e1RM (lb)", "PR", "Logged at"],
    lifts.map((s) => [s.date, s.workoutName || "", s.exercise, s.setNum || 1, s.reps ?? "", s.weight ?? "", s.rpe ?? "", s.notes || "",
      e1rm(s.weight, s.reps) ? round(e1rm(s.weight, s.reps), 1) : "", s.pr ? (s.prKind || "yes") : "", localStamp(s.loggedAt)])) });

  const actsSorted = acts.slice().sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  files.push({ name: `workout_activities_${d}.csv`, text: toCsv(
    ["Activity ID", "Date", "Start", "Name", "Sport", "Distance (mi)", "Moving", "Pace (/mi)", "Avg HR", "Max HR", "Elevation gain (ft)", "Cadence (spm)",
      "Relative effort", "Calories", "Race", "Device", "Distance (m)", "Moving (s)", "Elapsed (s)", "Elevation gain (m)", "Avg speed (m/s)"],
    actsSorted.map((a) => {
      const mi = a.distance / M_PER_MI;
      const run = ["Run", "TrailRun", "VirtualRun", "Walk", "Hike"].includes(a.sport);
      return [a.id, a.date, (a.start || "").replace("T", " ").slice(0, 16), a.name, a.sport, a.distance ? round(mi, 2) : "",
        `${Math.floor(a.moving / 60)}:${String(Math.round(a.moving % 60)).padStart(2, "0")}`, run && a.distance ? paceTxt(a.moving / mi) : "",
        a.avgHr != null ? Math.round(a.avgHr) : "", a.maxHr != null ? Math.round(a.maxHr) : "", a.elev ? Math.round(a.elev * FT_PER_M) : "",
        a.cadence && run ? Math.round(a.cadence * 2) : "", a.suffer ?? "", a.calories ?? "", a.workoutType === 1 ? "yes" : "", a.device || "",
        Math.round(a.distance || 0), a.moving || 0, a.elapsed || 0, round(a.elev || 0, 1), round(a.avgSpeed || 0, 3)];
    })) });

  const daysSorted = days.slice().sort((a, b) => a.date.localeCompare(b.date));
  files.push({ name: `workout_health_${d}.csv`, text: toCsv(
    ["Date", "Resting HR", "HRV (ms)", "VO2 max", "Weight (lb)", "Body fat (%)", "Lean mass (lb)", "Steps", "Active energy (kcal)",
      "Sleep (min)", "Deep (min)", "REM (min)", "Core (min)", "Awake (min)", "Respiratory rate", "Wrist temperature", "Cardio recovery", "Bedtime", "Wake time"],
    daysSorted.map((h) => [h.date, h.rhr ?? "", h.hrv ?? "", h.vo2 ?? "", h.weight != null ? round(h.weight, 1) : "", h.bodyfat ?? "", h.lean != null ? round(h.lean, 1) : "",
      h.steps ?? "", h.energy ?? "", h.sleepMin ?? "", h.deepMin ?? "", h.remMin ?? "", h.coreMin ?? "", h.awakeMin ?? "", h.resp ?? "", h.wtemp ?? "", h.hrr ?? "",
      localStamp(h.bedAt), localStamp(h.wakeAt)])) });

  files.push({ name: `workout_bodyweight_${d}.csv`, text: toCsv(["Date", "Body weight (lb)"],
    (bw || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map((e) => [e.date, e.weight])) });

  files.push({ name: `workout_measurements_${d}.csv`, text: toCsv(["Date", "Shoulders (in)", "Chest (in)", "Arm flexed (in)", "Waist (in)", "Lower belly (in)", "Hips (in)", "Thigh (in)"],
    (ms || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map((m) => [m.date, m.shoulders ?? "", m.chest ?? "", m.arm ?? "", m.waist ?? "", m.lowbelly ?? "", m.hips ?? "", m.thigh ?? ""])) });

  const planRows = [];
  for (const [plan, daysObj] of Object.entries(state.planEdits || {})) {
    if (!daysObj) continue;
    for (const [day, items] of Object.entries(daysObj)) for (const it of items || []) {
      planRows.push([plan, day, it.order ?? "", it.exercise || "", it.targetSets ?? "", it.targetReps ?? "", it.targetWeight ?? "", it.restSec ?? "", it.notes || ""]);
    }
  }
  files.push({ name: `workout_plans_${d}.csv`, text: toCsv(["Plan", "Day", "Order", "Exercise", "Sets", "Reps", "Weight", "Rest (s)", "Notes"], planRows) });
  const jRows = Object.entries(journal || {}).sort((a, b) => a[0].localeCompare(b[0])).map(([date, tags]) => [date, (tags || []).join(";")]);
  files.push({ name: `workout_journal_${d}.csv`, text: toCsv(["Date", "Journal tags"], jRows) });
  // Experiments (2.5): a row for each one, then a row per day you answered.
  const eRows = [];
  for (const e of exps || []) {
    const base = [e.id, e.kind, e.title || "", e.on || "", (e.metrics || []).join(";"), e.start, e.end, e.stopped || ""];
    eRows.push([...base, "", ""]);
    for (const [date, v] of Object.entries(e.log || {}).sort((a, b) => a[0].localeCompare(b[0]))) eRows.push([...base, date, v.did ? "yes" : "no"]);
  }
  files.push({ name: `workout_experiments_${d}.csv`, text: toCsv(["Experiment ID", "Kind", "Title", "On", "Measures", "Start", "End", "Stopped", "Date", "Answer"], eRows) });
  return { files, counts: { sets: lifts.length, activities: acts.length, health: days.length, bodyweight: (bw || []).length, measurements: (ms || []).length, plans: Object.values(state.planEdits || {}).filter(Boolean).length, journal: jRows.length, experiments: (exps || []).length } };
}

export async function exportCsvBackup() {
  const { files, counts } = await buildCsvFiles();
  const asFiles = files.map((f) => new File([f.text], f.name, { type: "text/csv" }));
  let how = "downloaded";
  if (navigator.canShare && navigator.canShare({ files: asFiles })) {
    try { await navigator.share({ files: asFiles, title: `Workout backup ${today()}` }); how = "shared"; }
    catch (e) { if (e?.name === "AbortError") return null; how = "downloaded"; }
  }
  if (how === "downloaded") {
    const url = URL.createObjectURL(zipFiles(files));
    const a = el("a", { href: url, download: `workout_backup_${today()}.zip` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  await kv.set("backupMeta", { at: Date.now(), ...counts });
  emit("data");
  toast(how === "shared" ? "Choose “Save to Files” and pick a folder, e.g. OneDrive" : "Backup saved as a .zip of CSV files", 4000);
  return { files, counts };
}

// ── restore ────────────────────────────────────────────────────────
function kindOf(header) {
  const h = new Set(header);
  if (h.has("activity id")) return "activities";
  if (h.has("plan") && h.has("day") && h.has("exercise")) return "plans";
  if (h.has("exercise") && (h.has("reps") || h.has("weight lb") || h.has("weight lbs"))) return "lifts";
  if (h.has("resting hr") || h.has("hrv ms") || h.has("sleep min") || h.has("vo2 max")) return "health";
  if (h.has("body weight lb") || h.has("body weight lbs")) return "bodyweight";
  if (h.has("shoulders in") || h.has("waist in") || h.has("arm flexed in") || h.has("hips in")) return "measurements";
  if (h.has("journal tags")) return "journal";
  if (h.has("experiment id")) return "experiments";
  return null;
}

async function restoreLifts(items) {
  const existing = await setsDB.all();
  const key = (date, ex, n, reps, w) => `${date}|${String(ex).trim().toLowerCase()}|${n}|${+reps || 0}|${+w || 0}`;
  const have = new Set(existing.map((s) => key(s.date, s.exercise, s.setNum || 1, s.reps, s.weight)));
  const add = [];
  let skipped = 0;
  for (const r of items) {
    const date = iso(r.date), ex = r.exercise;
    if (!date || !ex) continue;
    const n = parseInt(r.set || r["set #"] || r["set number"], 10) || 1;
    const reps = num(r.reps), w = num(r["weight lb"] ?? r["weight lbs"] ?? r.weight) ?? 0;
    const k = key(date, ex, n, reps, w);
    if (have.has(k)) { skipped++; continue; }
    have.add(k);
    const pr = String(r.pr || "").trim().toLowerCase();
    const stamp = r["logged at"] ? Date.parse(r["logged at"].replace(" ", "T")) : NaN;
    add.push({ date, workoutName: r.workout || r["workout name"] || "", exercise: ex.trim(), setNum: n, reps: reps ?? 0, weight: w, rpe: num(r.rpe),
      notes: r.notes || "", synced: 1, restored: 1, loggedAt: isFinite(stamp) ? stamp : new Date(`${date}T12:00:00`).getTime(),
      ...(pr && pr !== "no" ? { pr: 1, prKind: pr === "reps" ? "reps" : "e1RM" } : {}) });
  }
  if (add.length) await setsDB.bulkAdd(add);
  return { added: add.length, skipped };
}

async function restoreHealth(items) {
  const existing = new Map((await healthDB.all()).map((r) => [r.date, r]));
  const out = [];
  for (const r of items) {
    const date = iso(r.date); if (!date) continue;
    const vals = { rhr: num(r["resting hr"]), hrv: num(r["hrv ms"]), vo2: num(r["vo2 max"]), weight: num(r["weight lb"]), bodyfat: num(r["body fat %"]),
      lean: num(r["lean mass lb"]), steps: num(r.steps), energy: num(r["active energy kcal"]), sleepMin: num(r["sleep min"]), deepMin: num(r["deep min"]),
      remMin: num(r["rem min"]), coreMin: num(r["core min"]), awakeMin: num(r["awake min"]), resp: num(r["respiratory rate"]), wtemp: num(r["wrist temperature"]),
      hrr: num(r["cardio recovery"]), bedAt: stampMs(r.bedtime), wakeAt: stampMs(r["wake time"]) };
    const merged = { ...(existing.get(date) || { date }) };
    for (const [k, v] of Object.entries(vals)) if (v != null && merged[k] == null) merged[k] = v;
    out.push(merged);
  }
  if (out.length) await healthDB.bulkPut(out);
  return { added: out.filter((r) => !existing.has(r.date)).length, skipped: out.filter((r) => existing.has(r.date)).length };
}

async function restoreBodyweight(items) {
  const all = (await kv.get("bodyWeights")) || [];
  const have = new Set(all.map((e) => e.date));
  let added = 0;
  for (const r of items) {
    const date = iso(r.date), w = num(r["body weight lb"] ?? r["body weight lbs"]);
    if (!date || w == null || have.has(date)) continue;
    all.push({ date, weight: w, synced: 1 }); have.add(date); added++;
  }
  await kv.set("bodyWeights", all);
  return { added, skipped: items.length - added };
}

async function restoreJournal(items) {
  const all = (await kv.get("journal")) || {};
  let added = 0;
  for (const r of items) {
    const date = iso(r.date);
    if (!date || all[date]) continue;
    all[date] = String(r["journal tags"] || "").split(";").map((t) => t.trim()).filter(Boolean);
    added++;
  }
  await kv.set("journal", all);
  return { added, skipped: items.length - added };
}

/** Experiments: new ones are added whole; for one already here, only answers it doesn't have. */
async function restoreExperiments(items) {
  const list = (await kv.get("experiments")) || [];
  const byId = new Map(list.map((e) => [e.id, e]));
  let added = 0;
  for (const r of items) {
    const id = String(r["experiment id"] || "").trim(), start = iso(r.start), end = iso(r.end);
    if (!id || !start || !end) continue;
    let e = byId.get(id);
    if (!e) {
      e = { id, kind: r.kind || "custom", start, end, log: {} };
      if (r.title) e.title = r.title;
      if (r.on) e.on = r.on;
      if (r.measures) e.metrics = String(r.measures).split(";").filter(Boolean);
      if (iso(r.stopped)) e.stopped = iso(r.stopped);
      if (e.kind === "custom") Object.assign(e, { ask: `${e.title}?`, a: "Did it", b: "Didn't", doA: `${e.title}.`, doB: "Skip it." });
      byId.set(id, e); list.push(e); added++;
    }
    const date = iso(r.date), ans = String(r.answer || "").toLowerCase();
    if (date && (ans === "yes" || ans === "no") && !e.log[date]) e.log[date] = { did: ans === "yes" };
  }
  await kv.set("experiments", list);
  return { added, skipped: 0 };
}

async function restoreMeasurements(items) {
  const all = (await kv.get("measurements")) || [];
  const have = new Set(all.map((e) => e.date));
  let added = 0;
  for (const r of items) {
    const date = iso(r.date);
    if (!date || have.has(date)) continue;
    const rec = { date, shoulders: num(r["shoulders in"]), chest: num(r["chest in"]), arm: num(r["arm flexed in"]), waist: num(r["waist in"]),
      lowbelly: num(r["lower belly in"]), hips: num(r["hips in"]), thigh: num(r["thigh in"]) };
    for (const k of Object.keys(rec)) if (rec[k] == null) delete rec[k];
    if (Object.keys(rec).length < 2) continue;
    all.push(rec); have.add(date); added++;
  }
  await kv.set("measurements", all);
  return { added, skipped: items.length - added };
}

async function restoreActivities(items) {
  const existing = new Set((await actDB.all()).map((a) => a.id));
  const add = [];
  for (const r of items) {
    const id = String(r["activity id"] || "").trim();
    if (!id || existing.has(id)) continue;
    const date = iso(r.date); if (!date) continue;
    const startRaw = (r.start || date).replace(" ", "T");
    const distance = num(r["distance m"]) ?? (num(r["distance mi"]) || 0) * M_PER_MI;
    const moving = num(r["moving s"]) ?? 0;
    const cad = num(r["cadence spm"]);
    add.push({ id, name: r.name || "", sport: r.sport || "Workout", start: startRaw.length === 10 ? `${startRaw}T00:00:00` : `${startRaw}:00`.slice(0, 19), date,
      startEpoch: Math.floor(Date.parse(startRaw) / 1000) || null, distance, moving, elapsed: num(r["elapsed s"]) ?? moving,
      elev: num(r["elevation gain m"]) ?? (num(r["elevation gain ft"]) || 0) / FT_PER_M, avgHr: num(r["avg hr"]), maxHr: num(r["max hr"]), hasHr: num(r["avg hr"]) != null,
      avgSpeed: num(r["avg speed m s"]) ?? (moving ? distance / moving : 0), maxSpeed: 0, cadence: cad ? cad / 2 : null, watts: null,
      suffer: num(r["relative effort"]), workoutType: /^y/i.test(r.race || "") ? 1 : null, trainer: false, device: r.device || "", calories: num(r.calories),
      syncedAt: Date.now(), restored: 1 });
    existing.add(id);
  }
  if (add.length) await actDB.bulkPut(add);
  return { added: add.length, skipped: items.length - add.length };
}

async function restorePlans(items) {
  const plans = {};
  for (const r of items) {
    if (!r.plan || !r.day || !r.exercise) continue;
    ((plans[r.plan] ||= {})[r.day] ||= []).push({ order: parseInt(r.order, 10) || 0, exercise: r.exercise, targetSets: r.sets || "3", targetReps: r.reps || "",
      targetWeight: r.weight || "", restSec: parseInt(r["rest s"], 10) || 0, notes: r.notes || "" });
  }
  state.planEdits ||= {};
  let added = 0, replaced = 0;
  for (const [name, days] of Object.entries(plans)) { state.planEdits[name] ? replaced++ : added++; state.planEdits[name] = days; }
  if (added || replaced) await savePlans();
  return { added, skipped: 0, replaced };
}

/** files: File[] (CSV or .zip). Returns a summary per kind. */
export async function restoreFromFiles(files) {
  const texts = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || f.type === "application/zip") texts.push(...await unzipCsv(f));
    else texts.push({ name: f.name, text: await f.text() });
  }
  const summary = {};
  const unknown = [];
  for (const t of texts) {
    const { header, items } = csvObjects(t.text);
    const kind = kindOf(header);
    if (!kind) { unknown.push(t.name); continue; }
    const fn = { lifts: restoreLifts, health: restoreHealth, bodyweight: restoreBodyweight, measurements: restoreMeasurements, activities: restoreActivities, plans: restorePlans, journal: restoreJournal, experiments: restoreExperiments }[kind];
    const r = await fn(items);
    const s = (summary[kind] ||= { added: 0, skipped: 0, replaced: 0 });
    s.added += r.added; s.skipped += r.skipped; s.replaced += r.replaced || 0;
  }
  emit("data");
  return { summary, unknown };
}

export function describeRestore({ summary, unknown }) {
  const label = { lifts: "sets", activities: "activities", health: "Health days", bodyweight: "weigh-ins", measurements: "measurement days", plans: "plans", journal: "journal days", experiments: "experiments" };
  const parts = Object.entries(summary).map(([k, s]) => `${s.added + (s.replaced || 0)} ${label[k]}${s.skipped ? ` (${s.skipped} already here)` : ""}`);
  return parts.length ? `Restored ${parts.join(" · ")}${unknown.length ? ` · skipped ${unknown.length} unknown file${unknown.length > 1 ? "s" : ""}` : ""}`
    : "No Workout data found in those files";
}
