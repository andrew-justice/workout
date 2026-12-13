// settings.js — connections (Strava, Health), training numbers, strength setup, look & feel, data.
import { el, toast, emit, timeAgo, fmtDay, pickFile, shareOrDownload, today, confirmSheet, fmtNum, DOW } from "../util.js";
import { state, saveSettings, applyTheme, THEMES, DARK_THEMES, THEME_NAME, activePlans, savePlans } from "../store.js";
import { refreshDerived } from "../derive.js";
import { kv, sets as setsDB, exportAll, importAll, eraseAll, counts } from "../db.js";
import * as strava from "../strava.js";
import { resetPlanCache, PLAN, liftWeekdays } from "../plans/run-plan.js";
import { HYPERTROPHY_PLAN_NAME, LOWER_CORE_PLAN_NAME } from "../plans/lift-plans.js";
import { liftSetupSheet } from "./today.js";
import { syncStrava, pasteHealth, importHealthFile, manualHealthSheet, APP_VERSION } from "../actions.js";
import { exportCsvBackup, restoreFromFiles, describeRestore } from "../backup.js";
import { healthDays, saveHealthValue, METRIC_LABEL, CORE_METRICS } from "../health.js";
import { importPlansText } from "./plans.js";
import { getLocation, setLocation, searchPlaces, refreshForecast } from "../weather.js";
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
      if (ZONE_KEYS.has(key)) { resetPlanCache(); refreshDerived().then((n) => n && emit("data")); }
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
  root.appendChild(await healthSection(root));
  root.appendChild(programSection(root));
  root.appendChild(trainingSection());
  root.appendChild(await weatherSection(root));
  root.appendChild(strengthSection(root));
  root.appendChild(feelSection(root));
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
async function healthSection(root) {
  const meta = await kv.get("healthMeta");
  const vo2s = (await healthDays()).filter((d) => d.vo2 != null).reverse();
  const label = (m) => METRIC_LABEL[m] || m;
  const missing = meta ? CORE_METRICS.filter((m) => !(meta.metrics || []).includes(m)) : [];
  const sec = section("Apple Health");
  sec.id = "health";
  sec.appendChild(el("div", { class: "card" },
    el("p", { class: "small" }, meta ? `Last import ${timeAgo(meta.at)}: ${fmtDay(meta.from)} → ${fmtDay(meta.to)} · ${meta.metrics.map(label).join(", ")}.` : "Nothing imported yet."),
    missing.length ? el("p", { class: "callout warn" }, `Not in the last paste: ${missing.map(label).join(", ")}. Check that type's Find Health Samples action and its lines in the Text action.`) : null,
    meta?.notes?.length ? el("p", { class: "muted small" }, `Import notes: ${meta.notes.join(" · ")}`) : null,
    el("p", { class: "muted small" }, "A home-screen app can't read Health directly, so a Shortcut copies your resting HR, HRV, sleep, steps, active calories and weight as text. Run it, then paste here (or on Today)."),
    el("div", { class: "btn-row" },
      el("button", { class: "btn accent", onclick: () => pasteHealth() }, icon("clipboard"), "Paste from clipboard"),
      el("button", { class: "btn outline", onclick: () => manualHealthSheet() }, "Paste manually"),
      el("button", { class: "btn ghost", onclick: () => importHealthFile() }, "From a .txt file")),
    details("Build the “Health → Workout” shortcut (one time, ~10 min)", shortcutGuide())));

  // Shortcuts' Find Health Samples doesn't offer VO₂ max, so it's typed in.
  const vDate = el("input", { class: "text-input", type: "date", value: today() });
  const vIn = el("input", { class: "text-input mono narrow", type: "number", inputmode: "decimal", step: "0.1", placeholder: "46.0", "aria-label": "VO₂ max (ml/kg/min)" });
  sec.appendChild(el("div", { class: "card", id: "vo2" },
    el("h4", {}, "VO₂ max"),
    el("p", { class: "muted small" }, "Shortcuts can't read VO₂ max, so add it here when your watch updates it: in the Health app, search “Cardio Fitness”. Every week or two is plenty — it feeds the VO₂ max trend in Stats."),
    el("div", { class: "row gap" }, vDate, vIn, el("button", { class: "btn accent", onclick: async () => {
      const v = parseFloat(String(vIn.value).replace(",", "."));
      if (!(v >= 15 && v <= 90)) { toast("Enter VO₂ max in ml/kg/min (15–90)"); return; }
      if (!vDate.value) { toast("Pick a date"); return; }
      await saveHealthValue(vDate.value, "vo2", Math.round(v * 10) / 10);
      emit("data"); toast("VO₂ max saved"); repaint(root);
    } }, "Add")),
    vo2s.length ? el("div", { class: "list" }, vo2s.slice(0, 5).map((d) => el("div", { class: "list-row" },
      el("span", { class: "grow" }, `${fmtDay(d.date)} · ${fmtNum(d.vo2, 1)} ml/kg/min`),
      el("button", { class: "link-btn danger", onclick: async () => { await saveHealthValue(d.date, "vo2", null); emit("data"); repaint(root); } }, "Delete")))) : null));
  const needOpts = [420, 435, 450, 465, 480, 495, 510, 525, 540].map((m) => [m, `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`]);
  sec.appendChild(el("div", { class: "card form", id: "you" },
    el("h4", {}, "You and your sleep"),
    el("p", { class: "muted small" }, "Birth year and sex turn VO₂ max into a fitness age (against the HUNT study's averages for your age). Sleep need is your baseline; hard days and recent short nights add to it. All of this stays on this phone."),
    el("div", { class: "grid2" },
      field("Birth year", num("birthYear", { min: 1920, max: 2015 })),
      field("Sex, for the age norms", select("sex", [["", "—"], ["male", "Male"], ["female", "Female"]]))),
    field("Baseline sleep need", select("sleepNeed", needOpts), "8:00 suits most adults in training; lower it if you wake rested on less.")));
  return sec;
}

function shortcutGuide() {
  // [key, name in Shortcuts' Type list, days, group by day, note] — Shortcuts' names, not always the Health app's.
  const TYPES = [
    ["rhr", "Resting Heart Rate", 45], ["hrv", "Heart Rate Variability", 45],
    ["steps", "Steps", 45, true], ["energy", "Active Calories", 45, true, "the Health app calls it Active Energy"],
    ["weight", "Weight", 180, false, "skip without a scale"], ["bodyfat", "Body Fat Percentage", 180, false, "optional"], ["lean", "Lean Body Mass", 180, false, "optional"],
    ["resp", "Respiratory Rate", 14, false, "optional: an early sign of getting sick"], ["wtemp", "Wrist Temperature", 14, false, "optional, if your list has it"],
    ["hrr", "Cardio Recovery", 90, false, "optional, if your list has it"],
  ];
  const lines = ["WTH1"];
  for (const [k, t] of TYPES) {
    lines.push(`#${k}.date`, `⟨${t} › Start Date⟩`, `#${k}.value`, `⟨${t} › Value⟩`);
    if (k === "weight") lines.push("#weight.unit", "⟨Weight › Unit⟩");
  }
  lines.push("#sleep.start", "⟨Sleep › Start Date⟩", "#sleep.end", "⟨Sleep › End Date⟩", "#sleep.value", "⟨Sleep › Value⟩");
  return el("div", { class: "guide" },
    el("ol", { class: "steps" },
      el("li", {}, "iPhone Settings → Apps → Shortcuts → Advanced → turn on ", el("strong", {}, "Allow Sharing Large Amounts of Data"), ". Without it iOS refuses to hand over weeks of Health samples."),
      el("li", {}, "Shortcuts app → + → name it ", el("strong", {}, "Health → Workout"), "."),
      el("li", {}, "Add a ", el("strong", {}, "Find Health Samples"), " action for each type below — tap Type and use the search box. Change “Start Date is today” to ", el("strong", {}, "is in the last"), " and the days shown. Leave Sort and Limit as they are.",
        el("ul", {}, [...TYPES, ["sleep", "Sleep", 21, false, "not “Sleep Analysis”"]].map(([, t, days, group, note]) =>
          el("li", {}, el("strong", {}, t), ` — last ${days} days${group ? ", Group By: Day" : ""}${note ? ` (${note})` : ""}`)))),
      el("li", {}, "Add one ", el("strong", {}, "Text"), " action and type the lines below. Each ⟨…⟩ is a variable: put the cursor there → ", el("strong", {}, "Select Variable"), " → tap that type's Find action → tap the new chip → pick the property (Start Date, End Date, Value, Unit). On each date chip choose Date Format → ", el("strong", {}, "ISO 8601"), " and turn its time on. Renaming each chip to its type (tap it → Rename) keeps them apart."),
      el("li", {}, el("strong", {}, "Copy to Clipboard"), " (the Text)."),
      el("li", {}, "Optional: ", el("strong", {}, "Show Notification"), " “Health copied — open Workout and tap Paste”."),
      el("li", {}, "Run it once and turn on every type when Health asks. Then open Workout → Today → Paste Health. This card then lists anything that didn't come through.")),
    el("pre", { class: "code" }, lines.join("\n")),
    el("p", { class: "muted small" }, "VO₂ max isn't in Shortcuts' list — use the VO₂ max box below. Leave out any type you don't record, with its lines. Re-importing the same days just refreshes them. ErgData's own Health logging isn't touched."),
    el("p", { class: "muted small" }, "A ring and a watch: an Oura ring sends sleep, steps and active calories to Health but not resting HR or HRV, which come from the Apple Watch. Overlapping sleep from both is merged, not added. For steps and active calories, let one device write them (Health → your profile → Apps → Oura) so they aren't counted twice."));
}

// ── Training ───────────────────────────────────────────────────────
// ── Program ────────────────────────────────────────────────────────
function programSection(root) {
  const s = state.settings, lifting = s.program === "lift";
  const plans = activePlans(), names = Object.keys(plans);
  const seg = (v, label) => el("button", { class: `chip ${s.program === v || (v === "run" && !lifting) ? "on" : ""}`, role: "radio", "aria-checked": String(v === "lift" ? lifting : !lifting),
    onclick: async () => {
      if ((v === "lift") === lifting) return;
      if (v === "lift") { liftSetupSheet({ plan: plans[LOWER_CORE_PLAN_NAME] || !plans[s.liftPlan] ? LOWER_CORE_PLAN_NAME : s.liftPlan, onDone: () => repaint(root) }); return; }
      // Back to the run plan: its lift days are written for the upper-body plan.
      const patch = { program: "run" };
      if (s.liftPlan === LOWER_CORE_PLAN_NAME && plans[HYPERTROPHY_PLAN_NAME]) patch.liftPlan = HYPERTROPHY_PLAN_NAME;
      await saveSettings(patch); await kv.set("setup", { program: "run", at: Date.now() });
      resetPlanCache(); emit("data"); saved(); repaint(root);
    } }, label);
  const card = el("div", { class: "card form" },
    el("div", { class: "chips-row seg", role: "radiogroup", "aria-label": "Program" }, seg("run", "Run plan + lifts"), seg("lift", "Lifting only")),
    el("p", { class: "muted small" }, lifting
      ? "Today follows the lift plan on the days below; no runs are prescribed. Recovery comes from Apple Health (sleep, resting HR, HRV). Runs and walks count toward load if Strava is connected."
      : `Today follows ${PLAN.name}. Its lift days start the plan chosen under Lifting.`));
  if (lifting) {
    const days = liftWeekdays(s);
    const chips = el("div", { class: "chips-row day-chips", role: "group", "aria-label": "Lift days" }, DOW.map((name, i) =>
      el("button", { class: `chip ${days.includes(i) ? "on" : ""}`, "aria-pressed": String(days.includes(i)), onclick: async () => {
        const next = days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort((a, b) => a - b);
        if (next.length < 2) { toast("Keep at least two lift days"); return; }
        await saveSettings({ liftDays: next }); resetPlanCache(); emit("data"); saved(); repaint(root);
      } }, name)));
    const startIn = el("input", { class: "text-input", type: "date", value: s.programStart || today(), onchange: async (e) => {
      if (!e.target.value) { e.target.value = s.programStart || today(); return; }
      await saveSettings({ programStart: e.target.value }); resetPlanCache(); emit("data"); saved();
    } });
    card.appendChild(field("Lift plan", select("liftPlan", names.map((n) => [n, n]), () => { resetPlanCache(); emit("data"); repaint(root); }), "Its days run in order on the days you lift."));
    card.appendChild(el("p", { class: "sub-label" }, "Lift days"));
    card.appendChild(chips);
    card.appendChild(field("Started", startIn, "Week 1 is the week this date falls in: two sets while you find your weights. Every fourth week after it is a two-set down week."));
  }
  const goalIn = el("input", { class: "text-input mono narrow", type: "number", inputmode: "numeric", step: "500", min: "0", max: "40000", value: s.stepGoal ? String(s.stepGoal) : "", placeholder: "Off",
    onchange: async (e) => { const v = Math.round(+e.target.value || 0); await saveSettings({ stepGoal: v > 0 ? Math.min(40000, v) : 0 }); emit("data"); saved(); } });
  card.appendChild(field("Daily step goal", goalIn, "Steps come from Apple Health. Blank hides the Steps card."));
  const sec = section("Program", card);
  sec.id = "program";
  return sec;
}

// ── Training ───────────────────────────────────────────────────────
function trainingSection() {
  const lifting = state.settings.program === "lift";
  return section(lifting ? "Heart rate" : "Run numbers", el("div", { class: "card form" },
    el("p", { class: "muted small" }, lifting ? "Max HR sets the strain and load numbers; the rest grade any runs you record." : "These drive the coach's targets, the zone charts and every run grade."),
    el("div", { class: "grid2" },
      field("Easy cap (bpm)", num("easyCap", { min: 110, max: 190 })),
      field("Max HR", num("maxHR", { min: 150, max: 220 })),
      field("Threshold low", num("thrLo", { min: 120, max: 200 })),
      field("Threshold high", num("thrHi", { min: 120, max: 210 })),
      field("5K effort low", num("k5Lo", { min: 120, max: 210 })),
      field("5K effort high", num("k5Hi", { min: 120, max: 215 }))),
    lifting ? null : el("h4", {}, "Goal race"),
    lifting ? null : el("div", { class: "grid2" },
      field("Race", text("raceName")),
      field("Date", el("input", { class: "text-input", type: "date", value: state.settings.raceDate, onchange: async (e) => { await saveSettings({ raceDate: e.target.value }); saved(); } })),
      field("Distance (km)", num("raceKm", { decimal: true, min: 1, max: 50, step: 0.1 })),
      field("Goal time", text("raceGoal", { placeholder: "1:03:00", pattern: /^\d{1,2}:\d{2}(:\d{2})?$/ })),
      field("Hill penalty (s)", num("hillPenaltySec", { min: 0, max: 600 }), "Added to flat projections for Doomsday Hill."))));
}

// ── Weather ────────────────────────────────────────────────────────
async function weatherSection(root) {
  const loc = await getLocation();
  const done = async (place) => {
    await setLocation(place);
    const fc = await refreshForecast({ force: true });
    toast(fc ? `Forecasts for ${place.name}` : "Saved. The forecast will load when you're online.", 2500);
    emit("data"); repaint(root);
  };
  const q = el("input", { class: "text-input", placeholder: "Town or ZIP code", "aria-label": "Town or ZIP code", enterkeyhint: "search" });
  const results = el("div", { class: "place-results" });
  const search = async () => {
    const v = q.value.trim();
    if (v.length < 2) { toast("Type a town or ZIP code"); return; }
    results.textContent = "Searching…";
    try {
      const found = await searchPlaces(v);
      results.textContent = "";
      if (!found.length) results.appendChild(el("p", { class: "muted small" }, "Nothing found. Try the town's full name."));
      for (const p of found) results.appendChild(el("button", { class: "btn outline full place-btn", onclick: () => done(p) }, p.name));
    } catch (e) { results.textContent = ""; toast(navigator.onLine === false ? "You're offline" : e.message || "Search failed"); }
  };
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  const here = () => {
    if (!navigator.geolocation) { toast("This browser can't share location"); return; }
    navigator.geolocation.getCurrentPosition((pos) => done({ name: "Your location", lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => toast(err.code === 1 ? "Location is turned off for this app. Search for a town instead." : "Couldn't get your location"), { timeout: 15000, maximumAge: 3600000 });
  };
  return section("Weather", el("div", { class: "card form" },
    el("p", { class: "muted small" }, "Today checks the forecast for your planned runs. When ice, snow, a storm, heavy rain or a dangerous wind chill lines up with your usual run time, it offers the BikeErg or a drier day that week. The place you pick stays on this phone; only its coordinates go to Open-Meteo, rounded to about a kilometer."),
    el("div", { class: "row gap wrap place-now" }, el("span", { class: "grow" }, loc ? el("strong", {}, loc.name) : el("span", { class: "muted" }, "No place set: weather checks are off")),
      loc ? el("button", { class: "btn ghost small", onclick: async () => { await setLocation(null); emit("data"); repaint(root); } }, "Clear") : null),
    el("div", { class: "row gap" }, q, el("button", { class: "btn outline", onclick: search }, "Search")),
    results,
    el("button", { class: "btn outline full", onclick: here }, "Use my location"),
    el("p", { class: "muted small" }, "Forecasts: ", el("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener" }, "Open-Meteo"), " (CC BY 4.0).")));
}

// ── Strength ───────────────────────────────────────────────────────
function strengthSection(root) {
  const lifting = state.settings.program === "lift";
  const plans = activePlans();
  const names = Object.keys(plans);
  const planName = plans[state.settings.liftPlan] ? state.settings.liftPlan : names[0];
  const days = Object.keys(plans[planName] || {});
  const dayOpts = days.map((d) => [d, d]);
  return section("Lifting", el("div", { class: "card form" },
    lifting ? null : names.length ? field("Plan the run schedule uses", select("liftPlan", names.map((n) => [n, n]), () => repaint(root)), "Lift A / Lift B in the run plan start these days.") : el("p", { class: "muted" }, "No plans yet."),
    !lifting && days.length ? el("div", { class: "grid3" },
      field("Lift A", select("liftDayA", dayOpts)), field("Lift B", select("liftDayB", dayOpts)), field("Extra", select("liftDayC", dayOpts))) : null,
    el("div", { class: "grid2" },
      field("Weight step (lb)", select("weightIncrement", [[2.5, "2.5"], [5, "5"], [10, "10"]])),
      field("Rep step", select("repIncrement", [[1, "1"], [2, "2"]])),
      field("Default RPE", select("defaultRPE", [["", "—"], ...[6, 7, 7.5, 8, 8.5, 9].map((r) => [r, String(r)])])),
      field("Rest adjust", select("restAdjust", [-30, -15, 0, 15, 30, 45, 60].map((v) => [v, v > 0 ? `+${v}s` : v ? `${v}s` : "as planned"])))),
    el("div", { class: "grid2" },
      field("Weekly sets, low", num("muscleTargetLo", { min: 4, max: 30 })),
      field("Weekly sets, high", num("muscleTargetHi", { min: 6, max: 40 }))),
    el("h4", {}, "Readiness"),
    el("p", { class: "muted small" }, "On a Go easy day the logger drops one set per exercise and holds the weights; on a Recover day it caps exercises at 2 sets, about 10% lighter. The session has a switch back to the full workout."),
    el("div", { class: "toggle-row" }, onOff("readyLifts", "Trim lifts on low-readiness days")),
    el("h4", {}, "Equipment"),
    el("p", { class: "muted small" }, "Targets land on weights your gear can be set to (lb). At the top setting they switch to more reps, slower lowering or pauses."),
    el("p", { class: "sub-label" }, "Dumbbells (lb)"),
    el("div", { class: "grid3" },
      field("From", num("equipDbMin", { decimal: true, min: 1, max: 200, step: 0.5 })),
      field("To", num("equipDbMax", { decimal: true, min: 1, max: 300, step: 0.5 })),
      field("Step", num("equipDbStep", { decimal: true, min: 0.5, max: 50, step: 0.5 }))),
    el("p", { class: "sub-label" }, "Barbell and curl bar (lb)"),
    el("div", { class: "grid3" },
      field("From", num("equipBbMin", { decimal: true, min: 1, max: 200, step: 0.5 })),
      field("To", num("equipBbMax", { decimal: true, min: 1, max: 600, step: 0.5 })),
      field("Step", num("equipBbStep", { decimal: true, min: 0.5, max: 50, step: 0.5 }))),
    field("Kettlebell settings", text("equipKb", { placeholder: "8, 12, 20, 25, 30, 35, 40", pattern: /^[\d.,\s]*$/ }), "Every weight it can be set to, separated by commas."),
    el("a", { class: "btn outline full", href: "#lift/plans" }, "Edit plans")));
}

// ── Look & feel ────────────────────────────────────────────────────
function feelSection(root) {
  const cur = state.settings.theme;
  const name = (t) => (THEME_NAME[t] || t).replace(/^./, (c) => c.toUpperCase());
  const pick = async (patch) => { await saveSettings(patch); applyTheme(); repaint(root); };
  const swatch = (t) => el("button", { class: `swatch ${cur === t ? "on" : ""}`, "data-theme": t, role: "radio", "aria-checked": String(cur === t), "aria-label": name(t),
    onclick: () => pick({ theme: t }) }, el("span", { class: "sw-paper" }, el("span", { class: "sw-accent" })), el("span", { class: "sw-name" }, name(t)));
  const light = THEMES.filter((t) => !DARK_THEMES.has(t)), dark = THEMES.filter((t) => DARK_THEMES.has(t));
  const autoBtn = el("button", { class: `swatch ${cur === "auto" ? "on" : ""}`, role: "radio", "aria-checked": String(cur === "auto"), "aria-label": "Auto: follow the iPhone's Dark Mode",
    onclick: () => pick({ theme: "auto" }) },
    el("span", { class: "sw-paper sw-auto" }, el("span", { class: "sw-half", "data-theme": state.settings.themeDay }), el("span", { class: "sw-half", "data-theme": state.settings.themeNight })),
    el("span", { class: "sw-name" }, "Auto"));
  const pair = cur === "auto" ? el("div", { class: "grid2" },
    field("Day", el("select", { class: "select", onchange: (e) => pick({ themeDay: e.target.value }) }, light.map((t) => el("option", { value: t, selected: state.settings.themeDay === t }, name(t))))),
    field("Night", el("select", { class: "select", onchange: (e) => pick({ themeNight: e.target.value }) }, dark.map((t) => el("option", { value: t, selected: state.settings.themeNight === t }, name(t)))))) : null;
  return section("Look & feel", el("div", { class: "card" },
    el("div", { class: "swatches", role: "radiogroup", "aria-label": "Theme" },
      el("span", { class: "sw-group" }, "Light"), ...light.map(swatch),
      el("span", { class: "sw-group" }, "Dark"), ...dark.map(swatch),
      el("span", { class: "sw-group" }, "Follow the iPhone"), autoBtn),
    pair,
    cur === "auto" ? el("p", { class: "muted small" }, "Switches with the iPhone's Dark Mode (Settings → Display & Brightness → Automatic).") : null,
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
  const meta = await kv.get("backupMeta"), full = await kv.get("backupFull");
  const n = await counts();
  const bw = ((await kv.get("bodyWeights")) || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const snap = state.snapshot;
  const dateIn = el("input", { class: "text-input", type: "date", value: today() });
  const wIn = el("input", { class: "text-input mono narrow", type: "number", inputmode: "decimal", step: "0.1", placeholder: "lb" });
  const sec = section("Your data");
  sec.id = "data";
  sec.appendChild(el("div", { class: "card" },
    el("p", { class: "small" }, `Everything lives in this app: ${fmtNum(n.sets)} sets, ${fmtNum(n.activities)} activities and ${fmtNum(n.health)} Health days on this phone. Nothing needs exporting.`),
    el("h4", {}, "CSV backup"),
    el("p", { class: "muted small" }, "Saves your lifts, activities, Health days, weigh-ins, measurements, plans, journal and experiments as CSV files that open in Excel or Numbers. Keep a copy in OneDrive now and then. Progress photos export from the Body page."),
    el("p", { class: "small" }, meta ? `Last CSV backup ${timeAgo(meta.at)} (${fmtNum(meta.sets)} sets).` : "No CSV backup yet."),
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
    full ? el("p", { class: "small" }, `Last full backup ${timeAgo(full.at)}.`) : null,
    el("div", { class: "btn-row" },
      el("button", { class: "btn outline", onclick: async () => {
        await shareOrDownload(JSON.stringify(await exportAll()), `workout_full_backup_${today()}.json`);
        await kv.set("backupFull", { at: Date.now(), sets: n.sets }); repaint(root);
      } }, "Save full backup"),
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
