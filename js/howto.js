// howto.js — exercise know-how (2.7): a few form cues per exercise, a demo search, same-muscle swaps,
// and easier/harder versions of the body-weight moves. Keyed by canonical library name.
//
//   HOW[name]      { cues: [...], swaps: [name | { name, reps, weight, ratio }] }
//                  reps/weight replace the plan's when the swap is held instead of counted (or the
//                  reverse); ratio scales today's weight onto the new move's equipment.
//   LADDERS        body-weight moves in order of difficulty; the logger offers the next rung once the
//                  current one tops out two sessions running (or once at RPE 8 or less).
//   swapOptions    what the logger offers in place of an exercise: easier/harder rungs, curated swaps,
//                  then other moves for the same muscle that the home gym allows.
//   levelUp        whether an exercise has earned its next rung.
import { canon, classify, isTimed, isWarmup, libraryList, GROUP_LABEL } from "./library.js";

const H = (cues, swaps = []) => ({ cues, swaps });

export const HOW = {
  // ── glutes, hamstrings, quads ─────────────────────────────────────
  "Barbell Hip Thrust": H([
    "Upper back on the bench edge, just under the shoulder blades; pad the bar over the hip crease.",
    "Feet flat about hip-width, placed so the shins are vertical at the top.",
    "Tuck the chin, keep the ribs down, and drive through the heels.",
    "Squeeze the glutes for a second at the top without arching the low back.",
  ], [{ name: "Dumbbell Hip Thrust", ratio: 0.6 }, { name: "Single-Leg Hip Thrust", reps: "8-12 each", weight: "BW" }, { name: "Single-Leg Glute Bridge", reps: "10-15 each", weight: "BW" }]),
  "Dumbbell Hip Thrust": H([
    "Same setup as the barbell version: upper back on the bench, one dumbbell held across the hips.",
    "Drive through the heels until shoulders, hips and knees make one flat line.",
    "Pause and squeeze at the top, then lower under control.",
  ], [{ name: "Barbell Hip Thrust", ratio: 1.6 }, { name: "Single-Leg Hip Thrust", reps: "8-12 each", weight: "BW" }, { name: "Single-Leg Glute Bridge", reps: "10-15 each", weight: "BW" }]),
  "Single-Leg Hip Thrust": H([
    "Upper back on the bench, one foot planted under the knee, the other knee pulled in.",
    "Push the hips up through the planted heel without twisting.",
    "Keep the pelvis level and pause a second at the top.",
  ], [{ name: "Single-Leg Glute Bridge", weight: "BW" }, { name: "Dumbbell Hip Thrust", reps: "8-12", weight: "" }]),
  "Single-Leg Hip Thrust (Dumbbell)": H([
    "Single-leg hip thrust with a dumbbell resting on the working hip.",
    "Push through the planted heel; the pelvis stays level.",
    "Start light: the balance is the hard part.",
  ], [{ name: "Single-Leg Hip Thrust", weight: "BW" }, { name: "Dumbbell Hip Thrust", reps: "8-12" }]),
  "Single-Leg Glute Bridge": H([
    "On your back, one heel close to the glutes, the other knee hugged to the chest.",
    "Push the hips up through the planted heel until shoulder, hip and knee line up.",
    "Hips stay level; squeeze a second at the top.",
  ], [{ name: "Single-Leg Hip Thrust", weight: "BW" }, { name: "Dumbbell Hip Thrust", reps: "8-12", weight: "" }]),
  "Side-Lying Hip Abduction": H([
    "Lie on your side, bottom knee bent, top leg straight and slightly behind you.",
    "Toes point forward, not up; lift with the side of the hip.",
    "Lower slowly, and stop before the pelvis rolls back.",
  ], [{ name: "Single-Leg Glute Bridge" }, { name: "Goblet Lateral Lunge", reps: "8-10 each", weight: "" }]),
  "Side-Lying Hip Abduction (Dumbbell)": H([
    "Same as the side-lying raise, with a light dumbbell resting on the outer thigh.",
    "Hold it in place with your hand; lift with the hip, not the hand.",
    "Slow on the way down.",
  ], [{ name: "Side-Lying Hip Abduction", weight: "BW" }]),
  "Dumbbell Romanian Deadlift": H([
    "Stand tall, dumbbells in front of the thighs, knees soft.",
    "Push the hips back and slide the weights down the legs until the hamstrings are tight.",
    "Back flat, neck long; stand up by driving the hips forward and squeezing the glutes.",
  ], [{ name: "Barbell Romanian Deadlift", ratio: 2.2 }, { name: "Single-Leg Romanian Deadlift (Dumbbell)", reps: "8-10 each", ratio: 0.75 }]),
  "Barbell Romanian Deadlift": H([
    "Bar close to the legs the whole way, grip just outside the thighs.",
    "Hinge at the hips with soft knees; stop when the hamstrings are tight, around mid-shin.",
    "Keep the back flat and finish by squeezing the glutes, not leaning back.",
  ], [{ name: "Dumbbell Romanian Deadlift", ratio: 0.45 }, { name: "Single-Leg Romanian Deadlift (Dumbbell)", reps: "8-10 each", ratio: 0.33 }]),
  "Single-Leg Romanian Deadlift (Dumbbell)": H([
    "Dumbbell in the hand opposite the standing leg; soft knee.",
    "Hinge forward as the back leg reaches straight behind you, hips square to the floor.",
    "Fingertips on a wall or bench for balance is fine; stand up by squeezing the glute.",
  ], [{ name: "Dumbbell Romanian Deadlift", reps: "10-12", ratio: 1.3 }, { name: "Single-Leg Glute Bridge", reps: "10-12 each", weight: "BW" }]),
  "Kettlebell Swing": H([
    "Hinge, don't squat: hips back, back flat, bell between the legs.",
    "Snap the hips forward so the bell floats to chest height; the arms only guide it.",
    "Stand tall with the glutes squeezed, then let it fall back into the hinge.",
  ], [{ name: "Dumbbell Romanian Deadlift", reps: "10-12" }]),
  "Goblet Squat": H([
    "Hold the dumbbell upright at your chest, elbows pointing down.",
    "Feet about shoulder-width, toes slightly out; sit down between your heels.",
    "Chest tall, heels down, knees over the toes; stand by pushing the floor away.",
  ], [{ name: "Dumbbell Sumo Squat", ratio: 1.25 }, { name: "Dumbbell Step-Up", reps: "8-10 each", ratio: 0.5 }, { name: "Bulgarian Split Squat", reps: "8-10 each", ratio: 0.5 }]),
  "Dumbbell Sumo Squat": H([
    "Wide stance, toes turned out, one dumbbell held by the top end between the legs.",
    "Sit straight down, pushing the knees out over the toes.",
    "Chest up; squeeze the glutes and inner thighs to stand.",
  ], [{ name: "Goblet Squat", ratio: 0.8 }, { name: "Goblet Lateral Lunge", reps: "8-10 each", ratio: 0.6 }]),
  "Front Squat (Barbell)": H([
    "Bar across the front of the shoulders, elbows high.",
    "Sit straight down between the heels, torso upright.",
    "Drive up leading with the elbows so the bar doesn't roll forward.",
  ], [{ name: "Goblet Squat", ratio: 0.4 }]),
  "Dumbbell Step-Up": H([
    "Bench at about knee height, the whole front foot on it.",
    "Lean slightly forward and push through the front heel; don't spring off the back foot.",
    "Lower slowly, and finish one leg's reps before switching.",
  ], [{ name: "Dumbbell Reverse Lunge" }, { name: "Bulgarian Split Squat" }, { name: "Goblet Squat", reps: "8-12", ratio: 2 }]),
  "Dumbbell Reverse Lunge": H([
    "Dumbbells at your sides, standing tall.",
    "Step back far enough that the front shin stays about vertical; lower the back knee toward the floor.",
    "A slight forward lean loads the front glute; push through the front heel to stand.",
  ], [{ name: "Dumbbell Step-Up" }, { name: "Bulgarian Split Squat" }, { name: "Walking Lunge (Dumbbell)" }]),
  "Walking Lunge (Dumbbell)": H([
    "Long steps forward, dumbbells at your sides.",
    "Drop the back knee toward the floor, front knee over the toes.",
    "Push through the front heel into the next step and stay tall.",
  ], [{ name: "Dumbbell Reverse Lunge" }, { name: "Dumbbell Step-Up" }]),
  "Bulgarian Split Squat": H([
    "Back foot laces-down on the bench; front foot far enough out that its heel stays down.",
    "Drop the back knee straight down while the front knee tracks over the toes.",
    "Lean forward slightly for more glute, and drive through the front heel.",
  ], [{ name: "Dumbbell Reverse Lunge" }, { name: "Dumbbell Step-Up" }]),
  "Goblet Lateral Lunge": H([
    "Dumbbell at the chest, feet together.",
    "Step wide to one side and sit back into that hip, knee over the toes, the other leg straight.",
    "Push off the bent leg back to the start, chest up.",
  ], [{ name: "Dumbbell Sumo Squat", reps: "10-12", ratio: 1.6 }, { name: "Dumbbell Reverse Lunge", ratio: 0.7 }]),
  "Single-Leg Calf Raise": H([
    "Ball of one foot on a step edge, a dumbbell in the same-side hand.",
    "Lower the heel all the way for a stretch, then rise as high as you can.",
    "Pause at the top; no bouncing.",
  ], [{ name: "Standing Dumbbell Calf Raise", reps: "12-15" }]),
  "Standing Dumbbell Calf Raise": H([
    "Balls of both feet on a step edge, dumbbells at your sides.",
    "Full stretch at the bottom, all the way up on the toes at the top.",
    "Slow and controlled; pause at the top.",
  ], [{ name: "Single-Leg Calf Raise", reps: "12-15 each" }]),
  "Wall Tibialis Raise": H([
    "Back against a wall, heels about a foot out.",
    "Pull the toes up toward the shins as high as they go.",
    "Lower slowly with the knees straight.",
  ]),

  // ── core ──────────────────────────────────────────────────────────
  "Dead Bug": H([
    "On your back, arms straight up, knees over the hips at 90°.",
    "Press the low back into the floor and keep it there.",
    "Breathe out as one arm reaches back and the opposite leg reaches out; return and switch.",
  ], [{ name: "Hollow Body Hold", reps: "15-30 s", weight: "BW" }, { name: "Plank", reps: "30-45 s", weight: "BW" }]),
  "Dead Bug (Straight Legs)": H([
    "A dead bug with the moving leg kept straight.",
    "The longer lever is harder: go slower and keep the low back down.",
    "Lower the leg only as far as the back stays flat.",
  ]),
  "Dead Bug (Dumbbell)": H([
    "Hold one light dumbbell straight up over the chest with both hands.",
    "Lower one leg at a time while the arms stay still.",
    "Low back pressed down the whole time.",
  ]),
  "Reverse Crunch": H([
    "On your back, knees bent, hands by your sides.",
    "Curl the hips off the floor toward the ribs with the lower abs.",
    "Lower over 3 seconds; no swinging.",
  ], [{ name: "Lying Leg Raise", reps: "8-12", weight: "BW" }, { name: "Dead Bug", reps: "8 each", weight: "BW" }]),
  "Bench Reverse Crunch": H([
    "Lie on the bench, hands gripping it behind your head.",
    "Bring the knees toward the chest and curl the hips off the bench.",
    "Lower slowly to just above the bench: it lets you go further than the floor.",
  ]),
  "Lying Leg Raise": H([
    "Hands under the hips, knees slightly bent.",
    "Raise the legs until the hips start to curl, then lower slowly.",
    "Lower only as far as the low back stays down.",
  ], [{ name: "Reverse Crunch", reps: "10-15", weight: "BW" }, { name: "Dead Bug", reps: "8 each", weight: "BW" }]),
  "Lying Leg Raise (Straight Legs)": H([
    "Legs straight and together, hands under the hips.",
    "Lower slowly, stopping when the low back wants to lift.",
    "Raise until the legs are vertical.",
  ]),
  "Bench Leg Raise (Straight Legs)": H([
    "Lie on the bench with the hips at its end, hands gripping it behind you.",
    "Legs straight; lower them until they're level with the bench.",
    "Raise them to vertical, curling the hips up slightly at the top.",
  ]),
  "Plank": H([
    "Forearms down, elbows under the shoulders, body in one straight line.",
    "Squeeze the glutes and pull the ribs toward the hips.",
    "End the set when the hips sag or the low back arches.",
  ], [{ name: "Dead Bug", reps: "8 each", weight: "BW" }, { name: "Hollow Body Hold", reps: "15-30 s", weight: "BW" }]),
  "Long-Lever Plank": H([
    "A plank with the elbows a few inches ahead of the shoulders.",
    "The farther forward, the harder; keep the body straight.",
    "Glutes tight, ribs down; stop before the low back sags.",
  ]),
  "Weighted Plank": H([
    "A plank with a weight plate across the upper back.",
    "Same straight line: glutes and abs tight.",
    "Keep the plate centered between the shoulder blades.",
  ]),
  "Side Plank": H([
    "Elbow under the shoulder, feet stacked or staggered.",
    "Lift the hips into one straight line from head to heels.",
    "Knees down makes it easier; don't let the hips drop back.",
  ], [{ name: "Dumbbell Suitcase Carry", reps: "30 s each", weight: "" }, { name: "Plank", reps: "30-45 s", weight: "BW" }]),
  "Side Plank (Top Leg Raised)": H([
    "Hold a side plank and lift the top leg a few inches.",
    "Keep the hips high and stacked.",
    "It works the bottom side's glute and obliques harder.",
  ]),
  "Weighted Side Plank": H([
    "A side plank with a dumbbell resting on the top hip.",
    "Hips high, body straight.",
    "Start light: 10 lb is plenty.",
  ]),
  "Copenhagen Hold": H([
    "Side plank with the top leg on the bench and the bottom leg hanging free.",
    "Knee on the bench is the easier version; foot on the bench is harder.",
    "Press the top leg into the bench to lift the hips.",
  ], [{ name: "Side Plank", reps: "30 s each", weight: "BW" }]),
  "Hollow Body Hold": H([
    "On your back, low back pressed into the floor.",
    "Lift the shoulders and legs off the floor, arms reaching overhead.",
    "Bend the knees or bring the arms forward to make it easier.",
  ], [{ name: "Dead Bug", reps: "8 each", weight: "BW" }, { name: "Plank", reps: "30-45 s", weight: "BW" }]),
  "Hollow Body Rock": H([
    "From a hollow hold, rock gently from shoulders to hips.",
    "Keep the shape locked: low back down, legs together.",
    "Small rocks; stop when the shape breaks.",
  ]),
  "Plank Shoulder Tap": H([
    "High plank, hands under the shoulders, feet wide.",
    "Tap the opposite shoulder without the hips rocking side to side.",
    "Slower is harder; wider feet make it easier.",
  ], [{ name: "Plank", reps: "30-45 s", weight: "BW" }, { name: "Dead Bug", reps: "8 each", weight: "BW" }]),
  "Plank Shoulder Tap (Feet Together)": H([
    "Shoulder taps with the feet together.",
    "The narrow base makes the hips want to rock; don't let them.",
    "Slow, controlled taps.",
  ]),
  "Renegade Row (Dumbbell)": H([
    "High plank with each hand on a dumbbell, feet wide.",
    "Row one dumbbell to the hip without twisting the hips.",
    "Set it down quietly and switch sides; light is fine.",
  ]),
  "Dumbbell Suitcase Carry": H([
    "One heavy dumbbell at your side, shoulders level.",
    "Walk tall without leaning toward or away from the weight.",
    "Switch hands halfway; slow steps.",
  ], [{ name: "Side Plank", reps: "20-30 s each", weight: "BW" }]),
  "Russian Twist": H([
    "Sit leaning back, feet on the floor (easier) or lifted (harder).",
    "Turn the shoulders side to side, not just the arms.",
    "Chest up, back long.",
  ]),

  // ── upper body ────────────────────────────────────────────────────
  "Dumbbell Bench Press": H([
    "Feet planted; pull the shoulder blades back and down into the bench.",
    "Lower the dumbbells to the sides of the chest, elbows about 45° from the body.",
    "Press up and slightly in without clanking the weights.",
  ], [{ name: "Incline Dumbbell Press", ratio: 0.85 }, { name: "Floor Press (Dumbbell)" }, { name: "Push-Up", reps: "AMRAP-2", weight: "BW" }]),
  "Incline Dumbbell Press": H([
    "Bench at about 30°, shoulder blades pulled back.",
    "Lower to the upper chest with the elbows slightly tucked.",
    "Press up without letting the shoulders roll forward.",
  ], [{ name: "Dumbbell Bench Press", ratio: 1.15 }, { name: "Push-Up", reps: "AMRAP-2", weight: "BW" }]),
  "Floor Press (Dumbbell)": H([
    "Lie on the floor, knees bent, dumbbells over the chest.",
    "Lower until the upper arms touch the floor, pause, press.",
    "Elbows about 45° from the body.",
  ], [{ name: "Dumbbell Bench Press" }]),
  "Push-Up": H([
    "Hands a little wider than the shoulders, body straight.",
    "Lower the chest to just above the floor, elbows about 45°.",
    "Push the floor away; knees down to make it easier.",
  ], [{ name: "Dumbbell Bench Press", reps: "8-12", weight: "" }]),
  "Close-Grip Push-Up": H([
    "Hands under the shoulders or slightly narrower.",
    "Elbows brush the ribs on the way down.",
    "Body straight; stop a couple of reps short of failure.",
  ], [{ name: "Close-Grip Dumbbell Press", reps: "8-12", weight: "" }, { name: "Dumbbell Kickback", reps: "12-15", weight: "" }]),
  "Pendlay Barbell Row": H([
    "Hinge until the torso is near parallel, back flat.",
    "Each rep starts from the floor: pull the bar to the lower chest.",
    "Drive the elbows back, then lower the bar to the floor under control.",
  ], [{ name: "Chest-Supported Dumbbell Row", ratio: 0.4 }, { name: "Single-Arm Dumbbell Row", ratio: 0.6 }, { name: "Barbell Row", ratio: 0.9 }]),
  "Barbell Row": H([
    "Hinge to about 45°, bar hanging at the knees.",
    "Pull toward the belly button, elbows back.",
    "Don't jerk it up with the hips.",
  ], [{ name: "Pendlay Barbell Row" }, { name: "Chest-Supported Dumbbell Row", ratio: 0.4 }]),
  "Single-Arm Dumbbell Row": H([
    "One knee and hand on the bench, back flat.",
    "Pull the dumbbell toward the hip with the elbow close to the body.",
    "Let the shoulder stretch forward at the bottom; no twisting.",
  ], [{ name: "Chest-Supported Dumbbell Row", ratio: 0.65 }, { name: "Seal Row (Dumbbell)", ratio: 0.65 }]),
  "Chest-Supported Dumbbell Row": H([
    "Chest on an incline bench, dumbbells hanging straight down.",
    "Row to the ribs, squeezing the shoulder blades together.",
    "Lower all the way for a full stretch.",
  ], [{ name: "Single-Arm Dumbbell Row", reps: "10-12 each", ratio: 1.5 }, { name: "Seal Row (Dumbbell)" }]),
  "Seal Row (Dumbbell)": H([
    "Lie face down on a bench raised high enough for the dumbbells to hang.",
    "Row to the ribs, shoulder blades together.",
    "No lifting the chest off the bench.",
  ], [{ name: "Chest-Supported Dumbbell Row" }]),
  "Seated Dumbbell Shoulder Press": H([
    "Bench upright, back against it.",
    "Start with the dumbbells at ear height, palms forward.",
    "Press up without arching the low back.",
  ], [{ name: "Arnold Press", ratio: 0.85 }]),
  "Arnold Press": H([
    "Start with the dumbbells at the shoulders, palms facing you.",
    "Press up while turning the palms forward.",
    "Reverse the turn on the way down.",
  ], [{ name: "Seated Dumbbell Shoulder Press", ratio: 1.15 }]),
  "Dumbbell Lateral Raise": H([
    "Soft elbows, lean a little forward.",
    "Raise out to the sides to shoulder height, leading with the elbows.",
    "Lower slowly; no swinging.",
  ], [{ name: "Lean-Away Lateral Raise", ratio: 0.75 }]),
  "Lean-Away Lateral Raise": H([
    "Hold a post or rack with one hand and lean away from it.",
    "Raise the other arm out to the side to shoulder height.",
    "Slow lowering; the lean keeps tension at the bottom.",
  ], [{ name: "Dumbbell Lateral Raise" }]),
  "Rear Delt Fly": H([
    "Hinge forward, or lie face down on an incline bench.",
    "Raise the dumbbells out to the sides, soft elbows, thumbs slightly down.",
    "Pause at shoulder height; don't shrug.",
  ]),
  "Dumbbell Fly": H([
    "Lie flat, dumbbells over the chest, palms facing.",
    "Open the arms wide with a soft bend until the chest stretches.",
    "Bring them back up in an arc, like hugging a tree.",
  ], [{ name: "Incline Dumbbell Fly" }, { name: "Push-Up", reps: "AMRAP-2", weight: "BW" }]),
  "Incline Dumbbell Fly": H([
    "Bench at about 30°, dumbbells over the upper chest.",
    "Open wide with soft elbows to a stretch.",
    "Squeeze back up in an arc.",
  ], [{ name: "Dumbbell Fly" }]),
  "Dumbbell Tricep Extension (Overhead)": H([
    "Hold one dumbbell overhead with both hands.",
    "Lower it behind the head, elbows pointing up and in.",
    "Extend fully without flaring the elbows.",
  ], [{ name: "Dumbbell Skull Crusher", ratio: 0.65 }, { name: "Dumbbell Kickback", ratio: 0.4 }]),
  "Dumbbell Skull Crusher": H([
    "Lie on the bench, dumbbells over the shoulders, palms facing.",
    "Bend only at the elbows, lowering beside the head.",
    "Extend back up while the upper arms stay still.",
  ], [{ name: "Dumbbell Tricep Extension (Overhead)", ratio: 1.5 }, { name: "Close-Grip Dumbbell Press", ratio: 1.5 }]),
  "Dumbbell Kickback": H([
    "Hinge forward, upper arm pinned to your side.",
    "Straighten the elbow until the arm is in line with the body.",
    "Squeeze at the top; lower slowly.",
  ], [{ name: "Dumbbell Tricep Extension (Overhead)" }]),
  "Close-Grip Dumbbell Press": H([
    "Lie on the bench, dumbbells touching, palms facing.",
    "Lower to the chest with the elbows close to the ribs.",
    "Press straight up.",
  ], [{ name: "Dumbbell Skull Crusher" }]),
  "Dumbbell Curl": H([
    "Elbows pinned at your sides.",
    "Curl up, turning the palms toward the shoulders.",
    "Lower slowly to a full stretch; no swinging.",
  ], [{ name: "Hammer Curl", ratio: 1.15 }, { name: "Incline Dumbbell Curl", ratio: 0.8 }, { name: "Concentration Curl", ratio: 0.8 }]),
  "Hammer Curl": H([
    "Palms facing each other the whole time.",
    "Elbows at your sides; curl to shoulder height.",
    "Lower slowly.",
  ], [{ name: "Dumbbell Curl", ratio: 0.85 }]),
  "Incline Dumbbell Curl": H([
    "Bench at 45–60°, arms hanging straight down behind the body.",
    "Curl without letting the elbows drift forward.",
    "Big stretch at the bottom; go lighter than standing curls.",
  ], [{ name: "Dumbbell Curl", ratio: 1.2 }]),
  "Concentration Curl": H([
    "Seated, elbow braced against the inside of the thigh.",
    "Curl to the shoulder and squeeze.",
    "Lower all the way.",
  ], [{ name: "Dumbbell Curl" }]),
};

// Easiest first. A rung's reps and weight replace the plan's when someone moves onto it.
export const LADDERS = [
  [{ name: "Dead Bug", reps: "8 each", weight: "BW" }, { name: "Dead Bug (Straight Legs)", reps: "8 each", weight: "BW" }, { name: "Dead Bug (Dumbbell)", reps: "8 each", weight: "10" }],
  [{ name: "Reverse Crunch", reps: "10-15", weight: "BW" }, { name: "Bench Reverse Crunch", reps: "10-15", weight: "BW" }, { name: "Bench Leg Raise (Straight Legs)", reps: "8-12", weight: "BW" }],
  [{ name: "Lying Leg Raise", reps: "8-12", weight: "BW" }, { name: "Lying Leg Raise (Straight Legs)", reps: "8-12", weight: "BW" }, { name: "Bench Leg Raise (Straight Legs)", reps: "8-12", weight: "BW" }],
  [{ name: "Plank", reps: "30-45 s", weight: "BW" }, { name: "Long-Lever Plank", reps: "20-40 s", weight: "BW" }, { name: "Weighted Plank", reps: "30-45 s", weight: "10" }],
  [{ name: "Side Plank", reps: "20-30 s each", weight: "BW" }, { name: "Side Plank (Top Leg Raised)", reps: "20-30 s each", weight: "BW" }, { name: "Weighted Side Plank", reps: "20-30 s each", weight: "10" }],
  [{ name: "Hollow Body Hold", reps: "15-30 s", weight: "BW" }, { name: "Hollow Body Rock", reps: "15-30 s", weight: "BW" }],
  [{ name: "Plank Shoulder Tap", reps: "8-12 each", weight: "BW" }, { name: "Plank Shoulder Tap (Feet Together)", reps: "8-12 each", weight: "BW" }, { name: "Renegade Row (Dumbbell)", reps: "6-8 each", weight: "10" }],
  [{ name: "Single-Leg Glute Bridge", reps: "10-12 each", weight: "BW" }, { name: "Single-Leg Hip Thrust", reps: "10-12 each", weight: "BW" }, { name: "Single-Leg Hip Thrust (Dumbbell)", reps: "8-12 each", weight: "10" }],
  [{ name: "Side-Lying Hip Abduction", reps: "15-20 each", weight: "BW" }, { name: "Side-Lying Hip Abduction (Dumbbell)", reps: "12-15 each", weight: "10" }],
];

const NOT_A_SWAP = new Set(["Hanging Leg Raise", "Kettlebell Swing", "Pause Back Squat (Barbell)", "Front Squat (Barbell)", "Stability Ball Rollout", "Dip"]);

/** Where an exercise sits on its ladder: { ladder, i } or null. */
export function rungOf(name) {
  const c = canon(name);
  for (const ladder of LADDERS) { const i = ladder.findIndex((r) => r.name === c); if (i >= 0) return { ladder, i }; }
  return null;
}

/** A YouTube search for the move, for a look at the form. */
export const demoUrl = (name) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${canon(name)} exercise form`)}`;

/** The top of a range in reps or seconds ("8-12" → 12, "20-30 s each" → 30, "5 min" → 300); null for AMRAP. */
export function rangeTop(txt) {
  const s = String(txt || "").toLowerCase();
  if (/amrap/.test(s)) return null;
  const nums = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return null;
  const hi = Math.max(...nums);
  return /\bmin/.test(s) ? hi * 60 : hi;
}

/**
 * The next rung, once the current one is mastered: every working set at the top of its range (reps or
 * seconds) at body weight, two sessions running, or once with every set at RPE 8 or less.
 * `hist` is exerciseHistory's list for this exercise (oldest first).
 */
export function levelUp(item, hist) {
  const pos = rungOf(item.exercise);
  if (!pos || pos.i >= pos.ladder.length - 1) return null;
  const top = rangeTop(item.targetReps);
  if (top == null || !hist?.length) return null;
  const topped = (h) => {
    const w = (h?.sets || []).filter((x) => +x.reps > 0);
    return w.length > 0 && w.every((x) => +x.reps >= top && !(+x.weight > 0));
  };
  const last = hist.at(-1), prev = hist.at(-2);
  if (!topped(last)) return null;
  const easy = last.sets.filter((x) => +x.reps > 0).every((x) => +x.rpe > 0 && +x.rpe <= 8);
  if (!topped(prev) && !easy) return null;
  return { ...pos.ladder[pos.i + 1], from: canon(item.exercise), why: easy && !topped(prev) ? "top of the range at RPE 8 or less" : "top of the range two sessions running" };
}

/**
 * What to offer in place of `name`: easier/harder rungs, the curated swaps, then other moves for the same
 * muscle that the home gym allows (held or counted the same way). `skip` = names already in the session.
 */
export function swapOptions(name, skip = []) {
  const c = canon(name);
  const taken = new Set([c, ...skip.map(canon)]);
  const out = [];
  const add = (o, why) => {
    const opt = typeof o === "string" ? { name: o } : { ...o };
    opt.name = canon(opt.name);
    if (taken.has(opt.name) || isWarmup(opt.name)) return;
    taken.add(opt.name);
    out.push({ ...opt, why });
  };
  const pos = rungOf(c);
  if (pos?.i > 0) add(pos.ladder[pos.i - 1], "Easier version");
  if (pos && pos.i < pos.ladder.length - 1) add(pos.ladder[pos.i + 1], "Harder version");
  for (const o of HOW[c]?.swaps || []) add(o, null);
  const { primary } = classify(c);
  const timed = isTimed(c);
  if (primary && primary !== "warmup") {
    for (const e of libraryList()) {
      if (out.length >= 8) break;
      // Harder rungs only come up through their own ladder; a few moves need gear or coaching this home gym lacks.
      if (rungOf(e.name)?.i > 0 || NOT_A_SWAP.has(e.name)) continue;
      if (e.group === primary && isTimed(e.name) === timed) add(e.name, `Also works the ${GROUP_LABEL[primary]?.toLowerCase() || primary}`);
    }
  }
  return out;
}
