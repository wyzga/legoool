// Turning at a run (scene/playerMesh.js YAW_TRACK_* / TURN_*): the stick swung round in a circle, a single
// change of direction, a circle let go. The real MatchEngine steers our man (the human's input as it travels
// online, RemoteInput), a real figure (klocuchFigure.js, a stub canvas instead of the DOM) is synced to every
// engine state, and the test reads what the figure does:
//   - a steady circle: the body faces where it runs (it used to trail the turn by ~0.2 s of it and skate
//     sideways), no plant-and-cut fires on its own, he banks into the curve (both ways alike), the bank has a
//     soft limit and a tighter one in a very small circle, the head stays nearer level, no drive-phase pitch
//   - a single 90 degree change of direction: still a soft turn, no overshoot; 180 degrees: still the plant
//   - a circle let go: a small follow-through, settled quickly
//   - a straight run, a turn on the spot, a keeper: untouched
//   - 30 / 144 fps: the same picture
// Presentation only: the engine is not changed by any of it.
//   node scripts/test_turn_anim.mjs
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SPRINT } from '../src/game/remoteInput.js';

// a 2D canvas that draws nothing (the figure paints its face / kit textures on one)
const noop = () => {};
const ctx2d = new Proxy(
  {},
  {
    get: (t, k) =>
      k in t
        ? t[k]
        : k === 'measureText'
          ? () => ({ width: 10 })
          : k === 'getImageData'
            ? (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) })
            : typeof k === 'string' && k.startsWith('create')
              ? () => ({ addColorStop: noop })
              : noop,
    set: (t, k, v) => ((t[k] = v), true),
  }
);
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }) };
const { buildKlocuchFigure, applyKlocuchPose } = await import('../src/scene/klocuchFigure.js');
const { LegoPlayerVisual, ANIM_TUNING } = await import('../src/scene/playerMesh.js');
const T = ANIM_TUNING;

let seed = 5;
const reseed = (s) => {
  seed = s >>> 0;
};
Math.random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dir = (a) => [Math.sin(a), Math.cos(a)]; // stick toward the heading a (0 = +Z, like the figure's yaw)

function figure(isGK = false) {
  const fig = buildKlocuchFigure({
    colors: { skin: '#f2c89e', hair: '#2a1810', jersey: '#c8102e', glove: '#1b2028', boot: '#111111', bootStripe: '#ffffff' },
    look: {},
    preset: 'standard',
    height: 2.35,
    gloves: isGK,
    longSleeves: isGK,
  });
  return new LegoPlayerVisual({ id: isGK ? 'gk' : 'p', team: 'red', slot: isGK ? 0 : 3, isGK, playerData: { name: 'Test' }, modelRoot: fig.root, rigNodes: fig.nodes, modelFacingYawOffset: 0, limbSwingSign: 1, shadowTex: null });
}
const _w = new THREE.Vector3();
function finite(v) {
  v.root.updateMatrixWorld(true);
  let good = true;
  v.root.traverse((o) => {
    const e = o.matrixWorld.elements;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) good = false;
  });
  return good;
}
const headY = (v) => v.nodes.head.getWorldPosition(_w).y;

/**
 * Our man alone on the pitch, steered by `stick(t)` -> [x, z]; every frame from `from` on goes to `each`.
 * Returns the sums the checks read.
 */
function run(stick, { sprint = false, ball = false, frames = 300, from = 90, dt = 1 / 60, tune = null, each = null } = {}) {
  reseed(5);
  const saved = {};
  if (tune) for (const k in tune) [saved[k], T[k]] = [T[k], tune[k]];
  const inp = new RemoteInput();
  const engine = new MatchEngine({ inputs: { red: inp }, humanTeams: ['red'], onEvent: noop });
  engine.startMatch({ halfDurationSec: 300, difficulty: 'normal' });
  for (let i = 0; i < 400 && engine.phase !== 'playing'; i++) engine.update(1 / 60);
  engine.phase = 'playing';
  engine.setPiece = null;
  const me = engine.players.find((p) => p.id === engine.controlledIds.red) || engine.players.find((p) => p.team === 'red' && !p.isGK);
  me.pos.x = 0;
  me.pos.z = 0;
  me.vel.x = 0;
  me.vel.z = 0;
  const v = figure();
  inp.hold = sprint ? HOLD_SPRINT : 0;
  const r = { n: 0, off: 0, offMax: 0, roll: 0, rollMax: 0, tilt: 0, pitch: 0, speed: 0, cuts: 0, rateMax: 0, drive: 0, lead: 0, bad: false, headMin: Infinity, headMax: -Infinity, v, me };
  let hadCut = false;
  let prevYaw = null;
  for (let k = 0; k < frames; k++) {
    const [sx, sz] = stick(k * dt);
    inp.move = { x: sx, z: sz, magnitude: 1, active: true };
    engine.controlledIds.red = me.id;
    // everybody else parked far away; the ball at his feet or out of the way
    for (const p of engine.players) {
      if (p === me) continue;
      p.pos.x = p.team === 'red' ? -26 : 26;
      p.pos.z = -16 + (p.slotIdx || 0) * 2;
      p.vel.x = 0;
      p.vel.z = 0;
    }
    if (ball) {
      if (!me.hasBall) engine._giveBallTo(me);
    } else {
      engine.ball.pos.x = 27;
      engine.ball.pos.z = 17;
      engine.ball.vel.x = 0;
      engine.ball.vel.z = 0;
      engine.ball.ownerId = null;
    }
    engine.update(dt);
    const st = engine.getState();
    const ps = st.players.find((p) => p.id === me.id);
    v.sync(ps, dt, { match: st, ballPos: st.ball.pos, elapsed: k * dt });
    const sp = Math.hypot(ps.vel.x, ps.vel.z);
    const heading = Math.atan2(ps.vel.x, ps.vel.z);
    const rate = prevYaw === null ? 0 : wrap(v.curYaw - prevYaw) / dt;
    prevYaw = v.curYaw;
    if (v._cut && !hadCut && k >= from) r.cuts++;
    hadCut = Boolean(v._cut);
    if (k < from) continue;
    if (!finite(v)) r.bad = true;
    const off = sp > 3 ? wrap(heading - v.curYaw) : 0;
    r.n++;
    r.off += Math.abs(off);
    r.offMax = Math.max(r.offMax, Math.abs(off));
    r.roll += v.bodyPivot.rotation.z;
    r.rollMax = Math.max(r.rollMax, Math.abs(v.bodyPivot.rotation.z));
    r.tilt += v.nodes.head.rotation.z;
    r.pitch += v.bodyPivot.rotation.x;
    r.speed += sp;
    r.drive = Math.max(r.drive, v._driveW);
    r.lead += v.yawLead;
    r.rateMax = Math.max(r.rateMax, Math.abs(rate));
    const hy = headY(v);
    r.headMin = Math.min(r.headMin, hy);
    r.headMax = Math.max(r.headMax, hy);
    if (each) each({ k, t: k * dt, sp, heading, yaw: v.curYaw, rate, off });
  }
  for (const k in saved) T[k] = saved[k];
  for (const k of ['off', 'roll', 'tilt', 'pitch', 'speed', 'lead']) r[k] /= Math.max(1, r.n);
  return r;
}
const circle = (w) => (t) => dir(Math.PI / 2 + w * t);
const f2 = (x) => x.toFixed(2);

// ---- a steady circle -----------------------------------------------------------------------------------
const straight = run(() => dir(Math.PI / 2));
ok(Math.abs(straight.off) < 0.02 && straight.rollMax < 0.06 && Math.abs(straight.v._yawTrack) < 0.01 && Math.abs(straight.v._turnK) < 0.02, `a straight run: nothing to follow, no bank (off the run ${f2(straight.off)}, roll up to ${f2(straight.rollMax)})`);
ok(Math.abs(straight.tilt) < 0.02 && Math.abs(straight.lead) < 0.005, 'a straight run: the head is not tipped, the facing is the engine yaw');

for (const [label, opts] of [
  ['jog', {}],
  ['sprint', { sprint: true }],
  ['jog with the ball', { ball: true }],
]) {
  const line = run(() => dir(Math.PI / 2), opts); // the same pace in a straight line
  for (const w of opts.sprint ? [1.5, 3, 5] : [1.5, 3, 5, 7, 10]) {
    const r = run(circle(w), opts);
    ok(!r.bad && r.off < 0.03 + 0.03 * w && r.offMax < 0.1 + 0.05 * w, `${label}, the stick round at ${w} rad/s: he faces his run (off it ${f2(r.off)} rad on average, ${f2(r.offMax)} at most)`);
    ok(r.cuts === 0, `${label}, ${w} rad/s: no plant-and-cut out of a steady circle`);
    ok(r.roll < -0.04 && r.lead > 0, `${label}, ${w} rad/s: turning left he tips left (roll ${f2(r.roll)}) and faces ahead of the engine yaw`);
    ok(r.rollMax < T.TURN_LEAN_MAX + 0.06, `${label}, ${w} rad/s: the bank stays under its limit (${f2(r.rollMax)})`);
    ok(r.drive < 0.25 && Math.abs(r.pitch - line.pitch) < 0.07, `${label}, ${w} rad/s: the pull of the curve is not a drive phase (pitch ${f2(r.pitch)} vs ${f2(line.pitch)} straight)`);
    ok(r.headMin > 1.2 && r.headMax < 2.4, `${label}, ${w} rad/s: he stays on his feet (head ${f2(r.headMin)}..${f2(r.headMax)})`);
  }
}
{
  // it used to trail: the same circle with the turn following switched off
  const old = run(circle(5), { tune: { YAW_TRACK_MAX: 0 } });
  const now = run(circle(5));
  ok(old.off > 0.6 && now.off < 0.15, `5 rad/s without the following he trails the run by ${f2(old.off)} rad, with it ${f2(now.off)}`);
  // both ways alike
  const cw = run((t) => dir(Math.PI / 2 - 5 * t));
  ok(Math.abs(cw.roll + now.roll) < 0.03 && cw.roll > 0.04 && cw.lead < 0, `the other way round is the mirror image (roll ${f2(now.roll)} / ${f2(cw.roll)})`);
  ok(Math.abs(cw.tilt + now.tilt) < 0.02, 'so is the head');
  // the bank: grows with the curve, then the soft limit; a very tight circle banks less
  const b3 = run(circle(3));
  const b5 = now;
  const b10 = run(circle(10));
  ok(-b3.roll < -b5.roll && -b3.roll > 0.12, `a tighter curve banks more (${f2(-b3.roll)} at 3 rad/s, ${f2(-b5.roll)} at 5)`);
  const radius = b10.speed / 10;
  ok(-b10.roll < T.TURN_LEAN_TIGHT * radius + 0.04 && -b10.roll < -b5.roll, `a very tight circle (radius ${f2(radius)}) banks no further than its radius allows (${f2(-b10.roll)})`);
  // the head takes part of the bank back
  ok(b5.tilt > 0.05 && Math.abs(b5.tilt - T.TURN_HEAD_LEVEL * -b5.roll) < 0.06, `the head stays nearer level (tipped back ${f2(b5.tilt)} of a ${f2(-b5.roll)} bank)`);
  // quicker, lower steps
  const cadence = (r) => r.v.stridePhase;
  ok(cadence(b5) > cadence(straight) * 1.05, 'the steps of a curve are quicker than those of a straight run');
  ok(b5.headMax < straight.headMax - 0.02, `...and the hips lower (head ${f2(b5.headMax)} vs ${f2(straight.headMax)})`);
}

// ---- a single change of direction ----------------------------------------------------------------------
{
  const FLICK = 72; // frame of the flick
  const trace = [];
  const r = run((t) => dir(t < FLICK / 60 ? Math.PI / 2 : Math.PI), { frames: 170, from: 60, each: (e) => trace.push(e) });
  const after = trace.filter((e) => e.k >= FLICK);
  // signed turn done so far, from the old heading (the turn is to the left: positive)
  const done = (e) => wrap(e.yaw - Math.PI / 2);
  const most = Math.max(...after.map(done));
  ok(most < Math.PI / 2 + 0.06, `a 90 degree change of direction: no overshoot (turned ${f2(most)} rad at most)`);
  const settled = after.find((e) => Math.abs(done(e) - Math.PI / 2) < 0.15);
  ok(settled && settled.k - FLICK <= 20, `...done within ${settled ? ((settled.k - FLICK) / 60).toFixed(2) : '?'} s`);
  ok(r.rateMax < 13 && r.cuts === 0, `...at a turn rate he can hold (up to ${r.rateMax.toFixed(1)} rad/s), no plant`);
  const before = trace.filter((e) => e.k < FLICK);
  ok(before.every((e) => Math.abs(e.rate) < 0.05), 'before it he runs dead straight');
}
{
  const r = run((t) => dir(t < 1.2 ? Math.PI / 2 : -Math.PI / 2), { frames: 170, from: 60 });
  ok(r.cuts === 1, 'a reversal at a run is still the plant-and-cut');
}

// ---- a circle let go -----------------------------------------------------------------------------------
{
  const STOP = 96;
  const trace = [];
  const r = run((t) => dir(Math.PI / 2 + 6 * Math.min(t, STOP / 60)), { frames: 180, from: 60, each: (e) => trace.push(e) });
  const end = Math.PI / 2 + 6 * (STOP / 60);
  const after = trace.filter((e) => e.k >= STOP);
  const past = Math.max(...after.map((e) => wrap(e.yaw - end)));
  ok(past > 0 && past < 0.32, `a circle let go: a small follow-through (${f2(past)} rad past the new line)`);
  const settled = after.find((e) => after.filter((x) => x.k >= e.k).every((x) => Math.abs(wrap(x.yaw - end)) < 0.06));
  ok(settled && settled.k - STOP <= 30, `...settled within ${settled ? ((settled.k - STOP) / 60).toFixed(2) : '?'} s`);
  ok(Math.abs(r.v._yawTrack) < 0.01 && Math.abs(r.v.bodyPivot.rotation.z) < 0.05 && Math.abs(r.v.nodes.head.rotation.z) < 0.03, '...upright again, nothing left of the turn');
}
{
  // the circle swung back the other way: he follows the new turn too
  const r = run((t) => dir(Math.PI / 2 + (t < 1.4 ? 6 * t : 6 * 1.4 - 6 * (t - 1.4))), { frames: 200, from: 120 });
  ok(r.off < 0.2 && r.cuts === 0, `a circle swung back the other way: he follows it (off the run ${f2(r.off)} rad on average)`);
}

// ---- other frame rates ---------------------------------------------------------------------------------
for (const fps of [30, 144]) {
  const r = run(circle(5), { dt: 1 / fps, frames: Math.round(5 * fps), from: Math.round(1.5 * fps) });
  ok(!r.bad && r.off < 0.2 && r.cuts === 0 && r.roll < -0.2, `${fps} fps: the same circle (off the run ${f2(r.off)} rad, roll ${f2(r.roll)})`);
}

// ---- untouched: a turn on the spot, a keeper ---------------------------------------------------------------
const MATCH = { phase: 'playing', ball: { pos: { x: 0, y: 0.4, z: -40 }, shotInFlight: false }, players: [] };
const OPTS = { match: MATCH, ballPos: MATCH.ball.pos };
{
  const v = figure();
  let stepping = 0;
  for (let k = 0; k < 150; k++) {
    const yaw = Math.PI / 2 + (k > 40 ? (k - 40) * (4 / 60) : 0);
    v.sync({ id: 'p', team: 'red', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw, speed: 0, animState: 'idle', stamina: 1 }, 1 / 60, OPTS);
    if (v._turnStepping) stepping++;
  }
  ok(v._yawTrack === 0 && v.yawLead === 0 && stepping > 60, `turning on the spot: the spring as before, he steps round (${stepping} frames)`);
}
{
  const gk = figure(true);
  for (let k = 0; k < 200; k++) {
    const a = Math.PI / 2 + 5 * (k / 60);
    gk.sync({ id: 'gk', team: 'red', isGK: true, pos: { x: 0, y: 0, z: 0 }, vel: { x: Math.sin(a) * 6, y: 0, z: Math.cos(a) * 6 }, yaw: a, speed: 6, animState: 'run', stamina: 1 }, 1 / 60, OPTS);
  }
  ok(gk._yawTrack === 0 && gk.yawLead === 0 && finite(gk), 'a keeper keeps his own footwork');
}
{
  // a man who does not face his run (backpedalling: the engine yaw away from the velocity) follows nothing
  const v = figure();
  for (let k = 0; k < 200; k++) {
    const a = Math.PI / 2 + 4 * (k / 60);
    v.sync({ id: 'p', team: 'red', pos: { x: 0, y: 0, z: 0 }, vel: { x: -Math.sin(a) * 4, y: 0, z: -Math.cos(a) * 4 }, yaw: a, speed: 4, animState: 'run', stamina: 1 }, 1 / 60, OPTS);
  }
  ok(v._yawTrack === 0 && v.yawLead === 0, 'backpedalling round a circle: no following (he does not face his run)');
}

// ---- the head tilt channel -----------------------------------------------------------------------------
{
  const v = figure();
  applyKlocuchPose(v.nodes, { head: 0.2, nod: 0.1 });
  ok(v.nodes.head.rotation.z === 0, 'a pose without tilt leaves the head upright (celebrations, legends, the capo)');
  applyKlocuchPose(v.nodes, { tilt: 0.2 });
  ok(Math.abs(v.nodes.head.rotation.z - 0.2) < 1e-9, 'tilt tips the head');
}

// ---- wiring ---------------------------------------------------------------------------------------------
const mesh = readFileSync(new URL('../src/scene/playerMesh.js', import.meta.url), 'utf8');
const contact = readFileSync(new URL('../src/scene/ballContact.js', import.meta.url), 'utf8');
ok(/p\.tilt = -p\.tilt;/.test(mesh) && /'tilt'/.test(mesh.match(/const OVERRIDE_NEUTRAL = \[[^\]]*\]/)[0]), 'tilt is mirrored with the pose and eased back under an external pose');
ok(/v\.yawLead/.test(contact), 'the drawn ball comes round with the body in a curve (ballContact.js)');

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
