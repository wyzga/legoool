// SUPER RZUT WOLNY — the super shot from a direct free kick (offline: ours and the rival's).
//
// Trigger (ours): red has a direct free kick (setPieces.js 'free_kick', the wall up) and all three SUPER stars.
// The zone pill says so ("Super rzut wolny gotowy · Przytrzymaj D do pełna"); holding shoot until the free
// kick's power bar is full (the press the super shot already uses) calls engine.onSuperFreeKick (setPieces.js
// updateShotSetPiece) instead of the over-hit. The stars are spent.
// The rival (rivalSuperShot.js, the blue AI): on its direct free kick, when its super shot is on (its stars,
// its per-match count and cooldown), engine.onAiSuperFreeKick asks it at the moment the AI would take the kick;
// it goes for it SUPER_FK_AI.P_TAKE of the time (fkEngageRival). Our keeper's SUPER OBRONA ring is the only
// defence (SUPER_FK_SAVE odds, superFreeKickCore.js). Online: server/superDirector.js runs the same sequence
// for both players (net/onlineCinematics.js stages it on both screens); the shared bits are in
// superFreeKickCore.js.
//
// The sequence rides on SuperShot (superShot.js, variant 'fk'), so the time scale, the camera hand-back, the
// celebration hold, cancel and the reset come from there:
//   aim   — the super shot's slow-motion reticle (from where the free kick was aimed), confirmed with shoot
//           (the rival's: its short intro, it picks a corner); no sway, no shot looks: the outcome is rolled
//           here (P_GOAL goal, else a save or the post; the rival's against our armed keeper: his ring);
//   fkrun — a cut to a long run-up (RUN_DIST behind the ball), the world in slow motion and the taker in real
//           time, accelerating flat out, the camera tracking him side-on (kinematic, like the variants);
//   strike / freeze — the classic super shot's strike off the grass (the ball from the free-kick spot), with a
//           bigger bang (fkStrikeFx: rings, flash, shake);
//   flight — the ball smashes through the wall: a hit-stop, the camera holds on the wall while every wall
//           player is knocked aside (poseWall) and his head pops off, tumbles and breaks into bricks
//           (scene/superFreeKickFx.js); then the usual reverse shot from the goal: the keeper's arms break, he
//           is knocked into the net (his head pops off GK_HEAD_P of the time);
//   hold  — the net always tears and the ball flies on through it behind the goal (stepNetBall), then the
//           usual celebration. A save / the post: superShot.js's no-goal flow (the wall still goes).
// Everything is put back: the wall players stand up when the camera hands back (_release); their heads (and
// the keeper's arms / head) come back at the kickoff (_finish), or at once when a miss hands play back. With
// "Powtórki" on, the goal replay (replay.js) ends the outro earlier: superShot.endForReplay() runs _finish
// under the replay's brick wipe, the replay re-creates the wall knocks / heads / keeper arms / net with the
// same FX and clears them itself. The ball flying on behind the goal (stepNetBall) only runs while the engine
// is still in its 'goal' phase: on the kickoff frame superShot.update steps this before the outro's _finish,
// and the stale net ball used to drag the reset ball back behind the goal, so after the rival's goal the
// kickoff camera framed our keeper (server/superDirector.js _fkNetStep has the same guard).
//
// Goal replay hooks (replay.js): fkReplayFrame(ss, out) packs the sequence state each recorded frame (stage,
// u, stride, wall smashed / clock, live time scale, sequence id, keeper contact / knock clock, flight time);
// fkReplayClip(ss) the constants (taker, keeper, wall ids + each knock, run-up line, shot direction); the
// wall pose is poseWallAt() and the knock height knockHeight() (closed form, so the replay can scrub it).
// prefers-reduced-motion: smaller shake / flash, calmer heads, fewer bricks.
import * as THREE from 'three';
import { PITCH, BALL_RADIUS } from './constants.js';
import { GRAVITY } from './physics.js';
import { yawFromDir } from './ai.js';
import { woodworkTarget } from './superQte.js';
import {
  SUPER_FK_TUNING,
  rollFkOutcome,
  fkClampAim,
  isSuperFkSetPiece,
  fkEndSetPiece,
  fkRunPlan,
  fkRunAt,
  fkStrideStep,
  fkRunLimbs,
  fkPastWall,
} from './superFreeKickCore.js';
import { WallSmashFx } from '../scene/superFreeKickFx.js';
import { t } from '../i18n.js';

export { SUPER_FK_TUNING };
const F = SUPER_FK_TUNING;
const HL = PITCH.HALF_LENGTH;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const rand = (r) => r[0] + Math.random() * (r[1] - r[0]);
const smooth = (a, b, x) => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const easeInOut = (x) => {
  const u = clamp(x, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color('#ffffff');
const GOLD = new THREE.Color('#ffd76a');
const ORANGE = new THREE.Color('#ff8a1f');

const reducedMotion = () => {
  try {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
};

let fkSeq = 0;

/** The run-up's clock (real s into it; Kuba's slows down towards the ball: SuperShot.fkRunTime, game/kubaRun.js). */
const fkRunT = (ss) => (typeof ss.fkRunTime === 'function' ? ss.fkRunTime() : ss.t);

/** A banner over the film (the rival's instance borrows ours: rivalSuperShot.js bannerHud). */
function fkBanner(ss, text, tone) {
  (ss.bannerHud || ss.qteHud)?.banner?.(text, tone);
}

// ===========================================================================
// Offer / engage
// ===========================================================================

/** The pill's "Super rzut wolny gotowy": red's direct free kick, its human taker on the ball, three stars. */
export function fkReady(ss) {
  const e = ss.engine;
  if (ss.team !== 'red' || ss.phase !== 'idle' || ss.stars < F.STARS || !e.onSuperFreeKick) return false;
  const sp = e.setPiece;
  if (!isSuperFkSetPiece(e, sp, 'red')) return false;
  if (!sp.takerSet || sp.runup || sp.rt) return false;
  return Boolean(e.isControlledId ? e.isControlledId(sp.takerId) : e.controlledId === sp.takerId);
}

/** Both sides: the set piece ends for it (superFreeKickCore.js), the wall and the keeper frozen, ss._fk set up. */
function fkSetup(ss, sp, gk) {
  const r = fkEndSetPiece(ss.engine, sp, { scriptKeeper: true, keeper: gk });
  if (!r) return null;
  ss._fk = {
    seq: ++fkSeq, // (the goal replay matches its recording to this sequence)
    spot: r.spot,
    wallIds: r.wallIds,
    wallSet: new Set(r.wallIds),
    wallC: r.wallC,
    run: null,
    stride: 0,
    shotDir: null,
    wallAlong: 0,
    smashRT: null,
    camPos: null,
    camLook: null,
    knocks: [],
    net: null,
    headSet: false,
    reduced: reducedMotion(),
  };
  ss._fkHeads ||= new WallSmashFx(ss.fx, { onBreak: (s) => ss.matchAudio?.playBrickCrunch?.(s) });
  return r;
}

/**
 * engine.onSuperFreeKick (setPieces.js): the human held the free kick's power bar full with the stars lit.
 * Ends the set piece (the ball stays on the spot, ours to strike), freezes the wall and the keeper and
 * starts the super shot's aim. Returns true when it took over.
 */
export function fkEngage(ss, taker, sp) {
  const e = ss.engine;
  if (ss.team !== 'red' || ss.phase !== 'idle' || ss.stars < F.STARS) return false;
  if (!isSuperFkSetPiece(e, sp, 'red')) return false;
  if (!taker || taker.team !== 'red' || taker.isGK) return false;
  const gk = e.players.find((p) => p.isGK && p.team === ss.opp);
  if (!gk) return false;
  const r = fkSetup(ss, sp, gk);
  if (!r) return false;
  const kick = r.kick;

  ss._engage(taker, gk);
  // the super shot's aim, set up for this one: no shot looks, no sway (the outcome is the free kick's own)
  ss._choice = null;
  ss.hud.setChoices(null);
  ss._sway = null;
  ss.aim = {
    y: clamp(Number.isFinite(kick.y) ? kick.y : 1.5, 0.9, 2.1),
    z: clamp(Number.isFinite(kick.z) ? kick.z : 0, -2.8, 2.8),
  };
  ss._shown.y = ss.aim.y;
  ss._shown.z = ss.aim.z;
  ss.hud.theme?.({ word: t('Super rzut wolny!') });
  ss.hud.title(true, t('Przez mur, bramkarza i siatkę!'));
  ss.world.triggerCrowdExcitement?.(0.7);
  return true;
}

/**
 * Kuba (game/kubaRun.js): red's direct free kick, set up by the cinematic itself, is the super free kick at once
 * (no stars, no aim: the caller fires it). The set piece ends, the wall and the keeper are frozen. True if it did.
 */
export function fkEngageScripted(ss, sp) {
  const e = ss.engine;
  if (ss.team !== 'red' || !isSuperFkSetPiece(e, sp, 'red')) return false;
  const gk = e.players.find((p) => p.isGK && p.team === ss.opp);
  if (!gk || gk !== ss.gk) return false;
  return Boolean(fkSetup(ss, sp, gk));
}

/**
 * The rival's (rivalSuperShot.js, team 'blue'): its AI taker on its direct free kick. The rival's own intro
 * (_engageRival: its stars spent, one of its super shots used, the blue title over our screen, our keeper's
 * SUPER OBRONA armed when he has his stars), retitled for the free kick. Returns true when it took over.
 */
export function fkEngageRival(ss, taker, sp) {
  const e = ss.engine;
  if (ss.team === 'red' || ss.phase !== 'idle') return false;
  if (!isSuperFkSetPiece(e, sp, ss.team)) return false;
  if (!taker || taker.team !== ss.team || taker.isGK) return false;
  const gk = e.players.find((p) => p.isGK && p.team === ss.opp);
  if (!gk) return false;
  if (!fkSetup(ss, sp, gk)) return false;
  ss._engageRival(taker, gk);
  ss.aim = fkClampAim(ss.aim);
  ss.hud.theme?.({ word: t('Super rzut wolny!'), team: 'blue', sub: ss._name?.(taker) || '' });
  ss.hud.title(true);
  ss.world.triggerCrowdExcitement?.(0.7);
  return true;
}

// ===========================================================================
// Fire -> run-up -> strike
// ===========================================================================

/** SuperShot._fire for the free kick (the keeper is already set): roll the outcome, cut to the run-up. */
export function fkFire(ss) {
  const fk = ss._fk;
  const s = ss.shooter;
  const e = ss.engine;
  let out;
  if (ss.team !== 'red') {
    // the rival's: our keeper's SUPER OBRONA ring decides when he had his stars (rivalSuperShot.js _resolveQte at
    // SUPER_FK_SAVE), else the free kick's own odds; a save is the rival's dramatic parry (ss.outcome), the post
    // the super shot's no-goal flow (_atomOut)
    const forced = ss._forceOutcome === 'save' || ss._forceOutcome === 'goal' ? ss._forceOutcome : null;
    out = forced || (ss.armed ? null : rollFkOutcome());
    ss.outcome = out === 'post' ? 'goal' : out;
    ss._atomOut = out === 'post' ? 'post' : null;
  } else {
    // ours: a foul + the super power (debug: ss._forcedRisk)
    const forced = ['goal', 'save', 'post'].includes(ss._forcedRisk) ? ss._forcedRisk : null;
    out = forced || rollFkOutcome();
    ss._atomOut = out;
  }
  ss._risk = out;
  ss._riskOdds = { goal: F.P_GOAL };
  const aimed = fkClampAim(ss.target);
  ss.target = out === 'post' ? woodworkTarget('post', aimed) : aimed;
  if (ss._forcedHead == null && out !== 'save' && out !== 'post') {
    ss._forcedHead = Math.random() < F.GK_HEAD_P;
    fk.headSet = true;
  }
  ss.variant = 'fk';
  ss.legend = false;
  ss._choice = null;

  // the run: from RUN_DIST behind the ball (a cut hides the step back) to the plant beside it
  const run = fkRunPlan(fk.spot, ss.GX, ss.target.z, fk.wallC);
  fk.run = run;
  fk.shotDir = run.shotDir;
  fk.wallAlong = run.wallAlong;
  fk.stride = 0;
  s.pos.x = run.start.x;
  s.pos.z = run.start.z;
  s.vel.x = 0;
  s.vel.z = 0;
  s.speed = 0;
  s.hasBall = false;
  s.airY = 0;
  s.yaw = yawFromDir(run.dir.x, run.dir.z, s.yaw);
  if (ss.shooterVisual) ss.shooterVisual.curYaw = s.yaw;
  ss.camSide = ss._cameraSide(s);
  hideRunOccluders(ss);
  ss.phase = 'fkrun';
  ss.t = 0;
  holdBall(ss);

  ss.world.postfx?.pulse('cut', 0.5);
  ss.sfx.setHeartbeat(false);
  ss.sfx.setMuffle(0.55, 0.2);
  ss.sfx.chargeUp((typeof ss.fkRunLen === 'function' ? ss.fkRunLen() || F.RUN_SEC : F.RUN_SEC) + 0.09); // (Kuba's run-up is slower)
  const grade = ss.team === 'red' ? { saturation: 0.6, tint: [1.12, 0.92, 0.94] } : { saturation: 0.6, tint: [0.92, 0.98, 1.14] };
  ss.world.postfx?.setGrade(grade, { rate: 4 });
  e.rumble?.({ duration: 900, strong: 0.2, weak: 0.5 });
  e.input.consumeActions();
}

/** The ball sits on the free-kick spot until the strike. */
function holdBall(ss) {
  const b = ss.engine.ball;
  const sp = ss._fk.spot;
  b.ownerId = null;
  b.pos.x = sp.x;
  b.pos.y = BALL_RADIUS;
  b.pos.z = sp.z;
  b.vel.x = 0;
  b.vel.y = 0;
  b.vel.z = 0;
}

/** SuperShot._holdBall / _ballFrom for the free kick: the ball on its spot. */
export function fkBallSpot(ss, out = null) {
  const sp = ss._fk.spot;
  if (!out) {
    holdBall(ss);
    const s = ss.shooter;
    if (s) {
      s.vel.x = 0;
      s.vel.z = 0;
      s.speed = 0;
      s.stealImmuneTimer = 9;
    }
    return null;
  }
  out.x = sp.x;
  out.y = BALL_RADIUS;
  out.z = sp.z;
  return out;
}

/** preUpdate of the run-up (real time). Returns the world time scale; hands over to 'strike' at the ball. */
export function fkStep(ss) {
  const fk = ss._fk;
  const run = fk.run;
  const s = ss.shooter;
  const d = (ss._realDt || 1 / 60) * (typeof ss.fkRunRate === 'function' ? ss.fkRunRate() : 1); // (his strides slow down with it)
  holdBall(ss);
  const u = clamp(fkRunT(ss) / F.RUN_SEC, 0, 1);
  fkRunAt(run, u, s.pos); // accelerating flat out
  s.vel.x = 0;
  s.vel.z = 0;
  s.speed = 0;
  s.stealImmuneTimer = 9;
  s.yaw = yawFromDir(run.dir.x, run.dir.z, s.yaw);
  const prev = fk.stride;
  fk.stride += fkStrideStep(u, d); // the cadence rises with his pace
  if (Math.floor(prev / Math.PI) !== Math.floor(fk.stride / Math.PI) && u < 0.9) {
    ss.matchAudio?.playKick?.(0.05 + 0.08 * u); // a stud on the turf
  }
  ss.fx.setGather(smooth(0.55, 1, u), ss._ballPos());
  ss.hud.speedLines(0.75 * smooth(0.25, 1, u));
  if (u >= 1) {
    ss.phase = 'strike';
    ss.t = 0;
    s.yaw = yawFromDir(ss.GX - s.pos.x, ss.target.z - s.pos.z, s.yaw);
    ss.camSide = ss._cameraSide(s);
    ss._showOccluders();
    ss._hideOccluders(s);
  }
  return F.RUN_TIME_SCALE;
}

/** The run's limbs: a sprint cycle, the kicking leg drawn back over the last COCK_SEC. */
export function fkPose(ss) {
  return fkRunLimbs(clamp(fkRunT(ss) / F.RUN_SEC, 0, 1), ss._fk.stride);
}

/** Hide anyone (but the wall and the keeper) standing on the run or between it and the tracking camera. */
function hideRunOccluders(ss) {
  ss._showOccluders();
  const map = ss.world.playerById;
  const fk = ss._fk;
  if (!map) return;
  const run = fk.run;
  const L = ss.camSide || { x: 0, z: -1 };
  ss._hidden = [];
  for (const p of ss.engine.players) {
    if (p === ss.shooter || p === ss.gk || fk.wallSet.has(p.id)) continue;
    const rx = p.pos.x - run.start.x;
    const rz = p.pos.z - run.start.z;
    const along = rx * run.dir.x + rz * run.dir.z;
    if (along < -4.5 || along > run.len + 1.5) continue;
    const side = rx * L.x + rz * L.z; // toward the camera rail (+) or away (-)
    const off = Math.abs(rx * -run.dir.z + rz * run.dir.x);
    if (off > 1.8 && !(side > 0 && side < 6.5)) continue;
    const v = map.get(p.id);
    if (v?.root?.visible) {
      v.root.visible = false;
      ss._hidden.push(v);
    }
  }
}

/** The strike, full force: on top of _launch's impact (rings, flash, shake, rumble). */
export function fkStrikeFx(ss) {
  const red = ss._fk?.reduced;
  const b = ss.engine.ball;
  const dir = ss._v2.set(b.vel.x, b.vel.y, b.vel.z).normalize();
  const k = red ? 0.4 : 1;
  ss.fx.ring(ss._ballPos(), dir, { from: 0.4, to: 8, dur: 0.8, color: GOLD, delay: 0.04 });
  ss.fx.ring(ss._v.set(ss.shooter.pos.x, 0.06, ss.shooter.pos.z), UP, { from: 0.8, to: 7, dur: 0.7, color: ORANGE, delay: 0.08 });
  ss.fx.ring(ss._ballPos(), dir, { from: 0.3, to: 6.5, dur: 0.7, color: WHITE, delay: 0.16 });
  ss.fx.setIgnite(1.4);
  ss.fx.shake(1.0 * k);
  ss.hud.flash(red ? 0.5 : 1);
  ss.hud.speedLines(1);
  ss.world.postfx?.pulse('flash', 2.0 * k);
  ss.sfx.whoosh(1.6, { from: 140, to: 900, vol: 0.38, delay: 0.04 });
  ss.engine.rumble?.({ duration: 800, strong: 1, weak: 1 });
}

// ===========================================================================
// Flight: the wall
// ===========================================================================

/** Every real frame of the sequence (SuperShot.update, before its own phase logic). */
export function fkUpdate(ss, d, simDt) {
  const fk = ss._fk;
  if (!fk) return;
  const b = ss.engine.ball;
  if (ss.phase === 'flight' && fk.smashRT == null && fk.knocks.length === 0 && fk.wallIds.length && fk.run) {
    if (fkPastWall(fk.run, fk.spot, b.pos.x, b.pos.z)) smashWall(ss);
  }
  if (fk.smashRT != null) fk.smashRT += d;
  const wd = fk.smashRT != null && fk.smashRT < F.WALL_HITSTOP ? 0 : d * F.WALL_FX_RATE;
  stepKnocks(ss, wd);
  ss._fkHeads?.update(wd);
  if (fk.net && (ss.phase === 'hold' || ss.phase === 'outro')) {
    // only while the goal is on: the kickoff has put the ball on the spot (left behind the goal, the camera framed
    // it there, by the keeper, until the kickoff pass). server/superDirector.js _fkNetStep does the same.
    if (ss.engine.phase === 'goal') stepNetBall(ss, simDt);
    else fk.net = null;
  }
}

function smashWall(ss) {
  const fk = ss._fk;
  const e = ss.engine;
  const map = ss.world.playerById;
  const dir = fk.shotDir;
  const red = fk.reduced;
  fk.smashRT = 0;
  // the camera holds where the chase camera is now, on the wall
  fk.camPos = ss.fx.basePos.clone();
  fk.camLook = ss.fx.baseLook.clone();
  const at = ss._ballPos();
  const style0 = wallStyleStart();
  for (const id of fk.wallIds) {
    const p = e.players.find((q) => q.id === id);
    if (!p) continue;
    p.scripted = true;
    const style = wallStyle(style0, fk.knocks.length);
    fk.knocks.push(knockWallPlayer(p, map?.get(p.id) || null, dir, at, { fx: ss.fx, heads: ss._fkHeads, reduced: red, style }));
  }
  wallImpactFx({ fx: ss.fx, hud: ss.hud, world: ss.world, sfx: ss.sfx, audio: ss.matchAudio, at, dir, reduced: red });
  e.rumble?.({ duration: 420, strong: 1, weak: 0.8 });
  fkBanner(ss, t('Mur rozbity!'), 'gold');
}

const _kv = new THREE.Vector3();
const _kv2 = new THREE.Vector3();

/**
 * How a wall player goes down (k.style), so two or three of them never fall the same way: 0 spun round and
 * onto his side, 1 a back somersault spread like a starfish, landing on his back, 2 a cartwheel to the side,
 * arms over his head. Each wall gets them in turn from a random first one (wallStyleStart / wallStyle).
 */
export const WALL_STYLES = 3;
export function wallStyleStart() {
  return Math.floor(Math.random() * WALL_STYLES);
}
export function wallStyle(start, i) {
  return (start + i) % WALL_STYLES;
}

/**
 * One wall player hit by the super free kick (offline and online, net/onlineCinematics.js): knocked aside off
 * the ball's path (p.pos moves on the knock's clock: offline the real player, online a copy of his place), his
 * visual posed spinning down on his side (poseWall), plastic chips off his shirt, his head popped (heads:
 * scene/superFreeKickFx.js WallSmashFx). dir: the shot's unit ground direction, ball: where it is now.
 */
export function knockWallPlayer(p, v, dir, ball, { fx = null, heads = null, reduced = false, style = 0 } = {}) {
  const perp = { x: -dir.z, z: dir.x };
  const off = (p.pos.x - ball.x) * perp.x + (p.pos.z - ball.z) * perp.z;
  const side = Math.abs(off) > 0.2 ? Math.sign(off) : Math.random() < 0.5 ? -1 : 1;
  const sideV = rand(F.KNOCK_SIDE);
  const fwdV = rand(F.KNOCK_FWD);
  const k = {
    p,
    v,
    fn: null,
    t: 0,
    y: 0,
    vx: perp.x * side * sideV + dir.x * fwdV,
    vz: perp.z * side * sideV + dir.z * fwdV,
    vy: rand(F.KNOCK_VY),
    yaw0: v?.curYaw ?? p.yaw ?? 0,
    spin: side * rand(F.KNOCK_SPIN),
    roll: side * 1.5,
    side,
    style,
  };
  k.vy0 = k.vy; // (the goal replay: knockHeight)
  if (p.vel) {
    p.vel.x = 0;
    p.vel.z = 0;
  }
  p.speed = 0;
  if (v) {
    v.root.visible = true;
    k.fn = (vv) => poseWall(k, vv);
    v.poseOverride = k.fn;
    const kit = v.kitColor || WHITE;
    // plastic chips off the shirt where the ball went through
    if (fx?.debris) {
      const chest = _kv.set(p.pos.x, 1.25, p.pos.z);
      for (let i = 0; i < (reduced ? 2 : 5); i++) {
        const pv = _kv2.set(dir.x * (3 + Math.random() * 3) + (Math.random() - 0.5) * 3, 2.5 + Math.random() * 3, dir.z * (3 + Math.random() * 3) + (Math.random() - 0.5) * 3);
        fx.debris.spawn(chest, pv, 0.12 + Math.random() * 0.08, kit, { life: 30, spin: 20 });
      }
    }
    heads?.popHead(v, dir, side, { reduced });
  }
  return k;
}

/** The impact on the wall: rings, shake, flash, the crunch, the crowd (offline and online). */
export function wallImpactFx({ fx, hud = null, world = null, sfx = null, audio = null, at, dir, reduced = false }) {
  const n = _kv.set(dir.x, 0, dir.z);
  fx.ring(at, n, { from: 0.3, to: 6.5, dur: 0.55, color: WHITE });
  fx.ring(at, n, { from: 0.2, to: 4.2, dur: 0.5, color: GOLD, delay: 0.05 });
  fx.shake(reduced ? 0.25 : 0.85);
  hud?.flash?.(reduced ? 0.3 : 0.8);
  world?.postfx?.pulse('hit', reduced ? 0.6 : 1.6);
  sfx?.crunch?.();
  audio?.playBrickCrunch?.(1);
  world?.triggerCrowdExcitement?.(1.0);
}

/** The wall players' flight (their own slow-motion clock): up, aside, down on their side. */
function stepKnocks(ss, dt) {
  stepWallKnocks(ss._fk.knocks, dt);
}

/** (offline and online) Step every knocked wall player by dt of the wall's clock. */
export function stepWallKnocks(knocks, dt) {
  if (!knocks.length || dt <= 0) return;
  for (const k of knocks) {
    const p = k.p;
    k.t += dt;
    if (k.y > 0 || k.vy > 0) {
      k.vy += F.KNOCK_GRAV * dt;
      k.y = Math.max(0, k.y + k.vy * dt);
      if (k.y === 0) {
        k.vy = 0;
        k.vx *= 0.3;
        k.vz *= 0.3;
      }
    } else {
      const f = Math.exp(-5 * dt);
      k.vx *= f;
      k.vz *= f;
    }
    p.pos.x = clamp(p.pos.x + k.vx * dt, -HL - 2, HL + 2);
    p.pos.z = clamp(p.pos.z + k.vz * dt, -PITCH.HALF_WIDTH - 1, PITCH.HALF_WIDTH + 1);
    if (p.vel) {
      p.vel.x = 0;
      p.vel.z = 0;
    }
    p.speed = 0;
    p.animState = 'idle';
  }
}

/** (offline and online) A knocked wall player's visual back on his feet. */
export function standUpWallKnock(k) {
  const v = k.v;
  if (!v) return;
  if (v.poseOverride === k.fn) v.poseOverride = null;
  v.bodyPivot.rotation.set(0, 0, 0);
  v.bodyPivot.position.set(0, 0, 0);
  v.root.position.y = 0;
  v.curBodyRoll = 0;
}

/** A knocked wall player's poseOverride: down the way of his k.style (WALL_STYLES). */
function poseWall(k, v) {
  poseWallAt(k, v, k.t, k.p.pos.x, k.y, k.p.pos.z);
}

/**
 * A knocked wall player at t s of the wall's clock, standing at (x, y, z). k: { yaw0, spin, roll, vy0, side, style }
 * (the knock, or the goal replay's copy of it: fkReplayClip).
 */
export function poseWallAt(k, v, t, x, y, z) {
  v.root.position.set(x, y, z);
  v.bodyPivot.position.x = 0;
  v.bodyPivot.position.z = 0;
  if (k.style === 1) poseWallFlip(k, v, t);
  else if (k.style === 2) poseWallWheel(k, v, t);
  else poseWallSpin(k, v, t);
  if (v.teamRingMesh) v.teamRingMesh.visible = false;
  if (v.controlRingGroup) v.controlRingGroup.visible = false;
  if (v.nametagSprite) v.nametagSprite.visible = false;
}

const WALL_HIP = 1.0; // the somersault / cartwheel turn round his middle, not his feet
const TAU = Math.PI * 2;

/** When a knocked wall player lands (s of the wall's clock): knockHeight's flight. */
function wallLandAt(k) {
  return Math.max(0.3, (-2 * (k.vy0 ?? F.KNOCK_VY[0])) / F.KNOCK_GRAV);
}

/** Style 0: spun round, arms and legs flailing, landing on his side. */
function poseWallSpin(k, v, t) {
  const spun = (k.spin * (1 - Math.exp(-t * 2.4))) / 2.4;
  v.yawGroup.rotation.y = k.yaw0 + spun;
  v.curYaw = v.yawGroup.rotation.y;
  const lie = smooth(0.05, 0.8, t);
  v.bodyPivot.rotation.z = k.roll * lie;
  v.bodyPivot.rotation.x = -0.6 * Math.sin(Math.min(1, t * 2.2) * Math.PI);
  v.bodyPivot.rotation.y = 0;
  v.bodyPivot.position.y = 0.15 * (1 - lie);
  v.curBodyRoll = v.bodyPivot.rotation.z;
  const sign = v.limbSwingSign || 1;
  const flail = Math.exp(-t * 1.4);
  if (v.nodes.legL) v.nodes.legL.rotation.x = Math.sin(t * 20) * 0.8 * flail * sign;
  if (v.nodes.legR) v.nodes.legR.rotation.x = -Math.sin(t * 20 + 1) * 0.8 * flail * sign;
  if (v.nodes.armL) {
    v.nodes.armL.rotation.x = (-1.9 + Math.sin(t * 17) * 0.6 * flail) * sign;
    v.nodes.armL.rotation.z = 0.5 * sign;
  }
  if (v.nodes.armR) {
    v.nodes.armR.rotation.x = (-1.9 + Math.sin(t * 17 + 1.3) * 0.6 * flail) * sign;
    v.nodes.armR.rotation.z = -0.5 * sign;
  }
}

/**
 * Style 1: blown backwards head over heels (one and a quarter turns round his middle, hardly any spin), arms and
 * legs spread like a starfish, down flat on his back; the arms and legs still twitch when he lands.
 */
function poseWallFlip(k, v, t) {
  const land = wallLandAt(k);
  v.yawGroup.rotation.y = k.yaw0 + k.side * 0.25 * smooth(0, land, t);
  v.curYaw = v.yawGroup.rotation.y;
  const u = Math.min(1, t / land);
  const a = -(TAU + Math.PI / 2) * (1 - (1 - u) * (1 - u));
  // round his middle in the air, round his feet once he lies there (so he lies on the grass)
  const c = WALL_HIP * (1 - smooth(land - 0.12, land + 0.1, t));
  v.bodyPivot.rotation.set(a, 0, 0);
  v.bodyPivot.position.y = c - c * Math.cos(a);
  v.bodyPivot.position.z = -c * Math.sin(a);
  v.curBodyRoll = 0;
  const sign = v.limbSwingSign || 1;
  const spread = smooth(0, 0.18, t);
  const twitch = t > land ? Math.exp(-(t - land) * 3) * Math.sin(t * 26) * 0.25 : 0;
  if (v.nodes.legL) v.nodes.legL.rotation.x = (0.9 * spread + twitch) * sign;
  if (v.nodes.legR) v.nodes.legR.rotation.x = (-0.9 * spread - twitch) * sign;
  if (v.nodes.armL) {
    v.nodes.armL.rotation.x = (-1.4 * spread + twitch) * sign;
    v.nodes.armL.rotation.z = 1.25 * spread * sign;
  }
  if (v.nodes.armR) {
    v.nodes.armR.rotation.x = (-1.4 * spread - twitch) * sign;
    v.nodes.armR.rotation.z = -1.25 * spread * sign;
  }
}

/**
 * Style 2: a cartwheel to the side he was knocked to (one and a quarter turns round his middle, no spin), arms
 * straight over his head and legs scissoring, down on his side with the arms still up.
 */
function poseWallWheel(k, v, t) {
  const land = wallLandAt(k);
  v.yawGroup.rotation.y = k.yaw0;
  v.curYaw = v.yawGroup.rotation.y;
  const u = Math.min(1, t / land);
  const a = -k.side * (TAU + Math.PI / 2) * (1 - (1 - u) * (1 - u) * (1 - u));
  const c = WALL_HIP * (1 - smooth(land - 0.12, land + 0.1, t));
  v.bodyPivot.rotation.set(0, 0, a);
  // rotation.z turns +Y toward -X
  v.bodyPivot.position.y = c - c * Math.cos(a);
  v.bodyPivot.position.x = c * Math.sin(a);
  v.curBodyRoll = a;
  const sign = v.limbSwingSign || 1;
  const up = smooth(0, 0.12, t);
  const kick = Math.sin(t * 14) * 0.7 * Math.exp(-t * 1.2);
  if (v.nodes.legL) v.nodes.legL.rotation.x = kick * sign;
  if (v.nodes.legR) v.nodes.legR.rotation.x = -kick * sign;
  if (v.nodes.armL) {
    v.nodes.armL.rotation.x = -2.9 * up * sign;
    v.nodes.armL.rotation.z = 0.2 * up * sign;
  }
  if (v.nodes.armR) {
    v.nodes.armR.rotation.x = -2.9 * up * sign;
    v.nodes.armR.rotation.z = -0.2 * up * sign;
  }
}

/** Flight time scale (null: superShot.js's own): the hit-stop on the wall, then slow motion while it holds. */
export function fkFlightScale(ss) {
  const fk = ss._fk;
  if (!fk || ss.contacted || fk.smashRT == null || ss.cut) return null;
  if (fk.smashRT < F.WALL_HITSTOP) return 0;
  return lerp(F.WALL_SLOWMO[0], F.WALL_SLOWMO[1], smooth(F.WALL_HITSTOP, F.WALL_CAM_SEC, fk.smashRT));
}

/** When the flight camera cuts to the reverse shot from the goal (p = progress to the keeper). */
export function fkWantsCut(ss, p, cutAt) {
  const fk = ss._fk;
  if (!fk.wallIds.length) return p >= cutAt;
  if (fk.smashRT == null) return p >= 0.92; // (safety: it never got to the wall)
  return fk.smashRT >= F.WALL_CAM_SEC;
}

/**
 * Camera for the run-up and the wall shot (before the cut). Returns false when superShot.js's own camera
 * should run (the strike, the freeze-frame, the chase before the wall, the reverse shot, the net).
 */
export function fkCamera(ss, pos, look) {
  const fk = ss._fk;
  const fx = ss.fx;
  const pf = ss.world.postfx;
  if (ss.phase === 'fkrun') {
    const s = ss.shooter;
    const run = fk.run;
    const f = run.dir;
    const L = ss.camSide || { x: 0, z: -1 };
    const u = clamp(fkRunT(ss) / F.RUN_SEC, 0, 1);
    // establishing: behind him, the ball, the wall and the goal ahead...
    const ax = s.pos.x - f.x * 4.2 + L.x * 1.7;
    const az = s.pos.z - f.z * 4.2 + L.z * 1.7;
    const lx = fk.spot.x + f.x * 6;
    const lz = fk.spot.z + f.z * 6;
    // ...then tracking him side-on, a step ahead, low (ss.fkBallInFrame, Kuba's ring over the ball: wider,
    // the ball in the frame with him)
    const w = ss.fkBallInFrame ? smooth(0.3, 0.7, u) : 0;
    const tx = lerp(s.pos.x + f.x * 1.0, (s.pos.x + fk.spot.x) / 2 + f.x * 0.3, w);
    const tz = lerp(s.pos.z + f.z * 1.0, (s.pos.z + fk.spot.z) / 2 + f.z * 0.3, w);
    const bx = tx + L.x * (5.0 + 1.6 * w) + f.x * 0.7;
    const bz = tz + L.z * (5.0 + 1.6 * w) + f.z * 0.7;
    const k = easeInOut(smooth(0.12, 0.6, u));
    pos.set(lerp(ax, bx, k), lerp(2.5, 1.2 + 0.25 * w, k), lerp(az, bz, k));
    look.set(lerp(lx, tx, k), lerp(1.1, 1.0 - 0.3 * w, k), lerp(lz, tz, k));
    fx.setCamera(pos, look, lerp(50, 42, k), 0.03 * k * (L.z * ss.D < 0 ? 1 : -1));
    pf?.setFocus(ss.shooterVisual?.root || look, 0.6);
    return true;
  }
  if (ss.phase === 'flight' && !ss.cut && fk.smashRT != null && fk.smashRT < F.WALL_CAM_SEC && fk.camPos) {
    // the wall shot: hold where the chase camera was, turn onto the wall and push in a little
    const k = smooth(0, 0.5, fk.smashRT);
    const c = fk.wallC || fk.spot;
    pos.copy(fk.camPos);
    pos.y = lerp(fk.camPos.y, Math.max(1.6, fk.camPos.y - 0.4), k);
    pos.x += (c.x - pos.x) * 0.12 * k;
    pos.z += (c.z - pos.z) * 0.12 * k;
    look.set(lerp(fk.camLook.x, c.x, k), lerp(fk.camLook.y, 1.5, k), lerp(fk.camLook.z, c.z, k));
    fx.setCamera(pos, look, lerp(54, 48, k), 0);
    pf?.setFocus(look, 0.5);
    ss.hud.speedLines(0.35 * (1 - k));
    return true;
  }
  return false;
}

// ===========================================================================
// Goal: through the net
// ===========================================================================

/** SuperShot._onGoal: the net always tears (the caller); the ball flies on through it behind the goal. */
export function fkOnGoal(ss) {
  const fk = ss._fk;
  const b = ss.engine.ball;
  const D = ss.D;
  const dir = fk.shotDir || { x: D, z: 0 };
  const back = HL + PITCH.GOAL_DEPTH - 0.3;
  fk.net = {
    x: D * Math.min(D * b.pos.x, back),
    y: clamp(b.pos.y, 0.5, PITCH.GOAL_HEIGHT - 0.5),
    z: clamp(b.pos.z, -PITCH.GOAL_HALF_WIDTH + 0.5, PITCH.GOAL_HALF_WIDTH - 0.5),
    vx: D * Math.abs(dir.x) * F.NET_SPEED,
    vy: 1.6,
    vz: dir.z * F.NET_SPEED * 0.35,
    rest: false,
  };
  ss.matchAudio?.playNetSwish?.(1);
  ss.matchAudio?.playBrickCrunch?.(0.7);
  ss.fx.shake(fk.reduced ? 0.2 : 0.6);
  ss.world.postfx?.pulse('flash', fk.reduced ? 0.4 : 0.9);
  const at = ss._v.set(D * (HL + PITCH.GOAL_DEPTH), fk.net.y, fk.net.z);
  ss.fx.ring(at, ss._v2.set(D, 0, 0), { from: 0.3, to: 4.2, dur: 0.6, color: WHITE });
}

/** The ball after it ripped through the back net: on behind the goal, down, to rest (sim time). */
function stepNetBall(ss, dt) {
  const n = ss._fk.net;
  const b = ss.engine.ball;
  const D = ss.D;
  if (!n.rest && dt > 0) {
    n.vy += GRAVITY * dt;
    n.x += n.vx * dt;
    n.y += n.vy * dt;
    n.z += n.vz * dt;
    const lim = HL + PITCH.GOAL_DEPTH + F.NET_BEYOND;
    if (D * n.x > lim) {
      n.x = D * lim;
      n.vx = 0;
    }
    n.z = clamp(n.z, -PITCH.HALF_WIDTH, PITCH.HALF_WIDTH);
    if (n.y <= BALL_RADIUS) {
      n.y = BALL_RADIUS;
      n.vy = Math.abs(n.vy) > 1.5 ? Math.abs(n.vy) * 0.35 : 0;
      n.vx *= 0.7;
      n.vz *= 0.7;
    }
    if (n.y <= BALL_RADIUS && n.vy === 0 && Math.hypot(n.vx, n.vz) < 0.3) n.rest = true;
  }
  // (the engine's net would pull it back into the goal: we keep placing it until the kickoff)
  b.ownerId = null;
  b.pos.x = n.x;
  b.pos.y = n.y;
  b.pos.z = n.z;
  b.vel.x = n.rest ? 0 : n.vx;
  b.vel.y = n.rest ? 0 : n.vy;
  b.vel.z = n.rest ? 0 : n.vz;
}

// ===========================================================================
// Goal replay hooks (game/replay.js records these with its snapshots and re-poses the free kick from them)
// ===========================================================================
/**
 * Per recorded frame: [stage, u, stride, smashed, wallT, timeScale, seq, contact, gkT, flightReal]. stage: 0 off,
 * 1 aim, 2 run-up (u = run share), 3 strike (u = ss.t real s into it), 4 freeze, 5 flight, 6 hold, 7 outro;
 * stride = the run's stride phase; smashed / wallT = the wall knocked, its clock (s); timeScale = the world's
 * (the replay plays at it, so the run-up and the wall keep their live pace); contact / gkT = the keeper's arms
 * broken, his knock clock; flightReal = real s since the flight began (the follow-through relaxing).
 */
export const FK_REPLAY_FRAME_LEN = 10;
const FK_STAGE = Object.freeze({ aim: 1, fkrun: 2, strike: 3, freeze: 4, flight: 5, hold: 6, outro: 7 });

/** This frame's state into out (Float32Array FK_REPLAY_FRAME_LEN); returns its stage (0 = no free kick running). */
export function fkReplayFrame(ss, out) {
  const fk = ss?._fk;
  const stage = fk ? FK_STAGE[ss.phase] || 0 : 0;
  out.fill(0);
  if (!stage) return 0;
  out[0] = stage;
  out[1] = stage === 2 ? clamp(fkRunT(ss) / F.RUN_SEC, 0, 1) : stage === 3 ? ss.t : 0;
  out[2] = fk.stride || 0;
  out[3] = fk.smashRT != null && fk.knocks.length ? 1 : 0;
  out[4] = fk.knocks.length ? fk.knocks[0].t : 0;
  out[5] = ss.timeScale;
  out[6] = fk.seq;
  out[7] = ss.contacted && ss.knock ? 1 : 0;
  out[8] = ss.knock ? ss.knock.t : 0;
  out[9] = stage >= 5 ? ss.flightReal || 0 : 0;
  return stage;
}

/**
 * The sequence's constants for the replay (prev: the clip so far, filled in as the wall and the keeper go):
 * actors, the run, the shot direction, each wall knock (yaw0 / spin / roll / vy0 / side / style) and the keeper's.
 */
export function fkReplayClip(ss, prev = null) {
  const fk = ss?._fk;
  if (!fk?.run || !ss.shooter) return prev;
  let c = prev && prev.seq === fk.seq ? prev : null;
  if (!c) {
    const cp = (o) => (o ? { ...o } : null);
    c = {
      seq: fk.seq,
      ss,
      team: ss.team,
      D: ss.D,
      shooterId: ss.shooter.id,
      gkId: ss.gk?.id ?? null,
      spot: cp(fk.spot),
      wallC: cp(fk.wallC),
      wallIds: fk.wallIds.slice(),
      shotDir: cp(fk.shotDir),
      run: { start: cp(fk.run.start), plant: cp(fk.run.plant), dir: cp(fk.run.dir), len: fk.run.len },
      target: ss.target ? { y: ss.target.y, z: ss.target.z } : null,
      reduced: fk.reduced,
      knocks: null,
      gk: null,
      gkHead: false,
    };
  }
  if (!c.knocks && fk.knocks.length) {
    c.knocks = fk.knocks.map((k) => ({ id: k.p.id, yaw0: k.yaw0, spin: k.spin, roll: k.roll, vy0: k.vy0 ?? k.vy, side: k.side ?? 1, style: k.style ?? 0 }));
  }
  if (!c.gk && ss.contacted && ss.knock) {
    c.gk = { yaw0: ss.knock.yaw0, roll0: ss.knock.roll0, spin: ss.knock.spin };
    c.gkHead = Boolean(ss.fx?.headOff);
  }
  return c;
}

/** A knocked wall player's height at t s of the wall's clock (stepWallKnocks' flight, closed form). */
export function knockHeight(k, t) {
  const land = (-2 * k.vy0) / F.KNOCK_GRAV;
  if (!(t > 0) || t >= land) return 0;
  return k.vy0 * t + 0.5 * F.KNOCK_GRAV * t * t;
}

// ===========================================================================
// Hand-back / reset
// ===========================================================================

/** The camera hands back (SuperShot._release): the wall players get up (their heads stay off until the kickoff). */
export function fkStandUp(ss) {
  const fk = ss._fk;
  if (!fk) return;
  for (const k of fk.knocks) {
    standUpWallKnock(k);
    k.p.scripted = false;
    k.p.airY = 0;
  }
  fk.knocks = [];
  for (const id of fk.wallIds) {
    const p = ss.engine.players.find((q) => q.id === id);
    if (p) p.scripted = false;
  }
}

/** Kickoff / a miss handed back / cancel (SuperShot._resetActors): everything as it was, heads on. */
export function fkReset(ss) {
  if (!ss._fk) return;
  if (ss._fk.headSet) ss._forcedHead = null; // (a save never reached the keeper's arms)
  fkStandUp(ss);
  ss._fkHeads?.restore();
  ss._fk = null;
}

/** Debug (window.__superShot.status().fk). */
export function fkStatus(ss) {
  const fk = ss._fk;
  if (!fk) return null;
  return {
    wall: fk.wallIds.length,
    smashed: fk.smashRT != null,
    knocked: fk.knocks.length,
    heads: ss._fkHeads?.popped || 0,
    headsBroken: ss._fkHeads?.brokenCount || 0,
    throughNet: Boolean(fk.net),
    netRest: Boolean(fk.net?.rest),
  };
}
