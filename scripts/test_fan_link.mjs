// The Bricket link to the game (?kibic=...): the fan put together on miejsca.html waves in the film before the match.
//   node scripts/test_fan_link.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_LOOK, OPTIONS, cleanLook, randomLook } from '../src/seats/fanLook.js';
import { readFanLink, writeFanLink } from '../src/seats/fanLink.js';
import { buildSeatMap, inFrontOf } from '../src/seats/seatMap.js';
import { GUEST_SHOT, buildTimeline, cameraAt, createFpvRig, makePose } from '../src/scene/introShots.js';

// 1. There and back
const { seats, byId } = buildSeatMap();
for (let i = 0; i < 3000; i++) {
  const seat = seats[(i * 7) % seats.length];
  const look = cleanLook(randomLook({ name: ['Żółwik', 'Darek', "O'Neil 2.0", 'Ан', '李小龙'][i % 5], num: ['', '7', '99'][i % 3] }));
  const code = writeFanLink(seat.id, look);
  assert.match(code, /^[\w-]{20,160}$/, 'nothing to escape in an address');
  assert.deepEqual(readFanLink(code), { seat: seat.id, look, name: look.name });
}
// a link sent today must read the same in every later version
const old = 'MXxDLTMtMTR8MTAxMDEwMDAwMDAwMXw3fERhcmVr';
assert.deepEqual(readFanLink(old), { seat: 'C-3-14', look: cleanLook({ ...DEFAULT_LOOK, name: 'Darek', num: '7' }), name: 'Darek' });
assert.equal(writeFanLink('C-3-14', { ...DEFAULT_LOOK, name: 'Darek', num: '7' }), old);
assert.equal(readFanLink('MXxDLTMtMTR8MTAxMDEwMDAwMDYwMHw5fERhcmVr').look.outfit, 'wiernosc');
assert.equal(readFanLink('MXxDLTMtMTR8MTAxMDEwMDAwMDcwMXw3fERhcmVr').look.outfit, 'wiernosc_pies');
for (const list of Object.values(OPTIONS)) assert.ok(list.length <= 36, 'one base-36 digit');

// 2. Nobody without a name, nobody with an offensive one, no junk
assert.equal(writeFanLink('C-3-14', DEFAULT_LOOK), null);
assert.equal(writeFanLink('C-3-14', { ...DEFAULT_LOOK, name: 'kurwa' }), null);
assert.equal(writeFanLink('H-3-14', { ...DEFAULT_LOOK, name: 'Ola' }), null);
const pack = (s) => Buffer.from(s, 'utf8').toString('base64url');
assert.equal(readFanLink(pack('1|C-3-14|1010200000001|7|jebać')), null);
assert.equal(readFanLink(pack('2|C-3-14|1010200000001|7|Darek')), null);
assert.equal(readFanLink(pack('1|C-3-14|10102|7|Darek')), null);
for (const junk of ['', null, undefined, 'x', 'a'.repeat(5000), '<script>alert(1)</script>', '%%%%%%%%%%%%%%%%%%%%%%%%', '_'.repeat(40)]) assert.equal(readFanLink(junk), null);
const odd = readFanLink(pack('1|C-3-14|zzzzzzzzzzzzz|777|<b>Darek</b> i reszta świata'));
assert.deepEqual([odd.look.hair, odd.look.num, odd.name], [DEFAULT_LOOK.hair, '77', 'bDarekb i resz'], 'unknown options: the usual ones; a plain short name');

// 3. The film: the shot after the other cut aways, the rest as it was
const cues = JSON.parse(readFileSync(new URL('../public/assets/audio/anthem.json', import.meta.url), 'utf8'));
const fpv = createFpvRig();
const pose = makePose();
const seat = byId.get('ED-3-14');
for (const base of [{}, { capo: true }, { tifo: true }, { tifo: true, capo: true }, { tifo: true, capo: true, finale: true }]) {
  const plain = buildTimeline(cues, base);
  const tl = buildTimeline(cues, { ...base, guest: seat });
  assert.equal(plain.guest0, null);
  assert.equal(tl.guest0, plain.away1 ?? tl.fpv1 + GUEST_SHOT.at);
  assert.equal(tl.away1, tl.guest1);
  assert.equal(tl.away0, plain.away0 ?? tl.guest0);
  assert.ok(tl.cut - tl.guest1 >= 3, 'the walkout comes back');
  assert.ok(tl.climax >= tl.lineup0 + 10 - 1e-6 && tl.climax <= tl.lineup0 + 24 + 1e-6, "the anthem's climax in the line-up");
  for (const [t, shot] of [[tl.guest0 + 0.01, 'guest'], [tl.guest1 - 0.01, 'guest'], [tl.guest1 + 0.01, 'walkout'], [tl.guest0 - 0.01, base.capo ? 'capo' : base.tifo ? 'tifo' : 'walkout']]) {
    assert.equal(cameraAt(t, tl, fpv, pose).shot, shot);
  }
}
// in front of every seat, coming closer
for (const s of seats) {
  const tl = buildTimeline(cues, { guest: s });
  let last = Infinity;
  for (let t = tl.guest0; t < tl.guest1; t += 0.2) {
    cameraAt(t, tl, fpv, pose);
    const d = Math.hypot(pose.pos.x - s.x, pose.pos.z - s.z);
    assert.ok(d <= last && d > 3.3 && (pose.pos.x - s.x) * Math.sin(s.yaw) + (pose.pos.z - s.z) * Math.cos(s.yaw) > 3);
    last = d;
  }
}
const front = inFrontOf(seat);
assert.ok(!front(seat) && seats.some(front) && seats.filter(front).every((s) => s.row < seat.row));
console.log('fan link OK');
