# Workout

A home-screen web app for training: a lifting log with progression targets, a voice interval coach for the run plan, Strava runs graded against what was prescribed, Apple Health recovery numbers, and a dashboard that puts it all together. Everything is stored in the app, with a CSV backup and restore when you want one.

**Live:** <https://andrew-justice.github.io/workout/>

- **Today** — readiness and a 0–100 recovery score, last night's sleep score and tonight's bedtime, today's strain against a target, the PR window when it's open, experiment check-ins, a daily journal, today's sessions, a mover for a missed key run, weather warnings that offer the BikeErg or a drier day, a voice coach for BikeErg sessions, the week, last run, coach notes
- **Lift** — next session from the plan, live logger with targets that fit your dumbbells and bar, reset weeks for stalled lifts, sessions trimmed on low-readiness days, a muscle map, plan editor
- **Run** — run brief, Apple Watch setup, voice coach, race projection with its trend and race-day splits, graded runs
- **Stats** — training load (fitness, fatigue, form, race-day form), running efficiency, cadence and heart-rate recovery, erg power, recovery with a calendar and your usual ranges, sleep (score, need, stages, timing), what your journal tags do to the next morning, fitness age, strength, strength per pound of body weight and set quality, body weight and tape measurements, records, a history page per lift (each chart has a table view), and a weekly review that suggests changes to the week ahead
- **Lab** — a PR window that names the lift or time trial to go for, training experiments that alternate A and B for a fair test, a fitness model fitted to your own runs (with your best taper), what-ifs played forward to race day, how lifting and running affect each other, and heart rate set by set
- **Body** — measurements and progress photos with a side-by-side compare
- **Log** — everything, by day, with Strava-style stats and each route's shape; a lift the watch also recorded counts once
- **Lifting only** — a phone can follow a lift plan on chosen weekdays with no run plan; the built-in Lower Body & Core plan (four ~30-minute days) tracks glutes, quads, hamstrings and core, and Body tracks waist, lower belly, hips and thigh
- **In the logger** — form cues and a demo link for each exercise, same-muscle swaps for the day, and harder versions of body-weight moves once they're mastered
- **Apple Health without Strava** — active calories count as training load so walks register, plus an optional daily step goal; a monthly backup reminder
- An Apple Health–style look (SF Pro, large titles, category-colored cards, frosted bars) in 13 themes (8 dark), or Auto to follow the iPhone's Dark Mode

Setup (Strava connection, the Apple Health shortcut, a second phone, backups): [docs/SETUP.md](docs/SETUP.md).

No build step — plain HTML, CSS and ES modules. Tests: `npm i playwright && node tests/run.mjs`.

The Erg Race app lives in [`erg-race/`](erg-race/).
