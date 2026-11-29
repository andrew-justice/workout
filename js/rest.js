// rest.js — the between-sets rest timer. Lives above the tab bar so it survives tab switches.
// Wall-clock based, so it stays right if iOS pauses the page.
import { $, haptic, toast } from "./util.js";
import { beep } from "./audio.js";

let endsAt = 0, timer = null, total = 0;

export function startRest(seconds, label = "Rest") {
  if (!seconds || seconds < 5) return;
  total = seconds;
  endsAt = Date.now() + seconds * 1000;
  const bar = $("#rest-bar");
  bar.hidden = false;
  $("#rest-label").textContent = label;
  clearInterval(timer);
  timer = setInterval(tick, 250);
  tick();
}
export function adjustRest(delta) {
  if (!endsAt) return;
  endsAt = Math.max(Date.now() + 1000, endsAt + delta * 1000);
  total = Math.max(total + delta, 5);
  tick();
}
export function stopRest() {
  clearInterval(timer); timer = null; endsAt = 0;
  const bar = $("#rest-bar"); if (bar) bar.hidden = true;
}
let lastBeep = null;
function tick() {
  const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
  $("#rest-time").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  $("#rest-fill").style.width = `${total ? (1 - left / total) * 100 : 0}%`;
  if (left <= 3 && left > 0 && lastBeep !== left) { lastBeep = left; beep(660, 0.08); }
  if (left === 0) {
    stopRest(); lastBeep = null;
    beep(990, 0.18); haptic([60, 40, 60]);
    toast("Rest done — next set");
  }
}
export function wireRestBar() {
  $("#rest-minus").addEventListener("click", () => adjustRest(-15));
  $("#rest-plus").addEventListener("click", () => adjustRest(15));
  $("#rest-skip").addEventListener("click", () => stopRest());
}
