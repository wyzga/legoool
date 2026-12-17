// BLIND FUTBOL (game/blindFootball.js, ?blind=1): the rules on a real engine, the pure helpers, the sound's
// and the view's own functions, the wiring in main.js (source checks; the picture and the sound themselves:
// headless Chrome).
//   five a side    GK + four (MID_R sits out, hidden); a normal match keeps six
//   the boards     a ground ball into the touchline comes back (blind_board), a lifted one goes out
//   VOY!           a rival closing in calls; every tackle has a call before it; no slide tackles
//   the keeper     stays in his small area
//   the guide      calls the way for his side's carrier in reach of the goal (lewo / prawo / środek / strzelaj)
//
//   node scripts/test_blind_football.mjs
import { readFileSync } from 'node:fs';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { BLIND, guideCall, clampKeeper } from '../src/game/blindFootball.js';
import { createBallState, stepBallPhysics } from '../src/game/physics.js';
import { distanceLevel, rattleLevel, BLIND_AUDIO } from '../src/game/blindAudio.js';
import { guideSpot } from '../src/scene/blindFootballFx.js';
import { ownGoalX } from '../src/game/sides.js';

setWeatherRules('clear');
const dt = 1 / 60;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};

function freshEngine(events = [], blind = true) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 600, difficulty: 'normal', blind });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) engine.update(dt);
  return engine;
}

// ---- the pure helpers
{
  ok(guideCall(20, 0.5, 1) === 'shoot' && guideCall(5, 0.5, 1) === 'center', 'in the middle: "strzelaj" close, "środek" further');
  // attacking +x his left is -z: a man at z > 0 has the goal to his left
  ok(guideCall(18, 6, 1) === 'left' && guideCall(18, -6, 1) === 'right', 'attacking +x: lewo / prawo');
  ok(guideCall(-18, 6, -1) === 'right' && guideCall(-18, -6, -1) === 'left', 'attacking -x: the other way round');
  const s = guideSpot(1);
  ok(s.x > PITCH.HALF_LENGTH + PITCH.GOAL_DEPTH && s.x < 33.5 && s.z === 0, `the guide behind the net, before the end boards (x ${s.x.toFixed(2)})`);
  ok(Math.abs(Math.sin(s.yaw) + 1) < 1e-9 && Math.abs(Math.sin(guideSpot(-1).yaw) - 1) < 1e-9, 'he faces the pitch');
  ok(rattleLevel(0) === 0 && rattleLevel(0.2) === 0 && rattleLevel(2) > 0.15 && rattleLevel(30) === 1, 'the rattle: a still ball is silent, a fast one full');
  ok(distanceLevel(2) === 1 && Math.abs(distanceLevel(BLIND_AUDIO.FAR + 10) - BLIND_AUDIO.FLOOR) < 1e-9 && distanceLevel(20) < 1, 'far sounds quieter, never gone');
  const gk = { pos: { x: 0, z: 9 }, vel: { x: 0, z: 1 } };
  clampKeeper(gk, 'red');
  const gx = ownGoalX('red');
  ok(Math.abs(gk.pos.x - gx) <= BLIND.GK_DEPTH + 1e-9 && Math.abs(gk.pos.z) <= BLIND.GK_HALF_W, 'clampKeeper: back into his area');
}

// ---- five a side; a normal match untouched
{
  const engine = freshEngine();
  const on = (team) => engine.players.filter((p) => p.team === team && !p.offPitch);
  ok(on('red').length === 5 && on('blue').length === 5, 'five a side on the pitch');
  ok(on('red').filter((p) => p.isGK).length === 1 && on('blue').filter((p) => p.isGK).length === 1, 'one keeper each');
  ok(engine.sentOff.length === 2 && engine.sentOff.every((p) => p.slotIndex === 4 && p.offPitch && p.benched), 'MID_R sits out (hidden, not sent off)');
  const st = engine.getState();
  ok(st.blind?.on === true && st.players.filter((p) => p.hidden).length === 2, 'the snapshot: blind on, the two hidden');
  const plain = freshEngine([], false);
  ok(!plain.blind && plain.players.length === 12 && !plain.getState().blind, 'a normal match: six a side, no blind state');
  engine.rematch();
  ok(engine.blind && engine.players.length === 10, 'the rematch is blind football again');
  engine.returnToDraft();
  ok(engine.blind === null, 'gone with the match');
}

// ---- the boards (the cage alone)
{
  const engine = freshEngine();
  const ball = createBallState();
  const events = [];
  ball.pos = { x: 4, y: 0.44, z: 17 };
  ball.vel = { x: 1, y: 0, z: 14 };
  let outs = 0;
  for (let i = 0; i < 40; i++) {
    const r = stepBallPhysics(ball, dt, { checkRules: true, cage: engine.blind.cage });
    events.push(...r.events);
    if (r.outOfBounds) outs++;
  }
  ok(outs === 0, 'a ground ball never goes out over the touchline');
  ok(ball.vel.z < 0 && Math.abs(ball.pos.z) < PITCH.HALF_WIDTH, `a ground ball off the boards comes back (z ${ball.pos.z.toFixed(2)}, vz ${ball.vel.z.toFixed(2)})`);
  ok(events.some((e) => e.type === 'blind_board' && e.side === 1), 'blind_board: the knock');
  const high = createBallState();
  high.pos = { x: 4, y: 3, z: 17.5 };
  high.vel = { x: 0, y: 2, z: 14 };
  let out = null;
  for (let i = 0; i < 60 && !out; i++) out = stepBallPhysics(high, dt, { checkRules: true, cage: engine.blind.cage }).outOfBounds;
  ok(Boolean(out), 'a ball lifted over the boards goes out');
}

// ---- a match: VOY!, no slides, the keepers, the guides
{
  const events = [];
  const engine = freshEngine(events);
  let gkOut = 0;
  let slides = 0;
  let maxZ = 0;
  let tackles = 0;
  let unannounced = 0;
  const lastVoy = new Map();
  let clock = 0;
  for (let f = 0; f < 60 * 240; f++) {
    const n = events.length;
    engine.update(dt);
    clock += dt;
    for (let i = n; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'blind_voy') lastVoy.set(e.playerId, clock);
      if (e.type === 'tackle' && !e.success && e.playerId) {
        const p = engine.players.find((q) => q.id === e.playerId);
        if (p && !p.isGK) {
          tackles++;
          if (!(clock - (lastVoy.get(e.playerId) ?? -99) <= BLIND.VOY_TACKLE_SEC + 0.05)) unannounced++;
        }
      }
      if (e.type === 'tackle' && (e.slide || e.tackleKind === 'slide')) slides++;
    }
    for (const p of engine.players) {
      // (in play: a set piece puts him where it is taken from)
      if (!p.isGK || p.offPitch || engine.phase === 'set_piece') continue;
      const gx = ownGoalX(p.team);
      if (Math.abs(p.pos.x - gx) > BLIND.GK_DEPTH + 0.05 || Math.abs(p.pos.z) > BLIND.GK_HALF_W + 0.05) gkOut++;
    }
    if (engine.ball.pos.y < BLIND.BOARD_H && Math.abs(engine.ball.pos.x) < PITCH.HALF_LENGTH) maxZ = Math.max(maxZ, Math.abs(engine.ball.pos.z));
  }
  const count = (type) => events.filter((e) => e.type === type).length;
  const calls = new Set(events.filter((e) => e.type === 'blind_guide').map((e) => e.call));
  console.log(`     4 min: goals ${engine.score.red}:${engine.score.blue}, VOY ${count('blind_voy')}, guide ${count('blind_guide')} (${[...calls].join(' ')}), boards ${count('blind_board')}, tackles ${tackles}, throw-ins ${events.filter((e) => e.type === 'set_piece' && e.kind === 'throwin').length}`);
  ok(count('blind_voy') >= 10, 'VOY! is called');
  ok(tackles > 0 && unannounced === 0, `no tackle without VOY! (${tackles} tackles)`);
  ok(slides === 0, 'no slide tackles');
  ok(gkOut === 0, 'the keepers stay in their areas while the ball is in play');
  ok(count('blind_guide') >= 5 && calls.size >= 3, 'the guides call the way');
  ok(events.filter((e) => e.type === 'blind_guide').every((e) => ['left', 'right', 'center', 'shoot'].includes(e.call) && Math.abs(e.end) === 1), 'the calls are well formed');
  ok(maxZ <= PITCH.HALF_WIDTH + 0.01, `the ball below the boards stays in (|z| max ${maxZ.toFixed(2)})`);
  ok(engine.players.every((p) => Number.isFinite(p.pos.x + p.pos.z)), 'no NaN');
}

// ---- the wiring (source)
{
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  ok(main.includes(`get('blind') === '1'`) && main.includes('showBlindStart(startBlind)'), 'main.js: the ?blind=1 link opens the start card');
  ok(main.includes(`world.setVenue?.('stadium'); // the new R22`), 'the R22 stadium');
  ok(main.includes('blind: Boolean(config.blind)') && main.includes('setBlind(false);'), 'the engine gets it; leaving the match ends it');
  ok(!/blind/i.test(readFileSync(new URL('../src/ui/startScreen.js', import.meta.url), 'utf8')), 'not in the menu');
  const eng = readFileSync(new URL('../src/game/matchEngine.js', import.meta.url), 'utf8');
  ok(eng.includes("if (resolvedKind === 'slide') resolvedKind = 'poke';"), 'the engine turns slides into pokes');
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
