// audio.js — beeps and spoken cues for the rest timer and the run coach.
// iOS only plays audio after a tap, so unlock() runs on the first user gesture.
import { state } from "./store.js";

let ctx = null;
export function unlock() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    if ("speechSynthesis" in window && !unlock.spoke) { const u = new SpeechSynthesisUtterance(""); u.volume = 0; speechSynthesis.speak(u); unlock.spoke = true; }
    // Mix with music instead of stopping it (Safari 17+ Audio Session API).
    if (navigator.audioSession) navigator.audioSession.type = "ambient";
  } catch { /* audio is a nice-to-have */ }
}

export function beep(freq = 880, dur = 0.12, vol = 0.25) {
  if (state.settings.beeps === "off" || !ctx) return;
  try {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + dur + 0.02);
  } catch { /* ignore */ }
}

export function say(text) {
  if (state.settings.voice === "off" || !("speechSynthesis" in window) || !text) return;
  try {
    if (navigator.audioSession) navigator.audioSession.type = "transient"; // duck music while speaking
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05; u.pitch = 1;
    u.onend = () => { if (navigator.audioSession) navigator.audioSession.type = "ambient"; };
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}
