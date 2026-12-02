// HEJ WISŁA GOOOL! — Authoritative 1v1 Multiplayer WebSocket Server
// Runs on web.wyzga.com VPS behind Nginx reverse proxy:
//   - test: HOST=127.0.0.1 PORT=3223 (proxied at wss://web.wyzga.com/hejwislagoool-test/ws)
//   - prod: HOST=127.0.0.1 PORT=3222 (proxied at wss://web.wyzga.com/hejwislagoool/ws)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MatchRoom } from './room.js';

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
const quickQueue = []; // [{ ws, name, joinedAt }]
const startedAt = Date.now();

function generateRoomCode() {
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-3).toUpperCase()}`;
}

function sendJson(ws, payload) {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

function removeFromQueue(ws) {
  const idx = quickQueue.findIndex((q) => q.ws === ws);
  if (idx !== -1) quickQueue.splice(idx, 1);
}

function pairQuickQueue() {
  // Drop stale / closed sockets
  for (let i = quickQueue.length - 1; i >= 0; i--) {
    if (quickQueue[i].ws.readyState !== 1) quickQueue.splice(i, 1);
  }
  while (quickQueue.length >= 2) {
    const a = quickQueue.shift();
    const b = quickQueue.shift();
    const code = generateRoomCode();
    const room = new MatchRoom({
      code,
      roster,
      isQuickMatch: true,
      onEmpty: (c) => rooms.delete(c),
    });
    rooms.set(code, room);

    const slotA = room.addPlayer({ ws: a.ws, name: a.name, preferredTeam: 'red' });
    const slotB = room.addPlayer({ ws: b.ws, name: b.name, preferredTeam: 'blue' });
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

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/health' || url.endsWith('/health')) {
    let activeMatches = 0;
    let totalPlayers = 0;
    for (const r of rooms.values()) {
      if (r.status === 'playing') activeMatches++;
      totalPlayers += r.connectedCount;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        activeMatches,
        queue: quickQueue.length,
        players: totalPlayers,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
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
const wss = new WebSocketServer({
  server,
  maxPayload: 64 * 1024,
  perMessageDeflate: {
    zlibDeflateOptions: { level: 1, memLevel: 7 },
    serverMaxWindowBits: 14,
    clientMaxWindowBits: 14,
    threshold: 256, // input packets / pings stay uncompressed
  },
});

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws._ctx = null; // { room, team, token }
  ws._name = 'Kibic';

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  sendJson(ws, {
    type: 'welcome',
    onlinePlayers: wss.clients.size,
    queueSize: quickQueue.length,
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'ping':
        sendJson(ws, { type: 'pong', t: msg.t || Date.now(), online: wss.clients.size });
        return;

      case 'hello':
        if (typeof msg.name === 'string' && msg.name.trim()) {
          ws._name = msg.name.trim().slice(0, 18);
        }
        if (msg.code && msg.token) {
          const room = rooms.get(String(msg.code).toUpperCase());
          if (room) {
            const slot = room.reconnectPlayer({ ws, token: String(msg.token) });
            if (slot) {
              ws._ctx = { room, team: slot.team, token: slot.token };
              return;
            }
          }
          sendJson(ws, { type: 'reconnect_failed' });
        }
        return;

      case 'create_room': {
        removeFromQueue(ws);
        if (ws._ctx?.room) ws._ctx.room.leavePlayer(ws._ctx.team);
        const name = (typeof msg.name === 'string' && msg.name.trim()) || ws._name;
        ws._name = name.slice(0, 18);
        const code = generateRoomCode();
        const room = new MatchRoom({
          code,
          roster,
          isQuickMatch: false,
          onEmpty: (c) => rooms.delete(c),
        });
        rooms.set(code, room);
        const slot = room.addPlayer({ ws, name: ws._name, preferredTeam: 'red' });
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
        if (ws._ctx?.room) ws._ctx.room.leavePlayer(ws._ctx.team);
        const code = String(msg.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: `Nie znaleziono pokoju ${code}.` });
          return;
        }
        if (room.status !== 'lobby') {
          sendJson(ws, { type: 'error', code: 'ROOM_IN_PROGRESS', message: 'Mecz w tym pokoju już trwa.' });
          return;
        }
        const name = (typeof msg.name === 'string' && msg.name.trim()) || ws._name;
        ws._name = name.slice(0, 18);
        const slot = room.addPlayer({ ws, name: ws._name });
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

      case 'quick_match': {
        if (ws._ctx?.room) {
          ws._ctx.room.leavePlayer(ws._ctx.team);
          ws._ctx = null;
        }
        removeFromQueue(ws);
        const name = (typeof msg.name === 'string' && msg.name.trim()) || ws._name;
        ws._name = name.slice(0, 18);
        quickQueue.push({ ws, name: ws._name, joinedAt: Date.now() });
        sendJson(ws, { type: 'queue_status', queued: true, position: quickQueue.length });
        pairQuickQueue();
        return;
      }

      case 'cancel_queue':
        removeFromQueue(ws);
        sendJson(ws, { type: 'queue_status', queued: false, position: 0 });
        return;

      case 'update_lobby':
        if (ws._ctx?.room) ws._ctx.room.updateLobby(ws._ctx.team, msg);
        return;

      case 'input':
        if (ws._ctx?.room) ws._ctx.room.applyInput(ws._ctx.team, msg.p || msg);
        return;

      case 'rematch':
        if (ws._ctx?.room) ws._ctx.room.voteRematch(ws._ctx.team);
        return;

      case 'leave_room':
        removeFromQueue(ws);
        if (ws._ctx?.room) {
          ws._ctx.room.leavePlayer(ws._ctx.team);
          ws._ctx = null;
        }
        return;
    }
  });

  ws.on('close', () => {
    removeFromQueue(ws);
    if (ws._ctx?.room) {
      ws._ctx.room.handleDisconnect(ws._ctx.team);
      ws._ctx = null;
    }
  });
});

// Keepalive ping & idle room garbage collection
const heartbeatTimer = setInterval(() => {
  for (const ws of wss.clients) {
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
    }
  }
}, 20000);

wss.on('close', () => clearInterval(heartbeatTimer));

server.listen(PORT, HOST, () => {
  console.log(`[HEJ WISŁA GOOOL! Online] listening on http://${HOST}:${PORT} (roster: ${roster.length} players)`);
});

function shutdown() {
  clearInterval(heartbeatTimer);
  for (const room of rooms.values()) room.dispose();
  wss.close(() => server.close(() => process.exit(0)));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
