// lab.js — the Lab (2.5): what only your own data can show.
//   PR window     today's odds of a PR, the lift or time trial to go for, and the week ahead
//   Experiments   alternate A and B on the days a test applies, then compare the outcomes
//   Your model    the fitness model fitted to your easy runs, and the best taper for you
//   What if       the plan and changes to it, played forward to race day
//   Crossover     lifting ↔ running, and heart rate set by set
import { el, clear, today, addDays, weekday, fmtShort, fmtDay, fmtDur, fmtNum, round, signed, sheet, confirmSheet, toast, emit, DOW, daysBetween, parseDate } from "../util.js";
import { state, activePlans } from "../store.js";
import { loadAll, streamsFor } from "../data.js";
import { sessionsFor, weekFor, liftOnly } from "../plans/run-plan.js";
import { recentBests, projectRace } from "../analytics.js";
import { trainingContext, personalRates, plannedLoad, projectForm, matchLifts, weeklyMean } from "../insights.js";
import { fitModel, history, whatIfs, bestTaper, STD } from "../model.js";
import * as L from "../lab.js";
import { prConditions, labCtx, kindsOn } from "../labday.js";
import { cachedForecast, usualStarts, runWindow, fairWeather } from "../weather.js";
import { equipFor } from "../equipment.js";
import { canon } from "../library.js";
import { liftTarget } from "./lift.js";
import { lineChart, chartCard } from "../charts.js";
import { pageHead, section, emptyState, icon, cardHead, statusChip, statTile } from "./common.js";

const VERDICT = { clear: ["good", "Clear"], leaning: ["warn", "Leaning"], none: ["unknown", "No difference yet"] };
const deltaText = (sec) => (sec == null ? "" : Math.abs(sec) < 10 ? "about the same" : `${sec < 0 ? "−" : "+"}${fmtDur(Math.abs(sec))}`);
const weeksText = (days) => (days >= 14 ? `${round(days / 7, days % 7 ? 1 : 0)} weeks` : `${days} days`);

// ════════════════════════════ shared with Today ════════════════════════════
/** Today's PR window with its targets: lifts from today's planned session, a time trial on a quality day in fair weather. */
export function prToday(data, ctx, d, { fc = null } = {}) {
  const cond = prConditions(data, ctx, d);
  const day = prTargets(data, d, { fc });
  return { ...cond, ...day };
}

/** The PR targets a day offers (whatever the window says). */
function prTargets(data, d, { fc = null } = {}) {
  const s = state.settings;
  const sess = sessionsFor(d);
  const liftSe = sess.find((x) => x.kind === "lift");
  const t = liftSe ? liftTarget(liftSe.lift) : null;
  const lifts = t ? L.liftPrTargets(data.sets, t.items, { date: d, snapshot: state.snapshot, inc: +s.weightIncrement || 5, equipFor }) : [];
  let run = null;
  const runSe = sess.find((x) => x.kind === "run" && L.TT_TYPES.has(x.type));
  if (runSe) {
    const proj = projectRace(recentBests(data.acts, d, 120), s)[0];
    const tt = L.runPrTarget(data.acts, proj?.time, s, d);
    const wx = tt && fc ? fairWeather(fc.hours, runWindow(runSe, usualStarts(data.acts, d))) : null;
    if (tt && wx?.ok !== false) run = { ...tt, session: runSe, weather: wx };
  }
  return { lifts, run, liftDay: t };
}

function condChips(conds) {
  return el("div", { class: "pr-conds" }, conds.map((c) => el("span", { class: `pr-cond ${c.ok === true ? "ok" : c.ok === false ? "no" : "na"}` },
    icon(c.ok === true ? "check" : c.ok === false ? "x" : "info"),
    `${c.label} ${c.value == null ? "—" : c.key === "form" ? signed(Math.round(c.value)) : Math.round(c.value)}`)));
}

function targetItems(pr) {
  return [
    ...pr.lifts.map((t) => el("li", {}, el("strong", {}, t.exercise), ` ${fmtNum(t.weight)} × ${t.reps}`,
      el("span", { class: "muted" }, t.best ? ` · your best at ${fmtNum(t.weight)} is ${t.best}${t.kind === "both" ? "; it's an estimated-max PR too" : ""}`
        : ` · beats your best estimated max (${Math.round(t.bestE1rm)} lb)`))),
    pr.run ? el("li", {}, el("strong", {}, `${pr.run.label} time trial`), ` in place of ${pr.run.session.title.split(" · ")[0].toLowerCase()}`,
      el("span", { class: "muted" }, ` · fitness says ${fmtDur(pr.run.pred)}, best ${fmtDur(pr.run.best)}${pr.run.weather ? ` · ${pr.run.weather.text}` : ""}`)) : null,
  ].filter(Boolean);
}

/** Today's card when the window is open and there's something to go for. */
export function prCard(pr) {
  if (!pr.open || (!pr.lifts.length && !pr.run)) return null;
  return el("section", { class: "card pr" },
    cardHead("pr", "PR window", statusChip("good", "Open")),
    el("h3", { class: "card-title" }, "A good day to go for it"),
    condChips(pr.conds.filter((c) => c.ok != null)),
    el("ul", { class: "pr-list" }, targetItems(pr)),
    el("p", { class: "muted small" }, "Warm up as usual, then make the last set the attempt. ", el("a", { href: "#lab" }, "The week ahead in the Lab")));
}

/** An active experiment's check-in for today (null when today isn't one of its days). */
export function experimentCard(exp, d) {
  const sp = L.specOf(exp);
  const arm = L.assignment(exp, d, kindsOn);
  if (!arm) return null;
  const weeks = Math.round((daysBetween(exp.start, exp.end) + 1) / 7), week = Math.min(weeks, Math.floor(daysBetween(exp.start, d) / 7) + 1);
  const card = el("section", { class: "card experiment" });
  const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1);
  const answer = async (v) => {
    await L.answerExperiment(exp.id, d, v);
    exp.log = { ...(exp.log || {}) };
    if (v == null) delete exp.log[d]; else exp.log[d] = { did: v };
    draw();
  };
  const draw = () => {
    clear(card);
    const did = exp.log?.[d]?.did;
    card.append(
      cardHead("lab", "Experiment", el("span", { class: "muted small" }, `Week ${week} of ${weeks}`)),
      el("h3", { class: "card-title" }, sp.title),
      el("p", { class: "small" }, el("strong", {}, `Today: ${lower(arm === "a" ? sp.doA : sp.doB)}`)),
      sp.auto ? el("p", { class: "muted small" }, sp.auto === "order" ? "The order is read from your logged sets and the watch." : "Read from the time the run starts.")
        : el("div", { class: "row gap wrap check-in" },
          el("span", { class: "small grow" }, did == null ? sp.ask : `Logged: ${did ? sp.a.toLowerCase() : sp.b.toLowerCase()}.`),
          did == null ? [el("button", { class: "btn small accent", onclick: () => answer(true) }, "Yes"), el("button", { class: "btn small outline", onclick: () => answer(false) }, "No")]
            : el("button", { class: "link-btn", onclick: () => answer(null) }, "Change")));
  };
  draw();
  return card;
}

// ════════════════════════════ the page ════════════════════════════
export async function render(root) {
  const data = await loadAll();
  const s = state.settings, d = today();
  const ctx = trainingContext(data, s, d, 120);
  const fc = await cachedForecast();
  root.appendChild(pageHead("Lab", "What only your own data can show: when to go for a PR, how your fitness responds to training, and what works for you."));
  const lifting = liftOnly();
  root.appendChild(el("div", { class: "chips-row jump" }, [["pr", "PR window"], ["experiments", "Experiments"], ["model", "Your model"], lifting ? null : ["whatif", "What if"], ["crossover", "Lifting ↔ running"]].filter(Boolean).map(([id, label]) =>
    el("button", { class: "chip small", onclick: () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }) }, label))));

  const rates = personalRates(data.acts, ctx.rest, ctx.max, d, s, matchLifts(data.acts, data.sets).byAct);
  root.appendChild(prSection(data, ctx, d, fc, rates));
  const lc = labCtx(data, ctx, d);
  root.appendChild(await experimentsSection(lc, d));
  const race = lifting ? "" : s.raceDate || "2027-05-02";
  const marks = L.runMarks(data.acts, s).map((x) => ({ date: x.date, y: x.ef }));
  const m = fitModel(ctx.loads, marks);
  root.appendChild(modelSection(m, marks, ctx, d, race, rates));
  if (!lifting) root.appendChild(whatIfSection(data, m, ctx, d, race, rates));
  root.appendChild(await crossoverSection(data, ctx, lc, d));
}

// ── PR window ───────────────────────────────────────────────────────
function prSection(data, ctx, d, fc, rates) {
  const pr = prToday(data, ctx, d, { fc });
  const sec = section("PR window");
  sec.id = "pr";
  const known = pr.conds.some((c) => c.ok != null);
  const card = el("section", { class: "card pr" },
    cardHead("pr", "Today", statusChip(pr.open ? "good" : known ? "warn" : "unknown", pr.open ? "Open" : known ? "Closed" : "No data")),
    condChips(pr.conds));
  const items = targetItems(pr);
  if (pr.open) card.appendChild(items.length ? el("ul", { class: "pr-list" }, items) : el("p", { class: "small" }, "Open, but today has no lift or quality run to make the attempt on."));
  else {
    const why = pr.conds.filter((c) => c.ok === false).map((c) => c.key === "recovery" ? `recovery ${Math.round(c.value)} (needs 67)` : c.key === "sleep" ? `sleep ${Math.round(c.value)} (needs 75)` : `form ${signed(Math.round(c.value))} (needs −10 to +25)`);
    card.appendChild(el("p", { class: "small" }, known ? `Closed: ${why.join(", ") || "not enough on file"}. Train as planned; PRs come easier on a day that's lined up.`
      : "Paste Health data: the window reads this morning's recovery and last night's sleep."));
    if (items.length) card.appendChild(el("p", { class: "muted small" }, "In reach once it opens: ", pr.lifts.map((t) => `${t.exercise} ${fmtNum(t.weight)} × ${t.reps}`).join(" · ")));
  }
  card.appendChild(el("p", { class: "muted small" }, "Opens when this morning's recovery is 67+, last night's sleep scored 75+ and form sits between −10 and +25: rested, not detrained."));
  sec.appendChild(card);

  // The week ahead: form carried through the plan, the targets each day holds, and the forecast for quality runs.
  const now = ctx.series.at(-1);
  if (!now) return sec;
  const ahead = projectForm(now, addDays(d, 1), addDays(d, 7), (day) => plannedLoad(sessionsFor(day), rates));
  const rows = ahead.map((p) => {
    const t = prTargets(data, p.date, { fc });
    const formOk = p.tsb >= -10 && p.tsb <= 25;
    return { date: p.date, tsb: p.tsb, t, possible: formOk && (t.lifts.length > 0 || !!t.run) };
  });
  const strip = el("div", { class: "week-strip pr-strip", role: "list" }, rows.map((r) => el("div", { class: `wk-day ${r.possible ? "on" : ""}`, role: "listitem",
    "aria-label": `${fmtDay(r.date)}: ${r.possible ? "possible PR day" : "not lined up"}` },
    el("span", { class: "wk-dow" }, DOW[weekday(r.date)][0]), el("span", { class: "wk-num" }, String(parseDate(r.date).getDate())),
    el("span", { class: "wk-dots", "aria-hidden": "true" }, r.possible ? icon("trophy", "pr-mark") : el("span", { class: "wk-rest" }, "–")))));
  const list = rows.filter((r) => r.possible).map((r) => el("div", { class: "list-row" }, icon(r.t.run ? "run" : "lift", "kind-ico"),
    el("span", { class: "grow" }, el("strong", {}, fmtDay(r.date)),
      el("span", { class: "muted small block" }, [r.t.lifts.length ? `${r.t.liftDay?.day.split(" · ")[0] || "Lift"}: ${r.t.lifts.map((x) => `${x.exercise.replace(/^(?:(?:Dumbbell|Barbell|Seated|Standing|Single-Arm|Incline|Cable)\s+)+/, "")} ${fmtNum(x.weight)}×${x.reps}`).join(", ")}` : null,
        r.t.run ? `${r.t.run.label} time trial (${fmtDur(r.t.run.pred)})` : null, `form ${signed(Math.round(r.tsb))}`].filter(Boolean).join(" · ")))));
  sec.appendChild(el("section", { class: "card" }, cardHead("pr", "The week ahead"), strip,
    list.length ? el("div", { class: "list" }, list) : el("p", { class: "muted small" }, "No day this week lines up yet: either form dips below −10 or there's nothing to attempt."),
    el("p", { class: "muted small" }, "Form is carried forward through the plan; recovery and sleep are only known that morning.")));
  return sec;
}

// ── experiments ─────────────────────────────────────────────────────
async function experimentsSection(lc, d) {
  const sec = section("Experiments");
  sec.id = "experiments";
  const list = await L.getExperiments();
  const active = list.filter((e) => L.isActive(e, d)), past = list.filter((e) => !L.isActive(e, d) && e.start <= d).sort((a, b) => b.end.localeCompare(a.end));
  sec.appendChild(el("p", { class: "muted small" }, "Test one change against your own lifts and runs. The app alternates the days (A, then B), so the comparison is fair; you follow along and log what you did."));
  for (const e of active) sec.appendChild(experimentResultCard(e, lc, d, true));
  if (!active.length) sec.appendChild(emptyState("No experiment running."));
  sec.appendChild(el("button", { class: "btn accent full", onclick: () => startSheet(list, d) }, icon("flask"), "Start an experiment"));
  if (past.length) sec.appendChild(el("h3", { class: "sub-label" }, "Finished"));
  for (const e of past.slice(0, 6)) sec.appendChild(experimentResultCard(e, lc, d, false));
  return sec;
}

function experimentResultCard(e, lc, d, live) {
  const sp = L.specOf(e);
  const r = L.experimentResults(e, lc, d);
  const weeks = Math.round((daysBetween(e.start, e.end) + 1) / 7);
  const week = Math.min(weeks, Math.floor(daysBetween(e.start, d) / 7) + 1);
  const todayArm = live ? L.assignment(e, d, kindsOn) : null;
  const goal = 6;
  const bar = (n) => el("span", { class: "exp-bar" }, el("span", { style: { width: `${Math.min(100, (n / goal) * 100)}%` } }));
  return el("section", { class: "card experiment" },
    cardHead("lab", live ? `Week ${week} of ${weeks}` : `${fmtShort(e.start)} – ${fmtShort(e.end)}`,
      el("button", { class: "link-btn", onclick: async () => {
        if (live) { if (await confirmSheet("End this experiment?", "Its results so far stay in the Lab.", "End it")) { await L.stopExperiment(e.id, d); emit("data"); } }
        else if (await confirmSheet("Delete this experiment?", "Its log and results go too.", "Delete", "danger")) { await L.removeExperiment(e.id); emit("data"); }
      } }, live ? "End" : "Delete")),
    el("h3", { class: "card-title" }, sp.title),
    sp.why ? el("p", { class: "muted small" }, sp.why) : null,
    todayArm ? el("p", { class: "small" }, el("strong", {}, "Today: "), (todayArm === "a" ? sp.doA : sp.doB)) : null,
    el("div", { class: "exp-arms" },
      el("div", {}, el("span", { class: "small" }, `${sp.a} · ${r.n.a} day${r.n.a === 1 ? "" : "s"}`), bar(r.n.a)),
      el("div", {}, el("span", { class: "small" }, `${sp.b} · ${r.n.b} day${r.n.b === 1 ? "" : "s"}`), bar(r.n.b))),
    el("div", { class: "exp-results" }, r.metrics.map((mt) => {
      const c = mt.cmp;
      if (!c.ready) return el("div", { class: "exp-row" }, el("span", { class: "grow" }, mt.label), el("span", { class: "muted small" }, `needs 3 each (${c.n[0]} · ${c.n[1]})`));
      const [lvl, word] = VERDICT[c.verdict];
      const win = mt.better === "a" ? sp.a : mt.better === "b" ? sp.b : null;
      return el("div", { class: "exp-row" },
        el("span", { class: "grow" }, el("span", { class: "block" }, mt.label),
          el("span", { class: "muted small block" }, `${sp.a} ${L.valText(mt, c.a)} · ${sp.b} ${L.valText(mt, c.b)}${win && c.verdict !== "none" ? ` · ${win} by ${L.gapText(mt, c.diff)}` : ""}`)),
        statusChip(lvl, word));
    })),
    el("p", { class: "muted small" }, live ? `${goal} days of each gives a fair read; "Clear" needs a gap twice its noise with 5+ of each.`
      : r.metrics.some((x) => x.cmp.verdict === "clear") ? "Clear on at least one measure." : "No clear difference: whatever you prefer is fine."));
}

function startSheet(list, d) {
  const running = new Set(list.filter((e) => L.isActive(e, d)).map((e) => e.kind));
  const count = (on, weeks) => { let n = 0; for (let i = 0; i < weeks * 7; i++) if (L.fits(on, kindsOn(addDays(d, i)))) n++; return n; };
  const body = el("div", { class: "stack" });
  let sh;
  const start = async (kind, opts = {}) => {
    await L.startExperiment(kind, { date: d, ...opts });
    sh?.close();
    toast("Experiment started");
    emit("data");
  };
  for (const ex of L.EXPERIMENTS) {
    const n = count(ex.on, ex.weeks);
    body.appendChild(el("div", { class: "card exp-pick" },
      el("div", { class: "row gap" }, el("strong", { class: "grow" }, ex.title),
        running.has(ex.kind) ? el("span", { class: "muted small" }, "Running")
          : el("button", { class: "btn small accent", disabled: n < 4, onclick: () => start(ex.kind) }, "Start")),
      el("p", { class: "muted small" }, ex.why),
      el("p", { class: "small" }, `${ex.a} vs ${ex.b} · ${ex.weeks} weeks on ${L.ON_LABEL[ex.on]} · ${n} in your plan`, n < 4 ? " (too few to compare)" : "")));
  }
  // Your own: a yes/no habit against the outcomes you pick.
  const title = el("input", { class: "text-input", placeholder: "e.g. Stretch 10 min after runs", maxlength: "60" });
  const on = el("select", { class: "select" }, Object.entries(L.ON_LABEL).filter(([k]) => k !== "lift+erg").map(([k, v]) => el("option", { value: k }, v.replace(/^./, (c) => c.toUpperCase()))));
  on.value = "any";
  const picks = Object.entries(L.METRICS).map(([k, m]) => el("label", { class: "chip check-chip" }, el("input", { type: "checkbox", value: k, checked: k === "recovery" }), m.label));
  body.appendChild(el("div", { class: "card exp-pick" },
    el("strong", {}, "Your own"),
    el("p", { class: "muted small" }, "Any yes/no change, alternated with not doing it, against the measures you pick."),
    el("label", { class: "field" }, el("span", { class: "field-label" }, "What you'll try"), title),
    el("label", { class: "field" }, el("span", { class: "field-label" }, "On"), on),
    el("span", { class: "field-label" }, "Measured by"),
    el("div", { class: "chips-wrap" }, picks),
    el("button", { class: "btn outline full", onclick: () => {
      const t = title.value.trim();
      if (!t) { toast("Name what you'll try"); return; }
      start("custom", { title: t, on: on.value, metrics: picks.map((p) => p.querySelector("input")).filter((i) => i.checked).map((i) => i.value) });
    } }, "Start it")));
  sh = sheet("Start an experiment", body);
}

// ── the fitness model ───────────────────────────────────────────────
function modelSection(m, marks, ctx, d, race, rates) {
  const sec = section("Your fitness model");
  sec.id = "model";
  if (!m.ok) {
    sec.appendChild(emptyState(m.n < 6 ? `It learns from easy runs with heart rate (${m.n} so far; it needs 6 to start and 15 over 8 weeks to fit your own numbers).`
      : "Your easy-run efficiency hasn't tracked your training load yet. It will once there's a build or a break to learn from."));
    return sec;
  }
  sec.appendChild(el("div", { class: "tiles three" },
    statTile("Fitness", String(m.t1), "days"),
    statTile("Fatigue", String(m.t2), "days"),
    statTile("Explained", `${Math.round(m.r2 * 100)}%`, `${m.n} easy runs`)));
  sec.appendChild(el("p", { class: "small" }, m.fitted
    ? `Fitted to ${m.n} easy runs over ${weeksText(m.span)}. Training shows up in your efficiency over about ${weeksText(m.t1)} (textbook ${weeksText(STD.t1)})${m.t1 < STD.t1 ? ": you gain fast and lose fast, so steady weeks beat big blocks" : m.t1 > STD.t1 ? ": gains build slowly and stick around" : ""}. Fatigue clears in about ${m.t2} days (textbook ${STD.t2})${m.t2 > STD.t2 ? ": leave more room after hard days" : m.t2 < STD.t2 ? ": you bounce back quickly" : ""}.`
    : `Not enough history to fit your own time constants yet (${m.n} easy runs over ${weeksText(m.span)}; it needs 15 over 8 weeks with a clear pattern). Until then it uses the textbook 42 and 7, scaled to your runs.`));
  const from = [m.first, addDays(d, -182)].sort().at(-1);
  const model = history(m, ctx.loads, from, d).filter((_, i, a) => i % 2 === 0 || i === a.length - 1).map((x) => ({ x: x.date, y: round(x.p, 3) }));
  const runs = weeklyMean(marks, (x) => x.date, (x) => x.y, from, d).map((p) => ({ x: p.x, y: round(p.y, 3) }));
  sec.appendChild(chartCard("Efficiency: the model and your runs", "Meters per heartbeat on easy runs (weekly average) against what the model expects from your training load.",
    lineChart({ series: [{ name: "Model", points: model }, { name: "Your runs", cls: "line-muted", points: runs }], fmt: (v) => v.toFixed(2), minSpan: 0.1 }),
    { cols: ["Week", "Your runs", "Model"], rows: runs.slice().reverse().map((p) => [fmtShort(p.x), p.y.toFixed(2), (model.find((q) => q.x >= p.x)?.y ?? "—").toString()]) }));
  if (race > d) {
    const tp = bestTaper(m, ctx.loads, { today: d, race, planLoad: (day) => plannedLoad(sessionsFor(day), rates) });
    if (tp) sec.appendChild(el("div", { class: `note note-info` }, icon("flag"), el("div", {}, el("span", { class: "note-tag" }, "Taper"),
      el("span", {}, tp.days ? `Your best taper is about ${tp.days} days at half your usual load: long enough to shed fatigue (${m.t2}-day memory), short enough to keep fitness (${weeksText(m.t1)}).`
        : "The model sees no gain from tapering yet; trust the plan's taper."))));
  }
  return sec;
}

// ── what if ─────────────────────────────────────────────────────────
function whatIfSection(data, m, ctx, d, race, rates) {
  const s = state.settings;
  const sec = section("What if…");
  sec.id = "whatif";
  if (!m.ok || race <= d) { sec.appendChild(emptyState(race <= d ? "No race ahead to play forward to." : "Needs the fitness model above first.")); return sec; }
  const plan = { sessionsFor, weekFor, plannedLoad: (ss) => plannedLoad(ss, rates), rates };
  const proj = projectRace(recentBests(data.acts, d, 120), s)[0];
  const w = whatIfs(m, ctx.loads, { today: d, race, nowSec: proj?.time ?? null, plan });
  const base = w.rows[0];
  let pick = "tempo";
  const host = el("div", {});
  const card = el("section", { class: "card whatif" });
  const draw = () => {
    clear(card);
    card.appendChild(cardHead("run", `${s.raceName || "Race day"} · ${fmtShort(race)}`));
    if (base.time) card.appendChild(el("p", { class: "small" }, "As planned, the model has you at ", el("strong", {}, fmtDur(base.time)), ` on race day, from ${fmtDur(proj.time)} projected today.`));
    else card.appendChild(el("p", { class: "small" }, "Sync a 5K or 10K effort to turn the model's numbers into finish times."));
    card.appendChild(el("div", { class: "list scen-list", role: "radiogroup", "aria-label": "Scenario" }, w.rows.map((r) => {
      const cls = r.delta == null || Math.abs(r.delta) < 10 ? "muted" : r.delta < 0 ? "t-good" : "t-bad";
      return el("button", { class: `list-row scen ${r.id === pick ? "on" : ""}`, role: "radio", "aria-checked": String(r.id === pick), onclick: () => { pick = r.id; draw(); } },
        el("span", { class: "scen-dot", "aria-hidden": "true" }),
        el("span", { class: "grow" }, el("strong", {}, r.label), el("span", { class: "muted small block" }, r.sub)),
        el("span", { class: "scen-time" }, r.time ? el("span", { class: "num" }, fmtDur(r.time)) : null, r.id === "plan" ? null : el("span", { class: `small ${cls}` }, deltaText(r.delta))));
    })));
    const sel = w.rows.find((r) => r.id === pick);
    const thin = (series) => series.filter((x, i, a) => i % 4 === 0 || i === a.length - 1).map((x) => ({ x: x.date, y: round(x.p, 3) }));
    clear(host).appendChild(lineChart({ series: [{ name: "Plan", cls: "line-muted", points: thin(base.series) }, ...(sel.id === "plan" ? [] : [{ name: sel.label, points: thin(sel.series) }])],
      fmt: (v) => v.toFixed(2), minSpan: 0.05 }));
    card.appendChild(el("p", { class: "mini-label" }, "Efficiency to race day"));
    card.appendChild(host);
  };
  draw();
  sec.appendChild(card);
  sec.appendChild(el("p", { class: "muted small" }, `The model knows how much you train, not what: hills, speed work and terrain don't enter it, and it can move a finish time by 10% at most. Differences under 10 s are inside its error.${m.fitted ? "" : " It's using the textbook time constants until it can fit yours."}`));
  return sec;
}

// ── lifting ↔ running, heart rate by set ────────────────────────────
async function crossoverSection(data, ctx, lc, d) {
  const s = state.settings;
  const sec = section("Lifting ↔ running");
  sec.id = "crossover";
  const cx = L.crossover(data, s, lc.nextRecovery);
  const pctTxt = (c) => `${fmtNum(Math.abs((c.a - c.b) * 100), 1)}% ${c.a < c.b ? "less" : "more"}`;
  const finding = (title, c, ready, wait) => {
    const [lvl, word] = c.ready ? VERDICT[c.verdict] : ["unknown", "Collecting"];
    return el("div", { class: "card finding" },
      el("div", { class: "row gap" }, el("strong", { class: "grow" }, title), statusChip(lvl, word)),
      el("p", { class: "small" }, c.ready ? ready(c) : wait(c)));
  };
  sec.appendChild(finding("Runs the day after lifting", cx.runs.upper,
    (c) => `Easy runs the day after an upper-body lift covered ${pctTxt(c)} ground per heartbeat than runs with no lift the day before (${c.n[0]} vs ${c.n[1]} runs).${c.verdict === "none" ? " So far your lifting isn't costing your running." : ""}`,
    (c) => `Needs 3 easy runs each way: ${c.n[0]} after a lift, ${c.n[1]} without so far.`));
  if (cx.runs.legs.n[0]) sec.appendChild(finding("Runs after a leg day", cx.runs.legs,
    (c) => `Easy runs after a lift with squats, lunges or deadlifts covered ${pctTxt(c)} ground per heartbeat (${c.n[0]} vs ${c.n[1]} runs).`,
    (c) => `${c.n[0]} run${c.n[0] === 1 ? "" : "s"} after a leg day so far; it needs 3.`));
  sec.appendChild(finding("Lifts after a hard run", cx.lifts.afterHard,
    (c) => `Lifts within a day of a hard run (a race, quality, or 50+ minutes) reached ${Math.round(c.a * 100)}% of your recent best, against ${Math.round(c.b * 100)}% otherwise (${c.n[0]} vs ${c.n[1]} sessions).`,
    (c) => `Needs 3 lifts each way: ${c.n[0]} after a hard run, ${c.n[1]} without so far.`));
  sec.appendChild(finding("Two sessions in a day", cx.order.recovery,
    (c) => `Next-morning recovery ${Math.round(c.a)} when the run or erg came first, ${Math.round(c.b)} when the lift did (${c.n[0]} vs ${c.n[1]} days).`,
    (c) => `On days with both, which went first, and the next morning. ${c.n[0]} cardio-first and ${c.n[1]} lift-first days so far; it needs 3 of each.`));

  // Heart rate set by set, from the watch's recording of logged lifts.
  const ml = matchLifts(data.acts, data.sets);
  const liftActs = data.acts.filter((a) => ml.byAct.has(a.id) && a.hasHr).slice(0, 16);
  const streams = await streamsFor(liftActs.map((a) => a.id));
  const results = liftActs.map((a) => L.setHeartRates(ml.byAct.get(a.id).sets, a, streams.get(a.id))).filter(Boolean);
  const ex = L.exerciseHeart(results), max = s.maxHR || 185, rest = ctx.rest;
  const hr = el("section", { class: "card" }, cardHead("heart", "Heart rate by set"));
  if (ex.length) {
    hr.appendChild(el("p", { class: "muted small" }, `Peak heart rate per set, averaged by exercise, from ${results.length} session${results.length === 1 ? "" : "s"} the watch recorded. The hardest on your heart leads.`));
    hr.appendChild(el("div", { class: "hr-rows" }, ex.slice(0, 8).map((e) => el("div", { class: "hr-row" },
      el("div", { class: "row gap" }, el("span", { class: "grow hr-name" }, e.name), el("span", { class: "num" }, `${Math.round(e.peak)}`), el("span", { class: "muted small" }, "bpm")),
      el("div", { class: "hr-bar" }, el("span", { style: { width: `${Math.max(4, Math.min(100, ((e.peak - rest) / (max - rest)) * 100))}%` } })),
      el("span", { class: "muted small" }, `${e.n} sets${e.rise != null ? ` · climbs ${Math.round(e.rise)} bpm from the start of the set` : ""}`)))));
  } else hr.appendChild(el("p", { class: "muted small" }, "Record lifts on the watch too, and log them here. Once Strava has the workout's heart rate, each set's peak shows on the day's log and the hardest exercises line up here."));
  const gaps = L.setToSet(data.sets, d);
  if (gaps.length) {
    const restOf = new Map();
    for (const plan of Object.values(activePlans())) for (const items of Object.values(plan || {})) for (const it of items || []) if (it?.exercise && +it.restSec) restOf.set(canon(it.exercise), +it.restSec);
    hr.appendChild(el("h4", { class: "sub-label" }, "Set to set, last 6 weeks"));
    hr.appendChild(el("div", { class: "list" }, gaps.slice(0, 8).map((g) => el("div", { class: "list-row compact" },
      el("span", { class: "grow" }, g.name),
      el("span", { class: "num" }, fmtDur(g.sec)),
      el("span", { class: "muted small set-timer" }, restOf.get(g.key) ? `timer ${fmtDur(restOf.get(g.key))}` : "")))));
    hr.appendChild(el("p", { class: "muted small" }, "From finishing one set to finishing the next: the set itself plus your real rest. Well past the timer means you rest longer than planned."));
  }
  sec.appendChild(hr);
  return sec;
}

