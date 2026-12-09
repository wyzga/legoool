// MenuMusic — looping squad-selection (draft) music, routed through MatchAudio's master gain
// so the game's mute switch applies. Track: /assets/audio/menu_music.mp3 (Google Lyria),
// loop points in menu_music.json (intro plays once, then a 32-bar section loops seamlessly).
//
// start() is safe before the first user gesture: the source is scheduled on the (suspended)
// AudioContext and simply begins when MatchAudio.unlock() resumes it. stop() fades out.

const MUSIC_FILE = 'menu_music.mp3';
const CUES_FILE = 'menu_music.json';
const MUSIC_VOLUME = 0.8;
export const TRAINING_MUSIC_VOLUME = 0.2; // TRENING: the same music, quietly under the drill
const FADE_IN_SEC = 1.5;
const FADE_OUT_SEC = 1.2;

export class MenuMusic {
  /** @param {{ audio: import('./audio.js').MatchAudio }} opts */
  constructor({ audio } = {}) {
    this.audio = audio;
    this.basePath = (audio?.basePath || `${import.meta.env.BASE_URL}assets/audio`).replace(/\/+$/, '');
    this.buffer = null;
    this.loop = null; // { loopStart, loopEnd } seconds
    this.loadingPromise = null;
    this.wanted = false;
    this.volume = MUSIC_VOLUME;
    this.current = null; // { src, gain }
    this.disposed = false;
    if (import.meta.env?.DEV && typeof window !== 'undefined') window.__menuMusic = this;
  }

  load() {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      const ctx = this.audio?.ctx;
      if (!ctx || typeof fetch !== 'function') return;
      try {
        const [res, cues] = await Promise.all([
          fetch(`${this.basePath}/${MUSIC_FILE}`),
          fetch(`${this.basePath}/${CUES_FILE}`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ]);
        if (!res.ok) return;
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        if (this.disposed) return;
        this.buffer = buf;
        const ls = Number(cues?.loopStart);
        const le = Number(cues?.loopEnd);
        if (Number.isFinite(ls) && Number.isFinite(le) && le > ls && le <= buf.duration) {
          this.loop = { loopStart: ls, loopEnd: le };
        }
      } catch {
        // music is optional
      }
    })().then(() => {
      if (this.wanted && !this.current) this._play();
    });
    return this.loadingPromise;
  }

  /**
   * Fade the menu music in (restarts from the top unless it is already playing). volume: its level (the
   * training ground plays it quietly); a playing track glides to it.
   */
  start({ volume = MUSIC_VOLUME } = {}) {
    if (this.disposed) return;
    this.wanted = true;
    this.volume = volume;
    if (!this.buffer) {
      this.load();
      return;
    }
    const ctx = this.audio?.ctx;
    if (this.current && ctx) {
      // Still playing (or fading out) — bring it back up
      const g = this.current.gain.gain;
      const t = ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(this.volume, t + FADE_IN_SEC);
      clearTimeout(this.current.stopTimer);
      this.current.stopTimer = null;
      return;
    }
    this._play();
  }

  /** Fade out and stop (match intro / kickoff). */
  stop(fadeSec = FADE_OUT_SEC) {
    this.wanted = false;
    const cur = this.current;
    const ctx = this.audio?.ctx;
    if (!cur || !ctx) return;
    try {
      const g = cur.gain.gain;
      const t = ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + fadeSec);
    } catch {
      // ignore
    }
    clearTimeout(cur.stopTimer);
    // A suspended context does not advance, so stop on wall-clock time instead of src.stop(t)
    cur.stopTimer = setTimeout(() => this._kill(cur), fadeSec * 1000 + 150);
  }

  isPlaying() {
    return Boolean(this.current) && this.wanted;
  }

  _play() {
    const ctx = this.audio?.ctx;
    const master = this.audio?.masterGain;
    if (this.disposed || !this.wanted || !ctx || !master || !this.buffer) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer;
      src.loop = true;
      if (this.loop) {
        src.loopStart = this.loop.loopStart;
        src.loopEnd = this.loop.loopEnd;
      }
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(this.volume, t + FADE_IN_SEC);
      src.connect(gain);
      gain.connect(master);
      src.start(t);
      this.current = { src, gain, stopTimer: null };
    } catch {
      this.current = null;
    }
  }

  _kill(cur) {
    if (!cur) return;
    try {
      cur.src.stop();
    } catch {}
    try {
      cur.src.disconnect();
      cur.gain.disconnect();
    } catch {}
    if (this.current === cur) this.current = null;
  }

  dispose() {
    this.disposed = true;
    this.wanted = false;
    if (this.current) {
      clearTimeout(this.current.stopTimer);
      this._kill(this.current);
    }
    this.buffer = null;
    if (typeof window !== 'undefined' && window.__menuMusic === this) delete window.__menuMusic;
  }
}
