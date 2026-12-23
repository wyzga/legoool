import { isWislaSide } from './teamIdentity.js';
// GoalAnnouncer — stadium PA call "GOOOOOL DLA WISŁY KRAKÓW!" played a moment after a goal.
//
// Two takes, played in turn goal after goal (the first one is drawn): announcer_goal_2.mp3 (~9.6 s, another
// announcer; the noise of the crowd round the call is turned down in it) and announcer_goal.mp3
// (~8.0 s: long "GOOOL", "dla Wisły Kraków", crowd — faded out before "a strzelcem…", which starts at 8.1 s in the long take)
// ANNOUNCE_DELAY_SEC after the goal. Reuses MatchAudio's AudioContext + masterGain when available, so the
// game's mute switch applies; falls back to an HTMLAudioElement otherwise.
//
// Rules:
// - Both sides of a match are Wisła Kraków squads (red/blue kits drawn from the same Wisła roster), so every
//   goal — own goals included — is a goal "dla Wisły Kraków" and gets announced.
// - One announcement at a time: a new goal fades out the current/pending call and schedules a fresh one.
// - The delay countdown is frozen while the match is paused; a call already playing pauses and resumes
//   where it left off.
// - Full time cancels a pending call and fades out a playing one; a new match / rematch / return to the
//   draft screen stops it immediately.

const BASE_URL = import.meta.env?.BASE_URL ?? '/';
export const GOAL_CALLS = ['announcer_goal.mp3', 'announcer_goal_2.mp3'].map((f) => `${BASE_URL}assets/audio/${f}`);
export const ANNOUNCE_DELAY_SEC = 2.5;
const MIN_DELAY_SEC = 2.0;
const MAX_DELAY_SEC = 3.0;
const ANNOUNCER_VOLUME = 1.0;
const TICK_MS = 40;
// Schedule the source on the audio clock once the remaining delay fits inside one tick
const SCHEDULE_AHEAD_SEC = (TICK_MS / 1000) * 1.5;

const clampDelay = (sec) => Math.min(MAX_DELAY_SEC, Math.max(MIN_DELAY_SEC, Number(sec) || ANNOUNCE_DELAY_SEC));

export class GoalAnnouncer {
  constructor({ audio = null, engine = null, urls = GOAL_CALLS, delaySec = ANNOUNCE_DELAY_SEC, volume = ANNOUNCER_VOLUME } = {}) {
    this.audio = audio;
    this.engine = engine;
    // { url, raw: fetch → ArrayBuffer (started early, no AudioContext needed), buffer, decoding, failed }
    this.clips = urls.map((url) => ({ url, raw: null, buffer: null, decoding: null, failed: false }));
    this.next = Math.floor(Math.random() * this.clips.length); // the take for the next goal
    this.delaySec = clampDelay(delaySec);
    this.volume = volume;

    this.bufferCtx = null;

    this.job = null; // { clip, remaining, scorersRef, startedAt?, offset, src, gain, html, state }
    this.timer = null;
    this.lastTickAt = 0;
    this.disposed = false;
  }

  bind(audio, engine) {
    if (audio) this.audio = audio;
    if (engine) this.engine = engine;
  }

  setDelay(sec) {
    this.delaySec = clampDelay(sec);
    return this.delaySec;
  }

  /**
   * Friendly: both teams are Wisła squads, every goal is announced. Against a guest (Twierdza Reymonta,
   * AMP FUTBOL) the clip says
   * "GOOOL DLA WISŁY KRAKÓW", so only goals that count for Wisła (red, own goals included).
   */
  shouldAnnounce(goalRecord) {
    if (!goalRecord) return false;
    if (isWislaSide()) return goalRecord.team === 'red';
    return true;
  }

  preload() {
    for (const clip of this.clips) {
      if (clip.raw || typeof fetch !== 'function') continue;
      clip.raw = fetch(clip.url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null);
    }
    this._decode();
    return Promise.all(this.clips.map((c) => c.raw));
  }

  _ctx() {
    const a = this.audio;
    if (!a || a.disposed) return null;
    if (!a.ctx && typeof a._ensureContext === 'function') a._ensureContext();
    return a.ctx && a.masterGain ? a.ctx : null;
  }

  _decode() {
    const ctx = this._ctx();
    if (!ctx) return;
    const fresh = this.bufferCtx !== ctx;
    this.bufferCtx = ctx;
    for (const clip of this.clips) {
      if (!clip.raw || (!fresh && clip.decoding)) continue;
      clip.buffer = null;
      clip.failed = false;
      clip.decoding = clip.raw
        .then((raw) => (raw ? ctx.decodeAudioData(raw.slice(0)) : null))
        .catch(() => null)
        .then((buf) => {
          if (this.bufferCtx !== ctx) return;
          clip.buffer = buf;
          clip.failed = !buf;
        });
    }
  }

  /** Schedule the announcer call for a goal. Returns true if scheduled. */
  announceGoal(goalRecord, { delaySec } = {}) {
    if (this.disposed) return false;
    if (!this.shouldAnnounce(goalRecord)) {
      // Twierdza: the visitors score -> the PA stays silent (and drops a call still waiting for its slot)
      if (isWislaSide() && this.job) this.cancel(0.25);
      return false;
    }
    this.preload();
    this.cancel(0.25);
    const clip = this.clips[this.next];
    this.next = (this.next + 1) % this.clips.length;
    this.job = {
      goal: goalRecord,
      clip,
      remaining: delaySec != null ? clampDelay(delaySec) : this.delaySec,
      scorersRef: this.engine?.scorers,
      state: 'pending', // 'pending' | 'playing' | 'paused'
      offset: 0,
      startedAt: 0,
      src: null,
      gain: null,
      html: null,
    };
    this._startTimer();
    return true;
  }

  /** Stop the pending/playing call (fadeSec of fade-out when it is audible). */
  cancel(fadeSec = 0.15) {
    const job = this.job;
    this.job = null;
    this._stopTimer();
    if (job) this._silence(job, fadeSec);
  }

  dispose() {
    this.cancel(0);
    this.disposed = true;
  }

  // ---- internals -------------------------------------------------------------------------------

  _startTimer() {
    if (this.timer) return;
    this.lastTickAt = performance.now();
    this.timer = setInterval(() => this._tick(), TICK_MS);
  }

  _stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  _matchStatus() {
    const e = this.engine;
    if (!e) return { paused: false, phase: 'playing', scorers: undefined };
    if ('phase' in e || 'paused' in e) return { paused: Boolean(e.paused), phase: e.phase, scorers: e.scorers };
    const s = e.getState?.() || {};
    return { paused: Boolean(s.paused), phase: s.phase, scorers: undefined };
  }

  _tick() {
    const job = this.job;
    const now = performance.now();
    const dt = Math.min(1, Math.max(0, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;
    if (!job || this.disposed) {
      this._stopTimer();
      return;
    }

    const { paused, phase, scorers } = this._matchStatus();
    // New match (startMatch replaces the scorers array), back to draft, or audio torn down → hard stop
    if (phase === 'idle' || (job.scorersRef && scorers && scorers !== job.scorersRef) || this.audio?.disposed) {
      this.cancel(0.12);
      return;
    }
    if (phase === 'fulltime') {
      this.cancel(job.state === 'pending' ? 0 : 1.0);
      return;
    }

    if (job.html) job.html.muted = Boolean(this.audio?.muted);

    if (job.state === 'pending') {
      if (paused) return; // countdown frozen during pause
      job.remaining -= dt;
      if (job.remaining <= SCHEDULE_AHEAD_SEC) this._begin(job, Math.max(0, job.remaining));
      return;
    }

    if (job.state === 'playing' && paused) {
      job.offset = this._position(job);
      this._silence(job, 0.06);
      job.state = 'paused';
      return;
    }
    if (job.state === 'paused' && !paused) {
      this._begin(job, 0, job.offset, 0.08);
      return;
    }
    if (job.state === 'playing' && job.ended) {
      this.job = null;
      this._stopTimer();
    }
  }

  _position(job) {
    if (job.html) return job.html.currentTime || 0;
    const ctx = this.bufferCtx;
    return ctx ? Math.max(0, job.offset + (ctx.currentTime - job.startedAt)) : 0;
  }

  _begin(job, whenSec = 0, offset = 0, fadeInSec = 0) {
    job.ended = false;
    const { clip } = job;
    const ctx = this._ctx();
    if (ctx && !clip.buffer) this._decode();
    if (ctx && clip.buffer && this.bufferCtx === ctx) {
      try {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const src = ctx.createBufferSource();
        src.buffer = clip.buffer;
        const gain = ctx.createGain();
        const t0 = ctx.currentTime + whenSec;
        if (fadeInSec > 0) {
          gain.gain.setValueAtTime(0.0001, t0);
          gain.gain.linearRampToValueAtTime(this.volume, t0 + fadeInSec);
        } else {
          gain.gain.setValueAtTime(this.volume, t0);
        }
        src.connect(gain);
        gain.connect(this.audio.bus?.('voice') || this.audio.masterGain); // (GŁOŚNOŚĆ: the voice slider)
        src.onended = () => {
          if (this.job === job && job.src === src) job.ended = true;
        };
        src.start(t0, Math.min(offset, Math.max(0, clip.buffer.duration - 0.01)));
        job.src = src;
        job.gain = gain;
        job.html = null;
        job.startedAt = t0;
        job.offset = offset;
        job.state = 'playing';
        return;
      } catch {
        // fall through to HTMLAudio
      }
    }
    // Still decoding: stay pending (up to 1.5 s late) rather than switching to HTMLAudio
    if (ctx && clip.decoding && !clip.buffer && !clip.failed && job.state === 'pending' && job.remaining > -1.5) {
      return;
    }

    // HTMLAudio fallback
    if (typeof Audio === 'undefined') {
      this.cancel(0);
      return;
    }
    try {
      const el = job.html || new Audio(clip.url);
      el.volume = Math.min(1, this.volume * (this.audio?.mix?.voice ?? 1) ** 2); // (GŁOŚNOŚĆ: the voice slider)
      el.muted = Boolean(this.audio?.muted);
      if (offset > 0) el.currentTime = offset;
      el.onended = () => {
        if (this.job === job) job.ended = true;
      };
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      job.html = el;
      job.state = 'playing';
    } catch {
      this.cancel(0);
    }
  }

  _silence(job, fadeSec = 0.15) {
    const { src, gain, html } = job;
    job.src = null;
    job.gain = null;
    if (src && gain) {
      const ctx = this.bufferCtx;
      try {
        if (ctx && fadeSec > 0) {
          const t = ctx.currentTime;
          gain.gain.cancelScheduledValues(t);
          gain.gain.setValueAtTime(gain.gain.value, t);
          gain.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
          src.stop(t + fadeSec + 0.02);
        } else {
          src.stop();
        }
      } catch {
        // already stopped
      }
      src.onended = () => {
        try {
          gain.disconnect();
        } catch {}
      };
    }
    if (html) {
      try {
        html.pause();
      } catch {}
    }
  }
}

let shared = null;

/**
 * One-call hook for main.js: `announceGoal(goalRecord, { audio, engine })`.
 * Lazily creates a shared GoalAnnouncer bound to the MatchAudio instance and MatchEngine.
 */
export function announceGoal(goalRecord, { audio = null, engine = null, delaySec } = {}) {
  if (!shared) shared = new GoalAnnouncer({ audio, engine });
  shared.bind(audio, engine);
  return shared.announceGoal(goalRecord, { delaySec });
}

export function getGoalAnnouncer() {
  return shared;
}

// Fetch the clip early (alongside the other assets) so the first goal doesn't wait on the network
if (typeof window !== 'undefined' && typeof fetch === 'function') {
  shared = new GoalAnnouncer();
  shared.preload();
}
