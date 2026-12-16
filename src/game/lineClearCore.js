// RATUNEK NA LINII — engine side only (no THREE, no DOM). Shared by:
//   - duels.js                   offline: red defenders get the QTE, the blue AI clears now and then by stats;
//   - server/duelDirector.js     online: both sides' defenders get the QTE.
//
// Trigger: a shot (ball.shotInFlight, nobody on it, not a super / hiper shot) by one side is going in —
// predicted to cross the other side's goal line under the bar inside the posts in MIN_T..MAX_T s — the
// keeper is beaten (the ball is already past him, he is down, or he dived the other way), and one of the
// defending side's outfielders is close to the ball's path near the line: the point of the path nearest
// to him lies within ZONE of the goal line, within REACH of him, at most MAX_BALL_Y high, and the ball
// is still at least MIN_TI s from it. Once per ball flight; per side COOLDOWN s of play between two.
// Never during another sequence (engineBusy() + the caller's `busy`), nor within SEQUENCE_GAP_TUNING.GAP_SEC
// of play after one (sequenceGap.js; debug `always` skips the gap).
//
// Human defending side: the world all but stops (QTE_SCALE, solved so the ball can't reach him before
// the window is over) and a ring closes on a sweet spot over the defender — the tackle buttons he
// defends with anyway (STRZAŁ / ODBIÓR: D / Space, pad X; WŚLIZG: A, pad B; touch, and the ring itself is
// tappable). Graded on real time like the HIPER STRZAŁ:
//   perfect  -> cleared off the line (booted upfield), "WYBITE Z LINII!"
//   good     -> he gets a toe to it: deflected wide of the post -> a corner
//   early    -> he goes to ground too soon, it goes in
//   late     -> it is in before he gets there; a very late lunge can even turn it in himself (OWN_GOAL_P)
//   no press -> it goes in
// Then the ball reaches him in a short slow motion (RESOLVE_SCALE ramping out) and the decided outcome is
// applied right there with a real launch (the keeper's contacts stay off meanwhile: he was beaten).
// AI defending side (offline blue): no QTE; AI_BASE + AI_DEF x his DEF rating chance of a clearance
// (AI_CLEAR_SHARE of them clean, the rest a corner), played the same way with a short slow motion.
//
// KLOCKOWE OKO JASTRZĘBIA: seq.lineMargin keeps the ball's smallest reserve to the whole-ball-over line
// (nearMiss.js ballLineMargin: game units, + = all over) up to the touch; status() reports it. Local only:
// snapshot() does not carry it (the clients measure the ball they draw, nearMiss.js GoalLineWatch).
//
// Caller: preStep(realDt, busy) -> time scale for the engine step, engine.update(dt * scale),
// postStep(realDt, simDt), press(team), snapshot(), cancel(), resetMatch().
import { PITCH, BALL_RADIUS } from './constants.js';
import { launchBall, predictBallCrossing } from './physics.js';
import { yawFromDir } from './ai.js';
import { setSidesSwapped, ownGoalX } from './sides.js';
import { engineBusy } from './oneOnOneCore.js';
import { sequenceGapOpen } from './sequenceGap.js';
import { ballLineMargin } from './nearMiss.js';

export const LINE_CLEAR_TUNING = Object.freeze({
  // --- trigger
  MIN_T: 0.12, // game s until the ball crosses the line
  MAX_T: 1.15,
  ZONE: 5.5, // the interception point at most this far from the goal line
  REACH: 2.4, // defender to the ball's path
  MIN_TI: 0.1, // game s until the ball reaches him
  MAX_BALL_Y: 2.5,
  MIN_SPEED: 6,
  COOLDOWN: 9, // s of play per side
  // --- QTE (real seconds)
  QTE_SCALE: 0.05, // at most (solved lower when the ball is very close to him)
  RAMP: 0.12,
  QTE_SEC: 0.65, // the ring closes on the sweet spot
  ARM: 0.1,
  LATE_SEC: 0.18,
  PERFECT: 0.05, // |error| <=
  GOOD: 0.12,
  RING_START: 2.8,
  RESOLVE_SCALE: 0.3,
  RESOLVE_RAMP: 0.9,
  OWN_GOAL_P: 0.18, // of the late presses (well after the sweet spot): he turns it in himself
  OWN_GOAL_LATE: 0.04, // "well after": this much past the good window (the last ~60 ms of the late window)
  HOLD_AFTER: 0.6, // game s after the touch before the hand-back
  MAX_SEC: 4.5, // real s: safety
  // --- AI defenders
  AI_BASE: 0.06,
  AI_DEF: 0.2, // + this x (def - 60) / 32
  AI_CLEAR_SHARE: 0.6,
  AI_SLOW_SEC: 0.45,
  AI_SCALE: 0.32,
});

const T = LINE_CLEAR_TUNING;
const HL = PITCH.HALF_LENGTH;
const HW = PITCH.GOAL_HALF_WIDTH;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const other = (team) => (team === 'red' ? 'blue' : 'red');
const sgn = (v) => (v < 0 ? -1 : 1);

/** perfect / good / early / late from the press error (real s, + = after the sweet spot). */
export function gradeLinePress(err) {
  if (Math.abs(err) <= T.PERFECT) return 'perfect';
  if (Math.abs(err) <= T.GOOD) return 'good';
  return err < 0 ? 'early' : 'late';
}

export class LineClearCore {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {string[]} [o.humans]  defending sides that get the QTE (the others: AI clearances)
   * @param {boolean} [o.aiClears]  AI-defended sides may clear off the line by stats
   * @param {(team: string) => number} [o.lagSec]  online: press latency to forgive (real s)
   * @param {object} [o.hooks]  onStart(seq), onGrade(seq), onResult(seq, result), onEnd(seq)
   */
  constructor({ engine, humans = ['red'], aiClears = true, lagSec = null, hooks = {} } = {}) {
    this.engine = engine;
    this.humans = humans;
    this.aiClears = aiClears;
    this.lagSec = lagSec;
    this.hooks = hooks;
    this.phase = 'idle'; // 'idle' | 'qte' | 'resolve'
    this.seq = null;
    this.timeScale = 1;
    this.forceGrade = null; // debug
    this.always = false; // debug: no cooldown, AI always clears
    this._seqId = Math.floor(Math.random() * 1e5) + 5e5;
    this.resetMatch();
  }

  get active() {
    return this.phase !== 'idle';
  }

  get choosing() {
    return this.phase === 'qte';
  }

  resetMatch() {
    this.cancel();
    this._clock = 0;
    this._last = { red: -1e9, blue: -1e9 };
    this._seenFlight = -1;
  }

  status() {
    const s = this.seq;
    return {
      phase: this.phase,
      timeScale: this.timeScale,
      ...(s ? { team: s.team, human: s.human, grade: s.grade, outcome: s.outcome, result: s.result, t: s.t, lineMargin: s.lineMargin } : {}),
    };
  }

  /** The beaten-keeper shot with a defender near its path, or null. */
  detect() {
    const e = this.engine;
    const b = e.ball;
    if (b.ownerId || !b.shotInFlight || b.superShot || b.hyperShot) return null;
    if (Math.abs(b.vel.x) < T.MIN_SPEED) return null;
    const goalX = sgn(b.vel.x) * HL;
    const def = ownGoalX('red') === goalX ? 'red' : 'blue';
    if (b.lastTouchTeam === def || b.shotTeam === def) return null;
    const c = predictBallCrossing(b, goalX, T.MAX_T + 0.1);
    if (!c || c.t < T.MIN_T || c.t > T.MAX_T) return null;
    if (Math.abs(c.z) > HW - 0.2 || c.y > PITCH.GOAL_HEIGHT - 0.15) return null;
    const dir = sgn(goalX);
    // the keeper is beaten
    const gk = e.players.find((p) => p.team === def && p.isGK && !p.sentOff);
    if (gk) {
      const past = (b.pos.x - gk.pos.x) * dir > 0.35;
      const down = gk.gkDownTimer > 0 || (gk.diveTimer > 0 && gk.diveDir && Math.sign(c.z - gk.pos.z) !== gk.diveDir && Math.abs(c.z - gk.pos.z) > 0.9);
      const stranded = Math.abs(gk.pos.x - goalX) > 4 && Math.abs(gk.pos.z - c.z) > 2.2;
      if (!past && !down && !stranded) return null;
    }
    // a defender close to its path near the line
    const sx = b.pos.x;
    const sz = b.pos.z;
    const ex = goalX;
    const ez = c.z;
    const lx = ex - sx;
    const lz = ez - sz;
    const l2 = lx * lx + lz * lz || 1;
    let best = null;
    for (const p of e.players) {
      if (p.team !== def || p.isGK || p.sentOff || p.hidden || p.scripted || p.aerial || p.stunTimer > 0) continue;
      const u = clamp(((p.pos.x - sx) * lx + (p.pos.z - sz) * lz) / l2, 0, 1);
      if (u < 0.08) continue; // the ball is already past him
      const ix = sx + lx * u;
      if (Math.abs(goalX - ix) > T.ZONE) continue;
      // exact flight to that plane (height, where it really is then, when)
      const ci = predictBallCrossing(b, ix - dir * 0.05, T.MAX_T + 0.1);
      if (!ci || ci.t < T.MIN_TI || ci.y > T.MAX_BALL_Y) continue;
      const d = Math.hypot(p.pos.x - ix, p.pos.z - ci.z);
      if (d > T.REACH) continue;
      if (!best || d < best.d) best = { p, d, I: { x: ix, y: ci.y, z: ci.z }, tI: ci.t };
    }
    if (!best) return null;
    return { def, atk: other(def), goalX, dir, cross: c, gk, ...best };
  }

  /** Real dt, before engine.update. Returns the time scale for this step. */
  preStep(realDt, busy = false) {
    const e = this.engine;
    setSidesSwapped(e.sidesSwapped);
    const dt = clamp(realDt || 0, 0, 0.05);
    if (this.phase === 'idle') {
      this.timeScale = 1;
      if (e.phase !== 'playing' || e.paused) return 1;
      this._clock += dt;
      if (busy || engineBusy(e)) return 1;
      if (!this.always && !sequenceGapOpen(e)) return 1;
      const flight = e.ball.flightSeq || 0;
      if (flight === this._seenFlight) return 1;
      const info = this.detect();
      if (!info) return 1;
      if (!this.always && this._clock - this._last[info.def] < T.COOLDOWN) return 1;
      this._seenFlight = flight;
      if (this.humans.includes(info.def)) this._start(info, true);
      else if (this.aiClears) {
        const defN = clamp(((info.p.stats?.def ?? 70) - 60) / 32, 0, 1);
        const p = T.AI_BASE + T.AI_DEF * defN;
        if (this.always || Math.random() < p) this._start(info, false);
      }
      return this.timeScale;
    }
    const s = this.seq;
    s.t += dt;
    s.total += dt;
    if (this.phase === 'qte') {
      this.timeScale = lerp(1, s.scaleQ, smooth(0, T.RAMP, s.t));
      if (s.t > T.QTE_SEC + T.LATE_SEC + s.lag) this._grade('miss');
    } else {
      this.timeScale = s.human ? lerp(T.RESOLVE_SCALE, 1, smooth(0, T.RESOLVE_RAMP, s.t)) : s.t < T.AI_SLOW_SEC ? T.AI_SCALE : lerp(T.AI_SCALE, 1, smooth(T.AI_SLOW_SEC, T.AI_SLOW_SEC + 0.4, s.t));
    }
    if (s.total > T.MAX_SEC) this._finish();
    return this.timeScale;
  }

  /** The defending side pressed its tackle button. */
  press(team) {
    const s = this.seq;
    if (this.phase !== 'qte' || !s || team !== s.team || s.t < T.ARM) return false;
    const err = s.t - T.QTE_SEC - s.lag;
    this._grade(gradeLinePress(err), err);
    return true;
  }

  waitingFor(team) {
    return this.phase === 'qte' && this.seq?.team === team;
  }

  _start(info, human) {
    const e = this.engine;
    const p = info.p;
    const lag = human ? clamp(this.lagSec?.(info.def) || 0, 0, 0.3) : 0;
    this.seq = {
      id: ++this._seqId,
      team: info.def,
      atkTeam: info.atk,
      defenderId: p.id,
      gkId: info.gk?.id ?? null,
      goalX: info.goalX,
      dir: info.dir,
      I: info.I,
      tI: info.tI,
      human,
      lag,
      // the ball must not reach him before the window is over (+ the forgiven latency)
      scaleQ: Math.min(T.QTE_SCALE, (0.55 * info.tI) / (T.QTE_SEC + T.LATE_SEC + lag)),
      t: 0,
      total: 0,
      afterT: 0,
      grade: null,
      outcome: null,
      result: null,
      applied: false,
      from: { x: p.pos.x, z: p.pos.z },
      lineMargin: ballLineMargin(e.ball.pos, info.dir), // the ball's deepest point so far (game units)
    };
    this._last[info.def] = this._clock;
    p.scripted = true;
    if (human) {
      this.phase = 'qte';
      e.userControlLocks[info.def] = true;
      e._resetShotCharge?.(info.def);
      e._setControlled?.(p.id, info.def);
    } else {
      this.phase = 'resolve';
      const s = this.seq;
      s.grade = 'ai';
      s.outcome = this.always || Math.random() < T.AI_CLEAR_SHARE ? 'clear' : 'deflect';
      this.timeScale = T.AI_SCALE;
    }
    this.hooks.onStart?.(this.seq);
  }

  _grade(g, err = 0) {
    const s = this.seq;
    if (!s || this.phase !== 'qte') return;
    if (this.forceGrade) g = this.forceGrade;
    s.grade = g;
    s.err = err;
    s.outcome =
      g === 'perfect'
        ? 'clear'
        : g === 'good'
          ? 'deflect'
          : g === 'late' && err > T.GOOD + T.OWN_GOAL_LATE && Math.random() < T.OWN_GOAL_P
            ? 'own'
            : 'goal';
    this.phase = 'resolve';
    s.t = 0;
    const e = this.engine;
    const p = e.players.find((x) => x.id === s.defenderId);
    if (p) {
      // the lunge (slide pose; the timer runs while he goes)
      p.tackleKind = 'slide';
      p.tackleTimer = s.outcome === 'goal' && g === 'miss' ? 0 : 0.55;
      p.animState = s.outcome === 'goal' && g === 'miss' ? 'run' : 'tackle';
    }
    this.hooks.onGrade?.(s);
  }

  /** After engine.update: real dt and the game dt of that step. */
  postStep(realDt, simDt) {
    if (this.phase === 'idle') return;
    const e = this.engine;
    setSidesSwapped(e.sidesSwapped);
    const s = this.seq;
    if (e.phase !== 'playing') {
      if (s.outcome === 'goal' || s.outcome === 'own') s.result = s.result || s.outcome;
      this._finish();
      return;
    }
    const p = e.players.find((x) => x.id === s.defenderId);
    if (!p) {
      this.cancel();
      return;
    }
    const dt = Math.max(0, simDt || 0);
    const b = e.ball;
    if (!s.applied) s.lineMargin = Math.max(s.lineMargin ?? -Infinity, ballLineMargin(b.pos, s.dir));
    const gk = s.gkId ? e.players.find((x) => x.id === s.gkId) : null;
    if (gk && !s.applied) gk.gkSaveCooldown = Math.max(gk.gkSaveCooldown || 0, 0.3); // he was beaten
    if (!s.applied && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < 3.5) {
      // his touch is the scripted one (the engine would let him trap it a frame early); only near him, so
      // the shooter's own guard right after his kick stays
      b.pickupIgnoreId = p.id;
      b.pickupCooldown = Math.max(b.pickupCooldown || 0, 0.1);
    }

    if (s.applied) {
      s.afterT += dt;
      if (p.tackleTimer <= 0 && p.animState === 'tackle') p.animState = 'idle';
      if (s.afterT >= T.HOLD_AFTER) this._finish();
      return;
    }
    // somebody else got to it first (or it's dead): nothing left to do
    if (b.ownerId || !b.shotInFlight) {
      this._finish();
      return;
    }
    const toI = { x: s.I.x - p.pos.x, z: s.I.z - p.pos.z };
    const dI = Math.hypot(toI.x, toI.z);
    const ballGone = (b.pos.x - s.I.x) * s.dir > -0.3;
    const rem = ballGone ? 0 : predictBallCrossing(b, s.I.x, 1.5)?.t ?? 0;

    if (this.phase === 'qte') {
      // set himself towards the line of the ball
      this._step(p, s.I.x, s.I.z, Math.min(2, dI / 0.6), dt, { x: b.pos.x - p.pos.x, z: b.pos.z - p.pos.z });
      p.animState = 'run';
      return;
    }

    // ---- resolve: the lunge, timed by the outcome
    if (s.outcome === 'goal') {
      // early: down before it gets there, a yard short; late / no press: still on his way when it passes
      const early = s.grade === 'early';
      const short = early ? 1.1 : 0.9;
      const tx = s.I.x - (toI.x / (dI || 1)) * short;
      const tz = s.I.z - (toI.z / (dI || 1)) * short;
      this._step(p, tx, tz, early ? 11 : 4.5, dt);
      p.stunTimer = Math.max(p.stunTimer || 0, 0.5); // no touch on it
      if (rem <= 0.02 || ballGone) this._apply(p, 'goal');
      return;
    }
    // clear / deflect / own goal: he gets there exactly when the ball does
    const sp = clamp(dI / Math.max(0.04, rem), 2, 14);
    this._step(p, s.I.x, s.I.z, sp, dt);
    if (ballGone || rem <= 0.03 || Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < 1.25) this._apply(p, s.outcome);
  }

  _step(p, x, z, speed, dt, face = null) {
    const dx = x - p.pos.x;
    const dz = z - p.pos.z;
    const d = Math.hypot(dx, dz);
    const st = Math.min(d, speed * dt);
    if (d > 1e-3 && st > 0) {
      p.pos.x += (dx / d) * st;
      p.pos.z += (dz / d) * st;
      p.vel.x = (dx / d) * speed;
      p.vel.z = (dz / d) * speed;
    } else {
      p.vel.x = 0;
      p.vel.z = 0;
    }
    p.speed = d > 0.05 ? speed : 0;
    if (face) p.yaw = yawFromDir(face.x, face.z, p.yaw);
    else if (d > 0.05) p.yaw = yawFromDir(dx, dz, p.yaw);
  }

  _apply(p, outcome) {
    const e = this.engine;
    const s = this.seq;
    const b = e.ball;
    s.applied = true;
    s.result = outcome;
    const dir = s.dir;
    if (outcome === 'clear') {
      // booted away upfield, out to the side it came from
      const side = sgn(b.pos.z || p.pos.z);
      p.kickTimer = 0.28;
      launchBall(b, p, -dir * 15, 10.5, side * 7.5, { isShot: false, passTargetId: null, pickupCooldown: 0.35, startOffset: 0.3 });
      b.lastShotTeam = null;
      b.lastShotPlayer = null;
      e._emitEvent?.({ type: 'kick', kind: 'clear', team: p.team, power: 0.8, playerId: p.id, pos: { ...p.pos }, lineClear: true });
    } else if (outcome === 'deflect') {
      // a toe to it: wide of the post, out for a corner
      const side = sgn(s.I.z || b.pos.z);
      launchBall(b, p, dir * 2.2, 4.5, side * 13.5, { isShot: false, passTargetId: null, pickupCooldown: 0.35, startOffset: 0.3 });
      b.lastShotTeam = null;
      b.lastShotPlayer = null;
      e._emitEvent?.({ type: 'kick', kind: 'block', team: p.team, power: 0.5, playerId: p.id, pos: { ...p.pos }, lineClear: true });
    } else if (outcome === 'own') {
      // the very late lunge turns it in himself
      const z = clamp(s.I.z * 0.5, -HW + 1, HW - 1);
      const dx = s.goalX - p.pos.x;
      const dz = z - p.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      launchBall(b, p, (dx / d) * 14, 1.6, (dz / d) * 14, { isShot: false, passTargetId: null, pickupCooldown: 0.5, startOffset: 0.3 });
      b.pos.y = Math.max(BALL_RADIUS, b.pos.y);
      b.lastShotTeam = null; // his own goal, not the shooter's
      b.lastShotPlayer = null;
    } else {
      b.pickupIgnoreId = p.id;
      b.pickupCooldown = Math.max(b.pickupCooldown || 0, 0.6);
      p.stunTimer = Math.max(p.stunTimer || 0, 0.7);
      p.animState = p.tackleTimer > 0 ? 'tackle' : 'idle';
    }
    this.hooks.onResult?.(s, outcome);
  }

  _finish() {
    const e = this.engine;
    const s = this.seq;
    if (s) {
      const p = e.players.find((x) => x.id === s.defenderId);
      if (p) p.scripted = false;
      if (s.human) e.userControlLocks[s.team] = false;
    }
    this.seq = null;
    this.phase = 'idle';
    this.timeScale = 1;
    if (s) this.hooks.onEnd?.(s);
  }

  cancel() {
    if (this.seq) this._finish();
    this.phase = 'idle';
    this.timeScale = 1;
  }

  snapshot() {
    const s = this.seq;
    if (!s) return null;
    return {
      k: 'line',
      id: s.id,
      ph: this.phase,
      team: s.team,
      atk: s.atkTeam,
      dfd: s.defenderId,
      hu: s.human,
      t: Math.round(s.t * 1000) / 1000,
      ts: Math.round(this.timeScale * 1000) / 1000,
      lag: Math.round(s.lag * 1000) / 1000,
      ...(s.grade ? { g: s.grade, o: s.outcome } : {}),
      ...(s.result ? { r: s.result } : {}),
    };
  }
}
