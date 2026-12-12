// lift.js — Lift hub: resume, up next (from the run plan's lift days), day picker,
// weekly sets per muscle, recent sessions.
import { el, today, addDays, fmtDay, weekStart, fmtNum, relDay, sheet } from "../util.js";
import { state, activePlans } from "../store.js";
import { loadAll } from "../data.js";
import { sessionsFor } from "../plans/run-plan.js";
import { muscleSets, plannedMuscleSets, liftSessions, workingSets } from "../analytics.js";
import { focusGroups, GROUP_LABEL, isWarmup } from "../library.js";
import { PLAN_META } from "../plans/lift-plans.js";
import { hbars } from "../charts.js";
import { muscleMap } from "../musclemap.js";
import { pageHead, section, icon, emptyState } from "./common.js";
import { startSession } from "./session.js";

/** Resolve the plan's "Lift A/B/C/D…" to the configured plan + day (a day picked in Settings, else the plan's own order). */
export function liftTarget(letter) {
  const plans = activePlans();
  const s = state.settings;
  let plan = plans[s.liftPlan] ? s.liftPlan : Object.keys(plans)[0];
  if (!plan) return null;
  const want = s[`liftDay${letter}`];
  const days = Object.keys(plans[plan] || {});
  const day = days.includes(want) ? want : days[Math.max(0, String(letter || "A").charCodeAt(0) - 65)] || days[0];
  return day ? { plan, day, items: plans[plan][day] } : null;
}

/** Next prescribed lift that hasn't been done, from today forward. */
export function nextPlannedLift(data) {
  for (let i = 0; i < 14; i++) {
    const d = addDays(today(), i);
    const lift = sessionsFor(d).find((x) => x.kind === "lift");
    if (!lift) continue;
    const doneThatDay = workingSets(data.setsByDate.get(d) || []).length > 0;
    if (doneThatDay || data.checks[lift.id] != null) continue;
    return { date: d, session: lift, target: liftTarget(lift.lift) };
  }
  return null;
}

export async function render(root) {
  const data = await loadAll();
  const s = state.settings;
  root.appendChild(pageHead("Lift", PLAN_META[s.liftPlan]?.blurb || "Your plan's sessions, any day's workout, and this week's sets per muscle."));

  if (state.activeSession) {
    const a = state.activeSession;
    const done = a.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done && !e.warm).length, 0);
    root.appendChild(el("a", { class: "card resume-card", href: "#lift/session" },
      el("div", {}, el("div", { class: "eyebrow" }, "In progress"), el("div", { class: "card-title" }, a.dayName), el("div", { class: "muted small" }, `${done} set${done === 1 ? "" : "s"} logged`)),
      el("span", { class: "btn accent" }, "Resume")));
  }

  const next = nextPlannedLift(data);
  if (next?.target) {
    const { target, session } = next;
    const items = target.items.filter((it) => !isWarmup(it.exercise));
    root.appendChild(el("section", { class: "card up-next" },
      el("div", { class: "eyebrow" }, next.date === today() ? "Today" : `Up next · ${fmtDay(next.date)}`),
      el("div", { class: "card-title" }, target.day.startsWith(session.title.split(" · ")[0]) ? target.day : `${session.title.split(" · ")[0]} · ${target.day}`),
      el("p", { class: "muted small" }, `~${session.mins} min${session.down ? " · down week" : session.sets === 2 ? " · 2-set week" : ""}`),
      el("ol", { class: "ex-preview" }, items.map((it) => el("li", {}, el("span", {}, it.exercise), el("span", { class: "muted mono" }, `${Math.min(parseInt(it.targetSets, 10) || session.sets, session.sets)}×${it.targetReps}`)))),
      el("button", { class: "btn accent full", onclick: () => startSession(target.plan, target.day, { setsOverride: session.sets, planSessionId: session.id }) }, "Start")));
  }

  // Any day from the configured plan
  const plans = activePlans();
  const planName = plans[s.liftPlan] ? s.liftPlan : Object.keys(plans)[0];
  if (planName) {
    const days = Object.entries(plans[planName]);
    root.appendChild(section("Start any day",
      el("p", { class: "muted small" }, planName),
      el("div", { class: "day-list" }, days.map(([day, items]) =>
        el("button", { class: "row-btn", onclick: () => startSession(planName, day) },
          el("span", {}, el("strong", {}, day), el("span", { class: "muted small block" }, `${items.filter((i) => !isWarmup(i.exercise)).length} exercises`)),
          icon("chev")))),
      Object.keys(plans).length > 1 ? el("button", { class: "link-btn", onclick: () => pickOtherPlan(plans) }, "Other plans…") : null));
  } else {
    root.appendChild(emptyState("No plans yet.", el("a", { class: "btn accent", href: "#lift/plans" }, "Create a plan")));
  }

  // Weekly sets per muscle, with what the next session will add
  const from = weekStart(today());
  const wk = muscleSets(data.sets, from, today());
  const add = next?.target && weekStart(next.date) === from ? plannedMuscleSets(next.target.items, next.session.sets) : {};
  root.appendChild(section("Sets this week",
    el("p", { class: "muted small" }, `Hard sets per muscle (Mon–Sun). Target band ${s.muscleTargetLo}–${s.muscleTargetHi}.${Object.keys(add).length ? " Lighter bar = next session." : ""}`),
    el("div", { class: "card" }, muscleMap({ sets: wk, lo: s.muscleTargetLo, hi: s.muscleTargetHi }), hbars({
      rows: focusGroups().map((g) => ({ label: GROUP_LABEL[g], value: Math.round(wk[g] * 10) / 10, planned: Math.round((add[g] || 0) * 10) / 10 })),
      band: { lo: s.muscleTargetLo, hi: s.muscleTargetHi }, max: Math.max(s.muscleTargetHi + 4, 24),
      fmt: (v) => fmtNum(v, v % 1 ? 1 : 0) }))));

  // Recent sessions
  const recent = liftSessions(data.sets).slice(0, 4);
  root.appendChild(section("Recent",
    recent.length ? el("div", { class: "list" }, recent.map((r) =>
      el("a", { class: "list-row", href: `#log/day/${r.date}` },
        el("span", {}, el("strong", {}, r.name), el("span", { class: "muted small block" }, `${relDay(r.date)} · ${r.sets.length} sets · ${fmtNum(r.volume)} lb`)),
        icon("chev")))) : el("p", { class: "muted" }, "Nothing logged yet.")));

  root.appendChild(el("div", { class: "tool-row" },
    el("a", { class: "btn outline", href: "#lift/quick" }, "Quick log"),
    el("a", { class: "btn outline", href: "#lift/plans" }, "Edit plans")));
}

function pickOtherPlan(plans) {
  const body = el("div", { class: "list" });
  for (const [name, days] of Object.entries(plans)) {
    body.appendChild(el("div", { class: "plan-group" }, el("h4", {}, name),
      ...Object.keys(days).map((day) => el("button", { class: "row-btn", onclick: () => { sh.close(); startSession(name, day); } }, el("span", {}, day), icon("chev")))));
  }
  const sh = sheet("Choose a workout", body);
}
