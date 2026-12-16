// MECZ Z 1932 (comebackMode.js 'pasy32'): the picture as an old film reel over the 3D view only (under the HUD):
// a faded, warm, half-sepia picture (oldFilm.css body.film-on), grain that boils, a dark uneven vignette, and on a
// small canvas drawn at the projector's 24 frames a second: the frame's flicker, vertical scratches that wander
// and break, dust and specks, now and then a hair, a cue mark in the corner and a film burn flaring in from an
// edge. Under it the projector's crackle: a faint hiss with clicks and pops (its own loop on the Efekty slider).
// Off again when the match ends (main.js setOldFilm). Reduced motion: the still look only (no flicker, no specks).
import './oldFilm.css';

export const OLD_FILM = Object.freeze({
  fps: 24,
  width: 480, // the canvas' width (its height from the view's shape): soft specks, a cheap draw
  flicker: 0.05, // the brightest veil (and a little less dark)
  dustPerFrame: 1.1, // specks a frame on average
  scratchChance: 0.012, // a new scratch per frame (at most 2 at once)
  hairChance: 0.008,
  burnEvery: [28, 55], // s between two film burns
  cueEvery: [38, 70], // s between two cue marks (4 frames each)
  crackle: 0.42, // the loop's level on the sfx bus
});

const rand = (a, b) => a + Math.random() * (b - a);
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class OldFilm {
  /** container: the 3D view's (#canvas-container); audio: game/audio.js (the crackle; optional). */
  constructor({ container, audio = null }) {
    this.container = container;
    this.audio = audio;
    this.on = false;
    this.el = null;
    this.canvas = null;
    this.g = null;
    this._raf = 0;
    this._last = 0;
    this._t = 0;
    this.scratches = [];
    this.hairs = [];
    this.burn = null;
    this.cue = 0;
    this._nextBurn = 0;
    this._nextCue = 0;
    this._sound = null;
    this._frame = this._frame.bind(this);
  }

  setOn(on) {
    on = Boolean(on);
    if (on === this.on) return;
    this.on = on;
    document.body.classList.toggle('film-on', on);
    if (on) {
      this._build();
      this._t = 0;
      this._nextBurn = rand(6, 14); // (the first one soon: the film is old)
      this._nextCue = rand(...OLD_FILM.cueEvery);
      this._last = 0;
      if (!reducedMotion()) this._raf = requestAnimationFrame(this._frame);
      this._startCrackle();
    } else {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this.el?.remove();
      this.el = null;
      this.canvas = null;
      this.g = null;
      this.scratches = [];
      this.hairs = [];
      this.burn = null;
      this._stopCrackle();
    }
  }

  _build() {
    if (!this.container) return;
    const el = document.createElement('div');
    el.className = 'film-1932';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<i class="film-grain"></i><canvas class="film-fx"></canvas><i class="film-vignette"></i>';
    this.container.appendChild(el);
    this.el = el;
    this.canvas = el.querySelector('canvas');
    this.g = this.canvas.getContext('2d');
    this._size();
  }

  _size() {
    const c = this.canvas;
    if (!c) return;
    const r = this.container.getBoundingClientRect();
    const w = OLD_FILM.width;
    const h = Math.max(120, Math.round((w * (r.height || 9)) / (r.width || 16)));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }

  _frame(now) {
    if (!this.on) return;
    this._raf = requestAnimationFrame(this._frame);
    if (this._last && now - this._last < 1000 / OLD_FILM.fps - 2) return;
    const dt = this._last ? Math.min(0.2, (now - this._last) / 1000) : 1 / OLD_FILM.fps;
    this._last = now;
    this._t += dt;
    this._size();
    this.draw(dt);
  }

  /** One frame of the projector (public: the test draws it on a fake canvas). */
  draw(dt = 1 / OLD_FILM.fps) {
    const g = this.g;
    if (!g) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    // the frame's flicker: a warm veil or a dip, a little different every frame
    const f = Math.random();
    g.fillStyle = f < 0.7 ? `rgba(255,244,222,${(f / 0.7) * OLD_FILM.flicker})` : `rgba(0,0,0,${((f - 0.7) / 0.3) * OLD_FILM.flicker * 0.8})`;
    g.fillRect(0, 0, W, H);

    // scratches: a thin line down the frame, wandering a little, broken here and there, for a few seconds
    if (this.scratches.length < 2 && Math.random() < OLD_FILM.scratchChance) {
      this.scratches.push({ x: rand(0.08, 0.92) * W, life: rand(0.8, 4.5), dark: Math.random() < 0.55, a: rand(0.25, 0.6), w: rand(0.5, 1.2) });
    }
    for (const s of this.scratches) {
      s.life -= dt;
      s.x += rand(-0.7, 0.7);
      if (Math.random() < 0.15) continue; // (a frame without it: the flicker of a scratch)
      g.strokeStyle = s.dark ? `rgba(20,14,8,${s.a})` : `rgba(255,252,240,${s.a})`;
      g.lineWidth = s.w;
      g.beginPath();
      let y = 0;
      while (y < H) {
        const len = rand(H * 0.15, H * 0.7);
        g.moveTo(s.x + rand(-0.3, 0.3), y);
        g.lineTo(s.x + rand(-0.6, 0.6), Math.min(H, y + len));
        y += len + rand(0, H * 0.12);
      }
      g.stroke();
    }
    this.scratches = this.scratches.filter((s) => s.life > 0 && s.x > 0 && s.x < W);

    // dust and specks: dark mostly, a few bright (dirt on the negative)
    const n = Math.min(6, Math.floor(Math.random() * (OLD_FILM.dustPerFrame * 2 + 1)));
    for (let i = 0; i < n; i++) {
      const dark = Math.random() < 0.78;
      g.fillStyle = dark ? `rgba(18,12,8,${rand(0.45, 0.85)})` : `rgba(255,250,236,${rand(0.4, 0.8)})`;
      g.beginPath();
      g.ellipse(rand(0, W), rand(0, H), rand(0.5, 2.4), rand(0.4, 1.8), rand(0, Math.PI), 0, Math.PI * 2);
      g.fill();
    }
    // a hair in the gate: a thin curl for a few frames
    if (Math.random() < OLD_FILM.hairChance) {
      const x = rand(0.05, 0.95) * W;
      const y = rand(0.05, 0.95) * H;
      this.hairs.push({ x, y, dx: rand(-18, 18), dy: rand(-14, 14), cx: rand(-14, 14), cy: rand(-14, 14), life: rand(0.08, 0.3) });
    }
    for (const h of this.hairs) {
      h.life -= dt;
      g.strokeStyle = 'rgba(16,10,6,0.7)';
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(h.x, h.y);
      g.quadraticCurveTo(h.x + h.cx, h.y + h.cy, h.x + h.dx, h.y + h.dy);
      g.stroke();
    }
    this.hairs = this.hairs.filter((h) => h.life > 0);

    // the cue mark: a dark ring in the top right corner, for four frames
    this._nextCue -= dt;
    if (this._nextCue <= 0) {
      this.cue = 4;
      this._nextCue = rand(...OLD_FILM.cueEvery);
    }
    if (this.cue > 0) {
      this.cue--;
      const r = H * 0.035;
      g.fillStyle = 'rgba(14,10,6,0.55)';
      g.beginPath();
      g.arc(W * 0.9, H * 0.12, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,240,210,0.25)';
      g.beginPath();
      g.arc(W * 0.9, H * 0.12, r * 0.55, 0, Math.PI * 2);
      g.fill();
    }

    // a film burn: a hot white-orange blot flaring in from an edge and gone within half a second
    this._nextBurn -= dt;
    if (!this.burn && this._nextBurn <= 0) {
      const edge = Math.floor(Math.random() * 4);
      const along = rand(0.15, 0.85);
      this.burn = {
        x: edge === 0 ? 0 : edge === 1 ? W : along * W,
        y: edge === 2 ? 0 : edge === 3 ? H : along * H,
        age: 0,
        dur: rand(0.35, 0.6),
        r: rand(0.28, 0.45) * W,
      };
      this._nextBurn = rand(...OLD_FILM.burnEvery);
    }
    if (this.burn) {
      const b = this.burn;
      b.age += dt;
      const k = b.age / b.dur;
      const grow = Math.min(1, k * 1.6);
      const fade = k < 0.6 ? 1 : Math.max(0, 1 - (k - 0.6) / 0.4);
      const r = b.r * (0.25 + 0.75 * grow);
      const gr = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
      gr.addColorStop(0, `rgba(255,255,245,${0.95 * fade})`);
      gr.addColorStop(0.35, `rgba(255,214,140,${0.75 * fade})`);
      gr.addColorStop(0.7, `rgba(200,96,30,${0.45 * fade})`);
      gr.addColorStop(1, 'rgba(90,30,8,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
      if (k >= 1) this.burn = null;
    }
  }

  // ---- the projector's crackle: a hiss with clicks and pops, made once and looped on the sfx bus
  _startCrackle() {
    const audio = this.audio;
    const ctx = audio?.ctx || audio?._ensureContext?.();
    if (!ctx || this._sound) return;
    try {
      const sec = 5;
      const rate = ctx.sampleRate;
      const buf = ctx.createBuffer(1, Math.floor(sec * rate), rate);
      const d = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        lp += (Math.random() * 2 - 1 - lp) * 0.18; // (a soft hiss: white noise through a gentle low-pass)
        d[i] = lp * 0.05;
      }
      const click = (at, amp, decay) => {
        const s = Math.floor(at * rate);
        const sign = Math.random() < 0.5 ? -1 : 1;
        for (let j = 0; j < decay * 6 && s + j < d.length; j++) d[s + j] += sign * amp * Math.exp(-j / decay) * (j % 2 ? -0.6 : 1);
      };
      for (let k = 0; k < sec * 7; k++) click(Math.random() * sec, rand(0.04, 0.22), rand(4, 14)); // crackles
      for (let k = 0; k < sec * 0.6; k++) click(Math.random() * sec, rand(0.25, 0.45), rand(40, 90)); // pops
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(OLD_FILM.crackle, ctx.currentTime + 1.2);
      src.connect(gain);
      gain.connect(audio.bus?.('sfx') || ctx.destination);
      src.start();
      this._sound = { ctx, src, gain };
    } catch {
      this._sound = null; // (the picture without the sound)
    }
  }

  _stopCrackle() {
    const s = this._sound;
    this._sound = null;
    if (!s) return;
    try {
      const now = s.ctx.currentTime;
      s.gain.gain.cancelScheduledValues(now);
      s.gain.gain.setValueAtTime(s.gain.gain.value, now);
      s.gain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
      s.src.stop(now + 0.35);
      setTimeout(() => {
        try {
          s.src.disconnect();
          s.gain.disconnect();
        } catch {
          // gone
        }
      }, 500);
    } catch {
      // gone
    }
  }
}
