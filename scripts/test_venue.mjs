// STREFA (server/venue.js): the evening's table, pairing, challenges and the cup, with fake sockets and rooms.
//   node scripts/test_venue.mjs
import { Venue, VENUE_RULES } from '../server/venue.js';

let checks = 0;
const ok = (cond, msg) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  checks++;
};

let clock = 1_000_000;
const sent = new Map(); // ws -> last venue message
const notes = [];
const rooms = new Map();
let roomNo = 0;

const mkWs = (dev) => ({ _dev: dev, readyState: 1, _ctx: null });
const seatOf = (ws) => (ws._ctx?.room && rooms.has(ws._ctx.room.code) ? ws._ctx : null);

function fakeRoom(a, b, info) {
  const code = `R${++roomNo}`;
  const room = {
    code,
    venue: { ...info },
    status: 'lobby',
    engine: null,
    slots: { red: { dev: a.ws._dev, name: a.name, ready: false }, blue: { dev: b.ws._dev, name: b.name, ready: false } },
    get playerCount() {
      return (this.slots.red ? 1 : 0) + (this.slots.blue ? 1 : 0);
    },
  };
  a.ws._ctx = { room, team: 'red' };
  b.ws._ctx = { room, team: 'blue' };
  rooms.set(code, room);
  return room;
}

const tvSent = new Map(); // tv ws -> last venue_tv message
const venue = new Venue({
  dir: null,
  now: () => clock,
  send: (ws, msg) => {
    if (msg.type === 'venue') sent.set(ws, msg);
    else if (msg.type === 'venue_tv') tvSent.set(ws, msg);
    else notes.push({ ws, msg });
  },
  spectate: (ws, room) => {
    ws._spectating = room;
  },
  seatOf,
  createRoom: fakeRoom,
  getRoom: (code) => rooms.get(code) || null,
  closeRoom: (room) => {
    rooms.delete(room.code);
  },
});
const flush = () => venue.broadcast();

/** Finish a room's match: red ga, blue gb, penalties / quit as given; the players leave the room. */
function finish(room, ga, gb, { so = null, quit = null } = {}) {
  room.status = 'fulltime';
  const winner = quit ? (quit === 'red' ? 'blue' : 'red') : ga !== gb ? (ga > gb ? 'red' : 'blue') : so;
  venue.onResult(room, { quit, score: { red: ga, blue: gb }, shootout: so, winner });
  rooms.delete(room.code);
}
const roomOf = (ws) => seatOf(ws)?.room || null;

// --- the link
const stranger = mkWs('X');
venue.join(stranger, 'WRONGTOKEN12', 'Obcy');
ok(!venue.isMember(stranger), 'a wrong token does not get in');
const token = venue.s.token;
ok(/^[A-Z2-9]{12}$/.test(token), 'a 12-character token');

// closed: members see "closed"
const P = ['A', 'B', 'C', 'D', 'E'].map((d) => mkWs(d));
const names = { A: 'Ala', B: 'Bartek', C: 'Celina', D: 'Darek', E: 'Ewa' };
for (const ws of P) venue.join(ws, token, names[ws._dev]);
flush();
ok(sent.get(P[0]).open === false, 'closed Strefa: the closed screen');
venue.queue(P[0], true);
ok(!venue.members.get(P[0]).queuedAt, 'no queue while closed');

venue.open();
flush();
ok(sent.get(P[0]).open === true && sent.get(P[0]).people.length === 5, 'open: everyone sees the five present');
ok(/^[A-Z2-9]{4}$/.test(sent.get(P[0]).code), 'a personal 4-character code');

// --- Szukam rywala: A and B paired for the table
venue.queue(P[0], true);
venue.queue(P[1], true);
let r = roomOf(P[0]);
ok(r && r === roomOf(P[1]) && r.venue.kind === 'league' && r.venue.locked, 'A and B paired into a counted, locked room');
finish(r, 3, 1); // A beats B
ok(venue.s.games.length === 1, 'the win counted');

// rematch-like second and third game between A and B: only 2 count
venue.queue(P[0], true);
venue.queue(P[1], true);
r = roomOf(P[0]);
ok(r.venue.kind === 'league', 'second A–B game still counts');
finish(r, 1, 1, { so: 'blue' }); // B wins on penalties
venue.queue(P[0], true);
venue.queue(P[1], true);
ok(!roomOf(P[0]), 'A and B (counted games used up) wait for someone new first');
clock += VENUE_RULES.FRIENDLY_AFTER_MS + 1;
venue.tick();
r = roomOf(P[0]);
ok(r && r.venue.kind === 'friendly' && !r.venue.locked, 'after a while a third A–B game: a friendly');
finish(r, 5, 0);
ok(venue.s.games.length === 2, 'the friendly did not count');

// A waiting with B and C: A is paired with C (A–B used up)
venue.queue(P[0], true);
clock += 10;
venue.queue(P[1], true);
clock += 10;
venue.queue(P[2], true);
ok(roomOf(P[0]) && roomOf(P[0]) === roomOf(P[2]), 'A goes with C, not with B again');
ok(!roomOf(P[1]) && venue.members.get(P[1]).queuedAt, 'B keeps waiting');
finish(roomOf(P[0]), 2, 0); // A beats C
venue.queue(P[1], true);
ok(!roomOf(P[1]), 'B still waiting alone');
venue.queue(P[1], false);

// walkover: D leaves against E -> D a loss, E nothing
venue.queue(P[3], true);
venue.queue(P[4], true);
r = roomOf(P[3]);
finish(r, 0, 3, { quit: 'red' }); // D (red) walked out
let tab = venue.table();
const row = (d) => tab.find((x) => x.dev === d);
ok(row('D').n === 1 && row('D').l === 1 && row('D').pts === 0, 'the one who left: a loss');
ok(!row('E'), 'the walkover winner gets nothing');

// points: A 3 + 1 (pens loss) + 3 = 7 in 3 games; B 0 + 2 = 2
ok(row('A').pts === VENUE_RULES.WIN * 2 + VENUE_RULES.SO_LOSS && row('A').n === 3 && row('A').eligible, 'A: 7 points from 3 games, qualified');
ok(row('B').pts === VENUE_RULES.SO_WIN && !row('B').eligible, 'B: 2 points from 2 games, not yet qualified');
ok(tab[0].dev === 'A' && tab[0].pos === 1, 'A tops the table');
ok(row('B').pos === null, 'no place before 3 games');

// challenges: friendlies, declined
venue.challenge(P[1], venue.members.get(P[2]).id);
flush();
ok(sent.get(P[2]).incoming.length === 1 && sent.get(P[2]).incoming[0].name === 'Bartek', 'C sees the challenge from B');
venue.answer(P[2], venue.members.get(P[1]).id, false);
ok(notes.some((n) => n.ws === P[1] && n.msg.key === 'declined'), 'B told: declined');
venue.challenge(P[1], venue.members.get(P[2]).id);
venue.answer(P[2], venue.members.get(P[1]).id, true);
r = roomOf(P[1]);
ok(r && r.venue.kind === 'friendly', 'an accepted challenge is a friendly');
finish(r, 9, 0);
ok(!venue.table().find((x) => x.dev === 'B' && x.n > 2), 'the friendly did not count for B');
// challenge expiry
venue.challenge(P[1], venue.members.get(P[2]).id);
clock += VENUE_RULES.CHALLENGE_MS + 1;
venue.tick();
ok(!venue.members.get(P[1]).challengeTo, 'a challenge runs out');

// the rival walks out of the dressing room: the one left goes back to the Strefa
venue.queue(P[3], true);
venue.queue(P[4], true);
r = roomOf(P[3]);
r.slots.blue = null;
P[4]._ctx = null;
venue.tick();
ok(!rooms.has(r.code), 'a half-empty Strefa room is closed');

// --- fill the table so that 5 are eligible
const play = (i, j, ga, gb, opts) => {
  venue.queue(P[i], true);
  venue.queue(P[j], true);
  const room = roomOf(P[i]);
  ok(room && room === roomOf(P[j]), `pair ${names[P[i]._dev]}–${names[P[j]._dev]}`);
  finish(room, ga, gb, opts);
};
play(1, 2, 1, 0); // B beats C
play(1, 3, 2, 0); // B beats D
play(2, 3, 1, 0); // C beats D
play(2, 4, 0, 1); // E beats C
play(3, 4, 2, 2, { so: 'red' }); // D wins pens vs E
play(4, 0, 1, 0); // E beats A
play(4, 1, 3, 3, { so: 'blue' }); // B pens vs E
tab = venue.table();
ok(tab.filter((x) => x.eligible).length === 5, 'five qualified');
// best 6 only: give A 6 more wins (vs B..E, max 2 each) and check the cap
play(0, 2, 1, 0); // A–C (2nd counted)
play(0, 3, 1, 0);
play(0, 3, 1, 0);
play(0, 4, 1, 0); // A–E (2nd)
tab = venue.table();
const a = tab.find((x) => x.dev === 'A');
ok(a.n === 8 && a.pts === 6 * VENUE_RULES.WIN, `A: only the best 6 count (${a.pts} from ${a.n})`);

// --- the cup
const order = tab.filter((x) => x.eligible).map((x) => x.dev);
const res = venue.startCup(() => 0.3);
ok(res.ok && venue.s.phase === 'cup', 'cup drawn');
const seeds = venue.s.cup.seeds;
ok(seeds.length === 4 && seeds.every((d) => order.slice(0, 4).includes(d)), 'the top 4 drawn');
ok(!seeds.includes(order[4]), 'the fifth is out');
const fifth = P.find((w) => w._dev === order[4]);
venue.queue(fifth, true);
// a cup player cannot look for a friendly
const s0 = P.find((w) => w._dev === seeds[0]);
venue.queue(s0, true);
ok(!venue.members.get(s0).queuedAt, 'a cup player cannot queue');
// the TV: a wrong token is turned away, the right one gets the board
const tv = mkWs('TV');
ok(!venue.tvJoin(tv, 'WRONG') && tvSent.get(tv).ok === false, 'TV: a wrong token refused');
ok(venue.tvJoin(tv, venue.s.tv) && tvSent.get(tv).ok && tvSent.get(tv).cup?.ties.length === 4, 'TV: the board with the bracket');
// one match at a time: semifinal 1 seated, semifinal 2 waits
venue.tick();
const sf1 = venue.s.cup.ties.sf1;
const sf2 = venue.s.cup.ties.sf2;
ok(sf1.status === 'room' && sf2.status === 'wait' && sf2.a && sf2.b, 'semifinal 1 seated, semifinal 2 waits its turn');
const sfRoom1 = rooms.get(sf1.roomCode);
ok(sfRoom1.venue.kind === 'cup' && sfRoom1.venue.tie === 'sf1' && sfRoom1.slots.red.dev === sf1.a, 'semifinal 1: a is red');
ok(tv._spectating === sfRoom1, 'the TV watches semifinal 1');
flush();
ok(sent.get(s0).myTie && sent.get(s0).myTie.id === 'sf1', 'the player sees his semifinal');
const sf2Ws = P.find((w) => w._dev === sf2.a);
ok(!sent.get(sf2Ws).myTie && sent.get(sf2Ws).myNext?.id === 'sf2', 'a semifinal 2 player: up next');
ok(tvSent.get(tv).current?.id === 'sf1' && tvSent.get(tv).current.a === names[sf1.a], 'TV: the current match');
// a league result now does not count
const gamesBefore = venue.s.games.length;
// semifinal 1: level, a wins on penalties
finish(sfRoom1, 1, 1, { so: 'red' });
ok(sf1.status === 'done' && sf1.winner === 'a' && sf1.so === 'a', 'semifinal 1: a through on penalties');
ok(sf2.status === 'called' && venue.s.cup.ties.final.status === 'wait', 'semifinal 2 called, the final waits');
// semifinal 2: room never gets ready -> one ready, CALL_MS later: walkover
venue.tick();
ok(sf2.status === 'room', 'semifinal 2 seated');
const sfRoom2 = rooms.get(sf2.roomCode);
ok(tv._spectating === sfRoom2, 'the TV moves on to semifinal 2');
sfRoom2.slots.blue.ready = true;
const sf2Loser = P.find((w) => w._dev === sf2.a);
venue.leave(sf2Loser); // went home: the third-place match will not see him
clock += VENUE_RULES.CALL_MS + 1000;
venue.tick();
ok(sf2.status === 'done' && sf2.winner === 'b' && sf2.wo === 'a', 'semifinal 2: the ready one wins by walkover');
ok(!rooms.has(sfRoom2.code), 'the dead room closed');
const fin = venue.s.cup.ties.final;
const thr = venue.s.cup.ties.third;
ok(thr.status === 'called' && thr.a === sf1.b && thr.b === sf2.a, 'third place first: the two losers');
ok(fin.status === 'wait' && fin.a === sf1.a && fin.b === sf2.b, 'the final: the two winners, after the third-place match');
ok(venue.s.games.length === gamesBefore, 'cup games stay off the table');
clock += VENUE_RULES.CALL_MS + 1000;
venue.tick();
ok(thr.status === 'done' && thr.winner === 'a', 'third place: no-show walkover');
venue.tick();
ok(fin.status === 'room', 'the final seated');
const finRoom = rooms.get(fin.roomCode);
ok(tv._spectating === finRoom, 'the TV shows the final');
finish(finRoom, 0, 2);
ok(fin.status === 'done' && fin.winner === 'b' && venue.s.phase === 'done', 'final played, cup over');
flush();
const champWs = P.find((w) => w._dev === fin.b);
ok(sent.get(champWs).cup.meChampion === true && sent.get(champWs).cup.champion === names[fin.b], 'the champion sees it');
ok(sent.get(champWs).cup.second === names[fin.a], 'second place named');
ok(tvSent.get(tv).cup.champion === names[fin.b] && tvSent.get(tv).cup.meChampion === false, 'TV: the champion');
venue.tvLeave(tv);
ok(!venue.tvs.size, 'TV gone');

// admin: replay and walkover
ok(venue.replay('final').ok && fin.status === 'called' && venue.s.phase === 'cup', 'replay the final');
ok(venue.walkover('final', 'a').ok && fin.winner === 'a' && venue.s.phase === 'done', 'walkover by the admin');
ok(!venue.walkover('nope', 'a').ok, 'unknown tie refused');

// undo a league game
const g0 = venue.s.games[0].id;
ok(venue.undoGame(g0).ok && !venue.s.games.some((g) => g.id === g0), 'a league game taken off');

// close: the closed screen; reopen: a new evening
venue.close();
flush();
const still = P.find((w) => venue.isMember(w));
ok(sent.get(still).open === false, 'closed again');
venue.open();
ok(venue.s.games.length === 0 && !venue.s.cup && venue.s.phase === 'league' && venue.s.token === token, 'a new evening, the same link');
venue.newToken();
ok(venue.s.token !== token, 'a new token');

// too few for a cup
ok(!venue.startCup().ok, 'no cup without qualified players');

// status for the admin
const st = venue.status();
ok(st.open && st.members === 4 && Array.isArray(st.table) && /^[A-Z2-9]{12}$/.test(st.tv), 'admin status');
const oldTv = venue.s.tv;
venue.newTvToken();
ok(venue.s.tv !== oldTv && venue.s.tv !== venue.s.token, 'a new TV token');

// ONLY THE STREFA: ordinary online play off for a tournament
{
  const { warsawTimeAt } = await import('../server/venue.js');
  // 2026-12-12 13:00 UTC = 14:00 in Warsaw (winter, +1 h); 2026-07-12 13:00 UTC = 15:00 (summer, +2 h)
  const winter = Date.UTC(2026, 11, 12, 13, 0);
  ok(warsawTimeAt('17:00', winter).at === Date.UTC(2026, 11, 12, 16, 0), '17:00 Warsaw in winter = 16:00 UTC');
  ok(warsawTimeAt('9:05', winter).at === Date.UTC(2026, 11, 13, 8, 5) && warsawTimeAt('9:05', winter).label === '09:05', 'a time already gone: tomorrow');
  ok(warsawTimeAt('17:00', Date.UTC(2026, 6, 12, 13, 0)).at === Date.UTC(2026, 6, 12, 15, 0), '17:00 Warsaw in summer = 15:00 UTC');
  ok(!warsawTimeAt('25:00', winter) && !warsawTimeAt('jutro', winter) && !warsawTimeAt('', winter), 'not a time');

  const changes = [];
  venue.onOnlineChange = (off) => changes.push(off);
  ok(venue.onlineOff() === null && venue.status().only === false, 'online play on by default');
  ok(!venue.setOnly(true, '99:99').ok && venue.onlineOff() === null, 'a bad time refused');
  clock = winter;
  ok(venue.setOnly(true, '17:15').ok, 'only on until 17:15');
  const off = venue.onlineOff();
  ok(off && off.until === '17:15' && off.place === 'R22' && changes.at(-1)?.until === '17:15', 'the others are told: until 17:15, R22');
  ok(venue.status().only === true && venue.status().onlyUntil === '17:15', 'admin status shows it');
  venue.open(); // a new evening keeps it (the order of open / only does not matter)
  ok(venue.onlineOff()?.until === '17:15', 'a new evening keeps only');
  clock = Date.UTC(2026, 11, 12, 16, 14);
  venue.tick();
  ok(venue.onlineOff() !== null, 'still off at 17:14');
  clock = Date.UTC(2026, 11, 12, 16, 15);
  venue.tick();
  ok(venue.onlineOff() === null && changes.at(-1) === null, 'back on by itself at 17:15');
  venue.setOnly(true);
  ok(venue.onlineOff()?.until === '' && venue.s.onlyUntilAt === 0, 'only on without a time');
  clock += 48 * 3600_000;
  venue.tick();
  ok(venue.onlineOff() !== null, 'without a time it stays off');
  venue.close();
  ok(venue.onlineOff() === null && changes.at(-1) === null, 'close switches it off');
  const n = changes.length;
  venue.setOnly(false);
  ok(changes.length === n, 'off when already off: nobody told again');
  venue.open({ only: true });
  ok(venue.onlineOff() !== null && venue.s.open, 'open --only');
  venue.setOnly(false);
}

// THE PLAN: the tournament runs itself (13.12.2026, Warsaw = UTC+1)
{
  const W = (h, mi = 0) => Date.UTC(2026, 11, 13, h - 1, mi); // Warsaw time on the day -> ms
  const offs = [];
  const v = new Venue({ dir: null, now: () => clock, send: () => {}, seatOf, createRoom: fakeRoom, getRoom: (c) => rooms.get(c) || null, closeRoom: (r) => rooms.delete(r.code), onOnlineChange: (o) => offs.push(o) });
  const quiet = console.log;
  console.log = () => {}; // the plan's log lines
  try {
    clock = W(13);
    ok(!v.setPlan('31.02', '14:00', '16:30', '17:00').ok, 'plan: a bad day');
    ok(!v.setPlan('2026-12-13', '14:00', '17:30', '17:00').ok, 'plan: times out of order');
    ok(!v.setPlan('2026-12-12', '14:00', '16:30', '17:00').ok, 'plan: already over');
    ok(!v.setPlan('2026-12-13', '14:00', '16:30').ok, 'plan: three times needed');
    ok(v.setPlan('13.12', '14:00', '16:30', '17:00').ok, 'plan set (13.12)');
    ok(v.s.plan.start === W(14) && v.s.plan.cup === W(16, 30) && v.s.plan.end === W(17), 'plan times in Warsaw time');
    ok(v.setPlan('dzis', '14:00', '16:30', '17:00').ok && v.s.plan.day === '2026-12-13', 'plan for today');
    const st = v.status().plan;
    ok(st && st.start === '14:00' && st.cup === '16:30' && st.end === '17:00' && !st.did.open, 'admin status shows the plan');

    // before START: a guest who scans the QR sees the hour; one Wi-Fi gets more connections; no restarts
    clock = W(11, 59);
    ok(!v.expectsCrowd(), '11:59: no crowd expected yet');
    clock = W(12, 0);
    ok(v.expectsCrowd(), '12:00 (2 h before START): the crowd is expected');
    const early = mkWs('early');
    v.join(early, v.s.token, 'Wcześniak');
    const closedView = v.viewFor(early, v.members.get(early));
    ok(closedView.open === false && closedView.opensAt === '14:00', 'the closed screen says: opens at 14:00');
    v.leave(early);
    // a test game played by hand before START does not reach the tournament
    v.open();
    v.s.games.push({ id: 'test', at: clock, a: 'x', b: 'y', ga: 1, gb: 0, so: null, wo: null });
    v.close();
    v.open();
    v.s.games.push({ id: 'warmup', at: clock, a: 'x', b: 'y', ga: 1, gb: 0, so: null, wo: null });
    ok(v.s.open, 'opened by hand before START (a warm-up)');
    ok(v.setPhoneOnly(false).ok && v.status().phoneOnly === false, 'phones off');
    ok(v.setPhoneOnly(true).ok && v.status().phoneOnly === true, 'phones on');
    clock = W(13, 59);
    v.tick();
    ok(v.onlineOff() === null, '13:59: nothing yet');
    clock = W(14);
    v.tick();
    ok(v.s.open && v.s.phase === 'league' && v.s.games.length === 0, '14:00: the Strefa opens a new evening (the warm-up game gone)');
    ok(v.s.phoneOnly === true, 'phones only carries into the new evening');
    ok(v.onlineOff()?.until === '17:00' && v.s.onlyUntilAt === W(17) && offs.at(-1)?.until === '17:00', '14:00: online play off until 17:00');

    // four players, three table games each
    const ws = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((d) => mkWs(d));
    ws.forEach((w, i) => v.join(w, v.s.token, `Gracz${i + 1}`));
    let gid = 0;
    for (const [a, b] of [['p1', 'p2'], ['p3', 'p4'], ['p1', 'p3'], ['p2', 'p4'], ['p1', 'p4'], ['p2', 'p3']]) {
      v.s.games.push({ id: `g${++gid}`, at: clock, a, b, ga: 2, gb: 1, so: null, wo: null });
    }
    // a table game still being played at 16:30 (p5 – p6 picked their squads)
    v.queue(ws[4], true);
    v.queue(ws[5], true);
    const busyRoom = seatOf(ws[4])?.room;
    ok(busyRoom?.venue.kind === 'league', 'a table game in a room');
    busyRoom.status = 'playing';

    clock = W(16, 30);
    v.tick();
    ok(v.s.phase === 'league' && !v.s.plan.did.cup, '16:30: the draw waits for the table game still on');
    const waitView = v.viewFor(ws[0], v.members.get(ws[0]));
    ok(waitView.cupSoon === true && waitView.phoneOnly === true, 'the phones are told: the draw is coming, new games are friendlies');
    v.queue(ws[2], true);
    v.queue(ws[3], true);
    ok(seatOf(ws[2])?.room?.venue.kind === 'friendly', 'while it waits, new pairs play friendlies');
    rooms.delete(seatOf(ws[2]).room.code);
    busyRoom.status = 'fulltime';
    clock = W(16, 32);
    v.tick();
    ok(v.s.phase === 'cup' && v.s.plan.did.cup && v.s.cup.ties.sf1 && v.s.cup.ties.final, '16:32: the table game over, the cup is drawn');
    rooms.delete(busyRoom.code);

    clock = W(17);
    v.tick();
    ok(v.onlineOff() === null && v.s.plan.did.end && offs.at(-1) === null, '17:00: online play back on');
    ok(v.s.open, '17:00: the Strefa stays open while the cup is played');
    clock = W(17, 10);
    for (const id of ['sf1', 'sf2', 'third', 'final']) ok(v.walkover(id, 'a').ok, `cup ${id} settled`);
    ok(v.s.phase === 'done', 'the cup is over at 17:10');
    clock = W(17, 39);
    v.tick();
    ok(v.s.open, '17:39: the champion still on the screens');
    clock = W(17, 40);
    v.tick();
    ok(!v.s.open && v.s.plan.did.close, '17:40: the Strefa closes by itself (30 min after the final)');
    ok(!v.expectsCrowd(), 'closed by the plan: no crowd any more (restarts and the address limit back to normal)');
    const lateView = v.viewFor(ws[0], v.members.get(ws[0]));
    ok(lateView.open === false && !lateView.opensAt, 'the closed screen after the evening: no hour');
    clock = W(18);
    v.tick();
    ok(!v.s.open, 'and stays closed');

    // too few players at CUP time: tried again until someone qualifies; nobody: nothing, the end still comes
    const v2 = new Venue({ dir: null, now: () => clock, send: () => {}, seatOf, createRoom: fakeRoom, getRoom: (c) => rooms.get(c) || null, closeRoom: (r) => rooms.delete(r.code) });
    clock = W(15);
    ok(v2.setPlan('2026-12-13', '14:00', '16:30', '17:00').ok, 'a plan set after its start');
    v2.tick();
    ok(v2.s.open && v2.onlineOff()?.until === '17:00', 'it opens at once');
    clock = W(16, 31);
    v2.tick();
    ok(v2.s.phase === 'league' && v2.s.plan.cupErr && !v2.s.plan.did.cup, 'too few for the cup: not drawn, the reason kept');
    clock = W(17);
    v2.tick();
    ok(v2.onlineOff() === null, 'the end comes anyway');
    clock = W(17, 30);
    v2.tick();
    ok(!v2.s.open, 'closed 30 min after the end (no cup)');
    v2.dispose();
    ok(v.clearPlan().ok && v.s.plan === null, 'plan off');
    v.dispose();
  } finally {
    console.log = quiet;
  }
}

// THE SERVER'S PLAYER LIMIT: 3 pitches (6 players); the rest wait in line, a finished match frees its pitch
{
  rooms.clear();
  const LIMIT = 6;
  const closed = [];
  const playing = () => [...rooms.values()].reduce((n, r) => n + (r.status === 'fulltime' ? 0 : r.playerCount), 0);
  const v = new Venue({
    dir: null,
    now: () => clock,
    send: (ws, msg) => {
      if (msg.type === 'venue_note') notes.push({ ws, msg });
    },
    seatOf,
    createRoom: (a, b, info) => Object.assign(fakeRoom(a, b, info), { createdAt: clock }),
    getRoom: (c) => rooms.get(c) || null,
    closeRoom: (r, reason) => {
      closed.push({ code: r.code, reason });
      for (const team of ['red', 'blue']) {
        const w = [...v.members.keys()].find((x) => x._ctx?.room === r && x._ctx.team === team);
        if (w) w._ctx = null;
      }
      rooms.delete(r.code);
    },
    canSeat: (reserve = 0) => playing() + 2 + reserve <= LIMIT,
  });
  clock = Date.UTC(2026, 11, 13, 14, 0);
  v.open();
  const ws = Array.from({ length: 10 }, (_, i) => mkWs(`c${i}`));
  ws.forEach((w, i) => v.join(w, v.s.token, `C${i}`));
  ws.forEach((w) => {
    clock += 10;
    v.queue(w, true);
  });
  ok(rooms.size === 3 && playing() === 6, 'the limit: 3 pitches taken, no more');
  ok(v.full === true, 'the Strefa knows every pitch is taken');
  const waiting = ws.filter((w) => !seatOf(w));
  ok(waiting.length === 4, 'four wait for a pitch');
  const positions = waiting.map((w) => v.viewFor(w, v.members.get(w)).me.waitPos);
  ok(positions.join(',') === '1,2,3,4', `their places in the line: ${positions.join(',')}`);
  ok(v.viewFor(waiting[0], v.members.get(waiting[0])).full === true, 'the phones are told: every pitch taken');
  // a challenge answered while full: both told to wait
  const [x, y] = waiting;
  v.queue(x, false);
  v.queue(y, false);
  v.challenge(x, v.members.get(y).id);
  notes.length = 0;
  v.answer(y, v.members.get(x).id, true);
  ok(!seatOf(x) && !seatOf(y) && notes.filter((n) => n.msg.key === 'full').length === 2, 'a friendly challenge waits too (both told)');
  v.queue(x, true);
  v.queue(y, true);
  // a rematch-less finished match: the pitch is free at once for the line, the room goes 60 s later
  const first = [...rooms.values()][0];
  first.status = 'fulltime';
  v.tick();
  ok(rooms.size === 4 && playing() === 6, 'the summary screen does not hold the pitch: the next pair plays');
  clock += 61_000;
  v.tick();
  ok(closed.some((c) => c.code === first.code && c.reason === 'done'), '60 s after the whistle the finished room closes');
  // a pair that sits in the dressing room for over 3 min while others wait
  const lobbyRoom = [...rooms.values()].find((r) => r.status === 'lobby' && r.code !== first.code);
  clock += VENUE_RULES.CALL_MS + 1000;
  v.tick();
  ok(closed.some((c) => c.code === lobbyRoom.code && c.reason === 'idle'), 'a pair idle in the dressing room gives the pitch up');
  // nobody waiting: nothing is closed
  for (const w of ws) v.queue(w, false);
  v.tick();
  ok(v.full === false, 'no line: not full');
  const n = closed.length;
  for (const r of rooms.values()) r.createdAt = clock - 10 * 60_000;
  v.tick();
  ok(closed.length === n, 'no line: nobody is hurried out of the dressing room');
  // a long evening: the viewer's own line is always in the lists
  for (let i = 0; i < 90; i++) v.join(mkWs(`many${i}`), v.s.token, `M${i}`);
  const last = mkWs('zz-last');
  v.join(last, v.s.token, 'Ostatni');
  const lv = v.viewFor(last, v.members.get(last));
  ok(lv.people.length === 81 && lv.people.some((p) => p.me), 'the 101st guest still sees himself in the list');
  v.dispose();
}

console.log(`venue: ${checks} checks ok`);
