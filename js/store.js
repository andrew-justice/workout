// store.js — settings + in-memory app state shared by all views.
import { kv } from "./db.js";

export const THEMES = ["paper", "carbon", "forest", "iron", "midnight", "amber", "crimson", "slate", "obsidian", "graphite", "moss", "aurora", "nightshift"];
export const DARK_THEMES = new Set(["carbon", "midnight", "crimson", "obsidian", "graphite", "moss", "aurora", "nightshift"]);
export const THEME_NAME = { nightshift: "night shift" };

export const DEFAULT_SETTINGS = {
  // look & feel (v1 keys kept as-is). theme "auto" follows the iPhone's Dark Mode: themeDay / themeNight.
  theme: "paper",
  themeDay: "paper",
  themeNight: "obsidian",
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
  // program: "run" = the Bloomsday run plan with its lift days; "lift" = a lift plan on chosen weekdays, no run plan
  program: "run",
  programStart: "",       // lifting only: the day the program started (week 1 is that week)
  liftDays: [0, 1, 3, 4], // lifting only: Mon, Tue, Thu, Fri (Mon = 0)
  stepGoal: 0,            // daily steps (from Apple Health) for the Today ring; 0 = off
  // strength
  liftPlan: "Upper Hypertrophy (Run Block)",
  liftDayA: "Upper A · Press & Row",
  liftDayB: "Upper B · Delts & Arms",
  liftDayC: "Upper C · Arms & Delts (optional)",
  muscleTargetLo: 10,
  muscleTargetHi: 20,
  readyLifts: "on",   // trim sets and hold or lighten weights on Go easy / Recover days
  // gear: Bowflex 1090 dumbbells, barbell/curl bar, 840 kettlebell (lb)
  equipDbMin: 10, equipDbMax: 90, equipDbStep: 5,
  equipBbMin: 20, equipBbMax: 180, equipBbStep: 5,
  equipKb: "8, 12, 20, 25, 30, 35, 40",
  // you (for fitness age) and sleep
  birthYear: "",
  sex: "",
  sleepNeed: 480, // minutes, before hard days and sleep debt add to it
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

const darkQuery = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
let followingSystem = false;
/** The theme to paint: a fixed choice, or for "auto" the day or night pick by the system appearance. */
export function resolveTheme(theme = state.settings.theme) {
  if (theme === "auto") theme = darkQuery?.matches ? state.settings.themeNight : state.settings.themeDay;
  return THEMES.includes(theme) ? theme : "paper";
}
export function applyTheme(theme = state.settings.theme) {
  const root = document.documentElement;
  const t = resolveTheme(theme);
  root.dataset.theme = t;
  document.body.dataset.haptics = state.settings.haptic === "off" ? "off" : "on";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", getComputedStyle(root).getPropertyValue("--paper").trim() || "#F5F1E8");
  // Remembered for the first paint of the next launch (IndexedDB isn't ready that early).
  try {
    localStorage.setItem("wt.theme", t);
    if (theme === "auto") localStorage.setItem("wt.themeAuto", `${state.settings.themeDay}|${state.settings.themeNight}`); else localStorage.removeItem("wt.themeAuto");
  } catch { /* private mode */ }
  if (!followingSystem && darkQuery?.addEventListener) {
    followingSystem = true;
    darkQuery.addEventListener("change", () => { if (state.settings.theme === "auto") applyTheme(); });
  }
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
