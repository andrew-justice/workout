// store.js — settings + in-memory app state shared by all views.
import { kv } from "./db.js";

export const THEMES = ["paper", "carbon", "forest", "iron", "midnight", "amber", "crimson", "slate"];
export const DARK_THEMES = new Set(["carbon", "midnight", "crimson"]);

export const DEFAULT_SETTINGS = {
  // look & feel (v1 keys kept as-is)
  theme: "paper",
  weightIncrement: 5,
  repIncrement: 1,
  defaultRPE: "",
  restAdjust: 0,
  units: "lbs",
  haptic: "on",
  // run coaching (Bloomsday plan numbers)
  easyCap: 145,
  thrLo: 158, thrHi: 168,
  k5Lo: 165, k5Hi: 175,
  maxHR: 184,
  raceName: "Lilac Bloomsday 12K",
  raceDate: "2027-05-02",
  raceKm: 12,
  raceGoal: "1:03:00",
  hillPenaltySec: 60, // Doomsday Hill: what a hilly 12K costs vs a flat one
  voice: "on",
  beeps: "on",
  // strength
  liftPlan: "Upper Hypertrophy (Run Block)",
  liftDayA: "Upper A · Press & Row",
  liftDayB: "Upper B · Delts & Arms",
  liftDayC: "Upper C · Arms & Delts (optional)",
  muscleTargetLo: 10,
  muscleTargetHi: 20,
  // data
  stravaHistoryDays: 365,
};

export const state = {
  settings: { ...DEFAULT_SETTINGS },
  snapshot: null,       // last imported workbook snapshot.json
  planEdits: null,      // { planName: { dayName: [exercise items] } | null }
  activeSession: null,  // in-progress lift session
  view: "today",
  params: {},
};

export async function loadSettings() {
  const stored = (await kv.get("settings")) || {};
  state.settings = { ...DEFAULT_SETTINGS, ...stored };
  return state.settings;
}
export async function saveSettings(patch = {}) {
  Object.assign(state.settings, patch);
  await kv.set("settings", state.settings);
}
export const S = () => state.settings;

export function applyTheme(theme = state.settings.theme) {
  const root = document.documentElement;
  root.dataset.theme = THEMES.includes(theme) ? theme : "paper";
  document.body.dataset.haptics = state.settings.haptic === "off" ? "off" : "on";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", getComputedStyle(root).getPropertyValue("--paper").trim() || "#F5F1E8");
}

/** Plans the app can start sessions from: local edits (incl. built-ins), falling back to snapshot. */
export function activePlans() {
  const out = {};
  for (const [name, days] of Object.entries(state.planEdits || {})) {
    if (days && typeof days === "object") out[name] = days;
  }
  if (!Object.keys(out).length && state.snapshot?.plans) return state.snapshot.plans;
  return out;
}
export async function savePlans() { await kv.set("planEdits", state.planEdits); }
export async function saveActiveSession() { await kv.set("activeSession", state.activeSession); }
