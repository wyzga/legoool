// node scripts/test_wheelchairs.mjs
// MIEJSCA DLA KIBICÓW NA WÓZKACH: four Wisła fans in wheelchairs on their deck in stand E, on every density of the
// stands; nobody else stands in the deck, everybody else is who and where they were; always seated, still cheering.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { StadiumCrowd, generateSeatPlacements } from '../src/scene/crowd.js';
import { WHEEL_DECK as D, buildWheelchairs, onWheelDeck } from '../src/scene/wheelchairs.js';

const rng = (seed = 1906) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const kit = { hairKeys: ['a', 'b', 'c', 'd', 'e', 'f'], faceCount: 16 };

// 1. The places
for (const density of ['low', 'high', 'packed']) {
  const seats = generateSeatPlacements(rng(), kit, { density });
  const wheel = seats.filter((s) => s.wheel);
  assert.equal(wheel.length, 4, `${density}: four of them`);
  for (const list of [seats.filter((s) => !s.wheel), seats.fills, seats.places]) {
    assert.ok(!list.some(onWheelDeck), `${density}: nobody else (nor a chair) on the deck`);
  }
  for (const s of wheel) {
    assert.ok(s.x > D.X0 + 0.6 && s.x < D.X1 - 0.6 && s.z > D.Z0 + 0.7 && s.z < D.Z1 - 0.6, 'on the deck, off its edges');
    assert.ok(s.y > D.Y + 0.3 && s.y < D.Y + 0.7 && s.floorY === D.Y, 'on the chair');
    assert.ok(Math.cos(s.yaw) < -0.85, 'looking at the pitch');
    assert.ok(s.look.hasNeckScarf || s.look.hasRaisedScarf, 'a Wisła scarf');
    assert.equal(s.upperSide, 0, 'never cut with the camera side');
  }
  for (let i = 1; i < 4; i++) assert.ok(wheel[i].x - wheel[i - 1].x > 1.9, 'room between the chairs');
  // the row in front: heads under the chairs' wheels' tops (seen from the match camera)
  const front = seats.filter((s) => !s.wheel && !s.standing && s.y < 5 && s.x > D.X0 && s.x < D.X1 && s.z > 27.5);
  assert.ok(front.length && front.every((s) => s.y + 1.45 * s.scale < D.Y), `${density}: the row in front does not hide them`);
}

// 2. The chairs: one mesh, standing on the deck
const seats = generateSeatPlacements(rng(), kit, { density: 'high' });
const mesh = buildWheelchairs(seats);
const box = new THREE.Box3().setFromObject(mesh);
assert.ok(Math.abs(box.min.y - D.Y) < 0.03, `wheels on the deck (${box.min.y.toFixed(3)})`);
assert.ok(box.min.x > D.X0 && box.max.x < D.X1 && box.min.z > D.Z0 + 0.12 && box.max.z < D.Z1, 'inside the rail');
assert.ok(mesh.geometry.attributes.position.count < 15000, `light (${mesh.geometry.attributes.position.count})`);
assert.equal(buildWheelchairs(seats.filter((s) => !s.wheel)), null, 'no such fans (the old grounds): no chairs');

// 3. The moods: never on their feet, arms up for a goal, down in the silence, never through the seat
const part = () => ({ geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial(), pivotY: 0 });
const parts = Object.fromEntries(['legsSeated', 'torso', 'arms', 'head', 'legL', 'legR', 'hips', 'raisedScarf'].map((k) => [k, part()]));
const fakeKit = {
  ...kit,
  parts,
  lift: 0.373,
  shoulderY: 0.656,
  hasPart: (look, key) => key in parts && (key !== 'raisedScarf' || look.hasRaisedScarf),
  makeMesh: (key, looks) => (parts[key] && looks.length ? new THREE.InstancedMesh(parts[key].geometry.clone(), parts[key].material, looks.length) : null),
  dispose() {},
};
for (const density of ['high', 'packed']) {
  const crowd = new StadiumCrowd({ density });
  crowd._buildFlags = () => {};
  crowd._build(fakeKit);
  const b = crowd.buckets[0];
  const who = b.seats.flatMap((s, i) => (s.wheel ? [i] : []));
  assert.equal(who.length, 4);
  assert.ok(crowd.mainGroup.getObjectByName('Wheelchairs'), 'the chairs go with the crowd (hidden when the stands are empty)');
  const run = (sec) => {
    let arm = 0;
    for (let t = 0; t < sec; t += 0.05) {
      crowd.update(0.05);
      crowd.prepareRender(null);
      for (const i of who) {
        assert.equal(b.fanStand[i], 0, 'always seated');
        assert.equal(b.fanLift[i], 0);
        assert.ok(b.fanDy[i] > -0.04 && b.fanDy[i] < 0.08, `stays in the chair (${b.fanDy[i]})`);
        arm = Math.min(arm, b.fanArmRotX[i]);
      }
    }
    return arm;
  };
  run(20); // (as usual, with the wave)
  crowd.triggerGoal();
  assert.ok(run(2) < -2.2, 'a goal: arms up');
  run(4);
  crowd.triggerExcitement(1);
  run(2);
  crowd.setAnthemMode(true);
  run(4);
  for (const i of who) assert.equal(b.fanAnthem[i], 1, 'the anthem: the scarf up with everybody');
  for (const key of ['anthemLegL', 'anthemLegR', 'anthemHips']) assert.ok(!who.some((i) => b.meshes[key].indices.includes(i)), 'no standing legs');
  crowd.setAnthemMode(false, { instant: true });
  crowd.triggerSilence(8, 2.5);
  run(2);
  for (const i of who) assert.ok(b.fanArmRotX[i] > -1 || b.fanArmRotX[i] < -2.8, 'the silence: arms down (a held scarf: on the knees) or hands on the head');
}
console.log('test_wheelchairs: OK');
