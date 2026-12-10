// Frame limit (src/game/frameLimit.js) and "is the city in the picture" (src/scene/surroundings.js outOfView):
// the two rules that decide how much the game draws.
//   node scripts/test_frame_limit_city.mjs
import * as THREE from 'three';
import { FPS_LIMIT, RefreshMeter, getFpsCap, isFpsLimited, setFpsLimited, skipRefresh } from '../src/game/frameLimit.js';
import { Surroundings } from '../src/scene/surroundings.js';

let fails = 0;
let checks = 0;
const ok = (cond, msg) => {
  checks++;
  if (!cond) {
    fails++;
    console.error('FAIL', msg);
  }
};

// ---- frame limit: frames a second a screen of `hz` ends up with
const drawn = (hz, cap) => {
  const period = 1000 / hz;
  const meter = new RefreshMeter();
  let last = 0;
  let n = 0;
  const from = 2000;
  const to = 6000;
  for (let i = 1; i * period <= to; i++) {
    const now = i * period + (i % 3 === 0 ? 0.35 : i % 3 === 1 ? -0.3 : 0); // (a display's clock is never exact)
    const refreshMs = meter.note(now);
    if (skipRefresh(now - last, cap, refreshMs)) continue;
    last = now;
    if (now >= from) n++;
  }
  return n / ((to - from) / 1000);
};
ok(FPS_LIMIT === 60 && getFpsCap() === 60 && isFpsLimited(), 'the limit is on (60) by default');
for (const [hz, want] of [[60, 60], [75, 75], [90, 90], [100, 50], [120, 60], [144, 72], [165, 55], [240, 60], [360, 60]]) {
  const got = drawn(hz, 60);
  ok(Math.abs(got - want) <= 1.5, `${hz} Hz with the limit: ${got.toFixed(1)} fps, expected ~${want}`);
}
for (const hz of [60, 144, 240]) {
  const got = drawn(hz, 0);
  ok(Math.abs(got - hz) <= 1.5, `${hz} Hz without the limit: ${got.toFixed(1)} fps`);
}
ok(setFpsLimited(false) === 0 || getFpsCap() === 0, 'the limit can be switched off');
ok(!isFpsLimited() && !skipRefresh(1, getFpsCap(), 4), 'no limit: nothing is skipped');
setFpsLimited(true);
ok(getFpsCap() === 60, 'and back on');

// ---- the city: hidden only when no sight line can leave the bowl
const out = Surroundings.prototype.outOfView;
const cam = (pos, at, fov = 44, aspect = 16 / 9) => {
  const c = new THREE.PerspectiveCamera(fov, aspect, 0.1, 800);
  c.position.set(...pos);
  c.lookAt(...at);
  c.updateMatrixWorld(true);
  return c;
};
const hidden = (pos, at, fov, aspect) => out.call({}, cam(pos, at, fov, aspect), -1);
// the match cameras (the main stand, cut away, is on the -z side)
ok(hidden([-2.7, 15.5, -22.9], [0, 0.5, 0]), 'action camera, ball in midfield: the city is not drawn');
ok(hidden([-24.5, 15.5, -27.6], [-30, 0.5, -19]), 'action camera, ball in the near corner');
ok(hidden([4.9, 15.5, -19.4], [10, 0.5, 6]), 'action camera, ball on the far side');
ok(hidden([0.6, 41.5, -27.4], [0, 0, -2]), 'tactical camera');
ok(hidden([0.7, 22.2, -34.5], [0, 0, 0]), 'broadcast camera, ball in midfield');
// everything that can see past the stands keeps it
ok(!hidden([-9.7, 3.8, 3.7], [20, 1.5, 3]), 'the low camera on the grass looks over the stands');
ok(!hidden([0, 60, -130], [0, 5, 0]), 'a camera outside the stadium (the intro)');
ok(!hidden([0, 10, 20], [0, 6, -40]), 'a camera looking at the main stand');
ok(!hidden([0, 12, -10], [0, 40, 30]), 'a camera looking up at the sky');
ok(!hidden([-33.6, 1.4, -1.1], [0, 1.5, 0]), 'a replay camera at pitch level');
ok(!hidden([0, 15.5, -22.9], [0, 9, 40]), 'the action camera tilted up to the roof of the far stand');
ok(!hidden([0, 0.2, 0], [10, 0, 0]), 'a camera at ground level');

console.log(`${checks - fails}/${checks} checks passed`);
process.exit(fails ? 1 : 0);
