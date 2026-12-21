// KĘPKI MURAWY (src/game/divots.js): a slide tackle can tear a tuft of turf out, a low ball clips it and goes off at
// an angle and up (a rykoszet), and the tufts settle back in after LIFE s ('divot_gone') and all of them at half time.
//   node scripts/test_divots.mjs
import { DIVOT_TUNING as T, tearDivot, divotRicochet, clearDivots, ageDivots } from '../src/game/divots.js';
import { createBallState, stepBallPhysics } from '../src/game/physics.js';
import { MatchEngine } from '../src/game/matchEngine.js';
import { FROST_SURFACE } from '../src/game/winterPitch.js';

let fails = 0;
let checks = 0;
const ok = (cond, msg) => {
  checks++;
  if (!cond) {
    fails++;
    console.error('FAIL', msg);
  }
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// 1) tearDivot: where, how often, how many, not on every pitch
{
  const eng = { divots: [] };
  const p = { id: 'r3', pos: { x: 5, y: 0, z: 2 } };
  const evt = tearDivot(eng, p, 1, 0, () => 0.1);
  ok(evt?.type === 'divot', 'a slide tears a tuft up');
  ok(near(evt.x, 5 + T.AHEAD) && near(evt.z, 2), `the tuft lies AHEAD along the slide (${evt?.x}, ${evt?.z})`);
  ok(eng.divots.length === 1 && eng.divots[0].id === evt.id, 'the tuft is on the engine');
  ok(tearDivot(eng, p, 1, 0, () => T.CHANCE + 0.01) === null, 'not every slide tears one up');
  ok(tearDivot({ divots: [], mayhem: {} }, p, 1, 0, () => 0) === null, 'none in ROZWAŁKA');
  ok(tearDivot({ divots: [], blind: {} }, p, 1, 0, () => 0) === null, 'none in BLIND FUTBOL');
  ok(tearDivot({ divots: [] }, { id: 'x', pos: { x: 52, y: 0, z: 0 } }, 1, 0, () => 0) === null, 'none off the pitch');
  for (let i = 0; i < T.MAX + 5; i++) tearDivot(eng, p, 0, 1, () => 0.2);
  ok(eng.divots.length === T.MAX, `at most ${T.MAX} on the pitch (got ${eng.divots.length})`);
  ok(eng.divots[0].id > evt.id, 'the oldest trodden back in first');
  clearDivots(eng);
  ok(eng.divots.length === 0, 'clearDivots empties the pitch');

  // they settle back in after LIFE s, each on its own clock
  tearDivot(eng, p, 1, 0, () => 0.1);
  ageDivots(eng, T.LIFE * 0.5);
  tearDivot(eng, p, 0, 1, () => 0.1);
  ok(ageDivots(eng, T.LIFE * 0.4) === null && eng.divots.length === 2, 'young tufts stay');
  const gone = ageDivots(eng, T.LIFE * 0.2);
  ok(gone?.length === 1 && eng.divots.length === 1, `the older one settles back in first (${gone})`);
  ageDivots(eng, T.LIFE * 0.5);
  ok(eng.divots.length === 0, 'then the other');
}

// 2) divotRicochet: off its line, up, slower; not high balls, not slow ones, not twice at once
const rolling = (speed, z = 0) => {
  const b = createBallState();
  b.pos.x = 0;
  b.pos.y = 0.11;
  b.pos.z = z;
  b.vel.x = speed;
  b.vel.y = 0;
  b.vel.z = 0;
  return b;
};
{
  const tuft = () => [{ id: 1, x: 0.1, z: 0.12, yaw: 0, seed: 0.37, hits: 0 }];
  const b = rolling(16);
  const divots = tuft();
  const hit = divotRicochet(b, divots, 1 / 120);
  ok(hit != null, 'a ball rolling over the tuft clips it');
  const turn = Math.atan2(b.vel.z, b.vel.x);
  ok(Math.abs(turn) >= T.TURN_MIN - 1e-6 && Math.abs(turn) <= T.TURN_MAX + 1e-6, `turned off its line by ${turn.toFixed(2)} rad`);
  ok(turn < 0, 'turned away from the side the tuft is on (tuft at +z, ball off to -z)');
  ok(near(Math.hypot(b.vel.x, b.vel.z), 16 * T.KEEP, 1e-6), 'loses some pace along the ground');
  ok(b.vel.y > 2, `pops up off the ground (vy ${b.vel.y.toFixed(2)})`);
  ok(b.vel.y <= T.POP_MAX, 'not higher than POP_MAX');
  ok(divots[0].x > 0.1 + T.KNOCK * 0.9, 'the tuft is knocked on along the ball');
  ok(divots[0].hits === 1, 'the tuft counts the hit');
  ok(divotRicochet(b, divots, 1 / 120) === null, 'no second turn straight away (COOL)');

  const mirror = rolling(16);
  divotRicochet(mirror, [{ id: 1, x: 0.1, z: -0.12, yaw: 0, seed: 0.37, hits: 0 }], 1 / 120);
  ok(Math.atan2(mirror.vel.z, mirror.vel.x) > 0, 'the tuft on the other side turns it the other way');

  const high = rolling(16);
  high.pos.y = T.MAX_H + 0.1;
  ok(divotRicochet(high, tuft(), 1 / 120) === null, 'a ball in the air goes over it');
  ok(divotRicochet(rolling(T.MIN_SPEED * 0.8), tuft(), 1 / 120) === null, 'a slow ball just rolls over it');
  ok(divotRicochet(rolling(16, 1), tuft(), 1 / 120) === null, 'a ball passing a metre wide misses it');
}

// 3) stepBallPhysics: the free ball meets a tuft on its way and the 'divot_hit' event comes out
{
  const b = rolling(14, 0);
  b.pos.x = -3;
  const divots = [{ id: 7, x: 0, z: 0.05, yaw: 0, seed: 0.81, hits: 0 }];
  let hitEvt = null;
  for (let i = 0; i < 60 && !hitEvt; i++) {
    const r = stepBallPhysics(b, 1 / 60, { checkRules: false, divots });
    hitEvt = r.events.find((e) => e.type === 'divot_hit') || null;
  }
  ok(hitEvt?.id === 7, 'stepBallPhysics emits divot_hit for the tuft');
  ok(Math.abs(b.vel.z) > 1, `the ball goes off at an angle (vz ${b.vel.z.toFixed(2)})`);
  const plain = rolling(14, 0);
  plain.pos.x = -3;
  for (let i = 0; i < 30; i++) stepBallPhysics(plain, 1 / 60, { checkRules: false });
  ok(Math.abs(plain.vel.z) < 0.05, 'without tufts it rolls straight');
}

// 4) the engine: slides tear tufts up (pokes do not, a frozen pitch does not), half time clears them
{
  const events = [];
  const engine = new MatchEngine({ onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
  for (let i = 0; i < 400 && engine.phase !== 'playing'; i++) engine.update(1 / 60);
  const p = engine.players.find((pl) => pl.team === 'red' && !pl.isGK);
  const rnd = Math.random;
  const slide = () => {
    p.tackleCooldown = 0;
    p.tackleTimer = 0;
    p.pos.x = 10;
    p.pos.z = 5;
    engine._executeTackle(p, 1, 0, null, 'slide');
  };
  try {
    Math.random = () => 0.05;
    events.length = 0;
    slide();
    const ev = events.find((e) => e.type === 'divot');
    ok(ev && ev.playerId === p.id, 'a slide tackle in a match tears a tuft up (divot event)');
    ok(events.findIndex((e) => e.type === 'tackle') < events.findIndex((e) => e.type === 'divot'), 'after the tackle event');
    ok(engine.divots.length === 1, 'the tuft is on the engine');

    events.length = 0;
    p.tackleCooldown = 0;
    p.tackleTimer = 0;
    engine._executeTackle(p, 1, 0, null, 'poke');
    ok(!events.some((e) => e.type === 'divot'), 'a standing poke tears nothing up');

    FROST_SURFACE.on = true;
    events.length = 0;
    slide();
    ok(!events.some((e) => e.type === 'divot'), 'the frozen pitch does not tear');
    FROST_SURFACE.on = false;

    slide();
    const before = engine.divots.length;
    engine._setupKickoff('blue', 'whistle');
    ok(engine.divots.length === before && before >= 2, 'after a goal the tufts stay');
    engine._setupKickoff('blue', 'second_half');
    ok(engine.divots.length === 0, 'at half time they are trodden back in');

    // in a match: LIFE s on, 'divot_gone'
    slide();
    const id = engine.divots[0]?.id;
    events.length = 0;
    for (let i = 0; i < Math.ceil((T.LIFE + 1) * 60) && engine.divots.length; i++) engine.update(1 / 60);
    ok(engine.divots.length === 0, 'the tuft settles back in during the match');
    ok(events.some((e) => e.type === 'divot_gone' && e.id === id), 'with a divot_gone event');
  } finally {
    Math.random = rnd;
    FROST_SURFACE.on = false;
  }
}

// 5) a whole AI-vs-AI match (the AI hardly ever slides: a slide toward the ball every 2 s, as a player would) runs
// with tufts torn up and the ball clipping some
{
  let torn = 0;
  let hits = 0;
  const engine = new MatchEngine({
    onEvent: (e) => {
      if (e.type === 'divot') torn++;
      if (e.type === 'divot_hit') hits++;
    },
  });
  engine.startMatch({ halfDurationSec: 180, difficulty: 'hard' });
  for (let i = 0; i < 60 * 60 * 7 && engine.phase !== 'fulltime' && engine.phase !== 'ended'; i++) {
    if (engine.phase === 'playing' && i % 120 === 0) {
      const b = engine.ball.pos;
      const team = i % 240 === 0 ? 'red' : 'blue';
      let best = null;
      for (const pl of engine.players) {
        if (pl.team !== team || pl.isGK) continue;
        if (!best || Math.hypot(pl.pos.x - b.x, pl.pos.z - b.z) < Math.hypot(best.pos.x - b.x, best.pos.z - b.z)) best = pl;
      }
      if (best) engine._executeTackle(best, b.x - best.pos.x, b.z - best.pos.z, null, 'slide');
    }
    engine.update(1 / 60);
  }
  ok(torn > 0, `slides in a match tear tufts up (${torn})`);
  ok(engine.divots.length <= T.MAX, 'never more than MAX on the pitch');
  console.log(`  match: ${torn} tufts torn up, ${hits} rykoszety`);
}

console.log(`${checks - fails}/${checks} checks passed`);
if (fails) process.exit(1);
