// Who has the game open right now, in any mode (also against the computer, which never touches the
// match server): every open, visible page sends a small beat every 40 s with a random id made for
// that page load (kept in memory only, nothing personal) and the screen it is on. /health counts
// the ids heard in the last 90 s; a page that is closed or hidden says so and leaves at once.
const TTL_MS = 90_000;
const MAX_IDS = 20_000; // anyone can send beats: the map stays bounded
const ID_RE = /^[A-Za-z0-9]{12,24}$/;
const MODES = new Set(['menu', 'draft', 'fortress', 'intro', 'match', 'online_lobby', 'online_match']);

export class Presence {
  constructor() {
    this.seen = new Map(); // id -> { at, mode }
    this.peak = { n: 0, at: 0 };
  }

  /** A beat (or a goodbye) from a page; false = not a valid one. */
  beat(id, mode, bye = false, now = Date.now()) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return false;
    if (bye) {
      this.seen.delete(id);
      return true;
    }
    if (!this.seen.has(id) && this.seen.size >= MAX_IDS) {
      this.sweep(now);
      if (this.seen.size >= MAX_IDS) return false;
    }
    this.seen.set(id, { at: now, mode: MODES.has(mode) ? mode : 'menu' });
    if (this.seen.size > this.peak.n) this.sweep(now); // a new high only counts pages still here
    return true;
  }

  /** Forget the pages that went silent; note a new high. */
  sweep(now = Date.now()) {
    for (const [id, e] of this.seen) if (now - e.at > TTL_MS) this.seen.delete(id);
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
