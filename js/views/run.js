// run.js — Run hub: the next run's brief, this week's runs, Bloomsday projection, recent runs.
import { el, today, addDays, fmtDay, relDay, weekStart, mi, fmtDur, pace, paceFromSpeed, DOW, emit } from "../util.js";
import { state } from "../store.js";
import { kv } from "../db.js";
import { loadAll, setCheck, streamsFor } from "../data.js";
import { sessionsFor, planStatus, watchRecipe, PLAN, phaseFor } from "../plans/run-plan.js";
import { completion, analyzeRun, isRun, recentBests, projectRace, parseHMS, readiness } from "../analytics.js";
import { pageHead, section, icon, statusChip, gradeChip, emptyState } from "./common.js";
import { outlineNode } from "./coach.js";

const enc = encodeURIComponent;
const isRunSession = (s) => s.kind === "run" || s.kind === "race";

/** Next prescribed run from today forward that isn't done or skipped. */
export function nextRun(data, from = today()) {
  for (let i = 0; i < 14; i++) {
    const d = addDays(from, i);
    for (const se of sessionsFor(d).filter(isRunSession)) {
      const st = completion(se, data.actsByDate.get(d) || [], data.setsByDate.get(d) || [], data.checks);
      if (!st) return { date: d, session: se };
    }
  }
  return null;
}

/** Plan run session for an activity's date (first run/race that day). */
export const plannedFor = (act) => sessionsFor(act.date).find(isRunSession) || null;

/** Brief card for a run session: detail, outline, coach + watch buttons. */
export function briefCard(se, date, data, { compact = false } = {}) {
  const st = completion(se, data.actsByDate.get(date) || [], data.setsByDate.get(date) || [], data.checks);
  const r = readiness(data.days, data.acts, today(), state.settings);
  const recipe = watchRecipe(se);
  const recipeNode = recipe ? el("ol", { class: "recipe", hidden: true }, recipe.map((l) => el("li", {}, l))) : null;
  const swap = date === today() && r.level === "bad" && se.key;
  return el("section", { class: "card brief" },
    el("div", { class: "brief-head" },
      el("div", {},
        el("div", { class: "eyebrow" }, date === today() ? "Today" : date === addDays(today(), 1) ? "Tomorrow" : fmtDay(date)),
        el("h3", { class: "card-title" }, se.title)),
      st ? statusChip(st, st === "done" ? "Done" : "Skipped") : se.key ? el("span", { class: "chip key" }, "Key") : null),
    el("p", { class: "brief-detail" }, se.detail),
    swap ? el("p", { class: "callout warn" }, icon("alert"), `Readiness says recover: swap this for an easy 30–40 min at HR ≤${state.settings.easyCap}.`) : null,
    compact || !se.steps ? null : outlineNode(se.steps),
    el("div", { class: "btn-row" },
      se.steps ? el("a", { class: "btn accent", href: `#run/coach/${enc(se.id)}` }, icon("play"), "Coach me") : null,
      swap ? el("a", { class: "btn outline", href: "#run/coach/free-easy-35" }, "Easy 35 instead") : null,
      recipe ? el("button", { class: "btn outline", "aria-expanded": "false", onclick: (e) => {
        const open = recipeNode.hidden; recipeNode.hidden = !open; e.currentTarget.setAttribute("aria-expanded", String(open));
      } }, icon("watch"), "Watch setup") : null,
      !st ? el("button", { class: "btn ghost", onclick: async () => { await setCheck(se.id, false); refresh(); } }, "Skip") : null),
    recipeNode);
}
const refresh = () => emit("data");

export async function render(root) {
  const data = await loadAll();
  const s = state.settings, d = today();
  const ps = planStatus(d);
  const sub = ps.state === "on" ? `${PLAN.name} · week ${ps.week.n} of 26 · ${ps.daysToRace} days to Bloomsday`
    : ps.state === "before" ? `${PLAN.name} starts in ${ps.daysToStart} days` : "Plan complete";
  root.appendChild(pageHead("Run", sub));

  const coach = await kv.get("coachState");
  if (coach && !coach.finished) {
    root.appendChild(el("a", { class: "card resume-card", href: `#run/coach/${enc(coach.sessionId)}` },
      el("div", {}, el("div", { class: "eyebrow" }, "Coaching"), el("div", { class: "card-title" }, coach.title)),
      el("span", { class: "btn accent" }, "Resume")));
  }

  const nx = nextRun(data);
  if (nx) root.appendChild(briefCard(nx.session, nx.date, data));
  else root.appendChild(emptyState("No runs prescribed in the next two weeks."));

  // This week's runs
  if (ps.state === "on") {
    const mon = weekStart(d);
    const weekRunIds = [];
    for (let i = 0; i < 7; i++) for (const a of (data.actsByDate.get(addDays(mon, i)) || []).filter(isRun)) weekRunIds.push(a.id);
    const wkStreams = await streamsFor(weekRunIds);
    const rows = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(mon, i);
      for (const se of sessionsFor(day).filter(isRunSession)) {
        const acts = (data.actsByDate.get(day) || []).filter(isRun);
        const st = completion(se, data.actsByDate.get(day) || [], data.setsByDate.get(day) || [], data.checks);
        const act = acts[0];
        const grade = act ? analyzeRun(act, wkStreams.get(act.id), se, s).grade : null;
        rows.push(el(act ? "a" : "div", { class: `list-row ${day === d ? "is-today" : ""}`, ...(act ? { href: `#run/a/${act.id}` } : {}) },
          el("span", { class: "dow mono" }, DOW[i]),
          el("span", { class: "grow" }, el("strong", {}, se.title),
            el("span", { class: "muted small block" }, act ? `${mi(act.distance).toFixed(2)} mi · ${fmtDur(act.moving)} · ${act.avgHr ? `${Math.round(act.avgHr)} bpm` : "no HR"}` : st === "skipped" ? "Skipped" : day < d ? "Not logged" : "Planned")),
          act ? gradeChip(grade) : st ? statusChip(st, st === "done" ? "Done" : "Skipped") : null));
      }
    }
    const ph = phaseFor(d);
    root.appendChild(section("This week",
      el("p", { class: "muted small" }, ps.week.focus),
      el("div", { class: "list card" }, rows),
      ph ? el("p", { class: "muted small" }, el("strong", {}, `${ph.name}. `), ph.summary) : null));
  }

  // Bloomsday projection
  root.appendChild(projectionCard(data));

  // Recent runs
  const runs = data.acts.filter(isRun).slice(0, 12);
  const st = await streamsFor(runs.map((a) => a.id));
  root.appendChild(section("Recent runs",
    runs.length ? el("div", { class: "list card" }, runs.map((a) => {
      const v = analyzeRun(a, st.get(a.id), plannedFor(a), s);
      return el("a", { class: "list-row", href: `#run/a/${a.id}` },
        el("span", { class: "grow" }, el("strong", {}, a.name),
          el("span", { class: "muted small block" }, `${relDay(a.date)} · ${mi(a.distance).toFixed(2)} mi · ${fmtDur(a.moving)} · ${pace(paceFromSpeed(a.avgSpeed))}/mi${a.avgHr ? ` · ${Math.round(a.avgHr)} bpm` : ""}`)),
        gradeChip(v.grade), icon("chev"));
    })) : emptyState(data.strava?.refreshToken ? "No runs synced yet." : "Connect Strava to pull in your runs.",
      data.strava?.refreshToken ? null : el("a", { class: "btn accent", href: "#settings" }, "Connect Strava"))));
  if (runs.length) root.appendChild(el("p", { class: "powered" }, "Activity data powered by Strava"));
}

function projectionCard(data) {
  const s = state.settings;
  const bests = recentBests(data.acts, today(), 120);
  const proj = projectRace(bests, s);
  const goal = parseHMS(s.raceGoal);
  const km = s.raceKm || 12;
  const per = (t) => `${pace(t / km)}/km · ${pace(t / (km / 1.609344))}/mi`;
  const card = el("section", { class: "card projection" },
    el("div", { class: "eyebrow" }, s.raceName),
    el("h3", { class: "card-title" }, "Race projection"));
  if (!proj.length) {
    card.appendChild(el("p", { class: "muted" }, "Sync Strava: the projection uses your best 5K and 10K efforts from the last 120 days."));
    if (goal) card.appendChild(el("p", {}, `Goal ${s.raceGoal} · ${per(goal)}`));
    return card;
  }
  const best = proj[0];
  const gap = goal ? best.time - goal : null;
  card.appendChild(el("div", { class: "proj-row" },
    el("div", { class: "tile" }, el("div", { class: "tile-label" }, "Projected now"), el("div", { class: "tile-value" }, fmtDur(best.time)), el("div", { class: "tile-sub" }, per(best.time))),
    goal ? el("div", { class: "tile" }, el("div", { class: "tile-label" }, "Goal"), el("div", { class: "tile-value" }, s.raceGoal), el("div", { class: "tile-sub" }, per(goal))) : null));
  card.appendChild(el("p", { class: "small" },
    `From your ${best.from} of ${fmtDur(best.src.time)} (${relDay(best.src.date)}).`,
    gap != null ? (gap > 0 ? ` ${fmtDur(gap)} to find by May — the winter engine block and the March 5K are where it comes from.` : " You're on goal pace already.") : ""));
  if (proj.length > 1) card.appendChild(el("p", { class: "muted small" }, `From your ${proj[1].from}: ${fmtDur(proj[1].time)}.`));
  card.appendChild(el("p", { class: "muted small" }, `Riegel (exponent 1.06) to ${km} km, plus ${s.hillPenaltySec} s for Doomsday Hill.`));
  return card;
}
