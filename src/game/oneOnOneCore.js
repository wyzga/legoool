// SAM NA SAM Z BRAMKARZEM — engine side only (no THREE, no DOM). Shared by:
//   - duels.js                   offline: red is human, the blue keeper is the AI;
//   - server/duelDirector.js     online: either side can be through on goal, the other side's player
//                                picks for his keeper.
//
// Trigger: the human side's controlled outfielder has the ball, clearly through on goal — within
// MAX_DIST of the goal centre (not closer than MIN_DIST), at most MAX_ANGLE_DEG off the goal's centre
// line, the keeper at least KEEPER_GAP in front of him and no rival outfielder able to intervene (none
// within CHASER_RADIUS of him, none goal-side within COVER_LANE of his line to goal). The menu is the
// fallback, not the first thing: the picture has to hold for GRACE_SEC while he does NOT start charging a
// shot (his chance to finish it himself; a charge resets the wait), at most one per COOLDOWN s of play per
// side, and not within SEQUENCE_GAP_TUNING.GAP_SEC of play after any other sequence (sequenceGap.js).
// Never during another sequence (set piece, super / hiper shot, scuffle, VAR, celebration: engineBusy() +
// the caller's `busy`) and never for an AI attacker. Debug `always`: no cooldown, no gap.
//
// The world drops into slow motion (CHOOSE_SCALE) for CHOOSE_SEC real seconds and both sides pick, with
// the buttons of the super shot's look picker (superShotPaths.SHOT_CHOICE_KEYS: S / A / W, pad A / B / Y,
// touch PODANIE / LOB / PRZEZ, and the panel itself is tappable):
//   attacker  S PŁASKO W RÓG (low)   A LOB (lob)      W MINIĘCIE BRAMKARZA (round)
//   keeper    S WYJŚCIE (rush)        A CZEKAJ (wait)  W RZUT (dive)
// First press locks a side's pick. No pick: the attacker takes the low shot (DEFAULT_ATTACK: the game's
// natural finish — giving the ball back after the keeper has set himself would waste the moment), a
// human keeper waits (CZEKAJ), the AI keeper picks by its stats (aiKeeperChoice: a reading chance that
// grows with his GK rating, else weighted by the distance).
//
// Rock-paper-scissors (P_GOAL, goal odds): the lob beats a keeper rushing out, rounding him beats an early
// dive, a low shot into the corner beats one waiting on his line; the other way round each loses
// (lob vs wait: he collects it, round vs rush: he smothers it, low vs dive: he guessed right). The
// attacker's (shooting / passing / pace) and the keeper's ratings nudge it by RATING_K.
//
// Then REVEAL_SEC of both picks on screen (slower still), and the outcome — decided at the reveal — plays
// out with real engine actions: a solved launch (predictBallCrossing) into the corner / over the keeper /
// past the post / over the bar, a scripted dribble round him and a tap-in, the keeper (scripted) rushing,
// waiting or diving (his saves are scripted so the decided outcome always happens: no engine contact while
// a goal is on, a dive / smother / catch where a save is). Goals go through the normal goal flow.
//
// Engine hooks used: player.scripted, engine.userControlLocks[team], gk.gkSaveCooldown (keeper contacts
// off), player.stealImmuneTimer (no tackles on him meanwhile), engine._emitEvent / _giveBallTo / stats.
// Caller: preStep(realDt, busy) -> time scale for the engine step, engine.update(dt * scale),
// postStep(realDt, simDt), choose(team, index), snapshot(), cancel(), resetMatch().
import { PITCH, BALL_RADIUS, GK_TUNING, MATCH_TIMINGS } from './constants.js';
import { launchBall, predictBallCrossing, GRAVITY, AIR_DRAG } from './physics.js';
import { yawFromDir, settleGoalkeeperFall } from './ai.js';
import { attackDir, setSidesSwapped } from './sides.js';
import { sequenceGapOpen } from './sequenceGap.js';
import { duelGuess, learnDuelPick } from './keeperLearn.js';
import { t } from '../i18n.js';

export const ONE_ON_ONE_TUNING = Object.freeze({
  // --- trigger
  MAX_DIST: 14, // from the goal centre (m; the pitch is 60 m long)
  MIN_DIST: 6.5, // not when he is already on top of the keeper
  MIN_DX: 4.5, // from the goal line
  MAX_ANGLE_DEG: 48, // off the goal's centre line
  KEEPER_GAP: 3.2, // keeper at least this far in front of him
  CHASER_RADIUS: 3.4, // a rival outfielder this close could still tackle him
  COVER_LANE: 4.2, // a goal-side rival this close to his line to goal can intervene
  COVER_BEHIND: 0.8, // "goal-side": not more than this behind him
  GRACE_SEC: 0.7, // the picture holds this long with no shot being charged (his chance to finish it himself)
  COOLDOWN: 45, // s of play between two, per side
  MIN_CLOCK: 3, // s of play before the first one

  // --- choice window (real seconds)
  RAMP_IN: 0.22,
  CHOOSE_SEC: 0.95,
  CHOOSE_SCALE: 0.08,
  MIN_CHOOSE: 0.4, // both picked: the panel still stays this long
  ARM: 0.1, // presses before this are ignored (a mashed / held button)
  REVEAL_SEC: 0.4,
  REVEAL_SCALE: 0.2,
  PLAY_SCALE: 0.45, // the finish starts in slow motion...
  PLAY_RAMP: 1.0, // ...and is back to full speed after this many real s
  MAX_PLAY: 3.0, // game s: safety
  HOLD_AFTER: 0.55, // game s after a save / miss before the hand-back
  DEFAULT_ATTACK: 'low',
  DEFAULT_KEEP: 'wait',

  // --- odds: P_GOAL[attack][keep]
  P_GOAL: Object.freeze({
    low: Object.freeze({ rush: 0.55, wait: 0.8, dive: 0.25 }),
    lob: Object.freeze({ rush: 0.85, wait: 0.25, dive: 0.55 }),
    round: Object.freeze({ rush: 0.25, wait: 0.55, dive: 0.85 }),
  }),
  RATING_K: 0.16, // goal odds +/- this x (attacker norm - keeper norm), norms (rating - 72) / 18
  P_MIN: 0.1,
  P_MAX: 0.92,
  MISS_WIDE: Object.freeze({ low: 0.25, lob: 0.35, round: 0 }), // of the misses: wide / over instead of saved
  // AI keeper: reads the attacker this often (+ GK rating), else picks by the distance
  AI_READ_BASE: 0.08,
  AI_READ_GK: 0.22,

  // --- the finish (game units)
  LOW_SPEED: 23,
  WIDE_SPEED: 22,
  CHIP_APEX: 4.3, // m: well over a keeper's reach on his way out
  CHIP_GOAL_Y: 1.55, // under the 3.0 m bar
  CHIP_WIDE_Z: 0.7, // a missed chip drifts this far wide of the post (over the bar it would land on the net roof)
  TAP_SPEED: 15,
  RUN_MIN: 4.2, // the attacker keeps running at least this fast while they choose
  RUN_MAX: 7.2,
  ROUND_SPEED: 7.6,
  ROUND_SIDE: 2.7, // lateral step round the keeper
  RUSH_SPEED: 7.6,
  RUSH_STOP: 2.4,
  DIVE_SPEED: 7.2, // RZUT: early committed dive
  SAVE_REACH: 1.55, // ball this close to the keeper's hands: the scripted save
  CLAIM_REACH: 1.7, // smother / claim at the attacker's feet
});

const T = ONE_ON_ONE_TUNING;
const HL = PITCH.HALF_LENGTH;
const HW = PITCH.GOAL_HALF_WIDTH;
const TEAMS = ['red', 'blue'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const other = (team) => (team === 'red' ? 'blue' : 'red');
const sgn = (v) => (v < 0 ? -1 : 1);
const randSide = () => (Math.random() < 0.5 ? -1 : 1);

export const DUEL_ATTACK = Object.freeze(['low', 'lob', 'round']);
export const DUEL_KEEP = Object.freeze(['rush', 'wait', 'dive']);
export const DUEL_ATTACK_NAMES = Object.freeze({ low: t('Płasko w róg'), lob: t('Lob'), round: t('Minięcie bramkarza') });
export const DUEL_KEEP_NAMES = Object.freeze({ rush: t('Wyjście'), wait: t('Czekaj'), dive: t('Rzut') });
// what beats what (the keeper's pick that stops each finish best, and the other way round)
const COUNTER_KEEP = Object.freeze({ low: 'dive', lob: 'wait', round: 'rush' });

/** Anything in the engine that rules a new sequence out (set pieces, other cinematics, goal, pause). */
export function engineBusy(e) {
  return Boolean(
    e.phase !== 'playing' ||
      e.paused ||
      e.setPieceLive ||
      e.scuffleHold ||
      e.varHold ||
      (e.shootout && !e.shootout.done) ||
      e.userControlLocks?.red ||
      e.userControlLocks?.blue ||
      e.ball?.superShot ||
      e.ball?.hyperShot ||
      e.windDown?.left > 0
  );
}

function distPointToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const l2 = abx * abx + abz * abz || 1;
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / l2, 0, 1);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

const statNorm = (v) => clamp(((Number(v) || 72) - 72) / 18, -0.6, 1.1);

/**
 * Launch velocity from `from` (the player; launchBall puts the ball 0.85 m in front of him) so the ball
 * crosses the goal line x = goalX at (z, y), with horizontal speed h. Refined on the full predicted flight
 * (drag, gravity, bounces) like the engine's finesse shot.
 */
export function solveLaunch(ball, from, goalX, z, y, h) {
  const y0 = Math.max(BALL_RADIUS, ball.pos.y);
  let lz = z;
  let vx = 0;
  let vz = 0;
  let sx = from.x;
  let sz = from.z;
  const dist0 = Math.hypot(goalX - from.x, z - from.z) || 1;
  const t0 = Math.max(0.12, (dist0 - 0.85) / h);
  let vy = clamp((y - y0 - 0.5 * GRAVITY * t0 * t0) / t0, -3, 16);
  for (let it = 0; it < 6; it++) {
    const dx = goalX - from.x;
    const dz = lz - from.z;
    const d = Math.hypot(dx, dz) || 1;
    vx = (dx / d) * h;
    vz = (dz / d) * h;
    sx = from.x + (dx / d) * 0.85;
    sz = from.z + (dz / d) * 0.85;
    const probe = { pos: { x: sx, y: y0, z: sz }, vel: { x: vx, y: vy, z: vz }, curve: 0 };
    const c = predictBallCrossing(probe, goalX, 4.5);
    if (!c) break;
    lz -= c.z - z;
    vy = clamp(vy + (y - c.y) / Math.max(0.15, c.t), -3, 16);
  }
  return { vx, vy, vz };
}

/**
 * A chip: up to `apex`, coming down through height y at the goal line x = goalX at z. The vertical is
 * drag-free in the physics, the horizontal drags (AIR_DRAG), so the pace is solved for the fall time
 * (the engine's own user chip does the same).
 */
export function solveChip(ball, from, goalX, z, y, apex) {
  const y0 = Math.max(BALL_RADIUS, ball.pos.y);
  const g = -GRAVITY;
  const top = Math.max(apex, y + 0.4, y0 + 0.6);
  const vy = Math.sqrt(2 * g * (top - y0));
  const tDown = (vy + Math.sqrt(Math.max(0, vy * vy - 2 * g * (y - y0)))) / g;
  let lz = z;
  let vx = 0;
  let vz = 0;
  for (let it = 0; it < 4; it++) {
    const dx = goalX - from.x;
    const dz = lz - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const run = Math.max(1.5, d - 0.85);
    const h = (run * AIR_DRAG) / Math.max(1e-3, 1 - Math.exp(-AIR_DRAG * tDown));
    vx = (dx / d) * h;
    vz = (dz / d) * h;
    const probe = { pos: { x: from.x + (dx / d) * 0.85, y: y0, z: from.z + (dz / d) * 0.85 }, vel: { x: vx, y: vy, z: vz }, curve: 0 };
    const c = predictBallCrossing(probe, goalX, 4.5);
    if (!c) break;
    lz -= c.z - z;
  }
  return { vx, vy, vz };
}

export class OneOnOneCore {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {string[]} [o.humans]  sides that can trigger it / pick for their keeper
   * @param {object} [o.hooks]  onStart(seq), onPick(team, role, index), onReveal(seq), onPlay(seq), onStrike(seq),
   *   onResult(seq, result), onEnd(seq)
   */
  constructor({ engine, humans = ['red'], hooks = {} } = {}) {
    this.engine = engine;
    this.humans = humans;
    this.hooks = hooks;
    this.phase = 'idle'; // 'idle' | 'choose' | 'reveal' | 'play'
    this.seq = null;
    this.timeScale = 1;
    this.forceOutcome = null; // debug: 'goal' | 'save' | 'wide'
    this.always = false; // debug: no cooldown
    this._seqId = Math.floor(Math.random() * 1e5);
    this.resetMatch();
  }

  get active() {
    return this.phase !== 'idle';
  }

  get choosing() {
    return this.phase === 'choose';
  }

  resetMatch() {
    this.cancel();
    this._clock = 0;
    this._last = { red: -1e9, blue: -1e9 };
    this._stable = { red: 0, blue: 0 };
  }

  status() {
    const s = this.seq;
    return {
      phase: this.phase,
      timeScale: this.timeScale,
      ...(s ? { team: s.team, attack: s.attack, keep: s.keep, outcome: s.outcome, pGoal: s.pGoal, result: s.result } : {}),
    };
  }

  /** The through-on-goal picture for `team`, or null. */
  detect(team) {
    const e = this.engine;
    if (!e.isHumanTeam?.(team)) return null;
    const att = e.players.find((p) => p.id === e.getControlledId(team));
    if (!att || att.isGK || att.sentOff || att.hidden || e.ball.ownerId !== att.id) return null;
    if (att.scripted || att.aerial || att.stunTimer > 0 || att.tackleTimer > 0 || att.passTurn || att.skillMove) return null;
    if (e._charge?.[team]?.charging) return null;
    const dir = attackDir(team);
    const gx = dir * HL;
    const dx = (gx - att.pos.x) * dir;
    if (dx < T.MIN_DX) return null;
    const dist = Math.hypot(dx, att.pos.z);
    if (dist > T.MAX_DIST || dist < T.MIN_DIST) return null;
    if (Math.atan2(Math.abs(att.pos.z), dx) > (T.MAX_ANGLE_DEG * Math.PI) / 180) return null;
    const def = other(team);
    const gk = e.players.find((p) => p.team === def && p.isGK && !p.sentOff);
    if (!gk || gk.hasBall || gk.scripted || gk.diveTimer > 0 || gk.gkDownTimer > 0) return null;
    const gkDx = (gx - gk.pos.x) * dir;
    if (gkDx > dx - T.KEEPER_GAP) return null;
    for (const o of e.players) {
      if (o.team !== def || o.isGK || o.sentOff || o.hidden) continue;
      if (Math.hypot(o.pos.x - att.pos.x, o.pos.z - att.pos.z) < T.CHASER_RADIUS) return null;
      const oDx = (gx - o.pos.x) * dir;
      if (oDx < dx + T.COVER_BEHIND && distPointToSegment(o.pos.x, o.pos.z, att.pos.x, att.pos.z, gx, 0) < T.COVER_LANE) {
        return null;
      }
    }
    return { att, gk, dir, gx, dx, dist };
  }

  /** Real dt, before engine.update. Returns the time scale for this step. */
  preStep(realDt, busy = false) {
    const e = this.engine;
    setSidesSwapped(e.sidesSwapped);
    const dt = clamp(realDt || 0, 0, 0.05);
    if (this.phase === 'idle') {
      this.timeScale = 1;
      if (e.phase !== 'playing' || e.paused) {
        this._stable.red = 0;
        this._stable.blue = 0;
        return 1;
      }
      this._clock += dt;
      const blocked = busy || engineBusy(e) || this._clock < T.MIN_CLOCK || (!this.always && !sequenceGapOpen(e));
      for (const team of TEAMS) {
        const info = !blocked && this.humans.includes(team) ? this.detect(team) : null;
        if (!info) {
          this._stable[team] = 0;
          continue;
        }
        this._stable[team] += dt;
        if (this._stable[team] >= T.GRACE_SEC && (this.always || this._clock - this._last[team] >= T.COOLDOWN)) {
          this._start(team, info);
          break;
        }
      }
      return this.timeScale;
    }
    const s = this.seq;
    s.t += dt;
    if (this.phase === 'choose') {
      this.timeScale = lerp(1, T.CHOOSE_SCALE, smooth(0, T.RAMP_IN, s.t));
      const done = s.attack != null && (s.keep != null || !s.keeperHuman);
      if (s.t >= T.CHOOSE_SEC + (s.extraSec || 0) || (done && s.t >= T.MIN_CHOOSE)) this._reveal();
    } else if (this.phase === 'reveal') {
      this.timeScale = T.REVEAL_SCALE;
      if (s.t >= T.REVEAL_SEC) this._play();
    } else if (this.phase === 'play') {
      this.timeScale = lerp(T.PLAY_SCALE, 1, smooth(0, T.PLAY_RAMP, s.t));
    }
    return this.timeScale;
  }

  /** A press during the choice window: `team` picks option `index` (0 S, 1 A, 2 W) for its role. */
  choose(team, index) {
    const s = this.seq;
    if (this.phase !== 'choose' || !s || s.t < T.ARM || !(index >= 0 && index <= 2)) return false;
    if (team === s.team && s.attack == null) {
      s.attack = DUEL_ATTACK[index];
      this.hooks.onPick?.(team, 'attack', index);
      return true;
    }
    if (team === s.defTeam && s.keeperHuman && s.keep == null) {
      s.keep = DUEL_KEEP[index];
      this.hooks.onPick?.(team, 'keep', index);
      return true;
    }
    return false;
  }

  /** Which sides still have to pick (presses are read for these). */
  waitingFor(team) {
    const s = this.seq;
    if (this.phase !== 'choose' || !s) return false;
    if (team === s.team) return s.attack == null;
    if (team === s.defTeam) return s.keeperHuman && s.keep == null;
    return false;
  }

  _start(team, info) {
    const e = this.engine;
    const { att, gk, dir, gx } = info;
    const def = other(team);
    const sp = Math.hypot(att.vel.x, att.vel.z);
    // keep running where he was going, bent towards the goal
    let rx = sp > 0.5 ? att.vel.x / sp : dir;
    let rz = sp > 0.5 ? att.vel.z / sp : 0;
    const gdx = gx - att.pos.x;
    const gdz = -att.pos.z * 0.4;
    const gl = Math.hypot(gdx, gdz) || 1;
    rx = rx * 0.4 + (gdx / gl) * 0.6;
    rz = rz * 0.4 + (gdz / gl) * 0.6;
    const rl = Math.hypot(rx, rz) || 1;
    this.seq = {
      id: ++this._seqId,
      team,
      defTeam: def,
      attackerId: att.id,
      gkId: gk.id,
      keeperHuman: this.humans.includes(def),
      attack: null,
      keep: null,
      autoAttack: false,
      autoKeep: false,
      pGoal: 0,
      outcome: null,
      result: null,
      t: 0,
      playT: 0,
      afterT: 0,
      dir,
      gx,
      run: { x: rx / rl, z: rz / rl, speed: clamp(sp, T.RUN_MIN, T.RUN_MAX) },
      gkHome: { x: gk.pos.x, z: gk.pos.z },
      extraSec: 0,
    };
    this.phase = 'choose';
    this._last[team] = this._clock;
    this._stable.red = 0;
    this._stable.blue = 0;
    e.userControlLocks[team] = true;
    if (this.seq.keeperHuman) e.userControlLocks[def] = true;
    e._resetShotCharge?.(team);
    if (e.passTargetIds) e.passTargetIds[team] = null;
    att.scripted = true;
    att.stealImmuneTimer = 99;
    gk.scripted = true;
    gk.trackingShot = false;
    gk.gkRushT = 0;
    gk.gkPose = 'set';
    this.hooks.onStart?.(this.seq);
  }

  /**
   * AI keeper's pick: first the finish this human keeps picking (BRAMKARZ SIĘ UCZY, keeperLearn.js: the more
   * often the same one, the surer he is), then a read of the finish this often (GK rating), else by distance.
   */
  aiKeeperChoice(attack, gk, dist, team = null) {
    const guess = team ? duelGuess(this.engine, team) : null;
    if (guess?.attack && Math.random() < guess.p) return COUNTER_KEEP[guess.attack];
    const read = T.AI_READ_BASE + T.AI_READ_GK * clamp(statNorm(gk?.stats?.gk), 0, 1);
    if (attack && Math.random() < read) return COUNTER_KEEP[attack];
    // far out: come and narrow the angle; close: stay big / guess a side
    const w = { rush: 1, wait: 1, dive: 1 };
    if (dist > 14) w.rush += 0.5;
    else if (dist < 10) {
      w.dive += 0.3;
      w.wait += 0.2;
    }
    const sum = w.rush + w.wait + w.dive;
    let r = Math.random() * sum;
    for (const k of DUEL_KEEP) {
      r -= w[k];
      if (r <= 0) return k;
    }
    return 'wait';
  }

  goalChance(attack, keep, att, gk) {
    const st = att?.stats || {};
    const aStat =
      attack === 'low' ? st.sho : attack === 'lob' ? ((st.sho || 72) + (st.pas || 72)) / 2 : (st.pac || 72) * 0.6 + (st.sho || 72) * 0.4;
    const p = T.P_GOAL[attack][keep] + T.RATING_K * (statNorm(aStat) - statNorm(gk?.stats?.gk));
    return clamp(p, T.P_MIN, T.P_MAX);
  }

  _reveal() {
    const e = this.engine;
    const s = this.seq;
    const att = e.players.find((p) => p.id === s.attackerId);
    const gk = e.players.find((p) => p.id === s.gkId);
    if (!att || !gk) {
      this.cancel();
      return;
    }
    if (s.attack == null) {
      s.attack = T.DEFAULT_ATTACK;
      s.autoAttack = true;
    }
    if (s.keep == null) {
      const dist = Math.hypot(s.gx - att.pos.x, att.pos.z);
      s.keep = s.keeperHuman ? T.DEFAULT_KEEP : this.aiKeeperChoice(s.attack, gk, dist, s.team);
      s.autoKeep = s.keeperHuman;
    }
    learnDuelPick(e, s.team, s.attack); // remembered for the next one (only a computer keeper learns)
    s.pGoal = this.goalChance(s.attack, s.keep, att, gk);
    s.outcome = Math.random() < s.pGoal ? 'goal' : Math.random() < T.MISS_WIDE[s.attack] ? 'wide' : 'save';
    if (this.forceOutcome) s.outcome = this.forceOutcome;
    if (s.attack === 'round' && s.outcome === 'wide') s.outcome = 'save';
    // a lob a diving keeper can't reach any more: a miss is over the bar
    if (s.attack === 'lob' && s.keep === 'dive' && s.outcome === 'save') s.outcome = 'wide';
    // the side of everything: RZUT guesses one, the finish goes the other way (goal) or the same (save)
    s.diveSide = randSide();
    const awayFromKeeper = sgn(-(gk.pos.z - att.pos.z * 0.3)) * (Math.abs(gk.pos.z) < 0.25 ? randSide() : 1);
    if (s.attack === 'low') {
      s.side = s.keep === 'dive' ? (s.outcome === 'goal' ? -s.diveSide : s.diveSide) : awayFromKeeper;
    } else if (s.attack === 'round') {
      s.side = s.keep === 'dive' ? (s.outcome === 'goal' ? -s.diveSide : s.diveSide) : sgn(att.pos.z - gk.pos.z || randSide());
    } else {
      s.side = randSide();
    }
    this.phase = 'reveal';
    s.t = 0;
    this.hooks.onReveal?.(s);
  }

  _play() {
    const s = this.seq;
    this.phase = 'play';
    s.t = 0;
    s.playT = 0;
    this.hooks.onPlay?.(s);
    const e = this.engine;
    const att = e.players.find((p) => p.id === s.attackerId);
    const gk = e.players.find((p) => p.id === s.gkId);
    if (!att || !gk || e.ball.ownerId !== att.id) {
      this.cancel();
      return;
    }
    if (s.keep === 'dive') this._keeperDive(gk, s.diveSide * T.DIVE_SPEED, 0.25, 'dive');
    if (s.attack === 'low' || s.attack === 'lob') this._strike(att, gk);
    else {
      // round: the run starts now, the target beside the keeper
      const lat = clamp(gk.pos.z + s.side * T.ROUND_SIDE, -HW - 3.2, HW + 3.2);
      s.roundTo = { x: gk.pos.x - s.dir * 0.2, z: lat };
    }
  }

  _strike(att, gk) {
    const e = this.engine;
    const s = this.seq;
    const ball = e.ball;
    let z;
    let y;
    let h;
    let chip = false;
    if (s.attack === 'low') {
      if (s.outcome === 'wide') {
        z = s.side * (HW + 0.6);
        y = 0.5;
        h = T.WIDE_SPEED;
      } else if (s.outcome === 'save') {
        // into his half of the goal: the dive (or the block) reaches it
        z = clamp(gk.pos.z + s.side * 1.6, -HW + 0.8, HW - 0.8);
        y = 0.55;
        h = T.LOW_SPEED * 0.92;
      } else {
        z = s.side * (HW - 0.75);
        y = 0.5;
        h = T.LOW_SPEED;
      }
    } else {
      chip = true;
      z = s.outcome === 'wide' ? s.side * (HW + T.CHIP_WIDE_Z) : clamp(att.pos.z * 0.25 + s.side * 0.9, -HW + 1, HW - 1);
      y = s.outcome === 'save' ? 2.0 : T.CHIP_GOAL_Y;
      // a keeper waiting on his line gets under a lower one
      h = s.outcome === 'save' && s.keep === 'wait' ? T.CHIP_APEX - 0.6 : T.CHIP_APEX + (s.outcome === 'wide' ? 0.6 : 0);
    }
    const v = chip ? solveChip(ball, att.pos, s.gx, z, y, h) : solveLaunch(ball, att.pos, s.gx, z, y, h);
    this._kick(att, v, chip ? 'chip' : 'shot', s.outcome !== 'wide');
    s.struck = true;
    s.aim = { z, y };
    // the keeper: where the ball goes past him
    const c = predictBallCrossing(ball, gk.pos.x + s.dir * 0.05, 3);
    s.cross = c;
    if (s.keep !== 'dive') {
      if (s.outcome === 'save' && !chip && c) {
        const dz = c.z - gk.pos.z;
        if (Math.abs(dz) > 0.7) this._keeperDiveTo(gk, c.z - sgn(dz) * 0.65, Math.max(0.15, c.t), clamp(c.y - 1.1, 0.1, 0.9));
      } else if (s.outcome === 'goal' && !chip && c) {
        // he goes, but too late / not far enough
        const dz = c.z - gk.pos.z;
        s.lateDive = { at: Math.max(0.05, c.t * 0.55), side: sgn(dz) };
      }
    }
    this.hooks.onStrike?.(s);
  }

  /** Put the ball in flight from `p` with velocity v (a real shot: stats, event, kick pose). */
  _kick(p, v, kind, onTarget) {
    const e = this.engine;
    p.hasBall = false;
    p.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    p.animState = 'kick';
    p.yaw = yawFromDir(v.vx, v.vz, p.yaw);
    launchBall(e.ball, p, v.vx, v.vy, v.vz, { isShot: true, passTargetId: null, pickupCooldown: 0.3, shotPower: 0.7 });
    if (e.stats?.shots) e.stats.shots[p.team] += 1;
    if (onTarget && e.stats?.onTarget) e.stats.onTarget[p.team] += 1;
    e._emitEvent?.({
      type: 'shot',
      kind,
      style: kind === 'chip' ? 'chip' : 'normal',
      team: p.team,
      power: kind === 'chip' ? 0.55 : 0.8,
      playerId: p.id,
      pos: { ...p.pos },
      duel: true,
    });
  }

  _keeperDive(gk, vz, lift, kind = 'dive') {
    const dur = kind === 'smother' ? 0.42 : GK_TUNING.DIVE_DURATION;
    gk.diveDir = sgn(vz);
    gk.diveTimer = dur;
    gk.gkDiveDuration = dur;
    gk.gkDiveElapsed = 0;
    gk.gkDiveTheta = kind === 'smother' ? 1.4 : 1.15;
    gk.gkDiveLift = lift;
    gk.gkDiveKind = kind;
    // gkSaves.js style from the height he goes for (lift 0 = along the turf .. ~1 = the top corner)
    gk.gkSaveKind = kind === 'smother' ? null : lift < 0.12 ? 'low' : lift > 0.55 ? 'top' : 'side';
    gk.gkSaveReach = 0;
    gk.gkPose = kind;
    gk.animState = 'dive';
    gk.vel.x = kind === 'smother' ? gk.vel.x : -this.seq.dir * 0.6; // a touch off his line
    gk.vel.z = vz;
    gk.yaw = yawFromDir(this.seq.dir * -1, 0, gk.yaw);
  }

  /** Dive so his body ends up at z within t game seconds (exponential slide-out, GK_TUNING.DIVE_DECAY). */
  _keeperDiveTo(gk, z, t, lift) {
    const k = GK_TUNING.DIVE_DECAY;
    const need = z - gk.pos.z;
    const v = (need * k) / Math.max(0.05, 1 - Math.exp(-k * Math.min(t, GK_TUNING.DIVE_DURATION)));
    this._keeperDive(gk, clamp(v, -12, 12) || sgn(need) * 3, lift, 'dive');
  }

  _smother(gk, target) {
    const dx = target.x - gk.pos.x;
    const dz = target.z - gk.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    this._keeperDive(gk, (dz / d) * GK_TUNING.SMOTHER_SPEED, 0, 'smother');
    gk.vel.x = (dx / d) * GK_TUNING.SMOTHER_SPEED;
    gk.yaw = yawFromDir(dx, dz, gk.yaw);
  }

  /** Move a scripted man towards (x, z) at `speed` this step. */
  _moveTo(p, x, z, speed, dt, { face = null, anim = true } = {}) {
    const dx = x - p.pos.x;
    const dz = z - p.pos.z;
    const d = Math.hypot(dx, dz);
    const st = Math.min(d, speed * dt);
    if (d > 1e-3 && st > 0) {
      p.pos.x += (dx / d) * st;
      p.pos.z += (dz / d) * st;
    }
    const v = d > 0.05 ? speed : 0;
    p.vel.x = d > 1e-3 ? (dx / d) * v : 0;
    p.vel.z = d > 1e-3 ? (dz / d) * v : 0;
    p.speed = v;
    if (face) p.yaw = yawFromDir(face.x, face.z, p.yaw);
    else if (v > 0.3) p.yaw = yawFromDir(dx, dz, p.yaw);
    if (anim && !(p.kickTimer > 0)) p.animState = v > 6.5 ? 'sprint' : v > 0.4 ? 'run' : 'idle';
  }

  /** After engine.update: real dt and the game dt of that step. */
  postStep(realDt, simDt) {
    if (this.phase === 'idle') return;
    const e = this.engine;
    setSidesSwapped(e.sidesSwapped);
    const s = this.seq;
    if (e.phase !== 'playing') {
      if (this.phase === 'play' && !s.result && s.outcome === 'wide' && e.phase === 'set_piece') {
        s.result = 'wide';
        this.hooks.onResult?.(s, 'wide');
      }
      this._finish();
      return;
    }
    const att = e.players.find((p) => p.id === s.attackerId);
    const gk = e.players.find((p) => p.id === s.gkId);
    if (!att || !gk || gk.sentOff) {
      this.cancel();
      return;
    }
    const dt = Math.max(0, simDt || 0);
    const ball = e.ball;

    if (this.phase === 'choose' || this.phase === 'reveal') {
      if (ball.ownerId !== att.id) {
        this.cancel();
        return;
      }
      att.stealImmuneTimer = 99;
      this._moveTo(att, att.pos.x + s.run.x * 5, att.pos.z + s.run.z * 5, s.run.speed, dt);
      const toAtt = { x: att.pos.x - gk.pos.x, z: att.pos.z - gk.pos.z };
      if (this.phase === 'reveal' && s.keep === 'rush') {
        const d = Math.hypot(toAtt.x, toAtt.z);
        if (d > T.RUSH_STOP + 1) this._moveTo(gk, att.pos.x, att.pos.z, T.RUSH_SPEED, dt, { face: toAtt });
        else this._moveTo(gk, gk.pos.x, gk.pos.z, 0, dt, { face: toAtt });
      } else if (this.phase === 'reveal' && s.keep === 'wait') {
        // back on the angle bisector near his line
        this._moveTo(gk, s.gx - s.dir * 1.1, clamp(att.pos.z * 0.22, -1.6, 1.6), 3, dt, { face: toAtt });
      } else {
        this._moveTo(gk, gk.pos.x, gk.pos.z, 0, dt, { face: toAtt });
      }
      gk.gkPose = 'set';
      return;
    }

    // ---- play
    s.playT += dt;
    if (gk.diveTimer > 0 || gk.gkDownTimer > 0) settleGoalkeeperFall(gk, dt);
    if (s.outcome === 'goal' || s.outcome === 'wide') gk.gkSaveCooldown = Math.max(gk.gkSaveCooldown || 0, 0.3);
    else if (!s.result) gk.gkSaveCooldown = Math.max(gk.gkSaveCooldown || 0, 0.3); // saves are scripted

    if (s.attack === 'round') this._stepRound(att, gk, dt);
    else this._stepFlight(att, gk, dt);

    if (s.result) {
      s.afterT += dt;
      if (s.afterT >= T.HOLD_AFTER) this._finish();
      return;
    }
    if (s.playT >= T.MAX_PLAY) this._finish();
  }

  _stepFlight(att, gk, dt) {
    const e = this.engine;
    const s = this.seq;
    const ball = e.ball;
    if (att.kickTimer <= 0 && att.animState === 'kick') att.animState = 'run';
    // the shooter follows his shot in
    this._moveTo(att, att.pos.x + s.dir * 3, att.pos.z * 0.9, 4.5, dt);
    const toBall = { x: ball.pos.x - gk.pos.x, z: ball.pos.z - gk.pos.z };
    const diving = gk.diveTimer > 0 || gk.gkDownTimer > 0;
    if (!diving) {
      if (s.keep === 'rush' && !s.result) {
        const d = Math.hypot(toBall.x, toBall.z);
        if (s.attack === 'lob') {
          // caught off his line: he stops and turns to watch it go over
          this._moveTo(gk, gk.pos.x, gk.pos.z, 0, dt, { face: toBall });
        } else if (d < 3.2 && ball.ownerId == null) {
          this._smother(gk, ball.pos); // spreads himself
        } else this._moveTo(gk, att.pos.x, att.pos.z, T.RUSH_SPEED * 0.6, dt, { face: toBall });
      } else if (s.lateDive && s.playT >= s.lateDive.at) {
        this._keeperDive(gk, s.lateDive.side * 4.2, 0.2, 'dive'); // goes, but he can't get there
        s.lateDive = null;
      } else if (s.attack === 'lob' && s.outcome === 'save' && s.keep === 'wait' && !s.result) {
        // under it: backpedal / side-step onto where it comes down
        const c = predictBallCrossing(ball, s.gx - s.dir * 0.9, 2.5);
        if (c) this._moveTo(gk, s.gx - s.dir * 0.9, c.z, 5, dt, { face: toBall });
      } else if (!s.result) this._moveTo(gk, gk.pos.x, gk.pos.z, 0, dt, { face: toBall });
    }
    if (s.result || ball.ownerId) return;
    // past the goal line (wide / over): done once it is out (the engine restarts with a goal kick)
    const behind = (ball.pos.x - s.gx) * s.dir;
    if (s.outcome === 'wide' && behind > 0.4) {
      s.result = 'wide';
      this.hooks.onResult?.(s, 'wide');
      return;
    }
    if (s.outcome !== 'save') return;
    // the scripted save: the ball reaches his hands (or is about to cross his line regardless)
    const hx = gk.pos.x;
    const hy = diving ? 0.6 + (gk.gkDiveLift || 0) : 1.2;
    const hz = gk.pos.z + (gk.diveTimer > 0 ? gk.diveDir * 0.7 : 0);
    const near = Math.hypot(ball.pos.x - hx, (ball.pos.y - hy) * 0.6, ball.pos.z - hz) < T.SAVE_REACH;
    const late = (ball.pos.x - (s.gx - s.dir * 0.9)) * s.dir > 0 || (ball.pos.x - gk.pos.x) * s.dir > 0.6;
    if (near || late) this._save(gk, att);
  }

  _save(gk, att) {
    const e = this.engine;
    const s = this.seq;
    const ball = e.ball;
    const def = s.defTeam;
    if (Math.abs(ball.pos.z - gk.pos.z) > 1.8) {
      // never visibly short: he gets there
      gk.pos.z += clamp(ball.pos.z - gk.pos.z, -1.2, 1.2);
    }
    const catchIt = s.attack === 'lob' ? s.keep === 'wait' : s.keep === 'wait' && Math.random() < 0.5;
    if (catchIt) {
      e._giveBallTo(gk, { isGKCatch: true });
    } else {
      // tipped over the bar (lob) / pushed round the post (low): a corner, no scramble
      const side = sgn(ball.pos.z - gk.pos.z || s.side);
      if (s.attack === 'lob') launchBall(ball, gk, s.dir * 4.5, 8.5, side * 2, { isShot: false, pickupCooldown: 0.4, startOffset: 0.4 });
      else launchBall(ball, gk, s.dir * 3, 2.5, side * 11, { isShot: false, pickupCooldown: 0.4, startOffset: 0.4 });
      ball.lastShotTeam = null;
      ball.lastShotPlayer = null;
    }
    gk.gkSaveCooldown = 0.6;
    if (e.stats?.saves) e.stats.saves[def] += 1;
    e._emitEvent?.({
      type: 'save',
      team: def,
      playerId: gk.id,
      pos: { ...ball.pos },
      caught: catchIt,
      kind: s.attack === 'lob' ? 'tip' : 'dive',
      spectacular: true,
      duel: true,
    });
    s.result = 'save';
    this.hooks.onResult?.(s, 'save');
  }

  _stepRound(att, gk, dt) {
    const e = this.engine;
    const s = this.seq;
    const ball = e.ball;
    const toAtt = { x: att.pos.x - gk.pos.x, z: att.pos.z - gk.pos.z };
    const dGk = Math.hypot(toAtt.x, toAtt.z);
    const diving = gk.diveTimer > 0 || gk.gkDownTimer > 0;

    if (s.result) {
      if (s.result === 'claim') this._moveTo(att, att.pos.x, att.pos.z, 0, dt);
      else if (att.kickTimer <= 0) this._moveTo(att, att.pos.x + s.dir * 2, att.pos.z, 4, dt);
      return;
    }

    if (ball.ownerId === att.id) {
      att.stealImmuneTimer = 99;
      // round him: out to the side, then past
      const passed = (att.pos.x - gk.pos.x) * s.dir > -0.1 && Math.abs(att.pos.z - gk.pos.z) > 1.2;
      if (s.outcome === 'goal' && (passed || s.playT > 0.95)) {
        // past the keeper: roll it into the empty net
        const z = clamp(att.pos.z * 0.35, -1.7, 1.7);
        const v = solveLaunch(ball, att.pos, s.gx, z, 0.5, T.TAP_SPEED);
        this._kick(att, v, 'shot', true);
        s.struck = true;
        s.result = 'tap';
        this.hooks.onStrike?.(s);
        this.hooks.onResult?.(s, 'round');
        return;
      }
      const tgt = passed ? { x: s.gx, z: att.pos.z * 0.6 } : s.roundTo;
      this._moveTo(att, tgt.x, tgt.z, T.ROUND_SPEED, dt);
    }

    // the keeper
    if (!diving) {
      if (s.keep === 'rush' || (s.keep === 'wait' && s.outcome === 'save')) {
        const sp = s.keep === 'rush' ? T.RUSH_SPEED : 4.5;
        if (dGk < (s.outcome === 'save' ? 2.6 : 2.2)) {
          // goes down at his feet: at him (save) or where he was a moment ago (beaten)
          const aim = s.outcome === 'save' ? ball.pos : { x: att.pos.x, z: att.pos.z - s.side * 1.6 };
          this._smother(gk, aim);
        } else this._moveTo(gk, att.pos.x, att.pos.z, sp, dt, { face: toAtt });
      } else if (s.keep === 'wait') {
        // rooted, turns too late
        this._moveTo(gk, gk.pos.x, gk.pos.z + clamp(toAtt.z, -1, 1) * 0.6, 1.8, dt, { face: toAtt });
      } else this._moveTo(gk, gk.pos.x, gk.pos.z, 0, dt, { face: toAtt });
    }

    // claim: he gets to the ball at the attacker's feet
    if (s.outcome === 'save' && ball.ownerId === att.id) {
      const dBall = Math.hypot(ball.pos.x - gk.pos.x, ball.pos.z - gk.pos.z);
      if (dBall < T.CLAIM_REACH || s.playT > 1.15) {
        if (dBall > 2.2) {
          // never short: he slides in
          gk.pos.x = ball.pos.x - Math.sign(ball.pos.x - gk.pos.x) * 1.2;
          gk.pos.z = ball.pos.z;
        }
        this._claim(gk, att);
      }
    }
  }

  _claim(gk, att) {
    const e = this.engine;
    const s = this.seq;
    att.hasBall = false;
    att.stunTimer = Math.max(att.stunTimer || 0, MATCH_TIMINGS.TACKLE_STUN_SEC * 1.8);
    att.stealImmuneTimer = 0;
    att.animState = 'idle';
    e._giveBallTo(gk, { isGKCatch: true });
    gk.gkSaveCooldown = 0.6;
    if (e.stats?.saves) e.stats.saves[s.defTeam] += 1;
    e._emitEvent?.({
      type: 'save',
      team: s.defTeam,
      playerId: gk.id,
      pos: { ...e.ball.pos },
      caught: true,
      kind: 'smother',
      spectacular: true,
      duel: true,
    });
    s.result = 'claim';
    this.hooks.onResult?.(s, 'claim');
  }

  _finish() {
    const e = this.engine;
    const s = this.seq;
    if (!s) {
      this.phase = 'idle';
      this.timeScale = 1;
      return;
    }
    const att = e.players.find((p) => p.id === s.attackerId);
    const gk = e.players.find((p) => p.id === s.gkId);
    if (att) {
      att.scripted = false;
      att.stealImmuneTimer = att.hasBall ? 0.35 : 0;
    }
    if (gk) gk.scripted = false;
    e.userControlLocks[s.team] = false;
    e.userControlLocks[s.defTeam] = false;
    this.seq = null;
    this.phase = 'idle';
    this.timeScale = 1;
    this.hooks.onEnd?.(s);
  }

  cancel() {
    if (this.seq) this._finish();
    this.phase = 'idle';
    this.timeScale = 1;
  }

  /** Compact state for the online snapshot (the picks only once they are revealed). */
  snapshot() {
    const s = this.seq;
    if (!s) return null;
    const revealed = this.phase !== 'choose';
    return {
      k: 'one',
      id: s.id,
      ph: this.phase,
      team: s.team,
      def: s.defTeam,
      att: s.attackerId,
      gk: s.gkId,
      kh: s.keeperHuman,
      t: Math.round(s.t * 1000) / 1000,
      ts: Math.round(this.timeScale * 1000) / 1000,
      aL: s.attack != null,
      kL: s.keep != null,
      ...(revealed ? { a: s.attack, kp: s.keep, aA: s.autoAttack, aK: s.autoKeep } : {}),
      ...(s.result ? { r: s.result } : {}),
    };
  }
}
