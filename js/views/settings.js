// settings.js — connections (Strava, Health), training numbers, strength setup, look & feel, data.
import { el, toast, emit, timeAgo, fmtDay, pickFile, shareOrDownload, today, confirmSheet, fmtNum } from "../util.js";
import { state, saveSettings, applyTheme, THEMES, activePlans, savePlans } from "../store.js";
import { kv, sets as setsDB, exportAll, importAll, eraseAll, counts } from "../db.js";
import * as strava from "../strava.js";
import { resetPlanCache } from "../plans/run-plan.js";
import { syncStrava, pasteHealth, importHealthFile, manualHealthSheet, APP_VERSION } from "../actions.js";
import { exportCsvBackup, restoreFromFiles, describeRestore } from "../backup.js";
import { importPlansText } from "./plans.js";
import { pageHead, section, icon } from "./common.js";

const saved = () => toast("Saved", 1200);
const field = (label, input, hint) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), input, hint ? el("span", { class: "field-hint" }, hint) : null);
const ZONE_KEYS = new Set(["easyCap", "thrLo", "thrHi", "k5Lo", "k5Hi", "maxHR"]);

function num(key, { decimal = false, min, max, step = 1 } = {}) {
  return el("input", { class: "text-input mono", type: "number", inputmode: decimal ? "decimal" : "numeric", value: String(state.settings[key] ?? ""), min, max, step,
    onchange: async (e) => {
      const v = parseFloat(e.target.value);
      if (!isFinite(v)) { e.target.value = state.settings[key]; return; }
      await saveSettings({ [key]: v });
      if (ZONE_KEYS.has(key)) resetPlanCache();
      saved();
    } });
}
function text(key, { placeholder = "", pattern } = {}) {
  return el("input", { class: "text-input", value: String(state.settings[key] ?? ""), placeholder,
    onchange: async (e) => {
      const v = e.target.value.trim();
      if (pattern && !pattern.test(v)) { toast("That format didn't parse"); e.target.value = state.settings[key]; return; }
      await saveSettings({ [key]: v }); saved();
    } });
}
function select(key, options, after) {
  return el("select", { class: "select", onchange: async (e) => {
    const raw = e.target.value; const v = isFinite(+raw) && raw !== "" && typeof state.settings[key] === "number" ? +raw : raw;
    await saveSettings({ [key]: v }); after?.(v); saved();
  } }, options.map(([v, label]) => el("option", { value: String(v), selected: String(state.settings[key]) === String(v) }, label)));
}
function onOff(key, label) {
  const on = state.settings[key] !== "off";
  return el("button", { class: `chip ${on ? "on" : ""}`, "aria-pressed": String(on), onclick: async (e) => {
    const v = state.settings[key] === "off" ? "on" : "off";
    await saveSettings({ [key]: v }); applyTheme();
    e.currentTarget.classList.toggle("on", v === "on"); e.currentTarget.setAttribute("aria-pressed", String(v === "on"));
    e.currentTarget.textContent = `${label}: ${v}`;
  } }, `${label}: ${on ? "on" : "off"}`);
}
const details = (summary, ...kids) => el("details", { class: "howto" }, el("summary", {}, summary), ...kids);

export async function render(root) {
  root.appendChild(pageHead("Settings", "Connections, your numbers, and your data."));
  root.appendChild(await stravaSection(root));
  root.appendChild(await healthSection());
  root.appendChild(trainingSection());
  root.appendChild(strengthSection(root));
  root.appendChild(feelSection());
  root.appendChild(await dataSection(root));
  root.appendChild(await aboutSection());
}
const repaint = (root) => { const y = window.scrollY; root.innerHTML = ""; render(root).then(() => window.scrollTo(0, y)); };

// ── Strava ─────────────────────────────────────────────────────────
async function stravaSection(root) {
  const c = await strava.getCfg();
  const sec = section("Strava");
  sec.id = "strava";
  if (c.refreshToken) {
    const n = (await counts()).activities;
    sec.appendChild(el("div", { class: "card" },
      el("p", {}, icon("check"), ` Connected${c.athlete?.firstname ? ` as ${c.athlete.firstname}` : ""}. Last sync ${timeAgo(c.lastSyncAt)} · ${n} activities on this phone.`),
      el("div", { class: "btn-row" },
        el("button", { class: "btn accent", onclick: async () => { await syncStrava(); repaint(root); } }, icon("sync"), "Sync now"),
        el("button", { class: "btn outline", onclick: async () => {
          if (!(await confirmSheet("Re-import from Strava?", `Pulls the last ${state.settings.stravaHistoryDays} days again. Uses a chunk of Strava's 15-minute request allowance.`, "Re-import"))) return;
          await syncStrava({ full: true }); repaint(root);
        } }, "Re-import")),
      field("History to import", select("stravaHistoryDays", [[90, "3 months"], [180, "6 months"], [365, "12 months"], [730, "2 years"]])),
      el("button", { class: "btn ghost danger", onclick: async () => {
        if (!(await confirmSheet("Disconnect Strava?", "Synced activities stay on this phone. Your app keys stay too, so reconnecting is one tap.", "Disconnect", "danger"))) return;
        await strava.disconnect(); emit("data"); repaint(root);
      } }, "Disconnect")));
  } else {
    const idIn = el("input", { class: "text-input mono", inputmode: "numeric", placeholder: "12345", value: c.clientId || "", autocomplete: "off" });
    const secretIn = el("input", { class: "text-input mono", type: "password", placeholder: "40-character secret", value: c.clientSecret || "", autocomplete: "off" });
    const codeIn = el("input", { class: "text-input mono", placeholder: "Paste the code (or the whole link)", autocomplete: "off" });
    const site = location.origin + location.pathname;
    sec.appendChild(el("div", { class: "card" },
      el("p", { class: "muted small" }, "Pulls every run, walk, ride and row your watch sends to Strava, with heart rate, splits and laps, so each run gets graded against the plan."),
      details("Set up the connection (one time, ~3 min)",
        el("ol", { class: "steps" },
          el("li", {}, "In Safari, open ", el("a", { href: "https://www.strava.com/settings/api", target: "_blank", rel: "noopener" }, "strava.com/settings/api"), " and create an app."),
          el("li", {}, "Application name: ", el("code", {}, "Workout (personal)"), ". Category: Training. Website: ", el("code", {}, site), "."),
          el("li", {}, "Authorization Callback Domain: ", el("code", {}, location.hostname), "."),
          el("li", {}, "Copy the Client ID and Client Secret into the boxes below, then tap Connect and approve."),
          el("li", {}, "If Strava sends you back to Safari instead of this app, Safari shows a code: copy it and paste it in “Finish connecting”."))),
      field("Client ID", idIn), field("Client Secret", secretIn, "Stays on this phone only — never in a backup file."),
      el("button", { class: "btn accent full", onclick: async () => {
        if (!idIn.value.trim() || !secretIn.value.trim()) { toast("Add both the Client ID and Secret"); return; }
        await strava.saveCredentials(idIn.value, secretIn.value);
        location.href = await strava.authorizeUrl();
      } }, "Connect Strava"),
      field("Finish connecting", codeIn),
      el("button", { class: "btn outline full", onclick: async () => {
        const t = codeIn.value.trim();
        if (!t) { toast("Paste the code first"); return; }
        const code = (t.match(/[?&]code=([^&\s#]+)/) || [])[1] || t;
        const scope = decodeURIComponent((t.match(/[?&]scope=([^&\s#]+)/) || [])[1] || "read,activity:read_all");
        try {
          if (idIn.value.trim() && secretIn.value.trim()) await strava.saveCredentials(idIn.value, secretIn.value);
          const athlete = await strava.exchangeCode(code, scope);
          toast(`Strava connected${athlete?.firstname ? ` — hi ${athlete.firstname}` : ""}`);
          await syncStrava(); repaint(root);
        } catch (e) { toast(e.message || "That code didn't work — connect again for a fresh one", 5000); }
      } }, "Finish connecting")));
  }
  sec.appendChild(el("p", { class: "powered" }, "Powered by Strava"));
  return sec;
}

// ── Apple Health ───────────────────────────────────────────────────
async function healthSection() {
  const meta = await kv.get("healthMeta");
  const sec = section("Apple Health");
  sec.id = "health";
  sec.appendChild(el("div", { class: "card" },
    el("p", { class: "small" }, meta ? `Last import ${timeAgo(meta.at)}: ${fmtDay(meta.from)} → ${fmtDay(meta.to)} · ${meta.metrics.join(", ")}.` : "Nothing imported yet."),
    el("p", { class: "muted small" }, "A home-screen app can't read Health directly, so a Shortcut copies your resting HR, HRV, sleep, VO₂ max, weight and steps as text. Run it, then paste here (or on Today)."),
    el("div", { class: "btn-row" },
      el("button", { class: "btn accent", onclick: () => pasteHealth() }, icon("clipboard"), "Paste from clipboard"),
      el("button", { class: "btn outline", onclick: () => manualHealthSheet() }, "Paste manually"),
      el("button", { class: "btn ghost", onclick: () => importHealthFile() }, "From a .txt file")),
    details("Build the “Health → Workout” shortcut (one time, ~10 min)", shortcutGuide())));
  return sec;
}

function shortcutGuide() {
  const find = (type, extra) => el("li", {}, el("strong", {}, `Find Health Samples`), ` → Type: ${type}. Filter: Start Date is in the last ${extra.days} days. Sort: Start Date, Oldest First.${extra.group ? " Group By: Day." : ""}`);
  const rows = [["rhr", "Resting Heart Rate"], ["hrv", "Heart Rate Variability"], ["vo2", "VO2 Max"], ["weight", "Weight"], ["bodyfat", "Body Fat Percentage"], ["lean", "Lean Body Mass"], ["steps", "Steps"], ["energy", "Active Energy"]];
  const textBlock = ["WTH1", ...rows.flatMap(([k, t]) => [`#${k}.date`, `  ⟨${t} › Start Date⟩`, `#${k}.value`, `  ⟨${t} › Value⟩`]),
    "#weight.unit", "  ⟨Weight › Unit⟩", "#sleep.start", "  ⟨Sleep › Start Date⟩", "#sleep.end", "  ⟨Sleep › End Date⟩", "#sleep.value", "  ⟨Sleep › Value⟩"].join("\n");
  return el("div", { class: "guide" },
    el("ol", { class: "steps" },
      el("li", {}, "Shortcuts app → + → name it ", el("strong", {}, "Health → Workout"), "."),
      find("Resting Heart Rate", { days: 45 }),
      find("Heart Rate Variability", { days: 45 }),
      find("VO2 Max", { days: 180 }),
      find("Weight", { days: 180 }),
      find("Body Fat Percentage", { days: 180 }),
      find("Lean Body Mass", { days: 180 }),
      find("Steps", { days: 45, group: true }),
      find("Active Energy", { days: 45, group: true }),
      find("Sleep Analysis", { days: 21 }),
      el("li", {}, "After each Find action, tap its output chip → ", el("strong", {}, "Rename"), " → the type (“Resting Heart Rate”, “Sleep”…), so the next step is easy to read."),
      el("li", {}, el("strong", {}, "Text"), " action, typed exactly as below. Each ⟨…⟩ is a variable: tap it in, pick the property (Start Date, End Date, Value, Unit). For every date, tap the chip → Date Format: ", el("strong", {}, "ISO 8601"), " with time on."),
      el("li", {}, el("strong", {}, "Copy to Clipboard"), " (the Text)."),
      el("li", {}, "Optional: ", el("strong", {}, "Show Notification"), " “Health copied — open Workout and tap Paste”."),
      el("li", {}, "Run it once and allow Health access when asked. Then open Workout → Today → Paste Health.")),
    el("pre", { class: "code" }, textBlock),
    el("p", { class: "muted small" }, "Missing types are fine (no smart scale → skip weight, body fat, lean mass). Run it whenever you open the app; re-importing the same days just refreshes them. ErgData's own Health logging isn't touched."));
}

// ── Training ───────────────────────────────────────────────────────
function trainingSection() {
  return section("Run numbers", el("div", { class: "card form" },
    el("p", { class: "muted small" }, "These drive the coach's targets, the zone charts and every run grade."),
    el("div", { class: "grid2" },
      field("Easy cap (bpm)", num("easyCap", { min: 110, max: 190 })),
      field("Max HR", num("maxHR", { min: 150, max: 220 })),
      field("Threshold low", num("thrLo", { min: 120, max: 200 })),
      field("Threshold high", num("thrHi", { min: 120, max: 210 })),
      field("5K effort low", num("k5Lo", { min: 120, max: 210 })),
      field("5K effort high", num("k5Hi", { min: 120, max: 215 }))),
    el("h4", {}, "Goal race"),
    el("div", { class: "grid2" },
      field("Race", text("raceName")),
      field("Date", el("input", { class: "text-input", type: "date", value: state.settings.raceDate, onchange: async (e) => { await saveSettings({ raceDate: e.target.value }); saved(); } })),
      field("Distance (km)", num("raceKm", { decimal: true, min: 1, max: 50, step: 0.1 })),
      field("Goal time", text("raceGoal", { placeholder: "1:03:00", pattern: /^\d{1,2}:\d{2}(:\d{2})?$/ })),
      field("Hill penalty (s)", num("hillPenaltySec", { min: 0, max: 600 }), "Added to flat projections for Doomsday Hill."))));
}

// ── Strength ───────────────────────────────────────────────────────
function strengthSection(root) {
  const plans = activePlans();
  const names = Object.keys(plans);
  const planName = plans[state.settings.liftPlan] ? state.settings.liftPlan : names[0];
  const days = Object.keys(plans[planName] || {});
  const dayOpts = days.map((d) => [d, d]);
  return section("Lifting", el("div", { class: "card form" },
    names.length ? field("Plan the run schedule uses", select("liftPlan", names.map((n) => [n, n]), () => repaint(root)), "Lift A / Lift B in the run plan start these days.") : el("p", { class: "muted" }, "No plans yet."),
    days.length ? el("div", { class: "grid3" },
      field("Lift A", select("liftDayA", dayOpts)), field("Lift B", select("liftDayB", dayOpts)), field("Extra", select("liftDayC", dayOpts))) : null,
    el("div", { class: "grid2" },
      field("Weight step (lb)", select("weightIncrement", [[2.5, "2.5"], [5, "5"], [10, "10"]])),
      field("Rep step", select("repIncrement", [[1, "1"], [2, "2"]])),
      field("Default RPE", select("defaultRPE", [["", "—"], ...[6, 7, 7.5, 8, 8.5, 9].map((r) => [r, String(r)])])),
      field("Rest adjust", select("restAdjust", [-30, -15, 0, 15, 30, 45, 60].map((v) => [v, v > 0 ? `+${v}s` : v ? `${v}s` : "as planned"])))),
    el("div", { class: "grid2" },
      field("Weekly sets, low", num("muscleTargetLo", { min: 4, max: 30 })),
      field("Weekly sets, high", num("muscleTargetHi", { min: 6, max: 40 }))),
    el("a", { class: "btn outline full", href: "#lift/plans" }, "Edit plans")));
}

// ── Look & feel ────────────────────────────────────────────────────
function feelSection() {
  const swatches = el("div", { class: "swatches", role: "radiogroup", "aria-label": "Theme" }, THEMES.map((t) =>
    el("button", { class: `swatch ${state.settings.theme === t ? "on" : ""}`, "data-theme": t, role: "radio", "aria-checked": String(state.settings.theme === t), "aria-label": t,
      onclick: async (e) => {
        await saveSettings({ theme: t }); applyTheme(t);
        try { localStorage.setItem("wt.theme", t); } catch { /* fine */ }
        e.currentTarget.parentNode.querySelectorAll(".swatch").forEach((n) => { n.classList.toggle("on", n === e.currentTarget); n.setAttribute("aria-checked", String(n === e.currentTarget)); });
      } }, el("span", { class: "sw-paper" }, el("span", { class: "sw-accent" })), el("span", { class: "sw-name" }, t))));
  return section("Look & feel", el("div", { class: "card" }, swatches,
    el("div", { class: "toggle-row" }, onOff("voice", "Voice cues"), onOff("beeps", "Beeps"), onOff("haptic", "Haptics"))));
}

// ── Data ───────────────────────────────────────────────────────────
export async function importSnapshotText(textIn) {
  const snap = JSON.parse(textIn);
  if (!snap.library || !snap.plans) throw new Error("That isn't a snapshot.json (no library or plans).");
  await kv.set("snapshot", snap); state.snapshot = snap;
  const existing = await setsDB.all();
  const keys = new Set(existing.map((s) => `${s.date}|${s.exercise}|${s.setNum || 1}`));
  const add = [];
  for (const r of snap.recentLog || []) {
    if (!r.date || !r.exercise) continue;
    const setNum = r.setNum || 1, k = `${r.date}|${r.exercise}|${setNum}`;
    if (keys.has(k)) continue;
    keys.add(k);
    add.push({ date: r.date, workoutName: r.workoutName || "", exercise: r.exercise, setNum, reps: r.reps || 0, weight: r.weight || 0, rpe: r.rpe || null,
      notes: r.notes || "", synced: 1, fromSnapshot: 1, loggedAt: new Date(`${r.date}T12:00:00`).getTime() });
  }
  if (add.length) await setsDB.bulkAdd(add);
  // Plans: add workbook plans this phone doesn't have; local edits (and local deletions) win.
  state.planEdits ||= {};
  let plans = 0;
  for (const [name, days] of Object.entries(snap.plans || {})) if (!(name in state.planEdits)) { state.planEdits[name] = days; plans++; }
  if (plans) await savePlans();
  emit("data");
  return { sets: add.length, plans };
}

async function dataSection(root) {
  const meta = await kv.get("backupMeta");
  const n = await counts();
  const bw = ((await kv.get("bodyWeights")) || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const snap = state.snapshot;
  const dateIn = el("input", { class: "text-input", type: "date", value: today() });
  const wIn = el("input", { class: "text-input mono", type: "number", inputmode: "decimal", step: "0.1", placeholder: "lb" });
  const sec = section("Your data");
  sec.id = "data";
  sec.appendChild(el("div", { class: "card" },
    el("p", { class: "small" }, `Everything lives in this app: ${fmtNum(n.sets)} sets, ${fmtNum(n.activities)} activities and ${fmtNum(n.health)} Health days on this phone. Nothing needs exporting.`),
    el("h4", {}, "CSV backup"),
    el("p", { class: "muted small" }, "Saves your lifts, activities, Health days, weigh-ins and plans as CSV files that open in Excel or Numbers. Keep a copy in OneDrive now and then."),
    el("p", { class: "small" }, meta ? `Last backup ${timeAgo(meta.at)} (${fmtNum(meta.sets)} sets).` : "No backup yet."),
    el("div", { class: "btn-row" },
      el("button", { class: "btn accent", onclick: async () => { await exportCsvBackup(); repaint(root); } }, "Export CSV backup"),
      el("button", { class: "btn outline", onclick: async () => {
        const files = await pickFile(".csv,text/csv,.zip,application/zip", { multiple: true });
        if (!files?.length) return;
        try { const r = await restoreFromFiles(files); toast(describeRestore(r), 5000); repaint(root); }
        catch (e) { toast(e.message || "Couldn't read those files", 4500); }
      } }, "Restore from CSV")),
    el("p", { class: "muted small" }, "Restoring adds what's missing; nothing already on the phone is duplicated or deleted. It also takes your workbook's Workout Log sheet saved as CSV.")));

  sec.appendChild(el("div", { class: "card" },
    el("h4", {}, "Body weight"),
    el("p", { class: "muted small" }, "Smart-scale weigh-ins come in with Health. Log one by hand here."),
    el("div", { class: "row gap" }, dateIn, wIn, el("button", { class: "btn accent", onclick: async () => {
      const w = parseFloat(wIn.value); if (!(w > 50 && w < 500)) { toast("Enter a weight in lb"); return; }
      const all = ((await kv.get("bodyWeights")) || []).filter((e) => e.date !== dateIn.value);
      all.push({ date: dateIn.value, weight: w });
      await kv.set("bodyWeights", all); emit("data"); toast("Weight saved"); repaint(root);
    } }, "Add")),
    bw.length ? el("div", { class: "list" }, bw.slice(0, 5).map((e) => el("div", { class: "list-row" },
      el("span", { class: "grow" }, `${fmtDay(e.date)} · ${fmtNum(e.weight, 1)} lb`),
      el("button", { class: "link-btn danger", onclick: async () => {
        const all = ((await kv.get("bodyWeights")) || []).filter((x) => x.date !== e.date);
        await kv.set("bodyWeights", all); emit("data"); repaint(root);
      } }, "Delete")))) : null));

  sec.appendChild(details("Bring in older history (one time)",
    el("p", { class: "small" }, "Your history from before this app version is already here. To pull in anything else from Workout_Tracker.xlsx: open it in Excel or Numbers, save the Workout Log sheet as CSV, and use Restore from CSV above. A snapshot.json or a plan file from the old sync tools works too."),
    snap ? el("p", { class: "muted small" }, `Last snapshot: ${fmtDay(String(snap.generated).slice(0, 10))}, ${snap.recentLog?.length || 0} sets.`) : null,
    el("div", { class: "btn-row" },
      el("button", { class: "btn outline", onclick: async () => {
        const f = await pickFile(".json,application/json"); if (!f) return;
        try { const r = await importSnapshotText(await f.text()); toast(`Snapshot loaded · ${r.sets} past sets${r.plans ? ` · ${r.plans} new plans` : ""}`, 3500); repaint(root); }
        catch (e) { toast(e.message || "Couldn't read that file", 4000); }
      } }, "Import snapshot.json"),
      el("button", { class: "btn ghost", onclick: async () => {
        const f = await pickFile(".json,application/json"); if (!f) return;
        try { const r = await importPlansText(await f.text()); toast(`Plans: ${r.added} added · ${r.updated} updated · ${r.deleted} deleted`, 3500); repaint(root); }
        catch (e) { toast(e.message || "Couldn't read that plan file", 4000); }
      } }, "Import a plan file"))));

  sec.appendChild(details("Move to a new phone (full backup file)",
    el("p", { class: "muted small" }, "One .json file with everything, settings included (not your Strava keys). Restoring it on a new phone brings the app back exactly as it was."),
    el("div", { class: "btn-row" },
      el("button", { class: "btn outline", onclick: async () => { await shareOrDownload(JSON.stringify(await exportAll()), `workout_full_backup_${today()}.json`); } }, "Save full backup"),
      el("button", { class: "btn ghost", onclick: async () => {
        const f = await pickFile(".json,application/json"); if (!f) return;
        let b; try { b = JSON.parse(await f.text()); } catch { toast("That file isn't JSON"); return; }
        if (b?.wt !== "backup-v2") { toast("That isn't a Workout full backup"); return; }
        if (!(await confirmSheet("Restore this backup?", `Replaces the sets on this phone with the backup's ${b.sets?.length || 0}, and restores its settings, plans, activities and Health days.`, "Restore", "danger"))) return;
        await importAll(b); toast("Restored — reloading"); setTimeout(() => location.reload(), 800);
      } }, "Restore full backup"))));

  sec.appendChild(el("button", { class: "btn ghost danger full", onclick: async () => {
    if (!(await confirmSheet("Erase everything?", "Deletes every set, activity, Health day, plan and setting on this phone. Export a CSV backup first if unsure.", "Erase", "danger"))) return;
    if (!(await confirmSheet("Really erase?", "This can't be undone.", "Erase everything", "danger"))) return;
    await eraseAll(); try { localStorage.clear(); } catch { /* fine */ }
    location.reload();
  } }, "Erase everything on this phone"));
  return sec;
}

// ── About ──────────────────────────────────────────────────────────
async function aboutSection() {
  let persisted = null;
  try { persisted = await navigator.storage?.persisted?.(); } catch { /* unsupported */ }
  return section("About", el("div", { class: "card" },
    el("p", { class: "small" }, `Workout ${APP_VERSION}. Your data is stored on this phone; coaching is rule-based and runs here too. Strava data is never sent anywhere else.`),
    persisted === false ? el("button", { class: "btn outline", onclick: async () => {
      const ok = await navigator.storage.persist().catch(() => false);
      toast(ok ? "This phone will keep the app's data" : "The browser decides — home-screen apps are kept anyway");
    } }, "Keep data on this phone") : persisted ? el("p", { class: "muted small" }, "Storage is marked persistent.") : null,
    el("a", { href: "https://github.com/andrew-justice/workout/blob/main/docs/SETUP.md", target: "_blank", rel: "noopener" }, "Setup guide")));
}
