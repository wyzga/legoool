// SUPER ODBIÓR online charge (server/superDirector.js): forward passes only, no keeper passes, the defence charges
// from a long spell of rival passing, 15 s without charge after use, zero after half time.
//   node scripts/test_super_tackle_charge.mjs
import { ServerSuperDirector, PVP_SUPER_TUNING as T } from '../server/superDirector.js';

let fails = 0;
let checks = 0;
const ok = (cond, msg) => {
  checks++;
  if (!cond) {
    fails++;
    console.error('FAIL', msg);
  }
};

function makeEngine() {
  const players = [];
  const add = (id, team, x, isGK = false) => players.push({ id, team, isGK, pos: { x, z: 0 }, stunTimer: 0, hasBall: false });
  // red attacks +X in the 1st half
  add('rGK', 'red', -38, true);
  add('r1', 'red', -20);
  add('r2', 'red', -10);
  add('r3', 'red', 0);
  add('r4', 'red', 10);
  add('r5', 'red', 20);
  add('bGK', 'blue', 38, true);
  add('b1', 'blue', 20);
  add('b2', 'blue', 10);
  add('b3', 'blue', 0);
  add('b4', 'blue', -10);
  return { phase: 'playing', sidesSwapped: false, ball: { ownerId: null, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } }, players, getControlledId: () => null };
}

const e = makeEngine();
const d = new ServerSuperDirector({ engine: e });
const P = (id) => e.players.find((p) => p.id === id);
/** The ball to `id` (standing at x), with a frame of possession in between. */
const give = (id, x) => {
  if (x != null) P(id).pos.x = x;
  e.ball.ownerId = id;
  d._trackPassStreaks();
  d._trackPassStreaks();
};
const reset = () => {
  d._resetState();
  e.sidesSwapped = false;
  e.ball.ownerId = null;
};

// 1) the old exploit: nine safe passes at the back with the keeper charge nothing
reset();
give('r1', -20);
for (let i = 0; i < 9; i++) {
  give('rGK', -38);
  give('r1', -20);
}
ok(d.tackleShields.red === 0, `keeper passes give no shield (got ${d.tackleShields.red})`);

// sideways / backward passes between outfielders charge nothing either
reset();
give('r1', -20);
for (let i = 0; i < 9; i++) {
  give('r2', -21);
  give('r1', -20);
}
ok(d.tackleShields.red === 0, `sideways passes give no shield (got ${d.tackleShields.red})`);

// 2) three passes forward (>= PASS_GAIN each) -> +1 shield
reset();
give('r1', -20);
give('r2', -15);
give('r3', -10);
give('r4', -5);
ok(d.tackleShields.red === 1, `three forward passes -> 1 shield (got ${d.tackleShields.red})`);

// a keeper pass in the middle starts the streak over
reset();
give('r1', -20);
give('r2', -15);
give('rGK', -38);
give('r3', -10);
give('r4', -5);
ok(d.tackleShields.red === 0 && d.passStreak.red === 1, `a keeper pass restarts the streak (shields ${d.tackleShields.red}, streak ${d.passStreak.red})`);

// 2nd half: red attacks -X, so forward is now towards -X
reset();
e.sidesSwapped = true;
give('r1', 20);
give('r2', 15);
give('r3', 10);
give('r4', 5);
ok(d.tackleShields.red === 1, `2nd half: forward is -X for red (got ${d.tackleShields.red})`);

// 3) the defence charges: every DEF_CHAIN blue passes in a row -> +1 shield for red (any passes, keeper too)
reset();
give('b1', 20);
for (let i = 0; i < T.DEF_CHAIN; i++) give(i % 2 ? 'b1' : 'bGK');
ok(d.tackleShields.red === 1, `${T.DEF_CHAIN} blue passes -> 1 red shield (got ${d.tackleShields.red})`);
ok(d.tackleShields.blue === 0, `blue's safe passing charges blue nothing (got ${d.tackleShields.blue})`);
for (let i = 0; i < T.DEF_CHAIN * 2; i++) give(i % 2 ? 'b1' : 'bGK');
ok(d.tackleShields.red === 3, `a long blue spell fills red (got ${d.tackleShields.red})`);

// a turnover ends the chain
reset();
give('b1', 20);
for (let i = 0; i < T.DEF_CHAIN - 1; i++) give(i % 2 ? 'b1' : 'b2');
give('r3', 0);
give('b1', 20);
give('b2', 10);
ok(d.tackleShields.red === 0, `a turnover resets the rival chain (got ${d.tackleShields.red})`);

// 4) after a SUPER ODBIÓR nothing charges for RECHARGE_LOCK_SEC
reset();
d.tackleShields.red = T.SHIELDS;
P('r3').pos.x = 0;
P('b3').pos.x = 2;
const used = d.tryEngageSuperTackle(P('r3'), P('b3'));
ok(used && d.tackleShields.red === 0, 'super tackle spends the shields');
d.seq = null;
d._clock += 1;
give('r1', -20);
give('r2', -15);
give('r3', -10);
give('r4', -5);
ok(d.tackleShields.red === 0, `no forward-pass shield right after use (got ${d.tackleShields.red})`);
give('b1', 20);
for (let i = 0; i < T.DEF_CHAIN; i++) give(i % 2 ? 'b1' : 'b2', 20); // square passes: no blue shield of its own
ok(d.tackleShields.red === 0, `no defence shield right after use (got ${d.tackleShields.red})`);
d._clock += T.RECHARGE_LOCK_SEC;
give('r1', -20);
give('r2', -15);
give('r3', -10);
give('r4', -5);
ok(d.tackleShields.red === 1, `charges again after ${T.RECHARGE_LOCK_SEC} s (got ${d.tackleShields.red})`);
ok(d.tackleShields.blue === 0, 'blue was never locked out by red using it');

// 5) half time: both sides start from zero
d.tackleShields = { red: 3, blue: 2 };
d.passStreak = { red: 2, blue: 1 };
d.handleEvent({ type: 'halftime', score: { red: 0, blue: 0 } });
ok(d.tackleShields.red === 0 && d.tackleShields.blue === 0, 'half time empties the shields');
ok(d.passStreak.red === 0 && d.passStreak.blue === 0, 'half time empties the streaks');

console.log(fails ? `test_super_tackle_charge: ${fails} of ${checks} FAILED` : `test_super_tackle_charge: ${checks} checks OK`);
process.exit(fails ? 1 : 0);
