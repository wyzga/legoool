// Skill moves / feints (zwody) for the human-controlled ball carrier.
//
// Trigger: R (keyboard) / right-stick flick (pad) / ZWÓD (touch) while dribbling. The direction (move
// stick, or the flick itself) relative to where the player faces picks the move:
//   - sideways             -> PRZERZUTKA (step-over): feint over the ball, then a quick burst that way;
//   - forward / no stick   -> RULETA (Marseille roulette): spin past the man in front, curling away from him;
//   - backward             -> COFNIĘCIE (drag-back): stop, pull the ball back with the sole, turn away.
// Holding sprint switches to the flashy moves:
//   - sprint + sideways    -> ELASTICO: the outside of the boot shows the ball one way, snaps it back the other;
//   - sprint + forward     -> TĘCZA (rainbow flick): the heel flicks the ball up behind, over his own head and the
//                             defender's, and he runs round the man to meet it (the ball is his while it flies:
//                             ball.reservedFor / reservedTimer, nobody else can pick it up);
//   - sprint + backward    -> drag-back, as without sprint.
// Every move costs a little stamina, has its own cooldown and gives a short steal immunity
// (player.stealImmuneTimer: tackles / body contact cannot take the ball and the AI holds its lunge),
// so it beats a defender who commits at the right moment, but a mistimed one just burns the window.
// The engine moves the player during the move (stepSkillMove); playerMesh.js poses it from the
// snapshot field `skillMove: { kind, t, dur, side }` (AMP FUTBOL: the same moves, on the one leg and the
// crutches, scene/ampSkills.js).

import { clamp, launchBall, GRAVITY, AIR_DRAG } from './physics.js';
import { lerpAngle, yawFromDir } from './ai.js';
import { TRAIT_TUNING } from './traits.js';

export const SKILL_MOVE_TUNING = Object.freeze({
  MIN_STAMINA: 0.1, // too tired: no move
  GLOBAL_LOCK: 0.3, // after a move ends, no other move for this long (plus the per-move cooldown)
  // Direction classification (dot products with the player's facing)
  BACK_DOT: -0.42, // forward component below this = drag-back
  SIDE_DOT: 0.5, // |sideways component| above this = step-over
  // Wrong-footing: the nearest opponent in front within WRONG_FOOT_RANGE (not already lunging) buys the
  // feint with chance kind.wrongFoot * (WRONG_FOOT_AI_K - aiTackleChance * WRONG_FOOT_AI_READ) (+ pace edge)
  // and stumbles for WRONG_FOOT_STUN s; otherwise he reads it and stays on his feet. The man who bought it
  // is out of the duel for WRONG_FOOT_OUT s from the start of the move (no lunge, cannot take the ball off
  // the carrier: player.feintedTimer), and the carrier's steal immunity runs BEAT_IMMUNE s longer.
  WRONG_FOOT_RANGE: 3.3,
  WRONG_FOOT_STUN: 0.55,
  WRONG_FOOT_OUT: 1.3,
  BEAT_IMMUNE: 0.25,
  WRONG_FOOT_AI_K: 1.9,
  WRONG_FOOT_AI_READ: 0.8,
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
  elastico: {
    dur: 0.5,
    cooldown: 1.2,
    stamina: 0.08,
    immune: 0.58,
    fakeEnd: 0.1, // outside of the boot pushes the ball AWAY from the move side...
    snapEnd: 0.18, // ...the inside snaps it back; then the burst
    fakeLat: 3.6, // sideways speed of the fake (opposite side)
    fakeFwd: 0.55, // x entry speed, forward, during fake + snap
    burstSpeed: 12.6,
    burstFwd: 0.55,
    wrongFoot: 0.62,
  },
  rainbow: {
    dur: 1.25, // upper bound; the real length is set at the flick (flight time) and the move ends on the catch
    cooldown: 2.4,
    stamina: 0.12,
    immune: 0.24, // until the flick; again for catchImmune s after he meets the ball
    catchImmune: 0.4,
    flickAt: 0.2, // rolls the ball up the back of the standing leg, then the heel flicks it
    rollSpeed: 0.8, // x entry speed while setting it up
    holdBack: -0.4, // during the set-up the ball rolls back between his feet to here (m along his facing)...
    launchY: 0.62, // ...and the heel flicks it from there at this height...
    catchY: 1.1, // ...and is met when it drops back to this height
    flightT: 0.86, // s from the flick to the catch height (sets vy; apex ~3 m, over the defender's head)
    dist: 6.6, // m from the flick point to the catch point (sets the horizontal speed)
    runMin: 6.5, // his run to the catch point (speed = what is left / time left, clamped)
    runMax: 10.5,
    runEarly: 0.12, // s: he aims to be there this much before the ball
    laneClear: 1.9, // m: an opponent closer than this to his running line is run round
    reserveExtra: 0.4, // the ball stays his this long after it should have reached the catch height
    wrongFoot: 0.8,
    wrongFootStun: 0.6, // the defender stands there looking up
  },
  // ZAMACH-ZMYŁKA (fake shot, startFakeShot): the shot is being charged, pass pressed in the first
  // FAKE_SHOT_WINDOW s: the leg swings through the air, the sole drags the ball aside, he bursts that way
  fakeshot: {
    dur: 0.46,
    cooldown: 1.1,
    stamina: 0.05,
    immune: 0.5,
    swingEnd: 0.16, // the swing through the air (he slows right down: planted for the strike)...
    swingSpeed: 0.3, // x entry speed
    dragEnd: 0.27, // ...the sole pulls the ball across...
    dragSpeed: 4.2,
    burstSpeed: 11.2, // ...and he is gone
    burstFwd: 0.38,
    wrongFoot: 0.6,
    wrongFootStun: 0.7, // the blocker goes to ground on an empty slide
    gkWrongFoot: 0.42, // the keeper within FAKE_SHOT_GK_RANGE: he sets / goes down early
    gkFreeze: 0.42, // s rooted (p.fakedTimer, ai.js updateGoalkeeperAI)
  },
  FAKE_SHOT_WINDOW: 0.45, // s of the shot charge in which a pass press turns it into the fake
  FAKE_SHOT_OPP_RANGE: 5.2, // an outfielder this close (in front of him or beside him) to sell it to...
  FAKE_SHOT_OPP_FRONT: -0.2, // (forward component of the direction to him, cos)
  FAKE_SHOT_GK_RANGE: 11, // ...or the keeper this close
});

const KINDS = ['stepover', 'roulette', 'dragback', 'elastico', 'rainbow', 'fakeshot'];

function cooldowns(p) {
  if (!p.skillCd) p.skillCd = { stepover: 0, roulette: 0, dragback: 0, elastico: 0, rainbow: 0, fakeshot: 0, lock: 0 };
  return p.skillCd;
}

/**
 * Which move a direction asks for (world XZ dir, may be null). sprint = the sprint button is held (elastico /
 * rainbow instead of step-over / roulette). Returns { kind, side, lat, fwd, dx, dz }.
 */
export function classifySkillMove(player, dir, sprint = false) {
  const T = SKILL_MOVE_TUNING;
  const fx = Math.sin(player.yaw);
  const fz = Math.cos(player.yaw);
  const len = dir ? Math.hypot(dir.x, dir.z) : 0;
  if (len < 0.2) return { kind: sprint ? 'rainbow' : 'roulette', side: 0, lat: 0, fwd: 1, dx: fx, dz: fz };
  const dx = dir.x / len;
  const dz = dir.z / len;
  const fwd = dx * fx + dz * fz;
  const lat = dx * fz - dz * fx; // + = player's left
  if (fwd < T.BACK_DOT) return { kind: 'dragback', side: Math.abs(lat) > 0.3 ? Math.sign(lat) : 0, lat, fwd, dx, dz };
  if (Math.abs(lat) > T.SIDE_DOT) return { kind: sprint ? 'elastico' : 'stepover', side: Math.sign(lat), lat, fwd, dx, dz };
  return { kind: sprint ? 'rainbow' : 'roulette', side: Math.abs(lat) > 0.2 ? Math.sign(lat) : 0, lat, fwd, dx, dz };
}

/**
 * Where a free ball (no curve / wind) drops through height y on the way down: { x, z, t } or null.
 * Same integration as stepBallPhysics (gravity, horizontal drag, half drag on vy).
 */
export function predictBallDrop(ball, y) {
  const h = 1 / 120;
  let px = ball.pos.x;
  let py = ball.pos.y;
  let pz = ball.pos.z;
  let vx = ball.vel.x;
  let vy = ball.vel.y;
  let vz = ball.vel.z;
  const air = Math.exp(-AIR_DRAG * h);
  const airY = Math.exp(-AIR_DRAG * 0.5 * h);
  for (let i = 1; i <= 360; i++) {
    vy += GRAVITY * h;
    vx *= air;
    vz *= air;
    vy *= airY;
    px += vx * h;
    py += vy * h;
    pz += vz * h;
    if (vy < 0 && py <= y) return { x: px, z: pz, t: i * h };
  }
  return null;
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
export function startSkillMove(engine, player, dir, sprint = false) {
  const T = SKILL_MOVE_TUNING;
  if (!player || player.isGK || !player.hasBall || player.skillMove) return null;
  if (player.stunTimer > 0 || player.tackleTimer > 0 || player.kickTimer > 0) return null;
  if (player.stamina < T.MIN_STAMINA) return null;
  const cd = cooldowns(player);
  if (cd.lock > 0) return null;
  const pick = classifySkillMove(player, dir, sprint);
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
  if (pick.kind === 'stepover' || pick.kind === 'elastico') {
    dirX = lx * side + fx * C.burstFwd;
    dirZ = lz * side + fz * C.burstFwd;
  } else if (pick.kind === 'rainbow') {
    // over the man, along the stick when it points ahead (else straight on)
    if (pick.fwd > 0.3) {
      dirX = pick.dx;
      dirZ = pick.dz;
    }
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
  const drybler = player.trait === 'drybler'; // cechy gwiazd (traits.js): cheaper, quicker zwody
  player.stamina = clamp(player.stamina - C.stamina * (drybler ? TRAIT_TUNING.DRYBLER_STAMINA_MULT : 1), 0, 1);
  cd[pick.kind] = C.dur + C.cooldown * (drybler ? TRAIT_TUNING.DRYBLER_COOLDOWN_MULT : 1);
  cd.lock = C.dur + T.GLOBAL_LOCK;

  // The man in front may buy it (wrong-footed: a short stumble) or read it
  let beat = null;
  let read = null;
  const opp = nearestOpponent(engine, player);
  if (opp && opp.dist < T.WRONG_FOOT_RANGE && opp.fwd > -0.3 && opp.p.tackleTimer <= 0 && opp.p.stunTimer <= 0) {
    const aiChance = engine.difficulty?.aiTackleChance ?? 0.72;
    const paceEdge = ((player.stats?.pac ?? 75) - (opp.p.stats?.def ?? 75)) * T.WRONG_FOOT_PACE_K;
    const pBeat = clamp(
      C.wrongFoot * (T.WRONG_FOOT_AI_K - aiChance * T.WRONG_FOOT_AI_READ) + paceEdge + (drybler ? TRAIT_TUNING.DRYBLER_BEAT_BONUS : 0),
      0.1,
      0.9
    );
    if (Math.random() < pBeat) {
      opp.p.stunTimer = Math.max(opp.p.stunTimer || 0, C.wrongFootStun ?? T.WRONG_FOOT_STUN);
      opp.p.feintedTimer = Math.max(opp.p.feintedTimer || 0, T.WRONG_FOOT_OUT);
      opp.p.tackleCooldown = Math.max(opp.p.tackleCooldown || 0, T.WRONG_FOOT_OUT);
      player.stealImmuneTimer += T.BEAT_IMMUNE;
      beat = opp.p.id;
    } else {
      read = opp.p.id;
    }
  }
  player.skillMove.beatId = beat;
  player.skillMove.readId = read; // rainbow: this defender may still block the flick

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
 * ZAMACH-ZMYŁKA: is there anybody to sell a fake shot to? An outfielder close in front of / beside the
 * carrier (FAKE_SHOT_OPP_RANGE), or the keeper within FAKE_SHOT_GK_RANGE. Without one, a pass press while
 * charging stays the pass it always was.
 */
export function fakeShotAudience(engine, player) {
  const T = SKILL_MOVE_TUNING;
  const fx = Math.sin(player.yaw);
  const fz = Math.cos(player.yaw);
  const out = { opps: [], gk: null };
  for (const o of engine.players) {
    if (o.team === player.team || o.offPitch || o.sentOff) continue;
    const ox = o.pos.x - player.pos.x;
    const oz = o.pos.z - player.pos.z;
    const d = Math.hypot(ox, oz);
    if (o.isGK && !o.keeperUp) {
      if (d <= T.FAKE_SHOT_GK_RANGE && !o.hasBall && !(o.diveTimer > 0) && !(o.gkDownTimer > 0)) out.gk = { p: o, dist: d };
      continue;
    }
    if (d > T.FAKE_SHOT_OPP_RANGE) continue;
    if (d > 0.01 && (ox * fx + oz * fz) / d < T.FAKE_SHOT_OPP_FRONT) continue; // behind him: not looking at the strike
    out.opps.push({ p: o, dist: d, lat: ox * fz - oz * fx });
  }
  out.opps.sort((a, b) => a.dist - b.dist);
  return out;
}

/**
 * ZAMACH-ZMYŁKA (fake shot): the human charging a shot presses pass in its first FAKE_SHOT_WINDOW s (always a
 * fake, with or without anybody near; the men in range are the ones who can buy it). The strike is cancelled, the leg swings through the air, the sole
 * drags the ball aside and he bursts that way (the stick's side, else away from the nearest man). The men
 * who threw themselves at the shot may buy it: an outfielder goes down on an empty slide (stun + out of the
 * duel, as a zwód), the keeper is rooted for a moment (p.fakedTimer). Returns true when it happened (too
 * tired, on cooldown, a move already running: false, the press stays a pass).
 */
export function startFakeShot(engine, player, move = null) {
  const T = SKILL_MOVE_TUNING;
  const C = T.fakeshot;
  if (!player || player.isGK || !player.hasBall || player.skillMove) return false;
  if (player.stunTimer > 0 || player.tackleTimer > 0 || player.kickTimer > 0) return false;
  if (player.stamina < T.MIN_STAMINA) return false;
  const cd = cooldowns(player);
  if (cd.fakeshot > 0) return false;
  const aud = fakeShotAudience(engine, player); // (may be empty: the fake still happens, nobody buys it)

  const fx = Math.sin(player.yaw);
  const fz = Math.cos(player.yaw);
  const lx = fz;
  const lz = -fx;
  // the drag goes the way he is steering (the stick's sideways part), else away from the nearest blocker
  let side = 0;
  if (move?.active) {
    const lat = move.x * lx + move.z * lz;
    if (Math.abs(lat) > 0.25) side = Math.sign(lat);
  }
  if (!side) {
    const near = aud.opps[0];
    side = near && Math.abs(near.lat) > 0.05 ? -Math.sign(near.lat) : player.pos.z * lz > 0 ? -1 : 1;
  }
  const dirX = lx * side + fx * C.burstFwd;
  const dirZ = lz * side + fz * C.burstFwd;
  const dl = Math.hypot(dirX, dirZ) || 1;
  player.skillMove = {
    kind: 'fakeshot',
    t: 0,
    dur: C.dur,
    side,
    fwdX: fx,
    fwdZ: fz,
    dirX: dirX / dl,
    dirZ: dirZ / dl,
    v0: Math.max(3, player.speed || 0),
  };
  player.stealImmuneTimer = Math.max(player.stealImmuneTimer || 0, C.immune);
  const drybler = player.trait === 'drybler';
  player.stamina = clamp(player.stamina - C.stamina * (drybler ? TRAIT_TUNING.DRYBLER_STAMINA_MULT : 1), 0, 1);
  cd.fakeshot = C.dur + C.cooldown;
  cd.lock = C.dur + T.GLOBAL_LOCK;

  const aiChance = engine.difficulty?.aiTackleChance ?? 0.72;
  const read = T.WRONG_FOOT_AI_K - aiChance * T.WRONG_FOOT_AI_READ;
  // every blocker in range rolls (the nearest first); the first one who buys it is the event's beatId
  let beat = null;
  for (const o of aud.opps) {
    const q = o.p;
    if (q.tackleTimer > 0 || q.stunTimer > 0) continue;
    const paceEdge = ((player.stats?.pac ?? 75) - (q.stats?.def ?? 75)) * T.WRONG_FOOT_PACE_K;
    const pBeat = clamp(C.wrongFoot * read + paceEdge + (drybler ? TRAIT_TUNING.DRYBLER_BEAT_BONUS : 0), 0.1, 0.88);
    if (Math.random() < pBeat) {
      q.stunTimer = Math.max(q.stunTimer || 0, C.wrongFootStun);
      q.feintedTimer = Math.max(q.feintedTimer || 0, T.WRONG_FOOT_OUT);
      q.tackleCooldown = Math.max(q.tackleCooldown || 0, T.WRONG_FOOT_OUT);
      if (beat == null) beat = q.id;
      player.stealImmuneTimer = Math.max(player.stealImmuneTimer, C.immune + T.BEAT_IMMUNE);
    }
  }
  let gkBeat = null;
  if (aud.gk) {
    const gk = aud.gk.p;
    const gkK = clamp(((gk.stats?.gk ?? 78) - 60) / 35, 0, 1); // a better keeper reads it more often
    const pGk = clamp(C.gkWrongFoot * read * (1.15 - 0.45 * gkK), 0.08, 0.7);
    if (Math.random() < pGk) {
      gk.fakedTimer = Math.max(gk.fakedTimer || 0, C.gkFreeze);
      gkBeat = gk.id;
    }
  }
  player.skillMove.beatId = beat;

  engine._emitEvent({
    type: 'skill_move',
    kind: 'fakeshot',
    beatId: beat ?? gkBeat, // (doping, SUPER stars: somebody bought it)
    blockerId: beat, // the outfielder on his empty slide (playerMesh pratfall)
    gkId: gkBeat, // the keeper rooted to the spot
    team: player.team,
    playerId: player.id,
    side,
    pos: { ...player.pos },
  });
  return true;
}

/**
 * Scripted movement while a move runs (replaces the stick movement that frame).
 * Returns true while the move owns the player's movement.
 */
export function stepSkillMove(engine, player, dt) {
  const sm = player.skillMove;
  if (!sm) return false;
  if (sm.kind === 'dummy') return false; // PUŚĆ! (letItRun.js): only a pose, he runs as before
  const flying = sm.kind === 'rainbow' && sm.launched;
  if ((!player.hasBall && !flying) || player.stunTimer > 0 || player.tackleTimer > 0) {
    endSkillMove(engine, player);
    return false;
  }
  const T = SKILL_MOVE_TUNING;
  const C = T[sm.kind];
  if (sm.kind === 'rainbow') return stepRainbow(engine, player, sm, C, dt);
  const t = sm.t;
  const lx = sm.fwdZ;
  const lz = -sm.fwdX;
  let tvx = 0;
  let tvz = 0;
  let faceX = sm.fwdX;
  let faceZ = sm.fwdZ;
  let accel = 30;
  let turnRate = 15;

  if (sm.kind === 'fakeshot') {
    // the swing through the air (planted), the sole drags it across, then the burst the same way
    if (t < C.swingEnd) {
      const v = sm.v0 * C.swingSpeed;
      tvx = sm.fwdX * v;
      tvz = sm.fwdZ * v;
      accel = 26;
      turnRate = 3;
    } else if (t < C.dragEnd) {
      tvx = (lx * sm.side * 0.9 + sm.fwdX * 0.2) * C.dragSpeed;
      tvz = (lz * sm.side * 0.9 + sm.fwdZ * 0.2) * C.dragSpeed;
      accel = 38;
      turnRate = 6;
    } else {
      tvx = sm.dirX * C.burstSpeed;
      tvz = sm.dirZ * C.burstSpeed;
      faceX = sm.dirX;
      faceZ = sm.dirZ;
      accel = 44;
      turnRate = 16;
    }
  } else if (sm.kind === 'stepover') {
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
  } else if (sm.kind === 'elastico') {
    // outside of the boot: ball (and body) shown to the other side, inside snaps it back, then away
    const vf = sm.v0 * C.fakeFwd;
    if (t < C.fakeEnd) {
      tvx = sm.fwdX * vf - lx * C.fakeLat * sm.side;
      tvz = sm.fwdZ * vf - lz * C.fakeLat * sm.side;
      accel = 30;
      turnRate = 3; // the hips stay square: the fake is in the feet
    } else if (t < C.snapEnd) {
      tvx = sm.fwdX * vf + lx * C.fakeLat * 0.6 * sm.side;
      tvz = sm.fwdZ * vf + lz * C.fakeLat * 0.6 * sm.side;
      accel = 46;
      turnRate = 6;
    } else {
      tvx = sm.dirX * C.burstSpeed;
      tvz = sm.dirZ * C.burstSpeed;
      faceX = sm.dirX;
      faceZ = sm.dirZ;
      accel = 44;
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

  drive(player, tvx, tvz, faceX, faceZ, accel, turnRate, dt);
  return true;
}

function drive(player, tvx, tvz, faceX, faceZ, accel, turnRate, dt) {
  const blend = 1 - Math.exp(-accel * dt);
  player.vel.x += (tvx - player.vel.x) * blend;
  player.vel.z += (tvz - player.vel.z) * blend;
  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  player.speed = Math.hypot(player.vel.x, player.vel.z);
  player.yaw = lerpAngle(player.yaw, yawFromDir(faceX, faceZ, player.yaw), 1 - Math.exp(-turnRate * dt));
  if (player.kickTimer <= 0) player.animState = player.speed < 0.5 ? 'idle' : 'run';
}

/** Stop a running move; a rainbow in flight gives up its claim on the ball. */
function endSkillMove(engine, player) {
  const sm = player.skillMove;
  player.skillMove = null;
  player.dribbleHold = null;
  const ball = engine?.ball;
  if (sm?.kind === 'rainbow' && ball && ball.reservedFor === player.id) {
    ball.reservedFor = null;
    ball.reservedTimer = 0;
    ball.reservedAlt = null;
  }
}

/**
 * Tęcza: set the ball up (slowing down, ball at his feet), heel-flick it over both heads at flickAt, then run
 * round the defender to where it drops. Ends when he meets the ball (or someone else gets it / time runs out).
 */
function stepRainbow(engine, player, sm, C, dt) {
  const ball = engine.ball;
  if (!sm.launched) {
    if (sm.t < C.flickAt) {
      const u = clamp(sm.t / C.flickAt, 0, 1);
      player.dribbleHold = { fwd: 0.9 + (C.holdBack - 0.9) * u, y: 0.44 + (C.launchY - 0.44) * u * u };
      const v = sm.v0 * C.rollSpeed;
      drive(player, sm.dirX * v, sm.dirZ * v, sm.dirX, sm.dirZ, 24, 14, dt);
      return true;
    }
    // The flick: vy so the ball drops back to catchY after ~flightT, horizontal speed so it lands dist ahead
    const T = C.flightT;
    const vy = (C.catchY - C.launchY + 0.5 * -GRAVITY * T * T) / T;
    const k = AIR_DRAG;
    const startOffset = C.holdBack;
    player.dribbleHold = null;
    const vh = ((C.dist - startOffset) * k) / (1 - Math.exp(-k * T));
    player.hasBall = false;
    player.yaw = yawFromDir(sm.dirX, sm.dirZ, player.yaw);
    launchBall(ball, player, sm.dirX * vh, vy, sm.dirZ * vh, { isShot: false, pickupCooldown: 0.3, startOffset });
    ball.pos.y = C.launchY;
    const drop = predictBallDrop(ball, C.catchY);
    const flight = drop ? drop.t : T;
    ball.reservedFor = player.id;
    ball.reservedTimer = flight + C.reserveExtra;
    // Nobody else may touch it while it flies, except a defender who read it (did not buy the feint): he can
    // block the flick or race for the drop on equal terms (no receiver reach bonus then, matchEngine pickup)
    ball.reservedAlt = sm.readId ?? null;
    sm.launched = true;
    sm.landT = sm.t + flight;
    sm.dur = Math.min(C.dur, sm.landT + 0.3);
    sm.tx = drop ? drop.x : player.pos.x + sm.dirX * C.dist;
    sm.tz = drop ? drop.z : player.pos.z + sm.dirZ * C.dist;
  }

  if (player.hasBall) {
    // Met it: a moment of protection, then normal control again
    player.stealImmuneTimer = Math.max(player.stealImmuneTimer || 0, C.catchImmune);
    endSkillMove(engine, player);
    return false;
  }
  if (ball.ownerId && ball.ownerId !== player.id) {
    endSkillMove(engine, player);
    return false;
  }
  // Run to where it drops (re-aimed every frame), round the man rather than through him
  if (ball.ownerId == null && ball.pos.y > C.catchY && ball.vel.y > -30) {
    const d = predictBallDrop(ball, C.catchY);
    if (d) {
      sm.tx = d.x;
      sm.tz = d.z;
    }
  }
  let ox = sm.tx - player.pos.x;
  let oz = sm.tz - player.pos.z;
  const dist = Math.hypot(ox, oz);
  const left = Math.max(0.08, sm.landT - C.runEarly - sm.t);
  const v = dist < 0.25 ? 0 : clamp(dist / left, C.runMin, C.runMax);
  if (dist > 0.01) {
    ox /= dist;
    oz /= dist;
  } else {
    ox = sm.dirX;
    oz = sm.dirZ;
  }
  // Round the man, not through him (bodies collide at ~1.55 m): sidestep anyone in the running lane
  let ax = 0;
  let az = 0;
  for (const o of engine.players) {
    if (o.team === player.team || o.isGK) continue;
    const rx = o.pos.x - player.pos.x;
    const rz = o.pos.z - player.pos.z;
    const along = rx * ox + rz * oz;
    if (along < -0.3 || along > Math.min(3.4, dist + 0.6)) continue;
    const lat = rx * oz - rz * ox; // + = opponent on my right of the lane
    const clear = C.laneClear - Math.abs(lat);
    if (clear <= 0) continue;
    const away = Math.abs(lat) > 0.15 ? -Math.sign(lat) : -sm.side;
    const w = clear * (1 - Math.max(0, along) / 3.6) * 1.5;
    ax += oz * away * w;
    az += -ox * away * w;
  }
  if (ax || az) {
    ox += ax;
    oz += az;
    const l = Math.hypot(ox, oz) || 1;
    ox /= l;
    oz /= l;
  }
  drive(player, ox * v, oz * v, sm.dirX, sm.dirZ, 30, 10, dt);
  return true;
}

/**
 * Human carrier: start a move on the skill button, then run it. actions.skillDir (world XZ, from a
 * right-stick flick) wins over the move stick. Returns true while a move owns the movement.
 */
export function updateUserSkillMove(engine, player, move, actions, dt, sprint = false) {
  if (actions?.skillPressed && player.hasBall && !player.skillMove) {
    const dir = actions.skillDir || (move?.active ? move : null);
    startSkillMove(engine, player, dir, sprint);
  }
  return stepSkillMove(engine, player, dt);
}

/** True while a rainbow flick is in the air (the player owns his movement but has no ball). */
export function isRainbowFlying(player) {
  return Boolean(player?.skillMove?.kind === 'rainbow' && player.skillMove.launched);
}

/** Per-frame timers for every player (MatchEngine._tickPlayerTimers). */
export function tickSkillMove(player, dt) {
  const sm = player.skillMove;
  if (sm) {
    sm.t += dt;
    if (sm.t >= sm.dur) player.skillMove = null; // a rainbow's claim on the ball runs out on its own (reservedTimer)
  }
  if (player.dribbleHold && player.skillMove?.kind !== 'rainbow') player.dribbleHold = null;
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
