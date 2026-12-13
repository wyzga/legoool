// ROZWAŁKA ONLINE (server/room.js, server/index.js): the mode on the authoritative server.
//   room      a quick room keeps its queue's mode; in a private room the host switches it (both pages must know
//             the mode: mh); the match is played with the fixed settings (2 x 2 min, golden goal, no penalties)
//   match     whole matches through the room's own loop on a fake clock, both players pressing at random:
//             every snapshot carries the mode's state (walls as '1' / '0' strings), 4 a side on the pitch (5 with
//             a clone), none of the normal match's sequences (super shot, scuffle, VAR, duels), it ends by itself
//   client    StateInterpolator reads the walls back and smooths the second ball between two snapshots
//   old page  a page that does not know the mode cannot join / watch such a room, nor be switched into it
//   e2e       a throwaway local server: two queues in one (ROZWAŁKA players meet only each other), an old page
//             refused, a quick ROZWAŁKA walked out of: a strike, but no RANKING change
//
//   node scripts/test_mayhem_online.mjs [matches=2] [--no-e2e]
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { MAYHEM } from '../src/game/mayhem.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const { MatchRoom, MAYHEM_ONLINE } = await import('../server/room.js');
const { StateInterpolator } = await import('../src/net/stateInterpolator.js');
const { WALL_BRICKS } = await import('../src/game/mayhem.js');

const MATCHES = Number(process.argv.find((a) => /^\d+$/.test(a))) || 2;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
const players = Array.isArray(roster) ? roster : roster.players;
const sock = (mh = true) => ({ readyState: 1, bufferedAmount: 0, _mh: mh, sent: [], send(m) { this.sent.push(m); } });
const msgs = (ws, type) => ws.sent.map((m) => JSON.parse(m)).filter((m) => !type || m.type === type);
const last = (ws, type) => msgs(ws, type).pop();

// ---- the room: modes and who may sit in
{
  const q = new MatchRoom({ code: 'MQ1', roster: players, isQuickMatch: true, mayhem: true });
  const a = sock();
  const b = sock();
  q.addPlayer({ ws: a, name: 'Ala' });
  q.addPlayer({ ws: b, name: 'Bartek' });
  ok(q.getLobbySnapshot().settings.mayhem === true && q.getLobbySnapshot().isQuickMatch, 'a quick ROZWAŁKA room says so in its lobby');
  q.updateLobby('red', { mayhem: false });
  ok(q.settings.mayhem === true, '...and its host cannot switch the mode');
  q.dispose();

  const n = new MatchRoom({ code: 'MQ2', roster: players, isQuickMatch: true });
  n.addPlayer({ ws: sock(), name: 'Ala' });
  n.updateLobby('red', { mayhem: true });
  ok(n.settings.mayhem === false, 'a normal quick room cannot be switched to ROZWAŁKA');
  n.dispose();

  const r = new MatchRoom({ code: 'MR1', roster: players });
  const host = sock();
  const guest = sock();
  r.addPlayer({ ws: host, name: 'Ala' });
  r.addPlayer({ ws: guest, name: 'Bartek' });
  ok(r.settings.mayhem === false, 'a private room starts as the normal match');
  r.updateLobby('blue', { mayhem: true });
  ok(r.settings.mayhem === false, 'the guest cannot switch the mode');
  r.updateLobby('blue', { ready: true });
  r.updateLobby('red', { mayhem: true });
  ok(r.settings.mayhem === true && last(host, 'lobby').lobby.settings.mayhem === true, 'the host switches ROZWAŁKA on, both see it');
  ok(r.slots.blue.ready === false, '...and a "ready" given for the other mode is taken back');
  r.updateLobby('red', { mayhem: false });
  ok(r.settings.mayhem === false, '...and off again');
  r.dispose();

  // four places to choose (4 na 4): the two who sit out are drawn by the server, the armband stays on the pitch
  {
    const p = new MatchRoom({ code: 'MR3', roster: players, mayhem: true });
    p.addPlayer({ ws: sock(), name: 'Ala' });
    p.addPlayer({ ws: sock(), name: 'Bartek' });
    const six = p.slots.red.slugs.slice(0, 6);
    const plays = (i) => MAYHEM.SLOTS.includes(i);
    p.updateLobby('red', { squad: six.map((slug) => ({ slug })), picked: six.map((_, i) => plays(i)), captain: six[1] });
    ok(p.slots.red.picked.every((v, i) => v === plays(i)), 'a ROZWAŁKA lobby: the four who play are chosen, the two who sit out are not');
    ok(plays(p._captainSlot('red')), '...the armband never goes to one who sits out (asked for slot 1, got ' + p._captainSlot('red') + ')');
    p.updateLobby('red', { ready: true });
    p.updateLobby('blue', { ready: true });
    const got = p.slots.red.slugs;
    ok(p.slots.red.picked.every(Boolean) && new Set(got).size === 6, '...at ready-up the server draws the two who sit out, nobody twice');
    ok(MAYHEM.SLOTS.every((i) => got[i] === six[i]), '...and keeps the four the player chose');
    ok(plays(p._captainSlot('red')) && plays(p._captainSlot('blue')), '...both captains are on the pitch');
    p.dispose();
  }

  const o = new MatchRoom({ code: 'MR2', roster: players });
  const h2 = sock();
  const old = sock(false);
  o.addPlayer({ ws: h2, name: 'Ala' });
  o.addPlayer({ ws: old, name: 'Stary' });
  o.updateLobby('red', { mayhem: true });
  ok(o.settings.mayhem === false && last(h2, 'error')?.code === 'RIVAL_OLD', 'a rival on an old page: the switch is refused, the host is told why');
  ok(!msgs(old, 'error').length, '...the old page hears nothing of it');
  o.dispose();

  const v = new MatchRoom({ code: 'MV1', roster: players, mayhem: true, venue: { kind: 'league', locked: true } });
  ok(v.settings.mayhem === false, 'a Strefa room is never ROZWAŁKA');
  v.dispose();
}

// ---- whole matches through the room's loop, on a fake clock
const realNow = Date.now;
function playMatch(i, { mayhem }) {
  let clock = 1_700_000_000_000 + i * 10_000_000;
  Date.now = () => clock;
  let result = null;
  const room = new MatchRoom({ code: `MM${i}`, roster: players, isQuickMatch: true, mayhem, onResult: (r) => (result = r) });
  const a = sock();
  const b = sock();
  const tv = sock();
  const oldTv = sock(false);
  room.addPlayer({ ws: a, name: 'Ala' });
  room.addPlayer({ ws: b, name: 'Bartek' });
  room.addSpectator(tv, { watcher: true });
  room.addSpectator(oldTv, { watcher: true });
  room.updateLobby('red', { ready: true });
  room.updateLobby('blue', { ready: true });
  room._stopLoop(); // (the countdown's and the match's timers: this test steps the room itself)
  room._beginMatch();
  room._stopLoop();
  const out = { room, a, b, tv, oldTv, states: 0, bytes: 0, maxBytes: 0, errors: [], types: new Set(), ticks: 0, clones: 0, maxOn: 0, minOn: 99 };
  let seen = 0;
  const rnd = (n) => Math.floor(Math.random() * n);
  const pkt = () => {
    const ang = Math.random() * Math.PI * 2;
    const mag = Math.random() < 0.85 ? 1 : 0;
    return { mx: Math.cos(ang) * mag, mz: Math.sin(ang) * mag, mag, hold: Math.random() < 0.5 ? 1 << rnd(7) : 0, edge: Math.random() < 0.35 ? 1 << rnd(8) : 0 };
  };
  let held = { red: pkt(), blue: pkt() };
  while (room.status === 'playing' && out.ticks < 60 * 60 * 12) {
    clock += 1000 / 60;
    out.ticks++;
    if (out.ticks % 12 === 0) held = { red: pkt(), blue: pkt() };
    if (out.ticks % 3 === 0) {
      room.applyInput('red', held.red);
      room.applyInput('blue', held.blue);
      held.red.edge = 0;
      held.blue.edge = 0;
    }
    try {
      room._tickLoop();
    } catch (err) {
      out.errors.push(String(err?.stack || err).slice(0, 600));
      break;
    }
    for (; seen < a.sent.length; seen++) {
      const raw = a.sent[seen];
      const m = JSON.parse(raw);
      if (m.type !== 'state') continue;
      out.states++;
      out.bytes += raw.length;
      out.maxBytes = Math.max(out.maxBytes, raw.length);
      for (const e of m.e || []) out.types.add(e.type);
      const s = m.s;
      if (mayhem) {
        const w = s.mayhem?.walls;
        if (!w || typeof w.red !== 'string' || w.red.length !== WALL_BRICKS.length || !/^[01]+$/.test(w.red + w.blue)) out.errors.push(`tick ${s.tick}: walls ${JSON.stringify(w)?.slice(0, 80)}`);
        if (raw.includes('null,null') || /"(x|y|z|t|left|age)":null/.test(raw)) out.errors.push(`tick ${s.tick}: a null number on the wire`);
        const on = s.players.filter((p) => !p.sentOff && !p.hidden);
        const perTeam = (team) => on.filter((p) => p.team === team).length;
        const cl = s.mayhem?.clone ? 1 : 0;
        if (cl) out.clones++;
        out.maxOn = Math.max(out.maxOn, on.length);
        out.minOn = Math.min(out.minOn, on.length);
        if (s.phase === 'playing' && (perTeam('red') < 4 || perTeam('blue') < 4 || on.length !== 8 + cl)) out.errors.push(`tick ${s.tick}: ${perTeam('red')} + ${perTeam('blue')} on the pitch (clone ${cl})`);
        if (s.super?.seq || s.scuffle || s.duel) out.errors.push(`tick ${s.tick}: a normal-match sequence in ROZWAŁKA`);
      } else if ('mayhem' in s) out.errors.push(`tick ${s.tick}: mayhem state in a normal match`);
    }
    if (out.errors.length > 5) break;
  }
  out.result = result;
  out.start = last(a, 'match_start');
  out.final = msgs(a, 'state').pop()?.s || null;
  out.complete = msgs(a, 'state').some((m) => (m.e || []).some((e) => e.type === 'match_complete'));
  Date.now = realNow;
  return out;
}

{
  let bytes = 0;
  let states = 0;
  let maxBytes = 0;
  const all = new Set();
  for (let i = 0; i < MATCHES; i++) {
    const m = playMatch(i, { mayhem: true });
    for (const t of m.types) all.add(t);
    bytes += m.bytes;
    states += m.states;
    maxBytes = Math.max(maxBytes, m.maxBytes);
    const st = m.start?.settings || {};
    ok(m.errors.length === 0, `match ${i + 1}: ${m.states} snapshots, every one sound${m.errors.length ? `: ${m.errors.slice(0, 3).join(' | ')}` : ''}`);
    ok(st.mayhem === true && st.halfDurationSec === MAYHEM_ONLINE.halfDurationSec && st.goldenGoal === true && st.shootout === false && st.weather === 'rain' && st.daytime === 'night', `match ${i + 1}: started with ROZWAŁKA's fixed settings`);
    ok(m.start?.state?.mayhem?.walls?.red === '1'.repeat(WALL_BRICKS.length) && m.start.state.players.length === 12, `match ${i + 1}: the first state has both walls whole and all twelve players (four hidden)`);
    ok(m.complete && m.final?.phase === 'fulltime' && m.room.status === 'fulltime', `match ${i + 1}: played to the final whistle (${m.final?.score?.red}:${m.final?.score?.blue}, ${Math.round(m.ticks / 60)} s)`);
    ok(m.result && m.result.quit === null && m.result.room.mayhemOn === true, `match ${i + 1}: the result is reported, as a ROZWAŁKA`);
    ok(msgs(m.tv, 'match_start').length === 1 && msgs(m.tv, 'state').length > 100, `match ${i + 1}: a watcher on a new page follows it`);
    ok(msgs(m.oldTv, 'spectate_end').length === 1 && msgs(m.oldTv, 'match_start').length === 0 && msgs(m.oldTv, 'state').length === 0, `match ${i + 1}: a watcher on an old page is shown out before it starts`);
    if (m.clones) ok(m.maxOn === 9, `match ${i + 1}: a clone made it nine on the pitch (${m.clones} snapshots)`);
    m.room.dispose();
  }
  const bad = [...all].filter((t) => /^(super_|hyper_|scuffle|duel_|line_clear|var_)/.test(t));
  ok(bad.length === 0, `no super shot / scuffle / VAR / duel events${bad.length ? `: ${bad.join(', ')}` : ''}`);
  const mh = [...all].filter((t) => t.startsWith('mayhem_'));
  ok(mh.includes('mayhem_crate') && mh.includes('mayhem_wall'), `the mode's events go out with the snapshots (${mh.length} kinds: ${mh.slice(0, 8).join(', ')}…)`);
  ok(states > 0 && bytes / states < 12000, `a snapshot is ${Math.round(bytes / states)} bytes on average (largest ${maxBytes})`);

  const n = playMatch(50, { mayhem: false });
  ok(n.errors.length === 0 && n.start?.settings?.mayhem === false && !('mayhem' in (n.start?.state || {})), `a normal quick match is untouched (${n.states} snapshots, ${Math.round(n.bytes / Math.max(1, n.states))} bytes each)${n.errors.length ? `: ${n.errors[0]}` : ''}`);
  ok(n.result?.room.mayhemOn === false && msgs(n.oldTv, 'match_start').length === 1, '...and an old page may watch it');
  n.room.dispose();
}

// ---- the client's side of a snapshot
{
  const interp = new StateInterpolator();
  interp.reset({ myTeam: 'blue' });
  const base = (x, walls) => ({
    phase: 'playing',
    half: 1,
    ball: { pos: { x: 0, y: 0.4, z: 0 }, vel: { x: 0, y: 0, z: 0 } },
    players: [],
    mayhem: {
      walls: { red: walls, blue: '1'.repeat(WALL_BRICKS.length) },
      crates: [{ id: 4, kind: 'bomb', x: 1, z: 2, age: x / 10, life: 16 }],
      zones: [],
      rubble: [],
      tornado: { id: 9, phase: 'roam', t: 1, x, z: -x, hold: 0 },
      dragon: null,
      extraBall: { id: 7, pos: { x, y: 2, z: 0 }, vel: { x: 10, y: 0, z: 0 }, left: 9, total: 14, team: 'red' },
    },
  });
  const w0 = '0' + '1'.repeat(WALL_BRICKS.length - 1);
  interp.push(base(0, w0), 1000);
  interp.push(base(4, w0), 1040);
  const mid = interp.sample(1020 + 55);
  const w = mid?.mayhem?.walls?.red;
  ok(w && typeof w !== 'string' && w.length === WALL_BRICKS.length && w[0] === 0 && w[1] === 1, 'the walls come back as bricks (0 / 1 by index)');
  ok(Math.abs(mid.mayhem.extraBall.pos.x - 2) < 0.01, `the second ball is drawn between two snapshots (x ${mid.mayhem.extraBall.pos.x.toFixed(2)})`);
  ok(Math.abs(mid.mayhem.tornado.x - 2) < 0.01 && Math.abs(mid.mayhem.tornado.z + 2) < 0.01, '...the tornado too');
  ok(Math.abs(mid.mayhem.crates[0].age - 0.2) < 0.01, '...and a falling crate');
  ok(mid.myTeam === 'blue' && mid.online === true, '(the rest of the state as before)');
  interp.push({ phase: 'playing', half: 1, ball: { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } }, players: [] }, 1080);
  ok(interp.sample(1080 + 55 + 1)?.mayhem == null, 'a normal match has no such state');
}

// ---- end to end on a throwaway server
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function e2e() {
  let WebSocket;
  try {
    ({ WebSocket } = await import('ws'));
  } catch {
    console.log('SKIP end to end (no ws package)');
    return;
  }
  const port = await freePort();
  const stateDir = mkdtempSync(join(tmpdir(), 'hwg-mayhem-test-'));
  const serverPath = fileURLToPath(new URL('../server/index.js', import.meta.url));
  const proc = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', HWG_STATE_DIR: stateDir, STATE_DIRECTORY: stateDir, HWG_PICK_SEC: '60' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 100 && !/listening/.test(log); i++) await sleep(100);
    if (!/listening/.test(log)) {
      ok(false, `local server did not start: ${log.slice(-300)}`);
      return;
    }
    const open = () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        ws.msgs = [];
        ws.on('message', (m) => ws.msgs.push(JSON.parse(String(m))));
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
        ws.say = (o) => ws.send(JSON.stringify(o));
      });
    const waitFor = async (ws, pred, ms = 3000) => {
      for (let t = 0; t < ms; t += 25) {
        const m = ws.msgs.find(pred);
        if (m) return m;
        await sleep(25);
      }
      return null;
    };
    const hello = async (name, mh = true) => {
      const ws = await open();
      ws.say({ type: 'hello', name, ...(mh ? { mh: 1 } : {}) });
      return ws;
    };
    const [a, b, c, d, e, f] = await Promise.all([hello('Ala'), hello('Bartek'), hello('Celina'), hello('Darek'), hello('Ewa'), hello('Filip')]);
    ok((await waitFor(a, (m) => m.type === 'welcome'))?.mh === 1, 'e2e: the server says it runs ROZWAŁKA online');
    // the same controller and rating: paired at once when the mode agrees
    a.say({ type: 'quick_match', name: 'Ala', mode: 'mayhem', mh: 1, ctl: 'kb' });
    c.say({ type: 'quick_match', name: 'Celina', mh: 1, ctl: 'kb' });
    await sleep(700);
    ok(!a.msgs.some((m) => m.type === 'room_joined') && !c.msgs.some((m) => m.type === 'room_joined'), 'e2e: one waits for ROZWAŁKA, one for a normal match: they do not meet');
    e.say({ type: 'ping', t: 1 });
    ok((await waitFor(e, (m) => m.type === 'pong'))?.mq === 1, 'e2e: the others hear that somebody waits for a ROZWAŁKA rival');
    a.say({ type: 'ping', t: 1 });
    ok((await waitFor(a, (m) => m.type === 'pong'))?.mq === 0, '...the one waiting is not told about himself');
    const health = async () => (await fetch(`http://127.0.0.1:${port}/health`)).json();
    const h1 = await health();
    ok(h1.queue === 2 && h1.mayhem?.queue === 1 && h1.mayhem?.matches === 0, `e2e: /health counts the ROZWAŁKA queue apart (${JSON.stringify(h1.mayhem)}, queue ${h1.queue})`);
    b.say({ type: 'quick_match', name: 'Bartek', mode: 'mayhem', mh: 1, ctl: 'kb' });
    d.say({ type: 'quick_match', name: 'Darek', mh: 1, ctl: 'kb' });
    const ja = await waitFor(a, (m) => m.type === 'room_joined');
    const jb = await waitFor(b, (m) => m.type === 'room_joined');
    const jc = await waitFor(c, (m) => m.type === 'room_joined');
    const jd = await waitFor(d, (m) => m.type === 'room_joined');
    ok(ja && jb && ja.code === jb.code && ja.lobby.settings.mayhem === true && ja.quickMatch, 'e2e: the two ROZWAŁKA players get a ROZWAŁKA room');
    ok(jc && jd && jc.code === jd.code && jc.code !== ja?.code && jc.lobby.settings.mayhem === false, 'e2e: the two others get a normal one');
    // an old page asking for the mode (it cannot, but a crafted message could): the normal queue
    const oldPage = await hello('Stary', false);
    oldPage.say({ type: 'quick_match', name: 'Stary', mode: 'mayhem', ctl: 'kb' });
    e.say({ type: 'quick_match', name: 'Ewa', mode: 'mayhem', mh: 1, ctl: 'kb' });
    await sleep(700);
    ok(!e.msgs.some((m) => m.type === 'room_joined') && !oldPage.msgs.some((m) => m.type === 'room_joined'), 'e2e: a page that does not know the mode is never queued for it');
    e.say({ type: 'cancel_queue' });
    oldPage.close();

    // a private room: the host's switch, an old page at the door
    e.msgs.length = 0;
    e.say({ type: 'create_room', name: 'Ewa', mh: 1 });
    const je = await waitFor(e, (m) => m.type === 'room_joined');
    e.say({ type: 'update_lobby', mayhem: true });
    ok((await waitFor(e, (m) => m.type === 'lobby' && m.lobby.settings.mayhem === true)) != null, 'e2e: the host of a private room switches ROZWAŁKA on');
    const g = await open(); // (no hello: an old page)
    g.say({ type: 'join_room', code: je.code, name: 'Stary' });
    ok((await waitFor(g, (m) => m.type === 'error'))?.code === 'NEEDS_UPDATE', 'e2e: an old page cannot join it');
    g.msgs.length = 0;
    g.say({ type: 'watch_room', code: je.code, name: 'Stary' });
    ok((await waitFor(g, (m) => m.type === 'error'))?.code === 'NEEDS_UPDATE', '...nor watch it');
    f.msgs.length = 0;
    f.say({ type: 'join_room', code: je.code, name: 'Filip', mh: 1 });
    ok((await waitFor(f, (m) => m.type === 'room_joined'))?.lobby.settings.mayhem === true, 'e2e: a new page joins');

    // the quick ROZWAŁKA: played, one walks out -> a strike, no RANKING change
    a.say({ type: 'update_lobby', ready: true });
    b.say({ type: 'update_lobby', ready: true });
    const start = await waitFor(a, (m) => m.type === 'match_start', 6000);
    ok(start?.settings?.mayhem === true && typeof start?.state?.mayhem?.walls?.red === 'string', 'e2e: the match starts as ROZWAŁKA, its state in the first snapshot');
    const h2 = await health();
    ok(h2.mayhem?.matches === 1 && h2.activeMatches >= 1, `e2e: /health counts the ROZWAŁKA match under way (${JSON.stringify(h2.mayhem)} of ${h2.activeMatches})`);
    const book = (await (await fetch(`http://127.0.0.1:${port}/health?stats=1`)).json()).days.at(-1).on;
    ok(book.mayhem === 1 && book.mayhemPairs === 1 && book.pairs === 2, `e2e: the stats book has it too (kickoffs ${book.mayhem} of ${book.n}, pairs ${book.mayhemPairs} of ${book.pairs})`);
    const st = await waitFor(b, (m) => m.type === 'state' && m.s.mayhem && m.s.tick > 30, 4000);
    ok(Boolean(st), 'e2e: snapshots with the mode\'s state reach the rival');
    b.msgs = b.msgs.filter((m) => m.type !== 'record');
    a.say({ type: 'leave_room' });
    const forfeit = await waitFor(b, (m) => m.type === 'match_forfeit');
    ok(forfeit?.winner === 'blue', 'e2e: walking out of it is a walkover');
    const recB = await waitFor(b, (m) => m.type === 'record');
    ok(recB && recB.played === 1 && recB.done === 1 && recB.games === 0, `e2e: the one who stayed has a finished quick match, but no rated game (played ${recB?.played}, rated ${recB?.games}, elo ${recB?.elo})`);
    a.msgs.length = 0;
    a.say({ type: 'quick_match', name: 'Ala', mode: 'mayhem', mh: 1, ctl: 'kb' });
    const again = await waitFor(a, (m) => m.type === 'record' || m.type === 'queue_status' || m.type === 'error');
    const recA = a.msgs.find((m) => m.type === 'record');
    ok(again != null && (!recA || recA.games === 0), 'e2e: the one who walked out has no rated game either');
    for (const ws of [a, b, c, d, e, f, g]) ws.close();
    await sleep(150);
    ok(!/TypeError|ReferenceError|closed after an error/.test(log), `e2e: no error in the server's log${/TypeError|ReferenceError|closed after an error/.test(log) ? `: ${log.slice(-400)}` : ''}`);
  } finally {
    proc.kill();
    await sleep(200);
    try {
      rmSync(stateDir, { recursive: true, force: true });
    } catch {
      /* the folder is the system's to clean */
    }
  }
}

if (!process.argv.includes('--no-e2e')) await e2e();

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
