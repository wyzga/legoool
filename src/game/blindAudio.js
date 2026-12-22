// BLIND FUTBOL (blindFootball.js): the sound of the mode, the heart of it. Over MatchAudio's own context and
// buses (audio.js), offline only (main.js setBlind):
//   - the ball's rattle: a loop of beads in a shell, as loud and as quick as the ball is fast, silent when it
//     lies still (as the real ball: a still ball cannot be heard); stereo from where it is on the screen;
//   - "VOY!": the man closing in calls (blind_voy_0..3.mp3, four voices), from where he is;
//   - the guide: two metal taps on the posts (left post, right post, each from its side), then his call
//     (blind_guide_lewo / prawo / srodek / strzelaj.mp3); Wisła's guide loud, the visitors' further off;
//   - the boards: a dull plastic knock when the ball hits them;
//   - the stands: held down while the ball is in play (the players must hear the ball), up in full for the
//     intro, a goal, the break and full time (MatchAudio.setDuck('crowd')).
// The calls are ElevenLabs voices (scripts/build_blind_voices.mjs): real voices of the section's players would
// replace the same files.
import * as THREE from 'three';
import { PITCH } from './constants.js';

export const BLIND_AUDIO = Object.freeze({
  RATTLE_MIN_SPEED: 0.35, // m/s: below this the ball is silent
  RATTLE_FULL_SPEED: 11,
  RATTLE_VOL: 0.42,
  CROWD_LIVE: 0.2, // the stands' level while the ball is in play (under the calls and the rattle)
  VOY_VOL: 0.11,
  GUIDE_VOL: { red: 0.32, blue: 0.16 },
  TAP_VOL: { red: 0.32, blue: 0.16 },
  NEAR: 6, // m from the controlled man: full level
  FAR: 34, // m: the quietest (FLOOR of full)
  FLOOR: 0.3,
});

const VOY_FILES = [0, 1, 2, 3].map((i) => `blind_voy_${i}`);
const GUIDE_FILES = { left: 'blind_guide_lewo', right: 'blind_guide_prawo', center: 'blind_guide_srodek', shoot: 'blind_guide_strzelaj' };

/** The level of a sound d metres from the listener (pure: the test runs it). */
export function distanceLevel(d) {
  const A = BLIND_AUDIO;
  if (d <= A.NEAR) return 1;
  const k = Math.min(1, (d - A.NEAR) / (A.FAR - A.NEAR));
  return 1 - (1 - A.FLOOR) * k;
}

/** The rattle's level 0..1 for a ball speed (pure). */
export function rattleLevel(speed) {
  const A = BLIND_AUDIO;
  if (!(speed > A.RATTLE_MIN_SPEED)) return 0;
  return Math.min(1, 0.18 + 0.82 * ((speed - A.RATTLE_MIN_SPEED) / (A.RATTLE_FULL_SPEED - A.RATTLE_MIN_SPEED)));
}

const hashId = (id) => {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
};

export class BlindAudio {
  constructor(audio, world) {
    this.audio = audio;
    this.world = world;
    this.active = false;
    this.rattle = null; // { src, gain, pan, filter }
    this._listener = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._crowd = 1;
    this._last = null; // the last state: the listener between events
  }

  setActive(on) {
    this.active = Boolean(on);
    if (this.active) {
      for (const n of [...VOY_FILES, ...Object.values(GUIDE_FILES)]) this.audio?._loadLazy?.(n);
    } else {
      this._stopRattle();
      this._setCrowd(1);
      this._last = null;
    }
  }

  _setCrowd(k) {
    if (this._crowd === k) return;
    this._crowd = k;
    this.audio?.setDuck?.('crowd', k);
  }

  _ctx() {
    return this.audio?._synthCtx?.() || null;
  }

  /** -1..1: left / right of the screen for a world point (the camera's right). */
  _pan(x, z) {
    const cam = this.world?.cameraController?.camera;
    if (!cam) return 0;
    this._right.setFromMatrixColumn(cam.matrixWorld, 0);
    this._v.set(x - cam.position.x, 0, z - cam.position.z);
    const d = this._v.length() || 1;
    return Math.max(-1, Math.min(1, (this._v.dot(this._right) / d) * 1.3));
  }

  /** The level for a point: by its distance from the man you control (else the ball). */
  _level(x, z) {
    return distanceLevel(Math.hypot(x - this._listener.x, z - this._listener.z));
  }

  _chain(ctx, vol, pan, kind = 'sfx') {
    const g = ctx.createGain();
    g.gain.value = vol;
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(this.audio.bus(kind));
    } else {
      g.connect(this.audio.bus(kind));
    }
    return g;
  }

  _buffer(name) {
    const b = this.audio?.buffers?.get(name);
    if (!b) this.audio?._loadLazy?.(name);
    return b || null;
  }

  _voice(name, vol, pan, { rate = 1, delay = 0 } = {}) {
    const ctx = this._ctx();
    const buf = this._buffer(name);
    if (!ctx || !buf) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      // out on the pitch: a little of the top off
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3600;
      src.connect(lp);
      lp.connect(this._chain(ctx, vol, pan, 'voice'));
      src.start(ctx.currentTime + 0.01 + delay);
    } catch {
      // cosmetic
    }
    return true;
  }

  /** One tap of a hand (a ring and a knuckle) on a post. */
  _tap(at, vol, pan) {
    const ctx = this._ctx();
    if (!ctx) return;
    try {
      const out = this._chain(ctx, 1, pan);
      for (const [f, v, dur] of [[2350, 1, 0.16], [3720, 0.45, 0.1], [1180, 0.35, 0.07]]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * v), at + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(g);
        g.connect(out);
        o.start(at);
        o.stop(at + dur + 0.02);
      }
    } catch {
      // cosmetic
    }
  }

  _boardKnock(vol, pan) {
    const ctx = this._ctx();
    if (!ctx) return;
    try {
      const at = ctx.currentTime + 0.005;
      const out = this._chain(ctx, 1, pan);
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(210, at);
      o.frequency.exponentialRampToValueAtTime(110, at + 0.09);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(g);
      g.connect(out);
      o.start(at);
      o.stop(at + 0.2);
      const n = ctx.createBufferSource();
      n.buffer = this.audio._noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, at);
      ng.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.5), at + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
      n.connect(f);
      f.connect(ng);
      ng.connect(out);
      n.start(at);
      n.stop(at + 0.08);
    } catch {
      // cosmetic
    }
  }

  /** The beads in the ball: a 1.2 s loop of little metal clicks, filtered into a rattle. */
  _startRattle() {
    if (this.rattle) return this.rattle;
    const ctx = this._ctx();
    if (!ctx) return null;
    try {
      const sr = ctx.sampleRate;
      const len = Math.floor(sr * 1.2);
      const buf = ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      let t = 0;
      while (t < len) {
        t += Math.floor(sr * (0.006 + rnd() * 0.03));
        const amp = 0.35 + rnd() * 0.65;
        const f = 4200 + rnd() * 2600;
        const dur = Math.floor(sr * (0.004 + rnd() * 0.006));
        for (let i = 0; i < dur && t + i < len; i++) {
          const env = Math.exp(-i / (dur * 0.28));
          d[(t + i) % len] += amp * env * (Math.sin((2 * Math.PI * f * i) / sr) * 0.7 + (rnd() * 2 - 1) * 0.3);
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      src.connect(hp);
      hp.connect(gain);
      if (pan) {
        gain.connect(pan);
        pan.connect(this.audio.bus('sfx'));
      } else {
        gain.connect(this.audio.bus('sfx'));
      }
      src.start();
      this.rattle = { src, gain, pan };
    } catch {
      this.rattle = null;
    }
    return this.rattle;
  }

  _stopRattle() {
    const r = this.rattle;
    this.rattle = null;
    if (!r) return;
    try {
      r.gain.gain.setTargetAtTime(0, r.src.context.currentTime, 0.05);
      r.src.stop(r.src.context.currentTime + 0.3);
    } catch {
      // already stopped
    }
  }

  handleEvent(evt) {
    if (!this.active || !evt) return;
    const A = BLIND_AUDIO;
    switch (evt.type) {
      case 'blind_voy': {
        const p = evt.pos || { x: 0, z: 0 };
        const id = hashId(evt.playerId);
        this._voice(VOY_FILES[id % VOY_FILES.length], A.VOY_VOL * this._level(p.x, p.z), this._pan(p.x, p.z), { rate: 0.97 + (id % 7) * 0.012 });
        break;
      }
      case 'blind_guide': {
        const ctx = this._ctx();
        if (!ctx) break;
        const team = evt.team === 'blue' ? 'blue' : 'red';
        const x = (evt.end || 1) * PITCH.HALF_LENGTH;
        const at = ctx.currentTime + 0.02;
        const lvl = this._level(x, 0);
        const tv = A.TAP_VOL[team] * lvl;
        // left post then right post, as he sees them (facing the pitch)
        this._tap(at, tv, this._pan(x, PITCH.GOAL_HALF_WIDTH));
        this._tap(at + 0.17, tv, this._pan(x, -PITCH.GOAL_HALF_WIDTH));
        this._tap(at + 0.34, tv * 0.8, this._pan(x, PITCH.GOAL_HALF_WIDTH));
        const file = GUIDE_FILES[evt.call];
        if (file) this._voice(file, A.GUIDE_VOL[team] * lvl, this._pan(x, 0), { delay: 0.5, rate: team === 'red' ? 1 : 0.93 });
        break;
      }
      case 'blind_board': {
        const p = evt.pos || { x: 0, z: 0 };
        const k = Math.min(1, (evt.speed || 3) / 12);
        this._boardKnock(0.25 * (0.4 + 0.6 * k) * this._level(p.x, p.z), this._pan(p.x, p.z));
        break;
      }
      case 'goal':
        this._setCrowd(1); // the stands go up at once
        break;
      default:
    }
  }

  /** Each frame: the listener, the rattle, the stands. `show`: the intro runs (the stands in full).
   * `talking`: the commentator speaks (blindCommentary.js): the stands give him room. */
  update(state, dt, { controlledId = null, paused = false, cinematic = false, show = false, talking = false } = {}) {
    if (!this.active || !state) return;
    this._last = state;
    const ball = state.ball;
    const me = controlledId ? state.players?.find((p) => p.id === controlledId) : null;
    const lp = me?.pos || ball?.pos || { x: 0, z: 0 };
    this._listener.set(lp.x, 0, lp.z);
    // the stands: held down while the ball is in play
    const live = !show && !paused && (state.phase === 'playing' || state.phase === 'set_piece' || state.phase === 'kickoff');
    this._setCrowd(live ? BLIND_AUDIO.CROWD_LIVE : talking ? (show ? 0.25 : 0.6) : 1);
    // the rattle
    const r = this._startRattle();
    if (!r || !ball) return;
    const v = ball.vel || { x: 0, y: 0, z: 0 };
    // (a dribbled ball may carry no velocity of its own: how far it moved this frame counts too)
    const prev = this._prevBall;
    const moved = prev && dt > 0 ? Math.hypot(ball.pos.x - prev.x, ball.pos.z - prev.z) / dt : 0;
    this._prevBall = { x: ball.pos.x, z: ball.pos.z };
    const speed = Math.max(Math.hypot(v.x, v.y * 0.5, v.z), moved < 40 ? moved : 0);
    const lvl = paused || cinematic ? 0 : rattleLevel(speed);
    const ctx = r.src.context;
    try {
      const t = ctx.currentTime;
      r.gain.gain.setTargetAtTime(BLIND_AUDIO.RATTLE_VOL * lvl * this._level(ball.pos.x, ball.pos.z), t, 0.04);
      r.src.playbackRate.setTargetAtTime(0.7 + 0.9 * Math.min(1, speed / BLIND_AUDIO.RATTLE_FULL_SPEED), t, 0.06);
      if (r.pan) r.pan.pan.setTargetAtTime(this._pan(ball.pos.x, ball.pos.z), t, 0.05);
    } catch {
      // cosmetic
    }
  }

  dispose() {
    this.setActive(false);
  }
}
