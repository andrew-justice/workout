// data.js — one cached snapshot of everything the views read. Invalidated on emit("data").
import { activities, sets, kv, streams as streamDB } from "./db.js";
import { healthDays } from "./health.js";
import { on, groupBy } from "./util.js";

let cache = null;
const streamCache = new Map();
on("data", () => { cache = null; for (const [k, v] of streamCache) if (!v) streamCache.delete(k); });

/** Cached HR/distance streams for a few activities (null where none were fetched). */
export async function streamsFor(ids) {
  await Promise.all(ids.filter((id) => !streamCache.has(id)).map(async (id) => streamCache.set(id, (await streamDB.get(id)) || null)));
  return new Map(ids.map((id) => [id, streamCache.get(id)]));
}

export async function loadAll(force = false) {
  if (cache && !force) return cache;
  const [acts, allSets, days, checks, healthMeta, strava, backupMeta, bodyWeights, measurements] = await Promise.all([
    activities.all(), sets.all(), healthDays(), kv.get("planChecks"), kv.get("healthMeta"), kv.get("strava"),
    kv.get("backupMeta"), kv.get("bodyWeights"), kv.get("measurements"),
  ]);
  acts.sort((a, b) => b.start.localeCompare(a.start));
  cache = {
    acts, sets: allSets, days, checks: checks || {}, healthMeta: healthMeta || null,
    strava: strava || {}, backupMeta: backupMeta || null, bodyWeights: bodyWeights || [],
    measurements: (measurements || []).slice().sort((a, b) => a.date.localeCompare(b.date)),
    actsByDate: groupBy(acts, (a) => a.date),
    setsByDate: groupBy(allSets, (s) => s.date),
  };
  return cache;
}

export async function setCheck(sessionId, value) {
  const checks = (await kv.get("planChecks")) || {};
  if (value == null) delete checks[sessionId]; else checks[sessionId] = value;
  await kv.set("planChecks", checks);
}
