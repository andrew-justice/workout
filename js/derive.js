// derive.js — numbers worked out once per activity and kept on its record (as `drv`):
// training load, aerobic efficiency, heart-rate recovery and cadence. They're redone when
// what they depend on changes (max HR, zones, resting HR, or a heart-rate stream arriving).
import { activities as actDB, streams as streamDB, health as healthDB } from "./db.js";
import { state } from "./store.js";
import { median } from "./util.js";
import { isRun, categorize, decoupling } from "./analytics.js";
import { trimp, streamTrimp, streamEfficiency, avgEfficiency, intervalRecovery, isEasyRun, LOAD_PER_MIN, restingBase } from "./insights.js";

const V = 2; // 2.5 adds heart-rate drift
const signature = (rest) => { const s = state.settings; return `${V}|${s.maxHR}|${Math.round(rest / 2) * 2}|${s.thrLo}|${s.easyCap}`; };

export function deriveOne(a, st, rest) {
  const s = state.settings, max = s.maxHR || 185, min = (a.moving || 0) / 60;
  const load = (st?.hr ? streamTrimp(st, rest, max) : null) ?? trimp(min, a.avgHr, rest, max) ?? min * (LOAD_PER_MIN[categorize(a)] ?? 0.6);
  const run = isRun(a);
  const ef = isEasyRun(a, s) ? (st ? streamEfficiency(st) : null) ?? avgEfficiency(a) : null;
  const strides = (st?.cad || []).filter((c) => c > 65); // running strides, not walk breaks
  const cad = run ? (strides.length > 20 ? median(strides) * 2 : a.cadence ? a.cadence * 2 : null) : null;
  return { sig: signature(rest), stream: !!st, load: Math.round(load * 10) / 10, ef: ef ? Math.round(ef * 1000) / 1000 : null,
    hrr: run && st ? intervalRecovery(st, s) : null, cad: cad ? Math.round(cad) : null, drift: run && st ? decoupling(st) : null };
}

/** Bring derived numbers up to date. `ids` + `force` redo specific activities (e.g. a stream just arrived). Returns the number changed. */
export async function refreshDerived({ ids = null, force = false } = {}) {
  const [acts, days, keys] = await Promise.all([actDB.all(), healthDB.all(), streamDB.keys()]);
  const rest = restingBase(days), sig = signature(rest), withStream = new Set(keys);
  const out = [];
  for (const a of acts) {
    if (ids && !ids.includes(a.id)) continue;
    const stale = !a.drv || a.drv.sig !== sig || (!a.drv.stream && withStream.has(a.id) && isRun(a));
    if (!stale && !force) continue;
    const st = withStream.has(a.id) ? await streamDB.get(a.id) : null;
    out.push({ ...a, drv: deriveOne(a, st, rest) });
  }
  if (out.length) await actDB.bulkPut(out);
  return out.length;
}
