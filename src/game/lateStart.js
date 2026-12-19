// OSTATNIA SZANSA (POWROTY NA REYMONTA, Wisła – Królewscy Saragossa, UEFA Cup 1st round, 2nd leg, 28 September 2000):
// the match's action. 1:4 in Zaragoza; that day Wisła led 3:1 at Reymonta and Frankowski scored the 4:1 in the
// 88th minute, extra time went by without a goal and Wisła won the penalties 4:3. The action is a real match
// (main.js startComebackMatch with { late: true }) set to that moment: the 2nd half's 88:00, 3:1, the ball in
// Sarnat's hands - a goal before the whistle, whoever scores it:
//   in (the tie level, 5:5)          -> "no goals in extra time" (the clock to 120:00) and the penalty shootout
//                                       (shootout.js: Wisła first, the takers of that day; engine.shootoutPlan);
//                                       won = the action won (the picker's tick, comebackMode record: hero =
//                                       Frankowski's goal, as that day), and the whole match opens
//   the whistle first (still 3:1)    -> out (the summary, "rewanż" stages it again)
// The time left is short and fixed in real seconds (WINDOW_SEC, whatever the half's length): the clock runs on
// to 90:00 at its usual pace and the added time makes up the rest; the referee's own end-of-half whistle waits
// for that (an instance override of _whistleDue) and never cuts a shot or a set piece short.
import { BALL_RADIUS } from './constants.js';
import { attackDir, oppGoalX, setSidesSwapped } from './sides.js';
import { clearLiveSetPiece } from './setPieces.js';
import { resetAerial } from './aerials.js';
import { resetGoalkeeperState } from './ai.js';
import { resetBallAt } from './physics.js';
import { recordComebackTry, recordComebackWin } from './comebackMode.js';

export const LATE_START_TUNING = Object.freeze({
  WINDOW_SEC: 18, // real s from 88:00 to the whistle (the added time makes up what the clock to 90:00 does not)
  HOLD_SEC: 2.4, // Sarnat holds it this long before he has to put it down (the player throws or kicks it out)
  ET_SEC: 3.6, // the "no goals in extra time" beat (the clock reads 120:00) before the shootout's own card
});
const LT = LATE_START_TUNING;

// where everybody is at 88:00: depth from Wisła's own goal line (along red's attack), across (+ = world +z).
// Wisła in slot order (the keeper's spot is the ball's): the full-backs wide for his throw, the midfield on its
// way up, the strikers on the halfway line; Królewscy sitting back in their half, two on the edge of their box
const RED_AT = Object.freeze([[5.2, 0.6], [14.5, -11.5], [13.5, 10.5], [24.0, -3.5], [29.5, 6.0], [31.0, -6.5]]);
const BLUE_AT = Object.freeze([[58.8, 0], [45.5, -5.5], [46.5, 4.5], [38.5, -1.0], [35.5, 8.0], [33.0, -9.0]]);
// the goals of that afternoon before the 88th minute (the summary's scorers; slugs: the players on the pitch)
const DAY_GOALS = Object.freeze([
  Object.freeze({ team: 'blue', minute: 5, slug: 'w00-baszczynski', isOwnGoal: true }),
  Object.freeze({ team: 'red', minute: 51, name: ['Kelechi', 'Iheanacho'] }),
  Object.freeze({ team: 'red', minute: 55, slug: 'w00-frankowski' }),
  Object.freeze({ team: 'red', minute: 61, name: ['Kazimierz', 'Moskal'] }),
]);

export class LateStart {
  /**
   * @param {object} opts
   * @param {import('./matchEngine.js').MatchEngine} opts.engine
   * @param {object} opts.scenario comebackMode.js 'saragossa' (lateStart: { minute, score, keeper, takers })
   * @param {(kind: string, info?: object) => void} [opts.onCue] 'start' | 'scored' | 'extra_time' | 'won' |
   *   'lost_pens' | 'out'
   */
  constructor({ engine, scenario, onCue = null }) {
    this.engine = engine;
    this.scenario = scenario;
    this.onCue = onCue;
    this.stage = 'off'; // 'chase' (until the goal or the whistle) | 'scored' (the goal's celebration) | 'et' | 'pens' | 'done' | 'off'
    this.t = 0;
    this.heroGoal = false;
  }

  get active() {
    return this.stage !== 'off' && this.stage !== 'done';
  }

  get cfg() {
    return this.scenario.lateStart || {};
  }

  _bySlug(slug) {
    return this.engine.players.find((p) => String(p.data?.slug || '').toLowerCase() === slug) || null;
  }

  /** Goals Wisła still needs: the tie level (a goal more than the first leg's deficit at 3:1 = 4:1). */
  _short() {
    const e = this.engine;
    const leg = this.scenario.firstLeg || { red: 0, blue: 0 };
    return leg.blue + e.score.blue - (leg.red + e.score.red);
  }

  /** The match (startMatch / rematch) has just been set up: to 88:00, 3:1, the ball with Sarnat. */
  begin() {
    recordComebackTry(this.scenario.id);
    this._stage();
    this.onCue?.('start');
  }

  _stage() {
    const e = this.engine;
    const cfg = this.cfg;
    this.stage = 'chase';
    this.t = 0;
    this.heroGoal = false;
    this._restore();
    e.firstLeg = this.scenario.firstLeg ? { ...this.scenario.firstLeg } : null;
    const takers = (cfg.takers || []).map((s) => this._bySlug(s)?.id).filter(Boolean);
    e.shootoutPlan = { first: 'red', order: { red: takers }, end: 'red' }; // (every kick at one end: the left goal, as that day)
    e.shootout = null;
    e._pendingShootout = false;
    // the 2nd half: ends changed (red attacks −X), the usual reset of everybody (then placed below)
    e.half = 2;
    e.sidesSwapped = true;
    setSidesSwapped(true);
    e._setupKickoff('blue', 'second_half');
    const H = e._halfEndSec(); // 90:00
    e.clockSec = (H * (cfg.minute || 88)) / 90;
    e.stoppageSec = 0;
    e.score = { red: cfg.score?.red ?? 3, blue: cfg.score?.blue ?? 1 };
    e.scorers = this._dayGoals();
    e.lastGoal = null;
    e.windDown = null;
    e.hitStopTimer = 0;
    e.setPiece = null;
    e.setPieceLive = null;
    clearLiveSetPiece(e);
    // the whistle: once the window's real seconds are up (never a shot or a set piece cut short)
    const window = Math.max(0, LT.WINDOW_SEC - (H - e.clockSec));
    e._whistleDue = () => {
      if (this.stage !== 'chase') return false; // (the goal: extra time and the shootout instead)
      if (e.userControlLock || e.ball.superShot || e.ball.hyperShot || e.setPieceLive?.holdWhistle) return false;
      if (e.setPiece || e.ball.shotInFlight) return false;
      return e.stoppageSec >= window;
    };
    // the goal's celebration ends in extra time and the shootout, not the kickoff (or the half's end)
    const proto = Object.getPrototypeOf(e);
    e._setupKickoff = (team, kind) => (this.stage === 'scored' ? this._toExtraTime() : proto._setupKickoff.call(e, team, kind));
    e._endHalf = (golden) => (this.stage === 'scored' ? this._toExtraTime() : proto._endHalf.call(e, golden));

    const a = attackDir('red');
    const own = -oppGoalX('red'); // Wisła's own goal line
    const at = (d, n) => ({ x: own + a * d, z: n });
    const reds = e.players.filter((p) => p.team === 'red').sort((p, q) => p.slotIndex - q.slotIndex);
    const blues = e.players.filter((p) => p.team === 'blue').sort((p, q) => p.slotIndex - q.slotIndex);
    reds.forEach((p, i) => this._place(p, at(...RED_AT[i % RED_AT.length]), a));
    blues.forEach((p, i) => this._place(p, at(...BLUE_AT[i % BLUE_AT.length]), -a));
    // Sarnat with the ball in his hands, the player on him (throw / kick it out: pass, through ball, lob)
    const gk = this._bySlug(cfg.keeper) || reds.find((p) => p.isGK);
    if (gk) {
      gk.hasBall = true;
      gk.gkHoldTimer = LT.HOLD_SEC;
      gk.gkPose = 'hold';
      gk.pressGuardTimer = LT.HOLD_SEC + 0.6;
      resetBallAt(e.ball, gk.pos.x + a * 0.4, gk.pos.z, 1.0);
      e.ball.ownerId = gk.id;
      e.ball.lastTouchTeam = 'red';
      e._setControlled?.(gk.id, 'red');
    } else resetBallAt(e.ball, own + a * 6, 0, BALL_RADIUS);
    e.phase = 'playing';
    e.phaseTimer = 0;
    e._aiOpeningLeft = 0;
    e.input?.setInMatch?.(true);
    e._emitStateChange?.();
  }

  /** The day's goals before the 88th minute, for the summary (the men on the pitch by their match data). */
  _dayGoals() {
    return DAY_GOALS.map((g) => {
      const p = g.slug ? this._bySlug(g.slug) : null;
      const player = p?.data || (g.name ? { firstName: g.name[0], surname: g.name[1].toUpperCase(), display: `${g.name[0][0]}. ${g.name[1]}` } : null);
      return { team: g.team, minute: g.minute, player, isOwnGoal: Boolean(g.isOwnGoal) };
    });
  }

  _place(p, spot, dirX) {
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
    p.gkPose = null;
    p.passTurn = null;
    p.skillMove = null;
    p.animState = 'idle';
    resetAerial(p);
    if (p.isGK) resetGoalkeeperState(p);
    p.yaw = Math.atan2(dirX, 0);
  }

  /** Extra time went by without a goal: the clock to 120:00, a beat, then the shootout (the engine's own path). */
  _toExtraTime() {
    const e = this.engine;
    this.stage = 'et';
    this.t = 0;
    e.setPiece = null;
    clearLiveSetPiece(e);
    e.half = 4; // (after the two extra-time periods: the clock reads 120:00)
    e.clockSec = e._halfEndSec();
    e.stoppageSec = 0;
    e.sidesSwapped = false;
    setSidesSwapped(false);
    for (const p of e.players) p.hasBall = false;
    e.ball.ownerId = null;
    e.phase = 'halftime';
    e.phaseTimer = LT.ET_SEC;
    e._pendingShootout = true;
    e._emitEvent?.({ type: 'halftime', score: { ...e.score }, shootout: true, lateStart: true }); // (main.js: the cue's own toast)
    this.onCue?.('extra_time');
    e._emitStateChange?.();
  }

  /** After engine.update (dt = the engine's seconds). */
  update(dt) {
    if (this.stage === 'et' && this.engine.shootout) this.stage = 'pens';
    void dt;
  }

  /** Engine events (main.js handleMatchEvent). */
  handleEvent(evt) {
    if (!this.active || !evt) return;
    const e = this.engine;
    switch (evt.type) {
      case 'goal':
        if (this.stage === 'chase' && this._short() <= 0) {
          this.stage = 'scored';
          const slug = String(evt.player?.slug || '').toLowerCase();
          this.heroGoal = evt.team === 'red' && !evt.isOwnGoal && slug === this.scenario.hero;
          this.onCue?.('scored', { hero: this.heroGoal });
        }
        break;
      case 'fulltime':
        if (this.stage === 'chase') {
          this.stage = 'done';
          this._restore();
          this.onCue?.('out');
          break;
        }
        if (this.stage !== 'pens' && this.stage !== 'et') break;
        this.stage = 'done';
        this._restore();
        if (e.shootout?.winner === 'red') {
          recordComebackWin(this.scenario.id, { hero: this.heroGoal });
          this.onCue?.('won', { hero: this.heroGoal });
        } else this.onCue?.('lost_pens');
        break;
      default:
        break;
    }
  }

  /** The engine's own whistle, kickoff and half's end back (the prototype's). */
  _restore() {
    const e = this.engine;
    if (!e) return;
    for (const k of ['_whistleDue', '_setupKickoff', '_endHalf']) if (Object.prototype.hasOwnProperty.call(e, k)) delete e[k];
  }

  /** Out of the match (leave, another start). */
  dispose() {
    this._restore();
    if (this.engine) {
      this.engine.shootoutPlan = null;
      this.engine.firstLeg = null;
    }
    this.stage = 'off';
  }
}

