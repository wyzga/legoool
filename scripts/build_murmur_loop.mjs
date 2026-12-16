#!/usr/bin/env node
/**
 * POWROTY 1979: builds public/assets/audio/murmur.mp3, the old stands' murmur as a seamless loop, from
 * public/assets/audio/ambient.mp3 (20 s: murmur, a swell at 3-7 s, its long decay, a fade to silence in the last
 * 0.7 s - looped as it was, the bowl went quiet every 20 s and the same swell came back every time).
 *
 *   1. two stretches without the swell and the fade-out: 0.0-2.85 s and 8.0-19.15 s;
 *   2. each flattened to one steady level (a gain riding a smoothed 50 ms RMS: the decay of the swell is gone);
 *   3. joined with an equal-power crossfade, and the end crossfaded into the start (a seamless loop);
 *   4. scaled to LOUDNESS (LUFS), written with 0.1 s of wrap-around padding at both ends (as doping.mp3: hides
 *      the MP3 encoder delay), MP3 128 kbps.
 *
 * Prints the loop length for MURMUR_LOOP_LENGTH in src/game/audio.js.
 * Usage: node scripts/build_murmur_loop.mjs        Needs: ffmpeg.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'public/assets/audio/ambient.mp3');
const OUT = path.join(ROOT, 'public/assets/audio/murmur.mp3');
const SR = 44100;
const PIECES = [
  [0.0, 2.85],
  [8.0, 19.15],
];
const JOIN = 0.8; // crossfade between the pieces (s)
const WRAP = 1.6; // crossfade of the end into the start (s)
const PAD = 0.1; // wrap-around padding (s), = MURMUR_LOOP_START
const LOUDNESS = -19.5; // LUFS (ambient.mp3 -17.2 with its swell, doping.mp3 -18.9)

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-'));
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);

// decode: interleaved stereo float
ff('-i', SRC, '-ac', '2', '-ar', String(SR), '-f', 'f32le', path.join(tmp, 'src.raw'));
const raw = fs.readFileSync(path.join(tmp, 'src.raw'));
const src = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
const frames = src.length / 2;

/** One stretch [a, b) s as [L, R] arrays, flattened to `target` RMS. */
function piece(a, b, target) {
  const i0 = Math.round(a * SR);
  const n = Math.min(frames, Math.round(b * SR)) - i0;
  const ch = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    ch[0][i] = src[(i0 + i) * 2];
    ch[1][i] = src[(i0 + i) * 2 + 1];
  }
  const hop = Math.round(SR * 0.05);
  const rms = [];
  for (let s = 0; s < n; s += hop) {
    let e = 0;
    let c = 0;
    for (let i = s; i < Math.min(n, s + hop); i++, c++) e += (ch[0][i] ** 2 + ch[1][i] ** 2) / 2;
    rms.push(Math.sqrt(e / Math.max(1, c)));
  }
  // centred smoothing over ~0.8 s (in energy), then the gain that brings it to the target
  const half = 8;
  const gain = rms.map((_, k) => {
    let e = 0;
    let c = 0;
    for (let j = Math.max(0, k - half); j <= Math.min(rms.length - 1, k + half); j++, c++) e += rms[j] ** 2;
    return Math.min(3, Math.max(0.3, target / Math.sqrt(e / c)));
  });
  for (let i = 0; i < n; i++) {
    const f = i / hop - 0.5;
    const k = Math.max(0, Math.min(gain.length - 1, Math.floor(f)));
    const k1 = Math.min(gain.length - 1, k + 1);
    const t = Math.max(0, Math.min(1, f - k));
    const g = gain[k] * (1 - t) + gain[k1] * t;
    ch[0][i] *= g;
    ch[1][i] *= g;
  }
  return ch;
}

/** a then b, the last `sec` of a crossfaded (equal power) into the first `sec` of b. */
function join(a, b, sec) {
  const x = Math.round(sec * SR);
  const n = a[0].length + b[0].length - x;
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 2; c++) {
    out[c].set(a[c].subarray(0, a[c].length - x), 0);
    for (let i = 0; i < x; i++) {
      const t = (i + 0.5) / x;
      out[c][a[c].length - x + i] = a[c][a[c].length - x + i] * Math.cos((t * Math.PI) / 2) + b[c][i] * Math.sin((t * Math.PI) / 2);
    }
    out[c].set(b[c].subarray(x), a[c].length);
  }
  return out;
}

/** A seamless loop: drop the first `sec`, crossfade them over the end (the end runs on into the start). */
function loop(s, sec) {
  const x = Math.round(sec * SR);
  const n = s[0].length - x;
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 2; c++) {
    for (let i = 0; i < n; i++) {
      const v = s[c][x + i];
      const j = i - (n - x); // inside the closing crossfade
      if (j < 0) out[c][i] = v;
      else {
        const t = (j + 0.5) / x;
        out[c][i] = v * Math.cos((t * Math.PI) / 2) + s[c][j] * Math.sin((t * Math.PI) / 2);
      }
    }
  }
  return out;
}

// the target level: the quiet murmur at the start of the recording
const target = (() => {
  let e = 0;
  const n = Math.round(2.85 * SR);
  for (let i = 0; i < n; i++) e += (src[i * 2] ** 2 + src[i * 2 + 1] ** 2) / 2;
  return Math.sqrt(e / n);
})();
const pieces = PIECES.map(([a, b]) => piece(a, b, target));
const body = loop(pieces.slice(1).reduce((acc, p) => join(acc, p, JOIN), pieces[0]), WRAP);
const n = body[0].length;

/** Frames [from, to) of the loop (wrapping round it), interleaved, scaled by gain. */
const writeRaw = (file, ch, from, to, gain = 1) => {
  const out = new Float32Array((to - from) * 2);
  for (let i = from; i < to; i++) {
    const k = ((i % n) + n) % n;
    out[(i - from) * 2] = ch[0][k] * gain;
    out[(i - from) * 2 + 1] = ch[1][k] * gain;
  }
  fs.writeFileSync(file, Buffer.from(out.buffer));
};

// loudness of the loop as it is, then the gain to LOUDNESS
writeRaw(path.join(tmp, 'loop.raw'), body, 0, n);
const meterOut = spawnSync('ffmpeg', ['-hide_banner', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', path.join(tmp, 'loop.raw'), '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const reading = /Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(meterOut || '');
if (!reading) throw new Error('no loudness reading from ffmpeg');
const measured = Number(reading[1]);
const gain = 10 ** ((LOUDNESS - measured) / 20);
let peak = 0;
for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(body[c][i] * gain));
if (peak > 0.97) throw new Error(`peak ${peak.toFixed(3)} after the gain`);

const pad = Math.round(PAD * SR);
writeRaw(path.join(tmp, 'padded.raw'), body, -pad, n + pad, gain);
ff('-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', path.join(tmp, 'padded.raw'), '-c:a', 'libmp3lame', '-b:a', '128k', OUT);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`murmur.mp3: loop ${n} samples = ${(n / SR).toFixed(6)} s, measured ${measured} LUFS -> ${LOUDNESS}, peak ${peak.toFixed(3)}`);
