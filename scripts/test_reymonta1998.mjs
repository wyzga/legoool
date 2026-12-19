// node scripts/test_reymonta1998.mjs — Reymonta ~1998 (scene/reymonta1998.js): the years, the ends, the fans' places
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GATE_T, REYMONTA_1998 as R, endsOf, reymonta1998Seats, reymontaYear, rowY, vipBox } from '../src/scene/reymonta1998.js';

assert.equal(reymontaYear('reymonta1998'), 1998);
assert.equal(reymontaYear('reymonta2004'), 2004);
assert.equal(reymontaYear('reymonta1979'), null, '1979 is the old bowl (oldReymonta.js)');
assert.equal(reymontaYear('reymonta2005'), null);
assert.equal(reymontaYear('stadium'), null);
assert.equal(endsOf(1998), 'terraces', '1998: the old terraces behind the goals');
assert.equal(endsOf(1999), 'open', 'the hills behind the goals demolished in January 1999');
assert.equal(endsOf(2000), 'open', 'no visitors’ cage behind the goal: grass, the fence and the boards');
assert.equal(endsOf(2004), 'open');

const kit = { hairKeys: ['short'], faceCount: 1 };
const look = () => ({ hasRaisedScarf: false });
for (const year of [1998, 1999, 2001]) {
  for (const density of ['low', 'high']) {
    const seats = reymonta1998Seats(kit, { density, year, createLook: look });
    const all = seats.concat(seats.fills);
    assert.ok(seats.length > 300 && seats.fills.length > seats.length, `${year} ${density}: 3D figures and flat fans`);
    const main = all.filter((p) => p.z < -R.FRONT + 0.1 && p.x < R.REYMONTA_X);
    const east = all.filter((p) => p.z > R.FRONT - 0.1);
    assert.ok(main.length > 800 && east.length > 600, 'both long stands full');
    assert.ok(main.every((p) => p.upperSide === -1), 'the main stand hides with the cutaway');
    assert.ok(east.every((p) => p.upperSide === 0 && Math.abs(p.yaw - Math.PI) < 0.2), 'the east stand faces the pitch');
    assert.ok(main.every((p) => Math.abs(p.yaw) < 0.2), 'the main stand faces the pitch');
    // the VIP lounge: behind its glass, on its floor (the back row a step up)
    const V = vipBox();
    const inLounge = (p) => Math.abs(p.x) < R.VIP_HALF && -p.z > V.zg + 0.5;
    const lounge = main.filter(inLounge);
    const stand = main.filter((p) => !inLounge(p));
    assert.ok(lounge.length > 8, 'people in the lounge');
    for (const p of lounge) {
      assert.ok(Math.abs(p.x) < R.VIP_HALF - 0.5 && -p.z < V.zw - 0.5, 'inside the lounge, behind the glass');
      assert.ok(V.chairs.some(([, dy]) => Math.abs(p.y - (V.yf + dy + 0.45)) < 0.02), 'on the lounge chairs');
    }
    for (const p of stand) {
      assert.ok(!R.MAIN_AISLES.some((a) => Math.abs(p.x - a) < 0.6), 'stairways clear');
      const row = Math.floor((-p.z - R.FRONT) / R.ROW_D);
      assert.ok(!(Math.abs(p.x) < R.VIP_HALF && row >= R.LOUNGE_ROW), 'nobody under the lounge floor');
      assert.ok(Math.abs(p.y - (rowY(row + 1) + 0.14)) < 0.02, 'sitting on their row');
    }
    assert.ok(stand.some((p) => Math.abs(p.x) < R.VIP_HALF && Math.floor((-p.z - R.FRONT) / R.ROW_D) >= R.VIP_ROW), 'the loge under the canopy taken');
    for (const p of east) assert.ok(!R.EAST_AISLES.some((a) => Math.abs(p.x - a) < 0.6), 'stairways clear');
    // across Reymonta: people on the AGH block's roof, standing at the parapet, facing the stadium (-x)
    const roof = all.filter((p) => p.x > R.REYMONTA_X);
    assert.ok(roof.length > 10, 'people on the AGH roof');
    for (const p of roof) {
      assert.ok(Math.abs(p.y - (R.GY - 0.05 + R.AGH.h)) < 0.01 && p.standing, 'standing on the roof');
      assert.equal(p.upperSide, 0, 'not hidden with the near stand');
      const dx = p.x - (R.AGH.x - R.AGH.w / 2);
      assert.ok(dx > 0.4 && dx < 3.4 && Math.abs(p.z - R.AGH.z) < R.AGH.d / 2, 'at the end over the street');
      const l = Math.hypot(p.x, p.z);
      assert.ok((Math.sin(p.yaw) * -p.x + Math.cos(p.yaw) * -p.z) / l > 0.95, 'watching the match (facing the pitch)');
    }
    const ends = all.filter((p) => Math.abs(p.x) > 36 && Math.abs(p.z) < 20 && p.x < R.REYMONTA_X);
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
    } else {
      assert.equal(ends.length, 0, 'from 1999: nobody behind the goals');
    }
  }
}

// the east stand: on its bank, no walls over the rows' ends; the towers behind its top, not beside it
const code = readFileSync(new URL('../src/scene/reymonta1998.js', import.meta.url), 'utf8');
const east = code.slice(code.indexOf('  _eastStand(b)'), code.indexOf('  _endTerraces('));
assert.doesNotMatch(east, /side walls/, 'no side walls at the ends');
assert.match(east, /const x = s \* \(L - R\.TOWER_IN\);\s*const zc = zTop \+ 1\.8 \+ R\.TOWER \/ 2/, 'the towers behind the top, inside the ends');
assert.match(east, /if \(s > 0\) this\.muralSpot = \{ x: x \+ T \/ 2 \+ 0\.02, z: zc,/, 'the mural on the left tower (+x), on its side wall facing the left goal');
assert.match(code, /mesh\.rotation\.y = Math\.PI \/ 2;/, 'the mural faces +x');
for (const t of ['MŁODZIEŻ', 'Z NAMI', 'WIŚLAKAMI', 'Wisła', 'Pany']) assert.ok(code.includes(`'${t}'`), `the mural: ${t}`);
assert.doesNotMatch(code, /_awayStand|AWAY_X/, 'no visitors’ cage');

// the streets and AGH: Reymonta across the north end, Reymana along the bank behind the east stand, AGH gable end on
// to Reymonta; behind the east stand nothing but the park (no blocks in the skyline there)
assert.ok(R.REYMONTA_X > 60 && R.REYMANA_Z > 52, "the streets outside the ground");
// Reymonta runs on past the junction along the park (a T-junction: Reymana ends at it), zebras on three sides
assert.ok(R.REYMONTA_END > R.REYMANA_Z + 100, "Reymonta on past the junction");
{
  const st = code.slice(code.indexOf("  _streets("), code.indexOf("  _agh("));
  assert.ok(st.includes('const z1 = R.REYMONTA_END;') && st.includes('b.box(X, (z0 + z1) / 2, W, z1 - z0,'), "Reymonta's asphalt to its end");
  assert.equal(st.split('    zebra(').length - 1, 3, "three zebra crossings round the junction");
  assert.ok(st.includes('the stop line'), "a stop line on Reymana");
  assert.ok(code.includes('z < R.REYMONTA_END + 2) return false; // Reymonta'), "no trees on Reymonta past the junction");
}
assert.ok(R.AGH.x - R.AGH.w / 2 > R.REYMONTA_X + R.STREET_W / 2 + 2.6 && R.AGH.w > R.AGH.d, "AGH across Reymonta, gable end on");
assert.ok(R.AGH.z + R.AGH.d / 2 < -R.FRONT && R.AGH.z - R.AGH.d / 2 > -(R.FRONT + R.MAIN_ROWS * R.ROW_D + 4), "AGH level with the main stand");
const sky = code.slice(code.indexOf("  _skyline("), code.indexOf("  _streets("));
const blocks = [...sky.matchAll(/\[(-?\d+), (-?\d+), \d+, \d+, \d+\]/g)];
assert.ok(blocks.length >= 4, 'the skyline blocks parsed');
for (const [, x, z] of blocks) assert.ok(+z < 0 || +x > 120, 'no blocks behind the east stand');
assert.ok(code.includes("fillText('AGH'"), 'the AGH letters on the gable');
assert.ok(code.includes('this.aghSign = { x: x0 - 0.04, z: A.z + A.d / 4 + 0.1,'), 'the sign on the gable\x27s right half (seen from the street)');
assert.ok(code.includes('const z1 = A.z - 0.3;'), 'windows on the gable\x27s left half');

// the 1979 leftovers from 1999: the portico at the north end, the two pavilions at the south end
assert.match(code, /this\._portico\(far\);\s*this\._pavilions\(far\);/, 'portico and pavilions on the open ends');

// the scoreboard: on the colonnade's right-hand end seen from the pitch (+x), inside the end of its beam
const sb = /const x = mainRowHalf\(R\.MAIN_ROWS - 1\) - w \/ 2 - 0\.75;/;
assert.match(readFileSync(new URL('../src/scene/reymonta1998.js', import.meta.url), 'utf8'), sb, 'scoreboard at the right-hand end');

// wiring: the stadium builds it for a year, the world bakes its flat fans, no CO2 or light show in 1998
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
assert.match(src('scene/stadium.js'), /new Reymonta1998\(\{ year: year98/);
assert.ok(src('scene/stadium.js').includes('this.r98Ground.updateBoard(score, this.bulbMinute != null ? (this.bulbMinute - 1) * 60 : clockSec, TEAM_IDENTITY)')); // (the match clock, or the scenario's minute held)
assert.match(src('scene/world.js'), /reymontaYear\(venue\) \? this\.stadium\?\.r98Crowd/);
assert.match(src('scene/world.js'), /!reymontaYear\(this\.stadium\?\.venue\)\) this\.pyro\.co2Jets/);
assert.match(src('scene/dayLight.js'), /stadium\.r98Ground\?\.setLamps\(lampK\)/);

console.log('Reymonta 1998 checks passed');
