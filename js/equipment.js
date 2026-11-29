// equipment.js — the weights Andrew's gear can actually be set to (Bowflex 1090 dumbbells, the
// barbell and curl bar, the 840 kettlebell; all editable in Settings), so every target lands on a
// real setting, and a lift that tops out the dumbbells gets a rep/tempo target instead of more weight.
import { state } from "./store.js";
import { canon } from "./library.js";

export const EQUIP_LABEL = { db: "dumbbells", bb: "barbell", kb: "kettlebell" };

/** "db" | "bb" | "kb" | null (bodyweight or unknown). */
export function equipFor(name) {
  const n = canon(name).toLowerCase();
  if (!n) return null;
  if (/kettlebell|\bkb\b/.test(n)) return "kb";
  if (/dumbbell|\bdb\b/.test(n)) return "db";
  if (/barbell|pendlay|ez bar|curl bar/.test(n) || /^(bench press|incline bench press|front squat|back squat)$/.test(n)) return "bb";
  if (/single-leg hip thrust|leg curl|push-up|plank/.test(n)) return null;
  if (/lateral raise|rear delt|front raise|curl|fly|shrug|kroc|arnold|skull|kickback|step-up|lunge|split squat|goblet|calf raise|hip thrust|upright row/.test(n)) return "db";
  return null;
}

/** Every setting the gear allows, lightest first. */
export function weightsFor(eq, s = state.settings) {
  if (eq === "kb") return String(s.equipKb || "").split(/[,\s]+/).map(Number).filter((x) => x > 0).sort((a, b) => a - b);
  const [lo, hi, step] = eq === "db" ? [+s.equipDbMin, +s.equipDbMax, +s.equipDbStep] : eq === "bb" ? [+s.equipBbMin, +s.equipBbMax, +s.equipBbStep] : [];
  if (!(step > 0) || !(hi >= lo)) return [];
  const out = [];
  for (let w = lo; w <= hi + 1e-9 && out.length < 400; w += step) out.push(Math.round(w * 100) / 100);
  return out;
}
export const nextUp = (w, eq) => weightsFor(eq).find((x) => x > w + 1e-9) ?? null;
export const nextDown = (w, eq) => [...weightsFor(eq)].reverse().find((x) => x < w - 1e-9) ?? null;
export function snap(w, eq) {
  const ws = weightsFor(eq);
  return ws.length ? ws.reduce((b, x) => (Math.abs(x - w) < Math.abs(b - w) ? x : b), ws[0]) : w;
}
/** Step for the weight stepper in the logger. */
export function stepFor(name) {
  const eq = equipFor(name), s = state.settings;
  return eq === "db" ? +s.equipDbStep || 5 : eq === "bb" ? +s.equipBbStep || 5 : +s.weightIncrement || 5;
}
