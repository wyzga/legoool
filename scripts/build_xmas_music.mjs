// The soundtrack of the ŚWIĄTECZNA SCENA (src/scene/xmas/): "Cicha noc" (F. X. Gruber, 1818: public domain) played
// by instruments synthesised here, with every flare, rocket, comet and fountain of xmasScore.js at its second, so a
// bang is always the burst on the screen. Change the score -> run this again.
//
//   node scripts/build_xmas_music.mjs            -> public/assets/audio/xmas_music.mp3   (needs ffmpeg)
//
// Not a sample of any recording: the only recorded sounds are the game's own roar of the Smoczyca and its crowd.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { BURSTS, COMETS, DRAGON_FLIGHT, FILM_END, FOUNTAINS, SHOTS, SKY, flares, seeded } from '../src/scene/xmas/xmasScore.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO = path.join(ROOT, 'public/assets/audio');
const OUT = process.argv[2] || path.join(AUDIO, 'xmas_music.mp3');
const SR = 44100;
const N = Math.ceil((FILM_END + 0.3) * SR);
const TAU = Math.PI * 2;
const rnd = seeded(2412);
const bus = () => [new Float32Array(N), new Float32Array(N)];
const music = bus(); // goes to the hall in full
const fx = bus(); // the open air: a little of it
const dry = bus();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const freq = (m) => 440 * 2 ** ((m - 69) / 12);

/** Add a voice: fn(seconds since it began, i) -> sample. */
function voice(to, at, dur, gain, pan, fn) {
  const i0 = Math.max(0, Math.round(at * SR));
  const i1 = Math.min(N, Math.round((at + dur) * SR));
  const l = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = i0; i < i1; i++) {
    const v = fn(i / SR - at, i - i0);
    to[0][i] += v * l;
    to[1][i] += v * r;
  }
}
const ar = (t, a, dur, rel) => (t < a ? t / a : 1) * (t > dur ? Math.max(0, 1 - (t - dur) / rel) : 1);
const soft = (x) => x * x * (3 - 2 * x);

// ---- instruments -------------------------------------------------------------------------------
function musicBox(at, midi, vel = 1, pan = 0) {
  const f = freq(midi);
  const P = [[1, 1, 1.5], [2.002, 0.28, 0.9], [3.01, 0.2, 0.55], [5.43, 0.1, 0.22], [8.9, 0.05, 0.08]];
  voice(music, at, 3.2, 0.17 * vel, pan, (t) => {
    let v = 0;
    for (const [k, a, d] of P) if (f * k < 15000) v += a * Math.sin(TAU * f * k * t) * Math.exp(-t / d);
    return v * Math.min(1, t * 900);
  });
}
/** Additive held tone: partials' levels from bright(k, t). */
function held(at, dur, midi, gain, pan, { attack, release, bright, detune = [0], vib = 0 }) {
  const f = freq(midi);
  const K = Math.min(16, Math.floor(9000 / f));
  for (const d of detune) {
    const ph = Array.from({ length: K }, () => rnd() * TAU);
    const ff = f * 2 ** (d / 1200);
    const lv = new Float64Array(K);
    let w = 0;
    const vr = 4.9 + rnd() * 0.7;
    voice(music, at, dur + release, gain / detune.length, clamp(pan + d * 0.02, -0.9, 0.9), (t, i) => {
      if (i % 64 === 0) for (let k = 0; k < K; k++) lv[k] = bright(k + 1, t, ff);
      w += (ff / SR) * (1 + vib * Math.sin(TAU * vr * t) * Math.min(1, t * 1.5));
      let v = 0;
      for (let k = 0; k < K; k++) v += lv[k] * Math.sin(TAU * w * (k + 1) + ph[k]);
      return v * soft(clamp(ar(t, attack, dur, release), 0, 1));
    });
  }
}
const strings = (at, dur, m, g, pan = 0) => held(at, dur, m, 0.13 * g, pan, { attack: Math.min(0.32, dur * 0.4), release: 0.5, detune: [-7, 0, 6], vib: 0.0028, bright: (k) => (k < 3 ? 1 : 0.9) / k ** 1.35 });
const pad = (at, dur, m, g, pan = 0) => held(at, dur, m, 0.055 * g, pan, { attack: 0.9, release: 1.2, detune: [-6, 5], vib: 0.0015, bright: (k) => 1 / k ** 2.3 });
const brass = (at, dur, m, g, pan = 0) => held(at, dur, m, 0.14 * g, pan, { attack: 0.07, release: 0.3, detune: [-3, 3], vib: 0.0016, bright: (k, t) => Math.exp(-(k - 1) / (1.6 + 3.2 * Math.min(1, t * 5) * g)) });
const choir = (at, dur, m, g, pan = 0) =>
  held(at, dur, m, 0.3 * g, pan, {
    attack: 0.35, release: 0.7, detune: [-11, -3, 4, 10], vib: 0.004,
    bright: (k, t, f) => (0.1 + Math.exp(-(((f * k - 760) / 260) ** 2)) + 0.6 * Math.exp(-(((f * k - 1150) / 240) ** 2)) + 0.22 * Math.exp(-(((f * k - 2800) / 420) ** 2)) + (k === 1 ? 0.35 : 0)) * 0.42,
  });
const bass = (at, dur, m, g) => held(at, dur, m, 0.2 * g, 0, { attack: 0.08, release: 0.4, detune: [-3, 3], bright: (k) => 1 / k ** 1.9 });
function timpani(at, midi, g = 1) {
  const f = freq(midi);
  let w = 0;
  voice(music, at, 2.6, 0.5 * g, 0, (t) => {
    w += (f * (1 + 0.05 * Math.exp(-t * 22))) / SR;
    return (Math.sin(TAU * w) * Math.exp(-t * 2) + 0.5 * Math.sin(TAU * w * 1.504) * Math.exp(-t * 3.4) + 0.28 * Math.sin(TAU * w * 1.99) * Math.exp(-t * 4.4) + (rnd() * 2 - 1) * 0.25 * Math.exp(-t * 60)) * Math.min(1, t * 700);
  });
}
/** Sleigh bells: a shake of little metal partials. */
function sleigh(at, g = 1) {
  for (const f of [5210, 6180, 7340, 8630, 9920]) {
    const q = rnd() * TAU;
    voice(music, at + rnd() * 0.012, 0.16, 0.0135 * g, rnd() - 0.5, (t) => Math.sin(TAU * f * t + q) * Math.exp(-t * 30) * Math.min(1, t * 400));
  }
}
function cymbal(at, g, swell = 0) {
  let a = 0;
  let b = 0;
  voice(music, at - swell, swell + 3, 0.12 * g, 0.15, (t) => {
    const x = rnd() * 2 - 1;
    a += 0.35 * (x - a);
    b = x - a; // (the high part of the noise)
    return b * (t < swell ? (t / swell) ** 3 * 0.8 : Math.exp(-(t - swell) * 1.7));
  });
}

// ---- the carol: a bar = 3 s, an eighth = 0.5 s, bar 1 at 3 s -------------------------------------
const E8 = 0.5;
const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69, B4 = 71, C5 = 72, D5 = 74, E5 = 76, F5 = 77;
const sil = [[G4, 1.5], [A4, 0.5], [G4, 1], [E4, 3]];
const all = [[A4, 2], [A4, 1], [C5, 1.5], [B4, 0.5], [A4, 1]];
const TUNE = [sil, sil, [[D5, 2], [D5, 1], [B4, 3]], [[C5, 2], [C5, 1], [G4, 3]], all, sil, all, sil,
  [[D5, 2], [D5, 1], [F5, 1.5], [D5, 0.5], [B4, 1]], [[C5, 3], [E5, 3]], [[C5, 1.5], [G4, 0.5], [E4, 1], [G4, 1.5], [F4, 0.5], [D4, 1]], [[C4, 6]]];
const C = [48, 60, 64, 67], G7 = [43, 59, 62, 65], F = [41, 60, 65, 69];
const HARM = [[C], [C], [G7], [C], [F], [C], [F], [C], [G7], [C], [C, G7], [C]];
const barAt = (m) => 3 * (m + 1);
const tune = (m, fn) => {
  let t = barAt(m);
  for (const [n, d] of TUNE[m]) {
    fn(t, n, d * E8);
    t += d * E8;
  }
};
TUNE.forEach((_, m) => {
  const t0 = barAt(m);
  const H = HARM[m];
  const at = (e) => H[Math.min(H.length - 1, Math.floor((e / 6) * H.length))];
  const big = m >= 6 && m <= 10;
  const lift = m < 6 ? 0 : [1, 0.85, 1.2, 1.15, 0.85][m - 6] || 0;
  // the music box: alone at first, over the strings later
  if (m < 6 || m === 11) tune(m, (t, n) => musicBox(t, n + 12, m < 2 ? 0.62 : m < 4 ? 0.68 : 0.72, 0.1));
  for (let e = 0; e < 6; e++) {
    const h = at(e);
    if (m >= 1 && m < 11) musicBox(t0 + e * E8, h[[1, 2, 3, 2, 3, 2][e]] + 12, m < 4 ? 0.3 : 0.2, e % 2 ? 0.45 : -0.45);
    if (m >= 4 && m < 11) for (const [d, g] of [[0, e % 3 ? 0.7 : 1.2], [0.25, 0.45]]) sleigh(t0 + e * E8 + d, g * (big ? 1.2 : 0.8));
  }
  H.forEach((h, i) => {
    const d = 3 / H.length;
    const t = t0 + i * d;
    h.slice(1).forEach((n, q) => pad(t, d, n, m < 2 ? 0.55 : 0.85, (q - 1) * 0.5));
    if (m >= 2) bass(t, d * 0.96, h[0], m < 4 ? 0.45 : big ? 1.05 : 0.7);
    if (m >= 4 && m < 11) h.slice(1).forEach((n, q) => strings(t, d * 0.98, n, big ? 0.62 : 0.45, (q - 1) * 0.6));
    if (big) h.slice(1).forEach((n, q) => choir(t, d * 0.97, n, 0.6 * lift, (q - 1) * 0.5));
  });
  if (m >= 4 && m < 11) tune(m, (t, n, d) => strings(t, d * 0.97, n, 0.95, -0.25));
  if (big) {
    tune(m, (t, n, d) => {
      strings(t, d * 0.97, n + 12, 0.6 * lift, -0.35);
      brass(t, d * 0.92, n - 12, 0.75 * lift, 0.3);
      brass(t, d * 0.92, n, 0.7 * lift, 0.15);
      choir(t, d * 0.96, n, 0.85 * lift, 0);
    });
    timpani(t0, HARM[m][0][0] - 12 + (HARM[m][0][0] < 45 ? 12 : 0), 0.9 * lift);
    if (m >= 8) timpani(t0 + 1.5, 43, 0.6 * lift);
  }
});
// swells into the two peaks and the last chord
for (const [at, sw, g] of [[21, 1.4, 0.9], [27, 1.5, 1.25], [36.1, 1.3, 1]]) cymbal(at, g, sw);
for (let i = 0; i < 12; i++) timpani(26 + i * 0.083, 43, 0.12 + i * 0.022);
timpani(36.08, 36 + 12, 0.8);
choir(36.05, 2.6, 60, 0.7, -0.3);
choir(36.05, 2.6, 67, 0.6, 0.3);
choir(36.05, 2.6, 76, 0.45, 0);
// the low note before the carol: the dark stadium
for (const [m, g] of [[36, 0.8], [43, 0.5]]) pad(0, 3.4, m, g * 1.4);
// the stars gathering: a run of tiny bells, closer and closer
for (let i = 0; i < 34; i++) {
  const u = i / 34;
  const n = [0, 2, 4, 7, 9][Math.floor(rnd() * 5)] + 84 + 12 * Math.floor(rnd() * 2) * (u > 0.3 ? 1 : 0);
  musicBox(SKY.AT + 0.35 + (SKY.GATHER - SKY.AT - 0.35) * u ** 0.8, n, 0.16 + 0.12 * rnd(), rnd() * 1.4 - 0.7);
}
// under the wishes: the carol's last line once more, the box alone, with a long quiet pad
const last = [[39, TUNE[9]], [42, TUNE[10]], [45, TUNE[11]]];
for (const [t0, notes] of last) {
  let t = t0;
  for (const [n, d] of notes) {
    musicBox(t, n + 12, 0.85, 0.08);
    t += d * E8;
  }
}
[[39, C], [42, C], [43.5, G7], [45, C]].forEach(([t, h], i) => {
  h.slice(1).forEach((n, q) => pad(t, i === 1 || i === 2 ? 1.5 : 2.6, n, 0.6, (q - 1) * 0.5));
  musicBox(t, h[0] + 12, 0.4, -0.3);
});
[60, 64, 67, 72, 76, 84].forEach((n, i) => musicBox(45.05 + i * 0.13, n + 12, 0.42, i * 0.2 - 0.5));

// ---- the fire ----------------------------------------------------------------------------------
/** Noise through a band (two one-pole filters whose cut-offs may move): env(t), lo(t), hi(t) in Hz. */
function noise(to, at, dur, gain, pan, env, lo, hi) {
  let a = 0, a2 = 0, b = 0, ka = 0, kb = 0;
  voice(to, at, dur, gain, pan, (t, i) => {
    if (i % 32 === 0) {
      ka = 1 - Math.exp((-TAU * hi(t)) / SR);
      kb = 1 - Math.exp((-TAU * lo(t)) / SR);
    }
    a += ka * (rnd() * 2 - 1 - a);
    a2 += ka * (a - a2);
    b += kb * (a2 - b);
    return (a2 - b) * env(t);
  });
}
const crack = (at, g, pan, f = 3200) => noise(fx, at, 0.05, g, pan, (t) => Math.exp(-t * 130), () => f * 0.5, () => f * 2);
for (const f of flares()) if (rnd() < (f.star ? 0.5 : 0.22)) noise(fx, f.at + 0.02, 0.7, 0.05 + 0.05 * rnd(), clamp(f.z / 40, -0.8, 0.8), (t) => Math.min(1, t * 90) * Math.exp(-t * 5), () => 1400, () => 7500);
noise(fx, 0.3, 36, 0.085, 0, (t) => Math.min(1, t / 1.5) * (0.75 + 0.25 * Math.sin(t * 7.3) * Math.sin(t * 3.1)) * (t > 33 ? (36 - t) / 3 : 1), () => 1700, () => 6500);
noise(dry, 0, FILM_END, 0.14, 0, (t) => Math.min(1, t / 0.6) * (0.55 + 0.45 * Math.sin(t * 0.6 + 1)) * clamp((FILM_END - t) / 2, 0, 1), () => 90, () => 420); // wind
for (const b of BURSTS) {
  const quiet = b.t > 40 ? 0.16 : b.t < 10 ? 0.2 : b.t > 25 && b.t < 27 ? 0.55 : 1;
  const g = quiet * clamp(b.size, 0.6, 1.9);
  const pan = clamp((b.t > 27 && b.t < 30 ? -b.x : b.z) / 45, -0.7, 0.7);
  const at = b.t + 0.03;
  let w = 0;
  voice(fx, at, 1.3, 0.62 * g, pan * 0.4, (t) => {
    w += (38 + 62 * Math.exp(-t * 13)) / SR;
    return Math.sin(TAU * w) * Math.exp(-t * 4.2) * Math.min(1, t * 500);
  });
  noise(fx, at, 1.8, 1.5 * g, pan, (t) => Math.min(1, t * 900) * (Math.exp(-t * 11) + 0.16 * Math.exp(-t * 2.4)), () => 60, (t) => 300 + 3400 * Math.exp(-t * 16));
  crack(at, 0.75 * g, pan, 2600);
  if (b.kind === 'crackle' || b.kind === 'willow') {
    const n = b.kind === 'crackle' ? 90 : 34;
    for (let i = 0; i < n; i++) crack(at + 0.35 + rnd() ** 0.8 * 1.25, (0.1 + 0.22 * rnd()) * quiet, clamp(pan + rnd() - 0.5, -0.9, 0.9), 2600 + 3400 * rnd());
  }
  // the rocket going up
  if (b.t > 20 && b.t < 37 && b.y > 40) noise(fx, b.t - 0.75, 0.76, 0.12 * quiet, pan, (t) => (t / 0.75) ** 2, () => 900, (t) => 1800 + 2600 * (t / 0.75));
}
for (const c of COMETS) {
  const pan = clamp((c.t < 30 ? -c.vx * 3 : c.t < 34 ? -c.x : 0) / 45, -0.6, 0.6);
  noise(fx, c.t, 0.6, 0.85 * c.w, pan, (t) => Math.min(1, t * 700) * Math.exp(-t * 12), () => 50, () => 900);
  noise(fx, c.t, c.dur + 0.6, 0.23 * c.w, pan, (t) => Math.min(1, t * 9) * Math.exp(-t * 1.5), () => 700, (t) => 2200 + 3600 * Math.min(1, t / c.dur));
}
for (const f of FOUNTAINS) noise(fx, f.from, 5.5, 0.085, clamp(f.z / 22, -0.7, 0.7), (t) => Math.min(1, t * 6) * (t > 3 ? Math.max(0, 1 - (t - 3) / 2.5) : 1), () => 1100, () => 6000);

// ---- the game's own recordings: the Smoczyca, the stands -------------------------------------------
function recorded(file, at, gain, { from = 0, dur = 10, fadeIn = 0.02, fadeOut = 0.4, to = fx } = {}) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(from), '-t', String(dur), '-i', path.join(AUDIO, file), '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'], { maxBuffer: 1 << 28 });
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3)));
  const n = x.length / 2;
  const i0 = Math.round(at * SR);
  for (let i = 0; i < n && i0 + i < N; i++) {
    const t = i / SR;
    const g = gain * Math.min(1, t / fadeIn) * clamp((n / SR - t) / fadeOut, 0, 1);
    to[0][i0 + i] += x[i * 2] * g;
    to[1][i0 + i] += x[i * 2 + 1] * g;
  }
}
recorded('dragon_roar.mp3', DRAGON_FLIGHT.ROAR, 0.46, { dur: 3.2, fadeOut: 1.4 });
for (let t = DRAGON_FLIGHT.FROM + 0.5; t < DRAGON_FLIGHT.TO; t += DRAGON_FLIGHT.BEAT) noise(fx, t, 0.6, 0.3 * (0.3 + (t - DRAGON_FLIGHT.FROM) / 3), 0.2, (s) => Math.sin(clamp(s / 0.6, 0, 1) * Math.PI) ** 2, () => 70, () => 420);
noise(fx, DRAGON_FLIGHT.FIRE[0], 1.6, 0.4, 0.3, (t) => Math.min(1, t * 5) * clamp((1.6 - t) / 0.5, 0, 1), () => 120, () => 1500);
recorded('cheer.mp3', 21.1, 0.2, { fadeIn: 0.5, dur: 4, fadeOut: 2 });
recorded('cheer.mp3', 27.2, 0.24, { fadeIn: 0.4, dur: 5, fadeOut: 2.5 });
recorded('cheer.mp3', 36.2, 0.26, { fadeIn: 0.3, dur: 5, fadeOut: 3 });

// ---- the hall ------------------------------------------------------------------------------------
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const a = ((inv ? 1 : -1) * TAU) / len;
    const cs = new Float64Array(half);
    const sn = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      cs[k] = Math.cos(a * k);
      sn[k] = Math.sin(a * k);
    }
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < half; k++) {
        const p = i + k;
        const q = p + half;
        const xr = re[q] * cs[k] - im[q] * sn[k];
        const xi = re[q] * sn[k] + im[q] * cs[k];
        re[q] = re[p] - xr;
        im[q] = im[p] - xi;
        re[p] += xr;
        im[p] += xi;
      }
  }
}
const SIZE = 1 << 22;
const mix = [0, 1].map((ch) => {
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  for (let i = 0; i < N; i++) re[i] = music[ch][i] * 0.42 + fx[ch][i] * 0.3;
  // the hall's answer: noise dying out in 2.8 s, its top first, 22 ms after the sound
  let lp = 0;
  const hall = Math.round(3 * SR);
  let pow = 0;
  for (let i = 0; i < hall; i++) {
    const t = i / SR;
    const k = 0.12 + 0.55 * Math.exp(-t * 1.9);
    lp += k * (rnd() * 2 - 1 - lp);
    const v = lp * Math.exp(-t * 2.4) * Math.min(1, t * 60);
    im[i + 970] = v; // (both real: one transform does the two)
    pow += v * v;
  }
  const kn = 1 / Math.sqrt(pow);
  for (let i = 0; i < hall + 970; i++) im[i] *= kn;
  fft(re, im, false);
  const R = new Float64Array(SIZE);
  const I = new Float64Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    const j = (SIZE - i) & (SIZE - 1);
    const ar1 = (re[i] + re[j]) / 2, ai1 = (im[i] - im[j]) / 2;
    const br = (im[i] + im[j]) / 2, bi = (re[j] - re[i]) / 2;
    R[i] = ar1 * br - ai1 * bi;
    I[i] = ar1 * bi + ai1 * br;
  }
  fft(R, I, true);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = music[ch][i] * 0.8 + fx[ch][i] * 0.62 + dry[ch][i] + (R[i] / SIZE) * 0.9;
  return out;
});

// ---- the master: a slow limiter, both channels together, then the file ----------------------------
const DRIVE = Number(process.env.XM_DRIVE || 1.2);
const pcm = Buffer.alloc(N * 8);
const look = Math.round(0.006 * SR);
const peak = new Float32Array(N);
for (let i = 0; i < N; i++) peak[i] = Math.max(Math.abs(mix[0][i]), Math.abs(mix[1][i])) * DRIVE;
let g = 1;
let worst = 1;
for (let i = 0; i < N; i++) {
  let need = 1;
  for (let k = 0; k <= look; k += 6) if (i + k < N && peak[i + k] > 0.86) need = Math.min(need, 0.86 / peak[i + k]);
  g = need < g ? g + (need - g) * 0.03 : g + (need - g) * 0.00005;
  worst = Math.min(worst, g);
  const end = clamp((FILM_END - i / SR) / 1.4, 0, 1);
  for (const ch of [0, 1]) pcm.writeFloatLE(Math.tanh(mix[ch][i] * DRIVE * g) * end, (i * 2 + ch) * 4);
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', '-', '-codec:a', 'libmp3lame', '-b:a', '144k', '-map_metadata', '-1', OUT], { input: pcm, maxBuffer: 1 << 28 });
console.log(`${path.relative(ROOT, OUT)}: ${(N / SR).toFixed(1)} s, the limiter at most ${(20 * Math.log10(worst)).toFixed(1)} dB`);
