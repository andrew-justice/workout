// strava.js — direct, in-browser Strava sync (no server).
// Andrew creates a personal Strava API app once and pastes its Client ID + Secret in
// Settings; both stay in this phone's storage only. OAuth: authorize → redirect back
// here with ?code → exchange for tokens → refresh every 6 h (refresh tokens rotate).

import { kv, activities as actDB, streams as streamDB } from "./db.js";
import { state } from "./store.js";

const AUTH_URL = "https://www.strava.com/oauth/authorize";
const TOKEN_URLS = ["https://www.strava.com/api/v3/oauth/token", "https://www.strava.com/oauth/token"];
const API_BASES = ["https://www.strava.com/api/v3", "https://api-v3.strava.com"];
const STATE_TAG = "wt-strava";
export const RUN_SPORTS = new Set(["Run", "TrailRun", "VirtualRun"]);

export class StravaError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

export async function getCfg() { return (await kv.get("strava")) || {}; }
async function setCfg(patch) { const c = { ...(await getCfg()), ...patch }; await kv.set("strava", c); return c; }

export async function saveCredentials(clientId, clientSecret) {
  await setCfg({ clientId: String(clientId).trim(), clientSecret: String(clientSecret).trim() });
}
export async function isConnected() { const c = await getCfg(); return !!c.refreshToken; }

export function redirectUri() { return location.origin + location.pathname; }

export async function authorizeUrl() {
  const c = await getCfg();
  if (!c.clientId) throw new StravaError("Add your Strava Client ID first.");
  const q = new URLSearchParams({
    client_id: c.clientId, response_type: "code", redirect_uri: redirectUri(),
    approval_prompt: "auto", scope: "read,activity:read_all", state: STATE_TAG,
  });
  return `${AUTH_URL}?${q}`;
}

async function tokenRequest(params) {
  let lastErr;
  for (const url of TOKEN_URLS) {
    try {
      const res = await fetch(url, { method: "POST", body: new URLSearchParams(params) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new StravaError(data.message ? `Strava: ${data.message}` : `Strava token error ${res.status}`, res.status);
      return data;
    } catch (e) {
      lastErr = e;
      if (e instanceof StravaError && e.status && e.status < 500) throw e; // a real "no", don't retry elsewhere
    }
  }
  throw lastErr instanceof StravaError ? lastErr
    : new StravaError("Couldn't reach Strava from the app (network or browser block). Check your connection and try again.");
}

function saveTokens(t, extra = {}) {
  return setCfg({
    accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: t.expires_at,
    scope: t.scope || extra.scope, ...(t.athlete ? { athlete: { id: t.athlete.id, firstname: t.athlete.firstname, lastname: t.athlete.lastname } } : {}),
    ...extra,
  });
}

export async function exchangeCode(code, scope) {
  const c = await getCfg();
  if (!c.clientId || !c.clientSecret) throw new StravaError("Add your Client ID and Secret first.");
  const t = await tokenRequest({ client_id: c.clientId, client_secret: c.clientSecret, code, grant_type: "authorization_code" });
  if (scope && !/activity:read/.test(scope)) throw new StravaError("Strava didn't grant activity access. Connect again and leave the activity box checked.");
  await saveTokens(t, { connectedAt: Date.now(), scope });
  return t.athlete;
}

/** Called once at startup. Returns null, {connected}, {error}, or {code} (when this storage context can't finish). */
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (q.get("state") !== STATE_TAG) return null;
  const code = q.get("code"), err = q.get("error"), scope = q.get("scope") || "";
  history.replaceState(null, "", location.pathname + location.hash);
  if (err) return { error: err === "access_denied" ? "Strava connection was cancelled." : `Strava: ${err}` };
  if (!code) return null;
  const c = await getCfg();
  if (!c.clientId || !c.clientSecret) return { code, scope }; // opened outside the home-screen app
  try { const athlete = await exchangeCode(code, scope); return { connected: true, athlete }; }
  catch (e) { return { error: e.message, code, scope }; }
}

export async function accessToken() {
  const c = await getCfg();
  if (!c.refreshToken) throw new StravaError("Strava isn't connected.");
  if (c.accessToken && c.expiresAt && c.expiresAt - Date.now() / 1000 > 300) return c.accessToken;
  const t = await tokenRequest({ client_id: c.clientId, client_secret: c.clientSecret, grant_type: "refresh_token", refresh_token: c.refreshToken });
  await saveTokens(t);
  return t.access_token;
}

async function api(path, params = {}, retry = true) {
  const c = await getCfg();
  const token = await accessToken();
  const bases = c.base ? [c.base, ...API_BASES.filter((b) => b !== c.base)] : API_BASES;
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString();
  for (const base of bases) {
    let res;
    try {
      res = await fetch(`${base}${path}${qs ? `?${qs}` : ""}`, { headers: { Authorization: `Bearer ${token}` } });
    } catch { continue; } // network/CORS → try the next base URL
    if (base !== c.base) await setCfg({ base });
    if (res.status === 401 && retry) { await setCfg({ expiresAt: 0 }); return api(path, params, false); }
    if (res.status === 429) throw new StravaError("Strava's rate limit is hit. Try again in 15 minutes.", 429);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new StravaError(body.message ? `Strava: ${body.message}` : `Strava error ${res.status}`, res.status);
    }
    return res.json();
  }
  throw new StravaError("Couldn't reach Strava. Check your connection.", 0);
}

export function normalize(a, prev = {}) {
  const startLocal = String(a.start_date_local || "").replace("Z", "").slice(0, 19);
  return {
    ...prev,
    id: String(a.id),
    name: a.name || "",
    sport: a.sport_type || a.type || "Workout",
    start: startLocal,
    date: startLocal.slice(0, 10),
    startEpoch: a.start_date ? Math.floor(Date.parse(a.start_date) / 1000) : prev.startEpoch,
    distance: a.distance || 0,
    moving: a.moving_time || 0,
    elapsed: a.elapsed_time || 0,
    elev: a.total_elevation_gain || 0,
    avgHr: a.average_heartrate ?? null,
    maxHr: a.max_heartrate ?? null,
    hasHr: !!a.has_heartrate,
    avgSpeed: a.average_speed || 0,
    maxSpeed: a.max_speed || 0,
    cadence: a.average_cadence ?? null,
    watts: a.average_watts ?? prev.watts ?? null,
    suffer: a.suffer_score ?? prev.suffer ?? null,
    workoutType: a.workout_type ?? null,
    trainer: !!a.trainer,
    device: a.device_name || prev.device || "",
    // The route's shape (Google-encoded, simplified); "" for indoor workouts, undefined until a sync has seen it.
    poly: a.map ? a.map.summary_polyline || "" : prev.poly,
    syncedAt: Date.now(),
  };
}

function normDetail(d) {
  return {
    calories: d.calories ?? null,
    description: d.description || "",
    device: d.device_name || "",
    laps: (d.laps || []).map((l) => ({
      i: l.lap_index, name: l.name, dist: l.distance, moving: l.moving_time, elapsed: l.elapsed_time,
      avgSpeed: l.average_speed, avgHr: l.average_heartrate ?? null, maxHr: l.max_heartrate ?? null,
      elev: l.total_elevation_gain ?? null, startIndex: l.start_index, endIndex: l.end_index, cadence: l.average_cadence ?? null,
    })),
    splits: (d.splits_standard || []).map((s) => ({
      n: s.split, dist: s.distance, moving: s.moving_time, elapsed: s.elapsed_time, elevDiff: s.elevation_difference,
      avgSpeed: s.average_speed, gapSpeed: s.average_grade_adjusted_speed ?? null, avgHr: s.average_heartrate ?? null,
    })),
    bestEfforts: (d.best_efforts || []).map((b) => ({ name: b.name, dist: b.distance, time: b.elapsed_time, moving: b.moving_time })),
    detailAt: Date.now(),
  };
}

export async function fetchDetail(id) {
  const cur = await actDB.get(String(id));
  const d = await api(`/activities/${id}`, { include_all_efforts: false });
  const rec = { ...normalize(d, cur || {}), ...normDetail(d) };
  await actDB.put(rec);
  return rec;
}

export async function getStreams(id, { fetchIfMissing = true } = {}) {
  const cached = await streamDB.get(String(id));
  if (cached || !fetchIfMissing) return cached || null;
  const s = await api(`/activities/${id}/streams`, {
    keys: "time,heartrate,distance,altitude,velocity_smooth,grade_smooth,cadence,moving", key_by_type: true,
  });
  const pick = (k) => s?.[k]?.data || null;
  const rec = { id: String(id), t: pick("time"), hr: pick("heartrate"), d: pick("distance"), alt: pick("altitude"),
    v: pick("velocity_smooth"), g: pick("grade_smooth"), cad: pick("cadence"), moving: pick("moving"), at: Date.now() };
  await streamDB.put(rec);
  return rec;
}

/** Incremental sync. Returns {added, updated, details, total}. */
export async function sync({ full = false, onProgress = () => {} } = {}) {
  const c = await getCfg();
  if (!c.refreshToken) throw new StravaError("Connect Strava in Settings first.");
  const existing = new Map((await actDB.all()).map((a) => [a.id, a]));
  const days = state.settings.stravaHistoryDays || 365;
  // 2.5 keeps each route's shape: one full re-list picks them up for activities synced before it.
  const routes = !c.routesAt && [...existing.values()].some((a) => a.poly === undefined);
  const after = (!full && !routes && c.lastActivityEpoch) ? c.lastActivityEpoch - 3 * 86400 : Math.floor(Date.now() / 1000) - days * 86400;
  onProgress("Fetching activities…");
  const got = [];
  for (let page = 1; page <= 15; page++) {
    const batch = await api("/athlete/activities", { after, per_page: 200, page });
    got.push(...batch);
    if (batch.length < 200) break;
  }
  let added = 0, updated = 0, maxEpoch = c.lastActivityEpoch || 0;
  const recs = got.map((a) => {
    const prev = existing.get(String(a.id));
    prev ? updated++ : added++;
    const r = normalize(a, prev || {});
    if (r.startEpoch > maxEpoch) maxEpoch = r.startEpoch;
    return r;
  });
  if (recs.length) await actDB.bulkPut(recs);
  await setCfg({ lastSyncAt: Date.now(), lastActivityEpoch: maxEpoch, ...(routes || full ? { routesAt: Date.now() } : {}) });

  // Details (laps, mile splits, best efforts) for recent runs; streams for the newest few.
  const all = [...existing.values(), ...recs].reduce((m, a) => m.set(a.id, { ...(m.get(a.id) || {}), ...a }), new Map());
  const runs = [...all.values()].filter((a) => RUN_SPORTS.has(a.sport)).sort((a, b) => b.start.localeCompare(a.start));
  let details = 0;
  const since = Date.now() / 1000 - 180 * 86400;
  const needDetail = [...runs.filter((r) => !r.detailAt).slice(0, 15),
    ...runs.filter((r) => !r.detailAt && r.workoutType === 1 && r.startEpoch > since).slice(0, 6)];
  for (const r of [...new Map(needDetail.map((x) => [x.id, x])).values()]) {
    onProgress(`Run details ${++details}…`);
    try { await fetchDetail(r.id); } catch (e) { if (e.status === 429) break; }
  }
  // Heart rate for the newest watch-recorded lifts too: it shows set by set on the day's log.
  const lifts = [...all.values()].filter((a) => ["WeightTraining", "Crossfit", "Workout"].includes(a.sport) && a.hasHr && a.startEpoch > Date.now() / 1000 - 21 * 86400)
    .sort((a, b) => b.start.localeCompare(a.start));
  for (const r of [...runs.slice(0, 4), ...lifts.slice(0, 3)]) {
    try { await getStreams(r.id); } catch (e) { if (e.status === 429) break; }
  }
  return { added, updated, details, total: all.size };
}

export async function disconnect() {
  const c = await getCfg();
  try {
    if (c.accessToken) await fetch("https://www.strava.com/oauth/deauthorize", { method: "POST", body: new URLSearchParams({ access_token: c.accessToken }) });
  } catch { /* local disconnect is what matters */ }
  await kv.set("strava", { clientId: c.clientId, clientSecret: c.clientSecret });
}

export async function clearActivities() { await actDB.clear(); await streamDB.clear(); await setCfg({ lastActivityEpoch: 0 }); }
