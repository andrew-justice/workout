# Workout

A home-screen web app for training: a lifting log with progression targets, a voice interval coach for the run plan, Strava runs graded against what was prescribed, Apple Health recovery numbers, and a dashboard that puts it all together. Data lives on the phone; `Workout_Tracker.xlsx` stays the long-term archive.

**Live:** <https://andrew-justice.github.io/workout/>

- **Today** — readiness, today's sessions, the week, last run, coach notes
- **Lift** — next session from the plan, live logger, sets per muscle, plan editor
- **Run** — run brief, Apple Watch setup, voice coach, race projection, graded runs
- **Stats** — running, recovery, strength and body trends (each chart has a table view)
- **Log** — everything, by day

Setup (Strava connection, the Apple Health shortcut, the workbook archive): [docs/SETUP.md](docs/SETUP.md).

No build step — plain HTML, CSS and ES modules. Tests: `npm i playwright && node tests/run.mjs`.

The Erg Race app lives in [`erg-race/`](erg-race/).
