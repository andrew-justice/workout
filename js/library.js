// library.js — exercise names, aliases, and muscle-group mapping.
// Weekly "hard sets per muscle" counts a set fully for the primary group and
// half for each secondary group (the usual way to account for pressing → triceps, rows → biceps).
import { state } from "./store.js";

export const GROUPS = ["chest", "back", "delts", "biceps", "triceps", "legs", "core"];
export const GROUP_LABEL = { chest: "Chest", back: "Back", delts: "Shoulders", biceps: "Biceps", triceps: "Triceps", legs: "Legs", core: "Core" };
export const FOCUS_GROUPS = ["chest", "back", "delts", "biceps", "triceps"]; // Andrew's growth targets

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
  "Bulgarian Split Squat": ["legs", []],
  "Goblet Squat": ["legs", []],
  "Dumbbell Romanian Deadlift": ["legs", ["back"]],
  "Barbell Romanian Deadlift": ["legs", ["back"]],
  "Walking Lunge (Dumbbell)": ["legs", []],
  "Dumbbell Step-Up": ["legs", []],
  "Single-Leg Calf Raise": ["legs", []],
  "Standing Dumbbell Calf Raise": ["legs", []],
  "Wall Tibialis Raise": ["legs", []],
  "Kettlebell Swing": ["legs", ["back"]],
  "Single-Leg Hip Thrust": ["legs", []],
  "Dumbbell Hip Thrust": ["legs", []],
  "Front Squat (Barbell)": ["legs", ["core"]],
  "Pause Back Squat (Barbell)": ["legs", ["core"]],
  "Plank": ["core", []],
  "Side Plank": ["core", []],
  "Copenhagen Hold": ["core", ["legs"]],
  "Hanging Leg Raise": ["core", []],
  "Stability Ball Rollout": ["core", []],
  "Russian Twist": ["core", []],
  "Dead Bug": ["core", []],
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
  if (/quad|ham|glute|calf|leg|hip/.test(s)) return "legs";
  if (/core|ab|oblique/.test(s)) return "core";
  return null;
}

function guess(name) {
  const n = String(name).toLowerCase();
  if (/plank|crunch|leg raise|rollout|twist|hollow|dead bug|copenhagen/.test(n)) return "core";
  if (/romanian|rdl|squat|lunge|calf|tib|hip thrust|step-up|swing|deadlift/.test(n)) return "legs";
  if (/curl/.test(n) && !/leg curl/.test(n)) return "biceps";
  if (/tricep|skull|kickback|pushdown/.test(n)) return "triceps";
  if (/lateral|rear delt|shoulder|overhead press|arnold|front raise|upright/.test(n)) return "delts";
  if (/row|pull|chin|lat |shrug|pulldown/.test(n)) return "back";
  if (/bench|chest|fly|push-up|pushup|dip|press/.test(n)) return "chest";
  return "other";
}

/** Exercises Andrew can do with his gear (Bowflex 1090 DBs to 90 lb, bar to 180 lb, 40 lb KB, bench, ergs). */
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
