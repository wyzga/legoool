// SZYBKIE REAKCJE Z BOISKA / SZYBKI CZAT: the server's checks (server/room.js sendEmote: twenty fixed ids, 4 s per seat, both
// players get it, faster ones dropped quietly), the client's state (ui/onlineEmotes.js EmoteState: cooldown,
// "Wycisz reakcje rywala" kept in storage, keys 1-4 only where they belong, the own echo / unknown ids dropped)
// and, end to end, two sockets on a throwaway local server (server/index.js on a free port, its state in a temp
// folder): the emote goes to both, a spammed one and a bogus id do not, nobody is disconnected.
//   node scripts/test_online_emotes.mjs [--no-e2e]
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const { MatchRoom } = await import('../server/room.js');
const { EmoteState, EMOTE_IDS, EMOTE_COOLDOWN_MS, EMOTE_SHOW_MS, EMOTE_MUTE_KEY, EMOTES, EMOTE_GROUPS, emoteLabel, emoteIcon, isEmoteId } = await import('../src/ui/onlineEmotes.js');

let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const roster = JSON.parse(readFileSync(new URL('../public/assets/roster.json', import.meta.url), 'utf8'));
const players = Array.isArray(roster) ? roster : roster.players;
const sock = () => ({ readyState: 1, bufferedAmount: 0, sent: [], send(m) { this.sent.push(m); } });
const emotesIn = (ws) => ws.sent.map((m) => JSON.parse(m)).filter((m) => m.type === 'emote');

// ---- the fixed set
ok(EMOTE_IDS.length === 20 && EMOTE_IDS.slice(0, 4).join() === 'class,rocket,sorry,gg', 'twenty ids, the four quick ones first (old clients know those)');
ok(new Set(EMOTE_IDS).size === 20 && EMOTE_IDS.every((id) => /^[a-z]+$/.test(id)), 'unique, plain ids');
ok(EMOTES.length === 20 && EMOTES.every((e, i) => e.id === EMOTE_IDS[i] && e.label), 'every one labelled, in the wire order');
ok(EMOTES.slice(0, 4).every((e, i) => e.key === String(i + 1)) && EMOTES.slice(4).every((e) => !e.key), 'keys 1-4 on the quick ones only');
ok(EMOTE_GROUPS.map((g) => g.id).join() === 'quick,praise,feel,fair,after' && EMOTE_GROUPS.every((g) => EMOTES.filter((e) => e.group === g.id).length === 4), 'five groups of four');
ok(emoteLabel('nice') === 'Ładna akcja!' && emoteLabel('hej') === 'Hej Wisła!' && emoteLabel('rematch') === 'Rewanż?' && emoteLabel('bye') === 'Do zobaczenia!', 'the phrases');
ok(emoteIcon('class') === 'class' && emoteIcon('thanks') === 'fair' && emoteIcon('nope') === 'bubble', 'icons: own for the quick ones, the group icon for the rest');
{
  const dict = (await import('../src/i18n/en/online.js')).default;
  const miss = [...EMOTES.map((e) => e.label), ...EMOTE_GROUPS.map((g) => g.label)].filter((l) => !(l in dict));
  ok(miss.length === 0, `English for every phrase and group${miss.length ? `: missing ${miss.join(', ')}` : ''}`);
}
ok(emoteLabel('class') === 'Klasa!' && emoteLabel('rocket') === 'Ale bomba!' && emoteLabel('sorry') === 'Sorki!' && emoteLabel('gg') === 'Dobry mecz!', 'Polish labels');
ok(EMOTE_COOLDOWN_MS === 4000 && EMOTE_SHOW_MS === 2500, '4 s cooldown, 2.5 s on screen');
ok(!isEmoteId('hello') && !isEmoteId(null) && !isEmoteId({}) && isEmoteId('gg'), 'isEmoteId');

// ---- server: room.js sendEmote
{
  const room = new MatchRoom({ code: 'EM1', roster: players });
  const a = sock();
  const b = sock();
  room.addPlayer({ ws: a, name: 'Ala' });
  room.addPlayer({ ws: b, name: 'Bartek' });
  const act = room.lastActivity;
  const t0 = 1_000_000;
  ok(room.sendEmote('red', 'class', t0) === true, 'a known id goes out');
  const ea = emotesIn(a);
  const eb = emotesIn(b);
  ok(ea.length === 1 && eb.length === 1, 'both players get it');
  ok(eb[0].id === 'class' && eb[0].team === 'red' && eb[0].name === 'Ala', 'with its side and the sender\'s name');
  ok(Object.keys(eb[0]).sort().join() === 'id,name,team,type', 'nothing else on the wire');
  ok(room.sendEmote('red', 'rocket', t0 + 1000) === false && emotesIn(b).length === 1, 'again within 4 s: dropped quietly');
  ok(room.sendEmote('red', 'rocket', t0 + 3999) === false, '...at 3.999 s too');
  ok(room.sendEmote('blue', 'gg', t0 + 1000) === true && emotesIn(a).length === 2, 'the other player has his own cooldown');
  ok(room.sendEmote('red', 'rocket', t0 + EMOTE_COOLDOWN_MS) === true && emotesIn(b).length === 3, 'after 4 s: goes again');
  ok(room.sendEmote('red', 'fire', t0 + 20000) === false, 'an unknown id: refused');
  ok(room.sendEmote('red', '<img onerror=x>', t0 + 20000) === false, 'markup as id: refused');
  ok(room.sendEmote('red', { id: 'gg' }, t0 + 20000) === false && room.sendEmote('red', 7, t0 + 20000) === false, 'a non-string id: refused');
  ok(room.sendEmote('red', 'gg', t0 + 20000) === true, '(a bogus one does not start the cooldown)');
  ok(room.sendEmote('green', 'gg', t0 + 30000) === false && room.sendEmote(null, 'gg', t0 + 30000) === false, 'no seat: nothing');
  ok(room.lastActivity === act, 'a reaction is not activity (AFK detection is not fooled)');
  ok(a.readyState === 1 && b.readyState === 1, 'nobody disconnected');
  // watchers (OGLĄDANIE) / the Strefa's TV get no reactions (players only)
  const w = sock();
  room.addSpectator(w, { watcher: true });
  room.sendEmote('blue', 'class', t0 + 40000);
  ok(emotesIn(w).length === 0, 'a watcher is not sent reactions');
  room.dispose();
}

// ---- client state
{
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  let now = 5000;
  const st = new EmoteState({ now: () => now, storage });
  ok(st.canSend() && st.cooldownLeft() === 0, 'fresh: may send');
  ok(st.trySend('class') === true, 'send');
  ok(st.trySend('gg') === false && st.cooldownLeft() === EMOTE_COOLDOWN_MS, 'cooldown 4 s on the client too');
  now += 3999;
  ok(!st.canSend(), '...still at 3.999 s');
  now += 1;
  ok(st.trySend('gg') === true, 'after 4 s');
  now += 10000;
  ok(st.trySend('nope') === false && st.canSend(), 'an unknown id is not sent and costs nothing');

  // receiving
  ok(st.receive({ id: 'rocket', team: 'red', name: 'Ala' }, 'red') === null, 'one\'s own echo from the server: dropped (shown at once when sent)');
  const b = st.receive({ id: 'rocket', team: 'blue', name: 'Bartek' }, 'red');
  ok(b && b.label === 'Ale bomba!' && b.team === 'blue' && !b.mine && b.until === now + EMOTE_SHOW_MS, 'the rival\'s: a 2.5 s bubble');
  ok(st.receive({ id: 'hack', team: 'blue' }, 'red') === null && st.receive({ id: 'gg', team: 'tv' }, 'red') === null, 'unknown id / no side: dropped');
  const long = st.receive({ id: 'gg', team: 'blue', name: 'X'.repeat(60) }, 'red');
  ok(long.name.length === 18, 'the name capped at 18');
  const own = st.own('sorry', 'blue', 'Ja');
  ok(own.mine && own.team === 'blue' && own.label === 'Sorki!', 'own bubble');

  // mute the rival, kept in storage
  ok(!st.muteRival, 'not muted by default');
  st.setMuteRival(true);
  ok(store.get(EMOTE_MUTE_KEY) === '1', '"Wycisz reakcje rywala" saved');
  ok(st.receive({ id: 'gg', team: 'blue', name: 'B' }, 'red') === null, 'muted: the rival\'s bubbles hidden');
  ok(st.own('gg', 'red') !== null, 'muted: one\'s own still shows');
  const st2 = new EmoteState({ now: () => now, storage });
  ok(st2.muteRival === true, 'muted again on the next visit');
  st2.setMuteRival(false);
  ok(store.get(EMOTE_MUTE_KEY) === '0' && new EmoteState({ storage }).muteRival === false, 'unmuted, kept');
  ok(new EmoteState({ storage: { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } } }).setMuteRival(true) === true, 'blocked storage: works for the page');

  // keys
  const key = (code, extra = {}) => ({ code, key: code.replace(/\D/g, ''), target: { tagName: 'DIV' }, ...extra });
  ok(st.keyAction(key('Digit1'), { context: 'match' }) === 'class', '1 in a match: Klasa!');
  ok(st.keyAction(key('Digit4'), { context: 'lobby' }) === 'gg', '4 in the lobby: Dobry mecz!');
  ok(st.keyAction(key('Numpad2'), { context: 'summary' }) === 'rocket', 'numpad 2 on the summary: Ale bomba!');
  ok(st.keyAction(key('Digit3'), { context: 'match' }) === 'sorry', '3: Sorki!');
  ok(st.keyAction(key('Digit5'), { context: 'match' }) === null && st.keyAction(key('Digit0'), { context: 'match' }) === null, '0 / 5: nothing');
  ok(st.keyAction(key('Digit1'), { context: null }) === null, 'not online (offline match, menus): nothing');
  ok(st.keyAction(key('Digit1'), { context: 'match', celebrationOpen: true }) === null, 'the goal\'s celebration pick open: its keys first');
  ok(st.keyAction(key('Digit1', { target: { tagName: 'INPUT' } }), { context: 'lobby' }) === null, 'typing in a field: nothing');
  ok(st.keyAction(key('Digit1', { target: { tagName: 'DIV', isContentEditable: true } }), { context: 'lobby' }) === null, 'contenteditable: nothing');
  ok(st.keyAction(key('Digit1', { repeat: true }), { context: 'match' }) === null, 'a held key: once');
  ok(st.keyAction(key('Digit1', { ctrlKey: true }), { context: 'match' }) === null && st.keyAction(key('Digit2', { altKey: true }), { context: 'match' }) === null, 'Ctrl / Alt + digit: the browser\'s');
  ok(st.keyAction({ key: '2', target: null }, { context: 'match' }) === 'rocket', 'old browsers without e.code: by e.key');
  ok(st.keyAction(key('KeyS'), { context: 'match' }) === null, 'match keys untouched (S = pass)');
}

// ---- end to end: a throwaway local server, two sockets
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
  let WebSocket;
  try {
    ({ WebSocket } = await import('ws'));
  } catch {
    console.log('SKIP end to end (no ws package)');
    return;
  }
  const port = await freePort();
  const stateDir = mkdtempSync(join(tmpdir(), 'hwg-emote-test-'));
  const serverPath = fileURLToPath(new URL('../server/index.js', import.meta.url));
  const proc = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', HWG_STATE_DIR: stateDir, STATE_DIRECTORY: stateDir },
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
        ws.closed = false;
        ws.on('message', (m) => ws.msgs.push(JSON.parse(String(m))));
        ws.on('close', () => (ws.closed = true));
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
      });
    const waitFor = async (ws, pred, ms = 3000) => {
      for (let t = 0; t < ms; t += 25) {
        const m = ws.msgs.find(pred);
        if (m) return m;
        await sleep(25);
      }
      return null;
    };
    const a = await open();
    const b = await open();
    a.send(JSON.stringify({ type: 'create_room', name: 'Ala' }));
    const joined = await waitFor(a, (m) => m.type === 'room_joined');
    ok(Boolean(joined?.code), `e2e: room ${joined?.code} created`);
    b.send(JSON.stringify({ type: 'join_room', code: joined.code, name: 'Bartek' }));
    ok(Boolean(await waitFor(b, (m) => m.type === 'room_joined')), 'e2e: the second player is in');
    a.send(JSON.stringify({ type: 'emote', id: 'class' }));
    const gotB = await waitFor(b, (m) => m.type === 'emote');
    const gotA = await waitFor(a, (m) => m.type === 'emote');
    ok(gotB?.id === 'class' && gotB.team === 'red' && gotB.name === 'Ala', 'e2e: the rival gets { type: emote, id, team, name }');
    ok(gotA?.id === 'class', 'e2e: the sender gets the echo (the client drops it)');
    // spam and junk: dropped, nobody cut off
    for (let i = 0; i < 10; i++) a.send(JSON.stringify({ type: 'emote', id: 'rocket' }));
    a.send(JSON.stringify({ type: 'emote', id: 'x'.repeat(5000) }));
    a.send(JSON.stringify({ type: 'emote' }));
    b.send(JSON.stringify({ type: 'emote', id: 'gg' }));
    await sleep(600);
    const atB = b.msgs.filter((m) => m.type === 'emote');
    ok(atB.length === 2 && atB[1].id === 'gg' && atB[1].team === 'blue', `e2e: spam within 4 s and bogus ids dropped (${atB.map((m) => m.id).join(', ')})`);
    ok(!a.closed && !b.closed, 'e2e: nobody disconnected');
    // a socket without a seat
    const c = await open();
    c.send(JSON.stringify({ type: 'emote', id: 'gg' }));
    await sleep(300);
    ok(b.msgs.filter((m) => m.type === 'emote').length === 2 && !c.closed, 'e2e: a socket without a seat sends nothing (and stays)');
    for (const ws of [a, b, c]) ws.close();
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
