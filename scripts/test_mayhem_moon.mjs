// ROZWAŁKA · KSIĘŻYCOWA KLATKA (the rare 'moon' crate, game/mayhem.js; physics.js stepBallPhysics gravityScale):
//   crate      in MAYHEM.CRATE_KINDS (weight 0.09); the man who reaches it turns gravity in the cage down to
//              MOON_GRAVITY for MOON_SEC (state.mayhem.moon = { t, dur }), then it is back ('mayhem_moon_end')
//   physics    a ball sent up floats about 1 / MOON_GRAVITY as high and hangs in the air longer; the lid
//              (MOON_CEIL) keeps it in the cage; the second ball (DWIE PIŁKI) floats too
//   restart    a kickoff ends it; a normal match (and stepBallPhysics by default) is untouched
//   online     the server's snapshot carries state.mayhem.moon and the pickup event
//   client     the HUD pill, the scene's sheen / dust / ring, the sound on the sfx bus (source checks; the
//              picture itself: headless Chrome)
//
//   node scripts/test_mayhem_moon.mjs
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH, BALL_RADIUS } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { MAYHEM as M, mayhemGravityScale, mayhemOnKickoff } from '../src/game/mayhem.js';
import { createBallState, stepBallPhysics } from '../src/game/physics.js';

setWeatherRules('clear');
const dt = 1 / 60;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};

function freshEngine(events = [], mayhem = true) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 300, difficulty: 'normal', goldenGoal: true, mayhem });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) engine.update(dt);
  const m = engine.mayhem;
  if (m) {
    m.crateT = 1e9;
    m.dragonT = 1e9;
    m.boltT = 1e9;
    m.quakeT = 1e9;
    m.tornadoT = 1e9;
    m.mushroomT = null;
    m.multiballT = null;
  }
  return engine;
}

function give(engine, kind, p) {
  const m = engine.mayhem;
  p.stunTimer = 0; // (a man on the floor takes no crate)
  m.crates.push({ id: ++m.seq, kind, x: p.pos.x, z: p.pos.z, age: M.CRATE_FALL_SEC + 0.1, life: 16 });
  engine.update(dt);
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

/** The ball sent straight up from the grass at (x, z) at vy: its top and the time until it is down again. */
function toss(engine, ball, vy, x = 0, z = 6) {
  ball.ownerId = null;
  ball.pos.x = x;
  ball.pos.y = BALL_RADIUS + 0.01;
  ball.pos.z = z;
  ball.vel.x = 0;
  ball.vel.y = vy;
  ball.vel.z = 0;
  ball.curve = 0;
  ball.topSpin = 0;
  let top = 0;
  let t = 0;
  for (let f = 0; f < 60 * 12; f++) {
    engine.update(dt);
    t += dt;
    top = Math.max(top, ball.pos.y);
    if (ball.vel.y < 0 && ball.pos.y <= BALL_RADIUS + 0.05) break;
  }
  return { top, t };
}

// ---------------------------------------------------------------------------------------------------- the crate
{
  const kinds = new Map(M.CRATE_KINDS);
  ok(kinds.get('moon') === 0.09, "'moon' is a crate kind, weight 0.09");
  const rarer = M.CRATE_KINDS.filter(([k, w]) => k !== 'moon' && w < 0.09).map(([k]) => k);
  ok(rarer.length <= 1, `one of the rarest (only ${rarer.join(', ') || 'none'} rarer)`);
}

// ---------------------------------------------------------------------------------------------------- physics
{
  const plainE = freshEngine();
  clearPitch(plainE);
  const plain = toss(plainE, plainE.ball, 9);

  const events = [];
  const engine = freshEngine(events);
  give(engine, 'moon', outfield(engine, 'red'));
  const m = engine.mayhem;
  ok(m.moonTimer > M.MOON_SEC - 0.1, `the man who took it: ${m.moonTimer.toFixed(1)} s of moon gravity`);
  ok(events.some((e) => e.type === 'mayhem_pickup' && e.kind === 'moon' && e.team === 'red'), 'the pickup event (kind moon)');
  ok(mayhemGravityScale(engine) === M.MOON_GRAVITY && M.MOON_GRAVITY > 0.35 && M.MOON_GRAVITY < 0.5, `gravity in the cage x${mayhemGravityScale(engine)}`);
  const snap = engine.getState().mayhem.moon;
  ok(snap && snap.t > 0 && snap.dur === M.MOON_SEC, `the snapshot carries its clock (moon.t ${snap?.t.toFixed(1)} / ${snap?.dur})`);
  clearPitch(engine);
  const moon = toss(engine, engine.ball, 9);
  const ratio = moon.top / plain.top;
  ok(ratio > 1.9 && ratio < 2.8, `a ball sent up at 9 m/s: ${moon.top.toFixed(1)} m high (a normal one ${plain.top.toFixed(1)} m, x${ratio.toFixed(2)})`);
  ok(moon.t > plain.t * 1.8, `it hangs in the air ${moon.t.toFixed(2)} s (normal ${plain.t.toFixed(2)} s)`);
  // the lid
  clearPitch(engine);
  const high = toss(engine, engine.ball, 30);
  ok(high.top <= M.MOON_CEIL + 0.6, `the lid: a ball sent up at 30 m/s stops at ${high.top.toFixed(1)} m (lid ${M.MOON_CEIL})`);
  // the second ball floats too
  give(engine, 'multiball', outfield(engine, 'blue'));
  for (let f = 0; f < 60 * 3 && !engine.mayhem.extraBall; f++) engine.update(dt);
  const xb = engine.mayhem.extraBall;
  ok(Boolean(xb), 'DWIE PIŁKI: a second ball is in');
  if (xb) {
    clearPitch(engine);
    engine.mayhem.moonTimer = M.MOON_SEC;
    const r = toss(engine, xb.ball, 9, 5, -6);
    ok(r.top / plain.top > 1.9, `...and floats as well (${r.top.toFixed(1)} m)`);
  }
  // it runs out
  engine.mayhem.moonTimer = 0.5;
  for (let f = 0; f < 60; f++) engine.update(dt);
  ok(!engine.getState().mayhem.moon && mayhemGravityScale(engine) === 1, 'over after MOON_SEC: gravity is back');
  ok(events.filter((e) => e.type === 'mayhem_moon_end').length === 1, "one 'mayhem_moon_end' event");
  clearPitch(engine);
  const after = toss(engine, engine.ball, 9);
  ok(Math.abs(after.top - plain.top) < 0.25, `a ball sent up after it: ${after.top.toFixed(1)} m, like a normal one`);
  // a kickoff ends it
  engine.mayhem.moonTimer = 5;
  mayhemOnKickoff(engine);
  ok(engine.mayhem.moonTimer === 0, 'a kickoff ends it');
  // a second crate winds it back up
  engine.mayhem.moonTimer = 3;
  give(engine, 'moon', outfield(engine, 'red'));
  ok(engine.mayhem.moonTimer > M.MOON_SEC - 0.1, 'another moon crate: the full clock again');
}

// ---------------------------------------------------------------------------------------------------- a normal match is untouched
{
  const engine = freshEngine([], false);
  ok(!engine.mayhem && mayhemGravityScale(engine) === 1, 'a normal match: gravity x1');
  const a = createBallState();
  const b = createBallState();
  for (const ball of [a, b]) {
    ball.pos.y = 0.6;
    ball.vel.y = 8;
  }
  for (let f = 0; f < 90; f++) {
    stepBallPhysics(a, dt, { checkRules: false });
    stepBallPhysics(b, dt, { checkRules: false, gravityScale: 1 });
  }
  ok(a.pos.y === b.pos.y && a.vel.y === b.vel.y, 'stepBallPhysics: no gravityScale = the same flight as x1');
}

// ---------------------------------------------------------------------------------------------------- online
{
  const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
  const players = Array.isArray(roster) ? roster : roster.players;
  const { MatchRoom } = await import('../server/room.js');
  const { StateInterpolator } = await import('../src/net/stateInterpolator.js');
  let clock = 1_700_000_000_000;
  const realNow = Date.now;
  Date.now = () => clock;
  const sock = () => ({ readyState: 1, bufferedAmount: 0, _mh: true, sent: [], send(m) { this.sent.push(m); } });
  const room = new MatchRoom({ code: 'MOON1', roster: players, isQuickMatch: true, mayhem: true });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'Ala' });
  room.addPlayer({ ws: b, name: 'Bartek' });
  room.updateLobby('red', { ready: true });
  room.updateLobby('blue', { ready: true });
  room._stopLoop();
  room._beginMatch();
  room._stopLoop();
  const e = room.engine;
  for (let i = 0; i < 60 * 6 && e.phase !== 'playing'; i++) {
    clock += 1000 / 60;
    room._tickLoop();
  }
  e.mayhem.crateT = 1e9;
  const p = e.players.find((q) => q.team === 'blue' && !q.isGK);
  e.mayhem.crates.push({ id: ++e.mayhem.seq, kind: 'moon', x: p.pos.x, z: p.pos.z, age: M.CRATE_FALL_SEC + 0.1, life: 16 });
  let st = null;
  let pick = false;
  for (let i = 0; i < 40; i++) {
    clock += 1000 / 60;
    room._tickLoop();
  }
  for (const raw of a.sent) {
    const msg = JSON.parse(raw);
    if (msg.type !== 'state') continue;
    if ((msg.e || []).some((ev) => ev.type === 'mayhem_pickup' && ev.kind === 'moon')) pick = true;
    if (msg.s?.mayhem?.moon) st = msg.s;
  }
  ok(pick, "online: the pickup event (kind moon) reaches the player's page");
  ok(st && st.mayhem.moon.t > 0 && st.mayhem.moon.dur === M.MOON_SEC, `online: state.mayhem.moon in the snapshot (t ${st?.mayhem.moon.t})`);
  ok(mayhemGravityScale(e) === M.MOON_GRAVITY, "online: the server's ball floats (it runs the physics)");
  const interp = new StateInterpolator();
  interp.push?.(st, 1000);
  const back = interp.sample?.(1000);
  ok(!interp.sample || back?.mayhem?.moon?.t > 0, 'online: the client reads it back');
  Date.now = realNow;
}

// ---------------------------------------------------------------------------------------------------- the client's pieces
{
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const fx = src('scene/mayhemFx.js');
  ok(/moon: \{ color: MOON_COLOR/.test(fx) && /_buildMoon\(\)/.test(fx) && /_syncMoon\(m, state, dt\)/.test(fx) && /_clearMoon\(\)/.test(fx), 'scene: the crate look, built / synced / cleared with the rest');
  ok(/isLowEnd\(\) \? MOON_DUST_LOW : MOON_DUST/.test(fx), 'scene: fewer motes of dust on LOW_END (perfTier)');
  ok(/uniform float uMoon;/.test(fx) && /uMoon: \{ value: 0 \}/.test(fx), "scene: the panes' sheen (a glass uniform)");
  const hud = src('ui/mayhemHud.js');
  ok(/data-mh="moon"/.test(hud) && /m\.moon/.test(hud), 'HUD: the pill with its countdown');
  const audio = src('game/audio.js');
  const fn = audio.slice(audio.indexOf('playMoonChime('), audio.indexOf('playForceField('));
  ok(fn.length > 100 && /this\.bus\('sfx'\)/.test(fn), 'sound: playMoonChime on the sfx bus (the Efekty slider)');
  const main = src('main.js');
  ok(/k === 'moon'\) audio\?\.playMoonChime/.test(main) && /moon: t\('Księżycowa klatka!/.test(main), 'main: the sound and the toast for the pickup');
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
