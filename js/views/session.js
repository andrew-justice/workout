// session.js — the live lifting logger.
import { el, clear, toast, haptic, today, uid, fmtNum, sheet, confirmSheet, debounce, emit, weekStart, fmtDur, daysBetween } from "../util.js";
import { state, activePlans, saveActiveSession, savePlans } from "../store.js";
import { sets as setsDB, kv } from "../db.js";
import { canon, isWarmup, libraryList, focusGroups, GROUP_LABEL, classify, isTimed } from "../library.js";
import { HOW, swapOptions, levelUp, rungOf, demoUrl } from "../howto.js";
import { exerciseHistory, nextTarget, computeBests, prKind, e1rm, muscleSets, liftInsights, readiness, setVolume } from "../analytics.js";
import { equipFor, stepFor, snap } from "../equipment.js";
import { parseRepRange } from "../plans/lift-plans.js";
import { startRest, stopRest } from "../rest.js";
import { unlock } from "../audio.js";
import { stepper, autocomplete, icon, emptyState } from "./common.js";
import { sparkline, hbars } from "../charts.js";
import { setCheck, loadAll } from "../data.js";
import { trainingContext } from "../insights.js";
import { prConditions } from "../labday.js";
import { liftPrTargets } from "../lab.js";

let history = new Map();   // canon name → per-date history (before this session)
let bests = new Map();
let tickTimer = null;

async function loadHistory() {
  const all = await setsDB.all();
  const sid = state.activeSession?.id;
  const before = all.filter((s) => !(sid && s.sessionId === sid));
  history = new Map();
  for (const name of new Set(before.map((s) => canon(s.exercise)))) history.set(name, exerciseHistory(before, name));
  bests = computeBests(all, state.snapshot);
  return all;
}

/** Lifts that have stalled or slipped for 4 weeks get one lighter reset week (not again within 3 weeks). */
async function deloadKeys(all) {
  const done = (await kv.get("deloads")) || {};
  return new Set(liftInsights(all, today()).filter((n) => n.key && n.kind === "warn" && (n.tag === "Stalled" || n.tag === "Down"))
    .map((n) => n.key).filter((k) => !(done[k] && daysBetween(done[k], today()) < 21)));
}

const superTag = (notes) => (String(notes || "").match(/^([A-D][1-3])\b/) || [])[1] || "";

/** The weight a target puts in the set rows ("" when there's none). */
function weightStr(tgt, it) {
  const w = tgt?.weight !== undefined && tgt?.weight !== "" ? tgt.weight : it.targetWeight;
  const n = parseFloat(w);
  // Body-weight moves keep their "BW" placeholder rather than a 0.
  return isFinite(n) && !(n === 0 && /^bw$/i.test(String(it.targetWeight || "").trim())) ? String(n) : "";
}
const blankSet = (weight) => ({ reps: "", weight, rpe: state.settings.defaultRPE || "", done: false, dbId: null, pr: null });

/** "easy" or "recover" when today's readiness says to back off (and the setting allows it), else null. */
export async function readyLevel(date = today()) {
  if (state.settings.readyLifts === "off") return null;
  const data = await loadAll();
  const lvl = readiness(data.days, data.acts, date, state.settings).level;
  return lvl === "bad" ? "recover" : lvl === "warn" ? "easy" : null;
}
/** Sets for one exercise on a low-readiness day: Recover caps at 2, Go easy drops one (never below 2). */
export const trimSets = (n, level) => (level === "recover" ? Math.min(n, 2) : level === "easy" && n >= 3 ? n - 1 : n);

export async function startSession(planName, dayName, { setsOverride = null, planSessionId = null } = {}) {
  const day = activePlans()[planName]?.[dayName];
  if (!day) { toast("That plan day doesn't exist anymore"); location.hash = "#lift"; return; }
  if (state.activeSession) {
    const ok = await confirmSheet("Replace session?", "You have a session in progress. Its logged sets stay saved; it just closes.", "Start new");
    if (!ok) return;
  }
  unlock();
  state.activeSession = { id: uid(), planName, dayName, date: today(), startedAt: Date.now(), notes: "", setsOverride, planSessionId, exercises: [] };
  const deload = await deloadKeys(await loadHistory());
  const level = await readyLevel().catch(() => null);
  if (level) state.activeSession.ready = { level, on: true };
  const inc = +state.settings.weightIncrement || 5;
  // PR window (2.5): on a day that lines up, each lift with a PR in reach says what it is.
  const prs = new Map();
  if (!level) {
    try {
      const data = await loadAll();
      if (prConditions(data, trainingContext(data, state.settings, today(), 45)).open)
        for (const t of liftPrTargets(data.sets, day, { date: today(), snapshot: state.snapshot, inc, equipFor })) prs.set(canon(t.exercise), t);
    } catch (e) { console.warn("[pr window]", e); }
  }
  state.activeSession.exercises = [...day].sort((a, b) => (a.order ?? 99) - (b.order ?? 99)).map((it, i) => {
    const warm = isWarmup(it.exercise);
    const planned = parseInt(it.targetSets, 10) || 3;
    // The run plan says "3 sets" or "2 sets" per week; that caps each exercise, it never adds sets.
    const n = warm ? 1 : Math.min(10, setsOverride ? Math.min(planned, setsOverride) : planned);
    const hist = history.get(canon(it.exercise)) || [];
    const opts = { equip: equipFor(it.exercise), deload: deload.has(canon(it.exercise)) };
    const tgt = warm ? null : nextTarget(it, hist, inc, opts);
    // Low readiness: fewer sets and a held or lighter weight. A reset week is light already, so it keeps its weight.
    let alt = null;
    if (level && !warm) {
      const tt = tgt?.deload ? tgt : nextTarget(it, hist, inc, { ...opts, ready: level });
      alt = { full: { n, target: tgt }, trim: { n: trimSets(n, level), target: tt } };
    }
    const use = alt ? alt.trim : { n, target: tgt };
    const lvl = warm ? null : levelUp(it, hist); // a body-weight move that's been mastered: offer the next version
    if (lvl && use.target) use.target = { ...use.target, text: `Mastered: ${lvl.why}`, up: true };
    return { ...it, warm, open: i === (warm ? 1 : 0) || (i === 1 && day.length > 1 && isWarmup(day[0].exercise)), target: use.target, alt, pr: prs.get(canon(it.exercise)) || null,
      levelUp: lvl, sets: Array.from({ length: use.n }, () => blankSet(weightStr(use.target, it))) };
  });
  const first = state.activeSession.exercises.findIndex((e) => !e.warm);
  state.activeSession.exercises.forEach((e, i) => { e.open = i === first; });
  await saveActiveSession();
  location.hash = "#lift/session";
}

export async function render(root) {
  const s = state.activeSession;
  if (!s) {
    root.appendChild(emptyState("No session in progress.", el("a", { class: "btn accent", href: "#lift" }, "Choose a workout")));
    return;
  }
  if (!history.size) await loadHistory();
  const done = s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  const total = s.exercises.reduce((a, e) => a + (e.warm ? 0 : e.sets.length), 0);
  const vol = s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).reduce((b, x) => b + setVolume(x, e.exercise), 0), 0);
  const clock = el("span", { class: "mono" }, fmtDur((Date.now() - s.startedAt) / 1000));
  clearInterval(tickTimer);
  tickTimer = setInterval(() => { if (!document.body.contains(clock)) return clearInterval(tickTimer); clock.textContent = fmtDur((Date.now() - s.startedAt) / 1000); }, 1000);

  root.appendChild(el("div", { class: "session-head" },
    el("div", { class: "eyebrow" }, `${s.planName}${s.setsOverride ? ` · ${s.setsOverride}-set week` : ""}`),
    el("h1", { class: "page-title tight" }, s.dayName),
    el("div", { class: "session-meta" }, clock, el("span", {}, `${done}/${total} sets`), el("span", {}, `${fmtNum(vol)} lb`))));
  if (s.ready) root.appendChild(readyBanner(s, root));

  const list = el("div", { class: "ex-list" });
  s.exercises.forEach((ex, i) => list.appendChild(exerciseCard(ex, i, root)));
  root.appendChild(list);

  root.appendChild(el("button", { class: "btn outline full", onclick: () => addExerciseSheet(root) }, icon("plus"), "Add exercise"));
  const notes = el("textarea", { class: "notes-input", rows: 3, placeholder: "Session notes — sleep, how it felt, anything tweaky…", value: s.notes || "",
    oninput: debounce(() => { s.notes = notes.value; saveActiveSession(); }, 400) });
  root.appendChild(el("label", { class: "field-label" }, "Notes"));
  root.appendChild(notes);
  root.appendChild(el("button", { class: "btn accent full big", onclick: finish }, "Finish workout"));
  root.appendChild(el("button", { class: "btn ghost full", onclick: abandon }, "Close without finishing"));
}

/** Low-readiness day: what was trimmed, with a switch back to the full session (and back again). */
function readyBanner(s, root) {
  const rec = s.ready.level === "recover";
  const cut = s.exercises.some((e) => e.alt && e.alt.trim.n < e.alt.full.n);
  const msg = s.ready.on
    ? (rec ? "Recovery day: at most 2 sets per exercise, about 10% lighter." : cut ? "Go-easy day: one set fewer per exercise, no weight increases." : "Go-easy day: no weight increases today.")
    : `Full session, though readiness says ${rec ? "recover" : "go easy"}.`;
  return el("div", { class: `ready-banner lvl-${rec ? "bad" : "warn"}`, role: "status" },
    icon(s.ready.on ? "heart" : "alert"), el("span", { class: "grow" }, msg),
    el("button", { class: "link-btn", onclick: () => toggleReady(root) }, s.ready.on ? "Use full session" : "Trim it again"));
}

async function toggleReady(root) {
  const s = state.activeSession;
  s.ready.on = !s.ready.on;
  for (const ex of s.exercises) {
    if (!ex.alt) continue;
    const want = s.ready.on ? ex.alt.trim : ex.alt.full, other = s.ready.on ? ex.alt.full : ex.alt.trim;
    const nw = weightStr(want.target, ex), ow = weightStr(other.target, ex);
    ex.target = want.target;
    for (const st of ex.sets) if (!st.done && st.weight === ow) st.weight = nw; // leave weights you typed alone
    while (ex.sets.length < want.n) ex.sets.push(blankSet(nw));
    while (ex.sets.length > want.n && !ex.sets.at(-1).done && !ex.sets.at(-1).reps) ex.sets.pop();
  }
  await saveActiveSession();
  repaint(root);
}

function exerciseCard(ex, idx, root) {
  const card = el("article", { class: `ex ${ex.open ? "open" : ""} ${ex.warm ? "warm" : ""}` });
  const doneN = ex.sets.filter((x) => x.done).length;
  const tag = superTag(ex.notes);
  const head = el("button", { class: "ex-head", "aria-expanded": String(!!ex.open), onclick: () => { ex.open = !ex.open; saveActiveSession(); rerender(card, ex, idx, root); } },
    el("span", { class: "ex-name" }, tag ? el("span", { class: "ss-tag" }, tag) : null, ex.exercise),
    el("span", { class: "ex-meta" }, ex.warm ? (ex.targetReps || "") : `${ex.sets.length} × ${ex.targetReps || "—"}${ex.targetWeight === "BW" ? " · BW" : weightStr(ex.target, ex) ? ` @ ${weightStr(ex.target, ex)}` : ""}`),
    el("span", { class: `ex-count ${doneN === ex.sets.length && doneN ? "all" : ""}` }, ex.warm ? "" : `${doneN}/${ex.sets.length}`));
  card.appendChild(head);
  if (!ex.open) return card;

  const body = el("div", { class: "ex-body" });
  const note = String(ex.notes || "").replace(/^[A-D][1-3]\s*·\s*/, "");
  if (note) body.appendChild(el("p", { class: "ex-note" }, note));
  if (!ex.warm) body.appendChild(el("div", { class: "ex-tools" },
    el("button", { class: "tool-btn", onclick: () => howSheet(ex) }, icon("info"), "How"),
    el("button", { class: "tool-btn", onclick: () => swapSheet(ex, idx, root) }, icon("swap"), "Swap"),
    ex.swappedFrom ? el("span", { class: "muted small grow" }, `In for ${ex.swappedFrom} today`) : null));
  if (ex.warm) {
    const s0 = ex.sets[0];
    body.appendChild(el("button", { class: `btn ${s0.done ? "outline" : "accent"} full`, onclick: async () => {
      s0.done = !s0.done; await saveActiveSession();
      if (s0.done) { const nxt = state.activeSession.exercises.find((e) => !e.warm); if (nxt) { ex.open = false; nxt.open = true; } }
      repaint(root);
    } }, s0.done ? "Warm-up done ✓" : "Mark warm-up done"));
    card.appendChild(body);
    return card;
  }
  const hist = history.get(canon(ex.exercise)) || [];
  const last = hist.at(-1);
  const timed = isTimed(ex.exercise), bw = hist.length && hist.every((h) => h.sets.every((x) => !(+x.weight > 0)));
  if (last) body.appendChild(el("p", { class: "ex-last" }, el("span", { class: "label-inline" }, "Last"),
    `${last.sets.map((x) => (+x.weight > 0 ? `${fmtNum(+x.weight)}×${x.reps}` : timed ? `${x.reps} s` : `BW×${x.reps}`)).join("  ")} · ${last.date.slice(5).replace("-", "/")}`));
  if (ex.target) body.appendChild(el("p", { class: `ex-target ${ex.target.up ? "up" : ""}` }, el("span", { class: "label-inline" }, "Today"), ex.target.text));
  if (ex.levelUp && !ex.sets.some((x) => x.done)) body.appendChild(el("div", { class: "ex-level" }, icon("up"),
    el("span", { class: "grow" }, el("strong", {}, "Next version: "), ex.levelUp.name),
    el("button", { class: "btn small accent", onclick: () => levelUpSheet(ex, idx, root) }, "Move up")));
  if (ex.pr && !(state.activeSession.ready?.on)) body.appendChild(el("p", { class: "ex-pr" }, icon("trophy"),
    el("span", {}, el("strong", {}, "PR window: "), `${fmtNum(ex.pr.weight)} × ${ex.pr.reps} on the last set beats ${ex.pr.best ? `your ${ex.pr.best} at ${fmtNum(ex.pr.weight)}` : `your best estimated max (${Math.round(ex.pr.bestE1rm)})`}.`)));
  // Body-weight and timed moves have no estimated max: chart their total reps or seconds instead.
  if (hist.length >= 2) body.appendChild(el("div", { class: "ex-spark" }, sparkline(hist.slice(-8).map((h) => (bw || timed ? h.sets.reduce((a, x) => a + (+x.reps || 0), 0)
    : h.e1rm || Math.max(...h.sets.map((x) => (+x.weight || 0) * (1 + Math.min(+x.reps, 20) / 30)))))),
    el("span", { class: "muted small" }, timed ? "total seconds, last sessions" : bw ? "total reps, last sessions" : "est. 1RM, last sessions")));
  const range = parseRepRange(ex.targetReps);
  body.appendChild(el("div", { class: "set-head" }, el("span", {}, "#"), el("span", {}, range.unit === "time" ? "Secs" : "Reps"), el("span", {}, "Weight"), el("span", {}, "RPE"), el("span", {})));
  ex.sets.forEach((st, si) => body.appendChild(setRow(ex, st, si, range, root)));
  body.appendChild(el("div", { class: "ex-actions" },
    el("button", { class: "link-btn", onclick: () => { ex.sets.push({ reps: "", weight: ex.sets.at(-1)?.weight || "", rpe: state.settings.defaultRPE || "", done: false, dbId: null }); saveActiveSession(); rerender(card, ex, idx, root); } }, "+ Add set"),
    el("button", { class: "link-btn danger", onclick: async () => {
      if (ex.sets.some((x) => x.done) && !(await confirmSheet("Remove exercise?", `Logged sets of ${ex.exercise} stay in your history.`, "Remove", "danger"))) return;
      state.activeSession.exercises.splice(idx, 1); await saveActiveSession(); repaint(root);
    } }, "Remove")));
  card.appendChild(body);
  return card;
}

function setRow(ex, st, si, range, root) {
  const placeholderReps = range.lo != null ? String(range.lo) : range.unit === "time" ? String(parseInt(ex.targetReps, 10) || 30) : "";
  const persist = debounce(async () => {
    await saveActiveSession();
    if (st.done && st.dbId) {
      const rec = await setsDB.get(st.dbId);
      if (rec) { rec.reps = parseFloat(st.reps) || 0; rec.weight = parseFloat(st.weight) || 0; rec.rpe = parseFloat(st.rpe) || null; await setsDB.put(rec); emit("data"); }
    }
  }, 350);
  const reps = stepper({ value: st.reps, step: +state.settings.repIncrement || 1, placeholder: placeholderReps, label: "reps", inputmode: "numeric", onChange: (v) => { st.reps = v; persist(); } });
  const weight = stepper({ value: st.weight, step: stepFor(ex.exercise), placeholder: ex.targetWeight === "BW" ? "BW" : "", label: "weight", onChange: (v) => { st.weight = v; persist(); } });
  const rpe = el("select", { class: "rpe", "aria-label": "RPE", onchange: (e) => { st.rpe = e.target.value; persist(); } },
    el("option", { value: "" }, "—"),
    ...[10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6].map((r) => el("option", { value: String(r), selected: String(st.rpe) === String(r) }, String(r))));
  const check = el("button", { class: `check-btn ${st.done ? "done" : ""}`, "aria-label": st.done ? "Undo set" : "Complete set", "aria-pressed": String(st.done), onclick: () => toggleDone(ex, st, si, root) },
    st.done ? icon("check") : el("span", { class: "dot-mark" }, "·"),
    st.pr ? el("span", { class: "pr-badge" }, st.pr === "reps" ? "REP PR" : "PR") : null);
  return el("div", { class: `set-row ${st.done ? "done" : ""} ${st.pr ? "pr" : ""}` },
    el("span", { class: "set-num" }, String(si + 1)), reps, weight, rpe, check);
}

async function toggleDone(ex, st, si, root) {
  unlock();
  const s = state.activeSession;
  if (!st.done) {
    if (!st.reps) {
      const r = parseRepRange(ex.targetReps);
      st.reps = r.lo != null ? String(r.lo) : String(parseInt(ex.targetReps, 10) || "");
    }
    if (!(+st.reps > 0)) { toast("Enter reps first"); return; }
    const kind = prKind(bests, ex.exercise, +st.weight || 0, +st.reps);
    st.done = true; st.pr = kind;
    const rec = { date: s.date, workoutName: s.dayName, exercise: ex.exercise, setNum: si + 1, reps: +st.reps, weight: parseFloat(st.weight) || 0,
      rpe: parseFloat(st.rpe) || null, notes: "", synced: 0, loggedAt: Date.now(), pr: kind ? 1 : 0, prKind: kind || null, sessionId: s.id };
    st.dbId = await setsDB.add(rec);
    // update bests so a second PR in the same session needs to beat this one
    const b = bests.get(canon(ex.exercise)) || { e1rm: 0, repsAt: new Map() };
    b.e1rm = Math.max(b.e1rm, e1rm(rec.weight, rec.reps));
    b.repsAt.set(rec.weight, Math.max(b.repsAt.get(rec.weight) || 0, rec.reps));
    bests.set(canon(ex.exercise), b);
    if (kind) { haptic([90, 60, 90, 60, 200]); toast(kind === "reps" ? `Rep PR — ${ex.exercise}: ${rec.weight} × ${rec.reps}` : `PR — ${ex.exercise}: est. 1RM ${Math.round(e1rm(rec.weight, rec.reps))}`); }
    else haptic(20);
    // rest / superset flow
    const exIdx = s.exercises.indexOf(ex);
    const nextEx = s.exercises[exIdx + 1];
    const tag = superTag(ex.notes), nextTag = superTag(nextEx?.notes);
    const inSuperset = tag && nextTag && tag[0] === nextTag[0];
    if (inSuperset && !(+ex.restSec)) {
      toast(`→ ${nextEx.exercise}`);
      ex.open = false; nextEx.open = true;
    } else if (+ex.restSec) {
      // End of a superset round: after the rest, start the next round at the group's first exercise.
      const group = tag ? s.exercises.filter((e) => superTag(e.notes)?.[0] === tag[0]) : [];
      const nextUp = group.find((e) => e.sets.some((x) => !x.done));
      startRest(Math.max(5, +ex.restSec + (+state.settings.restAdjust || 0)), nextUp && nextUp !== ex ? `Rest · then ${nextUp.exercise}` : "Rest");
      if (nextUp && nextUp !== ex) { ex.open = false; nextUp.open = true; }
    }
    if (ex.sets.every((x) => x.done)) {
      ex.open = false;
      const nxt = s.exercises.find((e, i) => i > exIdx && e.sets.some((x) => !x.done));
      if (nxt) nxt.open = true;
    }
  } else {
    st.done = false; st.pr = null;
    if (st.dbId) { await setsDB.del(st.dbId); st.dbId = null; }
    stopRest();
  }
  await saveActiveSession();
  emit("data");
  repaint(root);
}
/** Let a field in `el` give up the keyboard before it's redrawn: iOS mis-places the bottom bars when a focused input just vanishes. */
const release = (el) => { if (el.contains(document.activeElement)) document.activeElement.blur(); };
function rerender(card, ex, idx, root) { release(card); card.replaceWith(exerciseCard(ex, idx, root)); }
/** Redraw in place, holding the page's height meanwhile so the scroll position never has to move. */
async function repaint(root) {
  release(root);
  const y = window.scrollY;
  root.style.minHeight = `${root.offsetHeight}px`;
  clear(root);
  try { await render(root); } finally { root.style.minHeight = ""; }
  window.scrollTo(0, y);
}

// ── form help, swaps and harder versions (2.7) ──────────────────────
function howSheet(ex) {
  const c = canon(ex.exercise), how = HOW[c], { primary, secondary } = classify(c), pos = rungOf(c);
  const works = primary && primary !== "warmup" ? `Works the ${GROUP_LABEL[primary]?.toLowerCase() || primary}${secondary.length ? `, plus some ${secondary.map((g) => GROUP_LABEL[g]?.toLowerCase() || g).join(" and ")}` : ""}.` : "";
  sheet(c, el("div", { class: "stack how" },
    works ? el("p", { class: "muted small" }, works) : null,
    how ? el("ol", { class: "how-cues" }, how.cues.map((t) => el("li", {}, t))) : el("p", { class: "muted" }, "No written cues for this one yet; the demo shows the form."),
    pos ? el("p", { class: "small" }, "Versions, easiest first: ", ...pos.ladder.flatMap((r, i) => [i ? " → " : "", i === pos.i ? el("strong", {}, r.name) : r.name])) : null,
    el("a", { class: "btn outline full", href: demoUrl(c), target: "_blank", rel: "noopener" }, icon("play"), "Watch a demo")),
  { actions: [{ label: "Done", kind: "accent" }] });
}

function swapSheet(ex, idx, root) {
  const s = state.activeSession;
  const opts = swapOptions(ex.exercise, s.exercises.map((e) => e.exercise));
  const done = ex.sets.filter((x) => x.done).length;
  let ui = null;
  const list = el("div", { class: "list swap-list" }, opts.map((o) => {
    const last = history.get(canon(o.name))?.at(-1);
    const sub = [o.why, last ? `last ${last.sets.map((x) => (+x.weight > 0 ? `${fmtNum(+x.weight)}×${x.reps}` : `${x.reps}`)).join("  ")}` : null].filter(Boolean).join(" · ");
    return el("button", { class: "list-row swap-row", onclick: async () => { ui?.close(); await doSwap(ex, idx, root, o); } },
      el("span", { class: "grow" }, el("strong", {}, o.name), sub ? el("span", { class: "muted small block" }, sub) : null), icon("chev"));
  }));
  ui = sheet(`Swap ${canon(ex.exercise)}`, el("div", { class: "stack" },
    el("p", { class: "muted small" }, done ? `For today: your ${done} logged set${done > 1 ? "s" : ""} stay${done > 1 ? "" : "s"} and the rest switch. The plan doesn't change.` : `For today. The plan keeps ${canon(ex.exercise)}.`),
    opts.length ? list : el("p", {}, "Nothing similar in the library.")), { actions: [{ label: "Cancel", kind: "ghost" }] });
}

function levelUpSheet(ex, idx, root) {
  const lv = ex.levelUp;
  sheet(`Move up to ${lv.name}`, el("div", { class: "stack" },
    el("p", {}, `You've reached ${lv.why} on ${lv.from}.`),
    el("p", { class: "muted small" }, `${lv.name}: ${lv.reps}${lv.weight && lv.weight !== "BW" ? ` with ${lv.weight} lb` : ""}. Tap How on it for the form. Too hard? Swap back any time.`)), {
    actions: [
      { label: "Just today", kind: "outline", onClick: () => doSwap(ex, idx, root, lv) },
      { label: "From now on", kind: "accent", onClick: () => doSwap(ex, idx, root, lv, { permanent: true }) },
    ],
  });
}

/** Put `opt` in place of `ex` for today (its logged sets stay); `permanent` also changes the plan. */
async function doSwap(ex, idx, root, opt, { permanent = false } = {}) {
  const s = state.activeSession;
  const name = canon(opt.name), from = canon(ex.exercise);
  const timed = isTimed(name), wasTimed = isTimed(from);
  const reps = opt.reps || (timed === wasTimed ? ex.targetReps : timed ? "20-30 s" : "8-12");
  const cur = parseFloat(ex.sets.find((x) => parseFloat(x.weight) > 0)?.weight) || parseFloat(weightStr(ex.target, ex)) || 0;
  const eq = equipFor(name);
  const weight = opt.weight !== undefined ? opt.weight : opt.ratio && cur ? String(eq ? snap(cur * opt.ratio, eq) : Math.max(5, Math.round((cur * opt.ratio) / 5) * 5)) : "";
  const tag = superTag(ex.notes);
  const item = { ...ex, exercise: name, targetReps: reps, targetWeight: weight, notes: `${tag ? `${tag} · ` : ""}${permanent ? `Moved up from ${from}.` : `In place of ${from} today.`}` };
  const hist = history.get(name) || [];
  const tgt = nextTarget(item, hist, +state.settings.weightIncrement || 5, { equip: eq });
  const done = ex.sets.filter((x) => x.done);
  const fresh = { ...item, swappedFrom: permanent ? null : ex.swappedFrom || from, target: tgt, alt: null, pr: null, levelUp: levelUp(item, hist), open: true,
    sets: Array.from({ length: Math.max(1, ex.sets.length - done.length) }, () => blankSet(weightStr(tgt, item))) };
  for (const e of s.exercises) e.open = false;
  if (done.length) { ex.sets = done; s.exercises.splice(idx + 1, 0, fresh); }
  else s.exercises.splice(idx, 1, fresh);
  if (permanent) {
    const plans = activePlans(), day = plans[s.planName]?.[s.dayName];
    const at = (day || []).findIndex((it) => canon(it.exercise) === from);
    if (at >= 0) {
      const days = structuredClone(plans[s.planName]);
      const old = days[s.dayName][at];
      days[s.dayName][at] = { ...old, exercise: name, targetReps: opt.reps || old.targetReps, targetWeight: opt.weight ?? old.targetWeight,
        notes: `${tag ? `${tag} · ` : ""}Moved up from ${from}. ${String(old.notes || "").replace(/^[A-D][1-3]\s*·\s*/, "").replace(/^Moved up from [^.]*\.\s*/, "")}`.trim() };
      state.planEdits = { ...(state.planEdits || {}), [s.planName]: days };
      await savePlans();
    }
  }
  await saveActiveSession();
  toast(permanent ? `${name} from now on` : `${name} for today`);
  repaint(root);
}

function addExerciseSheet(root) {
  const name = el("input", { class: "text-input", placeholder: "Exercise name" });
  const setsIn = el("input", { class: "text-input", type: "number", inputmode: "numeric", value: "3" });
  const reps = el("input", { class: "text-input", placeholder: "10-15", value: "10-15" });
  const rest = el("input", { class: "text-input", type: "number", inputmode: "numeric", value: "60" });
  const body = el("div", { class: "form" },
    el("label", { class: "field-label" }, "Exercise"), name,
    el("div", { class: "grid3" },
      el("label", {}, el("span", { class: "field-label" }, "Sets"), setsIn),
      el("label", {}, el("span", { class: "field-label" }, "Reps"), reps),
      el("label", {}, el("span", { class: "field-label" }, "Rest s"), rest)));
  sheet("Add exercise", body, { actions: [
    { label: "Cancel", kind: "ghost" },
    { label: "Add", kind: "accent", onClick: async () => {
      const n = name.value.trim(); if (!n) { toast("Pick an exercise"); return true; }
      const s = state.activeSession;
      s.exercises.forEach((e) => { e.open = false; });
      const item = { order: 999, exercise: n, targetSets: setsIn.value || "3", targetReps: reps.value, targetWeight: "", restSec: +rest.value || 0, notes: "Added today" };
      const tgt = nextTarget(item, history.get(canon(n)) || [], +state.settings.weightIncrement || 5, { equip: equipFor(n) });
      s.exercises.push({ ...item, open: true, target: tgt, sets: Array.from({ length: Math.max(1, +setsIn.value || 3) }, () => ({ reps: "", weight: tgt.weight ? String(tgt.weight) : "", rpe: "", done: false, dbId: null })) });
      await saveActiveSession(); repaint(root);
    } },
  ] });
  autocomplete(name, () => libraryList().filter((e) => e.group !== "warmup"));
  setTimeout(() => name.focus(), 60);
}

async function finish() {
  const s = state.activeSession;
  const doneSets = s.exercises.flatMap((e) => e.sets.filter((x) => x.done && !e.warm).map((x) => ({ ...x, exercise: e.exercise })));
  if (!doneSets.length) { toast("No sets logged yet"); return; }
  stopRest();
  const all = await setsDB.all();
  const wk = muscleSets(all, weekStart(s.date), s.date);
  const prs = doneSets.filter((x) => x.pr);
  const dur = (Date.now() - s.startedAt) / 1000;
  const vol = doneSets.reduce((a, x) => a + setVolume(x), 0);
  const body = el("div", {},
    el("div", { class: "tiles three" },
      el("div", { class: "tile" }, el("div", { class: "tile-label" }, "Time"), el("div", { class: "tile-value" }, fmtDur(dur))),
      el("div", { class: "tile" }, el("div", { class: "tile-label" }, "Sets"), el("div", { class: "tile-value" }, String(doneSets.length))),
      el("div", { class: "tile" }, el("div", { class: "tile-label" }, "Volume"), el("div", { class: "tile-value" }, `${fmtNum(vol)}`))),
    prs.length ? el("div", { class: "pr-list" }, el("h4", {}, "PRs"), ...prs.map((x) => el("p", {}, `${x.exercise}: ${x.weight} × ${x.reps}${x.pr === "reps" ? " (rep PR)" : ""}`))) : null,
    el("h4", {}, "Sets this week"),
    hbars({ rows: focusGroups().map((g) => ({ label: GROUP_LABEL[g], value: Math.round(wk[g] * 10) / 10 })), band: { lo: state.settings.muscleTargetLo, hi: state.settings.muscleTargetHi }, fmt: (v) => fmtNum(v, v % 1 ? 1 : 0) }));
  // Session notes ride on the first logged set (they show in the day log and the CSV backup).
  const firstId = s.exercises.flatMap((e) => e.sets).find((x) => x.done && x.dbId)?.dbId;
  if (s.notes?.trim() && firstId) {
    const rec = await setsDB.get(firstId);
    if (rec) { rec.notes = s.notes.trim(); await setsDB.put(rec); }
  }
  if (s.planSessionId) await setCheck(s.planSessionId, true);
  const reset = s.exercises.filter((e) => e.target?.deload && e.sets.some((x) => x.done)).map((e) => canon(e.exercise));
  if (reset.length) { const m = (await kv.get("deloads")) || {}; for (const k of reset) m[k] = s.date; await kv.set("deloads", m); }
  state.activeSession = null;
  await saveActiveSession();
  emit("data");
  sheet("Workout saved", body, { actions: [{ label: "Done", kind: "accent" }], onClose: () => { location.hash = "#today"; } });
}

async function abandon() {
  const ok = await confirmSheet("Close session?", "Sets you've checked off stay in your history. Unchecked sets are dropped.", "Close session");
  if (!ok) return;
  stopRest();
  state.activeSession = null; await saveActiveSession(); emit("data");
  location.hash = "#lift";
}
