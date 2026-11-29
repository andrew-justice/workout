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

const x = (order, exercise, targetSets, targetReps, targetWeight, restSec, notes) =>
  ({ order, exercise, targetSets: String(targetSets), targetReps, targetWeight, restSec, notes });

export const HYPERTROPHY_PLAN_NAME = "Upper Hypertrophy (Run Block)";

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
