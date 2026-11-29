// actions.js — the two data pipes, with UI feedback, shared by Today, Settings and the top bar:
//   Strava → in-app sync over OAuth
//   Health → text the iOS Shortcut copies to the clipboard
// Everything is stored in the app; backup.js has the optional CSV backup.
import { el, toast, emit, today, pickFile, sheet, timeAgo } from "./util.js";
import * as strava from "./strava.js";
import { importHealthText, METRIC_LABEL } from "./health.js";
import { refreshDerived } from "./derive.js";

export const APP_VERSION = "2.3.0";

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
    await refreshDerived().catch((e) => console.warn("[derive]", e));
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
    await refreshDerived().catch(() => 0); // resting HR feeds the load numbers
    emit("data");
    toast(`Health: ${meta.days} days imported (${meta.metrics.map((m) => METRIC_LABEL[m] || m).join(", ")})${meta.notes?.length ? " — details in Settings" : ""}`, meta.notes?.length ? 5000 : 3500);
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

/** One-line status for the data rows on Today. */
export async function pipeStatus(data) {
  const c = data.strava || {};
  return {
    strava: c.refreshToken ? { ok: true, text: `Synced ${timeAgo(c.lastSyncAt)}` } : { ok: false, text: "Not connected" },
    health: data.healthMeta ? { ok: data.healthMeta.to >= today() || Date.now() - data.healthMeta.at < 20 * 3600 * 1000, text: `Through ${data.healthMeta.to.slice(5).replace("-", "/")}` } : { ok: false, text: "Not imported" },
  };
}
