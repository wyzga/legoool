// The trail behind a super / hiper shot (scene/superShotFx.js: followBall, Ribbon): the same path at any frame
// rate, and strands that come out of the ball, never wider than it.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { followBall, Ribbon, TRAIL } from '../src/scene/superShotFx.js';
import { BALL_RADIUS } from '../src/game/constants.js';

const V = (x = 0, y = 1, z = 0) => new THREE.Vector3(x, y, z);
const path = () => Array.from({ length: 84 }, () => V());

// a ball at `speed` for `sec` seconds, drawn at `fps`
function fly(fps, speed, sec) {
  const s = path();
  let n = followBall(s, 0, V());
  for (let i = 1; i <= Math.round(sec * fps); i++) n = followBall(s, n, V((i / fps) * speed));
  return { s, n };
}

// the same length at 30, 60 and 240 fps, in slow motion too (it used to stay at one point there)
for (const speed of [4, 35]) {
  const runs = [30, 60, 240].map((fps) => fly(fps, speed, 0.4));
  for (const { s, n } of runs) {
    assert.ok(Math.abs(n - runs[0].n) <= 1, `samples ${runs.map((r) => r.n)} at ${speed} m/s`);
    assert.ok(Math.abs(s[0].x - speed * 0.4) < 1e-6, 'the first sample is the ball');
    for (let i = 2; i < n; i++) assert.ok(Math.abs(s[i - 1].distanceTo(s[i]) - TRAIL.STEP) < 1e-6, 'even steps');
  }
  assert.ok(runs[0].n > 5, `the trail grows at ${speed} m/s`);
}
// a cut starts it again
{
  const { s, n } = fly(60, 35, 0.4);
  assert.equal(followBall(s, n, V(-30)), 1);
}

// strands of both shots: nothing beyond the ball's width, dark at its centre and at the tail
const { s, n } = fly(60, 35, 1);
const group = new THREE.Group();
for (const o of [{ width: 0.44 }, { width: 0.09, spiral: 0.34 }]) {
  const r = new Ribbon(group, 84, { color: new THREE.Color(1, 1, 1), ...o });
  r.update(s, n, V(20, 6, 14), 0.3, 1);
  assert.equal(r.mesh.visible, true);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const off = Math.max(Math.hypot(r.pos[i * 6 + 1] - 1, r.pos[i * 6 + 2]), Math.hypot(r.pos[i * 6 + 4] - 1, r.pos[i * 6 + 5]));
    assert.ok(off <= BALL_RADIUS + 1e-3, `strand ${off.toFixed(2)} from the ball's path`);
    peak = Math.max(peak, r.col[i * 6]);
  }
  assert.ok(peak > 0.6, `peak ${peak}`);
  assert.equal(r.col[0], 0, 'dark at the centre of the ball');
  assert.ok(r.col[(n - 1) * 6] < 0.02, 'dark at the tail');
  r.dispose();
}
console.log('shot trail: ok');
