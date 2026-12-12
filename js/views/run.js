// run.js — Run hub: the next run's brief, this week's runs, Bloomsday projection, recent runs.
import { el, clear, today, addDays, fmtDay, fmtShort, relDay, weekStart, weekday, mi, fmtDur, pace, paceFromSpeed, DOW, emit } from "../util.js";
import { state } from "../store.js";
import { kv } from "../db.js";
import { loadAll, setCheck, streamsFor } from "../data.js";
import { sessionsFor, planStatus, watchRecipe, PLAN, phaseFor, liftOnly } from "../plans/run-plan.js";
import { completion, analyzeRun, isRun, recentBests, projectRace, parseHMS, readiness } from "../analytics.js";
import { cardHead, pageHead, section, icon, statusChip, gradeChip, emptyState } from "./common.js";
import { outlineNode } from "./coach.js";
import { lineChart, chartCard } from "../charts.js";
import { projectionTrend, raceSplits } from "../insights.js";
import { moveTargets, moveSession } from "../plans/adapt.js";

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
  // Recovery day on a key run: offer to move it to a free day later this week instead of losing it.
  const t = swap && !st ? moveTargets(data, addDays(today(), 1), se) : null;
  const to = t ? t.best[0] || t.ok[0] : null;
  return el("section", { class: "card brief c-run" },
    cardHead("run", `${se.kind === "race" ? "Race" : "Run"} · ${date === today() ? "Today" : date === addDays(today(), 1) ? "Tomorrow" : fmtDay(date)}`,
      st ? statusChip(st, st === "done" ? "Done" : "Skipped") : se.key ? el("span", { class: "chip key" }, "Key") : null, se.kind === "race" ? "flag" : null),
    el("h3", { class: "card-title" }, se.title),
    el("p", { class: "brief-detail" }, se.detail),
    se.movedFrom ? el("p", { class: "muted small" }, `Moved from ${fmtDay(se.movedFrom)}.`) : null,
    swap ? el("p", { class: "callout warn" }, icon("alert"), `Readiness says recover: swap this for an easy 30–40 min at HR ≤${state.settings.easyCap}.`) : null,
    compact || !se.steps ? null : outlineNode(se.steps),
    el("div", { class: "btn-row" },
      se.steps ? el("a", { class: "btn accent", href: `#run/coach/${enc(se.id)}` }, icon("play"), "Coach me") : null,
      swap ? el("a", { class: "btn outline", href: "#run/coach/free-easy-35" }, "Easy 35 instead") : null,
      to ? el("button", { class: "btn outline", onclick: async () => { await moveSession(se.id, to); refresh(); } }, `Move to ${DOW[weekday(to)]}`) : null,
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
  const lifting = liftOnly();
  const sub = lifting ? "Your runs and walks. No run plan on this phone; they count toward load and recovery."
    : ps.state === "on" ? `${PLAN.name} · week ${ps.week.n} of 26 · ${ps.daysToRace} days to Bloomsday`
    : ps.state === "before" ? `${PLAN.name} starts in ${ps.daysToStart} days` : "Plan complete";
  root.appendChild(pageHead("Run", sub));

  const coach = await kv.get("coachState");
  if (coach && !coach.finished) {
    root.appendChild(el("a", { class: "card resume-card", href: `#run/coach/${enc(coach.sessionId)}` },
      el("div", {}, el("div", { class: "eyebrow" }, "Coaching"), el("div", { class: "card-title" }, coach.title)),
      el("span", { class: "btn accent" }, "Resume")));
  }

  const nx = lifting ? null : nextRun(data);
  if (nx) root.appendChild(briefCard(nx.session, nx.date, data));
  else if (!lifting) root.appendChild(emptyState("No runs prescribed in the next two weeks."));

  // This week's runs
  if (ps.state === "on" && !lifting) {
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
  if (!lifting) root.appendChild(projectionCard(data));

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
    })) : emptyState(data.strava?.refreshToken ? "No runs synced yet." : lifting ? "Runs and walks show here if you connect Strava (optional: Settings → Strava)." : "Connect Strava to pull in your runs.",
      data.strava?.refreshToken || lifting ? null : el("a", { class: "btn accent", href: "#settings" }, "Connect Strava"))));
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
    cardHead("pr", s.raceName || "Race", el("a", { class: "link-btn", href: "#lab" }, "What if…"), "flag"),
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
  const trend = projectionTrend(data.acts, s, 16);
  if (trend.length >= 2) card.appendChild(chartCard("Projection by week", "Lower is faster. The line is your goal.",
    lineChart({ series: [{ name: "Projected", points: trend }], ref: goal ? { y: goal, label: "goal" } : null, fmt: (v) => fmtDur(v) }),
    { cols: ["Week", "Projected"], rows: trend.slice().reverse().map((p) => [fmtShort(p.x), fmtDur(p.y)]) }));
  card.appendChild(splitsBlock(goal, best.time));
  return card;
}

/** Race-day mile splits for the goal or the current projection, paced by effort. */
function splitsBlock(goal, projected) {
  const s = state.settings;
  const opts = [goal ? ["Goal", goal] : null, ["Projection", projected]].filter(Boolean);
  let pick = 0;
  const host = el("div", {});
  const wrap = el("details", { class: "howto splits" }, el("summary", {}, "Race-day splits"), host);
  const paint = () => {
    clear(host);
    const [label, t] = opts[pick];
    const plan = raceSplits(t, s);
    host.appendChild(el("div", { class: "chips-row seg", role: "tablist", "aria-label": "Pace for" }, opts.map(([l, v], i) =>
      el("button", { class: `chip ${i === pick ? "on" : ""}`, role: "tab", "aria-selected": String(i === pick), onclick: () => { pick = i; paint(); } }, `${l} ${fmtDur(v)}`))));
    host.appendChild(el("div", { class: "table-wrap" }, el("table", { class: "data-table splits-table" },
      el("thead", {}, el("tr", {}, ["Mile", "Split", "Pace", "Clock"].map((h) => el("th", {}, h)))),
      el("tbody", {}, plan.rows.flatMap((r) => [el("tr", { class: r.note ? "has-note" : "" },
        el("td", { class: "mono" }, r.label), el("td", { class: "mono" }, fmtDur(r.split)), el("td", { class: "mono" }, `${pace(r.pacePerMi)}/mi`),
        el("td", { class: "mono" }, fmtDur(r.cum))),
        r.note ? el("tr", { class: "split-note" }, el("td", { colspan: "4", class: "wrap small" }, r.note)) : null].filter(Boolean))))));
    host.appendChild(el("p", { class: "muted small" }, `${label} ${fmtDur(t)} averages ${pace(plan.avgPerMi)}/mi. The first 2 km run 5 s/km over (crowded start)${plan.bloomsday ? `, Doomsday Hill (about miles 4.3–5.0, cresting at the Vulture with 2.46 to go) takes the ${s.hillPenaltySec} s hill allowance,` : ""} and the rest of the course gets it back evenly. Run the hills by effort; these splits are where that effort should land.`));
  };
  paint();
  return wrap;
}
