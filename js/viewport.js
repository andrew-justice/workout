// viewport.js — keeps the bottom bars where they belong in the iPhone Home Screen app (2.5.1).
//
// iOS pins position: fixed to the layout viewport, which the keyboard doesn't shrink, so scrolling with the
// keyboard (or the RPE picker) up carries the tab bar and the rest timer up the screen. While a field has
// focus they step aside, the way a native tab bar sits under the keyboard.
//
// Home Screen apps have a second iOS bug: after the keyboard closes, the viewport can stay short
// (innerHeight, 100dvh and the visual viewport all stay low until the app is force-quit), which parks the
// tab bar mid-screen. When the page comes back shorter than the tallest it has been at this width, hiding
// and showing it within one synchronous reflow makes WebKit measure the viewport again. Nothing paints in
// between, so there's no flicker, and the scroll position is put back.
import { debounce } from "./util.js";

const EDITABLE = "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=color]), textarea, select, [contenteditable=''], [contenteditable='true']";
const tallest = new Map(); // viewport width → the tallest innerHeight seen at it, with no keyboard up
const editing = () => !!document.activeElement?.matches?.(EDITABLE);
const standalone = () => navigator.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;

function note() {
  if (editing()) return;
  const w = window.innerWidth;
  tallest.set(w, Math.max(tallest.get(w) || 0, window.innerHeight));
}

/**
 * Re-measure the viewport if iOS left it short. Only in the Home Screen app (Safari's own toolbars change
 * the height on purpose) unless `always`. Returns true when it re-measured.
 */
export function heal({ always = false } = {}) {
  if (editing() || (!always && !standalone())) return false;
  const want = tallest.get(window.innerWidth) || 0;
  if (!want || window.innerHeight >= want - 4) return false;
  const x = window.scrollX, y = window.scrollY, b = document.body;
  b.style.display = "none";
  void b.offsetHeight; // the synchronous reflow is the point
  b.style.display = "";
  window.scrollTo(x, y);
  return true;
}

export function watchViewport() {
  note();
  const body = document.body;
  let soon, later;
  document.addEventListener("focusin", (e) => {
    if (!e.target?.matches?.(EDITABLE)) return;
    clearTimeout(soon); clearTimeout(later);
    body.classList.add("typing");
  });
  document.addEventListener("focusout", () => {
    clearTimeout(soon); clearTimeout(later);
    // Focus may be hopping to the next field, so wait a moment before standing the bars back up.
    soon = setTimeout(() => { if (editing()) return; body.classList.remove("typing"); heal(); }, 150);
    later = setTimeout(() => { if (!editing()) heal(); }, 650); // the keyboard's slide-out can land late
  });
  const resized = debounce(() => { if (!heal()) note(); }, 120);
  window.addEventListener("resize", resized);
  window.visualViewport?.addEventListener("resize", resized);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(() => heal(), 300); });
}
