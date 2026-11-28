// stats.js — the dashboard: running, recovery, strength, body, calendar, PRs.
import { el, today, addDays, weekStart, fmtShort, pace, mi, fmtNum, round, mean, median, groupBy } from "../util.js";
import { state, activePlans } from "../store.js";
import { loadAll } from "../data.js";
import { weekly, isRun, muscleSets, workingSets, exerciseHistory, computeBests, liftSessions } from "../analytics.js";
import { FOCUS_GROUPS, GROUP_LABEL, isWarmup, canon } from "../library.js";
import { columnChart, lineChart, hbars, sparkline, heatCalendar, chartCard } from "../charts.js";
import { pageHead, section, emptyState } from "./common.js";

const PERIODS = { "4W": 4, "12W": 12, "6M": 26, "1Y": 52 };
let period = (() => { try { return localStorage.getItem("wt.statsPeriod") || "12W"; } catch { return "12W"; } })();
const md = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
const hrs = (min) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;

export async function render(root) {
  const data = await loadAll();
  const s = state.settings, d = today();
  if (!PERIODS[period]) period = "12W";
  const nW = PERIODS[period];
  const from = addDays(weekStart(d), -7 * (nW - 1));
  root.appendChild(pageHead("Stats", `${fmtShort(from)} – today · tap any chart for values, or Table for the numbers`));
  root.appendChild(el("div", { class: "chips-row", role: "tablist", "aria-label": "Period" }, Object.keys(PERIODS).map((k) =>
    el("button", { class: `chip ${k === period ? "on" : ""}`, role: "tab", "aria-selected": String(k === period), onclick: () => {
      period = k; try { localStorage.setItem("wt.statsPeriod", k); } catch { /* fine */ }
      root.innerHTML = ""; render(root);
    } }, k))));

  const rows = weekly(data.acts, data.sets, nW, d);
  const inRange = (iso) => iso >= from && iso <= d;

  // ── Running ──────────────────────────────────────────────────────
  const runs = data.acts.filter((a) => isRun(a) && inRange(a.date));
  const run = section("Running");
  if (!runs.length) run.appendChild(emptyState(data.strava?.refreshToken ? "No runs in this period." : "Connect Strava in Settings to see your running."));
  else {
    const tot = { min: rows.reduce((a, r) => a + r.runMin, 0), mi: rows.reduce((a, r) => a + r.miles, 0), runs: rows.reduce((a, r) => a + r.runs, 0) };
    run.appendChild(el("div", { class: "tiles three" },
      tile("Runs", String(tot.runs), `${round(tot.runs / nW, 1)} / week`),
      tile("Miles", fmtNum(tot.mi, 1), `${fmtNum(tot.mi / nW, 1)} / week`),
      tile("Hours", hrs(tot.min), `${Math.round(tot.min / nW)} min / week`)));
    run.appendChild(chartCard("Running minutes per week", "This week so far is the lighter bar.",
      columnChart({ data: rows.map((r) => ({ label: md(r.week), value: r.runMin, tip: `Week of ${fmtShort(r.week)} · ${r.runs} runs · ${r.miles} mi` })), partialLast: true, fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Week", "Min", "Miles", "Runs", "Longest"], rows: rows.map((r) => [md(r.week), r.runMin, r.miles, r.runs, r.longestMin ? `${r.longestMin} min` : "—"]) }));
    const capPlus = s.easyCap + 5;
    const easyWeeks = rows.map((r) => {
      const wk = runs.filter((a) => weekStart(a.date) === r.week && a.avgHr && a.avgHr <= capPlus && a.moving >= 15 * 60 && a.workoutType !== 1 && a.distance > 0);
      return { x: r.week, y: wk.length ? -mean(wk.map((a) => a.moving / mi(a.distance))) : null, n: wk.length }; // negative: up = faster
    }).filter((p) => p.y != null);
    if (easyWeeks.length >= 2) {
      run.appendChild(chartCard("Easy-run pace", `Per mile, on runs that averaged ≤${capPlus} bpm. Up = faster at the same easy effort.`,
        lineChart({ series: [{ name: "Easy pace", points: easyWeeks }], fmt: (v) => pace(-v) }),
        { cols: ["Week", "Pace /mi", "Runs"], rows: easyWeeks.map((p) => [md(p.x), pace(-p.y), p.n]) }));
    }
    const longs = rows.filter((r) => r.longestMin > 0);
    if (longs.length >= 2) run.appendChild(chartCard("Longest run each week", "",
      columnChart({ data: rows.map((r) => ({ label: md(r.week), value: r.longestMin, tip: `Week of ${fmtShort(r.week)}` })), partialLast: true, fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Week", "Longest (min)"], rows: rows.map((r) => [md(r.week), r.longestMin || "—"]) }));
  }
  root.appendChild(run);

  // ── Recovery ─────────────────────────────────────────────────────
  const days = data.days.filter((x) => inRange(x.date));
  const rec = section("Recovery");
  const series = (key) => days.filter((x) => x[key] != null).map((x) => ({ x: x.date, y: x[key] }));
  const rhr = series("rhr"), hrv = series("hrv"), vo2 = series("vo2");
  if (!rhr.length && !hrv.length && !days.some((x) => x.sleepMin)) rec.appendChild(emptyState("Paste your Health data (Today → Paste Health) to see resting HR, HRV, sleep and VO₂ max."));
  if (rhr.length >= 2) {
    const base = median(rhr.map((p) => p.y));
    rec.appendChild(chartCard("Resting heart rate", `Line = your ${Math.round(base)} median for the period. 5+ above it for 3 days means a recovery day.`,
      lineChart({ series: [{ name: "Resting HR", points: rhr }], ref: { y: base, label: `${Math.round(base)}` }, fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Date", "bpm"], rows: rhr.slice().reverse().map((p) => [md(p.x), round(p.y, 1)]) }));
  }
  if (hrv.length >= 2) {
    const base = mean(hrv.map((p) => p.y));
    rec.appendChild(chartCard("Heart-rate variability", `Line = your ${Math.round(base)} ms average. Higher is better recovered.`,
      lineChart({ series: [{ name: "HRV", points: hrv }], ref: { y: base, label: `${Math.round(base)}` }, fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Date", "ms"], rows: hrv.slice().reverse().map((p) => [md(p.x), round(p.y, 1)]) }));
  }
  const sleepDays = days.filter((x) => x.sleepMin);
  if (sleepDays.length >= 2) {
    const nightly = nW <= 4;
    const data2 = nightly
      ? sleepDays.slice(-28).map((x) => ({ label: md(x.date), value: x.sleepMin / 60, tip: `${md(x.date)} · deep ${x.deepMin || 0}m · REM ${x.remMin || 0}m` }))
      : rows.map((r) => { const w = sleepDays.filter((x) => weekStart(x.date) === r.week); return { label: md(r.week), value: w.length ? mean(w.map((x) => x.sleepMin)) / 60 : 0, tip: `Week of ${fmtShort(r.week)} · ${w.length} nights` }; });
    rec.appendChild(chartCard(nightly ? "Sleep per night" : "Average sleep per night, by week", "Line = 7 hours.",
      columnChart({ data: data2, target: 7, targetLabel: "7 h", fmt: (v) => hrs(v * 60) }),
      { cols: [nightly ? "Night" : "Week", "Asleep"], rows: data2.map((p) => [p.label, p.value ? hrs(p.value * 60) : "—"]) }));
  }
  if (vo2.length >= 2) rec.appendChild(chartCard("VO₂ max (Apple Watch estimate)", "Rises slowly with aerobic fitness.",
    lineChart({ series: [{ name: "VO₂ max", points: vo2 }], fmt: (v) => fmtNum(v, 1) }),
    { cols: ["Date", "ml/kg/min"], rows: vo2.slice().reverse().map((p) => [md(p.x), p.y]) }));
  const stepDays = days.filter((x) => x.steps);
  if (stepDays.length >= 7) {
    const data3 = rows.map((r) => { const w = stepDays.filter((x) => weekStart(x.date) === r.week); return { label: md(r.week), value: w.length ? mean(w.map((x) => x.steps)) : 0, tip: `Week of ${fmtShort(r.week)}` }; });
    rec.appendChild(chartCard("Daily steps, weekly average", "", columnChart({ data: data3, partialLast: true, fmt: (v, tick) => (tick ? (v ? `${Math.round(v / 1000)}k` : "0") : fmtNum(v)) }),
      { cols: ["Week", "Steps/day"], rows: data3.map((p) => [p.label, p.value ? fmtNum(p.value) : "—"]) }));
  }
  root.appendChild(rec);

  // ── Strength ─────────────────────────────────────────────────────
  const str = section("Strength");
  const ws = workingSets(data.sets).filter((x) => inRange(x.date));
  if (!ws.length) str.appendChild(emptyState("No lifts logged in this period."));
  else {
    const perWeek = rows.map((r) => ({ week: r.week, m: muscleSets(data.sets, r.week, addDays(r.week, 6)) }));
    const upper = (m) => FOCUS_GROUPS.reduce((a, g) => a + m[g], 0);
    str.appendChild(chartCard("Upper-body hard sets per week", "Chest, back, shoulders and arms; a secondary muscle counts half.",
      columnChart({ data: perWeek.map((w) => ({ label: md(w.week), value: round(upper(w.m), 1), tip: `Week of ${fmtShort(w.week)}` })), partialLast: true, fmt: (v) => fmtNum(v, v % 1 ? 1 : 0) }),
      { cols: ["Week", ...FOCUS_GROUPS.map((g) => GROUP_LABEL[g])], rows: perWeek.map((w) => [md(w.week), ...FOCUS_GROUPS.map((g) => round(w.m[g], 1))]) }));
    // Completed weeks, counted from the first week with lifting in the period.
    const firstLift = perWeek.findIndex((w) => upper(w.m) > 0);
    const done = perWeek.slice(Math.max(0, firstLift), -1);
    const full = done.length ? done : perWeek.slice(-1);
    const avg = Object.fromEntries(FOCUS_GROUPS.map((g) => [g, mean(full.map((w) => w.m[g]))]));
    str.appendChild(chartCard("Average sets per muscle, per week", `${full.length} completed week${full.length === 1 ? "" : "s"} with lifting. Band = ${s.muscleTargetLo}–${s.muscleTargetHi}, the growth range.`,
      hbars({ rows: FOCUS_GROUPS.map((g) => ({ label: GROUP_LABEL[g], value: round(avg[g], 1) })), band: { lo: s.muscleTargetLo, hi: s.muscleTargetHi }, max: Math.max(24, s.muscleTargetHi + 4), fmt: (v) => fmtNum(v, 1) }),
      { cols: ["Muscle", "Sets / week"], rows: FOCUS_GROUPS.map((g) => [GROUP_LABEL[g], round(avg[g], 1)]) }));
    str.appendChild(keyLifts(data, from));
  }
  root.appendChild(str);

  // ── Body ─────────────────────────────────────────────────────────
  const body = section("Body");
  const wMap = new Map();
  for (const e of data.bodyWeights || []) if (e.weight && inRange(e.date)) wMap.set(e.date, +e.weight);
  for (const x of days) if (x.weight != null) wMap.set(x.date, x.weight);
  const wPts = [...wMap.entries()].sort().map(([x, y]) => ({ x, y }));
  if (wPts.length >= 2) body.appendChild(chartCard("Body weight", "From Apple Health (smart scale) and anything you log in Settings.",
    lineChart({ series: [{ name: "Weight", points: wPts }], fmt: (v) => fmtNum(v, 1) }),
    { cols: ["Date", "lb"], rows: wPts.slice().reverse().map((p) => [md(p.x), round(p.y, 1)]) }));
  const bf = series("bodyfat"), lean = series("lean");
  if (bf.length >= 2) body.appendChild(chartCard("Body fat", "", lineChart({ series: [{ name: "Body fat %", points: bf }], fmt: (v) => `${fmtNum(v, 1)}%` }),
    { cols: ["Date", "%"], rows: bf.slice().reverse().map((p) => [md(p.x), p.y]) }));
  if (lean.length >= 2) body.appendChild(chartCard("Lean body mass", "The number that should climb while you build.", lineChart({ series: [{ name: "Lean mass", points: lean }], fmt: (v) => fmtNum(v, 1) }),
    { cols: ["Date", "lb"], rows: lean.slice().reverse().map((p) => [md(p.x), p.y]) }));
  if (!body.querySelector(".chart-card")) body.appendChild(emptyState("Weigh-ins from Apple Health (or Settings → Body weight) chart here."));
  root.appendChild(body);

  // ── Calendar ─────────────────────────────────────────────────────
  const minutes = new Map();
  for (const a of data.acts) if (inRange(a.date)) minutes.set(a.date, (minutes.get(a.date) || 0) + a.moving / 60);
  const liftActDays = new Set(data.acts.filter((a) => a.sport === "WeightTraining").map((a) => a.date));
  for (const [date, arr] of groupBy(workingSets(data.sets).filter((x) => inRange(x.date) && x.loggedAt && !x.fromSnapshot), (x) => x.date)) {
    if (liftActDays.has(date)) continue;
    const t = arr.map((x) => x.loggedAt);
    minutes.set(date, (minutes.get(date) || 0) + Math.min(120, (Math.max(...t) - Math.min(...t)) / 60000 + 5));
  }
  const weeksShown = Math.min(nW, 26);
  root.appendChild(section("Training calendar", el("div", { class: "card" },
    el("p", { class: "muted small" }, "Minutes of training per day — runs, walks, ergs, lifts."),
    heatCalendar({ days: minutes, weeks: weeksShown, end: d }))));

  // ── PRs ──────────────────────────────────────────────────────────
  const prs = ws.filter((x) => x.pr).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  const bests = [...computeBests(data.sets, state.snapshot).entries()].filter(([, b]) => b.e1rm > 0).sort((a, b) => b[1].e1rm - a[1].e1rm).slice(0, 10);
  root.appendChild(section("Personal records",
    prs.length ? el("div", { class: "list card" }, prs.map((p) => el("div", { class: "list-row" },
      el("span", { class: "grow" }, el("strong", {}, p.exercise), el("span", { class: "muted small block" }, `${md(p.date)} · ${p.weight} × ${p.reps}${p.prKind === "reps" ? " · rep PR" : ""}`))))) : el("p", { class: "muted small" }, "No PRs in this period yet."),
    bests.length ? chartCard("Best estimated 1RM, all time", "Epley, from sets of 12 reps or fewer.", el("div", { class: "list" }, bests.map(([name, b]) =>
      el("div", { class: "list-row" }, el("span", { class: "grow" }, prettyName(name, data.sets)), el("span", { class: "mono" }, `${Math.round(b.e1rm)} lb`))))) : null));
  root.appendChild(el("p", { class: "muted small center" }, `Sessions in period: ${liftSessions(ws).length} lifts · ${runs.length} runs`));
}

function tile(label, value, sub) {
  return el("div", { class: "tile" }, el("div", { class: "tile-label" }, label), el("div", { class: "tile-value" }, value), sub ? el("div", { class: "tile-sub" }, sub) : null);
}

function prettyName(key, sets) {
  const hit = sets.find((x) => canon(x.exercise) === key);
  return hit ? hit.exercise : key.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** e1RM trend for the lifts in the current plan (plus the most-trained others). */
function keyLifts(data, from) {
  const plans = activePlans();
  const plan = plans[state.settings.liftPlan] || Object.values(plans)[0] || {};
  const inPlan = [...new Set(Object.values(plan).flat().map((it) => it.exercise).filter((n) => n && !isWarmup(n)))];
  const counts = new Map();
  for (const x of workingSets(data.sets)) if (x.date >= from) counts.set(canon(x.exercise), (counts.get(canon(x.exercise)) || 0) + 1);
  const names = [...new Set([...inPlan.map(canon), ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)])].slice(0, 12);
  const rows = [];
  for (const key of names) {
    const hist = exerciseHistory(data.sets, key).filter((h) => h.date >= from && h.e1rm > 0);
    if (hist.length < 1) continue;
    const first = hist[0].e1rm, last = hist.at(-1).e1rm;
    rows.push({ name: prettyName(key, data.sets), hist, last, delta: last - first });
  }
  if (!rows.length) return el("p", { class: "muted small" }, "Log a few sessions to see lift trends.");
  return chartCard("Lift trends", "Estimated 1RM per session (Epley). Change is first → latest in this period.",
    el("div", { class: "lift-trends" }, rows.map((r) => el("div", { class: "lt-row" },
      el("span", { class: "lt-name" }, r.name),
      sparkline(r.hist.map((h) => h.e1rm), { w: 84, h: 26 }),
      el("span", { class: "lt-val mono" }, `${Math.round(r.last)}`),
      el("span", { class: `lt-delta mono ${r.delta > 0.5 ? "up" : r.delta < -0.5 ? "down" : ""}` }, r.hist.length > 1 ? `${r.delta > 0 ? "+" : r.delta < 0 ? "−" : ""}${Math.abs(Math.round(r.delta))}` : "new")))),
    { cols: ["Lift", "Sessions", "Latest e1RM", "Change"], rows: rows.map((r) => [r.name, r.hist.length, Math.round(r.last), Math.round(r.delta)]) });
}

