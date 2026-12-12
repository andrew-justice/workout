// run-plan.js — the Husky-to-Bloomsday plan (Nov 2, 2026 → Sun May 2, 2027),
// transcribed from the plan PDF so the app can coach day by day.
// Wording follows the neighborhood-loop revision: easy/long runs are governed by
// HR ≤ 145 (walk the steep climbs), harder sessions by effort and HR, not pace.

import { weekStart, daysBetween, weekday, addDays, today } from "../util.js";
import { state, activePlans } from "../store.js";
import { PLAN_META } from "./lift-plans.js";

export const PLAN = { name: "Husky to Bloomsday", start: "2026-11-02", race: "2027-05-02" };

const mmss = (m, s) => m * 60 + s;
// Table C (sec/mile)
export const KPACE = { 12: [mmss(8, 20), mmss(8, 30)], 1: [mmss(8, 10), mmss(8, 20)], 2: [mmss(8, 0), mmss(8, 10)], 3: [mmss(7, 50), mmss(8, 0)] };
export const THR = { 11: [mmss(8, 55), mmss(9, 10)], 12: [mmss(8, 55), mmss(9, 5)], 1: [mmss(8, 50), mmss(9, 0)], 2: [mmss(8, 45), mmss(8, 55)], 3: [mmss(8, 40), mmss(8, 50)] };

const p = (sec) => { const m = Math.floor(sec / 60), s = Math.round(sec % 60); return `${m}:${String(s).padStart(2, "0")}`; };
const prange = ([lo, hi]) => `${p(lo)}–${p(hi)}`;
const cap = () => state.settings.easyCap || 145;
const thr = () => `${state.settings.thrLo}–${state.settings.thrHi}`;
const k5 = () => `${state.settings.k5Lo}–${state.settings.k5Hi}`;

// ── step builders (live coach) ─────────────────────────────────────
const step = (label, kind, sec, target = "", cue = "") => ({ label, kind, sec, target, cue: cue || label });
const walk = (sec, label = "Walk") => step(label, "walk", sec, "Brisk walk", label);
const easy = (sec, label = "Easy") => step(label, "easy", sec, `HR ≤${cap()}`, `${label}. Heart rate under ${cap()}.`);
const open = (label, kind = "walk") => step(label, kind, null, "Tap Next when done", label);
function strideSteps(n = 4) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push(step(`Stride ${i}/${n}`, "work", 20, "Fast but relaxed · quick steps", `Stride ${i}. Fast and relaxed.`));
    out.push(step("Walk back", "rec", 40, "Easy", "Easy"));
  }
  return out;
}
function reps(n, work, rec, { lastRec = false } = {}) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push({ ...work(i, n) });
    if (i < n || lastRec) out.push({ ...rec(i, n) });
  }
  return out;
}

// ── session builders (mirror the plan's Python helpers) ────────────
const S = (o) => ({ optional: false, key: false, slot: "ANY", mins: 0, run: 0, steps: null, ...o });
const DOG = "hands-free leash";

function liftA(sets = 3, note = "") {
  return S({ kind: "lift", lift: "A", sets, slot: "PM", mins: sets === 3 ? 42 : 32,
    title: `Lift A · ${sets} sets`, detail: `Upper A · press & row. 5 min easy row to warm up. 1–3 reps in reserve.${note}` });
}
function liftB(sets = 3, note = "") {
  return S({ kind: "lift", lift: "B", sets, slot: "PM", mins: sets === 3 ? 42 : 32,
    title: `Lift B · ${sets} sets`, detail: `Upper B · delts & arms. 5 min easy bike to warm up. 1–3 reps in reserve.${note}` });
}
function easyErg(m, note = "") {
  return S({ kind: "erg", slot: "PM", mins: m, optional: true, title: `Easy erg ${m} min`,
    detail: `BikeErg 100–115 W, 85–95 rpm, or RowErg 18–22 spm, conversational. HR ≤${cap()} either way. Skip it if the day was long.${note}` });
}
function dogRW(n, run, wlk, note = "") {
  return S({ kind: "run", type: "rw", slot: "AM", mins: 5 + n * (run + wlk) + 3, run: n * run,
    title: `Husky run-walk ${n} × (${run} run / ${wlk} walk)`,
    detail: `5 min brisk walk → ${n} × (${run} min easy run / ${wlk} min walk) → walk home. HR ≤${cap()} on the runs. ${DOG}.${note}`,
    steps: [walk(300, "Warm-up walk"), ...reps(n,
      (i) => step(`Run ${i}/${n}`, "easy", run * 60, `HR ≤${cap()}`, `Run ${i} of ${n}. Easy.`),
      () => walk(wlk * 60, "Walk")), open("Walk home")] });
}
function dogEasy(m, strides = 0, note = "") {
  const st = [walk(300, "Warm-up walk")];
  if (strides) {
    st.push(easy((m - 10) * 60));
    for (let i = 1; i <= strides; i++) {
      st.push(step(`Pickup ${i}/${strides}`, "work", 20, "Quick, relaxed", `Pickup ${i}. Quick.`));
      st.push(easy(Math.round(600 / strides) - 20, "Easy"));
    }
  } else st.push(easy(m * 60));
  st.push(open("Walk home"));
  return S({ kind: "run", type: "easy", slot: "AM", mins: m + 8, run: m,
    title: `Husky easy run ${m} min`,
    detail: `5 min walk → ${m} min easy run, HR ≤${cap()}, walk the steep climbs → walk home${strides ? ` · ${strides} × 20 s quick pickups in the last 10 min` : ""}.${note}`, steps: st });
}
function dogQuick(n, on, off, note = "") {
  const run = 10 + Math.round(n * (on + off)) + 5;
  return S({ kind: "run", type: "quick", slot: "AM", key: true, mins: run + 8, run,
    title: `Husky fartlek ${n} × ${on} min`,
    detail: `5 min walk → 10 min easy → ${n} × (${on} min quick / ${off} min easy) → 5 min easy → walk home. Quick = 10K effort, HR ${state.settings.thrLo}–${state.settings.thrHi} by the end of each surge; let the dog set the line.${note}`,
    steps: [walk(300, "Warm-up walk"), easy(600, "Easy"), ...reps(n,
      (i) => step(`Quick ${i}/${n}`, "work", on * 60, `10K effort · HR ${thr()}`, `Quick ${i} of ${n}. Ten-K effort.`),
      () => step("Easy", "rec", off * 60, "Easy jog", "Easy jog.")), easy(300, "Easy"), open("Walk home")] });
}
function dogWalk(note = "Husky walk only. No run today.") {
  return S({ kind: "walk", slot: "AM", title: "Husky walk", detail: note });
}
const friday = () => dogWalk("Husky walk, then rest. Nothing in the evening.");
const pilates = () => S({ kind: "fplus", slot: "WE", mins: 10, optional: true, title: "Fitness+ Pilates 10", detail: "Core and hips. Any 10-minute Pilates session." });
const yoga = () => S({ kind: "fplus", slot: "WE", mins: 10, optional: true, title: "Fitness+ Yoga 10", detail: "Easy mobility after the long run." });

function hills(n, dur, sprints = 0, { strides = false, note = "" } = {}) {
  const secs = { "60 s": 60, "75 s": 75, "90 s": 90 }[dur];
  const st = [easy(600, "Warm-up jog"), ...reps(n,
    (i) => step(`Hill ${i}/${n}`, "work", secs, `5K effort · HR ${state.settings.k5Lo}–172 by the top`, `Hill ${i} of ${n}. Five-K effort, short quick steps.`),
    () => step("Walk/jog down", "rec", Math.round(secs * 1.6), "Walk the steep part", "Walk down."))];
  if (sprints) st.push(...reps(sprints,
    (i) => step(`Sprint ${i}/${sprints}`, "work", 10, "Steep hill, near max", `Sprint ${i}.`),
    () => step("Walk down + rest", "rec", 80, "Rest to 90 s", "Walk down."), { lastRec: true }));
  if (strides) st.push(...strideSteps(4));
  st.push(easy(600, "Cool-down"));
  return S({ kind: "run", type: "hills", slot: "WE", key: true, run: 20 + Math.round(n * secs * 2.5 / 60) + Math.round(sprints * 1.5),
    title: `Hills · ${n} × ${dur}${sprints ? ` + ${sprints} sprints` : ""}`,
    detail: `10 min easy → ${n} × ${dur} uphill at 5K effort (6–8% grade; HR 165–172 by the top; rep 1 slowest), walk/jog down${sprints ? ` → ${sprints} × 10 s hill sprints (steep, near-max, walk down + rest to 90 s)` : ""}${strides ? " → 4 strides" : ""} → 10 min easy.${note}`, steps: st });
}
function fartlek(n) {
  return S({ kind: "run", type: "fartlek", slot: "WE", key: true, run: 20 + 2 * n, title: `Fartlek · ${n} × 1 min`,
    detail: `10 min easy → ${n} × (1 min at 5K effort / 1 min easy jog) by effort on the loop → 10 min easy. Rep 1 slowest.`,
    steps: [easy(600, "Warm-up jog"), ...reps(n,
      (i) => step(`Fast ${i}/${n}`, "work", 60, `5K effort · HR ${k5()}`, `Fast ${i} of ${n}.`),
      () => step("Easy jog", "rec", 60, "Easy", "Easy jog.")), easy(600, "Cool-down")] });
}
function threshold(month, repsMin, jog = 0, note = "") {
  const tp = THR[month] ? `≈${prange(THR[month])}/mi on flat stretches` : "pace from Table D";
  const work = repsMin.reduce((a, b) => a + b, 0);
  const title = repsMin.length === 1 ? `Threshold · ${repsMin[0]} min` : `Threshold · ${repsMin.length} × ${repsMin[0]} min`;
  const body = repsMin.length === 1 ? `${repsMin[0]} min continuous at threshold effort (HR ${thr()}; ${tp})`
    : `${repsMin.length} × ${repsMin[0]} min at threshold effort (HR ${thr()}; ${tp}), ${jog} min jog between`;
  return S({ kind: "run", type: "threshold", slot: "WE", key: true, run: 20 + work + jog * (repsMin.length - 1) + 3, title,
    detail: `10 min easy → ${body} → 10 min easy + 4 × 20 s strides.${note}`,
    steps: [easy(600, "Warm-up jog"), ...reps(repsMin.length,
      (i) => step(`Threshold ${i}/${repsMin.length}`, "work", repsMin[i - 1] * 60, `HR ${thr()} · comfortably hard`, `Threshold ${i}. Comfortably hard.`),
      () => step("Jog", "rec", jog * 60, "Easy jog", "Easy jog.")), easy(600, "Cool-down"), ...strideSteps(4)] });
}
function kpaceTime(month, n, repMin, jog, note = "") {
  const jogSec = { "1:30": 90, "2:00": 120, "2:30": 150, "3:00": 180 }[jog];
  return S({ kind: "run", type: "kpace", slot: "WE", key: true, run: Math.round(22 + n * repMin + (n - 1) * jogSec / 60),
    title: `5K-pace reps · ${n} × ${repMin} min`,
    detail: `12 min easy incl. 4 strides → ${n} × ${repMin}:00 at 5K effort (HR ${k5()}; ≈${prange(KPACE[month])}/mi on flat stretches), ${jog} jog between → 10 min easy. Rep 1 slowest.${note}`,
    steps: [easy(720, "Warm-up jog + 4 strides"), ...reps(n,
      (i) => step(`Rep ${i}/${n}`, "work", repMin * 60, `5K effort · HR ${k5()}`, `Rep ${i} of ${n}. Five-K effort.`),
      () => step("Jog", "rec", jogSec, "Easy jog", "Jog.")), easy(600, "Cool-down")] });
}
function kpaceDist(month, n, meters, jog, label, note = "") {
  const jogSec = { "2:00": 120, "2:30": 150, "3:00": 180 }[jog];
  const [lo, hi] = KPACE[month];
  const est = Math.round(((lo + hi) / 2) * meters / 1609.344);
  return S({ kind: "run", type: "kpace", slot: "WE", key: true, run: Math.round(22 + n * hi * meters / 1609.344 / 60 + (n - 1) * jogSec / 60),
    title: `5K-pace reps · ${n} × ${label}`,
    detail: `12 min easy incl. 4 strides → ${n} × ${label} at 5K pace (${prange([lo, hi])}/mi = ${p(lo * meters / 1609.344)}–${p(hi * meters / 1609.344)} each), ${jog} jog between → 10 min easy. Track if it's clear; on the loop, run by effort.${note}`,
    steps: [easy(720, "Warm-up jog + 4 strides"), ...reps(n,
      (i) => ({ ...step(`${label} ${i}/${n}`, "work", est, `≈${p(est)} · tap Next at ${label}`, `Rep ${i}. ${label}.`), manual: true }),
      () => step("Jog", "rec", jogSec, "Easy jog", "Jog.")), easy(600, "Cool-down")] });
}
function twelveK(n, label, jog, note = "") {
  return S({ kind: "run", type: "racepace", slot: "WE", key: true, run: Math.round(20 + n * 5.3 + (n - 1) * 2),
    title: `Bloomsday-pace reps · ${n} × ${label}`,
    detail: `12 min easy incl. 4 strides → ${n} × ${label} at Bloomsday goal pace (Table D), ${jog} jog between → 8 min easy. Rep 1 slowest.${note}`,
    steps: [easy(720, "Warm-up jog + 4 strides"), ...reps(n,
      (i) => ({ ...step(`${label} ${i}/${n}`, "work", 318, "Bloomsday goal pace · tap Next at 1 km", `Rep ${i}. Goal pace.`), manual: true }),
      () => step("Jog", "rec", 120, "Easy jog", "Jog.")), easy(480, "Cool-down")] });
}
function doomsday(n) {
  return S({ kind: "run", type: "longhills", slot: "WE", key: true, run: 20 + n * 6, title: `Long hills · ${n} × 3 min`,
    detail: `10 min easy → ${n} × 3 min up a long 4–6% grade at race effort (HR 160–168), jog down. Even effort, quick steps, run over the top: Doomsday rehearsal → 10 min easy.`,
    steps: [easy(600, "Warm-up jog"), ...reps(n,
      (i) => step(`Climb ${i}/${n}`, "work", 180, "Race effort · HR 160–168", `Climb ${i}. Even effort, run over the top.`),
      () => step("Jog down", "rec", 180, "Easy", "Jog down.")), easy(600, "Cool-down")] });
}
function longRun(m, note = "") {
  const st = [];
  for (let t = 0; t < m; t += 10) st.push(easy(Math.min(10, m - t) * 60, t === 0 ? "Long run" : `Long run · ${t} min in`));
  st.push(...strideSteps(4));
  return S({ kind: "run", type: "long", slot: "WE", key: true, run: m + 3, title: `Long run ${m} min`,
    detail: `HR ≤${cap()} the whole way, neighborhood loop, walk the steep climbs to stay under → 4 strides at the end. Knee/shin check after.${note}`, steps: st });
}
function check(note = "") {
  return S({ kind: "run", type: "check", slot: "WE", key: true, run: 40, title: "Aerobic check · 2 mi @ 150",
    detail: `10 min easy → 2 mi at HR 148–152 on the same section of your loop every month → easy home. Faster at the same HR means fitness.${note}`,
    steps: [easy(600, "Warm-up jog"), { ...step("2 miles at HR 148–152", "work", 1170, "HR 148–152 · tap Next at 2.00 mi", "Two miles at one-fifty."), manual: true }, open("Easy home", "easy")] });
}
function easyRun(m, strides = 0, note = "") {
  return S({ kind: "run", type: "easy", slot: "WE", run: m + (strides ? 3 : 0), title: `Easy run ${m} min`,
    detail: `HR ≤${cap()}, neighborhood loop, walk steep climbs to stay under${strides ? ` · ${strides} strides at the end` : ""}.${note}`,
    steps: [easy(m * 60, "Easy run"), ...(strides ? strideSteps(strides) : [])] });
}
function race(title, detail, run, steps = null) {
  return S({ kind: "race", type: "race", slot: "WE", key: true, run, title, detail,
    steps: steps || [easy(600, "Warm-up jog"), ...strideSteps(4), open("Race", "work")] });
}

// ── the plan ───────────────────────────────────────────────────────
const D = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
export const PHASES = [
  { key: "P1", name: "Restart & the Turkey Trot", start: D(2026, 11, 2), end: D(2026, 12, 13),
    summary: "Running goes from two days to four by folding it into the husky walk. Lifts on Monday and Wednesday evenings. Weekend runs stay." },
  { key: "P2", name: "Winter engine", start: D(2026, 12, 14), end: D(2027, 3, 7),
    summary: "Tuesday becomes a husky fartlek, Thursday a continuous easy run. Saturdays go 5K-specific on a 4-week cycle. The long run reaches 80 min." },
  { key: "P3", name: "Spring 5K", start: D(2027, 3, 8), end: D(2027, 3, 28),
    summary: "Mile reps and 800s at 5K goal pace. The Mar 27 5K resets every pace and sets the Bloomsday goal." },
  { key: "P4", name: "Bloomsday block", start: D(2027, 3, 29), end: D(2027, 4, 18),
    summary: "Race-pace reps and long hills for Doomsday. The long run builds to 85 min. Lifts drop to 2 maintenance sets." },
  { key: "P5", name: "Taper & race", start: D(2027, 4, 19), end: D(2027, 5, 2),
    summary: "Running drops ~20%, intensity stays. Fly out Friday, race Sunday May 2: first 2 km slowest, even effort up Doomsday." },
];

const MON = 0, TUE = 1, WED = 2, THU = 3, FRI = 4, SAT = 5, SUN = 6;
function wk(n, monday, phase, focus, days, extra = {}) { return { n, monday, phase, focus, days, down: false, flag: "", ...extra }; }

function buildWeeks() {
  const W = [];
  W.push(wk(1, D(2026, 11, 2), "P1", "Restart. First husky run-walks: 1 minute running, 2 walking. Evening lifts begin.", {
    [MON]: [liftA(2, " First session back: find your loads.")], [TUE]: [dogRW(6, 1, 2), easyErg(25)], [WED]: [liftB(2)],
    [THU]: [dogRW(6, 1, 2), easyErg(25)], [FRI]: [friday()], [SAT]: [hills(6, "60 s", 0, { strides: true }), pilates()], [SUN]: [longRun(50), yoga()] }));
  W.push(wk(2, D(2026, 11, 9), "P1", "Run-walks flip: 2 minutes running, 1 walking. Full 3-set lifts.", {
    [MON]: [liftA(3)], [TUE]: [dogRW(6, 2, 1), easyErg(30)], [WED]: [liftB(3)], [THU]: [dogRW(6, 2, 1), easyErg(30)],
    [FRI]: [friday()], [SAT]: [fartlek(8), pilates()], [SUN]: [longRun(50), yoga()] }));
  W.push(wk(3, D(2026, 11, 16), "P1", "3-minute runs with the husky. First threshold run Saturday.", {
    [MON]: [liftA(3)], [TUE]: [dogRW(5, 3, 1), easyErg(30)], [WED]: [liftB(3)], [THU]: [dogRW(5, 3, 1), easyErg(30)],
    [FRI]: [friday()], [SAT]: [threshold(11, [8, 8], 2), pilates()], [SUN]: [longRun(50), yoga()] }));
  W.push(wk(4, D(2026, 11, 23), "P1", "Thanksgiving week: race on Thursday, light around it.", {
    [MON]: [liftA(3)], [TUE]: [dogRW(4, 3, 1, " Easy: race Thursday.")], [WED]: [liftB(2, " Skip the Copenhagen: race tomorrow.")],
    [THU]: [race("Thanksgiving race", "10–12 min easy + 4 strides, done 10 min before the start · mile 1 slowest, then build · 10 min easy jog after · knee/shin check.", 45)],
    [FRI]: [dogWalk("Walk, or off if traveling.")],
    [SAT]: [S({ kind: "fplus", slot: "WE", mins: 10, title: "Fitness+ Pilates 10 · no run", detail: "No run today: recovery from Thursday." })],
    [SUN]: [longRun(50), yoga()] }, { flag: "RACE" }));
  W.push(wk(5, D(2026, 11, 30), "P1", "5-minute runs with the husky. 15-min threshold run Saturday.", {
    [MON]: [liftA(3)], [TUE]: [dogRW(4, 5, 1), easyErg(30)], [WED]: [liftB(3)], [THU]: [dogRW(4, 5, 1), easyErg(30)],
    [FRI]: [friday()], [SAT]: [threshold(12, [15]), pilates()], [SUN]: [longRun(55), yoga()] }));
  W.push(wk(6, D(2026, 12, 7), "P1", "Down week: first continuous husky run, 2-set lifts, aerobic check + Apple VO₂ read.", {
    [MON]: [liftA(2, " Weight + waist today.")], [TUE]: [dogEasy(20, 0, " First continuous run with her.")], [WED]: [liftB(2)],
    [THU]: [dogWalk("Husky walk only (down week)."), easyErg(25)], [FRI]: [friday()],
    [SAT]: [check(" Note Apple's VO₂ max estimate."), pilates()], [SUN]: [longRun(45), yoga()] }, { down: true, flag: "CHECK" }));
  W.push(wk(7, D(2026, 12, 14), "P2", "First husky fartlek. First 5K-pace reps Saturday.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(6, 1, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(20), easyErg(30)],
    [FRI]: [friday()], [SAT]: [kpaceTime(12, 6, 2, "1:30"), pilates()], [SUN]: [longRun(55), yoga()] }));
  W.push(wk(8, D(2026, 12, 21), "P2", "Christmas week: hold the floor (both weekend runs).", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(7, 1, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(25, 0, " Christmas Eve: walk only if the day is full.")],
    [FRI]: [dogWalk("Christmas Day. Walk her, then off.")], [SAT]: [hills(7, "60 s", 4), pilates()], [SUN]: [longRun(60), yoga()] }));
  W.push(wk(9, D(2026, 12, 28), "P2", "New Year week: hold the floor.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(8, 1, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(25), easyErg(30)],
    [FRI]: [dogWalk("New Year's Day. Walk her, then off.")], [SAT]: [threshold(1, [8, 8, 8], 2), pilates()], [SUN]: [longRun(65), yoga()] }));
  W.push(wk(10, D(2027, 1, 4), "P2", "Down week + aerobic check.", {
    [MON]: [liftA(2, " Weight + waist today.")], [TUE]: [dogEasy(25, 4)], [WED]: [liftB(2)], [THU]: [dogEasy(20), easyErg(25)],
    [FRI]: [friday()], [SAT]: [check(), pilates()], [SUN]: [longRun(55), yoga()] }, { down: true, flag: "CHECK" }));
  W.push(wk(11, D(2027, 1, 11), "P2", "Fartlek surges go to 2 minutes. Long run 70.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(6, 2, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(30), easyErg(30)],
    [FRI]: [friday()], [SAT]: [kpaceTime(1, 5, 3, "2:00"), pilates()], [SUN]: [longRun(70), yoga()] }));
  W.push(wk(12, D(2027, 1, 18), "P2", "Longer hills Saturday.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(6, 2, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(30), easyErg(30)],
    [FRI]: [friday()], [SAT]: [hills(6, "90 s", 4), pilates()], [SUN]: [longRun(72), yoga()] }));
  W.push(wk(13, D(2027, 1, 25), "P2", "Fartlek surges go to 3 minutes. 2 × 12 threshold run.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(5, 3, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(30), easyErg(30)],
    [FRI]: [friday()], [SAT]: [threshold(1, [12, 12], 3), pilates()], [SUN]: [longRun(75), yoga()] }));
  W.push(wk(14, D(2027, 2, 1), "P2", "Down week + aerobic check + Apple VO₂ read.", {
    [MON]: [liftA(2, " Weight + waist today.")], [TUE]: [dogEasy(25, 4)], [WED]: [liftB(2)], [THU]: [dogEasy(20), easyErg(25)],
    [FRI]: [friday()], [SAT]: [check(" Note Apple's VO₂ max estimate."), pilates()], [SUN]: [longRun(60), yoga()] }, { down: true, flag: "CHECK" }));
  W.push(wk(15, D(2027, 2, 8), "P2", "1-km reps at 5K pace. Thursday run reaches 35 min.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(5, 3, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(35), easyErg(30)],
    [FRI]: [friday()], [SAT]: [kpaceDist(2, 5, 1000, "2:30", "1 km", " Snowy: 5 × 5:00 by time."), pilates()], [SUN]: [longRun(75), yoga()] }));
  W.push(wk(16, D(2027, 2, 15), "P2", "75-s hills Saturday.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(6, 2, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(35), easyErg(30)],
    [FRI]: [friday()], [SAT]: [hills(8, "75 s", 4), pilates()], [SUN]: [longRun(78), yoga()] }));
  W.push(wk(17, D(2027, 2, 22), "P2", "Peak winter week: 20-min threshold run, 80-min long run.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(5, 3, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(35), easyErg(30)],
    [FRI]: [friday()], [SAT]: [threshold(2, [20]), pilates()], [SUN]: [longRun(80), yoga()] }));
  W.push(wk(18, D(2027, 3, 1), "P2", "Down week + aerobic check.", {
    [MON]: [liftA(2, " Weight + waist today.")], [TUE]: [dogEasy(25, 4)], [WED]: [liftB(2)], [THU]: [dogEasy(20), easyErg(25)],
    [FRI]: [friday()], [SAT]: [check(), pilates()], [SUN]: [longRun(60), yoga()] }, { down: true, flag: "CHECK" }));
  W.push(wk(19, D(2027, 3, 8), "P3", "Mile reps at 5K goal pace. Clocks spring forward Sunday.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(5, 3, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(35), easyErg(30)],
    [FRI]: [friday()], [SAT]: [kpaceDist(3, 3, 1609.344, "3:00", "1 mi"), pilates()], [SUN]: [longRun(78), yoga()] }));
  W.push(wk(20, D(2027, 3, 15), "P3", "800s at 5K goal pace. Shorter long run ahead of the 5K.", {
    [MON]: [liftA(3)], [TUE]: [dogQuick(6, 2, 1)], [WED]: [liftB(3)], [THU]: [dogEasy(35), easyErg(30)],
    [FRI]: [friday()], [SAT]: [kpaceDist(3, 5, 800, "2:00", "800 m"), pilates()], [SUN]: [longRun(65), yoga()] }));
  W.push(wk(21, D(2027, 3, 22), "P3", "5K race Saturday. Light week.", {
    [MON]: [liftA(2, " About 10% lighter.")], [TUE]: [dogQuick(4, 1, 1, " Short and snappy: race Saturday.")], [WED]: [liftB(2)],
    [THU]: [dogEasy(20, 4)], [FRI]: [dogWalk("Husky walk only. Lay out race kit.")],
    [SAT]: [race("5K race", "Local race, or a time trial on a local 400 m track (12.5 laps) · 15 min easy + 4 strides → mile 1 at goal + 5 s (slowest), mile 2 at goal, last 1.1 everything → 10 min easy · goal sub-24:30 (7:53/mi), floor sub-25:00. This sets your Bloomsday goal.", 52)],
    [SUN]: [easyRun(45, 0, " Easter."), yoga()] }, { flag: "RACE" }));
  W.push(wk(22, D(2027, 3, 29), "P4", "Bloomsday block begins: race-pace reps Saturday. Lifts go to 2 maintenance sets.", {
    [MON]: [liftA(2, " Maintenance from here: same loads. Weight today.")], [TUE]: [dogQuick(5, 3, 1)], [WED]: [liftB(2)],
    [THU]: [dogEasy(30), easyErg(30)], [FRI]: [friday()], [SAT]: [twelveK(4, "1 km", "2:00"), pilates()], [SUN]: [longRun(65, " Hilly roads."), yoga()] }));
  W.push(wk(23, D(2027, 4, 5), "P4", "5 × 1 km at goal pace, or race a 10K Saturday (optional).", {
    [MON]: [liftA(2)], [TUE]: [dogQuick(6, 2, 1)], [WED]: [liftB(2)], [THU]: [dogEasy(30), easyErg(30)], [FRI]: [friday()],
    [SAT]: [twelveK(5, "1 km", "2:00", " Optional 10K race instead: first 2 km at Bloomsday goal pace, then even effort; Sunday becomes easy 40."), pilates()],
    [SUN]: [longRun(70, " Hilly route with a long climb around minute 40 (easy 40 if you raced)."), yoga()] }));
  const peakLong = longRun(85);
  peakLong.detail = "First 55 min easy (HR ≤145) → 2 mi at Bloomsday goal pace (Table D) → easy to 85 min · hilly roads.";
  W.push(wk(24, D(2027, 4, 12), "P4", "Peak week: long hills Saturday, 85-min long run with 2 mi at goal pace.", {
    [MON]: [liftA(2)], [TUE]: [dogQuick(5, 3, 1)], [WED]: [liftB(2)], [THU]: [dogEasy(30), easyErg(30)],
    [FRI]: [friday()], [SAT]: [doomsday(5), pilates()], [SUN]: [peakLong, yoga()] }));
  W.push(wk(25, D(2027, 4, 19), "P5", "Taper week 1: running down ~20%, intensity stays. Last lifts, light.", {
    [MON]: [liftA(2, " About 10% lighter.")], [TUE]: [dogQuick(6, 1, 1)], [WED]: [liftB(2, " About 10% lighter. Last lift before the race.")],
    [THU]: [dogEasy(25)], [FRI]: [friday()], [SAT]: [twelveK(4, "1 km", "2:00"), pilates()], [SUN]: [longRun(55), yoga()] }));
  W.push(wk(26, D(2027, 4, 26), "P5", "Race week. No lifting. Travel Friday, race Sunday.", {
    [MON]: [S({ kind: "erg", slot: "PM", mins: 30, optional: true, title: "Easy ride 20 + Yoga 10", detail: "BikeErg 100–115 W, 85–95 rpm → Fitness+ Yoga 10. No lifting this week." })],
    [TUE]: [S({ kind: "run", type: "easy", slot: "AM", key: true, mins: 33, run: 25, title: "Husky easy 20 + 3 × 1 min",
      detail: "5 min walk → 20 min easy, with 3 × 1 min at Bloomsday goal effort in the middle, 1 min easy between → walk home.",
      steps: [walk(300, "Warm-up walk"), easy(480, "Easy"), ...reps(3, (i) => step(`Goal effort ${i}/3`, "work", 60, "Bloomsday effort", `Goal effort ${i}.`), () => step("Easy", "rec", 60, "Easy", "Easy.")), easy(420, "Easy"), open("Walk home")] })],
    [WED]: [dogWalk("Husky walk only.")],
    [THU]: [S({ kind: "run", type: "easy", slot: "AM", mins: 23, run: 16, title: "Husky easy 15 + 3 × 20 s",
      detail: "5 min walk → 15 min easy + 3 quick 20-s pickups → walk home. Last run at home.",
      steps: [walk(300, "Warm-up walk"), easy(840, "Easy"), ...strideSteps(3), open("Walk home")] })],
    [FRI]: [dogWalk("Morning walk, then travel to Spokane. Walk 20 min after the flight; hydrate; normal dinner.")],
    [SAT]: [S({ kind: "run", type: "easy", slot: "WE", run: 18, title: "Shakeout 15 min", detail: "Very easy + 3 strides · pick up your bib · feet up after.", steps: [easy(900, "Shakeout"), ...strideSteps(3)] })],
    [SUN]: [race("Lilac Bloomsday 12K", "10 min easy + 4 strides near your corral · first 2 km at goal + 5 s/km (slowest; the start is crowded) → settle at goal pace → Doomsday Hill (~mile 5): hold effort, not pace, short quick steps → run the last 2 km in.", 72)] }, { flag: "RACE" }));
  return W;
}

let WEEKS;
export function weeks() { return (WEEKS ||= buildWeeks()); }
export function resetPlanCache() { WEEKS = null; LIFT_WEEKS.clear(); }

// ── lifting only (Settings → Program) ─────────────────────────────
// A phone that follows a lift plan and no run plan. The plan's days run in order (A, B, C, D…) on
// the weekdays chosen, carrying on through the plan when there are fewer weekdays than plan days.
// Week 1 is two sets of everything (find the loads); then three weeks of three sets and a two-set
// down week, repeating. Runs and walks still count toward load and recovery; none are prescribed.
export const liftOnly = (s = state.settings) => s.program === "lift";
export const programName = (s = state.settings) => (liftOnly(s) ? s.liftPlan || "Lifting" : PLAN.name);
/** The weekdays chosen for lifting (Mon = 0), sorted. */
export function liftWeekdays(s = state.settings) {
  const d = (Array.isArray(s.liftDays) ? s.liftDays : String(s.liftDays || "").split(",")).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i <= 6);
  return [...new Set(d)].sort((x, y) => x - y);
}
/** Where a lifting-only program starts on a given day: this week if at least half its lift days are still ahead, else next Monday. */
export function suggestedStart(days, d = today()) {
  const left = days.filter((i) => i >= weekday(d)).length;
  return days.length && left * 2 >= days.length ? d : addDays(weekStart(d), 7);
}
function planDayNames(s) {
  const plans = activePlans();
  const name = plans[s.liftPlan] ? s.liftPlan : Object.keys(plans)[0];
  return name ? Object.keys(plans[name] || {}) : [];
}
const LIFT_WEEKS = new Map();
let liftKey = "";
function liftDaySession(letter, dayName, sets, s, note = "") {
  const [head, ...rest] = dayName.split(" · ");
  const full = PLAN_META[s.liftPlan]?.mins || 40;
  return S({ kind: "lift", lift: letter, sets, slot: "ANY", mins: sets >= 3 ? full : Math.round(full * 0.75),
    title: `${head} · ${sets} sets`,
    detail: `${rest.length ? `${rest.join(" · ")}. ` : ""}5 min warm-up, then the supersets. End each set 1–3 reps short of failure.${note}` });
}
function liftWeekAt(mon, s) {
  const start = s.programStart || weekStart(today()), first = weekStart(start);
  if (mon < first) return null;
  const n = Math.floor(daysBetween(first, mon) / 7) + 1;
  const wd = liftWeekdays(s), names = planDayNames(s);
  if (!wd.length || !names.length) return wk(n, mon, null, wd.length ? "No lift plan yet: make one under Lift → Edit plans." : "No lift days chosen: pick them in Settings → Program.", {});
  const down = n > 1 && (n - 1) % 4 === 0, learn = n === 1, sets = learn || down ? 2 : 3;
  // Sessions laid end to end from the start date, so the first one is always the plan's first day.
  const before = wd.filter((i) => addDays(first, i) < start).length;
  const days = {};
  let firstOfWeek = true;
  wd.forEach((dow, j) => {
    if (addDays(mon, dow) < start) return;
    const k = ((n - 1) * wd.length + j - before) % names.length;
    const tape = firstOfWeek && (learn || down) ? (learn ? " First day: measure your waist and hips (Stats → Body) so there's a starting point." : " Tape day: waist and hips, same spots as last time.") : "";
    days[dow] = [liftDaySession(String.fromCharCode(65 + k), names[k], sets, s, `${learn ? " First week: find weights that leave 2–3 reps in reserve." : ""}${tape}`)];
    firstOfWeek = false;
  });
  const pos = (n - 2) % 4;
  const focus = learn ? "Week 1: two sets of everything while you find your weights. Stop each set with 2–3 reps left in the tank."
    : down ? "Down week: two sets at the same weights. Lighter weeks are when the last three sink in."
    : pos === 0 ? `${n === 2 ? "Three sets from here" : "Back to three sets after the down week"}. When every set reaches the top of its range, the logger moves the weight up.`
    : pos === 1 ? "Three sets. Beat last week's reps or weight on at least one lift each day."
    : "Last full week before the down week: make the reps count.";
  return wk(n, mon, null, focus, days, { down });
}
/** The plan week starting on Monday `mon`: the run plan's, or a lifting-only week. */
function weekAt(mon) {
  if (!liftOnly()) return weeks().find((w) => w.monday === mon) || null;
  const s = state.settings;
  const key = [s.programStart, liftWeekdays(s).join(), s.liftPlan, planDayNames(s).join("§")].join("|");
  if (key !== liftKey) { LIFT_WEEKS.clear(); liftKey = key; }
  if (!LIFT_WEEKS.has(mon)) LIFT_WEEKS.set(mon, liftWeekAt(mon, s));
  return LIFT_WEEKS.get(mon);
}

/**
 * The plan week for a date, after any change accepted from the weekly review (state.planAdjust: {monday: {type, from}}):
 *   repeat  the week runs an earlier week's sessions again (hold instead of stepping up)
 *   swap    the week trades places with another (a down week brought forward)
 *   ease    quality runs cut to about two thirds, the long run about 20% shorter, lifts at 2 sets
 *   longer  the long run gets 5 more minutes
 */
export function weekFor(iso) {
  const mon = weekStart(iso);
  const own = weekAt(mon);
  const adj = (state.planAdjust || {})[mon];
  if (!own || !adj) return own;
  const src = adj.type === "repeat" || adj.type === "swap" ? weekAt(adj.from) || own : own;
  const focus = { repeat: `Repeat of ${fmtShortIso(src.monday)}'s week: ${src.focus}`, swap: src.down ? `Down week, brought forward. ${src.focus}` : `Moved back a week. ${src.focus}`,
    ease: `Eased: quality cut to about two thirds, the long run 20% shorter, lifts at 2 sets. ${own.focus}`, longer: `${own.focus} Long run 5 minutes longer.` }[adj.type] || own.focus;
  return { ...src, n: own.n, monday: mon, adjusted: adj, focus };
}
const fmtShortIso = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
export function phaseFor(iso) { return liftOnly() ? null : PHASES.find((ph) => iso >= ph.start && iso <= ph.end) || null; }

/** The plan for a local date, with any accepted week change (each session gets a stable id "date#i"). */
function baseSessions(iso) {
  const w = weekFor(iso);
  if (!w) return [];
  const list = (w.days[weekday(iso)] || []).map((s, i) => ({ ...s, id: `${iso}#${i}`, date: iso, week: w.n, down: w.down }));
  if (liftOnly() && state.settings.programStart && iso < state.settings.programStart) return [];
  const t = w.adjusted?.type;
  return t === "ease" ? list.map(eased) : t === "longer" ? list.map(longer) : list;
}

const isMainRep = (st) => st.kind === "work" && !/^(Stride|Pickup|Sprint)/.test(st.label);
/** An eased session: lifts at 2 sets, quality runs at about two thirds of the reps, long runs about 20% shorter. */
function eased(s) {
  if (s.kind === "lift" && s.sets > 2) return { ...s, sets: 2, mins: Math.round(s.mins * 0.76), title: s.title.replace(/\d+ sets/, "2 sets"), detail: `${s.detail} Eased week: 2 sets.` };
  if (s.kind !== "run" || !s.steps?.length) return s;
  if (s.type === "long") {
    const m = Math.max(30, Math.round(((s.run - 3) * 0.8) / 5) * 5);
    return { ...s, title: s.title.replace(/\d+ min/, `${m} min`), run: m + 3, steps: longRun(m).steps, detail: `${s.detail} Eased week: about 20% shorter.` };
  }
  const reps = s.steps.map((st, i) => (isMainRep(st) ? i : -1)).filter((i) => i >= 0);
  if (!s.key || s.type === "check" || !reps.length) return s; // the aerobic check stays comparable
  const keep = Math.max(2, Math.round((reps.length * 2) / 3));
  if (reps.length <= 2) { // one or two long blocks: each two thirds as long
    const was = s.steps[reps[0]].sec, sec = Math.max(300, Math.round((was * 2) / 3 / 60) * 60);
    return { ...s, run: s.run - Math.round(((was - sec) * reps.length) / 60), steps: s.steps.map((st, k) => (reps.includes(k) ? { ...st, sec } : st)),
      title: s.title.replace(`${Math.round(was / 60)} min`, `${sec / 60} min`), detail: `Eased week: ${sec / 60} min instead of ${Math.round(was / 60)}. ${s.detail}` };
  }
  const cut = new Set();
  for (const i of reps.slice(keep)) { cut.add(i); if (s.steps[i - 1]?.kind === "rec") cut.add(i - 1); }
  const steps = s.steps.filter((_, k) => !cut.has(k)).map((st) => ({ ...st, label: st.label.replace(new RegExp(`(\\d+)/${reps.length}$`), `$1/${keep}`) }));
  const dropped = [...cut].reduce((a, k) => a + (s.steps[k].sec || 0), 0);
  return { ...s, steps, run: s.run - Math.round(dropped / 60), title: s.title.replace(`${reps.length} ×`, `${keep} ×`),
    detail: `Eased week: ${keep} of the ${reps.length} reps. ${s.detail}` };
}
/** The long run, five minutes longer. */
function longer(s) {
  if (s.type !== "long" || !s.steps?.length) return s;
  const m = s.run - 3 + 5;
  return { ...s, title: s.title.replace(/\d+ min/, `${m} min`), run: m + 3, steps: longRun(m).steps, detail: `${s.detail} Five minutes longer than written: last week earned it.` };
}

/**
 * Prescribed sessions for a local date, after any moves (state.planMoves: {id: {to}}, same week only)
 * and weather swaps (state.planSwaps: {id: {to: "erg", reason}}).
 * A moved run takes the place of that day's easy run; it never stacks on top of it.
 */
export function sessionsFor(iso) {
  const moves = state.planMoves || {}, swaps = state.planSwaps || {};
  const own = baseSessions(iso).filter((s) => !moves[s.id]);
  const incoming = [];
  for (const [id, mv] of Object.entries(moves)) {
    if (mv?.to !== iso) continue;
    const [from, i] = id.split("#");
    const orig = baseSessions(from)[+i];
    if (orig && weekStart(from) === weekStart(iso)) incoming.push({ ...orig, id, date: iso, movedFrom: from });
  }
  const runIn = incoming.some((s) => s.kind === "run" || s.kind === "race");
  const list = incoming.length ? [...own.filter((s) => !(runIn && s.kind === "run" && !s.key)), ...incoming] : own;
  return list.map((s) => (swaps[s.id]?.to === "erg" && s.kind === "run" ? ergSwap(s, swaps[s.id]) : s));
}

/** A run done on the BikeErg instead (bad weather): same time, same intent, heart rate as the guide. */
function ergSwap(s, sw) {
  const mins = Math.max(20, Math.round((s.run || s.mins || 30) / 5) * 5);
  const hard = s.key && !["long", "easy", "check", "rw"].includes(s.type);
  const why = sw.reason ? `${sw.reason}, so ` : "";
  return { ...s, kind: "erg", optional: false, steps: null, runSteps: s.steps || null, mins, swap: { kind: s.kind, type: s.type, title: s.title, reason: sw.reason || "" },
    title: `BikeErg ${mins} min · for ${s.title}`,
    detail: hard
      ? `${why}the BikeErg instead: 10 min easy → the run's work and recovery by heart rate (bike HR runs about 5–10 beats lower than running, so aim for the bottom of each band) → easy to ${mins} min.`
      : `${why}the BikeErg instead: ${mins} min easy, 100–115 W at 85–95 rpm, HR ≤${cap()}.` };
}
export function planStatus(iso) {
  if (liftOnly()) {
    const start = state.settings.programStart;
    if (start && iso < start) return { state: "before", program: "lift", daysToStart: daysBetween(iso, start) };
    const w = weekFor(iso);
    return w ? { state: "on", program: "lift", week: w, phase: null, daysToRace: null } : { state: "after", program: "lift" };
  }
  if (iso < PLAN.start) return { state: "before", daysToStart: daysBetween(iso, PLAN.start) };
  if (iso > PLAN.race) return { state: "after" };
  const w = weekFor(iso);
  return { state: "on", week: w, phase: phaseFor(iso), daysToRace: daysBetween(iso, PLAN.race) };
}
/** Planned running minutes for the week containing iso (after moves and weather swaps). */
export function plannedRunMinutes(iso) {
  const w = weekFor(iso);
  if (!w || liftOnly()) return null;
  let total = 0;
  for (let i = 0; i < 7; i++) for (const s of sessionsFor(addDays(w.monday, i))) if (s.kind === "run" || s.kind === "race") total += s.run || 0;
  return total;
}

/** Apple Watch custom-workout recipe derived from a session's steps. */
export function watchRecipe(session) {
  if (!session?.steps?.length) return null;
  const st = session.steps;
  const capLine = `Alerts → Heart Rate → upper limit ${cap()} for the easy parts.`;
  if (session.kind === "race") {
    return ["Warm up on an open Outdoor Run, then end it.", "Start a new Outdoor Run (open goal) at the gun, so the race is its own activity."];
  }
  const prefix = (s) => s.label.replace(/\s*\d+\/\d+$/, "");
  const workIdx = st.map((s, i) => (s.kind === "work" ? i : -1)).filter((i) => i >= 0);
  const onlyStrides = workIdx.length && workIdx.every((i) => /^Stride/.test(st[i].label));
  if (!workIdx.length || onlyStrides) {
    if (session.type === "rw") {
      const run = st.find((s) => s.kind === "easy"), wlk = st.find((s, i) => i > 0 && s.kind === "walk" && s.sec);
      const n = st.filter((s) => s.kind === "easy").length;
      return ["Workout → Outdoor Run → ⋯ → Create Workout → Custom.",
        "Warm Up: Time 5:00 (walk).",
        `Work: Time ${fmt(run.sec)} · Recovery: Time ${fmt(wlk.sec)} · Repeat ${n}×.`,
        "Cool Down: open (walk home).", capLine];
    }
    return ["Workout → Outdoor Run → open goal.", capLine, onlyStrides ? `Finish with ${workIdx.length} × 20 s strides.` : ""].filter(Boolean);
  }
  // The main set: the first run of work steps sharing a label, with whatever sits between them as recovery.
  const first = workIdx[0], name = prefix(st[first]);
  let end = first, count = 1, rec = null;
  for (let i = first + 1; i < st.length; i++) {
    if (st[i].kind === "work" && prefix(st[i]) === name) { count++; end = i; continue; }
    if (st[i].kind !== "work" && st[i + 1]?.kind === "work" && prefix(st[i + 1]) === name) { rec ||= st[i]; continue; }
    break;
  }
  const warm = st.slice(0, first).reduce((a, s) => a + (s.sec || 0), 0);
  const after = st.slice(end + 1);
  const extras = [];
  const sprints = after.filter((s) => s.kind === "work" && /^Sprint/.test(s.label)).length;
  const strides = after.filter((s) => s.kind === "work" && /^Stride/.test(s.label)).length;
  if (sprints) extras.push(`Then ${sprints} × 10 s hill sprints, walking down between (add them as a second Work block, or just press the lap button).`);
  const cool = after.filter((s) => s.kind === "easy" || s.kind === "walk").reduce((a, s) => a + (s.sec || 0), 0);
  if (strides) extras.push(`Finish with ${strides} × 20 s strides.`);
  const w = st[first];
  const dist = w.label.match(/1 km|800 m|1 mi|2 miles/)?.[0];
  const workTxt = w.manual && dist ? `Distance ${dist}` : `Time ${fmt(w.sec)}`;
  return ["Workout → Outdoor Run → ⋯ → Create Workout → Custom.",
    `Warm Up: Time ${fmt(warm)}.`,
    `Work: ${workTxt}${rec?.sec ? ` · Recovery: Time ${fmt(rec.sec)}` : ""} · Repeat ${count}×.`,
    cool ? `Cool Down: Time ${fmt(cool)}.` : "Cool Down: open.",
    ...extras,
    `Target: ${w.target}.`];
}
const fmt = (sec) => { sec = Math.round(sec || 0); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; };
