// ROZWAŁKA's match music: public/assets/audio/mayhem_music.mp3 + mayhem_music.json (loop points), cut from a
// take made with Google Lyria 3.5 (the take and its prompt are in design/muzyka/, which is not in git).
//
//   node scripts/build_mayhem_music.mjs [take.mp3]      (needs ffmpeg on the PATH; FFMPEG=path to another one)
//
// The take is 120 BPM, about two minutes: a build-up, then the full piece. Here:
//   - the loop: LOOP_BARS bars from LOOP_START, the start of bar 23 (a quiet spot 8 ms before its first attack).
//     Bar 54 is the same phrase start again (found by comparing the bars' spectra) and the take keeps its tempo
//     to the sample: the two places' onsets line up at exactly 31 bars. What is before LOOP_START plays once, as
//     the lead-in;
//   - the seam: the last KEEP_SEC before loopEnd are the samples before loopStart (the take fades into them over
//     FADE_SEC), and after loopEnd the file goes on with what follows loopStart. So the sound around loopEnd is
//     the sound around loopStart, also where a browser decodes the MP3 some ms early or late;
//   - loudness to TARGET_LUFS, the rumble under 35 Hz cut.
// The player is src/game/menuMusic.js (MenuMusic with this file, see main.js).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TAKE = path.resolve(process.argv[2] || path.join(ROOT, 'design/muzyka/rozwalka-lyria-take1.mp3'));
const OUT_MP3 = path.join(ROOT, 'public/assets/audio/mayhem_music.mp3');
const OUT_JSON = path.join(ROOT, 'public/assets/audio/mayhem_music.json');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';

const SR = 44100;
const BPM = 120;
const BAR = (60 / BPM) * 4;
const LOOP_START = 46.064; // s in the take
const LOOP_BARS = 31;
const KEEP_SEC = 0.06; // before loopEnd: this much is the audio before loopStart, sample for sample
const FADE_SEC = 0.04; // and before that the take fades into it
const TAIL_SEC = 1.5; // audio kept after loopEnd
const TARGET_LUFS = -16;

const ff = (args, opts = {}) => spawnSync(FFMPEG, ['-hide_banner', '-nostdin', ...args], { maxBuffer: 1 << 30, ...opts });
const dec = ff(['-i', TAKE, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-']);
if (dec.error || dec.status !== 0) throw new Error(`ffmpeg could not read ${TAKE}: ${dec.error?.message || dec.stderr?.toString().slice(-300)}`);
const pcm = new Float32Array(dec.stdout.buffer.slice(dec.stdout.byteOffset, dec.stdout.byteOffset + Math.floor(dec.stdout.length / 8) * 8));
const from = Math.round(LOOP_START * SR);
const to = from + Math.round(LOOP_BARS * BAR * SR);
if (pcm.length / 2 < to) throw new Error(`${TAKE} is shorter than the loop's end`);

// ---- the file: the take up to the loop's end, the seam, then what follows the loop's start
const keep = Math.round(KEEP_SEC * SR);
const fade = Math.round(FADE_SEC * SR);
const tail = Math.round(TAIL_SEC * SR);
const total = to + tail;
const out = new Float32Array(total * 2);
out.set(pcm.subarray(0, to * 2));
for (let i = 0; i < fade; i++) {
  const w = (i + 1) / fade;
  const a = Math.cos((w * Math.PI) / 2);
  const b = Math.sin((w * Math.PI) / 2);
  const o = (to - keep - fade + i) * 2;
  const p = (from - keep - fade + i) * 2;
  for (let c = 0; c < 2; c++) out[o + c] = pcm[o + c] * a + pcm[p + c] * b;
}
out.set(pcm.subarray((from - keep) * 2, (from + tail) * 2), (to - keep) * 2);
for (let i = 0; i < Math.round(0.03 * SR); i++) {
  const w = i / (0.03 * SR); // no click on the first sample
  out[i * 2] *= w;
  out[i * 2 + 1] *= w;
}

const raw = path.join(os.tmpdir(), `mayhem_music_${process.pid}.f32`);
fs.writeFileSync(raw, Buffer.from(out.buffer, out.byteOffset, out.byteLength));
const input = ['-f', 'f32le', '-ac', '2', '-ar', String(SR), '-i', raw];
const meter = ff([...input, '-af', 'highpass=f=35,ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
const lufs = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/.exec(meter.stderr)?.[1]);
if (!Number.isFinite(lufs)) throw new Error('ffmpeg: no loudness reading');
const gain = TARGET_LUFS - lufs;
const enc = ff(['-y', ...input, '-af', `highpass=f=35,volume=${gain.toFixed(2)}dB`, '-codec:a', 'libmp3lame', '-b:a', '128k', '-ar', String(SR), OUT_MP3], { encoding: 'utf8' });
fs.rmSync(raw, { force: true });
if (enc.status !== 0) throw new Error(`ffmpeg: ${enc.stderr.slice(-400)}`);

const r3 = (v) => Math.round(v * 1000) / 1000;
const cues = {
  source: 'Google Lyria 3.5 (lyria-3.5, Gemini API generateContent); the loop cut by scripts/build_mayhem_music.mjs',
  bpm: BPM,
  loopStart: r3(from / SR),
  loopEnd: r3(to / SR),
  note: `Web Audio loop points in seconds. 0-${r3(from / SR)} s plays once (the build-up and the first phrases), then ${LOOP_BARS} bars loop. The last ${KEEP_SEC * 1000} ms before loopEnd are the audio before loopStart, and the file goes on for ${TAIL_SEC} s after loopEnd with what follows loopStart.`,
};
fs.writeFileSync(OUT_JSON, `${JSON.stringify(cues, null, 2)}\n`);
console.log(`loop ${cues.loopStart} - ${cues.loopEnd} s, take ${lufs.toFixed(1)} LUFS, gain ${gain.toFixed(2)} dB`);
console.log(`${path.relative(ROOT, OUT_MP3)} ${(fs.statSync(OUT_MP3).size / 1024).toFixed(0)} kB, ${(total / SR).toFixed(1)} s`);
