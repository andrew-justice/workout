// lab.js — what only your own data can show (2.5). Pure functions over loadAll() data, plus the experiments store.
//
//   compare             two groups of values: the gap, and how sure it is (gap against its standard error)
//   runMarks/liftMarks  each easy run and each lift session against your own recent best
//   crossover           runs the day after lifting, lifts after a hard run, and which order on a two-session day
//   setHeartRates       the watch's heart rate set by set: peak, the low before it, time from set to set
//   liftPrTargets       a rep or estimated-max PR in reach on today's lifts; runPrTarget, a time trial to beat
//   prWindow            whether today lines up for a PR: recovery, sleep, form
//   experiments         alternate A and B on the days a test applies, then compare the outcomes
import { addDays, mean, median, sd, groupBy, localDate, uid, round } from "./util.js";
import { isRun, isErg, isWalk, isLiftAct, workingSets, e1rm, exerciseHistory, computeBests, nextTarget, recentBests, riegel } from "./analytics.js";
import { loggedLiftSessions, matchLifts, isEasyRun, avgEfficiency, ergSessions } from "./insights.js";
import { canon, isWarmup } from "./library.js";
import { parseRepRange } from "./plans/lift-plans.js";
import { kv } from "./db.js";

// ════════════════════════════ how sure is a difference ════════════════════════════
/**
 * Two groups of values: means, the gap (a − b), and how sure it is. "clear" needs a gap at least twice its
 * standard error with 5+ in each group; "leaning" a gap bigger than its error; anything less is "none".
 * Each group needs `min` values before there's a verdict at all.
 */
export function compare(xs, ys, { min = 3 } = {}) {
  const a = xs.filter((v) => v != null && isFinite(v)), b = ys.filter((v) => v != null && isFinite(v));
  const out = { n: [a.length, b.length], ready: a.length >= min && b.length >= min };
  if (!out.ready) return out;
  const ma = mean(a), mb = mean(b);
  const se = Math.sqrt((sd(a) || 0) ** 2 / a.length + (sd(b) || 0) ** 2 / b.length);
  const diff = ma - mb, z = se > 0 ? Math.abs(diff) / se : diff ? 9 : 0;
  return { ...out, a: ma, b: mb, diff, se, z, verdict: z >= 2 && Math.min(a.length, b.length) >= 5 ? "clear" : z >= 1 ? "leaning" : "none" };
}

// ════════════════════════════ sessions against your own best ════════════════════════════
const RUN_WALK = /run.?walk|walk.?run/i;
const LEGS = /squat|deadlift|lunge|leg press|\brdl\b|romanian|step.?up|hip thrust|good morning|split squat|bulgarian/i;
export const hasLegs = (sets) => sets.some((s) => LEGS.test(s.exercise || ""));
/** A run hard enough to tire legs for lifting: a race, above the easy cap, or 50 minutes or more. */
export const isHardRun = (a, s) => isRun(a) && (a.workoutType === 1 || (a.avgHr && a.avgHr > s.easyCap + 5) || a.moving >= 50 * 60);
const startMs = (a) => (a.startEpoch ? a.startEpoch * 1000 : null);

/**
 * Easy runs judged on efficiency (meters per heartbeat), run-walks left out: [{a, date, ef, ratio}] where
 * ratio compares the run with the median of your easy runs in the 4 weeks before it (once there are 3).
 */
export function runMarks(acts, settings) {
  const runs = acts.filter((a) => isEasyRun(a, settings) && !RUN_WALK.test(a.name || ""))
    .map((a) => ({ a, date: a.date, ef: a.drv?.ef ?? avgEfficiency(a) })).filter((x) => x.ef > 0)
    .sort((x, y) => (x.a.start || x.date).localeCompare(y.a.start || y.date));
  for (const x of runs) {
    const prior = runs.filter((r) => r.date < x.date && r.date >= addDays(x.date, -28)).map((r) => r.ef);
    x.ratio = prior.length >= 3 ? x.ef / median(prior) : null;
  }
  return runs;
}

/** Each logged lift session's top sets against your best in the 6 weeks before it, averaged over its lifts (1 = matched). */
export function liftMarks(sets) {
  const byEx = groupBy(workingSets(sets).filter((s) => +s.reps > 0), (s) => canon(s.exercise));
  return loggedLiftSessions(sets).map((s) => {
    const ratios = [];
    for (const [key, arr] of groupBy(s.sets.filter((x) => +x.reps > 0), (x) => canon(x.exercise))) {
      const top = Math.max(...arr.map((x) => e1rm(x.weight, x.reps)));
      const prior = (byEx.get(key) || []).filter((x) => x.date < s.date && x.date >= addDays(s.date, -42)).map((x) => e1rm(x.weight, x.reps));
      const best = prior.length ? Math.max(...prior) : 0;
      if (top > 0 && best > 0) ratios.push(top / best);
    }
    return { ...s, legs: hasLegs(s.sets), ratio: ratios.length ? mean(ratios) : null, lifts: ratios.length };
  });
}

/** Erg sessions against the median of the same machine's sessions in the 6 weeks before. */
export function ergMarks(acts) {
  const ergs = ergSessions(acts).filter((e) => e.watts).sort((x, y) => x.a.date.localeCompare(y.a.date));
  for (const e of ergs) {
    const prior = ergs.filter((x) => x.machine === e.machine && x.a.date < e.a.date && x.a.date >= addDays(e.a.date, -42)).map((x) => x.watts);
    e.ratio = prior.length >= 2 ? e.watts / median(prior) : null;
  }
  return ergs;
}

// ════════════════════════════ lifting ↔ running ════════════════════════════
/**
 * How one kind of training carries into the other, from all your history:
 *   runs   easy-run efficiency the day after a lift (upper body, or with legs) vs no lift the day before
 *   lifts  top sets within a day of a hard run vs lifts with no hard run in the day before
 *   order  next-morning recovery when cardio came first vs when the lift did, on days with both
 * `nextRecovery(date)` gives the recovery score the morning after a date (or null).
 */
export function crossover(data, settings, nextRecovery = () => null) {
  const runs = runMarks(data.acts, settings).filter((x) => x.ratio != null);
  const lifts = liftMarks(data.sets);
  const m = matchLifts(data.acts, data.sets);
  const events = [
    ...lifts.map((s) => ({ date: s.date, start: s.t0, end: s.t1, legs: s.legs })),
    ...data.acts.filter((a) => isLiftAct(a) && !m.byAct.has(a.id)).map((a) => ({ date: a.date, start: startMs(a), end: startMs(a) && startMs(a) + (a.elapsed || a.moving) * 1000, legs: false })),
  ];
  const liftsOn = groupBy(events, (e) => e.date);

  const upper = [], legs = [], none = [];
  for (const r of runs) {
    const before = [...(liftsOn.get(addDays(r.date, -1)) || []),
      ...(liftsOn.get(r.date) || []).filter((e) => e.end != null && startMs(r.a) != null && e.end < startMs(r.a))];
    if (!before.length) none.push(r.ratio);
    else (before.some((e) => e.legs) ? legs : upper).push(r.ratio);
  }

  const hardOn = groupBy(data.acts.filter((a) => isHardRun(a, settings)), (a) => a.date);
  const tired = [], fresh = [];
  for (const l of lifts) {
    if (l.ratio == null) continue;
    const prev = hardOn.get(addDays(l.date, -1)) || [];
    const same = (hardOn.get(l.date) || []).filter((a) => l.t0 == null || (startMs(a) != null && startMs(a) < l.t0));
    (prev.length || same.length ? tired : fresh).push(l.ratio);
  }

  // Two-session days: a run or erg and a lift with real start times.
  const cardioFirst = [], liftFirst = [], days = [];
  for (const [date, evs] of liftsOn) {
    const cardio = data.acts.filter((a) => a.date === date && (isRun(a) || (isErg(a) && !isWalk(a))) && startMs(a));
    const lift = evs.find((e) => e.start != null);
    if (!cardio.length || !lift) continue;
    const first = Math.min(...cardio.map(startMs)) < lift.start ? "cardio" : "lift";
    const rec = nextRecovery(date);
    days.push({ date, first, rec });
    if (rec != null) (first === "cardio" ? cardioFirst : liftFirst).push(rec);
  }
  return {
    runs: { upper: compare(upper, none), legs: compare(legs, none), n: runs.length },
    lifts: { afterHard: compare(tired, fresh), n: lifts.filter((l) => l.ratio != null).length },
    order: { recovery: compare(cardioFirst, liftFirst), days },
  };
}

// ════════════════════════════ heart rate set by set ════════════════════════════
/**
 * The watch's heart rate around each logged set (sets are logged as they end): the peak from 45 s before
 * the tap to 20 s after, the low point in the rest before it (where the set began), and the time since
 * the set before. Null without a stream or with fewer than three timed sets inside it.
 */
export function setHeartRates(sets, act, st) {
  if (!st?.hr?.length || !st?.t?.length || !act?.startEpoch) return null;
  const end = st.t.at(-1);
  const timed = sets.filter((s) => s.loggedAt && !s.fromSnapshot && !isWarmup(s.exercise) && +s.reps > 0)
    .map((s) => ({ s, t: s.loggedAt / 1000 - act.startEpoch })).filter((x) => x.t >= 30 && x.t <= end + 60).sort((a, b) => a.t - b.t);
  if (timed.length < 3) return null;
  const pts = (a, b) => { const out = []; for (let i = 0; i < st.t.length; i++) if (st.t[i] >= a && st.t[i] <= b && st.hr[i] != null) out.push(st.hr[i]); return out; };
  const lastOf = new Map();
  const rows = timed.map((x, i) => {
    const prev = i ? timed[i - 1].t : null;
    const hi = pts(x.t - 45, x.t + 20), lo = pts(prev != null ? prev + 20 : x.t - 150, x.t - 25);
    const peak = hi.length ? Math.max(...hi) : null, low = lo.length ? Math.min(...lo) : null;
    const key = canon(x.s.exercise), last = lastOf.get(key);
    lastOf.set(key, x.t);
    return { set: x.s, key, t: x.t, peak, low, rise: peak != null && low != null ? peak - low : null, gap: prev != null ? x.t - prev : null, cycle: last != null ? x.t - last : null };
  });
  const val = (k) => rows.map((r) => r[k]).filter((v) => v != null);
  const gaps = val("gap").filter((g) => g <= 600);
  const series = [];
  for (let i = 0; i < st.t.length; i += Math.max(1, Math.floor(st.t.length / 240))) if (st.hr[i] != null) series.push({ x: st.t[i] / 60, y: st.hr[i] });
  return { rows, series, peak: mean(val("peak")), low: mean(val("low")), rise: mean(val("rise")), gap: gaps.length ? median(gaps) : null };
}

/** Across sessions: each exercise's average peak and rise, hardest first ([{key, name, n, peak, rise}]). */
export function exerciseHeart(results) {
  const by = new Map();
  for (const r of results) for (const row of r.rows) {
    if (row.peak == null) continue;
    const e = by.get(row.key) || { key: row.key, name: row.set.exercise, peaks: [], rises: [] };
    e.peaks.push(row.peak); if (row.rise != null) e.rises.push(row.rise);
    by.set(row.key, e);
  }
  return [...by.values()].filter((e) => e.peaks.length >= 2)
    .map((e) => ({ key: e.key, name: e.name, n: e.peaks.length, peak: mean(e.peaks), rise: e.rises.length ? mean(e.rises) : null }))
    .sort((a, b) => b.peak - a.peak);
}

/**
 * Set to set, from the times sets were logged (no watch needed): each exercise's median time between its
 * consecutive sets in a session (under 10 minutes), over the last `days`. [{key, name, n, sec}]
 */
export function setToSet(sets, date = localDate(), days = 42) {
  const by = new Map();
  for (const s of loggedLiftSessions(sets)) {
    if (s.t0 == null || s.date < addDays(date, -days) || s.date > date) continue;
    for (const [key, arr] of groupBy(s.sets.filter((x) => x.loggedAt && !x.fromSnapshot), (x) => canon(x.exercise))) {
      const t = arr.map((x) => x.loggedAt).sort((a, b) => a - b);
      for (let i = 1; i < t.length; i++) {
        const g = (t[i] - t[i - 1]) / 1000;
        if (g >= 20 && g <= 600) { const e = by.get(key) || { key, name: arr[0].exercise, gaps: [] }; e.gaps.push(g); by.set(key, e); }
      }
    }
  }
  return [...by.values()].filter((e) => e.gaps.length >= 2).map((e) => ({ key: e.key, name: e.name, n: e.gaps.length, sec: median(e.gaps) }))
    .sort((a, b) => b.sec - a.sec);
}

// ════════════════════════════ PR window ════════════════════════════
/**
 * Whether today lines up for a PR: recovery 67+ this morning, last night's sleep 75+, and form between −10
 * and +25 (rested, not detrained). It opens when recovery and form both pass and nothing on file fails;
 * a missing sleep score doesn't close it. Conditions come back with ok = true, false or null (no data).
 */
export function prWindow({ recovery = null, sleep = null, form = null }) {
  const conds = [
    { key: "recovery", label: "Recovery", ok: recovery == null ? null : recovery >= 67, value: recovery },
    { key: "sleep", label: "Sleep", ok: sleep == null ? null : sleep >= 75, value: sleep },
    { key: "form", label: "Form", ok: form == null ? null : form >= -10 && form <= 25, value: form },
  ];
  const open = conds[0].ok === true && conds[2].ok === true && conds[1].ok !== false;
  return { open, conds };
}

/**
 * A PR in reach on each of a day's lifts that has been holding or climbing (best estimated max over the last
 * 4 weeks against the 4 before): one rep more than your best at today's working weight or heavier, or at a
 * new weight the fewest reps that beat your best estimated max. Best three, steepest climb first.
 * [{exercise, weight, reps, best, kind: "reps" | "both" | "e1rm", e1rm, bestE1rm, trend}]
 */
export function liftPrTargets(sets, items, { date = localDate(), snapshot = null, inc = 5, equipFor = () => null } = {}) {
  const before = sets.filter((s) => s.date < date);
  const bests = computeBests(before, snapshot);
  const out = [];
  for (const it of items || []) {
    if (!it?.exercise || isWarmup(it.exercise)) continue;
    const range = parseRepRange(it.targetReps);
    if (range.unit !== "reps" || range.lo == null) continue;
    const hist = exerciseHistory(before, it.exercise);
    if (hist.length < 3) continue;
    const recent = hist.filter((h) => h.date >= addDays(date, -28)).map((h) => h.e1rm);
    const prior = hist.filter((h) => h.date < addDays(date, -28) && h.date >= addDays(date, -56)).map((h) => h.e1rm);
    const trend = recent.length && prior.length ? Math.max(...recent) / Math.max(...prior) - 1 : hist.at(-1).e1rm / hist.at(-2).e1rm - 1;
    if (!(trend >= 0)) continue;
    const w = +nextTarget(it, hist, inc, { equip: equipFor(it.exercise) }).weight;
    const b = bests.get(canon(it.exercise));
    if (!(w > 0) || !b) continue;
    let bestReps = 0;
    for (const [bw, r] of b.repsAt) if (bw >= w) bestReps = Math.max(bestReps, r);
    if (bestReps > 0) {
      const reps = bestReps + 1;
      if (reps > range.hi + 3 || reps > 20) continue;
      const e = e1rm(w, reps);
      out.push({ exercise: it.exercise, weight: w, reps, best: bestReps, kind: e > b.e1rm + 0.05 ? "both" : "reps", e1rm: e, bestE1rm: b.e1rm, trend });
    } else {
      let reps = Math.max(1, range.lo);
      while (reps <= 12 && e1rm(w, reps) <= b.e1rm + 0.05) reps++;
      if (reps > Math.min(12, range.hi)) continue;
      out.push({ exercise: it.exercise, weight: w, reps, best: 0, kind: "e1rm", e1rm: e1rm(w, reps), bestE1rm: b.e1rm, trend });
    }
  }
  return out.sort((a, b) => b.trend - a.trend).slice(0, 3);
}

const DISTANCES = [["1 mile", "Mile", 1.609344], ["2 mile", "2 miles", 3.218688], ["5k", "5K", 5]];
/**
 * A time trial your current race projection says you can beat: for the mile, 2 miles and 5K, the projection
 * (without the hill allowance) carried down by Riegel against your best of the last year; the biggest
 * margin wins, if it's 3 s or more. {name, label, best, bestDate, pred, gain} or null.
 */
export function runPrTarget(acts, projSec, settings, date = localDate()) {
  if (!projSec) return null;
  const km = settings.raceKm || 12, flat = projSec - (settings.hillPenaltySec ?? 60);
  const year = recentBests(acts, date, 365);
  const opts = DISTANCES.map(([key, label, dk]) => {
    const b = year[key];
    if (!b) return null;
    const pred = riegel(flat, km, dk);
    return { name: key, label, best: b.time, bestDate: b.date, pred, gain: b.time - pred };
  }).filter((x) => x && x.gain >= 3);
  return opts.sort((a, b) => b.gain / b.best - a.gain / a.best)[0] || null;
}

/** Runs where a time trial can stand in for the planned session. */
export const TT_TYPES = new Set(["check", "threshold", "kpace", "racepace", "quick", "fartlek"]);

// ════════════════════════════ experiments ════════════════════════════
export const METRICS = {
  eff: { label: "Easy-run efficiency", short: "efficiency", better: 1, kind: "ratio" },
  drift: { label: "Heart-rate drift", short: "drift", better: -1, kind: "pct" },
  lift: { label: "Top sets vs your best", short: "top sets", better: 1, kind: "ratio" },
  watts: { label: "Erg power vs usual", short: "erg power", better: 1, kind: "ratio" },
  recovery: { label: "Next-morning recovery", short: "recovery", better: 1, kind: "pts" },
  sleep: { label: "Sleep score that night", short: "sleep", better: 1, kind: "pts" },
};

export const EXPERIMENTS = [
  { kind: "carbs", title: "Carbs before long runs", on: "long", ask: "Carbs in the 2 hours before your long run?",
    a: "Carbs", b: "Fasted", doA: "Eat carbs in the 2 hours before: toast, a bagel or a banana.", doB: "Run it fasted: water or black coffee only.",
    metrics: ["drift", "eff", "recovery"], weeks: 8, why: "Whether fuel before a long run keeps your heart rate from drifting late." },
  { kind: "caffeine", title: "Caffeine before lifting", on: "lift", ask: "Caffeine in the hour before you lifted?",
    a: "Caffeine", b: "None", doA: "Coffee or a caffeine drink in the hour before.", doB: "No caffeine after lunch.",
    metrics: ["lift", "sleep"], weeks: 6, why: "Whether it moves your top sets, and what it costs your sleep that night." },
  { kind: "order", title: "Lift before or after the erg", on: "lift+erg", auto: "order",
    a: "Lift first", b: "Erg first", doA: "Lift, then the erg.", doB: "Erg, then lift.",
    metrics: ["lift", "watts", "recovery"], weeks: 6, why: "Which order costs your lifts and your erg the least. Read from your logs and the watch." },
  { kind: "timeofday", title: "Morning or evening easy runs", on: "easy", auto: "time",
    a: "Morning", b: "Evening", doA: "Run before noon.", doB: "Run after 4 PM.",
    metrics: ["eff", "recovery"], weeks: 6, why: "When your easy runs cover the most ground per heartbeat. Read from the run's start time." },
  { kind: "rest", title: "Longer rest between sets", on: "lift", ask: "Did you rest a full 3 minutes between sets?",
    a: "3 min", b: "Usual", doA: "Rest a full 3 minutes between sets.", doB: "Rest as usual: the timer.",
    metrics: ["lift"], weeks: 6, why: "Whether longer rests buy you heavier top sets." },
];
export const ON_LABEL = { long: "long-run days", lift: "lift days", "lift+erg": "days with a lift and an erg", easy: "easy-run days", run: "run days", any: "every day" };

/** What a day holds, for experiments: {run, long, easy, lift, erg}, from the plan or what was done. */
export function dayKinds(sessions = [], acts = [], sets = []) {
  const runs = sessions.filter((s) => s.kind === "run" || s.kind === "race");
  return {
    run: runs.length > 0 || acts.some(isRun),
    long: runs.some((s) => ["long", "longhills"].includes(s.type)) || acts.some((a) => isRun(a) && a.moving >= 50 * 60),
    easy: runs.some((s) => ["easy", "rw", "long"].includes(s.type)) || acts.some((a) => isRun(a) && a.workoutType !== 1),
    lift: sessions.some((s) => s.kind === "lift") || workingSets(sets).length > 0,
    erg: sessions.some((s) => s.kind === "erg" && !s.optional) || acts.some((a) => isErg(a) && !isWalk(a)),
  };
}
export const fits = (on, k) => (on === "any" ? true : on === "lift+erg" ? k.lift && k.erg : !!k[on]);
export const specOf = (exp) => ({ ...(EXPERIMENTS.find((e) => e.kind === exp.kind) || {}), ...exp });

/** A or B for a day: eligible days from the start alternate A, B, A, B… (`kindsOn(date)` → dayKinds). */
export function assignment(exp, date, kindsOn) {
  const sp = specOf(exp);
  if (!fits(sp.on, kindsOn(date))) return null;
  let i = 0;
  for (let d = exp.start; d < date; d = addDays(d, 1)) if (fits(sp.on, kindsOn(d))) i++;
  return i % 2 === 0 ? "a" : "b";
}

/**
 * What a day's outcome numbers were, keyed by metric. `ctx` carries the day's marks and the next-morning
 * lookups: {runsOn, liftsOn, ergsOn, actsOn, nextRecovery, nextSleep}.
 */
export function dayOutcome(date, ctx) {
  const run = (ctx.runsOn.get(date) || []).find((x) => x.ratio != null);
  const longest = (ctx.actsOn.get(date) || []).filter(isRun).sort((a, b) => b.moving - a.moving)[0];
  const lift = (ctx.liftsOn.get(date) || []).find((x) => x.ratio != null);
  const erg = (ctx.ergsOn.get(date) || []).find((x) => x.ratio != null);
  return {
    eff: run ? run.ratio : null, drift: longest?.drv?.drift ?? null, lift: lift ? lift.ratio : null, watts: erg ? erg.ratio : null,
    recovery: ctx.nextRecovery(date), sleep: ctx.nextSleep(date),
  };
}

/** Which arm a day actually landed in: the answer you logged, or for auto tests what the data shows. */
export function armOf(exp, date, ctx) {
  const sp = specOf(exp);
  if (sp.auto === "order") {
    const lift = (ctx.liftsOn.get(date) || []).find((x) => x.t0 != null);
    const erg = (ctx.actsOn.get(date) || []).filter((a) => isErg(a) && !isWalk(a) && a.startEpoch);
    if (!lift || !erg.length) return null;
    return lift.t0 < Math.min(...erg.map((a) => a.startEpoch * 1000)) ? "a" : "b";
  }
  if (sp.auto === "time") {
    const run = (ctx.actsOn.get(date) || []).find((a) => isRun(a) && a.start);
    if (!run) return null;
    const h = +run.start.slice(11, 13);
    return h < 12 ? "a" : h >= 16 ? "b" : null;
  }
  const did = exp.log?.[date]?.did;
  return did == null ? null : did ? "a" : "b";
}

/**
 * Results so far: for each metric, A against B ({metric, cmp, better}), plus the days in each arm.
 * Today counts once its outcome is in (the next-morning numbers wait for tomorrow).
 */
export function experimentResults(exp, ctx, today = localDate()) {
  const sp = specOf(exp);
  const last = exp.end < today ? exp.end : today;
  const days = [];
  for (let d = exp.start; d <= last; d = addDays(d, 1)) {
    const arm = armOf(exp, d, ctx);
    if (!arm) continue;
    days.push({ date: d, arm, out: dayOutcome(d, ctx) });
  }
  const metrics = (sp.metrics || []).map((k) => {
    const pick = (arm) => days.filter((x) => x.arm === arm).map((x) => x.out[k]).filter((v) => v != null);
    const cmp = compare(pick("a"), pick("b"));
    const m = METRICS[k];
    const better = cmp.ready ? (cmp.diff * m.better > 0 ? "a" : cmp.diff * m.better < 0 ? "b" : null) : null;
    return { key: k, ...m, cmp, better };
  });
  return { days, n: { a: days.filter((x) => x.arm === "a").length, b: days.filter((x) => x.arm === "b").length }, metrics };
}

/** A metric's value in its own terms: "+2.1% vs usual" (ratios), "3.1%" (drift), "72" (scores). */
export function valText(m, v) {
  if (v == null || !isFinite(v)) return "—";
  if (m.kind === "ratio") { const r = round((v - 1) * 100, 1); return `${r > 0 ? "+" : r < 0 ? "−" : "±"}${Math.abs(r)}%`; }
  if (m.kind === "pct") return `${round(v, 1)}%`;
  return String(Math.round(v));
}
/** The gap between two values of a metric: "2.1%" (ratios, drift) or "4 points" (scores). */
export function gapText(m, diff) {
  if (diff == null || !isFinite(diff)) return "—";
  const a = Math.abs(diff);
  return m.kind === "ratio" ? `${round(a * 100, 1)}%` : m.kind === "pct" ? `${round(a, 1)} points` : `${Math.round(a)} point${Math.round(a) === 1 ? "" : "s"}`;
}

// ── the store: kv "experiments" ([{id, kind, title?, on?, metrics?, ask?, start, end, stopped?, log: {date: {did}}}]) ──
export async function getExperiments() { return (await kv.get("experiments")) || []; }
async function save(list) { await kv.set("experiments", list); return list; }
export const isActive = (e, d = localDate()) => !e.stopped && e.start <= d && e.end >= d;

export async function startExperiment(kind, { date = localDate(), title, on, metrics, ask } = {}) {
  const sp = EXPERIMENTS.find((e) => e.kind === kind);
  const custom = kind === "custom";
  if (!sp && !custom) throw new Error("Unknown experiment");
  const weeks = sp?.weeks || 6;
  const exp = { id: uid(), kind, start: date, end: addDays(date, weeks * 7 - 1), log: {} };
  if (custom) {
    const t = String(title || "").trim().replace(/[.!?]+$/, "");
    Object.assign(exp, { title: t, on: on || "any", metrics: metrics?.length ? metrics : ["recovery"], ask: ask || `${t}?`, a: "Did it", b: "Didn't", doA: `${t}.`, doB: "Skip it.", weeks });
  }
  return save([...(await getExperiments()), exp]);
}
export async function answerExperiment(id, date, did) {
  const list = await getExperiments();
  const e = list.find((x) => x.id === id);
  if (!e) return list;
  e.log = e.log || {};
  if (did == null) delete e.log[date]; else e.log[date] = { did: !!did, at: Date.now() };
  return save(list);
}
export async function stopExperiment(id, date = localDate()) {
  const list = await getExperiments();
  const e = list.find((x) => x.id === id);
  if (e) { e.stopped = date; if (e.end > date) e.end = date; }
  return save(list);
}
export async function removeExperiment(id) { return save((await getExperiments()).filter((x) => x.id !== id)); }
