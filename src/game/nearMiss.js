// PRAWIE GOL — the "almost" moments: a hard shot onto the post / the bar, a ball booted off the goal line
// (lineClearCore.js). Presentation only: nothing here touches the engine, the match clock or the online
// sync. The same rules serve offline (engine events) and online (the server's events), so both play alike.
//
//   nearMissOf(evt)  -> { kind: 'post' | 'bar' | 'line', pos, k } for a big enough moment, else null
//   MicroHitStop     -> a 45-60 ms freeze of the picture (client side): `scale` multiplies world.timeScale
//                       (figures, ball FX, crowd), `lagMs` holds back the online interpolation time and then
//                       catches up; the engine / server never see it.
// Users: main.js (hit-stop, world FX), audio.js (hush + bell + OOOH), haptics.js (two-pulse buzz).
// Also KLOCKOWE OKO JASTRZĘBIA (the goal-line verdict in centimetres, below: GoalLineWatch).
import { PITCH, BALL_RADIUS } from './constants.js';

export const NEAR_MISS_TUNING = Object.freeze({
  STRONG_SPEED: 13, // u/s at the woodwork ('post' event speed) that counts as a hard shot
  HIT_STOP_SEC: 0.056, // the freeze on a hard post / bar hit (real s)...
  HIT_STOP_FULL_SPEED: 30, // ...from 0.046 s at STRONG_SPEED up to HIT_STOP_SEC at this speed
  HIT_STOP_MIN_SEC: 0.046,
  HIT_STOP_LINE_SEC: 0.05, // the ball booted off the line
  HIT_STOP_SCALE: 0.04, // world time scale during the freeze
  CATCH_UP_SEC: 0.16, // online: the held-back interpolation time is made up over this long
  HUSH_SEC: 0.135, // audio: the stands hold their breath this long...
  HUSH_LEVEL: 0.12, // ...down to this share of the chant
});

const N = NEAR_MISS_TUNING;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** The almost-goal a match event stands for (hard woodwork, a line clearance), or null. */
export function nearMissOf(evt) {
  if (!evt?.type) return null;
  if (evt.type === 'post' || evt.type === 'crossbar') {
    const speed = Number(evt.speed) || 0;
    if (speed < N.STRONG_SPEED) return null;
    const k = clamp01((speed - N.STRONG_SPEED) / (N.HIT_STOP_FULL_SPEED - N.STRONG_SPEED));
    return { kind: evt.bar || evt.type === 'crossbar' ? 'bar' : 'post', pos: evt.pos || null, k, speed };
  }
  if (evt.type === 'kick' && evt.lineClear) return { kind: 'line', pos: evt.pos || null, k: 1, speed: 0 };
  return null;
}

/** Freeze length (real s) for a near miss. */
export function nearMissHitStopSec(nm) {
  if (!nm) return 0;
  if (nm.kind === 'line') return N.HIT_STOP_LINE_SEC;
  return N.HIT_STOP_MIN_SEC + (N.HIT_STOP_SEC - N.HIT_STOP_MIN_SEC) * clamp01(nm.k);
}

/**
 * Client-side micro hit-stop. trigger(sec, delaySec) once per moment; update(realDt) every frame, then read
 * `scale` (world time scale multiplier) and `lagMs` (online: sample the interpolator this much earlier).
 */
export class MicroHitStop {
  constructor() {
    this.reset();
  }

  reset() {
    this.delay = 0;
    this.left = 0;
    this.lagMs = 0;
    this.scale = 1;
    this._catchRate = 0;
  }

  /** Start a freeze of `sec` after `delaySec` (online: the interpolation delay, so it lands on the hit). */
  trigger(sec, delaySec = 0) {
    if (!(sec > 0)) return;
    if (this.left > 0 || this.delay > 0) {
      this.left = Math.max(this.left, sec); // two hits at once: one freeze
      return;
    }
    this.delay = Math.max(0, delaySec);
    this.left = sec;
  }

  get active() {
    return this.left > 0 && this.delay <= 0;
  }

  update(realDt) {
    const dt = Math.min(Math.max(Number(realDt) || 0, 0), 0.1);
    this.scale = 1;
    if (this.delay > 0) {
      this.delay -= dt;
      if (this.delay > 0) return;
    }
    if (this.left > 0 && dt > 0) {
      const d = Math.min(this.left, dt);
      this.left -= d;
      if (this.left < 1e-4) this.left = 0;
      // (a frame only partly inside the freeze runs at the blend: the freeze lasts its exact length)
      this.scale = 1 - (d / dt) * (1 - N.HIT_STOP_SCALE);
      this.lagMs += d * 1000 * (1 - N.HIT_STOP_SCALE);
      this._catchRate = this.lagMs / N.CATCH_UP_SEC; // ms of lag made up per real second afterwards
      return;
    }
    if (this.lagMs > 0) this.lagMs = Math.max(0, this.lagMs - this._catchRate * dt);
  }
}

// ============================================================================================================
// KLOCKOWE OKO JASTRZĘBIA (Hawk-Eye): the goal-line graphic after a goal by centimetres or a ball kept out on
// the line. Measured on the client only, from the ball it draws (offline: the engine's state; online: the
// interpolated snapshot), so the network protocol and the server are untouched and both modes play alike.
//
// The rule: a goal needs the WHOLE ball over the line. The margin is how far the ball's trailing edge is past
// the plane of the goal line (x = ±PITCH.HALF_LENGTH):  margin = x·side − HALF_LENGTH − BALL_RADIUS
//   margin ≥ 0  -> the whole ball is over;  −2R < margin < 0 -> it still overlaps the line.
// Centimetres are on the ball's scale: the game's ball stands for a real one (radius 11 cm).
//
//   ballLineMargin(pos, side)    -> margin (game units) of a ball at pos against the goal at x = side·HL
//   marginToCm(margin)           -> centimetres, rounded away from zero (never "0 cm")
//   goalLineAllowed(ctx)         -> false in TRENING, ROZWAŁKA (walled goals), the 1979 film modes
//   GoalLineWatch                -> samples the ball near each goal mouth, takes match events
//                                   (goal / line clearance / save / woodwork) and returns a verdict
//                                   { verdict: 'goal' | 'no_goal', cm, margin, side, y, z, cause } once due.
// User: ui/goalLineHud.js (corner panel, scoreboard frame, the referee's watch beep), wired in main.js.
// ============================================================================================================

export const GOAL_LINE_TUNING = Object.freeze({
  CM_PER_UNIT: 11 / BALL_RADIUS, // ball scale: BALL_RADIUS units = 11 cm
  GOAL_MAX_CM: 15, // a goal shows when the whole ball got at most this far over the line
  NO_GOAL_MAX_CM: 20, // kept out (save, woodwork) while still overlapping the line by at least 2 cm (2R = 22 cm)
  // a defender's clearance off the line: the engine's lunge meets the ball a stride before the line, so it
  // shows while the ball's leading edge got within one ball's width of the line (2R + 2R = 44 cm)
  CLEAR_MAX_CM: 44,
  ZONE: 3.2, // samples are kept while the ball's centre is within this of the goal line (either side)
  MOUTH_Z: PITCH.GOAL_HALF_WIDTH - BALL_RADIUS * 0.18, // inside the posts (the engine's goal test)
  MOUTH_Y: PITCH.GOAL_HEIGHT - BALL_RADIUS * 0.12, // under the bar
  BUFFER_SEC: 2.6, // samples kept per goal
  LOOKBACK_SEC: 0.9, // a verdict looks this far back from its event...
  GOAL_WATCH_SEC: 0.45, // ...and this far on (a goal: how deep it got; then it is decided)
  KEPT_WATCH_SEC: 0.6, // a clearance / save / woodwork: wait this long to see no goal follows...
  KEPT_MAX_SEC: 2.4, // ...and while the ball is still loose on the line, up to this long (then no call)
  KEPT_AWAY: 0.35, // "off the line": this much (game units) short of its deepest point, out of the zone...
  HELD_SEC: 0.4, // ...or held this long (a keeper's fumble over his own line is a goal: a brief touch is not a catch)
  SETTLE_MAX_SEC: 1.3, // a goal still rolling deeper at its watch end: wait up to this long (then no call)
  EVENT_NEAR: 3.2, // a save / clearance counts within this of the line (its event position)
  TELEPORT: 6, // a jump this big between two samples (kickoff, a reset): the samples are dropped
  COOLDOWN_SEC: 3.5, // between two graphics
  SHOW_SEC: 2.8, // the graphic's length (ui/goalLineHud.js)
});

const GL = GOAL_LINE_TUNING;
const sideOf = (x) => (x < 0 ? -1 : 1);

/** Margin (game units) of the ball's trailing edge past the goal line at x = side·HALF_LENGTH (+ = all over). */
export function ballLineMargin(pos, side) {
  const x = Number(pos?.x);
  if (!Number.isFinite(x)) return -Infinity;
  return x * (side < 0 ? -1 : 1) - PITCH.HALF_LENGTH - BALL_RADIUS;
}

/** Game units -> whole centimetres (ball scale), rounded away from zero: a ball never shows "0 cm". */
export function marginToCm(margin) {
  const cm = (Number(margin) || 0) * GL.CM_PER_UNIT;
  const a = Math.max(1, Math.round(Math.abs(cm)));
  return cm < 0 ? -a : a;
}

/** "+3 cm" / "-12 cm" (the minus is a real minus sign: U+2212). */
export function formatLineCm(cm) {
  const n = Math.round(Number(cm) || 0);
  return `${n < 0 ? '−' : '+'}${Math.abs(n)} cm`;
}

/**
 * Whether the graphic may run at all. ctx: { mode: appMode ('match' | 'online' | 'training' | ...),
 * mayhem (ROZWAŁKA: the walled goals), retro (the 1979 film: no goal-line technology then) }.
 */
export function goalLineAllowed(ctx = {}) {
  if (!ctx || ctx.mayhem || ctx.retro) return false;
  return ctx.mode === 'match' || ctx.mode === 'online';
}

/** The verdict a measured margin gives, or null when it is no close call. cause 'clear': CLEAR_MAX_CM. */
export function goalLineVerdict(margin, scored, cause = null) {
  if (!Number.isFinite(margin)) return null;
  const cm = margin * GL.CM_PER_UNIT;
  if (scored) {
    // (the engine credits a goal a little early: a margin under 0 would contradict the rule, so no graphic)
    if (cm < 0 || cm > GL.GOAL_MAX_CM) return null;
    return { verdict: 'goal', cm: marginToCm(margin), margin };
  }
  if (cm >= 0 || cm < -(cause === 'clear' ? GL.CLEAR_MAX_CM : GL.NO_GOAL_MAX_CM)) return null;
  return { verdict: 'no_goal', cm: marginToCm(margin), margin };
}

export class GoalLineWatch {
  constructor() {
    this.reset();
  }

  /** Everything forgotten (a new match, half, the menu). */
  reset() {
    this.clock = 0;
    this.samples = { '-1': [], 1: [] };
    this.pending = [];
    this._last = null;
    this._lastShown = { at: -1e9, verdict: null };
  }

  /** Pending calls dropped and the samples cleared (a kickoff; a pause / replay hides the graphic). */
  clearPending() {
    this.pending = [];
    this.samples = { '-1': [], 1: [] };
    this._last = null;
  }

  /**
   * Per frame with the ball the screen shows ({ pos: { x, y, z } }) or null. dt: play time (slow motion
   * slows the watch too). held: somebody has the ball (held HELD_SEC: a keeper's catch ends a "kept out" call).
   */
  sample(ball, dt, { held = false } = {}) {
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.25);
    this.clock += step;
    this._heldFor = held ? (this._heldFor || 0) + step : 0;
    const p = ball?.pos;
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    const last = this._last;
    if (last && Math.hypot(p.x - last.x, p.z - last.z) > GL.TELEPORT) this.samples = { '-1': [], 1: [] };
    this._last = { x: p.x, z: p.z };
    const side = sideOf(p.x);
    const buf = this.samples[side];
    const near = Math.abs(Math.abs(p.x) - PITCH.HALF_LENGTH) <= GL.ZONE;
    if (near) {
      const inMouth = Math.abs(p.z) < GL.MOUTH_Z && (Number(p.y) || 0) < GL.MOUTH_Y;
      buf.push({ t: this.clock, m: ballLineMargin(p, side), y: Number(p.y) || BALL_RADIUS, z: p.z, mouth: inMouth, held: this._heldFor >= GL.HELD_SEC });
    }
    for (const s of [-1, 1]) {
      const b = this.samples[s];
      while (b.length && b[0].t < this.clock - GL.BUFFER_SEC) b.shift();
    }
  }

  /**
   * A match event (offline: the engine's; online: the server's). delaySec: online, how far the picture runs
   * behind the events (the interpolation delay), so the watch waits for the ball to get there on screen.
   */
  note(evt, { delaySec = 0 } = {}) {
    const type = evt?.type;
    if (!type) return;
    if (type === 'kickoff' || type === 'halftime' || type === 'second_half' || type === 'fulltime') {
      this.clearPending();
      return;
    }
    const pos = evt.pos || evt.goalPos || null;
    const at = this.clock + Math.max(0, Number(delaySec) || 0);
    if (type === 'goal' || type === 'goal_scored') {
      if (evt.shootout) return; // (a shootout kick has its own board)
      const side = Number.isFinite(pos?.x) ? sideOf(pos.x) : null;
      if (side == null) return;
      // a goal overrules a 'kept out' call at that end; the same goal twice (online: 'goal' and 'goal_scored'): once
      this.pending = this.pending.filter((c) => c.side !== side || c.scored);
      if (this.pending.some((c) => c.scored && c.side === side && Math.abs(c.at - at) < 1)) return;
      this.pending.push({ scored: true, side, at, due: at + GL.GOAL_WATCH_SEC, cause: 'goal' });
      return;
    }
    let cause = null;
    if (type === 'kick' && evt.lineClear) cause = 'clear';
    else if (type === 'save') cause = 'save';
    else if (type === 'post' || type === 'crossbar') cause = evt.bar || type === 'crossbar' ? 'bar' : 'post';
    if (!cause) return;
    const side = Number.isFinite(evt.side) && evt.side !== 0 ? sideOf(evt.side) : Number.isFinite(pos?.x) ? sideOf(pos.x) : null;
    if (side == null) return;
    if (pos && Number.isFinite(pos.x) && Math.abs(Math.abs(pos.x) - PITCH.HALF_LENGTH) > GL.EVENT_NEAR) return;
    if (this.pending.some((c) => c.side === side)) return; // one call per goal at a time
    this.pending.push({ scored: false, side, at, due: at + GL.KEPT_WATCH_SEC, cause });
  }

  /** The deepest in-mouth sample of `side` in [from, to] (game units), or null. */
  _deepest(side, from, to) {
    let best = null;
    for (const s of this.samples[side]) {
      if (s.t < from || s.t > to || !s.mouth) continue;
      if (!best || s.m > best.m) best = s;
    }
    return best;
  }

  /** After sample(): a verdict that has come due, or null. */
  poll() {
    if (!this.pending.length) return null;
    const now = this.clock;
    let out = null;
    const keep = [];
    for (const c of this.pending) {
      if (now < c.due) {
        keep.push(c);
        continue;
      }
      if (out) continue; // (two at once: the first; the other is dropped)
      const best = this._deepest(c.side, c.at - GL.LOOKBACK_SEC, now);
      if (!best) continue;
      const buf = this.samples[c.side];
      const b = buf[buf.length - 1];
      const fresh = b && b.t > now - 0.1; // (the ball is still near this goal)
      if (c.scored) {
        // still rolling deeper over the line: wait for it to settle (the deepest point decides); a ball still
        // creeping in after SETTLE_MAX_SEC is no close call
        const a = buf[buf.length - 2];
        const rising = fresh && a && b.m > a.m + 1e-4;
        if (rising) {
          if (now - c.at >= GL.SETTLE_MAX_SEC || best.m * GL.CM_PER_UNIT > GL.GOAL_MAX_CM) continue;
          c.due = now + 0.08;
          keep.push(c);
          continue;
        }
      } else if (fresh && !b.held && b.mouth && b.m > best.m - GL.KEPT_AWAY) {
        // kept out... but the ball is still loose on the line: it may yet go in, so no verdict yet
        if (now - c.at < GL.KEPT_MAX_SEC) {
          c.due = now + 0.08;
          keep.push(c);
        }
        continue;
      }
      const v = goalLineVerdict(best.m, c.scored, c.cause);
      if (!v) continue;
      // (a goal right after a "kept out" graphic is still shown: it overrules it)
      const last = this._lastShown;
      if (now - last.at < GL.COOLDOWN_SEC && !(v.verdict === 'goal' && last.verdict !== 'goal')) continue;
      this._lastShown = { at: now, verdict: v.verdict };
      out = { ...v, side: c.side, y: best.y, z: best.z, cause: c.cause };
    }
    this.pending = keep;
    return out;
  }
}
