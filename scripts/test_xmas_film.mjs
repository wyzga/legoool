// ŚWIĄTECZNA SCENA: the days it is shown, and its score (shots, rockets, the Smoczyca's flight).
//   node scripts/test_xmas_film.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { xmasFilmDue, xmasFilmYear } from '../src/game/xmasDays.js';
import { BURSTS, COMETS, DRAGON_FLIGHT, FILM_END, FOUNTAINS, SHOTS, SKY, burstLight, dragonAt, flares, shotAt, watchers } from '../src/scene/xmas/xmasScore.js';

// 24, 25 and 26 December, local time, from the first minute to the last; no other day
const on = (...a) => xmasFilmDue({ date: new Date(...a) });
assert.equal(on(2026, 11, 23, 23, 59), false);
assert.equal(on(2026, 11, 24, 0, 0), true);
assert.equal(on(2026, 11, 25, 12, 0), true);
assert.equal(on(2026, 11, 26, 23, 59), true);
assert.equal(on(2026, 11, 27, 0, 0), false);
assert.equal(on(2026, 10, 25), false);
assert.equal(on(2027, 0, 24), false);
assert.equal(xmasFilmYear(new Date(2027, 11, 24)), 2027);
// once: not again this Christmas, again the next one; the link's switch wins
const eve = new Date(2026, 11, 24, 18);
assert.equal(xmasFilmDue({ date: eve, seen: '2026' }), false);
assert.equal(xmasFilmDue({ date: eve, seen: '2025' }), true);
assert.equal(xmasFilmDue({ date: eve, seen: 'x' }), true);
assert.equal(xmasFilmDue({ date: eve, param: '0' }), false);
assert.equal(xmasFilmDue({ date: new Date(2026, 6, 1), seen: '2026', param: '1' }), true);

// the shots follow one another without a gap to the end
assert.equal(SHOTS[0].from, 0);
SHOTS.forEach((s, i) => assert.equal(s.to, SHOTS[i + 1]?.from ?? FILM_END, s.id));
assert.equal(shotAt(0).id, 'naroznik');
assert.equal(shotAt(3).id, 'druzyny');
assert.equal(shotAt(FILM_END + 5).id, 'zyczenia');

// everything in it happens inside the film
for (const b of BURSTS) assert.ok(b.t > 0 && b.t + 1.5 < FILM_END && b.y > 25, `burst ${b.t}`);
for (const c of COMETS) assert.ok(c.t + c.dur < FILM_END);
for (const f of FOUNTAINS) assert.ok(f.from < f.to && f.to <= FILM_END);
assert.equal(burstLight(BURSTS[0], BURSTS[0].t - 0.01), 0);
assert.ok(BURSTS.some((b) => b.t === SKY.AT && b.x === SKY.X && b.y === SKY.Y), 'the wishes fly out of a burst');
assert.ok(SKY.GATHER < FILM_END - 6, 'the wishes stand long enough to be read');
const all = flares();
assert.ok(all.length > 200 && all.filter((f) => f.star).length > 40);
assert.ok(flares({ low: true }).length < all.length);
assert.deepEqual(flares()[17], all[17]); // (the same show every time: the mp3 is made from it)
for (const f of [...all, ...watchers()]) assert.ok([f.x, f.y, f.z, f.yaw].every(Number.isFinite));

// the Smoczyca: inside one shot, over the roofs the whole way, no jumps, from the left to the right of the lens
const F = DRAGON_FLIGHT;
assert.equal(shotAt(F.FROM).id, 'maszty');
assert.equal(shotAt(F.TO - 0.01).id, 'maszty');
assert.ok(F.ROAR > F.FROM && F.FIRE[0] > F.ROAR && F.FIRE[1] < F.TO);
let was = null;
for (let t = F.FROM; t <= F.TO; t += 0.02) {
  const p = dragonAt(t);
  assert.ok(p.every(Number.isFinite) && p[1] > 42, `she flies low at ${t.toFixed(2)}`);
  if (was) {
    assert.ok(Math.hypot(...p.map((v, i) => v - was[i])) < 1, `a jump at ${t.toFixed(2)}`);
    assert.ok(p[0] < was[0]);
  }
  was = p;
}

// the soundtrack is there, and the words are translated
const mp3 = new URL('../public/assets/audio/xmas_music.mp3', import.meta.url);
assert.ok(existsSync(mp3) && statSync(mp3).size > 500000);
assert.match(readFileSync(new URL('../src/i18n/en/menus.js', import.meta.url), 'utf8'), /'WESOŁYCH ŚWIĄT': 'MERRY CHRISTMAS'/);
console.log(`ŚWIĄTECZNA SCENA: OK (${SHOTS.length} shots, ${BURSTS.length} bursts, ${all.length} flares, ${FILM_END} s)`);
