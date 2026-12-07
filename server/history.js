// The last 24 hours in one-minute samples, for the status page's charts (public/status.html):
// pages with the game open, players seated online, matches played, the busiest 10 s of the server
// loop in that minute and the waiting line. Kept in memory; with a state directory it is saved every
// ten minutes and at shutdown, so a restart (every deploy that touches the server) keeps the charts.
import fs from 'node:fs';
import path from 'node:path';

const STEP_MS = 60_000;
const KEEP = 24 * 60;
const SAVE_EVERY = 10; // samples

export class History {
  /** @param {{ dir: string | null, sample: () => number[] }} o sample: [playing, players, matches, loopPct, waiting] */
  constructor({ dir, sample }) {
    this._sample = sample;
    this._file = dir ? path.join(dir, 'history.json') : null;
    this.points = []; // [unix s, playing, players, matches, loopPct, waiting]
    this._load();
    this._n = 0;
    this._timer = setInterval(() => this._tick(), STEP_MS);
    this._timer.unref();
  }

  _load() {
    if (!this._file) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this._file, 'utf8'));
      const from = Date.now() / 1000 - (KEEP * STEP_MS) / 1000;
      if (Array.isArray(raw?.points)) {
        this.points = raw.points
          .filter((p) => Array.isArray(p) && p.length === 6 && p.every((v) => typeof v === 'number' && Number.isFinite(v)) && p[0] >= from)
          .slice(-KEEP);
      }
    } catch {
      /* no file yet, or a broken one: start empty */
    }
  }

  _tick() {
    let s;
    try {
      s = this._sample();
    } catch {
      return;
    }
    this.points.push([Math.round(Date.now() / 1000), ...s]);
    if (this.points.length > KEEP) this.points.splice(0, this.points.length - KEEP);
    if (++this._n % SAVE_EVERY === 0) this.save();
  }

  save() {
    if (!this._file) return;
    try {
      const tmp = `${this._file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ points: this.points }), { mode: 0o600 });
      fs.renameSync(tmp, this._file);
    } catch {
      /* a full or read-only disk must not stop the server */
    }
  }

  snapshot() {
    return { stepSec: STEP_MS / 1000, fields: ['t', 'playing', 'players', 'matches', 'loopPct', 'waiting'], points: this.points };
  }

  dispose() {
    clearInterval(this._timer);
    this.save();
  }
}
