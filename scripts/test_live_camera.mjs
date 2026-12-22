// node scripts/test_live_camera.mjs
// KAMERA „NA ŻYWO” (src/scene/liveCamera.js + camera.js mode 'live'): framing rules, then a real AI match watched
// through it and through „Akcja”: the ball stays in the picture, the figures are bigger, the zoom does not pump.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MatchEngine } from '../src/game/matchEngine.js';
import { StadiumCameraController } from '../src/scene/camera.js';
import { LIVE_CAM, createLiveCam, liveFrame, liveWidth } from '../src/scene/liveCamera.js';
import { pipsGate } from '../src/ui/offscreenPipsCore.js';

let s = 7;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let checks = 0;
const ok = (v, msg) => {
  assert.ok(v, msg);
  checks++;
};

// ---- rules
const man = (id, team, x, z, extra = {}) => ({ id, team, pos: { x, y: 0, z }, vel: { x: 0, z: 0 }, ...extra });
const st = (ball, players, extra = {}) => ({ ball: { pos: ball, vel: { x: 0, y: 0, z: 0 }, lastTouchTeam: 'red', ...extra }, players });
const width = (ball, players, extra = {}, more = {}) => liveWidth({ state: st(ball, players, extra), ball, ...more }).w;
const mid = [man(1, 'red', 0, 0, { hasBall: true }), man(2, 'red', 5, 4), man(3, 'red', -4, -5)];
const calm = width({ x: 0, y: 0.4, z: 0 }, mid);
ok(calm >= LIVE_CAM.W_MIN && calm < 32, `midfield: a medium shot (${calm.toFixed(1)} m)`);
const run = width({ x: 0, y: 0.4, z: 0 }, [man(1, 'red', 0, 0, { hasBall: true, vel: { x: 9.6, z: 0 } }), man(2, 'red', 12, 4), man(3, 'red', 11, -6)]);
ok(run > calm + 4, `a break pulls back (${run.toFixed(1)})`);
const box = width({ x: 25, y: 0.4, z: 2 }, [man(1, 'red', 25, 2, { hasBall: true }), man(2, 'red', 22, -4)]);
ok(box < calm - 2, `the box: tight (${box.toFixed(1)})`);
ok(width({ x: 0, y: 6, z: 0 }, mid.map((p) => ({ ...p, hasBall: false })), {}, { long: 1 }) === LIVE_CAM.W_MAX, 'a long ball: the widest');
ok(width({ x: -28, y: 1, z: 0 }, [man(9, 'red', -28, 0, { hasBall: true, isGK: true })]) >= LIVE_CAM.W_KEEPER, 'the keeper on the ball: wide, though in the box');
ok(width({ x: 25, y: 0.4, z: 0 }, mid, {}, { shared: true }) === LIVE_CAM.W_SHARED, 'two players on one screen: everything in');
{
  // the frame leans the way the side on the ball goes, and never shows much past the goal line
  const S = createLiveCam();
  const c = { state: st({ x: 0, y: 0.4, z: 0 }, mid), ball: { x: 0, y: 0.4, z: 0 }, focusX: 0, focusZ: 0, attackDir: { red: 1, blue: -1 }, aspect: 16 / 9, snap: true, sway: 0 };
  ok(liveFrame(S, c, 1 / 60).lookX > 2, 'room ahead of the attack');
  const g = { ...c, state: st({ x: 29, y: 0.4, z: 0 }, [man(1, 'red', 29, 0, { hasBall: true })]), ball: { x: 29, y: 0.4, z: 0 }, focusX: 29 };
  for (const aspect of [4 / 3, 16 / 9, 2.17]) {
    const f = liveFrame(createLiveCam(), { ...g, aspect }, 1 / 60);
    ok(f.lookX + f.width / 2 <= 30 + LIVE_CAM.PAST_GOAL + 0.01, `aspect ${aspect.toFixed(2)}: the picture ends just behind the goal`);
  }
  for (let z = -19; z <= 19; z += 1) {
    const f = liveFrame(createLiveCam(), { ...c, focusZ: z }, 1 / 60);
    ok(f.camZ <= LIVE_CAM.CAM_Z_MAX && f.fov <= LIVE_CAM.FOV_RANGE[1] && f.camY > 4, `z ${z}: clear of the near stand`);
  }
}
ok(pipsGate({ phase: 'playing', ball: {}, players: [man(1, 'red', 0, 0, { hasBall: true })] }, 'red', { mode: 'live' }), 'the arrows to team-mates out of the picture work under it');

// ---- a match
const DT = 1 / 60;
const v = new THREE.Vector3();
function watch(modes, seconds) {
  const e = new MatchEngine({ humanTeams: ['red'] });
  e.startMatch({ halfDurationSec: 60 });
  e.humanTeams = []; // the computer plays both sides
  const cams = modes.map((m) => {
    const c = new StadiumCameraController(16 / 9);
    c.setDraftMode(false);
    c.setMode(m);
    c.snapNext = true;
    return { c, m, n: 0, ballIn: 0, mateN: 0, mateIn: 0, size: 0, jerk: 0, last: null, lastV: null, fovSum: 0, fov: null, turns: 0, dir: 0, ext: null };
  });
  for (let i = 0; i < seconds * 60; i++) {
    e.update(DT);
    const state = e.getState();
    for (const p of state.players) p.isControlled = false;
    state.controlledId = null;
    for (const k of cams) {
      k.c.update(state, DT);
      const cam = k.c.camera;
      cam.updateMatrixWorld();
      if (state.phase !== 'playing' || state.setPiece) {
        k.last = null;
        k.lastV = null;
        continue;
      }
      k.n++;
      const inPic = (p, y) => {
        v.set(p.x, y ?? p.y, p.z).project(cam);
        return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
      };
      if (inPic(state.ball.pos)) k.ballIn++;
      const o = state.players.find((p) => p.hasBall && !p.isGK);
      if (o) {
        const mates = state.players.filter((p) => p.team === o.team && p !== o && !p.isGK).map((p) => [Math.hypot(p.pos.x - o.pos.x, p.pos.z - o.pos.z), p]).sort((a, b) => a[0] - b[0]).slice(0, 2);
        for (const [, p] of mates) {
          k.mateN++;
          if (inPic(p.pos, 0.9)) k.mateIn++;
        }
        const top = v.set(o.pos.x, 1.9, o.pos.z).project(cam).y;
        k.size += ((top - v.set(o.pos.x, 0, o.pos.z).project(cam).y) / 2) * 720;
        k.sizeN = (k.sizeN || 0) + 1;
      }
      // zoom pumping: how often it changes its mind (turns of more than 1 degree)
      const f = cam.fov;
      k.ext ??= f;
      if ((k.dir >= 0 && f > k.ext) || (k.dir <= 0 && f < k.ext)) {
        if (Math.abs(f - k.ext) > 0) k.dir ||= Math.sign(f - k.ext);
        k.ext = f;
      } else if (Math.abs(f - k.ext) > 1) {
        k.turns++;
        k.dir = -k.dir;
        k.ext = f;
      }
      // steadiness: the lens' acceleration
      const pos = cam.position.clone();
      if (k.last) {
        const vel = pos.clone().sub(k.last).divideScalar(DT);
        if (k.lastV) k.jerk = Math.max(k.jerk * 0.99999, 0) + vel.clone().sub(k.lastV).length() / DT;
        k.lastV = vel;
      }
      k.last = pos;
    }
  }
  return Object.fromEntries(cams.map((k) => [k.m, { ball: k.ballIn / k.n, mates: k.mateIn / k.mateN, px: k.size / k.sizeN, acc: k.jerk / k.n, turnsPerMin: k.turns / (k.n / 3600), sec: Math.round(k.n / 60) }]));
}
const r = watch(['live', 'action'], 130);
for (const [m, x] of Object.entries(r)) console.log(m.padEnd(7), `ball in ${(x.ball * 100).toFixed(1)} %, two nearest mates in ${(x.mates * 100).toFixed(1)} %, carrier ${x.px.toFixed(0)} px of 720, lens acc ${x.acc.toFixed(1)} m/s2, zoom turns ${x.turnsPerMin.toFixed(1)}/min (${x.sec} s of play)`);
ok(r.live.ball > 0.985, 'the ball is in the picture');
ok(r.live.mates > 0.9, 'the two nearest team-mates are in the picture');
ok(r.live.px > r.action.px * 1.22, 'the figures are at least a fifth bigger than under „Akcja”');
ok(r.live.turnsPerMin < 22, 'the zoom does not pump');
ok(r.live.acc < r.action.acc * 1.8, 'the lens moves as calmly');
console.log(`live camera: ${checks} checks ok`);
