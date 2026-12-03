// IDEALNY MOMENT STRZAŁU — a green sweet spot on the shot power bar.
//
// While the human charges a shot with the ball at his feet (matchEngine._handleUserControls, hold shoot,
// release to shoot), the engine keeps a small window of the charge bar marked as the ideal power for this
// strike: a sensible power for the distance to goal (a placed finish close in, a firmer one from range,
// never into the less accurate POWER_SAFE zone). Releasing the button inside it = a perfect strike:
// clearly less placement / height error and a touch more pace (_executeShot opts.perfect), the 'shot'
// event carries perfect: true (HUD flash 'IDEALNIE!' + a chime, main.js). Outside it the shot is as before.
//
// Not for: first-time shots queued while the pass is still rolling (their charge runs on a different
// scale), chips (lob press while charging), the super shot (a full bar in the zone starts it, see
// superShot.js / server/superDirector.js), set pieces (setPieces.js has its own power + penalty sweet spot).
//
// Engine side only: the window lives in engine._charge[team].sweet ({ lo, hi } or null) and goes out in
// getState() as shotSweet (red) / shotSweets { red, blue } -> the online snapshot (server/room.js) -> the
// client HUD (matchHud power row, playerMesh gauge over the head). Online the server judges the release
// from the hold / release bits like everything else (RemoteInput); the press -> release interval survives
// the network, so the client draws its own bar from the local button timing (src/net/chargePredictor.js).

import { clamp } from './physics.js';
import { oppGoalX } from './sides.js';

export const SWEET_SPOT_TUNING = Object.freeze({
  // Window centre (charge 0..1) by distance to the goal centre: NEAR_DIST and closer -> CENTER_NEAR,
  // FAR_DIST and further -> CENTER_FAR (always under SHOT_TUNING.POWER_SAFE 0.72, its upper edge included)
  NEAR_DIST: 7,
  FAR_DIST: 27,
  CENTER_NEAR: 0.4,
  CENTER_FAR: 0.63,
  // Finesse (Shift / RB) maps the bar onto a softer range (FINESSE_POWER_MIN..MAX): ideal a bit fuller
  FINESSE_CENTER_NEAR: 0.5,
  FINESSE_CENTER_FAR: 0.74,
  // Width of the window: WIDTH + WIDTH_SHO * shooting skill (SHO 60..95 -> 0..1). The bar fills in
  // MATCH_TIMINGS.SHOT_CHARGE_DURATION (0.65 s): 0.11 ~ 72 ms, 0.15 ~ 98 ms
  WIDTH: 0.075,
  WIDTH_SHO: 0.03,
  // A perfect strike: placement error * ERR_MULT, height error * HEIGHT_ERR_MULT, pace * SPEED_MULT
  ERR_MULT: 0.42,
  HEIGHT_ERR_MULT: 0.5,
  SPEED_MULT: 1.06,
});

const T = SWEET_SPOT_TUNING;

/** The sweet window { lo, hi } on the charge bar for `shooter` striking now (finesse: the curler's scale). */
export function computeSweetSpot(shooter, finesse = false) {
  if (!shooter?.pos) return null;
  const dist = Math.hypot(oppGoalX(shooter.team) - shooter.pos.x, shooter.pos.z);
  const u = clamp((dist - T.NEAR_DIST) / (T.FAR_DIST - T.NEAR_DIST), 0, 1);
  const center = finesse
    ? T.FINESSE_CENTER_NEAR + (T.FINESSE_CENTER_FAR - T.FINESSE_CENTER_NEAR) * u
    : T.CENTER_NEAR + (T.CENTER_FAR - T.CENTER_NEAR) * u;
  const sho = clamp(((shooter.stats?.sho ?? 75) - 60) / 35, 0, 1);
  const half = (T.WIDTH + T.WIDTH_SHO * sho) / 2;
  // 2-decimal edges: what the engine judges is exactly what the snapshot / HUD shows
  const lo = Math.round(clamp(center - half, 0.12, 0.9) * 100) / 100;
  const hi = Math.round(clamp(center + half, lo + 0.05, 0.96) * 100) / 100;
  return { lo, hi };
}

/** Per tick while the human charges a shot with the ball: keeps charge.sweet up to date. */
export function updateSweetSpot(charge, shooter, finesseHeld = false) {
  if (!charge) return;
  const s = computeSweetSpot(shooter, Boolean(charge.finesse || finesseHeld));
  if (!s) {
    charge.sweet = null;
    return;
  }
  // reuse the object (it only moves while he dribbles): no per-tick garbage on the server
  if (!charge.sweet) charge.sweet = s;
  else {
    charge.sweet.lo = s.lo;
    charge.sweet.hi = s.hi;
  }
}

/** Released at `value` inside the window? */
export function isSweetRelease(charge, value) {
  const s = charge?.sweet;
  return Boolean(s && value >= s.lo && value <= s.hi);
}

/** { lo, hi } copy for getState() / the snapshot, or null. */
export function sweetSnapshot(charge) {
  const s = charge?.charging ? charge.sweet : null;
  return s ? { lo: s.lo, hi: s.hi } : null;
}

