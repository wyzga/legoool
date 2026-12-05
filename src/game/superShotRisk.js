// SUPER STRZAŁ: skill and risk — engine side only (no THREE, no DOM). Shared by superShot.js (offline) and
// server/superDirector.js (online: the server rolls, the clients only show what it decided).
//
// Aiming: the reticle sways a little (swayOffset: two slow sines per axis, from a per-shot seed). The sway
// is smaller with a higher SHO rating (swayAmp) and grows if he keeps aiming past SWAY_GROW_AFTER real s.
// What counts is where the reticle is at the release (aim + sway, plus a small hidden SCATTER).
//
// Outcome (riskOutcome) by that release point:
//   - near the posts / under the bar it pays off if it stays in, but from Z_RISK0 / Y_RISK0 out the ball can
//     clip the post / the bar or go wide / over (the chance ramps up to MISS_MAX at Z_RISK1 / Y_RISK1);
//   - the more central (and the lower in the middle) the easier for the keeper: SAVE_FLOOR + SAVE_CENTRE x
//     (1 - cornerness)^SAVE_POW, nudged by his GK and the shooter's SHO.
// About 75 % goals for a reasonable aim (inside the posts towards a corner, released on a calm moment);
// a central blast is a coin flip at best, the very corner on a bad swing hits the woodwork.
// riskTarget turns the outcome into the point the solved launch crosses the goal line at (post / bar:
// superQte.woodworkTarget, wide / over: past the post / over the bar, goal / save: inside the frame).
// The ATOMOWE UDERZENIE look keeps its timing ring on top (mergeAtom). The LEGENDA (the side's 3rd super
// shot) does not use any of this: it has its own QTEs.
import { PITCH, BALL_RADIUS } from './constants.js';
import { woodworkTarget } from './superQte.js';

export const SUPER_RISK_TUNING = Object.freeze({
  // --- sway (goal-mouth metres; real seconds of aiming)
  SWAY_BASE: 0.4, // amplitude across the goal at SHO 72
  SWAY_SHO_K: 0.4, // amplitude x (1 - this x SHO norm), norm = (SHO - 72) / 18 (-0.6..1.1)
  SWAY_MIN: 0.12,
  SWAY_Y_SHARE: 0.6, // vertical amplitude = this x the horizontal one
  SWAY_RAMP: 0.45, // fades in over the first real s of the aim
  SWAY_GROW_AFTER: 2.2, // aiming longer than this...
  SWAY_GROW_RATE: 0.35, // ...grows it by this x per s
  SWAY_GROW_MAX: 2.4,
  SWAY_HZ: Object.freeze([0.55, 1.35, 0.43, 1.1]), // across (slow, quick), up (slow, quick)
  SCATTER: 0.1, // hidden strike error (m, +-) x the SHO factor
  // --- woodwork / wide (release point; posts at +-3.8, bar 3.0, ball r 0.44)
  Z_RISK0: 2.6, // |z| from here on it may clip the post or go wide...
  Z_RISK1: 3.6, // ...up to MISS_MAX here
  Y_RISK0: 2.2, // same under the bar
  Y_RISK1: 2.85,
  MISS_MAX: 0.95,
  POST_TO_WIDE: Object.freeze([3.05, 3.6]), // |z| of a miss: the post below the first, wide past the second
  BAR_TO_OVER: Object.freeze([2.4, 2.9]),
  // --- the keeper (scripted save)
  SAVE_FLOOR: 0.08,
  SAVE_CENTRE: 0.62, // dead centre: SAVE_FLOOR + this
  SAVE_POW: 1.0,
  CORNER_Z0: 0.7, // cornerness 0 inside this |z|...
  CORNER_Z1: 3.3, // ...1 from here
  HIGH_BONUS: 0.3, // high (top corner) adds to the cornerness
  GK_K: 0.25, // save odds x (1 + this x GK norm)
  SHO_SAVE_K: 0.15, // save odds x (1 - this x SHO norm)
  // --- where an in-frame shot is aimed after the roll (stays inside the posts / under the bar)
  GOAL_Z_MAX: 3.05,
  GOAL_Y_MIN: 0.6,
  GOAL_Y_MAX: 2.3,
});

const R = SUPER_RISK_TUNING;
const HW = PITCH.GOAL_HALF_WIDTH;
const GH = PITCH.GOAL_HEIGHT;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const statNorm = (v) => clamp(((Number(v) || 72) - 72) / 18, -0.6, 1.1);
export const SUPER_MISSES = Object.freeze(['post', 'bar', 'wide', 'over']);
export const isSuperMiss = (o) => SUPER_MISSES.includes(o);

/** Per-shot sway phases (rnd: () => 0..1). */
export function swaySeed(rnd = Math.random) {
  return [rnd(), rnd(), rnd(), rnd()].map((v) => +(v * Math.PI * 2).toFixed(3));
}

/** Sway amplitude (m across) for a shooter's SHO at real time t of the aim. */
export function swayAmp(sho, t) {
  const base = Math.max(R.SWAY_MIN, R.SWAY_BASE * (1 - R.SWAY_SHO_K * statNorm(sho)));
  const ramp = smooth(0, R.SWAY_RAMP, t);
  const grow = clamp(1 + R.SWAY_GROW_RATE * Math.max(0, t - R.SWAY_GROW_AFTER), 1, R.SWAY_GROW_MAX);
  return base * ramp * grow;
}

/** The reticle's sway at real time t of the aim: { y, z } to add to the steered aim. */
export function swayOffset(seed, t, amp) {
  if (!seed || !(amp > 0)) return { y: 0, z: 0 };
  const [f1, f2, f3, f4] = R.SWAY_HZ;
  const w = Math.PI * 2;
  const z = amp * (0.7 * Math.sin(w * f1 * t + seed[0]) + 0.3 * Math.sin(w * f2 * t + seed[1]));
  const y = amp * R.SWAY_Y_SHARE * (0.7 * Math.sin(w * f3 * t + seed[2]) + 0.3 * Math.sin(w * f4 * t + seed[3]));
  return { y, z };
}

/** The release point: the shown reticle plus the hidden strike error. */
export function releasePoint(shown, sho, rnd = Math.random) {
  const k = R.SCATTER * Math.max(0.4, 1 - R.SWAY_SHO_K * statNorm(sho));
  return { y: shown.y + (rnd() * 2 - 1) * k * R.SWAY_Y_SHARE, z: shown.z + (rnd() * 2 - 1) * k };
}

/** Odds at a release point: { pMiss, missZ, missY, pSave }. */
export function riskOdds(point, { sho = 72, gk = 72 } = {}) {
  const az = Math.abs(point.z);
  const missZ = smooth(R.Z_RISK0, R.Z_RISK1, az);
  const missY = smooth(R.Y_RISK0, R.Y_RISK1, point.y);
  const pMiss = R.MISS_MAX * (1 - (1 - missZ) * (1 - missY));
  const corner = smooth(R.CORNER_Z0, R.CORNER_Z1, az);
  const high = smooth(1.5, 2.25, point.y);
  const c = clamp(corner * (1 + R.HIGH_BONUS * high), 0, 1);
  let pSave = R.SAVE_FLOOR + R.SAVE_CENTRE * Math.pow(1 - c, R.SAVE_POW);
  pSave *= 1 + R.GK_K * statNorm(gk);
  pSave *= 1 - R.SHO_SAVE_K * statNorm(sho);
  return { pMiss, missZ, missY, pSave: clamp(pSave, 0.02, 0.9) };
}

/** 'goal' | 'save' | 'post' | 'bar' | 'wide' | 'over' for a release point. */
export function riskOutcome(point, ratings = {}, rnd = Math.random) {
  const o = riskOdds(point, ratings);
  if (rnd() < o.pMiss) {
    if (o.missZ >= o.missY) return Math.abs(point.z) < R.POST_TO_WIDE[0] + rnd() * (R.POST_TO_WIDE[1] - R.POST_TO_WIDE[0]) ? 'post' : 'wide';
    return point.y < R.BAR_TO_OVER[0] + rnd() * (R.BAR_TO_OVER[1] - R.BAR_TO_OVER[0]) ? 'bar' : 'over';
  }
  return rnd() < o.pSave ? 'save' : 'goal';
}

/** Where the solved launch crosses the goal line for that outcome. */
export function riskTarget(outcome, point, rnd = Math.random) {
  const side = Math.sign(point.z) || 1;
  switch (outcome) {
    case 'post':
    case 'bar':
      return woodworkTarget(outcome, { y: clamp(point.y, 0.7, 2.3), z: point.z });
    case 'wide':
      return { y: clamp(point.y, 0.7, 2.2), z: side * (HW + BALL_RADIUS + 0.45 + rnd() * 0.6) };
    case 'over':
      return { y: GH + BALL_RADIUS + 0.35 + rnd() * 0.5, z: clamp(point.z, -HW + 0.8, HW - 0.8) };
    default:
      return { y: clamp(point.y, R.GOAL_Y_MIN, R.GOAL_Y_MAX), z: clamp(point.z, -R.GOAL_Z_MAX, R.GOAL_Z_MAX) };
  }
}

/**
 * The ATOMOWE UDERZENIE look on top of the aim: a miss of the aim stays a miss, a mistimed volley stays out
 * its own way (post / bar / save), a perfect one beats the keeper (no save), else the aim's outcome.
 * risk = null (the LEGENDA): the timing alone.
 */
export function mergeAtom(risk, grade, atomOut) {
  if (!risk) return atomOut;
  if (isSuperMiss(risk)) return risk;
  if (atomOut && atomOut !== 'goal') return atomOut;
  if (risk === 'save' && grade === 'perfect') return 'goal';
  return risk;
}
