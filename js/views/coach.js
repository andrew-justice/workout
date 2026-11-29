// coach.js — live interval coach for the plan's runs, and (2.3) its erg sessions on the BikeErg.
// Wall-clock based (survives the screen locking or the app reloading), with spoken
// cues, 3-2-1 beeps and a screen wake lock. The watch or ErgData records; this coaches it.
import { el, clear, toast, haptic, fmtDur, today, confirmSheet, addDays, weekStart } from "../util.js";
import { kv } from "../db.js";
import { state, saveSettings } from "../store.js";
import { sessionsFor } from "../plans/run-plan.js";
import { categorize } from "../analytics.js";
import { ergCoachSession, BIKE_HR } from "../ergcoach.js";
import { unlock, beep, say } from "../audio.js";
import { setCheck, loadAll } from "../data.js";
import { syncStrava } from "../actions.js";
import { icon, backLink, emptyState } from "./common.js";

const fmt = (sec) => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, "0")}`; };
const prefix = (label) => label.replace(/\s*\d+\/\d+$/, "");

/** Compact outline: "5:00 Warm-up walk · 6 × (1:00 Run / 2:00 Walk) · Walk home". */
export function outline(steps) {
  const out = [];
  const isRep = (x) => /\d+\/\d+$/.test(x.label);
  const dur = (x) => (x.sec ? `${x.manual ? "≈" : ""}${fmt(x.sec)}` : "");
  let i = 0;
  while (i < steps.length) {
    const s = steps[i];
    if (isRep(s)) {
      const name = prefix(s.label);
      let n = 0, rec = null, j = i;
      while (j < steps.length && isRep(steps[j]) && prefix(steps[j].label) === name) {
        n++; j++;
        if (j < steps.length && !isRep(steps[j])) {
          const after = steps[j + 1];
          if (after && isRep(after) && prefix(after.label) === name) { rec ||= steps[j]; j++; }
          else if (rec && steps[j].label === rec.label && steps[j].sec === rec.sec) { j++; break; } // recovery after the last rep
        }
      }
      out.push({ text: `${n} × ${rec ? "(" : ""}${dur(s)} ${name}${rec ? ` / ${dur(rec)} ${rec.label})` : ""}`.replace(/\s+/g, " ").trim(), kind: s.kind });
      i = j;
      continue;
    }
    const steady = s.kind === "easy" && s.label.match(/^(Long run|Long ride|Easy ride)/)?.[1];
    if (steady) {
      let total = 0;
      while (i < steps.length && steps[i].label.startsWith(steady)) { total += steps[i].sec || 0; i++; }
      out.push({ text: `${fmt(total)} ${steady} · a cue every 10 min`, kind: "easy" });
      continue;
    }
    out.push({ text: `${dur(s)} ${s.label}`.trim(), kind: s.kind });
    i++;
  }
  return out;
}

export function outlineNode(steps) {
  return el("ol", { class: "step-outline" }, outline(steps).map((o) => el("li", { class: `ol-${o.kind}` }, el("span", { class: "ol-dot", "aria-hidden": "true" }), o.text)));
}

/** A coachable session by id: "YYYY-MM-DD#i" from the plan, or "free-easy-<min>". */
export function resolveSession(id) {
  const cap = state.settings.easyCap;
  const free = id.match(/^free-easy-(\d+)$/);
  if (free) {
    const m = +free[1];
    return { id, kind: "run", type: "easy", title: `Easy run ${m} min`, detail: `Recovery swap: HR ≤${cap} the whole way.`, run: m,
      steps: [{ label: "Easy run", kind: "easy", sec: m * 60, target: `HR ≤${cap}`, cue: `Easy run. Heart rate under ${cap}.` }] };
  }
  const [date] = id.split("#");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  // By id across its week, so a run moved to another day still resolves.
  for (let k = 0; k < 7; k++) { const hit = sessionsFor(addDays(weekStart(date), k)).find((x) => x.id === id); if (hit) return hit; }
  return null;
}

/** The session with its steps: erg sessions get ride steps, targets and the PM5 setup from your own rides. */
async function coachable(id) {
  const s = id ? resolveSession(id) : null;
  if (!s || s.kind !== "erg") return s;
  return ergCoachSession(s, (await loadAll()).acts, state.settings);
}

// ── live state ─────────────────────────────────────────────────────
let cs = null;          // persisted coach state
let timer = null, wakeLock = null, ui = null, lastSpoken = "";

const now = () => Date.now();
const save = () => kv.set("coachState", cs);
function inStep() {
  const paused = cs.pausedAt ? now() - cs.pausedAt : 0;
  return Math.max(0, (now() - cs.stepStart - cs.pauseAccum - paused) / 1000);
}
const cur = () => cs.steps[cs.idx];
const timed = (s) => s && s.sec && !s.manual;

function spoken(sec) {
  if (sec < 60) return `${sec} seconds`;
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m} minute${m > 1 ? "s" : ""}${s ? ` ${s}` : ""}`;
}
function announce() {
  const s = cur();
  const text = `${s.cue}${timed(s) ? `. ${spoken(s.sec)}.` : s.manual ? ". Tap next when you're done." : ""}`;
  if (text !== lastSpoken) { say(text); lastSpoken = text; }
}

async function lockScreen() {
  try { if ("wakeLock" in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); } } catch { /* not available */ }
}
function onVisible() { if (document.visibilityState === "visible" && cs && !cs.finished && !cs.pausedAt) { lockScreen(); tick(); } }

export function leave() {
  clearInterval(timer); timer = null;
  document.removeEventListener("visibilitychange", onVisible);
  try { wakeLock?.release(); } catch { /* ignore */ }
  wakeLock = null; ui = null;
}

function advance(to, { at = null, quiet = false } = {}) {
  cs.idx = to;
  cs.stepStart = at ?? now();
  cs.pauseAccum = 0;
  cs.beeped = {};
  if (cs.pausedAt) cs.pausedAt = now();
  save();
  if (!quiet) { announce(); haptic([40, 40, 40]); }
}

function tick() {
  if (!cs || cs.finished || !ui) return;
  let s = cur();
  // Catch up on any steps that ended while the app was asleep, keeping the clock exact.
  let moved = false;
  while (!cs.pausedAt && timed(s) && inStep() >= s.sec) {
    if (cs.idx >= cs.steps.length - 1) { finish(true); return; }
    advance(cs.idx + 1, { at: cs.stepStart + cs.pauseAccum + s.sec * 1000, quiet: true });
    s = cur(); moved = true;
  }
  if (moved) { beep(990, 0.25); haptic([60, 40, 60]); announce(); paint(); return; }
  const t = inStep();
  if (timed(s)) {
    const left = Math.ceil(s.sec - t);
    for (const k of [3, 2, 1]) if (left === k && !cs.beeped[k]) { cs.beeped[k] = 1; beep(660, 0.1); }
    if (s.sec >= 360 && t >= s.sec / 2 && !cs.beeped.half) { cs.beeped.half = 1; say("Halfway."); }
    if (s.kind === "work" && s.sec >= 180 && left === 60 && !cs.beeped.min) { cs.beeped.min = 1; say("One minute."); }
    ui.time.textContent = fmt(s.sec - t);
    ui.fill.style.width = `${Math.min(100, (t / s.sec) * 100)}%`;
    ui.sub.textContent = `${fmt(t)} of ${fmt(s.sec)}`;
  } else {
    ui.time.textContent = fmt(t);
    ui.fill.style.width = s.sec ? `${Math.min(100, (t / s.sec) * 100)}%` : "0%";
    ui.sub.textContent = s.sec ? `Target ≈${fmt(s.sec)} · tap Next when done` : "Tap Next when done";
  }
  ui.total.textContent = fmtDur((now() - cs.startedAt) / 1000);
}

async function start(session, id, root) {
  unlock();
  cs = { sessionId: id, title: session.title, steps: session.steps, idx: 0, startedAt: now(), stepStart: now(), pauseAccum: 0, pausedAt: null, beeped: {}, finished: false };
  await save();
  lastSpoken = "";
  announce();
  clear(root);
  await render(root, { id });
}

async function finish(auto = false) {
  if (!cs) return;
  cs.finished = true; cs.endedAt = now();
  await save();
  if (auto) { beep(990, 0.4); say("Session complete. Nice work."); haptic([90, 60, 90, 60, 200]); }
  if (cs.sessionId && !cs.sessionId.startsWith("free-") && cs.idx >= cs.steps.length - 2) await setCheck(cs.sessionId, true);
  try { wakeLock?.release(); } catch { /* ignore */ }
  paint();
}

function paint() {
  const root = ui?.root;
  if (!root) return;
  clear(root);
  render(root, { id: cs?.sessionId });
}

// ── view ───────────────────────────────────────────────────────────
export async function render(root, { id }) {
  leave();
  cs = (await kv.get("coachState")) || null;
  const session = await coachable(id);
  const erg = session?.kind === "erg";
  root.appendChild(erg ? backLink("Today", "#today") : backLink("Run", "#run"));

  if (cs && !cs.finished && cs.sessionId !== id) {
    root.appendChild(el("section", { class: "card" },
      el("div", { class: "card-title" }, "A coached session is in progress"),
      el("p", { class: "muted" }, `${cs.title} — started ${fmtDur((now() - cs.startedAt) / 1000)} ago.`),
      el("div", { class: "row gap" },
        el("a", { class: "btn accent", href: `#run/coach/${encodeURIComponent(cs.sessionId)}` }, "Resume it"),
        el("button", { class: "btn ghost", onclick: async () => { await kv.del("coachState"); cs = null; clear(root); render(root, { id }); } }, "Discard it"))));
    return;
  }
  if (!session?.steps?.length) { root.appendChild(emptyState("This session has no steps to coach. Use an open Outdoor Run on the watch.")); return; }

  // Finished
  if (cs && cs.sessionId === id && cs.finished) {
    const dur = ((cs.endedAt || now()) - cs.startedAt) / 1000;
    root.appendChild(el("section", { class: "card coach-done" },
      el("div", { class: "eyebrow" }, erg ? "Coached ride complete" : "Coached run complete"),
      el("h1", { class: "page-title tight" }, session.title),
      el("p", {}, `${fmtDur(dur)} · ${cs.idx + 1} of ${cs.steps.length} steps`),
      el("p", { class: "muted small" }, erg ? "Once ErgData's ride reaches Strava (through the Concept2 Logbook), sync to see its power and heart rate."
        : "When the watch has uploaded to Strava, sync to grade the run against what was prescribed."),
      el("div", { class: "stack" },
        el("button", { class: "btn accent full", onclick: async () => {
          await syncStrava();
          const data = await loadAll(true);
          const hit = data.acts.find((a) => a.date === today() && (erg ? categorize(a) === "erg" : ["Run", "TrailRun", "VirtualRun"].includes(a.sport)));
          if (hit) location.hash = `#run/a/${hit.id}`; else toast(`No ${erg ? "ride" : "run"} from today on Strava yet — try again in a minute`);
        } }, erg ? "Sync Strava & see the ride" : "Sync Strava & grade it"),
        el("button", { class: "btn ghost full", onclick: async () => { await kv.del("coachState"); location.hash = "#run"; } }, "Close"))));
    return;
  }

  // Not started: the brief
  if (!cs || cs.sessionId !== id) {
    const stepsSec = session.steps.reduce((a, s) => a + (s.sec || 0), 0);
    root.appendChild(el("div", { class: "page-head" }, el("div", { class: "eyebrow" }, "Coach"), el("h1", { class: "page-title tight" }, session.title)));
    root.appendChild(el("p", { class: "muted" }, session.detail || ""));
    root.appendChild(el("section", { class: "card" }, el("h3", { class: "card-title" }, `Steps · about ${Math.round(stepsSec / 60)} min`), outlineNode(session.steps)));
    if (erg) {
      const w = session.watts;
      root.appendChild(el("section", { class: "card pm5" }, el("h3", { class: "card-title" }, "On the PM5 or in ErgData"),
        el("ol", { class: "steps" }, session.pm5.map((t) => el("li", {}, t))),
        el("p", { class: "muted small" }, w.n >= 2
          ? `Watts start from your easy rides: ${w.w} W at ${w.hr} bpm (median of ${w.n}). Harder steps scale up from there. Heart rate has the final say, about ${BIKE_HR} beats under the running bands.`
          : `Watts start from the plan's 100–115 W until two easy rides with power are on file. Heart rate has the final say, about ${BIKE_HR} beats under the running bands.`)));
    }
    root.appendChild(el("div", { class: "toggle-row" },
      toggle("Voice", "voice"), toggle("Beeps", "beeps")));
    root.appendChild(el("p", { class: "muted small" }, erg ? "Start the piece in ErgData at the same moment; it records the ride as always. Keep this screen open: it stays awake and talks you through each step."
      : "Start your watch workout at the same moment. Keep this screen open — it stays awake and talks you through each step; pair AirPods to hear it over music."));
    root.appendChild(el("button", { class: "btn accent full big", onclick: () => start(session, id, root) }, icon("play"), "Start"));
    return;
  }

  // Live
  const s = cur();
  const next = cs.steps[cs.idx + 1];
  ui = { root };
  root.appendChild(el("div", { class: "coach-top" },
    el("span", { class: "muted small" }, session.title),
    ui.total = el("span", { class: "mono small" }, "0:00")));
  root.appendChild(el("div", { class: "coach-strip", "aria-hidden": "true" }, cs.steps.map((x, i) =>
    el("span", { class: `cs-seg k-${x.kind} ${i < cs.idx ? "past" : i === cs.idx ? "now" : ""}`, style: { flexGrow: String(Math.max(20, x.sec || 60)) } }))));
  root.appendChild(el("section", { class: `coach-card k-${s.kind}` },
    el("div", { class: "coach-step-n" }, `Step ${cs.idx + 1} of ${cs.steps.length}`),
    el("div", { class: "coach-label" }, s.label),
    el("div", { class: "coach-target" }, s.target || ""),
    ui.time = el("div", { class: "coach-time mono", role: "timer", "aria-live": "off" }, "0:00"),
    el("div", { class: "coach-bar" }, ui.fill = el("span", {})),
    ui.sub = el("div", { class: "coach-sub muted small" }, ""),
    cs.pausedAt ? el("div", { class: "coach-paused" }, "Paused") : null));
  root.appendChild(el("p", { class: "coach-next" }, next ? `Next: ${next.sec ? `${next.manual ? "≈" : ""}${fmt(next.sec)} ` : ""}${next.label}` : "Last step"));
  root.appendChild(el("div", { class: "coach-controls" },
    el("button", { class: "btn round", "aria-label": "Previous step", onclick: () => {
      if (inStep() > 5 || cs.idx === 0) advance(cs.idx); else advance(cs.idx - 1);
      paint();
    } }, icon("prev")),
    el("button", { class: "btn round big accent", "aria-label": cs.pausedAt ? "Resume" : "Pause", onclick: () => {
      unlock();
      if (cs.pausedAt) { cs.pauseAccum += now() - cs.pausedAt; cs.pausedAt = null; lockScreen(); say("Resumed."); }
      else { cs.pausedAt = now(); say("Paused."); }
      save(); paint();
    } }, icon(cs.pausedAt ? "play" : "pause")),
    el("button", { class: "btn round", "aria-label": "Next step", onclick: () => {
      unlock();
      if (cs.idx >= cs.steps.length - 1) { finish(); return; }
      advance(cs.idx + 1); paint();
    } }, icon("next"))));
  root.appendChild(el("button", { class: "btn ghost full", onclick: async () => {
    if (await confirmSheet("End the session?", "The watch keeps recording until you stop it there.", "End")) finish();
  } }, "End session"));
  tick();
  timer = setInterval(tick, 250);
  document.addEventListener("visibilitychange", onVisible);
  lockScreen();
}

function toggle(label, key) {
  const on = state.settings[key] !== "off";
  return el("button", { class: `chip ${on ? "on" : ""}`, "aria-pressed": String(on), onclick: async (e) => {
    const v = state.settings[key] === "off" ? "on" : "off";
    await saveSettings({ [key]: v });
    e.currentTarget.classList.toggle("on", v === "on"); e.currentTarget.setAttribute("aria-pressed", String(v === "on"));
  } }, `${label}: ${on ? "on" : "off"}`);
}
