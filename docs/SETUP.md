# Workout v2 — setup

The app is one home-screen web app with five tabs:

| Tab | What it does |
|---|---|
| **Today** | Readiness (resting HR, HRV, sleep), today's prescribed sessions with Start / Coach / Done / Skip, the week at a glance, the last run's grade, coach notes, and the three data pipes. |
| **Lift** | The next lift from the run plan, any plan day, the live logger (supersets, rest timer, double-progression targets, PRs), weekly hard sets per muscle, quick log, plan editor. |
| **Run** | The next run's brief and outline, Apple Watch custom-workout recipe, a voice interval coach, this week's runs with grades, the race projection, recent runs. |
| **Stats** | Running volume, easy-run pace, resting HR, HRV, sleep, VO₂ max, steps; lifting totals, this week vs last, a 4-week lift check-in (up / down / stalled), weekly sets and volume, sets per muscle, lift trends, recent sessions, best lifts; body weight / fat / lean mass; a training calendar — 4 weeks to 1 year. Tap a lift for its full history. Every chart has a Table view. |
| **Log** | One feed of Strava activities and logged lifts; tap a day for everything that happened, and to fix or delete a set. |

Your data lives in the app on the phone (IndexedDB); a CSV backup is there when you want one. Nothing you log is sent anywhere; Strava calls go straight from the phone to Strava.

---

## 1. Update the app on your phone

Merging this branch publishes it to GitHub Pages. Then:

1. Open **Workout** from the home screen. The old version may load one last time — the new one installs in the background.
2. Close it from the app switcher and open it again (or tap **Reload** when the banner offers it).

Your logged sets, plans, settings and any open session carry over. On first launch v2:

- upgrades the database in place (adds stores for activities, streams and Health days — nothing is deleted),
- re-dates sets that v1 stamped with the UTC date (evening sessions that landed on tomorrow) — only sets not yet exported to the workbook, so the two still agree,
- adds the **Upper Hypertrophy (Run Block)** plan next to your existing plans and points Lift A / Lift B at it (change in Settings → Lifting).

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

1. Shortcuts → **+** → name it **Health → Workout**.
2. Add **Find Health Samples** actions, each sorted by Start Date (oldest first):

   | Type | Filter | Group by |
   |---|---|---|
   | Resting Heart Rate | last 45 days | — |
   | Heart Rate Variability | last 45 days | — |
   | VO2 Max | last 180 days | — |
   | Weight | last 180 days | — |
   | Body Fat Percentage | last 180 days | — |
   | Lean Body Mass | last 180 days | — |
   | Steps | last 45 days | Day |
   | Active Energy | last 45 days | Day |
   | Sleep Analysis | last 21 days | — |

   Skip any you don't record. Tap each action's output → **Rename** to the type, so the next step reads clearly.
3. Add one **Text** action containing exactly this, where each `⟨…⟩` is a variable you insert (tap the variable, choose the property). For every date, tap the chip → *Date Format* → **ISO 8601**, time on.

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
   #vo2.date
   ⟨VO2 Max › Start Date⟩
   #vo2.value
   ⟨VO2 Max › Value⟩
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
   #steps.date
   ⟨Steps › Start Date⟩
   #steps.value
   ⟨Steps › Value⟩
   #energy.date
   ⟨Active Energy › Start Date⟩
   #energy.value
   ⟨Active Energy › Value⟩
   #sleep.start
   ⟨Sleep › Start Date⟩
   #sleep.end
   ⟨Sleep › End Date⟩
   #sleep.value
   ⟨Sleep › Value⟩
   ```
4. Add **Copy to Clipboard** (input: the Text). Optionally **Show Notification**: “Health copied — open Workout and tap Paste”.
5. Run it once and allow Health access.

Daily use: run the shortcut (a home-screen icon or the Shortcuts widget), open Workout, tap **Paste Health** on Today. iOS asks to allow the paste. Re-importing days you already have just refreshes them. Leave ErgData's own Health logging as it is — the app only reads.

## 4. Your data, backups and older history

Everything lives in the app: every set you log, every Strava activity, every Health day you paste. Nothing needs exporting, and all the charts and insights are in **Stats** (with a history page for each lift).

- **CSV backup** (Settings → Your data → **Export CSV backup**): lifts, activities, Health days, weigh-ins and plans as five CSV files that open in Excel or Numbers. On the iPhone, choose *Save to Files* and pick a folder (OneDrive works). Browsers that can't share files get one `.zip` of the same CSVs.
- **Restore from CSV**: pick the CSV files (or the `.zip`). Restoring adds what's missing and never duplicates or deletes, so it is safe to run on a phone that already has data.
- **Older history**: open `Workout_Tracker.xlsx` in Excel or Numbers, save the *Workout Log* sheet as CSV, and use **Restore from CSV**. A `snapshot.json` or plan file from the old sync tools also imports (Settings → Your data → *Bring in older history*).
- **New phone**: *Move to a new phone* saves one full backup file that also carries settings; restore it on the new phone. Strava keys are never in any backup — connect Strava again.

The old Python sync tools and the workbook still work, but the app no longer needs them.

## 5. Running with the coach

- Run tab → **Coach me** on the next run. Start the watch workout at the same moment and tap **Start**. The screen stays awake; you hear each step, a halfway call on long steps, and 3-2-1 beeps. Pair AirPods to hear it over music.
- **Watch setup** spells out the Apple Watch custom workout for the session (warm-up, work/recovery, repeats, HR alert), so the watch can buzz the intervals on its own.
- Steps measured by distance (1 km, 800 m, 1 mi, the 2-mile check) wait for **Next**.
- After the run, sync Strava: the run is graded against what was prescribed (time over the easy cap, threshold time in band, rep pacing, drift) and shows HR over time, zones and grade-adjusted mile splits.

## 6. Readiness rules

- Resting HR 5+ above your baseline (median of days −33…−4) for 3 days → **Recover**: swap quality for easy 30–40 min at HR ≤ cap, lift at 2 sets.
- HRV below baseline by more than one SD (or 10%), short sleep (< 6 h last night or < 6.5 h three-night average), or a hard effort in the last two days add caution.
- Everything is rule-based and explained on the card. No AI model sees your Strava data.

## 7. Developer notes

- No build step: `index.html`, `css/app.css`, ES modules under `js/`. Serve the folder (`python3 -m http.server`) and open it.
- **Every deploy:** bump `VERSION` in `sw.js` (and `APP_VERSION` in `js/actions.js`) and list any new file in `SHELL`.
- Tests: `node tests/run.mjs` (Playwright, Chromium at iPhone size). They start a local server, seed a v1 database, mock Strava, round-trip a CSV backup onto an empty phone, and walk every tab in every theme.
- Data: `sets`, `kv`, `activities`, `streams`, `health` stores in IndexedDB `workout-tracker` (v2). Strava credentials live in `kv["strava"]` and are excluded from `exportAll()`.
