// node scripts/test_ai_kickoff.mjs
import assert from 'node:assert/strict';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput, HOLD_SPRINT, EDGE_LOB_PRESS } from '../src/game/remoteInput.js';
import { chooseAiKickoff, chooseBuildUpPass } from '../src/game/ai.js';
import { setSidesSwapped } from '../src/game/sides.js';

function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Conceded goal, whistle, sprint towards the ball and try ONE slide at the
// first opportunity. Use the actual controls, pass wind-ups and pickup rules.
function press(seed, swapped = false) {
  Math.random = seeded(seed);
  const input = new RemoteInput();
  const engine = new MatchEngine({ inputs: { red: input }, humanTeams: ['red'] });
  engine.startMatch({ difficulty: 'normal' });
  engine.half = swapped ? 2 : 1;
  engine.sidesSwapped = swapped;
  setSidesSwapped(swapped);
  engine._setupKickoff('blue', 'whistle');
  const ball = engine.ball;
  const byId = (id) => engine.players.find((p) => p.id === id);
  let slide = false, ticks = 0, lastTarget = null;
  const passes = [];
  for (let frame = 0; frame < 250; frame++) {
    const me = byId(engine.controlledId);
    const owner = byId(ball.ownerId);
    if (engine.phase === 'playing') ticks++;
    const dx = ball.pos.x + (owner?.vel.x || 0) * 0.17 - me.pos.x;
    const dz = ball.pos.z + (owner?.vel.z || 0) * 0.17 - me.pos.z;
    const scale = 1000 / (Math.hypot(dx, dz) || 1);
    const near = Math.hypot(me.pos.x - ball.pos.x, me.pos.z - ball.pos.z) < 3.45;
    const tackle = !slide && near && owner?.team === 'blue';
    if (tackle) slide = true;
    input.applyPacket({
      mx: Math.round(dx * scale), mz: Math.round(dz * scale),
      mag: 1000, hold: HOLD_SPRINT, edge: tackle ? EDGE_LOB_PRESS : 0,
    });
    engine.update(1 / 60);
    if (engine.phase === 'kickoff') continue;
    if (engine.phase !== 'playing') break;
    if (ball.passTargetId && ball.passTargetId !== lastTarget) passes.push(ball.passTargetId);
    lastTarget = ball.passTargetId;
    if (byId(ball.ownerId)?.team === 'red' || ticks >= 180) break;
  }
  assert.ok(passes[0], 'the ball was put in play');
  return { passes, lost: ticks < 120 && byId(ball.ownerId)?.team === 'red' };
}

const original = Math.random;
try {
  for (const swapped of [false, true]) {
    const runs = Array.from({ length: 80 }, (_, i) => press(i + 1, swapped));
    const first = new Set(runs.map((r) => r.passes[0]));
    const next = new Set(runs.map((r) => r.passes[1]).filter(Boolean));
    const losses = runs.filter((r) => r.lost).length;
    console.log({ swapped, first: [...first], next: [...next], losses });
    assert.deepEqual(first, new Set(['blue_1', 'blue_2', 'blue_3', 'blue_4']));
    assert.ok(next.size >= 3, 'different second passes');
    assert.ok(losses > 0 && losses < runs.length / 4, 'pressing can work but is not a routine win');
  }

  const engine = new MatchEngine({ humanTeams: ['red', 'blue'] });
  engine.startMatch();
  engine._setupKickoff('blue');
  const blue = engine.players.filter((p) => p.team === 'blue');
  const fwd = blue.find((p) => p.slot === 'FWD');
  engine._kickoffPass(fwd, null);
  assert.equal(fwd.kickWind?.targetId ?? engine.ball.passTargetId, 'blue_3', 'human default pass');
  assert.equal(engine._aiOpeningLeft, 0);

  // A repeated start is less likely. A depleted team can still restart.
  Math.random = () => 0.4;
  const first = chooseAiKickoff(fwd, blue, null);
  assert.notEqual(chooseAiKickoff(fwd, blue, first.id), first);
  assert.equal(chooseAiKickoff(fwd, [fwd, blue[0], blue[2]], null), blue[2]);

  const man = (x, z, vz = 0) => ({ team: 'blue', pos: { x, z }, vel: { x: 0, z: vz }, yaw: -Math.PI / 2 });
  const carrier = man(0, 0), forward = man(-10, 0), wide = man(0, 9);
  for (const marker of [man(-5, 0), man(-5, 3, -8), man(-10, 1)]) {
    assert.equal(chooseBuildUpPass(carrier, [forward, wide], [marker], true), wide);
    assert.equal(chooseBuildUpPass(carrier, [forward], [marker], true), null);
  }
  console.log('AI kickoff and build-up OK');
} finally {
  Math.random = original;
  setSidesSwapped(false);
}
