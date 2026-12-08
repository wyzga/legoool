// PRAWIE GOL — the "almost" moments: a hard shot onto the post / the bar, a ball booted off the goal line
// (lineClearCore.js). Presentation only: nothing here touches the engine, the match clock or the online
// sync. The same rules serve offline (engine events) and online (the server's events), so both play alike.
//
//   nearMissOf(evt)  -> { kind: 'post' | 'bar' | 'line', pos, k } for a big enough moment, else null
//   MicroHitStop     -> a 45-60 ms freeze of the picture (client side): `scale` multiplies world.timeScale
//                       (figures, ball FX, crowd), `lagMs` holds back the online interpolation time and then
//                       catches up; the engine / server never see it.
// Users: main.js (hit-stop, world FX), audio.js (hush + bell + OOOH), haptics.js (two-pulse buzz).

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
