// PRZYWILEJ KORZYŚCI (game/fouls.js advantage, game/referee.js 'advantage' gesture, server/room.js snapshot):
// a foul outside the box with the fouled side keeping the ball (or a team-mate first to it on a promising move)
// is played on: no set piece, the 'advantage' event, the window in state.advantage. Kept: the window runs out,
// "play on", the card (if any) waits for the next stoppage. Lost: the whistle after all, the free kick from the
// original spot, the card at once. Never in the box (penalty), never a straight red, never with the drills'
// switch off (TRENING / POWROTY). Counted once in the stats; the referee shows both arms forward; online the
// server's compact snapshot carries state.advantage.
//   node scripts/test_advantage.mjs
import { MatchEngine } from '../src/game/matchEngine.js';
import { awardFoul, ADVANTAGE_TUNING, flushPendingCards, advantageSnapshot } from '../src/game/fouls.js';
import { Referee } from '../src/game/referee.js';
import { MatchStats } from '../src/game/matchStats.js';
import { advantagePose } from '../src/scene/refereeVisual.js';
import { attackDir } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';
import { readFileSync } from 'node:fs';

let s = 11;
const seeded = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
Math.random = seeded;

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const DT = 1 / 60;
const ADV = ADVANTAGE_TUNING;
/** fn with Math.random fixed at v (the referee's / the card's dice). */
const withRandom = (v, fn) => {
  Math.random = () => v;
  try {
    return fn();
  } finally {
    Math.random = seeded;
  }
};

function freshMatch() {
  const events = [];
  const referee = new Referee({ getCameraSide: () => 1 });
  const engine = new MatchEngine({
    onEvent: (e) => {
      events.push(e);
      referee.handleEvent(e);
    },
  });
  engine.startMatch({ halfDurationSec: 900, difficulty: 'normal' });
  for (let i = 0; i < 400 && engine.phase !== 'playing'; i++) engine.update(DT);
  return { engine, events, referee };
}

const place = (p, x, z, vx = 0, vz = 0) => {
  p.pos.x = x;
  p.pos.z = z;
  p.vel.x = vx;
  p.vel.z = vz;
  p.speed = Math.hypot(vx, vz);
  p.stunTimer = 0;
  p.tackleTimer = 0;
};

/**
 * Red's striker on the ball at x (along red's attack, metres from the halfway line), running on; blue_2 just
 * behind him; every other blue man far back (or near him: crowd = true). Returns { victim, fouler, fwd }.
 */
function stage(engine, { x = 6, z = 0, speed = 6, crowd = false } = {}) {
  const fwd = attackDir('red');
  const victim = engine.players.find((p) => p.id === 'red_5');
  const fouler = engine.players.find((p) => p.id === 'blue_2');
  for (const p of engine.players) {
    if (p === victim || p === fouler || p.isGK) continue;
    if (p.team === 'blue') place(p, fwd * -18, (p.pos.z > 0 ? 1 : -1) * 10);
    else place(p, fwd * -6, p.pos.z);
  }
  place(victim, fwd * x, z, fwd * speed, 0);
  victim.yaw = fwd > 0 ? Math.PI / 2 : -Math.PI / 2;
  place(fouler, fwd * (x - 0.9), z + 0.4);
  if (crowd) {
    const other = engine.players.find((p) => p.id === 'blue_3');
    place(other, fwd * (x + 1.2), z - 0.5);
  }
  engine._giveBallTo(victim);
  engine.ball.pos.x = victim.pos.x + fwd * 0.7;
  engine.ball.pos.z = victim.pos.z;
  return { victim, fouler, fwd };
}

const INFO = { kind: 'tackle', slide: false, fromBehind: true, speed: 4, lateBy: 0.05, human: false };

// ---- 1. played on, kept: window, play on, the card at the next stoppage
{
  const { engine, events, referee } = freshMatch();
  const { victim, fouler } = stage(engine);
  fouler.fouls = 2; // the third: a yellow for persistent fouling
  const res = withRandom(0.05, () => awardFoul(engine, fouler, victim, { ...INFO }, { allowAdvantage: true }));
  ok(res === 'advantage', `a foul on a man running on with it: advantage (${res})`);
  ok(engine.phase === 'playing' && !engine.setPiece, 'no set piece: play goes on');
  ok(engine.ball.ownerId === victim.id, 'he keeps the ball');
  const ev = events.find((e) => e.type === 'advantage');
  ok(ev && ev.victimId === victim.id && ev.playerId === fouler.id && ev.mode === 'keep' && ev.booking === 'yellow', "the 'advantage' event (keep, yellow owed)");
  ok(!events.some((e) => e.type === 'foul' || e.type === 'card'), "no 'foul' whistle and no card yet");
  const snap = engine.getState().advantage;
  ok(snap && snap.team === 'red' && Math.abs(snap.dur - ADV.WINDOW_SEC) < 1e-9 && snap.left > ADV.WINDOW_SEC - 0.05, `state.advantage: red, ${snap?.left}/${snap?.dur} s`);
  // the referee: both arms forward toward red's attack
  referee.update(engine.getState(), DT);
  const rs = engine.getState();
  referee.update(rs, DT);
  ok(referee.snap?.g === 'advantage' || referee._snap?.g === 'advantage' || referee.adv != null, 'the referee signals advantage');
  // hold it, keep running: the window runs out with the ball still ours
  let played = null;
  let maxLeft = snap.left;
  for (let i = 0; i < 60 * (ADV.WINDOW_SEC + 1.5); i++) {
    victim.vel.x = attackDir('red') * 3;
    if (engine.ball.ownerId !== victim.id && !engine.ball.ownerId) engine._giveBallTo(victim);
    engine.update(DT);
    const a = engine.getState().advantage;
    if (a?.left != null) maxLeft = Math.min(maxLeft, a.left);
    played = events.find((e) => e.type === 'advantage_end') || played;
    if (played) break;
  }
  ok(played && played.outcome === 'played', `the window ran out: play on (${played?.outcome}, ${played?.reason})`);
  ok(engine.getState().advantage?.ended === 'played', 'state.advantage: { ended: played } for the "GRAMY DALEJ!" flash');
  ok(engine.pendingCards.length === 1 && engine.pendingCards[0].foulerId === fouler.id, 'the yellow is owed');
  ok(!events.some((e) => e.type === 'card'), 'not shown during play');
  // the next stoppage: a throw-in
  engine._setupSetPiece({ type: 'throw_in', team: 'blue', pos: { x: 0, z: PITCH.HALF_WIDTH } });
  const card = events.find((e) => e.type === 'card');
  ok(card && card.playerId === fouler.id && card.card === 'yellow', 'the next stoppage: the yellow shown');
  ok(fouler.yellowCards === 1 && engine.pendingCards.length === 0, 'booked once, nothing owed');
  for (let i = 0; i < 90; i++) engine.update(DT);
  ok(advantageSnapshot(engine) === null, 'the flash is gone again');
}

// ---- 2. played on, lost: the whistle after all, the free kick from the original spot, the card now
{
  const { engine, events } = freshMatch();
  const { victim, fouler } = stage(engine, { x: 4, z: 3 });
  fouler.fouls = 2;
  const foulPos = { x: victim.pos.x, z: victim.pos.z };
  const res = withRandom(0.05, () => awardFoul(engine, fouler, victim, { ...INFO }, { allowAdvantage: true }));
  ok(res === 'advantage', 'advantage given');
  for (let i = 0; i < 20; i++) engine.update(DT);
  // a blue man takes it off him
  const thief = engine.players.find((p) => p.id === 'blue_4');
  place(thief, engine.ball.pos.x, engine.ball.pos.z + 0.5);
  victim.hasBall = false;
  engine._giveBallTo(thief);
  engine.update(DT);
  const back = events.find((e) => e.type === 'advantage_end');
  ok(back && back.outcome === 'back' && back.reason === 'lost', `the ball lost: brought back (${back?.outcome}/${back?.reason})`);
  const foul = events.find((e) => e.type === 'foul');
  ok(foul && foul.advantageBack === true && foul.restart === 'free_kick' && foul.victimId === victim.id, "the 'foul' whistle now, flagged advantageBack");
  ok(engine.phase === 'set_piece' && /^free_kick/.test(engine.setPiece?.type || '') && engine.setPiece.team === 'red', `a red free kick (${engine.phase} ${engine.setPiece?.type} ${engine.setPiece?.team})`);
  const sp = engine.setPiece?.pos;
  ok(sp && Math.hypot(sp.x - foulPos.x, sp.z - foulPos.z) < 0.01, 'from where the foul was');
  ok(events.some((e) => e.type === 'card' && e.playerId === fouler.id), 'the yellow shown at once');
  ok(engine.getState().advantage === null, 'no "play on" flash for a called-back one');
  // the stats count the foul once (the 'advantage' event; the called-back whistle is not a second one)
  const stats = new MatchStats();
  stats.reset();
  for (const e of events) stats.handleEvent(e);
  ok(stats.team.blue.fouls === 1, `the foul counted once in the team stats (${stats.team.blue.fouls})`);
}

// ---- 3. never: in the box (penalty), a straight red, a crowded man without a free mate, the switch off
{
  const { engine, events } = freshMatch();
  const { victim, fouler } = stage(engine, { x: PITCH.HALF_LENGTH - 5, z: 0 });
  const res = withRandom(0.05, () => awardFoul(engine, fouler, victim, { ...INFO }, { allowAdvantage: true }));
  ok(res === 'whistle' && events.some((e) => e.type === 'foul' && e.restart === 'penalty'), 'in the box: penalty, no advantage');
}
{
  const { engine } = freshMatch();
  const { victim, fouler } = stage(engine);
  // a very late slide from behind: straight red (random 0 passes every roll)
  const res = withRandom(0, () => awardFoul(engine, fouler, victim, { kind: 'slide', slide: true, fromBehind: true, speed: 12, lateBy: 1, human: false }, { allowAdvantage: true }));
  ok(res === 'whistle' && fouler.sentOff, 'a straight red: the whistle at once');
}
{
  const { engine } = freshMatch();
  const { victim, fouler } = stage(engine, { crowd: true, speed: 1 });
  for (const p of engine.players) if (p.team === 'red' && !p.isGK && p !== victim) place(p, attackDir('red') * -20, p.pos.z);
  const res = withRandom(0.05, () => awardFoul(engine, fouler, victim, { ...INFO }, { allowAdvantage: true }));
  ok(res === 'whistle', 'standing, crowded, nobody to run on to it: the whistle');
}
{
  const { engine } = freshMatch();
  const { victim, fouler } = stage(engine);
  engine.advantageEnabled = false;
  const res = withRandom(0.05, () => awardFoul(engine, fouler, victim, { ...INFO }, { allowAdvantage: true }));
  ok(res === 'whistle', 'advantageEnabled = false (TRENING / POWROTY): the whistle');
}
{
  const { engine } = freshMatch();
  const { victim, fouler } = stage(engine);
  const res = withRandom(0.05, () => awardFoul(engine, fouler, victim, { ...INFO }));
  ok(res === 'whistle', 'no allowAdvantage (the other callers): the whistle as before');
}
{
  // the referee's dice: 10 % of the time he blows anyway
  const { engine } = freshMatch();
  const { victim, fouler } = stage(engine);
  const res = withRandom(0.95, () => awardFoul(engine, fouler, victim, { ...INFO }, { allowAdvantage: true }));
  ok(res === 'whistle', `REFEREE_P ${ADV.REFEREE_P}: above it, the whistle`);
}

// ---- 4. a goal while it runs: played on, the card shown at the goal's stoppage
{
  const { engine, events } = freshMatch();
  const { victim, fouler } = stage(engine);
  fouler.fouls = 2;
  withRandom(0.05, () => awardFoul(engine, fouler, victim, { ...INFO }, { allowAdvantage: true }));
  flushPendingCards(engine); // (what _handleGoalScored / _setupSetPiece / _endHalf call)
  const end = events.find((e) => e.type === 'advantage_end');
  ok(end?.outcome === 'played' && events.some((e) => e.type === 'card' && e.playerId === fouler.id), 'a stoppage mid-window: played on, the card shown');
}

// ---- 5. the referee's pose: both arms forward, spread, toward the attack
{
  const pose = {};
  const w = advantagePose(0.8, 1.9, 0, 0.18, pose);
  ok(w > 0.8 && pose.armL < -1 && pose.armR < -1, `both arms forward (w ${w.toFixed(2)}, armL ${pose.armL?.toFixed(2)}, armR ${pose.armR?.toFixed(2)})`);
  ok(pose.sprL > 0 && pose.sprR < 0, 'spread apart');
  const end = {};
  ok(advantagePose(1.9, 1.9, 0, 0.18, end) < 0.05, 'down again at the end');
}

// ---- 6. online: the server's snapshot carries it (the same events go out in the state message)
{
  const { MatchRoom } = await import('../server/room.js');
  const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
  const players = Array.isArray(roster) ? roster : roster.players;
  const sock = () => ({ readyState: 1, bufferedAmount: 0, sent: [], send(m) { this.sent.push(m); } });
  const room = new MatchRoom({ code: 'AD1', roster: players });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'A' });
  room.addPlayer({ ws: b, name: 'B' });
  room._beginMatch?.();
  room._stopLoop?.();
  if (room.engine) {
    const e = room.engine;
    const tick = (n) => {
      for (let i = 0; i < n; i++) {
        room._lastStepMs = Date.now();
        room._accum = DT * 1.01;
        room._lastSnapshotMs = 0;
        room._tickLoop();
      }
    };
    for (let i = 0; i < 400 && e.phase !== 'playing'; i++) tick(1);
    const { victim, fouler } = stage(e);
    withRandom(0.05, () => awardFoul(e, fouler, victim, { ...INFO }, { allowAdvantage: true }));
    tick(1);
    const msgs = b.sent.map((m) => (typeof m === 'string' ? JSON.parse(m) : null)).filter((m) => m?.type === 'state');
    const last = msgs[msgs.length - 1];
    ok(last?.s?.advantage && last.s.advantage.team === 'red' && last.s.advantage.left > 0, `online snapshot: state.advantage (${JSON.stringify(last?.s?.advantage)})`);
    const evs = msgs.flatMap((m) => m.e || []);
    ok(evs.some((x) => x.type === 'advantage' && x.victimId === victim.id), "online: the 'advantage' event goes out to the clients");
  } else {
    console.log('(skip) the server match did not start directly');
  }
  room.dispose?.();
}

console.log(fails ? `\n${fails} FAIL` : '\nall OK');
process.exit(fails ? 1 : 0);
