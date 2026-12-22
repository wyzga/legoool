// SKRZYNKA „?” (ROZWAŁKA, mayhem.js): a yellow crate that falls often and rolls what its taker gets: good for his
// side, bad for it, or (rarely) something for both. A second of roulette over his head, then it happens:
//
//   good   turbo        the side runs faster (the ordinary turbo)
//          bomb         the super shot is ready
//          keeper       BRAMKARZ OLBRZYM: the side's keeper grows and fills the goal mouth; the ball comes off him
//          hammer       bricks out of the rivals' wall
//   bad    slug         ŚLIMAK: the side runs slower
//          boom         BUM: the crate goes off and its taker is blown off his feet
//          mini         MIKRUS: the taker shrinks, is slower, and any rival who touches him puts him down
//          reverse      NA ODWRÓT: the side's controls work the wrong way round (the computer's men moonwalk)
//          sabotage     bricks out of the side's own wall
//   both   cube         KLOCEK: the ball is a cube and bounces wherever it likes
//          blackout     AWARIA PRĄDU: the floodlights go out
//
// mayhem.js owns the crate (spawning it, who takes it) and hands over here (startRoll, stepMystery,
// endMystery, mysterySnapshot). The effects live in engine.mayhem.myst; a player's size in p.mayhemScale
// (getState: players[].scale). Nothing here is used outside ROZWAŁKA.
import { PITCH, BALL_RADIUS } from './constants.js';
import { ownGoalX } from './sides.js';
import { setBallTouch } from './physics.js';

export const MYSTERY = Object.freeze({
  FIRST_SEC: 6, // the first one falls this long after the kickoff...
  GAP_MIN: 8, // ...then this long after the last one was taken (or lay there unwanted)
  GAP_MAX: 10,
  ROLL_SEC: 1, // the roulette
  // [kind, weight, 'good' | 'bad' | 'both'] - about 60 % good for the taker, 40 % bad, both now and then
  KINDS: Object.freeze([
    ['turbo', 14, 'good'],
    ['bomb', 14, 'good'],
    ['keeper', 14, 'good'],
    ['hammer', 14, 'good'],
    ['slug', 7.4, 'bad'],
    ['boom', 7.4, 'bad'],
    ['mini', 7.4, 'bad'],
    ['reverse', 7.4, 'bad'],
    ['sabotage', 7.4, 'bad'],
    ['cube', 3.5, 'both'],
    ['blackout', 3.5, 'both'],
  ]),
  SABOTAGE_BRICKS: 5,
  KEEPER_SEC: 8,
  KEEPER_SCALE: 1.75,
  KEEPER_R: 1.7, // the ball comes off him this far from his middle...
  KEEPER_H: 3.4, // ...up to this height
  KEEPER_BOUNCE: 0.45,
  SLUG_SEC: 6,
  SLUG_MULT: 0.6,
  MINI_SEC: 8,
  MINI_SCALE: 0.55,
  MINI_MULT: 0.85,
  MINI_TOUCH: 1.75, // a rival this near puts him down (bodies are held 1.55 apart).
  MINI_STUN: 0.8,
  MINI_SAFE_SEC: 1.6, // ...and then he has this long to get up and away
  BOOM_STUN: 1.5,
  BOOM_FLING: 8,
  REVERSE_SEC: 5,
  CUBE_SEC: 8,
  CUBE_TURN: 0.9, // a bounce turns it by up to this (rad, either way)...
  CUBE_HOP: Object.freeze([2.5, 6]), // ...and throws it up this fast
  CUBE_TUMBLE: Object.freeze([0.35, 0.7]), // rolling, it trips over a corner this often (s)
  BLACKOUT_SEC: 5,
});

const rand = (a, b) => a + Math.random() * (b - a);
const other = (team) => (team === 'red' ? 'blue' : 'red');

export function createMystery() {
  return {
    t: MYSTERY.FIRST_SEC, // until the next „?” falls
    roll: null, // { id, playerId, team, t, kind }
    slug: { red: 0, blue: 0 },
    reverse: { red: 0, blue: 0 },
    keeper: { red: 0, blue: 0 },
    mini: null, // { id, team, t, safe }
    cube: 0,
    cubeVy: 0, // the ball's last vy (to tell a bounce)
    cubeT: 0, // until it trips over a corner again
    blackout: 0,
    seq: 0,
  };
}

export function pickMystery() {
  let u = Math.random() * MYSTERY.KINDS.reduce((a, k) => a + k[1], 0);
  for (const [kind, w] of MYSTERY.KINDS) {
    u -= w;
    if (u <= 0) return kind;
  }
  return MYSTERY.KINDS[0][0];
}

export const mysteryTone = (kind) => MYSTERY.KINDS.find((k) => k[0] === kind)?.[2] || 'good';

/** The taker of a „?” crate: the roulette starts (the result is drawn now, told when it stops). */
export function startRoll(engine, player, api, kind = null) {
  const my = engine.mayhem.myst;
  if (my.roll) applyRoll(engine, api); // (a second one before the first stopped: that one lands at once)
  my.roll = { id: ++my.seq, playerId: player.id, team: player.team, t: MYSTERY.ROLL_SEC, kind: kind || pickMystery() };
}

function applyRoll(engine, api) {
  const m = engine.mayhem;
  const my = m.myst;
  const roll = my.roll;
  if (!roll) return;
  my.roll = null;
  const { team, kind } = roll;
  const foe = other(team);
  const player = engine.players.find((p) => p.id === roll.playerId) || null;
  if (kind === 'turbo') {
    m.turbo[team] = api.turboSec;
  } else if (kind === 'bomb') {
    m.meter[team] = 1;
  } else if (kind === 'keeper') {
    const gk = engine.players.find((p) => p.team === team && p.isGK);
    if (gk) {
      my.keeper[team] = MYSTERY.KEEPER_SEC;
      gk.mayhemScale = MYSTERY.KEEPER_SCALE;
    }
  } else if (kind === 'hammer') {
    api.hammerWall(engine, foe, team);
  } else if (kind === 'sabotage') {
    api.hammerWall(engine, team, foe, MYSTERY.SABOTAGE_BRICKS);
  } else if (kind === 'slug') {
    my.slug[team] = MYSTERY.SLUG_SEC;
  } else if (kind === 'boom') {
    if (player) {
      // (from a step behind him, so he flies forward)
      api.floorPlayer(engine, player, player.pos.x - Math.sin(player.yaw), player.pos.z - Math.cos(player.yaw), MYSTERY.BOOM_STUN, MYSTERY.BOOM_FLING);
      engine._requestShake?.(0.8);
    }
  } else if (kind === 'mini') {
    endMini(engine);
    if (player && !player.mayhemGiant) {
      my.mini = { id: player.id, team, t: MYSTERY.MINI_SEC, safe: 0.5 };
      player.mayhemScale = MYSTERY.MINI_SCALE;
    }
  } else if (kind === 'reverse') {
    my.reverse[team] = MYSTERY.REVERSE_SEC;
  } else if (kind === 'cube') {
    my.cube = MYSTERY.CUBE_SEC;
    my.cubeVy = 0;
    my.cubeT = 0.2;
  } else if (kind === 'blackout') {
    my.blackout = MYSTERY.BLACKOUT_SEC;
  }
  const pos = player ? { x: player.pos.x, y: 0, z: player.pos.z } : { x: 0, y: 0, z: 0 };
  api.emit(engine, { type: 'mayhem_mystery', id: roll.id, kind, tone: mysteryTone(kind), team, playerId: roll.playerId, pos });
}

function endMini(engine) {
  const my = engine.mayhem.myst;
  if (!my.mini) return;
  const p = find(engine, my.mini.id);
  if (p) p.mayhemScale = 1;
  my.mini = null;
}

function endKeeper(engine, team) {
  const my = engine.mayhem.myst;
  my.keeper[team] = 0;
  for (const p of [...engine.players, ...engine.sentOff]) if (p.team === team && p.isGK && p.mayhemScale > 1) p.mayhemScale = 1;
}

const find = (engine, id) => engine.players.find((p) => p.id === id) || engine.sentOff.find((p) => p.id === id);

/** A goal / a restart / the end: every „?” effect is over (a roulette still running comes to nothing). */
export function endMystery(engine) {
  const my = engine.mayhem?.myst;
  if (!my) return;
  my.roll = null;
  for (const t of ['red', 'blue']) {
    my.slug[t] = 0;
    my.reverse[t] = 0;
    endKeeper(engine, t);
  }
  endMini(engine);
  my.cube = 0;
  my.blackout = 0;
}

/** The side's speed (ŚLIMAK, MIKRUS), on top of mayhem.js's own multipliers. */
export function mysterySpeed(m, p) {
  const my = m.myst;
  let k = my.slug[p.team] > 0 ? MYSTERY.SLUG_MULT : 1;
  if (my.mini?.id === p.id) k *= MYSTERY.MINI_MULT;
  return k;
}

/** NA ODWRÓT for a side played by a person: the stick the engine reads, turned round. */
export function mysteryStick(engine, team, move) {
  if (!move?.active || !(engine.mayhem?.myst.reverse[team] > 0)) return move;
  return { ...move, x: -move.x, z: -move.z };
}

/** Every tick (after the players have moved). */
export function stepMystery(engine, dt, api) {
  const m = engine.mayhem;
  const my = m.myst;
  if (my.roll) {
    my.roll.t -= dt;
    if (my.roll.t <= 0) applyRoll(engine, api);
  }
  for (const t of ['red', 'blue']) {
    if (my.slug[t] > 0) my.slug[t] = Math.max(0, my.slug[t] - dt);
    // NA ODWRÓT for the computer's side: its men go the other way from where they run (the keeper stays put)
    if (my.reverse[t] > 0) {
      my.reverse[t] = Math.max(0, my.reverse[t] - dt);
      if (!engine.isHumanTeam(t)) {
        const maxX = PITCH.HALF_LENGTH - 0.6;
        const maxZ = PITCH.HALF_WIDTH - 0.6;
        for (const p of engine.players) {
          if (p.team !== t || p.isGK || p.stunTimer > 0 || p.scripted) continue;
          p.pos.x = Math.max(-maxX, Math.min(maxX, p.pos.x - 2 * p.vel.x * dt));
          p.pos.z = Math.max(-maxZ, Math.min(maxZ, p.pos.z - 2 * p.vel.z * dt));
        }
      }
    }
    if (my.keeper[t] > 0) {
      my.keeper[t] -= dt;
      if (my.keeper[t] <= 0) endKeeper(engine, t);
      else bigKeeperBlock(engine, t, api);
    }
  }
  stepMini(engine, dt, api);
  if (my.cube > 0) stepCube(engine, dt, api);
  if (my.blackout > 0) my.blackout = Math.max(0, my.blackout - dt);
}

/** BRAMKARZ OLBRZYM: a loose ball on its way into his goal comes off him, wherever on his big body it hits. */
function bigKeeperBlock(engine, team, api) {
  const gk = engine.players.find((p) => p.team === team && p.isGK);
  const ball = engine.ball;
  if (!gk || ball.ownerId) return;
  const toGoal = Math.sign(ownGoalX(team));
  if (ball.vel.x * toGoal < 4 || ball.pos.y > MYSTERY.KEEPER_H) return;
  const dx = ball.pos.x - gk.pos.x;
  const dz = ball.pos.z - gk.pos.z;
  if (Math.hypot(dx, dz) > MYSTERY.KEEPER_R) return;
  ball.vel.x = -ball.vel.x * MYSTERY.KEEPER_BOUNCE;
  ball.vel.z = ball.vel.z * 0.3 + dz * 6;
  ball.vel.y = Math.max(2.5, Math.abs(ball.vel.y) * 0.4);
  ball.curve = 0;
  ball.topSpin = 0;
  ball.shotInFlight = false;
  ball.superShot = false;
  ball.passTargetId = null;
  ball.reservedFor = null;
  ball.reservedTimer = 0;
  ball.pickupCooldown = 0.25;
  setBallTouch(ball, gk);
  engine._requestShake?.(0.35);
  api.emit(engine, { type: 'mayhem_bigsave', team, playerId: gk.id, pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } });
}

function stepMini(engine, dt, api) {
  const my = engine.mayhem.myst;
  const mn = my.mini;
  if (!mn) return;
  mn.t -= dt;
  const p = engine.players.find((q) => q.id === mn.id);
  if (!p || mn.t <= 0) return endMini(engine);
  p.mayhemScale = MYSTERY.MINI_SCALE;
  if (mn.safe > 0) {
    mn.safe -= dt;
    return;
  }
  if (p.stunTimer > 0) return;
  for (const q of engine.players) {
    if (q.team === p.team || q.stunTimer > 0) continue;
    if (Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) > MYSTERY.MINI_TOUCH) continue;
    api.floorPlayer(engine, p, q.pos.x, q.pos.z, MYSTERY.MINI_STUN, 3);
    mn.safe = MYSTERY.MINI_STUN + MYSTERY.MINI_SAFE_SEC;
    api.emit(engine, { type: 'mayhem_knock', playerId: p.id, team: p.team, pos: { ...p.pos }, cause: 'mini' });
    break;
  }
}

/** KLOCEK: a cube does not roll true: every bounce and every trip over a corner sends it somewhere else. */
function stepCube(engine, dt) {
  const my = engine.mayhem.myst;
  const ball = engine.ball;
  my.cube = Math.max(0, my.cube - dt);
  const vy = ball.vel.y;
  const was = my.cubeVy;
  my.cubeVy = vy;
  if (ball.ownerId || engine.phase !== 'playing') return;
  const speed = Math.hypot(ball.vel.x, ball.vel.z);
  const bounced = was < -1 && vy >= 0 && ball.pos.y < BALL_RADIUS + 0.5;
  my.cubeT -= dt;
  const tripped = my.cubeT <= 0 && ball.pos.y < BALL_RADIUS + 0.2 && speed > 4;
  if (!bounced && !tripped) return;
  my.cubeT = rand(MYSTERY.CUBE_TUMBLE[0], MYSTERY.CUBE_TUMBLE[1]);
  const a = rand(-MYSTERY.CUBE_TURN, MYSTERY.CUBE_TURN) * (bounced ? 1 : 0.6);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const vx = ball.vel.x;
  const vz = ball.vel.z;
  ball.vel.x = vx * cos - vz * sin;
  ball.vel.z = vx * sin + vz * cos;
  ball.vel.y = Math.max(ball.vel.y, rand(MYSTERY.CUBE_HOP[0], MYSTERY.CUBE_HOP[1]) * (bounced ? 1 : 0.6));
  my.cubeVy = ball.vel.y;
}

/** getState().mayhem.mystery: for the scene and the HUD (offline and online). */
export function mysterySnapshot(m) {
  const my = m.myst;
  return {
    roll: my.roll ? { id: my.roll.id, playerId: my.roll.playerId, team: my.roll.team, t: my.roll.t, dur: MYSTERY.ROLL_SEC } : null, // (not the result: it is not told yet)
    slug: my.slug,
    reverse: my.reverse,
    keeper: my.keeper,
    mini: my.mini ? { id: my.mini.id, team: my.mini.team, t: my.mini.t } : null,
    cube: my.cube,
    blackout: my.blackout,
  };
}
