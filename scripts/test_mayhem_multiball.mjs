// ROZWAŁKA · DWIE PIŁKI (game/mayhem.js, the 'multiball' crate): through the real MatchEngine.
//   crate      a multiball crate taken: a second ball drops from the roof (high up, over the pitch), the clock
//              runs from MULTIBALL_SEC and the snapshot carries it; taken again: the clock is wound back up
//   glass      the second ball bounces off the side glass (its own 'mayhem_glass', extra: true)
//   wall       it knocks bricks out of the wall it hits (that side's wall, extra: true), never as a super shot
//   strike     a man who reaches it strikes it first time at the rivals' goal and is its last toucher
//   keeper     mayhemKeeperCtx: the keeper minds the nearer threat of the two balls
//   1-2        the match ball's super shot blows the wall open, the second ball goes through: a goal for the
//              side, scored by the last man on the second ball; the effect ends, the wall is rebuilt at the kickoff
//   time       no goal: the second ball is gone when its clock runs out ('time')
//   giant      a rival the giant (GRZYBEK) throws off into the side glass: 'mayhem_giant_glass' (the glass cracks)
//   sure       real matches (2 × 120 s, crates as they come): a DWIE PIŁKI crate falls in every one, and the
//              sure one (none by MULTIBALL_SURE_*) only if none came on its own
//   matches    whole matches with every crate a multiball: no NaN, both balls stay in the cage, goals with
//              the second ball happen and end the effect
//
//   node scripts/test_mayhem_multiball.mjs [matches=4] [halfSec=60]
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { PITCH } from '../src/game/constants.js';
import { setWeatherRules } from '../src/game/weatherRules.js';
import { MAYHEM as M, WALL_BRICKS, mayhemKeeperCtx } from '../src/game/mayhem.js';
import { oppGoalX, ownGoalX, attackDir } from '../src/game/sides.js';

setWeatherRules('rain');
const MATCHES = Number(process.argv[2]) || 4;
const HALF_SEC = Number(process.argv[3]) || 60;
const dt = 1 / 60;

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};

/** A ROZWAŁKA match in open play, the computer on both sides; nothing random happens unless asked. */
function freshEngine(events = []) {
  const engine = new MatchEngine({ inputs: { red: new RemoteInput() }, humanTeams: ['red'], onEvent: (e) => events.push(e) });
  engine.startMatch({ halfDurationSec: 300, difficulty: 'normal', goldenGoal: true, mayhem: true });
  engine.humanTeams = [];
  engine.controlledIds.red = null;
  for (let i = 0; i < 600 && engine.phase !== 'playing'; i++) engine.update(dt);
  const m = engine.mayhem;
  m.crateT = 1e9;
  m.dragonT = 1e9;
  m.boltT = 1e9;
  m.quakeT = 1e9;
  m.tornadoT = 1e9;
  m.mushroomT = null;
  return engine;
}

/** Everybody far away and on the floor, so the scene plays out with the balls alone. */
function clearPitch(engine) {
  engine.ball.ownerId = null;
  for (const p of engine.players) {
    p.hasBall = false;
    p.pos.x = (p.team === 'red' ? -1 : 1) * 3;
    p.pos.z = -PITCH.HALF_WIDTH + 1.2;
    p.vel.x = p.vel.z = 0;
    p.stunTimer = 99;
  }
  engine.ball.pos.x = 0;
  engine.ball.pos.y = 0.3;
  engine.ball.pos.z = PITCH.HALF_WIDTH - 2;
  engine.ball.vel.x = engine.ball.vel.y = engine.ball.vel.z = 0;
}

/** A multiball crate right under a red man: taken on the next tick. */
function takeMultiball(engine, team = 'red') {
  const p = engine.players.find((q) => q.team === team && !q.isGK);
  p.stunTimer = 0;
  engine.mayhem.crates.push({ id: 9000 + Math.floor(Math.random() * 999), kind: 'multiball', x: p.pos.x, z: p.pos.z, age: M.CRATE_FALL_SEC + 0.1 });
  engine.update(dt);
  return p;
}

// --- the crate ------------------------------------------------------------------------------------------
{
  const ev = [];
  const e = freshEngine(ev);
  ok(M.CRATE_KINDS.some(([k]) => k === 'multiball'), 'multiball is one of the crate kinds');
  const sum = M.CRATE_KINDS.reduce((a, k) => a + k[1], 0);
  const w = M.CRATE_KINDS.find(([k]) => k === 'multiball')[1] / sum;
  ok(w > 0 && w <= 0.15, `multiball is rarer than the rest (${(w * 100).toFixed(0)}% of crates)`);
  const p = takeMultiball(e);
  const xb = e.mayhem.extraBall;
  ok(Boolean(xb), 'the crate starts the second ball');
  ok(ev.some((x) => x.type === 'mayhem_pickup' && x.kind === 'multiball' && x.team === p.team), "pickup event says 'multiball' and who took it");
  ok(ev.some((x) => x.type === 'mayhem_multiball' && x.team === 'red'), 'mayhem_multiball event');
  ok(xb && xb.ball.pos.y > 15 && Math.abs(xb.ball.pos.x) < PITCH.HALF_LENGTH && Math.abs(xb.ball.pos.z) < PITCH.HALF_WIDTH, `dropped from the roof over the pitch (y ${xb?.ball.pos.y.toFixed(1)})`);
  const snap = e.getState().mayhem.extraBall;
  ok(snap && Math.abs(snap.left - M.MULTIBALL_SEC) < 0.1 && snap.total === M.MULTIBALL_SEC, `snapshot carries the clock (${snap?.left.toFixed(2)} of ${snap?.total})`);
  xb.left = 3;
  takeMultiball(e);
  ok(e.mayhem.extraBall === xb && e.mayhem.extraBall.left > M.MULTIBALL_SEC - 0.1, 'a second multiball crate winds the clock back up (no third ball)');
  // falls on its own
  clearPitch(e);
  for (let i = 0; i < 120; i++) e.update(dt);
  ok(e.mayhem.extraBall && e.mayhem.extraBall.ball.pos.y < 3, `it falls to the pitch (y ${e.mayhem.extraBall?.ball.pos.y.toFixed(2)} after 2 s)`);
}

// --- glass ----------------------------------------------------------------------------------------------
{
  const ev = [];
  const e = freshEngine(ev);
  takeMultiball(e);
  clearPitch(e);
  const b = e.mayhem.extraBall.ball;
  b.pos.x = 5;
  b.pos.y = 1;
  b.pos.z = -PITCH.HALF_WIDTH + 2;
  b.vel.x = 0;
  b.vel.y = 0;
  b.vel.z = -20;
  ev.length = 0;
  for (let i = 0; i < 20; i++) e.update(dt);
  ok(b.vel.z > 5 && Math.abs(b.pos.z) <= PITCH.HALF_WIDTH, `bounces off the side glass (vz ${b.vel.z.toFixed(1)})`);
  ok(ev.some((x) => x.type === 'mayhem_glass' && x.extra), "its 'mayhem_glass' event, extra: true");
}

// --- the wall ------------------------------------------------------------------------------------------
for (const target of ['blue', 'red']) {
  const ev = [];
  const e = freshEngine(ev);
  takeMultiball(e);
  clearPitch(e);
  const gx = ownGoalX(target);
  const s = Math.sign(gx);
  const b = e.mayhem.extraBall.ball;
  b.pos.x = gx - s * 4;
  b.pos.y = 1;
  b.pos.z = 0.5;
  b.vel.x = s * 30;
  b.vel.y = 1.2;
  b.vel.z = 0;
  e.mayhem.superBall = null;
  const before = e.mayhem.walls[target].reduce((a, v) => a + v, 0);
  ev.length = 0;
  for (let i = 0; i < 20; i++) e.update(dt);
  const hit = ev.find((x) => x.type === 'mayhem_wall');
  const after = e.mayhem.walls[target].reduce((a, v) => a + v, 0);
  ok(hit && hit.team === target && hit.extra && !hit.super && hit.bricks.length > 0, `knocks bricks out of ${target}'s wall (${hit?.bricks.length || 0}, extra: ${hit?.extra})`);
  ok(after === before - (hit?.bricks.length || 0), `${target}'s wall: ${before} -> ${after}`);
  ok(b.vel.x * s < 0, 'comes back off the wall');
}

// --- a strike ---------------------------------------------------------------------------------------------
{
  const ev = [];
  const e = freshEngine(ev);
  takeMultiball(e);
  clearPitch(e);
  const p = e.players.find((q) => q.team === 'red' && !q.isGK);
  const gx = oppGoalX('red');
  p.pos.x = gx - attackDir('red') * 16;
  p.pos.z = 2;
  p.stunTimer = 0;
  const b = e.mayhem.extraBall.ball;
  b.pos.x = p.pos.x + attackDir('red') * 0.6;
  b.pos.y = 0.3;
  b.pos.z = 2;
  b.vel.x = b.vel.y = b.vel.z = 0;
  e.mayhem.extraBall.touchCd = 0;
  ev.length = 0;
  e.update(dt);
  const kick = ev.find((x) => x.type === 'mayhem_xball_kick');
  ok(kick && kick.kind === 'shot' && kick.playerId === p.id, `a red man at the ball strikes it first time (${kick?.kind})`);
  ok(b.vel.x * attackDir('red') > 15, `at the rivals' goal (vx ${b.vel.x.toFixed(1)})`);
  ok(b.lastTouchTeam === 'red' && b.lastTouchPlayerId === p.id, 'and is its last toucher');
  // the keeper at his own goal parries it
  const gk = e.players.find((q) => q.team === 'blue' && q.isGK);
  gk.stunTimer = 0;
  gk.pos.x = ownGoalX('blue') - Math.sign(ownGoalX('blue')) * 2;
  gk.pos.z = 0;
  b.pos.x = gk.pos.x - Math.sign(ownGoalX('blue')) * 0.8;
  b.pos.y = 1.2;
  b.pos.z = 0.3;
  b.vel.x = Math.sign(ownGoalX('blue')) * 20;
  b.vel.y = 0;
  b.vel.z = 0;
  e.mayhem.extraBall.touchCd = 0;
  e.mayhem.extraBall.lastT = 9;
  ev.length = 0;
  e.update(dt);
  const save = ev.find((x) => x.type === 'mayhem_xball_kick' && x.playerId === gk.id);
  ok(save && save.kind === 'save', `the keeper parries it (${save?.kind})`);
  ok(b.vel.x * Math.sign(ownGoalX('blue')) < 0, 'away from his goal');
}

// --- the keepers mind the nearer threat ------------------------------------------------------------------
{
  const e = freshEngine();
  takeMultiball(e);
  clearPitch(e);
  const gk = e.players.find((q) => q.team === 'red' && q.isGK);
  const gx = ownGoalX('red');
  const s = Math.sign(gx);
  const b = e.mayhem.extraBall.ball;
  const ctx = { ball: e.ball, owner: null, players: e.players };
  // the second ball flies at his goal from close in, the match ball is far up the pitch
  b.pos.x = gx - s * 7;
  b.pos.y = 1;
  b.pos.z = 1;
  b.vel.x = s * 25;
  e.ball.pos.x = -gx * 0.6;
  e.ball.pos.z = 0;
  ok(mayhemKeeperCtx(e, gk, ctx).ball === b, 'second ball at his goal, match ball far away: he minds the second ball');
  // the other way round
  b.pos.x = -gx * 0.7;
  b.vel.x = -s * 10;
  e.ball.pos.x = gx - s * 8;
  e.ball.vel.x = s * 22;
  ok(mayhemKeeperCtx(e, gk, ctx).ball === e.ball, 'match ball at his goal: he minds the match ball');
  e.mayhem.extraBall = null;
  ok(mayhemKeeperCtx(e, gk, ctx) === ctx, 'no second ball: his context untouched');
}

// --- break the wall with one, finish with the other -------------------------------------------------------
{
  const ev = [];
  const e = freshEngine(ev);
  takeMultiball(e);
  clearPitch(e);
  const m = e.mayhem;
  const target = 'blue';
  const gx = ownGoalX(target);
  const s = Math.sign(gx);
  // the match ball: red's super shot into the wall
  const ball = e.ball;
  ball.pos.x = gx - s * 6;
  ball.pos.y = 1.1;
  ball.pos.z = 0;
  ball.vel.x = s * M.SUPER_SPEED;
  ball.vel.y = 0.4;
  ball.vel.z = 0;
  ball.lastTouchTeam = 'red';
  ball.superShot = true;
  m.superBall = { team: 'red', left: M.SUPER_SEC, hit: new Set(), shooterId: null, bounces: 0 };
  // the second ball waits a few metres out, red's striker right behind it
  const xb = m.extraBall;
  const b = xb.ball;
  b.pos.x = gx - s * 14;
  b.pos.y = 0.3;
  b.pos.z = 0;
  b.vel.x = b.vel.y = b.vel.z = 0;
  ev.length = 0;
  for (let i = 0; i < 20 && !ev.some((x) => x.type === 'mayhem_wall' && x.super); i++) e.update(dt);
  const blast = ev.find((x) => x.type === 'mayhem_wall' && x.super);
  ok(blast && blast.team === target && blast.bricks.length >= M.SUPER_BLAST_MIN, `the super shot blows the wall open (${blast?.bricks.length} bricks)`);
  const scorer = e.players.find((q) => q.team === 'red' && !q.isGK);
  scorer.stunTimer = 0;
  scorer.pos.x = b.pos.x - s * 0.6;
  scorer.pos.z = 0;
  xb.touchCd = 0;
  const goalsBefore = e.score.red;
  let scored = false;
  for (let i = 0; i < 120 && !scored; i++) {
    e.update(dt);
    scored = e.phase === 'goal';
  }
  ok(scored && e.score.red === goalsBefore + 1, `the second ball goes through the hole: goal for red (${e.score.red}:${e.score.blue})`);
  ok(e.lastGoal?.player === scorer.data && !e.lastGoal?.isOwnGoal, `scored by the man who struck the second ball (${e.lastGoal?.player?.name || e.lastGoal?.player?.surname || '?'})`);
  ok(m.extraBall === null && ev.some((x) => x.type === 'mayhem_multiball_end' && x.why === 'scored'), 'the goal ends the effect');
  ok(Math.abs(e.ball.pos.x) > PITCH.HALF_LENGTH, 'the match ball is the one in the net now');
  ok(m.rebuild === target, "the beaten wall is due to be built again");
  for (let i = 0; i < 60 * 12 && e.phase !== 'playing'; i++) e.update(dt);
  ok(m.walls[target].every((v) => v === 1), 'and it stands again for the kickoff');
}

// --- a goal with the match ball ends it too, the clock runs out ------------------------------------------
{
  const ev = [];
  const e = freshEngine(ev);
  takeMultiball(e);
  clearPitch(e);
  e.mayhem.extraBall.left = 0.05;
  for (let i = 0; i < 10; i++) e.update(dt);
  ok(e.mayhem.extraBall === null && ev.some((x) => x.type === 'mayhem_multiball_end' && x.why === 'time'), 'time up: the second ball is gone');
  takeMultiball(e);
  e._handleGoalScored('blue');
  ok(e.mayhem.extraBall === null, 'a goal with the match ball ends the effect');
}

// --- OLBRZYM throws a rival into the glass ------------------------------------------------------------------
{
  const ev = [];
  const e = freshEngine(ev);
  clearPitch(e);
  const g = e.players.find((q) => q.team === 'red' && !q.isGK);
  const foe = e.players.find((q) => q.team === 'blue' && !q.isGK);
  g.stunTimer = 0;
  g.pos.x = 4;
  g.pos.z = PITCH.HALF_WIDTH - 3.2;
  e.mayhem.crates.push({ id: 9999, kind: 'mushroom', x: g.pos.x, z: g.pos.z, age: M.CRATE_FALL_SEC + 0.1, life: Infinity });
  e.update(dt);
  ok(g.mayhemGiant, 'the mushroom makes him a giant');
  foe.stunTimer = 0;
  foe.pos.x = g.pos.x + 0.2;
  foe.pos.z = g.pos.z + 0.8; // between him and the glass
  ev.length = 0;
  for (let i = 0; i < 90 && !ev.some((x) => x.type === 'mayhem_giant_glass'); i++) e.update(dt);
  const hit = ev.find((x) => x.type === 'mayhem_giant_glass');
  ok(hit && hit.playerId === foe.id && hit.by === g.id, `the rival he throws off slams into the glass (speed ${hit?.speed.toFixed(1)})`);
  ok(hit && Math.abs(hit.pos.z) === PITCH.HALF_WIDTH && hit.n.z === -1, 'on the side glass, facing in');
  ok(Math.abs(foe.pos.z) <= PITCH.HALF_WIDTH, 'and stays inside the cage');
}

// --- whole matches, every crate a multiball ---------------------------------------------------------------
{
  let xGoals = 0;
  let starts = 0;
  let strikes = 0;
  let worst = 0;
  let nan = false;
  let goals = 0;
  for (let i = 0; i < MATCHES; i++) {
    const engine = new MatchEngine({
      inputs: { red: new RemoteInput() },
      humanTeams: ['red'],
      onEvent: (x) => {
        if (x.type === 'mayhem_crate') {
          const c = engine.mayhem.crates.find((q) => q.id === x.id);
          if (c) c.kind = 'multiball';
        }
        if (x.type === 'mayhem_multiball' && !x.again) starts++;
        if (x.type === 'mayhem_xball_kick') strikes++;
        if (x.type === 'mayhem_multiball_end' && x.why === 'scored') xGoals++;
      },
    });
    engine.startMatch({ halfDurationSec: HALF_SEC, difficulty: 'normal', goldenGoal: true, mayhem: true });
    engine.slipsEnabled = true;
    engine.humanTeams = [];
    engine.controlledIds.red = null;
    let tick = 0;
    while (engine.phase !== 'fulltime' && tick < 60 * HALF_SEC * 14) {
      const before = engine.score.red + engine.score.blue;
      engine.update(dt);
      tick++;
      const xb = engine.mayhem?.extraBall;
      if (xb) {
        const b = xb.ball.pos;
        if (![b.x, b.y, b.z, xb.ball.vel.x, xb.ball.vel.y, xb.ball.vel.z].every(Number.isFinite)) nan = true;
        const inGoal = Math.abs(b.z) < PITCH.GOAL_HALF_WIDTH && b.y < PITCH.GOAL_HEIGHT;
        worst = Math.max(worst, Math.abs(b.z) - PITCH.HALF_WIDTH, inGoal ? 0 : Math.abs(b.x) - PITCH.HALF_LENGTH);
      }
      goals += engine.score.red + engine.score.blue - before;
    }
  }
  console.log(`     ${MATCHES} matches: second balls ${starts}, strikes of it ${strikes}, goals ${goals} (with the second ball ${xGoals})`);
  ok(starts >= MATCHES, 'second balls dropped in the matches');
  ok(strikes > starts, 'men strike the second ball');
  ok(!nan, 'no NaN on the second ball');
  ok(worst < 0.05, `the second ball stays in the cage (worst ${worst.toFixed(3)})`);
  ok(xGoals > 0, 'goals are scored with the second ball');
}

// --- real matches: one DWIE PIŁKI crate for sure ---------------------------------------------------------
{
  const N = 6;
  let withOne = 0;
  let sureOnes = 0;
  let early = 0;
  let late = 0;
  let picked = 0;
  for (let i = 0; i < N; i++) {
    let first = null;
    let t = 0;
    const engine = new MatchEngine({
      inputs: { red: new RemoteInput() },
      humanTeams: ['red'],
      onEvent: (x) => {
        if (x.type === 'mayhem_crate' && x.kind === 'multiball' && first == null) {
          first = t;
          const c = engine.mayhem.crates.find((q) => q.id === x.id);
          if (c?.life === M.MULTIBALL_SURE_LIFE) sureOnes++;
        }
        if (x.type === 'mayhem_multiball' && !x.again) picked++;
      },
    });
    engine.startMatch({ halfDurationSec: 120, difficulty: 'normal', goldenGoal: true, mayhem: true });
    engine.slipsEnabled = true;
    engine.humanTeams = [];
    engine.controlledIds.red = null;
    let tick = 0;
    while (engine.phase !== 'fulltime' && tick < 60 * 120 * 14) {
      engine.update(dt);
      if (engine.phase === 'playing') t += dt;
      tick++;
    }
    if (first != null) withOne++;
    if (first != null && first < M.MULTIBALL_SURE_MIN) early++;
    if (first != null && first > M.MULTIBALL_SURE_MAX + 30) late++;
  }
  console.log(`     ${N} matches: with a DWIE PIŁKI crate ${withOne}, the sure one ${sureOnes}, taken ${picked}`);
  ok(withOne === N, 'a DWIE PIŁKI crate falls in every match');
  ok(sureOnes <= N - early, 'the sure one only when none came early on its own');
  ok(late === 0, 'and never later than the sure time');
  ok(picked >= N - 1, 'and the second ball is in play (the crate is taken)');
}

console.log(fails ? `\n${fails} FAILED` : '\nall OK');
process.exit(fails ? 1 : 0);
