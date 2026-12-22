// MatchAudio — Web Audio API controller with HTMLAudio fallback for the Night LEGO Stadium match.
// Loads /assets/audio/{ambient,doping,murmur,cheer,kick1,kick2,ooh,whistle,che_sera,ole}.mp3
// The match crowd loop is `doping` (Wisła fans' chant); `ambient` is only the fallback if it fails to decode.
// Auto-unlocks cleanly on first user gesture with zero unhandled promise rejections.

import { RIVAL_GOAL_SILENCE, isRivalGoalSilence } from './rivalGoalSilence.js';
import { NEAR_MISS_TUNING, nearMissOf } from './nearMiss.js';
import { retroAudio, normEra, filmApplause } from './retroEra.js';

// MECZE Z KRONIKI (setEra, retroEra.js RETRO_AUDIO): the stands and the pitch through the sound of the day - a
// high-pass and a low-pass on the crowd and sfx buses (1979: a TV set's small speaker, 1932: a film's optical
// track, folded to mono), a soft saturation (the old amplifiers' warm compression) and a faint 50 Hz mains hum.
// Off (today): the filters wide open, the curve off, no hum. The voices and the music stay as they are.
const ERA_CHAIN_KINDS = Object.freeze(['crowd', 'sfx']);
const ERA_OPEN = Object.freeze({ lowCut: 10, highCut: 22000, q: 0.5 });
const ERA_DRIVE = 1.6; // the saturation: y = tanh(k·x) / k (unity at low levels, the peaks rounded off)
/** The soft-saturation curve (a WaveShaper's), n points over -1..1. */
export function eraSaturationCurve(n = 1024, k = ERA_DRIVE) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / k;
  }
  return c;
}

// GŁOS Z BOISKA: call_<kind>_<voice>.mp3, four voices of each shout (pitched -3, -1, +1, +3 semitones, same tempo)
export const CALL_VOICES = 4;
const CALL_NAMES = ['plecy', 'moja', 'czas1', 'czas2'].flatMap((c) => Array.from({ length: CALL_VOICES }, (_, i) => `call_${c}_${i}`));
const SOUND_NAMES = ['ambient', 'doping', 'murmur', 'cheer', 'kick1', 'kick2', 'ooh', 'whistle', 'che_sera', 'ole', ...CALL_NAMES];

// doping.mp3 = 0.1 s of wrap-around padding + seamless loop + 0.1 s padding (hides MP3 encoder delay)
const DOPING_LOOP_START = 0.1;
const DOPING_LOOP_LENGTH = 226.427007; // 9985431 samples @ 44.1 kHz
const CROWD_VOLUME = 0.32;
// POWROTY 1979 (setCrowdMode('murmur')): no doping, no chants, only the stands' murmur, and a goal is a big roar
// of the whole bowl (playCheer). murmur.mp3 (scripts/build_murmur_loop.mjs, from ambient.mp3: one steady level,
// no swell, no fade to silence, -19.5 LUFS) is a seamless loop padded like doping.mp3; it plays twice over,
// the second layer a touch slower (layerRate) and half a loop on, so the bowl sounds bigger and the 11.6 s loop
// never comes round the same. Before it decodes (or without it) ambient.mp3 loops as it is.
const MURMUR = Object.freeze({ level: 0.72, roarSwell: 2.1, roarHold: 3.2, roarRelease: 3.5, layerRate: 0.94 });
const MURMUR_LOOP_START = 0.1;
const MURMUR_LOOP_LENGTH = 11.6; // 511560 samples @ 44.1 kHz
// Goal duck: the chant drops under the cheer SFX, then comes back
const DUCK_LEVEL = 0.45;
const DUCK_ATTACK_SEC = 0.15;
const DUCK_HOLD_SEC = 4.5;
const DUCK_RELEASE_SEC = 2.0;
// Victory chant ("Che sera sera, Wisełka 3 punkty ma"): once per match, late in the second half with
// our side ahead, the stands sing it over the doping (which drops to `bed` under it). An equaliser or
// a rival goal cuts it. che_sera.mp3 is optional: without it nothing happens.
const VICTORY_CHANT = Object.freeze({
  name: 'che_sera',
  volume: 0.46, // che_sera.mp3 is matched to doping's -18.4 LUFS, so 0.46 sits cleanly proud over CROWD_VOLUME (0.32)
  bed: 0.3, // doping level (fraction of the crowd volume) while it plays
  fadeIn: 1.2,
  fadeOut: 1.5,
  restoreSec: 2.5, // doping back up afterwards
  remainingFrac: 0.2, // starts in the last 20% of the second half (~the last 9 match minutes)
});
// 'shot' event kinds struck with the boot in open play or from a set piece (playShotImpact)
// every kick1 / kick2 sample (passes, shots, tackles, clearances) and the shot's boot thud on top: ~-5 dB,
// the ball was louder than the crowd
const KICK_VOL = 0.56;
// ROZWAŁKA's storm (setStorm, playThunderStrike): loaded on first use, not with the match's own sounds.
// storm1.mp3 / storm2.mp3: 15 s each of distant thunder rolling in (quiet, the roll, dying away), both -20 LUFS
const STORM_CLIPS = ['storm1', 'storm2'];
const STORM_XF = 1.6; // s: the next roll comes in under the last one's tail
const STORM_VOLUME = 0.36; // (nearly all of it low): a deep bed under the crowd's doping and the rain
const SCORCH_VOLUME = 0.8; // scorch.mp3 (-14 LUFS): SMOCZYCA's fire hits the turf, the burn dying away
const THUNDER_VOLUME = 0.85; // thunder.mp3: the crack and the boom of the strike itself (-14 LUFS, peak -0.6 dB)
const SHOT_IMPACT_KINDS = new Set(['shot', 'finesse', 'volley', 'scissor', 'bicycle', 'penalty', 'free_kick']);

// Master volume (the sound panel's slider, ui/volumePanel.js): 0..1, kept in this browser. The slider is
// linear, the gain follows it squared so the lower half of the slider is not all "loud".
const VOLUME_KEY = 'hwg-volume';
const volumeGain = (v) => v * v;
function readStoredVolume() {
  try {
    const raw = window.localStorage?.getItem(VOLUME_KEY);
    if (raw == null) return 1;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  } catch {
    return 1;
  }
}

// GŁOŚNOŚĆ, the mix (ui/volumePanel.js): three sliders under the master one, 0..1 each, kept in this browser.
//   crowd: the stands (the doping loop, chants, olé, applause, ooh, whistles, the murmur);
//   sfx:   the pitch (boots, the referee's whistle, woodwork, net, bricks, saves, the scuffle drum, VAR, the
//          super shot's own bus);
//   voice: the players' shouts (GŁOS Z BOISKA) and the stadium announcer (announcer.js).
// Music (menu, the anthem in the intro) and the weather stay on the master slider alone.
export const MIX_KINDS = Object.freeze(['crowd', 'sfx', 'voice']);
const MIX_KEY = 'hwg-mix';
function readStoredMix() {
  const mix = { crowd: 1, sfx: 1, voice: 1 };
  try {
    const raw = JSON.parse(window.localStorage?.getItem(MIX_KEY) || 'null');
    for (const k of MIX_KINDS) {
      const v = Number(raw?.[k]);
      if (raw && k in raw && Number.isFinite(v)) mix[k] = Math.min(1, Math.max(0, v));
    }
  } catch {
    /* defaults */
  }
  return mix;
}
/** The mix channel of a sample by its name (play()). */
const kindOfSound = (name) => (name === 'kick1' || name === 'kick2' || name === 'whistle' ? 'sfx' : name.startsWith('call_') ? 'voice' : 'crowd');

// gestures that may (re)start Web Audio (see MatchAudio._bindUnlockListeners)
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'touchend', 'click', 'keydown'];

export class MatchAudio {
  constructor(basePath = `${import.meta.env.BASE_URL}assets/audio`) {
    this.basePath = basePath.replace(/\/+$/, '');
    this.ctx = null;
    this.masterGain = null;
    this.outputGain = null; // master volume, the last node before the speakers (everything goes through it)
    this.volume = typeof window === 'undefined' ? 1 : readStoredVolume();
    this.mix = typeof window === 'undefined' ? { crowd: 1, sfx: 1, voice: 1 } : readStoredMix();
    this.buses = null; // { crowd, sfx, voice }: GainNodes into masterGain (the mix sliders)
    this.duck = { crowd: 1, sfx: 1, voice: 1 }; // a mode's own level on top of a slider (ROZWAŁKA: the stands under its music)
    this.sfxDirect = null; // the sfx level for a bus that skips masterGain (the super shot's)
    this.buffers = new Map();
    this.htmlPool = new Map();

    this.ambientSource = null;
    this.ambientLayer = null; // POWROTY 1979: the murmur's second, slower layer
    this.ambientGain = null;
    this.ambientHtml = null;
    this.ambientWanted = false;
    this.ambientVolume = CROWD_VOLUME;
    this.duckTimer = null;
    this.silenceTimers = [];
    this.murmur = null; // quiet crowd murmur under the silence after a rival goal (Twierdza)
    this.emptyStadium = false; // TRENING: nobody in the stands, no referee (setEmptyStadium)
    this.crowdMode = 'doping'; // 'murmur': the stands only murmur, no chants (setCrowdMode)
    this.era = null; // MECZE Z KRONIKI: 1979 | 1932 | null (setEra: the period filter, the wooden post, the applause)
    this._eraChain = null; // { crowd: { hp, lp, shaper }, sfx: {...} } between the buses and masterGain
    this._hum = null; // the mains hum while an era is on: { oscs, gain }
    this.chant = null; // victory chant playing: { src, gain }
    this._chantDone = false; // sung (or cut) this match
    this._chantClock = null; // last match clock seen (a drop = new match / restart)
    this.loaded = false;

    this.muted = false;
    this.unlocked = false;
    this.loadingPromise = null;
    this.disposed = false;

    this._onGesture = this._handleFirstGesture.bind(this);
    this._bindUnlockListeners();
  }

  // Browsers only let a page start audio from an "activating" gesture: keydown, mousedown, a mouse
  // pointerdown, or on touch screens pointerup / touchend / click (a touchstart or a touch pointerdown is
  // NOT one). So listen to all of them, and stay bound until the context really runs: the first touch
  // used to unbind everything with the context still suspended, and the menu music stayed silent on
  // phones until a match started.
  _bindUnlockListeners() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    for (const type of UNLOCK_EVENTS) window.addEventListener(type, this._onGesture, { passive: true, capture: true });
  }

  _unbindUnlockListeners() {
    if (typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
    for (const type of UNLOCK_EVENTS) window.removeEventListener(type, this._onGesture, { capture: true });
  }

  _handleFirstGesture() {
    this.unlock();
  }

  _ensureContext() {
    if (this.ctx || typeof window === 'undefined') return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      this.outputGain = this.ctx.createGain();
      this.outputGain.gain.value = volumeGain(this.volume);
      this.outputGain.connect(this.ctx.destination);
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.outputGain);
      this.buses = {};
      this._eraChain = {};
      for (const k of MIX_KINDS) {
        const g = this.ctx.createGain();
        g.gain.value = volumeGain(this.mix[k]) * (this.duck[k] ?? 1);
        if (ERA_CHAIN_KINDS.includes(k)) {
          // bus -> high-pass -> low-pass -> saturation -> master (wide open and linear until an era is set)
          const hp = this.ctx.createBiquadFilter();
          hp.type = 'highpass';
          const lp = this.ctx.createBiquadFilter();
          lp.type = 'lowpass';
          const shaper = this.ctx.createWaveShaper();
          g.connect(hp);
          hp.connect(lp);
          lp.connect(shaper);
          shaper.connect(this.masterGain);
          this._eraChain[k] = { hp, lp, shaper };
        } else {
          g.connect(this.masterGain);
        }
        this.buses[k] = g;
      }
      this._applyEra(0);
      this.sfxDirect = this.ctx.createGain();
      this.sfxDirect.gain.value = volumeGain(this.mix.sfx);
      this.sfxDirect.connect(this.outputGain);
      // iOS suspends / interrupts the context (call, app switch): the next gesture resumes it
      const ctx = this.ctx;
      ctx.addEventListener?.('statechange', () => {
        if (!this.disposed && ctx.state !== 'running' && ctx.state !== 'closed') this._bindUnlockListeners();
      });
    } catch {
      this.ctx = null;
      this.masterGain = null;
      this.outputGain = null;
      this.buses = null;
      this.sfxDirect = null;
    }
    return this.ctx;
  }

  /**
   * MECZE Z KRONIKI: the sound of the day (1979 | 1932) or today's (null). Retunes the filters on the crowd and
   * sfx buses (a short glide), starts / stops the hum; 1932 also has the wooden post, the heavy leather ball and
   * the applause (playWoodKnock, playKick, playCheer). Safe before the context exists (applied when it is made).
   */
  setEra(era) {
    const next = normEra(era);
    if (next === this.era) return;
    this.era = next;
    if (this.ctx) this._applyEra(0.08);
    if (this.ambientGain && this.ctx) this._rampAmbient(this._crowdFull(), 0.6); // (1932: a smaller crowd)
  }

  _applyEra(glide = 0.08) {
    const ctx = this.ctx;
    const chain = this._eraChain;
    if (!ctx || !chain) return;
    const prof = retroAudio(this.era);
    const nyq = ctx.sampleRate / 2 - 100;
    const lo = prof ? prof.lowCut : ERA_OPEN.lowCut;
    const hi = Math.min(nyq, prof ? prof.highCut : ERA_OPEN.highCut);
    const q = prof ? prof.q : ERA_OPEN.q;
    const now = ctx.currentTime;
    for (const k of ERA_CHAIN_KINDS) {
      const c = chain[k];
      if (!c) continue;
      try {
        if (glide > 0 && ctx.state === 'running') {
          c.hp.frequency.setTargetAtTime(lo, now, glide);
          c.lp.frequency.setTargetAtTime(hi, now, glide);
        } else {
          c.hp.frequency.value = lo;
          c.lp.frequency.value = hi;
        }
        c.hp.Q.value = q;
        c.lp.Q.value = q;
        c.shaper.curve = prof?.compress ? (this._eraCurve ||= eraSaturationCurve()) : null;
        // 1932: one channel (the optical track); else as the source has it
        const mono = Boolean(prof?.mono);
        c.hp.channelCountMode = mono ? 'explicit' : 'max';
        c.hp.channelCount = mono ? 1 : 2;
      } catch {
        // an old browser: the sound as it is
      }
    }
    this._setHum(prof?.hum || 0);
  }

  /** The mains hum (50 Hz and two harmonics) at level (0 = off), into the master so the mute / volume hold it. */
  _setHum(level) {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) return;
    if (level > 0 && !this._hum) {
      try {
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(this.masterGain);
        const oscs = [
          [50, 1],
          [100, 0.45],
          [150, 0.2],
        ].map(([f, a]) => {
          const o = ctx.createOscillator();
          o.frequency.value = f;
          const g = ctx.createGain();
          g.gain.value = a;
          o.connect(g);
          g.connect(gain);
          o.start();
          return o;
        });
        this._hum = { oscs, gain };
      } catch {
        this._hum = null;
        return;
      }
    }
    if (!this._hum) return;
    try {
      this._hum.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.25);
    } catch {
      this._hum.gain.gain.value = level;
    }
    if (level <= 0) {
      const h = this._hum;
      this._hum = null;
      setTimeout(() => {
        try {
          for (const o of h.oscs) o.stop();
          h.gain.disconnect();
        } catch {
          // gone
        }
      }, 1500);
    }
  }

  /** Where a sound bus outside masterGain connects (the super shot's own bus): the master volume. */
  get outputNode() {
    return this.outputGain || this.ctx?.destination || null;
  }

  /** The node a sound of a mix channel connects to ('crowd' | 'sfx' | 'voice'); masterGain without the buses. */
  bus(kind) {
    return this.buses?.[kind] || this.masterGain;
  }

  /** The sfx level for a bus outside masterGain (superShotAudio.js): into the master volume after it. */
  get sfxOutputNode() {
    return this.sfxDirect || this.outputNode;
  }

  /** A mix channel's bus (and the sfx side bus) to its slider's level times its duck, over tau seconds. */
  _applyBusLevel(kind, tau = 0.03) {
    const level = volumeGain(this.mix[kind]) * (this.duck[kind] ?? 1);
    const nodes = [this.buses?.[kind], kind === 'sfx' ? this.sfxDirect : null].filter(Boolean);
    for (const node of nodes) {
      const g = node.gain;
      try {
        if (this.ctx.state !== 'running') {
          g.cancelScheduledValues(0);
          g.value = level;
        } else {
          g.setTargetAtTime(level, this.ctx.currentTime, tau);
        }
      } catch {
        g.value = level;
      }
    }
  }

  /**
   * A mode's own level for a mix channel, on top of the player's slider (1 = the slider alone). ROZWAŁKA holds
   * the stands down under its match music. Not saved; glides there in about a second.
   */
  setDuck(kind, k = 1) {
    if (!MIX_KINDS.includes(kind)) return;
    const v = Math.min(1, Math.max(0, Number(k)));
    if (this.duck[kind] === v) return;
    this.duck[kind] = v;
    this._applyBusLevel(kind, 0.35);
  }

  /** One mix slider 0..1 (saved in this browser). Returns the value set. */
  setMix(kind, v) {
    if (!MIX_KINDS.includes(kind)) return null;
    const vol = Math.min(1, Math.max(0, Number(v) || 0));
    this.mix = { ...this.mix, [kind]: vol };
    try {
      window.localStorage?.setItem(MIX_KEY, JSON.stringify(this.mix));
    } catch {
      /* private mode: this session only */
    }
    this._applyBusLevel(kind);
    if (kind === 'crowd' && this.ambientHtml) this.ambientHtml.muted = this.muted || this.volume === 0 || vol === 0;
    return vol;
  }

  /** Master volume 0..1 (saved in this browser). Returns the value set. */
  setVolume(v) {
    const vol = Math.min(1, Math.max(0, Number(v) || 0));
    this.volume = vol;
    try {
      window.localStorage?.setItem(VOLUME_KEY, String(Math.round(vol * 100) / 100));
    } catch {
      /* private mode: this session only */
    }
    if (this.outputGain && this.ctx) {
      const g = this.outputGain.gain;
      try {
        // a suspended context's clock stands still: a ramp would never get there
        if (this.ctx.state !== 'running') {
          g.cancelScheduledValues(0);
          g.value = volumeGain(vol);
        } else {
          g.setTargetAtTime(volumeGain(vol), this.ctx.currentTime, 0.03);
        }
      } catch {
        g.value = volumeGain(vol);
      }
    }
    if (this.ambientHtml) this.ambientHtml.muted = this.muted || vol === 0;
    return vol;
  }

  unlock() {
    if (this.disposed) return;
    const ctx = this._ensureContext();
    if (ctx && ctx.state !== 'running') {
      // without a real gesture this stays suspended: the listeners stay on for the next one
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') this._unbindUnlockListeners();
        })
        .catch(() => {});
    } else {
      this._unbindUnlockListeners();
    }
    this.unlocked = true;
    if (this.stormWanted && !this.stormBus) this._startStorm();

    // Start ambient seamlessly if match already requested it before user gesture
    if (this.ambientWanted && !this.ambientSource && !this.ambientHtml) {
      this._startAmbientInternal();
    }
  }

  init() {
    return this.load();
  }

  async load() {
    if (this.disposed) return;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = Promise.all(
      SOUND_NAMES.map(async (name) => {
        const url = `${this.basePath}/${name}.mp3`;
        // Try Web Audio buffer decode first
        const ctx = this._ensureContext();
        if (ctx && typeof fetch === 'function') {
          try {
            const res = await fetch(url);
            if (res.ok) {
              const arr = await res.arrayBuffer();
              const buf = await ctx.decodeAudioData(arr.slice(0));
              if (!this.disposed) {
                this.buffers.set(name, buf);
              }
              return;
            }
          } catch {
            // Fall through to HTMLAudioElement fallback
          }
        }

        // Graceful HTMLAudio fallback
        if (typeof Audio !== 'undefined' && !this.disposed) {
          try {
            const el = new Audio(url);
            el.preload = 'auto';
            this.htmlPool.set(name, el);
          } catch {
            // Audio unavailable in headless environment
          }
        }
      })
    ).then(() => {
      this.loaded = true;
      if (this.ambientWanted && !this.disposed && !this.ambientSource && !this.ambientHtml) {
        this._startAmbientInternal();
      }
    });

    return this.loadingPromise;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      try {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.03);
      } catch {
        this.masterGain.gain.value = this.muted ? 0 : 1;
      }
    }
    if (this.ambientHtml) {
      this.ambientHtml.muted = this.muted;
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  isMuted() {
    return this.muted;
  }

  /**
   * TRENING: an empty stadium. No doping, no cheer / OOOH / applause / finger whistles from the stands
   * and no referee's whistle; the ball, the boots, the woodwork, the net and the keeper stay.
   */
  setEmptyStadium(on) {
    this.emptyStadium = Boolean(on);
    if (this.emptyStadium) {
      this.stopAmbient();
    }
  }

  /**
   * The stands' sound: 'doping' (the chant loop, olé, "Che sera sera") or 'murmur' (POWROTY 1979: only the
   * murmur of the crowd, no chants of any kind, and a roar on the goal). A crowd loop already playing is swapped.
   */
  setCrowdMode(mode = 'doping') {
    const next = mode === 'murmur' ? 'murmur' : 'doping';
    if (next === this.crowdMode) return;
    this.crowdMode = next;
    if (next === 'murmur') this.stopVictoryChant(0.3, false);
    if (!this.ambientWanted) return;
    const vol = this.ambientVolume;
    this.stopAmbient();
    this.startAmbient(vol);
  }

  startAmbient(volume = CROWD_VOLUME) {
    if (this.disposed || this.emptyStadium) return;
    this.ambientVolume = volume;
    this.ambientWanted = true;
    if (!this.loadingPromise) {
      this.load().catch(() => {});
    }
    this._startAmbientInternal();
  }

  _startAmbientInternal() {
    if (this.disposed || !this.ambientWanted) return;

    // Web Audio looping ambient with smooth fade-in
    // Wait for the chant to finish decoding; use the old ambient only if it failed
    const murmur = this.crowdMode === 'murmur';
    const doping = murmur ? null : this.buffers.get('doping');
    const murmurLoop = murmur ? this.buffers.get('murmur') : null;
    const buf = doping || murmurLoop || (this.loaded ? this.buffers.get('ambient') : null);
    if (this.ctx && this.masterGain && buf) {
      if (this.ambientSource) return;
      try {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        const loopAt = (rate = 1) => {
          const s = this.ctx.createBufferSource();
          s.buffer = buf;
          s.loop = true;
          s.playbackRate.value = rate;
          if (buf === doping) {
            s.loopStart = DOPING_LOOP_START;
            s.loopEnd = DOPING_LOOP_START + DOPING_LOOP_LENGTH;
          } else if (buf === murmurLoop) {
            s.loopStart = MURMUR_LOOP_START;
            s.loopEnd = MURMUR_LOOP_START + MURMUR_LOOP_LENGTH;
          }
          return s;
        };
        const src = loopAt();

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
        gain.gain.linearRampToValueAtTime(this._crowdFull(), this.ctx.currentTime + 0.8);

        // the stands living with the play (crowdPlay.js): a level of its own, so it never fights the ramps on gain
        const play = this.ctx.createGain();
        play.gain.value = this._crowdPlay ?? 1;
        gain.connect(play);
        play.connect(this.bus('crowd'));
        this.crowdPlayGain = play;
        if (buf === murmurLoop) {
          // two layers of the murmur, each at -3 dB (uncorrelated: the sum keeps the level)
          const layer = loopAt(MURMUR.layerRate);
          const mix = this.ctx.createGain();
          mix.gain.value = Math.SQRT1_2;
          src.connect(mix);
          layer.connect(mix);
          mix.connect(gain);
          src.start(0, MURMUR_LOOP_START);
          layer.start(0, MURMUR_LOOP_START + MURMUR_LOOP_LENGTH / 2);
          this.ambientLayer = layer;
        } else {
          src.connect(gain);
          src.start(0, buf === doping ? DOPING_LOOP_START : 0);
        }

        this.ambientSource = src;
        this.ambientGain = gain;
      } catch {
        // Ignore autoplay restrictions until next gesture
      }
      return;
    }

    // HTMLAudio fallback
    const template = (murmur ? this.htmlPool.get('murmur') : this.htmlPool.get('doping')) || this.htmlPool.get('ambient');
    if (template && !this.ambientHtml) {
      try {
        const el = template.cloneNode(true);
        el.loop = true;
        el.volume = this._crowdFull();
        el.muted = this.muted || this.mix.crowd === 0;
        const p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            this.ambientHtml = null;
          });
        }
        this.ambientHtml = el;
      } catch {
        this.ambientHtml = null;
      }
    }
  }

  stopAmbient() {
    this.ambientWanted = false;
    clearTimeout(this.duckTimer);
    this._clearSilence();
    this.stopVictoryChant(0.3, false);
    if (this.ambientLayer) {
      try {
        this.ambientLayer.stop();
        this.ambientLayer.disconnect();
      } catch {}
      this.ambientLayer = null;
    }
    if (this.ambientSource) {
      try {
        this.ambientSource.stop();
        this.ambientSource.disconnect();
      } catch {
        // already stopped
      }
      this.ambientSource = null;
    }
    if (this.ambientGain) {
      try {
        this.ambientGain.disconnect();
      } catch {}
      this.ambientGain = null;
      try {
        this.crowdPlayGain?.disconnect();
      } catch {}
      this.crowdPlayGain = null;
    }
    if (this.ambientHtml) {
      try {
        this.ambientHtml.pause();
        this.ambientHtml.currentTime = 0;
      } catch {}
      this.ambientHtml = null;
    }
  }

  /**
   * ROZWAŁKA: the storm far off all match long: the two rolls of distant thunder (storm1 / storm2.mp3) in turn,
   * each one coming in under the last one's tail, now and then after a few seconds of quiet sky, each a touch
   * lower or higher, so it never sounds like the same tape. Faded in and out; the rain is the weather's own
   * (weatherAudio.js). The thunder sample of a strike comes in with it (playThunderStrike). Web Audio only.
   */
  setStorm(on, volume = STORM_VOLUME) {
    this.stormWanted = Boolean(on);
    this.stormVolume = volume;
    if (!this.stormWanted) {
      this._stopStorm(1.2);
      return;
    }
    this._loadLazy('thunder');
    this._loadLazy('scorch');
    Promise.all(STORM_CLIPS.map((n) => this._loadLazy(n))).then(() => this._startStorm());
  }

  /** A sound outside the match's set (SOUND_NAMES): fetched and decoded once, on first use. */
  _loadLazy(name) {
    this._lazy ||= new Map();
    if (this._lazy.has(name)) return this._lazy.get(name);
    const ctx = this._ensureContext();
    const pr =
      !ctx || typeof fetch !== 'function'
        ? Promise.resolve(null)
        : fetch(`${this.basePath}/${name}.mp3`)
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .then((a) => (a ? ctx.decodeAudioData(a) : null))
            .then((buf) => {
              if (buf && !this.disposed) this.buffers.set(name, buf);
              return buf;
            })
            .catch(() => null);
    this._lazy.set(name, pr);
    return pr;
  }

  _startStorm() {
    if (this.disposed || !this.stormWanted || this.stormBus) return;
    const ctx = this.ctx;
    if (!ctx || !this.buses || !STORM_CLIPS.some((n) => this.buffers.get(n))) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const bus = ctx.createGain();
      const t0 = ctx.currentTime;
      bus.gain.setValueAtTime(0.0001, t0);
      bus.gain.exponentialRampToValueAtTime(Math.max(0.001, this.stormVolume), t0 + 2.5);
      bus.connect(this.bus('sfx'));
      this.stormBus = bus;
      this._stormClips = new Set();
      this._stormI = Math.floor(Math.random() * STORM_CLIPS.length);
      this._stormClip(t0 + 0.05, true);
    } catch {
      // autoplay: the next gesture (unlock) starts it
    }
  }

  /** One roll of the storm at ctx time `at`; schedules the next one. */
  _stormClip(at, first = false) {
    const ctx = this.ctx;
    const bus = this.stormBus;
    if (!ctx || !bus || this.disposed) return;
    const bufs = STORM_CLIPS.map((n) => this.buffers.get(n)).filter(Boolean);
    if (!bufs.length) return;
    this._stormI = (this._stormI + 1) % bufs.length;
    const buf = bufs[this._stormI];
    const rate = 0.93 + Math.random() * 0.1;
    const off = first ? Math.random() * 5 : 0; // (the first one joins a sky already rumbling)
    const len = (buf.duration - off) / rate;
    const t = Math.max(at, ctx.currentTime + 0.02);
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + STORM_XF);
      g.gain.setValueAtTime(1, t + Math.max(STORM_XF, len - STORM_XF));
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(g);
      g.connect(bus);
      src.start(t, off);
      src.stop(t + len + 0.05);
      this._stormClips.add(src);
      src.onended = () => {
        this._stormClips?.delete(src);
        try {
          g.disconnect();
        } catch {}
      };
    } catch {
      return;
    }
    // the next roll under this one's tail; now and then a few seconds of quiet sky first
    const gap = Math.random() < 0.35 ? 1 + Math.random() * 4 : 0;
    const next = t + len - STORM_XF + gap;
    clearTimeout(this._stormTimer);
    this._stormTimer = setTimeout(() => this._stormClip(next), Math.max(0, (next - 1.5 - ctx.currentTime) * 1000));
  }

  _stopStorm(fade = 0.6) {
    clearTimeout(this._stormTimer);
    const bus = this.stormBus;
    const clips = this._stormClips;
    this.stormBus = null;
    this._stormClips = null;
    if (!bus || !this.ctx) return;
    try {
      const n = this.ctx.currentTime;
      bus.gain.cancelScheduledValues(n);
      bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), n);
      bus.gain.exponentialRampToValueAtTime(0.0001, n + fade);
      for (const src of clips || []) {
        try {
          src.stop(n + fade + 0.05);
        } catch {}
      }
      setTimeout(() => {
        try {
          bus.disconnect();
        } catch {}
      }, (fade + 0.2) * 1000);
    } catch {
      // already stopped
    }
  }

  /**
   * ROZWAŁKA's SMOCZYCA breathes fire: the flames' whoomp, their roar, then the turf hissing and crackling as it
   * burns out (scorch.mp3, loaded with the storm). k scales it. false when the sample is not in yet.
   */
  playScorch(k = 1) {
    const buf = this.buffers.get('scorch');
    const ctx = this.ctx;
    if (!buf || !ctx || !this.buses) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.95 + Math.random() * 0.08;
      const g = ctx.createGain();
      g.gain.value = SCORCH_VOLUME * Math.max(0, Math.min(1.2, k));
      src.connect(g);
      g.connect(this.bus('sfx'));
      src.start(ctx.currentTime + 0.004);
      return true;
    } catch {
      return false;
    }
  }

  /** ROZWAŁKA's PIORUN hits: the thunder sample (thunder.mp3: the crack, the boom, the roll), else the synth's. */
  playThunderStrike() {
    const buf = this.buffers.get('thunder');
    const ctx = this.ctx;
    if (!buf || !ctx || !this.buses) {
      this.playThunder(true);
      return;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.94 + Math.random() * 0.12; // (no two strikes quite alike)
      const g = ctx.createGain();
      g.gain.value = THUNDER_VOLUME;
      src.connect(g);
      g.connect(this.bus('sfx'));
      src.start(ctx.currentTime + 0.004);
      // the synth's thump in the chest under it
      this._tone(ctx, ctx.currentTime + 0.006, 0.45, 0.32 * KICK_VOL, 88, 34);
    } catch {
      this.playThunder(true);
    }
  }

  /** Doping level the crowd returns to: lower while the victory chant is sung over it. */
  _crowdFull() {
    if (this.crowdMode === 'murmur') return this.ambientVolume * MURMUR.level * (retroAudio(this.era)?.crowd ?? 1);
    return this.ambientVolume * (this.chant ? VICTORY_CHANT.bed : 1);
  }

  _rampAmbient(target, sec) {
    if (this.ambientGain && this.ctx) {
      try {
        const g = this.ambientGain.gain;
        const t = this.ctx.currentTime;
        const now = g.value;
        g.cancelScheduledValues(t);
        g.setValueAtTime(now, t);
        g.linearRampToValueAtTime(target, t + sec);
      } catch {
        // cosmetic
      }
    } else if (this.ambientHtml) {
      this.ambientHtml.volume = target;
    }
  }

  /**
   * Per frame during an offline match: starts the victory chant once, late in the second half with
   * `myTeam` ahead; cuts it if the lead is gone.
   */
  updateMatch(state, myTeam = 'red') {
    if (!state || this.disposed) return;
    const clock = Number(state.clockSec) || 0;
    if (this._chantClock != null && clock + 1 < this._chantClock) this._chantDone = false; // new match / restart
    this._chantClock = clock;
    const opp = myTeam === 'red' ? 'blue' : 'red';
    const lead = (state.score?.[myTeam] ?? 0) - (state.score?.[opp] ?? 0);
    if (this.chant && lead <= 0) {
      this.stopVictoryChant();
      return;
    }
    if (this._chantDone || this.chant || lead <= 0 || this.crowdMode === 'murmur') return;
    if (state.half !== 2 || state.extraTime || state.paused || state.phase !== 'playing') return;
    const H = Number(state.halfDurationSec) || 0;
    if (H <= 0 || H * 2 - clock > H * VICTORY_CHANT.remainingFrac) return;
    this._chantDone = this.playVictoryChant();
  }

  /** Starts che_sera.mp3 over the lowered doping. Web Audio only; false when it cannot play. */
  playVictoryChant() {
    if (this.emptyStadium) return false;
    const C = VICTORY_CHANT;
    const buf = this.buffers.get(C.name);
    const ctx = this.ctx;
    if (this.disposed || this.chant || !buf || !ctx || !this.masterGain) return false;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      const out = Math.max(0.1, Math.min(C.fadeOut, buf.duration / 4));
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(C.volume, t + C.fadeIn);
      gain.gain.setValueAtTime(C.volume, t + Math.max(C.fadeIn, buf.duration - out));
      gain.gain.linearRampToValueAtTime(0.0001, t + buf.duration);
      src.connect(gain);
      gain.connect(this.bus('crowd'));
      src.start(t);
      const chant = { src, gain };
      src.onended = () => {
        try {
          gain.disconnect();
        } catch {}
        if (this.chant === chant) {
          this.chant = null;
          if (this.ambientWanted) this._rampAmbient(this.ambientVolume, C.restoreSec);
        }
      };
      this.chant = chant;
      this._rampAmbient(this.ambientVolume * C.bed, C.fadeIn);
      return true;
    } catch {
      return false;
    }
  }

  /** Fades the victory chant out (equaliser, rival goal, leaving the match). */
  stopVictoryChant(fadeSec = VICTORY_CHANT.fadeOut, restore = true) {
    const chant = this.chant;
    if (!chant) return;
    this.chant = null;
    this._chantDone = true;
    try {
      const t = this.ctx.currentTime;
      const g = chant.gain.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0.0001, t + fadeSec);
      chant.src.stop(t + fadeSec + 0.05);
    } catch {
      // already stopped
    }
    if (restore && this.ambientWanted) this._rampAmbient(this.ambientVolume, VICTORY_CHANT.restoreSec);
  }

  _duckAmbient() {
    const full = this._crowdFull();
    const low = full * DUCK_LEVEL;
    if (this.ambientGain && this.ctx) {
      try {
        const g = this.ambientGain.gain;
        const t = this.ctx.currentTime;
        const now = g.value;
        g.cancelScheduledValues(t);
        g.setValueAtTime(now, t);
        g.linearRampToValueAtTime(low, t + DUCK_ATTACK_SEC);
        g.setValueAtTime(low, t + DUCK_ATTACK_SEC + DUCK_HOLD_SEC);
        g.linearRampToValueAtTime(full, t + DUCK_ATTACK_SEC + DUCK_HOLD_SEC + DUCK_RELEASE_SEC);
      } catch {
        // Ducking is cosmetic
      }
      return;
    }
    if (this.ambientHtml) {
      clearTimeout(this.duckTimer);
      this.ambientHtml.volume = low;
      this.duckTimer = setTimeout(() => {
        if (this.ambientHtml) this.ambientHtml.volume = full;
      }, (DUCK_HOLD_SEC + DUCK_RELEASE_SEC) * 1000);
    }
  }

  _clearSilence() {
    for (const id of this.silenceTimers) clearTimeout(id);
    this.silenceTimers.length = 0;
    if (this.murmur) {
      try {
        this.murmur.src.stop();
        this.murmur.src.disconnect();
        this.murmur.gain.disconnect();
      } catch {
        // already stopped
      }
      this.murmur = null;
    }
  }

  /**
   * Twierdza Reymonta, the visitors score: the doping fades to almost nothing (~0.5 s), a few seconds
   * of murmur with a groan, then the chant comes back over ~2.5 s. No cheer, no fanfare.
   */
  playRivalGoalSilence() {
    if (this.disposed || this.emptyStadium) return;
    const { fadeSec, holdSec, returnSec, floor } = RIVAL_GOAL_SILENCE;
    this.stopVictoryChant(0.4, false); // the stands go quiet: no "3 punkty" any more
    const full = this.ambientVolume;
    const low = full * floor;
    this._clearSilence();
    clearTimeout(this.duckTimer);
    // neutral: the referee's whistle and a low groan from the stands
    this.play('whistle', { volume: 0.22, rate: 0.97 });
    this.silenceTimers.push(
      setTimeout(() => {
        if (!this.disposed) this.play('ooh', { volume: 0.42, rate: 0.8 });
      }, 260)
    );
    if (this.ambientGain && this.ctx) {
      try {
        const g = this.ambientGain.gain;
        const t = this.ctx.currentTime;
        const now = g.value;
        g.cancelScheduledValues(t);
        g.setValueAtTime(now, t);
        g.linearRampToValueAtTime(low, t + fadeSec);
        g.setValueAtTime(low, t + fadeSec + holdSec);
        g.linearRampToValueAtTime(full, t + fadeSec + holdSec + returnSec);
      } catch {
        // cosmetic
      }
      this._startMurmur(fadeSec + holdSec + returnSec * 0.6);
      return;
    }
    if (this.ambientHtml) {
      // HTMLAudio fallback: stepped fade
      const el = this.ambientHtml;
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        this.silenceTimers.push(
          setTimeout(() => {
            if (this.ambientHtml === el) el.volume = full + (low - full) * (i / steps);
          }, (fadeSec * 1000 * i) / steps),
          setTimeout(() => {
            if (this.ambientHtml === el) el.volume = low + (full - low) * (i / steps);
          }, (fadeSec + holdSec) * 1000 + (returnSec * 1000 * i) / steps)
        );
      }
    }
  }

  /** Quiet stadium murmur (ambient.mp3) under the silence, faded in and out. Web Audio only. */
  _startMurmur(durSec) {
    const buf = this.buffers.get('ambient');
    const ctx = this.ctx;
    if (!buf || !ctx || !this.masterGain || this.muted) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      const vol = this.ambientVolume * 0.35;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.8);
      gain.gain.setValueAtTime(vol, t + Math.max(1, durSec - 1.5));
      gain.gain.linearRampToValueAtTime(0.0001, t + durSec);
      src.connect(gain);
      gain.connect(this.bus('crowd'));
      src.start(0, Math.random() * Math.max(0, buf.duration - durSec - 1));
      src.stop(t + durSec + 0.05);
      const m = { src, gain };
      src.onended = () => {
        try {
          gain.disconnect();
        } catch {}
        if (this.murmur === m) this.murmur = null;
      };
      this.murmur = m;
    } catch {
      // cosmetic
    }
  }

  /** Debug / tests: current doping gain (Web Audio) or HTMLAudio volume, null without a crowd loop. */
  getCrowdLevel() {
    if (this.ambientGain) return this.ambientGain.gain.value;
    if (this.ambientHtml) return this.ambientHtml.volume;
    return null;
  }

  play(name, { volume = 0.75, rate = 1.0, delay = 0 } = {}) {
    if (this.disposed || this.muted) return;
    if (name === 'kick1' || name === 'kick2') volume *= KICK_VOL;
    if (!this.loadingPromise) {
      this.load().catch(() => {});
    }

    const buf = this.buffers.get(name);
    if (this.ctx && this.masterGain && buf) {
      try {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = Math.max(0.5, Math.min(2.0, rate));

        const gain = this.ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1.5, volume));

        src.connect(gain);
        gain.connect(this.bus(kindOfSound(name)));
        src.start(delay > 0 ? this.ctx.currentTime + delay : 0);
      } catch {
        // Ignore audio errors
      }
      return;
    }

    // HTMLAudio fallback
    const template = this.htmlPool.get(name);
    if (template) {
      try {
        const el = template.cloneNode(true);
        el.volume = Math.max(0, Math.min(1, volume * volumeGain(this.mix[kindOfSound(name)] ?? 1)));
        el.playbackRate = Math.max(0.5, Math.min(2.0, rate));
        const go = () => {
          const p = el.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        };
        if (delay > 0) setTimeout(go, delay * 1000);
        else go();
      } catch {
        // Ignore playback errors
      }
    }
  }

  playKick(power = 0.5) {
    const p = Math.max(0, Math.min(1, power));
    const sound = p >= 0.55 ? 'kick2' : 'kick1';
    const rate = (0.94 + Math.random() * 0.14 + p * 0.06) * this._ballRate();
    const volume = 0.48 + p * 0.42;
    this.play(sound, { volume, rate });
    if (this.era === 1932) this._leatherThud(p);
  }

  /** 1932: the heavy laced leather ball - every boot on it lower (the samples slowed). */
  _ballRate() {
    return this.era === 1932 ? 0.8 : 1;
  }

  /** 1932: the dull weight of the leather under the kick sample. */
  _leatherThud(p = 0.5) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.003;
      this._tone(ctx, t0, 0.14, (0.16 + 0.2 * p) * KICK_VOL, 120, 58);
      this._noiseBurst(ctx, t0, 0.05, (0.06 + 0.08 * p) * KICK_VOL, 700, 380, 0.9, 0.003);
    } catch {
      // cosmetic
    }
  }

  /**
   * A pass is heard for what it is (the kick samples used to be picked with a random pitch, so a 6 m lay-off
   * and a 20 m ball sounded alike): a short ground pass is a light, sharp tap whose pitch drops as the pass
   * gets longer, a long / driven one the fuller kick2 thud, a through ball a firmer strike, a lob a deeper
   * scooped one. `power` is the engine's pass event power (distance-based).
   */
  playPass(kind = 'pass', power = 0.32) {
    const p = Math.max(0, Math.min(1, power));
    const jitter = (Math.random() - 0.5) * 0.05 + (this._ballRate() - 1);
    if (kind === 'lob') {
      this.play('kick2', { volume: 0.5 + p * 0.36, rate: 0.9 + jitter });
    } else if (kind === 'through') {
      this.play(p >= 0.55 ? 'kick2' : 'kick1', { volume: 0.54 + p * 0.4, rate: 1.03 + jitter });
    } else if (p >= 0.55) {
      this.play('kick2', { volume: 0.48 + p * 0.42, rate: 1.0 + jitter });
    } else {
      this.play('kick1', { volume: 0.44 + p * 0.5, rate: 1.2 - (p - 0.25) * 0.55 + jitter });
    }
  }

  playShot(power = 0.8) {
    this.playKick(Math.max(0.6, power));
  }

  playWhistle(kind = 'kickoff') {
    if (this.emptyStadium) return; // no referee
    if (kind === 'fulltime') {
      this.play('whistle', { volume: 0.32, rate: 1.02 });
      setTimeout(() => {
        if (!this.disposed) this.play('whistle', { volume: 0.34, rate: 0.96 });
      }, 340);
      return;
    }
    if (kind === 'halftime') {
      this.play('whistle', { volume: 0.32, rate: 0.98 });
      return;
    }
    if (kind === 'short') {
      this.play('whistle', { volume: 0.24, rate: 1.08 });
      return;
    }
    this.play('whistle', { volume: 0.3, rate: 1.0 });
  }

  playCheer() {
    if (this.emptyStadium) return;
    if (this.crowdMode === 'murmur') {
      this._playRoar(this.era === 1932 ? 0.62 : 1);
      // 1932: a smaller crowd, close by - the shout, then clear applause that goes on a while
      if (this.era === 1932) this.playApplause({ volume: 0.8 * filmApplause('goal'), from: 1.0, len: 3.6, delay: 0.5 });
      return;
    }
    this._clearSilence();
    this._duckAmbient();
    this.play('cheer', { volume: 1.3, rate: 1.0 });
  }

  /**
   * POWROTY 1979, the goal: the whole bowl goes up at once - "JEEEEE!" - two takes of the cheer a hair apart
   * (one a little lower, so it sounds like more people, not louder ones), and the murmur under it swells with the
   * roar and dies back down slowly. No chant follows it.
   */
  _playRoar(k = 1) {
    this._clearSilence();
    clearTimeout(this.duckTimer);
    this.play('cheer', { volume: 1.35 * k, rate: 1.0 });
    this.play('cheer', { volume: 0.95 * k, rate: 0.9, delay: 0.07 });
    const full = this._crowdFull();
    const top = full * (1 + (MURMUR.roarSwell - 1) * k);
    if (this.ambientGain && this.ctx) {
      try {
        const g = this.ambientGain.gain;
        const t = this.ctx.currentTime;
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.linearRampToValueAtTime(top, t + 0.25);
        g.setValueAtTime(top, t + 0.25 + MURMUR.roarHold);
        g.linearRampToValueAtTime(full, t + 0.25 + MURMUR.roarHold + MURMUR.roarRelease);
      } catch {
        // cosmetic
      }
    } else if (this.ambientHtml) {
      this.ambientHtml.volume = Math.min(1, top);
      this.duckTimer = setTimeout(() => {
        if (this.ambientHtml) this.ambientHtml.volume = full;
      }, (MURMUR.roarHold + MURMUR.roarRelease) * 1000);
    }
  }

  /**
   * Approving applause, not a goal roar (KRAKOSKA PIŁKA, 7 passes in a row): only the fading tail of
   * the cheer sample (from 1.4 s, after its peak), faded in, about 2 s long and well under the chant,
   * which is not ducked.
   */
  playApplause({ volume = 0.5, from = 1.4, len = 2.1, delay = 0 } = {}) {
    if (this.disposed || this.muted || this.emptyStadium) return;
    const buf = this.buffers.get('cheer');
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !buf) return; // no quiet cut without Web Audio: better nothing
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.97;
      const g = ctx.createGain();
      const t0 = ctx.currentTime + 0.01 + Math.max(0, delay);
      const end = t0 + len;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(volume, t0 + 0.35);
      g.gain.setValueAtTime(volume, end - 0.9);
      g.gain.linearRampToValueAtTime(0.0001, end);
      src.connect(g);
      g.connect(this.bus('crowd'));
      src.start(t0, Math.min(from, Math.max(0, buf.duration - len)));
      src.stop(end + 0.05);
    } catch {
      // ignore audio errors
    }
  }

  /**
   * KRAKOSKA PIŁKA past 7 passes: the stands' "OLEEE!" on every pass (ole.mp3, ~2 s). A pass before the last one
   * has died away cuts it short (a quick fade) and the next OLE starts, like a crowd shouting each touch.
   * Web Audio only; nothing without it.
   */
  playOle({ volume = 1.0 } = {}) {
    if (this.disposed || this.muted || this.crowdMode === 'murmur') return;
    const buf = this.buffers.get('ole');
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !buf) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const t0 = ctx.currentTime + 0.01;
      const prev = this._ole;
      if (prev) {
        prev.g.gain.cancelScheduledValues(t0);
        prev.g.gain.setValueAtTime(prev.g.gain.value, t0);
        prev.g.gain.linearRampToValueAtTime(0.0001, t0 + 0.18);
        try {
          prev.src.stop(t0 + 0.2);
        } catch {
          // already stopped
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.97 + Math.random() * 0.06; // never quite the same shout twice
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(volume, t0 + 0.05);
      src.connect(g);
      g.connect(this.bus('crowd'));
      src.start(t0);
      const ole = { src, g };
      this._ole = ole;
      src.onended = () => {
        if (this._ole === ole) this._ole = null;
      };
    } catch {
      // ignore audio errors
    }
  }

  /**
   * GŁOS Z BOISKA (game/fieldCalls.js): a player shouts 'plecy' / 'czas' / 'moja' (call_<kind>_<voice>.mp3).
   * voice 0..CALL_VOICES-1: every player has his own (pitched in the files, the tempo kept: the same voice would
   * otherwise be the whole team); a new shout cuts the last one short. Web Audio only.
   */
  playCall(kind, { voice = 0, volume = 0.32 } = {}) {
    if (this.disposed || this.muted) return;
    const v = Math.max(0, Math.min(CALL_VOICES - 1, voice | 0));
    const name = `call_${kind === 'czas' ? (Math.random() < 0.5 ? 'czas1' : 'czas2') : kind}_${v}`;
    const buf = this.buffers.get(name);
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !buf) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const t0 = ctx.currentTime + 0.01;
      const prev = this._call;
      if (prev) {
        prev.g.gain.cancelScheduledValues(t0);
        prev.g.gain.setValueAtTime(prev.g.gain.value, t0);
        prev.g.gain.linearRampToValueAtTime(0.0001, t0 + 0.08);
        try {
          prev.src.stop(t0 + 0.1);
        } catch {
          // already stopped
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      // muffled, from out on the pitch under the stands' noise: no top end, a thinner bottom
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1500;
      lp.Q.value = 0.5;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 220;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(volume, t0 + 0.02);
      src.connect(hp);
      hp.connect(lp);
      lp.connect(g);
      g.connect(this.bus('voice'));
      src.start(t0);
      const call = { src, g };
      this._call = call;
      src.onended = () => {
        if (this._call === call) this._call = null;
      };
    } catch {
      // ignore audio errors
    }
  }

  /** Synth plastic crunch + clatter of LEGO bricks flying off (ball won / slide tackle). Web Audio only. */
  playBrickCrunch(strength = 0.8) {
    const ctx = this.ctx;
    if (this.disposed || this.muted || !ctx || !this.masterGain || ctx.state !== 'running') return;
    try {
      const v = Math.max(0, Math.min(1, strength));
      if (!this._noiseBuf) {
        const len = Math.floor(ctx.sampleRate * 0.3);
        this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this._noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const t0 = ctx.currentTime + 0.005;
      const burst = (at, dur, vol, type, freq, q, rate = 1) => {
        const src = ctx.createBufferSource();
        src.buffer = this._noiseBuf;
        src.playbackRate.value = rate;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(vol, at + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        src.connect(f);
        f.connect(g);
        g.connect(this.bus('sfx'));
        src.start(at, Math.random() * 0.15, dur + 0.02);
      };
      // tight low-end impact thump so clean steals & slide tackles feel weighty
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145 + v * 35, t0);
      osc.frequency.exponentialRampToValueAtTime(48, t0 + 0.085);
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.exponentialRampToValueAtTime(0.32 * v, t0 + 0.006);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);
      osc.connect(og);
      og.connect(this.bus('sfx'));
      osc.start(t0);
      osc.stop(t0 + 0.11);

      // the crunch, then bricks clattering down
      burst(t0, 0.13, 0.52 * v, 'bandpass', 2100, 0.8);
      burst(t0, 0.075, 0.38 * v, 'lowpass', 520, 0.7);
      const clicks = 3 + Math.round(v * 5);
      for (let i = 0; i < clicks; i++) {
        const at = t0 + 0.03 + Math.random() * 0.24 + i * 0.02;
        burst(at, 0.025 + Math.random() * 0.02, (0.12 + Math.random() * 0.15) * v, 'bandpass', 2800 + Math.random() * 2600, 6, 0.8 + Math.random() * 0.6);
      }
    } catch {
      // cosmetic
    }
  }

  /** Crisp turf-skid swoosh when launching a slide tackle. Web Audio only. */
  playSlideTurf() {
    const ctx = this.ctx;
    if (this.disposed || this.muted || !ctx || !this.masterGain || ctx.state !== 'running') return;
    try {
      if (!this._noiseBuf) {
        const len = Math.floor(ctx.sampleRate * 0.3);
        this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this._noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const t0 = ctx.currentTime + 0.005;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(1650, t0);
      f.frequency.exponentialRampToValueAtTime(620, t0 + 0.26);
      f.Q.value = 1.1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.28, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
      src.connect(f);
      f.connect(g);
      g.connect(this.bus('sfx'));
      src.start(t0);
      src.stop(t0 + 0.3);
    } catch {
      // cosmetic
    }
  }

  /** Quick athletic leap whoosh on goalkeeper dive launch. Web Audio only. */
  playDiveWhoosh() {
    const ctx = this.ctx;
    if (this.disposed || this.muted || !ctx || !this.masterGain || ctx.state !== 'running') return;
    try {
      if (!this._noiseBuf) {
        const len = Math.floor(ctx.sampleRate * 0.3);
        this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this._noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const t0 = ctx.currentTime + 0.005;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(520, t0);
      f.frequency.exponentialRampToValueAtTime(1350, t0 + 0.14);
      f.frequency.exponentialRampToValueAtTime(420, t0 + 0.26);
      f.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.27);
      src.connect(f);
      f.connect(g);
      g.connect(this.bus('sfx'));
      src.start(t0, 0, 0.29);
    } catch {
      // cosmetic
    }
  }

  /** Punchy glove slap + thump on goalkeeper saves (extra punch on spectacular fingertip parries). */
  playGloveSave(spectacular = false) {
    const ctx = this.ctx;
    if (this.disposed || this.muted || !ctx || !this.masterGain || ctx.state !== 'running') return;
    try {
      const t0 = ctx.currentTime + 0.004;
      const v = spectacular ? 1.0 : 0.72;
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(spectacular ? 220 : 175, t0);
      osc.frequency.exponentialRampToValueAtTime(62, t0 + 0.1);
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.exponentialRampToValueAtTime(0.4 * v, t0 + 0.005);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
      osc.connect(og);
      og.connect(this.bus('sfx'));
      osc.start(t0);
      osc.stop(t0 + 0.12);
      if (spectacular) this.playBrickCrunch(0.55);
    } catch {
      // cosmetic
    }
  }

  playOoh({ delay = 0, volume = 0.76 } = {}) {
    if (this.emptyStadium) return;
    this.play('ooh', { volume, rate: 0.96 + Math.random() * 0.08, delay });
  }

  /**
   * PRAWIE GOL (nearMiss.js): the stands hold their breath — the chant drops for HUSH_SEC, then swells
   * back. Skipped while a rival goal's silence runs (Twierdza) or with no crowd loop.
   */
  _hushCrowd(holdSec = NEAR_MISS_TUNING.HUSH_SEC) {
    if (this.disposed || this.emptyStadium || this.murmur || this.silenceTimers.length) return;
    const full = this._crowdFull();
    const low = full * NEAR_MISS_TUNING.HUSH_LEVEL;
    if (this.ambientGain && this.ctx) {
      try {
        const g = this.ambientGain.gain;
        const t = this.ctx.currentTime;
        const now = g.value;
        g.cancelScheduledValues(t);
        g.setValueAtTime(now, t);
        g.linearRampToValueAtTime(low, t + 0.025);
        g.setValueAtTime(low, t + holdSec);
        g.linearRampToValueAtTime(full, t + holdSec + 0.5);
      } catch {
        // cosmetic
      }
      return;
    }
    if (this.ambientHtml) {
      clearTimeout(this.duckTimer);
      this.ambientHtml.volume = low;
      this.duckTimer = setTimeout(() => {
        if (this.ambientHtml) this.ambientHtml.volume = full;
      }, holdSec * 1000);
    }
  }

  /**
   * BRAMKARZ W POLE KARNE (keeperUp.js): the home end roars the gamble on — the chant surges for a
   * moment with a short roar on top. The visitors' keeper going up gets the whistles instead.
   */
  playKeeperUpSurge(home = true) {
    if (this.disposed || this.emptyStadium) return;
    if (!home) {
      this.playCrowdWhistles(0.75);
      return;
    }
    if (this.murmur || this.silenceTimers.length) return;
    const full = this._crowdFull();
    if (this.ambientGain && this.ctx) {
      try {
        const g = this.ambientGain.gain;
        const t = this.ctx.currentTime;
        const now = g.value;
        g.cancelScheduledValues(t);
        g.setValueAtTime(now, t);
        g.linearRampToValueAtTime(Math.min(1, full * 1.75), t + 0.3);
        g.setValueAtTime(Math.min(1, full * 1.75), t + 1.6);
        g.linearRampToValueAtTime(full, t + 3.2);
      } catch {
        // cosmetic
      }
    }
    this.play('cheer', { volume: 0.5, rate: 1.06 });
  }

  /**
   * RYTMICZNA PRZEPYCHANKA (scuffleRhythm.js): the pack's drum. kind: 'beat' | 'accent' (every 4th beat)
   * | 'hit' / 'perfect' (my shove landed on the beat: a slap on top). Web Audio only.
   */
  playScuffleBeat(kind = 'beat') {
    if (this.disposed || this.muted) return;
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.005;
      if (kind === 'hit' || kind === 'perfect') {
        this._noiseBurst(ctx, t0, 0.09, kind === 'perfect' ? 0.22 : 0.15, 1800, 900, 1.4, 0.002);
        this._tone(ctx, t0, 0.12, 0.12, 220, 140, 'triangle');
        return;
      }
      const strong = kind === 'accent';
      this._tone(ctx, t0, 0.2, strong ? 0.34 : 0.24, strong ? 140 : 120, 48, 'sine');
      this._noiseBurst(ctx, t0, 0.04, strong ? 0.06 : 0.035, 3200, 1600, 1.1, 0.002);
    } catch {
      // cosmetic
    }
  }

  /**
   * Klockowy VAR (game/varCore.js) starts: a broadcast chime (two plastic-y square blips) and the stands
   * drop to a murmur for the review (the doping ducks under it).
   */
  playVarCheck(durSec = 5.5) {
    if (this.disposed || this.muted) return;
    this.play('ooh', { volume: 0.34, rate: 0.78 });
    const ctx = this._synthCtx();
    if (ctx) {
      try {
        const t0 = ctx.currentTime + 0.01;
        this._tone(ctx, t0, 0.16, 0.12, 880, 880, 'square');
        this._tone(ctx, t0 + 0.17, 0.3, 0.12, 1318, 1318, 'square');
        this._tone(ctx, t0 + 0.17, 0.32, 0.06, 659, 659, 'triangle');
      } catch {
        // cosmetic
      }
    }
    if (this.ambientGain && this.ctx) {
      try {
        const g = this.ambientGain.gain;
        const t = this.ctx.currentTime;
        const full = this._crowdFull();
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.linearRampToValueAtTime(full * 0.35, t + 0.5);
        g.setValueAtTime(full * 0.35, t + Math.max(0.6, durSec - 0.6));
        g.linearRampToValueAtTime(full, t + durSec + 0.8);
      } catch {
        // cosmetic
      }
      this._clearSilence();
      this._startMurmur(durSec + 0.6);
    }
  }

  /** The VAR's call on the monitor: a short "pling" (the referee's verdict lands). */
  playVarDecision() {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.01;
      this._tone(ctx, t0, 0.12, 0.13, 1046, 1046, 'square');
      this._tone(ctx, t0 + 0.1, 0.12, 0.13, 1318, 1318, 'square');
      this._tone(ctx, t0 + 0.2, 0.42, 0.13, 1568, 1568, 'square');
    } catch {
      // cosmetic
    }
  }

  /** IDEALNIE! (a shot released in the power bar's sweet spot): a quick bright two-note chime over the strike. */
  playPerfectChime() {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.02;
      this._tone(ctx, t0, 0.14, 0.07, 1318, 1318, 'triangle');
      this._tone(ctx, t0 + 0.07, 0.26, 0.08, 1976, 1976, 'triangle');
    } catch {
      // cosmetic
    }
  }

  /**
   * KOŃCÓWKA NA STYKU (closingTension.js): one heartbeat, "lub-dub" — two low sine thumps, each with an overtone
   * and a short knock, through a low-pass. vol 0..0.6. Web Audio only; never touches Math.random (the match's random stream stays its own).
   */
  playHeartbeat(vol = 0.12) {
    const ctx = this.ctx;
    if (this.disposed || this.muted || !ctx || !this.masterGain || ctx.state !== 'running') return;
    const v = Math.max(0, Math.min(0.6, Number(vol) || 0));
    if (v < 0.005) return;
    try {
      const t0 = ctx.currentTime + 0.01;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      lp.connect(this.bus('sfx'));
      const thump = (at, dur, peak, f0, f1, type = 'sine') => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(f0, at);
        osc.frequency.exponentialRampToValueAtTime(f1, at + dur);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        osc.connect(g);
        g.connect(lp);
        osc.start(at);
        osc.stop(at + dur + 0.02);
      };
      // the body (felt on headphones / a subwoofer) + its overtone and a short knock, so that laptop and phone
      // speakers, which play nothing under ~100 Hz, still carry the beat
      thump(t0, 0.16, v, 62, 44); // lub
      thump(t0, 0.12, v * 0.55, 130, 84, 'triangle');
      thump(t0, 0.05, v * 0.32, 320, 170);
      thump(t0 + 0.21, 0.2, v * 0.72, 56, 40); // dub
      thump(t0 + 0.21, 0.14, v * 0.4, 116, 76, 'triangle');
      thump(t0 + 0.21, 0.05, v * 0.22, 280, 150);
      setTimeout(() => {
        try {
          lp.disconnect();
        } catch {
          /* gone */
        }
      }, 800);
    } catch {
      // cosmetic
    }
  }

  /** STADION, KTÓRY REAGUJE NA GRĘ (crowdPlay.js, every frame): how loud the singing is, 1 = as usual. */
  setCrowdPlay(level = 1) {
    const v = Math.max(0.1, Math.min(1.8, Number(level) || 0));
    if (v !== 1 && Math.abs(v - (this._crowdPlay ?? 1)) < 0.015) return;
    if (v === this._crowdPlay) return;
    this._crowdPlay = v;
    if (this.disposed || !this.crowdPlayGain || !this.ctx) return;
    try {
      this.crowdPlayGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.12);
    } catch {
      // cosmetic
    }
  }

  /**
   * The stands whistle a decision they hate: dozens of finger whistles (glides around 2-3.4 kHz with a
   * wobble) over a low groan. strength 0..1. Web Audio only (the groan is the ooh sample).
   */
  playCrowdWhistles(strength = 0.8, { groan = true } = {}) {
    if (this.disposed || this.muted || this.emptyStadium) return;
    const v = Math.max(0.2, Math.min(1, strength));
    if (groan) this.play('ooh', { volume: 0.5 * v, rate: 0.7 });
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.02;
      const n = Math.round(14 + 14 * v);
      for (let i = 0; i < n; i++) {
        const at = t0 + Math.random() * 1.1;
        const dur = 0.35 + Math.random() * 0.9;
        const f0 = 2000 + Math.random() * 1400;
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f0 * 0.9, at);
        osc.frequency.linearRampToValueAtTime(f0, at + 0.08);
        osc.frequency.linearRampToValueAtTime(f0 * (0.92 + Math.random() * 0.16), at + dur);
        lfo.frequency.value = 5 + Math.random() * 6;
        lfoGain.gain.value = 25 + Math.random() * 60;
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        const vol = (0.012 + Math.random() * 0.02) * v;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(vol, at + 0.05);
        g.gain.setValueAtTime(vol, at + dur * 0.7);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        osc.connect(g);
        g.connect(this.bus('crowd'));
        osc.start(at);
        lfo.start(at);
        osc.stop(at + dur + 0.02);
        lfo.stop(at + dur + 0.02);
      }
    } catch {
      // cosmetic
    }
  }

  /** Web Audio context ready for a synth one-shot, or null (muted, locked, HTMLAudio fallback). */
  _synthCtx() {
    const ctx = this.ctx;
    if (this.disposed || this.muted || !ctx || !this.masterGain || ctx.state !== 'running') return null;
    if (!this._noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 0.3);
      this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  /** One filtered noise burst (shot smack, whoosh, net): band sweeps f0 -> f1 over dur, peak vol after attack. */
  _noiseBurst(ctx, at, dur, vol, f0, f1, q = 1, attack = 0.004) {
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, at + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.bus('sfx'));
    src.start(at, Math.random() * 0.2);
    src.stop(at + dur + 0.02);
  }

  /** One decaying sine (thud, post ring): f0 gliding to f1, peak vol, gone after dur. */
  _tone(ctx, at, dur, vol, f0, f1 = f0, type = 'sine') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, at + Math.min(dur, 0.09));
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(this.bus('sfx'));
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  /**
   * Weight of a struck shot on top of the kick sample (which barely changes with power): a boot thud and a
   * leather smack that grow with the kick power, and a short whoosh as a hard one leaves. power 0..1 as
   * carried by the 'shot' event (0.55 = a placed shot or less: sample only; 1 = full blast). Web Audio only.
   */
  playShotImpact(power = 0.8) {
    const w = Math.pow(Math.max(0, Math.min(1, (power - 0.5) / 0.5)), 1.2);
    if (w < 0.06) return;
    const k = KICK_VOL;
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.004;
      // (levels sit under the kick sample, which peaks at ~0.7-0.9: the two together must not clip)
      this._tone(ctx, t0, 0.11 + 0.05 * w, (0.1 + 0.32 * w) * k, 150 + 50 * w, 50);
      this._noiseBurst(ctx, t0, 0.05, (0.07 + 0.3 * w) * k, 2300, 1500, 0.9, 0.002);
      if (w > 0.4) this._noiseBurst(ctx, t0 + 0.015, 0.2 + 0.1 * w, 0.18 * w * k, 900, 2600, 1.4, 0.05);
    } catch {
      // cosmetic
    }
  }

  /**
   * ROZWAŁKA's PIORUN (game/mayhem.js): `near` = the strike itself (a dry crack, then the roll dying away),
   * otherwise the far rumble that warns of it. Web Audio only.
   */
  playThunder(near = true) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL;
      const t0 = ctx.currentTime + 0.006;
      if (near) {
        this._noiseBurst(ctx, t0, 0.09, 0.5 * k, 5200, 1400, 0.7, 0.001); // the crack
        this._tone(ctx, t0, 0.5, 0.5 * k, 92, 34); // the thump in the chest
        this._noiseBurst(ctx, t0 + 0.05, 1.5, 0.34 * k, 620, 90, 0.8, 0.03); // the roll
        this._noiseBurst(ctx, t0 + 0.55, 1.3, 0.16 * k, 260, 70, 0.9, 0.2);
      } else {
        this._noiseBurst(ctx, t0, 0.9, 0.13 * k, 240, 80, 0.9, 0.25);
        this._tone(ctx, t0, 0.7, 0.12 * k, 58, 40);
      }
    } catch {
      // cosmetic
    }
  }

  /** ROZWAŁKA's TRZĘSIENIE ZIEMI (game/mayhem.js): a deep rumble from under the pitch for dur seconds. Web Audio only. */
  playQuake(dur = 2.6) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL;
      const t0 = ctx.currentTime + 0.006;
      this._noiseBurst(ctx, t0, dur, 0.42 * k, 150, 55, 0.8, 0.2);
      this._noiseBurst(ctx, t0 + 0.1, dur * 0.8, 0.16 * k, 420, 130, 0.9, 0.12);
      this._tone(ctx, t0, dur, 0.3 * k, 44, 36);
    } catch {
      // cosmetic
    }
  }

  /**
   * ROZWAŁKA's TRĄBA POWIETRZNA: a howling wind that swells, wanders up and down and dies away over dur seconds.
   * Returns stop() (the whirlwind cut short), or null. Web Audio only.
   */
  playWhirlwind(dur = 10) {
    const ctx = this._synthCtx();
    if (!ctx) return null;
    try {
      const t0 = ctx.currentTime + 0.01;
      const parts = [];
      for (const [vol, f0, lo, hi, q] of [
        [0.3, 320, 240, 820, 2.4], // the howl
        [0.22, 110, 70, 170, 0.7], // the roar under it
      ]) {
        const src = ctx.createBufferSource();
        src.buffer = this._noiseBuf;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.Q.value = q;
        f.frequency.setValueAtTime(f0, t0);
        for (let t = 0.45; t < dur; t += 0.45 + Math.random() * 0.4) f.frequency.linearRampToValueAtTime(lo + Math.random() * (hi - lo), t0 + t);
        const g = ctx.createGain();
        const v = vol * KICK_VOL;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(v, t0 + 0.9);
        g.gain.setValueAtTime(v, t0 + Math.max(1, dur - 1));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(f);
        f.connect(g);
        g.connect(this.bus('sfx'));
        src.start(t0, Math.random() * 0.2);
        src.stop(t0 + dur + 0.05);
        parts.push({ src, g });
      }
      return () => {
        try {
          const n = ctx.currentTime;
          for (const { src, g } of parts) {
            g.gain.cancelScheduledValues(n);
            g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), n);
            g.gain.exponentialRampToValueAtTime(0.0001, n + 0.4);
            src.stop(n + 0.45);
          }
        } catch {
          // cosmetic
        }
      };
    } catch {
      return null;
    }
  }

  /**
   * ROZWAŁKA's KSIĘŻYCOWA KLATKA (the 'moon' crate): a soft, spacey shimmer — two detuned sine glides rising
   * through a slow tremolo, an airy breath under them, a few high glints. `end` = gravity is back: the same,
   * falling and shorter. Quiet on purpose; on the Efekty slider (the sfx bus). Web Audio only.
   */
  playMoonChime(end = false) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.01;
      const dur = end ? 0.9 : 1.6;
      const out = ctx.createGain();
      out.gain.value = KICK_VOL * 0.5;
      // the tremolo (the "wobble" of the weightless glide)
      const lfo = ctx.createOscillator();
      const lfoG = ctx.createGain();
      lfo.frequency.value = 6.5;
      lfoG.gain.value = 0.35;
      const trem = ctx.createGain();
      trem.gain.value = 0.65;
      lfo.connect(lfoG);
      lfoG.connect(trem.gain);
      trem.connect(out);
      out.connect(this.bus('sfx'));
      for (const [f0, f1, v, det] of [
        [end ? 660 : 330, end ? 300 : 700, 0.16, 0],
        [end ? 666 : 333, end ? 303 : 706, 0.12, 7],
        [end ? 990 : 495, end ? 450 : 1050, 0.05, -5],
      ]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.detune.value = det;
        o.frequency.setValueAtTime(f0, t0);
        o.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.8);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(v, t0 + 0.18);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g);
        g.connect(trem);
        o.start(t0);
        o.stop(t0 + dur + 0.05);
      }
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
      this._noiseBurst(ctx, t0, dur * 0.8, 0.05 * KICK_VOL, 2600, end ? 900 : 5200, 0.7, 0.2); // the airy breath
      if (!end) for (let i = 0; i < 3; i++) this._tone(ctx, t0 + 0.25 + i * 0.22, 0.25, 0.035 * KICK_VOL, 1760 + i * 440, 2100 + i * 520, 'triangle');
    } catch {
      // cosmetic
    }
  }

  /** ROZWAŁKA's TARCZA: the ball bounces off the shield (an electric zing), broken = it bursts like glass. Web Audio only. */
  playForceField(broken = false) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL;
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.28, 0.14 * k, 820, 1240, 'triangle');
      this._tone(ctx, t0, 0.18, 0.26 * k, 150, 70);
      if (broken) {
        this._noiseBurst(ctx, t0, 0.5, 0.3 * k, 6200, 2600, 0.8, 0.002);
        this._noiseBurst(ctx, t0 + 0.04, 0.35, 0.16 * k, 3400, 1800, 1.2, 0.002);
        this._tone(ctx, t0 + 0.02, 0.45, 0.1 * k, 1760, 880, 'triangle');
      }
    } catch {
      // cosmetic
    }
  }

  /**
   * ROZWAŁKA's intro (scene/mayhemIntro.js): the trailer "BRAAM" under each cut, a deep boom with a bright snap
   * on top and a low tail. k 0..1.2 scales it (the title hit is the biggest). Web Audio only.
   */
  playTrailerHit(k = 1) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = KICK_VOL * Math.max(0, Math.min(1.2, k));
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.75, 0.5 * v, 88, 38); // the boom
      this._tone(ctx, t0, 0.45, 0.12 * v, 176, 70, 'triangle'); // its edge
      this._noiseBurst(ctx, t0, 0.12, 0.28 * v, 2400, 500, 0.8, 0.002); // the snap
      this._noiseBurst(ctx, t0 + 0.06, 1.1, 0.14 * v, 300, 70, 0.9, 0.08); // the tail
    } catch {
      // cosmetic
    }
  }

  /**
   * ROZWAŁKA's intro: a floodlight bank's contactor. on = false: a heavy clunk and the hum dying; on = true: the
   * clunk and a hot buzz as the lamps strike. k 0..1.4 its weight (all banks at once = the biggest). Web Audio only.
   */
  playFloodlightClunk(on = false, k = 1) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = KICK_VOL * Math.max(0, Math.min(1.4, k));
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.16, 0.34 * v, 120, 46); // the contactor's thump
      this._noiseBurst(ctx, t0, 0.07, 0.24 * v, 1700, 600, 0.9, 0.001); // its clack
      if (on) {
        this._tone(ctx, t0 + 0.02, 0.9, 0.06 * v, 100, 100, 'sawtooth'); // the mains buzz of the lamps striking
        this._noiseBurst(ctx, t0 + 0.02, 0.6, 0.1 * v, 5200, 3000, 1.2, 0.01);
      } else {
        this._tone(ctx, t0, 0.5, 0.05 * v, 100, 52, 'sawtooth'); // the hum running down
      }
    } catch {
      // cosmetic
    }
  }

  /** ROZWAŁKA's MAGNES: the ball snaps to his feet (a metallic clack). Web Audio only. */
  playMagnetClack() {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL;
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.09, 0.07 * k, 520, 1040, 'square');
      this._tone(ctx, t0, 0.14, 0.2 * k, 180, 90);
    } catch {
      // cosmetic
    }
  }

  /** ROZWAŁKA, KAUCZUK: the bouncy ball comes off the grass (a short rising "boing"). k 0..1: how hard. Web Audio only. */
  playBoing(k = 0.6) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = KICK_VOL * (0.5 + 0.5 * k);
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.16, 0.2 * v, 170 + 60 * k, 430 + 160 * k);
      this._tone(ctx, t0 + 0.02, 0.1, 0.07 * v, 340 + 120 * k, 860 + 320 * k, 'triangle');
    } catch {
      // cosmetic
    }
  }

  /** ROZWAŁKA, TYKAJĄCA PIŁKA: a tick of its clock, higher as the time runs out (k 0..1). Web Audio only. */
  playBombTick(k = 0) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.004;
      const f = 880 + 700 * Math.max(0, Math.min(1, k));
      this._tone(ctx, t0, 0.06, 0.1 * KICK_VOL, f, f, 'square');
    } catch {
      // cosmetic
    }
  }

  /** ROZWAŁKA, TYKAJĄCA PIŁKA: it goes off (a sub drop, a crack of noise). Web Audio only. */
  playBlast() {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL;
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.55, 0.5 * k, 96, 30);
      this._tone(ctx, t0, 0.2, 0.2 * k, 260, 70, 'triangle');
      this._noiseBurst(ctx, t0, 0.32, 0.34 * k, 2400, 300, 0.8, 0.002);
    } catch {
      // cosmetic
    }
  }

  /**
   * ZŁOTY WOLEJ (goldenVolley.js): on top of the volley's kick + impact, a deep bass instep thump (a sub sine
   * dropping ~74 -> 38 Hz), a dull "pock" of the laces and a crisp leather snap. Feedback only. Web Audio only.
   */
  playGoldenVolley() {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL;
      const t0 = ctx.currentTime + 0.006;
      this._tone(ctx, t0, 0.3, 0.42 * k, 74, 38);
      this._tone(ctx, t0, 0.12, 0.16 * k, 230, 95, 'triangle');
      this._noiseBurst(ctx, t0, 0.035, 0.14 * k, 4200, 2600, 1.1, 0.0015);
    } catch {
      // cosmetic
    }
  }

  /**
   * POŚLIZG (game/slips.js): the boots skid away (a wet hiss in the rain, a dry crunch on snow), then he lands
   * on his backside (a soft thud, with a splash in the rain). The frozen pitch (MROŹNA MURAWA): the snow's crunch.
   * Web Audio only.
   */
  playSlip(surface = 'rain') {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL;
      const t0 = ctx.currentTime + 0.006;
      if (surface === 'snow' || surface === 'frost') {
        this._noiseBurst(ctx, t0, 0.26, 0.2 * k, 2600, 900, 0.7, 0.01);
        this._noiseBurst(ctx, t0 + 0.3, 0.12, 0.16 * k, 1400, 600, 0.8, 0.004);
      } else {
        this._noiseBurst(ctx, t0, 0.24, 0.18 * k, 1300, 480, 1.6, 0.012);
        this._noiseBurst(ctx, t0 + 0.3, 0.2, 0.2 * k, 3200, 1100, 0.9, 0.003);
      }
      this._tone(ctx, t0 + 0.3, 0.22, 0.34 * k, 96, 44);
    } catch {
      // cosmetic
    }
  }

  /** ZIMOWA MURAWA (game/winterPitch.js): the ball ploughs into the snow - a short muffled crunch. Web Audio only. */
  playBallSnow(speed = 6) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const k = KICK_VOL * Math.min(1, 0.45 + speed / 16);
      const t0 = ctx.currentTime + 0.004;
      this._noiseBurst(ctx, t0, 0.16, 0.2 * k, 1800, 520, 0.8, 0.006);
      this._tone(ctx, t0, 0.1, 0.14 * k, 120, 60);
    } catch {
      // cosmetic
    }
  }

  /**
   * ZAMACH-ZMYŁKA (skillMoves.js 'fakeshot'): the sole dragging the ball across the grass (a soft scrape that
   * darkens), and the stands' gasp — louder when somebody bought it. Web Audio for the scrape.
   */
  playFakeShot(fooled = false) {
    const ctx = this._synthCtx();
    if (ctx) {
      try {
        const t0 = ctx.currentTime + 0.1; // (the scrape follows the aborted swing)
        this._noiseBurst(ctx, t0, 0.2, 0.15 * KICK_VOL, 2600, 820, 0.8, 0.03);
        this._noiseBurst(ctx, t0 + 0.02, 0.12, 0.08 * KICK_VOL, 420, 260, 1.4, 0.02);
      } catch {
        // cosmetic
      }
    }
    this.playOoh({ delay: 0.16, volume: fooled ? 0.52 : 0.3 });
  }

  /** PUŚĆ! (letItRun.js): a light swish as his legs open over the ball. Web Audio only. */
  playDummy() {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      this._noiseBurst(ctx, ctx.currentTime + 0.004, 0.16, 0.1 * KICK_VOL, 650, 1700, 1.3, 0.04);
    } catch {
      // cosmetic
    }
  }

  /**
   * KLOCKOWA PIANKA SĘDZIEGO (scene/refSpray.js): the can's soft hiss, a quick psst for the dot under the
   * ball, a longer one along the line. Quiet (the referee is out on the pitch). Web Audio, the Efekty slider.
   */
  playSpray(part = 'line') {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.01;
      const long = part === 'line';
      this._noiseBurst(ctx, t0, long ? 0.46 : 0.2, 0.05 * KICK_VOL, 5200, 3900, 0.7, 0.03);
      this._noiseBurst(ctx, t0 + 0.012, long ? 0.4 : 0.16, 0.035 * KICK_VOL, 8600, 6800, 1.1, 0.02);
    } catch {
      // cosmetic
    }
  }

  /**
   * KLOCKOWY MEDYK (scene/pitchMedic.js): the freeze spray on a knocked-off limb, a frosty "psssst!" — a long
   * bright hiss with a cold high shimmer and a tiny crackle of ice as it settles. Web Audio, the Efekty slider.
   */
  playMedicSpray() {
    const ctx = this._synthCtx();
    if (!ctx) return;
    if (this.era) {
      this._playSponge(ctx); // (1979, 1932: the bucket and the sponge, scene/pitchMedic.js)
      return;
    }
    try {
      const t0 = ctx.currentTime + 0.01;
      this._noiseBurst(ctx, t0, 0.62, 0.07 * KICK_VOL, 6400, 4200, 0.8, 0.025);
      this._noiseBurst(ctx, t0 + 0.02, 0.55, 0.045 * KICK_VOL, 10500, 8200, 1.4, 0.02);
      this._tone(ctx, t0 + 0.05, 0.42, 0.012, 3520, 3300, 'triangle'); // the cold shimmer
      for (let i = 0; i < 3; i++) this._noiseBurst(ctx, t0 + 0.5 + i * 0.07, 0.03, 0.03 * KICK_VOL, 7600, 7000, 2.2, 0.002);
    } catch {
      // cosmetic
    }
  }

  /**
   * ZASTAWIENIE PIŁKI CIAŁEM (game/shielding.js): a dull shoulder thump into a man's back — low and short, a
   * soft body knock with a little plastic click on top. k 0..1 = how hard he leaned in. Web Audio, Efekty.
   */
  playShieldThud(k = 0.6) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = Math.max(0.35, Math.min(1, Number(k) || 0.6));
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.14, 0.3 * v, 118, 52);
      this._noiseBurst(ctx, t0, 0.09, 0.16 * v, 420, 180, 0.9, 0.003);
      this._noiseBurst(ctx, t0 + 0.004, 0.025, 0.05 * v, 2600, 2200, 1.4, 0.002);
    } catch {
      // cosmetic
    }
  }

  /**
   * ROZWAŁKA (scene/mayhemFx.js): the cage's glass cracks — a sharp high snap, a brittle crackle running out
   * along the cracks and a short glassy ring. k 0..1 = how big the crack is (a super shot, the giant: 1). Web
   * Audio, the Efekty slider.
   */
  playGlassCrack(k = 0.6) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = Math.max(0.3, Math.min(1, Number(k) || 0.6));
      const t0 = ctx.currentTime + 0.004;
      // the snap
      this._noiseBurst(ctx, t0, 0.05, 0.3 * v, 5200, 3400, 1.1, 0.0015);
      this._tone(ctx, t0, 0.06, 0.12 * v, 2400, 900, 'square');
      // the crackle: tiny ticks running out along the cracks, faster at first
      const ticks = 5 + Math.round(v * 7);
      let at = t0 + 0.02;
      for (let i = 0; i < ticks; i++) {
        at += 0.012 + i * 0.006 + Math.random() * 0.012;
        const f = 3800 + Math.random() * 3200;
        this._noiseBurst(ctx, at, 0.018 + Math.random() * 0.014, (0.13 - i * 0.006) * v, f, f * 0.8, 2.2, 0.001);
      }
      // the glass rings for a moment (two detuned partials)
      const f0 = 1850 + Math.random() * 300;
      this._tone(ctx, t0 + 0.01, 0.32 + 0.2 * v, 0.035 * v, f0, f0, 'triangle');
      this._tone(ctx, t0 + 0.01, 0.26 + 0.15 * v, 0.022 * v, f0 * 1.51, f0 * 1.51);
    } catch {
      // cosmetic
    }
  }

  /**
   * TRENING, Slalom: a clean pass through a gate of cones — a bright two-note chime that climbs with the run
   * of gates (step 0, 1, 2...). Web Audio, the Efekty slider.
   */
  playGateChime(step = 0) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const n = Math.max(0, Math.min(7, step | 0));
      const f = 660 * Math.pow(2, (n * 2) / 12); // a whole tone up for every gate in the run
      const t0 = ctx.currentTime + 0.005;
      this._tone(ctx, t0, 0.18, 0.09, f, f, 'triangle');
      this._tone(ctx, t0 + 0.08, 0.26, 0.08, f * 1.5, f * 1.5, 'triangle');
      this._tone(ctx, t0 + 0.08, 0.2, 0.025, f * 3, f * 3);
    } catch {
      // cosmetic
    }
  }

  /** TRENING, Slalom: a cone (or the mannequin) knocked over — a hollow plastic clatter. Web Audio, Efekty. */
  playConeKnock(big = false) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.004;
      this._tone(ctx, t0, 0.09, big ? 0.22 : 0.16, big ? 210 : 320, big ? 90 : 150);
      this._noiseBurst(ctx, t0, 0.12, 0.12, 1800, 900, 1.1, 0.003);
      this._noiseBurst(ctx, t0 + 0.07, 0.08, 0.07, 2600, 1500, 1.3, 0.003);
    } catch {
      // cosmetic
    }
  }

  /**
   * SZYBKIE REAKCJE (ui/onlineEmotes.js): a light "pop" as a reaction bubble opens (a touch lower for the
   * rival's). Web Audio, the Efekty slider (M mutes it like everything else).
   */
  playEmotePop(mine = true) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.005;
      const f = mine ? 880 : 700;
      this._tone(ctx, t0, 0.11, 0.07, f, f * 1.6);
      this._noiseBurst(ctx, t0, 0.05, 0.03, 2400, 1800, 1.2, 0.003);
    } catch {
      // cosmetic
    }
  }

  /**
   * KLOCKOWE OKO JASTRZĘBIA (ui/goalLineHud.js): the referee's watch as the goal-line verdict lands — a tiny
   * piezo double beep over the buzz of the watch's vibration; a goal beeps higher and three times. Quiet and
   * short; Web Audio, the Efekty slider (the sfx bus).
   */
  playGoalLineBeep(goal = true) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.005;
      const f = goal ? 3520 : 2960;
      const n = goal ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const at = t0 + i * 0.095;
        this._tone(ctx, at, 0.055, 0.05, f, f, 'square');
        this._tone(ctx, at, 0.05, 0.03, f * 0.5, f * 0.5, 'triangle'); // (the piezo's body)
      }
      this._tone(ctx, t0, 0.07 + n * 0.095, 0.05, 165, 150, 'sawtooth'); // the buzz on the wrist
    } catch {
      // cosmetic
    }
  }

  /** Ball on the woodwork: a hollow metal ring (three partials) over a thud, louder with the impact speed (u/s). */
  /** MECZE Z KRONIKI: the "magic sponge" - a wet squelch on the man and water dripping off it onto the grass. */
  _playSponge(ctx) {
    try {
      const t0 = ctx.currentTime + 0.01;
      this._noiseBurst(ctx, t0, 0.26, 0.09 * KICK_VOL, 1400, 520, 0.9, 0.02);
      this._noiseBurst(ctx, t0 + 0.05, 0.18, 0.05 * KICK_VOL, 2600, 1500, 1.4, 0.015);
      for (let i = 0; i < 5; i++) {
        const at = t0 + 0.3 + i * (0.09 + Math.random() * 0.07);
        const f = 1700 + Math.random() * 900;
        this._tone(ctx, at, 0.05, 0.03, f, f * 0.7); // a drop
      }
    } catch {
      // cosmetic
    }
  }

  /**
   * MECZ Z 1932: the ball on a square timber post or crossbar (scene/stadium.js: the goal of its day) - no ring of
   * metal, a dull hollow knock of wood and the frame shuddering a little. Web Audio, Efekty.
   */
  playWoodKnock(speed = 25, bar = false) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = 0.85 * Math.max(0.35, Math.min(1, speed / 34));
      const t0 = ctx.currentTime + 0.004;
      const det = (bar ? 1.08 : 1) * (0.96 + Math.random() * 0.08);
      this._tone(ctx, t0, 0.12, 0.42 * v, 150 * det, 75);
      this._tone(ctx, t0, 0.18, 0.2 * v, 236 * det, 222 * det, 'triangle'); // the hollow body of the beam
      this._tone(ctx, t0, 0.09, 0.12 * v, 517 * det, 490 * det);
      this._noiseBurst(ctx, t0, 0.045, 0.32 * v, 1100, 700, 1.1, 0.002); // the knock itself
      this._tone(ctx, t0 + 0.05, 0.32, 0.05 * v, 118 * det, 112 * det); // the frame shuddering
    } catch {
      // cosmetic
    }
  }

  playPostClang(speed = 25) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = 0.8 * Math.max(0.35, Math.min(1, speed / 34));
      const t0 = ctx.currentTime + 0.004;
      const det = 0.97 + Math.random() * 0.06;
      this._tone(ctx, t0, 0.1, 0.42 * v, 190, 70);
      this._tone(ctx, t0, 0.5, 0.2 * v, 587 * det);
      this._tone(ctx, t0, 0.34, 0.15 * v, 1318 * det, 1318 * det, 'triangle');
      this._tone(ctx, t0, 0.2, 0.09 * v, 2710 * det);
      this._noiseBurst(ctx, t0, 0.03, 0.3 * v, 3200, 2200, 1.2, 0.002);
    } catch {
      // cosmetic
    }
  }

  /**
   * A hard hit on the woodwork rings on: a struck-metal bell (inharmonic partials, the bar a little higher
   * and longer) under the clang, swelling with the impact speed (u/s). Web Audio only.
   */
  playWoodworkBell(speed = 25, bar = false) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = 0.62 * Math.max(0.4, Math.min(1, speed / 32));
      const t0 = ctx.currentTime + 0.006;
      const det = 0.98 + Math.random() * 0.04;
      const f = (bar ? 742 : 618) * det;
      const len = bar ? 1.25 : 1.05;
      // partial ratios of a struck tube, each fading faster than the one below
      const P = [
        [1, 0.15, 1],
        [2.76, 0.1, 0.72],
        [5.4, 0.065, 0.5],
        [8.93, 0.04, 0.32],
      ];
      for (const [r, a, d] of P) this._tone(ctx, t0, len * d, a * v, f * r);
      // the frame hums along an octave down (slow beat between two close tones)
      this._tone(ctx, t0 + 0.01, len * 0.95, 0.06 * v, f * 0.5);
      this._tone(ctx, t0 + 0.01, len * 0.9, 0.045 * v, f * 0.503);
    } catch {
      // cosmetic
    }
  }

  /**
   * TRENING, Król Poprzeczki: a crossbar hit sounds a gong over the clang — a low struck plate (gong-like
   * inharmonic partials, long decay) with a soft mallet thump; k 0..1 (16 m .. the bomb from halfway) makes
   * it deeper, longer and louder. Web Audio only.
   */
  playGong(k = 0) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const w = Math.max(0, Math.min(1, Number(k) || 0));
      const v = 0.5 + 0.35 * w;
      const t0 = ctx.currentTime + 0.05; // just after the clang of the bar
      const f = (168 - 52 * w) * (0.99 + Math.random() * 0.02);
      const len = 2.1 + 1.3 * w;
      const P = [
        [1, 0.2, 1],
        [1.47, 0.13, 0.85],
        [2.09, 0.1, 0.7],
        [2.56, 0.075, 0.55],
        [3.37, 0.05, 0.42],
        [4.52, 0.035, 0.3],
      ];
      for (const [r, a, d] of P) this._tone(ctx, t0, len * d, a * v, f * r * 1.012, f * r);
      // the slow shimmer of a big plate: two close tones beating
      this._tone(ctx, t0 + 0.02, len * 0.9, 0.06 * v, f * 0.995);
      this._tone(ctx, t0 + 0.02, len * 0.9, 0.05 * v, f * 1.018);
      // the mallet
      this._tone(ctx, t0, 0.12, 0.28 * v, 95, 52);
      this._noiseBurst(ctx, t0, 0.05, 0.12 * v, 900, 400, 0.9, 0.003);
    } catch {
      // cosmetic
    }
  }

  /** Ball into the net: a soft rush of mesh and the thump of the ball dropping in, under the cheer. */
  playNetSwish(strength = 0.8) {
    const ctx = this._synthCtx();
    if (!ctx) return;
    try {
      const v = Math.max(0.3, Math.min(1, strength));
      const t0 = ctx.currentTime + 0.004;
      this._noiseBurst(ctx, t0, 0.3, 0.3 * v, 3400, 800, 0.8, 0.012);
      this._tone(ctx, t0 + 0.02, 0.12, 0.22 * v, 120, 55);
    } catch {
      // cosmetic
    }
  }

  /**
   * Optional convenience bridge: pass directly to MatchEngine's `onEvent` callback.
   */
  handleMatchEvent(evt) {
    if (!evt || this.disposed) return;
    switch (evt.type) {
      case 'kickoff':
      case 'second_half':
      case 'whistle':
        this.playWhistle('kickoff');
        break;
      case 'pass':
        this.playPass(evt.kind, evt.power ?? 0.32);
        this._filmShot = false;
        break;
      case 'kick':
      case 'shot':
        // booted off the line (lineClearCore.js): the stands hold their breath (the duel's cheer / OOOH follows)
        if (evt.lineClear) this._hushCrowd();
        if (evt.type === 'kick' && evt.kind === 'lob') {
          this.playPass('lob', evt.power ?? 0.62);
          this._filmShot = false;
          break;
        }
        this.playKick(evt.power ?? (evt.type === 'shot' ? 0.9 : 0.45));
        // a boot through the ball (not chips, headers or the super / hyper shots with their own sound)
        if (evt.type === 'shot' && SHOT_IMPACT_KINDS.has(evt.kind)) this.playShotImpact(evt.power ?? 0.9);
        if (evt.type === 'shot' && evt.volleyPerfect) this.playGoldenVolley(); // ZŁOTY WOLEJ (feedback only)
        // until the next kick, woodwork and net belong to the super / hyper shot's own soundtrack
        this._filmShot = evt.type === 'shot' && (evt.kind === 'super' || evt.kind === 'hyper');
        if (evt.block) this.playBrickCrunch(0.75);
        break;
      case 'skill_move':
        if (evt.kind === 'fakeshot') this.playFakeShot(Boolean(evt.beatId));
        break;
      case 'dummy':
        this.playDummy();
        if (evt.beatId) this.playOoh({ delay: 0.1, volume: 0.3 });
        break;
      case 'first_touch': // PRZYJĘCIE KIERUNKOWE (firstTouch.js)
        this.playKick(0.22);
        if (evt.beatId) this.playOoh({ delay: 0.1, volume: 0.3 });
        break;
      case 'heavy_touch':
        if (evt.first) this.playKick(0.3); // it bounced off him
        break;
      case 'tackle':
        if (evt.success) {
          this.playKick(evt.slide ? 0.5 : 0.36);
          this.playBrickCrunch(evt.slide ? 1.0 : 0.72);
        } else if (evt.slide !== false && evt.tackleKind !== 'poke') {
          this.playSlideTurf();
        }
        break;
      case 'interception':
        this.playKick(evt.sliding ? 0.45 : 0.34);
        this.playBrickCrunch(evt.sliding ? 0.92 : 0.68);
        break;
      case 'tackle_fail':
        this.playBrickCrunch(0.32);
        break;
      case 'slip':
        this.playSlip(evt.surface);
        break;
      case 'ball_snow':
        this.playBallSnow(evt.speed);
        break;
      case 'foul':
      case 'advantage': {
        // (PRZYWILEJ KORZYŚCI: 'advantage' is the contact; the foul brought back after it is only the whistle)
        if (evt.advantageBack) break;
        const hard = Boolean(evt.booking === 'red' || evt.booking === 'yellow' || evt.slide || evt.fromBehind);
        this.playKick(hard ? 0.88 : 0.68);
        this.playBrickCrunch(evt.booking === 'red' ? 1.2 : hard ? 1.05 : 0.88);
        break;
      }
      case 'shield_bump':
        this.playShieldThud(evt.k ?? 0.6); // ZASTAWIENIE: the shoulder into his back
        break;
      case 'gk_dive':
        this.playDiveWhoosh();
        break;
      case 'post':
      case 'crossbar': {
        // a hard one (nearMiss.js): breath held, the metal rings on, then the collective OOOOH
        const nm = this._filmShot ? null : nearMissOf(evt);
        const wood = this.era === 1932; // (1932: square timber posts, no metal to ring)
        if (!this._filmShot) {
          if (wood) this.playWoodKnock(evt.speed, evt.type === 'crossbar');
          else this.playPostClang(evt.speed);
        }
        if (wood && !this._filmShot) this.playApplause({ volume: 0.55 * filmApplause(evt.type), from: 1.2, len: 2.2, delay: 1.1 });
        if (nm) {
          if (!wood) this.playWoodworkBell(nm.speed, nm.kind === 'bar');
          this._hushCrowd();
          this.playOoh({ delay: NEAR_MISS_TUNING.HUSH_SEC * 0.7, volume: 0.9 });
        } else {
          this.playOoh();
        }
        break;
      }
      case 'keeper_up':
        if (!evt.again) this.playKeeperUpSurge(evt.team === 'red'); // red = Wisła, the home end
        break;
      // KROKODYL ZA MUREM (setPieces.js): down onto the grass behind the wall; the low drive thumps into him
      case 'free_kick_croc':
        if (evt.on) this.playSlideTurf();
        break;
      case 'croc_block':
        this.playBrickCrunch(0.85);
        this.playOoh({ delay: 0.08, volume: 0.55 });
        break;
      // PŁASKI STRZAŁ POD MUREM: under the jumping wall, the stands gasp
      case 'wall_under':
        this.playOoh({ delay: 0.05, volume: 0.7 });
        break;
      case 'near_miss':
      case 'nearMiss':
        this.playOoh();
        break;
      case 'save':
        this.playKick(evt.spectacular ? 0.62 : 0.46);
        this.playGloveSave(Boolean(evt.spectacular));
        this.playOoh();
        // 1932: a good save is applauded (a small crowd, close to the pitch)
        if (this.era === 1932 && evt.spectacular) this.playApplause({ volume: 0.55 * filmApplause('save'), from: 1.2, len: 2.0, delay: 0.9 });
        break;
      case 'setPiece':
      case 'throw_in':
      case 'corner':
      case 'goal_kick':
        this.playWhistle('short');
        break;
      case 'shootout_next':
        this.playWhistle('short'); // the referee whistles every kick of the shootout
        break;
      case 'shootout_goal':
      case 'goal':
        if (!this._filmShot) this.playNetSwish(0.85); // the ball in the net is heard before the stands react
        // Twierdza Reymonta: a goal for the visitors silences the stadium
        if (isRivalGoalSilence(evt.team)) this.playRivalGoalSilence();
        else this.playCheer();
        break;
      case 'halftime':
        this.playWhistle('halftime');
        break;
      case 'fulltime':
        this.playWhistle('fulltime');
        break;
      default:
        break;
    }
  }

  dispose() {
    this.disposed = true;
    this._setHum(0);
    this.stopAmbient();
    this._stopStorm(0.05);
    this._unbindUnlockListeners();
    this.buffers.clear();
    this.htmlPool.clear();
    if (this.ctx) {
      try {
        this.ctx.close().catch(() => {});
      } catch {}
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
