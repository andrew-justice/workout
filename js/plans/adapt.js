// adapt.js — the plan bends instead of breaking: a missed key run (or one a recovery day pushed
// out) moves to a free day later in the same week, never onto another key day and never stacked on
// a run already done. Missed runs from earlier weeks stay missed: skip, don't stack.
import { addDays, weekStart } from "../util.js";
import { kv } from "../db.js";
import { state } from "../store.js";
import { sessionsFor } from "./run-plan.js";
import { completion } from "../analytics.js";

export async function loadMoves() {
  state.planMoves = (await kv.get("planMoves")) || {};
  state.planSwaps = (await kv.get("planSwaps")) || {};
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
