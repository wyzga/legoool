#!/usr/bin/env node
/**
 * Illustrated key art plates for "HEJ WISŁA GOOOL!" with Nano Banana Pro (Gemini image API),
 * guided by reference renders of our own "Klocuch" figure. The plates are text-free: the real
 * logo, crest and copy are composited afterwards by build.mjs --plates <dir> (compose.mjs).
 *
 * API key: never hard-coded and never printed. Read from GEMINI_API_KEY, or put it in a file and pass its path in
 * GEMINI_API_KEY_FILE (or --key-file <path>). It is sent only in the x-goog-api-key header.
 *
 * Usage:
 *   GEMINI_API_KEY_FILE=<key file> node scripts/keyart/generate_nanobanana.mjs \
 *     --scene kick|celebrate --format wide|mobile|square|portrait --refs <dir> --out <dir> \
 *     [--variants 2] [--tag t] [--note "extra direction"] [--mood <blurred composition sketch>] \
 *     [--model gemini-3-pro-image-preview] [--size 2K]
 *   Edit pass on one output: --edit <image> --instruction "<text>" [--aspect 16:9] [--with-refs]
 *
 * --refs <dir> holds the Klocuch reference renders (rendered from the game's figure, Rodado #9):
 *   ref_q34.png ref_face.png ref_kick.png ref_back.png ref_hands.png ref_front.png
 *   ref_stadium.png (engine stadium shot, no HUD) ref_fans.png (crowd close-up, no HUD)
 * Every run writes <name>.json next to the image (prompt + reference list, no key).
 *
 * The character must stay a Klocuch, never drift towards a cylinder-headed construction-toy figurine: wide rounded
 * cube head with NO stud on top, solid hair block, rounded shoulder pads, straight rectangular
 * torso, mitten hands with a thumb (no C-shaped hands), stocky legs with a knee. Reject outputs
 * that break this (check the head top and the hands first).
 */
import fs from "node:fs";
import path from "node:path";

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : def;
}
const has = (name) => process.argv.includes(`--${name}`);

const model = arg("model", "gemini-3-pro-image-preview");
const size = arg("size", "2K");
const outDir = path.resolve(arg("out", "keyart-nb"));
const refsDir = arg("refs") && path.resolve(arg("refs"));
const variants = Number(arg("variants", "2"));
const tag = arg("tag", "");

function apiKey() {
  const file = arg("key-file") || process.env.GEMINI_API_KEY_FILE;
  if (!file && process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  if (!file) throw new Error("Set GEMINI_API_KEY_FILE=<path to a file with the key> (or --key-file, or GEMINI_API_KEY)");
  return fs.readFileSync(file, "utf8").trim();
}

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
const img = (file) => ({ inlineData: { mimeType: MIME[path.extname(file).toLowerCase()], data: fs.readFileSync(file).toString("base64") } });

// ---------------------------------------------------------------- prompt blocks
const CHARACTER = `THE HERO is the exact 3D character shown in the character reference renders A-F ("Klocuch", Rodado #9). Re-use that model as if it were the same 3D asset placed in a new shot: identical head, hair, body, hands, legs, kit and face print. Only the pose, camera and lighting change. He is a smooth stylized cartoon vinyl figure, not assembled from interlocking bricks, and not a cylinder-headed construction-toy figurine.
Shape checklist (all visible in the references):
- HEAD: a big soft-edged CUBE, clearly wider than tall, like a rounded sugar cube, flat on top; small round ear nubs on the sides. Flat printed face: two black upright oval eyes with a white highlight dot, thick dark straight eyebrows, a tiny nose bump, a small smile; short dark stubble printed as darker speckled skin over jaw, chin and cheeks. Warm tan skin.
- HAIR: one solid sculpted dark-brown slab sitting on top of the cube, with a rounded front roll and a second rounded quiff bump on top, like a moulded cap; no individual strands.
- TORSO: a short rectangular box with straight vertical sides (as wide at the hips as at the shoulders), slight waist inset above the shorts.
- SHOULDERS AND ARMS: plump rounded red shoulder pads on the torso corners, short blocky arms with skin-coloured forearms.
- HANDS: chunky MITTEN hands: a closed rounded fist block with a separate thick thumb.
- LEGS: short stocky box legs with a visible knee break, white shorts, white socks with thin red and blue stripes, chunky white boots with black soles and red/navy side stripes.
- Big head (about a third of his height), compact chunky body, glossy smooth plastic.
FORBIDDEN on the hero: a stud or peg on top of the head, a cylindrical head, C-shaped claw hands with a hole, a trapezoid torso that narrows to the hips, strand hair, realistic human anatomy.`;

const KIT = `KIT (Wisła Kraków home kit, as in the references): deep red shirt, a white five-pointed star on his left chest with a tiny gold star above it, a thin dotted gold diagonal sash, big white sponsor lettering "SUPERBET" across the chest with "WIENKRA" underneath, a small white kit-maker logo on the upper right chest, a white round "JD" patch on the sleeve; white shorts with a small red number 9 on the front of one leg; on the back of the shirt "RODADO" and a big white number 9. He is Rodado, the number 9 striker of Wisła Kraków.`;

const STADIUM = `SETTING: Wisła Kraków's stadium at ul. Reymonta 22 in Kraków at night, built in the same chunky stylized style as the game (see the stadium and fans references): steep stands packed with fans who are small versions of the same cube-headed figure with natural skin tones, never yellow (red shirts, red-white-blue scarves held up, white-red-blue flags with a white star), a white steel roof truss with bright floodlight banks, LED boards around the pitch with abstract red, white and navy graphics (no readable words). A real-looking green grass pitch with mowing stripes and white lines. Chunky glossy building blocks are welcome as flying debris.`;

const LOOK = `LOOK: premium cinematic sports video game key art, high-end CG render. Night match atmosphere: cold white floodlight key light from behind and above, warm red rim light on the hero, floodlight bloom and lens flares, light volumetric haze, shallow depth of field with the stands in creamy bokeh, rich contrast, saturated but clean colours, glossy plastic with crisp specular highlights.
NO TEXT: no title, no captions, no logos, no watermark, no UI, no scoreboard graphic, no name tags. The only lettering allowed anywhere is the print on his kit.`;

const SCENES = {
  kick: `ACTION: the decisive strike. Rodado has just struck the ball with a powerful volley: his kicking leg swung through and extended forward, the black-and-white football flies away from his boot towards the camera with a soft motion-blur streak, arms spread wide for balance, body leaning into the shot, a determined confident grin. A burst of chunky glossy building blocks (red, white, navy blue) explodes up from the turf at the point of impact: some sharp in the mid-ground, a few large blurred ones very close to the lens.
CAMERA: very low at pitch level, wide-angle lens, slight upward angle and a slight dutch tilt, dramatic perspective.`,
  celebrate: `ACTION: goal celebration. Rodado has just scored and leaps into the air in front of the fans: one mitten fist punched high above his head, the other arm swinging, knees tucked, mouth open in a joyful shout, eyes squeezed happy. Behind him the ball is in the back of the net. The crowd behind erupts: scarves up, flags waving, red flares glowing, a shower of red, white and navy confetti and small building blocks flying through the floodlight beams.
CAMERA: low angle, medium-wide lens, hero sharp, background in soft bokeh.`,
};

const FORMATS = {
  wide: {
    aspect: "16:9",
    text: `COMPOSITION (16:9 widescreen, full-screen loading screen and promo banner): place the hero and the main action in the RIGHT 55% of the frame, the hero large (head to boots about 70% of the frame height), fully inside the frame. Keep the LEFT 40% darker and calm (dim, deeply blurred night stands, a hint of a distant floodlight at most, no big bricks, no bright highlights there) because the game logo, crest, copy and the loading bar will be placed there later.`,
  },
  mobile: {
    aspect: "4:5",
    text: `COMPOSITION (4:5 portrait, phone loading screen; the sides will be cropped to a tall 9:19 window): hero centred horizontally and kept inside the central 55% of the width, standing in the lower-middle of the frame: head at about 40% of the height from the top, boots at about 88%. The ball and the brick burst stay close to him, within the central area. Keep the TOP 35% calm and darker (night sky, roof truss and soft floodlight glow) for the logo placed later.`,
  },
  square: {
    aspect: "1:1",
    text: `COMPOSITION (1:1 square game cover): the hero in the LOWER HALF of the frame, slightly left of centre: his head at about 50% of the height from the top, boots near the bottom edge (about 94%), the ball and the brick burst beside him on the left. Keep the TOP 45% calm and darker (night sky, roof truss, floodlight glow) for the big logo placed later, and keep the bottom-right corner quiet for a club crest.`,
  },
  portrait: {
    aspect: "4:5",
    text: `COMPOSITION (4:5 portrait social poster): the hero centred, medium size, his head at about 40% of the height from the top and his boots at about 72%; the top 35% is calm night sky with floodlights for a big logo, the bottom 25% is darker pitch and blurred foreground for copy placed later. Hero fully inside the frame.`,
  },
};

const REFS = [
  ["ref_q34.png", "Character reference A: Rodado as our Klocuch figure, three-quarter view (head shape, hair block, shoulder pads, torso, legs, boots)."],
  ["ref_front.png", "Character reference B: front view."],
  ["ref_face.png", "Character reference C: face close-up (flat cube head with NO stud on top, printed eyes, eyebrows, stubble beard, ears, hair block)."],
  ["ref_hands.png", "Character reference D: running, showing the mitten hands with a thumb and the stocky legs with knees."],
  ["ref_kick.png", "Character reference E: side view while kicking."],
  ["ref_back.png", "Character reference F: back view with RODADO and number 9."],
  ["ref_stadium.png", "Setting reference G: our in-game stadium at night (background look only; ignore its low detail)."],
  ["ref_fans.png", "Setting reference H: our in-game fans, the same blocky figures, for the crowd."],
];

async function call(key, body) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${JSON.stringify(j.error?.message || j.error || j).slice(0, 400)}`);
  return j;
}

function pickImage(j) {
  const parts = (j.candidates?.[0]?.content?.parts || []).filter((p) => (p.inlineData || p.inline_data) && !p.thought);
  const p = parts[parts.length - 1];
  return p && (p.inlineData || p.inline_data);
}

async function run(name, parts, aspect, meta) {
  const key = apiKey();
  fs.mkdirSync(outDir, { recursive: true });
  const jobs = [];
  for (let v = 0; v < variants; v++) {
    jobs.push((async () => {
      const t0 = Date.now();
      const gc = { responseModalities: ["IMAGE", "TEXT"], imageConfig: { imageSize: size } };
      if (aspect) gc.imageConfig.aspectRatio = aspect;
      try {
        const j = await call(key, { contents: [{ role: "user", parts }], generationConfig: gc });
        const d = pickImage(j);
        if (!d) return console.log(`[${name} v${v}] no image: ${JSON.stringify(j.candidates?.[0]?.finishReason || j.promptFeedback || "").slice(0, 200)}`);
        const file = path.join(outDir, `${name}_v${v}.${d.mimeType === "image/jpeg" ? "jpg" : "png"}`);
        fs.writeFileSync(file, Buffer.from(d.data, "base64"));
        fs.writeFileSync(file.replace(/\.\w+$/, ".json"), JSON.stringify({ model, size, aspect, ...meta }, null, 2));
        console.log(`[${name} v${v}] ${file} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      } catch (e) {
        console.log(`[${name} v${v}] error: ${e.message}`);
      }
    })());
  }
  await Promise.all(jobs);
}

async function main() {
  if (arg("edit")) {
    const parts = [];
    const refs = [];
    if (has("with-refs") && refsDir) {
      for (const [f, label] of REFS.slice(0, 4)) { parts.push({ text: label }, img(path.join(refsDir, f))); refs.push(f); }
    }
    if (arg("mood")) { parts.push({ text: "Mood reference: a deliberately blurred sketch of the night lighting, contrast and colour mood we want (dark sky, cold floodlight glare, haze). Use it ONLY for light and mood, never for the character or layout." }, img(arg("mood"))); refs.push(path.basename(arg("mood"))); }
    const instruction = arg("instruction-file") ? fs.readFileSync(arg("instruction-file"), "utf8") : arg("instruction");
    parts.push({ text: "Image to edit:" }, img(arg("edit")), { text: instruction });
    const name = `edit${tag}_${path.basename(arg("edit")).replace(/\.\w+$/, "")}`;
    return run(name, parts, arg("aspect"), { edit: path.basename(arg("edit")), instruction, refs });
  }
  const scene = arg("scene", "kick");
  const format = arg("format", "wide");
  if (!SCENES[scene]) throw new Error(`unknown scene ${scene}`);
  if (!FORMATS[format]) throw new Error(`unknown format ${format}`);
  if (!refsDir) throw new Error("--refs <dir> with the Klocuch reference renders is required");
  const parts = [];
  const refs = [];
  for (const [f, label] of REFS) {
    const p = path.join(refsDir, f);
    if (!fs.existsSync(p)) continue;
    parts.push({ text: label }, img(p));
    refs.push(f);
  }
  if (arg("mood")) {
    parts.push({ text: "Mood reference M: a deliberately blurred sketch of the camera angle, lighting and colour mood we want. Use it ONLY for composition and light; it contains no character design information." }, img(arg("mood")));
    refs.push(path.basename(arg("mood")));
  }
  const prompt = [
    "Create one finished illustration: a cinematic key art image for our browser football game.",
    CHARACTER, KIT, SCENES[scene], STADIUM, FORMATS[format].text, LOOK,
    arg("note") ? `ADDITIONAL DIRECTION: ${arg("note")}` : "",
    "Final check before rendering: the hero's head is a wide rounded cube with a hair block and NO stud on top; his hands are mittens with a thumb; his torso is a straight rectangular box with rounded shoulder pads.",
  ].filter(Boolean).join("\n\n");
  parts.push({ text: prompt });
  await run(`nb_${scene}_${format}${tag}`, parts, FORMATS[format].aspect, { scene, format, refs, prompt });
}

main();
