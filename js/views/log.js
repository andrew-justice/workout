// log.js — one feed of everything (Strava activities + logged lifts), and a per-day detail view.
import { el, today, addDays, fmtLong, fmtDay, mi, fmtDur, pace, paceFromSpeed, fmtNum, sheet, confirmSheet, toast, emit, groupBy, relDay } from "../util.js";
import { state } from "../store.js";
import { sets as setsDB } from "../db.js";
import { loadAll, setCheck, streamsFor } from "../data.js";
import { categorize, analyzeRun, isRun, workingSets, completion, e1rm } from "../analytics.js";
import { sessionsFor } from "../plans/run-plan.js";
import { isWarmup } from "../library.js";
import { pageHead, icon, gradeChip, statusChip, emptyState, backLink, KIND_ICON, section } from "./common.js";
import { plannedFor } from "./run.js";

const FILTERS = { all: "All", run: "Runs", lift: "Lifts", other: "Other" };
let filter = "all";
let span = 42;
let streams = new Map();

function dayItems(data, date) {
  const items = [];
  for (const a of data.actsByDate.get(date) || []) {
    const c = categorize(a);
    if (c === "lift" && workingSets(data.setsByDate.get(date) || []).length) continue; // the logged sets tell the story
    items.push({ type: "act", cat: c, a });
  }
  const sets = workingSets(data.setsByDate.get(date) || []);
  for (const [name, arr] of groupBy(sets, (s) => s.workoutName || "Lift")) items.push({ type: "lift", cat: "lift", name, sets: arr });
  return items;
}

export async function render(root) {
  const data = await loadAll();
  root.appendChild(pageHead("Log", "Runs and rides from Strava, lifts from this app."));
  root.appendChild(el("div", { class: "chips-row" }, Object.entries(FILTERS).map(([k, label]) =>
    el("button", { class: `chip ${k === filter ? "on" : ""}`, "aria-pressed": String(k === filter), onclick: () => { filter = k; root.innerHTML = ""; render(root); } }, label))));

  const d = today();
  const runIds = data.acts.filter((a) => isRun(a) && a.date >= addDays(d, -span)).map((a) => a.id);
  streams = await streamsFor(runIds);
  const feed = el("div", { class: "feed" });
  let shown = 0;
  for (let i = 0; i < span; i++) {
    const date = addDays(d, -i);
    const items = dayItems(data, date).filter((x) => filter === "all" || (filter === "run" ? x.cat === "run" : filter === "lift" ? x.cat === "lift" : !["run", "lift"].includes(x.cat)));
    if (!items.length) continue;
    shown += items.length;
    feed.appendChild(el("a", { class: "feed-day", href: `#log/day/${date}` }, el("span", {}, i < 2 ? relDay(date) : fmtDay(date)), icon("chev")));
    const card = el("div", { class: "card list" });
    for (const it of items) card.appendChild(itemRow(it));
    feed.appendChild(card);
  }
  root.appendChild(shown ? feed : emptyState("Nothing here yet for this filter."));
  const oldest = [...data.acts.map((a) => a.date), ...data.sets.map((s) => s.date)].sort()[0];
  if (oldest && oldest < addDays(d, -span)) root.appendChild(el("button", { class: "btn outline full", onclick: () => { span += 42; root.innerHTML = ""; render(root); } }, "Show earlier"));
}

function itemRow(it) {
  const s = state.settings;
  if (it.type === "lift") {
    const vol = it.sets.reduce((a, x) => a + (+x.weight || 0) * (+x.reps || 0), 0);
    const prs = it.sets.filter((x) => x.pr).length;
    const exs = [...new Set(it.sets.map((x) => x.exercise))];
    return el("a", { class: "list-row", href: `#log/day/${it.sets[0].date}` }, icon("lift", "kind-ico"),
      el("span", { class: "grow" }, el("strong", {}, it.name),
        el("span", { class: "muted small block" }, `${it.sets.length} sets · ${exs.length} exercises · ${fmtNum(vol)} lb${prs ? ` · ${prs} PR${prs > 1 ? "s" : ""}` : ""}`)),
      icon("chev"));
  }
  const a = it.a;
  const run = isRun(a);
  const grade = run ? analyzeRun(a, streams.get(a.id) || null, plannedFor(a), s).grade : null;
  const bits = [a.distance > 0 ? `${mi(a.distance).toFixed(2)} mi` : null, fmtDur(a.moving), run && a.avgSpeed ? `${pace(paceFromSpeed(a.avgSpeed))}/mi` : null, a.avgHr ? `${Math.round(a.avgHr)} bpm` : null].filter(Boolean);
  return el("a", { class: "list-row", href: `#run/a/${a.id}` }, icon(KIND_ICON[it.cat] || "wave", "kind-ico"),
    el("span", { class: "grow" }, el("strong", {}, a.name), el("span", { class: "muted small block" }, bits.join(" · "))),
    grade ? gradeChip(grade) : null, icon("chev"));
}

// ── one day ──────────────────────────────────────────────────────────
export async function renderDay(root, { date }) {
  const data = await loadAll();
  root.appendChild(backLink("Log", "#log"));
  root.appendChild(pageHead(fmtLong(date), date === today() ? "Today" : relDay(date)));
  const acts = data.actsByDate.get(date) || [], allSets = data.setsByDate.get(date) || [];
  streams = await streamsFor(acts.filter(isRun).map((x) => x.id));

  const sess = sessionsFor(date);
  if (sess.length) root.appendChild(section("Plan", el("div", { class: "card list" }, sess.map((se) => {
    const st = completion(se, acts, allSets, data.checks);
    return el("div", { class: "list-row" }, icon(KIND_ICON[se.kind] || "wave", "kind-ico"),
      el("span", { class: "grow" }, el("strong", {}, se.title), se.optional ? el("span", { class: "muted small" }, " · optional") : null),
      st ? statusChip(st, st === "done" ? "Done" : "Skipped") : null,
      el("button", { class: "link-btn", onclick: async () => {
        const next = st === "done" ? false : st === "skipped" ? null : true;
        await setCheck(se.id, next); emit("data"); root.innerHTML = ""; renderDay(root, { date });
      } }, st === "done" ? "Skip" : st === "skipped" ? "Clear" : "Done"));
  }))));

  if (acts.length) root.appendChild(section("Activities", el("div", { class: "card list" }, acts.map((a) => itemRow({ type: "act", cat: categorize(a), a })))));

  const real = allSets.filter((x) => !isWarmup(x.exercise));
  if (real.length) {
    const byEx = groupBy(real.sort((a, b) => (a.loggedAt || 0) - (b.loggedAt || 0) || (a.setNum || 0) - (b.setNum || 0)), (x) => x.exercise);
    const card = el("div", { class: "card" });
    for (const [name, arr] of byEx) {
      const best = Math.max(...arr.map((x) => e1rm(x.weight, x.reps)));
      card.appendChild(el("div", { class: "day-ex" },
        el("div", { class: "day-ex-head" }, el("strong", {}, name), best ? el("span", { class: "muted small mono" }, `e1RM ${Math.round(best)}`) : null),
        el("div", { class: "set-chips" }, arr.map((x) => el("button", { class: `set-chip ${x.pr ? "pr" : ""}`, onclick: () => editSet(x, root, date) },
          `${fmtNum(+x.weight)}×${x.reps}${x.rpe ? ` @${x.rpe}` : ""}`, x.pr ? el("span", { class: "pr-badge" }, "PR") : null)))));
    }
    const notes = real.map((x) => x.notes).filter(Boolean);
    if (notes.length) card.appendChild(el("p", { class: "muted small" }, notes.join(" · ")));
    root.appendChild(section("Lifting", card,
      el("p", { class: "muted small" }, real.some((x) => x.synced) ? "Sets marked archived are already in the workbook; edits here don't change it." : "Tap a set to fix or delete it.")));
  }

  const h = data.days.find((x) => x.date === date);
  if (h) {
    const bits = [h.rhr != null ? ["Resting HR", `${Math.round(h.rhr)}`] : null, h.hrv != null ? ["HRV", `${Math.round(h.hrv)} ms`] : null,
      h.sleepMin ? ["Sleep", `${Math.floor(h.sleepMin / 60)}h ${h.sleepMin % 60}m`] : null, h.steps ? ["Steps", fmtNum(h.steps)] : null,
      h.weight ? ["Weight", `${fmtNum(h.weight, 1)} lb`] : null, h.vo2 ? ["VO₂ max", String(h.vo2)] : null].filter(Boolean);
    if (bits.length) root.appendChild(section("Health", el("div", { class: "tiles three" }, bits.map(([l, v]) => el("div", { class: "tile" }, el("div", { class: "tile-label" }, l), el("div", { class: "tile-value small-value" }, v))))));
  }
  if (!sess.length && !acts.length && !real.length && !h) root.appendChild(emptyState("Nothing logged on this day."));
}

function editSet(rec, root, date) {
  const reps = el("input", { class: "text-input mono", inputmode: "numeric", value: String(rec.reps ?? "") });
  const weight = el("input", { class: "text-input mono", inputmode: "decimal", value: String(rec.weight ?? "") });
  const rpe = el("input", { class: "text-input mono", inputmode: "decimal", value: rec.rpe == null ? "" : String(rec.rpe) });
  const body = el("div", { class: "form" },
    el("p", { class: "muted small" }, `${rec.exercise} · set ${rec.setNum}${rec.synced ? " · already archived to the workbook" : ""}`),
    el("div", { class: "grid3" },
      el("label", {}, el("span", { class: "field-label" }, "Reps"), reps),
      el("label", {}, el("span", { class: "field-label" }, "Weight"), weight),
      el("label", {}, el("span", { class: "field-label" }, "RPE"), rpe)));
  const after = () => { emit("data"); root.innerHTML = ""; renderDay(root, { date }); };
  sheet("Edit set", body, { actions: [
    { label: "Delete", kind: "ghost danger", onClick: async () => {
      if (!(await confirmSheet("Delete this set?", `${rec.exercise}: ${rec.weight} × ${rec.reps}.`, "Delete", "danger"))) return true;
      await setsDB.del(rec.id); toast("Set deleted"); after();
    } },
    { label: "Save", kind: "accent", onClick: async () => {
      const r = parseFloat(reps.value);
      if (!(r > 0)) { toast("Reps must be a number"); return true; }
      await setsDB.put({ ...rec, reps: r, weight: parseFloat(weight.value) || 0, rpe: parseFloat(rpe.value) || null, synced: rec.synced ? rec.synced : 0 });
      toast("Saved"); after();
    } },
  ] });
}
