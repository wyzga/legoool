import assert from 'node:assert/strict';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, EDGE_PASS_PRESS, EDGE_LOB_PRESS, EDGE_SHOOT_PRESS } from '../src/game/remoteInput.js';
import { PITCH, PLAYER_RADIUS } from '../src/game/constants.js';
import { movePlayerToward } from '../src/game/ai.js';
import { shoulderAdvantage } from '../src/game/shielding.js';
import { stepAerials } from '../src/game/aerials.js';
import { resolvePlayerCollisions } from '../src/game/physics.js';

let seed = 72;
Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

function corner(team, side, near) {
  const input = new RemoteInput();
  const engine = new MatchEngine({ inputs: { [team]: input }, humanTeams: [team] });
  engine.startMatch({ halfDurationSec: 120, difficulty: 'normal' });
  const tick = () => engine.update(1 / 60);
  const press = edge => input.applyPacket({ mx: 0, mz: 0, mag: 0, hold: 0, edge });
  tick();
  const pos = { x: Math.sign(engine.oppGoalX(team)) * (PITCH.HALF_LENGTH - 0.9), y: 0.44, z: side * (PITCH.HALF_WIDTH - 0.9) };
  Object.assign(engine.ball.pos, pos);
  engine._setupSetPiece({ type: 'corner', team, pos });
  for (let i = 0; i < 600 && !engine.setPiece?.ready; i++) tick();
  assert.ok(engine.setPiece?.ready);
  press(near ? EDGE_PASS_PRESS : EDGE_LOB_PRESS);
  for (let i = 0; i < 240 && !engine.spQte; i++) tick();
  const q = engine.spQte;
  assert.equal(q?.kind, 'header');
  const attacker = engine.players.find(p => p.id === q.attId);
  for (let i = 0; i < 180 && !q.done && engine.spQte; i++) {
    if (!q.grades[team] && q.t >= q.sweetT - 0.012) press(EDGE_SHOOT_PRESS);
    tick();
  }
  assert.ok(q.done);
  assert.equal(q.grades[team], 'perfect');
  assert.equal(attacker.aerial?.style, near ? 'hdGlance' : 'hdPower');
  assert.ok(Math.abs(q.point.z * side - (near ? 1.9 : -2.6)) < 0.9);
  if (near && q.winner === team) assert.ok(engine.ball.vel.z * side < 0);
  return q.contactT;
}
for (const team of ['red','blue']) for (const side of [-1, 1]) {
  const near = corner(team, side, true);
  const far = corner(team, side, false);
  assert.ok(far > near + 0.1);
}

function push(overrides = {}, reverse = false) {
  const carrier = { team: 'red', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, yaw: -Math.PI / 2, hasBall: true, ...overrides };
  const opponent = { team: 'blue', pos: { x: 1.4, z: 0 }, vel: { x: -4, z: 0 }, yaw: -Math.PI / 2 };
  resolvePlayerCollisions(reverse ? [opponent, carrier] : [carrier, opponent]);
  assert.ok(Math.abs(opponent.pos.x - carrier.pos.x - PLAYER_RADIUS * 1.82) < 1e-8);
  assert.ok(Math.abs(opponent.vel.x - carrier.vel.x) < 1e-8);
  return -carrier.vel.x;
}
assert.ok(push({ shield: true }) < push());
assert.ok(push({ stamina: 0 }) > push());
assert.equal(push({ shield: true, shieldBrace: 0 }), push());
assert.equal(push({ shield: true, yaw: Math.PI / 2 }), push());
assert.ok(Math.abs(push({ shield: true }, true) - push({ shield: true })) < 1e-8);
console.log('OK: corner delivery, header timing and body contact');

function volley(y, vy) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'] });
  engine.startMatch({ halfDurationSec: 120, difficulty: 'normal' });
  engine.update(1 / 60);
  const p = engine.players.find(p => p.team === 'red' && !p.isGK);
  engine.players = [p];
  engine._setControlled(p.id, 'red');
  p.pos = { x: engine.oppGoalX('red') * 0.7, y: 0, z: 0 };
  p.vel = { x: 0, y: 0, z: 0 };
  p.aerialIntent = { kind: 'shoot', t: 0.4, stick: true, aimZ: 0.7 };
  engine.isLoftedThroughTo = () => vy > 0;
  Object.assign(engine.ball, {
    ownerId: null, passTargetId: p.id, lastTouchTeam: 'red',
    pos: { x: p.pos.x, y, z: 0.25 }, vel: { x: 0, y: vy, z: 12 },
  });
  const contact = { ...engine.ball.pos };
  stepAerials(engine, 1 / 60);
  assert.deepEqual(engine.ball.pos, contact);
  assert.equal(engine.ball.aerialShot?.kind, 'volley');
  assert.equal(p.kickKind, y < 1 ? 'lowVolley' : 'volley');
  assert.equal(engine.ball.topSpin, y < 1 ? 2.8 : 0);
  return Math.hypot(engine.ball.vel.x, engine.ball.vel.z);
}
assert.ok(volley(0.8, 3) > volley(0.8, -3));
volley(1.45, -3);
console.log('OK: half volley, low and high volley');

function cut(stamina, speed) {
  const p = { pos: { x: 0, z: 0 }, vel: { x: speed, z: 0 }, yaw: Math.PI / 2, stats: { pac: 85 }, stamina };
  movePlayerToward(p, 0, 10, 1 / 60, { sprint: true });
  return Math.atan2(p.vel.z, p.vel.x);
}
assert.ok(cut(1, 9) > cut(0.1, 9));
assert.equal(cut(1, 0), cut(0.1, 0));
const runner = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 6 }, yaw: 0 };
const shoulder = { pos: { x: 1.5, z: 0 }, vel: { x: -4, z: 6 } };
const behind = { pos: { x: 0, z: -1.5 }, vel: { x: 0, z: 10 } };
assert.ok(shoulderAdvantage(shoulder, runner, 1.5) > 0);
assert.ok(shoulderAdvantage(behind, runner, 1.5) < 0);
resolvePlayerCollisions([runner, shoulder]);
assert.ok(runner.vel.x < 0 && runner.vel.z === 6 && shoulder.vel.z === 6);
console.log('OK: fatigue on cuts, shoulder pressure and forward momentum');
