// ROZWAŁKA · the „?” crate (game/mayhemMystery.js): through the real MatchEngine.
//   - it falls often, one at a time, besides the other crates; taking it starts a ROLL_SEC roulette
//   - turbo / bomb / hammer / sabotage, BRAMKARZ OLBRZYM (the ball comes off him), ŚLIMAK, BUM, MIKRUS (small,
//     put down by a rival's touch), NA ODWRÓT (a person's stick turned round; the computer's men moonwalk),
//     KLOCEK (the ball bounces off line), AWARIA PRĄDU; each wears off; all gone at a goal / kickoff
//   - about 60 % good, 40 % bad; the snapshot says what the scene and the HUD need
//   - whole matches with a „?” every few seconds: no NaN, nobody left shrunk or grown
//
//   node scripts/test_mayhem_mystery.mjs [matches=3] [halfSec=60]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH, BALL_RADIUS } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { MAYHEM as M, MYSTERY_API } from '../src/game/mayhem.js';
import { MYSTERY as Q, startRoll, pickMystery, mysteryTone } from '../src/game/mayhemMystery.js';
import { ownGoalX } from '../src/game/sides.js';

setWeatherRules('clear');
const MATCHES = Number(process.argv[2]) || 3;
const HALF_SEC = Number(process.argv[3]) || 60;
const dt = 1 / 60;

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const standing = (w) => w.reduce((a, b) => a + b, 0);
const run = (engine, sec) => {
  for (let i = 0; i < Math.round(sec / dt); i++) engine.update(dt);
};

/** A ROZWAŁKA match in open play, the computer on both sides; nothing random happens unless asked. */
function freshEngine(events = []) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 300, difficulty: 'normal', goldenGoal: true, mayhem: true });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) engine.update(dt);
  const m = engine.mayhem;
  m.crateT = m.dragonT = m.boltT = m.quakeT = m.tornadoT = m.myst.t = 1e9;
  m.mushroomT = null;
  m.multiballT = null;
  return engine;
}

/** Everybody in a corner and on the floor, so the ball is alone. */
function clearPitch(engine, stun = 30) {
  engine.ball.ownerId = null;
  let i = 0;
  for (const p of engine.players) {
    p.hasBall = false;
    p.pos.x = (p.team === 'red' ? -1 : 1) * (2 + (i++ % 4) * 1.5);
    p.pos.z = -PITCH.HALF_WIDTH + 1.2;
    p.vel.x = p.vel.z = 0;
    p.stunTimer = stun;
  }
}

const outfield = (engine, team) => engine.players.find((p) => p.team === team && !p.isGK);
const keeper = (engine, team) => engine.players.find((p) => p.team === team && p.isGK);

/** This man takes a „?” that rolls `kind`, and the roulette stops. */
function give(engine, p, kind) {
  const m = engine.mayhem;
  Object.assign(engine.ball.pos, { x: 0, y: BALL_RADIUS, z: -p.pos.z || 6 }); // (nowhere near a goal)
  Object.assign(engine.ball.vel, { x: 0, y: 0, z: 0 });
  m.crates.push({ id: ++m.seq, kind: 'mystery', x: p.pos.x, z: p.pos.z, age: M.CRATE_FALL_SEC + 0.1, life: 16 });
  engine.update(dt);
  ok(m.myst.roll?.playerId === p.id, `${kind}: taking the „?” starts the roulette over him`);
  m.myst.roll.kind = kind;
  run(engine, Q.ROLL_SEC + 0.05);
}

// ---------------------------------------------------------------------------------------------------- the crate
{
  const events = [];
  const engine = freshEngine(events);
  const m = engine.mayhem;
  clearPitch(engine);
  m.myst.t = Q.FIRST_SEC;
  run(engine, Q.FIRST_SEC + 0.2);
  ok(m.crates.filter((c) => c.kind === 'mystery').length === 1, 'a „?” falls after FIRST_SEC');
  run(engine, Q.GAP_MAX + 1);
  ok(m.crates.filter((c) => c.kind === 'mystery').length === 1, 'one at a time');
  let good = 0;
  let bad = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const t = mysteryTone(pickMystery());
    if (t === 'good') good++;
    else if (t === 'bad') bad++;
  }
  ok(Math.abs(good / N - 0.56) < 0.04 && Math.abs(bad / N - 0.37) < 0.04, `good ${((100 * good) / N).toFixed(0)} %, bad ${((100 * bad) / N).toFixed(0)} %`);
  ok(events.some((e) => e.type === 'mayhem_crate' && e.kind === 'mystery'), 'the scene hears of it');
}

// ---------------------------------------------------------------------------------------------------- effects
{
  const events = [];
  const engine = freshEngine(events);
  const m = engine.mayhem;
  clearPitch(engine, 0);
  const p = outfield(engine, 'red');
  p.stunTimer = 0;
  p.pos.x = 0;
  p.pos.z = 5;
  give(engine, p, 'turbo');
  ok(m.turbo.red > 0, 'turbo: the side runs faster');
  ok(events.some((e) => e.type === 'mayhem_mystery' && e.kind === 'turbo' && e.tone === 'good' && e.team === 'red'), 'the result is told when the roulette stops');
  m.meter.red = 0;
  p.stunTimer = 0;
  give(engine, p, 'bomb');
  ok(m.meter.red === 1, 'bomb: the super shot is ready');
  const blue = standing(m.walls.blue);
  p.stunTimer = 0;
  give(engine, p, 'hammer');
  ok(standing(m.walls.blue) < blue, "hammer: bricks out of the rivals' wall");
  const red = standing(m.walls.red);
  p.stunTimer = 0;
  give(engine, p, 'sabotage');
  ok(standing(m.walls.red) < red, 'sabotage: bricks out of their own');

  p.stunTimer = 0;
  give(engine, p, 'slug');
  ok(m.myst.slug.red > 0 && p.mayhemSpeed < 0.99, `slug: slower (x${p.mayhemSpeed})`);
  run(engine, Q.SLUG_SEC + 0.5);
  ok(m.myst.slug.red === 0, 'slug wears off');

  p.stunTimer = 0;
  give(engine, p, 'boom');
  ok(p.stunTimer > 0.5, 'boom: its taker is blown off his feet');
}

// ------------------------------------------------------------------------------------------------ big keeper
{
  const events = [];
  const engine = freshEngine(events);
  const m = engine.mayhem;
  const p = outfield(engine, 'red');
  p.stunTimer = 0;
  give(engine, p, 'keeper');
  const gk = keeper(engine, 'red');
  ok(gk.mayhemScale === Q.KEEPER_SCALE && engine.getState().players.find((q) => q.id === gk.id).scale === Q.KEEPER_SCALE, 'keeper: he grows (and the snapshot says so)');
  clearPitch(engine);
  const dir = Math.sign(ownGoalX('red'));
  gk.pos.x = ownGoalX('red') - dir * 1.5;
  gk.pos.z = 0;
  const b = engine.ball;
  Object.assign(b.pos, { x: gk.pos.x - dir * 3, y: 1.6, z: 1.2 });
  Object.assign(b.vel, { x: dir * 20, y: 1, z: 0 });
  let back = false;
  for (let i = 0; i < 30 && !back; i++) {
    engine.update(dt);
    back = b.vel.x * dir < 0;
  }
  ok(back && events.some((e) => e.type === 'mayhem_bigsave'), 'the ball comes off him');
  run(engine, Q.KEEPER_SEC);
  ok(gk.mayhemScale === 1, 'and he shrinks back');
}

// ------------------------------------------------------------------------------------------------------ mini
{
  const engine = freshEngine();
  const m = engine.mayhem;
  const p = outfield(engine, 'red');
  p.stunTimer = 0;
  give(engine, p, 'mini');
  ok(p.mayhemScale === Q.MINI_SCALE && m.myst.mini?.id === p.id, 'mini: the taker shrinks');
  clearPitch(engine);
  p.stunTimer = 0;
  p.slipT = 0;
  const q = outfield(engine, 'blue');
  q.stunTimer = 0;
  q.pos.x = p.pos.x + 0.6;
  q.pos.z = p.pos.z;
  for (let i = 0; i < 60 && !(p.stunTimer > 0); i++) {
    q.pos.x = p.pos.x + 0.6;
    q.pos.z = p.pos.z;
    engine.update(dt);
  }
  ok(p.stunTimer > 0, "a rival's touch puts him down");
  run(engine, Q.MINI_SEC);
  ok(p.mayhemScale === 1 && !m.myst.mini, 'and he grows back');
}

// ------------------------------------------------------------------------------------------------- reverse
{
  // a person's side: the stick the engine reads is turned round
  const inputs = { red: new RemoteInput() };
  const engine = new MatchEngine({ inputs, humanTeams: ['red'], onEvent: () => {} });
  engine.startMatch({ halfDurationSec: 300, difficulty: 'normal', mayhem: true });
  const m = engine.mayhem;
  m.crateT = m.dragonT = m.boltT = m.quakeT = m.tornadoT = m.myst.t = 1e9;
  m.mushroomT = null;
  m.multiballT = null;
  const press = () => inputs.red.applyPacket({ mx: 1, mz: 0, mag: 1, hold: 0, edge: 1 << 2 });
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) {
    press();
    engine.update(dt);
  }
  const walk = () => {
    const id = engine.controlledIds.red;
    const me = engine.players.find((q) => q.id === id);
    clearPitch(engine);
    engine.ball.pos.x = 20;
    engine.ball.pos.z = 10;
    me.stunTimer = 0;
    me.slipT = 0;
    me.pos.x = 0;
    me.pos.z = 0;
    for (let i = 0; i < 40; i++) {
      inputs.red.applyPacket({ mx: 1, mz: 0, mag: 1, hold: 0, edge: 0 });
      engine.update(dt);
    }
    return me.pos.x;
  };
  const straight = walk();
  m.myst.reverse.red = Q.REVERSE_SEC;
  const turned = walk();
  ok(straight > 1 && turned < -1, `reverse: the stick works the wrong way round (${straight.toFixed(1)} -> ${turned.toFixed(1)})`);
}
{
  // the computer's side: its men go away from where they run
  const engine = freshEngine();
  const m = engine.mayhem;
  clearPitch(engine);
  Object.assign(engine.ball.pos, { x: 12, y: BALL_RADIUS, z: 8 });
  Object.assign(engine.ball.vel, { x: 0, y: 0, z: 0 });
  const p = outfield(engine, 'blue');
  p.stunTimer = 0;
  p.pos.x = 0;
  p.pos.z = 0;
  m.myst.reverse.blue = 1;
  const d0 = Math.hypot(12, 8);
  run(engine, 0.8);
  ok(Math.hypot(p.pos.x - 12, p.pos.z - 8) > d0, "reverse: the computer's man moonwalks away from the ball");
}

// ------------------------------------------------------------------------------------- cube and blackout
{
  const engine = freshEngine();
  const m = engine.mayhem;
  clearPitch(engine);
  const b = engine.ball;
  m.myst.cube = Q.CUBE_SEC;
  Object.assign(b.pos, { x: 0, y: 3, z: 0 });
  Object.assign(b.vel, { x: 9, y: 0, z: 0 });
  b.ownerId = null;
  run(engine, 1.5);
  ok(Math.abs(b.pos.z) > 0.2, `cube: a ball struck straight goes off line (z ${b.pos.z.toFixed(2)})`);
  run(engine, Q.CUBE_SEC);
  ok(m.myst.cube === 0, 'it is round again after CUBE_SEC');
  const p = outfield(engine, 'red');
  p.stunTimer = 0;
  give(engine, p, 'blackout');
  ok(engine.getState().mayhem.mystery.blackout > 0, 'blackout: the snapshot says so');
  run(engine, Q.BLACKOUT_SEC);
  ok(m.myst.blackout === 0, 'the lights come back');
}

// ---------------------------------------------------------------------------------------------- the restart
{
  const engine = freshEngine();
  const m = engine.mayhem;
  const p = outfield(engine, 'red');
  p.stunTimer = 0;
  give(engine, p, 'keeper');
  p.stunTimer = 0;
  give(engine, p, 'mini');
  m.myst.slug.blue = m.myst.reverse.red = m.myst.cube = m.myst.blackout = 3;
  startRoll(engine, p, MYSTERY_API, 'turbo');
  engine._setupKickoff('blue');
  ok(!m.myst.roll && !m.myst.mini && m.myst.slug.blue === 0 && m.myst.reverse.red === 0 && m.myst.cube === 0 && m.myst.blackout === 0, 'a restart: every effect is over');
  ok(engine.players.every((q) => (q.mayhemScale || 1) === 1), 'and everybody is his own size');
}

// ------------------------------------------------------------------------------------------- whole matches
for (let n = 0; n < MATCHES; n++) {
  const events = [];
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal', goldenGoal: true, mayhem: true });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  let bad = 0;
  let extra = 0;
  for (let i = 0; i < HALF_SEC * 2 * 60 * 1.6 && engine.phase !== 'fulltime'; i++) {
    const m = engine.mayhem;
    extra -= dt;
    if (extra <= 0 && engine.phase === 'playing') {
      extra = 2.5;
      const who = engine.players[Math.floor(Math.random() * engine.players.length)];
      if (who.stunTimer <= 0) startRoll(engine, who, MYSTERY_API);
    }
    if (m.myst.t > 3) m.myst.t = 3;
    engine.update(dt);
    const b = engine.ball.pos;
    if (![b.x, b.y, b.z].every(Number.isFinite) || Math.abs(b.x) > PITCH.HALF_LENGTH + 6) bad++;
    for (const p of engine.players) if (!Number.isFinite(p.pos.x + p.pos.z)) bad++;
  }
  const got = new Set(events.filter((e) => e.type === 'mayhem_mystery').map((e) => e.kind));
  ok(bad === 0, `match ${n + 1}: no NaN, the ball in the cage (${got.size} kinds rolled, ${engine.score.red}:${engine.score.blue})`);
  const odd = engine.players.filter((p) => (p.mayhemScale || 1) !== 1 && !(engine.mayhem.myst.mini?.id === p.id) && !(p.isGK && engine.mayhem.myst.keeper[p.team] > 0));
  ok(odd.length === 0, `match ${n + 1}: nobody left shrunk or grown`);
}

console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
process.exit(fails ? 1 : 0);
