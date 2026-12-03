// Weather ambience, synthesized with Web Audio (no audio files):
//   rain  hiss of drops on the pitch + low roof drum + random close droplet ticks
//   snow  soft gusting wind
//   mist  a very quiet low breeze
// Routed through MatchAudio.masterGain, so the M / mute button silences it like everything else.
// Zmienna (variable weather) crossfades the beds over the whole change (crossfade()).
const LOOP_SEC = 4;
const XFADE_SEC = 0.25;
// bed levels under the crowd / commentary (rain was 0.34 and drowned everything out)
const LEVELS = { rain: 0.085, snow: 0.11, mist: 0.07 };

function makeLoop(ctx, kind) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * LOOP_SEC);
  const xf = Math.floor(sr * XFADE_SEC);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    // render len + xf samples, then fold the tail over the head so the loop has no seam
    const tmp = new Float32Array(len + xf);
    let b0 = 0, b1 = 0, b2 = 0, brown = 0, lp = 0;
    for (let i = 0; i < tmp.length; i++) {
      const w = Math.random() * 2 - 1;
      // pink-ish noise (Paul Kellet's economy filter)
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      const pink = (b0 + b1 + b2 + w * 0.1848) * 0.16;
      brown = (brown + w * 0.02) * 0.995; // leaky integrator: low rumble without DC drift
      lp += (w - lp) * 0.08;
      let s;
      if (kind === 'rain') {
        s = pink * 0.75 + brown * 2.2;
        // close droplets on hoardings / the lens hood
        if (Math.random() < 0.0016) {
          const amp = 0.25 + Math.random() * 0.45;
          const dur = Math.floor(sr * (0.004 + Math.random() * 0.01));
          const f = 2200 + Math.random() * 3800;
          for (let k = 0; k < dur && i + k < tmp.length; k++) {
            tmp[i + k] += amp * Math.exp(-k / (dur * 0.25)) * Math.sin((2 * Math.PI * f * k) / sr);
          }
        }
      } else {
        s = brown * 3.2 + lp * 0.15;
      }
      tmp[i] += s;
    }
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = tmp[i];
    for (let i = 0; i < xf; i++) {
      const a = i / xf;
      d[i] = tmp[len + i] * (1 - a) + tmp[i] * a;
    }
  }
  return buf;
}

export class WeatherAmbience {
  constructor({ audio } = {}) {
    this.audio = audio;
    this.kind = 'clear';
    this.nodes = null;
    this._bufs = new Map();
  }

  /** Start (or switch to) the ambience for `kind`; 'clear' stops it. Call after a user gesture. */
  start(kind = 'clear', { fadeIn = 2.5, fadeOut = 0.4 } = {}) {
    this.stop(fadeOut);
    this.kind = kind;
    if (!LEVELS[kind]) return;
    const ctx = this.audio?.ctx;
    const out = this.audio?.masterGain;
    if (!ctx || !out) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      let buf = this._bufs.get(kind);
      if (!buf) {
        buf = makeLoop(ctx, kind);
        this._bufs.set(kind, buf);
      }
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = kind === 'rain' ? 120 : 60;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = kind === 'rain' ? 4200 : kind === 'snow' ? 900 : 500;
      lp.Q.value = kind === 'rain' ? 0.5 : 1.4;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      // a long fade (the weather turning) starts as a whisper: light rain first, then the full bed
      if (fadeIn > 4) gain.gain.linearRampToValueAtTime(LEVELS[kind] * 0.25, t + fadeIn * 0.5);
      gain.gain.linearRampToValueAtTime(LEVELS[kind], t + fadeIn);
      src.connect(hp);
      hp.connect(lp);
      lp.connect(gain);
      gain.connect(out);
      const extra = [];
      if (kind !== 'rain') {
        // gusts: slow LFOs on the wind level and on the filter
        const lfo = ctx.createOscillator();
        lfo.frequency.value = kind === 'snow' ? 0.11 : 0.06;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = LEVELS[kind] * 0.45;
        lfo.connect(lfoGain);
        lfoGain.connect(gain.gain);
        const lfo2 = ctx.createOscillator();
        lfo2.frequency.value = 0.07;
        const lfo2Gain = ctx.createGain();
        lfo2Gain.gain.value = kind === 'snow' ? 380 : 160;
        lfo2.connect(lfo2Gain);
        lfo2Gain.connect(lp.frequency);
        lfo.start(t);
        lfo2.start(t);
        extra.push(lfo, lfoGain, lfo2, lfo2Gain);
      }
      src.start(t, Math.random() * LOOP_SEC);
      this.nodes = { src, hp, lp, gain, extra };
    } catch {
      this.nodes = null; // cosmetic
    }
  }

  /** The weather turns over `sec` seconds: the old bed fades out while the new one fades in. */
  crossfade(kind = 'clear', sec = 20) {
    if (kind === this.kind) return;
    const s = Math.max(1, Number(sec) || 1);
    this.start(kind, { fadeIn: s, fadeOut: s * 0.9 });
  }

  stop(fadeSec = 1.2) {
    const n = this.nodes;
    this.nodes = null;
    this.kind = 'clear';
    if (!n) return;
    const ctx = this.audio?.ctx;
    try {
      const t = ctx.currentTime;
      n.gain.gain.cancelScheduledValues(t);
      n.gain.gain.setValueAtTime(Math.max(n.gain.gain.value, 0.0001), t);
      n.gain.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
      n.src.stop(t + fadeSec + 0.05);
      for (const o of n.extra) {
        if (o.stop) o.stop(t + fadeSec + 0.05);
        else if (o.gain) o.gain.setTargetAtTime(0, t, fadeSec * 0.3); // gust LFO depth fades with the wind
      }
      n.src.onended = () => {
        for (const x of [n.src, n.hp, n.lp, n.gain, ...n.extra]) {
          try {
            x.disconnect();
          } catch {}
        }
      };
    } catch {
      // already stopped
    }
  }

  dispose() {
    this.stop(0.05);
    this._bufs.clear();
  }
}
