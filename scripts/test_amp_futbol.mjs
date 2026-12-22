// AMP FUTBOL (game/ampRules.js, ?amp=1): the rules on a real engine.
//   seven a side   the keeper and six, at their kickoff places; a normal match keeps six
//   tempo          run speeds x AMP.PACE (the keepers x GK_PACE)
//   no slides      a slide becomes a poke
//   no headers     nobody starts a header (the volleys and overhead kicks stay)
//   kick-ins       a throw-in's ball stays on the grass
//   keepers        stay inside their penalty area
//   crutch         a free kick, a penalty inside the man's own area
//   the minutes    of 2 x 20
// ...and whole matches, the computer against itself: they end, goals are scored, nothing is NaN.
//
//   node scripts/test_amp_futbol.mjs
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { AMP, SLOTS_AMP, ampOnBlock, stepAmp } from '../src/game/ampRules.js';
import { pickAmpSquads, AMP_WISLA } from '../src/game/ampSquad.js';
import { ownGoalX } from '../src/game/sides.js';

setWeatherRules('clear');
const dt = 1 / 60;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};

function freshEngine(events = [], amp = true, halfDurationSec = 600) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  const squads = pickAmpSquads();
  engine.startMatch({ redSquad: squads.red, blueSquad: squads.blue, halfDurationSec, difficulty: 'normal', amp });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  return engine;
}
const run = (engine, sec) => {
  for (let i = 0; i < sec * 60; i++) engine.update(dt);
};
const toPlay = (engine) => {
  for (let i = 0; i < 900 && engine.phase !== 'playing'; i++) engine.update(dt);
};

// ---- seven a side; the squad
{
  const engine = freshEngine();
  const on = (team) => engine.players.filter((p) => p.team === team);
  ok(on('red').length === 7 && on('blue').length === 7, 'seven a side');
  ok(on('red').map((p) => p.slot).join() === SLOTS_AMP.join(), 'the slots, the seventh a playmaker');
  ok(on('red').every((p) => Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z)), 'everyone placed at the kickoff');
  ok(on('red')[0].data.surname === 'STAŃKOWSKI' && on('red')[6].data.surname === 'KAPŁON', 'Wisła start: Stańkowski in goal, Kapłon the playmaker');
  ok(AMP_WISLA.length === 10 && AMP_WISLA.filter((p) => p.isGK).length === 2, 'the squad: ten, two keepers');
  ok(on('red').every((p) => p.paceMult === (p.isGK ? AMP.GK_PACE : AMP.PACE)), 'everyone slower');
  const normal = freshEngine([], false);
  ok(normal.players.length === 12 && !normal.amp && normal.players.every((p) => !p.paceMult), 'a normal match: six a side, full pace');
}

// ---- running speed
{
  // the speed of the fastest hundredth of all running (a single record is mostly luck: a shove, a boost)
  const fast = (amp) => {
    const engine = freshEngine([], amp);
    const speeds = [];
    for (let i = 0; i < 3 * 60 * 60; i++) {
      engine.update(dt);
      if (engine.phase !== 'playing') continue;
      for (const p of engine.players) if (!p.isGK && p.tackleTimer <= 0 && p.stunTimer <= 0 && !p.aerial) speeds.push(p.speed);
    }
    speeds.sort((a, b) => a - b);
    return speeds[Math.floor(speeds.length * 0.99)];
  };
  const a = fast(true);
  const n = fast(false);
  ok(a < n * 0.93 && a > n * 0.72, `outfield runs a little slower (${a.toFixed(1)} against ${n.toFixed(1)})`);
}

// ---- no slides
{
  const events = [];
  const engine = freshEngine(events);
  toPlay(engine);
  const p = engine.players.find((q) => !q.isGK);
  p.tackleCooldown = 0;
  p.tackleTimer = 0;
  engine._executeTackle(p, 1, 0, null, 'slide');
  ok(p.tackleKind === 'poke', 'a slide becomes a standing poke');
}

// ---- the keeper's area, the crutch, the minutes
{
  const events = [];
  const engine = freshEngine(events);
  toPlay(engine);
  const gk = engine.players.find((p) => p.isGK && p.team === 'red');
  gk.pos.x = 0;
  gk.pos.z = 15;
  stepAmp(engine, dt);
  ok(Math.abs(gk.pos.x - ownGoalX('red')) <= PITCH.PENALTY_DEPTH && Math.abs(gk.pos.z) <= PITCH.PENALTY_HALF_WIDTH, 'the keeper back into the penalty area');

  const whistle = (x, z) => {
    toPlay(engine);
    const p = engine.players.find((q) => q.team === 'red' && !q.isGK);
    p.pos.x = x;
    p.pos.z = z;
    engine.amp.crutchCd = 0;
    const r = Math.random;
    Math.random = () => 0;
    ampOnBlock(engine, p);
    Math.random = r;
    events.length = 0;
    stepAmp(engine, dt);
    return events.find((e) => e.type === 'amp_crutch');
  };
  const out = whistle(0, 3);
  ok(out && out.team === 'blue' && !out.penalty && engine.setPiece?.type?.startsWith('free_kick'), 'a ball off a crutch: the other side\'s free kick');
  run(engine, 20);
  const box = whistle(ownGoalX('red') + 4 * Math.sign(-ownGoalX('red')), 1);
  ok(box && box.penalty && engine.setPiece?.type === 'penalty', '...in his own area: a penalty');

  engine.clockSec = engine.halfDurationSec * 2;
  ok(engine.matchMinute() === 40, 'the end of the match reads as minute 40');
}

// ---- kick-ins
{
  const engine = freshEngine();
  toPlay(engine);
  engine._setupSetPiece({ type: 'throw_in', team: 'red', pos: { x: 3, y: 0, z: PITCH.HALF_WIDTH + 0.5 } });
  let high = 0;
  for (let i = 0; i < 600 && engine.setPiece; i++) {
    engine.update(dt);
    if (engine.setPiece?.stage === 'placed') high = Math.max(high, engine.ball.pos.y); // (not the ball being fetched)
  }
  ok(high < 0.8, `the kick-in's ball on the grass (highest ${high.toFixed(2)})`);
  ok(!engine.setPiece, 'and it is taken');
}

// ---- whole matches, the computer against itself
{
  const N = 8;
  let goals = 0;
  let ended = 0;
  let nan = false;
  let headers = 0;
  let outOfBox = 0;
  const types = {};
  for (let m = 0; m < N; m++) {
    const events = [];
    const engine = freshEngine(events, true, 150);
    for (let i = 0; i < 60 * 800 && engine.phase !== 'fulltime'; i++) {
      engine.update(dt);
      if (i % 30) continue;
      for (const p of engine.players) {
        if (!Number.isFinite(p.pos.x + p.pos.z)) nan = true;
        if (p.isGK && engine.phase === 'playing' && Math.abs(p.pos.x - ownGoalX(p.team)) > PITCH.PENALTY_DEPTH + 0.5) outOfBox++;
        if (p.aerial && /header|dive/.test(p.aerial.kind)) headers++;
      }
    }
    if (engine.phase === 'fulltime') ended++;
    goals += engine.score.red + engine.score.blue;
    for (const e of events) types[e.type] = (types[e.type] || 0) + 1;
  }
  const per = (k) => ((types[k] || 0) / N).toFixed(1);
  console.log(`     ${N} matches: goals ${(goals / N).toFixed(1)}, fouls ${per('foul')}, crutch ${per('amp_crutch')}, kick-ins ${per('throw_in')}, corners ${per('corner')}, penalties ${per('penalty')}`);
  ok(ended === N, `every match ends (${ended}/${N})`);
  ok(goals / N >= 1 && goals / N <= 14, 'a believable number of goals');
  ok(!nan, 'no NaN');
  ok(headers === 0, 'no headers');
  ok(outOfBox === 0, 'the keepers never leave their areas');
}

console.log(fails ? `\n${fails} FAILED` : '\nOK');
process.exit(fails ? 1 : 0);
