// Who has the game open right now, in any mode (also against the computer, which never touches the
// match server): every open, visible page sends a small beat every 40 s with a random id made for
// that page load (kept in memory only, nothing personal) and the screen it is on. /health counts
// the ids heard in the last 90 s; a page that is closed or hidden says so and leaves at once.
// A page that goes from another screen into the match one (against the computer, Twierdza, two players
// on one computer) has begun a match: onMatchStart counts it (matchStats.js; online ones are counted
// by the rooms). The game also beats at once when its screen changes, so a rematch is not missed.
const TTL_MS = 90_000;
const MAX_IDS = 20_000; // anyone can send beats: the map stays bounded
const ID_RE = /^[A-Za-z0-9]{12,24}$/;
const MODES = new Set(['menu', 'draft', 'fortress', 'intro', 'match', 'online_lobby', 'online_match', 'training', 'side_select']);
const TRAIL_MS = 30 * 60_000; // a page's last screen is kept this long (a hidden tab comes back mid-match)
const MAX_TRAIL = 2 * MAX_IDS;
const MATCH_GAP_MS = 90_000; // one page begins a match at most this often
const MATCH_RATE = 240; // match starts counted per minute, all pages together (a flood of fake beats)

export class Presence {
  /** @param {{ onMatchStart?: () => void, book?: import('./statsBook.js').StatsBook | null }} [o] */
  constructor({ onMatchStart = null, book = null } = {}) {
    this.book = book; // the status page's long-term counters (statsBook.js): time per screen, sessions
    this.seen = new Map(); // id -> { at, mode, ctl }
    this.peak = { n: 0, at: 0 };
    this.onMatchStart = onMatchStart;
    this.trail = new Map(); // id -> { mode, at, counted }: also after a goodbye
    this._trailSweptAt = 0;
    this._rate = { minute: 0, n: 0 };
  }

  /** Notes the page's screen; a page coming into the match screen from another one began a match. */
  _follow(id, mode, now) {
    const prev = this.trail.get(id);
    if (!prev && this.trail.size >= MAX_TRAIL) {
      this._sweepTrail(now, true);
      if (this.trail.size >= MAX_TRAIL) return;
    }
    let counted = prev ? prev.counted : 0;
    // no earlier beat = a page the server has not followed (it started before a restart): not counted
    if (mode === 'match' && prev && prev.mode !== 'match' && now - counted >= MATCH_GAP_MS && this._take(now)) {
      counted = now;
      try {
        this.onMatchStart?.();
      } catch {
        /* the count must not break a beat */
      }
    }
    this.trail.set(id, { mode, at: now, counted });
  }

  _take(now) {
    const minute = Math.floor(now / 60_000);
    if (minute !== this._rate.minute) this._rate = { minute, n: 0 };
    return ++this._rate.n <= MATCH_RATE;
  }

  _sweepTrail(now, force = false) {
    if (!force && now - this._trailSweptAt < 60_000) return;
    this._trailSweptAt = now;
    for (const [id, e] of this.trail) if (now - e.at > TRAIL_MS) this.trail.delete(id);
  }

  /**
   * A beat (or a goodbye) from a page; false = not a valid one.
   * extra (statsBook.js): ctl = the controller it plays with now, info = what it runs on (its first
   * beat after loading), ip = its address (only for the place of a first visit today; not kept).
   */
  beat(id, mode, bye = false, now = Date.now(), { ctl = null, info = null, ip = '' } = {}) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return false;
    this._follow(id, MODES.has(mode) ? mode : 'menu', now);
    const prev = this.seen.get(id);
    try {
      if (info) this.book?.sessionStart(id, info, ip, now);
      // the time since its last beat was spent on that beat's screen (a goodbye ends it)
      if (prev && now - prev.at <= TTL_MS) this.book?.addTime(id, prev.mode, prev.ctl, (now - prev.at) / 1000, now);
    } catch {
      /* the counters must not break a beat */
    }
    if (bye) {
      this.seen.delete(id);
      return true;
    }
    if (!this.seen.has(id) && this.seen.size >= MAX_IDS) {
      this.sweep(now);
      if (this.seen.size >= MAX_IDS) return false;
    }
    this.seen.set(id, { at: now, mode: MODES.has(mode) ? mode : 'menu', ctl });
    if (this.seen.size > this.peak.n) this.sweep(now); // a new high only counts pages still here
    return true;
  }

  /** Forget the pages that went silent; note a new high. */
  sweep(now = Date.now()) {
    for (const [id, e] of this.seen) if (now - e.at > TTL_MS) this.seen.delete(id);
    this._sweepTrail(now);
    if (this.seen.size > this.peak.n) this.peak = { n: this.seen.size, at: now };
  }

  /** For /health: pages open now, by screen, and the most at once since the server started. */
  snapshot(now = Date.now()) {
    this.sweep(now);
    const modes = {};
    for (const e of this.seen.values()) modes[e.mode] = (modes[e.mode] || 0) + 1;
    return {
      now: this.seen.size,
      modes,
      peak: this.peak.n,
      peakAgoSec: this.peak.n ? Math.round((now - this.peak.at) / 1000) : null,
    };
  }
}
