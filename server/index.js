// HEJ WISŁA GOOOL! — Authoritative 1v1 Multiplayer WebSocket Server
// Runs on web.wyzga.com VPS behind Nginx reverse proxy:
//   - test: HOST=127.0.0.1 PORT=3223 (proxied at wss://web.wyzga.com/hejwislagoool-test/ws)
//   - prod: HOST=127.0.0.1 PORT=3222 (proxied at wss://web.wyzga.com/hejwislagoool/ws)
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MatchRoom, cleanName } from './room.js';
import { PadLinks } from './padLink.js';
import { Reputation, starsOf } from './reputation.js';
import { pickPair, CONTROLLERS } from './matchmaking.js';
import { LoadMeter } from './loadMeter.js';
import { Presence } from './presence.js';
import { History } from './history.js';
import { MatchStats } from './matchStats.js';
import { StatsBook } from './statsBook.js';
import { lookupGeo, geoSource } from './geo.js';
import { Venue } from './venue.js';
import { FriendsTournament, isTourCode, newTourCode } from './friendsTournament.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3223);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function loadRoster() {
  const candidates = [
    path.resolve(__dirname, '../public/assets/roster.json'),
    path.resolve(__dirname, '../dist/assets/roster.json'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  }
  throw new Error(`Could not find roster.json in: ${candidates.join(', ')}`);
}

const roster = loadRoster();
const rooms = new Map(); // code -> MatchRoom
const quickQueue = []; // [{ ws, name, joinedAt, tier, elo, ctl }]
const startedAt = Date.now();
let VERSION = '';
try {
  VERSION = String(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')).version || '');
} catch {
  /* shown on the status page only */
}

// ---------------------------------------------------------------- abuse limits
// One Node process hosts every match, so: no single packet may throw, nobody may flood it, and a
// socket only ever acts for the seat it holds right now (MatchRoom.teamOf).
const MAX_CONNECTIONS = 3000; // LimitNOFILE=4096 in the systemd unit
const MAX_CONN_PER_IP = 16; // a household / school behind one IP still fits
// STREFA: a venue's guests share its Wi-Fi (one address): while the Strefa is open or its plan is near, more per address
const MAX_CONN_PER_IP_VENUE = 400; // ~100+ phones, and sockets of a shaky Wi-Fi linger up to 40 s (heartbeat)
const JOIN_FAILS_MAX_VENUE = 80; // an old QR code on a table should not lock the whole venue out for a minute
const connLimitPerIp = () => (venue.expectsCrowd() ? MAX_CONN_PER_IP_VENUE : MAX_CONN_PER_IP);
const MAX_ROOMS = 400;
// Players online at once: seats in rooms (lobby, match, a dropped player's seat held for reconnect) plus the
// quick-match queue. Over it no new room / join / queue (a player already seated still reconnects).
const MAX_PLAYERS = Math.max(2, Number(process.env.HWG_MAX_PLAYERS) || 100);
const MAX_QUEUE = 300;
const MAX_WAITING = 200; // the waiting line for a place once online is at MAX_PLAYERS
const MSG_RATE = 150; // every message, per socket per s (input ~40/s + presses, ping every 2.5 s)
const MSG_BURST = 300;
const CMD_RATE = 4; // room / lobby commands per socket per s
const CMD_BURST = 12;
// OGLĄDANIE: watchers with a room's code (not players: they hold no seat and never count against MAX_PLAYERS;
// each costs one more copy of the room's state stream, so a few per room and a cap for the server)
const MAX_WATCHERS_PER_ROOM = 6;
const MAX_WATCHERS = Math.max(6, Number(process.env.HWG_MAX_WATCHERS) || 60);
const JOIN_FAILS_MAX = 8; // wrong room codes per IP...
const JOIN_FAILS_WINDOW_MS = 60_000; // ...per minute (4 chars of 32 = ~1M codes: no brute force)
const MAX_BUFFERED = 1.5 * 1024 * 1024; // bytes queued for one socket (room.js has the same cap)
const IDLE_ROOM_MS = 30 * 60_000; // a lobby / finished room with nothing happening closes
const COMMANDS = new Set(['hello', 'create_room', 'join_room', 'watch_room', 'quick_match', 'cancel_queue', 'cancel_wait', 'update_lobby', 'rematch', 'away', 'leave_room', 'pad_host', 'pad_join', 'pad_close', 'venue_join', 'venue_queue', 'venue_challenge', 'venue_answer', 'venue_leave', 'venue_tv', 'tour_create', 'tour_set', 'tour_cup', 'tour_end']);
// Browsers send Origin: only the game's own pages may open a socket (other tools send none)
const ALLOWED_ORIGINS = new Set([
  'https://web.wyzga.com',
  'https://hejwislagoool.pl',
  'https://www.hejwislagoool.pl',
  'https://gol.wislakrakow.com',
  ...String(process.env.HWG_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
]);
const connPerIp = new Map(); // ip -> open sockets
const joinFails = new Map(); // ip -> { n, since }

function clientIp(req) {
  const peer = req.socket?.remoteAddress || '';
  const fwd = req.headers['x-real-ip'];
  // behind nginx (a loopback peer) the client is X-Real-IP, which nginx sets itself
  const viaProxy = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  return viaProxy && typeof fwd === 'string' && fwd ? fwd.trim().slice(0, 64) : peer;
}

/**
 * The key the per-address limits count by: the IPv4 address, or an IPv6 address's /64 (one customer
 * gets a whole /64 or more, so counting single IPv6 addresses would limit nothing).
 */
function ipKey(ip) {
  if (typeof ip !== 'string' || !ip.includes(':')) return ip || '';
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  const bare = ip.split('%')[0].toLowerCase();
  const [head, tail] = bare.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = bare.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  if (full.length < 4) return bare;
  return `${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

function originAllowed(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  // a page served from localhost: development only (both systemd units run with NODE_ENV=production)
  if (process.env.NODE_ENV === 'production') return false;
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

/** Token bucket: true = this message may pass. */
function take(bucket, rate, burst, now) {
  bucket.tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * rate);
  bucket.at = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

function joinBlocked(ip, now) {
  const f = joinFails.get(ip);
  if (!f) return false;
  if (now - f.since > JOIN_FAILS_WINDOW_MS) {
    joinFails.delete(ip);
    return false;
  }
  return f.n >= (venue.expectsCrowd() ? JOIN_FAILS_MAX_VENUE : JOIN_FAILS_MAX);
}

function noteJoinFail(ip, now) {
  const f = joinFails.get(ip);
  if (!f || now - f.since > JOIN_FAILS_WINDOW_MS) joinFails.set(ip, { n: 1, since: now });
  else f.n++;
}

/** A player name / room code / token from the wire: a string or nothing. */
const wireText = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** The seat this socket holds right now ({ room, team }), or null (and its stale context dropped). */
function seatOf(ws) {
  const room = ws._ctx?.room;
  if (!room) return null;
  const team = room.teamOf(ws);
  if (!team) {
    ws._ctx = null;
    return null;
  }
  ws._ctx.team = team;
  return { room, team };
}

/** Give up whatever seat this socket holds (it always ends with no room). */
function leaveSeat(ws) {
  const seat = seatOf(ws);
  if (seat) seat.room.leavePlayer(seat.team);
  ws._ctx = null;
  stopWatching(ws);
}

/** OGLĄDANIE: a watcher takes a seat, asks for another room or leaves: no longer watching (the TV is not a watcher). */
function stopWatching(ws) {
  if (ws._watcher && ws._spectating) ws._spectating.removeSpectator(ws);
}

/** OGLĄDANIE: watchers on the whole server. */
function watcherTotal() {
  let n = 0;
  for (const room of rooms.values()) n += room.watcherCount;
  return n;
}

function generateRoomCode() {
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-3).toUpperCase()}`;
}

function sendJson(ws, payload) {
  if (!ws || ws.readyState !== 1) return;
  if (ws.bufferedAmount > MAX_BUFFERED) return void ws.terminate(); // it stopped reading: no unbounded queue
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

// Walking out of quick matches (reputation.js): systemd's StateDirectory= gives $STATE_DIRECTORY
const stateDir = process.env.STATE_DIRECTORY?.split(':')[0] || process.env.HWG_STATE_DIR || null;
const rep = new Reputation({ dir: stateDir });
const matchStats = new MatchStats({ dir: stateDir }); // matches played since the game started (status page)
// everything else the status page shows: per day, totals, records (statsBook.js)
const book = new StatsBook({ dir: stateDir, version: VERSION, lookupGeo });
const noteBook = (fn) => {
  try {
    fn();
  } catch (err) {
    console.warn('[online] stats book:', err?.message || err);
  }
};
const onRoomStart = (room) => {
  matchStats.note(true);
  noteBook(() => book.onlineStart(room));
};

/** The socket's device id (from its hello; a socket that skipped it gets a new one, sent to keep). */
function devOf(ws) {
  if (!ws._dev) {
    const d = rep.device('');
    ws._dev = d.id;
    sendJson(ws, { type: 'device', dev: d.token });
  }
  return ws._dev;
}

/** The player's own record for the online screen (with the warning about a quit, once). */
function sendRecord(ws, takeNotice = false) {
  if (!ws._dev) return;
  sendJson(ws, { type: 'record', ...rep.summary(ws._dev, ws._ip, { takeNotice }) });
}

/** Who won a finished quick match: 1 red, 0 blue, 0.5 level (walking out = a loss). */
function redScore(room, quit) {
  if (quit === 'red') return 0;
  if (quit === 'blue') return 1;
  const sc = room.engine?.score;
  if (!sc) return 0.5;
  if (sc.red !== sc.blue) return sc.red > sc.blue ? 1 : 0;
  const w = room.engine?.shootout?.winner; // level after the golden goal: the penalties decide
  return w === 'red' ? 1 : w === 'blue' ? 0 : 0.5;
}

/** A quick match is over: who finished it, who walked out (MatchRoom onResult); RANKING for both. */
function onRoomResult({ room, quit }) {
  let ratings = null;
  // a friend's room: not counted; a quick ROZWAŁKA: finished / walked out counts, the RANKING does not
  if (room.isQuickMatch) ratings = rateQuickMatch(room, quit, { rated: !room.mayhemOn });
  const eng = room.engine;
  const shootout = Boolean(eng?.shootout?.winner);
  const rs = redScore(room, quit);
  noteBook(() =>
    book.onlineEnd(room, {
      quit,
      score: eng?.score,
      shootout,
      golden: !shootout && (eng?.half || 0) >= 3, // decided in the golden-goal period
      ratings,
      devs: { red: room.slots.red?.dev || null, blue: room.slots.blue?.dev || null },
      winner: rs === 1 ? 'red' : rs === 0 ? 'blue' : null,
    })
  );
  rankingCache = null; // the RANKING tab shows the new result at once
  // STREFA: the evening's table / the cup (venue.js); TURNIEJ ZNAJOMYCH: its own (friendsTournament.js)
  if (room.venue) {
    try {
      eveningOfRoom(room)?.onResult(room, { quit, score: eng?.score, shootout: eng?.shootout?.winner || null, winner: rs === 1 ? 'red' : rs === 0 ? 'blue' : null });
    } catch (err) {
      console.warn('[venue] result failed:', err?.message || err);
    }
  }
}

/**
 * Reputation and RANKING for a finished quick match; the new ratings ({ red, blue }) or null.
 * rated: false (ROZWAŁKA): only who finished and who walked out, no rating changes.
 */
function rateQuickMatch(room, quit, { rated = true } = {}) {
  for (const team of ['red', 'blue']) {
    const slot = room.slots[team];
    if (!slot?.dev) continue;
    if (team === quit) rep.noteQuit(slot.dev, slot.ip);
    else rep.noteComplete(slot.dev);
  }
  const red = room.slots.red;
  const blue = room.slots.blue;
  let ratings = null;
  if (red?.dev && blue?.dev && red.dev !== blue.dev) {
    const r = rated ? rep.noteRated(red.dev, blue.dev, redScore(room, quit)) : null;
    if (r) ratings = { red: r.a, blue: r.b };
    // the new rating on their online screen (a walk-out's screen gets it with the notice on the next visit)
    for (const slot of [red, blue]) if (slot.ws?.readyState === 1 && slot.ws._dev === slot.dev) sendRecord(slot.ws);
  }
  return ratings;
}

/** Seat data for a room: the rival sees how often this player finishes quick matches. */
const seatRep = (ws) => ({ ...rep.publicInfo(devOf(ws)), ctl: ws._ctl || null });

// Telefon jako pad (padLink.js): phones paired with a game in a computer's browser
const padLinks = new PadLinks({ send: sendJson, alphabet: CODE_ALPHABET });

/** How many others wait in the quick-match queue for a ROZWAŁKA rival. */
function mayhemQueued(ws) {
  let n = 0;
  for (const q of quickQueue) if (q.mayhem && q.ws !== ws && q.ws.readyState === 1) n++;
  return n;
}

function removeFromQueue(ws) {
  const idx = quickQueue.findIndex((q) => q.ws === ws);
  if (idx !== -1) quickQueue.splice(idx, 1);
}

/** Players holding a seat in a room or waiting in the quick-match queue (MAX_PLAYERS). */
function onlinePlayers({ venueAfterMatch = true } = {}) {
  let n = 0;
  for (const r of rooms.values()) if (venueAfterMatch || !(r.venue && r.status === 'fulltime')) n += r.playerCount;
  for (const q of quickQueue) if (q.ws.readyState === 1) n++;
  return n;
}

// ---------------------------------------------------------------- waiting line (online is full)
// At MAX_PLAYERS a socket that asks for a place (quick match, new room, join by code) waits in a
// line, oldest first, with what it asked for. When a place frees, the server lets the first one in
// and runs that request itself. Those who wait hold no seat: they do not count as online players.
const waitLine = []; // [{ ws, msg: { type, name, code }, sent }]
const WAIT_ENDERS = new Set(['create_room', 'join_room', 'watch_room', 'quick_match', 'cancel_queue', 'cancel_wait', 'leave_room']);

function leaveWaitLine(ws) {
  const i = waitLine.findIndex((w) => w.ws === ws);
  if (i === -1) return false;
  waitLine.splice(i, 1);
  return true;
}

/** Everyone in the line hears its place when the place or the length of the line changed. */
function tellWaitLine() {
  for (let i = 0; i < waitLine.length; i++) {
    const w = waitLine[i];
    const key = (i + 1) * 1000 + waitLine.length;
    if (w.sent === key) continue;
    w.sent = key;
    sendJson(w.ws, { type: 'wait_line', waiting: true, position: i + 1, total: waitLine.length });
  }
}

/**
 * Online is at MAX_PLAYERS (or others wait already): the socket joins the waiting line with its
 * request (true = it waits, or the line is full too and it was refused). Call after its own seat /
 * queue spot is freed. `admitted`: the line itself is letting this request in. Only a page that
 * knows the line (`wait` in its request) waits: an older cached one would wait with a blank screen.
 */
function waitIfFull(ws, msg, admitted) {
  if (admitted) return false;
  if (onlinePlayers() < MAX_PLAYERS && waitLine.length === 0) return false;
  if (!msg.wait || waitLine.length >= MAX_WAITING) {
    // the limit itself is not told to anyone (/health says only whether online is full)
    sendJson(ws, { type: 'error', code: 'SERVER_FULL', message: 'Serwer jest pełny, spróbuj za chwilę.' });
    return true;
  }
  ws._name = cleanName(msg.name) || ws._name;
  waitLine.push({ ws, msg: { type: msg.type, name: ws._name, code: wireText(msg.code, 8), ...(msg.mode === 'mayhem' ? { mode: 'mayhem' } : {}) }, sent: 0 });
  tellWaitLine();
  return true;
}

/** Places freed: let the head of the line in, one request at a time, while online is under the limit. */
function drainWaitLine(now = Date.now()) {
  if (!waitLine.length) return;
  for (let i = waitLine.length - 1; i >= 0; i--) {
    if (waitLine[i].ws.readyState !== 1) waitLine.splice(i, 1);
  }
  while (waitLine.length && onlinePlayers() < MAX_PLAYERS) {
    const { ws, msg } = waitLine.shift();
    sendJson(ws, { type: 'wait_line', waiting: false, admitted: true });
    try {
      handleMessage(ws, msg, now, true);
    } catch (err) {
      logHandlerError(err, msg.type);
    }
  }
  tellWaitLine();
}

/**
 * The next two to pair (indexes into quickQueue, oldest first): matchmaking.js. The normal match and ROZWAŁKA
 * are two queues in one list: only players who asked for the same mode meet.
 */
function nextPair(now) {
  for (const mayhem of [false, true]) {
    const idx = [];
    for (let i = 0; i < quickQueue.length; i++) if (Boolean(quickQueue[i].mayhem) === mayhem) idx.push(i);
    if (idx.length < 2) continue;
    const pair = pickPair(idx.map((i) => quickQueue[i]), now);
    if (pair) return [idx[pair[0]], idx[pair[1]]];
  }
  return null;
}

function pairQuickQueue(now = Date.now()) {
  // Drop stale / closed sockets
  for (let i = quickQueue.length - 1; i >= 0; i--) {
    if (quickQueue[i].ws.readyState !== 1) quickQueue.splice(i, 1);
  }
  let pair;
  while (quickQueue.length >= 2 && rooms.size < MAX_ROOMS && (pair = nextPair(now))) {
    const b = quickQueue.splice(pair[1], 1)[0];
    const a = quickQueue.splice(pair[0], 1)[0];
    noteBook(() => book.pair(a, b, now));
    const code = generateRoomCode();
    const room = new MatchRoom({
      code,
      roster,
      isQuickMatch: true,
      mayhem: Boolean(a.mayhem && b.mayhem),
      onEmpty: (c) => rooms.delete(c),
      onResult: onRoomResult,
      onStart: onRoomStart,
      book,
    });
    rooms.set(code, room);

    const slotA = room.addPlayer({ ws: a.ws, name: a.name, preferredTeam: 'red', rep: seatRep(a.ws) });
    const slotB = room.addPlayer({ ws: b.ws, name: b.name, preferredTeam: 'blue', rep: seatRep(b.ws) });
    a.ws._ctx = { room, team: 'red', token: slotA.token };
    b.ws._ctx = { room, team: 'blue', token: slotB.token };

    sendJson(a.ws, {
      type: 'room_joined',
      code,
      team: 'red',
      token: slotA.token,
      quickMatch: true,
      lobby: room.getLobbySnapshot(),
    });
    sendJson(b.ws, {
      type: 'room_joined',
      code,
      team: 'blue',
      token: slotB.token,
      quickMatch: true,
      lobby: room.getLobbySnapshot(),
    });
  }
}

// ---------------------------------------------------------------- STREFA (venue.js)
/** Seat two Strefa players in a new room (a: red, b: blue); the room or null (no room free). */
function venueRoom(a, b, info) {
  if (rooms.size >= MAX_ROOMS) return null;
  for (const p of [a, b]) {
    removeFromQueue(p.ws);
    if (leaveWaitLine(p.ws)) tellWaitLine();
    leaveSeat(p.ws);
  }
  const code = generateRoomCode();
  const room = new MatchRoom({ code, roster, isQuickMatch: false, venue: info, onEmpty: (c) => rooms.delete(c), onResult: onRoomResult, onStart: onRoomStart, book });
  rooms.set(code, room);
  const sa = room.addPlayer({ ws: a.ws, name: a.name, preferredTeam: 'red', rep: seatRep(a.ws) });
  const sb = room.addPlayer({ ws: b.ws, name: b.name, preferredTeam: 'blue', rep: seatRep(b.ws) });
  a.ws._ctx = { room, team: 'red', token: sa.token };
  b.ws._ctx = { room, team: 'blue', token: sb.token };
  for (const [p, slot, team] of [[a, sa, 'red'], [b, sb, 'blue']]) {
    sendJson(p.ws, { type: 'room_joined', code, team, token: slot.token, lobby: room.getLobbySnapshot() });
  }
  return room;
}

const venue = new Venue({
  dir: stateDir,
  send: sendJson,
  seatOf,
  createRoom: venueRoom,
  getRoom: (code) => (code && rooms.get(code)) || null,
  closeRoom: (room, reason) => {
    room.closeForVenue(reason);
    rooms.delete(room.code);
  },
  // the TV screen (?tv=…) watches the cup match being played
  spectate: (ws, room) => {
    if (ws._spectating && ws._spectating !== room) ws._spectating.removeSpectator(ws);
    room.addSpectator(ws);
  },
  onOnlineChange: (off) => tellOnlineOff(off),
  // the server's strength (HWG_MAX_PLAYERS): table games and friendlies wait for a free pitch; a cup match never does
  // (a Strefa pair on the summary screen does not count: nothing is played there; venue.js frees that pitch soon)
  canSeat: (reserve = 0) => onlinePlayers({ venueAfterMatch: false }) + 2 + reserve <= MAX_PLAYERS,
});

// ---------------------------------------------------------------- TURNIEJ ZNAJOMYCH (friendsTournament.js)
// The Strefa's evening for a group of friends: a 5-character code from the online screen, its rooms are the same
// venue rooms (room.venue.tour = the code), its table and cup run on the same clock as the Strefa's.
const MAX_TOURS = 40;
const tours = new Map(); // code -> FriendsTournament
const tourDeps = (code) => ({
  dir: stateDir,
  send: sendJson,
  seatOf,
  createRoom: (a, b, info) => venueRoom(a, b, { ...info, tour: code }),
  getRoom: (c) => (c && rooms.get(c)) || null,
  closeRoom: (room, reason) => {
    room.closeForVenue(reason);
    rooms.delete(room.code);
  },
  // (ONLY THE STREFA: while a venue's tournament has the server, friends' pairs wait for a pitch like at a full server)
  canSeat: (reserve = 0) => !venue.onlineOff() && onlinePlayers({ venueAfterMatch: false }) + 2 + reserve <= MAX_PLAYERS,
});
for (const t of FriendsTournament.loadAll(stateDir, tourDeps)) tours.set(t.code, t);

/** The evening a socket is in: its friends' tournament, or the Strefa. */
const eveningOf = (ws) => ws._tour || venue;
/** The evening a venue room belongs to (null: its tournament is over). */
const eveningOfRoom = (room) => (room?.venue?.tour ? tours.get(room.venue.tour) || null : venue);

function leaveTour(ws) {
  if (!ws._tour) return;
  ws._tour.leave(ws);
  ws._tour = null;
}

/** ONLY THE STREFA (venue.js setOnly): what every page hears; the quick-match queue and the waiting line empty out. */
function onlineOffMsg(off = venue.onlineOff()) {
  return { type: 'online_off', on: Boolean(off), until: off?.until || '', place: off?.place || '' };
}

function tellOnlineOff(off) {
  if (off) {
    for (const q of quickQueue.splice(0)) sendJson(q.ws, { type: 'queue_status', queued: false, position: 0 });
    for (const w of waitLine.splice(0)) sendJson(w.ws, { type: 'wait_line', waiting: false, admitted: false });
  }
  const msg = onlineOffMsg(off);
  for (const ws of wss.clients) if (ws.readyState === 1) sendJson(ws, msg);
  console.log(`[venue] online play ${off ? `off for the Strefa${off.until ? ` until ${off.until}` : ''}` : 'back on'}`);
}

/** ONLY THE STREFA: a request for ordinary online play is refused (true) while a tournament runs. */
function refuseOnlineOff(ws) {
  const off = venue.onlineOff();
  if (!off) return false;
  // (message: what an older cached page shows; a current one builds the same text from `until`)
  const message = off.until ? `Tymczasowo niedostępne, zapraszamy po ${off.until}.` : 'Tymczasowo niedostępne, zapraszamy wkrótce.';
  sendJson(ws, { type: 'error', code: 'ONLINE_OFF', until: off.until, place: off.place, message });
  return true;
}

/** The admin's key for /venue-admin (scripts/strefa.mjs reads it from the state directory). */
const venueKey = (() => {
  if (process.env.HWG_VENUE_KEY) return process.env.HWG_VENUE_KEY;
  if (!stateDir) return null;
  const file = path.join(stateDir, 'venue-admin.key');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const key = crypto.randomBytes(24).toString('hex');
    try {
      fs.writeFileSync(file, key, { mode: 0o600 });
      return key;
    } catch {
      return null;
    }
  }
})();

/** /venue-admin?key=…&cmd=… (127.0.0.1 only; nginx passes only /ws and /ws-health): open, close, only, plan, cup, wo, replay, undo, token, tvtoken, name, status. */
function venueAdmin(req, q) {
  const addr = req.socket?.remoteAddress || '';
  const local = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  if (!local || req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || !venueKey) return null;
  const key = q.get('key') || '';
  if (key.length !== venueKey.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(venueKey))) return null;
  const cmd = q.get('cmd') || 'status';
  let r = { ok: true };
  if (cmd === 'open') r = venue.open({ keep: q.get('keep') === '1', only: q.get('only') === '1' });
  else if (cmd === 'only') r = venue.setOnly(q.get('on') === '1', q.get('until') || '');
  else if (cmd === 'phones') r = venue.setPhoneOnly(q.get('on') === '1');
  else if (cmd === 'plan') r = q.get('off') === '1' ? venue.clearPlan() : venue.setPlan(q.get('day') || '', q.get('start') || '', q.get('cup') || '', q.get('end') || '');
  else if (cmd === 'close') r = venue.close();
  else if (cmd === 'cup') r = venue.startCup();
  else if (cmd === 'wo') r = venue.walkover(q.get('tie') || '', q.get('win') || '');
  else if (cmd === 'replay') r = venue.replay(q.get('tie') || '');
  else if (cmd === 'undo') r = venue.undoGame(q.get('id') || '');
  else if (cmd === 'token') r = venue.newToken();
  else if (cmd === 'tvtoken') r = venue.newTvToken();
  else if (cmd === 'name') r = venue.setName(q.get('v') || '');
  else if (cmd !== 'status') r = { ok: false, error: `Nieznane polecenie: ${cmd}` };
  return { ...r, status: venue.status() };
}

/** Matches being played and players connected to a room right now. */
function hosted() {
  let matches = 0;
  let players = 0;
  let mayhem = 0; // of the matches, ROZWAŁKA
  for (const r of rooms.values()) {
    if (r.status === 'playing') {
      matches++;
      if (r.mayhemOn) mayhem++;
    }
    players += r.connectedCount;
  }
  return { matches, players, mayhem };
}
const loadMeter = new LoadMeter(hosted);
// pages with the game open, in any mode; a page going into a match against the computer counts it
const presence = new Presence({ onMatchStart: () => matchStats.note(false), book });

// network for the status page: bytes through the sockets (as sent, compressed), messages and new sockets
const net = { out: 0, in: 0, msgs: 0, conns: 0 };
function takeNet() {
  for (const ws of wss.clients) {
    const sock = ws._socket;
    if (!sock) continue;
    net.out += Math.max(0, sock.bytesWritten - (ws._bwSeen || 0));
    net.in += Math.max(0, sock.bytesRead - (ws._brSeen || 0));
    ws._bwSeen = sock.bytesWritten;
    ws._brSeen = sock.bytesRead;
  }
  const taken = { ...net };
  net.out = net.in = net.msgs = net.conns = 0;
  return taken;
}
let lastNet = { out: 0, in: 0, msgs: 0, conns: 0, sec: 60 };
let bookTicks = 0;
const bookTimer = setInterval(() => {
  const { matches, players } = hosted();
  lastNet = { ...takeNet(), sec: 60 };
  noteBook(() => book.sample({ pages: presence.snapshot().now, players, matches, net: lastNet }));
  // names go with their device id (reputation.js keeps it 90 days)
  if (++bookTicks % 60 === 1) noteBook(() => book.prunePlayers((dev) => rep.devices.has(dev)));
}, 60_000);
bookTimer.unref();

// what a page reports (statsBook.js pageEvent): bounded for all pages together, like the match count
const PAGE_EVENT_RATE = 600; // a minute
let pageEvents = { minute: 0, n: 0 };
const BEAT_INFO = {
  dv: /^(phone|tablet|desktop)$/,
  os: /^[a-z]{2,10}$/,
  br: /^[a-z]{2,10}$/,
  lg: /^[a-z]{2}$/,
};
/** What a page runs on (its first beat after loading), from the beat's query. */
function beatInfo(q) {
  if (q.get('i') !== '1') return null;
  const info = { lo: q.get('lo') === '1', fd: q.get('fd') === '1', nw: q.get('nw') === '1' };
  for (const [k, re] of Object.entries(BEAT_INFO)) {
    const v = q.get(k);
    info[k] = v && re.test(v) ? v : null;
  }
  return info;
}
// one sample a minute for the status page's charts (history.js)
const history = new History({
  dir: stateDir,
  sample: () => {
    const { matches, players } = hosted();
    return [presence.snapshot().now, players, matches, loadMeter.takeMaxLoop(), waitLine.length];
  },
});

/**
 * /health?ranking=1: the game's RANKING tab (onlineScreen.js): the top RANKING_TOP rated devices, best first,
 * with their names and results (statsBook.card), never the device ids. Built at most every RANKING_CACHE_MS.
 */
const RANKING_TOP = 50; // (about 0.6 kB of JSON a place)
const RANKING_CACHE_MS = 15_000;
let rankingCache = null;
function rankingJson() {
  const now = Date.now();
  if (rankingCache && now - rankingCache.at < RANKING_CACHE_MS) return rankingCache.body;
  const table = rep.ratingTable(RANKING_TOP);
  const body = JSON.stringify({
    at: now,
    rated: table.rated,
    stars: table.stars,
    top: table.top.map((e, i) => ({ pos: i + 1, elo: e.elo, games: e.games, stars: starsOf(e.elo), ...book.card(e.dev) })),
  });
  rankingCache = { at: now, body };
  return body;
}

/** /health?stats=1: the status page's long view (statsBook.js) with the ranking table and the live network. */
function statsSnapshot() {
  const table = rep.ratingTable(10);
  return book.snapshot({
    now: Date.now(),
    version: VERSION,
    ranking: {
      rated: table.rated,
      stars: table.stars,
      top: table.top.map((e) => ({ name: book.nameOf(e.dev) || '—', elo: e.elo, games: e.games })),
    },
    net: { ...lastNet, sockets: wss.clients.size },
    matchesPlayed: matchStats.snapshot(),
    geo: geoSource(),
  });
}

const server = http.createServer((req, res) => {
  const [url, query = ''] = (req.url || '/').split('?');
  if (url === '/venue-admin') {
    const out = query.length < 600 ? venueAdmin(req, new URLSearchParams(query)) : null;
    res.writeHead(out ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(out ? JSON.stringify(out, null, 1) : '{}');
    return;
  }
  if (url === '/health' || url.endsWith('/health')) {
    // a page's "I am here" beat rides on the health address (the one HTTP path nginx passes on)
    const q = query && query.length < 400 ? new URLSearchParams(query) : null;
    if (q?.has('p')) {
      const ctl = q.get('c');
      const info = beatInfo(q);
      // the address only for the place of a first visit today (geo.js, local); never kept
      const ok = presence.beat(q.get('p'), q.get('m'), q.has('bye'), Date.now(), {
        ctl: ctl && /^(kb|pad|touch|padlink)$/.test(ctl) ? ctl : null,
        info,
        ip: info?.fd ? clientIp(req) : '',
      });
      if (ok && q.has('pg')) noteBook(() => book.ping(q.get('pg')));
      const ev = q.get('ev');
      if (ok && ev) {
        const minute = Math.floor(Date.now() / 60_000);
        if (minute !== pageEvents.minute) pageEvents = { minute, n: 0 };
        if (++pageEvents.n <= PAGE_EVENT_RATE) noteBook(() => book.pageEvent(ev, q));
      }
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (q?.has('ranking')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(rankingJson());
      return;
    }
    if (q?.has('stats')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(statsSnapshot()));
      return;
    }
    if (q?.has('history')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(history.snapshot()));
      return;
    }
    const { matches: activeMatches, players: totalPlayers, mayhem: mayhemMatches } = hosted();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        version: VERSION,
        rooms: rooms.size,
        activeMatches,
        queue: quickQueue.length,
        // ROZWAŁKA online right now: of the matches above, and of the queue (the status page shows both)
        mayhem: { matches: mayhemMatches, queue: quickQueue.filter((q) => q.mayhem).length },
        players: totalPlayers,
        online: onlinePlayers(), // seats + queue
        full: onlinePlayers() >= MAX_PLAYERS, // at the player limit (the number itself is not published)
        waiting: waitLine.length, // in the line for a place (online is full)
        onlineOff: Boolean(venue.onlineOff()), // ONLY THE STREFA: ordinary online play switched off for a tournament
        strefaOpen: venue.expectsCrowd(), // STREFA open (or its plan near): deploy/vps/auto-update.sh holds a restart back
        playing: presence.snapshot(), // pages with the game open right now, by screen (also vs the computer)
        padLinks: padLinks.size,
        matchesPlayed: matchStats.snapshot(), // every match since the game started (an estimate before 'estimated.until')
        devices: rep.size,
        repStored: rep.persistent, // quit records kept across restarts (StateDirectory)
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        // how busy the process is (loadMeter.js). Keep it last and without an "activeMatches" key:
        // deploy/vps/auto-update.sh greps the first one
        load: loadMeter.snapshot(),
      })
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('HEJ WISLA GOOOL! Online Server OK\n');
});

// permessage-deflate: a ~7.7 KB state snapshot goes 25x/s to each player; with the zlib context kept
// between messages it shrinks ~20x (~350 B), ~90 MB -> ~4 MB of data per match on a phone.
// Window 2^14 (16 KB) holds the previous snapshot; ~100 KB of zlib memory per connection.
// No clientMaxWindowBits: with it set, ws only accepts an offer that carries client_max_window_bits, and
// Safari / every iOS browser (WebKit) offers a bare "permessage-deflate", so their handshake failed with 400
// ("Invalid or unacceptable Sec-WebSocket-Extensions header") and nobody on an iPhone could play online.
// The client's own window only sizes our inflate of its small input messages.
const wss = new WebSocketServer({
  server,
  maxPayload: 128 * 1024, // (older clients sent a club's six with its portraits: ~80 KB)
  verifyClient: ({ origin, req }, done) => {
    if (!originAllowed(origin)) return done(false, 403, 'Forbidden');
    if (wss.clients.size >= MAX_CONNECTIONS) return done(false, 503, 'Server busy');
    if ((connPerIp.get(ipKey(clientIp(req))) || 0) >= connLimitPerIp()) return done(false, 429, 'Too many connections');
    return done(true);
  },
  perMessageDeflate: {
    zlibDeflateOptions: { level: 1, memLevel: 7 },
    serverMaxWindowBits: 14,
    threshold: 256, // input packets / pings stay uncompressed
  },
});

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws._ctx = null; // { room, team, token } (team re-resolved per message: seatOf)
  ws._name = 'Kibic';
  ws._ip = ipKey(clientIp(req));
  ws._msgBucket = { tokens: MSG_BURST, at: Date.now() };
  ws._cmdBucket = { tokens: CMD_BURST, at: Date.now() };
  ws._dropped = 0;
  connPerIp.set(ws._ip, (connPerIp.get(ws._ip) || 0) + 1);
  net.conns++;

  // a bad frame (over maxPayload, broken deflate / UTF-8) is an 'error' on the socket: drop that
  // socket; without a listener it would be thrown and stop the whole server
  ws.on('error', () => ws.terminate());

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  sendJson(ws, {
    type: 'welcome',
    onlinePlayers: wss.clients.size,
    queueSize: quickQueue.length,
    mh: 1, // this server runs ROZWAŁKA online (the page offers it only then)
  });
  if (venue.onlineOff()) sendJson(ws, onlineOffMsg()); // ONLY THE STREFA: the hub shows why online play is off

  ws.on('message', (raw) => {
    const now = Date.now();
    net.msgs++;
    if (!take(ws._msgBucket, MSG_RATE, MSG_BURST, now)) {
      // flooding: drop; far over the limit: cut the socket
      if (++ws._dropped > MSG_BURST * 2) ws.terminate();
      return;
    }
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    if (COMMANDS.has(msg.type) && !take(ws._cmdBucket, CMD_RATE, CMD_BURST, now)) return;
    try {
      handleMessage(ws, msg, now);
    } catch (err) {
      // a message we could not handle never takes the other matches down
      logHandlerError(err, msg.type);
    }
  });

  ws.on('close', () => {
    const sock = ws._socket;
    if (sock) {
      net.out += Math.max(0, sock.bytesWritten - (ws._bwSeen || 0));
      net.in += Math.max(0, sock.bytesRead - (ws._brSeen || 0));
      ws._bwSeen = sock.bytesWritten;
      ws._brSeen = sock.bytesRead;
    }
    removeFromQueue(ws);
    if (leaveWaitLine(ws)) tellWaitLine();
    padLinks.dropSocket(ws);
    venue.leave(ws);
    venue.tvLeave(ws);
    leaveTour(ws);
    ws._spectating?.removeSpectator(ws);
    const seat = seatOf(ws);
    if (seat) seat.room.handleDisconnect(seat.team);
    ws._ctx = null;
    const n = (connPerIp.get(ws._ip) || 1) - 1;
    if (n > 0) connPerIp.set(ws._ip, n);
    else connPerIp.delete(ws._ip);
  });
});

let handlerErrors = 0;
function logHandlerError(err, type) {
  handlerErrors++;
  // a burst of bad packets must not flood the journal either
  if (handlerErrors <= 20 || handlerErrors % 1000 === 0) {
    console.warn(`[online] message '${String(type).slice(0, 24)}' failed (${handlerErrors}):`, err?.message || err);
  }
}

function handleMessage(ws, msg, now, admitted = false) {
  // any new choice (or a cancel) gives up the place in the waiting line
  if (!admitted && WAIT_ENDERS.has(msg.type) && leaveWaitLine(ws)) tellWaitLine();
  // the controller he plays with (RANKING / pairing: matchmaking.js), sent with a request for a place
  if (CONTROLLERS.has(msg.ctl)) ws._ctl = msg.ctl;
  // the page knows ROZWAŁKA online (an older cached page does not: it is kept out of such rooms)
  if (msg.mh === 1) ws._mh = true;
  switch (msg.type) {
    case 'ping':
      sendJson(ws, {
        type: 'pong',
        t: typeof msg.t === 'number' && Number.isFinite(msg.t) ? msg.t : now,
        online: wss.clients.size,
        waiting: waitLine.length, // in the line for a place: the online screen shows it when there is one
        mq: mayhemQueued(ws), // others waiting for a ROZWAŁKA rival right now
      });
      return;

    case 'hello': {
      const name = cleanName(msg.name);
      if (name) ws._name = name;
      if (!ws._dev) {
        const d = rep.device(wireText(msg.dev, 64));
        ws._dev = d.id;
        if (d.fresh) sendJson(ws, { type: 'device', dev: d.token });
        sendRecord(ws, true);
      }
      const code = wireText(msg.code, 8).toUpperCase();
      const token = wireText(msg.token, 64);
      if (code && token) {
        const room = rooms.get(code);
        // back into a seat: first give up any other seat this socket holds
        if (ws._ctx?.room && ws._ctx.room !== room) leaveSeat(ws);
        if (room) {
          const slot = room.reconnectPlayer({ ws, token });
          if (slot) {
            ws._ctx = { room, team: slot.team, token: slot.token };
            // a reloaded page (onlineClient.resumeSeat): it has no match on screen, so it gets the one under way
            if (msg.resume === true) room.resendStart(ws);
            return;
          }
        }
        sendJson(ws, { type: 'reconnect_failed' });
      }
      return;
    }

    case 'create_room': {
      removeFromQueue(ws);
      leaveSeat(ws);
      if (refuseOnlineOff(ws)) return;
      if (rooms.size >= MAX_ROOMS) {
        sendJson(ws, { type: 'error', code: 'SERVER_FULL', message: 'Serwer jest pełny, spróbuj za chwilę.' });
        return;
      }
      if (waitIfFull(ws, msg, admitted)) return;
      ws._name = cleanName(msg.name) || ws._name;
      const code = generateRoomCode();
      const room = new MatchRoom({
        code,
        roster,
        isQuickMatch: false,
        onEmpty: (c) => rooms.delete(c),
        onResult: onRoomResult,
        onStart: onRoomStart,
        book,
      });
      rooms.set(code, room);
      const slot = room.addPlayer({ ws, name: ws._name, preferredTeam: 'red', rep: seatRep(ws) });
      ws._ctx = { room, team: 'red', token: slot.token };
      sendJson(ws, {
        type: 'room_joined',
        code,
        team: 'red',
        token: slot.token,
        lobby: room.getLobbySnapshot(),
      });
      return;
    }

    case 'join_room': {
      removeFromQueue(ws);
      leaveSeat(ws);
      if (refuseOnlineOff(ws)) return;
      if (joinBlocked(ws._ip, now)) {
        sendJson(ws, { type: 'error', code: 'TOO_MANY_ATTEMPTS', message: 'Za dużo prób. Odczekaj minutę.' });
        return;
      }
      const code = wireText(msg.code, 8).toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        noteJoinFail(ws._ip, now);
        sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: `Nie znaleziono pokoju ${code}.` });
        return;
      }
      if (room.status !== 'lobby') {
        sendJson(ws, { type: 'error', code: 'ROOM_IN_PROGRESS', message: 'Mecz w tym pokoju już trwa.' });
        return;
      }
      if (room.settings.mayhem && !ws._mh) {
        sendJson(ws, { type: 'error', code: 'NEEDS_UPDATE', message: 'W tym pokoju gra się w Rozwałkę. Odśwież stronę, żeby mieć nową wersję gry.' });
        return;
      }
      if (room.playerCount < 2 && waitIfFull(ws, msg, admitted)) return;
      ws._name = cleanName(msg.name) || ws._name;
      const slot = room.addPlayer({ ws, name: ws._name, rep: seatRep(ws) });
      if (!slot) {
        sendJson(ws, { type: 'error', code: 'ROOM_FULL', message: 'Ten pokój jest już pełny (2/2).' });
        return;
      }
      ws._ctx = { room, team: slot.team, token: slot.token };
      sendJson(ws, {
        type: 'room_joined',
        code,
        team: slot.team,
        token: slot.token,
        lobby: room.getLobbySnapshot(),
      });
      return;
    }

    case 'watch_room': {
      // OGLĄDANIE: watch the match in a room whose code a player gave: no seat, no input, no walkover to fear
      removeFromQueue(ws);
      leaveSeat(ws);
      if (seatOf(ws) || ws._spectating) return; // (the Strefa's TV keeps to its own matches)
      if (refuseOnlineOff(ws)) return;
      if (joinBlocked(ws._ip, now)) {
        sendJson(ws, { type: 'error', code: 'TOO_MANY_ATTEMPTS', message: 'Za dużo prób. Odczekaj minutę.' });
        return;
      }
      const code = wireText(msg.code, 8).toUpperCase();
      const room = rooms.get(code);
      if (!room || (room.venue && !room.venue.tour)) {
        // (a tournament's match may be watched by its friends; the Strefa's has the TV)
        noteJoinFail(ws._ip, now);
        sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: `Nie znaleziono pokoju ${code}.` });
        return;
      }
      if (room.settings.mayhem && !ws._mh) {
        sendJson(ws, { type: 'error', code: 'NEEDS_UPDATE', message: 'W tym pokoju gra się w Rozwałkę. Odśwież stronę, żeby mieć nową wersję gry.' });
        return;
      }
      if (room.watcherCount >= MAX_WATCHERS_PER_ROOM) {
        sendJson(ws, { type: 'error', code: 'WATCH_FULL', max: MAX_WATCHERS_PER_ROOM, message: `Ten mecz ogląda już ${MAX_WATCHERS_PER_ROOM} osób.` });
        return;
      }
      if (watcherTotal() >= MAX_WATCHERS) {
        sendJson(ws, { type: 'error', code: 'SERVER_FULL', message: 'Serwer jest pełny, spróbuj za chwilę.' });
        return;
      }
      ws._name = cleanName(msg.name) || ws._name;
      room.addSpectator(ws, { watcher: true });
      return;
    }

    case 'quick_match': {
      leaveSeat(ws);
      removeFromQueue(ws);
      if (refuseOnlineOff(ws)) return;
      // walked out of recent quick matches: a break first (private rooms stay open)
      const waitMs = rep.cooldownMs(devOf(ws), ws._ip);
      if (waitMs > 0) {
        sendRecord(ws, true);
        sendJson(ws, {
          type: 'error',
          code: 'QUIT_COOLDOWN',
          waitSec: Math.ceil(waitMs / 1000),
          message: 'Za opuszczanie meczów masz przerwę od szybkich meczów.',
        });
        return;
      }
      if (quickQueue.length >= MAX_QUEUE) {
        sendJson(ws, { type: 'error', code: 'SERVER_FULL', message: 'Serwer jest pełny, spróbuj za chwilę.' });
        return;
      }
      if (waitIfFull(ws, msg, admitted)) return;
      ws._name = cleanName(msg.name) || ws._name;
      // (ROZWAŁKA has its own queue: only a page that knows the mode can ask for it)
      quickQueue.push({ ws, name: ws._name, joinedAt: now, tier: rep.tier(ws._dev), elo: rep.rating(ws._dev).elo, ctl: ws._ctl || null, mayhem: msg.mode === 'mayhem' && Boolean(ws._mh) });
      sendJson(ws, { type: 'queue_status', queued: true, position: quickQueue.length });
      pairQuickQueue();
      return;
    }

    case 'cancel_queue':
      removeFromQueue(ws);
      sendJson(ws, { type: 'queue_status', queued: false, position: 0 });
      return;

    case 'cancel_wait': // the line was left above (WAIT_ENDERS)
      sendJson(ws, { type: 'wait_line', waiting: false, admitted: false });
      return;

    case 'update_lobby': {
      const seat = seatOf(ws);
      if (seat) seat.room.updateLobby(seat.team, msg);
      return;
    }

    case 'input': {
      const seat = seatOf(ws);
      if (seat) seat.room.applyInput(seat.team, msg.p || msg);
      return;
    }

    case 'emote': {
      // SZYBKIE REAKCJE: one of four fixed reactions (room.js checks the id and the 4 s cooldown); a socket
      // without a seat (a watcher, the Strefa's TV) sends none
      const seat = seatOf(ws);
      if (seat) seat.room.sendEmote(seat.team, msg.id, now);
      return;
    }

    case 'away': {
      // the tab hidden / the phone screen off during a match (AFK: room.js warns at once)
      const seat = seatOf(ws);
      if (seat) seat.room.setAway(seat.team, msg.on === true);
      return;
    }

    case 'rematch': {
      const seat = seatOf(ws);
      if (!seat) return;
      if (!seat.room.venue && refuseOnlineOff(ws)) return; // ONLY THE STREFA: no new match outside it (the Strefa's own rooms go on)
      if (seat.room.venue && eveningOfRoom(seat.room)?.full) {
        // every pitch taken and others waiting: back to the Strefa's line instead of a rematch
        sendJson(ws, { type: 'error', code: 'VENUE_FULL', message: 'Inni czekają na boisko: wróć do Strefy i kliknij „Szukam rywala”.' });
        return;
      }
      seat.room.voteRematch(seat.team);
      return;
    }

    case 'leave_room':
      removeFromQueue(ws);
      leaveSeat(ws);
      if (rep.hasNotice(ws._dev)) sendRecord(ws, true); // just walked out of a quick match: say what it costs
      return;

    // --- STREFA (venue.js): the hidden lobby of one venue
    case 'venue_join': {
      if (joinBlocked(ws._ip, now)) {
        sendJson(ws, { type: 'error', code: 'TOO_MANY_ATTEMPTS', message: 'Za dużo prób. Odczekaj minutę.' });
        return;
      }
      devOf(ws);
      const name = cleanName(msg.name);
      if (name) ws._name = name;
      const token = wireText(msg.token, 40);
      // TURNIEJ ZNAJOMYCH: a tournament's code (5 characters; the Strefa's link has 12)
      if (isTourCode(token.toUpperCase())) {
        const tour = tours.get(token.toUpperCase());
        venue.leave(ws);
        if (ws._tour && ws._tour !== tour) leaveTour(ws);
        if (!tour) {
          noteJoinFail(ws._ip, now);
          sendJson(ws, { type: 'venue', ok: false });
          return;
        }
        if (tour.join(ws, tour.code, name || ws._name || null)) ws._tour = tour;
        return;
      }
      leaveTour(ws);
      if (!venue.join(ws, token, name || ws._name || null)) noteJoinFail(ws._ip, now);
      return;
    }

    // --- TURNIEJ ZNAJOMYCH (friendsTournament.js)
    case 'tour_create': {
      removeFromQueue(ws);
      if (leaveWaitLine(ws)) tellWaitLine();
      if (refuseOnlineOff(ws)) return;
      devOf(ws);
      const name = cleanName(msg.name) || ws._name || 'Kibic';
      ws._name = name;
      // one at a time per device: its open tournament again
      let tour = [...tours.values()].find((x) => x.s.owner === ws._dev && !x.expired());
      if (!tour) {
        if (tours.size >= MAX_TOURS) {
          sendJson(ws, { type: 'error', code: 'SERVER_FULL', message: 'Serwer jest pełny, spróbuj za chwilę.' });
          return;
        }
        let code;
        do code = newTourCode();
        while (tours.has(code));
        tour = new FriendsTournament({ ...tourDeps(code), code, ownerDev: ws._dev, ownerName: name });
        tours.set(code, tour);
        console.log(`[tour] ${code} created (${tours.size} open)`);
      }
      venue.leave(ws);
      if (ws._tour !== tour) leaveTour(ws);
      sendJson(ws, { type: 'tour_created', code: tour.code });
      if (tour.join(ws, tour.code, name)) ws._tour = tour;
      return;
    }

    case 'tour_set':
      ws._tour?.setCupMinutes(ws, msg.min);
      return;

    case 'tour_cup':
      ws._tour?.cupNow(ws);
      return;

    case 'tour_end':
      ws._tour?.end(ws);
      return;

    case 'venue_leave':
      venue.leave(ws);
      leaveTour(ws);
      venue.tvLeave(ws);
      ws._spectating?.removeSpectator(ws);
      return;

    case 'venue_tv': {
      // the big screen in the venue: the board between matches, the cup match live (it never plays)
      if (joinBlocked(ws._ip, now)) {
        sendJson(ws, { type: 'error', code: 'TOO_MANY_ATTEMPTS', message: 'Za dużo prób. Odczekaj minutę.' });
        return;
      }
      if (seatOf(ws)) return;
      if (!venue.tvJoin(ws, wireText(msg.token, 40))) noteJoinFail(ws._ip, now);
      return;
    }

    case 'venue_queue':
      if (msg.on === true) {
        removeFromQueue(ws);
        if (leaveWaitLine(ws)) tellWaitLine();
      }
      eveningOf(ws).queue(ws, msg.on === true);
      return;

    case 'venue_challenge':
      eveningOf(ws).challenge(ws, msg.to ? wireText(msg.to, 12) : null);
      return;

    case 'venue_answer':
      eveningOf(ws).answer(ws, wireText(msg.from, 12), msg.ok === true);
      return;

    // --- Telefon jako pad (padLink.js)
    case 'pad_host':
      if (!padLinks.host(ws, msg)) sendJson(ws, { type: 'error', code: 'SERVER_FULL', message: 'Serwer jest pełny, spróbuj za chwilę.' });
      return;

    case 'pad_join': {
      if (joinBlocked(ws._ip, now)) {
        sendJson(ws, { type: 'error', code: 'TOO_MANY_ATTEMPTS', message: 'Za dużo prób. Odczekaj minutę.' });
        return;
      }
      if (!padLinks.join(ws, msg)) {
        noteJoinFail(ws._ip, now);
        sendJson(ws, { type: 'error', code: 'PAD_NOT_FOUND', message: 'Nie ma gry z tym kodem.' });
      }
      return;
    }

    case 'pad_state':
      padLinks.state(ws, msg);
      return;

    case 'pad_rumble':
      padLinks.rumble(ws, msg);
      return;

    case 'pad_close':
      padLinks.close(ws);
      return;
  }
}

// Keepalive ping & idle room garbage collection
const heartbeatTimer = setInterval(() => {
  for (const ws of wss.clients) {
    ws._dropped = 0;
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.connectedCount === 0 && now - room.lastActivity > 60000) {
      room.dispose();
      rooms.delete(code);
    } else if (room.status !== 'playing' && room.status !== 'countdown' && now - room.lastActivity > IDLE_ROOM_MS) {
      room.expire();
      rooms.delete(code);
    }
  }
  for (const [ip, f] of joinFails) if (now - f.since > JOIN_FAILS_WINDOW_MS) joinFails.delete(ip);
  presence.sweep(now);
  padLinks.sweep(now);
}, 20000);

// Quick match: walk-outs with walk-outs, then by controller and rating, looser the longer they wait and anyone
// after MATCHMAKING.ANY_MS (matchmaking.js): re-check the queue now and then
const queueTimer = setInterval(() => {
  if (quickQueue.length >= 2) pairQuickQueue();
  try {
    venue.tick();
  } catch (err) {
    console.warn('[venue] tick failed:', err?.message || err);
  }
  for (const [code, tour] of tours) {
    try {
      tour.tick();
      if (tour.expired()) {
        tour.remove();
        tours.delete(code);
        console.log(`[tour] ${code} closed (${tours.size} open)`);
      }
    } catch (err) {
      console.warn('[tour] tick failed:', err?.message || err);
    }
  }
}, 2000);

// The waiting line moves as places free (a match ends, a player leaves, a held seat times out)
const waitTimer = setInterval(() => drainWaitLine(), 1000);

wss.on('close', () => {
  clearInterval(heartbeatTimer);
  clearInterval(queueTimer);
  clearInterval(waitTimer);
});

server.listen(PORT, HOST, () => {
  console.log(`[HEJ WISŁA GOOOL! Online] listening on http://${HOST}:${PORT} (roster: ${roster.length} players)`);
});

// A restart (systemd SIGTERM) must be quick: wss.close() alone only stops taking new sockets, and the
// process then waited for every open one (a game tab left open: forever, until systemd's SIGKILL 90 s
// later), answering new ones with a plain HTTP 200 meanwhile. Open sockets get 1012 "service restart"
// (the pages reconnect to the new process), and the process ends within a second and a half regardless.
function shutdown() {
  clearInterval(heartbeatTimer);
  clearInterval(queueTimer);
  clearInterval(waitTimer);
  loadMeter.dispose();
  history.dispose(); // saved for the next process
  rep.dispose(); // the quit records survive the restart
  matchStats.dispose();
  clearInterval(bookTimer);
  book.dispose(); // open sessions end here; saved for the next process
  venue.dispose(); // the evening's table and cup survive the restart
  for (const tour of tours.values()) tour.dispose(); // (the friends' tournaments too)
  for (const room of rooms.values()) room.dispose();
  for (const ws of wss.clients) {
    try {
      ws.close(1012, 'restart');
    } catch {
      ws.terminate();
    }
  }
  wss.close();
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
