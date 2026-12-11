// Synthesised sound design for the super shot (no extra assets): slow-mo muffle of the whole
// mix (low-pass inserted after MatchAudio's master gain only while the sequence runs), heartbeat,
// rising whoosh, charge-up, impact boom + crack, flight whoosh, brick crunch.
// Everything respects MatchAudio.muted; our own sounds go through a separate bus so the
// low-pass muffles the stadium but not the heartbeat / whoosh in the foreground.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class SuperShotAudio {
  /** @param {import('./audio.js').MatchAudio} matchAudio */
  constructor(matchAudio) {
    this.audio = matchAudio || null;
    this.ctx = null;
    this.bus = null;
    this.filter = null;
    this.inserted = false;
    this.noise = null;
    this.hbTimer = 0;
    this.heartbeat = false;
  }

  get muted() {
    return Boolean(this.audio?.muted);
  }

  _ready() {
    const a = this.audio;
    if (!a || a.disposed) return null;
    let ctx = a.ctx;
    if (!ctx && typeof a._ensureContext === 'function') ctx = a._ensureContext();
    if (!ctx) return null;
    if (ctx !== this.ctx) {
      this.ctx = ctx;
      this.inserted = false;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0.9;
      this.bus.connect(a.sfxOutputNode || a.outputNode || ctx.destination); // through the effects and master volume
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 20000;
      this.filter.Q.value = 0.9;
      this.filter.connect(a.outputNode || ctx.destination);
      const len = Math.floor(ctx.sampleRate * 2);
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    this.bus.gain.setTargetAtTime(this.muted ? 0 : 0.9, ctx.currentTime, 0.02);
    return ctx;
  }

  /** Route the match mix through the low-pass (only while the super shot runs). */
  _insert(on) {
    const ctx = this._ready();
    const master = this.audio?.masterGain;
    if (!ctx || !master || on === this.inserted) return;
    try {
      master.disconnect();
      master.connect(on ? this.filter : this.audio.outputNode || ctx.destination);
      this.inserted = on;
    } catch {
      /* graph already torn down */
    }
  }

  /** 0 = clear, 1 = fully muffled (underwater slow-mo). */
  setMuffle(amount, tau = 0.08) {
    const ctx = this._ready();
    if (!ctx) return;
    const a = clamp(amount, 0, 1);
    if (a > 0.001) {
      this._relTok = (this._relTok || 0) + 1; // cancel a pending release
      this._insert(true);
    }
    const f = 20000 * Math.pow(480 / 20000, a);
    this.filter.frequency.setTargetAtTime(f, ctx.currentTime, tau);
  }

  /** Back to the normal mix (after the sequence). */
  release() {
    const ctx = this._ready();
    this.heartbeat = false;
    if (!ctx) return;
    this.filter.frequency.setTargetAtTime(20000, ctx.currentTime, 0.12);
    const tok = (this._relTok = (this._relTok || 0) + 1);
    setTimeout(() => {
      if (tok === this._relTok && !this.heartbeat) this._insert(false);
    }, 700);
  }

  setHeartbeat(on) {
    if (on && !this.heartbeat) this.hbTimer = 0;
    this.heartbeat = Boolean(on);
  }

  /** Real-time tick (schedules heartbeats). */
  update(dt) {
    if (!this.heartbeat) return;
    this.hbTimer -= dt;
    if (this.hbTimer <= 0) {
      this.hbTimer = 0.78;
      this._thump(0, 1);
      this._thump(0.2, 0.7);
    }
  }

  // ---------------------------------------------------------------------------
  // Voices
  // ---------------------------------------------------------------------------
  _env(g, t0, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  _noiseSrc(ctx, t0, dur) {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
    return src;
  }

  _thump(delay, vol) {
    const ctx = this._ready();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t0);
    o.frequency.exponentialRampToValueAtTime(38, t0 + 0.16);
    const g = ctx.createGain();
    this._env(g, t0, 0.75 * vol, 0.012, 0.2);
    o.connect(g).connect(this.bus);
    o.start(t0);
    o.stop(t0 + 0.3);
  }

  /** Slow-mo entry: low "whomp" + reverse-cymbal swell. */
  enter() {
    const ctx = this._ready();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(220, t0);
    o.frequency.exponentialRampToValueAtTime(42, t0 + 0.45);
    const g = ctx.createGain();
    this._env(g, t0, 0.6, 0.02, 0.5);
    o.connect(g).connect(this.bus);
    o.start(t0);
    o.stop(t0 + 0.6);
    this.whoosh(0.9, { from: 6000, to: 400, vol: 0.22 });
  }

  /** Band-passed noise sweep. */
  whoosh(dur, { from = 300, to = 3200, vol = 0.3, q = 1.4, delay = 0 } = {}) {
    const ctx = this._ready();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime + delay;
    const src = this._noiseSrc(ctx, t0, dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(from, t0);
    bp.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.04);
    src.connect(bp).connect(g).connect(this.bus);
  }

  /** Rising charge-up for the wind-up (saw + noise). */
  chargeUp(dur) {
    const ctx = this._ready();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    for (const [mult, vol] of [
      [1, 0.12],
      [1.5, 0.07],
    ]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(70 * mult, t0);
      o.frequency.exponentialRampToValueAtTime(620 * mult, t0 + dur);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(400, t0);
      lp.frequency.exponentialRampToValueAtTime(4200, t0 + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.92);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.05);
      o.connect(lp).connect(g).connect(this.bus);
      o.start(t0);
      o.stop(t0 + dur + 0.1);
    }
    this.whoosh(dur, { from: 250, to: 5200, vol: 0.2, q: 0.9 });
  }

  /** The strike: sub boom + noise blast + crack. */
  impact() {
    const ctx = this._ready();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t0);
    o.frequency.exponentialRampToValueAtTime(30, t0 + 0.9);
    const g = ctx.createGain();
    this._env(g, t0, 1.0, 0.006, 1.0);
    o.connect(g).connect(this.bus);
    o.start(t0);
    o.stop(t0 + 1.1);

    const n = this._noiseSrc(ctx, t0, 0.7);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, t0);
    lp.frequency.exponentialRampToValueAtTime(180, t0 + 0.6);
    const ng = ctx.createGain();
    this._env(ng, t0, 0.7, 0.004, 0.62);
    n.connect(lp).connect(ng).connect(this.bus);

    const c = this._noiseSrc(ctx, t0, 0.1);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200;
    const cg = ctx.createGain();
    this._env(cg, t0, 0.8, 0.002, 0.08);
    c.connect(hp).connect(cg).connect(this.bus);
  }

  /** Plastic bricks snapping off and clattering. */
  crunch() {
    const ctx = this._ready();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 14; i++) {
      const t = t0 + (i === 0 ? 0 : Math.pow(Math.random(), 1.6) * 0.55);
      const n = this._noiseSrc(ctx, t, 0.05);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 6 + Math.random() * 6;
      bp.frequency.value = 1800 + Math.random() * 4200;
      const g = ctx.createGain();
      this._env(g, t, (i === 0 ? 0.9 : 0.35) * (0.5 + Math.random() * 0.5), 0.002, 0.035 + Math.random() * 0.03);
      n.connect(bp).connect(g).connect(this.bus);
    }
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(160, t0);
    o.frequency.exponentialRampToValueAtTime(60, t0 + 0.18);
    const g = ctx.createGain();
    this._env(g, t0, 0.5, 0.004, 0.2);
    o.connect(g).connect(this.bus);
    o.start(t0);
    o.stop(t0 + 0.3);
  }

  dispose() {
    this.heartbeat = false;
    if (this.inserted) this._insert(false);
    try {
      this.bus?.disconnect();
      this.filter?.disconnect();
    } catch {
      /* ignore */
    }
  }
}
