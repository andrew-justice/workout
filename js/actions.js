// actions.js — the three data pipes, with UI feedback, shared by Today, Settings and the top bar:
//   Strava  → in-app sync over OAuth
//   Health  → text the iOS Shortcut copies to the clipboard
//   Archive → one JSON bundle for pwa_sync.py to file into Workout_Tracker.xlsx
import { el, toast, emit, shareOrDownload, today, pickFile, sheet, csvEscape, mi, ft, round, timeAgo } from "./util.js";
import { kv, sets as setsDB, activities as actDB, health as healthDB } from "./db.js";
import { state } from "./store.js";
import * as strava from "./strava.js";
import { importHealthText } from "./health.js";

export const APP_VERSION = "2.0.0";

// ── Strava ─────────────────────────────────────────────────────────
let busy = false;
export const syncing = () => busy;

export async function syncStrava({ full = false, silent = false } = {}) {
  if (busy) return null;
  if (!(await strava.isConnected())) {
    if (!silent) { toast("Connect Strava in Settings first"); location.hash = "#settings"; }
    return null;
  }
  busy = true; emit("sync", true);
  try {
    const r = await strava.sync({ full, onProgress: (m) => { if (!silent) toast(m, 6000); } });
    emit("data");
    if (!silent || r.added) toast(r.added ? `Strava: ${r.added} new activit${r.added === 1 ? "y" : "ies"}` : "Strava: up to date");
    return r;
  } catch (e) {
    if (!silent) toast(e.message || "Strava sync failed", 5000);
    return null;
  } finally { busy = false; emit("sync", false); }
}

/** Auto-sync when the app opens or comes back to the foreground, at most every 30 min. */
export async function maybeAutoSync() {
  const c = await strava.getCfg();
  if (!c.refreshToken || !navigator.onLine) return;
  if (c.lastSyncAt && Date.now() - c.lastSyncAt < 30 * 60 * 1000) return;
  await syncStrava({ silent: true });
}

// ── Apple Health ───────────────────────────────────────────────────
async function doHealthImport(text) {
  try {
    const meta = await importHealthText(text);
    emit("data");
    toast(`Health: ${meta.days} days imported (${meta.metrics.join(", ")})`, 3500);
    if (meta.notes?.length) console.warn("[health]", meta.notes);
    return meta;
  } catch (e) { toast(e.message || "Couldn't read that Health text", 4500); return null; }
}

/** Read what the "Health → Workout" shortcut copied. Falls back to a paste box. */
export async function pasteHealth() {
  let text = "";
  try { text = await navigator.clipboard.readText(); } catch { /* denied or unsupported: use the box */ }
  if (text && /^\s*WTH1/im.test(text)) return doHealthImport(text);
  return manualHealthSheet(text && !/WTH1/i.test(text) ? "" : text);
}

export function manualHealthSheet(prefill = "") {
  const ta = el("textarea", { class: "notes-input mono small", rows: 8, placeholder: "WTH1\n#rhr.date\n…", value: prefill });
  return new Promise((resolve) => {
    sheet("Paste Health data", el("div", {},
      el("p", { class: "muted small" }, "Run the “Health → Workout” shortcut, then long-press here and Paste."), ta), {
      actions: [{ label: "Cancel", kind: "ghost", onClick: () => resolve(null) },
        { label: "Import", kind: "accent", onClick: async () => { resolve(await doHealthImport(ta.value)); } }],
      onClose: () => resolve(null),
    });
    setTimeout(() => ta.focus(), 60);
  });
}

export async function importHealthFile() {
  const f = await pickFile(".txt,text/plain");
  return f ? doHealthImport(await f.text()) : null;
}

// ── Archive (workbook) ─────────────────────────────────────────────
function actRow(a) {
  const secPerMi = a.distance > 0 && a.moving > 0 ? a.moving / mi(a.distance) : null;
  return {
    id: a.id, date: a.date, start: a.start, name: a.name, sport: a.sport,
    distanceMi: round(mi(a.distance), 2), movingMin: round(a.moving / 60, 1), elapsedMin: round(a.elapsed / 60, 1),
    paceSecPerMi: secPerMi && secPerMi < 3600 ? Math.round(secPerMi) : null,
    avgHr: a.avgHr != null ? Math.round(a.avgHr) : null, maxHr: a.maxHr != null ? Math.round(a.maxHr) : null,
    elevFt: Math.round(ft(a.elev)), suffer: a.suffer ?? null, calories: a.calories ?? null, device: a.device || "",
  };
}
const setRow = (s) => ({ date: s.date, workoutName: s.workoutName || "", exercise: s.exercise, setNum: s.setNum || 1,
  reps: +s.reps || 0, weight: +s.weight || 0, rpe: s.rpe === "" || s.rpe == null ? null : +s.rpe, notes: s.notes || "" });

/** What the next archive will carry. */
export async function archivePending({ everything = false } = {}) {
  const meta = (await kv.get("archiveMeta")) || {};
  const since = everything ? 0 : meta.at || 0;
  const [allSets, bw, days, acts, dirty] = await Promise.all([setsDB.all(), kv.get("bodyWeights"), healthDB.all(), actDB.all(), kv.get("plansDirty")]);
  const sets = allSets.filter((s) => !s.fromSnapshot && (everything || !s.synced) && (+s.reps > 0 || +s.weight > 0));
  return {
    meta, sets,
    bodyWeights: (bw || []).filter((e) => everything || !e.synced),
    health: days.filter((d) => (d.importedAt || 0) > since),
    activities: acts.filter((a) => Math.max(a.syncedAt || 0, a.detailAt || 0) > since),
    plansDirty: !!dirty,
  };
}

export async function exportArchive({ everything = false } = {}) {
  const p = await archivePending({ everything });
  if (!p.sets.length && !p.bodyWeights.length && !p.health.length && !p.activities.length && !p.plansDirty) {
    toast("Nothing new to archive"); return null;
  }
  const bundle = {
    wt: "archive-v1", exported: new Date().toISOString(), app: `workout-pwa ${APP_VERSION}`,
    sets: p.sets.sort((a, b) => (a.date + a.exercise + (a.loggedAt || 0)).localeCompare(b.date + b.exercise + (b.loggedAt || 0))).map(setRow),
    bodyWeights: p.bodyWeights.map((e) => ({ date: e.date, weight: +e.weight || null, bodyFat: e.bodyFat ?? null })),
    health: p.health.map(({ importedAt, ...d }) => d),
    activities: p.activities.map(actRow),
    ...(p.plansDirty || everything ? { plans: state.planEdits || {} } : {}),
  };
  // Pretty-printed on purpose: an older pwa_sync.py (CSV-only) then refuses the file instead of filing it empty.
  const r = await shareOrDownload(JSON.stringify(bundle, null, 1), `pwa_archive_${today()}.json`);
  if (r === "cancelled") return null;
  if (p.sets.length) await setsDB.bulkPut(p.sets.map((s) => ({ ...s, synced: 1 })));
  if (p.bodyWeights.length) {
    const all = (await kv.get("bodyWeights")) || [];
    await kv.set("bodyWeights", all.map((e) => ({ ...e, synced: 1 })));
  }
  await kv.set("archiveMeta", { at: Date.now(), sets: bundle.sets.length, health: bundle.health.length, activities: bundle.activities.length });
  await kv.set("plansDirty", false);
  emit("data");
  toast("Save it to OneDrive → Workout Tracker → pwa_inbox, then run Sync Workout", 5000);
  return bundle;
}

/** The v1 CSV format, for an older pwa_sync.py. */
export async function exportCsv() {
  const all = await setsDB.all();
  const rows = all.filter((s) => !s.synced && !s.fromSnapshot);
  if (!rows.length) { toast("No unsynced sets"); return; }
  rows.sort((a, b) => (a.date + a.exercise + (a.loggedAt || 0)).localeCompare(b.date + b.exercise + (b.loggedAt || 0)));
  const lines = ["Date,Workout Name,Exercise,Set #,Reps,Weight (lbs),RPE,Notes",
    ...rows.map((s) => [s.date, csvEscape(s.workoutName), csvEscape(s.exercise), s.setNum, s.reps, s.weight, s.rpe || "", csvEscape(s.notes || "")].join(","))];
  const r = await shareOrDownload(lines.join("\n"), `pwa_export_${today()}_${rows.length}sets.csv`, "text/csv");
  if (r === "cancelled") return;
  await setsDB.bulkPut(rows.map((s) => ({ ...s, synced: 1 })));
  emit("data");
  toast(`Exported ${rows.length} sets`);
}

/** One-line status for the sync row. */
export async function pipeStatus(data) {
  const c = data.strava || {};
  const p = await archivePending();
  const pending = p.sets.length;
  return {
    strava: c.refreshToken ? { ok: true, text: `Synced ${timeAgo(c.lastSyncAt)}` } : { ok: false, text: "Not connected" },
    health: data.healthMeta ? { ok: data.healthMeta.to >= today() || Date.now() - data.healthMeta.at < 20 * 3600 * 1000, text: `Through ${data.healthMeta.to.slice(5).replace("-", "/")}` } : { ok: false, text: "Not imported" },
    archive: { ok: !pending && !p.plansDirty, text: pending ? `${pending} set${pending > 1 ? "s" : ""} to archive` : p.plansDirty ? "Plan edits to archive" : data.archiveMeta ? `Archived ${timeAgo(data.archiveMeta.at)}` : "Up to date" },
  };
}
