# Workout

A home-screen web app for training: a lifting log with progression targets, a voice interval coach for the run plan, Strava runs graded against what was prescribed, Apple Health recovery numbers, and a dashboard that puts it all together. Everything is stored in the app, with a CSV backup and restore when you want one.

**Live:** <https://andrew-justice.github.io/workout/>

- **Today** — readiness and a 0–100 recovery score, last night's sleep score and tonight's bedtime, today's strain against a target, a daily journal, today's sessions, a mover for a missed key run, weather warnings that offer the BikeErg or a drier day, a voice coach for BikeErg sessions, the week, last run, coach notes
- **Lift** — next session from the plan, live logger with targets that fit your dumbbells and bar, reset weeks for stalled lifts, sessions trimmed on low-readiness days, a muscle map, plan editor
- **Run** — run brief, Apple Watch setup, voice coach, race projection with its trend and race-day splits, graded runs
- **Stats** — training load (fitness, fatigue, form, race-day form), running efficiency, cadence and heart-rate recovery, erg power, recovery with a calendar and your usual ranges, sleep (score, need, stages, timing), what your journal tags do to the next morning, fitness age, strength, strength per pound of body weight and set quality, body weight and tape measurements, records, a history page per lift (each chart has a table view), and a weekly review that suggests changes to the week ahead
- **Body** — measurements and progress photos with a side-by-side compare
- **Log** — everything, by day; a lift the watch also recorded counts once
- 13 themes (8 dark), or Auto to follow the iPhone's Dark Mode

Setup (Strava connection, the Apple Health shortcut, backups): [docs/SETUP.md](docs/SETUP.md).

No build step — plain HTML, CSS and ES modules. Tests: `npm i playwright && node tests/run.mjs`.

The Erg Race app lives in [`erg-race/`](erg-race/).
