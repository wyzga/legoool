// node scripts/test_suites.mjs
import assert from 'node:assert/strict';
import { Box3 } from 'three';
import { buildSkyboxes, suiteRuns } from '../src/scene/skyboxes.js';
import { sectorLampLayout } from '../src/scene/sectorLamps.js';

for (const cameraSide of [-1, 1]) {
  const { main, cutaway } = buildSkyboxes(cameraSide);
  const north = cameraSide < 0 ? cutaway : main;
  const south = cameraSide < 0 ? main : cutaway;
  const star = north.getObjectByName('MainStandWhiteStar');
  assert.ok(star);
  assert.equal(south.getObjectByName('MainStandWhiteStar'), undefined);
  const badge = new Box3().setFromObject(star);
  assert.ok(badge.max.z < 0 && Math.abs(badge.min.x + badge.max.x) < 1e-5);
  const panes = north.children.find(m => m.material?.isShaderMaterial);
  assert.ok(badge.min.y > new Box3().setFromObject(panes).max.y, 'star above glass');
  assert.equal(main.children.length + cutaway.children.length, 5);
}

for (const side of [-1, 1]) {
  const runs = suiteRuns(side);
  assert.equal(runs.length, side < 0 ? 4 : 7);
  for (const { x, z, nx, nz } of runs) {
    assert.ok(x * nx + z * nz < 0, 'pane faces the pitch');
    assert.ok(Math.abs(nx * nx + nz * nz - 1) < 1e-6);
    assert.ok(!(x < -31.6 && z < 0), 'rotunda entrance clear');
  }
  const lamps = sectorLampLayout().filter(l => l.kind === 'balcony' && Math.sign(l.z) === side);
  assert.equal(lamps.length, runs.reduce((n, r) => n + r.count, 0));
}
console.log('Stadium suite checks passed');
