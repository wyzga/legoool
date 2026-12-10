// STREFA: a hidden online lobby of one venue (R22 · Meet, Watch, Eat & Play!) behind a secret link
// (?s=TOKEN, a QR code on the tables). The admin opens and closes it (scripts/strefa.mjs -> /venue-admin,
// 127.0.0.1 only, with the key from the state directory). Inside:
//   - who is here (nick, free / looking / in a match with the live score), a personal code for the prize desk
//   - "Szukam rywala": paired among those present, oldest first; it counts for the evening's TABLE
//   - "Wyzwij": a challenge to someone present; a friendly (never counted)
//   - the TABLE: win 3, win on penalties 2, loss on penalties 1, draw 1, loss 0; the best 6 results count,
//     at least 3 games to qualify, at most 2 counted games with the same rival, a walkover gives the winner
//     nothing (the one who left gets the loss); ties: points, head to head, goal difference, goals, who got there first
//   - on the admin's word the CUP: the top 4 drawn at random into two semifinals, played one after another:
//     semifinal 1, semifinal 2, the third-place match, the final (2–3 qualified: the final of the top two), so that
//     each is on the TV. A cup match: fixed settings, both play Wisła, no rematch, level = penalties. A player called
//     and not here for CALL_MS loses by walkover (both away: it waits).
//   - the TV (?tv=TVTOKEN, a computer by the big screen): the table, who plays, the draw, the bracket, and each cup
//     match live (MatchRoom spectators), then the champion.
// Counted matches lock the settings (MatchRoom `venue`). The evening survives a restart (venue.json).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const VENUE_RULES = Object.freeze({
  WIN: 3,
  SO_WIN: 2,
  SO_LOSS: 1,
  DRAW: 1,
  LOSS: 0,
  BEST: 6, // results that count
  MIN_GAMES: 3, // to be in the cup
  PAIR_MAX: 2, // counted games with the same rival in one evening
  CUP_SIZE: 4,
  CALL_MS: 3 * 60_000, // a called cup player has this long to turn up (and to press ready)
  CHALLENGE_MS: 30_000,
  FRIENDLY_AFTER_MS: 20_000, // two who used up their counted games together wait this long for someone new
});

export const VENUE_DEFAULT_NAME = 'R22 · Meet, Watch, Eat & Play!';
const FILE = 'venue.json';
const MAX_MEMBERS = 200;
const MAX_GAMES = 2000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TIE_ORDER = ['sf1', 'sf2', 'third', 'final'];

const rid = (n = 9) => {
  let s = '';
  const bytes = crypto.randomBytes(n);
  for (let i = 0; i < n; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
};

/** A random token for the link: 12 characters, letters and digits (no look-alikes). */
export function newVenueToken() {
  return rid(12);
}

function freshEvening(prev = {}) {
  return {
    v: 1,
    token: prev.token || newVenueToken(),
    tv: prev.tv || newVenueToken(), // the TV screen's own link (?tv=…): it watches the cup, it does not play
    name: prev.name || VENUE_DEFAULT_NAME,
    open: false,
    evening: rid(8),
    openedAt: 0,
    closedAt: 0,
    phase: 'league', // 'league' | 'cup' | 'done'
    games: [], // counted league games: { id, at, a, b, ga, gb, so: 'a'|'b'|null, wo: 'a'|'b'|null } (wo: the side that left)
    names: {}, // dev -> the last nick seen in the Strefa this evening
    cup: null, // { drawnAt, seeds: [dev], ties: { sf1: { a, b, status, calledAt, roomCode, roomAt, ga, gb, so, wo, winner } , ... } }
  };
}

export class Venue {
  /**
   * @param {object} o
   * @param {string|null} o.dir  state directory (null: nothing is kept)
   * @param {(ws, obj) => void} o.send
   * @param {(ws) => ({ room, team } | null)} o.seatOf  the room seat a socket holds
   * @param {(a, b, venue) => object|null} o.createRoom  seat a (red) and b (blue) in a new room with `venue`
   * @param {(code) => object|null} o.getRoom
   * @param {(ws, room) => void} [o.spectate]  let a TV screen watch a room's match
   * @param {(room, reason) => void} o.closeRoom  end a room nobody plays in any more (the players back to the Strefa);
   *   reason: 'settled' (the organiser / a walkover), 'retry' (a cup match set up again), 'alone' (the rival left)
   */
  constructor({ dir = null, send, seatOf, createRoom, getRoom, closeRoom, spectate = null, now = () => Date.now() } = {}) {
    this.dir = dir;
    this.send = send;
    this.seatOf = seatOf;
    this.createRoom = createRoom;
    this.getRoom = getRoom;
    this.closeRoom = closeRoom;
    this.spectate = spectate;
    this.now = now;
    this.members = new Map(); // ws -> { id, dev, name, queuedAt, challengeTo, challengeAt, sig }
    this.tvs = new Set(); // the TV screens (they watch; never members)
    this.s = this._load() || freshEvening();
    this._saveTimer = null;
    this._sendTimer = null;
    this._liveSig = '';
  }

  // ------------------------------------------------------------------ persistence
  _load() {
    if (!this.dir) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.dir, FILE), 'utf8'));
      if (!raw || raw.v !== 1 || typeof raw.token !== 'string') return null;
      const s = { ...freshEvening(raw), ...raw };
      s.games = Array.isArray(raw.games) ? raw.games.slice(-MAX_GAMES) : [];
      s.names = raw.names && typeof raw.names === 'object' ? raw.names : {};
      // a room does not survive a restart: a cup match in a room is called again
      if (s.cup?.ties) {
        for (const tie of Object.values(s.cup.ties)) {
          if (tie.status === 'room') Object.assign(tie, { status: 'called', roomCode: null, roomAt: 0 });
        }
      }
      return s;
    } catch {
      return null;
    }
  }

  _save(now = false) {
    if (!this.dir) return;
    clearTimeout(this._saveTimer);
    const write = () => {
      try {
        const file = path.join(this.dir, FILE);
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(this.s));
        fs.renameSync(`${file}.tmp`, file);
      } catch (err) {
        console.warn('[venue] save failed:', err?.message || err);
      }
    };
    if (now) write();
    else this._saveTimer = setTimeout(write, 800);
  }

  dispose() {
    clearTimeout(this._sendTimer);
    if (this._saveTimer) this._save(true);
  }

  // ------------------------------------------------------------------ members
  /** A socket asks in with the link's token. */
  join(ws, token, name) {
    if (typeof token !== 'string' || !token || !safeEqual(token, this.s.token)) {
      this.send(ws, { type: 'venue', ok: false });
      return false;
    }
    if (!ws._dev) return false;
    let m = this.members.get(ws);
    if (!m) {
      if (this.members.size >= MAX_MEMBERS) {
        this.send(ws, { type: 'venue', ok: true, open: this.s.open, name: this.s.name, full: true });
        return true;
      }
      m = { id: rid(6), dev: ws._dev, name: name || 'Kibic', queuedAt: 0, challengeTo: null, challengeAt: 0 };
      this.members.set(ws, m);
    }
    if (name) m.name = name;
    if (this.s.open) this._noteName(m.dev, m.name);
    this._dirty(true);
    return true;
  }

  /** The nick changed on the screen (or with a request). */
  rename(ws, name) {
    const m = this.members.get(ws);
    if (!m || !name || name === m.name) return;
    m.name = name;
    if (this.s.open) this._noteName(m.dev, m.name);
    this._dirty();
  }

  _noteName(dev, name) {
    if (this.s.names[dev] === name) return;
    this.s.names[dev] = name;
    this._save();
  }

  leave(ws) {
    if (!this.members.delete(ws)) return;
    for (const m of this.members.values()) {
      if (m.challengeTo && !this._memberById(m.challengeTo)) m.challengeTo = null;
    }
    this._dirty();
  }

  isMember(ws) {
    return this.members.has(ws);
  }

  _memberById(id) {
    for (const [ws, m] of this.members) if (m.id === id) return { ws, m };
    return null;
  }

  _socketsOf(dev) {
    const out = [];
    for (const [ws, m] of this.members) if (m.dev === dev && ws.readyState === 1) out.push(ws);
    return out;
  }

  _free(ws) {
    return !this.seatOf(ws);
  }

  // ------------------------------------------------------------------ requests
  queue(ws, on) {
    const m = this.members.get(ws);
    if (!m) return;
    if (on) {
      if (!this.s.open) return;
      if (this.inCup(m.dev)) return this._note(ws, 'cup');
      if (!this._free(ws)) return;
      m.challengeTo = null;
      if (!m.queuedAt) m.queuedAt = this.now();
    } else {
      m.queuedAt = 0;
    }
    this._dirty();
    this.pair();
  }

  challenge(ws, toId) {
    const m = this.members.get(ws);
    if (!m) return;
    if (!toId) {
      m.challengeTo = null;
      this._dirty();
      return;
    }
    if (!this.s.open) return;
    if (this.inCup(m.dev)) return this._note(ws, 'cup');
    const target = this._memberById(String(toId));
    if (!target || target.m === m || target.m.dev === m.dev) return;
    if (this.inCup(target.m.dev) || !this._free(target.ws) || !this._free(ws)) return this._note(ws, 'busy', target.m.name);
    m.queuedAt = 0;
    m.challengeTo = target.m.id;
    m.challengeAt = this.now();
    this._dirty();
  }

  answer(ws, fromId, ok) {
    const me = this.members.get(ws);
    const from = this._memberById(String(fromId || ''));
    if (!me || !from || from.m.challengeTo !== me.id) return;
    from.m.challengeTo = null;
    if (!ok) {
      this._note(from.ws, 'declined', me.name);
      this._dirty();
      return;
    }
    if (!this.s.open || !this._free(from.ws) || !this._free(ws) || this.inCup(me.dev) || this.inCup(from.m.dev)) {
      this._note(ws, 'busy', from.m.name);
      this._dirty();
      return;
    }
    from.m.queuedAt = 0;
    me.queuedAt = 0;
    me.challengeTo = null;
    this.createRoom({ ws: from.ws, name: from.m.name }, { ws, name: me.name }, { kind: 'friendly', evening: this.s.evening });
    this._dirty();
  }

  _note(ws, key, name = '') {
    this.send(ws, { type: 'venue_note', key, name });
  }

  // ------------------------------------------------------------------ pairing (Szukam rywala)
  pairCount(a, b) {
    let n = 0;
    for (const g of this.s.games) if ((g.a === a && g.b === b) || (g.a === b && g.b === a)) n++;
    return n;
  }

  pair() {
    if (!this.s.open) return;
    const q = [];
    let changed = false;
    for (const [ws, m] of this.members) {
      if (!m.queuedAt) continue;
      if (ws.readyState !== 1 || !this._free(ws) || this.inCup(m.dev)) {
        m.queuedAt = 0;
        changed = true;
        continue;
      }
      q.push({ ws, m });
    }
    q.sort((x, y) => x.m.queuedAt - y.m.queuedAt);
    const league = this.s.phase === 'league';
    while (q.length >= 2) {
      let pick = null;
      // the oldest with the first who still has counted games left with them; else, after a while, the two oldest (a friendly)
      for (let i = 0; i < q.length && !pick; i++) {
        for (let j = i + 1; j < q.length; j++) {
          if (q[i].m.dev === q[j].m.dev) continue;
          if (!league || this.pairCount(q[i].m.dev, q[j].m.dev) < VENUE_RULES.PAIR_MAX) {
            pick = [i, j];
            break;
          }
        }
      }
      if (!pick) {
        if (this.now() - q[0].m.queuedAt < VENUE_RULES.FRIENDLY_AFTER_MS) break;
        const j = q.findIndex((x, k) => k > 0 && x.m.dev !== q[0].m.dev);
        if (j === -1) break;
        pick = [0, j];
      }
      const b = q.splice(pick[1], 1)[0];
      const a = q.splice(pick[0], 1)[0];
      a.m.queuedAt = 0;
      b.m.queuedAt = 0;
      changed = true;
      const counted = league && this.pairCount(a.m.dev, b.m.dev) < VENUE_RULES.PAIR_MAX;
      this.createRoom({ ws: a.ws, name: a.m.name }, { ws: b.ws, name: b.m.name }, { kind: counted ? 'league' : 'friendly', evening: this.s.evening, locked: counted });
    }
    if (changed) this._dirty();
  }

  // ------------------------------------------------------------------ results
  /** A venue room finished a match (index.js onRoomResult). winner: 'red' | 'blue' | null; quit: the team that left. */
  onResult(room, { quit = null, score = null, shootout = null, winner = null } = {}) {
    const v = room?.venue;
    if (!v || v.evening !== this.s.evening) return;
    const a = room.slots.red?.dev || null;
    const b = room.slots.blue?.dev || null;
    const ga = Math.max(0, score?.red | 0);
    const gb = Math.max(0, score?.blue | 0);
    const so = shootout === 'red' ? 'a' : shootout === 'blue' ? 'b' : null;
    const wo = quit === 'red' ? 'a' : quit === 'blue' ? 'b' : null;
    if (v.kind === 'league') {
      if (!this.s.open || this.s.phase !== 'league' || !a || !b || a === b) return;
      if (this.pairCount(a, b) >= VENUE_RULES.PAIR_MAX) return; // a rematch over the limit: a friendly
      this.s.games.push({ id: rid(6), at: this.now(), a, b, ga, gb, so, wo });
      if (this.s.games.length > MAX_GAMES) this.s.games.shift();
      for (const [dev, slot] of [[a, room.slots.red], [b, room.slots.blue]]) if (slot?.name) this._noteName(dev, slot.name);
      this._save();
      this._dirty();
      return;
    }
    if (v.kind === 'cup') {
      const tie = this.s.cup?.ties?.[v.tie];
      if (!tie || tie.status !== 'room' || tie.roomCode !== room.code) return;
      // red is always tie.a (createRoom seats a first)
      const won = winner === 'red' ? 'a' : winner === 'blue' ? 'b' : null;
      if (!won) {
        // no winner (both lines lost): play it again
        Object.assign(tie, { status: 'called', calledAt: this.now(), roomCode: null, roomAt: 0 });
      } else {
        Object.assign(tie, { status: 'done', ga, gb, so, wo, winner: won, roomCode: null, doneAt: this.now() });
        this._advance();
      }
      this._save();
      this._dirty(true);
    }
  }

  /** Points of one side of a game (null: the game does not count for that side). */
  static pointsOf(g, side) {
    if (g.wo) return g.wo === side ? VENUE_RULES.LOSS : null; // walkover: no points for the winner
    const mine = side === 'a' ? g.ga : g.gb;
    const theirs = side === 'a' ? g.gb : g.ga;
    if (mine !== theirs) return mine > theirs ? VENUE_RULES.WIN : VENUE_RULES.LOSS;
    if (g.so) return g.so === side ? VENUE_RULES.SO_WIN : VENUE_RULES.SO_LOSS;
    return VENUE_RULES.DRAW;
  }

  /** The evening's table, best first: [{ dev, name, pts, n, w, d, l, gf, ga, eligible, pos }]. */
  table() {
    const by = new Map();
    const res = (dev) => {
      if (!by.has(dev)) by.set(dev, []);
      return by.get(dev);
    };
    for (const g of this.s.games) {
      for (const side of ['a', 'b']) {
        const pts = Venue.pointsOf(g, side);
        if (pts == null) continue;
        const mine = side === 'a' ? g.ga : g.gb;
        const theirs = side === 'a' ? g.gb : g.ga;
        const level = mine === theirs;
        res(g[side]).push({
          pts,
          gf: g.wo ? 0 : mine,
          ga: g.wo ? 0 : theirs,
          at: g.at,
          vs: g[side === 'a' ? 'b' : 'a'],
          r: g.wo ? 'l' : !level ? (mine > theirs ? 'w' : 'l') : g.so ? (g.so === side ? 'w' : 'l') : 'd',
        });
      }
    }
    const rows = [];
    for (const [dev, list] of by) {
      const best = list
        .slice()
        .sort((x, y) => y.pts - x.pts || y.gf - y.ga - (x.gf - x.ga) || y.gf - x.gf || x.at - y.at)
        .slice(0, VENUE_RULES.BEST);
      const pts = best.reduce((s, x) => s + x.pts, 0);
      const gf = best.reduce((s, x) => s + x.gf, 0);
      const ga = best.reduce((s, x) => s + x.ga, 0);
      rows.push({
        dev,
        name: this.s.names[dev] || 'Kibic',
        pts,
        n: list.length,
        w: list.filter((x) => x.r === 'w').length,
        d: list.filter((x) => x.r === 'd').length,
        l: list.filter((x) => x.r === 'l').length,
        gf,
        ga,
        at: best.reduce((s, x) => Math.max(s, x.at), 0),
        eligible: list.length >= VENUE_RULES.MIN_GAMES,
        form: list.slice(-5).map((x) => x.r),
      });
    }
    rows.sort((x, y) => {
      if (x.eligible !== y.eligible) return x.eligible ? -1 : 1;
      if (y.pts !== x.pts) return y.pts - x.pts;
      const h = this._headToHead(x.dev, y.dev);
      if (h) return h;
      return y.gf - y.ga - (x.gf - x.ga) || y.gf - x.gf || x.at - y.at;
    });
    let pos = 0;
    for (const r of rows) r.pos = r.eligible ? ++pos : null;
    return rows;
  }

  /** Head to head of two players level on points: negative = x first. */
  _headToHead(x, y) {
    let px = 0;
    let py = 0;
    for (const g of this.s.games) {
      if (!((g.a === x && g.b === y) || (g.a === y && g.b === x))) continue;
      const sx = g.a === x ? 'a' : 'b';
      const sy = sx === 'a' ? 'b' : 'a';
      px += Venue.pointsOf(g, sx) ?? 0;
      py += Venue.pointsOf(g, sy) ?? 0;
    }
    return py - px;
  }

  // ------------------------------------------------------------------ cup
  /** Still playing (or waiting to play) in the cup. */
  inCup(dev) {
    const cup = this.s.cup;
    if (!cup || this.s.phase !== 'cup' || !cup.seeds.includes(dev)) return false;
    const last = ['third', 'final'].map((k) => cup.ties[k]).filter(Boolean);
    return !last.some((t) => t.status === 'done' && (t.a === dev || t.b === dev));
  }

  _advance() {
    const cup = this.s.cup;
    if (!cup) return;
    const t = cup.ties;
    const now = this.now();
    if (t.sf1 && t.sf2 && t.sf1.status === 'done' && t.sf2.status === 'done') {
      const win = (x) => (x.winner === 'a' ? x.a : x.b);
      const lose = (x) => (x.winner === 'a' ? x.b : x.a);
      if (t.final.status === 'wait' && !t.final.a) Object.assign(t.final, { a: win(t.sf1), b: win(t.sf2) });
      if (t.third?.status === 'wait' && !t.third.a) Object.assign(t.third, { a: lose(t.sf1), b: lose(t.sf2) });
    }
    // one match at a time (each one on the TV): the first that waits with both players known is called
    if (!TIE_ORDER.some((id) => t[id] && (t[id].status === 'called' || t[id].status === 'room'))) {
      const next = TIE_ORDER.map((id) => t[id]).find((x) => x && x.status === 'wait' && x.a && x.b);
      if (next) Object.assign(next, { status: 'called', calledAt: now });
    }
    const allDone = Object.values(t).every((x) => x.status === 'done');
    if (allDone) this.s.phase = 'done';
  }

  /** The admin's word: close the table and draw the cup. */
  startCup(rand = Math.random) {
    if (!this.s.open) return { ok: false, error: 'Strefa jest zamknięta.' };
    if (this.s.phase !== 'league') return { ok: false, error: 'Puchar już trwa albo się skończył.' };
    const top = this.table()
      .filter((r) => r.eligible)
      .slice(0, VENUE_RULES.CUP_SIZE)
      .map((r) => r.dev);
    if (top.length < 2) return { ok: false, error: `Za mało graczy z ${VENUE_RULES.MIN_GAMES} meczami (${top.length}).` };
    const now = this.now();
    const tie = (a, b, status) => ({ a, b, status, calledAt: status === 'called' ? now : 0, roomCode: null, roomAt: 0, ga: 0, gb: 0, so: null, wo: null, winner: null });
    let ties;
    let seeds;
    if (top.length >= 4) {
      seeds = top.slice();
      for (let i = seeds.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [seeds[i], seeds[j]] = [seeds[j], seeds[i]];
      }
      ties = { sf1: tie(seeds[0], seeds[1], 'called'), sf2: tie(seeds[2], seeds[3], 'wait'), third: tie(null, null, 'wait'), final: tie(null, null, 'wait') };
    } else {
      seeds = top.slice(0, 2);
      ties = { final: tie(seeds[0], seeds[1], 'called') };
    }
    this.s.cup = { drawnAt: now, qualified: top.slice(), seeds, ties };
    this.s.phase = 'cup';
    for (const [, m] of this.members) {
      if (seeds.includes(m.dev)) {
        m.queuedAt = 0;
        m.challengeTo = null;
      }
    }
    this._save(true);
    this._dirty(true);
    return { ok: true };
  }

  /** The admin's word on a cup match: `winner` ('a' | 'b') by walkover. */
  walkover(id, winner) {
    const tie = this.s.cup?.ties?.[id];
    if (!tie || !tie.a || !tie.b || (winner !== 'a' && winner !== 'b')) return { ok: false, error: 'Nie ma takiego meczu.' };
    const room = tie.roomCode ? this.getRoom(tie.roomCode) : null;
    Object.assign(tie, { status: 'done', winner, wo: winner === 'a' ? 'b' : 'a', ga: 0, gb: 0, so: null, roomCode: null, doneAt: this.now() });
    if (room) this.closeRoom(room, 'settled'); // the organiser's word ends it, even mid-match (the TV moves on)
    this._advance();
    this._save(true);
    this._dirty(true);
    return { ok: true };
  }

  /** The admin's word: play a cup match again (a dispute). */
  replay(id) {
    const tie = this.s.cup?.ties?.[id];
    if (!tie || !tie.a || !tie.b) return { ok: false, error: 'Nie ma takiego meczu.' };
    const room = tie.roomCode ? this.getRoom(tie.roomCode) : null;
    if (room) this.closeRoom(room, 'settled');
    // one match at a time: another one called (not in a room yet) waits again
    for (const other of Object.values(this.s.cup.ties)) if (other !== tie && other.status === 'called') other.status = 'wait';
    Object.assign(tie, { status: 'called', calledAt: this.now(), roomCode: null, roomAt: 0, ga: 0, gb: 0, so: null, wo: null, winner: null });
    if (this.s.phase === 'done') this.s.phase = 'cup';
    this._save(true);
    this._dirty(true);
    return { ok: true };
  }

  /** The admin's word: take a league game off the table. */
  undoGame(id) {
    const i = this.s.games.findIndex((g) => g.id === id);
    if (i === -1) return { ok: false, error: 'Nie ma takiego meczu.' };
    this.s.games.splice(i, 1);
    this._save(true);
    this._dirty(true);
    return { ok: true };
  }

  // ------------------------------------------------------------------ the admin
  open({ keep = false } = {}) {
    if (!keep || !this.s.openedAt) {
      const prev = this.s;
      this.s = freshEvening(prev);
    }
    this.s.open = true;
    this.s.openedAt = this.now();
    this.s.closedAt = 0;
    for (const m of this.members.values()) this._noteName(m.dev, m.name);
    this._save(true);
    this._dirty(true);
    return { ok: true };
  }

  close() {
    this.s.open = false;
    this.s.closedAt = this.now();
    for (const m of this.members.values()) {
      m.queuedAt = 0;
      m.challengeTo = null;
    }
    this._save(true);
    this._dirty(true);
    return { ok: true };
  }

  newToken() {
    this.s.token = newVenueToken();
    this._save(true);
    return { ok: true, token: this.s.token };
  }

  newTvToken() {
    this.s.tv = newVenueToken();
    for (const ws of this.tvs) this.send(ws, { type: 'venue_tv', ok: false });
    this.tvs.clear();
    this._save(true);
    return { ok: true };
  }

  setName(name) {
    const n = String(name || '').trim().slice(0, 48);
    if (!n) return { ok: false, error: 'Pusta nazwa.' };
    this.s.name = n;
    this._save(true);
    this._dirty(true);
    return { ok: true };
  }

  /** The admin's view: everything, with device codes for the prize desk. */
  status() {
    const table = this.table();
    const nm = (dev) => (dev ? this.s.names[dev] || 'Kibic' : null);
    return {
      open: this.s.open,
      name: this.s.name,
      token: this.s.token,
      tv: this.s.tv,
      tvScreens: this.tvs.size,
      phase: this.s.phase,
      openedAt: this.s.openedAt ? new Date(this.s.openedAt).toISOString() : null,
      members: this.members.size,
      present: [...this.members.values()].map((m) => ({ name: m.name, code: this.codeOf(m.dev), queued: Boolean(m.queuedAt) })),
      table: table.map((r) => ({ pos: r.pos, name: r.name, code: this.codeOf(r.dev), pts: r.pts, n: r.n, w: r.w, d: r.d, l: r.l, gf: r.gf, ga: r.ga })),
      games: this.s.games.map((g) => ({ id: g.id, at: new Date(g.at).toISOString(), a: nm(g.a), b: nm(g.b), score: `${g.ga}:${g.gb}`, so: g.so, wo: g.wo })),
      cup: this.s.cup
        ? Object.fromEntries(
            Object.entries(this.s.cup.ties).map(([k, t]) => [
              k,
              { a: nm(t.a), aCode: t.a ? this.codeOf(t.a) : null, b: nm(t.b), bCode: t.b ? this.codeOf(t.b) : null, status: t.status, score: t.status === 'done' ? `${t.ga}:${t.gb}` : null, so: t.so, wo: t.wo, winner: t.winner ? nm(t[t.winner]) : null },
            ])
          )
        : null,
    };
  }

  /** The player's code for the prize desk this evening (4 characters from the device id). */
  codeOf(dev) {
    const h = crypto.createHash('sha256').update(`${dev}|${this.s.evening}`).digest();
    let s = '';
    for (let i = 0; i < 4; i++) s += CODE_ALPHABET[h[i] % CODE_ALPHABET.length];
    return s;
  }

  // ------------------------------------------------------------------ the clock (index.js, every 2 s)
  tick() {
    const now = this.now();
    for (const m of this.members.values()) {
      if (m.challengeTo && now - m.challengeAt > VENUE_RULES.CHALLENGE_MS) {
        m.challengeTo = null;
        this._dirty();
      }
    }
    // a Strefa room whose rival walked out of the dressing room: the one left goes back to the Strefa
    for (const ws of this.members.keys()) {
      const room = this.seatOf(ws)?.room;
      if (room?.venue && room.venue.kind !== 'cup' && room.status === 'lobby' && room.playerCount < 2) this.closeRoom(room, 'alone');
    }
    if (this.s.open) this.pair();
    if (this.s.open && this.s.phase === 'cup') this._tickCup(now);
    // live scores and who is in a match: re-send when they changed
    this._watch();
    const sig = this._peopleSig();
    if (sig !== this._liveSig) {
      this._liveSig = sig;
      this._dirty();
    }
  }

  _tickCup(now) {
    for (const id of TIE_ORDER) {
      const tie = this.s.cup.ties[id];
      if (!tie || !tie.a || !tie.b) continue;
      if (tie.status === 'room') {
        const room = this.getRoom(tie.roomCode);
        const gone = !room || (room.playerCount < 2 && room.status === 'lobby');
        if (gone) {
          if (room) this.closeRoom(room, 'retry');
          Object.assign(tie, { status: 'called', roomCode: null, roomAt: 0 });
          this._save();
          this._dirty(true);
          continue;
        }
        if (room.status === 'fulltime') continue; // the result is on its way (or the players are leaving)
        // in the room but not ready for CALL_MS: the one who is ready wins by walkover
        if (room.status === 'lobby' && now - tie.roomAt > VENUE_RULES.CALL_MS) {
          const ra = Boolean(room.slots.red?.ready);
          const rb = Boolean(room.slots.blue?.ready);
          if (ra !== rb) {
            this.closeRoom(room, 'settled');
            Object.assign(tie, { status: 'done', winner: ra ? 'a' : 'b', wo: ra ? 'b' : 'a', ga: 0, gb: 0, so: null, roomCode: null, doneAt: now });
            this._advance();
            this._save();
            this._dirty(true);
          }
        }
        continue;
      }
      if (tie.status !== 'called') continue;
      const wa = this._socketsOf(tie.a);
      const wb = this._socketsOf(tie.b);
      const fa = wa.find((ws) => this._free(ws));
      const fb = wb.find((ws) => this._free(ws));
      if (fa && fb) {
        for (const ws of [fa, fb]) {
          const m = this.members.get(ws);
          if (m) {
            m.queuedAt = 0;
            m.challengeTo = null;
          }
        }
        const room = this.createRoom(
          { ws: fa, name: this.members.get(fa)?.name },
          { ws: fb, name: this.members.get(fb)?.name },
          { kind: 'cup', tie: id, evening: this.s.evening, locked: true }
        );
        if (room) {
          Object.assign(tie, { status: 'room', roomCode: room.code, roomAt: now });
          this._save();
          this._dirty(true);
        }
        continue;
      }
      if (now - tie.calledAt > VENUE_RULES.CALL_MS) {
        const ha = wa.length > 0;
        const hb = wb.length > 0;
        if (ha !== hb) {
          Object.assign(tie, { status: 'done', winner: ha ? 'a' : 'b', wo: ha ? 'b' : 'a', ga: 0, gb: 0, so: null, doneAt: now });
          this._advance();
          this._save();
          this._dirty(true);
        }
      }
    }
  }

  _peopleSig() {
    let s = '';
    for (const [ws, m] of this.members) {
      const seat = this.seatOf(ws);
      const room = seat?.room;
      s += `${m.id}${room ? `${room.status}${room.engine?.score?.red ?? ''}-${room.engine?.score?.blue ?? ''}` : m.queuedAt ? 'q' : 'f'}|`;
    }
    return s;
  }

  // ------------------------------------------------------------------ what each member sees
  _dirty(soon = false) {
    if (this._sendTimer) {
      if (!soon) return;
      clearTimeout(this._sendTimer);
    }
    this._sendTimer = setTimeout(
      () => {
        this._sendTimer = null;
        this.broadcast();
      },
      soon ? 30 : 250
    );
    this._sendTimer.unref?.();
  }

  broadcast() {
    const shared = this._shared();
    for (const [ws, m] of this.members) {
      if (ws.readyState !== 1) continue;
      this.send(ws, this.viewFor(ws, m, shared));
    }
    if (this.tvs.size) {
      const tv = this.tvView(shared);
      for (const ws of this.tvs) if (ws.readyState === 1) this.send(ws, tv);
      this._watch();
    }
  }

  _shared() {
    const table = this.s.open || this.s.games.length ? this.table() : [];
    const people = [];
    for (const [ws, m] of this.members) {
      const seat = this.seatOf(ws);
      const room = seat?.room;
      let st = m.queuedAt ? 'queue' : 'free';
      let vs = null;
      let sc = null;
      if (room) {
        st = room.status === 'playing' || room.status === 'countdown' ? 'play' : 'lobby';
        const other = room.slots[seat.team === 'red' ? 'blue' : 'red'];
        vs = other?.name || null;
        const s = room.engine?.score;
        if (st === 'play' && s) sc = seat.team === 'red' ? `${s.red}:${s.blue}` : `${s.blue}:${s.red}`;
      }
      people.push({ id: m.id, dev: m.dev, name: m.name, st, vs, sc, cup: this.inCup(m.dev) });
    }
    return { table, people };
  }

  viewFor(ws, m, shared = this._shared()) {
    const s = this.s;
    if (!s.open) {
      return { type: 'venue', ok: true, open: false, name: s.name };
    }
    const nm = (dev) => (dev ? s.names[dev] || 'Kibic' : null);
    const seat = this.seatOf(ws);
    const incoming = [];
    for (const [, o] of this.members) {
      if (o.challengeTo === m.id) incoming.push({ id: o.id, name: o.name });
    }
    const outTo = m.challengeTo ? this._memberById(m.challengeTo)?.m : null;
    const { cup, myTie, myNext } = this._cupView(m.dev);
    const meRow = shared.table.find((r) => r.dev === m.dev) || null;
    return {
      type: 'venue',
      ok: true,
      open: true,
      name: s.name,
      phase: s.phase,
      code: this.codeOf(m.dev),
      rules: { best: VENUE_RULES.BEST, min: VENUE_RULES.MIN_GAMES, pair: VENUE_RULES.PAIR_MAX, cup: VENUE_RULES.CUP_SIZE },
      me: {
        id: m.id,
        queued: Boolean(m.queuedAt),
        inRoom: Boolean(seat),
        inCup: this.inCup(m.dev),
        out: outTo ? { id: outTo.id, name: outTo.name } : null,
        games: meRow?.n || 0,
        pos: meRow?.pos || null,
      },
      incoming,
      people: shared.people.slice(0, 80).map((p) => ({ id: p.id, name: p.name, st: p.st, vs: p.vs, sc: p.sc, cup: p.cup, me: p.dev === m.dev })),
      table: shared.table.slice(0, 60).map((r) => ({
        pos: r.pos,
        name: r.name,
        pts: r.pts,
        n: r.n,
        w: r.w,
        d: r.d,
        l: r.l,
        gf: r.gf,
        ga: r.ga,
        form: r.form,
        me: r.dev === m.dev,
        q: s.cup ? s.cup.qualified?.includes(r.dev) : false,
      })),
      cup,
      myTie,
      myNext,
    };
  }

  /** The cup as one viewer sees it (meDev: the viewer's device, null for the TV): { cup, myTie, myNext, current }. */
  _cupView(meDev = null) {
    const s = this.s;
    if (!s.cup) return { cup: null, myTie: null, myNext: null, current: null };
    const nm = (dev) => (dev ? s.names[dev] || 'Kibic' : null);
    const labelOrder = TIE_ORDER.filter((id) => s.cup.ties[id]);
    let myTie = null;
    let myNext = null;
    let current = null;
    const ties = [];
    for (const id of labelOrder) {
      const t = s.cup.ties[id];
      const side = (dev) => (dev ? { name: nm(dev), me: Boolean(meDev) && dev === meDev } : null);
      const room = t.status === 'room' ? this.getRoom(t.roomCode) : null;
      const sc = room?.engine?.score;
      const live = (room?.status === 'playing' || room?.status === 'fulltime') && sc ? `${sc.red}:${sc.blue}` : null;
      ties.push({
        id,
        a: side(t.a),
        b: side(t.b),
        status: t.status === 'room' ? 'play' : t.status,
        score: t.status === 'done' && !t.wo ? `${t.ga}:${t.gb}` : null,
        so: t.so,
        wo: t.wo,
        winner: t.winner,
        live,
      });
      if (t.status === 'called' || t.status === 'room') {
        current = {
          id,
          a: nm(t.a),
          b: nm(t.b),
          stage: t.status === 'called' ? 'called' : room?.status === 'playing' ? 'play' : room?.status === 'countdown' ? 'countdown' : room?.status === 'fulltime' ? 'fulltime' : 'lobby',
          live,
          leftSec: t.status === 'called' ? Math.max(0, Math.ceil((t.calledAt + VENUE_RULES.CALL_MS - this.now()) / 1000)) : null,
        };
      }
      if (!meDev || (t.a !== meDev && t.b !== meDev)) continue;
      const mineA = t.a === meDev;
      if (t.status === 'called' || t.status === 'room') {
        myTie = {
          id,
          vs: nm(mineA ? t.b : t.a),
          status: t.status === 'room' ? 'play' : 'called',
          leftSec: t.status === 'called' ? Math.max(0, Math.ceil((t.calledAt + VENUE_RULES.CALL_MS - this.now()) / 1000)) : null,
          here: this._socketsOf(mineA ? t.b : t.a).length > 0,
        };
      } else if (t.status === 'wait' && !myNext) {
        myNext = { id, vs: nm(mineA ? t.b : t.a) };
      }
    }
    const fin = s.cup.ties.final;
    const thr = s.cup.ties.third;
    const cup = {
      drawnAt: s.cup.drawnAt,
      ties,
      champion: fin?.status === 'done' ? nm(fin.winner === 'a' ? fin.a : fin.b) : null,
      second: fin?.status === 'done' ? nm(fin.winner === 'a' ? fin.b : fin.a) : null,
      third: thr?.status === 'done' ? nm(thr.winner === 'a' ? thr.a : thr.b) : null,
      meChampion: Boolean(meDev) && fin?.status === 'done' && (fin.winner === 'a' ? fin.a : fin.b) === meDev,
    };
    return { cup, myTie: myTie && !myTie.vs ? null : myTie, myNext, current };
  }

  // ------------------------------------------------------------------ the TV (?tv=…)
  /** A screen by the big TV asks in with the TV link's token. */
  tvJoin(ws, token) {
    if (typeof token !== 'string' || !token || !safeEqual(token, this.s.tv)) {
      this.send(ws, { type: 'venue_tv', ok: false });
      return false;
    }
    this.tvs.add(ws);
    this.send(ws, this.tvView());
    this._watch();
    return true;
  }

  tvLeave(ws) {
    this.tvs.delete(ws);
  }

  /** Each TV watches the cup match being played (MatchRoom spectators). */
  _watch() {
    if (!this.spectate || !this.tvs.size || !this.s.cup) return;
    for (const id of TIE_ORDER) {
      const t = this.s.cup.ties[id];
      if (t?.status !== 'room') continue;
      const room = this.getRoom(t.roomCode);
      if (!room) continue;
      for (const ws of this.tvs) if (ws.readyState === 1 && ws._spectating !== room) this.spectate(ws, room);
    }
  }

  tvView(shared = this._shared()) {
    const s = this.s;
    if (!s.open) return { type: 'venue_tv', ok: true, open: false, name: s.name };
    const { cup, current } = this._cupView(null);
    // the Strefa's matches right now: one line per room (lobby = picking squads)
    const live = [];
    const seen = new Set();
    for (const [ws] of this.members) {
      const room = this.seatOf(ws)?.room;
      if (!room || seen.has(room.code) || !room.venue) continue;
      seen.add(room.code);
      const sc = room.engine?.score;
      const playing = room.status === 'playing' || room.status === 'countdown' || room.status === 'fulltime';
      live.push({
        a: room.slots.red?.name || '—',
        b: room.slots.blue?.name || '—',
        sc: playing && sc ? `${sc.red}:${sc.blue}` : null,
        st: playing ? 'play' : 'lobby',
        kind: room.venue.kind,
        tie: room.venue.tie || null,
      });
    }
    live.sort((x, y) => (x.kind === 'cup' ? -1 : 0) - (y.kind === 'cup' ? -1 : 0) || (x.st === 'play' ? -1 : 0) - (y.st === 'play' ? -1 : 0));
    return {
      type: 'venue_tv',
      ok: true,
      open: true,
      name: s.name,
      phase: s.phase,
      present: shared.people.length,
      rules: { best: VENUE_RULES.BEST, min: VENUE_RULES.MIN_GAMES, cup: VENUE_RULES.CUP_SIZE },
      live: live.slice(0, 6),
      table: shared.table.slice(0, 12).map((r) => ({ pos: r.pos, name: r.name, pts: r.pts, n: r.n, w: r.w, d: r.d, l: r.l, gf: r.gf, ga: r.ga, form: r.form, q: s.cup ? s.cup.qualified?.includes(r.dev) : false })),
      cup,
      current,
    };
  }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
