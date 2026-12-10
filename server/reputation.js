// Online: who walks out of quick matches. No accounts, so a player is a device: a random id the server
// signs and the browser keeps (localStorage). Clearing it gives a fresh id, so the address (IPv4 / IPv6 /64)
// backs it up, more gently (a school or a mobile network shares one address).
//
//   - quitting a quick match in progress (leaving, or a dropped line not back within the reconnect grace)
//     is a strike; strikes count within a day (24 h without a quit clears them)
//   - 1st strike: a warning, 2nd: 2 min without quick matches, 3rd: 15 min, then 1 h each
//   - an unknown device (no matches yet) on an address with 3+ quits in 24 h: 2 min, 5+: 15 min
//   - a finished match (or one the rival walked out of) counts as completed; reliability = completed share
//   - private rooms (a code from a friend) are not counted at all
//
// RANKING (same records): an Elo rating per device from its quick matches (start ELO_START; the first
// ELO_PROVISIONAL matches move it faster), shown as 1..5 stars (STAR_FROM). Walking out is a loss. The
// quick-match queue pairs by it (matchmaking.js).
//
// State survives restarts in $STATE_DIRECTORY/reputation.json (systemd StateDirectory=), else memory only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 24 * 3600 * 1000;
const STRIKE_COOLDOWN_MS = [0, 2 * 60_000, 15 * 60_000, 60 * 60_000]; // by strike (1st, 2nd, 3rd, 4th+)
const IP_STEPS = [
  { quits: 5, ms: 15 * 60_000 },
  { quits: 3, ms: 2 * 60_000 },
];
const IP_KEEP = 12; // quit times kept per address
const LOW_MIN_PLAYED = 5; // reliability means something from this many matches
const LOW_RELIABILITY = 0.7;
const KEEP_MS = 90 * DAY_MS; // forget devices / addresses not seen for this long
const MAX_DEVICES = 100_000;
const MAX_IPS = 50_000;
const SAVE_EVERY_MS = 60_000; // also pruning
const SAVE_SOON_MS = 2_000;
const ID_RE = /^[A-Za-z0-9_-]{16}$/;
export const ELO_START = 1000;
const ELO_K = 24;
const ELO_K_NEW = 48; // the first matches: find his level quickly
const ELO_PROVISIONAL = 5;
const ELO_MIN = 100;
const ELO_MAX = 3000;
export const STAR_FROM = [0, 850, 950, 1100, 1250]; // 1..5 stars from this rating (a new player: 3)

/** Stars 1..5 for a rating. */
export function starsOf(elo) {
  let s = 1;
  for (let i = 1; i < STAR_FROM.length; i++) if (elo >= STAR_FROM[i]) s = i + 1;
  return s;
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

export class Reputation {
  /** dir: where to keep the state (null = memory only, a new signing key per process). */
  constructor({ dir = null, now = () => Date.now(), log = console } = {}) {
    this.dir = dir;
    this.now = now;
    this.log = log;
    this.devices = new Map(); // id -> { s, lq, until, done, quit, seen, warn, e (Elo), g (rated matches) }
    this.ips = new Map(); // ipKey -> [quit times]
    this._dirty = false;
    this.persistent = false; // the key (and so the records) survive a restart
    this.secret = this._loadSecret();
    this._load();
    this._timer = setInterval(() => {
      this._prune();
      this.save();
    }, SAVE_EVERY_MS);
    this._timer.unref?.();
  }

  get size() {
    return this.devices.size;
  }

  // ------------------------------------------------------------------ device ids
  _sign(id) {
    return b64url(crypto.createHmac('sha256', this.secret).update(id).digest()).slice(0, 22);
  }

  /** The device id in a token the browser sent, or null (missing, malformed, not signed by us). */
  verify(token) {
    if (typeof token !== 'string' || token.length > 64) return null;
    const [id, sig] = token.split('.');
    if (!ID_RE.test(id || '') || typeof sig !== 'string' || sig.length !== 22) return null;
    const want = Buffer.from(this._sign(id));
    const got = Buffer.from(sig);
    return got.length === want.length && crypto.timingSafeEqual(got, want) ? id : null;
  }

  /** The device behind a hello: { id, token, fresh } (fresh = a new id the browser should keep). */
  device(token) {
    const id = this.verify(token);
    if (id) {
      const r = this.devices.get(id);
      if (r) r.seen = this.now();
      return { id, token, fresh: false };
    }
    const nid = b64url(crypto.randomBytes(12));
    return { id: nid, token: `${nid}.${this._sign(nid)}`, fresh: true };
  }

  _rec(id, create = false) {
    if (!id) return null;
    let r = this.devices.get(id);
    if (!r && create) {
      if (this.devices.size >= MAX_DEVICES) this._prune(true);
      r = { s: 0, lq: 0, until: 0, done: 0, quit: 0, seen: this.now(), warn: 0, e: ELO_START, g: 0 };
      this.devices.set(id, r);
    }
    return r || null;
  }

  /** Strikes still counting now (a day without a quit clears them). */
  _strikes(r, now) {
    return r && r.s > 0 && now - r.lq < DAY_MS ? r.s : 0;
  }

  // ------------------------------------------------------------------ results
  /** A quick match the device walked out of. Returns { strikes, cooldownMs }. */
  noteQuit(id, ip) {
    const now = this.now();
    const r = this._rec(id, true);
    const strikes = this._strikes(r, now) + 1;
    const cooldownMs = STRIKE_COOLDOWN_MS[Math.min(strikes, STRIKE_COOLDOWN_MS.length) - 1];
    r.s = strikes;
    r.lq = now;
    r.until = cooldownMs ? now + cooldownMs : 0;
    r.quit += 1;
    r.seen = now;
    r.warn = strikes; // told on the next hello / screen (leaving usually closes the match screen)
    if (ip) {
      if (!this.ips.has(ip) && this.ips.size >= MAX_IPS) this._prune(true);
      const list = (this.ips.get(ip) || []).filter((t) => now - t < DAY_MS);
      list.push(now);
      this.ips.set(ip, list.slice(-IP_KEEP));
    }
    this._touch();
    return { strikes, cooldownMs };
  }

  /** A quick match the device played to the end (or the rival walked out of). */
  noteComplete(id) {
    const r = this._rec(id, true);
    if (!r) return;
    r.done += 1;
    r.seen = this.now();
    this._touch();
  }

  /**
   * RANKING: a quick match between devices a and b is over; scoreA = 1 (a won) / 0.5 / 0 (b won; walking out is
   * a loss). Returns { a: { elo, delta, stars }, b: ... }.
   */
  noteRated(a, b, scoreA) {
    const ra = this._rec(a, true);
    const rb = this._rec(b, true);
    if (!ra || !rb || a === b) return null;
    const ea = ra.e ?? ELO_START;
    const eb = rb.e ?? ELO_START;
    const expA = 1 / (1 + 10 ** ((eb - ea) / 400));
    const sa = Math.max(0, Math.min(1, scoreA));
    const k = (r) => ((r.g || 0) < ELO_PROVISIONAL ? ELO_K_NEW : ELO_K);
    const clampE = (v) => Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(v)));
    ra.e = clampE(ea + k(ra) * (sa - expA));
    rb.e = clampE(eb + k(rb) * (1 - sa - (1 - expA)));
    ra.g = (ra.g || 0) + 1;
    rb.g = (rb.g || 0) + 1;
    this._touch();
    return {
      a: { elo: ra.e, delta: ra.e - ea, stars: starsOf(ra.e) },
      b: { elo: rb.e, delta: rb.e - eb, stars: starsOf(rb.e) },
    };
  }

  /** RANKING: { elo, games, stars } (a device never seen: the starting rating). */
  rating(id) {
    const r = this._rec(id);
    const elo = r?.e ?? ELO_START;
    return { elo, games: r?.g || 0, stars: starsOf(elo) };
  }

  /**
   * RANKING for the status page: devices with a settled rating (ELO_PROVISIONAL+ rated matches),
   * best first: [{ dev, elo, games }], and how many devices hold each number of stars (1..5).
   */
  ratingTable(n = 10) {
    const top = [];
    const stars = [0, 0, 0, 0, 0];
    let rated = 0;
    for (const [dev, r] of this.devices) {
      if (!(r.g > 0)) continue;
      rated++;
      stars[starsOf(r.e ?? ELO_START) - 1]++;
      if (r.g >= ELO_PROVISIONAL) top.push({ dev, elo: r.e ?? ELO_START, games: r.g });
    }
    top.sort((a, b) => b.elo - a.elo || b.games - a.games);
    return { top: top.slice(0, n), stars, rated };
  }

  /** The device's place in the RANKING (ratingTable order), or null before ELO_PROVISIONAL rated matches. */
  rankOf(id) {
    const me = this._rec(id);
    if (!me || !(me.g >= ELO_PROVISIONAL)) return null;
    const e = me.e ?? ELO_START;
    let rank = 1;
    for (const r of this.devices.values()) {
      if (r === me || !(r.g >= ELO_PROVISIONAL)) continue;
      const re = r.e ?? ELO_START;
      if (re > e || (re === e && r.g > me.g)) rank++;
    }
    return rank;
  }

  /** Milliseconds this device / address still has to wait for a quick match (0 = may play). */
  cooldownMs(id, ip) {
    const now = this.now();
    const r = this._rec(id);
    let wait = r?.until > now ? r.until - now : 0;
    // a device the server has never seen finish or leave a match: the address speaks for it
    if (ip && (!r || r.done + r.quit === 0)) {
      const list = (this.ips.get(ip) || []).filter((t) => now - t < DAY_MS);
      const step = IP_STEPS.find((s) => list.length >= s.quits);
      if (step) wait = Math.max(wait, list[list.length - 1] + step.ms - now);
    }
    return Math.max(0, Math.round(wait));
  }

  /** What the rival sees: { played, rel, elo, stars, games } (rel 0..100, null under LOW_MIN_PLAYED matches). */
  publicInfo(id) {
    const r = this._rec(id);
    const played = r ? r.done + r.quit : 0;
    return { played, rel: played >= LOW_MIN_PLAYED ? Math.round((r.done / played) * 100) : null, ...this.rating(id) };
  }

  /** Matchmaking: 'low' (walks out often or just did) is paired with its own kind first. */
  tier(id) {
    const r = this._rec(id);
    if (!r) return 'ok';
    const played = r.done + r.quit;
    if (this._strikes(r, this.now()) >= 2) return 'low';
    return played >= LOW_MIN_PLAYED && r.done / played < LOW_RELIABILITY ? 'low' : 'ok';
  }

  /**
   * The player's own record for the online screen. takeNotice: include (and clear) the warning about a
   * quit not yet shown to them.
   */
  summary(id, ip, { takeNotice = false } = {}) {
    const now = this.now();
    const r = this._rec(id);
    const out = {
      played: r ? r.done + r.quit : 0,
      done: r ? r.done : 0,
      strikes: this._strikes(r, now),
      waitSec: Math.ceil(this.cooldownMs(id, ip) / 1000),
      notice: null,
      ...this.rating(id), // elo, games, stars
      rank: this.rankOf(id), // place in the RANKING (null: not settled yet)
    };
    if (takeNotice && r?.warn) {
      out.notice = { strikes: r.warn, cooldownSec: Math.ceil(STRIKE_COOLDOWN_MS[Math.min(r.warn, STRIKE_COOLDOWN_MS.length) - 1] / 1000) };
      r.warn = 0;
      this._touch();
    }
    return out;
  }

  hasNotice(id) {
    return Boolean(this._rec(id)?.warn);
  }

  // ------------------------------------------------------------------ storage
  /** Something changed: written a moment later (a crash or a SIGKILL loses at most that moment). */
  _touch() {
    this._dirty = true;
    if (this._soon || !this.dir) return;
    this._soon = setTimeout(() => {
      this._soon = null;
      this.save();
    }, SAVE_SOON_MS);
    this._soon.unref?.();
  }

  _file(name) {
    return this.dir ? path.join(this.dir, name) : null;
  }

  _loadSecret() {
    const file = this._file('device.key');
    if (file) {
      try {
        const hex = fs.readFileSync(file, 'utf8').trim();
        if (/^[0-9a-f]{64}$/.test(hex)) {
          this.persistent = true;
          return Buffer.from(hex, 'hex');
        }
      } catch {
        /* first start: made below */
      }
      const key = crypto.randomBytes(32);
      try {
        fs.writeFileSync(file, key.toString('hex'), { mode: 0o600 });
        this.persistent = true;
        return key;
      } catch (err) {
        this.log.warn?.('[online] reputation: cannot write the device key, ids last until a restart:', err?.message || err);
      }
    }
    return crypto.randomBytes(32);
  }

  _load() {
    const file = this._file('reputation.json');
    if (!file) return;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return; // none yet (or unreadable: start clean)
    }
    const now = this.now();
    for (const [id, v] of Object.entries(data?.devices || {})) {
      if (!ID_RE.test(id) || !v || typeof v !== 'object') continue;
      const seen = num(v.seen);
      if (now - seen > KEEP_MS) continue;
      const e = Number(v.e);
      this.devices.set(id, {
        s: num(v.s),
        lq: num(v.lq),
        until: num(v.until),
        done: num(v.done),
        quit: num(v.quit),
        seen,
        warn: num(v.warn),
        e: Number.isFinite(e) ? Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(e))) : ELO_START,
        g: num(v.g),
      });
      if (this.devices.size >= MAX_DEVICES) break;
    }
    for (const [ip, list] of Object.entries(data?.ips || {})) {
      if (typeof ip !== 'string' || ip.length > 64 || !Array.isArray(list)) continue;
      const kept = list.map(num).filter((t) => now - t < DAY_MS).slice(-IP_KEEP);
      if (kept.length) this.ips.set(ip, kept);
      if (this.ips.size >= MAX_IPS) break;
    }
  }

  /** Drop what is too old (force: also the least recently seen tenth when full). */
  _prune(force = false) {
    const now = this.now();
    for (const [id, r] of this.devices) if (now - r.seen > KEEP_MS) this.devices.delete(id);
    for (const [ip, list] of this.ips) {
      const kept = list.filter((t) => now - t < DAY_MS);
      if (kept.length) this.ips.set(ip, kept);
      else this.ips.delete(ip);
    }
    if (force && this.devices.size >= MAX_DEVICES) {
      const old = [...this.devices.entries()].sort((a, b) => a[1].seen - b[1].seen).slice(0, Math.ceil(MAX_DEVICES / 10));
      for (const [id] of old) this.devices.delete(id);
    }
    if (force && this.ips.size >= MAX_IPS) {
      const old = [...this.ips.entries()].sort((a, b) => a[1][a[1].length - 1] - b[1][b[1].length - 1]).slice(0, Math.ceil(MAX_IPS / 10));
      for (const [ip] of old) this.ips.delete(ip);
    }
  }

  /** Write the state if it changed (atomically: a temp file renamed over the old one). */
  save() {
    const file = this._file('reputation.json');
    if (!file || !this._dirty) return;
    this._prune();
    const tmp = `${file}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, devices: Object.fromEntries(this.devices), ips: Object.fromEntries(this.ips) }), { mode: 0o600 });
      fs.renameSync(tmp, file);
      this._dirty = false;
    } catch (err) {
      this.log.warn?.('[online] reputation: save failed:', err?.message || err);
    }
  }

  dispose() {
    clearInterval(this._timer);
    clearTimeout(this._soon);
    this.save();
  }
}
