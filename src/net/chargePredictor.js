// Online shot power bar from the local button (IDEALNY MOMENT STRZAŁU, src/game/shotSweetSpot.js).
//
// The server charges the shot from the hold / release bits it receives and judges the release against the
// sweet window. Both edges reach it with the same network delay, so the press -> release interval it
// measures is the one the player held. The snapshot's bar, though, is drawn ~RTT/2 + a snapshot +
// INTERP_DELAY_MS late: aiming the release at that bar would always land late. So while our shot charges,
// the client draws the bar from its own press time (same formula as MatchEngine: time / SHOT_CHARGE_DURATION,
// from 0.08), and the window from the snapshot. After the release the lagging server bar is hidden.
// Only for a press with the ball at our player's feet (a press without it is a tackle or a first-time
// shot, which has its own charge scale): everything else shows the server's values as before.

import { MATCH_TIMINGS } from '../game/constants.js';

const CONFIRM_MS = 260; // a fresh press shows the local bar this long before the server confirms the charge
const RELEASE_HIDE_MS = 380; // after the release the server bar (still growing in old snapshots) stays hidden

export class ChargePredictor {
  constructor() {
    this._held = false;
    this._start = 0;
    this._withBall = false;
    this._releasedAt = -1e9;
  }

  reset() {
    this._held = false;
    this._withBall = false;
    this._releasedAt = -1e9;
  }

  /** Mutates the sampled online state: shotCharge (and shotSweet after a release). */
  apply(state, input, nowMs) {
    if (!state) return state;
    const held = Boolean(input?.isShootHeld?.());
    if (held && !this._held) {
      const me = state.players?.find((p) => p.isControlled);
      this._start = nowMs;
      this._withBall = Boolean(me?.hasBall) && state.phase === 'playing';
    } else if (!held && this._held && this._withBall) {
      this._releasedAt = nowMs;
    }
    this._held = held;
    if (!this._withBall) return state;
    const server = Number(state.shotCharge) || 0;
    if (held) {
      const age = nowMs - this._start;
      if (server > 0 || age < CONFIRM_MS) {
        const t = age / 1000 / MATCH_TIMINGS.SHOT_CHARGE_DURATION;
        state.shotCharge = Math.min(1, Math.max(0.08, t));
      }
    } else if (nowMs - this._releasedAt < RELEASE_HIDE_MS) {
      state.shotCharge = 0;
      state.shotSweet = null;
    } else {
      this._withBall = false;
    }
    return state;
  }
}
