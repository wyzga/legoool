#!/usr/bin/env node
/**
 * Key art candidates for "WISŁA LEGOOOL!" generated with Google's Nano Banana
 * (Gemini image) models, guided by reference images from our own pipeline:
 *   - the Blender hero render (scripts/render_keyart.py output) for pose/composition
 *   - Rodado's in-game portrait + kit/face textures (public/assets/...)
 *   - an in-game stadium screenshot for the stadium look
 *
 * API key: never hard-coded. Set GEMINI_API_KEY, or GEMINI_API_KEY_FILE=<path
 * to a file containing the key>. Tries the Gemini API first
 * (generativelanguage.googleapis.com, x-goog-api-key), then Vertex AI express.
 *
 * Usage:
 *   node scripts/generate_keyart_nanobanana.mjs --format wide --variants 3 \
 *        --out <dir> --render <blender_render.png> [--stadium <shot.png>] \
 *        [--model gemini-3-pro-image] [--size 2K]
 *
 * Edit/outpaint mode: --edit <image> --instruction "..." [--aspect 4:5]
 *
 * How the shipped files in public/assets/keyart were made (2026-11-28):
 *   base   = --format wide output of gemini-3-pro-image (picked by the user)
 *   clean  = --edit base: remove the ghost HUD scorebug; only that band
 *            (x 0-1345, y 815-965 of 2752x1536, feathered) was merged back
 *            onto the original with ffmpeg maskedmerge, rest pixel-identical
 *   wide   = clean scaled to 1920x1080 -> keyart-wide.webp (q85) / .jpg
 *   mobile = clean crop x1000-2752 scaled to 1080 wide on a grey 1080x1350
 *            canvas (y=310) -> --edit outpaint (4:5) -> original pixels merged
 *            back over the middle -> keyart-wide-mobile.webp
 *   cover  = clean crop x700-2752 at 1080 wide on a 1080x1080 canvas (y=272)
 *            -> --edit outpaint (1:1) -> original merged back, then dark
 *            radial scrim + real crest (public/assets/brand/wisla-crest.svg
 *            rasterised with headless Chrome) + logo with blurred drop shadows
 *   presentation = wide + the same scrim/crest/logo overlay, upper-left
 *
 * 2026-11-29: the game was renamed to "HEJ WISŁA GOOOL!". The logo below was
 *   replaced by public/assets/brand/logo-hej-wisla-gooool.{png,webp}; cover and
 *   presentation were recomposited from the clean bases with the new logo.
 *
 * Old logo (public/assets/brand/logo-wisla-legoool.{png,webp}, removed):
 *   --logo C --tag _r2 (style C = studded banner) -> logo_C_r2_v1, then two
 *   --edit passes making every stud top blank (the model embosses a brand
 *   wordmark on studs otherwise), chroma-keyed off #00FF00 with ffmpeg
 *   chromakey=0x01FD03:0.28:0.06 + despill (mix 0.5, expand 0), cropped
 *   with a 20 px margin, scaled to 1600 wide. Always check the spelling
 *   (Ł, three O's, "!") and zoom on the studs before using a logo output.
 *   The crest is always composited from the SVG, never drawn by the model.
 *
 * Formats: wide (16:9, no text), mobile (4:5, no text), cover (1:1, title),
 *          presentation (16:9, title), cover-clean / presentation-clean
 *          (same compositions but text-free, for compositing our own title).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const format = arg('format', 'wide');
const variants = Number(arg('variants', '2'));
const outDir = arg('out', path.join(ROOT, 'keyart-candidates'));
const model = arg('model', 'gemini-3-pro-image');
const size = arg('size', '2K');
const render = arg('render');
const stadium = arg('stadium');
const tag = arg('tag', '');

function apiKey() {
  // an explicit key file wins over a (possibly stale) GEMINI_API_KEY in the environment
  if (process.env.GEMINI_API_KEY_FILE) return fs.readFileSync(process.env.GEMINI_API_KEY_FILE, 'utf8').trim();
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  throw new Error('Set GEMINI_API_KEY or GEMINI_API_KEY_FILE');
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const img = (file) => ({ inlineData: { mimeType: MIME[path.extname(file).toLowerCase()], data: fs.readFileSync(file).toString('base64') } });

const BASE = `A premium sports video game key art illustration, rendered like a high-end CG game cover.
Subject: a brick-built toy minifigure footballer (classic toy-brick minifigure proportions: cylindrical head with a stud on top, short brown quiff hairpiece, trapezoid torso, C-shaped hands, block legs) in the red Wisła Kraków home kit: deep red shirt with a white star on the chest and the printed sponsor text exactly as on the reference torso texture, white shorts and white socks with red and blue stripes, number 9, name RODADO on the back. Use the reference portrait and textures for his face (confident smirk, light stubble, warm tan skin) and kit — he must look like the same character.
Action: mid-strike — his kicking leg has just swung through the ball, the ball is leaving his boot and flying toward the camera with a motion-blur streak; other arm out for balance, body leaning back, intense focused expression.
Camera: very low at pitch level, wide-angle 20mm lens, slight dutch tilt, dramatic upward perspective, the hero fills the frame.
Ground: the pitch is a green studded toy-brick baseplate with glossy round studs in the foreground, a white tile line.
Explosion: dozens of classic studded toy bricks and plates (2x4, 2x2, 1x2 bricks, small round 1x1 plates) burst up from the turf where the boot strikes, in red, white, navy blue and green, some sharp in mid-ground, a few big blurred ones very close to the lens.
Background: a floodlit night football stadium built from toy bricks (blue and red seat stands, roof trusses with bright floodlights, crowd of minifigure fans), strongly out of focus with creamy bokeh, floodlight bloom and lens glare.
Lighting: cold white floodlight key from behind/above, warm red rim light, strong contrast, glossy ABS plastic with crisp specular highlights. Energetic, cinematic, saturated but clean.
Do not include any brand logos of toy companies or existing video games. Ignore any game UI, name tags, scoreboards or HUD overlays visible in the reference screenshots — the image must contain no interface elements.`;

const FORMATS = {
  wide: {
    aspect: '16:9',
    text: `${BASE}
Composition (16:9 widescreen, used as a full-screen loading screen): put the hero and all the action in the RIGHT 60% of the frame. Keep the LEFT 40% clearly darker and calm — dim, deeply blurred night stands, no bright floodlights and no big bricks there, at most a couple of tiny distant bricks — because a game title and loading bar will be placed there later. Absolutely NO text, no title, no lettering, no logos, no UI.`,
  },
  mobile: {
    aspect: '4:5',
    text: `${BASE}
Composition (4:5 portrait, mobile loading screen): hero centred horizontally, occupying the lower two thirds. Keep the TOP 30% calmer and darker (night sky, floodlight glow, a few distant bricks) for a title placed later. Absolutely NO text, no lettering, no logos, no UI.`,
  },
  cover: {
    aspect: '1:1',
    text: `${BASE}
Composition (1:1 square game box cover): hero in the lower two thirds, slightly right of centre.
Title at the top, as big chunky extruded 3D game-logo lettering in our own style (glossy red letter faces, thick white outline, deep navy extruded back, slight italic slant): the word "WISŁA" smaller on the first line (note the Polish letter Ł — an L with a diagonal stroke) and "LEGOOOL!" big on the second line, with the three O's growing progressively bigger like a shouted goal call. Spell exactly: WISŁA and LEGOOOL! — no other text anywhere.`,
  },
  presentation: {
    aspect: '16:9',
    text: `${BASE}
Composition (16:9 presentation slide): hero and action in the right 60%. On the calmer left side place the title as big chunky extruded 3D game-logo lettering in our own style (glossy red letter faces, thick white outline, deep navy extruded back, slight italic slant): "WISŁA" smaller on the first line (Polish letter Ł — L with a diagonal stroke) and "LEGOOOL!" big on the second line, with the three O's growing progressively bigger like a shouted goal call. Spell exactly: WISŁA and LEGOOOL! — no other text anywhere.`,
  },
};
FORMATS['cover-clean'] = {
  aspect: '1:1',
  text: `${BASE}
Composition (1:1 square game box cover): hero in the lower two thirds, slightly right of centre; keep the top 30% calm and dark (night sky with floodlights) for a title placed later. Absolutely NO text, no lettering, no logos.`,
};

async function call(key, body) {
  const gem = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  let r = await fetch(gem, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
  if (r.status === 401 || r.status === 403) {
    console.log('Gemini API rejected the key (' + r.status + '), trying Vertex AI express');
    const vtx = `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
    r = await fetch(vtx, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }
  const j = await r.json();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${JSON.stringify(j.error || j).slice(0, 400)}`);
  return j;
}

/**
 * Edit mode: --edit <image> --instruction "<text>" [--aspect 4:5]
 * Sends one image + an edit instruction (clean-ups, outpainting a padded
 * canvas). Callers composite only the intended region back onto the original
 * so the hero stays pixel-identical.
 */
async function editMain() {
  const key = apiKey();
  fs.mkdirSync(outDir, { recursive: true });
  const parts = [img(arg('edit')), { text: arg('instruction') }];
  for (let v = 0; v < variants; v++) {
    const t0 = Date.now();
    const gc = { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { imageSize: size } };
    if (arg('aspect')) gc.imageConfig.aspectRatio = arg('aspect');
    try {
      const j = await call(key, { contents: [{ role: 'user', parts }], generationConfig: gc });
      const im = (j.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
      if (!im) { console.log(`[edit v${v}] no image:`, JSON.stringify(j).slice(0, 300)); continue; }
      const ext = im.inlineData.mimeType === 'image/jpeg' ? 'jpg' : 'png';
      const file = path.join(outDir, `nb_edit${tag}_v${v}.${ext}`);
      fs.writeFileSync(file, Buffer.from(im.inlineData.data, 'base64'));
      console.log(`[edit v${v}] ${file} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) {
      console.log(`[edit v${v}] error: ${e.message}`);
    }
  }
}

/**
 * Logo mode: --logo <A|B|C|D> [--ref <key art for colour/mood>]
 * Title logo "WISŁA LEGOOOL!" on a flat chroma-green background (keyed out
 * afterwards with ffmpeg chromakey + despill). Never asks for the club crest
 * (the real crest is a separate overlay) or any existing brand's logo style.
 */
const LOGO_BASE = `Design a video game title LOGO, logo artwork only, centred, nothing else in the image.
The text must read exactly: "WISŁA" (smaller, top line — note the Polish letter Ł: a capital L with a diagonal slash through its stem) and "LEGOOOL!" (big, main line: L-E-G-O-O-O-L followed by an exclamation mark — exactly three O's; spell it letter by letter: L, E, G, O, O, O, L, ! — 8 characters, never "LEGOOL").
Make "LEGOOOL!" dynamic, like a shouted goal call: the three O's grow progressively bigger from left to right.
Colours: Wisła Kraków palette only — red #C8102E, white, navy #0A1F44 (plus black/white for a football if used). No green, no yellow, no gold anywhere in the logo.
Thick navy and white outline around the whole lockup so it stays legible over busy artwork. Glossy moulded plastic sheen, crisp clean edges, high-end 3D game logo rendering, slight perspective tilt rising to the right for energy.
Background: perfectly flat, uniform pure chroma green (#00FF00), no gradient, no shadow on the background, no vignette, no other objects — it will be keyed out.
Do NOT draw any club crest, shield or badge emblem; do NOT imitate the LEGO logo (no red square with white rounded letters and yellow outline) or any existing game logo (no FIFA / EA Sports FC / 2K styles). No other words, no tagline, no trademark symbols.`;
const LOGO_STYLES = {
  A: 'Style A — "brick-built": every letter is custom chunky lettering assembled from studded toy bricks and plates (visible round studs along the top edges of each letter, subtle seams between bricks), red letter faces, white outline, deep navy 3D extrusion. WISŁA in white brick letters on a navy brick-plate strip above.',
  B: 'Style B — "chunky cartoon extrude": fat rounded custom display letters, glossy red faces with a white inner outline and a thick navy outer outline and deep navy extrusion; a row of small round toy-brick studs sits on the top edge of each letter. Replace the LAST O of LEGOOOL with a black-and-white football in motion with a short speed streak.',
  C: 'Style C — "stadium banner": WISŁA in bold white letters on a slanted navy banner made of a long studded toy-brick plate, above; LEGOOOL! huge in red with white and navy outlines, italic forward lean, speed lines behind, the O\'s ballooning with excitement, studs on letter tops.',
  D: 'Style D — "goal explosion": LEGOOOL! bursting toward the viewer with strong perspective, letters slightly staggered and bouncing, small red/white/navy studded bricks flying off the letters, WISŁA in a compact white-on-red block above the first letters, thick navy outline unifying everything.',
};

async function logoMain() {
  const key = apiKey();
  fs.mkdirSync(outDir, { recursive: true });
  const st = arg('logo');
  const parts = [];
  if (arg('ref')) parts.push({ text: 'Colour and mood reference only (the game key art this logo will sit on) — do not copy anything from it into the logo:' }, img(arg('ref')));
  parts.push({ text: `${LOGO_BASE}\n${LOGO_STYLES[st]}` });
  for (let v = 0; v < variants; v++) {
    const t0 = Date.now();
    try {
      const j = await call(key, { contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: arg('aspect', '16:9'), imageSize: size } } });
      const im = (j.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
      if (!im) { console.log(`[logo ${st} v${v}] no image`); continue; }
      const ext = im.inlineData.mimeType === 'image/jpeg' ? 'jpg' : 'png';
      const file = path.join(outDir, `logo_${st}${tag}_v${v}.${ext}`);
      fs.writeFileSync(file, Buffer.from(im.inlineData.data, 'base64'));
      console.log(`[logo ${st} v${v}] ${file} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) {
      console.log(`[logo ${st} v${v}] error: ${e.message}`);
    }
  }
}

async function main() {
  if (arg('edit')) return editMain();
  if (arg('logo')) return logoMain();
  const F = FORMATS[format];
  if (!F) throw new Error(`unknown format ${format}`);
  const key = apiKey();
  fs.mkdirSync(outDir, { recursive: true });
  const parts = [];
  if (render) parts.push({ text: 'Reference 1 — our own 3D render: use it for the pose, camera angle, scene layout, character design, brick style and lighting mood (improve it, keep the character identical):' }, img(render));
  parts.push({ text: 'Reference 2 — the in-game portrait of this exact character (face, hair, kit):' }, img(A('portraits', 'red', '27_9_rodado.webp')));
  parts.push({ text: 'Reference 3 — his torso print (front), face print and leg print textures:' },
    img(A('tex', 'red', 'torso_front_warm_tan.png')), img(A('tex', 'red', 'face_27_rodado.png')), img(A('tex', 'red', 'legs_front_27_rodado.png')));
  if (stadium) parts.push({ text: 'Reference 4 — the game stadium (toy-brick Wisła Kraków stadium with minifigure fans), for the background look only:' }, img(stadium));
  parts.push({ text: F.text });

  for (let v = 0; v < variants; v++) {
    const t0 = Date.now();
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: F.aspect, imageSize: size } },
    };
    try {
      const j = await call(key, body);
      const ps = j.candidates?.[0]?.content?.parts || [];
      const im = ps.find((p) => p.inlineData || p.inline_data);
      if (!im) {
        console.log(`[${format} v${v}] no image:`, JSON.stringify(j).slice(0, 300));
        continue;
      }
      const d = im.inlineData || im.inline_data;
      const ext = d.mimeType === 'image/jpeg' ? 'jpg' : 'png';
      const file = path.join(outDir, `nb_${format}${tag}_${model}_v${v}.${ext}`);
      fs.writeFileSync(file, Buffer.from(d.data, 'base64'));
      console.log(`[${format} v${v}] ${file} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) {
      console.log(`[${format} v${v}] error: ${e.message}`);
    }
  }
}

main();
