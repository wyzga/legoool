// MIEJSCA: a fan on its seat as a link to the game (?kibic=...): whoever opens the game through it sees that fan
// waving in the film before the match (scene/introGuest.js). The whole fan is in the link, nothing is stored anywhere.
//
//   base64url( utf-8 "1|<seat>|<one base-36 digit per option, in the order of KEYS>|<number>|<name>" )
import { OPTIONS, cleanLook } from './fanLook.js';
import { isOffensiveName } from '../net/nameFilter.js';

export const FAN_PARAM = 'kibic';
const VERSION = '1';
// (never reorder: the links that are out there are read by it)
const KEYS = ['sex', 'size', 'skin', 'hair', 'hairHex', 'beard', 'expr', 'glasses', 'head', 'headHex', 'outfit', 'legsHex', 'scarf'];
const SEAT = /^[A-G][DG]?-\d{1,2}-\d{1,2}$/;
const valueOf = (o) => o.id ?? o;

/** @returns {string | null} null: a name is missing or not one for the stands (the film's caption needs it) */
export function writeFanLink(seatId, raw) {
  const look = cleanLook(raw);
  const name = look.name.trim();
  if (!name || isOffensiveName(name) || !SEAT.test(seatId)) return null;
  const digits = KEYS.map((k) => OPTIONS[k].findIndex((o) => valueOf(o) === look[k]).toString(36)).join('');
  const bytes = new TextEncoder().encode([VERSION, seatId, digits, look.num, name].join('|'));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @returns {{ seat: string, look: object, name: string } | null} null: not a link of ours */
export function readFanLink(code) {
  if (typeof code !== 'string' || !/^[\w-]{20,160}$/.test(code)) return null;
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const [version, seat, digits, num, ...rest] = text.split('|');
    if (version !== VERSION || !SEAT.test(seat) || digits.length !== KEYS.length) return null;
    const raw = { num, name: rest.join('|') };
    KEYS.forEach((k, i) => {
      const o = OPTIONS[k][parseInt(digits[i], 36)];
      if (o !== undefined) raw[k] = valueOf(o);
    });
    const look = cleanLook(raw); // (the same checks as for a look out of storage)
    const name = look.name.trim();
    if (!name || isOffensiveName(name)) return null;
    return { seat, look: { ...look, name }, name };
  } catch {
    return null;
  }
}
