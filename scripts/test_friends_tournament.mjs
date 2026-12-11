// TURNIEJ ZNAJOMYCH (server/friendsTournament.js): the owner's cup time, the cup by itself, small groups, the end.
//   node scripts/test_friends_tournament.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FriendsTournament, TOUR_RULES, isTourCode, newTourCode, CUP_MINUTES } from '../server/friendsTournament.js';

let checks = 0;
const ok = (cond, msg) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  checks++;
};

let clock = 5_000_000;
const sent = new Map(); // ws -> last venue message
const rooms = new Map();
let roomNo = 0;
const mkWs = (dev) => ({ _dev: dev, readyState: 1, _ctx: null });
const seatOf = (ws) => (ws._ctx?.room && rooms.has(ws._ctx.room.code) ? ws._ctx : null);

const deps = (code, dir = null) => ({
  dir,
  now: () => clock,
  send: (ws, msg) => {
    if (msg.type === 'venue') sent.set(ws, msg);
  },
  seatOf,
  createRoom: (a, b, info) => {
    const rc = `R${++roomNo}`;
    const room = {
      code: rc,
      venue: { ...info, tour: code },
      status: 'lobby',
      engine: null,
      slots: { red: { dev: a.ws._dev, name: a.name, ready: false }, blue: { dev: b.ws._dev, name: b.name, ready: false } },
      get playerCount() {
        return (this.slots.red ? 1 : 0) + (this.slots.blue ? 1 : 0);
      },
    };
    a.ws._ctx = { room, team: 'red' };
    b.ws._ctx = { room, team: 'blue' };
    rooms.set(rc, room);
    return room;
  },
  getRoom: (c) => rooms.get(c) || null,
  closeRoom: (room) => rooms.delete(room.code),
});

function finish(tour, room, ga, gb, { so = null } = {}) {
  room.status = 'fulltime';
  const winner = ga !== gb ? (ga > gb ? 'red' : 'blue') : so;
  tour.onResult(room, { score: { red: ga, blue: gb }, shootout: so, winner });
  rooms.delete(room.code);
}
const roomOf = (ws) => seatOf(ws)?.room || null;
/** A and B look for a rival, get paired and play: red wins ga:gb. */
function play(tour, a, b, ga, gb) {
  tour.queue(a, true);
  tour.queue(b, true);
  const room = roomOf(a);
  ok(room && room === roomOf(b), `paired ${a._dev} with ${b._dev}`);
  room.status = 'playing';
  finish(tour, room, ga, gb);
  return room;
}

// --- codes
const c = newTourCode();
ok(isTourCode(c) && c.length === 5, 'a 5-character code');
ok(!isTourCode('ABCD') && !isTourCode('abcde') && !isTourCode('ABCDE1'), 'other strings are not codes');
ok(TOUR_RULES.PAIR_MAX === 3 && TOUR_RULES.MIN_GAMES === 3, 'friends: 3 counted games with one friend, 3 to qualify');

// --- a new tournament: open at once, the owner plays too, the cup in 60 min
const code = 'KUBA2';
const owner = mkWs('O');
const tour = new FriendsTournament({ ...deps(code), code, ownerDev: 'O', ownerName: 'Kuba' });
ok(!tour.dead && tour.s.open && tour.s.phase === 'league', 'open at once, the table first');
ok(tour.s.cupAt === clock + 60 * 60_000, 'the cup 60 minutes after the start by default');
ok(tour.join(owner, code, 'Kuba'), 'the owner joins with the code');
ok(!tour.join(mkWs('X'), 'WRONG', 'X') || false, 'a wrong code does not get in');
tour.broadcast();
let v = sent.get(owner);
ok(v.ok && v.open && v.kind === 'friends' && v.tour.owner === true && v.tour.code === code, 'the owner sees the tournament as its owner');
ok(v.code === undefined, 'no prize code');
ok(v.phoneOnly === false, 'any device plays');
ok(v.tour.cupLeftSec === 3600 && v.tour.cupMin === 60, 'the cup countdown');

const B = mkWs('B');
const C = mkWs('C');
tour.join(B, code, 'Bartek');
tour.join(C, code, 'Celina');
tour.broadcast();
ok(sent.get(B).tour.owner === false && sent.get(B).tour.ownerName === 'Kuba', 'a friend is not the owner and sees who is');

// --- the owner's word only
ok(!tour.setCupMinutes(B, 30), 'a friend cannot change the cup time');
ok(!tour.cupNow(B), 'a friend cannot start the cup');
ok(!tour.end(B), 'a friend cannot end it');
ok(!tour.setCupMinutes(owner, 17), 'only the offered times');
ok(tour.setCupMinutes(owner, 30) && tour.s.cupAt === tour.s.openedAt + 30 * 60_000, 'the owner moves the cup to 30 min');
ok(CUP_MINUTES.includes(30), '30 is offered');

// --- three friends: up to 3 counted games with each other
play(tour, owner, B, 2, 1);
play(tour, owner, C, 1, 1);
play(tour, B, C, 3, 0);
play(tour, owner, B, 0, 1);
play(tour, C, owner, 2, 2);
play(tour, B, C, 1, 0);
const tbl = tour.table();
ok(tbl.every((r) => r.n === 4 && r.eligible), 'everyone 4 games, all qualify');
// the 3rd counted game of the owner with B; a 4th is a friendly (after 20 s of waiting for someone new)
play(tour, owner, B, 1, 0);
tour.queue(owner, true);
tour.queue(B, true);
ok(!roomOf(owner), 'over 3 games with the same friend: first a wait for someone new');
clock += 21_000;
tour.pair();
ok(roomOf(owner)?.venue.kind === 'friendly', 'then a friendly');
finish(tour, roomOf(owner), 5, 0);
ok(tour.table().find((r) => r.dev === 'O').n === 5, 'the friendly did not count');

// --- cup time: a table game still being played holds the draw back (at most 6 min)
tour.queue(B, true);
tour.queue(C, true);
const busy = roomOf(B);
ok(busy?.venue.kind === 'league', 'B and C play their 3rd counted game');
busy.status = 'playing';
clock = tour.s.cupAt + 1000;
tour.tick();
ok(tour.s.phase === 'league' && tour.s.cupWait, 'cup time: the draw waits for the table game');
tour.broadcast();
ok(sent.get(owner).tour.cupWait === true && sent.get(owner).cupSoon === true, 'everyone hears the draw waits (new games are friendlies)');
finish(tour, busy, 1, 2);
tour.tick();
ok(tour.s.phase === 'cup', 'the game over: the cup is drawn by itself');
ok(tour.s.cup.ties.final && !tour.s.cup.ties.sf1, 'three qualified: the final of the top two');
tour.broadcast();
ok(sent.get(owner).tour.cupLeftSec === null, 'no countdown once the cup runs');
const fin = tour.s.cup.ties.final;
ok(fin.status === 'called', 'the final is called');
tour.tick();
const finRoom = rooms.get(fin.roomCode);
ok(finRoom && finRoom.venue.kind === 'cup' && finRoom.venue.tour === code, 'the final has its room (a tournament room)');
// a match being played: friends see its room code to watch it
finRoom.status = 'playing';
tour.broadcast();
const watcherView = sent.get([owner, B, C].find((w) => !roomOf(w)));
ok(watcherView.people.some((p) => p.st === 'play' && p.room === finRoom.code), 'a friend not playing sees the room code of the match');
ok(watcherView.cup.ties.find((t) => t.id === 'final').room === finRoom.code, 'the bracket has the live final room code');
finish(tour, finRoom, 3, 1);
ok(tour.s.phase === 'done', 'the final played: done');
ok(!tour.expired(), 'the champion stays on the screens');
clock += 31 * 60_000;
ok(tour.expired(), 'half an hour after the final: over');
tour.remove();
ok(sent.get(owner).ok === false && sent.get(owner).ended === true, 'everyone still in it hears it ended');

// --- too few qualified at cup time: tried again until two have played 3 games
const t2 = new FriendsTournament({ ...deps('PAIR2'), code: 'PAIR2', ownerDev: 'P', ownerName: 'Pola' });
const P1 = mkWs('P');
const P2 = mkWs('Q');
t2.join(P1, 'PAIR2', 'Pola');
t2.join(P2, 'PAIR2', 'Quinn');
ok(t2.cupNow(P1), 'the owner starts the cup now');
t2.tick();
ok(t2.s.phase === 'league' && t2.s.cupErr, 'nobody qualified: no cup yet');
t2.broadcast();
ok(sent.get(P2).tour.cupShort === true && !sent.get(P2).cupSoon, 'everyone sees the cup waits for games; the table goes on');
ok(t2.s.cupMin === 0, '"now" is not one of the times any more');
play(t2, P1, P2, 1, 0);
ok(t2.rooms === undefined && t2.table().length === 2, 'a game after cup time still counts while nobody qualified');
play(t2, P2, P1, 1, 0);
play(t2, P1, P2, 2, 0);
ok(t2.table().filter((r) => r.eligible).length === 2, 'two friends, 3 games each: both qualify');
t2.tick();
ok(t2.s.phase === 'cup' && t2.s.cup.ties.final && !t2.s.cupErr, 'two qualified: the cup is drawn by itself (a final)');

// --- the owner ends it; idle and old ones end by themselves
ok(t2.end(P1) && t2.expired(), 'the owner ends it');
const t3 = new FriendsTournament({ ...deps('IDLE3'), code: 'IDLE3', ownerDev: 'I', ownerName: 'Iga' });
clock += 19 * 60_000;
ok(!t3.expired(), 'nobody in it for 19 min: still open');
clock += 2 * 60_000;
ok(t3.expired(), 'nobody in it for 21 min: over');
const t4 = new FriendsTournament({ ...deps('OLD44'), code: 'OLD44', ownerDev: 'L', ownerName: 'Leo' });
const L = mkWs('L');
t4.join(L, 'OLD44', 'Leo');
clock += 8 * 3600_000 + 1000;
t4.tick();
ok(t4.expired(), 'over after 8 hours even with someone in it');

// --- full: 16 at most
const t5 = new FriendsTournament({ ...deps('FULL5'), code: 'FULL5', ownerDev: 'F0', ownerName: 'F' });
for (let i = 0; i < 16; i++) ok(t5.join(mkWs(`F${i}`), 'FULL5', `F${i}`), `member ${i + 1} gets in`);
const late = mkWs('F99');
ok(!t5.join(late, 'FULL5', 'Late') && sent.get(late).full === true, 'the 17th hears it is full');

// --- kept in the state directory: a restart loads it, a finished one goes
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hwg-tour-'));
const t6 = new FriendsTournament({ ...deps('KEEP6', dir), code: 'KEEP6', ownerDev: 'K', ownerName: 'Kasia' });
t6.dispose();
ok(fs.existsSync(path.join(dir, 'tour-KEEP6.json')), 'saved to tour-CODE.json');
const back = FriendsTournament.loadAll(dir, (cc) => deps(cc, dir));
ok(back.length === 1 && back[0].code === 'KEEP6' && back[0].s.owner === 'K' && back[0].s.cupMin === 60, 'a restart loads it with its owner');
back[0].close();
back[0].dispose();
ok(FriendsTournament.loadAll(dir, (cc) => deps(cc, dir)).length === 0 && !fs.existsSync(path.join(dir, 'tour-KEEP6.json')), 'an ended one is removed on load');
fs.rmSync(dir, { recursive: true, force: true });

console.log(`friends tournament: ${checks} checks ok`);
