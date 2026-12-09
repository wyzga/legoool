// Quick checks of the quick-match pairing (server/matchmaking.js) and the RANKING (server/reputation.js).
//   node scripts/test_matchmaking.mjs
import assert from 'node:assert/strict';
import { pickPair, MATCHMAKING as M } from '../server/matchmaking.js';
import { Reputation, starsOf } from '../server/reputation.js';

const q = (sec, elo, ctl, tier = 'ok') => ({ joinedAt: -sec * 1000, elo, ctl, tier });
const at = 0;
let n = 0;
const check = (name, got, want) => {
  assert.deepEqual(got, want, name);
  n++;
};

// fresh queue: same controller + close rating only
check('pad 1000 vs touch 1000: not yet', pickPair([q(1, 1000, 'pad'), q(1, 1000, 'touch')], at), null);
check('pad 1000 vs pad 1400: not yet', pickPair([q(1, 1000, 'pad'), q(1, 1400, 'pad')], at), null);
check('pad vs pad close: yes', pickPair([q(1, 1000, 'pad'), q(1, 1100, 'pad')], at), [0, 1]);
check('prefers same controller', pickPair([q(3, 1000, 'pad'), q(2, 1000, 'touch'), q(1, 1050, 'pad')], at), [0, 2]);
check('prefers closer rating', pickPair([q(3, 1000, 'kb'), q(2, 1140, 'kb'), q(1, 1020, 'kb')], at), [0, 2]);
// after SAME_CTL_MS: keyboard + pad with a close rating
check('kb vs pad close after 9 s', pickPair([q(9, 1000, 'kb'), q(1, 1200, 'pad')], at), [0, 1]);
check('touch vs pad after 9 s: still no', pickPair([q(9, 1000, 'touch'), q(1, 1000, 'pad')], at), null);
// after CLOSE_MS: anyone of the same tier
check('touch vs pad after 16 s', pickPair([q(16, 1000, 'touch'), q(1, 1600, 'pad')], at), [0, 1]);
check('low vs ok tier after 16 s: no', pickPair([q(16, 1000, 'pad', 'low'), q(1, 1000, 'pad')], at), null);
// after ANY_MS: anyone
check('anyone after 21 s', pickPair([q(M.ANY_MS / 1000 + 1, 1000, 'touch', 'low'), q(1, 1600, 'pad')], at), [0, 1]);

// RANKING
const rep = new Reputation({ dir: null, log: { warn() {} } });
const a = rep.device('').id;
const b = rep.device('').id;
check('start', rep.rating(a), { elo: 1000, games: 0, stars: 3 });
const r1 = rep.noteRated(a, b, 1);
check('new players: +-24', [r1.a.delta, r1.b.delta], [24, -24]);
for (let i = 0; i < 10; i++) rep.noteRated(a, b, 1);
const ra = rep.rating(a);
const rb = rep.rating(b);
assert.ok(ra.elo > 1100 && rb.elo < 900, `after 11 wins: ${ra.elo} / ${rb.elo}`);
check('stars', [ra.stars, rb.stars], [starsOf(ra.elo), starsOf(rb.elo)]);
const up = rep.noteRated(a, b, 0); // the favourite loses: a big swing
assert.ok(up.a.delta < -15 && up.b.delta > 15, `upset ${up.a.delta} / ${up.b.delta}`);
check('stars bands', [800, 900, 1000, 1150, 1300].map(starsOf), [1, 2, 3, 4, 5]);
check('public info', Object.keys(rep.publicInfo(a)).sort(), ['elo', 'games', 'played', 'rel', 'stars']);
rep.dispose();
console.log(`matchmaking + ranking: ${n + 2} checks ok`);
