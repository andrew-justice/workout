// lift-plans.js — built-in strength plans.
//
// "Upper Hypertrophy (Run Block)": the goal is bigger shoulders, back, chest and arms
// while running 4 days a week. Both main sessions train every focus muscle, so each one
// is hit twice a week (better for growth than one muscle-per-day), at roughly 9–12 hard
// sets per muscle per week, in ~40 minutes using supersets. Upper C is an optional
// 20-minute pump for delts and arms when an evening is free.
//
// Equipment limits respected: Bowflex 1090 dumbbells (to 90 lb), bar/curl bar to 180 lb,
// bench, ergs. No pull-ups (ceiling), no pullovers (adjustable dumbbells), no bands.
// Starting loads come from Andrew's logged numbers (DB bench 60s, Pendlay 115, 1-arm row 70,
// laterals 20s, OH triceps 45, curls 30s, shoulder press 45s), set a step lighter for higher reps.
//
// "Lower Body & Core": glutes, legs and core, four ~30-minute sessions a week, for a phone that
// follows lifting only (Settings → Program). Every day: 5 min warm-up, two supersets that pair a
// lower-body lift with a core move (no time added for the core work), then one finisher. Across the
// week: two hinges plus a single-leg hinge (hamstrings), hip thrust, bridge and abduction (glutes),
// goblet and sumo squats (quads), single-leg work every day, and core that works the lower abs
// (reverse crunch, leg raise), the deep core (dead bug, hollow hold) and the sides (side plank,
// carry, shoulder taps).
// Same home gym, no bands. Starting loads are deliberately light: week 1 is for finding them, and
// the logger moves each lift up from what's logged.

const x = (order, exercise, targetSets, targetReps, targetWeight, restSec, notes) =>
  ({ order, exercise, targetSets: String(targetSets), targetReps, targetWeight, restSec, notes });

export const HYPERTROPHY_PLAN_NAME = "Upper Hypertrophy (Run Block)";
export const LOWER_CORE_PLAN_NAME = "Lower Body & Core";

export const BUILT_IN_PLANS = {
  [HYPERTROPHY_PLAN_NAME]: {
    "Upper A · Press & Row": [
      x(0, "Concept2 Rower Warmup", 1, "5 min", "", null, "Just Row, 18–20 spm, easy."),
      x(1, "Dumbbell Bench Press", 3, "6-10", "60", 0, "A1 · superset with Pendlay row. 2-second lower, full stretch."),
      x(2, "Pendlay Barbell Row", 3, "6-10", "115", 90, "A2 · dead stop each rep. Rest after the pair."),
      x(3, "Incline Dumbbell Press", 3, "8-12", "50", 0, "B1 · 30° incline."),
      x(4, "Single-Arm Dumbbell Row", 3, "10-12 each", "70", 75, "B2 · row to the hip, 1-second squeeze. Rest after the pair."),
      x(5, "Dumbbell Lateral Raise", 3, "12-20", "20", 0, "C1 · tri-set. Lead with the elbows, stop at shoulder height."),
      x(6, "Dumbbell Tricep Extension (Overhead)", 3, "10-15", "45", 0, "C2 · one DB, two hands, deep stretch."),
      x(7, "Dumbbell Curl", 3, "10-15", "30", 60, "C3 · supinate at the top. Rest after the tri-set."),
      x(8, "Single-Leg Calf Raise", 2, "15 each", "35", 0, "D1 · shin insurance."),
      x(9, "Wall Tibialis Raise", 2, "20", "BW", 30, "D2 · shin insurance."),
    ],
    "Upper B · Delts & Arms": [
      x(0, "Concept2 BikeErg Warmup", 1, "5 min", "", null, "Just Ride, easy."),
      x(1, "Seated Dumbbell Shoulder Press", 3, "8-12", "45", 0, "A1 · superset with chest-supported row."),
      x(2, "Chest-Supported Dumbbell Row", 3, "10-15", "45", 90, "A2 · chest on the incline bench. Rest after the pair."),
      x(3, "Dumbbell Fly", 3, "10-15", "25", 0, "B1 · flat bench, soft elbows, deep stretch."),
      x(4, "Rear Delt Fly", 3, "15-20", "20", 60, "B2 · bent over. Rest after the pair."),
      x(5, "Dumbbell Lateral Raise", 3, "12-20", "20", 0, "C1 · second lateral hit of the week."),
      x(6, "Dumbbell Skull Crusher", 3, "10-15", "30", 0, "C2 · elbows in, lower to the forehead."),
      x(7, "Hammer Curl", 3, "10-12", "35", 60, "C3 · rest after the tri-set."),
      x(8, "Side Plank", 2, "30 s each", "BW", 0, "D1."),
      x(9, "Copenhagen Hold", 2, "20 s each", "BW", 30, "D2 · inner-knee insurance. Skip it the day before a race."),
    ],
    "Upper C · Arms & Delts (optional)": [
      x(1, "Dumbbell Lateral Raise", 3, "15-20", "15", 0, "A1 · lighter than Mon/Wed; chase the burn."),
      x(2, "Incline Dumbbell Curl", 3, "10-15", "25", 45, "A2 · rest after the pair."),
      x(3, "Close-Grip Push-Up", 3, "AMRAP-2", "BW", 0, "B1 · stop 1–2 reps short of failure."),
      x(4, "Rear Delt Fly", 2, "15-20", "20", 45, "B2 · rest after the pair."),
    ],
  },
  [LOWER_CORE_PLAN_NAME]: {
    "Lower A · Glutes & Hamstrings": [
      x(0, "Dynamic Warmup", 1, "5 min", "", null, "10 glute bridges, 10 bodyweight squats, 10 reverse lunges, 10 leg swings each way, 5 cat-cows."),
      x(1, "Barbell Hip Thrust", 3, "8-12", "45", 0, "A1 · superset with dead bug. Upper back on the bench edge, bar padded across the hips. Chin tucked, ribs down; drive through the heels and squeeze 1 s at the top."),
      x(2, "Dead Bug", 3, "8 each", "BW", 75, "A2 · low back pressed into the floor the whole time; breathe out as the arm and opposite leg reach. Rest after the pair."),
      x(3, "Dumbbell Romanian Deadlift", 3, "10-12", "20", 0, "B1 · soft knees, push the hips back until the hamstrings stretch, dumbbells close to the legs, back flat."),
      x(4, "Side Plank", 3, "20-30 s each", "BW", 60, "B2 · elbow under the shoulder, hips high in one straight line. Knees down to make it easier. Rest after the pair."),
      x(5, "Dumbbell Reverse Lunge", 2, "8-10 each", "10", 60, "Finisher · step back, front shin about vertical; a slight forward lean puts more of it on the glute."),
    ],
    "Lower B · Quads & Core": [
      x(0, "Dynamic Warmup", 1, "5 min", "", null, "10 bodyweight squats, 10 glute bridges, 10 step-ups each leg, 10 leg swings each way, 5 cat-cows."),
      x(1, "Goblet Squat", 3, "8-12", "20", 0, "A1 · superset with reverse crunch. Dumbbell at the chest, sit down between the heels, chest tall, heels down."),
      x(2, "Reverse Crunch", 3, "10-15", "BW", 75, "A2 · knees bent; curl the hips off the floor toward the ribs, lower over 3 s. No swinging. Rest after the pair."),
      x(3, "Dumbbell Step-Up", 3, "8-10 each", "10", 0, "B1 · bench at about knee height; push through the whole front foot and don't spring off the back leg."),
      x(4, "Plank", 3, "30-45 s", "BW", 60, "B2 · forearms down, squeeze the glutes, pull the ribs toward the hips. Stop when the hips sag. Rest after the pair."),
      x(5, "Side-Lying Hip Abduction", 2, "15-20 each", "BW", 45, "Finisher · top leg straight and slightly behind you, toes forward; lift with the side of the hip, lower slowly. Works the upper glute."),
    ],
    "Lower C · Glutes & Hamstrings": [
      x(0, "Dynamic Warmup", 1, "5 min", "", null, "10 glute bridges, 10 good mornings (hands on hips), 10 bodyweight squats, 10 leg swings each way, 5 cat-cows."),
      x(1, "Barbell Romanian Deadlift", 3, "8-10", "45", 0, "A1 · superset with leg raise. Bar close to the legs, hips back until the hamstrings are tight (about mid-shin), back flat; stand up by squeezing the glutes."),
      x(2, "Lying Leg Raise", 3, "8-12", "BW", 75, "A2 · hands under the hips, knees slightly bent; lower only as far as the low back stays down. Rest after the pair."),
      x(3, "Dumbbell Sumo Squat", 3, "10-12", "25", 0, "B1 · wide stance, toes out, one dumbbell held by the top end; sit straight down with the knees pushed out over the toes."),
      x(4, "Dumbbell Suitcase Carry", 3, "30 s each", "25", 60, "B2 · one dumbbell at your side; walk tall without leaning toward it, then switch hands. Rest after the pair."),
      x(5, "Single-Leg Glute Bridge", 2, "10-12 each", "BW", 45, "Finisher · heel close to the glutes, push the hips up through that heel, squeeze 1 s; hug the other knee in."),
    ],
    "Lower D · Single Leg & Core": [
      x(0, "Dynamic Warmup", 1, "5 min", "", null, "10 bodyweight squats, 10 reverse lunges, 10 glute bridges, 10 leg swings each way, 5 cat-cows."),
      x(1, "Bulgarian Split Squat", 3, "8-10 each", "10", 0, "A1 · superset with shoulder taps. Back foot on the bench, front foot far enough out that its heel stays down. Lean forward slightly for more glute."),
      x(2, "Plank Shoulder Tap", 3, "8-12 each", "BW", 75, "A2 · high plank, feet wide; tap the opposite shoulder without the hips rocking. Rest after the pair."),
      x(3, "Single-Leg Romanian Deadlift (Dumbbell)", 3, "8-10 each", "15", 0, "B1 · dumbbell in the opposite hand; hinge on one leg with the back leg reaching straight behind. Fingertips on a wall for balance is fine."),
      x(4, "Hollow Body Hold", 3, "15-30 s", "BW", 60, "B2 · low back flat on the floor, arms and legs reaching away. Bend the knees to make it easier. Rest after the pair."),
      x(5, "Goblet Lateral Lunge", 2, "8-10 each", "15", 45, "Finisher · step wide, sit back into one hip with that knee over the toes, other leg straight. Inner thighs and glutes."),
    ],
  },
};

/**
 * What each built-in plan trains: the muscles its weekly set counts track, how charts name them, the
 * Lift page's one-line description and a session's length.
 */
export const PLAN_META = {
  [HYPERTROPHY_PLAN_NAME]: { focus: ["chest", "back", "delts", "biceps", "triceps"], label: "Upper-body",
    blurb: "Bigger shoulders, back, chest and arms — two sessions a week, plus an optional pump.", mins: 42 },
  [LOWER_CORE_PLAN_NAME]: { focus: ["glutes", "quads", "hams", "core"], label: "Lower-body and core",
    blurb: "Glutes, legs and core — four sessions a week, about 30 minutes each.", mins: 30 },
};

/** Parse "6-10", "10-12 each", "AMRAP-2", "30 s each", "5 min" → {lo, hi, unit}. */
export function parseRepRange(txt) {
  const s = String(txt || "").toLowerCase();
  if (/\d\s*(s|secs?|seconds?|mins?|minutes?)\b/.test(s)) return { lo: null, hi: null, unit: "time" };
  if (/amrap/.test(s)) return { lo: null, hi: null, unit: "amrap" };
  const m = s.match(/(\d+)\s*(?:-|–|to)\s*(\d+)/);
  if (m) return { lo: +m[1], hi: +m[2], unit: "reps" };
  const one = s.match(/(\d+)/);
  if (one) return { lo: +one[1], hi: +one[1], unit: "reps" };
  return { lo: null, hi: null, unit: "reps" };
}
