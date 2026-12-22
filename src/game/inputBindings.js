// WŁASNE KLAWISZE: the match actions on the keyboard and on a real pad, changeable in STEROWANIE
// (src/ui/controlsReference.js, "Przypisz" tab). Kept in this browser.
//
// Keyboard: one key per action (KeyboardEvent.code). The defaults also have a second key (Spacja shoots,
// Tab switches, the right Shift curls); that second key works only while the action keeps its default key
// and no other action took it. Pause (Esc / P), mute (M), the reactions (1–4) and Enter stay fixed.
// Pad: one button per action (standard-mapping index). Start (pause), the stick and the d-pad stay fixed;
// the menus always keep A = confirm, B = back. The UKŁAD PADA switch (padLayout.js, classic = shoot and
// lob swapped) works on top of this map. The phone used as a pad (virtualPads.js) is never remapped.
//
// controls.js reads KB_SETS (Sets updated in place, so its references stay live) and padButtonMap(pad).
// The HUD hints name the default key / button ('D', 'x'...) and translate it through kbFace() / padFace(),
// so every hint shows what the player set.
import { t } from '../i18n.js';

const KB_KEY = 'hwg-kb-binds';
const PAD_KEY = 'hwg-pad-binds';

/** The rebindable match actions, in the order the STEROWANIE list shows them. pad: false = keyboard only. */
export const BIND_ACTIONS = Object.freeze([
  { id: 'up', label: t('Bieg w górę'), pad: false },
  { id: 'down', label: t('Bieg w dół'), pad: false },
  { id: 'left', label: t('Bieg w lewo'), pad: false },
  { id: 'right', label: t('Bieg w prawo'), pad: false },
  { id: 'sprint', label: 'Sprint' },
  { id: 'pass', label: t('Podanie / krycie') },
  { id: 'shoot', label: t('Strzał / odbiór') },
  { id: 'lob', label: t('Lob / wślizg') },
  { id: 'through', label: t('Podanie na dobieg') },
  { id: 'finesse', label: t('Podkręcenie (przytrzymaj)') },
  { id: 'skill', label: t('Zwód') },
  // ZASTAWIENIE PIŁKI (shielding.js): a key of its own; on a pad it is a HOLD of the tactic button (padHold)
  { id: 'shield', label: t('Zastaw piłkę / bez piłki: zawołaj kolegę (przytrzymaj)'), pad: false, padHold: 'tactic' },
  { id: 'switch', label: t('Zmiana zawodnika') },
  { id: 'tactic', label: t('Taktyka') },
  { id: 'camera', label: t('Kamera') },
]);

const KB_DEFAULT = Object.freeze({
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  sprint: 'KeyE',
  pass: 'KeyS',
  shoot: 'KeyD',
  lob: 'KeyA',
  through: 'KeyW',
  finesse: 'ShiftLeft',
  skill: 'KeyR',
  shield: 'KeyF',
  switch: 'KeyQ',
  tactic: 'KeyT',
  camera: 'KeyC',
});

// the second default key of an action (only while its first key is the default one)
const KB_SECOND = Object.freeze({ shoot: 'Space', switch: 'Tab', finesse: 'ShiftRight' });

// standard mapping: 0 A/✕ 1 B/○ 2 X/□ 3 Y/△ 4 LB 5 RB 6 LT 7 RT 8 Back 9 Start 10 L3 11 R3
const PAD_DEFAULT = Object.freeze({
  sprint: 7,
  pass: 0,
  shoot: 2,
  lob: 1,
  through: 3,
  finesse: 5,
  skill: 11,
  switch: 4,
  tactic: 6,
  camera: 8,
});

export const PAD_BTN_NAMES = Object.freeze(['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'l3', 'r3']);
const PAD_BINDABLE = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11]); // not Start (pause), not the d-pad

// keys an action may not take: pause, mute, reactions, menus / skips, browser and system keys
const KB_RESERVED = /^(Escape|KeyP|KeyM|Digit[1-4]|Numpad[1-4]|Enter|NumpadEnter|Backspace|F\d+|Meta.*|OS.*|ContextMenu|CapsLock|NumLock|ScrollLock|Pause|PrintScreen)$/;

const PAD_ACTIONS = BIND_ACTIONS.filter((a) => a.pad !== false).map((a) => a.id);
const KB_ACTIONS = BIND_ACTIONS.map((a) => a.id);

function readJson(key) {
  try {
    const raw = window.localStorage?.getItem(key);
    const v = raw ? JSON.parse(raw) : null;
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    if (value) window.localStorage?.setItem(key, JSON.stringify(value));
    else window.localStorage?.removeItem(key);
  } catch {
    /* private mode: this session only */
  }
}

// an action added after a map was saved (ZASTAW: F) takes its default key if that is free, else the first
// free one of these, so the player's own keys stay as they were
const KB_SPARE = Object.freeze(['KeyF', 'KeyG', 'KeyV', 'KeyZ', 'KeyX', 'KeyB', 'KeyH', 'KeyJ', 'KeyK', 'KeyL']);

function fillNewActions(stored) {
  const missing = KB_ACTIONS.filter((id) => typeof stored[id] !== 'string');
  if (!missing.length) return stored;
  const out = { ...stored };
  const used = new Set(KB_ACTIONS.map((id) => out[id]).filter((c) => typeof c === 'string'));
  for (const id of missing) {
    const pick = [KB_DEFAULT[id], ...KB_SPARE].find((c) => c && !used.has(c));
    if (!pick) continue;
    out[id] = pick;
    used.add(pick);
  }
  return out;
}

/** A stored map is used only if it is whole and has no key twice (otherwise the defaults). */
function sanitizeKb(stored) {
  if (!stored) return { ...KB_DEFAULT };
  stored = fillNewActions(stored);
  const out = {};
  const seen = new Set();
  for (const id of KB_ACTIONS) {
    const c = typeof stored[id] === 'string' ? stored[id] : KB_DEFAULT[id];
    if (!c || KB_RESERVED.test(c) || seen.has(c)) return { ...KB_DEFAULT };
    seen.add(c);
    out[id] = c;
  }
  return out;
}

function sanitizePad(stored) {
  if (!stored) return { ...PAD_DEFAULT };
  const out = {};
  const seen = new Set();
  for (const id of PAD_ACTIONS) {
    const b = Number.isInteger(stored[id]) ? stored[id] : PAD_DEFAULT[id];
    if (!PAD_BINDABLE.has(b) || seen.has(b)) return { ...PAD_DEFAULT };
    seen.add(b);
    out[id] = b;
  }
  return out;
}

const hasWindow = typeof window !== 'undefined';
let kb = sanitizeKb(hasWindow ? readJson(KB_KEY) : null);
let pad = sanitizePad(hasWindow ? readJson(PAD_KEY) : null);

/** Live code sets per action (controls.js keeps references: they are refilled in place). */
export const KB_SETS = Object.freeze(Object.fromEntries(KB_ACTIONS.map((id) => [id, new Set()])));

function rebuildSets() {
  const primaries = new Set(Object.values(kb));
  for (const id of KB_ACTIONS) {
    const set = KB_SETS[id];
    set.clear();
    set.add(kb[id]);
    const second = KB_SECOND[id];
    if (second && kb[id] === KB_DEFAULT[id] && !primaries.has(second)) set.add(second);
  }
}
rebuildSets();

const listeners = new Set();
function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* a listener's own problem */
    }
  }
}

/** Called after every change of either map; returns the unsubscribe function. */
export function onBindingsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ------------------------------------------------------------------ keyboard
export const getKbBinding = (id) => kb[id] || null;
export const isKbDefault = () => KB_ACTIONS.every((id) => kb[id] === KB_DEFAULT[id]);

/** Is this KeyboardEvent.code one of the action's keys right now? */
export const isKbAction = (code, id) => Boolean(code && KB_SETS[id]?.has(code));

/** All codes the match actions use (controls.js stops the browser's own use of them in a match). */
export function allKbCodes() {
  const out = new Set();
  for (const id of KB_ACTIONS) for (const c of KB_SETS[id]) out.add(c);
  return out;
}

/** Can an action take this key? */
export const kbCodeAllowed = (code) => Boolean(code) && !KB_RESERVED.test(code);

/**
 * Give the action this key. A key another action had swaps over: that action gets this one's old key.
 * Returns { ok, swapped: other action id | null } (ok false = a fixed key).
 */
export function setKbBinding(id, code) {
  if (!KB_ACTIONS.includes(id) || !kbCodeAllowed(code)) return { ok: false, swapped: null };
  if (kb[id] === code) return { ok: true, swapped: null };
  const next = { ...kb };
  const other = KB_ACTIONS.find((a) => a !== id && next[a] === code) || null;
  if (other) next[other] = next[id];
  next[id] = code;
  kb = next;
  writeJson(KB_KEY, isKbDefault() ? null : kb);
  rebuildSets();
  emit();
  return { ok: true, swapped: other };
}

export function resetKbBindings() {
  kb = { ...KB_DEFAULT };
  writeJson(KB_KEY, null);
  rebuildSets();
  emit();
}

const CODE_LABELS = {
  Space: () => t('Spacja'),
  ShiftLeft: () => 'Shift',
  ShiftRight: () => 'Shift',
  ControlLeft: () => 'Ctrl',
  ControlRight: () => 'Ctrl',
  AltLeft: () => 'Alt',
  AltRight: () => 'Alt Gr',
  ArrowUp: () => 'up',
  ArrowDown: () => 'down',
  ArrowLeft: () => 'left',
  ArrowRight: () => 'right',
  Comma: () => ',',
  Period: () => '.',
  Slash: () => '/',
  Backslash: () => '\\',
  IntlBackslash: () => '<',
  Semicolon: () => ';',
  Quote: () => "'",
  BracketLeft: () => '[',
  BracketRight: () => ']',
  Minus: () => '-',
  Equal: () => '=',
  Backquote: () => '`',
  Insert: () => 'Ins',
  Delete: () => 'Del',
  PageUp: () => 'PgUp',
  PageDown: () => 'PgDn',
  NumpadAdd: () => 'Num +',
  NumpadSubtract: () => 'Num -',
  NumpadMultiply: () => 'Num *',
  NumpadDivide: () => 'Num /',
  NumpadDecimal: () => 'Num ,',
};

/** The key-cap label of a code ('KeyJ' -> 'J'; arrows -> 'up' / 'down'..., which keyCap draws as arrows). */
export function codeLabel(code) {
  const c = String(code || '');
  if (CODE_LABELS[c]) return CODE_LABELS[c]();
  let m = /^Key([A-Z])$/.exec(c);
  if (m) return m[1];
  m = /^Digit(\d)$/.exec(c);
  if (m) return m[1];
  m = /^Numpad(\d)$/.exec(c);
  if (m) return `Num ${m[1]}`;
  return c || '?';
}

// the labels the hints use for the default keys -> [action, is it the second key]
const DEFAULT_LABELS = {
  up: ['up', false],
  down: ['down', false],
  left: ['left', false],
  right: ['right', false],
  E: ['sprint', false],
  S: ['pass', false],
  D: ['shoot', false],
  A: ['lob', false],
  W: ['through', false],
  Shift: ['finesse', false],
  R: ['skill', false],
  F: ['shield', false],
  Q: ['switch', false],
  T: ['tactic', false],
  C: ['camera', false],
  Tab: ['switch', true],
};

/**
 * A default key named in a hint ('D', 'Spacja', 'Shift', 'left'...) -> the label of the key that does
 * that now. null = a second default key that no longer works (leave it out). Other labels stay as given.
 */
export function kbFace(label) {
  const raw = String(label);
  const key = raw === t('Spacja') ? '@space' : raw.length === 1 ? raw.toUpperCase() : raw;
  if (key === '@space') return KB_SETS.shoot.has('Space') ? raw : null;
  const hit = DEFAULT_LABELS[key];
  if (!hit) return raw;
  const [id, second] = hit;
  if (second) return KB_SETS[id].has(KB_SECOND[id]) ? raw : null;
  return codeLabel(kb[id]);
}

// ------------------------------------------------------------------ pad
export const getPadBinding = (id) => (Number.isInteger(pad[id]) ? pad[id] : null);
export const isPadDefault = () => PAD_ACTIONS.every((id) => pad[id] === PAD_DEFAULT[id]);
export const padButtonAllowed = (b) => PAD_BINDABLE.has(b);

/** Give the action this pad button (swap with the action that had it). */
export function setPadBinding(id, btn) {
  if (!PAD_ACTIONS.includes(id) || !PAD_BINDABLE.has(btn)) return { ok: false, swapped: null };
  if (pad[id] === btn) return { ok: true, swapped: null };
  const next = { ...pad };
  const other = PAD_ACTIONS.find((a) => a !== id && next[a] === btn) || null;
  if (other) next[other] = next[id];
  next[id] = btn;
  pad = next;
  writeJson(PAD_KEY, isPadDefault() ? null : pad);
  emit();
  return { ok: true, swapped: other };
}

export function resetPadBindings() {
  pad = { ...PAD_DEFAULT };
  writeJson(PAD_KEY, null);
  emit();
}

/** The stored pad map (before the UKŁAD PADA swap) and the defaults: padLayout.js builds the live map. */
export const rawPadMap = () => pad;
export const defaultPadMap = () => PAD_DEFAULT;

/** The action a default pad glyph stands for ('x' -> 'shoot'), or null (start, sticks, d-pad). */
export function padActionOfDefault(glyph) {
  const idx = PAD_BTN_NAMES.indexOf(String(glyph).toLowerCase());
  if (idx < 0) return null;
  return PAD_ACTIONS.find((a) => PAD_DEFAULT[a] === idx) || null;
}

/** The keyboard map a stored one gives (tests: an older saved map gets the new actions on free keys). */
export const kbMapFromStored = (stored) => sanitizeKb(stored);
