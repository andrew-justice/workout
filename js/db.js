// db.js — IndexedDB. Same database the v1 app used ("workout-tracker"),
// upgraded in place from v1 → v2. Nothing is ever deleted by the upgrade.
//
// stores
//   sets        (v1) one logged lifting set   {id, date, workoutName, exercise, setNum, reps, weight, rpe, notes, synced, loggedAt, pr, fromSnapshot, sessionId}
//   kv          (v1) key → value               settings, snapshot, activeSession, bodyWeights, planEdits, strava, …
//   activities  (v2) Strava activities          keyPath id
//   streams     (v2) Strava streams per activity keyPath id
//   health      (v2) one row per local day       keyPath date
//   photos      (v3) progress photos (JPEG bytes) keyPath id

import { localDate } from "./util.js";

const DB_NAME = "workout-tracker";
const DB_VERSION = 3;
let dbPromise;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if (!db.objectStoreNames.contains("sets")) {
        const s = db.createObjectStore("sets", { keyPath: "id", autoIncrement: true });
        s.createIndex("date", "date");
        s.createIndex("synced", "synced");
      }
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("activities")) {
        const a = db.createObjectStore("activities", { keyPath: "id" });
        a.createIndex("date", "date");
      }
      if (!db.objectStoreNames.contains("streams")) db.createObjectStore("streams", { keyPath: "id" });
      if (!db.objectStoreNames.contains("health")) db.createObjectStore("health", { keyPath: "date" });
      if (!db.objectStoreNames.contains("photos")) {
        const p = db.createObjectStore("photos", { keyPath: "id" });
        p.createIndex("date", "date");
      }
    };
    req.onblocked = () => {
      const t = document.getElementById("toast");
      if (t) { t.textContent = "Close other Workout windows to finish updating."; t.classList.add("show"); }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close(); // never block a future upgrade
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

async function store(name, mode = "readonly") {
  const db = await openDB();
  return db.transaction(name, mode).objectStore(name);
}

/** A single write that resolves only once it's committed (so a reload right after can't lose it). */
async function write(name, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, "readwrite");
    const req = fn(tx.objectStore(name));
    let result;
    req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function bulk(name, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, "readwrite");
    const st = tx.objectStore(name);
    const out = fn(st);
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const kv = {
  get: async (k) => wrap((await store("kv")).get(k)),
  set: (k, v) => write("kv", (st) => st.put(v, k)),
  del: (k) => write("kv", (st) => st.delete(k)),
};

export const sets = {
  all: async () => wrap((await store("sets")).getAll()),
  get: async (id) => wrap((await store("sets")).get(id)),
  add: (rec) => write("sets", (st) => st.add(rec)),
  put: (rec) => write("sets", (st) => st.put(rec)),
  del: (id) => write("sets", (st) => st.delete(id)),
  clear: () => write("sets", (st) => st.clear()),
  bulkPut: (recs) => bulk("sets", (st) => { for (const r of recs) st.put(r); return recs.length; }),
  bulkAdd: (recs) => bulk("sets", (st) => { for (const r of recs) st.add(r); return recs.length; }),
};

export const activities = {
  all: async () => wrap((await store("activities")).getAll()),
  get: async (id) => wrap((await store("activities")).get(id)),
  put: (rec) => write("activities", (st) => st.put(rec)),
  bulkPut: (recs) => bulk("activities", (st) => { for (const r of recs) st.put(r); return recs.length; }),
  clear: () => write("activities", (st) => st.clear()),
};

export const streams = {
  get: async (id) => wrap((await store("streams")).get(id)),
  keys: async () => wrap((await store("streams")).getAllKeys()),
  put: (rec) => write("streams", (st) => st.put(rec)),
  clear: () => write("streams", (st) => st.clear()),
};

export const health = {
  all: async () => wrap((await store("health")).getAll()),
  get: async (date) => wrap((await store("health")).get(date)),
  put: (rec) => write("health", (st) => st.put(rec)),
  del: (date) => write("health", (st) => st.delete(date)),
  bulkPut: (recs) => bulk("health", (st) => { for (const r of recs) st.put(r); return recs.length; }),
  clear: () => write("health", (st) => st.clear()),
};

export const photos = {
  all: async () => wrap((await store("photos")).getAll()),
  put: (rec) => write("photos", (st) => st.put(rec)),
  del: (id) => write("photos", (st) => st.delete(id)),
  clear: () => write("photos", (st) => st.clear()),
};

/**
 * One-time repair: v1 stamped sets with the UTC date, so evening sessions in
 * Eastern time landed on the next day. Re-date sets that were logged in this
 * app and not yet exported to the workbook, using their real local timestamp.
 */
export async function repairUtcDates() {
  if (await kv.get("migr.utcDates.v1")) return 0;
  const all = await sets.all();
  const fixes = [];
  for (const s of all) {
    if (s.fromSnapshot || s.synced || !s.loggedAt) continue;
    const local = localDate(new Date(s.loggedAt));
    if (local !== s.date) fixes.push({ ...s, date: local, dateRepairedFrom: s.date });
  }
  if (fixes.length) await sets.bulkPut(fixes);
  // The active session carried the same UTC date.
  const active = await kv.get("activeSession");
  if (active && active.startedAt) {
    const local = localDate(new Date(active.startedAt));
    if (active.date !== local) { active.date = local; await kv.set("activeSession", active); }
  }
  await kv.set("migr.utcDates.v1", { at: Date.now(), fixed: fixes.length });
  return fixes.length;
}

/** Full backup of everything except Strava secrets/tokens. */
export async function exportAll() {
  const db = await openDB();
  const kvAll = {};
  await new Promise((resolve, reject) => {
    const tx = db.transaction("kv");
    const st = tx.objectStore("kv");
    const req = st.openCursor();
    req.onsuccess = () => {
      const c = req.result;
      // Strava keys never leave the phone; the cached forecast is refetched on demand.
      if (c) { if (c.key !== "strava" && c.key !== "weather") kvAll[c.key] = c.value; c.continue(); } else resolve();
    };
    req.onerror = () => reject(req.error);
  });
  return {
    wt: "backup-v2",
    exported: new Date().toISOString(),
    sets: await sets.all(),
    kv: kvAll,
    activities: await activities.all(),
    health: await health.all(),
  };
}

export async function importAll(backup) {
  if (!backup || backup.wt !== "backup-v2") throw new Error("Not a Workout backup file");
  await sets.clear();
  if (backup.sets?.length) await sets.bulkPut(backup.sets);
  for (const [k, v] of Object.entries(backup.kv || {})) await kv.set(k, v);
  if (backup.activities?.length) await activities.bulkPut(backup.activities);
  if (backup.health?.length) await health.bulkPut(backup.health);
}

/** Erase every store (the database itself stays, at the current version). */
export async function eraseAll() {
  const db = await openDB();
  const names = [...db.objectStoreNames];
  await new Promise((resolve, reject) => {
    const tx = db.transaction(names, "readwrite");
    for (const n of names) tx.objectStore(n).clear();
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}

/** Row counts for the About section. */
export async function counts() {
  const db = await openDB();
  const out = {};
  await Promise.all(["sets", "activities", "health", "streams", "photos"].map((n) => new Promise((resolve) => {
    const req = db.transaction(n).objectStore(n).count();
    req.onsuccess = () => { out[n] = req.result; resolve(); }; req.onerror = () => { out[n] = 0; resolve(); };
  })));
  return out;
}
