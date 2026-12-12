// UKŁAD PADA: which face button shoots and which plays the lob / long ball, on a real pad.
//   'alt'     (Alternatywny, the default): X / □ shoot, B / ○ lob / cross / slide tackle
//   'classic' (Klasyczny, like PES):      B / ○ shoot, X / □ lob / long pass / slide tackle
// A / ✕ (pass) and Y / △ (through ball) stay put. Only the match actions swap: the menus keep
// A = confirm, B = back. The phone used as a pad (virtualPads.js) has labelled buttons and is never swapped.
// Kept in this browser. Every pad hint that names a match action goes through padFace().
import { virtualPads } from './virtualPads.js';
import { PAD_BTN_NAMES, defaultPadMap, padActionOfDefault, rawPadMap, setPadBinding } from './inputBindings.js';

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

/** Is this a phone used as a pad (labelled buttons: never remapped)? */
const isPhone = (pad = null) => (pad ? virtualPads.has(pad) : phoneLinked());

/**
 * Standard-mapping button index of every match action on this pad: the player's own map (WŁASNE KLAWISZE,
 * inputBindings.js), with shoot and lob swapped in the classic layout. A phone pad keeps the defaults.
 */
export function padButtonMap(pad) {
  const base = virtualPads.has(pad) ? defaultPadMap() : rawPadMap();
  if (!padSwapped(pad)) return base;
  return { ...base, shoot: base.lob, lob: base.shoot };
}

/** Standard-mapping button indices of the shoot and lob buttons on this pad. */
export function padActionButtons(pad) {
  const m = padButtonMap(pad);
  return { shoot: m.shoot, lob: m.lob };
}

/**
 * A pad glyph named in the default layout ('x' = shoot, 'b' = lob, 'rt' = sprint...) -> the button that
 * does that action now. Only for match actions, never for menu buttons (B = back stays B).
 */
export function padFace(btn) {
  const id = padActionOfDefault(btn);
  if (!id) return btn;
  const m = isPhone() ? defaultPadMap() : padButtonMap(null);
  const name = PAD_BTN_NAMES[m[id]];
  return name || btn;
}

/** The map a real pad plays with (own map + UKŁAD PADA), whether or not a phone is linked: STEROWANIE shows it. */
export function realPadButtonMap() {
  const base = rawPadMap();
  return layout === 'classic' ? { ...base, shoot: base.lob, lob: base.shoot } : base;
}

/**
 * Set the button an action has on a real pad as the player sees it (after the classic swap): in the classic
 * layout the stored map keeps shoot and lob the other way round.
 */
export function setRealPadButton(id, btn) {
  const target = layout === 'classic' && (id === 'shoot' || id === 'lob') ? (id === 'shoot' ? 'lob' : 'shoot') : id;
  const res = setPadBinding(target, btn);
  if (!res.swapped || layout !== 'classic') return res;
  const s = res.swapped;
  return { ...res, swapped: s === 'shoot' ? 'lob' : s === 'lob' ? 'shoot' : s };
}
