// KĘPKI MURAWY: a slide tackle can tear a tuft of turf out of the pitch. It lies there, torn up, by the hole it came
// out of for a while (DIVOT_TUNING.LIFE s of match time, then it settles back into the turf: 'divot_gone', the
// picture sinks away gently; and at half time all of them; DIVOT_TUNING.MAX on the pitch at most, the oldest going
// first), and a ball rolling or bouncing low over it clips it and goes off at an
// angle and up off the ground: a rykoszet, and the tuft is knocked a little further on.
//
// Plain data on the engine (engine.divots: { id, x, z, yaw, seed, hits, age }), so the server (online) and the offline
// match play the same; the pictures follow the 'divot' (torn up), 'divot_hit' (the ball off it) and 'divot_gone' events
// (scene/divotFx.js), and both clear on 'kickoff' / 'second_half'.
import { BALL_RADIUS, PITCH } from './constants.js';

export const DIVOT_TUNING = Object.freeze({
  CHANCE: 0.55, // share of the slide tackles that tear one up
  AHEAD: 1.15, // where: this far along the slide from where it starts (the boot digs in there)
  MAX: 10, // on the pitch at once
  EDGE: 0.6, // not this close to the lines round the pitch (the goal mouths, the corners)
  REACH: 0.32, // the ball clips it when its centre passes within this of the tuft (horizontally) ...
  MAX_H: BALL_RADIUS + 0.3, // ... rolling or bouncing no higher than this
  MIN_SPEED: 3, // slower than this it just rolls over it
  TURN_MIN: 0.22, // rad off its line ...
  TURN_MAX: 0.6,
  POP: 0.3, // ... and up: this share of its speed ...
  POP_MAX: 5.5, // ... at most
  KEEP: 0.8, // of its speed along the ground
  COOL: 0.45, // s before a tuft can turn the ball again
  KNOCK: 0.7, // the tuft knocked on this far along the ball's way
  LIFE: 20, // s of match time a tuft lies there before it settles back in
});

const frac = (v) => v - Math.floor(v);

/** Clears the pitch (a new match, half time). */
export function clearDivots(engine) {
  if (engine) engine.divots = [];
}

/**
 * A slide tackle starting at the player, along (nx, nz): maybe a tuft torn up AHEAD on. Returns the event to emit
 * (or null: not this time, off the pitch, a pitch that does not tear).
 */
export function tearDivot(engine, player, nx, nz, rnd = Math.random) {
  if (!engine || !player?.pos || engine.mayhem || engine.blind || engine.noDivots) return null;
  if (rnd() >= DIVOT_TUNING.CHANCE) return null;
  const T = DIVOT_TUNING;
  const x = player.pos.x + nx * T.AHEAD;
  const z = player.pos.z + nz * T.AHEAD;
  if (Math.abs(x) > PITCH.HALF_LENGTH - T.EDGE || Math.abs(z) > PITCH.HALF_WIDTH - T.EDGE) return null;
  engine.divots ||= [];
  engine._divotId = (engine._divotId || 0) + 1;
  const d = { id: engine._divotId, x, z, yaw: Math.atan2(nx, nz), seed: rnd(), hits: 0, age: 0 };
  engine.divots.push(d);
  while (engine.divots.length > T.MAX) engine.divots.shift();
  return { type: 'divot', id: d.id, x: d.x, z: d.z, yaw: d.yaw, seed: d.seed, playerId: player.id };
}

/** Each engine tick: the tufts age; the ids of those that settle back in now (for 'divot_gone'), or null. */
export function ageDivots(engine, dt) {
  const list = engine?.divots;
  if (!list?.length) return null;
  let gone = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    d.age = (d.age || 0) + dt;
    if (d.age < DIVOT_TUNING.LIFE) continue;
    (gone ||= []).push(d.id);
    list.splice(i, 1);
  }
  return gone;
}

/**
 * Called in each ball physics step for a free ball: the tuft it clips (turned off its line and up), or null.
 * Returns { divot, turn, x, z } (the tuft's new place) for the 'divot_hit' event.
 */
export function divotRicochet(ball, divots, dt) {
  if (ball.divotCool > 0) ball.divotCool = Math.max(0, ball.divotCool - dt);
  if (!divots?.length || ball.pos.y > DIVOT_TUNING.MAX_H || ball.divotCool > 0) return null;
  const T = DIVOT_TUNING;
  const vx = ball.vel.x;
  const vz = ball.vel.z;
  const h = Math.hypot(vx, vz);
  if (h < T.MIN_SPEED) return null;
  for (const d of divots) {
    const tx = d.x - ball.pos.x;
    const tz = d.z - ball.pos.z;
    if (tx * tx + tz * tz > T.REACH * T.REACH) continue;
    // off its line to the side away from the tuft (head on: the tuft's own lean decides), by how much: the tuft's
    // own shape and how many times it has been hit
    const cross = vx * tz - vz * tx;
    const side = Math.abs(cross) > 1e-3 * h ? -Math.sign(cross) : d.seed < 0.5 ? -1 : 1;
    const turn = side * (T.TURN_MIN + (T.TURN_MAX - T.TURN_MIN) * frac(d.seed * 7.31 + d.hits * 0.618));
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    ball.vel.x = (vx * c - vz * s) * T.KEEP;
    ball.vel.z = (vx * s + vz * c) * T.KEEP;
    ball.vel.y = Math.max(ball.vel.y, Math.min(T.POP_MAX, h * T.POP));
    ball.curve = 0;
    ball.topSpin = 0;
    ball.skim = false;
    ball.divotCool = T.COOL;
    d.hits += 1;
    d.x += (vx / h) * T.KNOCK;
    d.z += (vz / h) * T.KNOCK;
    return { divot: d, turn };
  }
  return null;
}
