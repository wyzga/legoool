// Animation looks (scene/animLooks.js + scene/playerMesh.js): the slide tackle, the slip and the keeper's saves
// each come in several looks the renderer rolls when the engine starts the move. This drives a real figure
// (klocuchFigure.js, a stub canvas instead of the DOM) through every look and checks:
//   - the rolls: weights, edges, every look turns up in a few hundred moves
//   - each look plays: no NaN in the figure, the body really goes down (head height), it ends back on its feet
//     upright, a full-turn look (bączek, piruet) ends with no turn left over
//   - the keeper: each save technique maps to its looks, the look is the one he dives with, the kip-up follows
//     the fall onto the back (przewrót w tył), every dive ends standing
// Presentation only: no engine here.
//   node scripts/test_anim_looks.mjs
import * as THREE from 'three';
import { SLIDE_LOOKS, SLIP_LOOKS, SAVE_LOOKS, pickLook, saveLook } from '../src/scene/animLooks.js';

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
const { buildKlocuchFigure } = await import('../src/scene/klocuchFigure.js');
const { LegoPlayerVisual } = await import('../src/scene/playerMesh.js');

let seed = 7;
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
const DT = 1 / 60;

// ---- the rolls ------------------------------------------------------------------------------------------
ok(pickLook(SLIDE_LOOKS, 0) === 'slide' && pickLook(SLIDE_LOOKS, 0.9999) === 'slideScissor', 'pickLook: the first look at 0, the last just under 1');
ok(pickLook(SLIDE_LOOKS, NaN) === 'slide' && pickLook(SLIDE_LOOKS, 7) === 'slideScissor', 'pickLook: a bad roll still gives a look');
for (const [name, list] of [['slide', SLIDE_LOOKS], ['slip', SLIP_LOOKS]]) {
  const total = list.reduce((s, [, w]) => s + w, 0);
  const N = 20000;
  const n = {};
  for (let i = 0; i < N; i++) {
    const l = pickLook(list, i / N);
    n[l] = (n[l] || 0) + 1;
  }
  ok(list.every(([l, w]) => Math.abs(n[l] / N - w / total) < 0.002), `${name}: each look comes up as often as its weight`);
}
for (const [kind, list] of Object.entries(SAVE_LOOKS)) {
  const sum = list.reduce((s, [, w]) => s + w, 0);
  ok(Math.abs(sum - 1) < 1e-9, `saves: the ${kind} shares add up to 1`);
  const seen = new Set();
  for (let i = 0; i < 100; i++) seen.add(saveLook(kind, i / 100));
  ok(seen.size === list.length, `saves: every ${kind} look is reachable (${[...seen].join(', ')})`);
}
ok(saveLook('smother', 0.5) === null && saveLook(undefined, 0.5) === null, 'saves: a technique with no looks has none');

// ---- a real figure ----------------------------------------------------------------------------------------
function figure(isGK = false) {
  const fig = buildKlocuchFigure({
    colors: { skin: '#f2c89e', hair: '#2a1810', jersey: '#c8102e', glove: '#1b2028', boot: '#111111', bootStripe: '#ffffff' },
    look: {},
    preset: 'standard',
    height: 2.35,
    gloves: isGK,
    longSleeves: isGK,
  });
  const v = new LegoPlayerVisual({ id: isGK ? 'gk' : 'p', team: 'red', slot: isGK ? 0 : 3, isGK, playerData: { name: 'Test' }, modelRoot: fig.root, rigNodes: fig.nodes, modelFacingYawOffset: 0, limbSwingSign: 1, shadowTex: null });
  return v;
}
const _w = new THREE.Vector3();
function headY(v) {
  v.root.updateMatrixWorld(true);
  return v.nodes.head.getWorldPosition(_w).y;
}
function finite(v) {
  v.root.updateMatrixWorld(true);
  let good = true;
  v.root.traverse((o) => {
    const e = o.matrixWorld.elements;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) good = false;
  });
  return good;
}
const upright = (v) => Math.abs(v.bodyPivot.rotation.x) < 0.25 && Math.abs(v.bodyPivot.rotation.z) < 0.15 && Math.abs(v.bodyPivot.rotation.y) < 0.05;

const RUN = (yaw = Math.PI / 2, sp = 7) => ({ id: 'p', team: 'red', pos: { x: 0, y: 0, z: 0 }, vel: { x: Math.sin(yaw) * sp, y: 0, z: Math.cos(yaw) * sp }, yaw, speed: sp, animState: sp > 0 ? 'run' : 'idle', stamina: 1 });
const MATCH = { phase: 'playing', ball: { pos: { x: 0, y: 0.4, z: -40 }, shotInFlight: false }, players: [] };
const opts = { match: MATCH, ballPos: { x: 0, y: 0.4, z: -40 } };

/** Runs one move: `frame(k)` is the engine state k frames in; `force(v)` sets the look on the first frame. */
function play(v, frames, frame, force) {
  for (let k = -40; k < 0; k++) v.sync(frame(k), DT, opts);
  let minHead = Infinity;
  let bad = false;
  for (let k = 0; k < frames; k++) {
    v.sync(frame(k), DT, opts);
    if (k === 0) force(v);
    if (!finite(v)) bad = true;
    minHead = Math.min(minHead, headY(v));
  }
  return { minHead, bad };
}

const standing = (() => {
  const v = figure();
  for (let k = 0; k < 60; k++) v.sync(RUN(Math.PI / 2, 0), DT, opts);
  return headY(v);
})();
ok(standing > 1.3 && standing < 2.4, `a standing figure's head (the neck joint) is at ${standing.toFixed(2)}`);

// Air finishes and the upper body's independent side bend on a shoulder challenge.
for (const side of [-1, 1]) {
  const v = figure();
  const frame = k => {
    const state = RUN();
    if (k >= 0 && k < 39) state.aerial = { kind: 'header', style: 'hdGlance', side, contactT: 0.24, t: k * DT };
    return state;
  };
  const { bad } = play(v, 90, frame, noop);
  ok(!bad && upright(v), 'glancing header: lands upright, side ' + side);
  v.setBodyContact(0, 0, 1, side);
  for (let k = 0; k < 40; k++) v.sync(RUN(), DT, opts);
  ok(finite(v) && v.nodes.torso.rotation.z * side < -0.07 && v.nodes.head.rotation.z * side > 0, 'shoulder: bends towards opponent and balances head, side ' + side);
}
{
  const v = figure();
  const frame = k => ({ ...RUN(), kickTimer: k >= 0 ? Math.max(0, 0.32 - k * DT) : 0, kickKind: 'lowVolley', kickPower: 0.85 });
  const { bad } = play(v, 90, frame, x => ok(x._kick?.kind === 'lowVolley', 'low volley starts at contact'));
  ok(!bad && upright(v), 'low volley: returns to running');
}

// ---- WŚLIZG: every look ---------------------------------------------------------------------------------
for (const [look] of SLIDE_LOOKS) {
  const v = figure();
  const frame = (k) => {
    const s = RUN();
    if (k < 0) return s;
    const t = k * DT;
    const sp = 9 * Math.exp(-5 * t);
    return { ...s, vel: { x: sp, y: 0, z: 0 }, speed: sp, tackleTimer: Math.max(0, 0.42 - t), tackleKind: 'slide', animState: t < 0.42 ? 'tackle' : 'run' };
  };
  let started = null;
  const r = play(v, 60, frame, (vv) => {
    started = vv._tackle ? { ...vv._tackle } : null;
    if (vv._tackle) {
      vv._tackle.look = look;
      vv._tackle.mirror = false;
    }
  });
  ok(started && started.kind === 'slide' && SLIDE_LOOKS.some(([l]) => l === started.look), `slide ${look}: the engine's slide starts a rolled look (${started?.look})`);
  ok(!r.bad, `slide ${look}: no NaN in the figure`);
  ok(r.minHead < standing * 0.72, `slide ${look}: he goes down (head ${r.minHead.toFixed(2)} of ${standing.toFixed(2)})`);
  for (let k = 0; k < 60; k++) v.sync(RUN(), DT, opts);
  ok(!v._tackle && upright(v) && headY(v) > standing * 0.85, `slide ${look}: back up and running, no turn left over (spin ${v.bodyPivot.rotation.y.toFixed(3)})`);
}
{
  const v = figure();
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    v._prevTackleT = 0;
    v._startTackle({ tackleKind: 'slide' });
    seen.add(v._tackle.look);
    v._startTackle({ tackleKind: 'poke' });
    if (v._tackle.look !== 'poke') seen.add('BAD poke');
  }
  ok(SLIDE_LOOKS.every(([l]) => seen.has(l)) && !seen.has('BAD poke'), `slide: 200 slides show all ${SLIDE_LOOKS.length} looks, the poke keeps its own`);
}

// ---- POŚLIZG: every look ---------------------------------------------------------------------------------
for (const [look] of SLIP_LOOKS) {
  const v = figure();
  const frame = (k) => {
    const s = RUN();
    if (k < 0) return s;
    const t = k * DT;
    const sp = 5 * Math.exp(-3 * t);
    const stun = Math.max(0, 1.15 - t);
    return { ...s, vel: { x: sp, y: 0, z: 0 }, speed: sp, stunTimer: stun, slipT: stun, animState: 'idle' };
  };
  const r = play(v, 75, frame, (vv) => {
    if (vv._stun) {
      vv._stun.look = look;
      vv._stun.mirror = false;
    }
  });
  ok(!r.bad, `slip ${look}: no NaN in the figure`);
  ok(r.minHead < standing * (look === 'windmill' ? 0.8 : 0.72), `slip ${look}: he goes down (head ${r.minHead.toFixed(2)})`);
  for (let k = 0; k < 40; k++) v.sync({ ...RUN(Math.PI / 2, 0) }, DT, opts);
  ok(!v._stun && upright(v) && headY(v) > standing * 0.9, `slip ${look}: back on his feet, no turn left over (spin ${v.bodyPivot.rotation.y.toFixed(3)})`);
}
{
  const v = figure();
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    v._startStun(true);
    seen.add(v._stun.look);
  }
  v._startStun(false);
  ok(SLIP_LOOKS.every(([l]) => seen.has(l)) && v._stun.kind !== 'slip' && v._stun.look === null, `slip: 300 slips show all ${SLIP_LOOKS.length} looks, other stuns have none`);
}

// ---- PARADY: every technique and look ---------------------------------------------------------------------
const DIVE = { side: 0.64, top: 0.64, low: 0.64, tip: 0.64, leg: 0.5, star: 0.55 };
for (const [kind, list] of Object.entries(SAVE_LOOKS)) {
  let acc = 0;
  for (const [look, share] of list) {
    const roll = acc + share / 2;
    acc += share;
    const v = figure(true);
    const onFeet = kind === 'leg' || kind === 'star';
    const dur = DIVE[kind];
    const down = onFeet ? 0 : 0.38;
    const frame = (k) => {
      const s = { ...RUN(0, 0), id: 'gk', gkPose: 'set' };
      if (k < 0) return s;
      const t = k * DT;
      if (t < dur) {
        return { ...s, diveTimer: dur - t, gkDiveElapsed: t, gkDiveDuration: dur, gkPose: 'dive', animState: 'dive', diveDir: 1, gkSave: kind, gkDiveLift: kind === 'top' ? 1 : kind === 'low' ? 0 : 0.7, gkDiveTheta: kind === 'tip' ? 0.6 : 1.4 };
      }
      if (t < dur + down) return { ...s, gkDiveElapsed: dur, gkDiveDuration: dur, gkPose: 'down', animState: 'dive', diveDir: 1, gkSave: kind };
      return s;
    };
    let lookNow = null;
    let kip = false;
    const frames = Math.round((dur + down + 1.0) / DT);
    for (let k = -40; k < 0; k++) v.sync(frame(k), DT, opts);
    let bad = false;
    let minHead = Infinity;
    for (let k = 0; k < frames; k++) {
      v.sync(frame(k), DT, opts);
      if (k === 0) v._diveVar = roll;
      if (k * DT < dur && k > 2) lookNow = v._saveLookNow;
      if (v._gkUp && v._gkUp.dur === 0.64) kip = true;
      if (!finite(v)) bad = true;
      minHead = Math.min(minHead, headY(v));
    }
    ok(lookNow === look, `save ${kind}/${look}: dives with that look (${lookNow})`);
    ok(!bad, `save ${kind}/${look}: no NaN in the figure`);
    if (!onFeet) ok(minHead < 1.0, `save ${kind}/${look}: ends up on the grass (head ${minHead.toFixed(2)})`);
    if (kind === 'tip') ok(kip === (look === 'back'), `save tip/${look}: ${look === 'back' ? 'kips up off his back' : 'gets up the usual way'}`);
    ok(!v._gkUp && upright(v) && headY(v) > standing * 0.85, `save ${kind}/${look}: back on his feet in his stance`);
  }
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
