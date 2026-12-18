// node scripts/test_reymonta1998.mjs — Reymonta ~1998 (scene/reymonta1998.js): the years, the ends, the fans' places
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GATE_T, REYMONTA_1998 as R, endsOf, reymonta1998Seats, reymontaYear, rowY } from '../src/scene/reymonta1998.js';

assert.equal(reymontaYear('reymonta1998'), 1998);
assert.equal(reymontaYear('reymonta2004'), 2004);
assert.equal(reymontaYear('reymonta1979'), null, '1979 is the old bowl (oldReymonta.js)');
assert.equal(reymontaYear('reymonta2005'), null);
assert.equal(reymontaYear('stadium'), null);
assert.equal(endsOf(1998), 'terraces', '1998: the old terraces behind the goals');
assert.equal(endsOf(1999), 'open', 'the hills behind the goals demolished in January 1999');
assert.equal(endsOf(2000), 'away', 'from 2000 the visitors’ stand at the south end');

const kit = { hairKeys: ['short'], faceCount: 1 };
const look = () => ({ hasRaisedScarf: false });
for (const year of [1998, 1999, 2001]) {
  for (const density of ['low', 'high']) {
    const seats = reymonta1998Seats(kit, { density, year, createLook: look });
    const all = seats.concat(seats.fills);
    assert.ok(seats.length > 300 && seats.fills.length > seats.length, `${year} ${density}: 3D figures and flat fans`);
    const main = all.filter((p) => p.z < -R.FRONT + 0.1);
    const east = all.filter((p) => p.z > R.FRONT - 0.1);
    assert.ok(main.length > 800 && east.length > 600, 'both long stands full');
    assert.ok(main.every((p) => p.upperSide === -1), 'the main stand hides with the cutaway');
    assert.ok(east.every((p) => p.upperSide === 0 && Math.abs(p.yaw - Math.PI) < 0.2), 'the east stand faces the pitch');
    assert.ok(main.every((p) => Math.abs(p.yaw) < 0.2), 'the main stand faces the pitch');
    for (const p of main) {
      assert.ok(!R.MAIN_AISLES.some((a) => Math.abs(p.x - a) < 0.6), 'stairways clear');
      const row = Math.floor((-p.z - R.FRONT) / R.ROW_D);
      assert.ok(!(Math.abs(p.x) < R.VIP_HALF && row >= R.VIP_ROW), 'nobody inside the box');
      assert.ok(Math.abs(p.y - (rowY(row + 1) + 0.14)) < 0.02, 'sitting on their row');
    }
    for (const p of east) assert.ok(!R.EAST_AISLES.some((a) => Math.abs(p.x - a) < 0.6), 'stairways clear');
    const ends = all.filter((p) => Math.abs(p.x) > 36 && Math.abs(p.z) < 20);
    if (year === 1998) {
      assert.ok(ends.filter((p) => p.x > 0).length > 150 && ends.filter((p) => p.x < 0).length > 80, 'fans on both end terraces');
      assert.ok(ends.every((p) => p.standing), 'standing on the terraces');
      assert.ok(!ends.some((p) => p.x < 0 && Math.abs(Math.atan2(p.z, -p.x - R.END_CX)) < GATE_T), 'the south gate is clear');
      for (const p of ends) {
        // facing the pitch: the yaw's forward (sin, cos) points back toward the middle
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        assert.ok(fx * -p.x + fz * -p.z > 0, 'end fans face the pitch');
      }
    } else if (year === 1999) {
      assert.equal(ends.length, 0, '1999: nobody behind the goals');
    } else {
      assert.ok(ends.length > 20 && ends.every((p) => p.x < -R.AWAY_X && Math.abs(p.z) < R.AWAY_HALF), 'only the visitors’ stand');
      assert.ok(ends.every((p) => Math.sin(p.yaw) > 0.9), 'the visitors face the pitch');
    }
  }
}

// the scoreboard: on the colonnade's right-hand end seen from the pitch (+x), inside the end of its beam
const sb = /const x = mainRowHalf\(R\.MAIN_ROWS - 1\) - w \/ 2 - 0\.75;/;
assert.match(readFileSync(new URL('../src/scene/reymonta1998.js', import.meta.url), 'utf8'), sb, 'scoreboard at the right-hand end');

// wiring: the stadium builds it for a year, the world bakes its flat fans, no CO2 or light show in 1998
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
assert.match(src('scene/stadium.js'), /new Reymonta1998\(\{ year: year98/);
assert.match(src('scene/stadium.js'), /this\.r98Ground\.updateBoard\(score, clockSec, TEAM_IDENTITY\)/);
assert.match(src('scene/world.js'), /reymontaYear\(venue\) \? this\.stadium\?\.r98Crowd/);
assert.match(src('scene/world.js'), /!reymontaYear\(this\.stadium\?\.venue\)\) this\.pyro\.co2Jets/);
assert.match(src('scene/dayLight.js'), /stadium\.r98Ground\?\.setLamps\(lampK\)/);

console.log('Reymonta 1998 checks passed');
