// SUPER RZUT WOLNY — the engine-side core, shared by the offline cinematic (game/superFreeKick.js: ours and
// the rival's, rivalSuperShot.js) and the online server (server/superDirector.js) + its clients
// (net/onlineCinematics.js). No THREE, no DOM: the Node server imports it.
//
//   - SUPER_FK_TUNING: timings, the run-up, the wall knock, the net (one set for every side);
//   - the odds (one balance everywhere, offline and online, ours and the rival's):
//       * the defending keeper has no SUPER OBRONA stars: P_GOAL (95 %) goal, else SAVE_SHARE of the rest a save
//         (3 %), the post (2 %) — "a foul + the super power";
//       * the keeper has his 3 stars (spent on it): the SUPER OBRONA ring decides, at SUPER_FK_SAVE — far less than
//         against an open-play super shot (95 / 60 / 15 %): perfect 50 %, good 20 %, early / late 4 %, no press 3 %;
//         when it fails, it is a goal;
//   - SUPER_FK_AI: how often the rival (blue AI, offline) takes one when it may (rivalSuperShot.js);
//   - fkEndSetPiece: the direct free kick's set piece ends for it (the ball stays on the spot, the wall frozen);
//   - fkRunPlan / fkRunAt / fkRunLimbs: the run-up's geometry, the runner's place on it and his limbs.
import { PITCH, BALL_RADIUS } from './constants.js';
import { yawFromDir } from './ai.js';

export const SUPER_FK_TUNING = Object.freeze({
  STARS: 3,
  P_GOAL: 0.95, // a foul + the super power: nearly always in (no SUPER OBRONA stars)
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

/** SUPER OBRONA against a super free kick: save odds per ring grade (the keeper spent his 3 stars on it). */
export const SUPER_FK_SAVE = Object.freeze({ perfect: 0.5, good: 0.2, early: 0.04, late: 0.04, miss: 0.03 });

/**
 * The rival (blue AI, offline) on its direct free kick: when its super shot is on (3 stars, rivalSuperShot.js's
 * per-match count and COOLDOWN), it takes the super free kick with P_TAKE (else the free kick it planned).
 */
export const SUPER_FK_AI = Object.freeze({
  P_TAKE: Object.freeze({ easy: 0.5, normal: 0.65, hard: 0.8 }),
  MAX_DIST: 25, // ball to goal centre
});

const F = SUPER_FK_TUNING;
const HL = PITCH.HALF_LENGTH;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

/** No defence (the keeper has no stars): 'goal' | 'save' | 'post'. */
export function rollFkOutcome(rand = Math.random) {
  if (rand() < F.P_GOAL) return 'goal';
  return rand() < F.SAVE_SHARE ? 'save' : 'post';
}

/** The aimed spot inside the frame. */
export function fkClampAim(aim) {
  return { y: clamp(aim.y, F.AIM_Y[0], F.AIM_Y[1]), z: clamp(aim.z, -F.AIM_Z, F.AIM_Z) };
}

/** A direct free kick (not a shootout kick) the super free kick may take over. */
export function isSuperFkSetPiece(e, sp, team = null) {
  if (!e || e.phase !== 'set_piece' || !sp || sp.type !== 'free_kick' || sp.shootout) return false;
  return !team || sp.team === team;
}

/**
 * The set piece is over (like setPieces.js takeShotPiece, without the live wall: the cinematic scripts it). The
 * ball stays on its spot, nobody's (ball.superShot: no pickups / keeper contact until the strike); the wall
 * players stand still facing it (scripted). scriptKeeper: the offline cinematic scripts the keeper too.
 * Returns { spot, wallIds, wallC, kick } or null.
 */
export function fkEndSetPiece(e, sp, { scriptKeeper = false, keeper = null } = {}) {
  if (!sp?.restPos) return null;
  const spot = { x: sp.restPos.x, z: sp.restPos.z };
  const wallIds = (sp.wallIds || []).filter((id) => e.players.some((p) => p.id === id && !p.sentOff && !p.offPitch));
  const kick = sp.kick ? { y: sp.kick.y, z: sp.kick.z } : {};
  const wallC = sp.wall?.center ? { x: sp.wall.center.x, z: sp.wall.center.z } : null;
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
  b.superShot = true;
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
  if (keeper) {
    keeper.vel.x = 0;
    keeper.vel.z = 0;
    keeper.speed = 0;
    keeper.gkPose = 'set';
    if (scriptKeeper) keeper.scripted = true;
  }
  return { spot, wallIds, wallC, kick };
}

/**
 * The run-up: from RUN_DIST behind the ball (a cut hides the step back) to the plant beside it, along the line
 * from the spot to the aimed point on the goal line (goalX, targetZ). wallC: the wall's centre (or null).
 */
export function fkRunPlan(spot, goalX, targetZ, wallC = null) {
  let dx = goalX - spot.x;
  let dz = targetZ - spot.z;
  const dl = Math.hypot(dx, dz) || 1;
  dx /= dl;
  dz /= dl;
  const plant = { x: spot.x - dx * F.PLANT, z: spot.z - dz * F.PLANT };
  const start = {
    x: clamp(plant.x - dx * F.RUN_DIST, -HL + 0.6, HL - 0.6),
    z: clamp(plant.z - dz * F.RUN_DIST, -PITCH.HALF_WIDTH + 0.6, PITCH.HALF_WIDTH - 0.6),
  };
  const rl = Math.hypot(plant.x - start.x, plant.z - start.z) || 1;
  return {
    start,
    plant,
    dir: { x: (plant.x - start.x) / rl, z: (plant.z - start.z) / rl },
    len: rl,
    shotDir: { x: dx, z: dz },
    wallAlong: wallC ? (wallC.x - spot.x) * dx + (wallC.z - spot.z) * dz : 0,
  };
}

/** The runner's place at u = run share (0..1): accelerating flat out. out: {x, z}. */
export function fkRunAt(run, u, out = { x: 0, z: 0 }) {
  const k = clamp(u, 0, 1);
  const f = F.RUN_V0 * k + (1 - F.RUN_V0) * k * k;
  out.x = run.start.x + (run.plant.x - run.start.x) * f;
  out.z = run.start.z + (run.plant.z - run.start.z) * f;
  return out;
}

/** Has the ball (at bx, bz) reached the wall along the shot? */
export function fkPastWall(run, spot, bx, bz) {
  const along = (bx - spot.x) * run.shotDir.x + (bz - spot.z) * run.shotDir.z;
  return along >= run.wallAlong - 0.35;
}

/** The windup's end pose (superShot.js _poseShooter 'windup' at k = 1): the strike starts from it. */
export const FK_COCKED = Object.freeze({ legR: 1.5, legL: -0.18, armL: -1.6, armR: 0.95, spreadL: 0.85, spreadR: -0.75, twist: 0.6, pitch: -0.22, roll: -0.08, lift: 0.12 });

/** The strike's limbs at s = share of STRIKE_SEC (superShot.js _poseShooter 'strike'; the goal replay re-poses with it). */
export function strikeLimbs(s) {
  const k = clamp(s, 0, 1);
  const e = k * k;
  return {
    legR: lerp(1.5, -1.7, e),
    legL: lerp(-0.18, 0.25, e),
    armL: lerp(-1.6, 0.7, e),
    armR: lerp(0.95, -1.5, e),
    spreadL: 0.85,
    spreadR: -0.75,
    twist: lerp(0.6, -0.45, e),
    pitch: lerp(-0.22, 0.32, e),
    roll: lerp(-0.08, 0.06, e),
    lift: lerp(0.12, 0.25, e),
  };
}

/** The follow-through after the strike, relaxing as r goes 0 -> 1 (superShot.js _poseShooter freeze / flight). */
export function followThroughLimbs(r) {
  const k = clamp(r, 0, 1);
  return {
    legR: lerp(-1.7, -0.3, k),
    legL: lerp(0.25, 0, k),
    armL: lerp(0.7, -0.2, k),
    armR: lerp(-1.5, -0.2, k),
    spreadL: lerp(0.85, 0.2, k),
    spreadR: lerp(-0.75, -0.2, k),
    twist: lerp(-0.45, 0, k),
    pitch: lerp(0.32, 0.05, k),
    roll: lerp(0.06, 0, k),
    lift: lerp(0.25, 0, k),
  };
}

/** Stride phase step (rad) for dt real seconds at run share u: 2.2 -> 4.4 steps of each leg per second. */
export function fkStrideStep(u, dt) {
  return dt * Math.PI * 2 * lerp(2.2, 4.4, clamp(u, 0, 1));
}

/** The run's limbs at run share u, stride phase ph: a sprint cycle, the kicking leg drawn back at the end. */
export function fkRunLimbs(u, ph) {
  const k0 = clamp(u, 0, 1);
  const amp = lerp(0.75, 1.1, k0);
  const sw = Math.sin(ph);
  const run = {
    legL: sw * amp,
    legR: -sw * amp,
    armL: -sw * amp * 0.95,
    armR: sw * amp * 0.95,
    spreadL: 0.16,
    spreadR: -0.16,
    twist: sw * 0.14,
    pitch: lerp(0.16, 0.34, k0),
    roll: 0,
    lift: Math.abs(Math.cos(ph)) * 0.1,
  };
  const k = smooth(1 - F.COCK_SEC / F.RUN_SEC, 1, k0);
  const o = {};
  for (const key of Object.keys(FK_COCKED)) o[key] = lerp(run[key], FK_COCKED[key], k);
  return o;
}
