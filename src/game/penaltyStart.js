// KARNY ŁYKI (POWROTY NA REYMONTA, Wisła – Blues Londyn, 24 May 1936): the match's action. That day the only goal
// was Antoni Łyko's penalty in the 45th minute (1:0). The action is a real match (main.js startComebackMatch with
// { penalty: true }) set to that moment: the 1st half's 45:00, 0:0, Woźniak just brought down in their box and
// Łyko on the ball for the penalty (setPieces.js: the usual penalty, aimed and struck by the player).
//   scored (also from the rebound)        -> the half-time whistle, the 2nd half, and full time decides:
//                                            Wisła ahead = the action won (the picker's tick, comebackMode record)
//   saved / wide / over / not in by then -> "jeszcze raz": the same penalty again after a beat (it has to go in)
// The engine's own end-of-half whistle waits (an instance override of _whistleDue) until the penalty is in.
import { PITCH } from './constants.js';
import { attackDir, oppGoalX, setSidesSwapped } from './sides.js';
import { clearLiveSetPiece } from './setPieces.js';
import { resetAerial } from './aerials.js';
import { resetGoalkeeperState, computeKeeperSetPosition } from './ai.js';
import { resetBallAt } from './physics.js';
import { BALL_RADIUS } from './constants.js';
import { recordComebackTry, recordComebackWin } from './comebackMode.js';

export const PENALTY_START_TUNING = Object.freeze({
  MISS_SEC: 3.4, // s after the kick: no goal by then (a loose ball in the box may still be put in) = missed
  KEEPER_HOLD_SEC: 0.3, // their keeper holds it this long = saved
  RETAKE_SEC: 2.4, // the miss -> the same penalty again
});
const PT = PENALTY_START_TUNING;

// where everybody is when the referee points to the spot: depth from their goal line, across (+ = world +z)
const RED_AT = Object.freeze([[13.5, -4.5], [16.5, 6.0], [19.0, -1.0], [23.0, 3.5], [26.0, -6.0]]);
const BLUE_AT = Object.freeze([[8.6, 1.9], [7.0, -3.2], [11.5, 4.6], [10.4, -5.8], [15.5, 0.6]]);
const VICTIM_AT = Object.freeze([9.2, 1.4]);

export class PenaltyStart {
  /**
   * @param {object} opts
   * @param {import('./matchEngine.js').MatchEngine} opts.engine
   * @param {object} opts.scenario comebackMode.js 'blues36' (penaltyStart: { taker, victim })
   * @param {(kind: string) => void} [opts.onCue] 'start' | 'miss' | 'scored' | 'second_half' | 'won' | 'not_won'
   */
  constructor({ engine, scenario, onCue = null }) {
    this.engine = engine;
    this.scenario = scenario;
    this.onCue = onCue;
    this.stage = 'off'; // 'pen' (until it goes in) | 'retake' | 'play' (the rest of the match) | 'done' | 'off'
    this.tries = 0;
    this.t = 0;
    this.kicked = false;
    this.keeperT = 0;
  }

  get active() {
    return this.stage !== 'off' && this.stage !== 'done';
  }

  _bySlug(slug) {
    return this.engine.players.find((p) => String(p.data?.slug || '').toLowerCase() === slug) || null;
  }

  /** The match (startMatch / rematch) has just been set up: to 45:00 and the penalty. */
  begin() {
    this.tries = 0;
    recordComebackTry(this.scenario.id);
    this._stage();
    this.onCue?.('start');
  }

  _stage() {
    const e = this.engine;
    const cfg = this.scenario.penaltyStart || {};
    this.stage = 'pen';
    this.tries += 1;
    this.t = 0;
    this.kicked = false;
    this.keeperT = 0;
    // the referee's own end-of-half whistle waits for the penalty (the instance override goes once it is in)
    e._whistleDue = () => false;
    clearLiveSetPiece(e);
    e.half = 1;
    e.sidesSwapped = false;
    setSidesSwapped(false);
    e.clockSec = e._halfEndSec(); // 45:00
    e.stoppageSec = 0;
    e.score = { red: 0, blue: 0 };
    e.scorers = [];
    e.lastGoal = null;
    e.windDown = null;
    e.hitStopTimer = 0;
    e.setPieceLive = null;
    const a = attackDir('red');
    const gx = oppGoalX('red');
    const at = (d, n) => ({ x: gx - a * d, z: n });
    const taker = this._bySlug(cfg.taker);
    const victim = this._bySlug(cfg.victim);
    const reds = e.players.filter((p) => p.team === 'red' && !p.isGK && p !== victim);
    const blues = e.players.filter((p) => p.team === 'blue' && !p.isGK);
    const vAt = at(VICTIM_AT[0], VICTIM_AT[1]);
    reds.forEach((p, i) => {
      const [d, n] = RED_AT[i % RED_AT.length];
      this._place(p, at(d, n), gx);
    });
    if (victim) {
      this._place(victim, vAt, gx);
      victim.animState = 'idle';
    }
    blues.forEach((p, i) => {
      const [d, n] = BLUE_AT[i % BLUE_AT.length];
      this._place(p, at(d, n), gx - a * 20);
    });
    for (const gk of e.players.filter((p) => p.isGK)) {
      const k = gk.team === 'blue' ? { x: gx - a * 0.8, z: 0 } : computeKeeperSetPosition(gk, vAt.x, vAt.z);
      this._place(gk, k, gk.team === 'blue' ? gx - a * 20 : gx);
    }
    // the foul: theirs nearest Woźniak
    const fouler = victim
      ? blues.slice().sort((p, q) => Math.hypot(p.pos.x - vAt.x, p.pos.z - vAt.z) - Math.hypot(q.pos.x - vAt.x, q.pos.z - vAt.z))[0]
      : null;
    resetBallAt(e.ball, vAt.x + a * 0.6, vAt.z, BALL_RADIUS);
    e.ball.ownerId = null;
    e.ball.lastTouchTeam = 'red';
    e._setupSetPiece({
      type: 'penalty',
      team: 'red',
      pos: { x: vAt.x, z: vAt.z },
      takerId: taker?.id || null,
      foul: { foulerId: fouler?.id || null, victimId: victim?.id || null },
    });
    if (taker) e._setControlled?.(taker.id, 'red');
    e.input?.setInMatch?.(true);
  }

  _place(p, spot, faceX) {
    p.pos.x = spot.x;
    p.pos.z = spot.z;
    p.pos.y = 0;
    p.vel.x = 0;
    p.vel.y = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.hasBall = false;
    p.kickTimer = 0;
    p.kickWind = null;
    p.tackleTimer = 0;
    p.stunTimer = 0;
    p.slipT = 0;
    p.diveTimer = 0;
    p.diveDir = 0;
    p.gkHoldTimer = 0;
    p.passTurn = null;
    p.skillMove = null;
    p.animState = 'idle';
    resetAerial(p);
    if (p.isGK) resetGoalkeeperState(p);
    p.yaw = Math.atan2(faceX - p.pos.x, -p.pos.z * 0.2);
  }

  /** After engine.update (dt = the engine's seconds). */
  update(dt) {
    const e = this.engine;
    if (this.stage === 'retake') {
      this.t += dt;
      if (this.t >= PT.RETAKE_SEC) this._stage();
      return;
    }
    if (this.stage !== 'pen') return;
    if (e.phase === 'goal' || e.phase === 'halftime' || e.phase === 'fulltime') return;
    if (!this.kicked) {
      if (e.phase === 'playing' && !e.setPiece) this.kicked = true;
      else return;
    }
    // the kick is struck: in, or not in by then
    if (e.phase === 'set_piece') return this._miss(); // over / wide / pushed out: a goal kick or a corner
    this.t += dt;
    const owner = e.ball.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
    if (owner?.team === 'blue') {
      this.keeperT += dt;
      if (this.keeperT >= PT.KEEPER_HOLD_SEC) return this._miss();
    } else this.keeperT = 0;
    if (this.t >= PT.MISS_SEC && !e.ball.shotInFlight) this._miss();
  }

  _miss() {
    this.stage = 'retake';
    this.t = 0;
    this.onCue?.('miss');
  }

  /** Engine events (main.js handleMatchEvent). */
  handleEvent(evt) {
    if (!this.active || !evt) return;
    const e = this.engine;
    switch (evt.type) {
      case 'set_piece_taken':
        if (this.stage === 'pen' && evt.team === 'red') {
          this.kicked = true;
          this.t = 0;
        }
        break;
      case 'goal':
        if (this.stage === 'pen' && evt.team === 'red') {
          this.stage = 'play';
          delete e._whistleDue; // the prototype's again: the goal in added time ends the half (matchEngine.js)
          this.onCue?.('scored');
        }
        break;
      case 'second_half':
        if (this.stage === 'play') this.onCue?.('second_half');
        break;
      case 'fulltime':
        if (this.stage !== 'play') break;
        this.stage = 'done';
        if (e.score.red > e.score.blue) {
          recordComebackWin(this.scenario.id, { hero: true }); // (Łyko's penalty: always the hero's goal)
          this.onCue?.('won');
        } else this.onCue?.('not_won');
        break;
      default:
        break;
    }
  }

  /** Out of the match (leave, another start): the engine's own whistle back. */
  dispose() {
    if (this.engine && Object.prototype.hasOwnProperty.call(this.engine, '_whistleDue')) delete this.engine._whistleDue;
    this.stage = 'off';
  }
}
