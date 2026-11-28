// plans.js — plan editor. Plans live in kv "planEdits"; a plan set to null is a
// deletion the workbook picks up on the next archive.
import { el, toast, debounce, shareOrDownload, today, confirmSheet, sheet, emit } from "../util.js";
import { state, activePlans, savePlans, saveSettings } from "../store.js";
import { kv } from "../db.js";
import { libraryList } from "../library.js";
import { BUILT_IN_PLANS } from "../plans/lift-plans.js";
import { pageHead, autocomplete, icon, backLink } from "./common.js";

let current = null;
const markDirty = async () => { await kv.set("plansDirty", true); };
const save = debounce(async () => { await savePlans(); await markDirty(); emit("data"); }, 500);

export async function render(root) {
  const plans = activePlans();
  const names = Object.keys(plans);
  if (!current || !plans[current]) current = names.includes(state.settings.liftPlan) ? state.settings.liftPlan : names[0] || null;
  root.appendChild(backLink("Lift", "#lift"));
  root.appendChild(pageHead("Plans", "Edit, reorder, add days. Changes save as you type."));

  const pick = el("select", { class: "select", onchange: (e) => { current = e.target.value; repaint(root); } },
    names.map((n) => el("option", { value: n, selected: n === current }, n)));
  root.appendChild(el("div", { class: "row gap" }, pick,
    el("button", { class: "btn outline", onclick: () => newPlan(root) }, icon("plus"), "New")));
  if (!current) { root.appendChild(el("p", { class: "muted" }, "No plans yet. Tap New.")); return; }

  const plan = state.planEdits[current];
  const nameIn = el("input", { class: "title-input", value: current, "aria-label": "Plan name",
    onchange: async () => {
      const nn = nameIn.value.trim();
      if (!nn || nn === current) return;
      if (state.planEdits[nn]) { toast("A plan with that name exists"); nameIn.value = current; return; }
      state.planEdits[nn] = plan; state.planEdits[current] = null;
      if (state.settings.liftPlan === current) await saveSettings({ liftPlan: nn });
      current = nn; await savePlans(); await markDirty(); repaint(root);
    } });
  root.appendChild(nameIn);

  for (const [dayName, items] of Object.entries(plan)) root.appendChild(dayCard(root, plan, dayName, items));
  root.appendChild(el("button", { class: "btn dashed full", onclick: () => addDay(root, plan) }, icon("plus"), "Add day"));

  root.appendChild(el("div", { class: "stack" },
    el("button", { class: "btn outline full", onclick: exportPlans }, "Export plans → workbook"),
    BUILT_IN_PLANS[current] ? el("button", { class: "btn ghost full", onclick: async () => {
      if (!(await confirmSheet("Reset plan?", `Put "${current}" back to the built-in version. Your edits to it are lost.`, "Reset"))) return;
      state.planEdits[current] = structuredClone(BUILT_IN_PLANS[current]); await savePlans(); await markDirty(); repaint(root);
    } }, "Reset to built-in") : null,
    el("button", { class: "btn ghost danger full", onclick: async () => {
      if (!(await confirmSheet("Delete plan?", `Delete "${current}"? Logged workouts are kept.`, "Delete", "danger"))) return;
      state.planEdits[current] = null; current = null; await savePlans(); await markDirty(); repaint(root);
    } }, "Delete this plan")));
}

function repaint(root) { root.innerHTML = ""; render(root); }

function dayCard(root, plan, dayName, items) {
  const nameIn = el("input", { class: "day-name", value: dayName, "aria-label": "Day name",
    onchange: () => {
      const nn = nameIn.value.trim();
      if (!nn || nn === dayName || plan[nn]) { nameIn.value = dayName; return; }
      const rebuilt = {};
      for (const [k, v] of Object.entries(plan)) rebuilt[k === dayName ? nn : k] = v;
      state.planEdits[current] = rebuilt;
      // Lift A / B / extra point at days by name: follow the rename.
      if (state.settings.liftPlan === current) {
        const patch = {};
        for (const k of ["liftDayA", "liftDayB", "liftDayC"]) if (state.settings[k] === dayName) patch[k] = nn;
        if (Object.keys(patch).length) saveSettings(patch);
      }
      save(); repaint(root);
    } });
  const card = el("section", { class: "card plan-day" },
    el("div", { class: "plan-day-head" }, nameIn,
      el("button", { class: "icon-btn", "aria-label": "Delete day", onclick: async () => {
        if (items.length && !(await confirmSheet("Delete day?", `Delete "${dayName}" and its ${items.length} exercises?`, "Delete", "danger"))) return;
        delete plan[dayName]; save(); repaint(root);
      } }, icon("x"))));
  items.forEach((it, i) => card.appendChild(exRow(root, items, it, i)));
  card.appendChild(el("button", { class: "btn dashed full small", onclick: () => {
    items.push({ order: items.length + 1, exercise: "", targetSets: "3", targetReps: "10-12", targetWeight: "", restSec: 60, notes: "" });
    save(); repaint(root);
  } }, icon("plus"), "Add exercise"));
  return card;
}

function exRow(root, items, it, i) {
  const upd = (k) => (e) => { it[k] = e.target.value; if (k === "restSec") it[k] = +e.target.value; save(); };
  const name = el("input", { class: "text-input", value: it.exercise || "", placeholder: "Exercise", onchange: upd("exercise") });
  const row = el("div", { class: "plan-ex" },
    el("div", { class: "plan-ex-top" },
      el("div", { class: "grow" }, name),
      el("button", { class: "icon-btn", "aria-label": "Move up", onclick: () => { if (i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; renumber(items); save(); repaint(root); } } }, "↑"),
      el("button", { class: "icon-btn", "aria-label": "Move down", onclick: () => { if (i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; renumber(items); save(); repaint(root); } } }, "↓"),
      el("button", { class: "icon-btn danger", "aria-label": "Delete exercise", onclick: () => { items.splice(i, 1); renumber(items); save(); repaint(root); } }, icon("x"))),
    el("div", { class: "plan-fields" },
      field("Sets", el("input", { class: "text-input mono", inputmode: "numeric", value: it.targetSets ?? "", onchange: upd("targetSets") })),
      field("Reps", el("input", { class: "text-input mono", value: it.targetReps ?? "", onchange: upd("targetReps") })),
      field("Weight", el("input", { class: "text-input mono", value: it.targetWeight ?? "", onchange: upd("targetWeight") })),
      field("Rest", el("select", { class: "select mono", onchange: upd("restSec") },
        [0, 30, 45, 60, 75, 90, 120, 150, 180, 240].map((v) => el("option", { value: v, selected: +it.restSec === v }, v ? `${v}s` : "none"))))),
    el("input", { class: "text-input small", value: it.notes || "", placeholder: "Notes (start with A1 · to superset)", onchange: upd("notes") }));
  queueMicrotask(() => autocomplete(name, () => libraryList()));
  return row;
}
const field = (label, input) => el("label", { class: "pf" }, el("span", { class: "field-label" }, label), input);
const renumber = (items) => items.forEach((x, i) => { x.order = i + (items[0] && /warm/i.test(items[0].exercise) ? 0 : 1); });

function addDay(root, plan) {
  const input = el("input", { class: "text-input", placeholder: "e.g. Upper D · Arms" });
  sheet("New day", input, { actions: [{ label: "Cancel", kind: "ghost" }, { label: "Add", kind: "accent", onClick: () => {
    const n = input.value.trim(); if (!n || plan[n]) { toast("Pick a new day name"); return true; }
    plan[n] = []; save(); repaint(root);
  } }] });
  setTimeout(() => input.focus(), 50);
}

function newPlan(root) {
  const input = el("input", { class: "text-input", placeholder: "Plan name" });
  sheet("New plan", input, { actions: [{ label: "Cancel", kind: "ghost" }, { label: "Create", kind: "accent", onClick: async () => {
    const n = input.value.trim(); if (!n || state.planEdits?.[n]) { toast("Pick a new plan name"); return true; }
    state.planEdits = state.planEdits || {};
    state.planEdits[n] = { "Day 1": [] }; current = n; await savePlans(); await markDirty(); repaint(root);
  } }] });
  setTimeout(() => input.focus(), 50);
}

export async function exportPlans() {
  const payload = { version: "1.0", exported: new Date().toISOString(), plans: state.planEdits || {} };
  const r = await shareOrDownload(JSON.stringify(payload, null, 2), `pwa_plans_${today()}.json`);
  if (r !== "cancelled") { await kv.set("plansDirty", false); toast("Save it to OneDrive → pwa_inbox, then run Sync"); }
}

/** Import a pwa_plans_*.json (add/replace plans; null deletes). */
export async function importPlansText(text) {
  const payload = JSON.parse(text);
  if (!payload?.plans || typeof payload.plans !== "object") throw new Error("Missing 'plans'");
  state.planEdits = state.planEdits || {};
  let added = 0, updated = 0, deleted = 0;
  for (const [name, days] of Object.entries(payload.plans)) {
    const existed = state.planEdits[name] != null;
    if (days === null) { if (existed) { state.planEdits[name] = null; deleted++; } continue; }
    if (typeof days !== "object" || Array.isArray(days)) continue;
    const clean = {};
    for (const [d, exes] of Object.entries(days)) if (Array.isArray(exes)) clean[d] = exes;
    if (!Object.keys(clean).length) continue;
    state.planEdits[name] = clean; existed ? updated++ : added++;
  }
  await savePlans(); emit("data");
  return { added, updated, deleted };
}
