// Matches played since the game started, for the status page (public/status.html): every match, and
// the online ones among them. Online = a room's kickoff (room.js _beginMatch), counted here exactly.
// The others (against the computer, Twierdza, two players on one computer) never touch this server:
// they are counted from the pages' presence beats when a page goes into the match screen
// (presence.js). Kept in memory; with a state directory it is saved every minute and at shutdown.
//
// Before these counters existed nothing was counted, so the count begins from an estimate made from the
// nginx logs (scripts/match-estimate.py): the same presence beats (from the afternoon of 8 December 2026
// on), and before them the game's page loads times the matches per page load seen since. The saved file
// keeps the estimate it began from ('base'), so a later, better estimate replaces it and the matches
// counted since stay on top.
import fs from 'node:fs';
import path from 'node:path';

export const HISTORY_ESTIMATE = {
  until: '2026-12-08T23:31:31Z', // the counting server's first start (0.70.0)
  all: 9989, // every match (online included) up to `until`, estimated
  online: 681,
};
// The estimate the first saved file (0.70.0, without a 'base' of its own) began from.
const FIRST_BASE = Object.freeze({ all: 6650, online: 428 });

const SAVE_MS = 60_000;
const DAY_FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }); // 2026-12-08

const dayOf = (ms) => DAY_FMT.format(ms);
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

export class MatchStats {
  /** @param {{ dir: string | null, estimate?: { until: string, all: number, online: number } }} o */
  constructor({ dir, estimate = HISTORY_ESTIMATE }) {
    this._file = dir ? path.join(dir, 'match-stats.json') : null;
    this.estimate = estimate;
    this.all = estimate.all;
    this.online = estimate.online;
    this.since = Date.parse(estimate.until) || Date.now(); // counting (not estimating) from here
    this.today = { day: dayOf(Date.now()), all: 0, online: 0 };
    this._dirty = false;
    this._load();
    this._timer = setInterval(() => this._dirty && this.save(), SAVE_MS);
    this._timer.unref();
  }

  _load() {
    if (!this._file) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this._file, 'utf8'));
      // counted by this server = the saved total minus the estimate it began from
      const base = raw.base && Number.isSafeInteger(raw.base.all) ? raw.base : FIRST_BASE;
      const counted = Math.max(0, count(raw.all) - count(base.all));
      const countedOnline = Math.max(0, count(raw.online) - count(base.online));
      this.all = this.estimate.all + counted;
      this.online = Math.min(this.all, this.estimate.online + countedOnline);
      if (Number.isFinite(raw.since)) this.since = Math.max(raw.since, this.since);
      if (raw.today && raw.today.day === this.today.day) {
        this.today.all = count(raw.today.all);
        this.today.online = Math.min(this.today.all, count(raw.today.online));
      }
    } catch {
      /* no file yet (the first start: the estimate), or a broken one */
    }
  }

  _rollDay(now) {
    const day = dayOf(now);
    if (day !== this.today.day) this.today = { day, all: 0, online: 0 };
  }

  /** A match began: online = an online room's kickoff, else a page went into the match screen. */
  note(online, now = Date.now()) {
    this._rollDay(now);
    this.all++;
    this.today.all++;
    if (online) {
      this.online++;
      this.today.online++;
    }
    this._dirty = true;
  }

  /** For /health. */
  snapshot(now = Date.now()) {
    this._rollDay(now);
    return {
      all: this.all,
      online: this.online,
      today: { all: this.today.all, online: this.today.online },
      estimated: { until: this.estimate.until, all: this.estimate.all, online: this.estimate.online },
    };
  }

  save() {
    if (!this._file) return;
    this._dirty = false;
    try {
      const tmp = `${this._file}.tmp`;
      const base = { all: this.estimate.all, online: this.estimate.online };
      const data = { all: this.all, online: this.online, since: this.since, today: this.today, base };
      fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(tmp, this._file);
    } catch {
      /* a full or read-only disk must not stop the server */
    }
  }

  dispose() {
    clearInterval(this._timer);
    this.save();
  }
}
