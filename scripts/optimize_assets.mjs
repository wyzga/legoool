#!/usr/bin/env node
/**
 * Shrinks the heavy web assets in public/assets (run after scripts/export_stadium.py or after
 * replacing a music track):
 *   - stadium-night.glb: EXT_meshopt_compression + KHR_mesh_quantization (≈10.8 MB -> ≈2.8 MB).
 *     Skipped when the file is already meshopt-compressed (re-quantizing would only lose precision).
 *     The game loads it through GLTFLoader.setMeshoptDecoder (src/scene/world.js).
 *   - long music loops re-encoded as MP3 at a lower bitrate (same sample rate and length, so the
 *     doping loop points in src/game/audio.js stay sample-exact). Pass --audio to re-encode;
 *     only do it from the original masters, never twice on the same file.
 *
 * Usage: node scripts/optimize_assets.mjs [--audio]
 * Needs: npx (@gltf-transform/cli is fetched on demand), ffmpeg for --audio.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// tmp may sit on another filesystem than the repo: copy instead of rename
const moveFile = (from, to) => {
  fs.copyFileSync(from, to);
  fs.unlinkSync(from);
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'public', 'assets');

function glbExtensions(file) {
  const buf = fs.readFileSync(file);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  return json.extensionsUsed || [];
}

function compressStadium() {
  const file = path.join(ASSETS, 'stadium-night.glb');
  if (glbExtensions(file).includes('EXT_meshopt_compression')) {
    console.log('stadium-night.glb: already meshopt-compressed, skipped');
    return;
  }
  const tmp = path.join(os.tmpdir(), `stadium-meshopt-${process.pid}.glb`);
  const before = fs.statSync(file).size;
  execFileSync(
    'npx',
    [
      '--yes',
      '@gltf-transform/cli@4',
      'meshopt',
      file,
      tmp,
      '--level',
      'medium',
      // 16-bit positions (sub-cm on the largest stand meshes), 12-bit normals (no banding on the
      // glossy brick highlights)
      '--quantize-position',
      '16',
      '--quantize-normal',
      '12',
      '--quantize-texcoord',
      '14',
    ],
    { stdio: 'inherit' }
  );
  moveFile(tmp, file);
  console.log(`stadium-night.glb: ${(before / 1e6).toFixed(2)} MB -> ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
}

const AUDIO_KBPS = { doping: 112, menu_music: 128, anthem: 128 };

function reencodeAudio() {
  for (const [name, kbps] of Object.entries(AUDIO_KBPS)) {
    const file = path.join(ASSETS, 'audio', `${name}.mp3`);
    const tmp = path.join(os.tmpdir(), `${name}-${process.pid}.mp3`);
    const before = fs.statSync(file).size;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-map_metadata', '0', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, '-ar', '44100', tmp]);
    moveFile(tmp, file);
    console.log(`${name}.mp3: ${(before / 1e6).toFixed(2)} MB -> ${(fs.statSync(file).size / 1e6).toFixed(2)} MB (${kbps} kbps)`);
  }
}

compressStadium();
if (process.argv.includes('--audio')) reencodeAudio();
