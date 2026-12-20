// ZIMOWA MURAWA (Powroty na Reymonta, Herbowa Tarcza 1979, comebackMode.js 'tarcza79'): the whole pitch under
// snow, the lines and the ball orange (scene/weather.js setWinterPitch), and the ball's own winter:
//
//   ice     a few patches trodden to ice (one before each goal, one round the middle, the rest anywhere): the ball
//           on them barely slows (physics.js reads iceAt(): ground friction and drag cut, no grip on a bounce),
//           and a man who cuts or stops hard on one goes down far more often (slips.js ICE_SLIP_MULT);
//   snow    anywhere else a rolling ball now and then digs into the snow and stops dead (stepWinterBall, at
//           random: STICK_RATE per second of a free ball rolling at STICK_MIN..STICK_MAX), with a puff of snow.
//
// The patches are plain data (WINTER_SURFACE.ice: { x, z, rx, rz, a }), rolled once per match from a seed
// (main.js setWinterPitch(winterLayout(seed)) at the match's start, cleared when it ends); the pitch shader
// draws the same ellipses. OFFLINE ONLY (the comebacks): the online server never turns it on.
// Emits { type: 'ball_snow', pos, dir, speed } (brickBurst.js puff, audio.js crunch, world.js pitch mark).
//
// MROŹNA MURAWA (Wisła – Biancocelesti Rzym, 5 March 2003, comebackMode.js 'lazio03'): no snow, no ice patches -
// the whole pitch frozen hard (the tie had been put off a week for it): yellowed, frosted turf (weather.js
// setFrozenPitch), the ball bouncing higher and keeping its pace off a bounce, rolling on further, now and then
// kicked aside by a frozen bump as it lands; the men lose their footing on a clear night (slips.js). OFFLINE ONLY.
import { PITCH, BALL_RADIUS } from './constants.js';

// MROŹNA MURAWA: the frozen pitch's ball and boots (physics.js, slips.js; scripts/test_frozen_pitch.mjs)
export const FROST_TUNING = Object.freeze({
  BOUNCE: 1.2, // a bounce off the frozen ground this many times as high (the usual restitution: 0.45..0.58)...
  BOUNCE_MAX: 0.68, // ...but never more than this share of the impact speed
  SKID: 0.985, // horizontal speed kept through a bounce (the turf's usual 0.945: the hard ground does not grip)
  FRICTION: 0.72, // share of the ground's rolling friction left (the ball runs on)...
  COULOMB: 0.7, // ...and of its constant drag
  KICK_CHANCE: 0.35, // a bounce now and then lands on a frozen bump...
  KICK_MIN: 0.06, // ...and goes off at an angle of this...
  KICK_MAX: 0.22, // ...to this much (radians) either way
  KICK_SPEED: 4, // u/s: only a ball moving at least this fast
  SLIP_CHANCE: 0.06, // per risky move (a clear night's pitch is otherwise never slippery; rain 0.05, snow 0.065)
});

/**
 * The frozen night's look (the TV pictures of 5 March 2003): the pitch ploughed clear of snow in long arcs
 * from goal line to goal line (weather.js setFrozenPitch), the snow pushed off into dirty banks round it, the ground
 * round the pitch grey-white and trodden (reymonta1998.js setFrozen).
 */
export const FROST_LOOK = Object.freeze({
  PLOUGH_DARK: 0.24, // a ploughed sweep this much darker than the turf next to it (at its strongest)
  RIDGE: 0.22, // the pale ridge of snow and rime at a sweep's edge (share of its colour)
  BANK_H: [0.3, 0.75], // the banks between the touchlines and the boards (low: the play and the boards still read)
  BANK_BACK_H: [0.6, 1.3], // the banks behind the boards and the goals, against the walls and the fences
  CORNER_H: 1.5, // the heaps in the four corners, where the ploughs left the most
  TOP_GAP: 0.012, // the least step between two banks' plates lying one over the other (less: they flicker)
  SNOW_RADIUS: 300, // the old snow over the grass round the ground: the whole baseplate (reymonta1998.js R.RADIUS)
  SNOW_NIGHT: 0.8, // the snow's brightness at night (the stands' walls: 0.42), under the floodlights
});

/** The frozen pitch now (physics.js, slips.js). on: false everywhere but the frozen match. */
export const FROST_SURFACE = { on: false };

/** Turn the frozen pitch on or off (main.js, with the pitch's look: weather.js setFrozenPitch). */
export function setFrozenSurface(on) {
  FROST_SURFACE.on = Boolean(on);
}

/**
 * A bounce off the frozen pitch (physics.js, after the turf's own): higher, keeping its pace, now and then kicked
 * aside. ball: { vel }; impactVy: the speed it landed at; rnd: the random source (tests pass their own).
 */
export function frostBounce(ball, impactVy, rnd = Math.random) {
  const F = FROST_TUNING;
  ball.vel.y = Math.min(ball.vel.y * F.BOUNCE, impactVy * F.BOUNCE_MAX);
  const h = Math.hypot(ball.vel.x, ball.vel.z);
  if (h < F.KICK_SPEED || rnd() >= F.KICK_CHANCE) return 0;
  const a = (F.KICK_MIN + rnd() * (F.KICK_MAX - F.KICK_MIN)) * (rnd() < 0.5 ? -1 : 1);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = ball.vel.x;
  ball.vel.x = x * c - ball.vel.z * s;
  ball.vel.z = x * s + ball.vel.z * c;
  return a;
}

export const WINTER_TUNING = Object.freeze({
  // the ice
  ICE_MAX: 8, // patches (the pitch shader's uniform array)
  ICE_FRICTION: 0.12, // share of the ground's exponential friction left on ice
  ICE_COULOMB: 0.06, // ...and of its constant drag
  ICE_SKID: 1.0, // horizontal speed kept through a bounce on ice (snow: WEATHER_RULES.skid)
  ICE_EDGE: 0.8, // full ice inside this share of the ellipse, fading to nothing at its rim
  ICE_SLIP_MULT: 4, // a risky move on ice slips this many times as often (slips.js)
  // the snow
  STICK_RATE: 0.7, // per second of a free ball rolling in the snow
  STICK_MIN: 1.6, // u/s: slower than this it is stopping anyway
  STICK_MAX: 24, // u/s: a hard drive (a shot) skims over it
  STICK_KEEP_MIN: 0.03, // share of its speed left after digging in...
  STICK_KEEP_MAX: 0.16,
  STICK_GAP_SEC: 2.4, // never twice within this
  STICK_GRACE_SEC: 0.18, // a ball just kicked flies clear of it for a moment
  STICK_ICE: 0.3, // no digging in where the ice is at least this
  // the snowfall (it snowed hard that day)
  SNOWFALL_MULT: 1.5, // this many times the flakes of an ordinary snowy match (weather.js)
  TRACK_REFILL_SEC: 6, // a fully cleared track (players, the ball) is white again in this long (pitchMarks.js)
});
const W = WINTER_TUNING;

/** The live surface (physics.js, slips.js, the engine). on: false everywhere but the winter match. */
export const WINTER_SURFACE = { on: false, ice: [] };

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The ice of one match: one patch before each goal (where the keepers and the strikers stamp it flat), one round
 * the centre spot, the rest scattered (clear of each other). Plain data: { seed, ice: [{ x, z, rx, rz, a }] }.
 */
export function winterLayout(seed = 1979) {
  const rnd = mulberry32(seed);
  const HL = PITCH.HALF_LENGTH;
  const HW = PITCH.HALF_WIDTH;
  const ice = [];
  const add = (x, z, rx, rz, a) => ice.push(Object.freeze({ x, z, rx, rz, a }));
  for (const s of [-1, 1]) {
    add(s * (HL - 6.2 - rnd() * 2.2), (rnd() - 0.5) * 6, 2.0 + rnd() * 1.2, 1.3 + rnd() * 0.8, (rnd() - 0.5) * 1.2);
  }
  add((rnd() - 0.5) * 4, (rnd() - 0.5) * 4, 2.4 + rnd() * 1.2, 1.4 + rnd() * 0.8, rnd() * Math.PI);
  const want = 6;
  for (let tries = 0; ice.length < want && tries < 200; tries++) {
    const x = (rnd() * 2 - 1) * (HL - 4);
    const z = (rnd() * 2 - 1) * (HW - 3);
    const rx = 1.4 + rnd() * 1.6;
    const rz = 0.9 + rnd() * 1.0;
    if (ice.some((p) => Math.hypot(p.x - x, p.z - z) < p.rx + rx + 3)) continue;
    add(x, z, rx, rz, rnd() * Math.PI);
  }
  return Object.freeze({ seed, ice: Object.freeze(ice.slice(0, W.ICE_MAX)) });
}

/** Turn the winter pitch on (a layout from winterLayout) or off (null). */
export function setWinterSurface(layout) {
  WINTER_SURFACE.on = Boolean(layout);
  WINTER_SURFACE.ice = layout?.ice ? [...layout.ice] : [];
}

/** How much ice under (x, z): 0 none .. 1 a patch's middle. */
export function iceAt(x, z) {
  if (!WINTER_SURFACE.on) return 0;
  let k = 0;
  for (const p of WINTER_SURFACE.ice) {
    const dx = x - p.x;
    const dz = z - p.z;
    const rm = Math.max(p.rx, p.rz);
    if (Math.abs(dx) > rm || Math.abs(dz) > rm) continue;
    const c = Math.cos(p.a);
    const s = Math.sin(p.a);
    const lx = (dx * c + dz * s) / p.rx;
    const lz = (-dx * s + dz * c) / p.rz;
    const r = Math.hypot(lx, lz);
    if (r >= 1) continue;
    const t = r <= W.ICE_EDGE ? 1 : 1 - (r - W.ICE_EDGE) / (1 - W.ICE_EDGE);
    if (t > k) k = t;
  }
  return k;
}

/** The ground's friction multipliers at (x, z) (physics.js): { friction, coulomb, skid } with 1 = unchanged. */
export function winterGrip(x, z, out = { friction: 1, coulomb: 1, skid: null }) {
  const k = iceAt(x, z);
  out.friction = 1 - k * (1 - W.ICE_FRICTION);
  out.coulomb = 1 - k * (1 - W.ICE_COULOMB);
  out.skid = k > 0 ? k : null; // (the bounce: blend towards ICE_SKID by k)
  return out;
}

/**
 * Per live-play frame (MatchEngine, before the ball's physics): a free ball rolling in the snow may dig in and
 * stop. rnd: the random source (tests pass their own).
 */
export function stepWinterBall(engine, dt, rnd = Math.random) {
  if (!WINTER_SURFACE.on || dt <= 0) return false;
  const ball = engine.ball;
  if (engine._snowGap > 0) engine._snowGap = Math.max(0, engine._snowGap - dt);
  const live = engine.phase === 'playing' && !engine.setPiece && !engine.setPieceLive && !engine.windDown;
  if (!live || !ball || ball.ownerId) {
    engine._snowFree = 0;
    return false;
  }
  engine._snowFree = (engine._snowFree || 0) + dt;
  if (engine._snowGap > 0 || engine._snowFree < W.STICK_GRACE_SEC) return false;
  if (ball.pos.y > BALL_RADIUS + 0.03 || Math.abs(ball.vel.y) > 0.6) return false;
  const speed = Math.hypot(ball.vel.x, ball.vel.z);
  if (speed < W.STICK_MIN || speed > W.STICK_MAX) return false;
  if (iceAt(ball.pos.x, ball.pos.z) >= W.STICK_ICE) return false;
  if (rnd() >= W.STICK_RATE * dt) return false;
  const keep = W.STICK_KEEP_MIN + rnd() * (W.STICK_KEEP_MAX - W.STICK_KEEP_MIN);
  const dir = { x: ball.vel.x / speed, z: ball.vel.z / speed };
  ball.vel.x *= keep;
  ball.vel.z *= keep;
  ball.vel.y = 0;
  ball.curve = 0;
  ball.topSpin = 0;
  ball.skim = false;
  engine._snowGap = W.STICK_GAP_SEC;
  engine._snowStops = (engine._snowStops || 0) + 1;
  engine._emitEvent?.({ type: 'ball_snow', pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z }, dir, speed });
  return true;
}
