// STADION, KTÓRY REAGUJE NA GRĘ (src/game/crowdPlay.js). Checks:
//   - it only reads: a match with it is the same match, step for step
//   - who is through on goal, whose penalty waits, who wastes time (pure functions)
//   - the moods come, go and stay in their range; a film, a pause and ROZWAŁKA switch them off
//   - the singing's level and the whistles follow; how often it all happens in whole matches
//   node scripts/test_crowd_play.mjs
import { MatchEngine } from '../src/game/matchEngine.js';
import { CrowdPlay, CROWD_PLAY as C, throughOnGoal, penaltyWaiting, wastingTeam, patience } from '../src/game/crowdPlay.js';

let fails = 0;
const ok = (c, m) => {
  console.log(`${c ? 'OK  ' : 'FAIL'} ${m}`);
  if (!c) fails++;
};
const DT = 1 / 60;
let s = 0;
Math.random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const fakeAudio = () => ({ level: 1, bursts: 0, setCrowdPlay(v) { this.level = v; }, playCrowdWhistles() { this.bursts++; } });

function match({ seed, withIt, sec = 130 }) {
  s = seed;
  const e = new MatchEngine({ humanTeams: ['red'] });
  e.startMatch({ halfDurationSec: 60, difficulty: 'normal' });
  e.humanTeams = [];
  e.controlledIds.red = null;
  e.rhythm = true;
  const audio = fakeAudio();
  const cp = withIt ? new CrowdPlay({ audio }) : null;
  const r = { h: 0, rises: 0, tense: 0, whistles: 0, swells: 0, bad: 0, sec: 0 };
  const was = { rise: 0, hush: 0, whistle: 0, swell: 0 };
  for (let i = 0; i < sec * 60; i++) {
    e.update(DT);
    r.h = (Math.imul(r.h, 31) + Math.round(e.ball.pos.x * 1e4) + Math.round(e.ball.pos.z * 1e4) * 7) | 0;
    if (!cp) continue;
    const o = cp.update(e.getState(), DT);
    for (const k in was) if (!(o[k] >= 0 && o[k] <= 1)) r.bad++;
    if (!(audio.level > 0.1 && audio.level < 2)) r.bad++;
    if (o.rise > 0.5 && was.rise <= 0.5) r.rises++;
    if (o.hush > 0.3 && was.hush <= 0.3) r.tense++;
    if (o.whistle > 0.15 && was.whistle <= 0.15) r.whistles++;
    if (o.swell > 0.8 && was.swell <= 0.8) r.swells++;
    for (const k in was) was[k] = o[k];
    r.sec += DT;
  }
  r.goals = e.score.red + e.score.blue;
  return r;
}

// 1. read only
{
  const a = match({ seed: 77, withIt: false, sec: 45 });
  const b = match({ seed: 77, withIt: true, sec: 45 });
  ok(a.h === b.h, 'the match is the same with and without it, step for step');
}

// 2. pure functions
const P = (id, team, x, z, o = {}) => ({ id, team, isGK: false, pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, stunTimer: 0, ...o });
// (ball.ownerId here is shorthand: the engine's snapshot marks the man, players[].hasBall)
const st = (o = {}) => mark({
  phase: 'playing', half: 1, score: { red: 0, blue: 0 }, attackDir: { red: 1, blue: -1 }, setPiece: null, shootout: null,
  ball: { ownerId: 'r1', pos: { x: 15, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, lastTouchTeam: 'red' },
  players: [P('r1', 'red', 15, 0, { vel: { x: 7, y: 0, z: 0 } }), P('b0', 'blue', 29, 0, { isGK: true }), P('b1', 'blue', 5, 2)], ...o,
});
function mark(v) {
  for (const p of v.players) p.hasBall = p.id === v.ball.ownerId;
  return v;
}
{
  ok(throughOnGoal(st())?.id === 'r1', 'nobody but the keeper ahead: through on goal');
  const f = st();
  f.players.push(P('b2', 'blue', 22, 1));
  ok(!throughOnGoal(f), 'a defender in his way: not');
  f.players[3].stunTimer = 1;
  ok(throughOnGoal(f), 'that defender on the ground: through');
  const far = st();
  far.players[0].pos.x = -5;
  ok(!throughOnGoal(far), 'from his own half: not yet');
  const back = st();
  back.players[0].vel.x = -5;
  ok(!throughOnGoal(back), 'running the other way: not');
  const sw = st({ attackDir: { red: -1, blue: 1 } });
  ok(!throughOnGoal(sw), 'the ends changed: that is his own goal');
  ok(penaltyWaiting(st({ phase: 'set_piece', setPiece: { type: 'penalty', team: 'red' } })) === 'red', 'a penalty waiting');
  ok(penaltyWaiting(st()) === null, 'open play: no penalty');
  const b = st({ ball: { ownerId: 'b1', pos: { x: 12, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } } });
  ok(wastingTeam(b) === 'blue', 'the visitors in their own half');
  b.ball.pos.x = -8;
  ok(wastingTeam(b) === null, 'the visitors over the halfway line: playing');
  ok(patience(st({ score: { red: 0, blue: 1 } }), 'blue') < patience(st({ half: 2 }), 'blue') && patience(st({ half: 2 }), 'blue') < patience(st(), 'blue'), 'less patience when they lead');
}

// 3. the moods
const run = (cp, state, sec, o) => {
  for (let i = 0; i < sec * 60; i++) cp.update(state, DT, o);
  return { ...cp.out };
};
{
  const audio = fakeAudio();
  let cp = new CrowdPlay({ audio });
  let o = run(cp, st(), 1.2);
  ok(o.rise > 0.8 && o.endX === 30 && o.hush === 0 && audio.level > 1.3, `home man through: the stands are up (${o.rise.toFixed(2)}), the goal end first, louder (${audio.level.toFixed(2)})`);
  o = run(cp, st(), 3, { hold: true });
  ok(o.rise < 0.05, 'a film: they sit down');
  run(cp, st(), 1);
  const frozen = { ...cp.out };
  o = run(cp, st({ ball: { ownerId: null, pos: { x: 0, y: 0, z: 0 } } }), 1, { paused: true });
  ok(o.rise === frozen.rise, 'the pause: everything stays as it is');
  cp.reset();
  ok(cp.out.rise === 0 && audio.level === 1, 'reset: as usual');
  o = run(cp, { ...st(), mayhem: {} }, 1.5);
  ok(o.rise === 0, 'ROZWAŁKA: nothing');

  const rival = st({ ball: { ownerId: 'b1', pos: { x: -16, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } }, players: [P('b1', 'blue', -16, 0, { vel: { x: -7, y: 0, z: 0 } }), P('r0', 'red', -29, 0, { isGK: true })] });
  o = run(cp, rival, 1.2);
  ok(o.rise === 0 && o.hush > 0.35 && audio.level < 0.75, `a visitor through: they hold their breath (level ${audio.level.toFixed(2)})`);
  cp.reset();
  o = run(cp, rival, 1.2, { neutral: true });
  ok(o.rise > 0.8 && o.endX === -30, 'a person on each side: they get up for him too');

  cp.reset();
  const pen = (team) => st({ phase: 'set_piece', setPiece: { type: 'penalty', team } });
  audio.bursts = 0;
  o = run(cp, pen('red'), 2);
  ok(o.hush > 0.95 && audio.level < 0.25 && audio.bursts === 0, `our penalty: silence (level ${audio.level.toFixed(2)})`);
  o = run(cp, st({ ball: { ownerId: null, pos: { x: 26, y: 0, z: 0 }, lastTouchTeam: 'red' } }), 0.4);
  ok(o.hush < 0.1, 'struck: the silence is over');
  cp.reset();
  o = run(cp, pen('blue'), 4);
  ok(o.whistle > 0.9 && o.hush === 0 && audio.bursts >= 2, `their penalty: whistles (${audio.bursts} bursts in 4 s)`);

  const slow = st({ score: { red: 0, blue: 1 }, ball: { ownerId: 'b1', pos: { x: 14, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } } });
  cp.reset();
  audio.bursts = 0;
  o = run(cp, slow, C.WASTE_LEAD - 0.5);
  ok(o.whistle === 0 && audio.bursts === 0, 'they lead and pass it about: patience first');
  const w1 = run(cp, slow, 2).whistle;
  const w2 = run(cp, slow, 6).whistle;
  ok(w1 > 0.15 && w2 > w1 + 0.3 && audio.bursts >= 3, `then whistles, louder the longer it lasts (${w1.toFixed(2)} -> ${w2.toFixed(2)}, ${audio.bursts} bursts)`);
  o = run(cp, st({ ball: { ownerId: 'r1', pos: { x: -10, y: 0, z: 0 } } }), 2.5);
  ok(o.whistle < 0.05, 'the ball won back: over');
  cp.reset();
  o = run(cp, { ...slow, score: { red: 1, blue: 0 } }, 10);
  ok(o.whistle === 0, 'they trail: nobody minds for 10 s');
  cp.reset();
  const press = st();
  press.players.push(P('b2', 'blue', 22, 1));
  o = run(cp, press, C.PRESS_SEC + 0.5);
  ok(o.swell === 1 && audio.level > 1.3, `home pressure: the singing grows (level ${audio.level.toFixed(2)})`);
  cp = new CrowdPlay({ audio, enabled: false });
  ok(run(cp, st(), 1).rise === 0, 'switched off: nothing');
}

// 4. whole matches: it happens, and not all the time
{
  const sum = { rises: 0, tense: 0, whistles: 0, swells: 0, bad: 0, sec: 0, goals: 0 };
  for (const seed of [11, 22, 33, 44, 55, 66]) {
    const r = match({ seed, withIt: true });
    for (const k in sum) sum[k] += r[k];
  }
  const per = (k) => sum[k] / (sum.sec / 130);
  console.log(`     a match: up ${per('rises').toFixed(1)}, tense ${per('tense').toFixed(1)}, whistles ${per('whistles').toFixed(1)}, pressure ${per('swells').toFixed(1)}, goals ${per('goals').toFixed(1)}`);
  ok(sum.bad === 0, 'every value in its range the whole time');
  ok(per('rises') >= 1 && per('rises') <= 14, 'the stands get up a few times a match');
  ok(per('whistles') <= 8, 'whistles are not a habit');
}
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
