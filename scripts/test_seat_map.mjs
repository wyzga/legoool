// The Bricket demo (miejsca.html): the plan of the seats against the game's own stands.
//   node scripts/test_seat_map.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STANDS, buildSeatMap, seatPrice, standName } from '../src/seats/seatMap.js';

const { seats, byId, residents } = buildSeatMap();
assert.equal(seats.length, 1979);
assert.equal(byId.size, seats.length, 'every seat has its own id');
assert.equal(residents.length, 4);
assert.equal(new Set(seats.map((s) => [s.x, s.y, s.z].map((v) => v.toFixed(2)).join())).size, seats.length, 'one seat per place');

const per = Object.fromEntries(STANDS.map((s) => [s.id, seats.filter((p) => p.stand === s.id).length]));
assert.deepEqual(per, { A: 435, B: 122, C: 361, D: 122, E: 464, F: 122, G: 353 });

for (const s of seats) {
  assert.match(s.id, /^[A-G][DG]?-\d+-\d+$/); // (seatsMain.js reads it back from the address)
  assert.ok(seatPrice(s) > 0 && standName(s).length > 5);
  // the chair faces the pitch
  assert.ok(Math.sin(s.yaw) * -s.x + Math.cos(s.yaw) * -s.z > 0, `${s.id} faces away`);
}
// the plan is the same on every visit: a saved Bricket must stay the same chair, and free
const again = buildSeatMap().seats;
seats.forEach((s, i) => assert.deepEqual([s.id, s.x, s.z, s.sold], [again[i].id, again[i].x, again[i].z, again[i].sold]));
const free = seats.filter((s) => !s.sold);
for (const st of STANDS) assert.ok(free.some((s) => s.stand === st.id));

// the numbers written on the page
const html = readFileSync(new URL('../miejsca.html', import.meta.url), 'utf8');
assert.ok(html.includes(`<dt>${seats.length}</dt><dd>krzesełka`) && html.includes(`<dt>${per.C}</dt><dd>miejsc w Młynie`));
// The page also loads the look of about.html (seats.css imports about.css): a class styled in both files on purpose is on this
// list; a new one there with a name taken here moves things on the seats' page (0.194.0: .ticket hid the Bricket off the screen).
{
  const classes = (file) => {
    let css = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
    css = css.replace(/\{[^{}]*\}/g, ' ');
    return new Set([...css.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
  };
  const SHARED = 'bar bg-stripes btn btn-small btn-white d-xl foot-meta foot-url hero hero-copy hero-grid is-on is-stuck kv kv-card kv-red ln on stripe'.split(' ');
  const about = classes('about/about.css');
  const both = [...classes('seats/seats.css')].filter((c) => about.has(c) && !SHARED.includes(c));
  assert.deepEqual(both, [], 'a class of seats.css is also styled in about.css: rename one of them');
}

console.log(`seat map OK: ${seats.length} seats, ${free.length} free`, per);
