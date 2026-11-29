// sw.js — offline shell for the Workout app.
// Every deploy bumps VERSION; the new worker precaches the whole app, takes over,
// and the page offers a reload. Strava, Health and anything off-site go straight
// to the network. The sibling Erg Race app (./erg-race/) has its own worker.

const VERSION = "wt-v2.4.0";
const SHELL = [
  "./", "./index.html", "./manifest.webmanifest", "./css/app.css",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
  "./js/app.js", "./js/actions.js", "./js/analytics.js", "./js/audio.js", "./js/backup.js", "./js/charts.js", "./js/csv.js", "./js/data.js", "./js/db.js",
  "./js/derive.js", "./js/equipment.js", "./js/ergcoach.js", "./js/health.js", "./js/insights.js", "./js/journal.js", "./js/library.js", "./js/musclemap.js", "./js/rest.js", "./js/sleep.js", "./js/store.js", "./js/strava.js", "./js/util.js", "./js/weather.js",
  "./js/plans/adapt.js", "./js/plans/lift-plans.js", "./js/plans/run-plan.js",
  "./js/views/body.js", "./js/views/coach.js", "./js/views/common.js", "./js/views/exercise.js", "./js/views/lift.js", "./js/views/log.js", "./js/views/plans.js",
  "./js/views/quicklog.js", "./js/views/review.js", "./js/views/run.js", "./js/views/rundetail.js", "./js/views/session.js",
  "./js/views/settings.js", "./js/views/stats.js", "./js/views/today.js",
];
const FONTS_CSS = "https://fonts.googleapis.com/css2?family=Anton&family=Manrope:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap";
const SCOPE = new URL("./", self.location).pathname;          // e.g. /workout/
const INDEX = new URL("./index.html", self.location).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // The app files must all land, or the old version keeps running.
    await cache.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })));
    try { await cache.add(new Request(FONTS_CSS, { mode: "no-cors" })); } catch { /* fonts are optional */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    // Only this app's caches (old "wt-v…" ones); leave the Erg Race cache alone.
    await Promise.all(names.filter((n) => n.startsWith("wt-") && n !== VERSION).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const font = url.host === "fonts.googleapis.com" || url.host === "fonts.gstatic.com";
  if (url.origin !== self.location.origin && !font) return;               // Strava API etc.
  if (!font && (!url.pathname.startsWith(SCOPE) || url.pathname.startsWith(`${SCOPE}erg-race/`))) return;

  if (req.mode === "navigate") {
    // The app is one page; OAuth redirects arrive with ?code=… on it.
    event.respondWith((async () => {
      const hit = await (await caches.open(VERSION)).match(INDEX);
      if (hit) return hit;
      try { return await fetch(req); } catch { return (await caches.match(INDEX)) || Response.error(); }
    })());
    return;
  }

  event.respondWith((async () => {
    const hit = await (await caches.open(VERSION)).match(req, { ignoreSearch: !font });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok || res.type === "opaque") {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    } catch {
      return (await caches.match(req, { ignoreSearch: true })) || new Response("", { status: 504, statusText: "Offline" });
    }
  })());
});
