// UKŁAD PADA: which face button shoots and which plays the lob / long ball, on a real pad.
//   'alt'     (Alternatywny, the default): X / □ shoot, B / ○ lob / cross / slide tackle
//   'classic' (Klasyczny, like PES):      B / ○ shoot, X / □ lob / long pass / slide tackle
// A / ✕ (pass) and Y / △ (through ball) stay put. Only the match actions swap: the menus keep
// A = confirm, B = back. The phone used as a pad (virtualPads.js) has labelled buttons and is never swapped.
// Kept in this browser. Every pad hint that names a match action goes through padFace().
import { virtualPads } from './virtualPads.js';

const KEY = 'hwg-pad-layout';
export const PAD_LAYOUTS = Object.freeze(['alt', 'classic']);

function readStored() {
  try {
    return window.localStorage?.getItem(KEY) === 'classic' ? 'classic' : 'alt';
  } catch {
    return 'alt';
  }
}

let layout = typeof window === 'undefined' ? 'alt' : readStored();
const listeners = new Set();

export const getPadLayout = () => layout;

export function setPadLayout(next) {
  const v = next === 'classic' ? 'classic' : 'alt';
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
export function onPadLayoutChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const phoneLinked = () => {
  for (const p of virtualPads) if (p?.connected) return true;
  return false;
};

/** Is this pad swapped (the classic layout on a real pad)? */
export const padSwapped = (pad = null) => layout === 'classic' && !(pad ? virtualPads.has(pad) : phoneLinked());

/** Standard-mapping button indices of the shoot and lob buttons on this pad. */
export function padActionButtons(pad) {
  return padSwapped(pad) ? { shoot: 1, lob: 2 } : { shoot: 2, lob: 1 };
}

/**
 * A pad glyph named in the default (alternative) layout ('x' = shoot, 'b' = lob) -> the button that
 * does it now. Only for match actions, never for menu buttons (B = back stays B).
 */
export function padFace(btn) {
  if (!padSwapped()) return btn;
  if (btn === 'x') return 'b';
  if (btn === 'b') return 'x';
  return btn;
}
