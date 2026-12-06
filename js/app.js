// app.js — boot, router, top bar, service worker.
import { $, el, clear, toast, on, emit, debounce, sheet, uid } from "./util.js";
import { openDB, kv, repairUtcDates } from "./db.js";
import { state, loadSettings, applyTheme } from "./store.js";
import { handleRedirect } from "./strava.js";
import { BUILT_IN_PLANS } from "./plans/lift-plans.js";
import { isWarmup } from "./library.js";
import { wireRestBar } from "./rest.js";
import { unlock } from "./audio.js";
import { ICON } from "./views/common.js";
import { syncStrava, maybeAutoSync, syncing } from "./actions.js";
import * as today from "./views/today.js";
import * as lift from "./views/lift.js";
import * as session from "./views/session.js";
import * as plans from "./views/plans.js";
import * as quicklog from "./views/quicklog.js";
import * as run from "./views/run.js";
import * as coach from "./views/coach.js";
import * as rundetail from "./views/rundetail.js";
import * as stats from "./views/stats.js";
import * as exercise from "./views/exercise.js";
import * as log from "./views/log.js";
import * as settings from "./views/settings.js";
import * as body from "./views/body.js";
import * as review from "./views/review.js";
import * as lab from "./views/lab.js";
import { loadMoves } from "./plans/adapt.js";
import { refreshDerived } from "./derive.js";
import { watchViewport, heal } from "./viewport.js";

// route → [view, tab, title, live (re-render on data changes)]
const ROUTES = [
  [/^#?(today)?$/, () => [today.render, "today", "Today", true]],
  [/^#lift$/, () => [lift.render, "lift", "Lift", true]],
  [/^#lift\/session$/, () => [session.render, "lift", "Session", false]],
  [/^#lift\/plans$/, () => [plans.render, "lift", "Plans", false]],
  [/^#lift\/quick$/, () => [quicklog.render, "lift", "Quick log", false]],
  [/^#run$/, () => [run.render, "run", "Run", true]],
  [/^#run\/coach\/(.+)$/, (m) => [(r) => coach.render(r, { id: decodeURIComponent(m[1]) }), "run", "Coach", false, coach.leave]],
  [/^#run\/a\/(.+)$/, (m) => [(r) => rundetail.render(r, { id: decodeURIComponent(m[1]) }), "run", "Run", false]],
  [/^#stats$/, () => [stats.render, "stats", "Stats", true]],
  [/^#stats\/ex\/(.+)$/, (m) => [(r) => exercise.render(r, { name: decodeURIComponent(m[1]) }), "stats", "Lift history", false]],
  [/^#log$/, () => [log.render, "log", "Log", true]],
  [/^#log\/day\/(\d{4}-\d{2}-\d{2})$/, (m) => [(r) => log.renderDay(r, { date: m[1] }), "log", "Day", true]],
  [/^#settings$/, () => [settings.render, "", "Settings", false]],
  [/^#body$/, () => [body.render, "stats", "Body", false]],
  [/^#review$/, () => [(r) => review.render(r), "stats", "Review", true]],
  [/^#review\/(\d{4}-\d{2}-\d{2})$/, (m) => [(r) => review.render(r, { week: m[1] }), "stats", "Review", true]],
  [/^#lab$/, () => [lab.render, "stats", "Lab", true]],
];

let current = null; // {hash, live, leave}
let rendering = Promise.resolve();

function resolve(hash) {
  for (const [re, make] of ROUTES) { const m = hash.match(re); if (m) return make(m); }
  return [today.render, "today", "Today", true];
}

async function route({ keepScroll = false } = {}) {
  const hash = location.hash || "#today";
  const [view, tab, title, live, leave] = resolve(hash);
  if (current && current.hash !== hash) state.prevHash = current.hash;
  try { current?.leave?.(); } catch { /* ignore */ }
  const y = keepScroll ? window.scrollY : 0;
  const main = $("#app");
  const next = el("div", { class: "view" });
  $("#page-title").textContent = title;
  document.title = title === "Today" ? "Workout" : `${title} · Workout`;
  for (const a of document.querySelectorAll(".tabbar a")) a.classList.toggle("active", a.dataset.tab === tab);
  $("#settings-btn").classList.toggle("active", hash === "#settings");
  current = { hash, live, leave };
  rendering = rendering.then(async () => {
    try { await view(next); }
    catch (e) {
      console.error(e);
      next.appendChild(el("div", { class: "card error" }, el("p", {}, "Something went wrong drawing this screen."), el("pre", { class: "code small" }, String(e?.stack || e))));
    }
    if (current.hash !== hash) return; // a newer navigation won
    clear(main).appendChild(next);
    window.scrollTo(0, y);
    watchHeading(next);
    heal(); // tapping a tab also puts back a tab bar iOS left mid-screen
  });
  return rendering;
}

// Re-draw live screens when data changes; wait for any open sheet to close first.
// iOS-style large title: the top bar shows the title only once the page heading scrolls away.
let headObserver;
function watchHeading(view) {
  headObserver?.disconnect();
  const head = view.querySelector(".page-head, .session-head");
  document.body.classList.toggle("no-head", !head);
  document.body.classList.remove("scrolled");
  if (!head || !("IntersectionObserver" in window)) return;
  headObserver = new IntersectionObserver(([e]) => document.body.classList.toggle("scrolled", !e.isIntersecting), { rootMargin: "-56px 0px 0px 0px" });
  headObserver.observe(head);
}

const refresh = debounce(function again() {
  if (!current?.live) return;
  if (document.querySelector(".sheet-wrap")) { setTimeout(again, 400); return; }
  route({ keepScroll: true });
}, 250);

/** First run of v2: keep every plan the phone already had, add the new upper-body plan. */
async function seedPlans() {
  if (await kv.get("seed.upperHyp.v1")) return;
  let pe = state.planEdits;
  if (!pe || typeof pe !== "object") pe = state.snapshot?.plans ? structuredClone(state.snapshot.plans) : {};
  let added = 0;
  for (const [name, days] of Object.entries(BUILT_IN_PLANS)) if (!(name in pe)) { pe[name] = structuredClone(days); added++; }
  state.planEdits = pe;
  await kv.set("planEdits", pe);
  await kv.set("seed.upperHyp.v1", { at: Date.now(), added });
}

function fillIcons() {
  for (const n of document.querySelectorAll("[data-icon]")) n.innerHTML = ICON[n.dataset.icon] || "";
}

function wireTopbar() {
  const btn = $("#sync-btn");
  btn.addEventListener("click", () => syncStrava());
  on("sync", (busy) => { btn.classList.toggle("spin", !!busy); btn.disabled = !!busy; });
  btn.classList.toggle("spin", syncing());
}

function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("[sw]", e));
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return; // first install, nothing to refresh
    const bar = $("#update-bar");
    bar.hidden = false;
  });
  $("#update-reload")?.addEventListener("click", () => location.reload());
}

async function boot() {
  try { await openDB(); }
  catch (e) {
    $("#app").appendChild(el("div", { class: "card error" }, el("p", {}, "This browser blocked the app's storage (private browsing?). Open it from the home-screen icon."), el("pre", { class: "code small" }, String(e))));
    return;
  }
  await loadSettings();
  applyTheme();
  const fixed = await repairUtcDates();
  if (fixed) console.info(`[migrate] re-dated ${fixed} sets to local dates`);
  state.snapshot = (await kv.get("snapshot")) || null;
  state.planEdits = (await kv.get("planEdits")) || null;
  state.activeSession = (await kv.get("activeSession")) || null;
  if (state.activeSession && !state.activeSession.id) {
    // A session left open in v1: give it an id and the fields v2 expects. Its checked sets are already saved.
    state.activeSession.id = uid();
    for (const e of state.activeSession.exercises || []) {
      e.warm ??= isWarmup(e.exercise);
      for (const st of e.sets || []) { st.dbId ??= null; st.pr ??= null; }
    }
    await kv.set("activeSession", state.activeSession);
  }
  await seedPlans();
  await loadMoves();
  fillIcons();
  wireRestBar();
  wireTopbar();
  watchViewport();
  document.addEventListener("pointerdown", unlock, { once: true, capture: true });
  window.addEventListener("hashchange", () => route());
  on("data", refresh);

  const redirect = await handleRedirect().catch((e) => ({ error: e.message }));
  await route();
  if (redirect?.connected) {
    toast(`Strava connected${redirect.athlete?.firstname ? ` — hi ${redirect.athlete.firstname}` : ""}. Importing…`, 4000);
    syncStrava();
  } else if (redirect?.code) {
    codeSheet(redirect.code, redirect.scope, redirect.error);
  } else if (redirect?.error) {
    toast(redirect.error, 5000);
  } else {
    maybeAutoSync();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") maybeAutoSync(); });
  registerSW();
  // Load, efficiency and recovery numbers for activities synced before this version (or after a settings change).
  setTimeout(() => refreshDerived().then((n) => { if (n) emit("data"); }).catch((e) => console.warn("[derive]", e)), 300);
  // The app is the system of record now: ask the browser not to evict its storage (no prompt on iOS).
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) navigator.storage.persist().catch(() => {}); } catch { /* fine */ }
}

/** Strava sent us back somewhere that doesn't hold the app keys (e.g. Safari instead of the home-screen app). */
function codeSheet(code, scope, err) {
  const full = `code=${code}&scope=${scope || ""}`;
  sheet("Finish connecting Strava", el("div", {},
    err ? el("p", { class: "callout warn" }, err) : null,
    el("p", {}, "Strava opened this page outside your Workout app. Copy this code, open Workout from the home screen → Settings → Strava → Finish connecting, and paste it."),
    el("pre", { class: "code" }, code),
    el("p", { class: "muted small" }, "Codes expire within minutes — if it fails, tap Connect again.")), {
    actions: [{ label: "Copy code", kind: "accent", onClick: async () => {
      try { await navigator.clipboard.writeText(full); toast("Copied"); } catch { toast("Long-press the code to copy it"); }
      return true;
    } }, { label: "Done", kind: "ghost" }],
  });
}

boot();
