// library.js — exercise names, aliases, and muscle-group mapping.
// Weekly "hard sets per muscle" counts a set fully for the primary group and
// half for each secondary group (the usual way to account for pressing → triceps, rows → biceps).
import { state } from "./store.js";
import { PLAN_META } from "./plans/lift-plans.js";

// The legs are split four ways (2.6) so a lower-body plan can see glutes, quads and hamstrings apart.
export const GROUPS = ["chest", "back", "delts", "biceps", "triceps", "glutes", "quads", "hams", "calves", "core"];
export const GROUP_LABEL = { chest: "Chest", back: "Back", delts: "Shoulders", biceps: "Biceps", triceps: "Triceps",
  glutes: "Glutes", quads: "Quads", hams: "Hamstrings", calves: "Lower legs", core: "Core", legs: "Legs" };
export const LOWER = new Set(["glutes", "quads", "hams", "calves", "legs"]);
const UPPER_FOCUS = ["chest", "back", "delts", "biceps", "triceps"];
const LOWER_FOCUS = ["glutes", "quads", "hams", "core"];

/** The muscles the current plan is built to grow: its own list, else by program (lifting only → lower body and core). */
export function focusGroups(s = state.settings) {
  return PLAN_META[s.liftPlan]?.focus || (s.program === "lift" ? LOWER_FOCUS : UPPER_FOCUS);
}
/** How charts name the focus muscles together ("Upper-body", "Lower-body and core"). */
export function focusLabel(s = state.settings) {
  const f = focusGroups(s);
  return PLAN_META[s.liftPlan]?.label || (f.every((g) => UPPER_FOCUS.includes(g)) ? "Upper-body" : f.every((g) => LOWER.has(g)) ? "Lower-body" : "Focus");
}

// canonical name → [primary, secondary[]]
const MAP = {
  "Dumbbell Bench Press": ["chest", ["triceps", "delts"]],
  "Bench Press": ["chest", ["triceps", "delts"]],
  "Incline Dumbbell Press": ["chest", ["delts", "triceps"]],
  "Incline Bench Press": ["chest", ["delts", "triceps"]],
  "Dumbbell Fly": ["chest", []],
  "Incline Dumbbell Fly": ["chest", ["delts"]],
  "Push-Up": ["chest", ["triceps", "delts"]],
  "Deficit Push-Up": ["chest", ["triceps", "delts"]],
  "Close-Grip Push-Up": ["triceps", ["chest", "delts"]],
  "Dip": ["chest", ["triceps", "delts"]],
  "Floor Press (Dumbbell)": ["chest", ["triceps"]],
  "Pendlay Barbell Row": ["back", ["biceps", "delts"]],
  "Barbell Row": ["back", ["biceps", "delts"]],
  "Single-Arm Dumbbell Row": ["back", ["biceps"]],
  "Chest-Supported Dumbbell Row": ["back", ["biceps", "delts"]],
  "Seal Row (Dumbbell)": ["back", ["biceps"]],
  "Dumbbell Pullover": ["back", ["chest"]],
  "Pull-Up": ["back", ["biceps"]],
  "Chin-Up": ["back", ["biceps"]],
  "Dumbbell Shrug": ["back", []],
  "Kroc Row": ["back", ["biceps"]],
  "Overhead Press (Barbell)": ["delts", ["triceps"]],
  "Seated Dumbbell Shoulder Press": ["delts", ["triceps"]],
  "Arnold Press": ["delts", ["triceps"]],
  "Dumbbell Lateral Raise": ["delts", []],
  "Lean-Away Lateral Raise": ["delts", []],
  "Rear Delt Fly": ["delts", ["back"]],
  "Front Raise": ["delts", []],
  "Dumbbell Upright Row": ["delts", ["back"]],
  "Dumbbell Curl": ["biceps", []],
  "Hammer Curl": ["biceps", []],
  "Incline Dumbbell Curl": ["biceps", []],
  "Barbell Curl": ["biceps", []],
  "EZ Bar Curl": ["biceps", []],
  "Concentration Curl": ["biceps", []],
  "Dumbbell Tricep Extension (Overhead)": ["triceps", []],
  "Dumbbell Skull Crusher": ["triceps", []],
  "EZ Bar Skull Crusher": ["triceps", []],
  "Dumbbell Kickback": ["triceps", []],
  "Close-Grip Dumbbell Press": ["triceps", ["chest"]],
  "Bulgarian Split Squat": ["quads", ["glutes"]],
  "Goblet Squat": ["quads", ["glutes", "core"]],
  "Dumbbell Sumo Squat": ["glutes", ["quads"]],
  "Front Squat (Barbell)": ["quads", ["glutes", "core"]],
  "Pause Back Squat (Barbell)": ["quads", ["glutes", "core"]],
  "Dumbbell Romanian Deadlift": ["hams", ["glutes", "back"]],
  "Barbell Romanian Deadlift": ["hams", ["glutes", "back"]],
  "Single-Leg Romanian Deadlift (Dumbbell)": ["hams", ["glutes"]],
  "Kettlebell Swing": ["glutes", ["hams", "back"]],
  "Walking Lunge (Dumbbell)": ["quads", ["glutes"]],
  "Dumbbell Reverse Lunge": ["glutes", ["quads"]],
  "Goblet Lateral Lunge": ["glutes", ["quads"]],
  "Dumbbell Step-Up": ["quads", ["glutes"]],
  "Barbell Hip Thrust": ["glutes", ["hams"]],
  "Dumbbell Hip Thrust": ["glutes", ["hams"]],
  "Single-Leg Hip Thrust": ["glutes", ["hams"]],
  "Single-Leg Glute Bridge": ["glutes", ["hams"]],
  "Single-Leg Hip Thrust (Dumbbell)": ["glutes", ["hams"]],
  "Side-Lying Hip Abduction": ["glutes", []],
  "Side-Lying Hip Abduction (Dumbbell)": ["glutes", []],
  "Single-Leg Calf Raise": ["calves", []],
  "Standing Dumbbell Calf Raise": ["calves", []],
  "Wall Tibialis Raise": ["calves", []],
  "Plank": ["core", []],
  "Side Plank": ["core", []],
  "Plank Shoulder Tap": ["core", ["delts"]],
  "Copenhagen Hold": ["core", []],
  "Hanging Leg Raise": ["core", []],
  "Lying Leg Raise": ["core", []],
  "Reverse Crunch": ["core", []],
  "Hollow Body Hold": ["core", []],
  "Dumbbell Suitcase Carry": ["core", ["back"]],
  "Stability Ball Rollout": ["core", []],
  "Russian Twist": ["core", []],
  "Dead Bug": ["core", []],
  // harder versions of the body-weight core moves (2.7, see howto.js LADDERS)
  "Dead Bug (Straight Legs)": ["core", []],
  "Dead Bug (Dumbbell)": ["core", []],
  "Bench Reverse Crunch": ["core", []],
  "Lying Leg Raise (Straight Legs)": ["core", []],
  "Bench Leg Raise (Straight Legs)": ["core", []],
  "Long-Lever Plank": ["core", []],
  "Weighted Plank": ["core", []],
  "Side Plank (Top Leg Raised)": ["core", ["glutes"]],
  "Weighted Side Plank": ["core", []],
  "Hollow Body Rock": ["core", []],
  "Plank Shoulder Tap (Feet Together)": ["core", ["delts"]],
  "Renegade Row (Dumbbell)": ["core", ["back"]],
};

const ALIASES = {
  "lateral raise": "Dumbbell Lateral Raise",
  "db lateral raise": "Dumbbell Lateral Raise",
  "dumbbell row (one-arm)": "Single-Arm Dumbbell Row",
  "1-arm db row": "Single-Arm Dumbbell Row",
  "one-arm dumbbell row": "Single-Arm Dumbbell Row",
  "overhead press": "Overhead Press (Barbell)",
  "barbell overhead press": "Overhead Press (Barbell)",
  "dumbbell shoulder press": "Seated Dumbbell Shoulder Press",
  "seated db shoulder press": "Seated Dumbbell Shoulder Press",
  "chest-supported db row": "Chest-Supported Dumbbell Row",
  "chest supported dumbbell row": "Chest-Supported Dumbbell Row",
  "tricep dip": "Dip",
  "weighted dip": "Dip",
  "overhead db triceps extension": "Dumbbell Tricep Extension (Overhead)",
  "dumbbell triceps extension (overhead)": "Dumbbell Tricep Extension (Overhead)",
  "skull crusher": "Dumbbell Skull Crusher",
  "db skull crusher": "Dumbbell Skull Crusher",
  "db curl": "Dumbbell Curl",
  "incline curl": "Incline Dumbbell Curl",
  "db bench press": "Dumbbell Bench Press",
  "incline db press": "Incline Dumbbell Press",
  "goblet squat (heavy db)": "Goblet Squat",
  "kettlebell goblet squat": "Goblet Squat",
  "dumbbell bulgarian split squat": "Bulgarian Split Squat",
  "pendlay row": "Pendlay Barbell Row",
  "hip thrust": "Barbell Hip Thrust",
  "barbell glute bridge": "Barbell Hip Thrust",
  "glute bridge (single-leg)": "Single-Leg Glute Bridge",
  "single leg glute bridge": "Single-Leg Glute Bridge",
  "rdl": "Dumbbell Romanian Deadlift",
  "db rdl": "Dumbbell Romanian Deadlift",
  "barbell rdl": "Barbell Romanian Deadlift",
  "single-leg rdl": "Single-Leg Romanian Deadlift (Dumbbell)",
  "single leg rdl": "Single-Leg Romanian Deadlift (Dumbbell)",
  "single-leg romanian deadlift": "Single-Leg Romanian Deadlift (Dumbbell)",
  "reverse lunge": "Dumbbell Reverse Lunge",
  "lateral lunge": "Goblet Lateral Lunge",
  "sumo squat": "Dumbbell Sumo Squat",
  "suitcase carry": "Dumbbell Suitcase Carry",
  "hollow hold": "Hollow Body Hold",
  "leg raise": "Lying Leg Raise",
  "shoulder tap": "Plank Shoulder Tap",
  "plank shoulder taps": "Plank Shoulder Tap",
  "side lying hip abduction": "Side-Lying Hip Abduction",
  "step-up": "Dumbbell Step-Up",
  "step up": "Dumbbell Step-Up",
};

const WARMUP_RE = /warm.?up|mobility|stretch|foam roll/i;

const MAP_LC = new Map(Object.keys(MAP).map((k) => [k.toLowerCase(), k]));
/** One name per exercise, whatever the capitalisation or alias ("db curl", "Dumbbell curl" → "Dumbbell Curl"). */
export function canon(name) {
  if (!name) return "";
  const t = String(name).trim().replace(/\s+/g, " ");
  const lc = t.toLowerCase();
  return ALIASES[lc] || MAP_LC.get(lc) || lc.replace(/(^|[\s(\-/])([a-z])/g, (m, a, b) => a + b.toUpperCase());
}
export const isWarmup = (name) => WARMUP_RE.test(name || "");
/** Held or carried for time rather than counted in reps (the logger's Secs column). */
export const isTimed = (name) => /\bhold\b|\bcarry\b|\bwall sit\b|\bhollow body rock\b|\bplank\b(?!\s+shoulder)/i.test(canon(name));

export function classify(name) {
  if (isWarmup(name)) return { primary: "warmup", secondary: [] };
  const c = canon(name);
  if (MAP[c]) return { primary: MAP[c][0], secondary: MAP[c][1] };
  // Workbook library entries carry a "Primary Muscle Group"
  const lib = (state.snapshot?.library || []).find((e) => e.name.toLowerCase() === String(name).toLowerCase());
  const fromLib = lib && libGroup(lib.primary);
  if (fromLib) return { primary: fromLib, secondary: [] };
  return { primary: guess(name), secondary: [] };
}

function libGroup(p) {
  const s = String(p || "").toLowerCase();
  if (/chest|pec/.test(s)) return "chest";
  if (/back|lat|trap|rhomb/.test(s)) return "back";
  if (/shoulder|delt/.test(s)) return "delts";
  if (/bicep/.test(s)) return "biceps";
  if (/tricep/.test(s)) return "triceps";
  if (/glute|hip/.test(s)) return "glutes";
  if (/ham/.test(s)) return "hams";
  if (/calf|calves|tib/.test(s)) return "calves";
  if (/quad|leg/.test(s)) return "quads";
  if (/core|ab|oblique/.test(s)) return "core";
  return null;
}

function guess(name) {
  const n = String(name).toLowerCase();
  if (/plank|crunch|leg raise|rollout|twist|hollow|dead bug|copenhagen|carry|sit-?up/.test(n)) return "core";
  if (/calf|tib/.test(n)) return "calves";
  if (/romanian|rdl|deadlift|good morning|leg curl|nordic/.test(n)) return "hams";
  if (/hip thrust|glute|bridge|swing|abduction|sumo|lateral lunge|reverse lunge/.test(n)) return "glutes";
  if (/squat|lunge|step-?up|leg press|leg extension|wall sit/.test(n)) return "quads";
  if (/curl/.test(n) && !/leg curl/.test(n)) return "biceps";
  if (/tricep|skull|kickback|pushdown/.test(n)) return "triceps";
  if (/lateral|rear delt|shoulder|overhead press|arnold|front raise|upright/.test(n)) return "delts";
  if (/row|pull|chin|lat |shrug|pulldown/.test(n)) return "back";
  if (/bench|chest|fly|push-up|pushup|dip|press/.test(n)) return "chest";
  return "other";
}

/** Exercises the home gym allows (Bowflex 1090 DBs to 90 lb, bar to 180 lb, 40 lb KB, bench, ergs). */
export function libraryList() {
  const fromSnap = (state.snapshot?.library || []).map((e) => ({ name: e.name, group: libGroup(e.primary) || guess(e.name) }));
  const seen = new Set(fromSnap.map((e) => e.name.toLowerCase()));
  // Kept in MAP so old logs still classify, but not offered: no pull-up clearance, no pullovers with adjustable DBs.
  const NOT_OFFERED = new Set(["Dumbbell Pullover", "Pull-Up", "Chin-Up"]);
  const builtIn = Object.entries(MAP).filter(([name]) => !NOT_OFFERED.has(name)).map(([name, [g]]) => ({ name, group: g })).filter((e) => !seen.has(e.name.toLowerCase()));
  const extra = ["Concept2 Rower Warmup", "Concept2 BikeErg Warmup", "Dynamic Warmup"].map((name) => ({ name, group: "warmup" }));
  return [...builtIn, ...fromSnap, ...extra.filter((e) => !seen.has(e.name.toLowerCase()))]
    .sort((a, b) => a.name.localeCompare(b.name));
}
