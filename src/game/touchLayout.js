// STEROWANIE DOTYKIEM: which on-screen buttons a phone / tablet gets in a match (game/touchControls.js).
//   'full'   (Pełne, the default): the thumb arc — STRZAŁ, PODANIE, PRZEZ, LOB and SPRINT, plus ZWÓD and
//            PODKRĘĆ in attack
//   'simple' (Proste): the four main actions as a pad's face buttons, a diamond of equal buttons
//            (PRZEZ top, STRZAŁ left, LOB right, PODANIE bottom, where Y / X / B / A sit) and SPRINT beside it;
//            no ZWÓD / PODKRĘĆ
// Only the layout changes: every button does the same as before. Kept in this browser. Switched in the
// STEROWANIE panel (controlsReference.js) and in the pause menu on a touch screen (matchHud.js).

const KEY = 'hwg-touch-layout';
export const TOUCH_LAYOUTS = Object.freeze(['full', 'simple']);

function readStored() {
  try {
    return window.localStorage?.getItem(KEY) === 'simple' ? 'simple' : 'full';
  } catch {
    return 'full';
  }
}

let layout = typeof window === 'undefined' ? 'full' : readStored();
const listeners = new Set();

export const getTouchLayout = () => layout;

export function setTouchLayout(next) {
  const v = next === 'simple' ? 'simple' : 'full';
  if (v === layout) return layout;
  layout = v;
  try {
    window.localStorage?.setItem(KEY, v);
  } catch {
    /* private mode: this session only */
  }
  for (const fn of listeners) {
    try {
      fn(v);
    } catch {
      /* a listener's own problem */
    }
  }
  return layout;
}

/** Called with the new layout after every change; returns the unsubscribe function. */
export function onTouchLayoutChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
