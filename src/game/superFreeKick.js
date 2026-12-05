// SUPER RZUT WOLNY — the super shot from a direct free kick (the human side, offline only).
//
// Trigger: red has a direct free kick (setPieces.js 'free_kick', the wall up) and all three SUPER stars. The
// zone pill says so ("Super rzut wolny gotowy · Przytrzymaj D do pełna"); holding shoot until the free kick's
// power bar is full (the press the super shot already uses) calls engine.onSuperFreeKick (setPieces.js
// updateShotSetPiece) instead of the over-hit. The stars are spent. Online the free kick runs on the server's
// engine, which has no such hook, so it is never offered there (and the rival / AI never gets it).
//
// The sequence rides on SuperShot (superShot.js, variant 'fk'), so the time scale, the camera hand-back, the
// celebration hold, cancel and the reset come from there:
//   aim   — the super shot's slow-motion reticle (from where the free kick was aimed), confirmed with shoot;
//           no sway, no shot looks: the outcome is rolled here (P_GOAL goal, else a save or the post);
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
// the keeper's arms / head) come back at the kickoff (_finish), or at once when a miss hands play back.
// prefers-reduced-motion: smaller shake / flash, calmer heads, fewer bricks.
import * as THREE from 'three';
import { PITCH, BALL_RADIUS } from './constants.js';
import { GRAVITY } from './physics.js';
import { yawFromDir } from './ai.js';
import { woodworkTarget } from './superQte.js';
import { WallSmashFx } from '../scene/superFreeKickFx.js';
import { t } from '../i18n.js';

export const SUPER_FK_TUNING = Object.freeze({
  STARS: 3,
  P_GOAL: 0.95, // a foul + the super power: nearly always in
  SAVE_SHARE: 0.6, // of the rest: a dramatic save, else the post
  GK_HEAD_P: 0.65, // the keeper's head goes with his arms
  AIM_Y: Object.freeze([0.7, 2.2]), // the aimed spot (goal: inside the frame)
  AIM_Z: 3.0,
  // run-up (real time; the world in RUN_TIME_SCALE slow motion)
  RUN_DIST: 11,
  RUN_SEC: 1.6,
  RUN_TIME_SCALE: 0.03,
  RUN_V0: 0.3, // starting pace as a share of the average (he accelerates all the way)
  PLANT: 0.85, // standing foot this far behind the ball at the strike
  COCK_SEC: 0.22, // the last part of the run: the kicking leg drawn back
  // the wall
  WALL_HITSTOP: 0.12, // real s, the world frozen on the impact
  WALL_CAM_SEC: 1.35, // real s the camera holds on the wall before the reverse shot
  WALL_SLOWMO: Object.freeze([0.035, 0.09]), // world time scale over the wall shot (after the hit-stop)
  WALL_FX_RATE: 0.55, // the wall players / heads move on this share of real time (their own slow motion)
  KNOCK_SIDE: Object.freeze([4.5, 6.5]),
  KNOCK_FWD: Object.freeze([2.2, 3.6]),
  KNOCK_VY: Object.freeze([5.5, 7.2]),
  KNOCK_SPIN: Object.freeze([6, 10]),
  KNOCK_GRAV: -18,
  // through the net
  NET_SPEED: 18, // sim u/s the ball keeps after tearing the back net
  NET_BEYOND: 2.6, // it comes to rest this far behind the back net
});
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

/** The windup's end pose (superShot.js _poseShooter 'windup' at k = 1): the strike starts from it. */
const COCKED = Object.freeze({ legR: 1.5, legL: -0.18, armL: -1.6, armR: 0.95, spreadL: 0.85, spreadR: -0.75, twist: 0.6, pitch: -0.22, roll: -0.08, lift: 0.12 });

// ===========================================================================
// Offer / engage
// ===========================================================================

/** The pill's "Super rzut wolny gotowy": red's direct free kick, its human taker on the ball, three stars. */
export function fkReady(ss) {
  const e = ss.engine;
  if (ss.team !== 'red' || ss.phase !== 'idle' || ss.stars < F.STARS || !e.onSuperFreeKick) return false;
  const sp = e.setPiece;
  if (e.phase !== 'set_piece' || !sp || sp.type !== 'free_kick' || sp.team !== 'red' || sp.shootout) return false;
  if (!sp.takerSet || sp.runup || sp.rt) return false;
  return Boolean(e.isControlledId ? e.isControlledId(sp.takerId) : e.controlledId === sp.takerId);
}

/**
 * engine.onSuperFreeKick (setPieces.js): the human held the free kick's power bar full with the stars lit.
 * Ends the set piece (the ball stays on the spot, ours to strike), freezes the wall and the keeper and
 * starts the super shot's aim. Returns true when it took over.
 */
export function fkEngage(ss, taker, sp) {
  const e = ss.engine;
  if (ss.team !== 'red' || ss.phase !== 'idle' || ss.stars < F.STARS) return false;
  if (!sp || sp.type !== 'free_kick' || sp.team !== 'red' || sp.shootout || e.phase !== 'set_piece') return false;
  if (!taker || taker.team !== 'red' || taker.isGK) return false;
  const gk = e.players.find((p) => p.isGK && p.team === 'blue');
  if (!gk) return false;

  const spot = { x: sp.restPos.x, z: sp.restPos.z };
  const wallIds = (sp.wallIds || []).filter((id) => e.players.some((p) => p.id === id && !p.sentOff && !p.offPitch));
  const kick = sp.kick || {};

  // the set piece is over (like setPieces.js takeShotPiece, without the live wall: we script it)
  e.setPiece = null;
  e.phase = 'playing';
  e.passTargetId = null;
  if (e.passTargetIds) {
    e.passTargetIds.red = null;
    e.passTargetIds.blue = null;
  }
  for (const p of e.players) {
    p.hasBall = false;
    p.isPassTarget = false;
  }
  const b = e.ball;
  b.ownerId = null;
  b.passTargetId = null;
  b.shotInFlight = false;
  b.curve = 0;
  b.superShot = true; // no pickups, no keeper contact until our strike
  b.pickupCooldown = 0;
  b.pos.x = spot.x;
  b.pos.y = BALL_RADIUS;
  b.pos.z = spot.z;
  b.vel.x = 0;
  b.vel.y = 0;
  b.vel.z = 0;
  for (const id of wallIds) {
    const p = e.players.find((q) => q.id === id);
    p.scripted = true;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.animState = 'idle';
    p.yaw = yawFromDir(spot.x - p.pos.x, spot.z - p.pos.z, p.yaw);
  }
  gk.scripted = true;
  gk.vel.x = 0;
  gk.vel.z = 0;
  gk.speed = 0;
  gk.gkPose = 'set';

  ss._fk = {
    spot,
    wallIds,
    wallSet: new Set(wallIds),
    wallC: sp.wall?.center ? { x: sp.wall.center.x, z: sp.wall.center.z } : null,
    run: null,
    stride: 0,
    shotDir: null,
    wallAlong: 0,
    smashRT: null,
    camPos: null,
    camLook: null,
    knocks: [],
    net: null,
    reduced: reducedMotion(),
  };
  ss._fkHeads ||= new WallSmashFx(ss.fx, { onBreak: (s) => ss.matchAudio?.playBrickCrunch?.(s) });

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

// ===========================================================================
// Fire -> run-up -> strike
// ===========================================================================

/** SuperShot._fire for the free kick (the keeper is already set): roll the outcome, cut to the run-up. */
export function fkFire(ss) {
  const fk = ss._fk;
  const s = ss.shooter;
  const e = ss.engine;
  const D = ss.D;
  // the outcome: a foul + the super power (debug: ss._forcedRisk)
  const forced = ['goal', 'save', 'post'].includes(ss._forcedRisk) ? ss._forcedRisk : null;
  const out = forced || (Math.random() < F.P_GOAL ? 'goal' : Math.random() < F.SAVE_SHARE ? 'save' : 'post');
  ss._risk = out;
  ss._riskOdds = { goal: F.P_GOAL };
  ss._atomOut = out;
  const aimed = { y: clamp(ss.target.y, F.AIM_Y[0], F.AIM_Y[1]), z: clamp(ss.target.z, -F.AIM_Z, F.AIM_Z) };
  ss.target = out === 'post' ? woodworkTarget('post', aimed) : aimed;
  if (ss._forcedHead == null) ss._forcedHead = out === 'goal' && Math.random() < F.GK_HEAD_P;
  ss.variant = 'fk';
  ss.legend = false;
  ss._choice = null;

  // the run: from RUN_DIST behind the ball (a cut hides the step back) to the plant beside it
  const sp = fk.spot;
  let dx = ss.GX - sp.x;
  let dz = ss.target.z - sp.z;
  const dl = Math.hypot(dx, dz) || 1;
  dx /= dl;
  dz /= dl;
  fk.shotDir = { x: dx, z: dz };
  fk.wallAlong = fk.wallC ? (fk.wallC.x - sp.x) * dx + (fk.wallC.z - sp.z) * dz : 0;
  const plant = { x: sp.x - dx * F.PLANT, z: sp.z - dz * F.PLANT };
  const start = {
    x: clamp(plant.x - dx * F.RUN_DIST, -HL + 0.6, HL - 0.6),
    z: clamp(plant.z - dz * F.RUN_DIST, -PITCH.HALF_WIDTH + 0.6, PITCH.HALF_WIDTH - 0.6),
  };
  const rl = Math.hypot(plant.x - start.x, plant.z - start.z) || 1;
  fk.run = { start, plant, dir: { x: (plant.x - start.x) / rl, z: (plant.z - start.z) / rl }, len: rl };
  fk.stride = 0;
  s.pos.x = start.x;
  s.pos.z = start.z;
  s.vel.x = 0;
  s.vel.z = 0;
  s.speed = 0;
  s.hasBall = false;
  s.airY = 0;
  s.yaw = yawFromDir(fk.run.dir.x, fk.run.dir.z, s.yaw);
  if (ss.shooterVisual) ss.shooterVisual.curYaw = s.yaw;
  ss.camSide = ss._cameraSide(s);
  hideRunOccluders(ss);
  ss.phase = 'fkrun';
  ss.t = 0;
  holdBall(ss);

  ss.world.postfx?.pulse('cut', 0.5);
  ss.sfx.setHeartbeat(false);
  ss.sfx.setMuffle(0.55, 0.2);
  ss.sfx.chargeUp(F.RUN_SEC + 0.09);
  ss.world.postfx?.setGrade({ saturation: 0.6, tint: [1.12, 0.92, 0.94] }, { rate: 4 });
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
  const d = ss._realDt || 1 / 60;
  holdBall(ss);
  const u = clamp(ss.t / F.RUN_SEC, 0, 1);
  const f = F.RUN_V0 * u + (1 - F.RUN_V0) * u * u; // accelerating flat out
  s.pos.x = run.start.x + (run.plant.x - run.start.x) * f;
  s.pos.z = run.start.z + (run.plant.z - run.start.z) * f;
  s.vel.x = 0;
  s.vel.z = 0;
  s.speed = 0;
  s.stealImmuneTimer = 9;
  s.yaw = yawFromDir(run.dir.x, run.dir.z, s.yaw);
  // stride cadence rises with his pace (2.2 -> 4.4 steps of each leg per second)
  const prev = fk.stride;
  fk.stride += d * Math.PI * 2 * lerp(2.2, 4.4, u);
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
  const fk = ss._fk;
  const u = clamp(ss.t / F.RUN_SEC, 0, 1);
  const ph = fk.stride;
  const amp = lerp(0.75, 1.1, u);
  const sw = Math.sin(ph);
  const run = {
    legL: sw * amp,
    legR: -sw * amp,
    armL: -sw * amp * 0.95,
    armR: sw * amp * 0.95,
    spreadL: 0.16,
    spreadR: -0.16,
    twist: sw * 0.14,
    pitch: lerp(0.16, 0.34, u),
    roll: 0,
    lift: Math.abs(Math.cos(ph)) * 0.1,
  };
  const k = smooth(1 - F.COCK_SEC / F.RUN_SEC, 1, u);
  const o = {};
  for (const key of Object.keys(COCKED)) o[key] = lerp(run[key], COCKED[key], k);
  return o;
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
  if (ss.phase === 'flight' && fk.smashRT == null && fk.knocks.length === 0 && fk.wallIds.length && fk.shotDir) {
    const along = (b.pos.x - fk.spot.x) * fk.shotDir.x + (b.pos.z - fk.spot.z) * fk.shotDir.z;
    if (along >= fk.wallAlong - 0.35) smashWall(ss);
  }
  if (fk.smashRT != null) fk.smashRT += d;
  const wd = fk.smashRT != null && fk.smashRT < F.WALL_HITSTOP ? 0 : d * F.WALL_FX_RATE;
  stepKnocks(ss, wd);
  ss._fkHeads?.update(wd);
  if (fk.net && (ss.phase === 'hold' || ss.phase === 'outro')) stepNetBall(ss, simDt);
}

function smashWall(ss) {
  const fk = ss._fk;
  const e = ss.engine;
  const b = e.ball;
  const map = ss.world.playerById;
  const dir = fk.shotDir;
  const perp = { x: -dir.z, z: dir.x };
  const red = fk.reduced;
  fk.smashRT = 0;
  // the camera holds where the chase camera is now, on the wall
  fk.camPos = ss.fx.basePos.clone();
  fk.camLook = ss.fx.baseLook.clone();
  for (const id of fk.wallIds) {
    const p = e.players.find((q) => q.id === id);
    if (!p) continue;
    const off = (p.pos.x - b.pos.x) * perp.x + (p.pos.z - b.pos.z) * perp.z;
    const side = Math.abs(off) > 0.2 ? Math.sign(off) : Math.random() < 0.5 ? -1 : 1;
    const sideV = rand(F.KNOCK_SIDE);
    const fwdV = rand(F.KNOCK_FWD);
    const v = map?.get(p.id) || null;
    const k = {
      p,
      v,
      fn: null,
      t: 0,
      y: 0,
      vx: perp.x * side * sideV + dir.x * fwdV,
      vz: perp.z * side * sideV + dir.z * fwdV,
      vy: rand(F.KNOCK_VY),
      yaw0: v?.curYaw ?? p.yaw,
      spin: side * rand(F.KNOCK_SPIN),
      roll: side * 1.5,
    };
    p.scripted = true;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    fk.knocks.push(k);
    if (v) {
      v.root.visible = true;
      k.fn = (vv) => poseWall(k, vv);
      v.poseOverride = k.fn;
      const kit = v.kitColor || WHITE;
      // plastic chips off the shirt where the ball went through
      const chest = ss._v.set(p.pos.x, 1.25, p.pos.z);
      for (let i = 0; i < (red ? 2 : 5); i++) {
        const pv = ss._v2.set(dir.x * (3 + Math.random() * 3) + (Math.random() - 0.5) * 3, 2.5 + Math.random() * 3, dir.z * (3 + Math.random() * 3) + (Math.random() - 0.5) * 3);
        ss.fx.debris.spawn(chest, pv, 0.12 + Math.random() * 0.08, kit, { life: 30, spin: 20 });
      }
      ss._fkHeads.popHead(v, dir, side, { reduced: red });
    }
  }
  // the impact
  const n = ss._v.set(dir.x, 0, dir.z);
  const at = ss._ballPos();
  ss.fx.ring(at, n, { from: 0.3, to: 6.5, dur: 0.55, color: WHITE });
  ss.fx.ring(at, n, { from: 0.2, to: 4.2, dur: 0.5, color: GOLD, delay: 0.05 });
  ss.fx.shake(red ? 0.25 : 0.85);
  ss.hud.flash(red ? 0.3 : 0.8);
  ss.world.postfx?.pulse('hit', red ? 0.6 : 1.6);
  ss.sfx.crunch();
  ss.matchAudio?.playBrickCrunch?.(1);
  ss.world.triggerCrowdExcitement?.(1.0);
  e.rumble?.({ duration: 420, strong: 1, weak: 0.8 });
  ss.qteHud?.banner(t('Mur rozbity!'), 'gold');
}

/** The wall players' flight (their own slow-motion clock): up, aside, down on their side. */
function stepKnocks(ss, dt) {
  const fk = ss._fk;
  if (!fk.knocks.length || dt <= 0) return;
  for (const k of fk.knocks) {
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
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    p.animState = 'idle';
  }
}

/** A knocked wall player's poseOverride: spinning, arms and legs flailing, landing on his side. */
function poseWall(k, v) {
  const t = k.t;
  v.root.position.set(k.p.pos.x, k.y, k.p.pos.z);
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
  if (v.teamRingMesh) v.teamRingMesh.visible = false;
  if (v.controlRingGroup) v.controlRingGroup.visible = false;
  if (v.nametagSprite) v.nametagSprite.visible = false;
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
    const u = clamp(ss.t / F.RUN_SEC, 0, 1);
    // establishing: behind him, the ball, the wall and the goal ahead...
    const ax = s.pos.x - f.x * 4.2 + L.x * 1.7;
    const az = s.pos.z - f.z * 4.2 + L.z * 1.7;
    const lx = fk.spot.x + f.x * 6;
    const lz = fk.spot.z + f.z * 6;
    // ...then tracking him side-on, a step ahead, low
    const bx = s.pos.x + L.x * 5.0 + f.x * 1.7;
    const bz = s.pos.z + L.z * 5.0 + f.z * 1.7;
    const k = easeInOut(smooth(0.12, 0.6, u));
    pos.set(lerp(ax, bx, k), lerp(2.5, 1.2, k), lerp(az, bz, k));
    look.set(lerp(lx, s.pos.x + f.x * 1.0, k), lerp(1.1, 1.0, k), lerp(lz, s.pos.z + f.z * 1.0, k));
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
// Hand-back / reset
// ===========================================================================

/** The camera hands back (SuperShot._release): the wall players get up (their heads stay off until the kickoff). */
export function fkStandUp(ss) {
  const fk = ss._fk;
  if (!fk) return;
  for (const k of fk.knocks) {
    const v = k.v;
    if (v) {
      if (v.poseOverride === k.fn) v.poseOverride = null;
      v.bodyPivot.rotation.set(0, 0, 0);
      v.bodyPivot.position.y = 0;
      v.root.position.y = 0;
      v.curBodyRoll = 0;
    }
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
