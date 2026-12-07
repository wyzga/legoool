// How busy the server process is, for /health: every match runs on this one thread, so the share
// of time the event loop is busy says how much room is left before matches start to stutter.
//   loopPct   main thread busy (100 = no time left: the 60 Hz match steps come late)
//   cpuPct    whole process, in % of one core (also the zlib threads that compress snapshots)
//   lagP99Ms / lagMaxMs   how late timers fired (a match step is due every 16 ms)
// Measured in 10 s windows; `peak` is the busiest window since the start, with the matches and
// players it had, so the reading after a busy evening is still there the next morning.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

const WINDOW_MS = 10_000;
const RESOLUTION_MS = 10;
const WARN_LOOP_PCT = 70;
const WARN_EVERY_MS = 5 * 60 * 1000;

const r1 = (n) => Math.round(n * 10) / 10;

export class LoadMeter {
  /** @param {() => { matches: number, players: number }} count what the server hosts right now */
  constructor(count) {
    this._count = count;
    this._hist = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
    this._hist.enable();
    this._elu = performance.eventLoopUtilization();
    this._cpu = process.cpuUsage();
    this._at = Date.now();
    this._warnedAt = 0;
    this.last = null;
    this.peak = null;
    this._maxLoop = 0; // the busiest window since takeMaxLoop() (history.js: one value a minute)
    this._timer = setInterval(() => this._window(), WINDOW_MS);
    this._timer.unref();
  }

  _window() {
    const now = Date.now();
    const wallMs = Math.max(1, now - this._at);
    const elu = performance.eventLoopUtilization();
    const cpu = process.cpuUsage();
    const loop = performance.eventLoopUtilization(elu, this._elu).utilization;
    const cpuMs = (cpu.user - this._cpu.user + (cpu.system - this._cpu.system)) / 1000;
    // the histogram holds the gaps between its own timer's ticks (ns): the lag is what is over the interval
    const lag = (ns) => (Number.isFinite(ns) && ns > 0 ? Math.max(0, r1(ns / 1e6 - RESOLUTION_MS)) : 0);
    const { matches, players } = this._count();
    const w = {
      loopPct: r1(loop * 100),
      cpuPct: r1((cpuMs / wallMs) * 100),
      lagP99Ms: lag(this._hist.percentile(99)),
      lagMaxMs: lag(this._hist.max),
      matches,
      players,
      at: now,
    };
    this._hist.reset();
    this._elu = elu;
    this._cpu = cpu;
    this._at = now;
    this.last = w;
    if (w.loopPct > this._maxLoop) this._maxLoop = w.loopPct;
    if (!this.peak || w.loopPct > this.peak.loopPct) this.peak = w;
    if (w.loopPct >= WARN_LOOP_PCT && now - this._warnedAt > WARN_EVERY_MS) {
      this._warnedAt = now;
      console.warn(`[online] high load: loop ${w.loopPct}%, cpu ${w.cpuPct}%, lag max ${w.lagMaxMs} ms, ${w.matches} matches, ${w.players} players`);
    }
  }

  /** The busiest window's loopPct since the last call. */
  takeMaxLoop() {
    const v = this._maxLoop;
    this._maxLoop = 0;
    return v;
  }

  /** For /health: the last window and the busiest one since the start (null until the first window ends). */
  snapshot(now = Date.now()) {
    const out = ({ at, ...w }) => ({ ...w, agoSec: Math.round((now - at) / 1000) });
    return {
      windowSec: WINDOW_MS / 1000,
      rssMb: Math.round(process.memoryUsage.rss() / 1048576),
      last: this.last ? out(this.last) : null,
      peak: this.peak ? out(this.peak) : null,
    };
  }

  dispose() {
    clearInterval(this._timer);
    this._hist.disable();
  }
}
