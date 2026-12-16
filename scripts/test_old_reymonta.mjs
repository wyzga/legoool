// node scripts/test_old_reymonta.mjs
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { OLD_REYMONTA as O, oldClockCentre, oldReymontaSeats, rowsAt } from '../src/scene/oldReymonta.js';
import { COMEBACK_FILMS, MATCH_FILMS } from '../src/game/comebackFilm.js';

for (const r of [O.ROW0, O.ROW0 + O.ROW_D * O.CURVE_ROWS]) {
  assert.equal(rowsAt(-O.S - r, 0), 0);
  assert.equal(rowsAt(O.S + r, 0), O.CURVE_ROWS);
  assert.equal(rowsAt(0, r), O.ROWS);
}
for (const density of ['low', 'high']) {
  const seats = oldReymontaSeats({ hairKeys: ['short'], faceCount: 1 }, { density });
  const crowd = seats.concat(seats.fills);
  assert.ok(crowd.some(p => p.x > 59 && Math.abs(p.z) < 5), 'spectators under the clock');
  assert.ok(crowd.some(p => p.y > 16 && p.upperSide === -1), 'rooftop group hides with the stand');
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
console.log('Reymonta 1979 checks passed');
