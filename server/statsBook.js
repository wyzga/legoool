// THE STATUS PAGE'S BOOK (public/status.html, /health?stats=1): everything the page shows beyond the
// live numbers, counted per day (Warsaw days, the last DAYS_KEPT of them), as running totals and as
// all-time records.
//
// Where it comes from:
//   - the pages' presence beats (presence.js): sessions, time on each screen and controller, device /
//     system / browser / language of a session (sent once per page load), first visit today / ever
//     (the page keeps only the day of its last visit, no id), match start / end and training results
//     the page reports (vs the computer, Twierdza, two on one computer: they never touch this server);
//   - the place of a first visit today: the beat's address looked up in a local database (geo.js),
//     never stored and never sent anywhere; only "Kraków: 12" style counters are kept;
//   - online rooms (index.js / room.js): kickoffs, rematches, goals, results, walk-outs, penalties,
//     golden goals, drops and returns, quick-match waits and controller pairs, ratings with the
//     players' online names (those are public in the game anyway).
// Anyone can send beats, so what pages report is bounded and sanity-checked, never trusted for more
// than a counter. Kept in memory; with a state directory it is saved every minute and at shutdown.
import fs from 'node:fs';
import path from 'node:path';
import { isOffensiveName } from '../src/net/nameFilter.js';

const DAYS_KEPT = 60;
const SAVE_MS = 60_000;
const SESSION_IDLE_MS = 30 * 60_000; // a page silent this long has ended its session
const MAX_SESSIONS = 20_000;
const MAX_KEYS = 400; // distinct values of one counter (cities, browsers...) per day
const MAX_PLAYERS = 20_000; // online devices followed for win streaks / names
const TZ = 'Europe/Warsaw';

const DAY_FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }); // 2026-12-09
const HOUR_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
const dayOf = (ms) => DAY_FMT.format(ms);
const hourOf = (ms) => Number(HOUR_FMT.format(ms)) % 24;

export const SCREENS = ['menu', 'intro', 'draft', 'side_select', 'match', 'fortress', 'training', 'online_lobby', 'online_match'];
const CTLS = new Set(['kb', 'pad', 'touch', 'padlink']);
const KINDS = new Set(['cpu', '2p', 'fortress', 'mayhem']); // (mayhem: ROZWAŁKA, src/game/mayhem.js)
const DIFFS = new Set(['easy', 'normal', 'hard', 'legend', 'versus']);
const DRILLS = new Set(['freekick', 'volley', 'feint', 'crossbar', 'slalom']);
const DEVICES = new Set(['phone', 'tablet', 'desktop']);
const SYSTEMS = new Set(['android', 'ios', 'windows', 'mac', 'linux', 'chromeos', 'other']);
const BROWSERS = new Set(['chrome', 'safari', 'firefox', 'edge', 'opera', 'samsung', 'other']);
const SESSION_BUCKETS = [60, 300, 900, 1800, 3600]; // < 1 min, 1–5, 5–15, 15–30, 30–60, 60+ min

const num = (v, max = 1e12) => (Number.isFinite(v) && v >= 0 ? Math.min(v, max) : 0);
const int = (v, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};
// Records voided by hand: { key, at } (the record's own time). The 25:0 of 9 December 2026 (biggest win and
// most goals) came from a match where one player had walked away from the controls, before AFK walkovers
// (room.js) existed. Dropped on load; the next finished online match sets the record again.
const VOIDED_RECORDS = [
  { key: 'biggestWin', at: 1796854944912 },
  { key: 'mostGoals', at: 1796854944912 },
];
const LAST_KEPT = 5; // the RANKING's form: this many latest rated results per device
const RESULT = new Set(['w', 'd', 'l']);
const matchOf = (m, extra = {}) =>
  m && typeof m === 'object' && typeof m.x === 'string'
    ? { x: m.x.slice(0, 9), vs: safeName(clean(m.vs || '')), at: Number(m.at) || 0, ...extra }
    : null;
/** A saved device entry, checked field by field (an old file has only name and streak). */
function loadPlayer(p) {
  const out = { name: safeName(clean(p.name || '')), streak: int(p.streak, 1e6) || 0 };
  for (const k of ['w', 'd', 'l', 'gf', 'ga', 'bs']) if (p[k]) out[k] = int(p[k], 1e7) || 0;
  const best = matchOf(p.best, { d: int(p.best?.d, 99) || 0, f: int(p.best?.f, 99) || 0 });
  if (best) out.best = best;
  const wild = matchOf(p.wild, { n: int(p.wild?.n, 199) || 0, r: RESULT.has(p.wild?.r) ? p.wild.r : 'd' });
  if (wild) out.wild = wild;
  if (Array.isArray(p.last)) {
    out.last = p.last
      .slice(0, LAST_KEPT)
      .map((m) => matchOf(m, { r: RESULT.has(m?.r) ? m.r : 'd', so: Boolean(m?.so) }))
      .filter(Boolean);
  }
  return out;
}
// A name saved before the filter (src/net/nameFilter.js) existed: shown as the default nick.
const safeName = (n) => (isOffensiveName(n) ? 'Kibic R22' : n);
const safeWho = (who) => who.split(' – ').map(safeName).join(' – ');
const clean = (s, max = 24) =>
  typeof s === 'string'
    ? s
        .replace(/[\u0000-\u001f<>]/g, '')
        .trim()
        .slice(0, max)
    : '';
const bump = (obj, key, by = 1) => {
  if (!key) return;
  if (!(key in obj) && Object.keys(obj).length >= MAX_KEYS) return;
  obj[key] = (obj[key] || 0) + by;
};

function emptyDay(day) {
  return {
    day,
    v: 0, // first visits today (≈ people), nv: of them first ever
    nv: 0,
    s: 0, // sessions (page loads), their visible seconds and length buckets
    sd: 0,
    sh: [0, 0, 0, 0, 0, 0],
    vh: Array(24).fill(0), // sessions begun by hour
    mh: Array(24).fill(0), // matches begun by hour (all kinds)
    t: {}, // visible seconds by screen
    ct: {}, // seconds by controller
    m: { cpu: 0, '2p': 0, fortress: 0, mayhem: 0, online: 0, training: 0 },
    pk: 0, // most pages open at once, most players seated online, most online matches at once
    po: 0,
    pm: 0,
    dv: {},
    os: {},
    br: {},
    lg: {},
    low: 0, // sessions on a low-end device (the game's lighter mode)
    geo: { c: {}, r: {}, city: {} }, // first visits today by country / voivodeship / town
    cpu: { w: 0, d: 0, l: 0, gf: 0, ga: 0, diff: {} }, // vs the computer, as the page reports it
    hd: {}, // match length chosen (seconds of a half)
    tr: {}, // training: drill -> { n, sum, best }
    on: {
      n: 0, // kickoffs, of them rematches, of them ROZWAŁKA (room.mayhemOn)
      rm: 0,
      mayhem: 0,
      done: 0, // finished (full time or a walk-out), goals in them
      goals: 0,
      quit: 0,
      so: 0, // decided on penalties / by a golden goal
      gg: 0,
      draw: 0,
      drop: 0, // lines lost mid-match, of them back in time
      back: 0,
      pairs: 0, // quick-match pairs, of them from the ROZWAŁKA queue, on the same controller, and the waits before them
      mayhemPairs: 0,
      same: 0,
      wait: 0,
      waitN: 0,
      waitMax: 0,
      ping: 0, // the pages' own round-trip readings while online
      pingN: 0,
      rated: 0,
    },
    net: { out: 0, in: 0, msgs: 0, conns: 0 },
  };
}

function emptyTotals() {
  return { s: 0, sd: 0, v: 0, nv: 0, t: {}, m: { cpu: 0, '2p': 0, fortress: 0, mayhem: 0, online: 0, training: 0 }, goals: 0, net: { out: 0, in: 0 } };
}

export class StatsBook {
  /** @param {{ dir: string | null, version?: string, lookupGeo?: (ip: string) => object | null, now?: () => number }} o */
  constructor({ dir, version = '', lookupGeo = null, now = () => Date.now() }) {
    this._file = dir ? path.join(dir, 'stats-book.json') : null;
    this._now = now;
    this._geo = lookupGeo;
    this.days = []; // oldest first
    this.tot = emptyTotals();
    this.rec = {}; // name -> { v, at, who?, x? }
    this.versions = []; // { v, at }: each start of the server
    this.since = now();
    this.players = new Map(); // online device -> { name, streak }
    this.sessions = new Map(); // page id -> { at, last, vis }
    this.hours = new Map(); // 'YYYY-MM-DD HH' -> matches begun in that clock hour (records)
    this._load();
    this.versions.push({ v: String(version).slice(0, 20), at: now() });
    if (this.versions.length > 30) this.versions.splice(0, this.versions.length - 30);
    this._dirty = true;
    this._timer = setInterval(() => {
      this._sweepSessions();
      if (this._dirty) this.save();
    }, SAVE_MS);
    this._timer.unref?.();
  }

  // ---------------------------------------------------------------------------------------------
  // days and records

  /** Today's record (a new day starts empty; the oldest beyond DAYS_KEPT are dropped). */
  today(now = this._now()) {
    const day = dayOf(now);
    let d = this.days[this.days.length - 1];
    if (!d || d.day !== day) {
      d = emptyDay(day);
      this.days.push(d);
      if (this.days.length > DAYS_KEPT) this.days.splice(0, this.days.length - DAYS_KEPT);
    }
    this._dirty = true;
    return d;
  }

  /** A new all-time high (higher = better; lower: true for times). */
  _record(name, v, extra = {}, lower = false) {
    if (!Number.isFinite(v)) return;
    const cur = this.rec[name];
    if (cur && (lower ? v >= cur.v : v <= cur.v)) return;
    this.rec[name] = { v, at: this._now(), ...extra };
    this._dirty = true;
  }

  _matchBegun(kind, now) {
    const d = this.today(now);
    d.m[kind] = (d.m[kind] || 0) + 1;
    this.tot.m[kind] = (this.tot.m[kind] || 0) + 1;
    d.mh[hourOf(now)]++;
    const all = d.m.cpu + d.m['2p'] + d.m.fortress + (d.m.mayhem || 0) + d.m.online; // (a day begun before ROZWAŁKA has no mayhem)
    if (kind !== 'training') this._record('matchesDay', all, { x: d.day });
    if (kind === 'training') return;
    const hk = `${d.day} ${String(hourOf(now)).padStart(2, '0')}`;
    const n = (this.hours.get(hk) || 0) + 1;
    this.hours.set(hk, n);
    if (this.hours.size > 48) this.hours.delete(this.hours.keys().next().value);
    this._record('matchesHour', n, { x: `${hk}:00` });
  }

  // ---------------------------------------------------------------------------------------------
  // pages (presence.js)

  /**
   * A page began (its first beat after loading): what it runs on, whether this is its first visit
   * today / ever, and, for a first visit today, the place its address points to (geo.js; the address
   * itself is not kept).
   */
  sessionStart(id, info, ip, now = this._now()) {
    if (this.sessions.has(id)) return;
    if (this.sessions.size >= MAX_SESSIONS) this._sweepSessions(true);
    if (this.sessions.size >= MAX_SESSIONS) return;
    this.sessions.set(id, { at: now, last: now, vis: 0 });
    const d = this.today(now);
    d.s++;
    this.tot.s++;
    d.vh[hourOf(now)]++;
    if (DEVICES.has(info.dv)) bump(d.dv, info.dv);
    if (SYSTEMS.has(info.os)) bump(d.os, info.os);
    if (BROWSERS.has(info.br)) bump(d.br, info.br);
    const lg = /^[a-z]{2}$/.test(info.lg || '') ? info.lg : null;
    if (lg) bump(d.lg, lg);
    if (info.lo) d.low++;
    if (info.fd) {
      d.v++;
      this.tot.v++;
      if (info.nw) {
        d.nv++;
        this.tot.nv++;
      }
      this._record('visitorsDay', d.v, { x: d.day });
      this._place(d, ip);
    }
  }

  _place(d, ip) {
    let g = null;
    try {
      g = ip && this._geo ? this._geo(ip) : null;
    } catch {
      g = null;
    }
    const cc = g?.cc && /^[A-Z]{2}$/.test(g.cc) ? g.cc : '??';
    bump(d.geo.c, cc);
    if (cc !== 'PL' || !g) return;
    if (g.region) bump(d.geo.r, clean(g.region, 40));
    const city = clean(g.city || '', 40);
    if (!city) return;
    const e = d.geo.city[city];
    if (e) e[0]++;
    else if (Object.keys(d.geo.city).length < MAX_KEYS) d.geo.city[city] = [1, round2(g.lat), round2(g.lon), clean(g.region || '', 40)];
  }

  /** Visible time a page spent on a screen with a controller (between two of its beats). */
  addTime(id, screen, ctl, sec, now = this._now()) {
    if (!(sec > 0) || sec > 120) return;
    const d = this.today(now);
    const key = SCREENS.includes(screen) ? screen : 'menu';
    d.t[key] = (d.t[key] || 0) + sec;
    this.tot.t[key] = (this.tot.t[key] || 0) + sec;
    if (CTLS.has(ctl)) d.ct[ctl] = (d.ct[ctl] || 0) + sec;
    const s = this.sessions.get(id);
    if (s) {
      s.vis += sec;
      s.last = now;
    }
  }

  /** The page's own ping while it plays online (ms). */
  ping(ms, now = this._now()) {
    const v = int(ms, 5000);
    if (v == null) return;
    const on = this.today(now).on;
    on.ping += v;
    on.pingN++;
  }

  /** Sessions silent for SESSION_IDLE_MS have ended: their length goes into the day they began. */
  _sweepSessions(force = false, now = this._now()) {
    for (const [id, s] of this.sessions) {
      if (!force && now - s.last < SESSION_IDLE_MS) continue;
      this._endSession(s);
      this.sessions.delete(id);
      if (force && this.sessions.size < MAX_SESSIONS * 0.9) break;
    }
  }

  _endSession(s) {
    const day = dayOf(s.at);
    const d = this.days.find((x) => x.day === day);
    const sec = Math.round(s.vis);
    if (d) {
      d.sd += sec;
      let b = SESSION_BUCKETS.findIndex((lim) => sec < lim);
      if (b < 0) b = SESSION_BUCKETS.length;
      d.sh[b]++;
    }
    this.tot.sd += sec;
    this._record('longestSession', sec);
    this._dirty = true;
  }

  /**
   * Something a page reports (presence.js event beats):
   *   ms  a match began: k cpu | 2p | fortress | mayhem, df difficulty, hd seconds a half
   *   me  a match ended: k, df, r w | d | l (the human side; 2p: from red's side), gf, ga
   *   tr  a training drill ended: dr freekick | volley | feint | crossbar, pt points
   */
  pageEvent(ev, q, now = this._now()) {
    const d = this.today(now);
    if (ev === 'ms') {
      const k = KINDS.has(q.get('k')) ? q.get('k') : 'cpu';
      this._matchBegun(k, now);
      const hd = int(q.get('hd'), 3600);
      if (hd) bump(d.hd, String(hd));
    } else if (ev === 'me') {
      const k = q.get('k');
      const gf = int(q.get('gf'), 40);
      const ga = int(q.get('ga'), 40);
      if (gf == null || ga == null) return;
      this.tot.goals += gf + ga;
      if (k !== 'cpu' && k !== 'fortress') return;
      const r = gf > ga ? 'w' : gf < ga ? 'l' : 'd';
      d.cpu[r]++;
      d.cpu.gf += gf;
      d.cpu.ga += ga;
      const df = DIFFS.has(q.get('df')) ? q.get('df') : 'normal';
      const dd = (d.cpu.diff[df] ||= { w: 0, d: 0, l: 0 });
      dd[r]++;
      if (df === 'legend' || df === 'hard') this._record(`cpuWin_${df}`, gf - ga, { x: `${gf}:${ga}` });
    } else if (ev === 'tr') {
      const dr = q.get('dr');
      const pt = int(q.get('pt'), 100_000);
      if (!DRILLS.has(dr) || pt == null) return;
      this._matchBegun('training', now);
      const e = (d.tr[dr] ||= { n: 0, sum: 0, best: 0 });
      e.n++;
      e.sum += pt;
      e.best = Math.max(e.best, pt);
      this._record(`drill_${dr}`, pt);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // online (index.js / room.js)

  /** A quick-match pair was made: how long each waited, and whether their controllers match. */
  pair(a, b, now = this._now()) {
    const on = this.today(now).on;
    on.pairs++;
    if (a.mayhem && b.mayhem) on.mayhemPairs++;
    if (a.ctl && a.ctl === b.ctl) on.same++;
    for (const e of [a, b]) {
      const w = Math.max(0, now - (e.joinedAt || now)) / 1000;
      on.wait += w;
      on.waitN++;
      on.waitMax = Math.max(on.waitMax, Math.round(w));
    }
  }

  onlineStart(room, now = this._now()) {
    this._matchBegun('online', now);
    if (room.matchNo > 1) this.today(now).on.rm++;
    if (room.mayhemOn) this.today(now).on.mayhem++;
    this.today(now).on.n++;
  }

  /** A goal online: the earliest in a match (match clock seconds) is a record, with its scorer's player. */
  onlineGoal(room, team, clockSec) {
    if (!Number.isFinite(clockSec) || clockSec < 0) return;
    const who = room.slots?.[team]?.name;
    if (room.goalsSoFar === 1) this._record('fastestGoal', Math.round(clockSec), { who: clean(who || '') }, true);
  }

  /**
   * An online match is over. quit: the team that walked out (or null); score; how it was decided.
   * ratings: { red, blue } from reputation.noteRated (quick matches only) or null.
   */
  onlineEnd(room, { quit = null, score, shootout = false, golden = false, ratings = null, devs = null, winner = null }, now = this._now()) {
    const d = this.today(now);
    const on = d.on;
    on.done++;
    const red = num(score?.red, 99);
    const blue = num(score?.blue, 99);
    const nameOf = (team) => clean(room.slots?.[team]?.name || '') || (team === 'red' ? 'Gospodarz' : 'Gość');
    if (quit) on.quit++;
    else {
      on.goals += red + blue;
      this.tot.goals += red + blue;
      if (shootout) on.so++;
      else if (golden) on.gg++;
      else if (red === blue) on.draw++;
      const diff = Math.abs(red - blue);
      const winner = red > blue ? 'red' : 'blue';
      const loser = winner === 'red' ? 'blue' : 'red';
      if (diff > 0) this._record('biggestWin', diff, { x: `${Math.max(red, blue)}:${Math.min(red, blue)}`, who: `${nameOf(winner)} – ${nameOf(loser)}` });
      this._record('mostGoals', red + blue, { x: `${red}:${blue}`, who: `${nameOf('red')} – ${nameOf('blue')}` });
    }
    if (ratings) {
      on.rated++;
      for (const team of ['red', 'blue']) {
        const r = ratings[team];
        const dev = devs?.[team];
        if (!r || !dev) continue;
        const name = nameOf(team);
        this._record('highestElo', r.elo, { who: name });
        let p = this.players.get(dev);
        if (!p) {
          if (this.players.size >= MAX_PLAYERS) this.players.delete(this.players.keys().next().value);
          p = { name, streak: 0 };
        }
        this.players.delete(dev); // most recent last (the oldest go first when full)
        this.players.set(dev, p);
        p.name = name;
        p.streak = r.delta > 0 ? p.streak + 1 : 0;
        if (p.streak >= 2) this._record('winStreak', p.streak, { who: name });
        // RANKING in the game (index.js /health?ranking=1): results, goals, the best win, the wildest match, form
        const opp = team === 'red' ? 'blue' : 'red';
        const res = quit ? (quit === team ? 'l' : 'w') : winner === team ? 'w' : winner === opp ? 'l' : 'd';
        const mine = team === 'red' ? red : blue;
        const theirs = team === 'red' ? blue : red;
        const x = quit ? 'wo' : `${mine}:${theirs}`;
        const vs = nameOf(opp);
        p[res] = (p[res] || 0) + 1;
        p.bs = Math.max(p.bs || 0, p.streak);
        if (!quit) {
          p.gf = (p.gf || 0) + mine;
          p.ga = (p.ga || 0) + theirs;
          const diff = mine - theirs;
          if (res === 'w' && diff > 0 && (!p.best || diff > p.best.d || (diff === p.best.d && mine > p.best.f))) p.best = { x, vs, at: now, d: diff, f: mine };
          if (mine + theirs > 0 && (!p.wild || mine + theirs > p.wild.n)) p.wild = { x, vs, at: now, n: mine + theirs, r: res };
        }
        p.last = [{ r: res, x, vs, at: now, so: Boolean(!quit && shootout && mine === theirs) }, ...(p.last || [])].slice(0, LAST_KEPT);
      }
    }
    this._dirty = true;
  }

  /** A line lost mid-match (back: it came back within the grace time). */
  drop(back = false, now = this._now()) {
    const on = this.today(now).on;
    if (back) on.back++;
    else on.drop++;
  }

  /** Once a minute (index.js): what is live now, for the day's highs and the all-time ones. */
  sample({ pages = 0, players = 0, matches = 0, net = null }, now = this._now()) {
    const d = this.today(now);
    d.pk = Math.max(d.pk, pages);
    d.po = Math.max(d.po, players);
    d.pm = Math.max(d.pm, matches);
    this._record('pages', pages);
    this._record('onlinePlayers', players);
    this._record('onlineMatches', matches);
    if (net) {
      d.net.out += num(net.out);
      d.net.in += num(net.in);
      d.net.msgs += num(net.msgs);
      d.net.conns += num(net.conns);
      this.tot.net.out += num(net.out);
      this.tot.net.in += num(net.in);
    }
  }

  /** Forget the names of devices the reputation no longer keeps (its 90 days: the privacy policy). */
  prunePlayers(keep) {
    for (const dev of this.players.keys()) {
      if (!keep(dev)) {
        this.players.delete(dev);
        this._dirty = true;
      }
    }
  }

  /**
   * A device's line in the game's RANKING: its name and what its rated quick matches gave (counted from 0.84.0
   * on): won / drawn / lost, goals for / against, longest winning run, the best win, the match with the most
   * goals and the last LAST_KEPT results. Nothing that identifies the device.
   */
  card(dev) {
    const p = this.players.get(dev);
    if (!p) return { name: null };
    const pick = (o, keys) => (o ? Object.fromEntries(keys.map((k) => [k, o[k]])) : null);
    return {
      name: p.name ? safeName(p.name) : null,
      w: p.w || 0,
      d: p.d || 0,
      l: p.l || 0,
      gf: p.gf || 0,
      ga: p.ga || 0,
      streak: p.streak || 0,
      bs: p.bs || 0,
      best: pick(p.best, ['x', 'vs', 'at']),
      wild: pick(p.wild, ['x', 'vs', 'at', 'r']),
      last: (p.last || []).map((m) => pick(m, ['r', 'x', 'vs', 'at', 'so'])),
    };
  }

  /** The last online name of a device (the ranking's top list). */
  nameOf(dev) {
    const n = this.players.get(dev)?.name;
    return n ? safeName(n) : null;
  }

  // ---------------------------------------------------------------------------------------------

  /** For /health?stats=1. extra: what other modules add (ranking top list, star spread...). */
  snapshot(extra = {}) {
    this.today();
    return {
      since: this.since,
      days: this.days,
      totals: this.tot,
      records: this.rec,
      versions: this.versions,
      openSessions: this.sessions.size,
      ...extra,
    };
  }

  _load() {
    if (!this._file) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this._file, 'utf8'));
      if (Number.isFinite(raw.since)) this.since = raw.since;
      if (Array.isArray(raw.days)) {
        this.days = raw.days
          .filter((d) => d && typeof d.day === 'string')
          .map((d) => mergeDay(emptyDay(d.day), d))
          .slice(-DAYS_KEPT);
      }
      if (raw.tot && typeof raw.tot === 'object') this.tot = mergeDay(emptyTotals(), raw.tot);
      if (raw.rec && typeof raw.rec === 'object') {
        this.rec = raw.rec;
        for (const v of VOIDED_RECORDS) if (this.rec[v.key]?.at === v.at) delete this.rec[v.key];
        for (const r of Object.values(this.rec)) if (r && typeof r.who === 'string') r.who = safeWho(r.who);
      }
      if (Array.isArray(raw.versions)) this.versions = raw.versions.filter((v) => v && typeof v.v === 'string').slice(-30);
      if (Array.isArray(raw.players)) for (const [dev, p] of raw.players.slice(-MAX_PLAYERS)) if (typeof dev === 'string' && p) this.players.set(dev, loadPlayer(p));
      if (Array.isArray(raw.hours)) for (const [k, n] of raw.hours.slice(-48)) this.hours.set(k, n);
    } catch {
      /* no file yet, or a broken one: start empty */
    }
  }

  save() {
    if (!this._file) return;
    this._dirty = false;
    try {
      const tmp = `${this._file}.tmp`;
      const data = {
        since: this.since,
        days: this.days,
        tot: this.tot,
        rec: this.rec,
        versions: this.versions,
        players: [...this.players],
        hours: [...this.hours],
      };
      fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(tmp, this._file);
    } catch {
      /* a full or read-only disk must not stop the server */
    }
  }

  dispose() {
    clearInterval(this._timer);
    // open sessions end here: their time so far still counts
    for (const s of this.sessions.values()) this._endSession(s);
    this.sessions.clear();
    this.save();
  }
}

function round2(v) {
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

/** A saved record over an empty one: only the known keys, numbers stay numbers. */
function mergeDay(base, saved) {
  for (const k of Object.keys(base)) {
    const b = base[k];
    const s = saved[k];
    if (s == null) continue;
    if (typeof b === 'number') base[k] = Number.isFinite(s) ? s : b;
    else if (typeof b === 'string') base[k] = typeof s === 'string' ? s : b;
    else if (Array.isArray(b)) base[k] = Array.isArray(s) && s.length === b.length ? s.map((v) => (Number.isFinite(v) ? v : 0)) : b;
    else if (b && typeof b === 'object') base[k] = Object.keys(b).length ? mergeDay(b, s) : typeof s === 'object' && !Array.isArray(s) ? s : b;
  }
  return base;
}
