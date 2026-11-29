// Skill moves / feints (zwody) for the human-controlled ball carrier.
//
// Trigger: R (keyboard) / right-stick flick (pad) / ZWÓD (touch) while dribbling. The direction (move
// stick, or the flick itself) relative to where the player faces picks the move:
//   - sideways             -> PRZERZUTKA (step-over): feint over the ball, then a quick burst that way;
//   - forward / no stick   -> RULETA (Marseille roulette): spin past the man in front, curling away from him;
//   - backward             -> COFNIĘCIE (drag-back): stop, pull the ball back with the sole, turn away.
// Every move costs a little stamina, has its own cooldown and gives a short steal immunity
// (player.stealImmuneTimer: tackles / body contact cannot take the ball and the AI holds its lunge),
// so it beats a defender who commits at the right moment, but a mistimed one just burns the window.
// The engine moves the player during the move (stepSkillMove); playerMesh.js poses it from the
// snapshot field `skillMove: { kind, t, dur, side }`.

import { clamp } from './physics.js';
import { lerpAngle, yawFromDir } from './ai.js';

export const SKILL_MOVE_TUNING = Object.freeze({
  MIN_STAMINA: 0.1, // too tired: no move
  GLOBAL_LOCK: 0.3, // after a move ends, no other move for this long (plus the per-move cooldown)
  // Direction classification (dot products with the player's facing)
  BACK_DOT: -0.42, // forward component below this = drag-back
  SIDE_DOT: 0.5, // |sideways component| above this = step-over
  // Wrong-footing: the nearest opponent in front within WRONG_FOOT_RANGE (not already lunging) buys the
  // feint with chance kind.wrongFoot * (WRONG_FOOT_AI_K - aiTackleChance * WRONG_FOOT_AI_READ) (+ pace edge)
  // and stumbles for WRONG_FOOT_STUN s; otherwise he reads it and stays on his feet.
  WRONG_FOOT_RANGE: 3.3,
  WRONG_FOOT_STUN: 0.35,
  WRONG_FOOT_AI_K: 1.3,
  WRONG_FOOT_AI_READ: 0.5,
  WRONG_FOOT_PACE_K: 0.008, // per point of carrier pace over the defender's defending
  stepover: {
    dur: 0.5,
    cooldown: 0.95, // after the move ends
    stamina: 0.06,
    immune: 0.56, // steal immunity from the start of the move
    feintEnd: 0.2, // the leg circles the ball; then the burst
    feintSpeed: 0.45, // x entry speed during the feint
    burstSpeed: 12.0,
    burstFwd: 0.45, // forward share mixed into the sideways burst
    wrongFoot: 0.5,
  },
  roulette: {
    dur: 0.62,
    cooldown: 1.5,
    stamina: 0.09,
    immune: 0.68,
    speed: 6.8, // along the original line, rising to exitSpeed over the move
    exitSpeed: 9.6,
    sideShift: 2.3, // total sideways displacement (curls away from the defender)
    wrongFoot: 0.6,
    spinFrom: 0.06, // visual 360° (playerMesh.js) between these times
    spinTo: 0.5,
  },
  dragback: {
    dur: 0.46,
    cooldown: 0.8,
    stamina: 0.04,
    immune: 0.5,
    pullEnd: 0.26, // pulling back (facing forward, retreating)
    pullSpeed: 5.0,
    exitSpeed: 7.4, // then turned away into the exit direction
    wrongFoot: 0.45,
  },
});

const KINDS = ['stepover', 'roulette', 'dragback'];

function cooldowns(p) {
  if (!p.skillCd) p.skillCd = { stepover: 0, roulette: 0, dragback: 0, lock: 0 };
  return p.skillCd;
}

/** Which move a direction asks for (world XZ dir, may be null). Returns { kind, side, lat, fwd }. */
export function classifySkillMove(player, dir) {
  const T = SKILL_MOVE_TUNING;
  const fx = Math.sin(player.yaw);
  const fz = Math.cos(player.yaw);
  const len = dir ? Math.hypot(dir.x, dir.z) : 0;
  if (len < 0.2) return { kind: 'roulette', side: 0, lat: 0, fwd: 1 };
  const dx = dir.x / len;
  const dz = dir.z / len;
  const fwd = dx * fx + dz * fz;
  const lat = dx * fz - dz * fx; // + = player's left
  if (fwd < T.BACK_DOT) return { kind: 'dragback', side: Math.abs(lat) > 0.3 ? Math.sign(lat) : 0, lat, fwd };
  if (Math.abs(lat) > T.SIDE_DOT) return { kind: 'stepover', side: Math.sign(lat), lat, fwd };
  return { kind: 'roulette', side: Math.abs(lat) > 0.2 ? Math.sign(lat) : 0, lat, fwd };
}

/** Nearest opponent outfielder: { p, dist, lat (+ = on my left), fwd } in the carrier's frame. */
function nearestOpponent(engine, player) {
  const fx = Math.sin(player.yaw);
  const fz = Math.cos(player.yaw);
  let best = null;
  for (const o of engine.players) {
    if (o.team === player.team || o.isGK) continue;
    const ox = o.pos.x - player.pos.x;
    const oz = o.pos.z - player.pos.z;
    const d = Math.hypot(ox, oz);
    if (!best || d < best.dist) best = { p: o, dist: d, lat: ox * fz - oz * fx, fwd: ox * fx + oz * fz };
  }
  return best;
}

/** Start a move if allowed. dir = world XZ direction (stick / flick) or null. Returns the kind or null. */
export function startSkillMove(engine, player, dir) {
  const T = SKILL_MOVE_TUNING;
  if (!player || player.isGK || !player.hasBall || player.skillMove) return null;
  if (player.stunTimer > 0 || player.tackleTimer > 0 || player.kickTimer > 0) return null;
  if (player.stamina < T.MIN_STAMINA) return null;
  const cd = cooldowns(player);
  if (cd.lock > 0) return null;
  const pick = classifySkillMove(player, dir);
  const C = T[pick.kind];
  if (cd[pick.kind] > 0) return null;

  const fx = Math.sin(player.yaw);
  const fz = Math.cos(player.yaw);
  const lx = fz; // player's left
  const lz = -fx;
  let side = pick.side;
  if (!side) {
    // roulette / drag-back without a side: turn away from the nearest opponent
    const opp = nearestOpponent(engine, player);
    side = opp && Math.abs(opp.lat) > 0.05 ? -Math.sign(opp.lat) : Math.random() < 0.5 ? -1 : 1;
  }

  let dirX = fx;
  let dirZ = fz;
  if (pick.kind === 'stepover') {
    dirX = lx * side + fx * C.burstFwd;
    dirZ = lz * side + fz * C.burstFwd;
  } else if (pick.kind === 'dragback') {
    // exit: straight back, or back-and-across when the stick leans sideways
    const s = pick.side ? 0.75 : 0;
    dirX = -fx + lx * side * s;
    dirZ = -fz + lz * side * s;
  }
  const dl = Math.hypot(dirX, dirZ) || 1;

  player.skillMove = {
    kind: pick.kind,
    t: 0,
    dur: C.dur,
    side,
    fwdX: fx,
    fwdZ: fz,
    dirX: dirX / dl,
    dirZ: dirZ / dl,
    v0: Math.max(3.5, player.speed || 0),
  };
  player.stealImmuneTimer = Math.max(player.stealImmuneTimer || 0, C.immune);
  player.stamina = clamp(player.stamina - C.stamina, 0, 1);
  cd[pick.kind] = C.dur + C.cooldown;
  cd.lock = C.dur + T.GLOBAL_LOCK;

  // The man in front may buy it (wrong-footed: a short stumble) or read it
  let beat = null;
  const opp = nearestOpponent(engine, player);
  if (opp && opp.dist < T.WRONG_FOOT_RANGE && opp.fwd > -0.3 && opp.p.tackleTimer <= 0 && opp.p.stunTimer <= 0) {
    const aiChance = engine.difficulty?.aiTackleChance ?? 0.72;
    const paceEdge = ((player.stats?.pac ?? 75) - (opp.p.stats?.def ?? 75)) * T.WRONG_FOOT_PACE_K;
    const pBeat = clamp(C.wrongFoot * (T.WRONG_FOOT_AI_K - aiChance * T.WRONG_FOOT_AI_READ) + paceEdge, 0.1, 0.85);
    if (Math.random() < pBeat) {
      opp.p.stunTimer = Math.max(opp.p.stunTimer || 0, T.WRONG_FOOT_STUN);
      beat = opp.p.id;
    }
  }
  player.skillMove.beatId = beat;

  engine._emitEvent?.({
    type: 'skill_move',
    beatId: beat, // wrong-footed defender (or null)
    kind: pick.kind,
    team: player.team,
    playerId: player.id,
    side,
    pos: { ...player.pos },
  });
  return pick.kind;
}

/**
 * Scripted movement while a move runs (replaces the stick movement that frame).
 * Returns true while the move owns the player's movement.
 */
export function stepSkillMove(engine, player, dt) {
  const sm = player.skillMove;
  if (!sm) return false;
  if (!player.hasBall || player.stunTimer > 0 || player.tackleTimer > 0) {
    player.skillMove = null;
    return false;
  }
  const T = SKILL_MOVE_TUNING;
  const C = T[sm.kind];
  const t = sm.t;
  const lx = sm.fwdZ;
  const lz = -sm.fwdX;
  let tvx = 0;
  let tvz = 0;
  let faceX = sm.fwdX;
  let faceZ = sm.fwdZ;
  let accel = 30;
  let turnRate = 15;

  if (sm.kind === 'stepover') {
    if (t < C.feintEnd) {
      const v = sm.v0 * C.feintSpeed;
      tvx = sm.fwdX * v;
      tvz = sm.fwdZ * v;
      accel = 22;
    } else {
      tvx = sm.dirX * C.burstSpeed;
      tvz = sm.dirZ * C.burstSpeed;
      faceX = sm.dirX;
      faceZ = sm.dirZ;
      accel = 42;
      turnRate = 18;
    }
  } else if (sm.kind === 'roulette') {
    // sideways velocity profile A*sin(pi t / dur) integrates to sideShift over the move
    const A = (C.sideShift * Math.PI) / (2 * C.dur);
    const lat = A * Math.sin((Math.PI * clamp(t, 0, C.dur)) / C.dur) * sm.side;
    const fwd = C.speed + (C.exitSpeed - C.speed) * clamp(t / C.dur, 0, 1);
    tvx = sm.fwdX * fwd + lx * lat;
    tvz = sm.fwdZ * fwd + lz * lat;
    faceX = tvx;
    faceZ = tvz;
    accel = 26;
  } else {
    // drag-back
    if (t < C.pullEnd) {
      tvx = -sm.fwdX * C.pullSpeed;
      tvz = -sm.fwdZ * C.pullSpeed;
      accel = 34;
      turnRate = 4; // keep facing the ball / the defender while pulling it back
    } else {
      const ramp = clamp((t - C.pullEnd) / Math.max(0.05, C.dur - C.pullEnd), 0, 1);
      const v = C.exitSpeed * (0.35 + 0.65 * ramp);
      tvx = sm.dirX * v;
      tvz = sm.dirZ * v;
      faceX = sm.dirX;
      faceZ = sm.dirZ;
      accel = 28;
      turnRate = 16;
    }
  }

  const blend = 1 - Math.exp(-accel * dt);
  player.vel.x += (tvx - player.vel.x) * blend;
  player.vel.z += (tvz - player.vel.z) * blend;
  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  player.speed = Math.hypot(player.vel.x, player.vel.z);
  player.yaw = lerpAngle(player.yaw, yawFromDir(faceX, faceZ, player.yaw), 1 - Math.exp(-turnRate * dt));
  if (player.kickTimer <= 0) player.animState = player.speed < 0.5 ? 'idle' : 'run';
  return true;
}

/**
 * Human carrier: start a move on the skill button, then run it. actions.skillDir (world XZ, from a
 * right-stick flick) wins over the move stick. Returns true while a move owns the movement.
 */
export function updateUserSkillMove(engine, player, move, actions, dt) {
  if (actions?.skillPressed && player.hasBall && !player.skillMove) {
    const dir = actions.skillDir || (move?.active ? move : null);
    startSkillMove(engine, player, dir);
  }
  return stepSkillMove(engine, player, dt);
}

/** Per-frame timers for every player (MatchEngine._tickPlayerTimers). */
export function tickSkillMove(player, dt) {
  const sm = player.skillMove;
  if (sm) {
    sm.t += dt;
    if (sm.t >= sm.dur) player.skillMove = null;
  }
  const cd = player.skillCd;
  if (cd) {
    for (const k of KINDS) if (cd[k] > 0) cd[k] = Math.max(0, cd[k] - dt);
    if (cd.lock > 0) cd.lock = Math.max(0, cd.lock - dt);
  }
}

/** Snapshot field for the renderer / debugging. */
export function skillMoveSnapshot(player) {
  const sm = player.skillMove;
  return sm ? { kind: sm.kind, t: sm.t, dur: sm.dur, side: sm.side } : null;
}
