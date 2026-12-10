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

console.log(`venue: ${checks} checks ok`);
