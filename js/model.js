// model.js — the fitness model, fitted to you (2.5).
//
// Banister's impulse-response model: performance = p0 + k1·fitness − k2·fatigue, where fitness and fatigue
// are your daily training load averaged over τ1 and τ2 days (Stats uses the textbook 42 and 7). Here τ1 and
// τ2 are fitted to your own easy runs, with efficiency (meters per heartbeat) as the measure of performance:
// every pair on a grid is solved by least squares for p0, k1 and k2, and the pair that explains your runs
// best wins. The plan, or a change to it, is then played forward to race day, and the efficiency it predicts
// becomes a finish time (same heart rate, proportionally faster).
import { addDays, daysBetween, mean, sum, weekday } from "./util.js";

const K = (tau) => 1 - Math.exp(-1 / tau);
export const STD = { t1: 42, t2: 7 };
const T1 = [14, 21, 28, 35, 42, 49, 56, 63, 70, 84];
const T2 = [2, 3, 4, 5, 6, 7, 8, 10, 12, 14];
/** How far the model may move a finish time either way: it only knows load, not hills or speed work. */
const MAX_SHIFT = 0.1;

/** Least squares for y = p0 + a·F + b·G (b ≤ 0, fatigue can only cost); falls back to y = p0 + a·F. */
function lsq(X, y) {
  const n = y.length;
  if (n < 4) return null;
  let sF = 0, sG = 0, sFF = 0, sGG = 0, sFG = 0, sy = 0, sFy = 0, sGy = 0;
  for (let i = 0; i < n; i++) {
    const [F, G] = X[i], v = y[i];
    sF += F; sG += G; sFF += F * F; sGG += G * G; sFG += F * G; sy += v; sFy += F * v; sGy += G * v;
  }
  const sse = (p0, a, b) => sum(y.map((v, i) => (v - (p0 + a * X[i][0] + b * X[i][1])) ** 2));
  const full = solve([[n, sF, sG], [sF, sFF, sFG], [sG, sFG, sGG]], [sy, sFy, sGy]);
  if (full && full[2] <= 0) return { p0: full[0], k1: full[1], k2: -full[2], sse: sse(...full) };
  const two = solve([[n, sF], [sF, sFF]], [sy, sFy]);
  return two ? { p0: two[0], k1: two[1], k2: 0, sse: sse(two[0], two[1], 0) } : null;
}

/** Gaussian elimination with partial pivoting; null when the system is singular. */
function solve(A, b) {
  const m = A.map((row, i) => [...row, b[i]]), n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/**
 * Fit the model to performance marks ([{date, y}], higher = better) and daily loads (Map date → load).
 * Returns {ok, fitted, t1, t2, p0, k1, k2, r2, r2Std, n, span, sd}. `fitted` is false when the data
 * can't pin the time constants down yet (fewer than 15 runs, under 8 weeks, or a weak fit): the model
 * then keeps the textbook 42 and 7 and only fits the rest. ok is false when efficiency hasn't tracked
 * load at all.
 */
export function fitModel(loads, marks, { minMarks = 15, minSpan = 56, minR2 = 0.15 } = {}) {
  const ms = marks.filter((m) => m.y > 0 && isFinite(m.y)).sort((a, b) => a.date.localeCompare(b.date));
  const n = ms.length;
  if (n < 6) return { ok: false, n, reason: "few" };
  const first = [...loads.keys()].sort()[0];
  const start = first && first < ms[0].date ? first : addDays(ms[0].date, -42);
  const days = [];
  for (let d = start; d <= ms.at(-1).date; d = addDays(d, 1)) days.push(d);
  const idx = new Map(days.map((d, i) => [d, i]));
  const L = days.map((d) => loads.get(d) || 0), at = ms.map((m) => idx.get(m.date)), y = ms.map((m) => m.y);
  const ybar = mean(y), sst = sum(y.map((v) => (v - ybar) ** 2));
  const pair = (t1, t2) => {
    const a = K(t1), b = K(t2), X = [];
    let F = 0, G = 0, j = 0;
    for (let i = 0; i < days.length && j < n; i++) {
      while (j < n && at[j] === i) { X.push([F, G]); j++; } // going into the day, before its own load
      F += (L[i] - F) * a; G += (L[i] - G) * b;
    }
    const f = lsq(X, y);
    return f && f.k1 > 0 ? { t1, t2, ...f, r2: sst > 0 ? 1 - f.sse / sst : 0 } : null;
  };
  let best = null;
  for (const t1 of T1) for (const t2 of T2) {
    if (t2 * 2 > t1) continue;
    const f = pair(t1, t2);
    if (f && (!best || f.sse < best.sse)) best = f;
  }
  const std = pair(STD.t1, STD.t2);
  const span = daysBetween(ms[0].date, ms.at(-1).date);
  const fitted = !!best && n >= minMarks && span >= minSpan && best.r2 >= minR2;
  const use = fitted ? best : std;
  if (!use) return { ok: false, n, span, reason: "flat" };
  return { ok: true, fitted, t1: use.t1, t2: use.t2, p0: use.p0, k1: use.k1, k2: use.k2, r2: use.r2, r2Std: std?.r2 ?? null,
    n, span, sd: Math.sqrt(use.sse / Math.max(1, n - 3)), first: ms[0].date, last: ms.at(-1).date };
}

/** Fitness and fatigue going into `from` (history only), then performance each day to `to` with loadFor(day). */
export function simulate(m, loads, from, to, loadFor = () => 0) {
  const a = K(m.t1), b = K(m.t2);
  let F = 0, G = 0;
  const first = [...loads.keys()].sort()[0];
  if (first) for (let d = first; d < from; d = addDays(d, 1)) { const L = loads.get(d) || 0; F += (L - F) * a; G += (L - G) * b; }
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    out.push({ date: d, F, G, p: m.p0 + m.k1 * F - m.k2 * G });
    const L = loadFor(d);
    F += (L - F) * a; G += (L - G) * b;
  }
  return out;
}

/** The model's day-by-day performance over history (for the fit chart): [{date, p}]. */
export function history(m, loads, from, to) {
  return simulate(m, new Map([...loads].filter(([d]) => d < from)), from, to, (d) => loads.get(d) || 0).map((x) => ({ date: x.date, p: x.p }));
}

/**
 * A finish time carried from now to race day: faster in proportion to the efficiency gained. Gains are
 * eased toward ±10% (tanh) rather than cut off there, so scenarios keep their order even when the model
 * is optimistic.
 */
export function raceTime(nowSec, pNow, pRace) {
  const gain = pRace / pNow - 1;
  return nowSec / (1 + MAX_SHIFT * Math.tanh(gain / MAX_SHIFT));
}

// ── what if ───────────────────────────────────────────────────────────
export const SCENARIOS = [
  { id: "plan", label: "The plan as written", sub: "Every session as prescribed, at your own load per minute." },
  { id: "tempo", label: "Add a tempo run every other week", sub: "30 min at threshold on Wednesdays; not in down weeks or the last three weeks." },
  { id: "nodown", label: "Skip the down weeks", sub: "Train through them at the load of the week before." },
  { id: "more", label: "10% more running", sub: "Every run a tenth longer until the last three weeks." },
  { id: "less", label: "10% less running", sub: "Every run a tenth shorter until the last three weeks." },
  { id: "off", label: "Two weeks off now", sub: "Sick or traveling: walks only, then back to the plan." },
];

/**
 * Daily load for a scenario from `from` to race day. `plan` gives what each day holds:
 * {sessionsFor(day), weekFor(day), plannedLoad(sessions), rates}.
 */
export function scenarioLoad(id, { from, race, sessionsFor, weekFor, plannedLoad, rates }) {
  const base = (d) => plannedLoad(sessionsFor(d));
  const taper = addDays(race, -21); // the last three weeks stay as written in every scenario
  const scaled = (k) => (d) => (d >= taper ? base(d) : plannedLoad(sessionsFor(d).map((s) => (s.kind === "run" ? { ...s, run: (s.run || s.mins || 0) * k } : s))));
  switch (id) {
    case "tempo": return (d) => base(d) + (weekday(d) === 2 && Math.floor(daysBetween(from, d) / 7) % 2 === 1 && !weekFor(d)?.down && d < addDays(race, -21) ? 30 * rates.quality : 0);
    case "nodown": return (d) => { let src = d; for (let k = 0; k < 3 && weekFor(src)?.down; k++) src = addDays(src, -7); return base(src); };
    case "more": return scaled(1.1);
    case "less": return scaled(0.9);
    case "off": return (d) => (d < addDays(from, 14) ? rates.background : base(d));
    default: return base;
  }
}

/**
 * Race day under each scenario: [{id, label, sub, p, time, delta}] where delta is seconds against the
 * plan (negative = faster). `nowSec` is today's race projection.
 */
export function whatIfs(m, loads, { today, race, nowSec, plan }) {
  const from = addDays(today, 1);
  const pNow = simulate(m, loads, today, today).at(-1).p;
  const rows = SCENARIOS.map((sc) => {
    const series = simulate(m, loads, from, race, scenarioLoad(sc.id, { ...plan, from, race }));
    const p = series.at(-1).p;
    return { ...sc, p, series, time: nowSec ? raceTime(nowSec, pNow, p) : null };
  });
  const base = rows[0];
  for (const r of rows) r.delta = r.time != null && base.time != null ? r.time - base.time : null;
  return { pNow, rows };
}

/**
 * The taper length that leaves you fittest on race day under your own time constants: the plan as written
 * until three weeks out, then full training at the plan's usual load, then the last N days at half of it.
 */
export function bestTaper(m, loads, { today, race, planLoad }) {
  const from = addDays(today, 1);
  const cut = addDays(race, -21);
  if (cut <= from) return null;
  const pre = [];
  for (let d = addDays(cut, -28); d < cut; d = addDays(d, 1)) if (d >= from) pre.push(planLoad(d));
  const full = pre.length ? mean(pre) : null;
  if (!full) return null;
  const options = [0, 3, 5, 7, 10, 14, 21].map((n) => {
    const start = addDays(race, -n);
    const p = simulate(m, loads, from, race, (d) => (d < cut ? planLoad(d) : d < start ? full : full * 0.5)).at(-1).p;
    return { days: n, p };
  });
  const best = options.reduce((a, b) => (b.p > a.p + 1e-9 ? b : a));
  return { days: best.days, options, full };
}
