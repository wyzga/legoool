// POWRÓT DO MECZU PO PRZEŁADOWANIU STRONY: a phone that dropped the page in the background (or a back
// gesture / a refresh) used to lose the match: the page said 'leave_room' on its way out (an instant walkover)
// or came back without its token (the walkover after the reconnect grace). Now the seat is kept in this tab's
// sessionStorage and the fresh page asks for it back (hello { resume }), getting the match under way.
//
//   - the client (src/net/onlineClient.js): the seat saved on room_joined / reconnected, cleared on leaving,
//     resumeSeat() sends hello { code, token, resume }, a failed resume is quiet, disconnect({ keepSeat }) sends
//     no leave_room
//   - end to end on a throwaway local server: a seat's line cut mid-match -> a new socket with resume gets
//     'reconnected' + the match (match_start, not a spectator's), the rival gets peer_reconnected, no walkover;
//     a plain reconnect (no resume) gets no match_start; leave_room is still the instant walkover
//
//   node scripts/test_online_resume.mjs [--no-e2e]
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the client, with a fake socket and storage
const mem = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};
globalThis.sessionStorage = mem();
globalThis.localStorage = mem();
class FakeWS {
  static OPEN = 1;
  static CONNECTING = 0;
  static last = null;
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.l = {};
    FakeWS.last = this;
    setTimeout(() => {
      this.readyState = 1;
      (this.l.open || []).forEach((f) => f());
    }, 0);
  }
  addEventListener(t, f) {
    (this.l[t] ||= []).push(f);
  }
  send(m) {
    this.sent.push(JSON.parse(m));
  }
  close() {
    this.readyState = 3;
  }
  recv(msg) {
    (this.l.message || []).forEach((f) => f({ data: JSON.stringify(msg) }));
  }
}
globalThis.WebSocket = FakeWS;
globalThis.window ??= { location: { search: '', hostname: 'localhost', protocol: 'http:', host: 'localhost', pathname: '/' } };
globalThis.location ??= globalThis.window.location;

const { OnlineClient } = await import('../src/net/onlineClient.js');
{
  const calls = [];
  const c = new OnlineClient({ onReconnected: (m) => calls.push(['rec', m]), onResumeFailed: () => calls.push(['fail']), onError: (e) => calls.push(['err', e]) });
  ok(c.resumeSeat() === false, 'client: nothing saved, nothing to resume');
  await c.connect();
  const ws = FakeWS.last;
  ws.recv({ type: 'room_joined', code: 'ABC123', team: 'blue', token: 'tok_1234567890' });
  const saved = JSON.parse(sessionStorage.getItem('hwg-online-seat') || 'null');
  ok(saved?.code === 'ABC123' && saved.team === 'blue' && saved.token === 'tok_1234567890', 'client: the seat is saved on room_joined');
  c.disconnect({ keepSeat: true });
  ok(!ws.sent.some((m) => m.type === 'leave_room'), 'client: going away mid-match (keepSeat) sends no leave_room');
  ok(Boolean(sessionStorage.getItem('hwg-online-seat')), 'client: ...and the seat stays saved');

  // the fresh page
  const c2 = new OnlineClient({ onReconnected: (m) => calls.push(['rec', m]), onResumeFailed: () => calls.push(['fail']), onError: (e) => calls.push(['err', e]) });
  ok(c2.resumeSeat() === true, 'client: a reloaded page resumes its seat');
  await sleep(20);
  const ws2 = FakeWS.last;
  const hello = ws2.sent.find((m) => m.type === 'hello');
  ok(hello?.code === 'ABC123' && hello.token === 'tok_1234567890' && hello.resume === true, 'client: hello { code, token, resume: true }');
  ws2.recv({ type: 'reconnected', code: 'ABC123', team: 'blue', token: 'tok_1234567890', status: 'playing' });
  ok(calls.at(-1)?.[0] === 'rec' && calls.at(-1)[1].resumed === true && c2.team === 'blue', 'client: back in the seat (onReconnected { resumed })');
  // a later ordinary reconnect is not a resume
  ws2.recv({ type: 'reconnected', code: 'ABC123', team: 'blue', token: 'tok_1234567890', status: 'playing' });
  ok(calls.at(-1)[1].resumed === false, 'client: an ordinary reconnect afterwards is not a resume');
  c2.leaveRoom();
  ok(!sessionStorage.getItem('hwg-online-seat') && ws2.sent.some((m) => m.type === 'leave_room'), 'client: leaving clears the seat');

  // the match is over: a resume fails quietly
  sessionStorage.setItem('hwg-online-seat', JSON.stringify({ code: 'ZZZ999', team: 'red', token: 'tok_x', at: Date.now() }));
  const c3 = new OnlineClient({ onResumeFailed: () => calls.push(['fail']), onError: (e) => calls.push(['err', e]) });
  c3.resumeSeat();
  await sleep(20);
  FakeWS.last.recv({ type: 'reconnect_failed' });
  ok(calls.at(-1)?.[0] === 'fail' && !calls.some((x) => x[0] === 'err'), 'client: the room is gone: quietly back to the menu (no error)');
  ok(!sessionStorage.getItem('hwg-online-seat'), 'client: ...and the seat forgotten');
  // the room is there, but not playing (after the whistle): the seat is given up
  sessionStorage.setItem('hwg-online-seat', JSON.stringify({ code: 'ABC123', team: 'red', token: 'tok_y', at: Date.now() }));
  const c4 = new OnlineClient({ onResumeFailed: () => calls.push(['fail4']) });
  c4.resumeSeat();
  await sleep(20);
  FakeWS.last.recv({ type: 'reconnected', code: 'ABC123', team: 'red', token: 'tok_y', status: 'fulltime' });
  ok(calls.at(-1)?.[0] === 'fail4' && FakeWS.last.sent.some((m) => m.type === 'leave_room'), 'client: no match on: the seat is given up');
  // stale / junk storage
  sessionStorage.setItem('hwg-online-seat', JSON.stringify({ code: 'ABC123', team: 'red', token: 'tok_z', at: Date.now() - 4 * 3600 * 1000 }));
  ok(new OnlineClient({}).resumeSeat() === false, 'client: a seat saved hours ago is not resumed');
  sessionStorage.setItem('hwg-online-seat', '{"code":"<x>","token":"a b"}');
  ok(new OnlineClient({}).resumeSeat() === false, 'client: junk in storage is ignored');
  sessionStorage.removeItem('hwg-online-seat');
}

// ---- end to end
async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function e2e() {
  let WS;
  try {
    ({ WebSocket: WS } = await import('ws'));
  } catch {
    console.log('SKIP end to end (no ws package)');
    return;
  }
  const port = await freePort();
  const stateDir = mkdtempSync(join(tmpdir(), 'hwg-resume-test-'));
  const serverPath = fileURLToPath(new URL('../server/index.js', import.meta.url));
  const proc = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', HWG_STATE_DIR: stateDir, STATE_DIRECTORY: stateDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  try {
    for (let i = 0; i < 100 && !/listening/.test(log); i++) await sleep(100);
    if (!/listening/.test(log)) {
      ok(false, `local server did not start: ${log.slice(-300)}`);
      return;
    }
    const open = () =>
      new Promise((resolve, reject) => {
        const ws = new WS(`ws://127.0.0.1:${port}/ws`);
        ws.msgs = [];
        ws.closed = false;
        ws.on('message', (m) => ws.msgs.push(JSON.parse(String(m))));
        ws.on('close', () => (ws.closed = true));
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
      });
    const waitFor = async (ws, pred, ms = 4000) => {
      for (let t = 0; t < ms; t += 25) {
        const m = ws.msgs.find(pred);
        if (m) return m;
        await sleep(25);
      }
      return null;
    };
    const send = (ws, m) => ws.send(JSON.stringify(m));
    // a match between two
    const startMatch = async () => {
      const a = await open();
      const b = await open();
      send(a, { type: 'create_room', name: 'Ala' });
      const ja = await waitFor(a, (m) => m.type === 'room_joined');
      send(b, { type: 'join_room', code: ja.code, name: 'Bartek' });
      const jb = await waitFor(b, (m) => m.type === 'room_joined');
      send(a, { type: 'update_lobby', ready: true });
      send(b, { type: 'update_lobby', ready: true });
      const started = (await waitFor(a, (m) => m.type === 'match_start', 6000)) && (await waitFor(b, (m) => m.type === 'match_start', 6000));
      return { a, b, ja, jb, started: Boolean(started) };
    };

    {
      const { a, b, jb, started } = await startMatch();
      ok(started, 'e2e: the match is on');
      await sleep(400);
      // the guest's phone drops the page: its line is cut without a word
      b.terminate();
      ok(Boolean(await waitFor(a, (m) => m.type === 'peer_disconnected')), 'e2e: the host is told the rival dropped (the grace runs)');
      // the reloaded page asks for its seat back
      const b2 = await open();
      send(b2, { type: 'hello', name: 'Bartek', code: jb.code, token: jb.token, resume: true });
      const rec = await waitFor(b2, (m) => m.type === 'reconnected');
      ok(rec?.team === 'blue' && rec.status === 'playing', 'e2e: the reloaded page is back in its seat');
      const ms = await waitFor(b2, (m) => m.type === 'match_start');
      ok(Boolean(ms) && ms.resumed === true && !ms.spectate && ms.state && ms.players?.red && ms.settings, 'e2e: ...and gets the match under way (match_start, as a player)');
      ok(Boolean(await waitFor(b2, (m) => m.type === 'state')), 'e2e: the snapshots keep coming');
      ok(Boolean(await waitFor(a, (m) => m.type === 'peer_reconnected')), 'e2e: the host is told the rival is back');
      await sleep(500);
      ok(!a.msgs.some((m) => m.type === 'match_forfeit') && !b2.msgs.some((m) => m.type === 'match_forfeit'), 'e2e: no walkover');
      // the guest's input still counts (the seat is the new socket's)
      send(b2, { type: 'input', seq: 1, move: { x: 1, z: 0, active: true } });
      await sleep(200);
      ok(!b2.closed && !a.closed, 'e2e: nobody cut off');
      // an ordinary reconnect (the page was not reloaded) gets no match_start
      b2.terminate();
      await waitFor(a, (m) => m.type === 'peer_disconnected' && a.msgs.filter((x) => x.type === 'peer_disconnected').length >= 2);
      const b3 = await open();
      send(b3, { type: 'hello', name: 'Bartek', code: jb.code, token: jb.token });
      ok(Boolean(await waitFor(b3, (m) => m.type === 'reconnected')), 'e2e: a plain reconnect is back too');
      await sleep(300);
      ok(!b3.msgs.some((m) => m.type === 'match_start'), 'e2e: ...without a new match_start (its page has the match)');
      // leaving for real is still the walkover at once
      send(b3, { type: 'leave_room' });
      const fo = await waitFor(a, (m) => m.type === 'match_forfeit', 2000);
      ok(fo?.winner === 'red', 'e2e: leave_room is still the instant walkover');
      for (const ws of [a, b3]) ws.close();
    }
    {
      // a wrong token with resume: refused, nothing sent
      const { a, b, ja } = await startMatch();
      const x = await open();
      send(x, { type: 'hello', name: 'X', code: ja.code, token: 'nope', resume: true });
      ok(Boolean(await waitFor(x, (m) => m.type === 'reconnect_failed')), 'e2e: a wrong token is refused');
      await sleep(200);
      ok(!x.msgs.some((m) => m.type === 'match_start'), 'e2e: ...and gets no match');
      for (const ws of [a, b, x]) ws.close();
    }
  } finally {
    proc.kill();
    await sleep(200);
    try {
      rmSync(stateDir, { recursive: true, force: true });
    } catch {
      /* temp */
    }
  }
}

if (!process.argv.includes('--no-e2e')) await e2e();

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
