# Workout v2 — setup

The app is one home-screen web app with five tabs:

| Tab | What it does |
|---|---|
| **Today** | Readiness with a 0–100 recovery score (HRV, resting HR, sleep, training load) and its two-week trend, last night's sleep score with tonight's bedtime, today's strain against a target, the PR window when it's open, check-ins for running experiments, a daily journal, today's prescribed sessions with Start / Coach / Done / Skip, a mover for a missed key run, weather warnings for the next three days' runs (BikeErg instead, or a drier day), **Coach me** on BikeErg sessions, a link to the weekly review on Sundays and Mondays, the week at a glance, the last run's grade, coach notes (including load spikes and measurement days), and the data pipes. |
| **Lift** | The next lift from the run plan, any plan day, the live logger (supersets, rest timer, targets that land on weights your dumbbells, bar and kettlebell can be set to, reset weeks for stalled lifts, sessions trimmed on low-readiness days, PRs), a front/back muscle map and weekly hard sets per muscle, quick log, plan editor. |
| **Run** | The next run's brief and outline, Apple Watch custom-workout recipe, a voice interval coach, this week's runs with grades, the race projection with its weekly trend and race-day mile splits, recent runs. |
| **Stats** | Running volume, easy-run pace, aerobic efficiency, cadence, heart-rate recovery, BikeErg/RowErg power; training load (fitness, fatigue, form, load per week, a running-load spike check, form projected to race day); recovery score with a five-week recovery calendar, resting HR, HRV, breathing rate and wrist temperature (each with your usual range), VO₂ max and fitness age, cardio recovery, steps, sleep vs performance, what your journal tags do to the next morning; sleep score, sleep against need, sleep stages, bed and wake times; recovery against strain; lifting totals, this week vs last, a 4-week lift check-in, weekly sets and volume, a muscle map, set quality (push:pull, rep ranges, effort), lift trends, strength for your weight (estimated max per pound of body weight), recent sessions, best lifts; body weight / fat / lean mass with the lean-gain rate, and tape measurements; a training calendar — 4 weeks to 1 year. Every chart has a Table view. **Weekly review** (top of Stats): one page per week with the plan against what got done, runs and grades, lifting and PRs, load and recovery, body, and next week's key sessions, plus a suggested change to next week when the week calls for one. |
| **Lab** (Stats → Lab) | The PR window (today and the week ahead), training experiments, your fitness model fitted to your own runs with the best taper for you, what-ifs played forward to race day, how lifting and running affect each other, and heart rate by set. |
| **Log** | One feed of Strava activities and logged lifts (a lift the watch also recorded shows once, with its time and heart rate); tap a day for everything that happened, and to fix or delete a set. |
| **Body** (Stats → Body) | Tape measurements with trends (shoulders, chest, arm and waist; on a lifting-only phone waist, lower belly, hips and thigh), and progress photos with a side-by-side compare. |

Your data lives in the app on the phone (IndexedDB); a CSV backup is there when you want one. Nothing you log is sent anywhere; Strava calls go straight from the phone to Strava. If you turn on weather checks, only the chosen place's coordinates (rounded to about a kilometer) go to Open-Meteo for the forecast.

---

## 1. Update the app on your phone

Merging this branch publishes it to GitHub Pages. Then:

1. Open **Workout** from the home screen. The old version may load one last time — the new one installs in the background.
2. Close it from the app switcher and open it again (or tap **Reload** when the banner offers it).

Your logged sets, plans, settings and any open session carry over. On first launch v2:

- upgrades the database in place (adds stores for activities, streams and Health days — nothing is deleted),
- re-dates sets that v1 stamped with the UTC date (evening sessions that landed on tomorrow) — only sets not yet exported to the workbook, so the two still agree,
- adds the **Upper Hypertrophy (Run Block)** plan next to your existing plans and points Lift A / Lift B at it (change in Settings → Lifting).

2.6 adds the **Lower Body & Core** plan next to your plans too. Your phone keeps following the run plan; delete the new plan in Lift → Edit plans if you don't want it.

2.6 also has a new icon. An iPhone keeps the icon it had when the app was added, and removing the app from the Home Screen can delete its data, so switching takes a backup first: Settings → Your data → **Move to a new phone** → **Save full backup** (plus Stats → Body → **Export photos** if you keep progress photos, which aren't in it). Then remove the app from the Home Screen, add it again from Safari, **Restore full backup**, and reconnect Strava. Keeping the old icon is fine too; nothing else depends on it.

## 1b. Set up a second phone (lifting only)

Same app, same link: each phone keeps its own data, so nothing logged on one shows on the other.

1. On that iPhone, open <https://andrew-justice.github.io/workout/> in Safari → Share → **Add to Home Screen**. Open it from the icon from then on (Safari and the Home Screen app keep separate storage).
2. Today asks which program to follow. Tap **Lower body & core**, pick the lift days (Mon, Tue, Thu, Fri to start with), and **Start the plan**. It starts this week if at least half the lift days are still ahead, otherwise next Monday. Any day of the plan can be started early from Lift.
3. Apple Health: build the same shortcut on that phone (section 3). With an Apple Watch and an Oura ring, resting HR and HRV come from the watch (Oura doesn't send those two to Health), and sleep from whichever is worn to bed; overlapping sleep from both is merged, not added. Let only one device write steps and active calories (Health → your profile → Apps → Oura) so they aren't counted twice.
4. Strava is optional. Without it the phone has no Run tab and no Connect prompts, and walks and runs don't come in as workouts (Shortcuts can't read workouts from Health); steps and active calories still do. A Strava API app only lets the account that made it connect until Strava approves more athletes, so connecting a second person means a second API app.

Switch programs any time in Settings → Program.

## 2. Connect Strava (one time, ~3 min)

1. In Safari, open <https://www.strava.com/settings/api> and create an application.
   - **Application name:** anything, e.g. `Workout (personal)`
   - **Category:** Training
   - **Website:** `https://andrew-justice.github.io/workout/`
   - **Authorization Callback Domain:** `andrew-justice.github.io`
2. Copy the **Client ID** and **Client Secret**.
3. In the app: **Settings → Strava**, paste both, tap **Connect Strava**, approve.
4. You land back in the app and it imports the last 12 months.

If Strava returns you to Safari instead of the home-screen app, Safari shows a code. Copy it, open Workout from the home screen → Settings → Strava → **Finish connecting**, paste. (Codes expire within minutes; tap Connect again for a fresh one.)

The Client Secret and tokens live only in the app's storage on the phone. They're excluded from every backup and never touch this repo.

After that, the app syncs when you open it (at most every 30 min) and when you tap the sync arrow. Runs get laps, mile splits and best efforts; the newest runs also get heart-rate streams (for zones, drift and grade-adjusted pace). Strava allows 100 requests per 15 minutes; a normal sync uses a handful.

## 3. Apple Health via a Shortcut (one time, ~10 min)

A home-screen web app can't read HealthKit, so a Shortcut gathers the numbers and copies them as text. Build it once (Settings → Apple Health → *Build the shortcut* shows the same steps):

1. iPhone **Settings → Apps → Shortcuts → Advanced** → turn on **Allow Sharing Large Amounts of Data** (older iOS: Settings → Shortcuts → Advanced). Without it iOS refuses to hand over weeks of Health samples.
2. Shortcuts → **+** → name it **Health → Workout**.
3. Add a **Find Health Samples** action for each type below. Tap **Type** and use the search box: these are the names Shortcuts uses, which aren't always the Health app's. Change *Start Date is today* to **is in the last** and the number of days. Leave Sort and Limit alone.

   | Type (as Shortcuts lists it) | Start Date is in the last | Group By | Notes |
   |---|---|---|---|
   | Resting Heart Rate | 45 days | — | |
   | Heart Rate Variability | 45 days | — | |
   | Steps | 45 days | Day | |
   | Active Calories | 45 days | Day | the Health app calls it Active Energy |
   | Weight | 180 days | — | skip without a scale |
   | Body Fat Percentage | 180 days | — | optional |
   | Lean Body Mass | 180 days | — | optional |
   | Respiratory Rate | 14 days | — | optional: an early sign of getting sick |
   | Wrist Temperature | 14 days | — | optional, if your list has it |
   | Cardio Recovery | 90 days | — | optional, if your list has it |
   | Sleep | 21 days | — | not “Sleep Analysis” |

   **VO₂ max isn't in Shortcuts' list.** Add it by hand instead: Settings → Apple Health → **VO₂ max** (copy the number from the Health app's *Cardio Fitness* page every week or two).
4. Add one **Text** action containing the lines below. Type the `#` lines yourself. Each `⟨…⟩` is a variable: put the cursor there → **Select Variable** → tap that type's Find action → tap the new chip → choose the property (Start Date, End Date, Value, Unit). On every date chip choose *Date Format* → **ISO 8601** and turn its time on. Renaming each chip to its type (tap it → *Rename*) makes the list easy to check. Leave out the lines for any type you skipped.

   ```
   WTH1
   #rhr.date
   ⟨Resting Heart Rate › Start Date⟩
   #rhr.value
   ⟨Resting Heart Rate › Value⟩
   #hrv.date
   ⟨Heart Rate Variability › Start Date⟩
   #hrv.value
   ⟨Heart Rate Variability › Value⟩
   #steps.date
   ⟨Steps › Start Date⟩
   #steps.value
   ⟨Steps › Value⟩
   #energy.date
   ⟨Active Calories › Start Date⟩
   #energy.value
   ⟨Active Calories › Value⟩
   #weight.date
   ⟨Weight › Start Date⟩
   #weight.value
   ⟨Weight › Value⟩
   #weight.unit
   ⟨Weight › Unit⟩
   #bodyfat.date
   ⟨Body Fat Percentage › Start Date⟩
   #bodyfat.value
   ⟨Body Fat Percentage › Value⟩
   #lean.date
   ⟨Lean Body Mass › Start Date⟩
   #lean.value
   ⟨Lean Body Mass › Value⟩
   #resp.date
   ⟨Respiratory Rate › Start Date⟩
   #resp.value
   ⟨Respiratory Rate › Value⟩
   #wtemp.date
   ⟨Wrist Temperature › Start Date⟩
   #wtemp.value
   ⟨Wrist Temperature › Value⟩
   #hrr.date
   ⟨Cardio Recovery › Start Date⟩
   #hrr.value
   ⟨Cardio Recovery › Value⟩
   #sleep.start
   ⟨Sleep › Start Date⟩
   #sleep.end
   ⟨Sleep › End Date⟩
   #sleep.value
   ⟨Sleep › Value⟩
   ```
5. Add **Copy to Clipboard** (input: the Text). Optionally **Show Notification**: “Health copied — open Workout and tap Paste”.
6. Run it once and turn on every type when Health asks.

Daily use: run the shortcut (a home-screen icon or the Shortcuts widget), open Workout, tap **Paste Health** on Today. iOS asks to allow the paste. Re-importing days you already have just refreshes them. Leave ErgData's own Health logging as it is — the app only reads.

**Checking it worked.** The toast after a paste lists what came in, and Settings → Apple Health warns if resting HR, HRV, sleep, steps or active calories were missing, with any import notes (for example, a type whose dates and values don't line up).

- *iOS says it can't share that many Health items* → step 1.
- *A type is missing* → add a **Quick Look** right after its Find action and run the shortcut to see what it returns. If it finds nothing, open the Health app → your profile picture → Apps (under Privacy) → Shortcuts and turn that type on; if it finds samples, check that type's lines in the Text action.
- *Dates came out in another format* → that's fine: the app also reads “Nov 28, 2026 at 6:51 AM”, “11/28/26, 6:51 AM” and “Today at 6:51 AM”. ISO 8601 is just the safest.
- *Sleep still won't come through* → build it with a loop instead: **Find Health Samples** (Sleep, last 21 days) → **Repeat with Each** → inside, a **Text** `⟨Repeat Item › Start Date⟩|⟨Repeat Item › End Date⟩|⟨Repeat Item › Value⟩` → after **End Repeat**, in the main Text replace the three `#sleep.…` blocks with a line `#sleep` followed by `⟨Repeat Results⟩`. Any metric works the same way as `date|value` lines under `#rhr`, `#hrv` and so on. Sleep values can be stage names (Core, Deep, REM, Awake, In Bed, Asleep) or HealthKit's numbers 0–5.

## 4. Your data, backups and older history

Everything lives in the app: every set you log, every Strava activity, every Health day you paste. Nothing needs exporting, and all the charts and insights are in **Stats** (with a history page for each lift).

- **CSV backup** (Settings → Your data → **Export CSV backup**): lifts, activities, Health days, weigh-ins, measurements, plans, the journal and experiments as eight CSV files that open in Excel or Numbers. Progress photos aren't in it: Stats → Body → **Export photos**. On the iPhone, choose *Save to Files* and pick a folder (OneDrive works). Browsers that can't share files get one `.zip` of the same CSVs.
- **Restore from CSV**: pick the CSV files (or the `.zip`). Restoring adds what's missing and never duplicates or deletes, so it is safe to run on a phone that already has data.
- **Older history**: open `Workout_Tracker.xlsx` in Excel or Numbers, save the *Workout Log* sheet as CSV, and use **Restore from CSV**. A `snapshot.json` or plan file from the old sync tools also imports (Settings → Your data → *Bring in older history*).
- **New phone**: *Move to a new phone* saves one full backup file that also carries settings; restore it on the new phone. Strava keys are never in any backup — connect Strava again.

The old Python sync tools and the workbook still work, but the app no longer needs them.

## 5. How the numbers work

- **One lift, counted once.** A lift you also record on the watch reaches Strava as Weight Training (Traditional Strength Training), or, for some other watch workout types, as a plain Workout. The app pairs it with the session you logged by time: sets logged during the watch workout, give or take 20 minutes for Weight Training; for a plain Workout, only sets logged while it ran. Imported history with no set times pairs one to one on the same day (Weight Training only). The Log shows one lift with the watch's time and heart rate, the calendar counts its minutes once, and training load uses its heart rate instead of an estimate.
- **Training load** is Banister TRIMP from heart rate (second by second when Strava has the stream, else from average heart rate, else a typical rate for the kind of workout). Fitness is its 42-day average, fatigue its 7-day average, and form is fitness minus fatigue going into the day. The race-day projection carries both forward through the plan as written, at your own load per minute for easy runs, quality runs and lifts over the last 8 weeks, and aims for +5 to +15 on race day.
- **Load spike check:** running load over the last 7 days against the 28-day weekly average. Over 1.3× is flagged; over 1.5× is the range where injuries cluster.
- **Recovery score (0–100):** HRV against your last 4 weeks (35%), resting HR against its baseline (25%), sleep (25%) and form (15%). Breathing rate or wrist temperature above your own baseline takes points off, and the plan's rules cap it: Recover ≤ 33, Go easy ≤ 66.
- **Aerobic efficiency:** meters per heartbeat on easy runs, hills adjusted with the same model as grade-adjusted pace. **Heart-rate recovery:** how far heart rate falls in the minute after each hard rep, from the stream.
- **Gear-aware targets:** Settings → Lifting → Equipment lists what your dumbbells (10–90 lb in 5s), bar (20–180 lb) and kettlebell can be set to. Targets land on those; at the top setting the target switches to more reps, a 3–4 s lower or a pause. A lift that's stalled or dropped for 4 weeks gets one reset week about 10% lighter (not again within 3 weeks).
- **Moving a missed run:** a key run missed earlier in the week can move to a later day that has no key session, never onto a run already done; it takes the place of that day's easy run. On a Recover day the brief offers the same. Runs missed in earlier weeks stay missed.
- **Lean-gain rate:** the 8-week body-weight trend as % of body weight a month; 0.25–0.75% is the lean-gain range.

### Added in 2.2

- **Lifting that follows readiness:** on a Go easy day the logger drops one set per exercise (never below 2) and holds the weights at last session's; on a Recover day it caps exercises at 2 sets about 10% lighter, with "stop 3 reps short of failure". A reset-week lift keeps its reset weight. The session opens with a banner and a **Use full session** switch (and back). Turn it off in Settings → Lifting → Readiness.
- **Weather swap:** set a place in Settings → Weather (search a town or ZIP code, or use the phone's location). Today checks the next three days' planned runs against the Open-Meteo forecast for the hours you usually run (your median start time over the last 8 weeks, weekdays and weekends apart). It flags freezing rain or drizzle (also in the 6 hours before), thunderstorms, 1 in or more of snow or heavy snow, rain followed by temperatures at or below 32 °F (black ice), heavy rain (0.2 in or more in an hour at 50%+ chance) and wind chill at or below 0 °F. Then: **BikeErg instead** (same minutes; easy runs at 100–115 W, quality runs by heart rate about 5–10 beats under the running bands), **Move to** a dry day that week (easy runs only to days without a run), or **Keep it**. A swapped session can go back to a run.
- **Strength for your weight:** each lift's best estimated 1RM per week divided by body weight that week (weigh-ins within 7 days, else the nearest within 3 weeks), for the most-logged lifts. The change compares the first two weeks of the period with the last two. Dumbbell lifts count one dumbbell.
- **Weekly review:** Stats → Weekly review, or the card on Today on Sundays (this week) and Mondays (last week). Optional sessions count only when done. **Share summary** sends a plain-text recap.

### Added in 2.3

- **A plan that adjusts itself:** the weekly review of the week just finished (this week on a Sunday) suggests at most one change to the week ahead; **Accept** applies it, **Not now** sets it aside, and **Undo** puts the week back as written.
  - *Strained* (3+ Recover days, recovery averaging under 40, or running load 1.5× the 4-week average): the next down week within three weeks, same phase, is brought forward; the two weeks trade places. With none due, the week is eased: quality runs at about two thirds of the reps (one or two long blocks two thirds as long), the long run about 20% shorter, lifts at 2 sets. The aerobic check is never cut.
  - *2+ key runs missed:* next week repeats this week's sessions instead of stepping up; the plan carries on as written after that.
  - *Everything done and easy* (every key run, recovery 60+, no load spike, the long run averaging under the easy cap): 5 more minutes on next week's long run, up to 85.
  - Race weeks and the taper are never changed. Today's header names a changed week.
- **BikeErg coach:** **Coach me** on any erg session on Today, including runs swapped for weather. Easy sessions become a steady ride with a cue every 10 minutes; a swapped quality run keeps its reps and recoveries. Watts start from your easy rides (median of BikeErg rides of 15+ minutes that averaged at or under the easy cap, last 120 days; 108 W until there are two) and scale up for harder steps: about 1.25× for the aerobic check, 1.45× threshold, 1.5× race pace, 1.65× 5K effort. Heart-rate targets are the running bands 7 beats lower. Hill reps add damper 7–8 at 70–80 rpm; strides become fast spins. The brief gives the PM5 / ErgData setup (a single time piece, or Intervals: Time with work and rest). ErgData records the ride exactly as before.
- **Erg watts without a power meter:** when Strava has no power for an erg session, watts come from its pace with the PM5's own formula (2.8 ÷ pace³; a BikeErg meter counts half a RowErg meter). The activity page marks these "from pace".

### Added in 2.4

- **Sleep score (0–100):** hours against need 50%, efficiency (asleep ÷ time from bed to waking; 80% scores nothing, 95% full) 15%, consistency (bed and wake time against the four nights before; two hours off scores nothing) 20%, deep + REM share (40% scores full) 15%. 85+ is optimal, 70–84 enough, under 70 short. The Health import now keeps each night's bed and wake time from the main sleep (not naps).
- **Sleep need:** your baseline (Settings → Apple Health → You and your sleep; 8:00 to start) + 4 minutes per strain point over 10 the day before (up to 45) + a quarter of the last three nights' shortfall (up to 45).
- **Tonight's bedtime:** tomorrow's wake time (your usual for a weekday or a weekend day over the last three weeks, or 30 minutes before a planned morning run if that's earlier) minus tonight's need and 15 minutes to fall asleep.
- **Strain (0–21):** the day's training load on a scale like Whoop's, 21 × (1 − e^(−load ÷ 80)): an 80-load day is about 13, 150 about 18. **Target:** 14–18 on a green recovery morning (build), 10–14 on yellow (hold), 0–10 on red (restore). Stats → Training load shows each morning's recovery above the day's strain.
- **Journal:** tap what applies on Today (yesterday before noon): alcohol, caffeine after 2 PM, a late meal, screens in bed, a stressful day, a late workout, travel, a nap, sore, feeling sick; or "Nothing to note". Stats → Recovery compares the mornings after tagged days with the mornings after other logged days (last 90 days) once a tag has 3 days: recovery and sleep score in points, HRV in %, resting HR in bpm. The journal is in the CSV backup.
- **Usual ranges:** resting HR, HRV, breathing rate and wrist temperature charts shade your 60-day average ± 1 SD and count the days outside it.
- **Recovery calendar:** the last five weeks, green 67+, yellow 34–66, red 33 or under.
- **Fitness age:** the age at which the average healthy adult in Norway's HUNT3 Fitness Study has your VO₂ max (men 54, 49, 47, 42, 39, 34 and women 43, 40, 38, 34, 31, 27 mL/kg/min for their 20s through 70s, from NTNU's CERG), interpolated between age groups. Needs birth year and sex in Settings; uses the Apple Watch's VO₂ max estimate.

### Added in 2.5

- **The Lab** (Stats → Lab): what only your own data can show, in one place.
- **PR window:** opens when this morning's recovery score is 67+, last night's sleep scored 75+ (a night without a score doesn't close it) and form is between −10 and +25: rested, not detrained. Today then names the attempt. For each lift in today's session that has held or climbed (best estimated max over the last 4 weeks against the 4 before): one rep more than your best at today's working weight or heavier, or at a weight you haven't lifted, the fewest reps that beat your best estimated max (best three). The lift logger shows it on the exercise. On a quality-run or aerobic-check day in fair weather (30–68 °F, wind chill 25 °F or warmer, dry), a mile, 2-mile or 5K time trial that your race projection (without the hill allowance, carried down by Riegel) says beats your best of the last year by 3 s or more. The Lab adds the week ahead: form carried through the plan, and the days with something to attempt.
- **Your fitness model:** the model behind fitness and fatigue (Banister's), fitted to you, with easy-run efficiency (meters per heartbeat; run-walks left out) as the measure of performance. Every pair of time constants on a grid (fitness 14–84 days, fatigue 2–14 days and at most half the fitness one) is solved by least squares for the rest, and the pair that explains your runs best wins. It calls the time constants yours once there are 15 easy runs over 8 weeks and the fit explains at least 15% of the run-to-run swings; until then it uses the textbook 42 and 7, scaled to your runs. **Best taper:** the plan as written until three weeks out, full training, then the last N days at half load, for N from 0 to 21 days.
- **What if…:** the plan as written, a tempo run every other week (30 min at threshold on Wednesdays, not in down weeks or the last three weeks), skipping the down weeks, 10% more or less running (until the last three weeks), and two weeks off now, each played forward to race day. Efficiency gained becomes a finish time in proportion, eased so no change moves it more than 10%. The model knows how much you train, not what: hills and speed work don't enter it, and differences under 10 s read "about the same".
- **Lifting ↔ running:** easy-run efficiency the day after an upper-body lift, and after a leg day (squats, lunges, deadlifts), against runs with no lift the day before, each run measured against your easy runs of the 4 weeks before it. Lifts within a day of a hard run (a race, above the easy cap, or 50+ minutes) against the rest, as top sets ÷ your best in the 6 weeks before. On days with both, next-morning recovery when the run or erg came first against when the lift did. A finding reads **Clear** when the gap is at least twice its standard error with 5+ on each side, **Leaning** when it's bigger than its error, and **No difference yet** otherwise; each side needs 3.
- **Heart rate by set:** when the watch recorded a lift you logged here, the day's log charts its heart rate with each set marked at its peak (from 45 s before you tapped the set done to 20 s after; the low point in the rest before it is where the set began). Sync fetches heart rate for the three newest watch lifts of the last three weeks; others load when you open the day. The Lab ranks exercises by their average peak and lists set-to-set times from your logged sets (watch or not) against the rest timer.
- **Experiments:** pick one (carbs before long runs, caffeine before lifting, lift before or after the erg, morning or evening easy runs, longer rest between sets) or write your own yes/no change. On the days it applies, from the plan, the app alternates A and B so the comparison is fair; Today says which and asks what you did (the order and the time of day are read from your logs and the watch). Results compare the two sides on what the test is about: easy-run efficiency, heart-rate drift on long runs, top sets, erg power, next-morning recovery or that night's sleep score, with the same Clear / Leaning reading. Six days of each gives a fair read. Experiments are in the CSV backup.
- **The look:** Apple's system fonts (SF Pro, with SF Rounded for numbers; no web fonts to download), large titles, borderless cards with category-colored headers, a frosted tab bar and navigation bar, segmented controls, progress rings, and Strava-style stats with each outdoor route's shape in the Log and on the activity page. Route shapes come from Strava's summary line (no map service); the first sync after updating re-lists your history once to pick them up. Every theme keeps its colors.

### Added in 2.7

- **Walks count without Strava:** on a phone with no synced workouts at all, Apple Health's active calories above an ordinary day (the 20th percentile of the previous six weeks, 250 kcal until there are 10 days) become training load, less what that day's logged lifts already count. So walks and runs the watch saw show up in strain, form and the sleep target. Stats → Training load says so. A phone with Strava is unchanged.
- **Swap an exercise:** Swap on any exercise in the logger lists easier and harder versions, a few hand-picked alternatives, then other moves for the same muscle that the home gym allows (held or counted the same way). It's for today only and the plan doesn't change. Logged sets stay and the remaining sets switch, with a starting weight scaled from today's (for example, 20 lb dumbbell RDLs → a 45 lb barbell RDL). The superset tag and rest carry over.
- **How:** form cues for every exercise in both built-in plans and their swaps, what the move works, and a "Watch a demo" link (a YouTube search).
- **Harder versions:** the body-weight core and glute moves sit on ladders (dead bug → straight-leg → dumbbell; reverse crunch → bench reverse crunch → bench leg raise; plank → long-lever → weighted; side plank → top leg raised → weighted; hollow hold → hollow rock; shoulder taps → feet together → renegade row; single-leg bridge → single-leg hip thrust → with a dumbbell; side-lying abduction → with a dumbbell). Two sessions at the top of the range (or one at RPE 8 or less) offers the next one, today only or from now on (which updates the plan, keeping the superset tag).
- **Steps:** an optional daily step goal (Settings → Program) puts a Steps card on Today: today's steps from the last Health paste against the goal, and this week's days at goal. A lifting-only phone with steps is asked to pick a goal. Its week tiles show steps and active calories instead of Strava walks and runs.
- **Backup reminder:** once a phone has something worth keeping, Today asks for a backup when the last one (full or CSV) is over 30 days old. Save backup writes the one-file full backup; Later waits a week. Settings shows when the last full backup was saved.

### Added in 2.6

- **Lifting only** (Settings → Program, or the first-run choice on a new phone): Today follows a lift plan on the weekdays you pick, with no run plan, race countdown, race projection, race-day form or what-ifs. The plan's days run in order (A, B, C, D…) across those weekdays; with fewer or more weekdays than plan days they rotate week to week. Week 1 is two sets of everything while you find your weights, then three weeks of three sets and a two-set down week, repeating. The first session and each down week's first session say to measure. Runs and walks still count toward load if Strava is connected. Switching back to the run plan puts the upper-body plan back on its lift days.
- **Lower Body & Core plan:** four ~30-minute days, each a 5-minute warm-up, two supersets that pair a lower-body lift with a core move, and a finisher. A: hip thrust + dead bug, dumbbell RDL + side plank, reverse lunge. B: goblet squat + reverse crunch, step-up + plank, side-lying hip abduction. C: barbell RDL + leg raise, sumo squat + suitcase carry, single-leg glute bridge. D: Bulgarian split squat + shoulder taps, single-leg RDL + hollow hold, lateral lunge. Home-gym gear, no bands, light starting weights; the logger moves each lift up from what's logged. A full week is about 23 hard sets for glutes, 12 for quads, 11 for hamstrings and 25 for core.
- **Legs split four ways:** glutes, quads, hamstrings and lower legs replace "legs" in weekly sets per muscle, the muscle map (front thigh = quads; back = glutes, hamstrings, calves) and the tables. The muscles a plan is built for (upper body for the run block, glutes, quads, hamstrings and core for the lower-body plan) drive the Lift bars, the session summary, the weekly review and Stats.
- **Body:** a lifting-only phone measures waist, lower belly (2 in below the navel), hips and thigh; any spot with data still shows. They're in the CSV backup. The body-weight trend reads for fat loss there (steady, fast, or "the tape tells you more") instead of for lean gain.
- **Holds and carries** (planks, hollow hold, suitcase carry) log seconds, so they no longer count toward volume or the 6–20 rep share. **Body-weight moves** keep the BW placeholder, and their targets say to slow the lowering or pause instead of "go up to 0".
- Each built-in plan is added once to a phone and never brought back after you delete or rename it.
- **New icon:** a combustor ring seen end-on, with one detonation front running around it (source: `docs/icon-source.html`). Phones that already have the app keep the old icon until it's re-added (section 1).

### Fixed in 2.5.1

- **Tab bar stuck mid-screen.** iOS pins the bottom bars to a viewport the keyboard doesn't shrink, so with the keyboard (or the RPE picker) up they rode up the screen as you scrolled; Home Screen apps can also keep a short viewport after the keyboard closes, which parks the tab bar mid-screen. Now the tab bar and rest timer step aside while a field has focus, logging a set puts the keyboard away first, the logger redraws without moving the page, and the app re-measures a viewport iOS left short (when the keyboard closes, when you come back to the app, and when you tap a tab). If it ever sticks anyway, tap any tab, or swipe the app away and reopen it.

## 6. Running with the coach

- Run tab → **Coach me** on the next run. Start the watch workout at the same moment and tap **Start**. The screen stays awake; you hear each step, a halfway call on long steps, and 3-2-1 beeps. Pair AirPods to hear it over music.
- **Watch setup** spells out the Apple Watch custom workout for the session (warm-up, work/recovery, repeats, HR alert), so the watch can buzz the intervals on its own.
- Steps measured by distance (1 km, 800 m, 1 mi, the 2-mile check) wait for **Next**.
- After the run, sync Strava: the run is graded against what was prescribed (time over the easy cap, threshold time in band, rep pacing, drift) and shows HR over time, zones and grade-adjusted mile splits.

## 7. Readiness rules

- Resting HR 5+ above your baseline (median of days −33…−4) for 3 days → **Recover**: swap quality for easy 30–40 min at HR ≤ cap, lift at 2 sets about 10% lighter.
- HRV below baseline by more than one SD (or 10%), short sleep (< 6 h last night or < 6.5 h three-night average), a hard effort in the last two days, breathing rate in sleep 1.5+ above its baseline, or wrist temperature 0.9 °F+ above its baseline add caution.
- Everything is rule-based and explained on the card. No AI model sees your Strava data.

## 8. Developer notes

- No build step: `index.html`, `css/app.css`, ES modules under `js/`. Serve the folder (`python3 -m http.server`) and open it.
- **Every deploy:** bump `VERSION` in `sw.js` (and `APP_VERSION` in `js/actions.js`) and list any new file in `SHELL`.
- Tests: `node tests/run.mjs` (Playwright, Chromium at iPhone size). They start a local server, seed a v1 database, mock Strava, round-trip a CSV backup onto an empty phone, and walk every tab in every theme.
- Data: `sets`, `kv`, `activities`, `streams`, `health`, `photos` stores in IndexedDB `workout-tracker` (v3). Per-activity numbers (load, efficiency, heart-rate recovery, cadence) are kept on each activity as `drv` by `js/derive.js`. Strava credentials live in `kv["strava"]` and are excluded from `exportAll()`, as is the cached forecast (`kv["weather"]`). The weather place is `kv["weatherLoc"]`; plan swaps are `kv["planSwaps"]` beside `kv["planMoves"]`; accepted week changes are `kv["planAdjust"]` (`{monday: {type, from}}`) and set-aside suggestions `kv["adjustSkip"]`. The journal is `kv["journal"]` (`{date: [tag keys]}`; an empty list means logged with nothing to note). Health rows carry `bedAt` / `wakeAt` (ms) per night. Experiments are `kv["experiments"]` (`[{id, kind, start, end, stopped?, log: {date: {did}}}]`, plus title, on, metrics and wording for your own). Activities keep `poly` (Strava's summary polyline; `""` indoors) and `drv.drift` (heart-rate drift from the stream).
- 2.7: `js/howto.js` holds the cues, swaps and ladders. New settings key `stepGoal` (0 = off); `kv["backupFull"]` and `kv["backupSnooze"]` drive the backup reminder. `energyLoads` in `js/insights.js` runs only when the phone has no activities at all.
- 2.6 settings: `program` (`"run"` or `"lift"`), `programStart` (ISO date; week 1 is its week), `liftDays` (weekday numbers, Mon = 0). `kv["setup"]` records the first-run choice (set automatically on a phone with history); `kv["seed.plans"]` lists the built-in plans already added (it replaces `seed.upperHyp.v1`). Lifting-only weeks are built in `js/plans/run-plan.js` (`liftWeekAt`), so every view keeps calling `weekFor` / `sessionsFor`.
- 2.5 modules: `js/model.js` (the fitted fitness model, what-ifs, best taper), `js/lab.js` (crossover, heart rate by set, PR targets and window, experiments), `js/labday.js` (the day's PR conditions and the experiments' outcome lookups), `js/views/lab.js` (the Lab page, plus Today's PR and experiment cards).
- Tests mock Open-Meteo too (freezing rain today and the next two days, dry after).
