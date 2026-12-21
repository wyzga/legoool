// ?lysy easter egg (game/easterEggs.js): the link parameter, and the intro's cut away to the bald capo
// (scene/introShots.js CAPO_SHOT): where it sits in the walkout (alone and after the Twierdza choreo), the
// camera round the nest clear of the capo and of the fans in the Młyn, and the timeline without ?lysy unchanged.
// Run: node scripts/test_lysy.mjs
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { isLysyEgg, LYSY_NICK } from '../src/game/easterEggs.js';
import { buildTimeline, cameraAt, createFpvRig, makePose, CAPO_SHOT, TIFO_SHOT } from '../src/scene/introShots.js';
import { TIFO } from '../src/scene/introTifo.js';

let fails = 0;
const ok = (cond, msg) => {
  if (cond) console.log(`  OK  ${msg}`);
  else {
    fails++;
    console.log(`  FAIL ${msg}`);
  }
};

console.log('link parameter');
const withSearch = (search, fn) => {
  const had = 'window' in globalThis;
  const old = globalThis.window;
  globalThis.window = { location: { search } };
  try {
    return fn();
  } finally {
    if (had) globalThis.window = old;
    else delete globalThis.window;
  }
};
ok(withSearch('?lysy', isLysyEgg) === true, 'bare ?lysy switches it on');
ok(withSearch('?debug=1&lysy=1', isLysyEgg) === true, '&lysy=1 among other parameters');
ok(withSearch('', isLysyEgg) === false, 'no parameter: off');
ok(withSearch('?lysyy=1&glysy', isLysyEgg) === false, 'other names that contain it: off');
ok(isLysyEgg() === false, 'no window (server, tests): off');
ok(LYSY_NICK === 'Łysy po krakosku', 'the nickname');

console.log('timeline');
const cues = JSON.parse(readFileSync(new URL('../public/assets/audio/anthem.json', import.meta.url), 'utf8'));
for (const finale of [false, true]) {
  const plain = buildTimeline(cues, { finale });
  const capo = buildTimeline(cues, { finale, capo: true });
  const both = buildTimeline(cues, { finale, tifo: true, capo: true });
  const tifo = buildTimeline(cues, { finale, tifo: true });
  const tag = finale ? ' (with the finale)' : '';
  ok(plain.capo0 == null && plain.away0 == null && tifo.capo0 == null, `no cut away to the capo without ?lysy${tag}`);
  ok(Math.abs(capo.capo0 - (capo.fpv1 + CAPO_SHOT.at)) < 1e-9 && Math.abs(capo.capo1 - capo.capo0 - CAPO_SHOT.dur) < 1e-9, `alone: in the choreo's place, ${CAPO_SHOT.dur} s${tag}`);
  ok(Math.abs(capo.cut - plain.cut - CAPO_SHOT.extend) < 1e-9, `alone: the walkout ${CAPO_SHOT.extend} s longer${tag}`);
  ok(both.capo0 === both.tifo1 && both.away0 === both.tifo0 && both.away1 === both.capo1, `with the choreo: straight after it${tag}`);
  ok(both.cut - plain.cut >= TIFO_SHOT.extend + CAPO_SHOT.extend - 1e-9, `with the choreo: both extensions or more${tag}`);
  ok(capo.cut - capo.capo1 >= 3 && both.cut - both.capo1 >= 3 && tifo.cut - tifo.tifo1 >= 3, `the walkout comes back for 3 s or more before the cut to the anthem${tag}`);
  ok(Math.abs(tifo.cut - plain.cut - TIFO_SHOT.extend) < 1e-9, `the choreo alone: the walkout as long as before${tag}`);
  ok(tifo.tifo0 === both.tifo0 && tifo.tifo1 === both.tifo1, `the choreo itself unchanged${tag}`);
  for (const [name, tl] of [['alone', capo], ['with the choreo', both]]) {
    ok(tl.climax >= tl.lineup0 + 10 - 1e-6 && tl.climax <= tl.lineup0 + 24 + 1e-6, `${name}: the anthem's climax still in the line-up${tag}`);
  }
}

console.log('camera');
const fpv = createFpvRig();
const pose = makePose();
const head = new THREE.Vector3(36.91, 3.6 + 1.6, -0.03);
for (const [name, tl] of [
  ['alone', buildTimeline(cues, { capo: true })],
  ['with the choreo', buildTimeline(cues, { tifo: true, capo: true })],
]) {
  const shots = new Set();
  let minHead = Infinity;
  let inFans = 0;
  let maxStep = 0;
  let maxTurn = 0;
  let prev = null;
  let prevDir = null;
  for (let t = tl.capo0 + 1e-6; t < tl.capo1; t += 1 / 60) {
    cameraAt(t, tl, fpv, pose);
    shots.add(pose.shot);
    minHead = Math.min(minHead, pose.pos.distanceTo(head));
    // fans in the Młyn: row r at x = ROW_X0 + ROW_DX r, standing heads up to seat y + 2.0; rows 0..1 empty at |z| < 2.2
    for (let r = 0; r < TIFO.ROWS; r++) {
      if (r < 2 && Math.abs(pose.pos.z) < TIFO.TUNNEL_Z) continue;
      const x = TIFO.ROW_X0 + TIFO.ROW_DX * r;
      const y = TIFO.ROW_Y0 + TIFO.ROW_DY * r;
      if (Math.abs(pose.pos.x - x) < 0.75 && pose.pos.y < y + 2.0) inFans++;
    }
    const dir = pose.look.clone().sub(pose.pos).normalize();
    if (prev) {
      maxStep = Math.max(maxStep, pose.pos.distanceTo(prev));
      maxTurn = Math.max(maxTurn, dir.angleTo(prevDir));
    }
    prev = pose.pos.clone();
    prevDir = dir;
  }
  ok(shots.size === 1 && shots.has('capo'), `${name}: the whole window is the capo shot`);
  ok(minHead > 2.4, `${name}: never closer than 2.4 m to his head (${minHead.toFixed(2)} m)`);
  ok(inFans === 0, `${name}: never inside the fans of the Młyn`);
  ok(maxStep * 60 < 7, `${name}: a calm move (top speed ${(maxStep * 60).toFixed(1)} m/s)`);
  ok((maxTurn * 60 * 180) / Math.PI < 80, `${name}: no whip pan (top turn ${((maxTurn * 60 * 180) / Math.PI).toFixed(0)}°/s)`);
  cameraAt(tl.capo0 + 0.05, tl, fpv, pose);
  ok(pose.pos.x < head.x - 5, `${name}: starts out on the pitch behind his back`);
  cameraAt(tl.capo1 - 0.05, tl, fpv, pose);
  ok(pose.pos.x > head.x + 1.5 && Math.abs(pose.pos.z) < TIFO.TUNNEL_Z, `${name}: ends in front of him, over the empty front rows`);
  cameraAt(tl.capo0 - 0.05, tl, fpv, pose);
  ok(pose.shot === (tl.tifo0 != null ? 'tifo' : 'walkout'), `${name}: before it ${tl.tifo0 != null ? 'the choreo' : 'the walkout'}`);
  cameraAt(tl.capo1 + 0.05, tl, fpv, pose);
  ok(pose.shot === 'walkout', `${name}: after it the walkout again`);
}

console.log('wiring');
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
ok(/this\.bald = isLysyEgg\(\)/.test(src('scene/capo.js')) && /hairStyle: this\.bald \? 'bald' : 'buzz', beard: this\.bald \? 'none' : 'short_beard'/.test(src('scene/capo.js')), 'capo.js: with ?lysy bald and no beard, his buzz cut and beard otherwise');
ok(/capo\?\.bald && capo\.group\?\.visible/.test(src('scene/introCinematic.js')), 'intro: the shot only with the bald capo on his nest (not at old Reymonta, training)');
ok(/t\('Na gnieździe dziś'\)/.test(src('scene/introCinematic.js')) && /title: LYSY_NICK/.test(src('scene/introCinematic.js')), 'intro: the caption NA GNIEŹDZIE DZIŚ / ŁYSY PO KRAKOSKU');
ok(/'Na gnieździe dziś': 'On the nest today'/.test(src('i18n/en/scene.js')), 'English caption');

console.log(fails ? `\n${fails} FAILED` : '\nALL OK');
process.exit(fails ? 1 : 0);
