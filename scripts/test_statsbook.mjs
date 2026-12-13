// node scripts/test_statsbook.mjs — the status page's counters (server/statsBook.js) on a fake clock.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StatsBook } from '../server/statsBook.js';

let ok = 0;
const fail = [];
const check = (name, cond, extra = '') => (cond ? ok++ : fail.push(`${name} ${extra}`));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hwg-book-'));
let now = Date.parse('2026-12-09T10:00:00Z'); // 11:00 in Warsaw
const geo = (ip) => (ip === '1.1.1.1' ? { cc: 'PL', region: 'małopolskie', city: 'Kraków', lat: 50.06, lon: 19.94 } : ip === '2.2.2.2' ? { cc: 'DE' } : null);
const book = new StatsBook({ dir, version: '9.9.9', lookupGeo: geo, now: () => now });
const q = (s) => new URLSearchParams(s);

// pages
book.sessionStart('p1', { dv: 'phone', os: 'android', br: 'chrome', lg: 'pl', fd: true, nw: true, lo: true }, '1.1.1.1', now);
book.sessionStart('p1', { dv: 'phone' }, '1.1.1.1', now); // the same page again: ignored
book.sessionStart('p2', { dv: 'desktop', os: 'windows', br: 'edge', lg: 'en', fd: true }, '2.2.2.2', now);
book.sessionStart('p3', { dv: 'toaster', os: 'x', br: 'y', lg: 'polish', fd: false }, '1.1.1.1', now);
let d = book.today(now);
check('sessions', d.s === 3, d.s);
check('visitors', d.v === 2 && d.nv === 1, `${d.v}/${d.nv}`);
check('device filter', d.dv.phone === 1 && d.dv.desktop === 1 && !d.dv.toaster);
check('lang filter', d.lg.pl === 1 && d.lg.en === 1 && !d.lg.polish);
check('low end', d.low === 1);
check('geo country', d.geo.c.PL === 1 && d.geo.c.DE === 1, JSON.stringify(d.geo.c));
check('geo city', d.geo.city['Kraków']?.[0] === 1 && d.geo.r['małopolskie'] === 1);
check('hour of sessions (Warsaw)', d.vh[11] === 3, d.vh.join(','));

book.addTime('p1', 'match', 'touch', 40, now);
book.addTime('p1', 'match', 'touch', 500, now); // over 120 s: not a beat gap
book.addTime('p2', 'nonsense', 'kb', 30, now);
check('time by screen', d.t.match === 40 && d.t.menu === 30, JSON.stringify(d.t));
check('time by controller', d.ct.touch === 40 && d.ct.kb === 30);

// page events
book.pageEvent('ms', q('k=cpu&df=hard&hd=120'), now);
book.pageEvent('me', q('k=cpu&df=hard&gf=6&ga=1'), now);
book.pageEvent('me', q('k=cpu&df=hard&gf=99&ga=1'), now); // out of bounds
book.pageEvent('ms', q('k=2p&hd=999999'), now);
book.pageEvent('tr', q('dr=volley&pt=1500'), now);
book.pageEvent('tr', q('dr=volley&pt=900'), now);
book.pageEvent('tr', q('dr=nope&pt=900'), now);
check('matches by kind', d.m.cpu === 1 && d.m['2p'] === 1 && d.m.training === 2, JSON.stringify(d.m));
check('cpu result', d.cpu.w === 1 && d.cpu.gf === 6 && d.cpu.diff.hard.w === 1);
check('training', d.tr.volley.n === 2 && d.tr.volley.best === 1500 && d.tr.volley.sum === 2400);
check('drill record', book.rec.drill_volley.v === 1500);
check('cpu win record', book.rec.cpuWin_hard.v === 5 && book.rec.cpuWin_hard.x === '6:1');
check('half length', d.hd['120'] === 1 && !d.hd['999999']);

// online
const room = { matchNo: 1, goalsSoFar: 0, slots: { red: { name: 'Ala' }, blue: { name: 'Bob' } } };
book.pair({ ctl: 'pad', joinedAt: now - 4000 }, { ctl: 'pad', joinedAt: now - 1000 }, now);
book.onlineStart(room, now);
room.goalsSoFar = 1;
book.onlineGoal(room, 'blue', 3);
room.goalsSoFar = 2;
book.onlineGoal(room, 'red', 1); // not the first goal of its match
book.onlineEnd(
  room,
  { score: { red: 1, blue: 4 }, ratings: { red: { elo: 990, delta: -10 }, blue: { elo: 1010, delta: 10 } }, devs: { red: 'dA', blue: 'dB' } },
  now
);
room.matchNo = 2;
book.onlineStart(room, now);
book.onlineEnd(room, { score: { red: 0, blue: 2 }, ratings: { red: { elo: 980, delta: -10 }, blue: { elo: 1021, delta: 11 } }, devs: { red: 'dA', blue: 'dB' } }, now);
book.onlineEnd(room, { quit: 'red', score: { red: 0, blue: 3 } }, now);
book.drop(false, now);
book.drop(true, now);
book.ping('45', now);
book.ping('-5', now);
check('online counts', d.on.n === 2 && d.on.rm === 1 && d.on.done === 3 && d.on.quit === 1 && d.on.goals === 7, JSON.stringify(d.on));
check('pairs', d.on.pairs === 1 && d.on.same === 1 && d.on.waitN === 2 && d.on.waitMax === 4);
check('ping', d.on.ping === 45 && d.on.pingN === 1);
check('drops', d.on.drop === 1 && d.on.back === 1);
check('fastest goal', book.rec.fastestGoal?.v === 3 && book.rec.fastestGoal.who === 'Bob', JSON.stringify(book.rec.fastestGoal));
check('biggest win', book.rec.biggestWin?.v === 3 && book.rec.biggestWin.x === '4:1' && book.rec.biggestWin.who === 'Bob – Ala', JSON.stringify(book.rec.biggestWin));
check('most goals', book.rec.mostGoals?.v === 5);
check('highest elo', book.rec.highestElo?.v === 1021 && book.rec.highestElo.who === 'Bob');
check('win streak', book.rec.winStreak?.v === 2 && book.nameOf('dB') === 'Bob');

// a minute sample: day highs and records
book.sample({ pages: 12, players: 4, matches: 2, net: { out: 1000, in: 200, msgs: 30, conns: 2 } }, now);
book.sample({ pages: 7, players: 2, matches: 1 }, now);
check('day highs', d.pk === 12 && d.po === 4 && d.pm === 2);
check('net', d.net.out === 1000 && book.tot.net.out === 1000);

// sessions end after 30 min of silence; their visible time goes into the day they began
now += 31 * 60_000;
book._sweepSessions(false, now);
check('sessions ended', book.sessions.size === 0 && d.sd === 70 && d.sh.reduce((a, b) => a + b, 0) === 3, `${d.sd} ${d.sh}`);

// a new day
now = Date.parse('2026-12-09T23:30:00Z'); // 00:30 on 10 December in Warsaw
const d2 = book.today(now);
check('new day (Warsaw)', d2.day === '2026-12-10' && book.days.length === 2, d2.day);

// ROZWAŁKA online: counted among the kickoffs and the pairs, and on its own
book.pair({ ctl: 'kb', mayhem: true, joinedAt: now }, { ctl: 'pad', mayhem: true, joinedAt: now }, now);
book.pair({ ctl: 'kb', joinedAt: now }, { ctl: 'pad', joinedAt: now }, now);
book.onlineStart({ matchNo: 1, mayhemOn: true, slots: {} }, now);
book.onlineStart({ matchNo: 1, mayhemOn: false, slots: {} }, now);
book.onlineStart({ matchNo: 1, slots: {} }, now);
check('ROZWAŁKA online kickoffs', d2.on.mayhem === 1 && d2.on.n === 3 && d2.m.online === 3 && d2.m.mayhem === 0, JSON.stringify(d2.on));
check('ROZWAŁKA online pairs', d2.on.mayhemPairs === 1 && d2.on.pairs === 2, JSON.stringify(d2.on));
check('a day before the counter has none', d.on.mayhem === 0 && d.on.mayhemPairs === 0);

// saved and loaded again
book.dispose();
const again = new StatsBook({ dir, version: '9.9.10', lookupGeo: geo, now: () => now });
const back = again.days.find((x) => x.day === '2026-12-09');
check('reload days', again.days.length === 2 && back.on.goals === 7 && back.geo.city['Kraków'][0] === 1 && back.cpu.diff.hard.w === 1, JSON.stringify(back?.on));
check('reload ROZWAŁKA online', again.days.at(-1).on.mayhem === 1 && again.days.at(-1).on.mayhemPairs === 1, JSON.stringify(again.days.at(-1).on));
check('reload records', again.rec.highestElo?.v === 1021 && again.nameOf('dB') === 'Bob');
check('versions', again.versions.length === 2 && again.versions[1].v === '9.9.10');
check('snapshot', Array.isArray(again.snapshot({ x: 1 }).days) && again.snapshot({ x: 1 }).x === 1);
again.dispose();

// a broken file starts empty
fs.writeFileSync(path.join(dir, 'stats-book.json'), '{not json');
const fresh = new StatsBook({ dir, version: '1', now: () => now });
check('broken file', fresh.days.length === 0 || fresh.days.length === 1);
fresh.dispose();
fs.rmSync(dir, { recursive: true, force: true });

if (fail.length) {
  console.log(`statsBook: ${fail.length} FAILED\n  ${fail.join('\n  ')}`);
  process.exit(1);
}
console.log(`statsBook: ${ok} checks ok`);
