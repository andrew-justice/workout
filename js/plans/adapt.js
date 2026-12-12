// adapt.js — the plan bends instead of breaking: a missed key run (or one a recovery day pushed
// out) moves to a free day later in the same week, never onto another key day and never stacked on
// a run already done. Missed runs from earlier weeks stay missed: skip, don't stack.
import { addDays, weekStart, localDate, mean, round, fmtShort } from "../util.js";
import { kv } from "../db.js";
import { state } from "../store.js";
import { sessionsFor, weekFor, phaseFor } from "./run-plan.js";
import { completion, readiness, isRun } from "../analytics.js";
import { trainingContext, recoveryScore, runLoadRatio } from "../insights.js";

export async function loadMoves() {
  state.planMoves = (await kv.get("planMoves")) || {};
  state.planSwaps = (await kv.get("planSwaps")) || {};
  state.planAdjust = (await kv.get("planAdjust")) || {};
  state.adjustSkip = (await kv.get("adjustSkip")) || {};
}

// ── week changes from the weekly review ─────────────────────────────
/** Apply a change to the week starting `target` ({type, from, reason}), or undo it with null. A swap changes both weeks. */
export async function adjustWeek(target, adj) {
  const m = { ...(state.planAdjust || {}) };
  const cur = m[target];
  if (cur?.type === "swap") delete m[cur.from];
  delete m[target];
  if (adj) {
    m[target] = { type: adj.type, from: adj.from || null, reason: adj.reason || "", at: Date.now() };
    if (adj.type === "swap") m[adj.from] = { type: "swap", from: target, reason: adj.reason || "", at: Date.now() };
  }
  state.planAdjust = m;
  await kv.set("planAdjust", m);
}
/** "Not now" on a suggested change for the week starting `target`. */
export async function skipAdjustment(target, type) {
  state.adjustSkip = { ...(state.adjustSkip || {}), [target]: type };
  await kv.set("adjustSkip", state.adjustSkip);
}

const cap1 = (t) => t.replace(/^./, (c) => c.toUpperCase());
/**
 * What the week starting `mon` says about the next one, as at most one suggested change:
 *   strained (3+ Recover days, recovery averaging under 40, or a running-load spike of 1.5×) → bring the next
 *     down week forward when one is due within three weeks in the same phase, else ease the week;
 *   2+ key runs missed → repeat this week's sessions instead of stepping up;
 *   every key run done, recovery 60+, no spike, the long run kept easy → 5 more minutes on the next long run.
 * Race weeks, the taper, and weeks already changed or set aside are left alone.
 */
export function suggestAdjustments(data, mon, d = localDate(), settings = state.settings) {
  if (settings.program === "lift") return []; // no run plan to bend
  const nmon = addDays(mon, 7), sun = addDays(mon, 6), end = sun < d ? sun : d;
  if (nmon < weekStart(d) || mon > d) return [];
  const w = weekFor(mon), nw = weekFor(nmon), ph = phaseFor(nmon)?.key;
  if (!w || !nw || nw.adjusted || nw.flag === "RACE" || ph === "P5") return [];
  const keyRuns = [];
  for (let day = mon; day <= end; day = addDays(day, 1)) {
    for (const s of sessionsFor(day)) {
      if (!s.key || !(s.kind === "run" || s.swap)) continue;
      keyRuns.push({ s, day, st: statusOn(data, day, s) || (day < d ? "missed" : "planned") });
    }
  }
  const due = keyRuns.filter((x) => x.st !== "planned"), done = due.filter((x) => x.st === "done");
  const missed = due.filter((x) => x.st === "missed" || x.st === "skipped");
  const ctx = trainingContext(data, settings, end, 60);
  const formOn = new Map(ctx.series.map((x) => [x.date, x.tsb]));
  const scores = [];
  let recoverDays = 0;
  for (let day = mon; day <= end; day = addDays(day, 1)) {
    const r = recoveryScore(data.days, data.acts, day, settings, formOn.get(day) ?? null);
    if (r) scores.push(r.score);
    if (readiness(data.days, data.acts, day, settings).level === "bad") recoverDays++;
  }
  const avg = scores.length >= 3 ? Math.round(mean(scores)) : null;
  const spike = runLoadRatio(data.acts, end, ctx.rest, ctx.max);
  const out = [];
  const strained = recoverDays >= 3 || (avg != null && avg < 40) || (spike && spike.ratio >= 1.5);
  if (strained && !nw.down) {
    const why = cap1([recoverDays >= 3 ? `${recoverDays} Recover days` : null, avg != null && avg < 40 ? `recovery averaging ${avg}` : null,
      spike && spike.ratio >= 1.5 ? `running load at ${round(spike.ratio, 1)}× your 4-week average` : null].filter(Boolean).join(", "));
    const later = [7, 14].map((k) => addDays(nmon, k)).find((m) => { const x = weekFor(m); return x?.down && !x.adjusted && phaseFor(m)?.key === ph; });
    if (later) out.push({ type: "swap", target: nmon, from: later, title: "Bring the down week forward",
      why: `${why} this week. The down week planned for ${fmtShort(later)} (shorter runs, 2-set lifts) becomes next week, and next week's sessions move to ${fmtShort(later)}.` });
    else out.push({ type: "ease", target: nmon, title: "Ease next week",
      why: `${why} this week. Next week: quality runs at about two thirds of the reps, the long run about 20% shorter, lifts at 2 sets.` });
  } else if (missed.length >= 2 && !w.down && !w.flag && !nw.down) {
    out.push({ type: "repeat", target: nmon, from: mon, title: "Repeat this week's key sessions",
      why: `${missed.length} of ${due.length} key runs didn't happen (${missed.map((x) => x.s.title).join("; ")}). Next week repeats this week's sessions instead of stepping up; the plan carries on as written after that.` });
  } else if (!nw.down && due.length && done.length === due.length && avg != null && avg >= 60 && !(spike && spike.ratio >= 1.3) && ph !== "P4") {
    const long = keyRuns.find((x) => x.s.type === "long" && x.st === "done");
    const act = long && (data.actsByDate.get(long.day) || []).filter(isRun).sort((a, b) => b.moving - a.moving)[0];
    const next = Object.values(nw.days).flat().find((s) => s.type === "long");
    if (act?.avgHr && act.avgHr <= settings.easyCap && next && next.run - 3 + 5 <= 85) {
      out.push({ type: "longer", target: nmon, title: "Add 5 minutes to next week's long run",
        why: `Every key run done, recovery averaged ${avg}, and the long run stayed easy (${Math.round(act.avgHr)} bpm average). Next week's long run: ${next.run + 2} min instead of ${next.run - 3}.` });
    }
  }
  return out.filter((x) => (state.adjustSkip || {})[x.target] !== x.type);
}

/** Do a run on the BikeErg instead (reason: "Freezing rain" etc.); reason = null puts the run back. */
export async function swapSession(id, reason) {
  const m = { ...(state.planSwaps || {}) };
  if (reason != null) m[id] = { to: "erg", reason, at: Date.now() }; else delete m[id];
  state.planSwaps = m;
  await kv.set("planSwaps", m);
}

/** Move a session (by id) to another date this week; to = null puts it back. */
export async function moveSession(id, to) {
  const m = { ...(state.planMoves || {}) };
  if (to && to !== id.split("#")[0]) m[id] = { to, at: Date.now() }; else delete m[id];
  state.planMoves = m;
  await kv.set("planMoves", m);
}

const isRunSession = (s) => s.kind === "run" || s.kind === "race";
const statusOn = (data, day, s) => completion(s, data.actsByDate.get(day) || [], data.setsByDate.get(day) || [], data.checks);

/** Key runs earlier this week that were neither done nor skipped. */
export function missedKeyRuns(data, d) {
  const out = [];
  for (let day = weekStart(d); day < d; day = addDays(day, 1)) {
    for (const s of sessionsFor(day)) if (s.key && s.kind === "run" && !statusOn(data, day, s)) out.push(s);
  }
  return out;
}

/** Days from `from` to Sunday a key run could move to: no key session, no run already done there,
 *  and (in `best`) no key run the day before or after. */
export function moveTargets(data, from, session) {
  const end = addDays(weekStart(from), 6);
  const keyOn = (day) => sessionsFor(day).some((s) => s.key && s.id !== session.id);
  const best = [], ok = [];
  for (let day = from; day <= end; day = addDays(day, 1)) {
    if (day === session.date) continue;
    const ss = sessionsFor(day);
    if (ss.some((s) => s.key && s.id !== session.id)) continue;
    if (ss.some((s) => isRunSession(s) && statusOn(data, day, s) === "done")) continue;
    (keyOn(addDays(day, -1)) || keyOn(addDays(day, 1)) ? ok : best).push(day);
  }
  return { best, ok, all: [...best, ...ok].sort() };
}
