// The super shot's own QTEs — the pure parts (no THREE, no DOM), shared by the offline super shot
// (game/superShot.js + superShotVariants.js), the server (server/superDirector.js) and the online film
// (net/onlineCinematics.js), so every machine runs the same clocks, windows, grades and odds.
//
// 1) TIMING PRZY ATOMOWYM UDERZENIU (the 'juggle' look, also the LEGENDA's 'atom'): from the moment he leaves
//    the grass the variant's clock slows down (atomClock: he hangs at the top of the leap) and a ring closes
//    in on a gold sweet spot over the ball; the sweet spot is the top of the leap (VARIANT_TUNING.J_STRIKE on
//    the variant clock). Shoot (D / Space, pad X, touch: the ring itself) — the volley goes off at the press:
//      perfect (|err| <= PERFECT)  "Nie do obrony!": a rocket, extra rings / flash; always a goal offline,
//                                  online no fluke save and SUPER OBRONA's odds x PERFECT_SAVE_MULT
//      good    (|err| <= GOOD)     as before (offline a goal, online the usual keeper / SUPER OBRONA)
//      early / late                P_GOAL chance it still goes in (the usual flow), else WEAK_SPLIT:
//                                  the post, the bar or the keeper's save (no SUPER OBRONA needed)
//    No press by LATE_SEC after the sweet spot = 'late' (he scuffs it as it drops past his boot).
//    Online the server grades with its own clock, shifted by NET_LAG (the client sees the ring about that
//    much later, plus the trip of the press), and sends the grade / outcome in the snapshot.
//
// 2) INTERAKTYWNY RAJD LEGENDY (game/legendRun.js): before every defender the run's story clock crawls
//    (legendRun.js RAJD_TUNING.Q_*), an arrow ← ↑ ↓ → shows (in screen space) and the player has from the
//    prompt (d.qOpen) to the beat (d.qClose) + GRACE to push that way (arrow keys, stick / d-pad, touch: the
//    arrow itself or a swipe). RajdJudge reads the screen direction of the move vector (screenDir, through
//    the input's screenBasis — online the server inverts the client's own basis, like the super shot's aim)
//    and decides each defender once: the first fresh direction in the window, right = clean, wrong / none =
//    Kmiecik stumbles (legendRun.js: a stagger after the beat, he keeps going). The results go into the plan
//    (setLegendRunResults) and online into the snapshot (seq.rajdRes), so both clients show the same stumbles.
import { VARIANT_TUNING as V } from './superShotPaths.js';

export const ATOM_QTE = Object.freeze({
  FROM: V.J_TAKEOFF + 0.12, // variant s: he is off the grass — the hang (slow motion) and the ring begin
  RAMP: 0.18, // real s for the variant clock to slow down
  RATE: 0.6, // variant s per real s while he hangs
  ARM: 0.1, // real s after the ring opens before a press counts (a mashed button)
  PERFECT: 0.05, // |press − sweet spot| (real s)
  GOOD: 0.11,
  LATE_SEC: 0.18, // after the sweet spot: then it is struck anyway ('late')
  RING_START: 2.9, // closing ring scale when it opens (1 = on the sweet spot)
  NET_LAG: 0.12, // server: its sweet spot this much later (display delay + the press's trip)
  P_GOAL: Object.freeze({ perfect: 1, good: 1, early: 0.4, late: 0.4 }),
  WEAK_SPLIT: Object.freeze({ post: 0.3, bar: 0.2, save: 0.5 }), // the early / late shots that stay out
  PERFECT_SAVE_MULT: 0.5, // online: SUPER OBRONA's save odds against a perfect one
  HOLD_MISS: 1.5, // real s on the post / bar / save before the camera hands back
});

const A = ATOM_QTE;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;

/** Variant time (superShotPaths.js clock) at real time t from the start of the juggle. */
export function atomClock(t) {
  if (t <= A.FROM) return t;
  const x = t - A.FROM;
  const r = A.RAMP;
  const k = A.RATE;
  if (x < r) return A.FROM + x - ((1 - k) * x * x) / (2 * r);
  return A.FROM + (r * (1 + k)) / 2 + k * (x - r);
}

/** Real time from the start of the juggle at which the variant clock reaches vt. */
export function atomRealAt(vt) {
  if (vt <= A.FROM) return vt;
  const y = vt - A.FROM;
  const r = A.RAMP;
  const k = A.RATE;
  const yr = (r * (1 + k)) / 2;
  if (y >= yr) return A.FROM + r + (y - yr) / k;
  const c = (1 - k) / (2 * r);
  return A.FROM + (1 - Math.sqrt(Math.max(0, 1 - 4 * c * y))) / (2 * c);
}

/** Real s from the start of the juggle: the ring opens / the sweet spot (top of the leap) / the last chance. */
export const ATOM_OPEN = A.FROM;
export const ATOM_SWEET = atomRealAt(V.J_STRIKE);
export const ATOM_END = ATOM_SWEET + A.LATE_SEC;

/** err = press − sweet spot (real s); null = no press (late). */
export function atomGrade(err) {
  if (err == null) return 'late';
  const a = Math.abs(err);
  return a <= A.PERFECT ? 'perfect' : a <= A.GOOD ? 'good' : err < 0 ? 'early' : 'late';
}

/** 'goal' | 'post' | 'bar' | 'save' for a grade (rnd: () => 0..1). */
export function atomOutcome(grade, rnd = Math.random) {
  if (rnd() < (A.P_GOAL[grade] ?? 1)) return 'goal';
  const r = rnd();
  const S = A.WEAK_SPLIT;
  return r < S.post ? 'post' : r < S.post + S.bar ? 'bar' : 'save';
}

/**
 * The closing ring at real time t of the juggle: on, k (ring scale, 1 = sweet spot), hot (inside the good
 * window). sweet = the sweet spot on the caller's clock (ATOM_SWEET).
 */
export function atomRing(t, sweet = ATOM_SWEET) {
  const on = t >= ATOM_OPEN && t <= sweet + A.LATE_SEC;
  const e = t - sweet;
  const k = e <= 0 ? lerp(A.RING_START, 1, clamp((t - ATOM_OPEN) / Math.max(0.1, sweet - ATOM_OPEN), 0, 1)) : 1 - (e / A.LATE_SEC) * 0.3;
  return { on, k, hot: Math.abs(e) <= A.GOOD };
}

/**
 * Where the shot is sent instead when it hits the woodwork: the post on the aimed side (the ball's centre a
 * little outside the post, so it glances back out) or the bar (just above it). PITCH-free numbers (goal
 * 3.8 m half-width, 3.0 m high, posts r 0.14).
 */
export function woodworkTarget(kind, aim) {
  const side = Math.sign(aim?.z) || 1;
  if (kind === 'bar') return { y: 3.0 + 0.16, z: clamp(aim?.z ?? 0, -2.6, 2.6) };
  return { y: clamp(aim?.y ?? 1.4, 0.7, 2.2), z: side * (3.8 + 0.16) };
}

// =============================================================================
// RAJD LEGENDY: direction prompts
// =============================================================================
export const RAJD_QTE = Object.freeze({
  MIN_MAG: 0.5, // stick / swipe strength that counts as a push
  MIN_AXIS: 0.55, // the dominant screen axis must be at least this (a diagonal = the stronger axis)
  GRACE: 0.05, // real s after the beat a push still counts (offline)
  NET_GRACE: 0.2, // the same on the server (the client sees the prompt later, the push travels)
  AUTO_AT: 0.3, // debug auto-press: real s after the prompt opens
});

export const RAJD_DIRS = Object.freeze(['left', 'up', 'down', 'right']);
/** Screen-space unit vector (x = right, y = down) of each prompt direction. */
export const RAJD_DIR_VEC = Object.freeze({
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 }),
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
});

/**
 * The screen direction a world move vector points at (input.getMoveVector() + input.screenBasis):
 * 'left' | 'right' | 'up' | 'down' | null (no push / too weak).
 */
export function screenDir(mv, basis = null) {
  if (!mv?.active) return null;
  const mag = Number.isFinite(mv.magnitude) ? mv.magnitude : 1;
  if (mag < RAJD_QTE.MIN_MAG) return null;
  const b = basis || { right: { x: 1, z: 0 }, down: { x: 0, z: 1 } };
  const sx = mv.x * b.right.x + mv.z * b.right.z;
  const sy = mv.x * b.down.x + mv.z * b.down.z;
  if (Math.max(Math.abs(sx), Math.abs(sy)) < RAJD_QTE.MIN_AXIS) return null;
  return Math.abs(sx) >= Math.abs(sy) ? (sx > 0 ? 'right' : 'left') : sy > 0 ? 'down' : 'up';
}

/**
 * Decides each defender of a legendRun plan once (plan.defs[i].qOpen / qClose / dir). step() every frame
 * with the run clock and the current screen direction; it returns the index decided in this frame (-1:
 * none). res[i]: null (not yet), 1 (clean), 0 (stumble).
 */
export class RajdJudge {
  constructor(plan, { grace = RAJD_QTE.GRACE, auto = null } = {}) {
    this.plan = plan;
    this.grace = grace;
    this.auto = auto; // debug: 'hit' | 'miss' | [true, false, ...] per defender | null
    this.res = plan.defs.map(() => null);
    this.cur = -1;
    this.prev = null;
  }

  /** The defender whose prompt is up at run time t (-1: none). */
  current(t) {
    for (let i = 0; i < this.plan.defs.length; i++) {
      const d = this.plan.defs[i];
      if (t < d.qOpen) return -1;
      if (t <= d.qClose + this.grace && this.res[i] == null) return i;
    }
    return -1;
  }

  step(t, dir) {
    const defs = this.plan.defs;
    let i = -1;
    for (let k = 0; k < defs.length; k++) {
      if (this.res[k] != null) continue;
      if (t >= defs[k].qOpen) i = k;
      break;
    }
    if (i < 0) {
      this.prev = dir;
      return -1;
    }
    const d = defs[i];
    if (i !== this.cur) {
      // a direction already held when the arrow shows does not count: it has to be a fresh push
      this.cur = i;
      this.prev = dir;
    }
    const auto = Array.isArray(this.auto) ? (this.auto[i] == null ? null : this.auto[i] ? 'hit' : 'miss') : this.auto;
    if (auto && t >= d.qOpen + RAJD_QTE.AUTO_AT) return this._decide(i, auto === 'hit' ? 1 : 0);
    if (dir && dir !== this.prev) {
      this.prev = dir;
      return this._decide(i, dir === d.dir ? 1 : 0);
    }
    this.prev = dir;
    if (t > d.qClose + this.grace) return this._decide(i, 0);
    return -1;
  }

  _decide(i, ok) {
    this.res[i] = ok;
    return i;
  }

  /** Everything still open counts as a stumble (the run was cut short / skipped). */
  closeAll() {
    for (let i = 0; i < this.res.length; i++) if (this.res[i] == null) this.res[i] = 0;
  }
}
