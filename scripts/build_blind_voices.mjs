/**
 * BLIND FUTBOL's voices from ElevenLabs (src/game/blindAudio.js): the guide's calls behind the goal
 * (blind_guide_lewo / prawo / srodek / strzelaj.mp3) and the "VOY!" of the man closing in (blind_voy_0..3.mp3,
 * four voices). Each take is trimmed of silence and set to one loudness.
 *
 * Usage: ELEVEN_KEY_FILE=<file with the key> node scripts/build_blind_voices.mjs --list
 *        ELEVEN_KEY_FILE=... node scripts/build_blind_voices.mjs --guide <voiceId> --voy <id,id,id,id> [--out dir]
 * Needs: ffmpeg. The key is read from the file (or ELEVENLABS_API_KEY) and is never printed.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1] ?? true;
};
const KEY = (process.env.ELEVEN_KEY_FILE ? readFileSync(process.env.ELEVEN_KEY_FILE, 'utf8') : process.env.ELEVENLABS_API_KEY || '').trim();
if (!KEY) throw new Error('no ElevenLabs key: set ELEVEN_KEY_FILE or ELEVENLABS_API_KEY');
const API = 'https://api.elevenlabs.io';
const MODEL = arg('model', 'eleven_v3');

const GUIDE = { lewo: 'Lewo!', prawo: 'Prawo!', srodek: 'Środek!', strzelaj: 'Strzelaj!' };
const VOY = 'Voy!';

async function call(url, init = {}) {
  const res = await fetch(`${API}${url}`, { ...init, headers: { 'xi-api-key': KEY, ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`${url.split('?')[0]} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res;
}

async function list() {
  const { voices } = await (await call('/v1/voices')).json();
  for (const v of voices) {
    const l = v.labels || {};
    const langs = (v.verified_languages || []).map((x) => x.language);
    console.log([v.voice_id, v.name, v.category, l.gender, l.age, l.accent, l.language, [...new Set(langs)].join('+')].join(' | '));
  }
}

/** One shouted word -> out: trimmed, at -16 LUFS-ish (peak held under 0 dB), mono. */
async function take(text, voice, out, tmp) {
  const body = { text: MODEL === 'eleven_v3' ? `[shouts] ${text}` : text, model_id: MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75 } };
  if (MODEL !== 'eleven_multilingual_v2') body.language_code = 'pl';
  const res = await call(`/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const raw = path.join(tmp, path.basename(out));
  writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
  const trim = 'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.02';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-ac', '1', '-ar', '44100', '-af', `${trim},areverse,${trim},areverse,dynaudnorm=f=150:g=3:p=0.9:m=8,alimiter=limit=0.89:level=false`, '-b:a', '96k', out]);
  const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' }));
  console.log(`${path.basename(out)}  ${secs.toFixed(2)} s  ${statSync(out).size} B`);
}

if (process.argv.includes('--list')) await list();
else {
  const guide = arg('guide');
  const voy = String(arg('voy', '')).split(',').filter(Boolean);
  if (!guide && !voy.length) throw new Error('give --guide <voiceId> and / or --voy <id,id,id,id> (see --list)');
  const outDir = path.resolve(arg('out', path.join(root, 'public/assets/audio')));
  mkdirSync(outDir, { recursive: true });
  const tmp = mkdtempSync(path.join(tmpdir(), 'bfvoice-'));
  try {
    if (guide) for (const [name, text] of Object.entries(GUIDE)) await take(text, guide, path.join(outDir, `blind_guide_${name}.mp3`), tmp);
    for (let i = 0; i < voy.length; i++) await take(VOY, voy[i], path.join(outDir, `blind_voy_${i}.mp3`), tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
