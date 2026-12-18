// node scripts/test_old_reymonta.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { OLD_REYMONTA as O, endKind, oldClockCentre, oldReymontaSeats, rowsAt } from '../src/scene/oldReymonta.js';
import { COMEBACK_FILMS, MATCH_FILMS } from '../src/game/comebackFilm.js';

for (const r of [O.ROW0, O.ROW0 + O.ROW_D * O.CURVE_ROWS]) {
  assert.equal(rowsAt(-O.S - r, 0), 0);
  assert.equal(rowsAt(O.S + r, 0), O.PORTICO_ROWS, 'only a few steps in front of the clock portico');
  assert.equal(endKind(-O.S - r, 20), 'bank', 'a grass bank behind the gate-end goal');
  assert.equal(rowsAt(-O.S - r, 20), 0);
  assert.equal(rowsAt(0, r), O.ROWS);
}
for (const density of ['low', 'high']) {
  const seats = oldReymontaSeats({ hairKeys: ['short'], faceCount: 1 }, { density });
  const crowd = seats.concat(seats.fills);
  assert.ok(crowd.some(p => p.x > 59 && Math.abs(p.z) < 5), 'spectators under the clock');
  assert.ok(crowd.some(p => p.y > 16 && p.upperSide === -1), 'rooftop group hides with the stand');
  const kind = p => endKind(p.x, p.z);
  assert.ok(crowd.some(p => kind(p) === 'flank' && p.y > 3), 'higher terraces beside the portico');
  const portico = O.GY + 0.55 + O.PORTICO_ROWS * O.ROW_RISE;
  assert.ok(crowd.filter(p => kind(p) === 'apex' && Math.atan2(p.x - O.S, Math.abs(p.z)) > O.PORTICO_FROM + 0.03).every(p => p.y <= portico + 0.05), 'fans stand low before the portico');
  const bank = crowd.filter(p => kind(p) === 'bank' && Math.atan2(-p.x - O.S, Math.abs(p.z)) > O.CURVE_FROM + 0.05);
  assert.ok(bank.length > 40, 'fans standing on the gate-end bank');
  assert.ok(bank.every(p => p.y < O.GY + O.BANK_H + 0.2), 'nobody stands above the bank');
  for (const { x, z } of crowd) {
    assert.ok(x > -O.S || Math.abs(z) > 8.5, 'entrance between pavilions is clear');
    if (z > 0) assert.ok(Math.abs(x) > 0.9, 'central stairway is clear');
  }
}

// Keep both ends of the scoreboard inside the film frame throughout the push-in.
const clock = oldClockCentre();
for (const shots of [COMEBACK_FILMS.malmo, MATCH_FILMS.malmo]) {
  const { from, to } = shots[1].pose({ clock });
  for (const t of [0, 0.5, 1]) {
    const camera = new PerspectiveCamera(from.fov + t * (to.fov - from.fov), 16 / 9, 0.1, 400);
    camera.position.fromArray(from.p).lerp(new Vector3(...to.p), t);
    camera.lookAt(new Vector3(...from.l).lerp(new Vector3(...to.l), t));
    camera.updateMatrixWorld();
    for (const side of [-1, 1]) {
      const p = new Vector3(clock.x, clock.y, side * O.CLOCK.CELL * O.CLOCK.CELLS / 2).project(camera);
      assert.ok(Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.75 && p.z < 1);
    }
  }
}

// 1979: no CO2 smoke behind the goals; the stands' murmur a seamless loop (ambient.mp3 faded to silence every 20 s)
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
assert.match(src('scene/world.js'), /venue !== 'reymonta1979'[^\n]*\) this\.pyro\.co2Jets/, 'no CO2 cannons on goals in 1979');
assert.ok(existsSync(new URL('../public/assets/audio/murmur.mp3', import.meta.url)), 'murmur.mp3 (scripts/build_murmur_loop.mjs)');
assert.match(src('game/audio.js'), /murmur \? this\.buffers\.get\('murmur'\)/, 'the 1979 crowd loops murmur.mp3');
assert.ok(O.MAST_HEAD > 0 && O.MAST_LAMPS > 0, 'floodlight masts with a column of lamps');

console.log('Reymonta 1979 checks passed');
