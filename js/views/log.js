// log.js — one feed of everything (Strava activities + logged lifts), and a per-day detail view.
import { el, today, addDays, fmtLong, fmtDay, mi, fmtDur, pace, paceFromSpeed, fmtNum, compact, sheet, confirmSheet, toast, emit, groupBy, relDay } from "../util.js";
import { state } from "../store.js";
import { sets as setsDB } from "../db.js";
import { loadAll, setCheck, streamsFor } from "../data.js";
import { categorize, analyzeRun, isRun, workingSets, completion, e1rm } from "../analytics.js";
import { sessionsFor } from "../plans/run-plan.js";
import { isWarmup, canon } from "../library.js";
import { pageHead, icon, gradeChip, statusChip, emptyState, backLink, KIND_ICON, KIND_CAT, section } from "./common.js";
import { plannedFor } from "./run.js";
import { matchLifts, ergSessions } from "../insights.js";
import { routeMap, xyChart, chartCard } from "../charts.js";
import { isConnected, getStreams } from "../strava.js";
import { setHeartRates } from "../lab.js";

const FILTERS = { all: "All", run: "Runs", lift: "Lifts", other: "Other" };
let filter = "all";
let span = 42;
let streams = new Map();

/** A lift recorded on the watch and logged here is one item: the sets, with the watch's time and heart rate. */
function dayItems(data, date, m) {
  const items = [];
  for (const a of data.actsByDate.get(date) || []) {
    if (m.byAct.has(a.id)) continue;
    items.push({ type: "act", cat: categorize(a), a });
  }
  const sets = workingSets(data.setsByDate.get(date) || []);
  for (const [name, arr] of groupBy(sets, (s) => s.workoutName || "Lift")) items.push({ type: "lift", cat: "lift", name, sets: arr, watch: m.byKey.get(`${date}|${name}`) || null });
  return items;
}

export async function render(root) {
  const data = await loadAll();
  root.appendChild(pageHead("Log", "Runs and rides from Strava, lifts from this app."));
  root.appendChild(el("div", { class: "chips-row seg" }, Object.entries(FILTERS).map(([k, label]) =>
    el("button", { class: `chip ${k === filter ? "on" : ""}`, "aria-pressed": String(k === filter), onclick: () => { filter = k; root.innerHTML = ""; render(root); } }, label))));

  const d = today();
  const runIds = data.acts.filter((a) => isRun(a) && a.date >= addDays(d, -span)).map((a) => a.id);
  streams = await streamsFor(runIds);
  const feed = el("div", { class: "feed" });
  const m = matchLifts(data.acts, data.sets);
  let shown = 0;
  for (let i = 0; i < span; i++) {
    const date = addDays(d, -i);
    const items = dayItems(data, date, m).filter((x) => filter === "all" || (filter === "run" ? x.cat === "run" : filter === "lift" ? x.cat === "lift" : !["run", "lift"].includes(x.cat)));
    if (!items.length) continue;
    shown += items.length;
    feed.appendChild(el("a", { class: "feed-day", href: `#log/day/${date}` }, el("span", {}, i < 2 ? relDay(date) : fmtDay(date)), icon("chev")));
    const card = el("div", { class: "card feed-card" });
    for (const it of items) card.appendChild(itemRow(it));
    feed.appendChild(card);
  }
  root.appendChild(shown ? feed : emptyState("Nothing here yet for this filter."));
  const oldest = [...data.acts.map((a) => a.date), ...data.sets.map((s) => s.date)].sort()[0];
  if (oldest && oldest < addDays(d, -span)) root.appendChild(el("button", { class: "btn outline full", onclick: () => { span += 42; root.innerHTML = ""; render(root); } }, "Show earlier"));
}

const clockOf = (iso) => (iso && iso.length >= 16 ? new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "");
const msClock = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Strava-style stats: up to three, a small label over each value. */
function statCols(cols) {
  return el("div", { class: "fi-stats" }, cols.filter(Boolean).slice(0, 3).map(([label, value, unit]) =>
    el("div", { class: "fi-stat" }, el("span", { class: "fi-label" }, label), el("span", { class: "fi-val" }, value, unit ? el("span", { class: "fi-unit" }, ` ${unit}`) : null))));
}

/** One activity or logged lift in the feed: title, time of day, three stats, and the route's shape for outdoor ones. */
function itemRow(it) {
  const s = state.settings;
  if (it.type === "lift") {
    const vol = it.sets.reduce((a, x) => a + (+x.weight || 0) * (+x.reps || 0), 0);
    const prs = it.sets.filter((x) => x.pr).length;
    const exs = [...new Set(it.sets.map((x) => x.exercise))];
    const w = it.watch;
    const t0 = w?.start ? clockOf(w.start) : (() => { const t = it.sets.map((x) => x.loggedAt).filter((x) => x && !it.sets[0].fromSnapshot); return t.length ? msClock(Math.min(...t)) : ""; })();
    return el("a", { class: "feed-item c-lift", href: `#log/day/${it.sets[0].date}` },
      el("div", { class: "fi-head" }, icon("lift", "kind-ico"),
        el("span", { class: "fi-title" }, el("strong", {}, it.name),
          el("span", { class: "muted small block" }, [t0, `${exs.length} exercise${exs.length === 1 ? "" : "s"}`, prs ? `${prs} PR${prs > 1 ? "s" : ""}` : null, w?.avgHr ? `${Math.round(w.avgHr)} bpm` : null].filter(Boolean).join(" · "))),
        w ? el("span", { class: "chip small", title: "Also recorded on your watch" }, icon("watch"), "watch") : null, icon("chev")),
      el("div", { class: "fi-body" }, statCols([["Sets", String(it.sets.length)], ["Volume", compact(vol), "lb"], w ? ["Time", fmtDur(w.moving)] : ["Reps", fmtNum(it.sets.reduce((a, x) => a + (+x.reps || 0), 0))]])));
  }
  const a = it.a;
  const run = isRun(a);
  const grade = run ? analyzeRun(a, streams.get(a.id) || null, plannedFor(a), s).grade : null;
  const erg = it.cat === "erg" ? ergSessions([a])[0] : null;
  const p = paceFromSpeed(a.avgSpeed);
  const cols = (run || it.cat === "walk") && a.distance > 0 ? [["Distance", mi(a.distance).toFixed(2), "mi"], p ? ["Pace", pace(p), "/mi"] : null, ["Time", fmtDur(a.moving)]]
    : erg ? [erg.watts ? ["Power", String(Math.round(erg.watts)), "W"] : null, erg.split ? ["Split", fmtDur(erg.split), erg.splitLabel.replace("/", "/ ")] : a.distance ? ["Distance", mi(a.distance).toFixed(2), "mi"] : null, ["Time", fmtDur(a.moving)]]
      : [["Time", fmtDur(a.moving)], a.avgHr ? ["Avg HR", String(Math.round(a.avgHr)), "bpm"] : null, a.distance > 0 ? ["Distance", mi(a.distance).toFixed(2), "mi"] : a.calories ? ["Energy", fmtNum(a.calories), "kcal"] : null];
  const route = a.poly ? routeMap(a.poly, { w: 72, h: 72, label: `${a.name}: route` }) : null;
  return el("a", { class: `feed-item c-${KIND_CAT[it.cat] || "other"}`, href: `#run/a/${a.id}` },
    el("div", { class: "fi-head" }, icon(KIND_ICON[it.cat] || "wave", "kind-ico"),
      el("span", { class: "fi-title" }, el("strong", {}, a.name), el("span", { class: "muted small block" }, [clockOf(a.start), a.avgHr && (run || it.cat === "walk" || erg) ? `${Math.round(a.avgHr)} bpm` : null].filter(Boolean).join(" · "))),
      grade ? gradeChip(grade) : null, icon("chev")),
    el("div", { class: "fi-body" }, statCols(cols), route ? el("div", { class: "fi-route" }, route) : null));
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

  const m = matchLifts(data.acts, data.sets);
  const own = acts.filter((a) => !m.byAct.has(a.id));
  if (own.length) root.appendChild(section("Activities", el("div", { class: "card feed-card" }, own.map((a) => itemRow({ type: "act", cat: categorize(a), a })))));

  const real = allSets.filter((x) => !isWarmup(x.exercise));
  if (real.length) {
    const byEx = groupBy(real.sort((a, b) => (a.loggedAt || 0) - (b.loggedAt || 0) || (a.setNum || 0) - (b.setNum || 0)), (x) => x.exercise);
    const card = el("div", { class: "card" });
    for (const a of acts.filter((x) => m.byAct.has(x.id))) {
      card.appendChild(el("a", { class: "watch-line", href: `#run/a/${a.id}` }, icon("watch"),
        el("span", { class: "grow" }, `Watch: ${fmtDur(a.moving)}${a.avgHr ? ` · avg ${Math.round(a.avgHr)} bpm` : ""}${a.maxHr ? ` · max ${Math.round(a.maxHr)}` : ""}${a.calories ? ` · ${fmtNum(a.calories)} kcal` : ""}`),
        icon("chev")));
    }
    for (const [name, arr] of byEx) {
      const best = Math.max(...arr.map((x) => e1rm(x.weight, x.reps)));
      card.appendChild(el("div", { class: "day-ex" },
        el("div", { class: "day-ex-head" }, el("a", { href: `#stats/ex/${encodeURIComponent(canon(name))}` }, el("strong", {}, name)), best ? el("span", { class: "muted small mono" }, `e1RM ${Math.round(best)}`) : null),
        el("div", { class: "set-chips" }, arr.map((x) => el("button", { class: `set-chip ${x.pr ? "pr" : ""}`, onclick: () => editSet(x, root, date) },
          `${fmtNum(+x.weight)}×${x.reps}${x.rpe ? ` @${x.rpe}` : ""}`, x.pr ? el("span", { class: "pr-badge" }, "PR") : null)))));
    }
    const notes = real.map((x) => x.notes).filter(Boolean);
    if (notes.length) card.appendChild(el("p", { class: "muted small" }, notes.join(" · ")));
    root.appendChild(section("Lifting", card,
      el("p", { class: "muted small" }, "Tap a set to fix or delete it. Tap an exercise for its history.")));
    for (const a of acts.filter((x) => m.byAct.has(x.id) && x.hasHr)) {
      const hr = await setHeartCard(a, m.byAct.get(a.id).sets);
      if (hr) root.appendChild(hr);
    }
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
    el("p", { class: "muted small" }, `${rec.exercise} · set ${rec.setNum}`),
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
      await setsDB.put({ ...rec, reps: r, weight: parseFloat(weight.value) || 0, rpe: parseFloat(rpe.value) || null });
      toast("Saved"); after();
    } },
  ] });
}

/** The watch's heart rate through a logged lift, each set marked at its peak, and the numbers set by set (2.5). */
async function setHeartCard(a, sets) {
  let st = null;
  try { st = await getStreams(a.id, { fetchIfMissing: await isConnected() }); } catch { /* offline: no chart */ }
  const r = setHeartRates(sets, a, st);
  if (!r) return null;
  const dur = (sec) => (sec == null ? "—" : fmtDur(sec));
  return chartCard("Heart rate by set", `Each dot is a set at its peak. Sets averaged ${Math.round(r.peak)} bpm at the top, from ${Math.round(r.low)} at the start${r.gap ? `, ${fmtDur(r.gap)} apart` : ""}.`,
    xyChart({ points: r.series, xFmt: (v) => `${Math.round(v)} min`, yFmt: (v) => `${Math.round(v)}`, label: "Heart rate through the session",
      marks: r.rows.map((x) => ({ x: x.t / 60, y: x.peak, label: `${x.set.exercise} ${fmtNum(+x.set.weight)}×${x.set.reps}` })) }),
    { cols: ["#", "Exercise", "Set", "Peak", "Start", "Since last"], rows: r.rows.map((x, i) => [i + 1, x.set.exercise, `${fmtNum(+x.set.weight)}×${x.set.reps}`, x.peak ?? "—", x.low ?? "—", dur(x.gap)]) });
}
