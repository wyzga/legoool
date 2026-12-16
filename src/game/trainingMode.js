// TRENING: a solo offline session at Reymonta — 60 seconds of one drill on the real match engine, points for
// every go, a streak multiplier and a local record per drill. Five drills, switchable at any time:
//
//   'freekick'  RZUTY WOLNE  — a direct free kick 16–21 m out with a three-man wall and the keeper; curl it
//                              over or round the wall (the set piece's own aim / power / curl, setPieces.js).
//   'volley'    ZŁOTY WOLEJ  — a team-mate's cross from the wing drops onto our striker: strike it first time;
//                              the ring of ballContact.js shows the gold moment (a golden volley scores × 1.5).
//   'feint'     ZWODY 1 NA 1 — on the ball 22 m out, one defender and the keeper: every defender (or keeper)
//                              wrong-footed by a skill move is a bonus, then finish.
//   'crossbar'  KRÓL POPRZECZKI — alone with the ball 16 m out, no keeper: hit the crossbar (physics.js 'post'
//                              event with bar: true). Every hit moves the ball 3 m back (16, 19, 22, 25, 28 m),
//                              then the bomb from the halfway line; the farther, the more points. A hit rings a
//                              gong (audio.playGong), bursts white bricks off the bar and lights its segment of
//                              the bar (trainingTargets.js); all five lit is a bonus. In the net / a post / wide
//                              is a miss (the distance stays); dribbling in closer than the spot ends the go.
//   'slalom'    SLALOM NA OŚRODKU — on the ball by the centre circle: dribble through four gates of brick
//                              cones zig-zagging towards goal, round the brick mannequin before the box, then
//                              finish past the keeper at the goal targets. Every gate taken cleanly (man and
//                              ball between its cones) scores and raises the streak with a rising chime
//                              (audio.playGateChime); a cone run into scatters its bricks (brickBurst.coneBurst)
//                              and breaks the streak, so does the mannequin; a gate gone round is no points.
//                              The shot ends the run and the course stands up again (trainingTargets.setSlalom).
//
// Brick targets hang in the goal mouth (scene/trainingTargets.js): the two top corners ("okienko", 150) and
// low by both posts (100); any other goal is 50. A target struck bursts into bricks (brickBurst.targetBurst).
// Goals in a row raise the multiplier (+25 % a goal, up to × 2); a miss, a save or a lost ball ends the run.
//
// How it drives the engine: the match is started as usual (startMatch, a long half so the clock never ends
// it), then every go is staged by hand like the scripts/sim_*.mjs scenarios do — the players not needed sit
// out (engine.sentOff + offPitch: hidden on the pitch, skipped by the engine), the rest are placed, the ball
// set, and the engine plays the go. Its super-power hooks are switched off for the session and given back after.
// main.js routes the engine's goals and events here instead of the match's celebrations / replays / stats.
// Nothing in the engine changes; offline only (no online protocol involved).
import { PITCH, BALL_RADIUS } from './constants.js';
import { attackDir } from './sides.js';
import { computeKeeperSetPosition, resetGoalkeeperState } from './ai.js';
import { resetBallAt } from './physics.js';
import { resetAerial } from './aerials.js';
import { clearLiveSetPiece } from './setPieces.js';

export const TRAINING_TUNING = Object.freeze({
  DURATION_SEC: 60,
  READY_SEC: 1.6, // "3 · 2 · 1" before the clock runs (the engine waits)
  SETUP_SEC: 0.75, // every go: the players stand still this long before it starts
  NEXT_SEC: 1.1, // a go over: the next one is set up after this
  GOAL_NEXT_SEC: 1.5, // (after a goal: a moment longer to enjoy it)
  SHOT_SETTLE_SEC: 3.0, // a shot not ended by a goal / save / the ball going out within this: a miss
  OVERTIME_MAX_SEC: 3.5, // the clock at 0 with a shot in flight: it may still count within this
  CROSS_TIMEOUT_SEC: 2.8, // the cross: no strike within this, a miss
  FEINT_TIMEOUT_SEC: 9,
  LOOSE_SEC: 2.2, // the feint drill: the ball off his foot this long without a shot, the go is over
  NO_SHOT_SEC: 4.5, // the free kick taken but no shot (a pass to nobody...): over after this
  TARGET_R: 0.8, // a target is hit when the ball crosses the line within this of its centre
  POINTS: Object.freeze({ goal: 50, post: 100, corner: 150, feint: 25 }),
  GOLDEN_MULT: 1.5,
  STREAK_STEP: 0.25,
  STREAK_MAX: 4, // × 2 at most
  STORAGE_KEY: 'hwg-training-best',
  // KRÓL POPRZECZKI: the spot of each stage (m from the goal line; the last one is the halfway line) and its
  // points for a hit (× the streak), the bar's lit segments and the bonus when all of them are lit
  BAR_DIST: Object.freeze([16, 19, 22, 25, 28, PITCH.HALF_LENGTH]),
  BAR_POINTS: Object.freeze([100, 125, 150, 175, 200, 300]),
  BAR_SEGMENTS: 5,
  BAR_ALL_BONUS: 250,
  BAR_SHOOT_SEC: 6, // no shot within this: a miss
  BAR_CREEP: 2.0, // carried this much closer to goal than the spot: the go is over
  BAR_Z: 4, // the spot's |z| at most (the bomb is on the centre spot)
  // SLALOM NA OŚRODKU: the course (m from the goal line), the gates' zig-zag and width, the mannequin before
  // the box, the points (× the streak) and the touch radii (cone / mannequin against the man and the ball)
  SLALOM: Object.freeze({
    START_D: 44,
    GATE_D: Object.freeze([38, 32, 26, 20]),
    GATE_Z: 2.4, // the gates' centres alternate ±this
    GATE_HALF_W: 1.75, // cones at the centre ± this
    GATE_IN: 0.15, // the man must cross this far inside the cones
    DUMMY_D: PITCH.PENALTY_DEPTH + 2.5,
    DUMMY_Z: 1.5,
    GATE_POINTS: 30,
    DUMMY_POINTS: 50,
    CONE_HIT: 0.55,
    BALL_CONE_HIT: 0.36,
    DUMMY_HIT: 0.62,
    BALL_DUMMY_HIT: 0.45,
    BALL_NEAR: 2.6, // a gate taken with the ball (on him or this close)
    TIMEOUT_SEC: 16, // no shot within this: the run is over
  }),
});

const T = TRAINING_TUNING;
const HL = PITCH.HALF_LENGTH;
const GHW = PITCH.GOAL_HALF_WIDTH;
const GH = PITCH.GOAL_HEIGHT;

export const DRILLS = Object.freeze(['freekick', 'volley', 'feint', 'crossbar', 'slalom']);

// who plays each drill (the rest sit out): FORMATIONS_6V6 slots, constants.js
const LINEUPS = {
  freekick: ['red_0', 'red_5', 'blue_0', 'blue_1', 'blue_2', 'blue_3'],
  volley: ['red_0', 'red_5', 'red_4', 'blue_0'],
  feint: ['red_0', 'red_5', 'blue_0', 'blue_2'],
  crossbar: ['red_0', 'red_5'],
  slalom: ['red_0', 'red_5', 'blue_0'],
};

/**
 * SLALOM NA OŚRODKU: the course of a run towards the goal `dir` (attackDir of the red side); first = +1 / -1,
 * the side of the first gate. Gates [{ x, z, halfW }] in running order, the mannequin { x, z }, the start.
 */
export function slalomCourse(dir, first = 1, dummyZ = 0) {
  const S = T.SLALOM;
  const goalX = dir * HL;
  return {
    start: { x: goalX - dir * S.START_D, z: 0 },
    gates: S.GATE_D.map((d, i) => ({ x: goalX - dir * d, z: (i % 2 ? -first : first) * S.GATE_Z, halfW: S.GATE_HALF_W })),
    dummy: { x: goalX - dir * S.DUMMY_D, z: Math.max(-S.DUMMY_Z, Math.min(S.DUMMY_Z, dummyZ)) },
  };
}

/** Points for a clean gate (or the mannequin beaten: dummy = true), the streak before it. */
export function slalomPoints({ dummy = false, streak = 0 } = {}) {
  const mult = 1 + T.STREAK_STEP * Math.min(Math.max(0, streak), T.STREAK_MAX);
  return { points: Math.round((dummy ? T.SLALOM.DUMMY_POINTS : T.SLALOM.GATE_POINTS) * mult), mult };
}

/**
 * A gate line crossed by the man (prevX -> x, at z): 'clean' (inside the cones, the ball with him, nothing
 * knocked), 'dirty' (inside, but a cone went down or the ball was not with him), 'round' (outside the cones);
 * null = not crossed this step. dir = the run's direction along x.
 */
export function gateCrossing(gate, dir, prevX, x, z, { ballNear = true, knocked = false } = {}) {
  if (!gate || !((prevX - gate.x) * dir < 0 && (x - gate.x) * dir >= 0)) return null;
  if (Math.abs(z - gate.z) > gate.halfW - T.SLALOM.GATE_IN) return 'round';
  return ballNear && !knocked ? 'clean' : 'dirty';
}

/** KRÓL POPRZECZKI: points for a crossbar hit at `stage` (BAR_DIST index), the streak before it. */
export function barPoints({ stage = 0, streak = 0 } = {}) {
  const i = Math.max(0, Math.min(T.BAR_POINTS.length - 1, stage | 0));
  const mult = 1 + T.STREAK_STEP * Math.min(Math.max(0, streak), T.STREAK_MAX);
  return { points: Math.round(T.BAR_POINTS[i] * mult), mult };
}

/** Which of the bar's BAR_SEGMENTS a hit at z falls in (0 = the -z post). */
export function barSegment(z) {
  const k = (z + GHW) / (2 * GHW);
  return Math.max(0, Math.min(T.BAR_SEGMENTS - 1, Math.floor(k * T.BAR_SEGMENTS)));
}

/** The four targets of the goal `dir` (attackDir of the shooting side): top corners and low by the posts. */
export function targetSpots(dir) {
  const x = dir * (HL + 0.08);
  return [
    { id: 'corner_l', kind: 'corner', x, y: GH - 0.68, z: -(GHW - 0.68) },
    { id: 'corner_r', kind: 'corner', x, y: GH - 0.68, z: GHW - 0.68 },
    { id: 'post_l', kind: 'post', x, y: 0.7, z: -(GHW - 0.62) },
    { id: 'post_r', kind: 'post', x, y: 0.7, z: GHW - 0.62 },
  ];
}

/** Which target (if any) a ball crossing the goal line at (y, z) went through. */
export function targetHit(spots, y, z) {
  let best = null;
  let bestD = Infinity;
  for (const s of spots) {
    const d = Math.hypot(y - s.y, z - s.z);
    if (d <= T.TARGET_R + BALL_RADIUS * 0.35 && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

/** Points for a goal: base by target, golden volley, then the streak (goals in a row before this one). */
export function goalPoints({ target = null, golden = false, streak = 0 } = {}) {
  let base = target?.kind === 'corner' ? T.POINTS.corner : target?.kind === 'post' ? T.POINTS.post : T.POINTS.goal;
  if (golden) base *= T.GOLDEN_MULT;
  const mult = 1 + T.STREAK_STEP * Math.min(Math.max(0, streak), T.STREAK_MAX);
  return { points: Math.round(base * mult), mult };
}

export function readBest() {
  try {
    const raw = JSON.parse(localStorage.getItem(T.STORAGE_KEY) || '{}');
    const out = {};
    for (const d of DRILLS) out[d] = Math.max(0, Math.floor(Number(raw?.[d]) || 0));
    return out;
  } catch {
    return Object.fromEntries(DRILLS.map((d) => [d, 0]));
  }
}

function writeBest(best) {
  try {
    localStorage.setItem(T.STORAGE_KEY, JSON.stringify(best));
  } catch {
    /* private mode: the record lives for this visit */
  }
}

const HOOKS = ['onFullCharge', 'onSuperFreeKick', 'onAiSuperFreeKick', 'onSuperTackle'];

export class TrainingMode {
  /**
   * @param {object} opts
   * @param {import('./matchEngine.js').MatchEngine} opts.engine
   * @param {object} [opts.world] the scene (brick bursts)
   * @param {import('../scene/trainingTargets.js').TrainingTargets} [opts.targets]
   * @param {object} [opts.hud] ui/trainingHud.js
   * @param {object} [opts.audio] game/audio.js (the crossbar gong)
   * @param {(evt: object) => void} [opts.onFinish] the 60 s are up: { drill, points, best, record, ... }
   */
  constructor({ engine, world = null, targets = null, hud = null, audio = null, onFinish = null } = {}) {
    this.engine = engine;
    this.audio = audio;
    this.world = world;
    this.targets = targets;
    this.hud = hud;
    this.onFinish = onFinish;
    this.best = readBest();
    this.drill = 'freekick';
    this.active = false;
    this.state = 'off'; // 'ready' | 'running' | 'finished' | 'off'
    this._seed = 0x9e3779b9;
    this._hooks = null;
    this._resetSession();
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')) window.__training = this;
  }

  // the drill's own dice (spots, crosses): its own stream, the engine's Math.random draws stay its own
  _rnd() {
    this._seed = (Math.imul(this._seed, 1664525) + 1013904223) >>> 0;
    return this._seed / 4294967296;
  }

  _resetSession() {
    this.timeLeft = T.DURATION_SEC;
    this.points = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.goals = 0;
    this.goes = 0;
    this.shots = 0;
    this.targetsHit = 0;
    this.feints = 0;
    this.goldens = 0;
    // KRÓL POPRZECZKI: the stage (BAR_DIST index), crossbar hits, the lit segments, the farthest hit (m)
    this.barStage = 0;
    this.bars = 0;
    this.barLit = new Array(T.BAR_SEGMENTS).fill(false);
    this.kings = 0;
    this.maxDist = 0;
    this._barShown = -1;
    // SLALOM NA OŚRODKU: clean gates, cones knocked, mannequins beaten
    this.gates = 0;
    this.cones = 0;
    this.dummies = 0;
    this.readyT = 0;
    this.overtime = 0;
    this.rep = null;
  }

  /** Engine started by main.js (startMatch + spawnMatchTeams); begin a session of `drill`. */
  start(drill = this.drill) {
    this.drill = DRILLS.includes(drill) ? drill : 'freekick';
    this._seed = (Date.now() ^ 0x5bd1e995) >>> 0;
    this._resetSession();
    this.active = true;
    this.state = 'ready';
    const e = this.engine;
    // the match's super powers sit this out (the engine asks these hooks; given back in stop())
    if (!this._hooks) {
      this._hooks = {};
      for (const k of HOOKS) {
        this._hooks[k] = e[k] ?? null;
        e[k] = null;
      }
    }
    // PRZYWILEJ KORZYŚCI: drills read a foul as a whistle at once (the tackle drill counts them)
    e.advantageEnabled = false;
    e.keeperLearnEnabled = false; // the drills' keeper does not learn the shots (keeperLearn.js)
    // the kickoff formalities: let the engine reach open play first (as the sim scripts do)
    for (let i = 0; i < 300 && e.phase !== 'playing'; i++) e.update(1 / 60);
    this._stage();
    this.hud?.showSession(this._view());
    this.hud?.countdown(T.READY_SEC);
  }

  /** Same drill again from 0 (the results' "Jeszcze raz", the pause menu's "Zacznij od nowa"). */
  restart(drill = this.drill) {
    this.engine.startMatch({
      redSquad: this.engine.redSquadData,
      blueSquad: this.engine.blueSquadData,
      difficulty: 'normal',
      halfDurationSec: 900,
    });
    this.start(drill);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.state = 'off';
    const e = this.engine;
    if (this._hooks) {
      for (const k of HOOKS) if (e[k] == null) e[k] = this._hooks[k];
      this._hooks = null;
    }
    e.advantageEnabled = true;
    e.keeperLearnEnabled = true;
    // everybody back on the pitch for the next real match (startMatch builds the players afresh anyway)
    for (const p of e.sentOff || []) {
      p.sentOff = false;
      p.offPitch = false;
    }
    for (const p of [...(e.players || []), ...(e.sentOff || [])]) p.scripted = false;
    this.targets?.hideAll();
    this.hud?.hide();
  }

  /** The engine runs (1) or waits (0): the countdown, a go being set up and the end card hold it. */
  get simScale() {
    if (!this.active) return 1;
    if (this.state === 'ready' || this.state === 'finished') return 0;
    if (this.rep?.stage === 'setup') return 0;
    return 1;
  }

  // ----------------------------------------------------------------------------------------------
  // Staging
  // ----------------------------------------------------------------------------------------------
  _byId(id) {
    return this.engine.players.find((p) => p.id === id) || this.engine.sentOff.find((p) => p.id === id) || null;
  }

  /** Only the drill's players on the pitch; the others sit out (hidden). */
  _lineup(ids) {
    const e = this.engine;
    const want = new Set(ids);
    const all = [...e.players, ...e.sentOff];
    e.players = all.filter((p) => want.has(p.id));
    e.sentOff = all.filter((p) => !want.has(p.id));
    for (const p of e.players) {
      p.sentOff = false;
      p.offPitch = false;
      p.walkOff = null;
    }
    for (const p of e.sentOff) {
      p.sentOff = true;
      p.offPitch = true;
      p.hasBall = false;
      p.pos.x = 0;
      p.pos.z = -PITCH.HALF_WIDTH - 8;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
    }
    e.cards = [];
  }

  _place(p, x, z, yaw = null) {
    if (!p) return;
    p.pos.x = x;
    p.pos.z = z;
    p.pos.y = 0;
    p.vel.x = 0;
    p.vel.z = 0;
    p.vel.y = 0;
    p.speed = 0;
    // (as the engine's own kickoff reset, matchEngine.js)
    p.stamina = 1;
    p.sprintExhausted = false;
    p.animState = 'idle';
    p.hasBall = false;
    p.isPassTarget = false;
    p.kickTimer = 0;
    p.kickWind = null;
    p.tackleTimer = 0;
    p.tackleCooldown = 0;
    p.stunTimer = 0;
    p.slipT = 0;
    p.stealImmuneTimer = 0;
    p.feintedTimer = 0;
    p.fakedTimer = 0;
    p.diveTimer = 0;
    p.diveDir = 0;
    p.gkHoldTimer = 0;
    p.gkSaveCooldown = 0;
    p.gkReactTimer = 0;
    p.trackingShot = false;
    p.passTurn = null;
    p.oneTwo = null;
    p.skillMove = null;
    p.volleyPressAge = null;
    p.ftAct = null;
    p.ftT = 0;
    p.scripted = false;
    resetAerial(p);
    if (p.isGK) resetGoalkeeperState(p);
    if (yaw != null) p.yaw = yaw;
  }

  _resetBall(x, z, y = BALL_RADIUS) {
    const b = this.engine.ball;
    resetBallAt(b, x, z, y);
    b.ownerId = null;
    b.shotInFlight = false;
    b.shotTeam = null;
    b.lastShotTeam = null;
    b.lastShotPlayer = null;
    b.passTargetId = null;
    b.reservedFor = null;
    b.reservedTimer = 0;
    b.superShot = null;
    b.hyperShot = null;
    b.aerialShot = null;
    b.pickupCooldown = 0;
    b.pickupIgnoreId = null;
  }

  /** Set up the next go of the current drill. */
  _stage() {
    const e = this.engine;
    const dir = attackDir('red');
    const goalX = dir * HL;
    this._lineup(LINEUPS[this.drill]);
    this.world?.stadium?.repairNets?.(); // a net the last shot tore is whole again
    clearLiveSetPiece(e);
    e.phase = 'playing';
    e.phaseTimer = 0;
    e.setPiece = null;
    e.setPieceLive = null;
    e.windDown = null;
    e.hitStopTimer = 0;
    e.paused = false;
    e._resetShotCharge?.('red');
    e._resetShotCharge?.('blue');
    const face = (from, toX, toZ) => Math.atan2(toX - from.x, toZ - from.z);
    const gkRed = this._byId('red_0');
    this._place(gkRed, -goalX + dir * 1.2, 0, face({ x: -goalX, z: 0 }, 0, 0));
    const st = this._byId('red_5');
    const gk = this._byId('blue_0');
    const r = () => this._rnd();
    let spot = null;
    if (this.drill === 'freekick') {
      const dist = 16 + r() * 5;
      const z = (r() < 0.5 ? -1 : 1) * r() * 7;
      spot = { x: goalX - dir * dist, z };
      this._place(st, spot.x - dir * 1.5, spot.z, face(spot, goalX, 0));
      const wall = ['blue_1', 'blue_2', 'blue_3'];
      wall.forEach((id, i) => this._place(this._byId(id), goalX - dir * (dist - 9), z * 0.5 + (i - 1) * 0.8, face({ x: goalX, z: 0 }, spot.x, spot.z)));
      this._placeKeeper(gk, spot.x, spot.z);
      this._resetBall(spot.x, spot.z);
    } else if (this.drill === 'volley') {
      const side = r() < 0.5 ? -1 : 1;
      const sx = goalX - dir * (9 + r() * 4);
      const sz = (r() - 0.5) * 6;
      this._place(st, sx, sz, face({ x: sx, z: sz }, goalX, 0));
      const wing = this._byId('red_4');
      const wx = goalX - dir * (9 + r() * 6);
      const wz = side * (12 + r() * 4);
      this._place(wing, wx, wz, face({ x: wx, z: wz }, sx, sz));
      if (wing) wing.scripted = true; // he only crosses
      this._placeKeeper(gk, sx, sz);
      // the ball at the winger's feet (his to cross, nobody else's to pick up in the meantime)
      this._resetBall(wx + Math.sin(wing?.yaw || 0) * 0.7, wz + Math.cos(wing?.yaw || 0) * 0.7);
      e.ball.pickupIgnoreId = wing?.id || null;
      e.ball.pickupCooldown = T.SETUP_SEC + 1;
    } else if (this.drill === 'crossbar') {
      const dist = T.BAR_DIST[this.barStage];
      const bomb = this.barStage === T.BAR_DIST.length - 1;
      const z = bomb ? 0 : (r() - 0.5) * 2 * T.BAR_Z;
      spot = { x: goalX - dir * dist, z };
      this._place(st, spot.x, spot.z, face(spot, goalX, 0));
      this._resetBall(spot.x, spot.z);
      // the spot's distance over it whenever it changes (and on the first go)
      if (this._barShown !== this.barStage) {
        this._barShown = this.barStage;
        this.world?.brickFx?._pop?.(`${dist} m`, spot.x, 2.6, spot.z, 'red');
      }
    } else if (this.drill === 'slalom') {
      const first = r() < 0.5 ? -1 : 1;
      const course = slalomCourse(dir, first, (r() - 0.5) * 2 * T.SLALOM.DUMMY_Z);
      spot = course.start;
      this._course = course;
      this._place(st, spot.x, spot.z, face(spot, course.gates[0].x, course.gates[0].z));
      this._placeKeeper(gk, course.dummy.x, course.dummy.z);
      this._resetBall(spot.x, spot.z);
      this.targets?.setSlalom?.({ gates: course.gates, dummy: { ...course.dummy, yaw: face(course.dummy, spot.x, spot.z) } });
    } else {
      const sx = goalX - dir * 22;
      const sz = (r() - 0.5) * 8;
      this._place(st, sx, sz, face({ x: sx, z: sz }, goalX, 0));
      const def = this._byId('blue_2');
      const dx = goalX - dir * 14.5;
      const dz = sz * 0.45;
      this._place(def, dx, dz, face({ x: dx, z: dz }, sx, sz));
      this._placeKeeper(gk, sx, sz);
      this._resetBall(sx, sz);
    }
    if (st) {
      if (this.drill === 'feint' || this.drill === 'crossbar' || this.drill === 'slalom') {
        e._giveBallTo(st);
        e.ball.pos.x = st.pos.x + Math.sin(st.yaw) * 0.9;
        e.ball.pos.z = st.pos.z + Math.cos(st.yaw) * 0.9;
      }
      e._setControlled(st.id, 'red');
    }
    if (this.drill === 'freekick') {
      e._setupSetPiece({ type: 'free_kick', team: 'red', pos: spot, foul: { foulerId: 'blue_1', victimId: 'red_5' } });
      this._settleSetPiece();
    }
    this.spots = this.drill === 'crossbar' ? [] : targetSpots(dir);
    this.targets?.setTargets(this.spots);
    if (this.drill === 'crossbar') this.targets?.showBar?.(dir, this.barLit);
    else this.targets?.hideBar?.();
    if (this.drill !== 'slalom') {
      this.targets?.hideSlalom?.();
      this._course = null;
    }
    this.rep = {
      stage: 'setup', // 'setup' | 'live' | 'shot' | 'over'
      t: 0,
      liveT: 0,
      shotT: 0,
      shot: null, // { golden, kind }
      woodwork: false,
      feints: 0,
      looseT: 0,
      crossed: false,
      cross: null, // { y, z } where the ball crossed the goal line
      result: null,
      dir,
      spot, // KRÓL POPRZECZKI: where the go started (carrying it closer ends the go)
      // SLALOM NA OŚRODKU: the next gate, the gates with a cone down, the cones down, the mannequin's fate
      gate: 0,
      dirty: new Set(),
      down: new Set(),
      dummy: null, // null | 'beaten' | 'hit'
      prevX: st?.pos.x ?? 0,
    };
    this._prevBall = { x: e.ball.pos.x, y: e.ball.pos.y, z: e.ball.pos.z };
    this.goes += 1;
  }

  /**
   * The free kick as it stands once everybody has walked over (setPieces.js would roll the ball out, toss it
   * back and walk the wall in: ~4 s a go): the ball on its spot, the wall and the keeper on theirs, the taker
   * at the ball. The set piece's own readiness check then starts the aim on the next step.
   */
  _settleSetPiece() {
    const e = this.engine;
    const sp = e.setPiece;
    if (!sp) return;
    sp.stage = 'placed';
    sp.elapsed = Math.max(sp.elapsed || 0, sp.outRoll || 0);
    const rest = sp.restPos || sp.pos;
    if (rest) {
      e.ball.pos.x = rest.x;
      e.ball.pos.z = rest.z;
      e.ball.pos.y = BALL_RADIUS;
      e.ball.vel.x = 0;
      e.ball.vel.y = 0;
      e.ball.vel.z = 0;
    }
    for (const p of e.players) {
      const at = p.id === sp.takerId ? sp.takerSpot : sp.spots?.get?.(p.id);
      if (!at) continue;
      p.pos.x = at.x;
      p.pos.z = at.z;
      p.vel.x = 0;
      p.vel.z = 0;
      if (rest && p.id !== sp.takerId) p.yaw = Math.atan2(rest.x - p.pos.x, rest.z - p.pos.z);
    }
    if (sp.react?.clear) sp.react.clear();
  }

  _placeKeeper(gk, refX, refZ) {
    if (!gk) return;
    const set = computeKeeperSetPosition(gk, refX, refZ);
    this._place(gk, set.x, set.z, Math.atan2(refX - set.x, refZ - set.z));
  }

  /** The winger's cross onto the striker's head-to-waist height (flight as physics.js: gravity 24, drag). */
  _cross() {
    const e = this.engine;
    const st = this._byId('red_5');
    const wing = this._byId('red_4');
    if (!st || !wing) return;
    const b = e.ball;
    const dir = this.rep.dir;
    const Tf = 0.85 + this._rnd() * 0.2;
    const yEnd = 0.8 + this._rnd() * 0.8;
    const tx = st.pos.x + dir * 0.6; // a touch in front of him, towards the goal
    const tz = st.pos.z;
    const dx = tx - b.pos.x;
    const dz = tz - b.pos.z;
    const boost = 1 + 0.26 * Tf * 0.5;
    b.ownerId = null;
    wing.hasBall = false;
    b.pos.y = 0.5;
    b.vel.x = (dx / Tf) * boost;
    b.vel.z = (dz / Tf) * boost;
    b.vel.y = (yEnd - 0.5 + 0.5 * 24 * Tf * Tf) / Tf;
    b.lastTouchTeam = 'red';
    b.lastTouchPlayerId = wing.id;
    b.passTargetId = null;
    b.flightSeq = (b.flightSeq || 0) + 1;
    b.pickupCooldown = 0.3;
    b.pickupIgnoreId = wing.id;
    b.shotInFlight = false;
    wing.kickTimer = 0.25;
    wing.animState = 'kick';
    e._setControlled(st.id, 'red');
    this.rep.crossed = true;
  }

  // ----------------------------------------------------------------------------------------------
  // Per frame
  // ----------------------------------------------------------------------------------------------
  /** Before engine.update (dt = real seconds, 0 while paused). */
  preUpdate(dt) {
    if (!this.active) return;
    const rep = this.rep;
    if (this.state === 'ready') {
      this.readyT += dt;
      if (this.readyT >= T.READY_SEC) this.state = 'running';
      return;
    }
    if (this.state !== 'running' || !rep) return;
    if (rep.stage === 'setup') {
      rep.t += dt;
      if (rep.t >= T.SETUP_SEC) {
        rep.stage = 'live';
        rep.liveT = 0;
        if (this.drill === 'volley') this._cross();
      }
    }
  }

  /** After engine.update: the clock, how the go is going, the targets. */
  update(state, dt) {
    if (!this.active) return;
    this.targets?.update(dt);
    const rep = this.rep;
    if (this.state === 'running' && dt > 0) {
      const holding = rep?.stage === 'shot' || (rep?.stage === 'live' && this.drill === 'volley' && rep.crossed);
      if (this.timeLeft > 0) {
        this.timeLeft = Math.max(0, this.timeLeft - dt);
      } else {
        // time is up: a shot already in the air still counts (a moment), then the end
        this.overtime += dt;
        if (!holding || this.overtime >= T.OVERTIME_MAX_SEC || rep?.stage === 'over') this._finish();
      }
    }
    if (rep && this.state === 'running') this._track(state, dt);
    this.hud?.update(this._view());
  }

  _track(state, dt) {
    const rep = this.rep;
    const e = this.engine;
    const b = e.ball;
    // where the ball crosses the goal line (the target judge)
    const prev = this._prevBall;
    const goalX = rep.dir * HL;
    if (!rep.cross && prev && Math.sign(prev.x - goalX) !== Math.sign(b.pos.x - goalX) && Math.abs(b.pos.z) < GHW + 0.5) {
      const k = (goalX - prev.x) / (b.pos.x - prev.x || 1e-6);
      rep.cross = { y: prev.y + (b.pos.y - prev.y) * k, z: prev.z + (b.pos.z - prev.z) * k };
    }
    this._prevBall = { x: b.pos.x, y: b.pos.y, z: b.pos.z };
    if (rep.stage === 'over') {
      rep.t += dt;
      if (rep.t >= (rep.result === 'goal' || rep.result === 'bar' ? T.GOAL_NEXT_SEC : T.NEXT_SEC) && this.timeLeft > 0) this._stage();
      return;
    }
    if (rep.stage === 'setup') return;
    rep.liveT += dt;
    const gk = this._byId('blue_0');
    const st = this._byId('red_5');
    if (rep.stage === 'shot') {
      rep.shotT += dt;
      if (gk?.hasBall) return this._end('save');
      if (rep.shotT >= T.SHOT_SETTLE_SEC) return this._end(rep.woodwork ? 'woodwork' : 'miss');
      return;
    }
    // live, no shot yet
    if (state.phase === 'set_piece' && !(this.drill === 'freekick' && state.setPiece?.team === 'red' && !rep.kicked)) {
      return this._end(this.drill === 'feint' ? 'foul' : 'miss');
    }
    if (this.drill === 'freekick') {
      if (!state.setPiece) {
        rep.kicked = true;
        rep.kickT = (rep.kickT || 0) + dt;
        if (rep.kickT >= T.NO_SHOT_SEC) return this._end('miss');
      }
    } else if (this.drill === 'volley') {
      if (rep.crossed && rep.liveT >= T.CROSS_TIMEOUT_SEC + (st?.hasBall ? 2 : 0)) return this._end('miss');
    } else if (this.drill === 'slalom') {
      const owner = b.ownerId ? e.players.find((p) => p.id === b.ownerId) : null;
      if (owner && owner.team === 'blue') return this._end('lost');
      if (st) this._slalomTrack(st, b);
      if (rep.stage === 'over') return;
      rep.looseT = owner ? 0 : rep.looseT + dt;
      if (rep.looseT >= T.LOOSE_SEC) return this._end('lost');
      if (rep.liveT >= T.SLALOM.TIMEOUT_SEC) return this._end('miss');
    } else if (this.drill === 'crossbar') {
      // a strike from the spot: carried in closer, it does not count
      if (st && rep.spot && (st.pos.x - rep.spot.x) * rep.dir > T.BAR_CREEP) return this._end('creep');
      rep.looseT = b.ownerId ? 0 : rep.looseT + dt;
      if (rep.looseT >= T.LOOSE_SEC || rep.liveT >= T.BAR_SHOOT_SEC) return this._end('miss');
    } else {
      const owner = b.ownerId ? e.players.find((p) => p.id === b.ownerId) : null;
      if (owner && owner.team === 'blue') return this._end('lost');
      rep.looseT = owner ? 0 : rep.looseT + dt;
      if (rep.looseT >= T.LOOSE_SEC) return this._end('lost');
      if (rep.liveT >= T.FEINT_TIMEOUT_SEC) return this._end('miss');
    }
  }

  /** Engine events of the session (main.js passes every one while training). */
  handleEvent(evt) {
    const rep = this.rep;
    if (!this.active || !rep || this.state !== 'running' || rep.stage === 'over') return;
    switch (evt.type) {
      case 'shot':
        if (evt.team !== 'red') break;
        if (!rep.shot) this.shots += 1;
        rep.stage = 'shot';
        rep.shotT = 0;
        rep.shot = { golden: Boolean(evt.volleyPerfect), kind: evt.kind || 'shot' };
        break;
      case 'aerial':
        if (evt.team === 'red' && evt.volleyPerfect && rep.shot) rep.shot.golden = true;
        break;
      case 'skill_move':
        if (this.drill === 'feint' && evt.team === 'red' && evt.beatId && rep.stage === 'live') {
          rep.feints += 1;
          this.feints += 1;
          this.points += T.POINTS.feint;
          const p = this._byId(evt.playerId);
          this.hud?.call({ kind: 'feint', points: T.POINTS.feint });
          if (p) this.world?.brickFx?._pop?.(`+${T.POINTS.feint}`, p.pos.x, 2.4, p.pos.z, 'red');
        }
        break;
      case 'post':
      case 'crossbar':
        // KRÓL POPRZECZKI: the bar of the goal he shoots at, from his shot
        if (this.drill === 'crossbar' && rep.stage === 'shot' && (evt.bar || evt.type === 'crossbar') && Math.sign(evt.side ?? rep.dir) === rep.dir) {
          this._barHit(evt);
          break;
        }
        rep.woodwork = true;
        break;
      case 'save':
        if (evt.team === 'blue') this._end('save');
        break;
      case 'goal_kick':
      case 'corner':
      case 'throw_in':
        this._end(rep.woodwork ? 'woodwork' : 'miss');
        break;
      case 'tackle':
        if (evt.success && evt.team === 'blue' && this.drill === 'feint') this._end('lost');
        break;
      case 'interception':
        if (evt.team === 'blue') this._end('lost');
        break;
      default:
        break;
    }
  }

  /**
   * SLALOM NA OŚRODKU, per live step: cones and the mannequin run into (the man or the ball on the grass), the
   * gate lines and the mannequin's line crossed.
   */
  _slalomTrack(st, b) {
    const rep = this.rep;
    const course = this._course;
    if (!course) return;
    const S = T.SLALOM;
    const low = b.pos.y < 0.7;
    const sp = Math.hypot(st.vel.x, st.vel.z) || 1;
    course.gates.forEach((g, i) => {
      for (let k = 0; k < 2; k++) {
        const key = i * 2 + k;
        if (rep.down.has(key)) continue;
        const cz = g.z + (k ? 1 : -1) * g.halfW;
        const byMan = Math.hypot(st.pos.x - g.x, st.pos.z - cz) < S.CONE_HIT;
        const byBall = low && Math.hypot(b.pos.x - g.x, b.pos.z - cz) < S.BALL_CONE_HIT;
        if (!byMan && !byBall) continue;
        rep.down.add(key);
        rep.dirty.add(i);
        this.cones += 1;
        this.targets?.knockCone?.(i, k);
        const vx = byMan ? st.vel.x / sp : b.vel.x;
        const vz = byMan ? st.vel.z / sp : b.vel.z;
        this.world?.brickFx?.coneBurst?.({ x: g.x, z: cz }, { dirX: vx, dirZ: vz });
        this.audio?.playConeKnock?.(false);
        this._slalomBreak('cone');
      }
    });
    const d = course.dummy;
    if (!rep.dummy) {
      const byMan = Math.hypot(st.pos.x - d.x, st.pos.z - d.z) < S.DUMMY_HIT;
      const byBall = b.pos.y < 1.8 && Math.hypot(b.pos.x - d.x, b.pos.z - d.z) < S.BALL_DUMMY_HIT;
      if (byMan || byBall) {
        rep.dummy = 'hit';
        const hx = byMan ? st.pos.x : b.pos.x;
        const hz = byMan ? st.pos.z : b.pos.z;
        // it tips away from where it was hit (its local x is the world's side across the run)
        this.targets?.knockDummy?.(hz <= d.z ? 1 : -1);
        this.world?.brickFx?.coneBurst?.({ x: d.x, z: d.z }, { dirX: d.x - hx, dirZ: d.z - hz, dummy: true });
        this.audio?.playConeKnock?.(true);
        this._slalomBreak('dummy_hit');
      } else if ((rep.prevX - d.x) * rep.dir < 0 && (st.pos.x - d.x) * rep.dir >= 0) {
        const near = b.ownerId === st.id || Math.hypot(b.pos.x - st.pos.x, b.pos.z - st.pos.z) < S.BALL_NEAR;
        if (near) {
          rep.dummy = 'beaten';
          this.dummies += 1;
          this._slalomScore(true, d, course.gates.length);
        }
      }
    }
    const gi = rep.gate;
    const gate = course.gates[gi];
    if (gate) {
      const ballNear = b.ownerId === st.id || Math.hypot(b.pos.x - st.pos.x, b.pos.z - st.pos.z) < S.BALL_NEAR;
      const how = gateCrossing(gate, rep.dir, rep.prevX, st.pos.x, st.pos.z, { ballNear, knocked: rep.dirty.has(gi) });
      if (how) {
        rep.gate += 1;
        this.targets?.passGate?.(gi, how === 'clean');
        if (how === 'clean') {
          this.gates += 1;
          this._slalomScore(false, gate, gi);
        } else if (how === 'round') this._slalomBreak('gate_miss');
      }
    }
    rep.prevX = st.pos.x;
  }

  _slalomScore(dummy, at, step) {
    const { points, mult } = slalomPoints({ dummy, streak: this.streak });
    this.points += points;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.audio?.playGateChime?.(step);
    this.world?.brickFx?._pop?.(`+${points}`, at.x, 1.6, at.z, 'red');
    this.hud?.call({ kind: dummy ? 'dummy' : 'gate', points, mult, streak: this.streak });
  }

  /** A cone / the mannequin run into, a gate gone round: the streak is over (the run goes on). */
  _slalomBreak(kind) {
    if (this.streak >= 2) this.hud?.call({ kind: 'streak_end', streak: this.streak });
    this.streak = 0;
    this.hud?.call({ kind });
  }

  /** The engine's goal (main.js handleGoal while training). */
  onGoal(goal) {
    const rep = this.rep;
    if (!this.active || !rep || rep.stage === 'over' || this.state !== 'running') return;
    if (goal?.team !== 'red' || goal?.isOwnGoal) {
      this._end('miss');
      return;
    }
    if (this.drill === 'crossbar') {
      this._end(rep.woodwork ? 'woodwork' : 'net'); // in the net, not off the bar: no points
      return;
    }
    const cross = rep.cross || { y: goal?.pos?.y ?? 1, z: goal?.pos?.z ?? 0 };
    const target = targetHit(this.spots, cross.y, cross.z);
    const golden = Boolean(rep.shot?.golden);
    const { points, mult } = goalPoints({ target, golden, streak: this.streak });
    this.points += points;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.goals += 1;
    if (target) this.targetsHit += 1;
    if (golden) this.goldens += 1;
    if (target) {
      this.targets?.hit(target.id);
      this.world?.brickFx?.targetBurst?.(target, { dirX: -rep.dir, text: `+${points}`, team: 'red', gold: target.kind === 'corner' || golden });
    } else {
      const at = { x: rep.dir * (HL + 0.2), y: cross.y, z: cross.z };
      this.world?.brickFx?._pop?.(`+${points}`, at.x, at.y + 1, at.z, 'red');
    }
    this.hud?.call({ kind: target ? target.kind : 'goal', points, mult, golden, streak: this.streak });
    this._end('goal');
  }

  /** KRÓL POPRZECZKI: a crossbar hit — points by the distance, the gong, the bricks, the lit segment, 3 m back. */
  _barHit(evt) {
    const rep = this.rep;
    const stage = this.barStage;
    const last = T.BAR_DIST.length - 1;
    const { points, mult } = barPoints({ stage, streak: this.streak });
    this.points += points;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.bars += 1;
    this.maxDist = Math.max(this.maxDist, T.BAR_DIST[stage]);
    const at = evt.pos || { x: rep.dir * HL, y: GH, z: 0 };
    const seg = barSegment(at.z ?? 0);
    this.barLit[seg] = true;
    const king = this.barLit.every(Boolean);
    this.targets?.lightBar?.(seg);
    this.audio?.playGong?.(stage / last);
    this.world?.brickFx?.targetBurst?.({ x: rep.dir * HL, y: GH, z: at.z ?? 0 }, { dirX: -rep.dir, text: `+${points}`, team: 'red', palette: 'wood' });
    this.barStage = Math.min(last, stage + 1);
    if (king) {
      // the whole bar lit: the bonus, and the bar goes dark for the next round
      this.points += T.BAR_ALL_BONUS;
      this.kings += 1;
      this.barLit.fill(false);
      this.targets?.flashBar?.();
    }
    const next = T.BAR_DIST[this.barStage];
    const bomb = this.barStage === last && stage < last;
    this.hud?.call({ kind: king ? 'king' : 'bar', points: points + (king ? T.BAR_ALL_BONUS : 0), mult, streak: this.streak, next, bomb });
    this._end('bar');
  }

  _end(result) {
    const rep = this.rep;
    if (!rep || rep.stage === 'over') return;
    rep.stage = 'over';
    rep.t = 0;
    rep.result = result;
    const good = result === 'goal' || result === 'bar';
    if (!good && result !== 'foul') {
      if (this.streak >= 2) this.hud?.call({ kind: 'streak_end', streak: this.streak });
      this.streak = 0;
    }
    if (!good) this.hud?.call({ kind: result });
  }

  _finish() {
    if (this.state === 'finished') return;
    this.state = 'finished';
    const prevBest = this.best[this.drill] || 0;
    const record = this.points > prevBest;
    if (record) {
      this.best[this.drill] = this.points;
      writeBest(this.best);
    }
    this.engine.input?.setInMatch?.(false); // the pad's buttons work the end card (main.js handleUiNav)
    const result = { ...this._view(), record, prevBest };
    this.hud?.showResults(result);
    this.onFinish?.(result);
  }

  _view() {
    return {
      drill: this.drill,
      state: this.state,
      timeLeft: this.timeLeft,
      points: this.points,
      streak: this.streak,
      mult: 1 + T.STREAK_STEP * Math.min(this.streak, T.STREAK_MAX),
      bestStreak: this.bestStreak,
      goals: this.goals,
      goes: this.goes,
      shots: this.shots,
      targetsHit: this.targetsHit,
      feints: this.feints,
      goldens: this.goldens,
      bars: this.bars,
      kings: this.kings,
      barStage: this.barStage,
      distance: T.BAR_DIST[this.barStage],
      maxDist: this.maxDist,
      gates: this.gates,
      cones: this.cones,
      dummies: this.dummies,
      best: this.best[this.drill] || 0,
      readyLeft: Math.max(0, T.READY_SEC - this.readyT),
    };
  }

  dispose() {
    this.stop();
    if (typeof window !== 'undefined' && window.__training === this) delete window.__training;
  }
}
