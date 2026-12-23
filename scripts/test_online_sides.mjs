// TWO ONLINE MATCHES AT ONCE, IN DIFFERENT HALVES (server/room.js, game/sides.js). Which goal a team attacks is one
// value for the whole server process, set to the match being run at the top of engine.update. The directors that run
// BEFORE it (the VAR, the scuffle, the super shots, the duels) used to see the ends of whichever match ran last: the
// VAR's call of a dive gave the defenders a free kick at their OWN goal, with the rivals' wall in front of it and
// their own keeper at the far end (reported 2026-12-23). The same for the goal kick of a penalty taken back.
//   node scripts/test_online_sides.mjs
import { readFileSync } from 'node:fs';
import { MatchRoom } from '../server/room.js';
import { awardFoul } from '../src/game/fouls.js';
import { setSidesSwapped } from '../src/game/sides.js';
import { PITCH } from '../src/game/constants.js';

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
const sock = () => ({ readyState: 1, bufferedAmount: 0, send() {}, close() {} });
const HL = PITCH.HALF_LENGTH;

/** `outcome` of the VAR for a foul by `foulTeam` in its own box, our match in one half and the other match in the other. */
function review(outcome, foulTeam, ourHalf2) {
  const room = new MatchRoom({ code: 'S1', roster });
  room.addPlayer({ ws: sock(), name: 'A' });
  room.addPlayer({ ws: sock(), name: 'B' });
  room._beginMatch();
  room._stopLoop(); // the test runs the ticks itself
  const e = room.engine;
  const tick = () => {
    setSidesSwapped(!ourHalf2); // the other room's match has just been run: it is in the other half
    room._lastStepMs = Date.now() - 17;
    room._tickLoop();
  };
  for (let i = 0; i < 600 && e.phase !== 'playing'; i++) tick();
  e.sidesSwapped = ourHalf2;
  setSidesSwapped(ourHalf2);
  // the box of the fouling team
  const own = (foulTeam === 'red' ? -1 : 1) * (ourHalf2 ? -1 : 1) * HL;
  const fouler = e.players.find((p) => p.team === foulTeam && !p.isGK);
  const victim = e.players.find((p) => p.team !== foulTeam && !p.isGK);
  const x = own - Math.sign(own) * (PITCH.PENALTY_DEPTH - 0.6);
  Object.assign(victim.pos, { x, z: 3 });
  Object.assign(fouler.pos, { x: x + 0.4, z: 3.4 });
  room.varDirector.core.force(outcome);
  room.scuffleDirector = null; // (its dice are not this test's)
  const real = Math.random;
  Math.random = () => 0.999; // no card for the foul (a booked one is never taken back)
  awardFoul(e, fouler, victim, { kind: 'late', slide: false, fromBehind: false, speed: 3, lateBy: 0.1, human: true });
  Math.random = real;
  const penalty = e.setPiece?.type;
  let sp = null;
  for (let i = 0; i < 1200 && !sp; i++) {
    tick();
    if (e.setPiece && e.setPiece.type !== 'penalty') sp = e.setPiece;
  }
  const keeper = e.players.find((p) => p.team === foulTeam && p.isGK);
  const out = { penalty, type: sp?.type, team: sp?.team, wall: sp?.wallIds?.length || (sp?.wall ? 1 : 0), goalX: sp?.goalX, ballX: sp?.restPos?.x, keeperX: sp?.type === 'goal_kick' ? sp?.takerSpot?.x : sp?.spots?.get(keeper.id)?.x, own };
  room.dispose();
  return out;
}

for (const half2 of [false, true]) {
  for (const team of ['red', 'blue']) {
    const where = `${team} defend, ${half2 ? '2nd' : '1st'} half, the other match in the ${half2 ? '1st' : '2nd'}`;
    const d = review('dive', team, half2);
    ok(d.penalty === 'penalty' && d.team === team, `${where}: a penalty, then a dive: the free kick is theirs`);
    ok(d.type === 'free_kick_quick' && !d.wall, `...a quick one from their own box, no wall (${d.type})`);
    ok(Math.sign(d.goalX) === -Math.sign(d.own), '...toward the rivals\' goal');
    ok(Math.sign(d.keeperX) === Math.sign(d.own), '...and their keeper stays in his own goal');
    const c = review('cancelled', team, half2);
    ok(c.type === 'goal_kick' && c.team === team && Math.sign(c.ballX) === Math.sign(c.own), `${where}: the penalty taken back: a goal kick from their own goal`);
  }
}
setSidesSwapped(false);
console.log(fails ? `test_online_sides: ${fails} FAILED` : 'test_online_sides: all OK');
process.exit(fails ? 1 : 0);
