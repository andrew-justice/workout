// stats.js — the dashboard: running, recovery, strength, body, calendar, PRs.
import { el, today, addDays, weekStart, fmtShort, pace, mi, fmtNum, round, mean, median, compact, signed, fmtDur, sd } from "../util.js";
import { state, activePlans } from "../store.js";
import { loadAll } from "../data.js";
import { weekly, isRun, muscleSets, workingSets, exerciseHistory, liftSessions, liftTotals, liftInsights, exerciseTable, trendSummary, e1rm } from "../analytics.js";
import { weekFor, phaseFor, sessionsFor, liftOnly } from "../plans/run-plan.js";
import { focusGroups, focusLabel, GROUP_LABEL, GROUPS, isWarmup, canon } from "../library.js";
import { columnChart, lineChart, hbars, sparkline, heatCalendar, chartCard, stackedColumns, sleepWindows, zoneCalendar } from "../charts.js";
import { sleepNights, clockText, hm } from "../sleep.js";
import { getJournal, tagEffects } from "../journal.js";
import { trainingContext, formLabel, runLoadRatio, personalRates, plannedLoad, projectForm, recoveryScore, weeklyMean, isEasyRun, avgEfficiency,
  ergSessions, setQuality, sleepEffect, gainRate, matchLifts, changeOver, strengthForWeight, bodyWeights, strainOf, strainTarget, usualRange, fitnessAge, vo2Norm } from "../insights.js";
import { muscleMap } from "../musclemap.js";
import { measuresFor, measureSeries } from "./body.js";
import { pageHead, section, emptyState, icon } from "./common.js";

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
  root.appendChild(el("div", { class: "chips-row seg", role: "tablist", "aria-label": "Period" }, Object.keys(PERIODS).map((k) =>
    el("button", { class: `chip ${k === period ? "on" : ""}`, role: "tab", "aria-selected": String(k === period), onclick: () => {
      period = k; try { localStorage.setItem("wt.statsPeriod", k); } catch { /* fine */ }
      root.innerHTML = ""; render(root);
    } }, k))));

  root.appendChild(el("a", { class: "card lab-link", href: "#lab" }, icon("flask", "kind-ico"),
    el("span", { class: "grow" }, el("strong", {}, "Lab"), el("span", { class: "muted small block" }, "PR window, your own fitness model, what-ifs and experiments")), icon("chev")));
  root.appendChild(el("div", { class: "chips-row jump" }, el("a", { class: "chip small on", href: "#review" }, "Weekly review"),
    [["running", "Running"], ["load", "Load"], ["recovery", "Recovery"], ["sleep", "Sleep"], ["strength", "Strength"], ["body", "Body"], ["records", "Records"]].map(([id, label]) =>
      el("button", { class: "chip small", onclick: () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }) }, label))));

  const rows = weekly(data.acts, data.sets, nW, d);
  const inRange = (iso) => iso >= from && iso <= d;

  // ── Running ──────────────────────────────────────────────────────
  const runs = data.acts.filter((a) => isRun(a) && inRange(a.date));
  const run = section("Running");
  run.id = "running";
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
    const efW = weeklyMean(runs.filter((a) => isEasyRun(a, s)), (a) => a.date, (a) => a.drv?.ef ?? avgEfficiency(a), from, d);
    if (efW.length >= 2) run.appendChild(chartCard("Aerobic efficiency", "Meters per heartbeat on easy runs, hills adjusted where there's a heart-rate stream. Up = more ground per beat: the engine growing even when pace looks flat.",
      lineChart({ series: [{ name: "Efficiency", points: efW }], minSpan: 0.12, fmt: (v) => v.toFixed(2) }),
      { cols: ["Week", "m per beat", "Runs"], rows: efW.slice().reverse().map((p) => [md(p.x), p.y.toFixed(2), p.n]) }));
    const cadW = weeklyMean(runs, (a) => a.date, (a) => a.drv?.cad ?? (a.cadence ? a.cadence * 2 : null), from, d);
    if (cadW.length >= 2) run.appendChild(chartCard("Cadence", "Steps per minute, weekly average across runs.",
      lineChart({ series: [{ name: "Cadence", points: cadW }], minSpan: 8, fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Week", "spm", "Runs"], rows: cadW.slice().reverse().map((p) => [md(p.x), Math.round(p.y), p.n]) }));
    const hrrPts = runs.filter((a) => a.drv?.hrr).map((a) => ({ x: a.date, y: a.drv.hrr.hrr })).sort((a, b) => a.x.localeCompare(b.x));
    if (hrrPts.length >= 2) run.appendChild(chartCard("Heart-rate recovery", "How far heart rate falls in the minute after each hard rep (median per session). Bigger = fitter.",
      lineChart({ series: [{ name: "Drop", points: hrrPts }], fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Date", "bpm drop"], rows: hrrPts.slice().reverse().map((p) => [md(p.x), p.y]) }));
  }
  const ergs = ergSessions(data.acts, from).filter((e) => e.a.date <= d).sort((a, b) => a.a.date.localeCompare(b.a.date));
  if (ergs.length) {
    const watt = ["BikeErg", "RowErg"].map((name, i) => ({ name, cls: i ? "line-muted" : "line-accent",
      points: ergs.filter((e) => e.machine === name && e.watts).map((e) => ({ x: e.a.date, y: Math.round(e.watts) })) })).filter((x) => x.points.length);
    run.appendChild(chartCard("BikeErg and RowErg", watt.some((x) => x.points.length >= 2) ? "Average watts per session (from the pace when Strava has no power)." : `${ergs.length} session${ergs.length > 1 ? "s" : ""} in this period. Power charts once two sessions carry watts.`,
      watt.some((x) => x.points.length >= 2) ? lineChart({ series: watt, fmt: (v) => `${Math.round(v)}` }) : el("div", {}),
      { cols: ["Date", "Machine", "Min", "Watts", "Split"], rows: ergs.slice().reverse().map((e) => [md(e.a.date), e.machine, Math.round(e.min), e.watts ? Math.round(e.watts) : "—", e.split ? `${fmtDur(e.split)} ${e.splitLabel}` : "—"]) }));
  }
  root.appendChild(run);

  // ── Training load ────────────────────────────────────────────────
  const ctx = trainingContext(data, s, d, Math.max(nW * 7, 42));
  root.appendChild(loadSection(data, ctx, rows, from, d));

  // ── Recovery ─────────────────────────────────────────────────────
  const days = data.days.filter((x) => inRange(x.date));
  const rec = section("Recovery");
  rec.id = "recovery";
  const series = (key) => days.filter((x) => x[key] != null).map((x) => ({ x: x.date, y: x[key] }));
  const rhr = series("rhr"), hrv = series("hrv"), vo2 = series("vo2");
  if (!rhr.length && !hrv.length && !days.some((x) => x.sleepMin)) rec.appendChild(emptyState("Paste your Health data (Today → Paste Health) to see resting HR, HRV, sleep and VO₂ max."));
  // Your usual range (60-day average ± 1 SD) shades each recovery chart; days outside it stand out.
  const allOf = (key) => data.days.filter((x) => x[key] != null).map((x) => ({ x: x.date, y: x[key] }));
  const usual = (pts, all) => {
    const r = usualRange(all, addDays(d, 1));
    if (!r) return { band: null, text: "" };
    const out = pts.filter((p) => p.y < r.lo || p.y > r.hi).length;
    return { band: { lo: r.lo, hi: r.hi, label: "usual" }, text: ` Band = your usual range (60-day average ± 1 SD); ${out} of ${pts.length} days outside it.` };
  };
  if (rhr.length >= 2) {
    const base = median(rhr.map((p) => p.y)), u = usual(rhr, allOf("rhr"));
    rec.appendChild(chartCard("Resting heart rate", `Line = your ${Math.round(base)} median for the period. 5+ above it for 3 days means a recovery day.${u.text}`,
      lineChart({ series: [{ name: "Resting HR", points: rhr }], ref: { y: base, label: `${Math.round(base)}` }, band: u.band, fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Date", "bpm"], rows: rhr.slice().reverse().map((p) => [md(p.x), round(p.y, 1)]) }));
  }
  if (hrv.length >= 2) {
    const base = mean(hrv.map((p) => p.y)), u = usual(hrv, allOf("hrv"));
    rec.appendChild(chartCard("Heart-rate variability", `Line = your ${Math.round(base)} ms average. Higher is better recovered.${u.text}`,
      lineChart({ series: [{ name: "HRV", points: hrv }], ref: { y: base, label: `${Math.round(base)}` }, band: u.band, fmt: (v) => `${Math.round(v)}` }),
      { cols: ["Date", "ms"], rows: hrv.slice().reverse().map((p) => [md(p.x), round(p.y, 1)]) }));
  }
  if (vo2.length >= 2) rec.appendChild(chartCard("VO₂ max (Apple Watch estimate)", "Rises slowly with aerobic fitness.",
    lineChart({ series: [{ name: "VO₂ max", points: vo2 }], fmt: (v) => fmtNum(v, 1) }),
    { cols: ["Date", "ml/kg/min"], rows: vo2.slice().reverse().map((p) => [md(p.x), p.y]) }));
  else if (rhr.length || hrv.length) rec.appendChild(el("p", { class: "muted small" },
    vo2.length ? `VO₂ max ${fmtNum(vo2[0].y, 1)} on ${md(vo2[0].x)}; the trend starts with the next reading. Add readings in `
      : "No VO₂ max yet. Shortcuts can't read it, so add it from the Health app's Cardio Fitness page in ",
    el("a", { href: "#settings" }, "Settings → Apple Health"), "."));
  const fa = fitnessAgeCard(data);
  if (fa) rec.appendChild(fa);
  const stepDays = days.filter((x) => x.steps);
  if (stepDays.length >= 7) {
    const data3 = rows.map((r) => { const w = stepDays.filter((x) => weekStart(x.date) === r.week); return { label: md(r.week), value: w.length ? mean(w.map((x) => x.steps)) : 0, tip: `Week of ${fmtShort(r.week)}` }; });
    rec.appendChild(chartCard("Daily steps, weekly average", "", columnChart({ data: data3, partialLast: true, fmt: (v, tick) => (tick ? (v ? `${Math.round(v / 1000)}k` : "0") : fmtNum(v)) }),
      { cols: ["Week", "Steps/day"], rows: data3.map((p) => [p.label, p.value ? fmtNum(p.value) : "—"]) }));
  }
  const formOn = new Map(ctx.series.map((x) => [x.date, x.tsb]));
  const scorePts = [];
  for (let day = from; day <= d; day = addDays(day, 1)) { const x = recoveryScore(data.days, data.acts, day, s, formOn.get(day) ?? null); if (x) scorePts.push({ x: day, y: x.score }); }
  if (scorePts.length >= 2) rec.insertBefore(chartCard("Recovery score", "0–100 from HRV, resting HR, sleep and training load. The band is ready to train hard (67+).",
    lineChart({ series: [{ name: "Score", points: scorePts }], band: { lo: 67, hi: 100 }, domain: [0, 100], fmt: (v) => `${Math.round(v)}` }),
    { cols: ["Date", "Score"], rows: scorePts.slice().reverse().map((p) => [md(p.x), p.y]) }), rec.children[1] || null);
  const zone = new Map();
  for (let day = addDays(d, -34); day <= d; day = addDays(day, 1)) { const x = recoveryScore(data.days, data.acts, day, s, formOn.get(day) ?? null); if (x) zone.set(day, { value: x.score, level: x.level }); }
  if (zone.size >= 3) rec.insertBefore(chartCard("Recovery calendar", "The last five weeks. Green 67+, ready to train hard; yellow 34–66, go easy; red 33 or under, recover.",
    zoneCalendar({ days: zone, weeks: 5, end: d, legend: [{ level: "good", label: "67–100" }, { level: "warn", label: "34–66" }, { level: "bad", label: "0–33" }] }),
    { cols: ["Date", "Recovery"], rows: [...zone].reverse().map(([k, v]) => [md(k), v.value]) }), rec.children[2] || null);
  const resp = series("resp"), wtemp = series("wtemp"), hrrH = series("hrr");
  const uResp = usual(resp, allOf("resp"));
  if (resp.length >= 2) rec.appendChild(chartCard("Breathing rate in sleep", `Breaths per minute. A jump of 1.5+ over your usual is often the first sign of getting sick.${uResp.text}`,
    lineChart({ series: [{ name: "Breaths/min", points: resp }], ref: { y: median(resp.map((p) => p.y)), label: "median" }, band: uResp.band, fmt: (v) => fmtNum(v, 1) }),
    { cols: ["Date", "/min"], rows: resp.slice().reverse().map((p) => [md(p.x), round(p.y, 1)]) }));
  if (wtemp.length >= 2) {
    const base = median(wtemp.map((p) => p.y));
    const dev = wtemp.map((p) => ({ x: p.x, y: round((p.y - base) * (p.y > 50 ? 1 : 1.8), 2) }));
    const uT = usual(dev, allOf("wtemp").map((p) => ({ x: p.x, y: (p.y - base) * (p.y > 50 ? 1 : 1.8) })));
    rec.appendChild(chartCard("Wrist temperature", `Difference from your median, °F. A rise of 1 °F or more can mean illness coming on.${uT.text}`,
      lineChart({ series: [{ name: "°F vs usual", points: dev }], ref: { y: 0, label: "median" }, band: uT.band, fmt: (v) => `${v > 0 ? "+" : ""}${fmtNum(v, 1)}` }),
      { cols: ["Date", "°F vs usual"], rows: dev.slice().reverse().map((p) => [md(p.x), p.y]) }));
  }
  if (hrrH.length >= 2) rec.appendChild(chartCard("Cardio recovery (Apple Watch)", "Heart-rate drop in the first minute after a workout ends. Bigger = fitter.",
    lineChart({ series: [{ name: "bpm drop", points: hrrH }], fmt: (v) => `${Math.round(v)}` }),
    { cols: ["Date", "bpm"], rows: hrrH.slice().reverse().map((p) => [md(p.x), round(p.y, 0)]) }));
  const se = sleepEffect(data.acts, data.sets, data.days, s);
  if (se.run || se.lift) rec.appendChild(chartCard("Sleep and performance", "All your history: nights under 6.5 h against 7.5 h or more.",
    el("div", { class: "notes" },
      se.run ? note(se.run.pct < -2 ? "warn" : "info", "Runs", `Easy runs after short nights covered ${fmtNum(Math.abs(se.run.pct), 1)}% ${se.run.pct < 0 ? "less" : "more"} ground per heartbeat than after full nights (${se.run.n[0]} vs ${se.run.n[1]} runs).`) : null,
      se.lift ? note(se.lift.pct < -2 ? "warn" : "info", "Lifts", `Top sets after short nights reached ${Math.round(se.lift.short * 100)}% of your recent best, against ${Math.round(se.lift.full * 100)}% after full nights (${se.lift.n[0]} vs ${se.lift.n[1]} sessions).`) : null)));
  rec.appendChild(effectsCard(data, ctx, await getJournal(), d));
  root.appendChild(rec);
  root.appendChild(sleepSection(data, ctx, from, d));

  // ── Strength ─────────────────────────────────────────────────────
  const str = section("Strength");
  str.id = "strength";
  const ws = workingSets(data.sets).filter((x) => inRange(x.date));
  if (!ws.length) str.appendChild(emptyState("No lifts logged in this period."));
  else {
    const tot = liftTotals(data.sets, from, d);
    str.appendChild(el("div", { class: "tiles four" },
      tile("Sessions", String(tot.sessions), `${round(tot.sessions / nW, 1)} / week`),
      tile("Sets", fmtNum(tot.sets), tot.sessions ? `${Math.round(tot.sets / tot.sessions)} / session` : ""),
      tile("Volume", compact(tot.volume), tot.sessions ? `${compact(tot.volume / tot.sessions)} / session` : "lb"),
      tile("Reps", compact(tot.reps), "total")));
    const wk = weekStart(d);
    const tw = liftTotals(data.sets, wk, d), lw = liftTotals(data.sets, addDays(wk, -7), addDays(wk, -1));
    str.appendChild(el("div", { class: "card table-wrap compact" }, el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ["", "Sessions", "Sets", "Volume (lb)"].map((h) => el("th", {}, h)))),
      el("tbody", {},
        el("tr", {}, el("td", {}, "This week so far"), el("td", { class: "mono" }, String(tw.sessions)), el("td", { class: "mono" }, String(tw.sets)), el("td", { class: "mono" }, fmtNum(tw.volume))),
        el("tr", {}, el("td", {}, "Last week"), el("td", { class: "mono" }, String(lw.sessions)), el("td", { class: "mono" }, String(lw.sets)), el("td", { class: "mono" }, fmtNum(lw.volume)))))));

    // Four weeks against the four before; a volume drop is expected in down weeks and the race block.
    const ph = phaseFor(d)?.key;
    const light = weekFor(d)?.down || weekFor(addDays(d, -7))?.down || ph === "P4" || ph === "P5";
    const ins = liftInsights(data.sets, d).filter((n) => !(n.tag === "Volume" && n.kind === "info" && light));
    if (ins.length) str.appendChild(chartCard("Lift check-in", "Each lift's best estimated 1RM, last 4 weeks vs the 4 before.",
      el("div", { class: "notes" }, ins.map((n) => el(n.key ? "a" : "div", { class: `note note-${n.kind}`, ...(n.key ? { href: `#stats/ex/${encodeURIComponent(n.key)}` } : {}) },
        icon(n.kind === "warn" ? "alert" : n.kind === "up" ? "check" : "info"),
        el("div", {}, el("span", { class: "note-tag" }, n.tag), el("span", {}, n.text)))))));

    const perWeek = rows.map((r) => ({ week: r.week, m: muscleSets(data.sets, r.week, addDays(r.week, 6)) }));
    const FOCUS = focusGroups();
    const focused = (m) => FOCUS.reduce((a, g) => a + m[g], 0);
    const names = FOCUS.map((g) => GROUP_LABEL[g].toLowerCase());
    str.appendChild(chartCard(`${focusLabel()} hard sets per week`, `${names.slice(0, -1).join(", ")}${names.length > 1 ? " and " : ""}${names.at(-1)}; a secondary muscle counts half.`.replace(/^./, (c) => c.toUpperCase()),
      columnChart({ data: perWeek.map((w) => ({ label: md(w.week), value: round(focused(w.m), 1), tip: `Week of ${fmtShort(w.week)}` })), partialLast: true, fmt: (v) => fmtNum(v, v % 1 ? 1 : 0) }),
      { cols: ["Week", ...FOCUS.map((g) => GROUP_LABEL[g])], rows: perWeek.map((w) => [md(w.week), ...FOCUS.map((g) => round(w.m[g], 1))]) }));
    const vols = rows.map((r) => ({ label: md(r.week), value: liftTotals(data.sets, r.week, addDays(r.week, 6)).volume, tip: `Week of ${fmtShort(r.week)}` }));
    str.appendChild(chartCard("Volume per week", "Weight × reps across every working set, in lb.",
      columnChart({ data: vols, partialLast: true, fmt: (v, tick) => (tick ? (v >= 1000 ? `${round(v / 1000, v % 1000 ? 1 : 0)}K` : String(Math.round(v))) : fmtNum(v)) }),
      { cols: ["Week", "Volume (lb)"], rows: vols.map((v) => [v.label, fmtNum(v.value)]) }));
    // Completed weeks, counted from the first week with lifting in the period.
    const firstLift = perWeek.findIndex((w) => focused(w.m) > 0);
    const done = perWeek.slice(Math.max(0, firstLift), -1);
    const full = done.length ? done : perWeek.slice(-1);
    const avg = Object.fromEntries(FOCUS.map((g) => [g, mean(full.map((w) => w.m[g]))]));
    const avgAll = Object.fromEntries(GROUPS.map((g) => [g, round(mean(full.map((w) => w.m[g])) || 0, 1)]));
    str.appendChild(chartCard("Average sets per muscle, per week", `${full.length} completed week${full.length === 1 ? "" : "s"} with lifting. Band = ${s.muscleTargetLo}–${s.muscleTargetHi}, the growth range.`,
      el("div", {}, muscleMap({ sets: avgAll, lo: s.muscleTargetLo, hi: s.muscleTargetHi, unit: "sets a week" }),
        hbars({ rows: FOCUS.map((g) => ({ label: GROUP_LABEL[g], value: round(avg[g], 1) })), band: { lo: s.muscleTargetLo, hi: s.muscleTargetHi }, max: Math.max(24, s.muscleTargetHi + 4), fmt: (v) => fmtNum(v, 1) })),
      { cols: ["Muscle", "Sets / week"], rows: GROUPS.map((g) => [GROUP_LABEL[g], avgAll[g]]) }));
    const q = setQuality(data.sets, d, 28);
    if (q) {
      const tips = [];
      if (q.ratio != null && q.push + q.pull >= 6) tips.push(q.ratio < 0.8 ? note("warn", "Balance", `${q.push} pressing sets to ${q.pull} pulling. Add a row or rear-delt set to each session: a wider back, and shoulders that stay healthy.`)
        : note("up", "Balance", `${q.pull} pulling sets to ${q.push} pressing: pulling keeps pace, good for back width and shoulder health.`));
      if (q.inRange < 0.7) tips.push(note("info", "Reps", `${Math.round(q.inRange * 100)}% of sets landed in 6–20 reps, where most growth comes from.`));
      if (q.rpeShare < 0.5) tips.push(note("info", "Effort", `RPE is logged on ${Math.round(q.rpeShare * 100)}% of sets. Log it on most, so hard sets can be told from easy ones.`));
      else if (q.hardShare != null && q.hardShare < 0.6) tips.push(note("warn", "Effort", `${Math.round(q.hardShare * 100)}% of logged sets were RPE 7 or harder. Growth sets should end 1–3 reps short of failure.`));
      str.appendChild(chartCard("Set quality, last 4 weeks", "",
        el("div", {}, el("div", { class: `tiles ${q.push + q.pull ? "three" : "two"}` },
          q.push + q.pull ? tile("Pull : push", q.ratio != null ? fmtNum(q.ratio, 1) : "—", `${q.pull} : ${q.push} sets`) : null,
          tile("6–20 reps", `${Math.round(q.inRange * 100)}%`, "of sets"),
          tile("Avg RPE", q.avgRpe ? fmtNum(q.avgRpe, 1) : "—", q.rpeShare ? `${Math.round(q.rpeShare * 100)}% logged` : "not logged")),
        tips.length ? el("div", { class: "notes" }, tips) : null)));
    }
    str.appendChild(keyLifts(data, from));
    const spp = strengthPerPound(data, from, d);
    if (spp) str.appendChild(spp);
    const sess = liftSessions(ws).slice(0, 8);
    str.appendChild(chartCard("Recent sessions", "Tap a date for the whole day.", el("div", { class: "table-wrap" }, el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ["Date", "Workout", "Sets", "Volume", "Top e1RM"].map((h) => el("th", {}, h)))),
      el("tbody", {}, sess.map((x) => el("tr", {},
        el("td", {}, el("a", { href: `#log/day/${x.date}` }, md(x.date))),
        el("td", { class: "wrap" }, x.name),
        el("td", { class: "mono" }, String(x.sets.length)),
        el("td", { class: "mono" }, compact(x.volume)),
        el("td", { class: "mono" }, (() => { const top = Math.max(0, ...x.sets.map((y) => e1rm(y.weight, y.reps))); return top ? String(Math.round(top)) : "—"; })()))))))));
  }
  root.appendChild(str);

  // ── Body ─────────────────────────────────────────────────────────
  const body = section("Body");
  body.id = "body";
  const wMap = new Map();
  for (const e of data.bodyWeights || []) if (e.weight && inRange(e.date)) wMap.set(e.date, +e.weight);
  for (const x of days) if (x.weight != null) wMap.set(x.date, x.weight);
  const wPts = [...wMap.entries()].sort().map(([x, y]) => ({ x, y }));
  const wSum = trendSummary(wPts, d);
  if (wSum) body.appendChild(el("div", { class: "tiles three" },
    tile("Latest", fmtNum(wSum.last.y, 1), `lb · ${md(wSum.last.x)}`),
    tile("30 days", wSum.change30 == null ? "—" : `${wSum.change30 > 0 ? "+" : wSum.change30 < 0 ? "−" : ""}${fmtNum(Math.abs(wSum.change30), 1)}`, wSum.change30 == null ? "not enough data" : "lb change"),
    tile("Average", fmtNum(wSum.avg, 1), `lb · ${wSum.n} weigh-ins`)));
  if (wPts.length >= 2) body.appendChild(chartCard("Body weight", "From Apple Health (smart scale) and anything you log in Settings.",
    lineChart({ series: [{ name: "Weight", points: wPts }], fmt: (v) => fmtNum(v, 1) }),
    { cols: ["Date", "lb"], rows: wPts.slice().reverse().map((p) => [md(p.x), round(p.y, 1)]) }));
  const bf = series("bodyfat"), lean = series("lean");
  if (bf.length >= 2) body.appendChild(chartCard("Body fat", "", lineChart({ series: [{ name: "Body fat %", points: bf }], fmt: (v) => `${fmtNum(v, 1)}%` }),
    { cols: ["Date", "%"], rows: bf.slice().reverse().map((p) => [md(p.x), p.y]) }));
  if (lean.length >= 2) body.appendChild(chartCard("Lean body mass", liftOnly() ? "Everything that isn't fat: the number to hold on to while the scale moves." : "The number that should climb while you build.", lineChart({ series: [{ name: "Lean mass", points: lean }], fmt: (v) => fmtNum(v, 1) }),
    { cols: ["Date", "lb"], rows: lean.slice().reverse().map((p) => [md(p.x), p.y]) }));
  const gr = gainRate([...wMap.entries()].map(([x, y]) => ({ x, y })), d);
  if (gr) {
    const lb = `${fmtNum(Math.abs(gr.perMonth), 1)} lb a month (${gr.pct > 0 ? "+" : gr.pct < 0 ? "−" : ""}${fmtNum(Math.abs(gr.pct), 2)}% of body weight)`;
    if (liftOnly()) body.appendChild(note(gr.pct < -4 ? "warn" : "info", "Trend", // lifting only: the tape is the judge, not size
      gr.verdict === "losing" ? (gr.pct < -4 ? `Losing ${lb}: on the fast side. Keep lifting and keep protein up so it comes off as fat, not muscle.`
        : `Losing ${lb}: a steady pace. Keep the lifts moving up so it comes off as fat, not muscle.`)
        : gr.verdict === "holding" ? "Weight steady over 8 weeks. With lifting the tape can move while the scale doesn't: the waist and hips under Measurements tell you more."
          : `Gaining ${lb}. Some of it is muscle from the training; the waist measurement shows whether any is fat.`));
    else body.appendChild(note(gr.verdict === "lean" ? "up" : gr.verdict === "holding" ? "info" : "warn", "Trend",
      gr.verdict === "lean" ? `Gaining ${lb}: inside the lean-gain range of 0.25–0.75% a month. Keep it there.`
        : gr.verdict === "fast" ? `Gaining ${lb}: faster than muscle can be built, so some of it is fat. Ease the surplus a little.`
          : gr.verdict === "holding" ? `Weight steady over 8 weeks. Building size usually takes a slow gain of 0.25–0.75% a month: a little more food on lifting days.`
            : `Losing ${lb}. That works against getting bigger; eat a bit more if size is the goal.`));
  }
  const ms = data.measurements || [];
  if (ms.length) {
    const shown = measuresFor(ms);
    const rowsM = shown.map((m) => ({ m, pts: measureSeries(ms, m.key) })).filter((r) => r.pts.length);
    body.appendChild(chartCard("Measurements", "Inches; change over 90 days. Tap for photos and the full history.",
      el("a", { class: "lift-trends", href: "#body" }, rowsM.map((r) => {
        const c = changeOver(r.pts, 90, d)?.change;
        return el("div", { class: "lt-row" }, el("span", { class: "lt-name" }, r.m.label), sparkline(r.pts.map((p) => p.y), { w: 84, h: 26 }),
          el("span", { class: "lt-val mono" }, fmtNum(r.pts.at(-1).y, 1)),
          el("span", { class: `lt-delta mono ${c > 0 ? "up" : c < 0 ? "down" : ""}` }, c == null ? "—" : signed(c, 2)));
      })),
      { cols: ["Date", ...shown.map((m) => m.label)], rows: ms.slice().reverse().map((x) => [md(x.date), ...shown.map((m) => x[m.key] ?? "—")]) }));
  }
  body.appendChild(el("a", { class: "btn outline full", href: "#body" }, ms.length ? "Measurements and progress photos" : "Start measurements and progress photos"));
  if (!body.querySelector(".chart-card") && !wSum && !ms.length) body.insertBefore(emptyState("Weigh-ins from Apple Health (or Settings → Body weight) chart here."), body.lastChild);
  root.appendChild(body);

  // ── Calendar ─────────────────────────────────────────────────────
  const minutes = new Map();
  for (const a of data.acts) if (inRange(a.date)) minutes.set(a.date, (minutes.get(a.date) || 0) + a.moving / 60);
  // A lift the watch also recorded is already in the activities; only the others add their logged length.
  const ml = matchLifts(data.acts, data.sets);
  for (const x of ml.sessions) {
    if (!inRange(x.date) || ml.byKey.has(x.key) || x.t0 == null) continue;
    minutes.set(x.date, (minutes.get(x.date) || 0) + Math.min(120, (x.t1 - x.t0) / 60000 + 5));
  }
  const weeksShown = Math.min(nW, 26);
  const cal = section("Training calendar", el("div", { class: "card" },
    el("p", { class: "muted small" }, "Minutes of training per day — runs, walks, ergs, lifts."),
    heatCalendar({ days: minutes, weeks: weeksShown, end: d })));
  cal.id = "calendar";
  root.appendChild(cal);

  // ── Records ──────────────────────────────────────────────────────
  const recs = section("Records");
  recs.id = "records";
  const table = exerciseTable(data.sets);
  for (const pr of state.snapshot?.allTimePRs || []) { // older bests kept in the workbook
    const k = canon(pr.exercise), row = table.find((r) => r.key === k);
    if (row && +pr.e1rm > row.bestE1rm + 0.05) { row.bestE1rm = +pr.e1rm; row.bestSet = { weight: +pr.weight || 0, reps: +pr.reps || 0, date: pr.date || "" }; }
    else if (!row && +pr.e1rm > 0) table.push({ key: k, name: pr.exercise, bestE1rm: +pr.e1rm, bestSet: { weight: +pr.weight || 0, reps: +pr.reps || 0, date: pr.date || "" }, heaviest: +pr.weight || 0, sets: 0, volume: 0, last: pr.date || "" });
  }
  table.sort((a, b) => b.bestE1rm - a.bestE1rm);
  const top = table.filter((r) => r.bestE1rm > 0).slice(0, 15);
  if (top.length) recs.appendChild(chartCard("Best lifts, all time", "Ranked by estimated 1RM (Epley, sets of 12 reps or fewer). Tap a lift for its history.",
    el("div", { class: "table-wrap" }, el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ["Lift", "Best set", "e1RM", "Sets", "Last"].map((h) => el("th", {}, h)))),
      el("tbody", {}, top.map((r) => el("tr", {},
        el("td", { class: "wrap" }, el("a", { href: `#stats/ex/${encodeURIComponent(r.key)}` }, r.name)),
        el("td", { class: "mono" }, r.bestSet ? `${fmtNum(r.bestSet.weight)}×${r.bestSet.reps}` : "—"),
        el("td", { class: "mono" }, String(Math.round(r.bestE1rm))),
        el("td", { class: "mono" }, r.sets ? fmtNum(r.sets) : "—"),
        el("td", { class: "mono" }, r.last ? md(r.last) : "—"))))))));
  const prs = ws.filter((x) => x.pr).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  recs.appendChild(prs.length ? chartCard(`PRs in this period · ${prs.length}`, "", el("div", { class: "list" }, prs.map((p) =>
    el("a", { class: "list-row", href: `#stats/ex/${encodeURIComponent(canon(p.exercise))}` },
      el("span", { class: "grow" }, el("strong", {}, p.exercise), el("span", { class: "muted small block" }, `${md(p.date)} · ${p.weight} × ${p.reps}${p.prKind === "reps" ? " · rep PR" : ""}`)), icon("chev")))))
    : el("p", { class: "muted small" }, "No PRs in this period yet."));
  if (!top.length && !prs.length) recs.appendChild(emptyState("Records show up once you've logged a few sessions."));
  root.appendChild(recs);
  root.appendChild(el("p", { class: "muted small center" }, `Sessions in period: ${liftSessions(ws).length} lifts · ${runs.length} runs`));
}

function note(kind, tag, text) {
  return el("div", { class: `note note-${kind}` }, icon(kind === "warn" ? "alert" : kind === "up" ? "check" : "info"),
    el("div", {}, el("span", { class: "note-tag" }, tag), el("span", {}, text)));
}

/** Fitness, fatigue and form; load per week; the running load ratio; form projected to race day. */
function loadSection(data, ctx, rows, from, d) {
  const s = state.settings;
  const sec = section("Training load");
  sec.id = "load";
  const now = ctx.series.at(-1);
  if (!now || !ctx.loads.size) { sec.appendChild(emptyState("Sync Strava and log lifts to see your training load.")); return sec; }
  if (ctx.fromEnergy) sec.appendChild(el("p", { class: "muted small" }, "No Strava on this phone: load is your logged lifts plus Apple Health's active calories above an ordinary day, so walks and runs count."));
  const first = [...ctx.loads.keys()].sort()[0];
  const per = ctx.series.filter((x) => x.date >= from && x.date >= first);
  sec.appendChild(el("div", { class: "tiles three" },
    tile("Fitness", String(Math.round(now.ctl)), "42-day load"),
    tile("Fatigue", String(Math.round(now.atl)), "7-day load"),
    tile("Form", signed(Math.round(now.tsb)), formLabel(now.tsb))));
  const last28 = ctx.series.filter((x) => x.date > addDays(d, -28));
  const recs = last28.map((x) => recoveryScore(data.days, data.acts, x.date, s, x.tsb));
  if (recs.some(Boolean)) {
    const zoneWord = { good: "ready", warn: "go easy", bad: "recover" };
    const recData = last28.map((x, i) => ({ label: md(x.date), value: recs[i]?.score || 0, cls: recs[i] ? `bar-${recs[i].level}` : "", tip: `${md(x.date)} · ${recs[i] ? zoneWord[recs[i].level] : "no data"}` }));
    const strData = last28.map((x, i) => { const t = strainTarget(recs[i]?.level); return { label: md(x.date), value: strainOf(x.load), tip: `${md(x.date)}${t ? ` · target ${t.lo}–${t.hi}` : ""}` }; });
    sec.appendChild(chartCard("Recovery and strain", "Each morning's recovery (0–100) above the day's strain (0–21, like Whoop's: load on a scale that tops out). Build on green mornings, hold on yellow, restore on red.",
      el("div", {}, el("p", { class: "mini-label" }, "Recovery"), columnChart({ data: recData, max: 100, height: 100, fmt: (v) => `${Math.round(v)}` }),
        el("p", { class: "mini-label" }, "Strain"), columnChart({ data: strData, max: 21, height: 100, fmt: (v, tick) => (tick ? String(round(v, 1)) : fmtNum(v, 1)) })),
      { cols: ["Date", "Recovery", "Strain", "Target"], rows: last28.slice().reverse().map((x) => { const r = recs[last28.indexOf(x)], t = strainTarget(r?.level); return [md(x.date), r ? r.score : "—", fmtNum(strainOf(x.load), 1), t ? `${t.lo}–${t.hi}` : "—"]; }) }));
  }
  sec.appendChild(chartCard("Fitness and fatigue", "Daily load from heart rate (TRIMP) across runs, rides, rows, walks and lifts; a lift the watch also recorded counts once. Fitness builds slowly, fatigue comes and goes, and form is the gap.",
    lineChart({ series: [{ name: "Fitness", points: per.map((x) => ({ x: x.date, y: round(x.ctl, 1) })) }, { name: "Fatigue", cls: "line-muted", points: per.map((x) => ({ x: x.date, y: round(x.atl, 1) })) }], yPad: 0, fmt: (v) => `${Math.round(v)}` }),
    { cols: ["Date", "Fitness", "Fatigue", "Form"], rows: per.slice().reverse().filter((_, i) => i % 7 === 0).map((x) => [md(x.date), Math.round(x.ctl), Math.round(x.atl), signed(Math.round(x.tsb))]) }));
  const weeks = rows.map((r) => { let v = 0; for (let i = 0; i < 7; i++) v += ctx.loads.get(addDays(r.week, i)) || 0; return { label: md(r.week), value: Math.round(v), tip: `Week of ${fmtShort(r.week)}` }; });
  sec.appendChild(chartCard("Load per week", "This week so far is the lighter bar.", columnChart({ data: weeks, partialLast: true, fmt: (v) => `${Math.round(v)}` }),
    { cols: ["Week", "Load"], rows: weeks.map((w) => [w.label, w.value]) }));
  const lr = runLoadRatio(data.acts, d, ctx.rest, ctx.max);
  if (lr) sec.appendChild(note(lr.ratio >= 1.3 ? "warn" : "info", "Spike check", `Running load over the last 7 days is ${fmtNum(lr.ratio, 2)}× your 4-week average${lr.ratio >= 1.5 ? ": high, the range where injuries cluster. Keep the next runs easy and short." : lr.ratio >= 1.3 ? ": on the high side. Don't build on it." : lr.ratio < 0.8 ? ": a lighter stretch." : ": steady."}`));
  const race = liftOnly() ? "" : s.raceDate || "2027-05-02";
  if (race > d) {
    const rates = personalRates(data.acts, ctx.rest, ctx.max, d, s, matchLifts(data.acts, data.sets).byAct);
    const proj = projectForm(now, addDays(d, 1), race, (day) => plannedLoad(sessionsFor(day), rates));
    const end = proj.at(-1);
    if (end) {
      const pts = [{ x: d, y: round(now.tsb, 1) }, ...proj.map((x) => ({ x: x.date, y: round(x.tsb, 1) }))];
      sec.appendChild(chartCard(`Form, projected to ${s.raceName || "race day"}`, `If you train the plan as written, at your own load per minute for each kind of session. The band (+5 to +15) is fresh and race-ready.`,
        lineChart({ series: [{ name: "Form", points: pts }], band: { lo: 5, hi: 15, label: "race-ready" }, fmt: (v) => signed(Math.round(v)) }),
        { cols: ["Date", "Form", "Fitness"], rows: proj.filter((_, i) => i % 7 === 0 || i === proj.length - 1).map((x) => [md(x.date), signed(Math.round(x.tsb)), Math.round(x.ctl)]) }));
      sec.appendChild(el("p", { class: "small" }, `Race day: form ${signed(Math.round(end.tsb))} (${formLabel(end.tsb)}), fitness ${Math.round(end.ctl)} against ${Math.round(now.ctl)} today.`));
    }
  }
  return sec;
}

function tile(label, value, sub) {
  return el("div", { class: "tile" }, el("div", { class: "tile-label" }, label), el("div", { class: "tile-value" }, value), sub ? el("div", { class: "tile-sub" }, sub) : null);
}

function prettyName(key, sets) {
  const hit = sets.find((x) => canon(x.exercise) === key);
  return hit ? hit.exercise : key.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** e1RM trend for the lifts in the current plan (plus the most-trained others). */
/** The lifts worth trending: the current plan's, then whatever else was logged most in the period. */
function keyLiftKeys(data, from) {
  const plans = activePlans();
  const plan = plans[state.settings.liftPlan] || Object.values(plans)[0] || {};
  const inPlan = [...new Set(Object.values(plan).flat().map((it) => it.exercise).filter((n) => n && !isWarmup(n)))];
  const counts = new Map();
  for (const x of workingSets(data.sets)) if (x.date >= from) counts.set(canon(x.exercise), (counts.get(canon(x.exercise)) || 0) + 1);
  return { keys: [...new Set([...inPlan.map(canon), ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)])].slice(0, 12), counts };
}

/** Estimated maxes per pound of body weight for the most-logged lifts. */
function strengthPerPound(data, from, d) {
  const { keys, counts } = keyLiftKeys(data, from);
  const pick = keys.filter((k) => (counts.get(k) || 0) >= 6).sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0)).slice(0, 6);
  const r = strengthForWeight(data, pick, from, d);
  if (!r) return bodyWeights(data).length ? null
    : el("p", { class: "muted small" }, "Strength for your weight needs body weight: a smart scale through Apple Health, or Settings → Body weight.");
  const pct = (v, dg = 1) => `${v > 0.05 ? "+" : v < -0.05 ? "−" : ""}${fmtNum(Math.abs(v), dg)}%`;
  const kind = r.change > 1 ? "up" : r.change < -1 ? "warn" : "info";
  const verdict = r.change > 1 ? "strength is outpacing weight" : r.change < -1 ? "weight is outpacing strength: keep the gain slow" : "strength and weight are moving together";
  return chartCard("Strength for your weight", "Estimated 1RM ÷ body weight, each lift's best session per week. It climbs only when strength grows faster than weight. Dumbbell lifts count one dumbbell.",
    el("div", {},
      el("div", { class: "lift-trends" }, r.rows.map((x) => el("a", { class: "lt-row", href: `#stats/ex/${encodeURIComponent(x.key)}` },
        el("span", { class: "lt-name" }, prettyName(x.key, data.sets)),
        sparkline(x.pts.map((p) => p.y), { w: 84, h: 26 }),
        el("span", { class: "lt-val mono" }, `${fmtNum(x.ratio, 2)}×`),
        el("span", { class: `lt-delta mono ${x.change > 0.5 ? "up" : x.change < -0.5 ? "down" : ""}` }, pct(x.change, 0))))),
      note(kind, "Per pound", `Across these lifts, estimated maxes ${pct(r.e1rmChange)} while body weight went ${pct(r.bwChange)}: ${pct(r.change)} per pound, so ${verdict}.`)),
    { cols: ["Lift", "e1RM (lb)", "Body wt (lb)", "Per lb", "Change"], rows: r.rows.map((x) => [prettyName(x.key, data.sets), Math.round(x.e1rm), fmtNum(x.bw, 1), `${fmtNum(x.ratio, 2)}×`, pct(x.change)]) });
}

function keyLifts(data, from) {
  const names = keyLiftKeys(data, from).keys;
  const rows = [];
  for (const key of names) {
    const hist = exerciseHistory(data.sets, key).filter((h) => h.date >= from && h.e1rm > 0);
    if (hist.length < 1) continue;
    const first = hist[0].e1rm, last = hist.at(-1).e1rm;
    rows.push({ name: prettyName(key, data.sets), hist, last, delta: last - first });
  }
  if (!rows.length) return el("p", { class: "muted small" }, "Log a few sessions to see lift trends.");
  return chartCard("Lift trends", "Estimated 1RM per session (Epley); change is first → latest in this period. Tap a lift for its history.",
    el("div", { class: "lift-trends" }, rows.map((r) => el("a", { class: "lt-row", href: `#stats/ex/${encodeURIComponent(canon(r.name))}` },
      el("span", { class: "lt-name" }, r.name),
      sparkline(r.hist.map((h) => h.e1rm), { w: 84, h: 26 }),
      el("span", { class: "lt-val mono" }, `${Math.round(r.last)}`),
      el("span", { class: `lt-delta mono ${r.delta > 0.5 ? "up" : r.delta < -0.5 ? "down" : ""}` }, r.hist.length > 1 ? `${r.delta > 0 ? "+" : r.delta < 0 ? "−" : ""}${Math.abs(Math.round(r.delta))}` : "new")))),
    { cols: ["Lift", "Sessions", "Latest e1RM", "Change"], rows: rows.map((r) => [r.name, r.hist.length, Math.round(r.last), Math.round(r.delta)]) });
}


/** Night-by-night sleep: score, against need, stages and timing. */
function sleepSection(data, ctx, from, d) {
  const s = state.settings;
  const sec = section("Sleep");
  sec.id = "sleep";
  const nights = sleepNights(data.days, (day) => strainOf(ctx.loads.get(day) || 0), s, from, d);
  if (!nights.length) { sec.appendChild(emptyState("Paste Health data that includes Sleep to see sleep scores, stages and timing.")); return sec; }
  const wk = nights.slice(-7), timed = nights.filter((n) => n.bed != null && n.wake != null);
  const spread = timed.length >= 3 ? sd(timed.slice(-14).map((n) => n.bed)) : null;
  sec.appendChild(el("div", { class: "tiles three" },
    tile("Sleep score", String(Math.round(mean(wk.map((n) => n.score)))), "7-night average"),
    tile("Asleep", hm(mean(wk.map((n) => n.slept))), `of ${hm(mean(wk.map((n) => n.need)))} needed`),
    tile("Bedtime", spread != null ? `±${Math.round(spread)}` : "—", spread != null ? "min, 2-week spread" : "needs bed times")));
  sec.appendChild(chartCard("Sleep score", "Hours against need 50%, efficiency 15%, consistency 20%, deep + REM 15%. 85+ is optimal (the band); 70–84 is enough.",
    lineChart({ series: [{ name: "Score", points: nights.map((n) => ({ x: n.date, y: n.score })) }], band: { lo: 85, hi: 100, label: "optimal" }, domain: [0, 100], fmt: (v) => `${Math.round(v)}` }),
    { cols: ["Night", "Score", "Asleep", "Need", "Parts"], rows: nights.slice().reverse().map((n) => [md(n.date), n.score, hm(n.slept), hm(n.need), n.parts.map((p) => `${p.label} ${p.score}`).join(", ")]) }));
  sec.appendChild(chartCard("Sleep against need", "Need = your baseline (Settings → Apple Health) + extra after a hard day + a quarter of the last three nights' shortfall.",
    lineChart({ series: [{ name: "Asleep", points: nights.map((n) => ({ x: n.date, y: round(n.slept / 60, 2) })) }, { name: "Needed", cls: "line-muted", points: nights.map((n) => ({ x: n.date, y: round(n.need / 60, 2) })) }], fmt: (v) => hm(v * 60) }),
    { cols: ["Night", "Asleep", "Needed", "Debt"], rows: nights.slice().reverse().map((n) => [md(n.date), hm(n.slept), hm(n.need), n.debt ? `${n.debt} min` : "—"]) }));
  const staged = nights.filter((n) => n.deep != null).slice(-14);
  if (staged.length >= 2) sec.appendChild(chartCard("Sleep stages", "The last 14 nights, in hours.",
    stackedColumns({ data: staged.map((n) => ({ label: md(n.date), parts: [n.deep, n.rem, n.core, n.awake].map((v) => (v || 0) / 60) })),
      keys: [{ name: "Deep", cls: "st-deep" }, { name: "REM", cls: "st-rem" }, { name: "Core", cls: "st-core" }, { name: "Awake", cls: "st-awake" }], fmt: (v) => hm(v * 60) }),
    { cols: ["Night", "Deep", "REM", "Core", "Awake"], rows: staged.slice().reverse().map((n) => [md(n.date), hm(n.deep), hm(n.rem), hm(n.core), hm(n.awake)]) }));
  const tw = timed.slice(-21);
  if (tw.length >= 2) sec.appendChild(chartCard("Bed and wake times", "Each night from bed to waking, with your usual times. Regular times score higher.",
    sleepWindows({ nights: tw.map((n) => ({ date: n.date, bed: n.bed, wake: n.wake })), clock: clockText }),
    { cols: ["Night", "Bed", "Wake"], rows: tw.slice().reverse().map((n) => [md(n.date), clockText(n.bed), clockText(n.wake)]) }));
  return sec;
}

/** What the journal's tags do to the next morning. */
function effectsCard(data, ctx, journal, d) {
  const s = state.settings;
  if (!Object.keys(journal).length) return note("info", "Journal", "Log your days on Today (alcohol, late caffeine, a late meal, a stressful day…). After a few weeks this shows what each one does to your next morning.");
  const formOn = new Map(ctx.series.map((x) => [x.date, x.tsb]));
  const byDay = new Map(data.days.map((x) => [x.date, x]));
  const sleepBy = new Map(sleepNights(data.days, (day) => strainOf(ctx.loads.get(day) || 0), s, addDays(d, -100), d).map((n) => [n.date, n.score]));
  const memo = new Map();
  const next = (date) => {
    if (memo.has(date)) return memo.get(date);
    const n = addDays(date, 1), h = byDay.get(n), r = recoveryScore(data.days, data.acts, n, s, formOn.get(n) ?? null);
    const v = h || r ? { recovery: r?.score ?? null, hrv: h?.hrv ?? null, rhr: h?.rhr ?? null, sleep: sleepBy.get(n) ?? null } : null;
    memo.set(date, v);
    return v;
  };
  const eff = tagEffects(journal, next, { date: d });
  const pts = (v, unit = "", dg = 0) => { if (v == null) return null; const r = round(v, dg); return `${r > 0 ? "+" : r < 0 ? "−" : ""}${fmtNum(Math.abs(r), dg)}${unit}`; };
  const rows = eff.map((e) => el("div", { class: "eff-row" },
    el("div", { class: "eff-head" }, el("strong", {}, e.label), el("span", { class: "muted small" }, e.ready ? `${e.n} days` : `${e.n} of 3 days logged`)),
    e.recovery != null ? el("div", { class: "eff-bar", role: "img", "aria-label": `Recovery ${pts(e.recovery)} points` },
      el("span", { class: `eff-fill ${e.recovery < 0 ? "neg" : "pos"}`, style: { width: `${Math.min(50, (Math.abs(e.recovery) / 20) * 50)}%` } })) : null,
    e.ready ? el("div", { class: "small" }, [e.recovery != null ? `Recovery ${pts(e.recovery)}` : null, e.hrv != null ? `HRV ${pts(e.hrv, "%")}` : null,
      e.rhr != null ? `resting HR ${pts(e.rhr, " bpm", 1)}` : null, e.sleep != null ? `sleep score ${pts(e.sleep)}` : null].filter(Boolean).join(" · ")) : null));
  return chartCard("What affects your recovery", "Mornings after days you tagged against days you didn't, over the last 90 days. A number shows after 3 tagged days.",
    el("div", { class: "effects" }, rows.length ? rows : el("p", { class: "muted small" }, "Nothing tagged yet: only \"nothing to note\" days so far.")),
    { cols: ["Tag", "Days", "Recovery", "HRV", "Resting HR", "Sleep"], rows: eff.map((e) => [e.label, e.n, pts(e.recovery) ?? "—", pts(e.hrv, "%") ?? "—", pts(e.rhr, " bpm", 1) ?? "—", pts(e.sleep) ?? "—"]) });
}

/** Fitness age from VO₂ max against the HUNT study's averages by age (needs birth year and sex in Settings). */
function fitnessAgeCard(data) {
  const s = state.settings;
  const v = data.days.filter((x) => x.vo2 != null);
  if (!v.length) return null;
  const age = +s.birthYear ? new Date().getFullYear() - +s.birthYear : null;
  if (!age || !s.sex) return note("info", "Fitness age", "Add your birth year and sex in Settings → Apple Health to turn VO₂ max into a fitness age.");
  const pts = v.map((x) => ({ x: x.date, y: fitnessAge(x.vo2, s.sex) })), last = v.at(-1), fa = pts.at(-1).y;
  return chartCard("Fitness age", "The age at which the average healthy adult in Norway's HUNT study has your VO₂ max (the Apple Watch estimate).",
    el("div", {}, el("div", { class: "tiles three" },
      tile("Fitness age", String(fa), `you're ${age}`),
      tile("VO₂ max", fmtNum(last.vo2, 1), md(last.date)),
      tile("Average", fmtNum(vo2Norm(age, s.sex), 1), `at age ${age}`)),
    pts.length >= 2 ? lineChart({ series: [{ name: "Fitness age", points: pts }], minSpan: 6, fmt: (x) => `${Math.round(x)}` }) : null),
    { cols: ["Date", "VO₂ max", "Fitness age"], rows: v.slice().reverse().map((x) => [md(x.date), x.vo2, fitnessAge(x.vo2, s.sex)]) });
}
