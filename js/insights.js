// insights.js — training load and the analyses added in 2.1. Pure functions over local data;
// derive.js keeps the per-activity numbers (load, efficiency, heart-rate recovery, cadence) on
// each activity so the screens don't re-read heart-rate streams.
//
//   matchLifts        a strength workout recorded on the watch ↔ the session logged here
//   dailyLoads / pmc  training load (Banister TRIMP) → fitness (42-day), fatigue (7-day), form
//   energyLoads       no Strava: active calories above an ordinary day as load, so walks count (2.7)
//   runLoadRatio      this week's running load vs the 4-week average (load spikes)
//   recoveryScore     0–100 from HRV, resting HR, sleep and form
//   efficiency, interval heart-rate recovery, cadence, erg sessions
//   setQuality        push:pull balance, rep ranges and effort
//   sleepEffect       runs and lifts after short vs full nights
//   gainRate          body-weight trend against a lean-gain range
//   strengthForWeight estimated maxes per pound of body weight (2.2)
//   strainOf / strainTarget, usualRange, fitnessAge (2.4)
//   projectionTrend / raceSplits   the race projection over time and a split plan for race day
import { addDays, weekStart, localDate, daysBetween, median, mean, sd, sum, round, clamp, groupBy } from "./util.js";
import { isRun, isErg, isWalk, isLiftAct, categorize, workingSets, readiness, e1rm, minetti, recentBests, projectRace, exerciseHistory } from "./analytics.js";
import { classify, canon, LOWER, isTimed } from "./library.js";

// ════════════════════════════ lifts recorded twice ════════════════════════════
const isNoon = (ms) => { const d = new Date(ms); return d.getHours() === 12 && d.getMinutes() === 0 && d.getSeconds() === 0; };

/** Sessions logged in the app: one per date + workout name, with first/last set times when they're real. */
export function loggedLiftSessions(sets) {
  const g = groupBy(workingSets(sets), (s) => `${s.date}|${s.workoutName || "Lift"}`);
  return [...g.entries()].map(([key, arr]) => {
    const t = arr.filter((s) => s.loggedAt && !s.fromSnapshot && !(s.restored && isNoon(s.loggedAt))).map((s) => s.loggedAt);
    return { key, date: arr[0].date, name: arr[0].workoutName || "Lift", sets: arr,
      t0: t.length ? Math.min(...t) : null, t1: t.length ? Math.max(...t) : null, rpe: mean(arr.map((s) => +s.rpe).filter((x) => x > 0)) };
  });
}

/**
 * Pair the watch's recording of a lift with the session logged here, so one lift counts once.
 * Strength workouts (Strava's WeightTraining) match by overlapping time (sets logged during the watch
 * workout, ±20 min) or, for sessions without real set times, one-to-one on the same day. A catch-all
 * workout (Strava's "Workout" or HIIT, which is how some other watch workout types arrive) matches
 * only when sets were logged while it was running.
 */
export function matchLifts(acts, sets) {
  const sessions = loggedLiftSessions(sets);
  const byDate = groupBy(sessions, (s) => s.date);
  const byAct = new Map(), byKey = new Map();
  const liftActs = acts.filter(isLiftAct);
  const pass = (list, slack) => {
    for (const a of list) {
      if (!a.startEpoch) continue;
      const start = a.startEpoch * 1000, end = start + (a.elapsed || a.moving || 0) * 1000;
      const open = (byDate.get(a.date) || []).filter((s) => s.t0 != null && !byKey.has(s.key));
      let best = null, bestOv = -Infinity;
      for (const s of open) {
        const ov = Math.min(end + slack, s.t1) - Math.max(start - slack, s.t0);
        if (ov >= 0 && ov > bestOv) { best = s; bestOv = ov; }
      }
      if (!best) continue;
      byAct.set(a.id, best);
      // A second plan logged inside the same watch workout (all its sets while it ran) is the same workout.
      for (const s of open) if (s === best || (s.t0 >= start && s.t1 <= end)) byKey.set(s.key, a);
    }
  };
  pass(liftActs, 20 * 60 * 1000);
  pass(acts.filter((a) => categorize(a) === "other"), 0);
  for (const [date, list] of groupBy(liftActs.filter((a) => !byAct.has(a.id)), (a) => a.date)) {
    const open = (byDate.get(date) || []).filter((s) => s.t0 == null && !byKey.has(s.key));
    if (list.length === 1 && open.length === 1) { byAct.set(list[0].id, open[0]); byKey.set(open[0].key, list[0]); }
  }
  return { byAct, byKey, sessions };
}

// ════════════════════════════ training load ════════════════════════════
/** Typical load per minute when there's no heart rate (and the defaults for planned sessions). */
export const LOAD_PER_MIN = { run: 1.4, quality: 2.1, race: 3.2, erg: 1.2, walk: 0.35, lift: 0.45, mobility: 0.2, other: 0.6 };

/** Banister TRIMP from an average heart rate (men's weighting). */
export function trimp(minutes, hr, rest, max) {
  if (!hr || !minutes || !(max > rest)) return null;
  const x = clamp((hr - rest) / (max - rest), 0, 1);
  return minutes * x * 0.64 * Math.exp(1.92 * x);
}
/** TRIMP second by second from a heart-rate stream. */
export function streamTrimp(st, rest, max) {
  if (!st?.hr || !st?.t || !(max > rest)) return null;
  let tot = 0;
  for (let i = 1; i < st.t.length; i++) {
    const dt = st.t[i] - st.t[i - 1];
    if (dt <= 0 || dt > 30 || st.hr[i] == null) continue;
    const x = clamp((st.hr[i] - rest) / (max - rest), 0, 1);
    tot += (dt / 60) * x * 0.64 * Math.exp(1.92 * x);
  }
  return tot;
}

/** Resting HR for the load formula: median of the last 60 days on file (55 when there's none). */
export function restingBase(days) {
  const v = days.filter((d) => d.rhr != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-60).map((d) => d.rhr);
  return v.length >= 3 ? median(v) : 55;
}

/** Load of one Strava activity: the stored figure (stream-based where there was one), else from average HR, else by type. */
export function actLoad(a, rest, max) {
  if (a.drv?.load != null) return a.drv.load;
  const min = (a.moving || 0) / 60;
  return trimp(min, a.avgHr, rest, max) ?? min * (LOAD_PER_MIN[categorize(a)] ?? 0.6);
}

/** A logged lift with no watch recording: its length (from set times) × an effort-scaled rate. */
export function liftSessionLoad(s) {
  const min = s.t0 != null ? clamp((s.t1 - s.t0) / 60000 + 8, 15, 100) : clamp(s.sets.length * 2.5, 15, 90);
  return min * clamp(0.3 + 0.05 * ((s.rpe || 7.5) - 6), 0.25, 0.55);
}

/**
 * Map date → the day's total load. A watch-recorded lift stands in for its logged twin, never both.
 * A phone with no synced workouts at all (no Strava) also counts Apple Health's active calories (2.7).
 */
export function dailyLoads(acts, sets, rest, max, days = null) {
  const m = new Map();
  const add = (d, v) => m.set(d, (m.get(d) || 0) + v);
  for (const a of acts) add(a.date, actLoad(a, rest, max));
  const { sessions, byKey } = matchLifts(acts, sets);
  for (const s of sessions) if (!byKey.has(s.key)) add(s.date, liftSessionLoad(s));
  if (!acts.length && days?.length) for (const [d, v] of energyLoads(days, new Map(m))) add(d, v);
  return m;
}

/** Load per active calorie: a walk runs ~0.35 load a minute at ~3 kcal, a run ~1.4 at ~10, a lift ~0.45 at ~3.5. */
export const LOAD_PER_KCAL = 0.12;
/**
 * Walks and runs the watch saw but nothing synced: active calories above an ordinary day (the 20th
 * percentile of the previous six weeks, or 250 kcal until there are 10 days) become load, less what
 * that day's logged lifts already count. `lifts` maps date → lift load.
 */
export function energyLoads(days, lifts = new Map()) {
  const out = new Map();
  const e = days.filter((d) => d.energy > 0).sort((a, b) => a.date.localeCompare(b.date));
  e.forEach((d, i) => {
    const prev = e.slice(Math.max(0, i - 42), i).filter((x) => x.date >= addDays(d.date, -42)).map((x) => x.energy).sort((x, y) => x - y);
    const base = prev.length >= 10 ? prev[Math.floor(prev.length * 0.2)] : 250;
    const extra = d.energy - base - (lifts.get(d.date) || 0) / LOAD_PER_KCAL;
    if (extra > 0) out.set(d.date, extra * LOAD_PER_KCAL);
  });
  return out;
}

const K = (tau) => 1 - Math.exp(-1 / tau);
/** Fitness (42-day average load), fatigue (7-day) and form (fitness − fatigue going into each day). */
export function pmc(loads, from, to) {
  const first = [...loads.keys()].sort()[0];
  const start = first && first < from ? first : from;
  let ctl = 0, atl = 0;
  const out = [];
  for (let d = start; d <= to; d = addDays(d, 1)) {
    const tsb = ctl - atl, L = loads.get(d) || 0;
    ctl += (L - ctl) * K(42); atl += (L - atl) * K(7);
    if (d >= from) out.push({ date: d, load: L, ctl, atl, tsb });
  }
  return out;
}

/**
 * What a typical minute of each kind costs you (last 8 weeks), and the daily background (walks etc.).
 * `matched` (matchLifts().byAct) marks catch-all watch workouts that were really lifts.
 */
export function personalRates(acts, rest, max, date, settings, matched = new Map()) {
  const isLift = (a) => isLiftAct(a) || matched.has(a.id);
  const since = addDays(date, -56);
  const rate = (list, dflt) => {
    const r = list.filter((a) => a.moving >= 600).map((a) => actLoad(a, rest, max) / (a.moving / 60));
    return r.length >= 3 ? median(r) : dflt;
  };
  const runs = acts.filter((a) => isRun(a) && a.date >= since && a.workoutType !== 1 && a.avgHr);
  const bgFrom = addDays(date, -28);
  return {
    easy: rate(runs.filter((a) => a.avgHr <= settings.easyCap + 5), LOAD_PER_MIN.run),
    quality: rate(runs.filter((a) => a.avgHr > settings.easyCap + 5), LOAD_PER_MIN.quality),
    lift: rate(acts.filter((a) => isLift(a) && a.date >= since), LOAD_PER_MIN.lift),
    erg: rate(acts.filter((a) => isErg(a) && !isWalk(a) && a.date >= since), LOAD_PER_MIN.erg),
    background: sum(acts.filter((a) => a.date >= bgFrom && a.date < date && !isRun(a) && !isLift(a) && !(isErg(a) && !isWalk(a))).map((a) => actLoad(a, rest, max))) / 28,
  };
}

/** Expected load of a day's prescribed sessions (optional ones left out) plus the usual background. */
export function plannedLoad(sessions, rates) {
  let L = rates.background;
  for (const s of sessions) {
    if (s.optional) continue;
    if (s.kind === "run") L += (s.run || s.mins || 0) * (["easy", "rw", "long", "check"].includes(s.type) ? rates.easy : rates.quality);
    else if (s.kind === "race") L += (s.run || 60) * LOAD_PER_MIN.race;
    else if (s.kind === "lift") L += (s.mins || 40) * rates.lift;
    else if (s.kind === "erg") L += (s.mins || 30) * rates.erg;
  }
  return L;
}

/** Carry fitness and fatigue forward through planned days: [{date, ctl, atl, tsb}]. */
export function projectForm(last, from, to, loadFor) {
  let { ctl, atl } = last;
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const tsb = ctl - atl, L = loadFor(d);
    ctl += (L - ctl) * K(42); atl += (L - atl) * K(7);
    out.push({ date: d, ctl, atl, tsb, load: L });
  }
  return out;
}

/** Load history and today's fitness/fatigue/form, for Today and Stats. */
export function trainingContext(data, settings, date = localDate(), fromDays = 90) {
  const rest = restingBase(data.days), max = settings.maxHR || 185;
  const loads = dailyLoads(data.acts, data.sets, rest, max, data.days);
  const series = pmc(loads, addDays(date, -fromDays), date);
  const now = series.at(-1);
  return { rest, max, loads, series, form: now ? now.tsb : null, ctl: now?.ctl ?? null, atl: now?.atl ?? null, fromEnergy: !data.acts.length && data.days.some((d) => d.energy > 0) };
}

/** Words for a form number. */
export function formLabel(tsb) {
  if (tsb > 15) return "very fresh";
  if (tsb >= 5) return "fresh";
  if (tsb > -10) return "neutral";
  if (tsb >= -30) return "building";
  return "overreaching";
}

/** Running load over the last 7 days against the 28-day weekly average (null until there's history). */
export function runLoadRatio(acts, date, rest, max) {
  const load = (a) => (isRun(a) ? actLoad(a, rest, max) : 0);
  const acute = sum(acts.filter((a) => a.date > addDays(date, -7) && a.date <= date).map(load));
  const chronic = sum(acts.filter((a) => a.date > addDays(date, -28) && a.date <= date).map(load)) / 4;
  if (chronic < 60) return null;
  return { acute, chronic, ratio: acute / chronic };
}

// ════════════════════════════ recovery score ════════════════════════════
/**
 * 0–100: HRV (35%), resting HR (25%), sleep (25%) and form (15%), reweighted when one is missing.
 * Illness signals take points off, and the plan's readiness rules cap it (Recover ≤ 33, Go easy ≤ 66).
 */
export function recoveryScore(days, acts, date, settings, form = null) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const win = (key, a, b) => { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) { const v = byDate.get(d)?.[key]; if (v != null) out.push(v); } return out; };
  const parts = [];
  const hb = win("hrv", addDays(date, -30), addDays(date, -4)), hn = win("hrv", addDays(date, -2), date);
  if (hb.length >= 5 && hn.length) {
    const base = mean(hb), spread = Math.max(sd(hb) || 0, base * 0.06), now = mean(hn);
    parts.push({ key: "hrv", label: "HRV", w: 0.35, score: clamp(70 + 20 * ((now - base) / spread), 0, 100), detail: `${Math.round(now)} ms vs ${Math.round(base)}` });
  }
  const rb = win("rhr", addDays(date, -33), addDays(date, -4));
  const rn = byDate.get(date)?.rhr ?? byDate.get(addDays(date, -1))?.rhr;
  if (rb.length >= 5 && rn != null) {
    const base = median(rb);
    parts.push({ key: "rhr", label: "Resting HR", w: 0.25, score: clamp(75 - 7 * (rn - base), 0, 100), detail: `${Math.round(rn)} vs ${Math.round(base)}` });
  }
  const last = byDate.get(date)?.sleepMin, s3 = win("sleepMin", addDays(date, -2), date);
  if (last != null || s3.length) {
    const h = (last ?? mean(s3)) / 60, h3 = s3.length ? mean(s3) / 60 : h;
    const sc = (x) => clamp((x - 4) * 25, 0, 100);
    parts.push({ key: "sleep", label: "Sleep", w: 0.25, score: 0.7 * sc(h) + 0.3 * sc(h3), detail: `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, "0")}m` });
  }
  if (parts.length < 2) return null;
  if (form != null && isFinite(form)) parts.push({ key: "form", label: "Load", w: 0.15, score: clamp(70 + 2 * form, 0, 100), detail: `form ${form > 0 ? "+" : ""}${Math.round(form)}` });
  let score = sum(parts.map((p) => p.score * p.w)) / sum(parts.map((p) => p.w));
  const r = readiness(days, acts, date, settings);
  score -= 8 * (r.illness?.length || 0);
  if (r.level === "bad") score = Math.min(score, 33);
  else if (r.level === "warn") score = Math.min(score, 66);
  score = Math.round(clamp(score, 1, 100));
  for (const p of parts) p.score = Math.round(p.score);
  return { score, level: score >= 67 ? "good" : score >= 34 ? "warn" : "bad", parts, readiness: r };
}

// ════════════════════════════ per-run numbers ════════════════════════════
/** Grade-adjusted meters per heartbeat after the first 10 minutes (aerobic efficiency). */
export function streamEfficiency(st) {
  if (!st?.hr || !st?.d || !st?.t) return null;
  let eq = 0, beats = 0;
  for (let i = 1; i < st.t.length; i++) {
    if (st.t[i] <= 600) continue;
    const dt = st.t[i] - st.t[i - 1], dd = st.d[i] - st.d[i - 1];
    if (dt <= 0 || dt > 30 || st.moving?.[i] === false || st.hr[i] == null) continue;
    const g = dd > 0.5 && st.alt ? (st.alt[i] - st.alt[i - 1]) / dd : 0;
    eq += (dd * minetti(g)) / minetti(0);
    beats += (st.hr[i] / 60) * dt;
  }
  return beats > 300 ? eq / beats : null;
}
/** Meters per heartbeat from the averages (no hill correction). */
export const avgEfficiency = (a) => (a.avgHr && a.moving && a.distance ? (a.distance / a.moving) / (a.avgHr / 60) : null);
/** An easy run worth judging efficiency on. */
export const isEasyRun = (a, settings) => isRun(a) && a.workoutType !== 1 && a.avgHr && a.avgHr <= settings.easyCap + 5 && a.moving >= 900 && a.distance > 0;

/** Heart-rate drop in the 60 s after each hard peak (rep ends), median of the run's reps. Faster drops = fitter. */
export function intervalRecovery(st, settings) {
  if (!st?.hr || !st?.t || st.t.length < 30) return null;
  const { t, hr } = st, n = t.length, thr = settings.thrLo || 158;
  const drops = [];
  let lastPeak = -1e9;
  for (let i = 1; i < n; i++) {
    const h = hr[i];
    if (h == null || h < thr || t[i] - lastPeak < 90) continue;
    let isMax = true;
    for (let k = i - 1; k >= 0 && t[i] - t[k] <= 30; k--) if (hr[k] > h) { isMax = false; break; }
    for (let k = i + 1; isMax && k < n && t[k] - t[i] <= 30; k++) if (hr[k] > h) isMax = false;
    if (!isMax) continue;
    let k = i;
    while (k < n && t[k] - t[i] < 60) k++;
    if (k >= n || t[k] - t[i] > 75) continue;
    const drop = h - hr[k];
    if (drop >= 8) { drops.push(drop); lastPeak = t[i]; }
  }
  return drops.length >= 2 ? { hrr: Math.round(median(drops)), n: drops.length } : null;
}

/** Weekly averages of a value: [{x: weekStart, y, n}] for weeks with data. */
export function weeklyMean(items, dateOf, valOf, from, to) {
  const g = groupBy(items.filter((x) => { const d = dateOf(x); return d >= from && d <= to && valOf(x) != null; }), (x) => weekStart(dateOf(x)));
  return [...g.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([w, arr]) => ({ x: w, y: mean(arr.map(valOf)), n: arr.length }));
}

/** BikeErg and RowErg sessions with power and split. */
/**
 * Erg sessions with machine, watts and split. Without power from Strava, watts come from the PM5's own
 * pace formula (watts = 2.8 / pace³, pace in seconds per meter; a BikeErg meter counts half a RowErg meter).
 */
export function ergSessions(acts, from = "0000") {
  return acts.filter((a) => isErg(a) && !isWalk(a) && a.date >= from && a.moving >= 300).map((a) => {
    const bike = /ride|bike/i.test(`${a.sport} ${a.name}`);
    const est = !a.watts && a.distance > 0 ? 2.8 / (a.moving / (a.distance / (bike ? 2 : 1))) ** 3 : null;
    return { a, machine: bike ? "BikeErg" : "RowErg", watts: a.watts || (est && est < 2000 ? est : null), estimated: !a.watts && !!est,
      split: a.distance > 0 ? a.moving / (a.distance / (bike ? 1000 : 500)) : null, splitLabel: bike ? "/1000 m" : "/500 m", min: a.moving / 60 };
  });
}

// ════════════════════════════ strength quality ════════════════════════════
/** "push", "pull" or null (laterals, legs, core). */
export function moveKind(name) {
  const { primary } = classify(name);
  if (LOWER.has(primary) || primary === "core" || primary === "warmup") return null;
  const n = canon(name).toLowerCase();
  if (/rear delt|face pull|row|pull|chin|shrug|curl/.test(n) || primary === "back" || primary === "biceps") return "pull";
  if (/press|push-up|dip|fly|skull|extension|kickback|pushdown/.test(n) || primary === "chest" || primary === "triceps") return "push";
  return null;
}

/** Last `days` of lifting: push vs pull sets, share of sets in the 6–20 rep growth range, and effort. */
export function setQuality(sets, date, days = 28) {
  const from = addDays(date, -days);
  const ws = workingSets(sets).filter((s) => s.date > from && s.date <= date && +s.reps > 0);
  if (ws.length < 6) return null;
  let push = 0, pull = 0;
  for (const s of ws) { const k = moveKind(s.exercise); if (k === "push") push++; else if (k === "pull") pull++; }
  const withRpe = ws.filter((s) => +s.rpe > 0);
  return { n: ws.length, push, pull, ratio: push ? pull / push : null,
    // Holds and carries log seconds, not reps: they don't count for or against the rep range.
    inRange: (() => { const rs = ws.filter((s) => !isTimed(s.exercise)); return rs.length ? rs.filter((s) => +s.reps >= 6 && +s.reps <= 20).length / rs.length : 1; })(),
    rpeShare: withRpe.length / ws.length, avgRpe: withRpe.length ? mean(withRpe.map((s) => +s.rpe)) : null,
    hardShare: withRpe.length ? withRpe.filter((s) => +s.rpe >= 7).length / withRpe.length : null };
}

// ════════════════════════════ sleep vs performance ════════════════════════════
const SHORT = 390, FULL = 450; // minutes: under 6.5 h vs 7.5 h or more
/** Easy-run efficiency and lift strength after short vs full nights. Each needs 3+ of both. */
export function sleepEffect(acts, sets, days, settings) {
  const sleepOn = new Map(days.filter((d) => d.sleepMin).map((d) => [d.date, d.sleepMin]));
  const split = (rows) => {
    const s = rows.filter((x) => x.m < SHORT).map((x) => x.v), f = rows.filter((x) => x.m >= FULL).map((x) => x.v);
    return s.length >= 3 && f.length >= 3 ? { short: mean(s), full: mean(f), pct: (mean(s) / mean(f) - 1) * 100, n: [s.length, f.length] } : null;
  };
  const runRows = acts.filter((a) => isEasyRun(a, settings)).map((a) => ({ m: sleepOn.get(a.date), v: a.drv?.ef ?? avgEfficiency(a) })).filter((x) => x.m != null && x.v);
  const byEx = groupBy(workingSets(sets).filter((s) => +s.reps > 0), (s) => canon(s.exercise));
  const liftRows = [];
  for (const s of loggedLiftSessions(sets)) {
    const m = sleepOn.get(s.date);
    if (m == null) continue;
    const ratios = [];
    for (const [key, arr] of groupBy(s.sets, (x) => canon(x.exercise))) {
      const top = Math.max(...arr.map((x) => e1rm(x.weight, x.reps)));
      const prior = (byEx.get(key) || []).filter((x) => x.date < s.date && x.date >= addDays(s.date, -42)).map((x) => e1rm(x.weight, x.reps));
      const best = prior.length ? Math.max(...prior) : 0;
      if (top > 0 && best > 0) ratios.push(top / best);
    }
    if (ratios.length) liftRows.push({ m, v: mean(ratios) });
  }
  return { run: split(runRows), lift: split(liftRows) };
}

// ════════════════════════════ body ════════════════════════════
/** Body-weight trend over the last 8 weeks (least squares): lb and % of body weight per month. */
// ════════════════════════════ strain, usual ranges, fitness age (2.4) ════════════════════════════
export const STRAIN_K = 80;
/** A day's load (TRIMP) on a 0–21 scale like Whoop's strain: quick to climb, slow to top out (80 → 13, 150 → 18). */
export const strainOf = (load) => round(21 * (1 - Math.exp(-(load || 0) / STRAIN_K)), 1);
/** Today's strain range from the morning's recovery score: build, hold or restore. */
export function strainTarget(level) {
  return { good: { lo: 14, hi: 18, label: "Build" }, warn: { lo: 10, hi: 14, label: "Hold" }, bad: { lo: 0, hi: 10, label: "Restore" } }[level] || null;
}

/** Your usual range for a daily value: mean ± 1 SD over the `n` days before `to` (null under 10 days). */
export function usualRange(values, to, n = 60) {
  const v = values.filter((p) => p.x < to && p.x >= addDays(to, -n)).map((p) => p.y);
  if (v.length < 10) return null;
  const m = mean(v), s = sd(v) || 0;
  return { lo: m - s, hi: m + s, mean: m, n: v.length };
}

// HUNT3 Fitness Study (NTNU CERG): average VO₂ max of healthy adults by age group, mL/kg/min.
export const VO2_NORMS = { male: [[25, 54], [35, 49], [45, 47], [55, 42], [65, 39], [75, 34]], female: [[25, 43], [35, 40], [45, 38], [55, 34], [65, 31], [75, 27]] };
/** The HUNT average VO₂ max at an age, interpolated between age groups. */
export function vo2Norm(age, sex) {
  const t = VO2_NORMS[sex];
  if (!t || !(age > 0)) return null;
  const a = clamp(age, 20, 90);
  let i = t.findIndex((row, k) => k < t.length - 1 && a >= row[0] && a <= t[k + 1][0]);
  if (i < 0) i = a < t[0][0] ? 0 : t.length - 2;
  const [a1, v1] = t[i], [a2, v2] = t[i + 1];
  return v1 + ((a - a1) / (a2 - a1)) * (v2 - v1);
}
/** Fitness age: the age at which the average healthy adult in the HUNT study has this VO₂ max (20–90). */
export function fitnessAge(vo2, sex) {
  const t = VO2_NORMS[sex];
  if (!t || !(vo2 > 0)) return null;
  for (let i = 0; i < t.length - 1; i++) {
    const [a1, v1] = t[i], [a2, v2] = t[i + 1];
    if (vo2 <= v1 && vo2 >= v2) return Math.round(a1 + ((v1 - vo2) / (v1 - v2)) * (a2 - a1));
  }
  // Past either end, carry on at that end's rate of decline.
  const [lo, hi] = vo2 > t[0][1] ? [t[0], t[1]] : [t.at(-2), t.at(-1)];
  const perYear = (lo[1] - hi[1]) / (hi[0] - lo[0]);
  return Math.round(clamp(lo[0] + (lo[1] - vo2) / perYear, 20, 90));
}

// ════════════════════════════ strength for your weight ════════════════════════════
/** Every weigh-in on file, one per day ([{x: date, y: lb}]); Health wins over a hand-logged one on the same day. */
export function bodyWeights(data) {
  const m = new Map();
  for (const e of data.bodyWeights || []) if (+e.weight > 0) m.set(e.date, +e.weight);
  for (const d of data.days || []) if (d.weight != null) m.set(d.date, +d.weight);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([x, y]) => ({ x, y }));
}

/** Body weight around a date: the average of weigh-ins within a week of it, else the nearest within three weeks. */
export function weightNear(ws, date) {
  const near = ws.filter((p) => Math.abs(daysBetween(p.x, date)) <= 7);
  if (near.length) return mean(near.map((p) => p.y));
  let best = null;
  for (const p of ws) { const g = Math.abs(daysBetween(p.x, date)); if (g <= 21 && (!best || g < best.g)) best = { g, y: p.y }; }
  return best ? best.y : null;
}

/**
 * Estimated 1RM per pound of body weight, each lift's best session per week, from `from` to `to`.
 * It only climbs when strength grows faster than weight. Changes compare the first two weeks with the
 * last two (first and last when there are only two or three). Dumbbell lifts count one dumbbell.
 */
export function strengthForWeight(data, keys, from, to) {
  const ws = bodyWeights(data);
  if (!ws.length) return null;
  const pctChange = (pts, f) => { const k = pts.length >= 4 ? 2 : 1; return (mean(pts.slice(-k).map(f)) / mean(pts.slice(0, k).map(f)) - 1) * 100; };
  const rows = [];
  for (const key of keys) {
    const best = new Map();
    for (const h of exerciseHistory(data.sets, key)) {
      if (h.date < from || h.date > to || !(h.e1rm > 0)) continue;
      const wk = weekStart(h.date), cur = best.get(wk);
      if (!cur || h.e1rm > cur.e1rm) best.set(wk, h);
    }
    const pts = [];
    for (const [wk, h] of [...best.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const bw = weightNear(ws, h.date);
      if (bw) pts.push({ x: wk, date: h.date, e1rm: h.e1rm, bw, y: h.e1rm / bw });
    }
    if (pts.length < 2) continue;
    rows.push({ key, pts, ratio: pts.at(-1).y, e1rm: pts.at(-1).e1rm, bw: pts.at(-1).bw,
      change: pctChange(pts, (p) => p.y), e1rmChange: pctChange(pts, (p) => p.e1rm), bwChange: pctChange(pts, (p) => p.bw) });
  }
  if (!rows.length) return null;
  return { rows, change: mean(rows.map((r) => r.change)), e1rmChange: mean(rows.map((r) => r.e1rmChange)), bwChange: mean(rows.map((r) => r.bwChange)) };
}

export function gainRate(points, date) {
  const from = addDays(date, -56);
  const p = points.filter((q) => q.x >= from && q.x <= date && q.y > 0).sort((a, b) => a.x.localeCompare(b.x));
  if (p.length < 4 || daysBetween(p[0].x, p.at(-1).x) < 21) return null;
  const xs = p.map((q) => daysBetween(from, q.x)), ys = p.map((q) => q.y);
  const mx = mean(xs), my = mean(ys);
  const den = sum(xs.map((x) => (x - mx) ** 2));
  if (!den) return null;
  const slope = sum(xs.map((x, i) => (x - mx) * (ys[i] - my))) / den;
  const perMonth = slope * 30.4, pct = (perMonth / my) * 100;
  return { perMonth, pct, n: p.length, avg: my, verdict: pct < -0.25 ? "losing" : pct <= 0.25 ? "holding" : pct <= 0.75 ? "lean" : "fast" };
}

/** Change in a dated series over `days` (latest vs the last value on or before the cut-off). */
export function changeOver(points, days, date = localDate()) {
  const p = points.filter((q) => q.y != null).sort((a, b) => a.x.localeCompare(b.x));
  if (!p.length) return null;
  const last = p.at(-1), ref = [...p].reverse().find((q) => q.x <= addDays(date, -days));
  return { last, ref, change: ref ? last.y - ref.y : null };
}

// ════════════════════════════ race ════════════════════════════
/** The race projection at the end of each of the last `weeks` weeks: [{x, y: seconds}]. */
export function projectionTrend(acts, settings, weeks = 16, date = localDate()) {
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const end = i === 0 ? date : addDays(weekStart(date), -7 * i + 6);
    const p = projectRace(recentBests(acts, end, 120), settings)[0];
    if (p) out.push({ x: end, y: Math.round(p.time) });
  }
  return out;
}

/** Doomsday Hill on the Bloomsday course: the climb tops out at the Vulture with 2.46 mi to go. */
export const DOOMSDAY = { fromMi: 4.3, toMi: 5.0 };

/**
 * Mile splits for a finish time, paced by effort: the first 2 km 5 s/km over (crowded start), the
 * hill penalty spent on Doomsday Hill, and both earned back evenly over the rest.
 */
export function raceSplits(goalSec, settings) {
  const km = settings.raceKm || 12, MI = 1.609344, totalMi = km / MI;
  const pen = settings.hillPenaltySec ?? 60;
  const bloomsday = /bloomsday/i.test(settings.raceName || "") && Math.abs(km - 12) < 0.05;
  const avg = goalSec / km;
  const hill = bloomsday ? [DOOMSDAY.fromMi * MI, DOOMSDAY.toMi * MI] : null;
  const startKm = Math.min(2, km / 3);
  const slow = 5 * startKm + (hill ? pen : 0);
  const free = km - startKm - (hill ? hill[1] - hill[0] : 0);
  const comp = slow / free;
  const cuts = [...new Set([0, startKm, ...(hill || []), km])].sort((a, b) => a - b);
  const pieces = cuts.slice(0, -1).map((a, i) => {
    const b = cuts[i + 1], mid = (a + b) / 2;
    const p = mid < startKm ? avg + 5 : hill && mid >= hill[0] && mid < hill[1] ? avg + pen / (hill[1] - hill[0]) : avg - comp;
    return { a, b, p };
  });
  const time = (a, b) => sum(pieces.map((q) => Math.max(0, Math.min(b, q.b) - Math.max(a, q.a)) * q.p));
  const rows = [];
  let cum = 0;
  for (let m = 1; m <= Math.ceil(totalMi - 1e-9); m++) {
    const a = (m - 1) * MI, b = Math.min(m * MI, km);
    const split = time(a, b);
    cum += split;
    const dist = (b - a) / MI;
    const onHill = hill && a < hill[1] && b > hill[0];
    rows.push({ label: dist < 0.999 ? `${round(totalMi, 2)}` : String(m), dist, split, pacePerMi: split / dist, cum,
      note: m === 1 ? "Crowded start: settle in a touch over goal pace." : onHill ? "Doomsday Hill: hold effort, not pace. Short quick steps; run over the top at the Vulture."
        : b >= km - 1e-9 ? "Everything left." : "" });
  }
  return { rows, avgPerMi: goalSec / totalMi, bloomsday };
}
