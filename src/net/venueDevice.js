// STREFA (server/venue.js): the venue's tournament is played on a phone, by touch, and never with a controller.
// Checked on the page: the Strefa screen (no "Szukam rywala" / "Wyzwij" / "Przyjmij"), its dressing room (no "Gotowy do
// gry") and its matches (main.js sends a neutral input while a pad is connected, so the match does not move for it).
// The organiser can lift it on the day (`strefa.mjs phones off`: the Strefa message's phoneOnly = false).
// Both checks lean towards letting a phone play: a phone wrongly refused at the venue is worse than a rare tablet.
import { listGamepads } from '../game/virtualPads.js';
import { t } from '../i18n.js';

// Parts of a phone that some Android browsers list as a "gamepad" (fingerprint readers, side keys, sensors)
const NOT_A_PAD = /uinput|fpc|goodix|fingerprint|finger|gpio|sensor|keypad|button|virtual|accel|gyro|qwerty|touch/i;

/** A real controller is connected (USB / Bluetooth, or a phone linked as a pad). */
export function venuePadConnected() {
  try {
    return listGamepads().some(
      (p) => p && p.connected !== false && !NOT_A_PAD.test(String(p.id || '')) && (p.mapping === 'standard' || ((p.buttons?.length || 0) >= 6 && (p.axes?.length || 0) >= 2))
    );
  } catch {
    return false;
  }
}

/** A phone or a tablet (a finger is the main pointer, or a touch screen on a mobile system); a laptop is not. */
export function isTouchPhone() {
  if (typeof window === 'undefined') return false;
  try {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const touch = (navigator.maxTouchPoints || 0) > 0;
    const mobile = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent || '');
    return coarse || (touch && mobile);
  } catch {
    return true;
  }
}

/** Why this device may not play in the Strefa right now: 'device' (not a phone), 'pad' (a controller) or null. */
export function venueBlock(phoneOnly = true) {
  if (!phoneOnly) return null;
  if (!isTouchPhone()) return 'device';
  if (venuePadConnected()) return 'pad';
  return null;
}

// ------------------------------------------------------------------ the way back to the Strefa
// The phone keeps the Strefa's link for the evening: a guest who closed the page (or whose browser dropped it) comes
// back to the Strefa by opening the game again, or with "Gra online", without the QR code. The table, the cup place and
// the prize code follow the device id (onlineClient.js, hwg-online-dev), so everything is where it was.
const STREFA_KEY = 'hwg-strefa';
const STREFA_KEEP_MS = 10 * 3600_000;

export function rememberStrefa(token) {
  try {
    localStorage.setItem(STREFA_KEY, JSON.stringify({ token: String(token).slice(0, 40), at: Date.now() }));
  } catch {
    /* storage blocked: the QR code again */
  }
}

/** The Strefa is closed, the link is old, or the guest chose ordinary online play: no way back any more. */
export function forgetStrefa() {
  try {
    localStorage.removeItem(STREFA_KEY);
  } catch {
    /* storage blocked */
  }
}

/** The Strefa link this phone was in this evening (null: none, or older than 10 h). */
export function savedStrefa() {
  try {
    const v = JSON.parse(localStorage.getItem(STREFA_KEY) || 'null');
    if (!v || typeof v.token !== 'string' || !/^[A-Za-z0-9]{5,40}$/.test(v.token)) return null; // (5: TURNIEJ ZNAJOMYCH)
    if (!(Date.now() - Number(v.at) < STREFA_KEEP_MS)) return null;
    return v.token;
  } catch {
    return null;
  }
}

export function venueBlockTitle(kind) {
  return kind === 'pad' ? t('Odłącz kontroler') : t('Turniej tylko na telefonie');
}

export function venueBlockText(kind) {
  return kind === 'pad'
    ? t('W turnieju gramy tylko na telefonie, dotykiem. Z podłączonym kontrolerem nie można grać: odłącz go, a przyciski od razu się odblokują.')
    : t('W turnieju gramy tylko na telefonie, dotykiem. Zeskanuj kod QR ze stolika telefonem.');
}
