// CIAŁA Z WAGĄ: a man knocked, tripped or wrong-footed is a body that tips over, not a clip that plays.
//
// The body is an inverted pendulum on its boots: `f`, `s` = how far it has tipped forward / to his right (rad),
// with its own angular speed. Gravity pulls it further, his balance (a spring that can only push so hard, and less
// the further he leans) pulls it back, a hand on the turf buys one more push. What comes out of that is not
// chosen anywhere: he rides a nudge in stride, saves himself with a hand on the grass, or goes down the way he was
// hit and running, bounces, lies there a moment and gets up from wherever he landed. The arms and legs hang on
// springs driven by the body's own jolts.
//
// Pure maths (no three.js): createFall -> stepFall every frame -> fallPose writes the pose channels of
// playerMesh.js. The same start gives the same fall (seed), so a replay repeats it. Drawn only: where the man is
// on the pitch stays the engine's business. Tested by scripts/test_body_physics.mjs.

export const BODY = Object.freeze({
  G: 21, // 1/s2: gravity / leg length, quick as everything on this pitch
  FLOOR: 1.38, // rad: lying (the body has some thickness)
  BOUNCE: 0.3,
  REST: 0.9, // rad/s: slower than this after a bounce he lies still
  // his balance
  STIFF: 62, // 1/s2 per rad
  DAMP: 9.5,
  TORQUE: 15, // 1/s2: the most it can do...
  LOST: 0.75, // rad: ...nothing any more from here
  // the hand
  HAND_FROM: 0.62, // rad
  HAND_STIFF: 64,
  HAND_MAX: 30, // 1/s2
  HAND_HOLD: 2.6, // rad/s: coming down faster than this it gives way
  // the push: rad/s for power 1
  HIT: 6.4,
  RUN: 0.2, // rad/s per u/s of his own run: tripped, he goes on over his boots
  // lying, getting up
  LIE: 0.24,
  LIE_K: 0.22, // x how hard he came down
  UP_W: 8.2, // 1/s
  STEP_SEC: 0.42, // on his feet again: the last scrabbling steps
  MAX_SEC: 2.6,
});
const B = BODY;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const LIMBS = ['armL', 'armR', 'legL', 'legR'];

/**
 * hitF / hitS: unit direction of the push in his own frame (+f forward, +s to his right); power 0..1.3;
 * runF / runS: his velocity (u/s) in the same frame; low: his legs were taken (a slide), else a shove;
 * f, s: how far he leans already; seed 0..1.
 */
export function createFall({ hitF = 0, hitS = 0, power = 0.5, runF = 0, runS = 0, low = false, f = 0, s = 0, seed = 0.5 }) {
  let r = Math.floor(clamp(seed, 0, 0.999999) * 4294967296) >>> 0;
  const rnd = () => {
    r = (r + 0x6d2b79f5) >>> 0;
    let t = r;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const p = power * (0.85 + 0.3 * rnd());
  const a = (rnd() - 0.5) * 0.7; // never quite straight
  const c = Math.cos(a);
  const d = Math.sin(a);
  // legs taken: the feet go with the hit, the body tips the other way and on along his run
  const k = low ? -0.55 : 1;
  const b = {
    f,
    s,
    wf: (hitF * c - hitS * d) * p * B.HIT * k + runF * B.RUN * (low ? 1.5 : 0.7) * Math.min(1, p * 1.5),
    ws: (hitS * c + hitF * d) * p * B.HIT * k + runS * B.RUN * (low ? 1.5 : 0.7) * Math.min(1, p * 1.5),
    t: 0,
    phase: Math.hypot(f, s) > 1 ? 'down' : 'tip', // 'tip' | 'down' | 'up' | 'steps' | null (over)
    phaseT: 0,
    grip: clamp(1.15 - 0.8 * p + 0.2 * (rnd() - 0.5), 0.12, 1), // what is left of his balance
    hand: 0, // 0..1: a hand on the turf
    handSide: 1, // +1 right hand
    handUsed: false,
    impact: 0, // how hard he came down (rad/s)
    bounces: 0,
    fell: false,
    hop: low ? 0.1 + 0.22 * p : 0.05 * p, // u: his boots leave the turf
    hopV: low ? 1.7 * p : 0,
    y: 0,
    limb: {},
    rnd: LIMBS.map(() => rnd()),
    twist: (rnd() - 0.5) * 0.9,
    low,
    power: p,
  };
  for (let i = 0; i < 4; i++) b.limb[LIMBS[i]] = { x: 0, v: (rnd() - 0.5) * 9 * p, w: 11 + 5 * b.rnd[i] };
  return b;
}

/** One step. moving: the engine already runs him off again (he hurries up). */
export function stepFall(b, dt, moving = false) {
  if (!b.phase) return b;
  const n = Math.max(1, Math.ceil(dt / 0.008));
  for (let i = 0; i < n; i++) sub(b, dt / n, moving);
  return b;
}

function sub(b, h, moving) {
  b.t += h;
  b.phaseT += h;
  const th = Math.hypot(b.f, b.s);
  const uf = th > 1e-4 ? b.f / th : 0;
  const us = th > 1e-4 ? b.s / th : 0;
  const w0f = b.wf;
  const w0s = b.ws;
  const out = b.wf * uf + b.ws * us; // how fast he is going over

  if (b.phase === 'tip') {
    let af = B.G * Math.sin(th) * uf;
    let as = B.G * Math.sin(th) * us;
    // balance: a spring back to upright, limited, worthless once he leans too far
    let bf = -(B.STIFF * b.f + B.DAMP * b.wf);
    let bs = -(B.STIFF * b.s + B.DAMP * b.ws);
    const m = Math.hypot(bf, bs);
    const cap = B.TORQUE * b.grip * (1 - smooth(B.LOST * 0.55, B.LOST, th)) + B.G * Math.sin(Math.min(th, 0.3)) * b.grip;
    if (m > cap) {
      bf *= cap / m;
      bs *= cap / m;
    }
    af += bf;
    as += bs;
    // a hand down: not when he goes over backwards
    if (th > B.HAND_FROM && uf > -0.45 && !b.handUsed && out > 0) {
      b.handUsed = true;
      b.handOn = out < B.HAND_HOLD * (0.7 + 0.5 * b.grip);
      b.handSide = b.s >= 0 ? 1 : -1;
    }
    if (b.handOn) {
      const push = clamp(B.HAND_STIFF * (th - B.HAND_FROM * 0.8) + 7 * Math.max(0, out), 0, B.HAND_MAX) + B.G * Math.sin(th);
      if (th > B.HAND_FROM * 0.7) {
        af -= push * uf;
        as -= push * us;
      } else b.handOn = false;
    }
    b.wf += af * h;
    b.ws += as * h;
    if (th >= B.FLOOR && out > 0) {
      b.fell = true;
      b.impact = Math.max(b.impact, out);
      if (out > B.REST && b.bounces < 3) {
        b.bounces++;
        const back = out * (1 + B.BOUNCE);
        b.wf = (b.wf - uf * back) * 0.8;
        b.ws = (b.ws - us * back) * 0.8;
        for (const k of LIMBS) b.limb[k].v += (b.rnd[LIMBS.indexOf(k)] - 0.5) * 2.4 * out;
      } else enter(b, 'down');
    } else if (b.bounces && out < 0 && th < B.FLOOR - 0.35) {
      b.wf = b.ws = 0; // (never back on his feet from a bounce)
    } else if (!b.bounces && th < 0.07 && Math.hypot(b.wf, b.ws) < 0.6 && b.t > 0.12) enter(b, 'steps');
  } else if (b.phase === 'down') {
    b.wf *= Math.exp(-16 * h);
    b.ws *= Math.exp(-16 * h);
    b.fell = true;
    const lie = moving ? 0.06 : B.LIE + B.LIE_K * Math.min(1, b.impact / 7);
    if (b.phaseT > lie && !b.hold) enter(b, 'up');
  } else if (b.phase === 'up') {
    // up over his knees: a critically damped spring to the vertical
    const w = B.UP_W * (moving ? 1.45 : 1);
    b.wf += (-w * w * b.f - 2 * w * b.wf) * h;
    b.ws += (-w * w * b.s - 2 * w * b.ws) * h;
    if (th < 0.06) enter(b, 'steps');
  } else {
    b.wf += (-90 * b.f - 19 * b.wf) * h;
    b.ws += (-90 * b.s - 19 * b.ws) * h;
    if (b.phaseT > B.STEP_SEC) b.phase = null;
  }
  b.f += b.wf * h;
  b.s += b.ws * h;
  const now = Math.hypot(b.f, b.s);
  if (now > B.FLOOR) {
    b.f *= B.FLOOR / now;
    b.s *= B.FLOOR / now;
  }
  if (b.t > B.MAX_SEC && b.phase !== 'steps' && !b.hold && b.phase) enter(b, b.phase === 'up' ? 'steps' : 'up');

  // off the turf
  if (b.hopV || b.y > 0) {
    b.y += b.hopV * h;
    b.hopV -= 13 * h;
    if (b.y <= 0) b.y = b.hopV = 0;
  }
  const wantHand = b.handOn ? 1 : 0;
  b.hand += (wantHand - b.hand) * (1 - Math.exp(-22 * h));
  // the limbs lag behind every jolt of the body
  const jolt = clamp(((b.wf - w0f) * uf + (b.ws - w0s) * us) / Math.max(h, 1e-4), -160, 160);
  for (let i = 0; i < 4; i++) {
    const l = b.limb[LIMBS[i]];
    const drive = jolt * (i < 2 ? -0.55 : -0.2) * (0.7 + 0.6 * b.rnd[i]) + (b.phase === 'tip' ? out * (i % 2 ? 9 : -9) * (b.rnd[i] - 0.2) : 0);
    l.v += (drive - l.w * l.w * l.x - 5.5 * l.v) * h;
    l.x = clamp(l.x + l.v * h, -1.1, 1.1);
  }
}

function enter(b, phase) {
  b.phase = phase;
  b.phaseT = 0;
  b.handOn = false;
}

/** 0..1: how much of the figure is the fall's (0 = he runs on with only the tilt added). */
export function fallWeight(b) {
  if (!b.phase) return 0;
  const th = Math.hypot(b.f, b.s);
  if (b.phase === 'steps') return 0;
  if (b.phase === 'tip' && !b.fell) return smooth(0.3, 0.75, th);
  if (b.phase === 'up') return smooth(0.05, 0.6, th);
  return 1;
}

/**
 * The pose channels (playerMesh.js) into `o` (set to neutral by the caller). pitch / roll put the body's own axis
 * exactly where the pendulum is; the limbs follow what he is doing and flail on their springs.
 */
export function fallPose(b, o) {
  const th = Math.hypot(b.f, b.s);
  const uf = th > 1e-4 ? b.f / th : 0;
  const us = th > 1e-4 ? b.s / th : 0;
  const sn = Math.sin(th);
  o.roll = Math.asin(clamp(sn * us, -1, 1));
  o.pitch = Math.atan2(sn * uf, Math.cos(th));
  o.lift = b.y;
  o.lock = 1;
  const over = smooth(0.25, 1.1, th);
  const fwd = Math.max(0, uf) * over;
  const bwd = Math.max(0, -uf) * over;
  const side = Math.abs(us) * over;
  const lying = b.phase === 'down' || (b.bounces > 0 && b.phase === 'tip') ? 1 : 0;
  const up = b.phase === 'up' ? smooth(0, 0.16, b.phaseT) : 0;
  const L = b.limb;
  // arms: out in front of him going forward, behind him going back, the near one reaching for the turf sideways
  const arms = -1.75 * fwd + 0.75 * bwd - 0.5 * side;
  const flail = (1 - 0.65 * lying) * (1 - 0.8 * up);
  // (flat on his front they slide out past his head, one further than the other: he does not lie on his fists)
  const flat = lying * fwd * smooth(0, 0.12, b.phase === 'down' ? b.phaseT + 0.06 : 0.06 * b.bounces);
  o.armL = arms - (0.95 + 0.35 * b.twist) * flat + L.armL.x * 1.7 * flail - 0.5 * (1 - over) * Math.min(1, b.power);
  o.armR = arms - (0.95 - 0.35 * b.twist) * flat + L.armR.x * 1.7 * flail - 0.5 * (1 - over) * Math.min(1, b.power);
  o.sprL = 0.45 + 0.55 * Math.abs(L.armL.x) + (us < 0 ? 0.55 : 0.2) * side;
  o.sprR = -(0.45 + 0.55 * Math.abs(L.armR.x) + (us > 0 ? 0.55 : 0.2) * side);
  o.elbL = 0.35 + 0.35 * fwd;
  o.elbR = 0.35 + 0.35 * fwd;
  // legs: trailing behind him going forward, up in front going back
  const legs = 0.18 * fwd - 1.05 * bwd - 0.35 * side;
  o.legL = legs + L.legL.x * 1.1 * flail + 0.25 * b.twist * side;
  o.legR = legs + L.legR.x * 1.1 * flail - 0.25 * b.twist * side;
  o.kneeL = 0.35 * side + 0.25 * bwd + 0.25 * fwd + (0.45 + 0.8 * b.twist) * flat + Math.max(0, L.legL.x) * 0.9;
  o.kneeR = 0.35 * side + 0.25 * bwd + 0.25 * fwd + (0.45 - 0.8 * b.twist) * flat + Math.max(0, L.legR.x) * 0.9;
  o.legZL = 0.16 * flat;
  o.legZR = -0.16 * flat;
  o.lean = -0.2 * fwd * lying + 0.3 * bwd * (1 - lying);
  o.nod = -0.35 * fwd * over * (1 - 0.7 * flat) + 0.3 * bwd; // the head stays off the grass
  o.head = b.twist * 0.8 * lying;
  o.twist = 0.25 * b.twist * over;
  // a hand on the turf, that arm straight down to it
  if (b.hand > 0.01) {
    const k = b.hand;
    const right = b.handSide > 0;
    const arm = right ? 'armR' : 'armL';
    const spr = right ? 'sprR' : 'sprL';
    const elb = right ? 'elbR' : 'elbL';
    o[arm] += (-1.25 * Math.max(0.2, uf) - o[arm]) * k;
    o[spr] += ((right ? -1 : 1) * (0.25 + 0.75 * Math.abs(us)) - o[spr]) * k;
    o[elb] += (0.05 - o[elb]) * k;
    const back = right ? 'legL' : 'legR';
    o[back] += (0.75 - o[back]) * k * 0.8;
    const front = right ? 'legR' : 'legL';
    const knee = right ? 'kneeR' : 'kneeL';
    o[front] += (-0.95 - o[front]) * k * 0.8;
    o[knee] += (1.15 - o[knee]) * k * 0.8;
  }
  // getting up: hands push off, one knee comes under him
  if (up > 0) {
    const k = up * smooth(0.1, 0.8, th);
    const first = b.twist >= 0;
    o.armL += (-1.1 * Math.max(0, uf) + 0.55 * Math.max(0, -uf) - o.armL) * k * 0.8;
    o.armR += (-1.1 * Math.max(0, uf) + 0.55 * Math.max(0, -uf) - o.armR) * k * 0.8;
    o[first ? 'legL' : 'legR'] += (-1.35 - o[first ? 'legL' : 'legR']) * k;
    o[first ? 'kneeL' : 'kneeR'] += (1.75 - o[first ? 'kneeL' : 'kneeR']) * k;
    o[first ? 'legR' : 'legL'] += (-0.35 - o[first ? 'legR' : 'legL']) * k;
    o[first ? 'kneeR' : 'kneeL'] += (1.3 - o[first ? 'kneeR' : 'kneeL']) * k;
    o.lean += 0.35 * k;
  }
  return o;
}
