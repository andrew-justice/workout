# Workout v2 — setup

The app is one home-screen web app with five tabs:

| Tab | What it does |
|---|---|
| **Today** | Readiness (resting HR, HRV, sleep), today's prescribed sessions with Start / Coach / Done / Skip, the week at a glance, the last run's grade, coach notes, and the three data pipes. |
| **Lift** | The next lift from the run plan, any plan day, the live logger (supersets, rest timer, double-progression targets, PRs), weekly hard sets per muscle, quick log, plan editor. |
| **Run** | The next run's brief and outline, Apple Watch custom-workout recipe, a voice interval coach, this week's runs with grades, the race projection, recent runs. |
| **Stats** | Running volume, easy-run pace, resting HR, HRV, sleep, VO₂ max, steps, weekly sets per muscle, lift trends (e1RM), body weight / fat / lean mass, a training calendar and PRs — 4 weeks to 1 year. Every chart has a Table view. |
| **Log** | One feed of Strava activities and logged lifts; tap a day for everything that happened, and to fix or delete a set. |

Your data stays on the phone (IndexedDB). Nothing you log is sent anywhere except Strava API calls, which go straight from the phone to Strava.

---

## 1. Update the app on your phone

Merging this branch publishes it to GitHub Pages. Then:

1. Open **Workout** from the home screen. The old version may load one last time — the new one installs in the background.
2. Close it from the app switcher and open it again (or tap **Reload** when the banner offers it).

Your logged sets, plans, settings and any open session carry over. On first launch v2:

- upgrades the database in place (adds stores for activities, streams and Health days — nothing is deleted),
- re-dates sets that v1 stamped with the UTC date (evening sessions that landed on tomorrow) — only sets not yet exported to the workbook,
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

The Client Secret and tokens live only in the app's storage on the phone. They're excluded from backups and archives and never touch this repo.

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

## 4. Archive to the workbook

`Workout_Tracker.xlsx` stays the long-term archive.

1. App: Today → **Workbook**, or Settings → Data → **Export archive**. Save the `pwa_archive_YYYY-MM-DD.json` to **OneDrive → Workout Tracker → pwa_inbox**.
2. Run **Sync Workout** (the a-Shell shortcut). The updated `pwa_sync.py` files:
   - sets → **Workout Log** (sets already there are skipped),
   - manual weigh-ins → **Body Stats**,
   - Health days → **Health Daily** (new sheet, one row per day, updated in place),
   - Strava activities → **Cardio Log** (new sheet, one row per activity, updated in place),
   - plan edits → **Workout Plans**.
3. To pull workbook history into the app: Settings → Data → **Import snapshot.json**.

The archive needs the updated scripts from [`toolchain/`](../toolchain): copy `pwa_sync.py` and `sync_all.py` over the ones in your OneDrive folder. An older `pwa_sync.py` refuses the archive file (it stays in the inbox, nothing is lost); Settings → Data → **Sets as CSV** still makes the v1 CSV for it.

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
- Tests: `node tests/run.mjs` (Playwright, Chromium at iPhone size). They start a local server, seed a v1 database, mock Strava, and walk every tab in every theme.
- Data: `sets`, `kv`, `activities`, `streams`, `health` stores in IndexedDB `workout-tracker` (v2). Strava credentials live in `kv["strava"]` and are excluded from `exportAll()`.
