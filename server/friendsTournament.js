// TURNIEJ ZNAJOMYCH: the Strefa's evening (venue.js) for a group of friends, set up from the online screen.
// Anyone online creates one and gets a 5-character code (a room's code has 4: the same "Dołącz kodem" box takes both)
// and a link (?t=CODE). Inside it is the Strefa's lobby: who is here, "Szukam rywala" for the TABLE, "Wyzwij" for a
// friendly, then the CUP of the best four (two drawn semifinals, the third place, the final, one after another).
// What differs from the Strefa:
//   - no organiser with a script: the one who set it up (the owner, who plays too) chooses when the cup starts
//     (CUP_MINUTES after the start, 60 by default) and can start it earlier; at that time the cup is drawn by itself
//     (it waits for table games still being played, at most CUP_WAIT_MS, and tries again while fewer than 2 have
//     played their MIN_GAMES)
//   - any device may play (no phone-only rule), no prize code, no TV screen; a match being played can be watched
//     with its room code (index.js watch_room lets a tournament's room in)
//   - small groups: at most MAX_MEMBERS present, and up to 3 counted games with the same friend (with two friends
//     only, the cup is still possible: a final after 3 games each)
//   - it ends by itself: CLOSE_AFTER_FINAL_MS after the final, after IDLE_MS with nobody in it, or MAX_LIFE_MS after
//     the start; the owner can end it at once
// Kept in the state directory (tour-CODE.json) like the Strefa's evening, so a server restart does not lose the table.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Venue, VENUE_RULES, freshEvening } from './venue.js';

export const TOUR_RULES = Object.freeze({ ...VENUE_RULES, PAIR_MAX: 3 });
export const CUP_MINUTES = Object.freeze([30, 45, 60, 90, 120]);
const DEFAULT_CUP_MIN = 60;
const MAX_MEMBERS = 16;
const CUP_WAIT_MS = 6 * 60_000; // table games still being played at cup time: the draw waits for them this long at most
const CLOSE_AFTER_FINAL_MS = 30 * 60_000; // the champion stays on the screens
const IDLE_MS = 20 * 60_000; // nobody in it
const MAX_LIFE_MS = 8 * 3600_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const TOUR_CODE_LEN = 5;
const FILE_RE = /^tour-([A-Z2-9]{5})\.json$/;

/** A new tournament code: 5 characters, no look-alikes. */
export function newTourCode() {
  const bytes = crypto.randomBytes(TOUR_CODE_LEN);
  let s = '';
  for (let i = 0; i < TOUR_CODE_LEN; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}

/** A string that may be a tournament code (upper case). */
export function isTourCode(s) {
  return typeof s === 'string' && new RegExp(`^[${CODE_ALPHABET}]{${TOUR_CODE_LEN}}$`).test(s);
}

const fileOf = (code) => `tour-${code}.json`;

export class FriendsTournament extends Venue {
  /**
   * @param {object} o  Venue's options (send, seatOf, createRoom, getRoom, closeRoom, canSeat, dir, now) and:
   * @param {string} o.code
   * @param {string|null} [o.ownerDev]  the creator's device (a new tournament); omitted: loaded from its file
   * @param {string} [o.ownerName]
   */
  constructor({ code, ownerDev = null, ownerName = '', ...deps }) {
    super({ ...deps, file: fileOf(code), maxMembers: MAX_MEMBERS, rules: TOUR_RULES, kind: 'friends' });
    this.code = code;
    this.dead = false;
    if (this.s.token !== code || this.s.kind !== 'friends') {
      if (!ownerDev) {
        this.dead = true; // a file that is not this tournament's
        return;
      }
      const now = this.now();
      const name = String(ownerName || 'Kibic').slice(0, 18);
      this.s = {
        ...freshEvening({ token: code, name }),
        kind: 'friends',
        open: true,
        openedAt: now,
        phoneOnly: false,
        owner: ownerDev,
        ownerName: name,
        cupMin: DEFAULT_CUP_MIN,
        cupAt: now + DEFAULT_CUP_MIN * 60_000,
        cupWait: 0,
        cupErr: '',
        seenAt: now,
      };
      this._noteName(ownerDev, name);
      this._save(true);
    }
    // (the Strefa's TV link is not used: nobody gets it)
  }

  /** The tournaments kept in the state directory (a restart): [FriendsTournament]. depsFor(code): Venue's options. */
  static loadAll(dir, depsFor) {
    const out = [];
    if (!dir) return out;
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return out;
    }
    for (const n of names) {
      const m = FILE_RE.exec(n);
      if (!m) continue;
      const tour = new FriendsTournament({ ...depsFor(m[1]), code: m[1] });
      if (tour.dead || tour.expired()) tour.remove();
      else out.push(tour);
    }
    return out;
  }

  /** In with the code (index.js checked it); a full tournament says so instead (no seat taken). */
  join(ws, token, name) {
    if (!this.members.has(ws) && this.members.size >= this.maxMembers) {
      this.send(ws, { type: 'venue', ok: false, full: true });
      return false;
    }
    return super.join(ws, token, name);
  }

  isOwner(ws) {
    return Boolean(ws?._dev) && ws._dev === this.s.owner;
  }

  // ------------------------------------------------------------------ the owner's word
  /** When the cup starts: minutes after the start (CUP_MINUTES). */
  setCupMinutes(ws, min) {
    if (!this.isOwner(ws) || this.s.phase !== 'league' || !this.s.open) return false;
    const m = Number(min);
    if (!CUP_MINUTES.includes(m)) return false;
    this.s.cupMin = m;
    this.s.cupAt = this.s.openedAt + m * 60_000;
    this.s.cupWait = 0;
    this.s.cupErr = '';
    this._save();
    this._dirty(true);
    return true;
  }

  /** The cup now (it still waits for table games being played, like at its time). */
  cupNow(ws) {
    if (!this.isOwner(ws) || this.s.phase !== 'league' || !this.s.open) return false;
    this.s.cupAt = Math.min(this.s.cupAt, this.now());
    this.s.cupMin = 0; // ("now": no longer one of the times)
    this._save();
    this._autoCup(this.now());
    this._dirty(true);
    return true;
  }

  /** The owner ends it: everyone is told, index.js removes it on its next tick. */
  end(ws) {
    if (!this.isOwner(ws)) return false;
    this.close();
    return true;
  }

  // ------------------------------------------------------------------ the clock
  /**
   * Cup time has come and two or more have played their games: no new table games (the draw is near). While fewer
   * have, table games go on counting (a cup started too early must not turn every game into a friendly).
   */
  _cupDue() {
    if (this.s.phase !== 'league' || !this.s.open || this.now() < this.s.cupAt) return false;
    return this.table().filter((r) => r.eligible).length >= 2;
  }

  tick() {
    const now = this.now();
    if (this.members.size) this.s.seenAt = now;
    super.tick();
    if (this.s.open && this.s.phase === 'league') this._autoCup(now);
  }

  _autoCup(now) {
    const s = this.s;
    if (s.phase !== 'league' || !s.open || now < s.cupAt) return;
    if (!this._cupDue()) {
      // fewer than 2 with their games: the table goes on, the cup is drawn once two have them
      if (!s.cupErr) {
        s.cupErr = 'short';
        this._save();
        this._dirty();
      }
      return;
    }
    const busy = this._leagueRoomsBusy();
    if (busy && now < this.s.cupAt + CUP_WAIT_MS) {
      if (!this.s.cupWait) {
        this.s.cupWait = now;
        this._dirty();
      }
      return;
    }
    const r = this.startCup();
    if (r.ok) {
      s.cupErr = '';
      s.cupWait = 0;
    }
  }

  /** Over: ended by the owner, long after the final, nobody in it for a while, or simply too old. */
  expired(now = this.now()) {
    const s = this.s;
    if (this.dead || !s.open) return true;
    if (now - s.openedAt > MAX_LIFE_MS) return true;
    if (!this.members.size && now - (s.seenAt || s.openedAt) > IDLE_MS) return true;
    const finalAt = s.cup?.ties?.final?.doneAt || 0;
    return s.phase === 'done' && finalAt > 0 && now - finalAt > CLOSE_AFTER_FINAL_MS;
  }

  /** Gone for good: everyone still in it is told, the file goes. */
  remove() {
    clearTimeout(this._sendTimer);
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    for (const ws of this.members.keys()) if (ws.readyState === 1) this.send(ws, { type: 'venue', ok: false, ended: true });
    for (const ws of this.members.keys()) if (ws._tour === this) ws._tour = null;
    this.members.clear();
    this.dead = true;
    if (!this.dir) return;
    try {
      fs.rmSync(path.join(this.dir, this.file), { force: true });
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ what a friend sees
  viewFor(ws, m, shared = this._shared()) {
    const v = super.viewFor(ws, m, shared);
    if (!v.open) return v;
    const s = this.s;
    const now = this.now();
    delete v.code; // no prize desk
    v.tour = {
      code: this.code,
      owner: m.dev === s.owner,
      ownerName: s.names[s.owner] || s.ownerName || 'Kibic',
      cupMin: s.cupMin,
      cupMinutes: CUP_MINUTES,
      cupLeftSec: s.phase === 'league' ? Math.max(0, Math.ceil((s.cupAt - now) / 1000)) : null,
      cupWait: s.phase === 'league' && Boolean(s.cupWait), // the draw waits for table games still being played
      cupShort: s.phase === 'league' && Boolean(s.cupErr), // cup time, but fewer than 2 have played their games
      present: this.members.size,
      max: this.maxMembers,
    };
    return v;
  }
}
