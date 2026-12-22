// KLOCKOWY VAR — the video review of a penalty, engine side only (no THREE, no DOM). Shared by:
//   - varReview.js            offline: the presenter (HUD, cameras, replay, monitor prop) runs this core;
//   - server/varDirector.js   online: the server decides, both clients play the same events.
//
// A foul in the box gives a penalty (fouls.js). About one in three (CHANCE) the VAR takes a look. The
// outcome is decided right at the whistle (a booked foul is always confirmed: no cards to take back):
//   'stands'    — RZUT KARNY PODTRZYMANY: the penalty goes ahead;
//   'cancelled' — BRAK RZUTU KARNEGO: no foul after all, the keeper restarts with a goal kick (a dropped
//                 ball in the box goes to the defending keeper anyway);
//   'dive'      — SYMULACJA: the "fouled" player is booked for diving, the defenders get a free kick.
// The restart waits (engine.varHold -> setPieces.holdSetPiece) while the review plays out, in real seconds:
//   armed    — the foul close-up (offline) / the whistle (online) first;
//   check    — the referee stops, hand to his ear: "VAR sprawdza…";
//   replay   — the foul again, framed as a VAR feed (meanwhile the referee goes to the pitch-side monitor);
//   signal   — at the monitor he draws the TV rectangle: "Analiza VAR";
//   decision — the call, the crowd, the restart (a new set piece for 'cancelled' / 'dive');
// then the hold is released. Everything goes out as engine events ('var_check', 'var_replay',
// 'var_signal', 'var_decision', 'var_end') so the referee, the presenter and the online clients follow
// the same script. Meanwhile the players run out of steam, then stand and stare at the foul spot
// (stepVarHold: the engine calls it in game time while engine.varHold is set).
import { PITCH } from './constants.js';
import { clamp, resolvePlayerCollisions } from './physics.js';
import { bookPlayer } from './fouls.js';
import { releaseSetPieceHold } from './setPieces.js';
import { lerpAngle, yawFromDir } from './ai.js';

export const VAR_TUNING = Object.freeze({
  CHANCE: 0.34, // penalties the VAR looks at
  P_CANCEL: 0.24, // of those: no penalty after all...
  P_DIVE: 0.12, // ...or a dive (the rest: the penalty stands)
  // real seconds
  START_DELAY: 0.25, // after the foul close-up (offline)
  NET_START_DELAY: 1.0, // after the whistle (online: no close-up)
  MAX_WAIT: 8, // the close-up must be over by then (then it starts anyway)
  CHECK_SEC: 1.25,
  REPLAY_SEC: 2.95,
  SIGNAL_SEC: 1.15,
  DECISION_SEC: 1.65,
  SKIP_DECISION_SEC: 1.1, // a skipped review still shows the call this long
  // the players while the restart waits (game time)
  HOLD_DAMP: 3.2, // 1/s velocity decay
  HOLD_TURN: 5, // 1/s turning toward the foul spot
  // the pitch-side monitor (on the far touchline, see varMonitorSpot)
  MONITOR_X: 13.5, // this far from the halfway line, on the foul's half
  MONITOR_OUT: 1.35, // this far beyond the touchline
  REF_AT_MONITOR: 1.25, // the referee stands this far along the line from it (toward the goal)
});

const T = VAR_TUNING;
export const VAR_OUTCOMES = Object.freeze(['stands', 'cancelled', 'dive']);

/**
 * Where the monitor stands and where the referee stands next to it, for a foul at x = foulX.
 * camSide: the broadcast camera's touchline (+1 south / -1 north): the monitor goes on the far one so the
 * TV picture sees its screen. Returns { x, z, refX, refZ, faceZ } (faceZ: the way it faces, toward the pitch).
 */
export function varMonitorSpot(foulX, camSide = 1) {
  const s = foulX < 0 ? -1 : 1;
  const far = camSide < 0 ? 1 : -1;
  const x = s * T.MONITOR_X;
  const z = far * (PITCH.HALF_WIDTH + T.MONITOR_OUT);
  return { x, z, refX: x + s * T.REF_AT_MONITOR, refZ: far * (PITCH.HALF_WIDTH + 0.35), faceZ: -far };
}

/** Who is happy with the call: the team that ends up better off ('stands' = the penalty team). */
export function varWinner(outcome, penaltyTeam) {
  const other = penaltyTeam === 'red' ? 'blue' : 'red';
  return outcome === 'stands' ? penaltyTeam : other;
}

export class VarCore {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {object} [o.hooks]  onArm(info), onStart(), onEnd(info)
   * @param {number} [o.chance]  share of penalties reviewed
   */
  constructor({ engine, hooks = {}, chance = T.CHANCE } = {}) {
    this.engine = engine;
    this.hooks = hooks;
    this.chance = chance;
    this.disabled = false; // the 1979 match (main.js setRetroRules): no VAR in those days
    this.phase = 'idle'; // 'idle' | 'armed' | 'check' | 'replay' | 'signal' | 'decision'
    this.t = 0;
    this.info = null; // { outcome, team (penalty for), foulTeam, foulerId, victimId, pos }
    this.forced = null; // debug: the next penalty foul is reviewed with this outcome
    this.reviews = 0;
  }

  get active() {
    return this.phase !== 'idle' && this.phase !== 'armed';
  }

  status() {
    return {
      phase: this.phase,
      t: Math.round(this.t * 100) / 100,
      outcome: this.info?.outcome || null,
      team: this.info?.team || null,
      forced: this.forced,
      reviews: this.reviews,
      hold: Boolean(this.engine?.varHold),
    };
  }

  /** Debug: the next penalty foul gets the VAR, with this outcome ('stands' | 'cancelled' | 'dive'). */
  force(outcome = 'stands') {
    this.forced = VAR_OUTCOMES.includes(outcome) ? outcome : 'stands';
    return this.forced;
  }

  resetMatch() {
    this.cancel();
    this.forced = null;
  }

  // -------------------------------------------------------------------------------------------------
  // Trigger
  // -------------------------------------------------------------------------------------------------

  /** Every engine event. A penalty foul may arm the review; returns true when it did. */
  handleEvent(evt) {
    if (!evt) return false;
    if (evt.type === 'card' && this.phase === 'armed' && evt.card === 'red' && evt.playerId === this.info?.foulerId) {
      // a sending-off is never taken back: no review (the penalty just goes ahead)
      this.cancel();
      return false;
    }
    if (evt.type !== 'foul' || evt.restart !== 'penalty' || this.phase !== 'idle' || this.disabled) return false;
    const e = this.engine;
    if ((e.shootout && !e.shootout.done) || e.blind || e.amp) return false; // (no VAR in BLIND FUTBOL, AMP FUTBOL)
    const forced = this.forced;
    if (!forced && Math.random() >= this.chance) return false;
    const fouler = e.players.find((p) => p.id === evt.playerId);
    const victim = e.players.find((p) => p.id === evt.victimId);
    if (!fouler || !victim) return false;
    if (evt.booking === 'red' || (evt.booking && (fouler.yellowCards || 0) > 0)) return false;
    this.forced = null;
    let outcome = forced;
    if (!outcome) {
      const r = Math.random();
      outcome = r < T.P_CANCEL ? 'cancelled' : r < T.P_CANCEL + T.P_DIVE ? 'dive' : 'stands';
      // a booked foul is a foul: only confirmed (a debug force still gets its way, the card stays)
      if (evt.booking) outcome = 'stands';
    }
    this.info = {
      outcome,
      team: evt.victimTeam,
      foulTeam: evt.team,
      foulerId: evt.playerId,
      victimId: evt.victimId,
      pos: { x: evt.pos?.x ?? victim.pos.x, z: evt.pos?.z ?? victim.pos.z },
    };
    this.phase = 'armed';
    this.t = 0;
    this._wait = 0;
    e.varHold = { victimId: evt.victimId, look: { ...this.info.pos }, down: true };
    this.hooks.onArm?.(this.info);
    return true;
  }

  /** Per real frame while armed: waits until busy is false for startDelay, then starts. True while armed. */
  tickArmed(dt, busy = false, startDelay = T.START_DELAY) {
    if (this.phase !== 'armed') return false;
    const e = this.engine;
    // (the set piece is set up right after the foul event: give it a moment)
    if ((e.phase !== 'set_piece' || !e.setPiece) && this.t > 0.5) {
      this.cancel();
      return false;
    }
    this.t += dt;
    if (busy && this.t < T.MAX_WAIT) {
      this._wait = 0;
      return true;
    }
    this._wait += dt;
    if (this._wait >= startDelay && e.setPiece) this._start();
    return this.phase === 'armed';
  }

  _start() {
    this.reviews++;
    this._enter('check');
    this._emit({ type: 'var_check', ...this._pub() });
    this.hooks.onStart?.();
  }

  _pub() {
    const i = this.info;
    return { team: i.team, foulTeam: i.foulTeam, foulerId: i.foulerId, victimId: i.victimId, pos: { ...i.pos } };
  }

  _enter(phase) {
    this.phase = phase;
    this.t = 0;
  }

  _emit(evt) {
    this.engine._emitEvent?.(evt);
  }

  // -------------------------------------------------------------------------------------------------
  // Per real frame while active
  // -------------------------------------------------------------------------------------------------

  step(dt) {
    if (this.phase === 'idle' || this.phase === 'armed') return;
    const e = this.engine;
    if (e.phase !== 'set_piece' || !e.setPiece) {
      this.cancel();
      return;
    }
    this.t += dt;
    if (this.phase === 'check' && this.t >= T.CHECK_SEC) {
      this._enter('replay');
      this._emit({ type: 'var_replay', ...this._pub() });
    } else if (this.phase === 'replay' && this.t >= T.REPLAY_SEC) {
      this._enter('signal');
      this._emit({ type: 'var_signal', ...this._pub() });
    } else if (this.phase === 'signal' && this.t >= T.SIGNAL_SEC) {
      this._decide();
    } else if (this.phase === 'decision' && this.t >= (this._decisionSec || T.DECISION_SEC)) {
      this._end();
    }
  }

  /** Skip (offline): straight to the call, or out of it. */
  skip() {
    if (this.phase === 'check' || this.phase === 'replay' || this.phase === 'signal') {
      this._decide(T.SKIP_DECISION_SEC);
      return true;
    }
    if (this.phase === 'decision' && this.t > 0.35) {
      this._end();
      return true;
    }
    return false;
  }

  _decide(sec = T.DECISION_SEC) {
    const e = this.engine;
    const i = this.info;
    this._decisionSec = sec;
    this._enter('decision');
    if (e.varHold) e.varHold.down = false; // the fouled man gets up for the call
    this._emit({ type: 'var_decision', outcome: i.outcome, skipped: sec !== T.DECISION_SEC, ...this._pub() });
    if (i.outcome === 'stands') return;
    // no foul after all: off the stats (matchStats.js reverts its own count on 'var_decision')
    const fouler = e.players.find((p) => p.id === i.foulerId) || e.sentOff.find((p) => p.id === i.foulerId);
    if (fouler) fouler.fouls = Math.max(0, (fouler.fouls || 0) - 1);
    if (e.stats?.fouls) e.stats.fouls[i.foulTeam] = Math.max(0, (e.stats.fouls[i.foulTeam] || 0) - 1);
    const victim = e.players.find((p) => p.id === i.victimId) || null;
    if (i.outcome === 'dive' && victim) {
      // the diver: booked (a second yellow sends him off), a free kick to the defenders where he went down
      const pos = { x: victim.pos.x, z: victim.pos.z };
      bookPlayer(e, victim, 'yellow', 'dive');
      e._setupSetPiece({ type: 'free_kick', team: i.foulTeam, pos });
    } else {
      // the keeper restarts
      e._setupSetPiece({ type: 'goal_kick', team: i.foulTeam, pos: { x: i.pos.x, z: i.pos.z } });
    }
  }

  _end() {
    const info = this.info;
    this._release();
    this._emit({ type: 'var_end', outcome: info?.outcome || null, team: info?.team || null });
    this.hooks.onEnd?.(info);
  }

  _release() {
    const e = this.engine;
    if (e.varHold) {
      e.varHold = false;
      if (e.phase === 'set_piece' && e.setPiece) releaseSetPieceHold(e);
    }
    this.phase = 'idle';
    this.t = 0;
    this.info = null;
  }

  cancel() {
    if (this.phase === 'idle') return;
    this._release();
  }
}

/**
 * The players while engine.varHold is set (game time, MatchEngine's set-piece branch): they run out of
 * steam, then stand and stare at the foul spot; the fouled man stays down until the call.
 */
export function stepVarHold(engine, dt) {
  const hold = engine.varHold;
  if (!hold || !(dt > 0)) return;
  const k = Math.exp(-T.HOLD_DAMP * dt);
  const look = hold.look;
  for (const p of engine.players) {
    p.vel.x *= k;
    p.vel.z *= k;
    p.pos.x = clamp(p.pos.x + p.vel.x * dt, -PITCH.HALF_LENGTH - 1, PITCH.HALF_LENGTH + 1);
    p.pos.z = clamp(p.pos.z + p.vel.z * dt, -PITCH.HALF_WIDTH - 1, PITCH.HALF_WIDTH + 1);
    p.speed = Math.hypot(p.vel.x, p.vel.z);
    p.tackleTimer = 0;
    if (p.speed < 0.6) {
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
      p.animState = 'idle';
    } else {
      p.animState = 'run';
    }
    if (p.id === hold.victimId && hold.down) {
      p.stunTimer = Math.max(p.stunTimer || 0, 0.3); // still rolling about on the turf
      continue;
    }
    if (look && !p.isGK && p.speed < 2 && !(p.stunTimer > 0)) {
      const want = yawFromDir(look.x - p.pos.x, look.z - p.pos.z, p.yaw);
      p.yaw = lerpAngle(p.yaw, want, 1 - Math.exp(-T.HOLD_TURN * dt));
    }
  }
  resolvePlayerCollisions(engine.players);
}
