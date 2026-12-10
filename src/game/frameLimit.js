// Frame limit: the game draws at most ~60 pictures a second unless the player turns the limit off.
// A 144 / 165 / 240 Hz screen otherwise makes the processor and the graphics card draw every refresh they
// can (2-4 times the work for a picture that is hard to tell apart): fans, heat, battery. main.js obeys it
// by skipping display refreshes, so the frames stay evenly spaced on the screen's own clock
// (144 Hz -> 72, 120 / 240 Hz -> 60, 165 Hz -> 55, 100 Hz -> 50; a 60 / 75 / 90 Hz screen is not touched).
//
// URL ?fps=0 | 60 | 30 ... overrides the saved choice for this visit (tests, measurements).
const KEY = 'hwg-fps-cap';
export const FPS_LIMIT = 60;

function fromUrl() {
  try {
    const p = new URLSearchParams(window.location.search).get('fps');
    if (p == null || p === '') return null;
    const n = Number(p);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  } catch {
    return null;
  }
}

function fromStorage() {
  try {
    return localStorage.getItem(KEY) === '0' ? 0 : FPS_LIMIT;
  } catch {
    return FPS_LIMIT;
  }
}

let cap = fromUrl() ?? fromStorage();
const listeners = new Set();

/** 0 = no limit, else frames a second. */
export function getFpsCap() {
  return cap;
}

export function isFpsLimited() {
  return cap > 0;
}

export function setFpsLimited(on) {
  cap = on ? FPS_LIMIT : 0;
  try {
    localStorage.setItem(KEY, on ? String(FPS_LIMIT) : '0');
  } catch {
    /* private mode: this visit only */
  }
  for (const fn of listeners) fn(cap);
  return cap;
}

export function toggleFpsLimit() {
  return setFpsLimited(!isFpsLimited());
}

export function onFpsCapChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * The screen's refresh period from the gaps between animation frames: the shortest steady gap (a slow
 * frame spans several refreshes and is ignored; a run of longer gaps means another screen, e.g. the window
 * moved from a 144 Hz monitor to a 60 Hz one).
 */
export class RefreshMeter {
  constructor() {
    this.ms = 1000 / 60;
    this._last = 0;
    this._missN = 0;
    this._missMin = Infinity;
  }

  note(now) {
    const gap = now - this._last;
    this._last = now;
    if (!(gap > 2) || gap > 100) return this.ms; // the first frame, a hidden tab
    if (gap < this.ms * 1.2) {
      this.ms += (gap - this.ms) * (gap < this.ms ? 0.25 : 0.08);
      this._missN = 0;
      this._missMin = Infinity;
    } else {
      this._missMin = Math.min(this._missMin, gap);
      if (++this._missN >= 90) {
        this.ms = Math.min(this._missMin, 1000 / 24);
        this._missN = 0;
        this._missMin = Infinity;
      }
    }
    return this.ms;
  }
}

/**
 * Skip this display refresh? (elapsed: ms since the last drawn frame; refreshMs: RefreshMeter.ms)
 * Every k-th refresh is drawn, k a whole number from the screen's rate, so a clock that is a little off
 * never makes the frames uneven: a refresh counts as "the next one" half a period either way.
 */
export function skipRefresh(elapsed, capFps, refreshMs) {
  if (!(capFps > 0) || !(refreshMs > 0)) return false;
  const k = Math.max(1, Math.floor(1000 / refreshMs / capFps + 0.4));
  return elapsed < (k - 0.5) * refreshMs;
}
