import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { attackDir } from '../game/sides.js';
import {
  applyKlocuchPose,
  buildKlocuchFigure,
  createKlocuchFaceBase,
  createKlocuchFaceController,
  klocuchDims,
  klocuchRig,
} from './klocuchFigure.js';
import { createAmpVisual } from './ampVisual.js';
import { getKitTextures, getWislaLiga1Prints } from '../fortress/kitTextures.js';
import { attachKitDirt } from './kitDirtFx.js';
import { SHOT_TUNING, GK_TUNING } from '../game/constants.js';
import { diveArc, diveAirEnd } from '../game/gkSaves.js';
import { SLIDE_LOOKS, SLIP_LOOKS, pickLook, saveLook, kickLook, kickRoll } from './animLooks.js';
import { createFall, stepFall, fallPose, fallWeight } from './bodyPhysics.js'; // CIAŁA Z WAGĄ
import { MAYHEM } from '../game/mayhem.js';
import { FIRST_TOUCH, CONTACT_POSE, GRAPPLE, firstTouchTime } from './ballContact.js';
import { currentEra } from '../game/retroEra.js';
import { touchPulse } from '../game/dribbleTouch.js'; // PIŁKA ODKLEJONA OD NOGI

const TARGET_MINIFIG_HEIGHT = 2.35;
const GIANT_SCALE = MAYHEM.GIANT_SCALE; // ROZWAŁKA: OLBRZYM
// Control ring on the receiver of a pass just struck: starts this much wider and settles in this time
const HINT_RING_OPACITY = 0.5; // PODPOWIEDŹ ZMIANY: the faint ring (the control ring is 0.92)
const HINT_RING_FADE_SEC = 0.12;
let _hintRingGeo = null;
/** 12 dashes round a ring a little smaller and thinner than the control ring, shared by every figure. */
function getHintRingGeometry() {
  if (_hintRingGeo) return _hintRingGeo;
  const N = 12;
  const parts = [];
  for (let i = 0; i < N; i++) {
    const g = new THREE.RingGeometry(0.9, 1.04, 4, 1, (i / N) * Math.PI * 2, (Math.PI * 2 * 0.62) / N);
    parts.push(g);
  }
  _hintRingGeo = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  _hintRingGeo.rotateX(-Math.PI / 2);
  return _hintRingGeo;
}

const RING_POP_SEC = 0.22;
const RING_POP_SCALE = 0.7;

const IS_MOBILE_DEVICE = (() => {
  try {
    if (typeof navigator === 'undefined') return false;
    if (navigator.userAgentData?.mobile) return true;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
})();

// Global upload budget for dynamic face textures: at most 1 GPU texImage2D upload per frame
// (and spaced >= 48ms on mobile) so multiple players blinking/reacting never stall mobile GPUs.
const FACE_UPLOAD_BUDGET = { lastMs: 0 };
function takeFaceUploadSlot(urgent = false) {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const minGap = IS_MOBILE_DEVICE ? (urgent ? 18 : 48) : (urgent ? 10 : 16);
  if (now - FACE_UPLOAD_BUDGET.lastMs < minGap) return false;
  FACE_UPLOAD_BUDGET.lastMs = now;
  return true;
}

const SKIN_HEX_FALLBACK = {
  fair_nougat: '#F6D0AE',
  light_nougat: '#F2C89E',
  warm_tan: '#E7B78C',
  deep_brown: '#6A3F28',
  very_deep_brown: '#52301E',
};

const KIT_BASE_HEX = {
  red: '#A60615',
  blue: '#0340A8',
  black: '#15161A',
  gk: '#FF1B8D',
};

// Plastic colours of the parts the kit prints do not cover (shorts sides, socks, the boot stripe)
const KIT_PART_HEX = {
  red: { shorts: '#F4F6F9', socks: '#A60615', bootStripe: '#A60615' },
  blue: { shorts: '#0A2C6B', socks: '#0340A8', bootStripe: '#0340A8' },
  black: { shorts: '#15161A', socks: '#15161A', bootStripe: '#C8102E' },
};

// GUI minifigs (ui/liveMinifig.js, ids 'lm_*'): many cached at once, each alone in its tile, so they keep
// the shared print textures instead of a kit atlas of their own
const isGuiFigure = (id) => typeof id === 'string' && id.startsWith('lm_');

/**
 * Which baked kit an outfield player wears: Wisła's black third kit when the player data asks for it
 * (playerData.kitVariant, set for one Twierdza match in src/main.js), else the team colour.
 */
export function bakedKitOf(playerData, team) {
  if (team !== 'blue' && playerData?.kitVariant === 'black') return 'black';
  return team === 'blue' ? 'blue' : 'red';
}

const GK_GLOVE_HEX = '#1B2028';

// The soft blob under every figure. With the real-time shadows on it only grounds the feet; when they are
// switched off (the last automatic step on very slow devices, world.js) it is the figure's whole shadow:
// darker and lifted clear of the pitch studs.
let BLOB_SHADOW_STRONG = false;
export function setBlobShadowStrong(on) {
  BLOB_SHADOW_STRONG = Boolean(on);
}

function createSoftShadowTex() {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.56)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** seat: MECZ WE CZWORO, the tag of the device whose man this is ('T1', 'P2'), in a square before the pill. */
export function createNametagSprite(playerData, team, isGkKit, seat = '') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  const num = playerData?.num ? `#${playerData.num}` : '';
  const label = (playerData?.surname || playerData?.display || 'WISŁA').toUpperCase();
  const fullText = num ? `${num} ${label}` : label;

  // MECZE Z KRONIKI: the tag in the look of the day (the era is on <body> before the match builds its figures)
  const era = currentEra();
  if (era) {
    drawRetroNametag(ctx, era, num, label, playerData?.kit?.accent || (team === 'red' ? '#c8102e' : '#2e5fa8'), isGkKit, seat);
    return nametagSprite(canvas);
  }

  ctx.font = '900 25px "Segoe UI", Arial, sans-serif';
  const badgeW = seat ? 46 : 0;
  const textW = Math.min(seat ? 168 : 220, ctx.measureText(fullText).width);
  const pillW = Math.max(112, textW + 38);
  const pillH = 42;
  const x0 = (256 - pillW - badgeW) / 2 + badgeW;
  const y0 = 11;
  if (seat) {
    // the device's square in the control ring's yellow: whose man he is
    ctx.fillStyle = '#ffd54a';
    ctx.fillRect(x0 - badgeW, y0, badgeW - 4, pillH);
    ctx.fillStyle = '#06142e';
    ctx.font = '900 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(seat, x0 - badgeW / 2 - 2, y0 + pillH / 2 + 1, badgeW - 8);
    ctx.font = '900 25px "Segoe UI", Arial, sans-serif';
  }

  // High-contrast rounded obsidian pill so teammate tags pop cleanly over bright green turf
  const r = 11;
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0);
  ctx.lineTo(x0 + pillW - r, y0);
  ctx.quadraticCurveTo(x0 + pillW, y0, x0 + pillW, y0 + r);
  ctx.lineTo(x0 + pillW, y0 + pillH - r);
  ctx.quadraticCurveTo(x0 + pillW, y0 + pillH, x0 + pillW - r, y0 + pillH);
  ctx.lineTo(x0 + r, y0 + pillH);
  ctx.quadraticCurveTo(x0, y0 + pillH, x0, y0 + pillH - r);
  ctx.lineTo(x0, y0 + r);
  ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
  ctx.closePath();

  ctx.fillStyle = 'rgba(4, 7, 16, 0.94)';
  ctx.fill();

  // Twierdza Reymonta: a fictional club's accent (playerData.kit.accent) instead of the friendly blue
  const accent = playerData?.kit?.accent || (team === 'red' ? '#f21f3d' : '#2e86ff');
  ctx.strokeStyle = isGkKit ? '#ff46aa' : accent;
  ctx.lineWidth = 3.0;
  ctx.stroke();

  // Left team color tab
  ctx.fillStyle = accent;
  ctx.fillRect(x0 + 5, y0 + 7, 6, pillH - 14);

  // Crisp text with subtle dark drop-shadow
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
  ctx.shadowBlur = 4;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fullText, x0 + pillW / 2 + 3, y0 + pillH / 2 + 1, pillW - 22);
  ctx.shadowBlur = 0;
  return nametagSprite(canvas);
}

function nametagSprite(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.8, 1);
  sprite.position.set(0, TARGET_MINIFIG_HEIGHT + 0.68, 0);
  sprite.renderOrder = 10;
  return { sprite, tex, mat };
}

/**
 * MECZE Z KRONIKI: the tag in the look of the day, on the same 256 x 64 canvas.
 *   1932: a newsreel's caption card - cream paper, square corners, a thin double ink frame, a serif in sepia
 *         ink; the side as a small muted square.
 *   1979: a 1970s TV caption - a dark box, white blocky letters, the number in amber, the side's colour square.
 */
export const RETRO_NAMETAG = Object.freeze({
  1932: { paper: '#efe4c8', ink: '#2a1d10', font: '700 25px Georgia, "Times New Roman", serif' },
  1979: { box: 'rgba(6, 7, 9, 0.9)', ink: '#f4f1e6', amber: '#ffc845', font: '700 24px Consolas, "Lucida Console", "Courier New", monospace' },
});

function drawRetroNametag(ctx, era, num, label, accent, isGkKit, seat) {
  const look = RETRO_NAMETAG[era] || RETRO_NAMETAG[1979];
  const text = num ? `${num} ${label}` : label;
  ctx.font = look.font;
  const badgeW = seat ? 46 : 0;
  const textW = Math.min(seat ? 168 : 214, ctx.measureText(text).width);
  const w = Math.max(104, textW + 48);
  const h = 40;
  const x0 = (256 - w - badgeW) / 2 + badgeW;
  const y0 = 12;
  const side = isGkKit ? '#8a6a52' : accent;
  if (seat) {
    ctx.fillStyle = era === 1932 ? look.ink : look.amber;
    ctx.fillRect(x0 - badgeW, y0, badgeW - 4, h);
    ctx.fillStyle = era === 1932 ? look.paper : '#060709';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(seat, x0 - badgeW / 2 - 2, y0 + h / 2 + 1, badgeW - 8);
    ctx.font = look.font;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (era === 1932) {
    ctx.fillStyle = look.paper;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = look.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 + 1, y0 + 1, w - 2, h - 2);
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 4.5, y0 + 4.5, w - 9, h - 9);
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = side;
    ctx.fillRect(x0 + 9, y0 + 13, 6, h - 26);
    ctx.globalAlpha = 1;
    ctx.fillStyle = look.ink;
    ctx.fillText(text, x0 + w / 2 + 6, y0 + h / 2 + 1, w - 34);
    return;
  }
  ctx.fillStyle = look.box;
  ctx.fillRect(x0, y0, w, h);
  ctx.fillStyle = side;
  ctx.fillRect(x0 + 8, y0 + 14, 9, 12);
  // the number in amber, the name in white, side by side as one centred line
  const numText = num ? `${num} ` : '';
  const numW = ctx.measureText(numText).width;
  const nameW = ctx.measureText(label).width;
  const scale = Math.min(1, (w - 34) / Math.max(1, numW + nameW));
  const startX = x0 + w / 2 + 7 - ((numW + nameW) * scale) / 2;
  ctx.save();
  ctx.translate(startX, y0 + h / 2 + 1);
  ctx.scale(scale, 1);
  ctx.textAlign = 'left';
  ctx.shadowColor = 'rgba(255, 232, 180, 0.55)';
  ctx.shadowBlur = 5;
  if (numText) {
    ctx.fillStyle = look.amber;
    ctx.fillText(numText, 0, 0);
  }
  ctx.fillStyle = look.ink;
  ctx.fillText(label, numW, 0);
  ctx.restore();
}

// Shot power arc on the grass round the controlled player: one full-span ring, revealed by draw range
// (no geometry rebuilt while charging) and turned so it always opens around his facing direction.
const SHOT_ARC_SEGS = 36;
const SHOT_ARC_SPAN = Math.PI * 1.65;
function createShotArcMesh() {
  const geo = new THREE.RingGeometry(1.2, 1.58, SHOT_ARC_SEGS, 1, -Math.PI / 2 - SHOT_ARC_SPAN / 2, SHOT_ARC_SPAN);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffe045,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
    // the baseplate pitch is drawn with a polygon offset of its own (brickPitch.js), which swallows a
    // decal lying 3 cm above it at match-camera angles: pull the arc further toward the camera
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.036;
  mesh.visible = false;
  mesh.renderOrder = 4;
  return mesh;
}

// Shot power gauge over the controlled player's head (where the eyes are while shooting; the HUD bar sits
// in a corner and a thumb covers the touch button's ring). A dark track sprite with the two limits marked
// (SHOT_TUNING.POWER_SAFE: harder from here, less accurate; OVERCHARGE_FROM: skied) and a fill sprite.
const POWER_BAR = Object.freeze({ W: 3.1, H: 0.52, FILL_W: 2.9, FILL_H: 0.34, Y: TARGET_MINIFIG_HEIGHT + 1.44 });
const POWER_COLORS = Object.freeze({ place: 0xffd54a, power: 0xff8a1c, over: 0xff2a3d, flash: 0xffffff, sweet: 0x3ddc6a });
// control ring while a slide now would be from behind through the man (foulRisk.js): orange / card yellow
const DUEL_RING = Object.freeze([0x3ddc6a, 0xd8ffe4]); // TERAZ! (game/duel.js): the ball is off the rival's foot
const FOUL_RISK_RING = Object.freeze([0xff8a1c, 0xffd400]);
let SHARED_POWER_TRACK_TEX = null;
function getPowerTrackTexture() {
  if (SHARED_POWER_TRACK_TEX) return SHARED_POWER_TRACK_TEX;
  const W = 128;
  const H = 18;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = 'rgba(4, 7, 16, 0.9)';
  g.fillRect(0, 0, W, H);
  // inner field = the fill sprite's area
  const x0 = (W * (POWER_BAR.W - POWER_BAR.FILL_W)) / 2 / POWER_BAR.W;
  const y0 = (H * (POWER_BAR.H - POWER_BAR.FILL_H)) / 2 / POWER_BAR.H;
  const iw = W - 2 * x0;
  const ih = H - 2 * y0;
  g.fillStyle = 'rgba(255, 255, 255, 0.16)';
  g.fillRect(x0, y0, iw, ih);
  g.fillStyle = 'rgba(255, 138, 28, 0.42)';
  g.fillRect(x0 + iw * SHOT_TUNING.POWER_SAFE, y0, iw * (SHOT_TUNING.OVERCHARGE_FROM - SHOT_TUNING.POWER_SAFE), ih);
  g.fillStyle = 'rgba(255, 42, 61, 0.9)';
  g.fillRect(x0 + iw * SHOT_TUNING.OVERCHARGE_FROM, y0, iw * (1 - SHOT_TUNING.OVERCHARGE_FROM), ih);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  SHARED_POWER_TRACK_TEX = tex;
  return tex;
}
function createPowerBar() {
  const trackMat = new THREE.SpriteMaterial({
    map: getPowerTrackTexture(),
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const track = new THREE.Sprite(trackMat);
  track.scale.set(POWER_BAR.W, POWER_BAR.H, 1);
  track.position.set(0, POWER_BAR.Y, 0);
  track.renderOrder = 11;
  track.visible = false;
  const fillMat = new THREE.SpriteMaterial({
    color: POWER_COLORS.place,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const fill = new THREE.Sprite(fillMat);
  fill.position.set(0, POWER_BAR.Y, 0);
  fill.renderOrder = 12;
  fill.visible = false;
  // IDEALNY MOMENT STRZAŁU: the green sweet window, drawn over the fill (shotSweetSpot.js)
  const sweetMat = new THREE.SpriteMaterial({
    color: POWER_COLORS.sweet,
    transparent: true,
    opacity: 0.6,
    depthTest: false,
    depthWrite: false,
  });
  const sweet = new THREE.Sprite(sweetMat);
  sweet.position.set(0, POWER_BAR.Y, 0);
  sweet.renderOrder = 13;
  sweet.visible = false;
  return { track, trackMat, fill, fillMat, sweet, sweetMat };
}

// Shared lightweight 128x128 golden-crimson star aura texture for Super Shot in-zone indicator (created once)
let SHARED_SUPER_AURA_TEX = null;
function getSuperAuraTexture() {
  if (SHARED_SUPER_AURA_TEX) return SHARED_SUPER_AURA_TEX;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const g = cv.getContext('2d');
  const cx = 64;
  const cy = 64;

  const grad = g.createRadialGradient(cx, cy, 24, cx, cy, 62);
  grad.addColorStop(0, 'rgba(200, 16, 46, 0)');
  grad.addColorStop(0.42, 'rgba(200, 16, 46, 0.52)');
  grad.addColorStop(0.68, 'rgba(255, 42, 74, 0.85)');
  grad.addColorStop(0.84, 'rgba(255, 212, 60, 0.72)');
  grad.addColorStop(1, 'rgba(255, 42, 74, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);

  g.save();
  g.translate(cx, cy);
  g.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI) / 10;
    const r = i % 2 === 0 ? 61 : 40;
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.strokeStyle = '#ffe15a';
  g.lineWidth = 3.6;
  g.stroke();
  g.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  SHARED_SUPER_AURA_TEX = tex;
  return tex;
}

// Shared lightweight 128x128 electric cyan-white shield aura texture for Super Odbiór in-range indicator
let SHARED_SUPER_TACKLE_TEX = null;
function getSuperTackleAuraTexture() {
  if (SHARED_SUPER_TACKLE_TEX) return SHARED_SUPER_TACKLE_TEX;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const g = cv.getContext('2d');
  const cx = 64;
  const cy = 64;

  const grad = g.createRadialGradient(cx, cy, 24, cx, cy, 62);
  grad.addColorStop(0, 'rgba(10, 110, 195, 0)');
  grad.addColorStop(0.45, 'rgba(14, 142, 224, 0.56)');
  grad.addColorStop(0.72, 'rgba(72, 226, 255, 0.86)');
  grad.addColorStop(0.88, 'rgba(215, 252, 255, 0.72)');
  grad.addColorStop(1, 'rgba(20, 160, 240, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);

  // Crisp 8-point shield-chevron ring
  g.save();
  g.translate(cx, cy);
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const r = i % 2 === 0 ? 60 : 44;
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.strokeStyle = '#c8f8ff';
  g.lineWidth = 3.4;
  g.stroke();
  g.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  SHARED_SUPER_TACKLE_TEX = tex;
  return tex;
}

function createFacingArrow() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.52);
  shape.lineTo(0.32, 0.0);
  shape.lineTo(0, 0.14);
  shape.lineTo(-0.32, 0.0);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  // Orient in XZ plane pointing along +X (matching default gameplay yaw=0 -> +X; rotated cleanly by modelYawOffset!)
  geo.rotateX(Math.PI / 2);
  // After rotateX(+PI/2), local (0, +0.52, 0) becomes (0, 0, +0.52) -> points toward +Z!
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffdf4d,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0.038, 1.18);
  mesh.renderOrder = 4;
  return mesh;
}

function wrapAngleDiff(target, current) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------------------------------------
// Procedural minifig animation
// ---------------------------------------------------------------------------
// Pose channels (radians / game units):
//   legL/legR, armL/armR  hip / shoulder pin rotation.x (negative = swing forward / up)
//   legZL/legZR           hip abduction rotation.z (+ = foot toward the figure's left, +X)
//   kneeL/kneeR           knee flex (+ = shin swings back), footL/footR ankle (+ = toe down)
//   elbL/elbR             elbow flex (+ = forearm forward / up; keepers' long sleeves stay straight)
//   sprL/sprR             shoulder splay rotation.z (sprL > 0 and sprR < 0 = arms out)
//   lift                  extra body height on top of the ground lock
//   pitch                 whole-body lean about the feet (+ = forward)
//   roll                  whole-body tip (+ = toward the player's right)
//   lean                  upper-body lean at the waist (+ = forward), nod = head pitch (+ = down)
//   bend                  lateral flexion at the waist (+ = right), with neck compensation
//   head                  neck yaw relative to the hips (+ = look left)
//   tilt                  head tipped to a side (+ = toward the player's right, like roll)
//   twist                 shoulder yaw (small; + = right shoulder forward), hipYaw = pelvis yaw (same sign)
//   spin                  whole-body yaw (stumble pirouettes; applied unsmoothed)
//   lock                  0..1: drop / raise the body so the lowest boot / hip touches the turf
// Every timing below runs on the (slow-motion scaled) step that world.js hands to sync().
//
// Locomotion is a stride-locked gait (_gait): per leg a stance phase in which the boot's ground point
// moves back at exactly the body speed (heel-to-toe roll, knee / ankle by 2-bone IK) and a swing phase
// (heel kick, knee drive, sweep back before the touchdown). Cadence, stride length, duty factor, flight
// time, swing height, bob, arm swing, elbow bend, pelvis / shoulder counter-rotation and lean all follow
// the speed (walk -> jog -> run -> sprint). The gait part of the pose bypasses the pose smoothing (it
// would blur the foot plant); everything layered on top of it, and every switch between modes, is
// smoothed (see _animate: per-channel gait weight + smoothed residual).
export const ANIM_TUNING = {
  POSE_RATE: 14, // smoothing toward the target pose (1/s): a little weight / inertia, no robotic snaps
  ACTION_RATE: 34, // ...while a kick / tackle / stumble drives the pose
  DIVE_RATE: 30,
  // Gait
  SPRINT_SPEED: 9.0, // u/s: above this (or animState 'sprint') the sprint style blends in
  CAD_BASE: 1.25, // stride frequency (full cycles / s) = BASE + speed * PER_SPEED
  CAD_PER_SPEED: 0.215,
  CAD_MAX: 3.2,
  WALK_RUN_LO: 1.9, // u/s: walk below, run above (blended)
  WALK_RUN_HI: 3.6,
  DUTY_WALK: 0.6, // fraction of the cycle a boot is on the turf
  DUTY_RUN: 0.32,
  DUTY_SPRINT: 0.27,
  STRIDE_MAX: 0.76, // longest ground contact (u) the short legs can cover; beyond it a little slip
  STRIDE_FRONT: 0.3, // share of the contact in front of the hip (touchdown) vs behind (push-off)
  SWING_H_WALK: 0.05, // swing clearance (u) at the top of the swing
  SWING_H_RUN: 0.16,
  SWING_H_SPRINT: 0.3,
  HIP_DROP_RUN: 0.055, // lower hips when running (u)
  HIP_DROP_SPRINT: 0.03,
  BOB_RUN: 0.028, // vertical hip bob, twice per cycle (lowest at mid-stance)
  BOB_WALK: 0.012, // walking: highest at mid-stance
  TOE_OFF: 0.65, // foot pitch at push-off (rad, toe down)
  ARM_FWD: 0.62, // forward / back arm swing at a run
  ARM_BACK: 0.46,
  ARM_ACROSS: 0.07, // the forward-swinging hand comes in toward the chest (no stiff pendulum arms)
  SPRINT_ARM_BOOST: 1.45,
  ELBOW_WALK: 0.28,
  ELBOW_RUN: 1.22,
  ELBOW_SPRINT: 1.45,
  RUN_LEAN: 0.06, // whole-body lean (pitch about the feet)
  SPRINT_LEAN: 0.15,
  TORSO_LEAN_RUN: 0.06, // extra lean at the waist
  TORSO_LEAN_SPRINT: 0.12,
  TWIST_RUN: 0.13, // shoulder counter-rotation (pelvis turns the other way)
  HIP_YAW_RUN: 0.1,
  // Running a curve (the stick swung round): he banks into it, roll = -MAX * tanh(turnRate (velocity
  // heading, rad/s) * speed * K / MAX), a soft limit instead of a hard stop at the cap; from TURN_SPEED_LO
  // (nothing) to TURN_SPEED_HI u/s (all of it)
  TURN_LEAN_K: 0.012,
  TURN_LEAN_MAX: 0.44,
  TURN_SPEED_LO: 2.2,
  TURN_SPEED_HI: 5.5,
  TURN_LEAN_TIGHT: 0.3, // rad per u of the circle's radius: the most he banks in a very tight one
  TURN_HEAD_LEVEL: 0.55, // share of the bank his head takes back (eyes level)
  // ...and the rest of the body turns with it, all x the same -1..1 share of the full bank (_turnK, + = left):
  TURN_CADENCE: 0.22, // quicker, shorter steps
  TURN_CROUCH: 0.095, // hips lower (u)
  TURN_SWING: 0.22, // boots kept nearer the turf (share of the swing height)
  TURN_TWIST: 0.2, // shoulders turned into the curve (rad)
  TURN_HIP_YAW: 0.07, // ...the pelvis a little
  TURN_HEAD: 0.42, // the head looks where he is going (rad)
  TURN_ARM_OUT: 0.3, // outside arm out and a little straighter for balance...
  TURN_ARM_ELBOW: 0.22,
  TURN_ARM_IN: 0.16, // ...the inside one tucked in, elbow tighter
  TURN_STEP_IN: 0.035, // boots land toward the inside of the curve (u): the body leans, the feet stay under it
  ACCEL_LEAN_K: 0.008, // pitch = acceleration along his facing (u/s^2) * K: into the sprint, back on the brakes
  BRAKE_DECEL: 22, // u/s^2 deceleration that triggers the plant-and-stop pose
  DRIBBLE_TOUCH: 0.32, // extra forward poke of the strong foot once per stride while carrying
  DRIBBLE_TOUCH_REAL: 0.42, // PIŁKA ODKLEJONA: ...of the boot that really kicks it
  // Facing: critically damped spring toward the engine yaw, with a turn-rate cap
  YAW_OMEGA: 15, // spring stiffness (1/s): ~0.13 s settle, no overshoot
  YAW_MAX_RATE: 9, // rad/s
  // A turn at a run (the stick swung round): the spring follows the turn of the run itself (the rate of the
  // velocity heading, eased in and let go at once), so the body keeps facing where it runs instead of
  // trailing the turn by 2 * rate / YAW_OMEGA plus the engine's own 1/15 s and skating sideways.
  YAW_TRACK_IN: 12, // 1/s: how fast the followed rate builds up...
  YAW_TRACK_ACCEL: 45, // ...at no more than this (rad/s^2)
  YAW_TRACK_OUT: 60, // ...and how fast it is dropped once the turn stops (little overshoot)
  YAW_TRACK_MAX: 16, // rad/s
  YAW_TRACK_CARRY: 0.5, // share of his own turning that carries on when the turn lets go (the follow-through)
  YAW_TRACK_FULL: 2.5, // rad/s: followed rate from which he faces the run itself, not the engine yaw behind it
  YAW_TRACK_LEAD: 0.012, // s: ...and this far into the curve ahead of it
  YAW_TRACK_ANGLE: 1.3, // rad: only while the engine yaw is this near the run (not backpedalling / side-on)
  YAW_TRACK_SPEED_LO: 1.5, // u/s: none while he stands and turns on the spot...
  YAW_TRACK_SPEED_HI: 3.5, // ...all of it from here
  YAW_OMEGA_CUT: 28, // ...during a sharp cut
  YAW_MAX_CUT: 20,
  CUT_ANGLE: 1.7, // rad between the facing and the new heading that triggers a plant-and-cut
  CUT_LEAN: 0.72, // rad: flat out into a sharp turn (6.6..8.6 u/s) he lies over this far, a hand down to the turf
  CUT_MIN_SPEED: 3.8, // u/s (peak speed just before)
  HEAD_LEAD: 0.75, // the head turns ahead of the body by this share of the remaining turn
  // Turning on the spot: above this facing turn rate (rad/s) a standing player steps round instead of
  // pivoting on locked boots (keeps stepping until it drops under TURN_STEP_OFF)
  TURN_STEP_ON: 2.2,
  TURN_STEP_OFF: 0.9,
  // Keeper in his stance ('set' / 'ready'): side-step footwork below GK_SHUFFLE_ON u/s, an upright run only
  // above GK_SHUFFLE_OFF (hysteresis)
  GK_SHUFFLE_ON: 4.2,
  GK_SHUFFLE_OFF: 5.4,
  // Dive: pose smoothing ramps from DIVE_RATE_START (the push-off: load the near leg, then explode) to DIVE_RATE
  // over the first DIVE_PUSH_SEC
  DIVE_RATE_START: 13,
  DIVE_PUSH_SEC: 0.14,
  // Individual style: every player's gait differs a little (seeded per player): cadence, arm swing,
  // elbow carriage, lean, shoulder roll, bounce. 0 = everybody runs alike.
  STYLE_VAR: 1,
  // Head tracking
  HEAD_LOOK_IDLE: 1.25,
  HEAD_LOOK_RUN: 0.55,
  // Idle fidgets
  FIDGET_MIN: 4.5,
  FIDGET_MAX: 11,
  // Stumbles after losing the ball: relative odds
  STUN_SPIN: 0.38,
  STUN_FALL: 0.34,
  STUN_STUMBLE: 0.28,
  LEFT_FOOTED_ODDS: 0.22,
  // Near miss / goal reactions
  NEAR_MISS_SEC: 1.6,
  // Kicks (KICKS): pose smoothing while a kick drives the pose, and how far ahead of the clock the keys are
  // sampled so the smoothed boot (not just the target) meets the ball on the engine's launch frame (~1 / rate)
  KICK_RATE: 50,
  KICK_LEAD: 0.02,
  // a plain shot struck this hard (kickPower) is the laces drive he skips through (shotPower), this soft the
  // side-foot placement (shotPlaced)
  SHOT_POWER_FROM: 0.8,
  SHOT_PLACED_UNDER: 0.3,
  // Sprint mechanics (_gait). Drive phase: pushing hard out of a jog / a standstill (acceleration along his
  // facing DRIVE_ACC_LO..HI u/s^2): low and leaning, short quick steps landing under the hips, low heel
  // recovery, piston arms. Top speed (sprinting, no longer accelerating): the boot cycles high behind
  // (heel to the backside, SPRINT_HEEL) and the knee drives up in front (SPRINT_KNEE, toe pulled up),
  // reaching out (SPRINT_REACH) and clawing back into the touchdown.
  DRIVE_ACC_LO: 2.5,
  DRIVE_ACC_HI: 9,
  DRIVE_PITCH: 0.13,
  DRIVE_STRIDE: 0.18, // shorter ground contact
  DRIVE_CADENCE: 0.08, // quicker steps
  SPRINT_HEEL: 0.06,
  SPRINT_KNEE: 0.1,
  SPRINT_REACH: 0.08,
  ANKLE_BELOW_HIP: 0.25, // swing: the ankle pivot stays at least this far under the hip pin (no IK flip)
  // Keeper: the set hop (split step) when a shot is struck at his goal
  GK_SPLIT_SEC: 0.26,
};

// Rig dimensions in game units: the Klocuch figure (klocuchFigure.js, 'standard' preset, scaled to
// TARGET_MINIFIG_HEIGHT incl. hair). Hip / boot points + hips, shoulders and head top (BODY_PTS)
// feed the ground lock.
const KLOCUCH_DIMS = klocuchDims('standard');
const KLOCUCH_RIG = klocuchRig(KLOCUCH_DIMS, TARGET_MINIFIG_HEIGHT / KLOCUCH_DIMS.height);
const RIG = {
  HIP_Y: KLOCUCH_RIG.HIP_Y,
  HIP_X: KLOCUCH_RIG.HIP_X,
  TOE_Z: KLOCUCH_RIG.TOE_Z,
  HEEL_Z: KLOCUCH_RIG.HEEL_Z,
  KNEE_Y: KLOCUCH_RIG.KNEE_Y,
  ANKLE_Y: KLOCUCH_RIG.ANKLE_Y,
  TORSO_Y: KLOCUCH_RIG.TORSO_Y,
};
RIG.L1 = RIG.HIP_Y - RIG.KNEE_Y; // thigh (hip -> knee pivot)
RIG.L2 = RIG.KNEE_Y - RIG.ANKLE_Y; // shin (knee -> ankle pivot)
const BODY_PTS = KLOCUCH_RIG.BODY_PTS;
const UPPER_FROM = BODY_PTS.length - KLOCUCH_RIG.UPPER_PTS; // shoulders + head top lean with the torso

const POSE_KEYS = [
  'legL', 'legR', 'legZL', 'legZR', 'kneeL', 'kneeR', 'footL', 'footR',
  'armL', 'armR', 'sprL', 'sprR', 'elbL', 'elbR',
  'lift', 'pitch', 'roll', 'lean', 'bend', 'nod', 'head', 'tilt', 'twist', 'hipYaw', 'spin', 'lock',
  // whole body moved along its facing / to its side (figure units): a dive or an overhead kick turns
  // about the hips, not hinged at the boots
  'fwd', 'sway',
];
const newPose = () => {
  const p = {};
  for (const k of POSE_KEYS) p[k] = 0;
  p.lock = 1;
  return p;
};
function setPose(out, src) {
  for (const k of POSE_KEYS) out[k] = src[k] ?? (k === 'lock' ? 1 : 0);
  return out;
}
function blendPose(out, b, w) {
  if (!(w > 0)) return out;
  const t = Math.min(1, w);
  for (const k of POSE_KEYS) out[k] += (b[k] - out[k]) * t;
  return out;
}
function mirrorPose(p) {
  const swap = (a, b, neg) => {
    const t = p[a];
    p[a] = neg ? -p[b] : p[b];
    p[b] = neg ? -t : t;
  };
  swap('legL', 'legR');
  swap('kneeL', 'kneeR');
  swap('footL', 'footR');
  swap('armL', 'armR');
  swap('elbL', 'elbR');
  swap('sprL', 'sprR', true);
  swap('legZL', 'legZR', true);
  p.roll = -p.roll;
  p.bend = -p.bend;
  p.head = -p.head;
  p.tilt = -p.tilt;
  p.twist = -p.twist;
  p.hipYaw = -p.hipYaw;
  p.spin = -p.spin;
  p.sway = -p.sway;
  return p;
}
/**
 * Keyframed actions authored without knees / ankles: a leg swung back folds at the knee (wind-up,
 * push-off), a leg swung far forward points the toe (strike). Only fills channels the keys left at 0.
 */
function autoKnees(p) {
  for (const s of ['L', 'R']) {
    const leg = p['leg' + s];
    if (!p['knee' + s] && leg > 0.05) p['knee' + s] = Math.min(1.55, leg * 1.35);
    if (!p['foot' + s] && leg < -0.7) p['foot' + s] = 0.45 * smoothstep(-0.7, -1.3, leg);
  }
  return p;
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const EASE = {
  lin: (u) => u,
  io: (u) => u * u * (3 - 2 * u),
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  snap: (u) => 1 - (1 - u) * (1 - u) * (1 - u),
};
const K = (t, p, e = 'io') => ({ t, p, e });
/** Keyframed pose at time t (channels missing from a key are 0, lock defaults to 1). */
function sampleKeys(out, keys, t) {
  if (t <= keys[0].t) return setPose(out, keys[0].p);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t <= b.t) {
      const u = (EASE[b.e] || EASE.io)((t - a.t) / Math.max(1e-4, b.t - a.t));
      for (const k of POSE_KEYS) {
        const d = k === 'lock' ? 1 : 0;
        const va = a.p[k] ?? d;
        out[k] = va + ((b.p[k] ?? d) - va) * u;
      }
      return out;
    }
  }
  return setPose(out, keys[keys.length - 1].p);
}
function hashStr(s) {
  let h = 2166136261;
  const str = String(s);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // murmur3 finaliser: ids differing in one character still land far apart
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Kicks, right-footed (mirrored for left-footers). The engine commits the kick on the press and launches
// the ball after a short wind-up (src/game/kickWind.js; snapshot kickKind / kickPower / kickContactIn):
// [0, contact] is the backswing -> strike, time-warped onto the engine's wind-up so the contact key lands
// on the launch frame; everything after it plays at real speed. A kick the engine struck at once (no
// wind-up: a volley on a dropping ball, a scripted strike tagged with a kind) starts at the contact key.
// dur = total, fade = when the blend back to locomotion starts, contact = the boot meets the ball.
// Looks: the engine's pass / shot / through ball / lob / clearance each come in several swings (animLooks.js
// KICK_LOOKS, rolled per kick in _startKick); a look names the engine kind it is a look of in `base` (the
// power scaling, the shot watch and the follow-through shaping go by the base).
// The swing itself: the backswing folds the knee (the heel up behind), the thigh leads into the ball with the
// knee still bent, the lower leg whips through at the contact and the leg is straight only after it; the
// standing knee gives under the weight.
const KICKS = {
  // inside of the foot: the hips open on the backswing, the boot turned out, the body over the ball
  pass: {
    contact: 0.07,
    dur: 0.5,
    fade: 0.26,
    keys: [
      K(0, { legR: 0.5, kneeR: 0.95, legZR: -0.12, legL: -0.1, kneeL: 0.28, hipYaw: -0.22, armL: -0.75, sprL: 0.55, armR: 0.55, sprR: -0.35, twist: 0.24, pitch: 0.1, nod: 0.22, head: -0.08 }),
      K(0.07, { legR: -0.62, kneeR: 0.24, legZR: 0.14, footR: -0.12, legL: 0.14, kneeL: 0.4, hipYaw: 0.16, armL: 0.25, sprL: 0.68, armR: -0.6, sprR: -0.42, twist: -0.2, pitch: 0.14, nod: 0.3 }, 'in'),
      K(0.17, { legR: -0.98, kneeR: 0.08, legZR: 0.24, footR: -0.1, legL: 0.18, kneeL: 0.3, hipYaw: 0.24, armL: 0.4, sprL: 0.66, armR: -0.75, sprR: -0.42, twist: -0.28, pitch: 0.1, lift: 0.04, nod: 0.18 }, 'out'),
      K(0.3, { legR: -0.44, kneeR: 0.3, legZR: 0.1, legL: 0.1, kneeL: 0.3, hipYaw: 0.1, armL: 0.0, sprL: 0.38, armR: -0.28, sprR: -0.22, twist: -0.1, pitch: 0.06, nod: 0.08 }),
      K(0.5, { legR: -0.1, armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.1 }),
    ],
  },
  // a firm pass with the laces: the heel right up behind, toe down, the lower leg whips and the shoulders turn
  passDrive: {
    base: 'pass',
    contact: 0.07,
    dur: 0.52,
    fade: 0.28,
    keys: [
      K(0, { legR: 0.7, kneeR: 1.35, legL: -0.12, kneeL: 0.3, armL: -0.95, sprL: 0.6, armR: 0.7, sprR: -0.4, twist: 0.36, pitch: 0.02, nod: 0.2 }),
      K(0.07, { legR: -0.68, kneeR: 0.32, footR: 0.4, legL: 0.16, kneeL: 0.4, armL: 0.35, sprL: 0.65, armR: -0.8, sprR: -0.45, twist: -0.28, pitch: 0.2, nod: 0.28, lift: 0.03 }, 'in'),
      K(0.16, { legR: -1.36, kneeR: 0.04, footR: 0.45, legL: 0.26, kneeL: 0.4, armL: 0.55, sprL: 0.66, armR: -0.95, sprR: -0.48, twist: -0.38, pitch: 0.2, lift: 0.12, nod: 0.15 }, 'out'),
      K(0.32, { legR: -0.6, kneeR: 0.36, legL: 0.14, kneeL: 0.34, armL: 0.05, sprL: 0.4, armR: -0.35, sprR: -0.25, twist: -0.14, pitch: 0.1 }),
      K(0.52, { legR: -0.1, armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.1 }),
    ],
  },
  // the outside of the boot: the leg starts across the body and flicks away from it, toe turned in, the hips
  // closed, the body leaning off the ball, the arms out for balance
  passOutside: {
    base: 'pass',
    contact: 0.07,
    dur: 0.5,
    fade: 0.28,
    keys: [
      K(0, { legR: 0.45, kneeR: 1.0, legZR: 0.2, legL: -0.08, kneeL: 0.26, hipYaw: 0.18, twist: -0.14, armL: -0.35, sprL: 0.75, armR: 0.2, sprR: -0.6, pitch: 0.06, roll: -0.05, nod: 0.2 }),
      K(0.07, { legR: -0.6, kneeR: 0.32, legZR: -0.08, footR: 0.3, legL: 0.12, kneeL: 0.36, hipYaw: -0.12, twist: 0.14, armL: -0.15, sprL: 0.95, armR: -0.2, sprR: -0.9, pitch: 0.08, roll: -0.13, nod: 0.25 }, 'in'),
      K(0.16, { legR: -0.9, kneeR: 0.1, legZR: -0.46, footR: 0.35, legL: 0.14, kneeL: 0.32, hipYaw: -0.3, twist: 0.32, armL: -0.1, sprL: 1.05, armR: -0.3, sprR: -1.15, pitch: 0.04, roll: -0.22, lift: 0.03, head: -0.2 }, 'out'),
      K(0.3, { legR: -0.4, kneeR: 0.3, legZR: -0.18, legL: 0.1, kneeL: 0.28, hipYaw: -0.1, twist: 0.1, sprL: 0.5, armR: -0.2, sprR: -0.55, roll: -0.07 }),
      K(0.5, { legR: -0.1, armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.1 }),
    ],
  },
  // in his stride: hardly a backswing, a quick jab off the knee, and the standing leg is already coming through
  // for the next step: he never stops running
  passStride: {
    base: 'pass',
    contact: 0.07,
    dur: 0.46,
    fade: 0.26,
    keys: [
      K(0, { legR: 0.35, kneeR: 0.85, legL: -0.3, kneeL: 0.15, armL: -0.7, sprL: 0.25, armR: 0.6, sprR: -0.2, twist: 0.18, pitch: 0.2, lean: 0.06, nod: 0.12 }),
      K(0.07, { legR: -0.55, kneeR: 0.36, footR: 0.15, legL: 0.25, kneeL: 0.2, armL: 0.3, sprL: 0.3, armR: -0.6, sprR: -0.25, twist: -0.15, pitch: 0.22, lean: 0.08, lift: 0.03, nod: 0.18 }, 'in'),
      K(0.15, { legR: -0.82, kneeR: 0.14, legL: 0.5, kneeL: 0.6, armL: 0.5, sprL: 0.3, armR: -0.8, sprR: -0.25, twist: -0.2, pitch: 0.2, lift: 0.08 }, 'out'),
      K(0.28, { legR: -0.2, kneeR: 0.25, legL: 0.6, kneeL: 1.0, armL: 0.2, sprL: 0.25, armR: -0.4, sprR: -0.2, pitch: 0.16, lift: 0.02 }),
      K(0.46, { legR: 0.1, legL: -0.1, armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.1, pitch: 0.08 }),
    ],
  },
  shot: {
    contact: 0.075,
    dur: 0.74,
    fade: 0.46,
    keys: [
      K(0, { legR: 1.05, kneeR: 1.45, legL: -0.15, kneeL: 0.3, armL: -1.15, sprL: 0.75, armR: 0.75, sprR: -0.6, twist: 0.45, hipYaw: 0.1, pitch: -0.08, nod: 0.2, lift: 0.03 }),
      K(0.075, { legR: -1.15, kneeR: 0.3, footR: 0.5, legL: 0.3, kneeL: 0.36, armL: 0.6, sprL: 0.85, armR: -1.3, sprR: -0.75, twist: -0.42, hipYaw: -0.14, pitch: 0.2, nod: 0.3, lift: 0.12 }, 'in'),
      K(0.21, { legR: -1.62, kneeR: 0.02, footR: 0.5, legL: 0.38, kneeL: 0.5, armL: 0.55, sprL: 0.8, armR: -1.2, sprR: -0.7, twist: -0.4, pitch: 0.22, lift: 0.22, nod: 0.15 }, 'out'),
      K(0.4, { legR: -0.3, kneeR: 0.3, legL: 0.45, kneeL: 0.6, armL: 0.15, sprL: 0.5, armR: -0.55, sprR: -0.45, twist: -0.15, pitch: 0.14, lift: 0.0 }),
      K(0.54, { legR: 0.3, legL: 0.1, kneeR: 0.55, kneeL: 0.3, armL: -0.05, sprL: 0.32, armR: -0.32, sprR: -0.28, twist: -0.05, pitch: 0.1 }),
      K(0.74, { legR: 0, legL: 0.05, armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.06 }),
    ],
  },
  // side-on: the hips open and the boot out wide on the backswing, the body leaning away with the arms spread,
  // the leg swept right across the body and the hips and shoulders turning through after the ball
  shotSweep: {
    base: 'shot',
    contact: 0.075,
    dur: 0.78,
    fade: 0.5,
    keys: [
      K(0, { legR: 0.95, legZR: -0.3, kneeR: 1.35, legL: -0.12, kneeL: 0.32, hipYaw: -0.38, twist: 0.3, roll: -0.12, armL: -0.9, sprL: 1.1, armR: 0.5, sprR: -0.85, pitch: -0.04, nod: 0.2, lift: 0.02 }),
      K(0.075, { legR: -1.05, legZR: 0.2, kneeR: 0.26, footR: 0.4, legL: 0.26, kneeL: 0.4, hipYaw: 0.25, twist: -0.2, roll: -0.3, armL: 0.2, sprL: 1.3, armR: -0.9, sprR: -1.05, pitch: 0.08, nod: 0.28, lift: 0.08 }, 'in'),
      K(0.21, { legR: -1.5, legZR: 0.62, kneeR: 0.04, footR: 0.45, legL: 0.34, kneeL: 0.5, hipYaw: 0.55, twist: -0.3, roll: -0.36, armL: 0.35, sprL: 1.25, armR: -1.1, sprR: -1.0, pitch: 0.06, lift: 0.18, head: 0.15 }, 'out'),
      K(0.4, { legR: -0.55, legZR: 0.2, kneeR: 0.35, legL: 0.3, kneeL: 0.6, hipYaw: 0.32, twist: 0.12, roll: -0.14, armL: 0.1, sprL: 0.8, armR: -0.5, sprR: -0.6, pitch: 0.1, lift: 0.02 }),
      K(0.56, { legR: 0.15, legZR: 0.02, kneeR: 0.5, legL: 0.05, kneeL: 0.3, hipYaw: 0.15, twist: 0.05, sprL: 0.4, armR: -0.25, sprR: -0.3, pitch: 0.08 }),
      K(0.78, { armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.04 }),
    ],
  },
  // z czuba: almost no backswing, the thigh stays put and the knee cocks and snaps, the toe punches through and
  // stops; compact arms, he stays on his feet and is ready again at once
  shotSnap: {
    base: 'shot',
    contact: 0.07,
    dur: 0.56,
    fade: 0.32,
    keys: [
      K(0, { legR: 0.3, kneeR: 1.5, legL: -0.08, kneeL: 0.34, armL: -0.5, sprL: 0.5, armR: 0.4, sprR: -0.4, twist: 0.18, pitch: 0.1, nod: 0.25 }),
      K(0.07, { legR: -0.72, kneeR: 0.36, footR: 0.1, legL: 0.14, kneeL: 0.42, armL: 0.15, sprL: 0.55, armR: -0.5, sprR: -0.45, twist: -0.16, pitch: 0.16, nod: 0.3 }, 'snap'),
      K(0.15, { legR: -1.08, kneeR: 0.02, footR: -0.15, legL: 0.16, kneeL: 0.36, armL: 0.25, sprL: 0.6, armR: -0.6, sprR: -0.5, twist: -0.22, pitch: 0.1, lift: 0.05, nod: 0.15 }, 'out'),
      K(0.3, { legR: -0.4, kneeR: 0.5, legL: 0.1, kneeL: 0.3, armL: 0.0, sprL: 0.4, armR: -0.3, sprR: -0.3, twist: -0.08, pitch: 0.08 }),
      K(0.56, { armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.12, pitch: 0.04 }),
    ],
  },
  // struck on the run: low over it, the strike takes him off the standing foot, he lands on the kicking boot
  // and the momentum carries him two more steps, the arms pumping
  shotStep: {
    base: 'shot',
    contact: 0.07,
    dur: 0.76,
    fade: 0.48,
    keys: [
      K(0, { legR: 1.0, kneeR: 1.4, legL: -0.35, kneeL: 0.22, armL: -1.1, sprL: 0.6, armR: 0.8, sprR: -0.5, twist: 0.4, pitch: 0.2, lean: 0.1, nod: 0.22, lift: 0.03 }),
      K(0.07, { legR: -1.0, kneeR: 0.26, footR: 0.5, legL: 0.28, kneeL: 0.25, armL: 0.6, sprL: 0.75, armR: -1.1, sprR: -0.65, twist: -0.4, pitch: 0.26, lean: 0.14, nod: 0.3, lift: 0.08 }, 'in'),
      K(0.18, { legR: -1.55, kneeR: 0.05, footR: 0.5, legL: 0.6, kneeL: 0.9, armL: 0.8, sprL: 0.8, armR: -1.25, sprR: -0.7, twist: -0.45, pitch: 0.16, lean: 0.06, lift: 0.26, nod: 0.18 }, 'out'),
      K(0.32, { legR: -0.35, kneeR: 0.35, legL: 0.7, kneeL: 1.25, armL: 0.3, sprL: 0.5, armR: -0.6, sprR: -0.45, twist: -0.15, pitch: 0.22, lift: 0.06 }),
      K(0.46, { legR: 0.45, kneeR: 0.3, legL: -0.55, kneeL: 0.5, armL: -0.6, sprL: 0.3, armR: 0.5, sprR: -0.3, twist: 0.12, pitch: 0.18, lift: 0.03 }),
      K(0.6, { legR: -0.3, kneeR: 0.6, legL: 0.35, kneeL: 0.2, armL: 0.35, sprL: 0.25, armR: -0.4, sprR: -0.25, twist: -0.08, pitch: 0.12 }),
      K(0.76, { armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.06 }),
    ],
  },
  // A plain shot struck flat out (kickPower >= SHOT_POWER_FROM): the big backswing, laces right through it and
  // the strike carries him off the standing foot; he lands on the kicking boot, the trailing leg up behind
  shotPower: {
    contact: 0.075,
    dur: 0.8,
    fade: 0.5,
    keys: [
      K(0, { legR: 1.25, kneeR: 1.4, legL: -0.2, kneeL: 0.3, armL: -1.3, sprL: 0.9, armR: 0.9, sprR: -0.7, twist: 0.55, hipYaw: 0.12, pitch: -0.05, lean: 0.04, nod: 0.18, lift: 0.02 }),
      K(0.075, { legR: -1.6, kneeR: 0.05, footR: 0.5, legL: 0.3, kneeL: 0.3, armL: 0.75, sprL: 0.95, armR: -1.4, sprR: -0.85, twist: -0.5, hipYaw: -0.18, pitch: 0.2, lean: 0.12, nod: 0.32, lift: 0.14 }, 'in'),
      K(0.2, { legR: -2.15, footR: 0.5, legL: 0.6, kneeL: 1.1, armL: 0.9, sprL: 1.0, armR: -1.5, sprR: -0.9, twist: -0.6, pitch: 0.08, lean: 0.04, nod: 0.2, lift: 0.42 }, 'out'),
      K(0.34, { legR: -0.45, kneeR: 0.3, legL: 0.75, kneeL: 1.3, armL: 0.3, sprL: 0.7, armR: -0.7, sprR: -0.6, twist: -0.25, pitch: 0.26, lift: 0.12 }),
      K(0.5, { legR: 0.2, kneeR: 0.4, legL: -0.3, kneeL: 0.3, armL: -0.1, sprL: 0.35, armR: -0.3, sprR: -0.3, pitch: 0.14 }),
      K(0.8, { armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.05 }),
    ],
  },
  // młot: a huge wind-up, arched back with the arm thrown high, and the swing is so big it turns him round: the
  // hips come right through, he lands side-on on the kicking foot
  shotHammer: {
    base: 'shotPower',
    contact: 0.075,
    dur: 0.86,
    fade: 0.56,
    keys: [
      K(0, { legR: 1.4, kneeR: 1.5, legL: -0.22, kneeL: 0.34, armL: -1.6, sprL: 1.0, armR: 1.1, sprR: -0.8, twist: 0.65, hipYaw: 0.16, pitch: -0.16, nod: 0.1, lift: 0.03 }),
      K(0.075, { legR: -1.5, kneeR: 0.08, footR: 0.5, legL: 0.3, kneeL: 0.34, armL: 0.8, sprL: 1.0, armR: -1.5, sprR: -0.9, twist: -0.55, hipYaw: -0.2, pitch: 0.22, lean: 0.1, nod: 0.3, lift: 0.14 }, 'in'),
      K(0.2, { legR: -2.0, legZR: 0.3, footR: 0.5, legL: 0.5, kneeL: 0.9, armL: 1.0, sprL: 1.1, armR: -1.6, sprR: -1.0, twist: -0.75, hipYaw: 0.3, roll: -0.12, pitch: 0.1, lift: 0.36, nod: 0.15 }, 'out'),
      K(0.36, { legR: -0.6, legZR: 0.35, kneeR: 0.4, legL: 0.6, kneeL: 1.1, hipYaw: 0.55, twist: -0.35, roll: -0.08, armL: 0.4, sprL: 0.8, armR: -0.8, sprR: -0.7, pitch: 0.24, lift: 0.1 }),
      K(0.54, { legR: 0.1, kneeR: 0.4, legL: -0.25, kneeL: 0.4, hipYaw: 0.3, twist: -0.1, armL: -0.1, sprL: 0.45, armR: -0.3, sprR: -0.35, pitch: 0.16 }),
      K(0.86, { armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.05 }),
    ],
  },
  // ...and a soft one (kickPower < SHOT_PLACED_UNDER): side-foot, the hips open on the backswing, the body over
  // the ball and the head down, the boot follows it a short way and he is set again at once
  shotPlaced: {
    contact: 0.07,
    dur: 0.58,
    fade: 0.34,
    keys: [
      K(0, { legR: 0.6, legZR: -0.2, kneeR: 0.5, legL: -0.08, kneeL: 0.3, hipYaw: -0.35, twist: -0.05, armL: -0.55, sprL: 0.6, armR: 0.25, sprR: -0.45, pitch: 0.12, lean: 0.08, nod: 0.3 }),
      K(0.07, { legR: -0.75, legZR: 0.2, kneeR: 0.1, footR: -0.1, legL: 0.14, kneeL: 0.42, hipYaw: 0.2, twist: 0.08, armL: -0.25, sprL: 0.75, armR: -0.35, sprR: -0.55, pitch: 0.16, lean: 0.12, nod: 0.4 }, 'in'),
      K(0.18, { legR: -0.9, legZR: 0.3, kneeR: 0.15, footR: -0.08, legL: 0.16, kneeL: 0.45, hipYaw: 0.28, twist: 0.12, armL: -0.2, sprL: 0.7, armR: -0.4, sprR: -0.5, pitch: 0.14, lean: 0.1, nod: 0.35 }, 'out'),
      K(0.34, { legR: -0.35, legZR: 0.12, kneeR: 0.3, legL: 0.1, kneeL: 0.32, hipYaw: 0.12, armL: -0.1, sprL: 0.4, armR: -0.2, sprR: -0.3, pitch: 0.1, nod: 0.15 }),
      K(0.58, { armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.12, pitch: 0.04 }),
    ],
  },
  // a pass into the corner: relaxed and upright, the hips open, a short follow-through, and the head is up
  // watching it go before the boot is back down
  shotRoll: {
    base: 'shotPlaced',
    contact: 0.07,
    dur: 0.56,
    fade: 0.32,
    keys: [
      K(0, { legR: 0.5, legZR: -0.26, kneeR: 0.8, legL: -0.06, kneeL: 0.22, hipYaw: -0.4, armL: -0.4, sprL: 0.7, armR: 0.2, sprR: -0.5, pitch: 0.04, nod: 0.25 }),
      K(0.07, { legR: -0.6, legZR: 0.16, kneeR: 0.22, footR: -0.12, legL: 0.12, kneeL: 0.3, hipYaw: 0.14, twist: 0.06, armL: -0.25, sprL: 0.8, armR: -0.2, sprR: -0.6, pitch: 0.06, nod: 0.3 }, 'in'),
      K(0.2, { legR: -0.95, legZR: 0.3, kneeR: 0.3, footR: -0.1, legL: 0.14, kneeL: 0.28, hipYaw: 0.26, twist: 0.14, armL: -0.3, sprL: 0.9, armR: -0.25, sprR: -0.7, pitch: 0.0, nod: -0.1, head: 0.12 }, 'out'),
      K(0.36, { legR: -0.4, legZR: 0.14, kneeR: 0.4, legL: 0.08, kneeL: 0.24, hipYaw: 0.12, sprL: 0.5, armR: -0.15, sprR: -0.4, nod: -0.08 }),
      K(0.56, { armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.12, pitch: 0.03 }),
    ],
  },
  // a scooping dig: the knee leads, the toe goes under the ball and lifts it, and the knee finishes high with
  // the arms low and wide (no big lean back)
  lobScoop: {
    base: 'lob',
    contact: 0.08,
    dur: 0.6,
    fade: 0.36,
    keys: [
      K(0, { legR: 0.5, kneeR: 1.1, legL: -0.06, kneeL: 0.34, armL: -0.4, sprL: 0.75, armR: 0.25, sprR: -0.6, twist: 0.15, pitch: 0.1, nod: 0.3 }),
      K(0.08, { legR: -0.7, kneeR: 0.5, footR: -0.4, legL: 0.1, kneeL: 0.44, armL: -0.7, sprL: 1.0, armR: -0.4, sprR: -0.9, twist: -0.1, pitch: -0.1, nod: 0.25 }, 'in'),
      K(0.22, { legR: -1.25, kneeR: 1.0, footR: -0.45, legL: 0.12, kneeL: 0.3, armL: -1.0, sprL: 1.1, armR: -0.6, sprR: -1.0, twist: -0.12, pitch: -0.22, lift: 0.07, nod: -0.05 }, 'out'),
      K(0.38, { legR: -0.6, kneeR: 0.7, legL: 0.08, kneeL: 0.3, armL: -0.5, sprL: 0.6, armR: -0.3, sprR: -0.5, pitch: -0.08 }),
      K(0.6, { legR: -0.1, armL: -0.2, sprL: 0.15, armR: -0.15, sprR: -0.12 }),
    ],
  },
  lob: {
    contact: 0.08,
    dur: 0.58,
    fade: 0.36,
    keys: [
      K(0, { legR: 0.65, legL: -0.05, armL: -0.55, sprL: 0.6, armR: 0.3, sprR: -0.5, twist: 0.22, pitch: 0.02 }),
      K(0.08, { legR: -1.3, legL: 0.12, armL: -1.45, sprL: 0.9, armR: -0.95, sprR: -0.85, twist: -0.2, pitch: -0.3, lift: 0.08 }, 'in'),
      K(0.24, { legR: -1.45, legL: 0.14, armL: -1.65, sprL: 0.85, armR: -1.05, sprR: -0.8, twist: -0.22, pitch: -0.32, lift: 0.1 }, 'out'),
      K(0.58, { legR: -0.1, armL: -0.2, sprL: 0.15, armR: -0.15, sprR: -0.12 }),
    ],
  },
  // Keeper from his hands. The wind-ups are long (kickWind.js GK_PUNT / GK_THROW / GK_ROLL = the contact
  // keys here) and the ball moves with them (kickWind.js HANDS_PATH; ballContact.js pins the drawn ball of a
  // throw / roll to the right hand).
  // Punt: a step onto the standing foot with the ball held out in front, both hands let it drop, the
  // kicking leg comes through from behind and meets it on the laces; the swing carries the boot up to head
  // height and lifts him off the ground
  punt: {
    contact: 0.46,
    dur: 1.12,
    fade: 0.8,
    keys: [
      K(0, { armL: -1.2, armR: -1.2, sprL: -0.14, sprR: 0.14, nod: 0.2 }),
      K(0.16, { armL: -1.22, armR: -1.22, sprL: -0.13, sprR: 0.13, legL: -0.5, kneeL: 0.25, legR: 0.3, kneeR: 0.35, pitch: 0.1, nod: 0.3 }),
      K(0.26, { armL: -1.1, armR: -1.1, sprL: -0.05, sprR: 0.05, legL: -0.32, kneeL: 0.2, legR: 0.8, kneeR: 1.25, pitch: 0.08, twist: 0.15, nod: 0.4 }),
      K(0.37, { armL: -0.95, sprL: 0.9, armR: 0.3, sprR: -0.7, legL: -0.08, kneeL: 0.14, legR: 0.6, kneeR: 1.2, pitch: 0.0, twist: 0.25, nod: 0.45 }),
      K(0.46, { armL: -1.15, sprL: 0.9, armR: 0.7, sprR: -0.75, legL: 0.12, legR: -1.0, kneeR: 0.08, footR: 0.45, pitch: -0.14, twist: -0.2, lift: 0.04, nod: 0.3 }, 'in'),
      K(0.62, { armL: -1.3, sprL: 0.8, armR: 0.6, sprR: -0.8, legL: 0.3, kneeL: 0.2, footL: 0.3, legR: -2.05, footR: 0.5, pitch: -0.26, twist: -0.3, lift: 0.3, nod: 0.05 }, 'out'),
      K(0.84, { armL: -0.6, sprL: 0.6, armR: -0.2, sprR: -0.5, legL: 0.1, kneeL: 0.5, legR: -0.8, kneeR: 0.4, pitch: 0.05, twist: -0.1, lift: 0.02 }),
      K(1.12, { legR: -0.1, armL: -0.15, sprL: 0.15, armR: -0.15, sprR: -0.15 }),
    ],
  },
  // Overarm throw (right hand): the ball lifted over the shoulder and cocked behind the head, the other arm
  // pointing at the target, a step onto the front foot, then the arm whips over the top and he follows it down
  throw: {
    contact: 0.42,
    dur: 1.0,
    fade: 0.7,
    keys: [
      K(0, { armL: -1.2, armR: -1.2, sprL: -0.14, sprR: 0.14, nod: 0.2 }),
      K(0.14, { armR: -2.3, sprR: -0.1, armL: -1.25, sprL: 0.1, twist: 0.25, legL: -0.25, legR: 0.1, pitch: -0.04 }),
      K(0.28, { armR: -3.45, sprR: -0.12, armL: -1.45, sprL: 0.25, twist: 0.6, legL: -0.6, kneeL: 0.2, legR: 0.35, pitch: -0.2, lean: -0.05, nod: -0.1 }),
      K(0.42, { armR: -2.6, sprR: -0.05, armL: -0.3, sprL: 0.5, twist: -0.35, legL: -0.5, kneeL: 0.55, legR: 0.55, pitch: 0.22, nod: 0.1 }, 'in'),
      K(0.56, { armR: -0.7, sprR: 0.25, armL: 0.3, sprL: 0.5, twist: -0.6, legL: -0.4, kneeL: 0.6, legR: 0.7, pitch: 0.4 }, 'out'),
      K(0.78, { armR: -0.3, sprR: 0.15, armL: 0.0, sprL: 0.3, twist: -0.25, legL: -0.15, kneeL: 0.3, legR: 0.25, pitch: 0.18 }),
      K(1.0, { armR: -0.15, armL: -0.15, sprL: 0.15, sprR: -0.12 }),
    ],
  },
  // Rolled out underarm (right hand): the ball swung back by the hip as he drops into a long low stride,
  // then bowled along the grass, the hand following it out
  roll: {
    contact: 0.38,
    dur: 0.95,
    fade: 0.66,
    keys: [
      K(0, { armL: -1.2, armR: -1.2, sprL: -0.14, sprR: 0.14, nod: 0.2 }),
      K(0.14, { armR: -0.3, sprR: -0.32, armL: -0.9, sprL: 0.3, legL: -0.45, kneeL: 0.3, legR: 0.2, pitch: 0.2, twist: 0.2 }),
      K(0.26, { armR: 0.7, sprR: -0.3, armL: -1.0, sprL: 0.45, legL: -0.9, kneeL: 0.9, legR: 0.55, kneeR: 1.0, pitch: 0.5, twist: 0.4, nod: -0.25 }),
      K(0.38, { armR: -0.55, sprR: -0.15, armL: -0.3, sprL: 0.6, legL: -1.0, kneeL: 1.15, legR: 0.75, kneeR: 1.1, pitch: 0.62, twist: -0.15, nod: -0.35 }, 'in'),
      K(0.52, { armR: -1.35, sprR: -0.1, armL: 0.2, sprL: 0.55, legL: -0.9, kneeL: 1.0, legR: 0.7, kneeR: 0.9, pitch: 0.5, twist: -0.3, nod: -0.3 }, 'out'),
      K(0.75, { armR: -0.7, armL: -0.1, sprL: 0.3, sprR: -0.1, legL: -0.4, kneeL: 0.45, legR: 0.3, pitch: 0.2 }),
      K(0.95, { armR: -0.15, armL: -0.15, sprL: 0.15, sprR: -0.12 }),
    ],
  },
  // keeper's punch off a cross: up off one foot, the other knee driven up as a shield, both fists cocked at
  // the chin and driven up and out through the ball, then down onto the take-off foot
  punch: {
    contact: 0.07,
    dur: 0.62,
    fade: 0.36,
    keys: [
      K(0, { armL: -1.7, armR: -1.7, sprL: -0.12, sprR: 0.12, elbL: 1.7, elbR: 1.7, lift: 0.14, legL: -0.7, kneeL: 1.3, legR: 0.25, nod: -0.25, pitch: 0.06 }),
      K(0.07, { armL: -2.6, armR: -2.6, sprL: -0.14, sprR: 0.14, elbL: 0.05, elbR: 0.05, lift: 0.42, legL: -1.1, kneeL: 1.55, legR: 0.3, footR: 0.4, pitch: -0.14, nod: -0.4, lock: 0.3 }, 'snap'),
      K(0.2, { armL: -2.45, armR: -2.45, sprL: 0.1, sprR: -0.1, elbL: 0.15, elbR: 0.15, lift: 0.36, legL: -0.95, kneeL: 1.4, legR: 0.25, footR: 0.35, pitch: -0.1, nod: -0.25, lock: 0.35 }, 'out'),
      K(0.38, { armL: -1.2, armR: -1.2, sprL: 0.35, sprR: -0.35, elbL: 0.6, elbR: 0.6, lift: 0.04, legL: -0.3, kneeL: 0.6, kneeR: 0.35, pitch: 0.1 }, 'in'),
      K(0.62, { armL: -0.4, armR: -0.4, sprL: 0.2, sprR: -0.2 }),
    ],
  },
  // Na dobieg (W): a driven ball through the lines: laces (toe down), over the ball, and the leg keeps going
  through: {
    contact: 0.07,
    dur: 0.6,
    fade: 0.34,
    keys: [
      K(0, { legR: 0.78, legL: -0.1, kneeL: 0.14, armL: -0.6, sprL: 0.5, armR: 0.42, sprR: -0.32, twist: 0.28, pitch: 0.08, head: -0.1 }),
      K(0.07, { legR: -1.0, legL: 0.2, footR: 0.35, armL: 0.12, sprL: 0.64, armR: -0.52, sprR: -0.36, twist: -0.24, pitch: 0.18 }, 'in'),
      K(0.2, { legR: -1.42, legL: 0.24, footR: 0.42, armL: 0.2, sprL: 0.6, armR: -0.66, sprR: -0.38, twist: -0.32, pitch: 0.22, lift: 0.06 }, 'out'),
      K(0.36, { legR: -0.95, legL: 0.16, kneeL: 0.3, footR: 0.2, armL: 0.06, sprL: 0.42, armR: -0.42, sprR: -0.26, twist: -0.16, pitch: 0.14, nod: 0.08 }),
      K(0.6, { legR: -0.12, armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.1 }),
    ],
  },
  // clipped through with the inside of the foot: the body open to the pass, the boot wrapping round it a little,
  // the shoulders following the ball
  throughClip: {
    base: 'through',
    contact: 0.07,
    dur: 0.56,
    fade: 0.32,
    keys: [
      K(0, { legR: 0.62, kneeR: 1.05, legZR: -0.22, legL: -0.1, kneeL: 0.26, hipYaw: -0.3, twist: 0.05, armL: -0.55, sprL: 0.7, armR: 0.3, sprR: -0.5, pitch: 0.06, nod: 0.2 }),
      K(0.07, { legR: -0.72, kneeR: 0.26, legZR: 0.18, footR: -0.05, legL: 0.16, kneeL: 0.38, hipYaw: 0.2, twist: 0.1, roll: -0.06, armL: -0.2, sprL: 0.95, armR: -0.35, sprR: -0.75, pitch: 0.1, nod: 0.26 }, 'in'),
      K(0.19, { legR: -1.16, kneeR: 0.06, legZR: 0.46, legL: 0.2, kneeL: 0.34, hipYaw: 0.4, twist: 0.38, roll: -0.12, armL: -0.1, sprL: 1.05, armR: -0.5, sprR: -0.9, pitch: 0.04, lift: 0.08, head: 0.1 }, 'out'),
      K(0.34, { legR: -0.6, kneeR: 0.3, legZR: 0.18, legL: 0.12, kneeL: 0.3, hipYaw: 0.16, twist: 0.08, sprL: 0.45, armR: -0.25, sprR: -0.35, pitch: 0.06 }),
      K(0.56, { legR: -0.1, armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.1 }),
    ],
  },
  // Placed curler (Shift / RB): inside of the foot. The hips open at the backswing (kicking hip back, boot
  // swung out), then the leg sweeps across the body and wraps round the ball; he leans away from it,
  // arms wide, shoulders turning after the ball
  finesse: {
    contact: 0.075,
    dur: 0.7,
    fade: 0.44,
    keys: [
      K(0, { legR: 0.82, legZR: -0.34, legL: -0.12, kneeL: 0.22, hipYaw: -0.4, twist: -0.12, roll: -0.06, armL: -0.7, sprL: 0.95, armR: 0.35, sprR: -0.72, pitch: 0.02, head: 0.15 }),
      K(0.075, { legR: -0.88, legZR: 0.3, legL: 0.2, kneeL: 0.32, footR: 0.08, hipYaw: 0.32, twist: 0.14, roll: -0.2, armL: -0.25, sprL: 1.15, armR: -0.4, sprR: -0.92, pitch: 0.06, head: 0.1 }, 'in'),
      K(0.22, { legR: -1.06, legZR: 0.56, legL: 0.24, kneeL: 0.36, hipYaw: 0.5, twist: 0.32, roll: -0.24, armL: -0.15, sprL: 1.05, armR: -0.55, sprR: -0.86, pitch: 0.06, head: 0.05 }, 'out'),
      K(0.42, { legR: -0.42, legZR: 0.3, legL: 0.14, kneeL: 0.3, hipYaw: 0.26, twist: 0.16, roll: -0.1, armL: -0.1, sprL: 0.6, armR: -0.3, sprR: -0.5, pitch: 0.06 }),
      K(0.7, { legR: -0.05, armL: -0.1, sprL: 0.14, armR: -0.12, sprR: -0.12 }),
    ],
  },
  // Podcinka (tap A while shooting): a short knee-led stab under the ball, toe up, leaning back, arms out;
  // the leg stops almost at once
  chip: {
    contact: 0.06,
    dur: 0.52,
    fade: 0.3,
    keys: [
      K(0, { legR: 0.62, kneeR: 0.95, legL: -0.08, kneeL: 0.25, armL: -0.5, sprL: 0.7, armR: 0.2, sprR: -0.6, twist: 0.15, pitch: 0.04 }),
      K(0.06, { legR: -0.78, kneeR: 0.12, footR: -0.38, legL: 0.12, kneeL: 0.36, armL: -0.9, sprL: 1.0, armR: -0.6, sprR: -1.0, twist: -0.08, pitch: -0.22, lift: 0.02 }, 'snap'),
      K(0.14, { legR: -0.86, kneeR: 0.2, footR: -0.42, legL: 0.12, kneeL: 0.42, armL: -1.0, sprL: 1.06, armR: -0.7, sprR: -1.05, twist: -0.06, pitch: -0.27 }, 'out'),
      K(0.28, { legR: -0.3, kneeR: 0.3, legL: 0.08, kneeL: 0.3, armL: -0.5, sprL: 0.6, armR: -0.35, sprR: -0.55, pitch: -0.12 }),
      K(0.52, { armL: -0.1, sprL: 0.12, armR: -0.1, sprR: -0.12 }),
    ],
  },
  // Low volley: flex the support knee, stay over the ball and sweep through.
  lowVolley: {
    contact: 0.06, dur: 0.62, fade: 0.36,
    keys: [
      K(0, { legR: 0.4, kneeR: 1.3, kneeL: 0.45, twist: 0.35, sprL: 0.9 }),
      K(0.06, { legR: -1.05, kneeR: 0.15, footR: 0.48, legL: -0.2, kneeL: 0.5, footL: -0.3, bend: -0.22, pitch: 0.16, hipYaw: 0.32, twist: -0.2, sprL: 1.1, armR: -0.78, sprR: -0.6, nod: 0.28 }),
      K(0.17, { legR: -1.48, legZR: 0.42, kneeR: 0.24, footR: 0.42, legL: 0.14, kneeL: 0.32, bend: -0.32, pitch: 0.22, hipYaw: 0.5, twist: -0.5, sprL: 1.25, armR: -1.04, sprR: -0.66, lift: 0.08 }, 'out'),
      K(0.36, { legR: -0.48, kneeR: 0.6, kneeL: 0.4, sprL: 0.55, sprR: -0.48, pitch: 0.16 }),
      K(0.62, { kneeL: 0.2, kneeR: 0.2, sprL: 0.12, sprR: -0.12 }),
    ],
  },
  // High volley
  // (side-on, the body tipping away, the leg whipped through high; the strike lifts him off the standing foot)
  volley: {
    contact: 0.065,
    dur: 0.8,
    fade: 0.52,
    keys: [
      K(0, { legR: 0.6, legZR: -0.3, kneeR: 1.1, legL: -0.05, kneeL: 0.4, roll: -0.3, pitch: -0.12, armL: -0.7, sprL: 1.3, armR: 0.35, sprR: -0.95, twist: 0.3, hipYaw: -0.25, lift: 0.06, nod: 0.2 }),
      K(0.065, { legR: -1.6, legZR: 0.45, kneeR: 0.08, footR: 0.45, legL: 0.15, kneeL: 0.5, roll: -0.66, pitch: -0.24, armL: 0.1, sprL: 1.5, armR: -0.9, sprR: -1.2, twist: -0.35, hipYaw: 0.35, lift: 0.2, nod: 0.3 }, 'in'),
      K(0.2, { legR: -1.95, legZR: 0.75, footR: 0.5, legL: 0.3, kneeL: 1.0, roll: -0.78, pitch: -0.22, armL: 0.25, sprL: 1.5, armR: -1.1, sprR: -1.15, twist: -0.5, hipYaw: 0.45, lift: 0.42, nod: 0.15 }, 'out'),
      K(0.36, { legR: -0.8, legZR: 0.35, kneeR: 0.3, legL: 0.35, kneeL: 0.9, roll: -0.32, pitch: -0.05, armL: 0.05, sprL: 0.95, armR: -0.6, sprR: -0.7, twist: -0.25, lift: 0.16 }),
      K(0.52, { legR: 0.1, legZR: 0.1, kneeR: 0.5, legL: -0.1, kneeL: 0.3, roll: -0.08, pitch: 0.06, armL: -0.1, sprL: 0.45, armR: -0.3, sprR: -0.35 }),
      K(0.8, { armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.04 }),
    ],
  },
  // Z pierwszej piłki off a ground pass: short backswing, the chest over the ball, laces through it and the
  // follow-through skips him off the turf onto the kicking foot
  oneTimer: {
    contact: 0.06,
    dur: 0.78,
    fade: 0.5,
    keys: [
      K(0, { legR: 0.95, kneeR: 0.9, legL: -0.2, kneeL: 0.3, armL: -1.0, sprL: 0.85, armR: 0.65, sprR: -0.7, twist: 0.5, hipYaw: 0.15, pitch: 0.12, lean: 0.12, nod: 0.2 }),
      K(0.06, { legR: -1.5, kneeR: 0.05, footR: 0.45, legL: 0.32, kneeL: 0.25, armL: 0.7, sprL: 0.95, armR: -1.25, sprR: -0.8, twist: -0.5, hipYaw: -0.2, pitch: 0.24, lean: 0.16, nod: 0.3, lift: 0.1 }, 'in'),
      K(0.18, { legR: -2.1, footR: 0.5, legL: 0.65, kneeL: 1.0, armL: 0.9, sprL: 1.05, armR: -1.5, sprR: -0.9, twist: -0.6, pitch: 0.06, lean: 0.04, nod: 0.2, lift: 0.4 }, 'out'),
      K(0.32, { legR: -0.8, kneeR: 0.35, legL: 0.7, kneeL: 1.2, armL: 0.3, sprL: 0.7, armR: -0.7, sprR: -0.6, twist: -0.25, pitch: 0.14, lift: 0.14 }),
      K(0.48, { legR: 0.15, kneeR: 0.4, legL: -0.2, kneeL: 0.3, armL: -0.1, sprL: 0.35, armR: -0.3, sprR: -0.3, pitch: 0.1 }),
      K(0.78, { armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.05 }),
    ],
  },
  // Running onto a through ball, struck in full stride: low over it, a long last stride, the strike carries
  // him into the air and he lands running
  runStrike: {
    contact: 0.055,
    dur: 0.72,
    fade: 0.44,
    keys: [
      K(0, { legR: 1.15, kneeR: 1.3, legL: -0.45, kneeL: 0.2, armL: -1.2, sprL: 0.6, armR: 0.9, sprR: -0.5, twist: 0.4, pitch: 0.28, lean: 0.15, nod: 0.25, lift: 0.04 }),
      K(0.055, { legR: -1.3, kneeR: 0.05, footR: 0.5, legL: 0.25, kneeL: 0.15, armL: 0.8, sprL: 0.8, armR: -1.3, sprR: -0.7, twist: -0.45, pitch: 0.34, lean: 0.2, nod: 0.3, lift: 0.08 }, 'in'),
      K(0.16, { legR: -2.2, footR: 0.55, legL: 0.65, kneeL: 1.1, armL: 0.95, sprL: 0.95, armR: -1.5, sprR: -0.85, twist: -0.55, pitch: 0.14, lean: 0.06, nod: 0.2, lift: 0.42 }, 'out'),
      K(0.3, { legR: -0.7, kneeR: 0.2, legL: 0.75, kneeL: 1.3, armL: 0.35, sprL: 0.55, armR: -0.8, sprR: -0.55, twist: -0.2, pitch: 0.24, lift: 0.14 }),
      K(0.46, { legR: 0.35, kneeR: 0.6, legL: -0.35, kneeL: 0.25, armL: -0.4, sprL: 0.3, armR: 0.3, sprR: -0.3, pitch: 0.2 }),
      K(0.72, { armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.08 }),
    ],
  },
  // Wybicie: a big hoof. Bigger backswing than a shot, leaning back to get under it, the leg follows through
  // over his head height and the swing pulls him off the ground
  clear: {
    contact: 0.08,
    dur: 0.82,
    fade: 0.52,
    keys: [
      K(0, { legR: 1.25, kneeR: 1.3, legL: -0.18, kneeL: 0.2, armL: -1.3, sprL: 0.9, armR: 0.9, sprR: -0.75, twist: 0.5, pitch: -0.08, lift: 0.04 }),
      K(0.08, { legR: -1.55, kneeR: 0.05, footR: 0.3, legL: 0.3, kneeL: 0.2, armL: 0.75, sprL: 1.0, armR: -1.45, sprR: -0.95, twist: -0.5, pitch: -0.18, lift: 0.18 }, 'in'),
      K(0.24, { legR: -2.15, footR: 0.4, legL: 0.42, kneeL: 0.3, armL: 0.7, sprL: 1.0, armR: -1.5, sprR: -0.9, twist: -0.55, pitch: -0.3, lift: 0.3 }, 'out'),
      K(0.44, { legR: -0.5, legL: 0.4, kneeL: 0.55, armL: 0.2, sprL: 0.6, armR: -0.6, sprR: -0.5, twist: -0.2, pitch: 0.1 }),
      K(0.6, { legR: 0.2, kneeR: 0.5, legL: 0.1, kneeL: 0.3, armL: -0.05, sprL: 0.3, armR: -0.3, sprR: -0.3, pitch: 0.08 }),
      K(0.82, { legL: 0.05, armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.04 }),
    ],
  },
  // hooked away side-on: the boot out wide behind him, the body falling away from the ball, the leg hooks it
  // across and up, the arms flung wide; he comes down turned after it
  clearHook: {
    base: 'clear',
    contact: 0.08,
    dur: 0.84,
    fade: 0.54,
    keys: [
      K(0, { legR: 1.1, legZR: -0.35, kneeR: 1.3, legL: -0.15, kneeL: 0.3, hipYaw: -0.4, roll: -0.15, twist: 0.4, armL: -1.1, sprL: 1.2, armR: 0.6, sprR: -0.9, pitch: -0.1, lift: 0.04 }),
      K(0.08, { legR: -1.3, legZR: 0.3, kneeR: 0.1, footR: 0.3, legL: 0.25, kneeL: 0.3, hipYaw: 0.3, roll: -0.42, twist: -0.3, armL: 0.3, sprL: 1.4, armR: -1.0, sprR: -1.1, pitch: -0.2, lift: 0.16 }, 'in'),
      K(0.24, { legR: -1.9, legZR: 0.7, footR: 0.4, legL: 0.35, kneeL: 0.6, hipYaw: 0.55, roll: -0.52, twist: -0.5, armL: 0.4, sprL: 1.4, armR: -1.2, sprR: -1.1, pitch: -0.26, lift: 0.3 }, 'out'),
      K(0.44, { legR: -0.6, legZR: 0.4, kneeR: 0.3, legL: 0.4, kneeL: 0.7, hipYaw: 0.4, roll: -0.2, twist: -0.2, armL: 0.1, sprL: 0.9, armR: -0.5, sprR: -0.6, pitch: 0.06, lift: 0.04 }),
      K(0.62, { legR: 0.15, kneeR: 0.5, legL: 0.0, kneeL: 0.35, hipYaw: 0.15, sprL: 0.4, armR: -0.3, sprR: -0.3, pitch: 0.08 }),
      K(0.84, { legL: 0.05, armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.04 }),
    ],
  },
  // Throw-in: both hands behind the head, arch back, whip forward and release over the head
  throwin: {
    contact: 0.09,
    dur: 0.6,
    fade: 0.38,
    keys: [
      K(0, { armL: -2.9, armR: -2.9, elbL: 1.2, elbR: 1.2, sprL: 0.15, sprR: -0.15, pitch: -0.22, lean: -0.12, legL: -0.35, legR: 0.25, nod: -0.15 }),
      K(0.09, { armL: -2.3, armR: -2.3, elbL: 0.1, elbR: 0.1, sprL: 0.1, sprR: -0.1, pitch: 0.1, lean: 0.08, legL: -0.4, legR: 0.3, nod: 0.05 }, 'in'),
      K(0.22, { armL: -1.6, armR: -1.6, sprL: 0.12, sprR: -0.12, pitch: 0.2, lean: 0.12, legL: -0.35, legR: 0.3, nod: 0.12 }, 'out'),
      K(0.6, { armL: -0.2, armR: -0.2, sprL: 0.12, sprR: -0.12 }),
    ],
  },
};
// two-handed / keeper actions are not mirrored for left-footers
const KICK_NO_MIRROR = new Set(['throw', 'roll', 'punch', 'throwin']);
// a ball held in one hand (handGrip): how far past the wrist its centre sits, + this share of its radius
const GRIP_PAST = 0.1;
const GRIP_BALL_K = 0.72;
const _gripA = new THREE.Vector3();
const _gripB = new THREE.Vector3();
// strikes at goal: the shooter watches the ball after the contact
const KICK_SHOTS = new Set(['shot', 'shotPower', 'shotPlaced', 'oneTimer', 'runStrike', 'finesse', 'chip', 'volley', 'lowVolley']);
// full-blooded strikes: the leg, the lift and the coil scale with the power
const KICK_DRIVEN = new Set(['shot', 'shotPower', 'volley', 'lowVolley', 'oneTimer', 'runStrike']);
// Follow-through shaped by where the ball went (read on the contact frame, _kickShape): lofted = he leans back
// under it, drilled low = over it, across his body = the leg wraps across and the hips turn through, out to
// his kicking side = the hips stay open. Weight per kick (0 = authored as is; hands kicks never).
const KICK_SHAPE_K = { chip: 0.4, lob: 0.5, clear: 0.6, punt: 0, throw: 0, roll: 0, punch: 0, throwin: 0 };

const TACKLES = {
  // Slide: explosive low-skimming sweep on the hip, extended leading boot, tucked trail knee, dynamic arm flare & spring-up
  slide: {
    dur: 0.72,
    fade: 0.52,
    keys: [
      K(0, { pitch: 0.24, legR: -0.45, legL: 0.42, armL: -0.5, sprL: 0.55, armR: -0.5, sprR: -0.55 }),
      K(0.08, { pitch: -1.16, legR: -0.78, legL: 0.14, kneeL: 1.38, footR: 0.45, nod: 0.42, elbR: 0.35, armL: 1.08, sprL: 0.85, armR: -1.45, sprR: -1.12, roll: 0.22, twist: 0.18 }, 'out'),
      K(0.36, { pitch: -1.08, legR: -0.84, legL: 0.12, kneeL: 1.42, footR: 0.48, nod: 0.4, elbR: 0.35, armL: 1.12, sprL: 0.9, armR: -1.5, sprR: -1.15, roll: 0.18, twist: 0.15 }),
      K(0.5, { pitch: -0.14, legR: -0.28, legL: 0.52, armL: -0.5, sprL: 0.62, armR: -0.82, sprR: -0.68, lift: 0.12 }, 'out'),
      K(0.72, { pitch: 0.06, armL: -0.15, sprL: 0.12, armR: -0.15, sprR: -0.12 }),
    ],
  },
  // Hak: down on the hip with the body turned side-on, the bottom hand planted on the turf, the leading boot
  // swept round in an arc from out wide across the ball's path, the top arm flung up; a roll back up off the hand
  slideHook: {
    dur: 0.72,
    fade: 0.52,
    keys: [
      K(0, { pitch: 0.24, legR: -0.4, legL: 0.4, armL: -0.5, sprL: 0.55, armR: -0.5, sprR: -0.55 }),
      K(0.09, { pitch: -0.98, roll: -0.5, legR: -0.95, legZR: -0.7, legL: 0.16, kneeL: 1.35, footR: 0.35, armL: 0.75, sprL: 1.05, elbL: 0.15, armR: -2.55, sprR: -0.85, nod: 0.38, twist: 0.3 }, 'out'),
      K(0.32, { pitch: -1.02, roll: -0.56, legR: -1.0, legZR: 0.38, hipYaw: -0.38, legL: 0.14, kneeL: 1.4, footR: 0.5, armL: 0.8, sprL: 1.1, elbL: 0.15, armR: -2.8, sprR: -0.95, nod: 0.4, twist: -0.28 }),
      K(0.5, { pitch: -0.2, roll: -0.22, legR: -0.35, legL: 0.5, kneeL: 0.9, armL: -0.3, sprL: 0.9, armR: -1.0, sprR: -0.7, lift: 0.1 }, 'out'),
      K(0.72, { pitch: 0.06, armL: -0.15, sprL: 0.12, armR: -0.15, sprR: -0.12 }),
    ],
  },
  // Bączek: down on the backside with both boots out at the ball, and the momentum spins him round a full turn
  // on the wet grass (TACKLES spin: unsmoothed, like a pirouette), the hands pushing off behind; up facing on
  slideSpin: {
    dur: 0.72,
    fade: 0.52,
    spin: { from: 0.06, to: 0.5 },
    keys: [
      K(0, { pitch: 0.22, legR: -0.4, legL: 0.4, armL: -0.5, sprL: 0.55, armR: -0.5, sprR: -0.55 }),
      K(0.08, { pitch: -0.72, legR: -1.3, legL: -1.15, kneeL: 0.3, footR: 0.45, footL: 0.4, legZL: 0.2, legZR: -0.2, armL: 0.7, sprL: 0.8, elbL: 0.2, armR: 0.7, sprR: -0.8, elbR: 0.2, nod: 0.3 }, 'out'),
      K(0.34, { pitch: -0.68, legR: -1.35, legL: -1.2, kneeL: 0.35, footR: 0.45, footL: 0.4, legZL: 0.28, legZR: -0.28, armL: -1.4, sprL: 1.35, armR: -1.4, sprR: -1.35, nod: 0.25 }),
      K(0.52, { pitch: -0.05, legR: -0.3, legL: 0.5, kneeL: 0.9, armL: -0.6, sprL: 0.6, armR: -0.6, sprR: -0.6, lift: 0.1 }, 'out'),
      K(0.72, { pitch: 0.06, armL: -0.15, sprL: 0.12, armR: -0.15, sprR: -0.12 }),
    ],
  },
  // Nożyce: a little take-off, the legs scissor through at the ball one after the other in the air, a thump
  // onto the backside with the hands behind, then up
  slideScissor: {
    dur: 0.72,
    fade: 0.54,
    keys: [
      K(0, { pitch: 0.22, legR: -0.4, legL: 0.4, armL: -0.5, sprL: 0.55, armR: -0.5, sprR: -0.55 }),
      K(0.07, { pitch: -0.5, lift: 0.32, legR: -1.5, footR: 0.5, legL: 0.25, kneeL: 1.0, armL: -2.3, sprL: 0.9, armR: -1.9, sprR: -0.95, nod: 0.3 }, 'out'),
      K(0.17, { pitch: -0.82, lift: 0.3, legR: -0.55, kneeR: 0.6, legL: -1.6, footL: 0.5, armL: -1.5, sprL: 1.1, armR: -2.6, sprR: -1.0, nod: 0.35, twist: -0.22 }),
      K(0.27, { pitch: -0.98, lift: 0.04, legR: -1.45, footR: 0.45, legL: -0.75, kneeL: 0.55, armL: 0.55, sprL: 0.85, elbL: 0.2, armR: 0.5, sprR: -0.85, elbR: 0.2, nod: 0.42 }, 'in'),
      K(0.4, { pitch: -0.9, legR: -1.38, footR: 0.4, legL: -0.8, kneeL: 0.6, armL: 0.5, sprL: 0.8, armR: 0.45, sprR: -0.8, nod: 0.35 }),
      K(0.55, { pitch: -0.1, legR: -0.3, legL: 0.5, kneeL: 0.9, armL: -0.5, sprL: 0.6, armR: -0.5, sprR: -0.6, lift: 0.1 }, 'out'),
      K(0.72, { pitch: 0.06, armL: -0.15, sprL: 0.12, armR: -0.15, sprR: -0.12 }),
    ],
  },
  // Standing poke: crisp, rapid lunge stabbing the leading boot at the ball with instant recovery
  poke: {
    dur: 0.44,
    fade: 0.24,
    keys: [
      K(0, { pitch: 0.08, legR: 0.35, legL: -0.14, armL: -0.35, sprL: 0.35, armR: 0.25, sprR: -0.35 }),
      K(0.06, { pitch: 0.34, legR: -1.36, legL: 0.68, kneeL: 0.72, footR: 0.35, armL: -1.05, sprL: 0.68, armR: 0.72, sprR: -0.72, twist: -0.28, hipYaw: -0.2 }, 'snap'),
      K(0.2, { pitch: 0.28, legR: -1.18, legL: 0.62, kneeL: 0.62, footR: 0.28, armL: -0.9, sprL: 0.58, armR: 0.62, sprR: -0.62, twist: -0.22, hipYaw: -0.14 }),
      K(0.44, { pitch: 0.06, legR: -0.15, legL: 0.12, armL: -0.18, sprL: 0.14, armR: -0.15, sprR: -0.14 }),
    ],
  },
  // Ofiarny blok (matchEngine._startBlock): he throws himself into the shot's way, as big as he can make himself:
  // leaning back, the leading leg stretched across the line, the other knee bent under him, both arms flung wide
  block: {
    dur: 0.62,
    fade: 0.4,
    keys: [
      K(0, { pitch: 0.1, legR: -0.3, legL: 0.25, armL: -0.3, sprL: 0.5, armR: -0.3, sprR: -0.5 }),
      K(0.07, { pitch: -0.5, legR: -1.25, legL: 0.55, kneeL: 0.9, footR: 0.4, legZL: 0.35, legZR: -0.45, armL: 0.4, sprL: 1.35, armR: 0.4, sprR: -1.35, roll: 0.16, twist: 0.3, nod: 0.3, lift: 0.1 }, 'out'),
      K(0.3, { pitch: -0.62, legR: -1.3, legL: 0.5, kneeL: 1.0, footR: 0.42, legZL: 0.35, legZR: -0.45, armL: 0.5, sprL: 1.4, armR: 0.5, sprR: -1.4, roll: 0.14, twist: 0.26, nod: 0.3 }),
      K(0.46, { pitch: -0.12, legR: -0.3, legL: 0.45, armL: -0.4, sprL: 0.6, armR: -0.6, sprR: -0.6, lift: 0.1 }, 'out'),
      K(0.62, { pitch: 0.06, armL: -0.15, sprL: 0.12, armR: -0.15, sprR: -0.12 }),
    ],
  },
};

// Skill moves / zwody (engine: src/game/skillMoves.js, snapshot `skillMove: { kind, t, dur, side }`).
// Authored for side = +1 (the move goes to the player's LEFT); side = -1 is mirrored. Times = engine seconds.
const SKILLS = {
  // Przerzutka: the right boot circles over the ball (body dips right), then he explodes off it to the left
  stepover: {
    fade: 0.4,
    keys: [
      K(0, { legR: 0.1, legL: 0.05, armL: -0.25, sprL: 0.3, armR: -0.2, sprR: -0.3 }),
      K(0.07, { legR: -0.85, legL: 0.18, roll: 0.16, twist: -0.32, sprL: 0.75, sprR: -0.55, armL: -0.4, armR: 0.25, pitch: 0.04, head: -0.2, lift: 0.05 }, 'out'),
      K(0.15, { legR: -0.35, legL: 0.25, roll: 0.24, twist: -0.42, sprL: 0.85, sprR: -0.45, armL: -0.55, armR: 0.35, pitch: 0.06, head: -0.25, lift: 0.02 }),
      K(0.21, { legR: 0.2, legL: -0.15, roll: 0.06, twist: 0.1, sprL: 0.55, sprR: -0.7, armL: 0.2, armR: -0.6, pitch: 0.12, head: 0.25 }, 'in'),
      K(0.3, { legR: 0.62, legL: -0.7, roll: -0.24, twist: 0.3, sprL: 0.45, sprR: -0.75, armL: 0.55, armR: -0.85, pitch: 0.24, head: 0.35, lift: 0.08 }, 'snap'),
      K(0.5, { legR: 0.2, legL: -0.25, roll: -0.08, twist: 0.08, sprL: 0.2, sprR: -0.25, armL: 0.15, armR: -0.3, pitch: 0.12 }),
    ],
  },
  // Ruleta Marsylijska: sole on the ball, a full turn on the spot of the standing leg, arms out wide
  roulette: {
    fade: 0.5,
    keys: [
      K(0, { legR: 0.05, armL: -0.2, sprL: 0.3, armR: -0.2, sprR: -0.3 }),
      K(0.08, { legR: -0.55, legL: 0.12, sprL: 0.95, sprR: -0.95, armL: -0.35, armR: -0.35, pitch: -0.08, lift: 0.04 }, 'out'),
      K(0.22, { legR: 0.05, legL: -0.45, sprL: 1.05, sprR: -1.05, armL: -0.5, armR: -0.5, pitch: -0.04, lift: 0.07 }),
      K(0.36, { legR: -0.5, legL: 0.2, sprL: 0.95, sprR: -0.95, armL: -0.35, armR: -0.35, pitch: 0.0, lift: 0.04 }),
      K(0.5, { legR: 0.25, legL: -0.35, sprL: 0.6, sprR: -0.6, armL: 0.0, armR: -0.2, pitch: 0.12 }),
      K(0.62, { legR: 0.1, legL: -0.1, sprL: 0.25, sprR: -0.25, pitch: 0.08 }),
    ],
    spin: { from: 0.06, to: 0.5 }, // full turn (applied unsmoothed via the 'spin' channel)
  },
  // Elastico: outside of the right boot shows the ball out to the right (body follows), the inside snaps it
  // back across, and he is gone to the left
  elastico: {
    fade: 0.4,
    keys: [
      K(0, { legR: 0.1, legL: 0.05, armL: -0.25, sprL: 0.3, armR: -0.2, sprR: -0.3 }),
      K(0.08, { legR: -0.72, legZR: -0.38, legL: 0.22, roll: 0.22, twist: -0.4, hipYaw: -0.3, sprL: 0.85, sprR: -0.45, armL: -0.5, armR: 0.25, pitch: 0.05, head: -0.3, lift: 0.04 }, 'out'),
      K(0.13, { legR: -0.62, legZR: -0.05, legL: 0.2, roll: 0.12, twist: -0.1, hipYaw: 0.1, sprL: 0.75, sprR: -0.6, armL: -0.2, armR: 0.05, pitch: 0.07, head: -0.1 }, 'snap'),
      K(0.18, { legR: -0.35, legZR: 0.3, legL: 0.05, roll: -0.08, twist: 0.3, hipYaw: 0.38, sprL: 0.55, sprR: -0.75, armL: 0.2, armR: -0.5, pitch: 0.12, head: 0.25 }, 'snap'),
      K(0.27, { legR: 0.6, legL: -0.72, roll: -0.26, twist: 0.32, sprL: 0.45, sprR: -0.8, armL: 0.6, armR: -0.85, pitch: 0.26, head: 0.35, lift: 0.08 }, 'snap'),
      K(0.5, { legR: 0.2, legL: -0.25, roll: -0.08, twist: 0.08, sprL: 0.2, sprR: -0.25, armL: 0.15, armR: -0.3, pitch: 0.12 }),
    ],
  },
  // Tęcza: ball clamped between the feet, the right heel kicks up behind and flips it over his head, he looks
  // up after it and sets off (the normal run takes over for the chase: `end` < the move length)
  rainbow: {
    fade: 0.42,
    end: 0.62,
    keys: [
      K(0, { legR: 0.1, legL: -0.1, armL: -0.2, sprL: 0.3, armR: -0.2, sprR: -0.3 }),
      K(0.1, { legL: -0.32, legR: 0.3, kneeR: 0.5, pitch: 0.12, sprL: 0.5, sprR: -0.5, armL: -0.3, armR: -0.25, head: -0.25, lift: 0.0 }, 'out'),
      K(0.17, { legL: -0.12, legR: 0.45, kneeR: 1.0, pitch: 0.26, sprL: 0.65, sprR: -0.65, armL: -0.55, armR: -0.45, head: -0.3, lift: 0.04 }),
      K(0.24, { legL: 0.05, legR: 0.75, kneeR: 2.05, footR: 0.5, pitch: 0.42, sprL: 0.9, sprR: -0.9, armL: -0.9, armR: -0.75, head: -0.1, lift: 0.12 }, 'snap'),
      K(0.34, { legL: -0.15, legR: 0.4, kneeR: 1.35, pitch: 0.2, sprL: 0.7, sprR: -0.7, armL: -0.5, armR: -0.4, head: 0.45, nod: 0.3, lift: 0.08 }, 'out'),
      K(0.46, { legL: 0.45, legR: -0.5, pitch: 0.2, sprL: 0.3, sprR: -0.3, armL: -0.55, armR: 0.45, head: 0.35, nod: 0.2 }),
      K(0.62, { legL: -0.45, legR: 0.45, pitch: 0.18, sprL: 0.2, sprR: -0.2, armL: 0.45, armR: -0.5, head: 0.2 }),
    ],
  },
  // ZAMACH-ZMYŁKA (skillMoves.js startFakeShot): from the drawn-back shot the leg whips through the air
  // over the ball, comes down with the sole on it and drags it across to the left, then he is gone that way
  fakeshot: {
    fade: 0.36,
    keys: [
      K(0, { legR: 0.9, legL: -0.12, armL: -1.0, sprL: 0.7, armR: 0.65, sprR: -0.55, twist: 0.4, pitch: -0.1, lift: 0.02 }),
      K(0.09, { legR: -1.45, legL: 0.28, armL: 0.55, sprL: 0.85, armR: -1.2, sprR: -0.75, twist: -0.4, pitch: 0.18, lift: 0.1, head: -0.1 }, 'snap'),
      K(0.17, { legR: -0.72, kneeR: 0.55, legZR: 0.18, legL: 0.25, armL: 0.3, sprL: 0.8, armR: -0.8, sprR: -0.7, twist: -0.22, pitch: 0.12, lift: 0.05, nod: 0.2 }, 'out'),
      K(0.25, { legR: -0.32, kneeR: 0.4, legZR: 0.52, footR: -0.25, legL: 0.1, roll: 0.14, sprL: 0.75, sprR: -0.6, armL: -0.3, armR: 0.2, head: -0.22, pitch: 0.06, nod: 0.25 }, 'in'),
      K(0.33, { legR: 0.55, legL: -0.65, roll: -0.2, twist: 0.28, sprL: 0.45, sprR: -0.75, armL: 0.5, armR: -0.8, pitch: 0.22, head: 0.3, lift: 0.07 }, 'snap'),
      K(0.46, { legR: 0.2, legL: -0.25, roll: -0.06, twist: 0.06, sprL: 0.2, sprR: -0.25, armL: 0.15, armR: -0.3, pitch: 0.12 }),
    ],
  },
  // PUŚĆ! (letItRun.js): he sells the first touch (shoulders to one side, eyes down), then opens his legs wide
  // in a little hop and lets the ball run between his boots, arms out; looks after it as it goes on
  dummy: {
    fade: 0.4,
    keys: [
      K(0, { legR: 0.1, legL: 0.05, armL: -0.25, sprL: 0.3, armR: -0.2, sprR: -0.3, nod: 0.15 }),
      K(0.07, { legR: -0.3, legL: 0.1, twist: -0.3, roll: 0.1, sprL: 0.55, sprR: -0.45, armL: -0.45, armR: 0.2, pitch: 0.12, nod: 0.3 }, 'out'),
      K(0.15, { legZR: -0.46, legZL: 0.46, kneeL: 0.4, kneeR: 0.4, lift: 0.07, twist: 0.08, sprL: 0.9, sprR: -0.9, armL: -0.55, armR: -0.55, pitch: 0.14, nod: 0.38 }, 'snap'),
      K(0.32, { legZR: -0.48, legZL: 0.48, kneeL: 0.44, kneeR: 0.44, lift: 0.03, sprL: 0.85, sprR: -0.85, armL: -0.45, armR: -0.45, pitch: 0.1, nod: 0.3, head: 0.35 }),
      K(0.55, { legZR: -0.08, legZL: 0.08, kneeL: 0.12, kneeR: 0.12, sprL: 0.3, sprR: -0.3, pitch: 0.04, head: 0.45 }, 'in'),
    ],
  },
  // Cofnięcie: lean back, sole on top of the ball, drag it back under the body, then turn away
  dragback: {
    fade: 0.34,
    keys: [
      K(0, { legR: -0.2, armL: -0.3, sprL: 0.4, armR: -0.2, sprR: -0.4 }),
      K(0.08, { legR: -0.95, legL: 0.12, pitch: -0.2, sprL: 0.8, sprR: -0.75, armL: -0.55, armR: -0.4, lift: 0.06, head: 0.05 }, 'out'),
      K(0.22, { legR: -0.55, legL: 0.2, pitch: -0.24, sprL: 0.85, sprR: -0.8, armL: -0.5, armR: -0.45, lift: 0.04 }),
      K(0.3, { legR: 0.35, legL: -0.2, pitch: -0.05, sprL: 0.6, sprR: -0.65, armL: -0.2, armR: 0.1, twist: 0.35, head: 0.4 }, 'in'),
      K(0.46, { legR: 0.15, legL: -0.15, pitch: 0.12, sprL: 0.3, sprR: -0.3, twist: 0.1, head: 0.15 }),
    ],
  },
};

// Headers in open play (engine: src/game/aerials.js, snapshot `aerial: { kind, t, contactT, side }`).
// Times in seconds with the contact at `contact`; the engine's real contact time is mapped onto it (the
// run-up part is stretched, everything after the touch plays at real speed). The engine lifts the body
// (pos.y += airY), these are the limbs: arched back and eyes on the ball, then the nod through it.
const AERIALS = {
  header: {
    contact: 0.24,
    end: 0.62,
    fade: 0.44,
    keys: [
      K(0, { legL: -0.15, legR: 0.1, kneeL: 0.7, kneeR: 0.6, armL: 0.3, armR: 0.3, sprL: 0.3, sprR: -0.3, pitch: 0.16, nod: -0.1 }),
      K(0.1, { legL: -0.7, kneeL: 1.4, legR: 0.3, kneeR: 0.5, footL: 0.3, footR: 0.4, armL: -2.2, armR: -1.9, sprL: 0.6, sprR: -0.6, elbL: 0.5, elbR: 0.5, pitch: -0.12, lean: -0.1, nod: -0.3 }, 'out'),
      K(0.21, { legL: 0.3, kneeL: 1.2, legR: 0.45, kneeR: 1.35, armL: -1.5, armR: -1.3, sprL: 0.95, sprR: -0.95, elbL: 0.7, elbR: 0.7, pitch: -0.3, lean: -0.28, nod: -0.4 }),
      K(0.27, { legL: -0.3, kneeL: 0.6, legR: -0.15, kneeR: 0.7, armL: 0.5, armR: 0.6, sprL: 0.7, sprR: -0.7, pitch: 0.34, lean: 0.2, nod: 0.5 }, 'snap'),
      K(0.4, { legL: -0.2, legR: 0.1, kneeL: 0.7, kneeR: 0.6, armL: 0.1, armR: 0.2, sprL: 0.5, sprR: -0.5, pitch: 0.22, lean: 0.1, nod: 0.25 }),
      K(0.62, { kneeL: 0.25, kneeR: 0.25, armL: -0.2, armR: -0.2, sprL: 0.15, sprR: -0.15, pitch: 0.06 }),
    ],
  },
  // Nożyce: off the ground side-on, the free leg swings up first, the kicking leg scissors through it
  // high and he comes down on his side / back, then up
  scissor: {
    contact: 0.22,
    end: 0.98,
    fade: 0.8,
    keys: [
      K(0, { legL: -0.2, legR: 0.3, kneeL: 0.6, kneeR: 0.5, armL: -0.6, armR: -0.5, sprL: 0.6, sprR: -0.6, pitch: 0.05, nod: 0.1 }),
      K(0.12, { legL: -1.5, kneeL: 0.5, legR: 0.3, kneeR: 1.1, armL: -0.2, armR: -1.0, sprL: 1.2, sprR: -1.0, pitch: -0.55, roll: -0.45, twist: 0.3, nod: 0.3, fwd: 0.3, sway: -0.3 }, 'out'),
      K(0.22, { legL: -0.5, kneeL: 0.7, legR: -2.2, legZR: 0.3, footR: 0.4, armL: 0.6, armR: -1.3, sprL: 1.4, sprR: -1.2, pitch: -0.9, roll: -0.75, twist: -0.4, hipYaw: 0.3, nod: 0.4, fwd: 0.6, sway: -0.7 }, 'snap'),
      K(0.36, { legL: -0.3, kneeL: 0.9, legR: -1.7, footR: 0.3, armL: 0.8, armR: -1.0, sprL: 1.3, sprR: -1.1, pitch: -1.05, roll: -0.85, twist: -0.3, nod: 0.35, fwd: 0.65, sway: -0.75 }),
      K(0.52, { legL: -0.5, kneeL: 1.1, legR: -1.0, kneeR: 0.7, armL: 0.6, armR: -0.6, sprL: 1.2, sprR: -1.0, pitch: -1.15, roll: -0.95, nod: 0.35, fwd: 0.65, sway: -0.75 }, 'in'),
      K(0.66, { legL: -0.9, kneeL: 1.6, legR: -0.7, kneeR: 1.4, armL: 0.2, armR: -0.3, sprL: 0.9, sprR: -0.8, pitch: -0.8, roll: -0.5, nod: 0.3, fwd: 0.45, sway: -0.5 }),
      K(0.82, { legL: -0.3, kneeL: 1.1, legR: 0.3, kneeR: 0.8, armL: -0.4, armR: -0.4, sprL: 0.4, sprR: -0.4, pitch: 0.22, fwd: 0.1, sway: -0.1 }, 'out'),
      K(0.98, { pitch: 0.05 }),
    ],
  },
  // Przewrotka: back to the goal, he throws himself backwards, the free leg goes up first and the kicking leg
  // whips over his head; arms out for balance, down on his back, rolls up
  bicycle: {
    contact: 0.24,
    end: 1.18,
    fade: 0.98,
    keys: [
      K(0, { legL: -0.2, legR: 0.3, kneeL: 0.8, kneeR: 0.6, armL: -0.5, armR: -0.5, sprL: 0.5, sprR: -0.5, pitch: 0.1, nod: 0.1 }),
      K(0.1, { legL: -1.5, kneeL: 0.5, legR: 0.2, kneeR: 0.9, footR: 0.4, armL: -0.7, armR: -0.7, sprL: 1.2, sprR: -1.2, pitch: -0.7, nod: 0.3, fwd: 0.5, lift: 0.1 }, 'out'),
      K(0.19, { legL: -1.0, kneeL: 0.6, legR: -0.9, kneeR: 1.25, armL: -0.2, armR: -0.2, sprL: 1.4, sprR: -1.4, pitch: -1.25, nod: 0.4, fwd: 0.85, lift: 0.08 }),
      K(0.24, { legL: -0.3, kneeL: 0.55, legR: -1.7, kneeR: 0.05, footR: 0.4, armL: 0.3, armR: 0.3, sprL: 1.3, sprR: -1.3, pitch: -1.45, nod: 0.4, fwd: 0.95, lift: 0.05 }, 'snap'),
      K(0.36, { legL: -0.5, kneeL: 0.7, legR: -2.1, footR: 0.3, armL: 0.45, armR: 0.45, sprL: 1.25, sprR: -1.25, pitch: -1.5, nod: 0.45, fwd: 0.95 }),
      K(0.54, { legL: -1.2, kneeL: 0.9, legR: -1.45, kneeR: 0.9, armL: 0.5, armR: 0.5, sprL: 1.2, sprR: -1.2, pitch: -1.5, nod: 0.5, fwd: 0.95 }, 'in'),
      K(0.7, { legL: -0.9, kneeL: 1.4, legR: -0.7, kneeR: 1.3, armL: 0.3, armR: 0.3, sprL: 0.9, sprR: -0.9, pitch: -1.25, nod: 0.45, fwd: 0.8 }),
      K(0.86, { legL: -1.3, kneeL: 1.9, legR: -1.2, kneeR: 1.8, armL: -0.6, armR: -0.6, sprL: 0.5, sprR: -0.5, pitch: -0.65, nod: 0.3, fwd: 0.45 }),
      K(1.02, { legL: -0.3, kneeL: 1.1, legR: 0.2, kneeR: 0.9, armL: -0.4, armR: -0.4, sprL: 0.4, sprR: -0.4, pitch: 0.25, fwd: 0.1 }, 'out'),
      K(1.18, { pitch: 0.05 }),
    ],
  },
  // Szczupak: he throws himself at the ball. Arms swing through and the back foot drives him off the turf,
  // the body flies from the hips (fwd pulls the boots back under them) head up and eyes on the ball, the
  // neck snaps through it with the arms swept wide; hands and chest take the landing, a short slide with
  // the heels kicked up, then a knee under him and up
  dive: {
    contact: 0.26,
    end: 1.05,
    fade: 0.9,
    keys: [
      K(0, { pitch: 0.3, lean: 0.1, legL: -0.55, kneeL: 1.05, legR: 0.35, kneeR: 0.3, armL: 0.55, armR: 0.55, sprL: 0.25, sprR: -0.25, nod: -0.15 }),
      K(0.1, { pitch: 0.95, fwd: -0.4, lift: 0.24, lean: -0.05, legL: 0.1, kneeL: 0.55, legR: 0.62, kneeR: 0.08, footR: 0.45, armL: -1.7, armR: -1.7, sprL: 0.3, sprR: -0.3, nod: -0.6 }, 'out'),
      K(0.2, { pitch: 1.34, fwd: -0.66, lift: 0.12, lean: -0.2, legL: 0.3, kneeL: 0.5, legR: 0.45, kneeR: 0.8, armL: -2.75, armR: -2.75, sprL: 0.3, sprR: -0.3, elbL: 0.15, elbR: 0.15, nod: -0.95 }, 'out'),
      K(0.26, { pitch: 1.42, fwd: -0.7, lift: 0.05, lean: -0.08, legL: 0.4, kneeL: 0.7, legR: 0.5, kneeR: 1.0, armL: -2.0, armR: -2.0, sprL: 0.95, sprR: -0.95, nod: -0.3 }, 'snap'),
      K(0.38, { pitch: 1.45, fwd: -0.7, lean: -0.2, legL: 0.5, kneeL: 1.05, legR: 0.55, kneeR: 1.3, armL: -2.3, armR: -2.3, sprL: 0.6, sprR: -0.6, elbL: 0.7, elbR: 0.7, nod: -0.8 }),
      K(0.48, { pitch: 1.47, fwd: -0.7, lean: -0.25, legL: 0.5, kneeL: 1.25, legR: 0.55, kneeR: 1.45, armL: -2.4, armR: -2.4, sprL: 0.45, sprR: -0.45, elbL: 0.95, elbR: 0.95, nod: -0.9 }, 'in'),
      K(0.63, { pitch: 1.45, fwd: -0.7, lean: -0.3, legL: 0.2, kneeL: 0.6, legR: 0.25, kneeR: 0.85, armL: -2.3, armR: -2.3, sprL: 0.4, sprR: -0.4, elbL: 1.0, elbR: 1.0, nod: -1.0 }, 'out'),
      K(0.79, { pitch: 1.05, fwd: -0.5, lean: -0.1, legL: -1.3, kneeL: 1.9, legR: 0.3, kneeR: 0.9, armL: -1.5, armR: -1.5, sprL: 0.3, sprR: -0.3, elbL: 0.2, elbR: 0.2, nod: -0.7 }),
      K(0.93, { pitch: 0.4, fwd: -0.12, legL: -0.7, kneeL: 1.3, legR: 0.25, kneeR: 0.6, armL: -0.5, armR: -0.2, sprL: 0.3, sprR: -0.3, nod: -0.15 }, 'out'),
      K(1.05, { pitch: 0.05 }),
    ],
  },
};
// Header looks (aerials.js headerStyle -> snapshot aerial.style; the plain 'header' above is the fallback).
// Contact at 0.24 like it; side +1 = the ball comes past his left (mirrored for the right).
Object.assign(AERIALS, {
  // Near-post glance. The hips hold the line while the head turns across the cross.
  hdGlance: {
    contact: 0.24, end: 0.64, fade: 0.43,
    keys: [
      K(0, { legL: -0.3, kneeL: 0.8, kneeR: 0.5, armL: 0.4, armR: 0.2, pitch: 0.18 }),
      K(0.14, { legL: -0.85, kneeL: 1.3, legR: 0.35, kneeR: 0.85, armL: -1.1, sprL: 1, armR: -1.5, sprR: -0.85, elbR: 0.9, twist: -0.42, bend: 0.18, head: -0.5, nod: -0.26 }),
      K(0.24, { legL: -0.45, kneeL: 1.1, legR: 0.28, kneeR: 1, sprL: 1.15, sprR: -0.85, elbL: 0.7, armR: -0.6, hipYaw: -0.24, twist: 0.21, bend: -0.26, head: 0.48, nod: 0.14 }, 'snap'),
      K(0.34, { legL: -0.25, kneeL: 0.65, kneeR: 0.75, sprL: 0.7, sprR: -1, armR: -0.9, twist: 0.54, bend: -0.32, head: 0.7, pitch: 0.17 }, 'out'),
      K(0.64, { kneeL: 0.4, kneeR: 0.3, sprL: 0.25, sprR: -0.25, pitch: 0.08 }),
    ],
  },
  // At goal off a real leap: one-footed spring with the knee driven up and the arms swung high, then cocked
  // like a bow (back arched, heels up behind, elbows drawn back) and the whole body whips through the ball
  hdPower: {
    contact: 0.24,
    end: 0.66,
    fade: 0.46,
    keys: [
      K(0, { legL: -0.2, legR: 0.15, kneeL: 0.8, kneeR: 0.7, armL: 0.45, armR: 0.45, sprL: 0.3, sprR: -0.3, pitch: 0.2, lean: 0.08, nod: -0.1 }),
      K(0.09, { legL: -1.0, kneeL: 1.55, footL: 0.3, legR: 0.25, kneeR: 0.35, footR: 0.5, armL: -2.5, armR: -2.2, sprL: 0.45, sprR: -0.45, elbL: 0.4, elbR: 0.4, pitch: -0.05, lean: -0.05, nod: -0.35 }, 'out'),
      K(0.19, { legL: 0.1, kneeL: 1.5, legR: 0.5, kneeR: 1.6, footL: 0.4, footR: 0.4, armL: -1.3, armR: -1.2, sprL: 1.15, sprR: -1.15, elbL: 1.1, elbR: 1.1, pitch: -0.36, lean: -0.36, nod: -0.5 }),
      K(0.25, { legL: -0.55, kneeL: 0.7, legR: -0.4, kneeR: 0.8, armL: 0.55, armR: 0.65, sprL: 0.65, sprR: -0.65, elbL: 0.6, elbR: 0.6, pitch: 0.42, lean: 0.3, nod: 0.62 }, 'snap'),
      K(0.38, { legL: -0.3, kneeL: 0.8, legR: 0.0, kneeR: 0.7, armL: 0.15, armR: 0.25, sprL: 0.5, sprR: -0.5, pitch: 0.26, lean: 0.14, nod: 0.3 }),
      K(0.66, { kneeL: 0.25, kneeR: 0.25, armL: -0.2, armR: -0.2, sprL: 0.15, sprR: -0.15, pitch: 0.06 }),
    ],
  },
  // At goal off a short hop (a ball at head height): up on the toes, a lean back, then the nod from the waist
  hdNod: {
    contact: 0.24,
    end: 0.62,
    fade: 0.42,
    keys: [
      K(0, { kneeL: 0.5, kneeR: 0.5, legL: -0.15, legR: -0.1, armL: -0.3, armR: -0.3, sprL: 0.4, sprR: -0.4, pitch: 0.12, nod: -0.1 }),
      K(0.1, { kneeL: 0.25, kneeR: 0.3, legL: -0.1, legR: 0.05, footL: 0.45, footR: 0.45, armL: -0.9, armR: -0.8, sprL: 0.7, sprR: -0.7, elbL: 0.7, elbR: 0.7, pitch: -0.08, lean: -0.08, nod: -0.35 }, 'out'),
      K(0.2, { kneeL: 0.3, kneeR: 0.35, footL: 0.4, footR: 0.4, armL: -0.8, armR: -0.7, sprL: 0.85, sprR: -0.85, elbL: 0.8, elbR: 0.8, pitch: -0.14, lean: -0.22, nod: -0.45 }),
      K(0.26, { kneeL: 0.35, kneeR: 0.4, armL: -0.2, armR: -0.1, sprL: 0.6, sprR: -0.6, elbL: 0.5, elbR: 0.5, pitch: 0.18, lean: 0.38, nod: 0.6 }, 'snap'),
      K(0.4, { kneeL: 0.5, kneeR: 0.45, armL: -0.15, armR: -0.1, sprL: 0.4, sprR: -0.4, pitch: 0.14, lean: 0.18, nod: 0.3 }),
      K(0.62, { kneeL: 0.2, kneeR: 0.2, armL: -0.15, armR: -0.15, sprL: 0.15, sprR: -0.15, pitch: 0.05 }),
    ],
  },
  // Clearance: off both feet, knees up, elbows up and out (his space), chin tucked, then the forehead drives
  // UP through the ball and his eyes follow it
  hdClear: {
    contact: 0.24,
    end: 0.64,
    fade: 0.44,
    keys: [
      K(0, { legL: -0.1, legR: -0.1, kneeL: 0.95, kneeR: 0.95, armL: 0.35, armR: 0.35, sprL: 0.35, sprR: -0.35, pitch: 0.24, lean: 0.12, nod: 0.05 }),
      K(0.1, { legL: 0.05, legR: 0.05, kneeL: 0.2, kneeR: 0.2, footL: 0.5, footR: 0.5, armL: -1.9, armR: -1.9, sprL: 0.9, sprR: -0.9, elbL: 1.1, elbR: 1.1, pitch: -0.04, lean: -0.04, nod: -0.4 }, 'out'),
      K(0.2, { legL: -0.55, legR: -0.45, kneeL: 1.25, kneeR: 1.2, footL: 0.3, footR: 0.3, armL: -1.5, armR: -1.5, sprL: 1.25, sprR: -1.25, elbL: 1.3, elbR: 1.3, pitch: 0.04, lean: 0.06, nod: -0.05 }),
      K(0.26, { legL: -0.35, legR: -0.25, kneeL: 1.0, kneeR: 0.95, armL: -1.2, armR: -1.2, sprL: 1.2, sprR: -1.2, elbL: 1.0, elbR: 1.0, pitch: -0.2, lean: -0.24, nod: -0.62 }, 'snap'),
      K(0.4, { legL: -0.2, legR: 0.0, kneeL: 0.8, kneeR: 0.7, armL: -0.7, armR: -0.7, sprL: 0.8, sprR: -0.8, elbL: 0.6, elbR: 0.6, pitch: -0.1, lean: -0.12, nod: -0.4 }),
      K(0.64, { kneeL: 0.25, kneeR: 0.25, armL: -0.2, armR: -0.2, sprL: 0.18, sprR: -0.18, pitch: 0.04, nod: -0.1 }),
    ],
  },
  // Flick-on: turned into the ball, the near shoulder dipped, and the head flicks across it (a glance)
  hdFlick: {
    contact: 0.24,
    end: 0.62,
    fade: 0.42,
    keys: [
      K(0, { legL: -0.1, legR: 0.1, kneeL: 0.7, kneeR: 0.6, armL: 0.2, armR: 0.3, sprL: 0.3, sprR: -0.3, pitch: 0.15, nod: -0.1 }),
      K(0.1, { legL: -0.75, kneeL: 1.4, footL: 0.3, legR: 0.2, kneeR: 0.4, footR: 0.45, armL: -1.6, armR: -2.0, sprL: 0.9, sprR: -0.5, elbL: 0.6, elbR: 0.4, pitch: -0.08, lean: -0.06, nod: -0.35, head: 0.3 }, 'out'),
      K(0.2, { legL: -0.3, kneeL: 1.2, legR: 0.35, kneeR: 1.0, armL: -1.2, armR: -1.5, sprL: 1.1, sprR: -0.8, elbL: 0.8, elbR: 0.6, pitch: -0.12, lean: -0.1, roll: -0.18, twist: -0.25, nod: -0.25, head: 0.45 }),
      K(0.26, { legL: -0.2, kneeL: 0.9, legR: 0.15, kneeR: 0.8, armL: -0.9, armR: -0.6, sprL: 0.95, sprR: -0.9, elbL: 0.6, elbR: 0.5, pitch: 0.04, lean: 0.02, roll: 0.1, twist: 0.3, nod: 0.05, head: -0.4 }, 'snap'),
      K(0.4, { legL: -0.15, kneeL: 0.7, legR: 0.1, kneeR: 0.6, armL: -0.4, armR: -0.3, sprL: 0.6, sprR: -0.6, pitch: 0.1, roll: 0.05, twist: 0.15, head: -0.35 }),
      K(0.62, { kneeL: 0.25, kneeR: 0.25, armL: -0.15, armR: -0.15, sprL: 0.15, sprR: -0.15, pitch: 0.05, head: -0.1 }),
    ],
  },
  // Flick-on over his own head (the ball goes on behind him): chin down under it, then the head is thrown back
  // and it skims off the crown; he lands still looking up after it
  hdBack: {
    contact: 0.24,
    end: 0.64,
    fade: 0.46,
    keys: [
      K(0, { legL: -0.1, legR: 0.1, kneeL: 0.75, kneeR: 0.65, armL: 0.2, armR: 0.2, sprL: 0.3, sprR: -0.3, pitch: 0.16, nod: -0.15 }),
      K(0.1, { legL: -0.6, kneeL: 1.3, footL: 0.3, legR: 0.15, kneeR: 0.5, footR: 0.45, armL: -1.9, armR: -1.7, sprL: 0.55, sprR: -0.55, elbL: 0.5, elbR: 0.5, pitch: 0.02, nod: -0.25 }, 'out'),
      K(0.2, { legL: -0.35, kneeL: 1.0, legR: 0.0, kneeR: 0.9, armL: -1.4, armR: -1.3, sprL: 0.8, sprR: -0.8, elbL: 0.7, elbR: 0.7, pitch: 0.12, lean: 0.12, nod: 0.12 }),
      K(0.26, { legL: -0.5, kneeL: 0.7, legR: -0.3, kneeR: 0.6, armL: -1.0, armR: -0.9, sprL: 0.9, sprR: -0.9, elbL: 0.5, elbR: 0.5, pitch: -0.24, lean: -0.32, nod: -0.75 }, 'snap'),
      K(0.42, { legL: -0.3, kneeL: 0.8, legR: 0.0, kneeR: 0.7, armL: -0.6, armR: -0.5, sprL: 0.7, sprR: -0.7, pitch: -0.12, lean: -0.2, nod: -0.55 }),
      K(0.64, { kneeL: 0.25, kneeR: 0.25, armL: -0.2, armR: -0.2, sprL: 0.15, sprR: -0.15, pitch: 0.02, nod: -0.2 }),
    ],
  },
});
// aerials that end with the body on the turf: the real figure is kept above the grass (_keepAboveTurf)
const FLOOR_AERIALS = new Set(['dive', 'scissor', 'bicycle']);
// Krokodyl za murem (_crocPose): the lying pose (radians; SWAY in figure units along the roll)
const CROC_POSE = {
  ROLL: 1.42,
  SWAY: 1.05,
  PITCH: 0.04,
  NOD: 0.12,
  TILT: 0.4,
  HEAD: 0.25,
  PROP_ARM: -1,
  PROP_SPR: 1.1,
  PROP_ELB: 2.3,
  TOP_ARM: 0.05,
  TOP_SPR: -0.22,
  TOP_ELB: 0.3,
  TOP_LEG: -0.32,
  TOP_KNEE: 0.45,
  BOT_LEG: 0.04,
  BOT_KNEE: 0.08,
  FOOT: 0.25,
  LEG_Z: 0.12,
};

// Pratfall after losing the ball: feet go out, flump onto the backside, bounce back up
// KLOCKOWY MEDYK (holdFall): the fall's frame he sits in while the physio comes, and the longest wait
const FALL_HOLD_T = 0.6;
const FALL_HOLD_MAX_SEC = 7;
const FALL_KEYS = [
  K(0, { pitch: -0.1, legL: -0.3, legR: -0.4, armL: -1.2, sprL: 0.6, armR: -1.0, sprR: -0.6, lift: 0.05 }),
  K(0.14, { pitch: -0.62, legL: -1.0, legR: -1.2, armL: -2.5, sprL: 0.75, armR: -2.2, sprR: -0.75, lift: 0.28 }, 'out'),
  K(0.24, { pitch: -0.5, legL: -1.45, legR: -1.45, armL: -2.2, sprL: 0.7, armR: -2.0, sprR: -0.7 }, 'in'),
  K(0.74, { pitch: -0.42, legL: -1.4, legR: -1.4, armL: -1.8, sprL: 0.6, armR: -1.8, sprR: -0.6 }),
  K(0.9, { pitch: 0.22, legL: 0.1, legR: -0.15, armL: -0.7, sprL: 0.5, armR: -0.7, sprR: -0.5, lift: 0.26 }, 'out'),
  K(1.1, { armL: -0.15, sprL: 0.1, armR: -0.15, sprR: -0.1 }),
];

// POŚLIZG (game/slips.js): the boots go out from under him on a wet / snowy pitch. One boot shoots forward,
// arms fly up, a moment flat in the air (feet above the head), thump on the backside, legs pedalling in the air,
// then up again.
const SLIP_KEYS = [
  K(0, { pitch: 0.12, legL: 0.35, legR: -0.45, armL: -0.7, sprL: 0.3, armR: -0.5, sprR: -0.3 }),
  K(0.09, { pitch: -0.3, legL: -1.25, legR: -0.5, armL: -2.6, sprL: 0.95, armR: -2.9, sprR: -0.9, lift: 0.16 }, 'out'),
  K(0.19, { pitch: -0.92, legL: -2.05, legR: -1.75, armL: -2.9, sprL: 1.15, armR: -2.5, sprR: -1.15, lift: 0.4 }, 'out'),
  K(0.31, { pitch: -0.62, legL: -1.6, legR: -1.5, armL: -1.5, sprL: 1.25, armR: -1.5, sprR: -1.25 }, 'in'),
  K(0.74, { pitch: -0.5, legL: -1.5, legR: -1.45, armL: -1.1, sprL: 0.9, armR: -1.1, sprR: -0.9 }),
  K(0.94, { pitch: 0.24, legL: 0.15, legR: -0.2, armL: -0.6, sprL: 0.4, armR: -0.6, sprR: -0.4, lift: 0.22 }, 'out'),
  K(1.15, { armL: -0.15, sprL: 0.1, armR: -0.15, sprR: -0.1 }),
];

// The other slips (animLooks.js SLIP_LOOKS), each over the engine's stun (1.15 s), mirrored at random.
// Szpagat: the boots shoot out sideways into the splits, arms flung up; a wince, hands on the knees, back up.
const SLIP_SPLITS_KEYS = [
  K(0, { pitch: 0.12, legL: 0.35, legR: -0.45, armL: -0.7, sprL: 0.3, armR: -0.5, sprR: -0.3 }),
  K(0.1, { pitch: 0.04, legZL: 0.6, legZR: -0.6, legL: -0.25, legR: 0.2, armL: -2.5, sprL: 1.0, armR: -2.3, sprR: -1.0, lift: 0.06 }, 'out'),
  K(0.24, { pitch: 0.14, legZL: 1.38, legZR: -1.38, legL: -0.08, legR: 0.08, footL: 0.4, footR: 0.4, armL: -1.7, sprL: 1.45, armR: -1.7, sprR: -1.45, nod: 0.15 }, 'in'),
  K(0.56, { pitch: 0.4, legZL: 1.32, legZR: -1.32, legL: -0.1, legR: 0.1, footL: 0.4, footR: 0.4, armL: -0.55, sprL: 0.35, elbL: 0.9, armR: -0.55, sprR: -0.35, elbR: 0.9, nod: 0.5 }),
  K(0.84, { pitch: 0.55, legZL: 0.5, legZR: -0.5, legL: -0.2, legR: -0.2, kneeL: 0.9, kneeR: 0.9, armL: -0.75, sprL: 0.2, elbL: 0.5, armR: -0.75, sprR: -0.2, elbR: 0.5, nod: 0.3, lift: 0.04 }, 'io'),
  K(1.15, { armL: -0.15, sprL: 0.1, armR: -0.15, sprR: -0.1 }),
];
// Na brzuch: tripped forward off the boots, a belly flop with the arms out ahead (superman), a slide along
// the wet grass with the heels kicking up, then a push-up onto one knee.
const SLIP_BELLY_KEYS = [
  K(0, { pitch: 0.15, legL: 0.35, legR: -0.45, armL: -0.7, sprL: 0.3, armR: -0.5, sprR: -0.3 }),
  K(0.1, { pitch: 0.75, legL: 0.6, legR: 0.85, kneeR: 0.6, armL: -2.0, sprL: 0.55, armR: -2.2, sprR: -0.55, lift: 0.14, nod: -0.3 }, 'out'),
  K(0.22, { pitch: 1.45, legL: 0.32, legR: 0.4, kneeL: 0.5, kneeR: 0.7, footL: 0.4, footR: 0.4, armL: -2.9, sprL: 0.35, armR: -2.9, sprR: -0.35, nod: -0.55, lift: 0.04 }, 'in'),
  K(0.62, { pitch: 1.42, legL: 0.3, legR: 0.38, kneeL: 1.0, kneeR: 1.2, footL: 0.4, footR: 0.4, armL: -2.8, sprL: 0.42, armR: -2.8, sprR: -0.42, nod: -0.65 }),
  K(0.84, { pitch: 0.85, legL: -0.6, kneeL: 1.45, legR: 0.3, kneeR: 0.5, armL: -0.7, sprL: 0.5, elbL: 0.6, armR: -0.7, sprR: -0.5, elbR: 0.6, lift: 0.04 }, 'out'),
  K(1.15, { armL: -0.15, sprL: 0.1, armR: -0.15, sprR: -0.1 }),
];
// Młynek: a long fight for balance (leaning back, arms windmilling, the boots scrabbling: _runStun), lost
// all the same, onto the backside, a shake of the head, up.
const SLIP_WINDMILL_KEYS = [
  K(0, { pitch: 0.1, legL: 0.3, legR: -0.35, armL: -0.6, sprL: 0.3, armR: -0.5, sprR: -0.3 }),
  K(0.12, { pitch: -0.3, lean: -0.1, legL: -0.4, legR: 0.3, armL: -2.0, sprL: 0.6, armR: -2.0, sprR: -0.6, lift: 0.04 }),
  K(0.52, { pitch: -0.42, lean: -0.14, legL: -0.55, legR: 0.2, armL: -2.0, sprL: 0.75, armR: -2.0, sprR: -0.75, lift: 0.04 }),
  K(0.63, { pitch: -0.62, legL: -1.5, legR: -1.42, armL: -2.4, sprL: 0.85, armR: -2.3, sprR: -0.85, lift: 0.22 }, 'out'),
  K(0.71, { pitch: -0.46, legL: -1.4, legR: -1.38, armL: -0.9, sprL: 0.95, armR: -0.9, sprR: -0.95 }, 'in'),
  K(0.9, { pitch: -0.4, legL: -1.35, legR: -1.3, kneeL: 0.3, armL: -0.45, sprL: 0.6, armR: -0.45, sprR: -0.6, nod: 0.3 }),
  K(1.0, { pitch: 0.22, legL: 0.1, legR: -0.2, armL: -0.6, sprL: 0.4, armR: -0.6, sprR: -0.4, lift: 0.18 }, 'out'),
  K(1.15, { armL: -0.15, sprL: 0.1, armR: -0.15, sprR: -0.1 }),
];
// Piruet: one boot goes, he spins round on the other like on ice, the free leg out and the arms wide
// (the turn itself: _runStun), sits down still turning, then up.
const SLIP_SPIN_KEYS = [
  K(0, { pitch: 0.1, legL: 0.3, legR: -0.35, armL: -0.6, sprL: 0.3, armR: -0.5, sprR: -0.3 }),
  K(0.1, { pitch: -0.12, legR: -0.85, legZR: -0.35, kneeR: 0.2, legL: 0.05, kneeL: 0.25, armL: -1.55, sprL: 1.4, armR: -1.55, sprR: -1.4, lift: 0.05 }, 'out'),
  K(0.42, { pitch: -0.2, legR: -1.0, legZR: -0.45, kneeR: 0.15, legL: 0.0, kneeL: 0.35, armL: -1.6, sprL: 1.45, armR: -1.6, sprR: -1.45, lift: 0.04, nod: -0.2 }),
  K(0.56, { pitch: -0.5, legL: -1.4, legR: -1.42, armL: -1.2, sprL: 1.0, armR: -1.2, sprR: -1.0, lift: 0.12 }, 'in'),
  K(0.86, { pitch: -0.42, legL: -1.32, legR: -1.38, kneeL: 0.25, armL: -0.5, sprL: 0.7, armR: -0.5, sprR: -0.7, nod: 0.25 }),
  K(0.98, { pitch: 0.22, legL: 0.1, legR: -0.2, armL: -0.6, sprL: 0.4, armR: -0.6, sprR: -0.4, lift: 0.2 }, 'out'),
  K(1.15, { armL: -0.15, sprL: 0.1, armR: -0.15, sprR: -0.1 }),
];
const SLIP_LOOK_KEYS = { slip: SLIP_KEYS, splits: SLIP_SPLITS_KEYS, belly: SLIP_BELLY_KEYS, windmill: SLIP_WINDMILL_KEYS, spin: SLIP_SPIN_KEYS };

// PROWOKACJA (game/setPieces.js stepKeeperDance): the keeper on his line before a penalty, dancing side to side,
// points into one corner ("go on, there"), beckons the taker, points into the other, then arms wide: one cycle.
const GK_ARM = { armL: -0.6, sprL: 0.52, elbL: 0.5, armR: -0.6, sprR: -0.52, elbR: 0.5 };
const TAUNT_CHANNELS = ['armL', 'armR', 'sprL', 'sprR', 'elbL', 'elbR', 'head', 'nod'];
const TAUNT_KEYS = [
  K(0, GK_ARM),
  K(0.32, { ...GK_ARM, armL: -1.2, sprL: 1.7, elbL: 0.05, armR: -0.45, elbR: 0.7, head: 0.35 }, 'out'),
  K(0.5, { ...GK_ARM, armL: -1.35, sprL: 1.9, elbL: 0.05, armR: -0.45, elbR: 0.7, head: 0.35 }),
  K(0.68, { ...GK_ARM, armL: -1.2, sprL: 1.7, elbL: 0.05, armR: -0.45, elbR: 0.7, head: 0.35 }),
  K(0.86, { ...GK_ARM, armL: -1.35, sprL: 1.9, elbL: 0.05, armR: -0.45, elbR: 0.7, head: 0.35 }),
  K(1.2, GK_ARM),
  // come on, then: both gloves forward, palms in, beckoning twice
  K(1.45, { armL: -1.15, sprL: 0.25, elbL: 0.35, armR: -1.15, sprR: -0.25, elbR: 0.35, nod: -0.1 }),
  K(1.62, { armL: -1.0, sprL: 0.25, elbL: 1.45, armR: -1.0, sprR: -0.25, elbR: 1.45, nod: 0.05 }),
  K(1.8, { armL: -1.15, sprL: 0.25, elbL: 0.35, armR: -1.15, sprR: -0.25, elbR: 0.35, nod: -0.1 }),
  K(1.97, { armL: -1.0, sprL: 0.25, elbL: 1.45, armR: -1.0, sprR: -0.25, elbR: 1.45, nod: 0.05 }),
  K(2.2, GK_ARM),
  K(2.52, { ...GK_ARM, armR: -1.2, sprR: -1.7, elbR: 0.05, armL: -0.45, elbL: 0.7, head: -0.35 }, 'out'),
  K(2.7, { ...GK_ARM, armR: -1.35, sprR: -1.9, elbR: 0.05, armL: -0.45, elbL: 0.7, head: -0.35 }),
  K(2.88, { ...GK_ARM, armR: -1.2, sprR: -1.7, elbR: 0.05, armL: -0.45, elbL: 0.7, head: -0.35 }),
  K(3.2, GK_ARM),
  // arms wide: big in the goal
  K(3.45, { armL: -1.45, sprL: 1.5, elbL: 0.15, armR: -1.45, sprR: -1.5, elbR: 0.15, nod: -0.12 }, 'out'),
  K(3.75, { armL: -1.6, sprL: 1.55, elbL: 0.1, armR: -1.6, sprR: -1.55, elbR: 0.1, nod: -0.12 }),
  K(4.1, GK_ARM),
];
const TAUNT_CYCLE = 4.1;

// Conceded a goal
const DEJECTED = {
  head: { armL: -2.92, armR: -2.92, sprL: -0.17, sprR: 0.17, pitch: -0.05 }, // hands on head (resting on the hair, Klocuch head is wide)
  knees: { pitch: 0.42, legL: -0.62, legR: -0.66, kneeL: 0.62, kneeR: 0.66, footL: -0.4, footR: -0.4, armL: -0.6, armR: -0.6, sprL: 0.1, sprR: -0.1, elbL: 0.25, elbR: 0.25, nod: -0.2 }, // hands on knees
  hips: { armL: 0.38, sprL: 0.62, armR: 0.38, sprR: -0.62, elbL: 0.9, elbR: 0.9, pitch: 0.04 }, // hands on hips
  sit: { legL: -1.45, legR: -1.32, kneeL: 0.75, kneeR: 0.55, footL: -0.25, footR: -0.2, pitch: -0.42, armL: 0.85, sprL: 0.32, armR: 0.85, sprR: -0.32 }, // keeper sits down
  shrug: { armL: -0.55, sprL: 0.85, armR: -0.55, sprR: -0.85, elbL: 0.6, elbR: 0.6, pitch: -0.03, lift: 0.015 }, // half-time whistle: palms out
};

// Body language (scene/bodyLanguage.js): short cues blended over whatever the legs are doing. Each writes
// the target of its own channels at c.t seconds. c.side: +1 = left arm, -1 = right arm; c.rel: direction of
// its point relative to his facing (+ = his left). Only 'rest' (CUE_FULL) poses the legs, and only standing.
const clampN = THREE.MathUtils.clamp;
const CUES = {
  // a hand up: "here, give it!"
  call(c, o) {
    const L = c.side > 0;
    o[L ? 'armL' : 'armR'] = -2.72 + Math.sin(c.t * 9) * 0.07;
    o[L ? 'sprL' : 'sprR'] = L ? 0.2 : -0.2;
    o[L ? 'elbL' : 'elbR'] = 0.18;
    o.head = clampN(c.rel, -1.0, 1.0);
  },
  // KLEPKA: the give-and-go runner's hand up on his sprint, "back to me!"; up and out to the side, so it
  // still reads from the high match cameras (straight up it hides behind his head)
  klepka(c, o) {
    const L = c.side > 0;
    o[L ? 'armL' : 'armR'] = -3.3 + Math.sin(c.t * 7) * 0.06; // past vertical: the sprint leans him forward
    o[L ? 'sprL' : 'sprR'] = L ? 0.55 : -0.55;
    o[L ? 'elbL' : 'elbR'] = 0.12;
    o.head = clampN(c.rel, -0.9, 0.9);
  },
  // ZASTAWIENIE PIŁKI (shielding.js): holding it up, both arms out wide and low to keep the man off, chest
  // over the ball, weight down (the bent knees come from the body-contact layer, ballContact.js, so the legs
  // still walk); a small sway of the arms as he feels for the man behind him
  shield(c, o) {
    const sway = Math.sin(c.t * 5.2) * 0.06;
    o.armL = -0.62 + sway;
    o.armR = -0.62 - sway;
    o.sprL = 0.98;
    o.sprR = -0.98;
    o.elbL = 0.42;
    o.elbR = 0.42;
    o.pitch = 0.17;
    o.lift = -0.06;
  },
  // arm out at a point: "run there" / "he's free"
  point(c, o) {
    const L = c.rel >= 0;
    o[L ? 'armL' : 'armR'] = -1.5;
    o[L ? 'sprL' : 'sprR'] = (L ? 1 : -1) * Math.min(1.4, Math.abs(c.rel));
    o[L ? 'elbL' : 'elbR'] = 0.05;
    o.twist = clampN(c.rel * 0.3, -0.4, 0.4);
    o.head = clampN(c.rel, -1.25, 1.25);
  },
  // both arms up at the referee: "that's a foul!"
  appeal(c, o) {
    const pump = Math.sin(c.t * 7) * 0.1;
    o.armL = -2.45 + pump;
    o.armR = -2.45 - pump;
    o.sprL = 0.5;
    o.sprR = -0.5;
    o.elbL = 0.25;
    o.elbR = 0.25;
    o.head = clampN(c.rel, -0.9, 0.9);
  },
  // the fouler: palms out, head shaking, "I got the ball"
  innocent(c, o) {
    o.armL = -0.75;
    o.armR = -0.75;
    o.sprL = 0.95;
    o.sprR = -0.95;
    o.elbL = 0.85;
    o.elbR = 0.85;
    o.head = Math.sin(c.t * 6) * 0.3;
    o.lean = -0.04;
  },
  // applause for a team-mate
  clap(c, o) {
    const k = 0.5 + 0.5 * Math.sin(c.t * 15);
    o.armL = -1.1;
    o.armR = -1.1;
    o.sprL = -0.06 + 0.22 * k;
    o.sprR = 0.06 - 0.22 * k;
    o.elbL = 1.0;
    o.elbR = 1.0;
    o.nod = 0.06;
  },
  // lost it: arms out, "come on!"
  shrug(c, o) {
    o.armL = -0.45;
    o.armR = -0.45;
    o.sprL = 0.8;
    o.sprR = -0.8;
    o.elbL = 0.55;
    o.elbR = 0.55;
    o.head = Math.sin(c.t * 5) * 0.3;
    o.lean = -0.03;
  },
  // the keeper sets his men: one arm sweeping, the other cupped at the mouth
  organize(c, o) {
    const k = 0.5 + 0.5 * Math.sin(c.t * 4.5);
    o.armR = -1.55;
    o.sprR = -(0.25 + 0.6 * k);
    o.elbR = 0.1;
    o.armL = -0.85;
    o.sprL = 0.35;
    o.elbL = 0.6;
    o.head = clampN(c.rel, -1.1, 1.1) * 0.6 + (k - 0.5) * 0.5;
  },
  // set piece in the box: an arm out into the man beside him
  jostle(c, o) {
    const L = c.side > 0;
    o[L ? 'armL' : 'armR'] = -0.85 + Math.sin(c.t * 3.1) * 0.08;
    o[L ? 'sprL' : 'sprR'] = (L ? 1 : -1) * 1.05;
    o[L ? 'elbL' : 'elbR'] = 0.35;
    o.twist = 0.2 * c.side;
    o.lean = 0.04;
  },
  // full-time ceremony (whistleWindDown.js): the handshake with a rival, a pumping right hand, the left
  // one coming in to cup it
  shake(c, o) {
    // the hand comes up and meets his, three firm pumps that die away; the left hand either cups the
    // grip or pats his shoulder (seeded); a nod, leaning in a touch
    const reach = smoothstep(0, 0.3, c.t);
    const pump = c.t > 0.3 && c.t < 1.35 ? Math.sin((c.t - 0.3) * 10) * 0.13 * (1 - (c.t - 0.3) / 1.05) : 0;
    o.armR = -0.35 - 0.85 * reach + pump;
    o.sprR = 0.12;
    o.elbR = 0.75 - 0.4 * reach;
    if (c.seed < 0.5) {
      const cup = smoothstep(0.5, 0.85, c.t);
      o.armL = -0.2 - 1.0 * cup;
      o.sprL = 0.12 - 0.3 * cup;
      o.elbL = 0.3 + 0.55 * cup;
    } else {
      const pat = smoothstep(0.55, 0.85, c.t);
      const tap = c.t > 0.85 ? Math.pow(Math.max(0, Math.sin((c.t - 0.85) * 9)), 2) * 0.12 : 0;
      o.armL = -0.2 - 1.45 * pat - tap;
      o.sprL = 0.1 - 0.05 * pat;
      o.elbL = 0.3 + 0.2 * pat;
    }
    o.lean = 0.05 * reach;
    o.nod = 0.06 + Math.sin(c.t * 4.2) * 0.07 * reach;
    o.head = 0;
  },
  // ...then a hug: arms round his back, a couple of pats
  hug(c, o) {
    // a quick bro hug: arms go round his back (the right one high over his shoulder, the left one lower
    // round his ribs), heads past each other on the same side, two or three slaps on the back, a little sway
    const wrap = smoothstep(0, 0.28, c.t);
    const pat = c.t > 0.4 ? Math.pow(Math.max(0, Math.sin((c.t - 0.4) * 8.5)), 3) * 0.32 : 0;
    o.armR = -0.3 - 1.45 * wrap - pat;
    o.sprR = 0.05 - 0.05 * wrap;
    o.elbR = 0.4 + 1.0 * wrap - pat * 0.8;
    o.armL = -0.25 - 0.95 * wrap;
    o.sprL = 0.2;
    o.elbL = 0.4 + 1.15 * wrap;
    o.lean = 0.09 * wrap;
    o.roll = Math.sin(c.t * 3.4) * 0.04 * wrap;
    o.twist = -0.08 * wrap;
    o.head = -0.55 * wrap;
    o.nod = 0.1 * wrap;
  },
  // ...and applause for the fans
  applaud(c, o) {
    // everyone his own way: claps over the head or at the chest, his own tempo, and now and then a break
    // for a wave of the right hand up at the stands; the head scans the crowd
    const sd = c.seed || 0;
    const high = sd > 0.55;
    const k = 0.5 + 0.5 * Math.sin(c.t * (10.5 + sd * 5));
    const up = smoothstep(0, 0.45, c.t);
    const cyc = (c.t + sd * 3.1) % 3.4;
    const wv = smoothstep(2.4, 2.65, cyc) * (1 - smoothstep(3.15, 3.4, cyc)) * smoothstep(0.8, 1.2, c.t);
    const lvl = high ? -2.15 : -1.3;
    const armC = -0.6 + (lvl + 0.6) * up;
    const sprC = -0.04 + 0.24 * k;
    const elbC = high ? 0.6 : 0.95;
    const wave = Math.sin(c.t * 7.5) * 0.28;
    o.armL = armC + (-0.25 - armC) * wv;
    o.sprL = sprC + (0.25 - sprC) * wv;
    o.elbL = elbC + (0.45 - elbC) * wv;
    o.armR = armC + (-2.65 - armC) * wv;
    o.sprR = -sprC + (-0.35 + wave + sprC) * wv;
    o.elbR = elbC + (0.3 - elbC) * wv;
    o.nod = 0.04 - 0.12 * wv - (high ? 0.08 : 0);
    o.head = Math.sin(c.t * 0.75 + sd * 5) * 0.45;
  },
  // out of breath in a stoppage: hands on the knees (or the hips)
  rest(c, o) {
    Object.assign(o, DEJECTED[c.pose === 'hips' ? 'hips' : 'knees']);
    if (c.pose !== 'hips') o.lift = Math.sin(c.t * 3.6) * 0.02;
    o.head = Math.sin(c.t * 1.2) * 0.25;
  },
  // Keeper after a big save (GK_REACTIONS): two hard pumps of one fist, then it stays up a beat, chin up
  gkFist(c, o) {
    const L = c.side > 0;
    const pump = c.t < 0.7 ? Math.pow(Math.sin(Math.PI * Math.min(1, (c.t % 0.35) / 0.35)), 2) : 0;
    const up = smoothstep(0.62, 0.8, c.t);
    o[L ? 'armL' : 'armR'] = -1.55 - 0.75 * pump - 1.0 * up;
    o[L ? 'sprL' : 'sprR'] = L ? 0.32 : -0.32;
    o[L ? 'elbL' : 'elbR'] = 1.45 - 0.5 * pump - 1.05 * up;
    o[L ? 'armR' : 'armL'] = -0.3;
    o[L ? 'sprR' : 'sprL'] = L ? -0.35 : 0.35;
    o[L ? 'elbR' : 'elbL'] = 0.9;
    o.pitch = 0.08 * pump - 0.06 * up;
    o.nod = -0.22 - 0.12 * up;
    o.lift = 0.02 * pump;
  },
  // ...or both fists clenched down at his sides, chest out, a roar at the stands
  gkRoar(c, o) {
    const k = smoothstep(0, 0.2, c.t);
    const shake = Math.sin(c.t * 19) * 0.05 * smoothstep(0.15, 0.3, c.t);
    o.armL = 0.2 + shake;
    o.armR = 0.2 - shake;
    o.sprL = 0.62;
    o.sprR = -0.62;
    o.elbL = 1.65;
    o.elbR = 1.65;
    o.pitch = -0.14 * k;
    o.lean = -0.1 * k;
    o.nod = -0.42 * k;
    o.kneeL = 0.2 * k;
    o.kneeR = 0.2 * k;
  },
  // ...with the ball in his arms (the ball sits at his chest): hugged in tight, two squeezes with a bounce, chin up roaring
  gkShout(c, o) {
    const pump = Math.pow(Math.sin(Math.PI * Math.min(1, (c.t % 0.42) / 0.42)), 2) * (c.t < 0.84 ? 1 : 0);
    const k = smoothstep(0, 0.18, c.t);
    o.armL = -1.2 + 0.18 * pump;
    o.armR = -1.2 + 0.18 * pump;
    o.sprL = -0.2 - 0.06 * pump;
    o.sprR = 0.2 + 0.06 * pump;
    o.elbL = 1.15 + 0.3 * pump;
    o.elbR = 1.15 + 0.3 * pump;
    o.kneeL = 0.12 + 0.22 * pump;
    o.kneeR = 0.12 + 0.22 * pump;
    o.lift = -0.05 * pump;
    o.nod = -0.38 * k;
    o.pitch = -0.1 * k + 0.06 * pump;
    o.lean = -0.06 * k;
  },
};
const CUE_FULL = new Set(['rest']);
const GK_REACTIONS = ['gkFist', 'gkRoar', 'clap', 'organize'];

// Keeper's touch on the ball when he is on his feet (engine gkSaveSeq / gkSaveRes, gkSaveY): absorbing a shot
// into his chest, a high claim off a cross, beating one away with both palms, a parry off the body.
// Authored symmetric (or for a ball to his right, mirrored); dur / fade as the kicks.
const GK_TOUCH = {
  // caught it in front of him: the ball is pulled into the chest, he folds over it and gives a step
  chest: {
    dur: 0.55,
    fade: 0.3,
    keys: [
      K(0, { armL: -1.45, armR: -1.45, sprL: 0.12, sprR: -0.12, elbL: 0.7, elbR: 0.7, pitch: 0.12 }),
      K(0.08, { armL: -1.05, armR: -1.05, sprL: -0.16, sprR: 0.16, elbL: 1.55, elbR: 1.55, pitch: 0.36, nod: 0.38, lean: 0.12, lift: -0.05, kneeL: 0.35, kneeR: 0.35 }, 'snap'),
      K(0.26, { armL: -1.1, armR: -1.1, sprL: -0.14, sprR: 0.14, elbL: 1.5, elbR: 1.5, pitch: 0.24, nod: 0.25, lean: 0.06, kneeL: 0.18, kneeR: 0.18 }),
      K(0.55, { armL: -1.2, armR: -1.2, sprL: -0.14, sprR: 0.14, nod: 0.2 }),
    ],
  },
  // scooped off the turf: down on one knee behind it, gathered up into the body
  scoop: {
    dur: 0.62,
    fade: 0.34,
    keys: [
      K(0, { armL: -0.55, armR: -0.55, sprL: 0.18, sprR: -0.18, pitch: 0.42, nod: 0.3, lift: -0.22, kneeL: 1.2, legL: -0.75, kneeR: 1.6, legR: 0.1, lock: 0.4 }),
      K(0.12, { armL: -0.95, armR: -0.95, sprL: -0.1, sprR: 0.1, elbL: 1.2, elbR: 1.2, pitch: 0.38, nod: 0.4, lift: -0.18, kneeL: 1.0, legL: -0.6, kneeR: 1.3, legR: 0.05, lock: 0.5 }, 'out'),
      K(0.36, { armL: -1.15, armR: -1.15, sprL: -0.14, sprR: 0.14, elbL: 1.45, elbR: 1.45, pitch: 0.2, nod: 0.25, kneeL: 0.3, kneeR: 0.3 }),
      K(0.62, { armL: -1.2, armR: -1.2, sprL: -0.14, sprR: 0.14, nod: 0.2 }),
    ],
  },
  // claimed high: off one foot, the other knee driven up, both hands up and in, then the ball pulled down
  claim: {
    dur: 0.78,
    fade: 0.46,
    keys: [
      K(0, { armL: -2.75, armR: -2.75, sprL: 0.12, sprR: -0.12, elbL: 0.25, elbR: 0.25, legL: -1.05, kneeL: 1.5, legR: 0.12, footR: 0.4, lift: 0.34, nod: -0.5, pitch: -0.08, lock: 0.3 }),
      K(0.12, { armL: -2.55, armR: -2.55, sprL: -0.04, sprR: 0.04, elbL: 0.55, elbR: 0.55, legL: -0.9, kneeL: 1.4, legR: 0.1, footR: 0.35, lift: 0.3, nod: -0.4, pitch: -0.05, lock: 0.35 }),
      K(0.3, { armL: -1.4, armR: -1.4, sprL: -0.14, sprR: 0.14, elbL: 1.4, elbR: 1.4, legL: -0.4, kneeL: 0.8, lift: 0.08, nod: 0.25, pitch: 0.18 }, 'in'),
      K(0.46, { armL: -1.15, armR: -1.15, sprL: -0.14, sprR: 0.14, elbL: 1.5, elbR: 1.5, kneeL: 0.3, kneeR: 0.3, pitch: 0.14, nod: 0.2 }),
      K(0.78, { armL: -1.2, armR: -1.2, sprL: -0.14, sprR: 0.14, nod: 0.18 }),
    ],
  },
  // beaten away off both palms / the body: a hard push out, a step back
  push: {
    dur: 0.5,
    fade: 0.28,
    keys: [
      K(0, { armL: -1.5, armR: -1.5, sprL: 0.22, sprR: -0.22, elbL: 0.4, elbR: 0.4, pitch: 0.18 }),
      K(0.06, { armL: -1.75, armR: -1.75, sprL: 0.32, sprR: -0.32, elbL: 0.05, elbR: 0.05, pitch: -0.1, lean: -0.12, nod: -0.2, lift: 0.04 }, 'snap'),
      K(0.22, { armL: -1.3, armR: -1.3, sprL: 0.4, sprR: -0.4, elbL: 0.3, elbR: 0.3, pitch: 0.04, legL: -0.25, kneeL: 0.3 }),
      K(0.5, { armL: -0.7, armR: -0.7, sprL: 0.55, sprR: -0.55, elbL: 0.5, elbR: 0.5, pitch: 0.12 }),
    ],
  },
};
// full-time ceremony acts (state.ftAct, whistleWindDown.js) -> cue + its length
const FT_CUES = { shake: { kind: 'shake', dur: 1.85 }, hug: { kind: 'hug', dur: 1.4 }, applaud: { kind: 'applaud', dur: 30 } };
const FT_CUE_KINDS = new Set(['shake', 'hug', 'applaud']);

// Plant-and-cut (turn sharper than ~110 degrees at speed), authored for a turn to the LEFT (mirrored for
// the right): the outside boot plants wide in the old direction, hips drop, the body leans into the turn,
// then pushes off into the new direction with the inside knee driving.
const CUT_KEYS = [
  K(0, {}),
  K(0.1, { legR: -0.7, kneeR: 0.45, footR: -0.12, legZR: -0.26, legL: 0.3, kneeL: 1.0, footL: 0.3, pitch: -0.16, lean: -0.04, roll: -0.16, armL: -0.95, sprL: 0.75, elbL: 0.55, armR: 0.35, sprR: -0.55, elbR: 0.95, twist: 0.32, hipYaw: 0.2, head: 0.7, nod: 0.05, lift: -0.02 }, 'out'),
  K(0.22, { legR: 0.5, kneeR: 0.25, footR: 0.55, legZR: -0.08, legL: -1.05, kneeL: 1.55, footL: -0.15, pitch: 0.2, lean: 0.1, roll: -0.12, armL: 0.55, sprL: 0.3, elbL: 1.25, armR: -0.95, sprR: -0.3, elbR: 1.45, twist: -0.12, hipYaw: 0.08, head: 0.45, nod: -0.1 }),
  K(0.4, { legR: 0.2, kneeR: 0.6, legL: -0.4, kneeL: 0.7, pitch: 0.12, lean: 0.08, armL: 0.2, elbL: 1.2, armR: -0.5, elbR: 1.2, sprL: 0.15, sprR: -0.15, head: 0.15 }),
];
const CUT_DUR = 0.4;

const A_ZERO = newPose();
// leg channels per side (first touch received on the run keeps part of the stride on the standing leg)
const FT_LEG_SIDE = { legL: 'L', legZL: 'L', kneeL: 'L', footL: 'L', legR: 'R', legZR: 'R', kneeR: 'R', footR: 'R' };

// Gait styles (see _gait)
const GAIT_RUN = {};
const GAIT_TURN = { shuffle: true, inPlace: true, cadence: 1.55, swingK: 1.4, armK: 0.25 };
const GAIT_JOCKEY = { crouch: 0.075, wide: 0.06, stagger: 0.05, shuffle: true, cadence: 1.2, swingK: 0.7, pitch: 0.12, lean: 0.08, armK: 0 };
const GAIT_GK_SET = { crouch: 0.09, wide: 0.075, shuffle: true, cadence: 1.25, swingK: 0.55, pitch: 0.16, lean: 0.1, armK: 0 };
const GAIT_GK_BLOCK = { crouch: 0.12, wide: 0.1, shuffle: true, cadence: 1.25, swingK: 0.5, pitch: 0.18, lean: 0.12, armK: 0 };
// keeper on his toes while the ball is in his half (engine gkPose 'ready'): a lighter crouch than 'set'
const GAIT_GK_READY = { crouch: 0.07, wide: 0.065, shuffle: true, cadence: 1.2, swingK: 0.6, pitch: 0.13, lean: 0.08, armK: 0 };
// Pose channel -> legacy LegoPlayerVisual field (read / written by celebrations, super shots, the GUI)
const LEGACY = [
  ['legL', 'curLegL'], ['legR', 'curLegR'], ['armL', 'curArmL'], ['armR', 'curArmR'],
  ['sprL', 'curArmSpreadL'], ['sprR', 'curArmSpreadR'], ['lift', 'curBodyY'], ['pitch', 'curBodyPitch'],
  ['roll', 'curBodyRoll'], ['head', 'curHeadYaw'], ['twist', 'curTwist'], ['lock', 'curLock'],
];
// Joints the external poses (poseOverride) do not drive: back to neutral while they run
const OVERRIDE_NEUTRAL = ['legZL', 'legZR', 'kneeL', 'kneeR', 'footL', 'footR', 'elbL', 'elbR', 'hipYaw', 'lean', 'bend', 'nod', 'tilt'];

/**
 * Boot sole point (toe or heel) in the figure frame for one leg chain: hip pin (flex `leg`, abduction
 * `legZ`), knee, ankle, pelvis yaw. Writes into `o` ({ x, y, z }).
 */
function solePoint(o, xs, leg, legZ, knee, foot, hipYaw, zSole) {
  // ankle-frame point -> knee frame -> leg frame (rotations about X only)
  const kf = knee + foot;
  const ck = Math.cos(knee);
  const sk = Math.sin(knee);
  const cf = Math.cos(kf);
  const sf = Math.sin(kf);
  const ay = -RIG.ANKLE_Y;
  let y = -RIG.L1 - RIG.L2 * ck + ay * cf - zSole * sf;
  let z = -RIG.L2 * sk + ay * sf + zSole * cf;
  // abduction (Rz) then flex (Rx) at the hip pin
  const ca = Math.cos(legZ);
  const sa = Math.sin(legZ);
  const x = -y * sa;
  y *= ca;
  const cl = Math.cos(leg);
  const sl = Math.sin(leg);
  const y2 = y * cl - z * sl;
  const z2 = y * sl + z * cl;
  // pelvis yaw about the hips centre
  const px = xs + x;
  const cy = Math.cos(hipYaw);
  const sy = Math.sin(hipYaw);
  o.x = px * cy + z2 * sy;
  o.y = y2 + RIG.HIP_Y;
  o.z = -px * sy + z2 * cy;
  return o;
}
const _sp = { x: 0, y: 0, z: 0 };
const _turfBox = new THREE.Box3();
const _turfScale = new THREE.Vector3();
const _turfMat = new THREE.Matrix4();

/**
 * Ground lock: how far to move the body pivot up (or down) so the lowest boot, hip or shoulder
 * point sits on the turf, for the given joint angles and whole-body pitch / roll.
 */
function groundLift(p) {
  const cp = Math.cos(p.pitch);
  const sp = Math.sin(p.pitch);
  const cr = Math.cos(p.roll);
  const sr = Math.sin(p.roll);
  let minY = Infinity;
  const test = (x, y, z) => {
    const y1 = x * sr + y * cr; // roll about Z, then pitch about X (Euler XYZ)
    const y2 = y1 * cp - z * sp;
    if (y2 < minY) minY = y2;
  };
  for (let i = 0; i < 2; i++) {
    const L = i === 0;
    for (const z of [RIG.TOE_Z, RIG.HEEL_Z]) {
      solePoint(_sp, L ? RIG.HIP_X : -RIG.HIP_X, L ? p.legL : p.legR, L ? p.legZL : p.legZR, L ? p.kneeL : p.kneeR, L ? p.footL : p.footR, p.hipYaw, z);
      test(_sp.x, _sp.y, _sp.z);
    }
  }
  const cl = Math.cos(p.lean);
  const sl = Math.sin(p.lean);
  const cb = Math.cos(p.bend);
  const sb = Math.sin(p.bend);
  for (let i = 0; i < BODY_PTS.length; i++) {
    const b = BODY_PTS[i];
    if (i >= UPPER_FROM && (p.lean || p.bend)) {
      const dy = b[1] - RIG.TORSO_Y;
      const y = dy * cb + b[0] * sb;
      test(b[0] * cb - dy * sb, RIG.TORSO_Y + y * cl - b[2] * sl, y * sl + b[2] * cl);
    } else test(b[0], b[1], b[2]);
  }
  return -minY;
}

/**
 * 2-bone leg IK: hip pin flex / abduction and knee flex that put the ankle pivot at (tx, ty, tz)
 * relative to the hip pin (figure frame, before the whole-body pitch). Writes leg / legZ / knee of side s.
 */
function legIK(out, s, tx, ty, tz) {
  const L1 = RIG.L1;
  const L2 = RIG.L2;
  let d = Math.hypot(tx, ty, tz);
  d = Math.min(Math.max(d, Math.abs(L1 - L2) + 0.05), (L1 + L2) * 0.9995);
  const ab = Math.max(-0.55, Math.min(0.55, Math.asin(Math.max(-1, Math.min(1, tx / d)))));
  const line = Math.atan2(-tz, -ty);
  const cosK = (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2);
  const knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, cosK)));
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
  const alpha = Math.acos(Math.max(-1, Math.min(1, cosA)));
  out['leg' + s] = line - alpha;
  out['legZ' + s] = ab;
  out['knee' + s] = knee;
}

/** Ankle pivot over a boot whose ground point is `zg` and pitch `psi` (+ = toe down; rolls on toe / heel). */
function ankleOverGround(psi, zg, o) {
  const P = psi >= 0 ? RIG.TOE_Z : RIG.HEEL_Z; // rolling point (toe / heel), relative to the ankle
  const c = Math.cos(psi);
  const s = Math.sin(psi);
  o.y = RIG.ANKLE_Y * c + P * s;
  o.z = zg + P * (1 - c) + RIG.ANKLE_Y * s;
  return o;
}
const _ank = { y: 0, z: 0 };
const _ank2 = { y: 0, z: 0 };

// Shared between the 12 visuals: the last near miss (shooter's team + world time)
const SHARED = { nearMissTeam: null, nearMissT: -1 };

function getTexKey(playerData) {
  if (playerData?.texKey) return playerData.texKey;
  const idxStr = String(playerData?.idx ?? 1).padStart(2, '0');
  return `${idxStr}_${playerData?.slug || 'player'}`;
}

export class LegoPlayerVisual {
  constructor({
    id,
    team,
    slot,
    isGK,
    playerData,
    modelRoot,
    rigNodes,
    modelFacingYawOffset,
    limbSwingSign,
    shadowTex,
    faceController = null,
  }) {
    this.id = id;
    this.team = team;
    this.slot = slot;
    this.isGK = Boolean(isGK);
    this.isGkKit = Boolean(isGK || slot === 0 || playerData?.pos === 'Bramkarze');
    this.playerData = playerData;

    this.root = new THREE.Group();
    this.root.name = `Player_${team}_${slot}_${playerData?.slug || 'p'}`;

    // Outer yaw container (local +Z = player's forward facing direction!)
    this.yawGroup = new THREE.Group();
    this.root.add(this.yawGroup);

    // Body animation pivot (handles bobbing, tackle lunge lean, GK dive stretch)
    this.bodyPivot = new THREE.Group();
    this.yawGroup.add(this.bodyPivot);

    // Model orientation wrapper so local +Z is ALWAYS facing forward regardless of GLB export axis
    this.modelAlign = new THREE.Group();
    this.modelAlign.rotation.y = modelFacingYawOffset;
    this.modelAlign.add(modelRoot);
    this.bodyPivot.add(this.modelAlign);

    this.nodes = rigNodes;
    this.limbSwingSign = limbSwingSign;

    // Ground contact shadow
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), this.shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.02;
    this.root.add(this.shadowMesh);

    // Controlled Red player ring + facing arrow + shot power arc
    this.controlRingGroup = new THREE.Group();
    this.controlRingGroup.visible = false;
    this.yawGroup.add(this.controlRingGroup);

    const ringGeo = new THREE.RingGeometry(0.92, 1.14, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.controlRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd54a,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.controlRingMesh = new THREE.Mesh(ringGeo, this.controlRingMat);
    this.controlRingMesh.position.y = 0.03;
    this.controlRingMesh.renderOrder = 3;
    this.controlRingGroup.add(this.controlRingMesh);

    this.facingArrow = createFacingArrow();
    this.controlRingGroup.add(this.facingArrow);

    this.shotArcMesh = createShotArcMesh();
    this.controlRingGroup.add(this.shotArcMesh);
    this._lastShotSegs = -1;
    // (in the ring group: hidden with it in replays / cinematics; sprites ignore the group's yaw)
    this.powerBar = createPowerBar();
    this.controlRingGroup.add(this.powerBar.track, this.powerBar.fill, this.powerBar.sweet);

    // Super Shot in-range ground aura (spinning golden-crimson star ring + expanding shockwave pulse, Red only)
    this.superAuraMesh = null;
    this.superPulseMesh = null;
    if (team === 'red') {
      const auraGeo = new THREE.PlaneGeometry(3.55, 3.55);
      auraGeo.rotateX(-Math.PI / 2);
      this.superAuraMat = new THREE.MeshBasicMaterial({
        map: getSuperAuraTexture(),
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      this.superAuraMesh = new THREE.Mesh(auraGeo, this.superAuraMat);
      this.superAuraMesh.position.y = 0.035;
      this.superAuraMesh.visible = false;
      this.superAuraMesh.renderOrder = 3;
      this.root.add(this.superAuraMesh);

      const pulseGeo = new THREE.RingGeometry(1.06, 1.3, 32);
      pulseGeo.rotateX(-Math.PI / 2);
      this.superPulseMat = new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.superPulseMesh = new THREE.Mesh(pulseGeo, this.superPulseMat);
      this.superPulseMesh.position.y = 0.037;
      this.superPulseMesh.visible = false;
      this.superPulseMesh.renderOrder = 3;
      this.root.add(this.superPulseMesh);
    }

    // Teammate pass-target ring
    const passGeo = new THREE.RingGeometry(0.9, 1.1, 32);
    passGeo.rotateX(-Math.PI / 2);
    this.passRingMat = new THREE.MeshBasicMaterial({
      color: 0x62f2ff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.passRingMesh = new THREE.Mesh(passGeo, this.passRingMat);
    this.passRingMesh.position.y = 0.028;
    this.passRingMesh.visible = false;
    this.passRingMesh.renderOrder = 3;
    this.root.add(this.passRingMesh);

    // PODPOWIEDŹ ZMIANY: the faint dashed ring under the man the switch (LB / L1 / Q) would go to
    this.hintRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd54a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hintRingMesh = new THREE.Mesh(getHintRingGeometry(), this.hintRingMat);
    this.hintRingMesh.position.y = 0.06; // (over the studs: the brick pitch shader puts its depth above 0.03)
    this.hintRingMesh.visible = false;
    this.hintRingMesh.renderOrder = 3;
    this.root.add(this.hintRingMesh);
    this._hintK = 0;

    // Subtle team badge ring (always shown on GKs so Pink Red-GK vs Blue-GK is instant; also subtle on ball carrier)
    const teamGeo = new THREE.RingGeometry(0.84, 1.0, 28);
    teamGeo.rotateX(-Math.PI / 2);
    this.teamRingMat = new THREE.MeshBasicMaterial({
      color: playerData?.kit?.accent ? new THREE.Color(playerData.kit.accent) : team === 'red' ? 0xe51937 : 0x267dff,
      transparent: true,
      opacity: this.isGkKit ? 0.72 : 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.teamRingMesh = new THREE.Mesh(teamGeo, this.teamRingMat);
    this.teamRingMesh.position.y = 0.025;
    this.teamRingMesh.visible = this.isGkKit;
    this.teamRingMesh.renderOrder = 2;
    this.root.add(this.teamRingMesh);

    // Lightweight sprite nametag
    const tag = createNametagSprite(playerData, team, this.isGkKit);
    this.nametagSprite = tag.sprite;
    this.nametagTex = tag.tex;
    this.nametagMat = tag.mat;
    this.root.add(this.nametagSprite);

    // Smoothed animation state
    this.curYaw = team === 'red' ? Math.PI / 2 : -Math.PI / 2;
    this.hasSynced = false;
    this._wasCtrl = false; // control ring pop on a pass receiver (sync)
    this._ringPop = 0;
    // match official (referee.js): no goal / whistle / near-miss reactions of a team
    this.official = false;
    // optional upper-body gesture layer { pose: { channel: value }, w } (referee signals), see _animate
    this.gesture = null;
    this.stridePhase = Math.random() * Math.PI * 2;
    this.curLegL = 0;
    this.curLegR = 0;
    this.curArmL = 0;
    this.curArmR = 0;
    this.curArmSpreadL = 0;
    this.curArmSpreadR = 0;
    this.curBodyY = 0;
    this.curBodyPitch = 0;
    this.curBodyRoll = 0;
    this.curHeadYaw = 0;
    this.curTwist = 0;
    this.curSpin = 0;
    this.curLock = 1;
    this.ownedMaterials = [];
    this.kitDirt = null; // BRUDNE STROJE: his dirt uniforms (scene/kitDirtFx.js), match figures only

    // Procedural animation state (see _animate). _cur = the applied pose (all channels; the legacy
    // cur* fields above mirror it for celebrations / super shots / GUI, which may also write them).
    const gait = newPose();
    gait.lock = 0;
    this._anim = { base: newPose(), act: newPose(), zero: newPose(), gait, cw: newPose(), tmp: newPose() };
    this._cur = newPose();
    this._res = newPose(); // smoothed residual: cur = gaitWeight * gait + res
    this._gw = newPose(); // smoothed per-channel gait weight
    for (const k of POSE_KEYS) this._gw[k] = 0;
    this._out = newPose(); // legacy values written last frame (external writes are absorbed)
    this._yawVel = 0;
    this._yawErr = 0;
    this._yawTrack = 0; // the turn rate the facing spring follows (rad/s)
    this.yawLead = 0; // rad: his facing goal ahead of the engine yaw while he follows a turn (ballContact.js)
    this._yawHead = null; // the run's heading last frame...
    this._yawHeadRate = 0; // ...and its turn rate
    this._turnK = 0; // -1..1: how hard he banks into a curve (+ = to his left), see ANIM_TUNING.TURN_*
    this._cut = null;
    this._gaitPh = 0; // last gait phase (cycles) for the dribble touch
    // Ball / body contact (scene/ballContact.js drives these; see _runFirstTouch / _contactLayer)
    this._ft = null; // first touch { kind, t, tc, mirror }
    this._bump = null; // { t, f, l, k }: pushed forward / to his left, strength
    this._contact = { shield: 0, shieldT: 0, shieldSide: 0, shieldSideT: 1, shoulder: 0, shoulderT: 0, shoulderSide: 0, shoulderSideT: 0, behind: 0, behindT: 0 };
    // hands on a rival (ballContact.js GRAPPLE): target weight / world direction to him / mode / rhythm phase,
    // and the smoothed weight, direction in the body frame (f = ahead, l = to his left) and arm in use
    this._grapple = { wT: 0, dx: 0, dz: 1, mode: 0, phase: 0, w: 0, f: 1, l: 0, side: 1 };
    this.dribbleTouchK = 0; // > 0 while the gait runs the dribble touch this frame...
    this.dribbleTouchU = 0; // ...and the stride phase since the last strong-foot touch (0..1)
    this._ballNow = null; // the match ball this frame (PIŁKA ODKLEJONA: the boot goes to meet it)
    this._touchLeg = null; // ...with this boot
    this._seed = hashStr(id ?? `${team}_${slot}`);
    this.leftFooted = hashStr(`${id}:foot`) < ANIM_TUNING.LEFT_FOOTED_ODDS;
    // Individual running style (seeded): nobody runs like a clone of his team-mates
    {
      const v = ANIM_TUNING.STYLE_VAR;
      const h = (k) => (hashStr(`${id}:style:${k}`) - 0.5) * 2 * v; // -1..1
      this._style = {
        cad: 1 + 0.06 * h('cad'), // stride frequency (longer / shorter strides at the same speed)
        arm: 1 + 0.18 * h('arm'), // arm swing amplitude
        elb: 0.16 * h('elb'), // elbow carriage (rad)
        lean: 0.025 * h('lean'), // forward lean (rad)
        twist: 1 + 0.25 * h('twist'), // shoulder roll
        bob: 1 + 0.3 * h('bob'), // vertical bounce
        idleW: hashStr(`${id}:style:idle`) < 0.5 ? -1 : 1, // the leg he likes to stand on
      };
    }
    this._turnStepping = false;
    this._clock = this._seed * 10;
    this._turnRate = 0;
    this._prevHeading = null;
    this._accel = 0;
    this._accX = 0; // smoothed world-space acceleration (the body leans into it)
    this._accZ = 0;
    this._prevVx = null;
    this._prevVz = null;
    this.footfall = null; // { side: 1 left / -1 right, k: 0..1 } in the frame a running boot lands (world.js rain splash)
    this._legDown = [true, true]; // per leg: in its stance phase last frame (_gait)
    this.plantFx = null; // { k: 0..1 } in the frame a boot digs in (cut / hard stop / first step): turf flies (world.js)
    this._prevSpeed = 0;
    this._peakSpeed = 0;
    this._sprintW = 0;
    this._driveW = 0; // sprint drive phase (accelerating hard, see _locomotion)
    this._shuffle = 0;
    this._gkReadyW = 0;
    this._gkShuffling = false; // keeper stance footwork on (see _gkShuffleOn)
    this._brakeT = 0;
    this._burstT = 0;
    this._landT = 0;
    this._landK = 0;
    this._prevAirY = 0;
    this._airPeakY = 0;
    this._blockT = 0;
    this._blockSide = 1;
    this._breathPh = this._seed * 10;
    this._thudT = -1;
    this._splitT = -1; // keeper's set hop when a shot is struck at him (GK_SPLIT_SEC)
    this._prevShotIF = false;
    this._diveVar = 0; // keeper: this dive's look (0..1, rolled at the take-off)
    this._gkSlapT = -1; // keeper: the glove's push at a parry / tip in the air
    this._idleT = 0;
    this._fidgetAt = ANIM_TUNING.FIDGET_MIN + this._seed * (ANIM_TUNING.FIDGET_MAX - ANIM_TUNING.FIDGET_MIN);
    this._prevKickT = 0;
    this._prevTackleT = 0;
    this._prevStunT = 0;
    this._wasDiving = false;
    this._wasHolding = false;
    this._prevGkPose = null;
    this._prevPhase = null;
    this._kick = null;
    this._tackle = null;
    this._stun = null;
    this._gkUp = null;
    this._lastSave = null; // keeper: the technique of the save he is in / just made (gkSaves.js)
    this._lastLook = null; // ...and its look (animLooks.js SAVE_LOOKS): how he gets up after it
    this._saveLookNow = null;
    this._gkSeq = null; // engine gkSaveSeq seen last (a new contact starts _gkTouch / _gkCheer)
    this._gkTouch = null; // GK_TOUCH timeline: gather / claim / push on his feet
    this._gkCheer = null; // a reaction after a big save, once the ball is dead or in his hands
    this._agony = null;
    this._cue = null; // body language cue (playCue)
    this._cueOut = {};
    this._glance = null; // a look at a point (glanceAt)
    this._tired = 0; // 0..1 from the stamina: heavier running
    this._fidget = null;
    this._react = null;
    this._shotWatchT = -1;
    this._nearMissSeen = SHARED.nearMissT;

    // Live blinking & facial expressions (klocuchFigure.createKlocuchFaceController)
    this.faceController = faceController;
    this.faceExprOverride = null;
    this._face = {
      holdExpr: null,
      holdTimer: 0,
      blinkTimer: (IS_MOBILE_DEVICE ? 2.4 : 1.4) + this._seed * (IS_MOBILE_DEVICE ? 4.8 : 3.6),
      blinkPhase: 0, // > 0 while blinking
      doubleBlink: false,
      lastExpr: 'neutral',
      lastBlink: 0,
      lastGazeX: 0,
      speedFocused: false,
    };
  }

  /** BRUDNE STROJE: his kit's dirt now (game/kitDirt.js levels(id); scene/kitDirtFx.js). Cheap: no-op until they change. */
  setKitDirt(levels) {
    this.kitDirt?.set(levels);
  }

  /** Briefly hold a reactive facial expression (e.g. 'joy' on a big tackle/save, 'shock' on near-miss). */
  triggerExpression(expr, sec = 1.0) {
    if (!this._face || !expr) return;
    this._face.holdExpr = expr;
    this._face.holdTimer = Math.max(this._face.holdTimer, sec);
  }

  /** Force a dramatic cartoon LEGO pratfall + wince expression on a foul impact. */
  triggerFoulFall(dur = 1.25) {
    this._stun = {
      kind: 'fall',
      t: 0,
      dur,
      dir: Math.random() < 0.5 ? -1 : 1,
      mirror: Math.random() < 0.5,
    };
    this._tackle = null;
    this._kick = null;
    this._fidget = null;
    this.triggerExpression('wince', dur + 0.35);
  }

  /**
   * KLOCKOWY MEDYK (scene/pitchMedic.js): keep the foul pratfall sitting on the grass (on = true) until the
   * physio's spray; off = he gets up. Lets go by itself once he is moved on (the engine walks him off) or
   * after FALL_HOLD_MAX_SEC. Returns whether a fall was there to hold.
   */
  holdFall(on = true) {
    const s = this._stun;
    if (!s || s.kind !== 'fall') return false;
    s.hold = Boolean(on);
    s.holdT = 0;
    return true;
  }

  /** Reactive shoulder-turn & recoil brace when a player blocks a hard shot. */
  triggerBlockBrace(side = 1) {
    this._blockT = 0.36;
    this._blockSide = side >= 0 ? 1 : -1;
    this.triggerExpression('wince', 0.42);
  }

  /**
   * Shot charge read-out: the arc on the grass and the gauge over the head. Colour = what the shot will be:
   * gold, a placed shot; orange, harder but less accurate (from SHOT_TUNING.POWER_SAFE); flashing red,
   * over-hit (from OVERCHARGE_FROM: it flies over the bar).
   */
  _updateShotArc(charge, elapsed = 0, superReady = false, sweet = null) {
    const c = Math.max(0, Math.min(1, charge || 0));
    const bar = this.powerBar;
    if (c < 0.02) {
      this.shotArcMesh.visible = false;
      bar.track.visible = false;
      bar.fill.visible = false;
      bar.sweet.visible = false;
      return;
    }
    const inSweet = Boolean(sweet && c >= sweet.lo && c <= sweet.hi);
    const hex = inSweet
      ? POWER_COLORS.sweet
      : c >= SHOT_TUNING.OVERCHARGE_FROM
        ? Math.sin(elapsed * 34) > 0
          ? POWER_COLORS.flash
          : superReady
            ? POWER_COLORS.place // a full bar is what fires the super shot: nothing to warn about
            : POWER_COLORS.over
        : c >= SHOT_TUNING.POWER_SAFE
          ? POWER_COLORS.power
          : POWER_COLORS.place;

    this.shotArcMesh.visible = true;
    const segs = Math.max(2, Math.round(c * SHOT_ARC_SEGS));
    if (segs !== this._lastShotSegs) {
      this._lastShotSegs = segs;
      this.shotArcMesh.geometry.setDrawRange(0, segs * 6);
      this.shotArcMesh.rotation.y = (SHOT_ARC_SPAN * (1 - segs / SHOT_ARC_SEGS)) / 2;
    }
    this.shotArcMesh.material.color.setHex(hex);

    bar.track.visible = true;
    bar.fill.visible = true;
    bar.fill.scale.set(POWER_BAR.FILL_W * c, POWER_BAR.FILL_H, 1);
    bar.fill.center.set(0.5 / c, 0.5); // keeps the fill's left end on the track's left end
    bar.fillMat.color.setHex(hex);
    // the sweet window: left edge at lo on the track (sprite centre trick as the fill: they ignore the yaw)
    bar.sweet.visible = Boolean(sweet);
    if (sweet) {
      const w = Math.max(0.02, sweet.hi - sweet.lo);
      bar.sweet.scale.set(POWER_BAR.FILL_W * w, POWER_BAR.FILL_H + 0.1, 1);
      bar.sweet.center.set((0.5 - sweet.lo) / w, 0.5);
      bar.sweetMat.opacity = inSweet ? 0.25 : 0.6;
    }
  }

  /** A fresh nametag (MECZ WE CZWORO: with the device's tag in front, seat '' = none). */
  _setNametag(seat) {
    if (!this.nametagSprite) return;
    const tag = createNametagSprite(this.playerData, this.team, this.isGkKit, seat);
    const o = this.nametagSprite;
    tag.sprite.position.copy(o.position);
    tag.sprite.scale.copy(o.scale);
    tag.sprite.visible = o.visible;
    tag.mat.opacity = this.nametagMat?.opacity ?? tag.mat.opacity;
    o.parent?.add(tag.sprite);
    o.parent?.remove(o);
    this.nametagTex?.dispose?.();
    this.nametagMat?.dispose?.();
    this.nametagSprite = tag.sprite;
    this.nametagTex = tag.tex;
    this.nametagMat = tag.mat;
  }

  sync(
    state,
    dt,
    {
      shotCharge = 0,
      incomingPass = false,
      superReady = false,
      superTackleReady = false,
      shotSweet = null, // IDEALNY MOMENT STRZAŁU window { lo, hi } (controlled player, while charging)
      foulRisk = false, // a slide now would be from behind through the man (foulRisk.js)
      ballPos = null,
      elapsed = 0,
      yawConvention = 'z_forward',
      match = null, // full match snapshot (phase, ball, lastGoal...) for kick kinds and reactions
    } = {}
  ) {
    if (!state) return;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    if (state.captain || this._armband) this._syncArmband(Boolean(state.captain));

    const px = state.pos?.x ?? 0;
    const py = Math.max(0, state.pos?.y ?? 0);
    const pz = state.pos?.z ?? 0;

    const jumpDist = Math.hypot(px - this.root.position.x, pz - this.root.position.z);
    const teleported = !this.hasSynced || jumpDist > 6.5;
    if (teleported) {
      this.root.position.set(px, py, pz);
      this.hasSynced = true;
    } else {
      const posAlpha = 1 - Math.exp(-26 * step);
      this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, px, posAlpha);
      this.root.position.y = THREE.MathUtils.lerp(this.root.position.y, py, posAlpha);
      this.root.position.z = THREE.MathUtils.lerp(this.root.position.z, pz, posAlpha);
    }

    // Convert gameplay yaw to Three.js rotation.y where local +Z points forward:
    // If yaw=0 faces +X (vx = cos(yaw), vz = sin(yaw)), Three.js local +Z rotated by rotY points to (sin(rotY), 0, cos(rotY))
    // => sin(rotY) = cos(yaw), cos(rotY) = sin(yaw) => rotY = PI/2 - yaw!
    // If yaw=0 faces +Z (vx = sin(yaw), vz = cos(yaw)), rotY = yaw.
    const rawYaw = Number.isFinite(state.yaw) ? state.yaw : 0;
    const targetRotY = yawConvention === 'z_forward' ? rawYaw : Math.PI / 2 - rawYaw;

    // Facing: critically damped spring (no overshoot, no floating) with a turn-rate cap; a plant-and-cut
    // (see _animate) lets it whip round faster
    let yawGoal = targetRotY;
    if (teleported) {
      this.curYaw = targetRotY;
      this._yawVel = 0;
      this._yawTrack = 0;
      this._yawHead = null;
      this._yawHeadRate = 0;
    } else {
      const T = ANIM_TUNING;
      // The run's own heading and how fast it turns. While he faces his run (the engine yaw near it) and
      // the run keeps turning, the spring follows that turn: eased in, let go at once when it stops
      // (keepers keep their own footwork)
      const hvx = state.vel?.x || 0;
      const hvz = state.vel?.z || 0;
      const sp = Math.hypot(hvx, hvz);
      const heading = sp > T.YAW_TRACK_SPEED_LO && !this.isGK ? Math.atan2(hvx, hvz) : null;
      const headRaw = heading !== null && this._yawHead !== null ? wrapAngleDiff(heading, this._yawHead) / step : 0;
      this._yawHead = heading;
      this._yawHeadRate += (THREE.MathUtils.clamp(headRaw, -T.YAW_TRACK_MAX, T.YAW_TRACK_MAX) - this._yawHeadRate) * (1 - Math.exp(-40 * step));
      const ahead = heading !== null ? wrapAngleDiff(heading, targetRotY) : 0; // the run ahead of the engine yaw
      const facesRun = heading !== null && Math.abs(ahead) < T.YAW_TRACK_ANGLE;
      const follow = facesRun ? this._yawHeadRate * smoothstep(T.YAW_TRACK_SPEED_LO, T.YAW_TRACK_SPEED_HI, sp) : 0;
      const trackWas = this._yawTrack;
      const building = follow * trackWas >= 0 && Math.abs(follow) > Math.abs(trackWas);
      let dTrack = (follow - trackWas) * (1 - Math.exp(-(building ? T.YAW_TRACK_IN : T.YAW_TRACK_OUT) * step));
      // (building: his body can only start turning so fast, a single sharp change of direction is over
      // before it has built up much and keeps the spring's soft turn)
      if (building) dTrack = THREE.MathUtils.clamp(dTrack, -T.YAW_TRACK_ACCEL * step, T.YAW_TRACK_ACCEL * step);
      this._yawTrack = trackWas + dTrack;
      const track = this._yawTrack;
      // while he follows a turn he faces the run itself (the engine yaw trails it by ~1/15 s of the turn),
      // a touch into the curve; never back from an engine yaw that is ahead of the run
      if (facesRun && ahead * track > 0) yawGoal += ahead * clamp01(Math.abs(track) / T.YAW_TRACK_FULL);
      yawGoal += track * T.YAW_TRACK_LEAD;
      const diff = wrapAngleDiff(yawGoal, this.curYaw);

      // the spring, in the frame of a goal that turns at `track` (no lag behind a steady turn);
      // change: how far the facing was from the goal a step ago, where that goal stood then
      const omega = this._cut ? T.YAW_OMEGA_CUT : T.YAW_OMEGA;
      const maxRate = Math.max(this._cut ? T.YAW_MAX_CUT : T.YAW_MAX_RATE, Math.abs(track) * 1.2 + 4);
      const maxChange = (maxRate * 2) / omega;
      const change = THREE.MathUtils.clamp(track * step - diff, -maxChange, maxChange);
      const x = omega * step;
      const ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      // (the turn lets go: most of the body's own turning stops with it, the rest carries on a little)
      let rel = this._yawVel - trackWas;
      if (Math.abs(track) < Math.abs(trackWas)) rel -= (track - trackWas) * T.YAW_TRACK_CARRY;
      else rel -= track - trackWas;
      const temp = (rel + omega * change) * step;
      rel = (rel - omega * temp) * ex;
      let err = (change + temp) * ex; // facing - goal after the step
      if (change !== 0 && change > 0 !== err > 0) {
        // through the goal: stop on it
        err = 0;
        rel = 0;
      }
      this._yawVel = rel + track;
      this.curYaw = wrapAngleDiff(this.curYaw - change + track * step + err, 0);
    }
    this._yawErr = wrapAngleDiff(yawGoal, this.curYaw);
    this.yawLead = wrapAngleDiff(yawGoal, targetRotY); // how far a followed turn has him ahead of the engine yaw
    this.yawGroup.rotation.y = this.curYaw;

    if (teleported) {
      this._prevHeading = null; // kickoff resets etc. are not turns
      this._prevVx = null; // ...nor accelerations
      this._prevVz = null;
      this._accX = 0;
      this._accZ = 0;
      this._prevAirY = py;
      this._airPeakY = py > 0.04 ? py : 0;
      this._landT = 0;
      this._landK = 0;
    } else {
      if (py > 0.04) {
        this._airPeakY = Math.max(this._airPeakY, py);
      } else if (this._airPeakY > 0.16) {
        this._landT = 0.28;
        this._landK = clamp01((this._airPeakY - 0.1) / 0.8);
        this._airPeakY = 0;
      }
      this._prevAirY = py;
    }

    // Procedural LEGO pose (see ANIM_TUNING); returns the body pivot height
    const bodyY = this._animate(state, step, { shotCharge, ballPos, elapsed, match });

    // Ground shadow reacts gently to jumps / dives
    const lift = Math.max(0, bodyY + py);
    // ROZWAŁKA: OLBRZYM (the mushroom crate) is twice the size, the „?” crate's big keeper and MIKRUS have
    // their own (state.scale): he grows / shrinks on a bouncy spring
    const giantGoal = state.giant ? GIANT_SCALE : state.scale || 1;
    if (giantGoal !== 1 || this._giantS !== 1) {
      this._giantS ??= 1;
      this._giantV ??= 0;
      this._giantV += ((giantGoal - this._giantS) * 140 - this._giantV * 9) * step;
      this._giantS += this._giantV * step;
      if (giantGoal === 1 && Math.abs(this._giantS - 1) < 0.004 && Math.abs(this._giantV) < 0.02) {
        this._giantS = 1;
        this._giantV = 0;
      }
      const s = Math.max(0.45, this._giantS);
      this.yawGroup.scale.setScalar(s);
      this._tagBaseY ??= this.nametagSprite.position.y;
      this.nametagSprite.position.y = this._tagBaseY * s;
    }
    const shScale = (1 + lift * 0.25) * (this._giantS || 1);
    this.shadowMesh.scale.set(shScale, shScale, 1);
    this.shadowMat.opacity = (BLOB_SHADOW_STRONG ? 1 : 0.52) / (1 + lift * 0.55);
    this.shadowMesh.position.y = BLOB_SHADOW_STRONG ? 0.055 : 0.02;

    // Controlled player indicator ring + shot-power arc + Super Shot / Super Odbiór in-range aura
    const isCtrl = Boolean(state.isControlled);
    this.controlRingGroup.visible = isCtrl;
    const auraKind =
      isCtrl && this.superAuraMesh ? (superReady ? 'shot' : superTackleReady ? 'tackle' : null) : null;
    // Pass struck to him: control jumps to the receiver in that frame, and the ring lands on him with a quick
    // pop (wide, settling in RING_POP_SEC) so the eye finds the new man before the ball gets there
    if (isCtrl && incomingPass && !this._wasCtrl) this._ringPop = RING_POP_SEC;
    this._wasCtrl = isCtrl;
    if (isCtrl) {
      let pulse = auraKind ? 1.06 + Math.sin(elapsed * 9.5) * 0.07 : 1 + Math.sin(elapsed * 6.5) * 0.045;
      if (this._ringPop > 0) {
        this._ringPop -= step;
        const k = Math.max(0, this._ringPop / RING_POP_SEC);
        pulse *= 1 + RING_POP_SCALE * k * k;
      }
      this.controlRingMesh.scale.set(pulse, pulse, 1);
      if (auraKind === 'shot') {
        const mix = 0.5 + 0.5 * Math.sin(elapsed * 10);
        this.controlRingMat.color.setHex(mix > 0.45 ? 0xffe066 : 0xff3b58);
      } else if (auraKind === 'tackle') {
        const mix = 0.5 + 0.5 * Math.sin(elapsed * 10);
        this.controlRingMat.color.setHex(mix > 0.45 ? 0x72ecff : 0x1e88ff);
      } else if (foulRisk) {
        this.controlRingMat.color.setHex(FOUL_RISK_RING[Math.sin(elapsed * 14) > 0 ? 0 : 1]);
      } else if (state.duelNow) {
        this.controlRingMat.color.setHex(DUEL_RING[Math.sin(elapsed * 22) > 0 ? 0 : 1]);
      } else {
        this.controlRingMat.color.setHex(0xffd54a);
      }
      // (the facing chevron too: it is the part of the indicator that always reads on the grass)
      this.facingArrow.material.color.setHex(foulRisk ? FOUL_RISK_RING[Math.sin(elapsed * 14) > 0 ? 0 : 1] : state.duelNow ? DUEL_RING[0] : 0xffdf4d);
      this._updateShotArc(shotCharge, elapsed, superReady, shotSweet);
    }
    if (this.superAuraMesh) {
      const showAura = Boolean(auraKind);
      this.superAuraMesh.visible = showAura;
      this.superPulseMesh.visible = showAura;
      if (showAura) {
        const targetMap = auraKind === 'tackle' ? getSuperTackleAuraTexture() : getSuperAuraTexture();
        if (this.superAuraMat.map !== targetMap) {
          this.superAuraMat.map = targetMap;
          this.superAuraMat.needsUpdate = true;
        }
        this.superAuraMesh.rotation.y = elapsed * (auraKind === 'tackle' ? -1.7 : 1.55);
        const sc = 0.96 + Math.sin(elapsed * 7.5) * 0.1;
        this.superAuraMesh.scale.set(sc, 1, sc);
        this.superAuraMat.opacity = 0.76 + Math.sin(elapsed * 7.5) * 0.18;

        const u = (elapsed * 1.1) % 1;
        const pScale = 0.95 + u * 0.95;
        this.superPulseMesh.scale.set(pScale, 1, pScale);
        this.superPulseMat.opacity = (1 - u) * (1 - u) * 0.82;
        if (auraKind === 'tackle') {
          this.superPulseMat.color.setHex(u < 0.45 ? 0x9ef4ff : 0x1b96ff);
        } else {
          this.superPulseMat.color.setHex(u < 0.45 ? 0xffe478 : 0xff3b58);
        }
      }
    }

    // Teammate pass-target ring
    // (the same ring in gold, pulsing faster, under a keeper his human is calling out: WYJŚCIE NA ŻĄDANIE)
    const isCalled = Boolean(state.gkCalled);
    const isPassTgt = (Boolean(state.isPassTarget) && !isCtrl) || isCalled;
    this.passRingMesh.visible = isPassTgt;
    if (isPassTgt) {
      const pPulse = 1 + Math.sin(elapsed * (isCalled ? 14.0 : 8.0)) * (isCalled ? 0.1 : 0.06);
      this.passRingMesh.scale.set(pPulse, pPulse, 1);
      this.passRingMat.color.setHex(isCalled ? 0xffd54a : 0x62f2ff);
    }

    // PODPOWIEDŹ ZMIANY: fades in / out (HINT_RING_FADE_SEC), turns slowly
    const isHint = Boolean(state.isSwitchHint) && !isCtrl;
    this._hintK = isHint ? Math.min(1, this._hintK + step / HINT_RING_FADE_SEC) : Math.max(0, this._hintK - step / HINT_RING_FADE_SEC);
    if (isCtrl) this._hintK = 0; // switched onto him: the full ring takes over at once
    this.hintRingMesh.visible = this._hintK > 0;
    if (this._hintK > 0) {
      this.hintRingMat.opacity = HINT_RING_OPACITY * this._hintK;
      this.hintRingMesh.rotation.y = elapsed * 0.9;
    }

    // Team ring (always visible on GKs so pink kit teams are super clear; subtle on ball carrier)
    if (this.isGkKit) {
      this.teamRingMesh.visible = !isCtrl;
      this.teamRingMat.opacity = 0.78;
    } else if (state.hasBall && !isCtrl) {
      this.teamRingMesh.visible = true;
      this.teamRingMat.opacity = 0.65;
    } else {
      this.teamRingMesh.visible = false;
    }

    // MECZ WE CZWORO: the device tag in front of the name of each human's man (state.seatTag)
    const seatTag = state.seatTag || '';
    if (seatTag !== (this._seatTag || '')) {
      this._seatTag = seatTag;
      this._setNametag(seatTag);
    }

    // Nametag: only over the player we control, and over the teammate a pass is
    // travelling to (so the name pops up just before we receive it). Short fades.
    const wantTag = isCtrl || incomingPass;
    const tagRate = wantTag ? 14 : 9;
    this._tagAlpha = this._tagAlpha ?? 0;
    this._tagAlpha += ((wantTag ? 1 : 0) - this._tagAlpha) * (1 - Math.exp(-tagRate * step));
    if (!wantTag && this._tagAlpha < 0.02) this._tagAlpha = 0;
    this.nametagSprite.visible = this._tagAlpha > 0;
    this.nametagMat.opacity = 0.98 * this._tagAlpha;

    // Optional external pose (goal celebrations, see celebrations.js): runs last, may replace the above
    if (typeof this.poseOverride === 'function') {
      // Channels the external poses don't drive go back to neutral first
      // (knees, elbows, ankles, pelvis yaw and the waist lean ease back to neutral in _animate)
      if (this.nodes.torso) this.nodes.torso.rotation.y = -this._cur.hipYaw;
      if (this.nodes.head) this.nodes.head.rotation.y = this.curHeadYaw;
      this.bodyPivot.rotation.y = 0;
      this.curTwist = 0;
      this.curSpin = 0;
      this.poseOverride(this, step);
    }
  }

  // -------------------------------------------------------------------------
  // Procedural animation
  // -------------------------------------------------------------------------

  /** Builds the target pose for this frame, smooths toward it and applies it. Returns the body height. */
  /** OPASKA KAPITANA: the armband on the upper left sleeve (built the first time he wears it). */
  _syncArmband(on) {
    if (!this._armband) {
      if (!on) return;
      const arm = this.nodes?.armL;
      const holder = arm?.children.find((o) => o.isGroup) || arm; // the splayed inner group (klocuchFigure makeArm)
      if (!holder) return;
      const { geo, mats } = getArmbandParts();
      this._armband = new THREE.Mesh(geo, mats);
      this._armband.name = 'Captain_Armband';
      this._armband.position.y = ARMBAND.Y;
      this._armband.castShadow = false;
      holder.add(this._armband);
    }
    this._armband.visible = on;
  }

  _animate(state, step, { shotCharge = 0, ballPos = null, elapsed = 0, match = null }) {
    const T = ANIM_TUNING;
    const A = this._anim;
    const P = setPose(A.base, A.zero);
    const act = A.act;
    const cw = A.cw; // per channel: share of the (unsmoothed) gait pose in P
    for (const k of POSE_KEYS) cw[k] = 0;
    this._clock += step;
    const clk = this._clock;
    this.dribbleTouchK = 0; // set again by _gait while it runs the dribble touch
    this._ballNow = match?.ball || null;
    this.plantFx = null;
    this.footfall = null;

    const speed = Number.isFinite(state.speed) ? state.speed : Math.hypot(state.vel?.x || 0, state.vel?.z || 0);
    const anim = (state.animState || 'idle').toLowerCase();
    const kickT = state.kickTimer || 0;
    const tackleT = state.tackleTimer || 0;
    const stunT = state.stunTimer || 0;
    const diveDir = state.diveDir || 0;
    const gkPose = state.gkPose || null;
    const phase = match?.phase || null;
    const hasBall = Boolean(state.hasBall);
    const stamina = Number.isFinite(state.stamina) ? state.stamina : 1;
    this._tired += (smoothstep(0.42, 0.12, stamina) - this._tired) * (1 - Math.exp(-1.5 * step));
    const diving = gkPose !== 'hold' && (gkPose === 'smother' || anim === 'dive' || Math.abs(diveDir) > 0.1);

    // Velocity in the body frame: vf forward, vs toward the player's left
    const fX = Math.sin(this.curYaw);
    const fZ = Math.cos(this.curYaw);
    let vx = state.vel?.x;
    let vz = state.vel?.z;
    if (!Number.isFinite(vx) || !Number.isFinite(vz) || (vx === 0 && vz === 0 && speed > 0.05)) {
      vx = fX * speed;
      vz = fZ * speed;
    }
    const vf = vx * fX + vz * fZ;
    const vs = vx * fZ - vz * fX;
    // Path curvature: turn rate of the velocity heading (pivoting on the spot is not a curve)
    let turnRaw = 0;
    if (speed > 1.5) {
      const heading = Math.atan2(vx, vz);
      if (this._prevHeading !== null) turnRaw = wrapAngleDiff(heading, this._prevHeading) / step;
      this._prevHeading = heading;
    } else {
      this._prevHeading = null;
    }
    this._turnRate += (THREE.MathUtils.clamp(turnRaw, -12, 12) - this._turnRate) * (1 - Math.exp(-12 * step));
    // how hard he banks into the curve: the sideways pull (turn rate x speed), soft-limited, -1..1 (+ = left);
    // only running forward (a side-step that changes sides is not a curve)
    this._turnK =
      Math.tanh((this._turnRate * speed * T.TURN_LEAN_K) / T.TURN_LEAN_MAX) *
      smoothstep(T.TURN_SPEED_LO, T.TURN_SPEED_HI, speed) *
      (speed > 0.5 ? smoothstep(0.3, 0.8, vf / speed) : 0);
    const accRaw = (speed - this._prevSpeed) / step;
    this._accel += (THREE.MathUtils.clamp(accRaw, -90, 90) - this._accel) * (1 - Math.exp(-14 * step));
    // ...and the acceleration itself (world space): braking into a plant he leans back, driving out of it
    // (already facing the new way while the momentum still carries him) he leans into the new direction
    if (this._prevVx !== null && step > 1e-5) {
      const k = 1 - Math.exp(-14 * step);
      this._accX += (THREE.MathUtils.clamp((vx - this._prevVx) / step, -90, 90) - this._accX) * k;
      this._accZ += (THREE.MathUtils.clamp((vz - this._prevVz) / step, -90, 90) - this._accZ) * k;
    }
    this._prevVx = vx;
    this._prevVz = vz;
    this._peakSpeed = Math.max(speed, this._peakSpeed - 10 * step);

    let ballDist = Infinity;
    let ballRel = 0;
    if (ballPos) {
      const bdx = ballPos.x - this.root.position.x;
      const bdz = ballPos.z - this.root.position.z;
      ballDist = Math.hypot(bdx, bdz);
      ballRel = ballDist > 0.4 ? wrapAngleDiff(Math.atan2(bdx, bdz), this.curYaw) : 0;
    }

    // ---- Events: rising edges of the engine timers start the visual timelines
    if (stunT > this._prevStunT + 0.04) this._startStun((state.slipT || 0) > 0, state, match, vf, vs);
    else if (tackleT > this._prevTackleT + 0.04) this._startTackle(state);
    if (kickT > this._prevKickT + 0.04) this._startKick(match, state);
    if (this.isGK) {
      if (diving && state.gkSave) {
        this._lastSave = state.gkSave;
        this._lastLook = this._saveLookNow || null;
      }
      else if (!diving && !this._gkUp && !this._wasDiving) this._lastSave = null;
      // a new contact with the ball (engine gkSaveSeq): the gather / claim / push, the cheer after a big one
      const seq = state.gkSaveSeq || 0;
      if (this._gkSeq !== null && seq > this._gkSeq) this._onKeeperTouch(state, diving);
      this._gkSeq = seq;
    }
    if (this._wasDiving && !diving) this._startGkUp(hasBall);
    if (this.isGK) {
      if (diving && !this._wasDiving) {
        this._diveVar = Math.random();
        this._gkSlapT = -1;
      }
      // a shot struck at his goal: the set hop (split step), unless he is already on his way
      const shotIF = Boolean(match?.ball?.shotInFlight);
      if (shotIF && !this._prevShotIF && !diving && !hasBall && match.ball.lastTouchTeam && match.ball.lastTouchTeam !== this.team) this._splitT = 0;
      this._prevShotIF = shotIF;
    }
    if (gkPose === 'down' && this._prevGkPose !== 'down') this._thudT = 0;

    // Goal: the conceding side slumps (the scorer's side runs the 'celebrate' state / celebrations.js)
    const whistle = phase === 'halftime' || phase === 'fulltime';
    if (this.official) {
      this._react = null;
    } else if (phase === 'goal' && this._prevPhase !== 'goal' && match?.lastGoal) {
      if (match.lastGoal.team !== this.team) {
        const n = (match.score?.red || 0) + (match.score?.blue || 0);
        const r = hashStr(`${this.id}:goal${n}`);
        const kind = this.isGK ? (r < 0.6 ? 'sit' : 'knees') : r < 0.4 ? 'head' : r < 0.7 ? 'knees' : 'hips';
        this._react = { kind, t: 0, delay: 0.15 + ((this._seed * 7.3) % 1) * 0.55 };
      } else {
        this._react = null;
      }
    } else if (whistle && this._prevPhase !== phase && this._prevPhase != null) {
      // Half / full-time whistle (whistleWindDown.js): once he has eased off, hands on hips, a shrug,
      // or (losers at full time) hands on head / knees
      const r = hashStr(`${this.id}:${phase}${(match?.score?.red || 0) * 7 + (match?.score?.blue || 0)}`);
      const sc = match?.score || {};
      const mine = (this.team === 'red' ? sc.red : sc.blue) || 0;
      const theirs = (this.team === 'red' ? sc.blue : sc.red) || 0;
      let kind = null;
      if (phase === 'fulltime' && mine < theirs) kind = this.isGK ? 'knees' : r < 0.4 ? 'head' : r < 0.7 ? 'knees' : 'hips';
      else if (this.isGK) kind = 'hips';
      else if (phase === 'fulltime' && mine > theirs) kind = r < 0.5 ? 'hips' : null;
      else kind = r < 0.45 ? 'hips' : r < 0.75 ? 'shrug' : null;
      this._react = kind ? { kind, t: 0, delay: 0.55 + ((this._seed * 7.3) % 1) * 0.7 } : null;
    } else if (phase !== 'goal' && !whistle) {
      this._react = null;
    }

    // Full-time ceremony (whistleWindDown.js): off to a rival, handshake, hug, applause for the fans
    const ft = this.official ? null : state.ftAct || null;
    if (ft !== this._ftAct) {
      this._ftAct = ft;
      const cue = FT_CUES[ft];
      if (cue) this.playCue(cue.kind, { dur: cue.dur });
      else if (this._cue && FT_CUE_KINDS.has(this._cue.kind)) this._cue = null;
    }
    if (ft === 'walk' || ft === 'shake' || ft === 'hug' || ft === 'applaud') this._react = null;

    // Near miss: after our own shot, a set piece (corner / goal kick) or the keeper's catch
    if (this._shotWatchT >= 0) {
      this._shotWatchT += step;
      let missed = false;
      if (phase === 'goal' || this._shotWatchT > 4) this._shotWatchT = -1;
      else if (phase === 'set_piece' && this._prevPhase === 'playing') missed = true;
      else if (match?.players?.some((p) => p.isGK && p.team !== this.team && p.hasBall)) missed = true;
      if (missed) {
        SHARED.nearMissTeam = this.team;
        SHARED.nearMissT = elapsed;
        this._shotWatchT = -1;
      }
    }
    if (!this.official && SHARED.nearMissTeam === this.team && SHARED.nearMissT > this._nearMissSeen) {
      this._nearMissSeen = SHARED.nearMissT;
      if (!this.isGK) this._agony = { t: -((this._seed * 13.1) % 1) * 0.3, dur: T.NEAR_MISS_SEC };
    }

    // ---- Base pose
    let rate = T.POSE_RATE;
    const live = Boolean(match); // intro cinematics call sync() without a match: no fidgets / bursts
    let layers = true; // turn / accel leans, wind-up, head tracking
    let lookW = 0;
    let lookLim = T.HEAD_LOOK_IDLE;
    let idling = false;
    if (diving) {
      if (this._divePose(P, state, diveDir, gkPose, step)) {
        // push-off: the body follows a little softer out of the stance, then the flight snaps to the stretch
        const push = clamp01((state.gkDiveElapsed || 0) / T.DIVE_PUSH_SEC);
        rate = T.DIVE_RATE_START + (T.DIVE_RATE - T.DIVE_RATE_START) * push;
      } else rate = T.POSE_RATE;
      layers = false;
    } else if (state.croc && state.croc.u > 0) {
      // krokodyl za murem (setPieces.js): down on his side behind the wall, head propped, back up after the shot
      this._crocPose(P, state.croc, step);
      rate = T.POSE_RATE * 1.4;
      layers = false;
    } else if (anim === 'celebrate' || anim === 'celebration') {
      if (phase === 'fulltime') this._ftJoyPose(P, step);
      else this._joyPose(P, clk);
      layers = false;
    } else if (this._react && (phase === 'goal' || whistle) && !(whistle && (kickT > 0 || tackleT > 0 || stunT > 0))) {
      const rc = this._react;
      rc.t += step;
      if (speed > 1.2) this._locomotion(P, speed, vf, vs, step, state, anim);
      else this._idlePose(P, step, Infinity, null);
      this._dejectedPose(act, rc.kind, clk);
      let w = smoothstep(rc.delay, rc.delay + 0.4, rc.t);
      if (rc.kind === 'shrug') w *= 1 - smoothstep(rc.delay + 0.9, rc.delay + 1.4, rc.t); // a short one
      if (speed > 1.2 && rc.kind !== 'head') {
        // still jogging: only the arms / head react, the legs keep their stride
        const legs = ['legL', 'legR', 'legZL', 'legZR', 'kneeL', 'kneeR', 'footL', 'footR', 'lift', 'lock'];
        for (const k of POSE_KEYS) if (!legs.includes(k)) this._mixCh(P, k, act[k], w * 0.35);
      } else this._mix(P, act, w);
      layers = speed > 1.2;
    } else if (gkPose === 'block' || ((gkPose === 'set' || gkPose === 'ready' || gkPose === 'spread') && this._gkShuffleOn(speed))) {
      // keeper footwork: side-steps in his stance (an upright jog only once he really has to run)
      this._gkSetPose(P, gkPose, speed, vf, vs, step, state);
      lookW = 0.8;
      lookLim = 1.0;
    } else if (state.jockey && vf < 6.5) {
      this._jockeyPose(P, speed, vf, vs, step, state);
      lookW = 1;
      lookLim = 0.9;
    } else if (speed > 0.45 || ((anim === 'run' || anim === 'sprint') && speed > 0.1)) {
      this._locomotion(P, speed, vf, vs, step, state, anim);
      lookW = hasBall ? 0.15 : 0.75;
      lookLim = T.HEAD_LOOK_RUN;
    } else if (live && !this.isGK && Math.abs(this._yawVel) > (this._turnStepping ? T.TURN_STEP_OFF : T.TURN_STEP_ON)) {
      // Turning round on the spot: little steps instead of a pivot on locked boots
      this._turnStepping = true;
      this._sprintW *= Math.exp(-5 * step);
      this._gait(P, 1.25, 0, 0, step, state, GAIT_TURN);
      lookW = 1;
    } else {
      this._turnStepping = false;
      this._idlePose(P, step, ballDist, phase);
      idling = true;
      lookW = 1;
    }
    if (!idling) {
      this._idleT = 0;
      this._fidget = null;
    }
    if (this._splitT >= 0) {
      // the set hop: a little spring off both toes, gloves low and wide, landing loaded on the balls of his feet
      this._splitT += step;
      const u = this._splitT / T.GK_SPLIT_SEC;
      if (u >= 1 || diving || hasBall) this._splitT = -1;
      else {
        const hop = Math.sin(Math.PI * clamp01(u / 0.62));
        const land = smoothstep(0.5, 0.75, u) * (1 - smoothstep(0.8, 1, u));
        P.lift += 0.13 * hop;
        P.footL += 0.4 * hop;
        P.footR += 0.4 * hop;
        P.kneeL += 0.42 * land - 0.12 * hop;
        P.kneeR += 0.42 * land - 0.12 * hop;
        P.legL -= 0.22 * land;
        P.legR -= 0.22 * land;
        P.pitch += 0.08 * land;
        const g = Math.max(hop, land) * 0.8;
        this._mixCh(P, 'armL', -0.55, g);
        this._mixCh(P, 'armR', -0.55, g);
        this._mixCh(P, 'sprL', 0.72, g);
        this._mixCh(P, 'sprR', -0.72, g);
        this._mixCh(P, 'elbL', 0.65, g);
        this._mixCh(P, 'elbR', 0.65, g);
      }
    }
    if (gkPose === 'hold' && hasBall && !diving) {
      // Cradling the ball after a catch
      this._mixCh(P, 'armL', -1.2, 1);
      this._mixCh(P, 'armR', -1.2, 1);
      this._mixCh(P, 'sprL', -0.14, 1);
      this._mixCh(P, 'sprR', 0.14, 1);
      this._mixCh(P, 'twist', 0, 1);
      this._mixCh(P, 'nod', 0.2, 1);
    }

    // ---- Layers
    if (layers) {
      // Shot charge wind-up: plant, draw the striking leg back (knee folding), opposite arm out, coiled tension near peak
      const c = state.isControlled && hasBall ? clamp01(shotCharge) : 0;
      if (c > 0.02) {
        const tension = c > 0.58 ? Math.sin(clk * 42) * 0.032 * smoothstep(0.58, 1, c) : 0;
        setPose(act, {
          legR: 0.48 + 0.68 * c + tension,
          legL: -0.14 - 0.06 * c,
          kneeL: 0.2 + 0.18 * c,
          footL: -0.06 - 0.04 * c,
          armL: -0.45 - 0.78 * c,
          sprL: 0.45 + 0.34 * c,
          elbL: 0.35 + 0.12 * c,
          armR: 0.32 + 0.46 * c,
          sprR: -0.3 - 0.32 * c,
          elbR: 0.5 + 0.14 * c,
          twist: 0.2 + 0.34 * c + tension * 0.6,
          pitch: -0.04 - 0.1 * c,
          head: -0.12,
          nod: 0.14,
        });
        autoKnees(act);
        if (this.leftFooted) mirrorPose(act);
        this._mix(P, act, smoothstep(0.02, 0.28, c) * 0.92);
      }
      // Landing compression after a header, leap or wall jump: knees absorb weight and rebound crisply
      if (this._landT > 0) {
        this._landT = Math.max(0, this._landT - step);
        const u = 1 - this._landT / 0.28;
        const env = Math.sin(clamp01(u) * Math.PI) * Math.exp(-u * 1.35) * (0.45 + 0.55 * this._landK);
        const dip = 0.56 * env;
        P.legL -= 0.45 * dip;
        P.kneeL += dip;
        P.footL -= 0.45 * dip;
        P.legR -= 0.45 * dip;
        P.kneeR += dip;
        P.footR -= 0.45 * dip;
        P.pitch += 0.11 * env;
        P.lean += 0.06 * env;
        P.sprL += 0.32 * env;
        P.sprR -= 0.32 * env;
        P.armL -= 0.18 * env;
        P.armR -= 0.18 * env;
      }
      // Shot-block brace & recoil when absorbing a hard strike
      if (this._blockT > 0) {
        this._blockT = Math.max(0, this._blockT - step);
        const u = 1 - this._blockT / 0.36;
        const env = smoothstep(0, 0.14, u) * (1 - smoothstep(0.35, 1, u));
        const bs = this._blockSide;
        P.twist += bs * 0.42 * env;
        P.roll -= bs * 0.16 * env;
        P.pitch -= 0.12 * env;
        P.armL += (-0.65 - P.armL) * 0.7 * env;
        P.armR += (-0.65 - P.armR) * 0.7 * env;
        P.elbL += (0.85 - P.elbL) * 0.75 * env;
        P.elbR += (0.85 - P.elbR) * 0.75 * env;
        P.sprL += (-0.12 - P.sprL) * 0.55 * env;
        P.sprR += (0.12 - P.sprR) * 0.55 * env;
        const dip = 0.28 * env;
        P.legL -= 0.45 * dip;
        P.kneeL += dip;
        P.legR -= 0.45 * dip;
        P.kneeR += dip;
        P.nod += 0.22 * env;
      }
      // Lean into curves (_turnK: heading rate x speed); the head leads the turn of the body and stays nearer
      // level than it (the stride, hips, shoulders and arms of a curve are in _gait). A very tight circle: no
      // further over than TURN_LEAN_TIGHT x its radius, or his head would stand still in the middle while the
      // boots run round it
      const bankMax = Math.abs(this._turnRate) > 0.5 ? (T.TURN_LEAN_TIGHT * speed) / Math.abs(this._turnRate) : Infinity;
      const bank = THREE.MathUtils.clamp(T.TURN_LEAN_MAX * this._turnK, -bankMax, bankMax);
      P.roll -= 0.82 * bank;
      P.bend -= 0.18 * bank;
      P.tilt += T.TURN_HEAD_LEVEL * 0.82 * bank;
      P.head += T.TURN_HEAD * this._turnK;
      // Lean into acceleration, back when braking
      if (live) {
        const accF = this._accForward(speed, vf);
        P.pitch += THREE.MathUtils.clamp(accF * T.ACCEL_LEAN_K, -0.18, 0.15);
        P.lean += THREE.MathUtils.clamp(accF * 0.005, -0.06, 0.09);
      }
      // Sharp change of direction at speed: plant-and-cut (also speeds up the facing spring)
      const velErr = speed > 1 ? wrapAngleDiff(Math.atan2(vx, vz), this.curYaw) : 0;
      if (
        live &&
        !this._cut &&
        !this._kick &&
        !this._tackle &&
        !this._stun &&
        !state.skillMove &&
        !state.jockey &&
        gkPose !== 'set' &&
        gkPose !== 'block' &&
        gkPose !== 'ready' &&
        gkPose !== 'spread' &&
        this._peakSpeed > T.CUT_MIN_SPEED &&
        (Math.abs(this._yawErr) > T.CUT_ANGLE || Math.abs(velErr) > T.CUT_ANGLE)
      ) {
        const d = Math.abs(this._yawErr) > 0.3 ? this._yawErr : velErr;
        this._cut = { t: 0, dir: d >= 0 ? 1 : -1, k: smoothstep(6.6, 8.6, this._peakSpeed) };
        this._brakeT = 0;
        this.plantFx = { k: clamp01(this._peakSpeed / 9) };
      }
      if (this._cut) {
        const ct = this._cut;
        ct.t += step;
        if (ct.t >= CUT_DUR) this._cut = null;
        else {
          sampleKeys(act, CUT_KEYS, ct.t);
          if (ct.dir < 0) mirrorPose(act);
          this._mix(P, act, smoothstep(0, 0.06, ct.t) * (1 - smoothstep(0.24, CUT_DUR, ct.t)));
          // flat out into it: he goes down into the turn and props himself on the inside hand
          const hk = (ct.k || 0) * smoothstep(0.03, 0.12, ct.t) * (1 - smoothstep(0.2, 0.36, ct.t));
          if (hk > 0.01) {
            // (the body lies over toward where he is being pulled, whichever way he faces by now)
            const al = Math.hypot(this._accX, this._accZ) || 1;
            const lf = ((this._accX * Math.sin(this.curYaw) + this._accZ * Math.cos(this.curYaw)) / al) * T.CUT_LEAN * hk;
            const ll = ((this._accX * Math.cos(this.curYaw) - this._accZ * Math.sin(this.curYaw)) / al) * T.CUT_LEAN * hk;
            P.pitch += lf * 0.7;
            P.roll -= ll;
            const L = ll >= 0;
            const down = hk * smoothstep(0.1, 0.35, Math.abs(ll));
            this._mixCh(P, L ? 'armL' : 'armR', -0.3, down);
            this._mixCh(P, L ? 'sprL' : 'sprR', L ? 0.75 : -0.75, down);
            this._mixCh(P, L ? 'elbL' : 'elbR', 0.02, down);
            this._mixCh(P, L ? 'legL' : 'legR', -1.25, down * 0.9);
            this._mixCh(P, L ? 'kneeL' : 'kneeR', 2.1, down * 0.9);
            this._mixCh(P, L ? 'legR' : 'legL', 0, down * 0.7);
            this._mixCh(P, L ? 'legZR' : 'legZL', L ? -0.75 : 0.75, down * 0.9);
            P.tilt += (L ? 1 : -1) * 0.35 * down;
          }
        }
      }
      // Hard stop: plant the lead boot, sit into the trailing knee, arms out
      if (live && !this._cut && this._accel < -T.BRAKE_DECEL && speed < 7 && speed > 0.3 && this._peakSpeed > 5.5 && this._brakeT <= 0) {
        this._brakeT = 0.36;
        this.plantFx = { k: clamp01(this._peakSpeed / 9) * 0.8 };
      }
      if (this._brakeT > 0) {
        this._brakeT -= step;
        setPose(act, {
          legR: -0.66, kneeR: 0.22, footR: -0.2, legL: 0.3, kneeL: 0.95, footL: 0.32,
          pitch: -0.16, lean: -0.05, nod: 0.05,
          armL: -0.6, sprL: 0.55, elbL: 0.45, armR: -0.5, sprR: -0.5, elbR: 0.55, twist: 0.1, hipYaw: 0.08,
        });
        if (this.leftFooted) mirrorPose(act);
        this._mix(P, act, smoothstep(0, 0.14, this._brakeT) * 0.85);
      }
      // Explosive first step out of a standstill
      if (live && this._prevSpeed < 1.5 && speed >= 1.5 && this._accel > 10) {
        this._burstT = 0.26;
        if (state.isControlled) this.plantFx = { k: 0.3, push: true }; // (only under the player's own man: his input, his feedback)
      }
      if (this._burstT > 0) {
        this._burstT -= step;
        const w = Math.sin(clamp01(this._burstT / 0.26) * Math.PI);
        P.pitch += 0.1 * w;
        P.lean += 0.08 * w;
        P.armL -= 0.5 * w;
        P.armR += 0.4 * w;
      }
      // Watch the ball
      if (lookW > 0 && ballPos) {
        const rel = THREE.MathUtils.clamp(ballRel, -lookLim, lookLim);
        this._mixCh(P, 'head', rel, lookW);
      }
      // a glance (bodyLanguage.js): over the shoulder before the ball arrives, at the man he marks
      const gl = this._glance;
      if (gl) {
        gl.t += step;
        if (gl.t >= gl.dur) this._glance = null;
        else {
          const rel = wrapAngleDiff(Math.atan2(gl.x - this.root.position.x, gl.z - this.root.position.z), this.curYaw);
          const w = smoothstep(0, 0.1, gl.t) * (1 - smoothstep(gl.dur - 0.14, gl.dur, gl.t));
          this._mixCh(P, 'head', THREE.MathUtils.clamp(rel, -1.35, 1.35), w);
        }
      }
      // a ball in the air: eyes up on it
      if (lookW > 0 && ballPos && ballPos.y > 1.3 && ballDist < 40) {
        const up = Math.atan2(ballPos.y - 2.1, Math.max(ballDist, 1.5));
        this._mixCh(P, 'nod', THREE.MathUtils.clamp(-up * 0.8, -0.55, 0.1), lookW * smoothstep(1.3, 2.6, ballPos.y) * 0.85);
      }
      // ...and turn the head ahead of the body while it swings round
      P.head = THREE.MathUtils.clamp(P.head + THREE.MathUtils.clamp(this._yawErr * T.HEAD_LEAD, -0.9, 0.9), -1.35, 1.35);
    } else {
      this._brakeT = 0;
      this._burstT = 0;
      this._cut = null;
    }

    // ---- Action timelines (blend over the base pose)
    let actW = 0;
    if (this._stun) actW = this._runStun(P, step, speed);
    if (this._tackle) actW = Math.max(actW, this._runTimeline(P, this._tackle, TACKLES[this._tackle.look || this._tackle.kind], step));
    if (this._kick) actW = Math.max(actW, this._runKick(P, state, step, match));
    if (state.skillMove && !this._kick && !this._stun) actW = Math.max(actW, this._runSkill(P, state.skillMove));
    if (state.aerial && !this._stun) actW = Math.max(actW, this._runAerial(P, state.aerial));
    // First touch on a received ball (ballContact.js); any real action takes over at once
    if (this._ft) {
      if (this._kick || this._tackle || this._stun || state.skillMove || state.aerial || diving || !hasBall) this._ft = null;
      else actW = Math.max(actW, this._runFirstTouch(P, step, speed));
    }
    if (this._gkUp) {
      const g = this._gkUp;
      g.t += step;
      const dur = g.dur || 0.44;
      if (g.t >= dur || diving) {
        this._gkUp = null;
      } else {
        sampleKeys(act, g.keys, g.t);
        const w = 1 - smoothstep(dur * 0.45, dur, g.t);
        this._mix(P, act, w);
        actW = Math.max(actW, w);
      }
    }
    // Keeper's touch on his feet (GK_TOUCH): absorbing it into the chest, a scoop, a high claim, a push away
    if (this._gkTouch) {
      const g = this._gkTouch;
      const def = GK_TOUCH[g.kind];
      if (!def || diving || this._kick || g.t >= def.dur) this._gkTouch = null;
      else actW = Math.max(actW, this._runTimeline(P, g, def, step));
    }
    // ...and after a big save, once the ball is dead or safe in his gloves and he is up: a fist, a roar, a clap
    if (this._gkCheer) {
      const c = this._gkCheer;
      c.t += step;
      if (phase === 'goal' || c.t > 3.5) this._gkCheer = null;
      else if (!diving && !this._gkUp && !this._gkTouch && !this._kick && (phase === 'set_piece' || hasBall) && c.t > 0.25) {
        const kind = hasBall ? 'gkShout' : c.kind;
        this.playCue(kind, { dur: kind === 'organize' ? 1.6 : 1.3, side: c.side });
        if (this._face) {
          this._face.holdExpr = kind === 'gkFist' || kind === 'clap' ? 'cheer' : 'shout';
          this._face.holdTimer = 0.9;
        }
        this._gkCheer = null;
      }
    }
    // Near miss: hands on head (upper body only, the legs keep running)
    if (this._agony) {
      const g = this._agony;
      g.t += step;
      if (g.t >= g.dur || diving) {
        this._agony = null;
      } else if (g.t > 0) {
        const w = smoothstep(0, 0.2, g.t) * (1 - smoothstep(g.dur - 0.35, g.dur, g.t)) * (1 - actW);
        this._mixCh(P, 'armL', -2.92, w);
        this._mixCh(P, 'armR', -2.92, w);
        this._mixCh(P, 'sprL', -0.34, w);
        this._mixCh(P, 'sprR', 0.34, w);
        this._mixCh(P, 'elbL', 0, w);
        this._mixCh(P, 'elbR', 0, w);
        this._mixCh(P, 'head', Math.sin(g.t * 4.5) * 0.35, w);
        this._mixCh(P, 'twist', 0, w);
        P.pitch -= 0.06 * w;
      }
    }

    // Body language (bodyLanguage.js): calls for the ball, pointing, appeals, applause, a rest; under the actions
    if (this._cue) {
      const w = this._runCue(P, step, speed, actW, diving);
      if (w > 0.3) rate = Math.max(rate, T.ACTION_RATE);
    }

    // Body contact (ballContact.js): shielding, shoulder to shoulder, bumps; under every action
    this._contactLayer(P, step, diving || !layers ? 1 : actW);

    // External gesture (referee signals, scene/refereeVisual.js): its channels over whatever runs underneath
    const gst = this.gesture;
    if (gst?.pose && gst.w > 0.001) {
      const w = Math.min(1, gst.w) * (1 - actW);
      for (const k in gst.pose) this._mixCh(P, k, gst.pose[k], w);
      if (w > 0.3) rate = Math.max(rate, T.ACTION_RATE);
    }

    // ---- Smooth toward the target and apply
    // cur = gaitWeight * gait + residual: the stride-locked gait part passes straight through (no lag on
    // the planted boot), whatever is layered on or blended over it is smoothed, and so is every switch
    // (gait weight and residual both ease at the same rate).
    const r = actW > 0.3 ? Math.max(rate, this._kick ? T.KICK_RATE : T.ACTION_RATE) : rate;
    const a = 1 - Math.exp(-r * step);
    const G = A.gait;
    const C = this._cur;
    const R = this._res;
    const GW = this._gw;
    const O = this._out;
    // values written into the legacy fields by someone else (celebrations, super shots, GUI) since the
    // last frame were on screen: continue from them
    for (let i = 0; i < LEGACY.length; i++) {
      const [k, f] = LEGACY[i];
      const v = this[f];
      if (v !== O[k] && Number.isFinite(v)) R[k] += v - O[k];
    }
    if (typeof this.poseOverride === 'function') {
      // an external pose drives the limbs: the extra joints ease back to neutral underneath it
      for (const k of OVERRIDE_NEUTRAL) {
        P[k] = 0;
        cw[k] = 0;
      }
    }
    for (let i = 0; i < POSE_KEYS.length; i++) {
      const k = POSE_KEYS[i];
      if (k === 'spin') continue;
      const g = G[k];
      GW[k] += (cw[k] - GW[k]) * a;
      R[k] += (P[k] - cw[k] * g - R[k]) * a;
      C[k] = GW[k] * g + R[k];
    }
    C.spin = P.spin; // pirouettes wrap through 2*PI: never smoothed
    this.curSpin = C.spin;
    for (let i = 0; i < LEGACY.length; i++) {
      const [k, f] = LEGACY[i];
      this[f] = C[k];
      O[k] = C[k];
    }

    const lockLift = groundLift(C);
    const bodyY = C.lift + lockLift * C.lock;

    applyKlocuchPose(this.nodes, C);

    this.bodyPivot.position.y = bodyY;
    this.bodyPivot.rotation.x = C.pitch;
    this.bodyPivot.rotation.z = C.roll;
    this.bodyPivot.rotation.y = C.spin;
    if (C.fwd || C.sway || this._fwdOn) {
      this.bodyPivot.position.z = C.fwd;
      this.bodyPivot.position.x = C.sway;
      this._fwdOn = Math.abs(C.fwd) > 1e-4 || Math.abs(C.sway) > 1e-4;
    }
    // A dive drops the ground lock (lock 0): at take-off, on landing, lying after a save and while he gets
    // back up (_gkUp blends out of the roll) the body / a glove / a boot could sink up to 0.6 into the
    // turf. Keep the real figure above the grass.
    if (this.isGK && (diving || this._gkUp || C.lock < 0.98)) this._keepAboveTurf();
    // szczupak / nożyce / przewrotka end on the turf: hands, elbows and knees stay on the grass
    else if (state.aerial && FLOOR_AERIALS.has(state.aerial.kind)) this._keepAboveTurf(true);
    // CIAŁA Z WAGĄ: whatever he lands on lies on the grass
    else if (this._stun?.body && Math.hypot(this._stun.body.f, this._stun.body.s) > 0.5) this._keepAboveTurf(true);
    // krokodyl: lying on the grass (ground lock off), and on the way down / back up
    else if (state.croc || this._crocUp > 0) {
      this._keepAboveTurf(true);
      // let go without the rise (a reset, a new set piece): the smoothing still eases him up for a moment
      if (!state.croc) this._crocUp = Math.max(0, this._crocUp - step * 2.5);
    }

    this._updateFace(state, step, { shotCharge, ballRel, match, diving, gkPose, speed });

    this._prevKickT = kickT;
    this._prevTackleT = tackleT;
    this._prevStunT = stunT;
    this._wasDiving = diving;
    this._prevGkPose = gkPose;
    this._prevPhase = phase;
    this._prevSpeed = speed;
    this._wasHolding = gkPose === 'hold' || (this.isGK && hasBall);
    return bodyY;
  }

  /**
   * Drives live blinking eyes (natural staggered intervals + occasional double-blink) and
   * context-sensitive cartoon facial expressions on the player's Klocuch head texture.
   */
  _updateFace(state, step, { shotCharge = 0, ballRel = 0, match = null, diving = false, gkPose = null, speed = 0 }) {
    const fc = this.faceController;
    const f = this._face;
    if (!fc || !f) return;

    const dt = Math.min(Math.max(step || 0.016, 0), 0.1);
    if (f.holdTimer > 0) {
      f.holdTimer = Math.max(0, f.holdTimer - dt);
      if (f.holdTimer === 0) f.holdExpr = null;
    }

    // 1. Determine expression from priority context
    const anim = (state.animState || 'idle').toLowerCase();
    const phase = match?.phase || null;
    const score = match?.score;
    const scorerTeam = match?.lastGoal?.team || null;
    const whistle = phase === 'halftime' || phase === 'fulltime';
    const myScore = score ? (this.team === 'red' ? score.red : score.blue) : 0;
    const oppScore = score ? (this.team === 'red' ? score.blue : score.red) : 0;

    if (speed > 8.6) f.speedFocused = true;
    else if (speed < 6.8) f.speedFocused = false;

    let expr = 'neutral';
    if (this.faceExprOverride) {
      expr = this.faceExprOverride;
    } else if (f.holdExpr && f.holdTimer > 0) {
      expr = f.holdExpr;
    } else if (this._stun || (state.stunTimer || 0) > 0.02) {
      expr = this._stun && (this._stun.kind === 'fall' || this._stun.kind === 'spin' || this._stun.kind === 'slip') ? 'wince' : 'shock';
    } else if (!this.official && (anim === 'celebrate' || (phase === 'goal' && scorerTeam === this.team))) {
      // Alternate beaming joy (^ ^) and open cheer with the celebration hop rhythm!
      expr = Math.sin(this._clock * 4.2 + this._seed * 6) > -0.25 ? 'joy' : 'cheer';
    } else if (!this.official && phase === 'fulltime' && myScore > oppScore) {
      expr = 'joy';
    } else if (!this.official && this._agony && this._agony.t > 0) {
      expr = this._agony.t < 0.45 ? 'shock' : 'dejected';
    } else if (!this.official && ((phase === 'goal' && scorerTeam && scorerTeam !== this.team) || (phase === 'fulltime' && myScore < oppScore))) {
      expr = this._react && this._react.t < 0.35 ? 'shock' : 'dejected';
    } else if (state.sentOff) {
      expr = 'dejected';
    } else if (gkPose === 'down') {
      expr = this._thudT >= 0 && this._thudT < 0.22 ? 'wince' : 'focused';
    } else if (diving && this._saveLookNow === 'brave') {
      expr = 'wince'; // odważny blok: eyes shut, face turned away from the strike
    } else if (
      diving ||
      this._tackle ||
      (state.tackleTimer || 0) > 0.02 ||
      this._kick ||
      shotCharge > 0.12 ||
      state.skillMove ||
      this._cut ||
      this._burstT > 0
    ) {
      expr = 'effort';
    } else if (state.hasBall || state.jockey || gkPose === 'set' || gkPose === 'block' || gkPose === 'ready' || gkPose === 'spread' || f.speedFocused) {
      expr = 'focused';
    } else if (whistle) {
      expr = 'neutral';
    }

    // 2. Natural staggered eye-blinking state machine
    // On mobile: 2-step blink (open -> closed -> open) and skip background blinks on off-ball pitch players
    const suppressBlink = expr === 'wince' || expr === 'joy' || expr === 'shock' || expr === 'menace' || expr === 'growl';
    const allowBlink =
      !suppressBlink &&
      (!IS_MOBILE_DEVICE ||
        this.id?.startsWith('lm_') ||
        state.isControlled ||
        state.hasBall ||
        phase === 'goal' ||
        phase === 'kickoff' ||
        phase === 'fulltime');
    let blink = 0;
    if (!allowBlink) {
      f.blinkPhase = 0;
      f.doubleBlink = false;
    } else if (f.blinkPhase > 0) {
      f.blinkPhase -= dt;
      const elapsed = 0.145 - f.blinkPhase;
      if (IS_MOBILE_DEVICE) {
        blink = 2;
      } else {
        blink = elapsed < 0.032 || elapsed > 0.112 ? 1 : 2;
      }
      if (f.blinkPhase <= 0) {
        f.blinkPhase = 0;
        if (!IS_MOBILE_DEVICE && f.doubleBlink) {
          f.doubleBlink = false;
          f.blinkTimer = 0.14; // quick second blink!
        } else {
          f.blinkTimer = (IS_MOBILE_DEVICE ? 3.6 : 2.3) + Math.random() * (IS_MOBILE_DEVICE ? 4.2 : 3.4);
        }
      }
    } else {
      f.blinkTimer -= dt;
      if (f.blinkTimer <= 0) {
        f.blinkPhase = IS_MOBILE_DEVICE ? 0.11 : 0.145;
        f.doubleBlink = !IS_MOBILE_DEVICE && Math.random() < 0.18;
        blink = IS_MOBILE_DEVICE ? 2 : 1;
      }
    }

    // 3. Quantized eye glance toward the ball (-1 / 0 / 1) with hysteresis (desktop only: imperceptible on small phone screens)
    let gazeX = 0;
    if (!IS_MOBILE_DEVICE && blink === 0 && !suppressBlink && !diving) {
      const prevG = f.lastGazeX || 0;
      if (prevG === 0) {
        if (ballRel > 0.5) gazeX = 1;
        else if (ballRel < -0.5) gazeX = -1;
      } else if (prevG > 0) {
        gazeX = ballRel > 0.24 ? 1 : ballRel < -0.5 ? -1 : 0;
      } else {
        gazeX = ballRel < -0.24 ? -1 : ballRel > 0.5 ? 1 : 0;
      }
    }

    if (expr === f.lastExpr && blink === f.lastBlink && gazeX === f.lastGazeX) return;
    const urgent = expr !== f.lastExpr && (expr === 'joy' || expr === 'cheer' || expr === 'shock' || expr === 'wince' || expr === 'menace' || expr === 'growl');
    if (!takeFaceUploadSlot(urgent)) return;

    f.lastExpr = expr;
    f.lastBlink = blink;
    f.lastGazeX = gazeX;
    fc.setState({ expr, blink, gazeX });
  }

  /** Blend a whole pose over P (weight w); the blended share of every channel is no longer gait-driven. */
  _mix(P, o, w) {
    if (!(w > 0)) return;
    const t = Math.min(1, w);
    blendPose(P, o, t);
    const cw = this._anim.cw;
    for (let i = 0; i < POSE_KEYS.length; i++) cw[POSE_KEYS[i]] *= 1 - t;
  }

  /** Blend one channel of P toward v (weight w). */
  _mixCh(P, k, v, w) {
    if (!(w > 0)) return;
    const t = Math.min(1, w);
    P[k] += (v - P[k]) * t;
    this._anim.cw[k] *= 1 - t;
  }

  /**
   * World point where a ball held in the right hand sits (a keeper's throw / roll): at the end of the arm,
   * just past the mitten. Writes out { x, y, z } and returns it; null without a rig.
   */
  handGrip(out, radius = 0.44) {
    const arm = this.nodes?.armR;
    const hand = this.nodes?.handR;
    if (!arm || !hand) return null;
    hand.updateWorldMatrix(true, false);
    _gripA.setFromMatrixPosition(arm.matrixWorld);
    _gripB.setFromMatrixPosition(hand.matrixWorld);
    const len = _gripA.distanceTo(_gripB) || 1;
    const k = 1 + (GRIP_PAST + radius * GRIP_BALL_K) / len;
    out.x = _gripA.x + (_gripB.x - _gripA.x) * k;
    out.y = _gripA.y + (_gripB.y - _gripA.y) * k;
    out.z = _gripA.z + (_gripB.z - _gripA.z) * k;
    return out;
  }

  _startKick(match, state = null) {
    const ball = match?.ball;
    // the engine names the strike (kickWind.js); untagged kick timers (scripted sequences) are read off the ball
    let tagged = state?.kickKind && KICKS[state.kickKind] ? state.kickKind : null;
    if (tagged === 'shot') tagged = this._shotVariant(Number(state.kickPower) || 0);
    if (tagged) {
      const look = this._kickLook(tagged, state, Number(state.kickPower) || 0);
      const def = KICKS[look];
      const ci = Math.max(0, Number(state.kickContactIn) || 0);
      this._kick = {
        kind: look,
        base: tagged,
        vary: this._kickVary(state),
        power: clamp01(Number(state.kickPower) || 0),
        mirror: !KICK_NO_MIRROR.has(tagged) && this.leftFooted,
        // winding: play [0, contact] over the engine's wind-up; struck already: start on the contact
        t: ci > 0 ? 0 : def.contact,
        rate: ci > 0 ? def.contact / ci : 1,
        waiting: ci > 0,
      };
      if (!(ci > 0)) {
        if (KICK_SHOTS.has(tagged)) this._shotWatchT = 0;
        this._kickShape(this._kick, match);
      }
      this._tackle = null;
      this._fidget = null;
      return;
    }
    let kind = 'pass';
    let power = 0.5;
    if (ball?.vel) {
      const hs = Math.hypot(ball.vel.x, ball.vel.z);
      const vy = ball.vel.y;
      if (this.isGK && this._wasHolding) kind = vy > 5 ? 'punt' : 'throw';
      else if (this.isGK && !ball.shotInFlight && (ball.pos?.y ?? 0) > 1.5) kind = 'punch';
      else if (ball.shotInFlight) {
        power = clamp01((hs - 18) / 26);
        kind = vy > 6 ? 'lob' : this._shotVariant(power);
      } else if (vy > 5) {
        kind = hs > 21 ? 'clear' : 'lob';
        power = 0.8;
      } else {
        power = clamp01((hs - 14) / 20);
      }
      if (ball.shotInFlight) this._shotWatchT = 0;
    }
    // (a keeper's punt / throw is authored with its long wind-up: an untagged one starts on the release)
    const t0 = kind === 'punt' || kind === 'throw' ? KICKS[kind].contact : 0;
    const look = this._kickLook(kind, state, power);
    this._kick = { kind: look, base: kind, vary: this._kickVary(state), power, t: t0, mirror: !KICK_NO_MIRROR.has(kind) && this.leftFooted, rate: 1, waiting: false, legacy: true };
    this._kickShape(this._kick, match);
    this._tackle = null;
    this._fidget = null;
  }

  /**
   * The look of this kick (animLooks.js KICK_LOOKS): rolled from his own start and the engine's count of his
   * kicks (state.kickSeq), so a replay and the other screen online show the same swing; the moment (his speed,
   * the power) shifts the odds. Without the count (an old server, a scripted strike): his own counter.
   */
  _kickLook(kind, state, power) {
    const seq = this._kickSeqOf(state);
    const speed = Number.isFinite(state?.speed) ? state.speed : Math.hypot(state?.vel?.x || 0, state?.vel?.z || 0);
    const look = kickLook(kind, kickRoll(this._kickSeed(), seq), { speed, power });
    return KICKS[look] ? look : kind;
  }

  _kickSeed() {
    if (this._kickSeedV == null) this._kickSeedV = hashStr(`kick:${this.id}:${this.playerData?.idx ?? this.playerData?.name ?? ''}`);
    return this._kickSeedV;
  }

  _kickSeqOf(state) {
    const seq = Number(state?.kickSeq);
    if (Number.isFinite(seq) && seq > 0) return seq;
    this._kickN = (this._kickN || 0) + 1;
    return this._kickN;
  }

  /**
   * No two swings quite alike: how wide the arms go, how hard the shoulders coil and a touch of lean, from the
   * same roll as the look (so a replay repeats them too).
   */
  _kickVary(state) {
    const seed = this._kickSeed();
    const seq = Number(state?.kickSeq) > 0 ? Number(state.kickSeq) : this._kickN || 0;
    return {
      arm: 0.86 + 0.3 * kickRoll(seed * 3.7 + 0.11, seq + 7),
      coil: 0.9 + 0.2 * kickRoll(seed * 5.3 + 0.29, seq + 13),
      lean: (kickRoll(seed * 7.9 + 0.47, seq + 29) - 0.5) * 0.08,
    };
  }

  /** A plain shot by its power: the laces drive, the side-foot placement, or the plain strike. */
  _shotVariant(power) {
    if (power >= ANIM_TUNING.SHOT_POWER_FROM) return 'shotPower';
    if (power < ANIM_TUNING.SHOT_PLACED_UNDER) return 'shotPlaced';
    return 'shot';
  }

  _startTackle(state) {
    const kind = state.tackleKind === 'poke' ? 'poke' : state.tackleKind === 'block' ? 'block' : 'slide';
    // the engine's slide is one move; how it looks is rolled here (SLIDE_LOOKS), the poke / block have one look
    const look = kind === 'slide' ? pickLook(SLIDE_LOOKS, Math.random()) : kind;
    this._tackle = { kind, look, t: 0, power: 1, mirror: kind === 'poke' ? this.leftFooted : Math.random() < (kind === 'block' ? 0.5 : 0.3) };
    this._kick = null;
    this._fidget = null;
  }

  /**
   * CIAŁA Z WAGĄ (bodyPhysics.js): who hit him, from where and how hard, how fast he ran and how he stood make the
   * fall. null = no telling (no match around him, Rozwałka's blasts and ice): the old clips.
   */
  _physicalFall(state, match, vf, vs) {
    if (!match?.players || match.mayhem || match.blind || match.amp || this.official) return null;
    const x = state.pos?.x ?? this.root.position.x;
    const z = state.pos?.z ?? this.root.position.z;
    let hit = null;
    let hd = 3.1;
    for (const q of match.players) {
      if (q.team === state.team || q.hidden || !q.pos) continue;
      const d = Math.hypot(q.pos.x - x, q.pos.z - z) - (q.tackleTimer > 0 || q.hasBall ? 1 : 0);
      if (d < hd) [hit, hd] = [q, d];
    }
    const own = this._tackle; // he went for it himself and it did not come off
    const taken = hit && (hit.tackleTimer > 0 || hit.hasBall || hit.animState === 'tackle');
    const slide = Boolean(taken && hit.tackleKind === 'slide' && (hit.tackleTimer > 0 || hit.animState === 'tackle'));
    let power = own ? 0.4 : taken ? (slide ? 1.02 : 0.66) : 0.36;
    // a heavier man goes down less easily, one at full pace more
    const st = state.stats || this.playerData?.stats || {};
    power *= 1.08 - 0.16 * clamp01(((st.def ?? 70) - 55) / 35);
    power += 0.02 * Math.min(8, Math.hypot(vf, vs)) * (taken ? 1 : 0.4);
    let hx = 0;
    let hz = 0;
    if (hit) {
      hx = x - hit.pos.x;
      hz = z - hit.pos.z;
      if (slide) {
        // his legs go the way the slider goes
        hx = hx * 0.4 + (hit.vel?.x || 0) * 0.3;
        hz = hz * 0.4 + (hit.vel?.z || 0) * 0.3;
      }
    }
    if (!(Math.hypot(hx, hz) > 0.05)) {
      hx = -(state.vel?.x || 0);
      hz = -(state.vel?.z || 0);
    }
    const l = Math.hypot(hx, hz) || 1;
    const fX = Math.sin(this.curYaw);
    const fZ = Math.cos(this.curYaw);
    const C = this._cur;
    return createFall({
      hitF: (hx * fX + hz * fZ) / l,
      hitS: -(hx * fZ - hz * fX) / l,
      power,
      runF: vf,
      runS: -vs,
      low: slide,
      // (out of his own slide he starts where he lies)
      f: own ? THREE.MathUtils.clamp(C?.pitch || 0, -1.1, 1.1) : 0,
      s: own ? THREE.MathUtils.clamp(C?.roll || 0, -1.1, 1.1) : 0,
      seed: hashStr(`${this.id}:${Math.round(x * 2)}:${Math.round(z * 2)}`),
    });
  }

  _startStun(slip = false, state = null, match = null, vf = 0, vs = 0) {
    const T = ANIM_TUNING;
    const body = slip || !state ? null : this._physicalFall(state, match, vf, vs);
    if (body) {
      this._stun = { kind: 'stumble', look: null, t: 0, dur: 9, dir: 1, mirror: false, body };
      this._tackle = null;
      this._kick = null;
      this._fidget = null;
      return;
    }
    let kind = 'stumble';
    if (slip) {
      kind = 'slip';
    } else if (!this._tackle) {
      const r = Math.random() * (T.STUN_SPIN + T.STUN_FALL + T.STUN_STUMBLE);
      kind = r < T.STUN_SPIN ? 'spin' : r < T.STUN_SPIN + T.STUN_FALL ? 'fall' : 'stumble';
    }
    const dur = kind === 'slip' ? 1.15 : kind === 'spin' ? 0.95 : kind === 'fall' ? 1.1 : 0.75;
    // a slip: one of its looks (animLooks.js SLIP_LOOKS)
    const look = kind === 'slip' ? pickLook(SLIP_LOOKS, Math.random()) : null;
    this._stun = { kind, look, t: 0, dur, dir: Math.random() < 0.5 ? -1 : 1, mirror: Math.random() < 0.5 };
    this._tackle = null;
    this._kick = null;
    this._fidget = null;
  }

  /**
   * Kick timeline (KICKS). While the engine winds up (state.kickContactIn > 0) the clock runs at
   * contact / wind-up and holds just short of the contact key; the launch frame (kickContactIn back to 0
   * with the kick timer still running) puts it on the contact; a kick timer gone to 0 mid wind-up = the
   * engine called the strike off (lost the ball). Sampled KICK_LEAD ahead so the smoothed pose, not only
   * the target, reaches the contact on that frame. Returns the blend weight.
   */
  _runKick(P, state, step, match = null) {
    const tl = this._kick;
    const def = KICKS[tl.kind];
    if (!def) {
      this._kick = null;
      return 0;
    }
    if (tl.legacy) return this._runTimeline(P, tl, def, step);
    if (!tl.waiting && !tl.shaped) this._kickShape(tl, match);
    const T = ANIM_TUNING;
    if (tl.waiting) {
      if (!((state.kickTimer || 0) > 0)) {
        this._kick = null;
        return 0;
      }
      if ((Number(state.kickContactIn) || 0) > 0) {
        tl.t = Math.min(tl.t + step * tl.rate, def.contact - 0.002);
      } else {
        tl.waiting = false;
        tl.t = Math.max(tl.t, def.contact);
        if (KICK_SHOTS.has(tl.base || tl.kind)) this._shotWatchT = 0;
      }
    } else {
      tl.t += step;
    }
    if (tl.t >= def.dur) {
      this._kick = null;
      return 0;
    }
    const act = this._anim.act;
    sampleKeys(act, def.keys, Math.min(def.dur, tl.t + T.KICK_LEAD));
    autoKnees(act);
    const p = tl.power;
    const base = tl.base || tl.kind;
    if (KICK_DRIVEN.has(base)) {
      act.legR *= 0.8 + 0.28 * p;
      act.lift *= 0.55 + 0.6 * p;
      act.twist *= 0.8 + 0.3 * p;
    } else if (base === 'pass' || base === 'through') {
      act.legR *= 0.85 + 0.25 * p;
    }
    this._varyKick(act, tl);
    if (tl.shape) this._shapeKick(act, tl, def);
    if (tl.mirror) mirrorPose(act);
    const w = 1 - smoothstep(def.fade, def.dur, tl.t);
    this._mix(P, act, w);
    return w;
  }

  /** Keyframed kick / tackle: sample, scale by power, mirror, blend. Returns the blend weight. */
  _runTimeline(P, tl, def, step) {
    tl.t += step;
    if (!def || tl.t >= def.dur) {
      if (tl === this._kick) this._kick = null;
      if (tl === this._tackle) this._tackle = null;
      return 0;
    }
    const act = this._anim.act;
    sampleKeys(act, def.keys, tl.t);
    autoKnees(act);
    const base = tl.base || tl.kind;
    if (KICK_DRIVEN.has(base) || base === 'clear') {
      const p = base === 'clear' ? 0.8 : tl.power;
      act.legR *= 0.8 + 0.28 * p;
      act.lift *= 0.55 + 0.6 * p;
      act.twist *= 0.8 + 0.3 * p;
    } else if (base === 'pass') {
      act.legR *= 0.85 + 0.25 * tl.power;
    }
    if (tl === this._kick) this._varyKick(act, tl);
    if (tl.shape) this._shapeKick(act, tl, def);
    if (def.spin) {
      // a full turn (TACKLES slideSpin), back to 0 once it is round: no unwinding in the fade
      const u = clamp01((tl.t - def.spin.from) / (def.spin.to - def.spin.from));
      act.spin = u >= 1 ? 0 : EASE.io(u) * Math.PI * 2;
    }
    if (tl.mirror) mirrorPose(act);
    const w = 1 - smoothstep(def.fade, def.dur, tl.t);
    this._mix(P, act, w);
    return w;
  }

  /**
   * Read the struck ball's flight against his facing on the contact frame (tl.shape): how high it climbs
   * (hi / lo) and how far across his body it went (across > 0) or out to his kicking side (< 0), in the
   * right-footed frame the keys are authored in.
   */
  _kickShape(tl, match) {
    tl.shaped = true;
    if ((KICK_SHAPE_K[tl.base || tl.kind] ?? 1) <= 0) return;
    const v = match?.ball?.vel;
    if (!v) return;
    const hs = Math.hypot(v.x || 0, v.z || 0);
    if (!(hs > 3)) return;
    const rel = wrapAngleDiff(Math.atan2(v.x, v.z), this.curYaw); // + = to his left
    const across = (this.leftFooted ? -1 : 1) * Math.sign(rel) * smoothstep(0.15, 0.85, Math.abs(rel));
    const up = THREE.MathUtils.clamp((Math.atan2(v.y || 0, hs) - 0.12) / 0.35, -1, 1);
    tl.shape = { across, hi: Math.max(0, up), lo: Math.max(0, -up) * smoothstep(8, 18, hs) };
  }

  /** This kick's own measure (tl.vary, _kickVary): the arms, the coil of the shoulders, a touch of lean. */
  _varyKick(act, tl) {
    const v = tl.vary;
    if (!v || KICK_NO_MIRROR.has(tl.base || tl.kind) || tl.kind === 'punt') return;
    act.armL *= v.arm;
    act.armR *= v.arm;
    act.sprL *= v.arm;
    act.sprR *= v.arm;
    act.twist *= v.coil;
    act.roll += v.lean;
  }

  /** The follow-through after the contact bent toward the ball's flight (see KICK_SHAPE_K). */
  _shapeKick(act, tl, def) {
    const sh = tl.shape;
    const k = (KICK_SHAPE_K[tl.base || tl.kind] ?? 1) * smoothstep(def.contact, def.contact + 0.07, tl.t);
    if (!(k > 0)) return;
    const { hi, lo } = sh;
    const ac = Math.max(0, sh.across);
    const op = Math.max(0, -sh.across);
    // lofted: back under it, the leg finishes higher, arms up; drilled low: over it, the standing knee bent
    act.pitch += (0.12 * lo - 0.2 * hi) * k;
    act.lean += (0.08 * lo - 0.12 * hi) * k;
    act.nod += (0.2 * lo - 0.2 * hi) * k;
    act.legR *= 1 + (0.14 * hi - 0.12 * lo) * k;
    act.kneeL += 0.15 * lo * k;
    act.armL -= 0.3 * hi * k;
    act.armR -= 0.22 * hi * k;
    // across the body: the leg wraps across, hips and shoulders turn through; out wide: the hips stay open
    act.legZR += (0.45 * ac - 0.32 * op) * k;
    act.hipYaw += (0.32 * ac - 0.24 * op) * k;
    act.twist += (0.28 * ac - 0.2 * op) * k;
    act.roll += (0.1 * op - 0.1 * ac) * k;
    act.head += (0.4 * ac - 0.4 * op) * k;
    act.sprL += 0.25 * op * k;
    act.sprR -= 0.2 * ac * k;
  }

  /** Skill move pose from the engine's { kind, t, dur, side } (time-driven by the engine, no own clock). */
  _runSkill(P, sm) {
    const def = SKILLS[sm.kind];
    if (!def) return 0;
    const t = Math.max(0, Number(sm.t) || 0);
    const dur = def.end ?? (Number(sm.dur) || def.keys[def.keys.length - 1].t);
    if (t >= dur) return 0;
    const act = this._anim.act;
    sampleKeys(act, def.keys, t);
    autoKnees(act);
    if (def.spin) {
      // full turn toward the move side; ends exactly on 2*PI (= 0) before the fade starts
      const u = clamp01((t - def.spin.from) / (def.spin.to - def.spin.from));
      act.spin = u >= 1 ? 0 : EASE.io(u) * Math.PI * 2;
    }
    if ((sm.side || 1) < 0) mirrorPose(act);
    const w = smoothstep(0, 0.05, t) * (1 - smoothstep(def.fade, dur, t));
    this._mix(P, act, w);
    return w;
  }

  /** Header / diving header from the engine's { kind, t, contactT, side } (aerials.js). */
  _runAerial(P, a) {
    const def = (a.style && AERIALS[a.style]) || AERIALS[a.kind];
    if (!def) return 0;
    const t = Math.max(0, Number(a.t) || 0);
    const c = Math.max(0.05, Number(a.contactT) || def.contact);
    const ta = t < c ? (t / c) * def.contact : def.contact + (t - c);
    if (ta >= def.end) return 0;
    const act = this._anim.act;
    sampleKeys(act, def.keys, ta);
    if ((a.side || 1) < 0) mirrorPose(act);
    const w = smoothstep(0, 0.05, ta) * (1 - smoothstep(def.fade, def.end, ta));
    this._mix(P, act, w);
    this._kick = null;
    return w;
  }

  /** Losing the ball: pirouette, pratfall or stumble, comic LEGO flailing, then back up. */
  _runStun(P, step, speed) {
    const s = this._stun;
    if (s.body) return this._runBody(P, s, step, speed);
    // Already running off again: get up quicker
    s.t += step * (s.t > 0.45 && speed > 3 ? 2.2 : 1);
    if (s.hold) {
      // KLOCKOWY MEDYK: sitting on the grass, waiting for the spray (holdFall)
      s.holdT = (s.holdT || 0) + step;
      if (speed > 2.5 || s.holdT > FALL_HOLD_MAX_SEC) s.hold = false;
      else if (s.t > FALL_HOLD_T) s.t = FALL_HOLD_T;
    }
    if (s.t >= s.dur) {
      this._stun = null;
      return 0;
    }
    const o = this._anim.act;
    const t = s.t;
    if (s.kind === 'spin') {
      setPose(o, A_ZERO);
      const fl = 1 - smoothstep(0.5, 0.9, t);
      o.spin = t < 0.62 ? s.dir * EASE.out(t / 0.62) * Math.PI * 2 : 0;
      o.armL = -1.5 + Math.sin(t * 24) * 1.25 * fl;
      o.armR = -1.5 + Math.sin(t * 24 + Math.PI) * 1.25 * fl;
      o.sprL = 0.1 + 0.8 * fl;
      o.sprR = -0.1 - 0.8 * fl;
      o.legL = Math.sin(t * 19) * 0.55 * fl;
      o.legR = -Math.sin(t * 19) * 0.55 * fl;
      o.lift = t < 0.4 ? Math.sin((t / 0.4) * Math.PI) * 0.32 : 0;
      o.roll = Math.sin(t * 13) * 0.2 * (1 - smoothstep(0.3, 0.95, t));
      o.pitch = -0.15 * fl;
      o.head = Math.sin(t * 9) * 0.6 * fl;
    } else if (s.kind === 'fall') {
      sampleKeys(o, FALL_KEYS, t);
      const fl = smoothstep(0.2, 0.3, t) * (1 - smoothstep(0.66, 0.78, t));
      o.legL += Math.sin(t * 21) * 0.34 * fl;
      o.legR -= Math.sin(t * 21) * 0.34 * fl;
      o.armL += Math.sin(t * 16) * 0.5 * fl;
      o.armR += Math.sin(t * 16 + 1.7) * 0.5 * fl;
      o.head = Math.sin(t * 10) * 0.5 * fl;
      if (t > 0.24 && t < 0.42) o.lift += Math.sin(((t - 0.24) / 0.18) * Math.PI) * 0.1; // bounce on the backside
    } else if (s.kind === 'slip' && s.look && s.look !== 'slip') {
      this._slipLook(o, s, t);
    } else if (s.kind === 'slip') {
      sampleKeys(o, SLIP_KEYS, t);
      // in the air: legs scissor, arms windmill; on the floor: pedalling in the air, head shaking it off
      const air = smoothstep(0.06, 0.12, t) * (1 - smoothstep(0.26, 0.32, t));
      const sit = smoothstep(0.32, 0.4, t) * (1 - smoothstep(0.7, 0.8, t));
      o.legL += Math.sin(t * 30) * 0.3 * air + Math.sin(t * 17) * 0.45 * sit;
      o.legR -= Math.sin(t * 30) * 0.3 * air + Math.sin(t * 17) * 0.45 * sit;
      o.armL += Math.sin(t * 26) * 0.7 * air + Math.sin(t * 14) * 0.35 * sit;
      o.armR += Math.sin(t * 26 + 2.1) * 0.7 * air + Math.sin(t * 14 + 1.9) * 0.35 * sit;
      o.roll = Math.sin(t * 11) * 0.12 * (air + sit);
      o.head = Math.sin(t * 13) * 0.55 * sit;
      if (t > 0.31 && t < 0.45) o.lift += Math.sin(((t - 0.31) / 0.14) * Math.PI) * 0.13; // bounce on the backside
    } else {
      setPose(o, A_ZERO);
      const env = 1 - smoothstep(0.45, 0.75, t);
      const k = smoothstep(0, 0.08, t);
      o.pitch = 0.42 * env * k;
      o.legL = Math.sin(t * 28) * 0.65 * env;
      o.legR = -Math.sin(t * 28) * 0.65 * env;
      o.armL = -1.6 * env + Math.sin(t * 22) * 0.9 * env;
      o.armR = -1.6 * env - Math.sin(t * 22) * 0.9 * env;
      o.sprL = 0.5 * env;
      o.sprR = -0.5 * env;
      o.lift = Math.abs(Math.sin(t * 14)) * 0.08 * env;
      o.roll = Math.sin(t * 9) * 0.12 * env;
      o.head = Math.sin(t * 12) * 0.3 * env;
    }
    if (s.mirror) mirrorPose(o);
    const w = 1 - smoothstep(s.dur - 0.22, s.dur, t);
    this._mix(P, o, w);
    return w;
  }

  /** CIAŁA Z WAGĄ: one frame of the tipping, falling, getting up (bodyPhysics.js) over the run. */
  _runBody(P, s, step, speed) {
    const b = s.body;
    s.t += step;
    if (s.hold) {
      s.holdT = (s.holdT || 0) + step;
      if (speed > 2.5 || s.holdT > FALL_HOLD_MAX_SEC) s.hold = false;
    }
    b.hold = Boolean(s.hold);
    stepFall(b, step, s.t > 0.45 && speed > 3);
    if (b.fell) s.kind = 'fall';
    if (!b.phase) {
      this._stun = null;
      return 0;
    }
    const o = this._anim.act;
    setPose(o, A_ZERO);
    fallPose(b, o);
    const w = fallWeight(b);
    const lean = 1 - w;
    this._mix(P, o, w);
    // still on his feet: he runs on, tipped, the arms out for balance
    const th = Math.hypot(b.f, b.s);
    const arms = lean * smoothstep(0.04, 0.3, th);
    P.pitch += o.pitch * lean;
    P.roll += o.roll * lean;
    P.sprL += (0.55 + b.limb.armL.x) * arms;
    P.sprR -= (0.55 + b.limb.armR.x) * arms;
    P.armL += b.limb.armL.x * 0.9 * arms;
    P.armR += b.limb.armR.x * 0.9 * arms;
    P.nod -= 0.4 * o.pitch * lean;
    return Math.max(w, 0.32 * smoothstep(0.02, 0.1, th));
  }

  /** The other slips (animLooks.js SLIP_LOOKS): the keys plus what moves on top of them. */
  _slipLook(o, s, t) {
    sampleKeys(o, SLIP_LOOK_KEYS[s.look] || SLIP_KEYS, t);
    if (s.look === 'splits') {
      // arms flapping on the way down, a wince (head shaking) in the splits
      const fly = smoothstep(0.02, 0.08, t) * (1 - smoothstep(0.2, 0.28, t));
      const hurt = smoothstep(0.3, 0.4, t) * (1 - smoothstep(0.7, 0.82, t));
      o.armL += Math.sin(t * 28) * 0.6 * fly;
      o.armR += Math.sin(t * 28 + 2.2) * 0.6 * fly;
      o.head = Math.sin(t * 15) * 0.45 * hurt;
      if (t > 0.22 && t < 0.36) o.lift += Math.sin(((t - 0.22) / 0.14) * Math.PI) * 0.06; // the bump into the turf
    } else if (s.look === 'belly') {
      // sliding on the belly: the heels kick, the head comes up spitting out the grass
      const slide = smoothstep(0.24, 0.32, t) * (1 - smoothstep(0.6, 0.72, t));
      o.kneeL += Math.sin(t * 18) * 0.45 * slide;
      o.kneeR -= Math.sin(t * 18) * 0.45 * slide;
      o.nod += 0.35 * smoothstep(0.4, 0.55, t) * (1 - smoothstep(0.7, 0.8, t));
      o.head = Math.sin(t * 11) * 0.35 * smoothstep(0.5, 0.6, t) * (1 - smoothstep(0.8, 0.9, t));
      if (t > 0.2 && t < 0.34) o.lift += Math.sin(((t - 0.2) / 0.14) * Math.PI) * 0.08; // the flop bounces
    } else if (s.look === 'windmill') {
      // the fight for balance: big arm circles, the boots scrabbling under him, a little hop on each
      const flail = smoothstep(0.05, 0.12, t) * (1 - smoothstep(0.55, 0.63, t));
      o.armL += Math.sin(t * 19) * 1.35 * flail;
      o.armR += Math.sin(t * 19 + Math.PI) * 1.35 * flail;
      o.sprL += Math.cos(t * 19) * 0.35 * flail;
      o.sprR -= Math.cos(t * 19) * 0.35 * flail;
      o.legL += Math.sin(t * 31) * 0.75 * flail;
      o.legR -= Math.sin(t * 31) * 0.75 * flail;
      o.lift += Math.abs(Math.sin(t * 31)) * 0.07 * flail;
      o.roll = Math.sin(t * 7) * 0.16 * flail;
      o.head = Math.sin(t * 10) * 0.5 * smoothstep(0.72, 0.78, t) * (1 - smoothstep(0.9, 0.98, t));
      if (t > 0.69 && t < 0.82) o.lift += Math.sin(((t - 0.69) / 0.13) * Math.PI) * 0.12; // bounce on the backside
    } else if (s.look === 'spin') {
      // round on one boot (most of a turn standing), the rest of it sitting, wound back to 0 at the end
      const turn = EASE.out(clamp01((t - 0.08) / 0.5)) * 1.55 + EASE.io(clamp01((t - 0.56) / 0.36)) * 0.45;
      o.spin = t < 0.93 ? s.dir * turn * Math.PI : 0;
      o.armL += Math.sin(t * 17) * 0.25 * (1 - smoothstep(0.45, 0.55, t));
      o.armR += Math.sin(t * 17 + 1.6) * 0.25 * (1 - smoothstep(0.45, 0.55, t));
      if (t > 0.55 && t < 0.68) o.lift += Math.sin(((t - 0.55) / 0.13) * Math.PI) * 0.1;
      o.head = Math.sin(t * 12) * 0.4 * smoothstep(0.7, 0.76, t) * (1 - smoothstep(0.88, 0.95, t));
    }
  }

  // -------------------------------------------------------------------------
  // Ball / body contact (driven by scene/ballContact.js, presentation only)
  // -------------------------------------------------------------------------

  /** Receiving a ball: kind = FIRST_TOUCH key, mirror = left foot, tc = real seconds to the contact. */
  playFirstTouch(kind, mirror = false, tc = 0.1) {
    if (!FIRST_TOUCH[kind] || this._kick || this._tackle || this._stun) return;
    this._ft = { kind, t: 0, tc: Math.max(0.02, tc), mirror: Boolean(mirror) };
    this._fidget = null;
  }

  /**
   * Body language (scene/bodyLanguage.js): a short cue over the base pose. kind: a CUES key; opts: dur (s),
   * delay (s), side (+1 left arm / -1 right arm), tx / tz (the world point it is about), pose ('rest').
   */
  playCue(kind, opts = {}) {
    if (!CUES[kind] || this.official) return false;
    this._cue = {
      kind,
      t: -Math.max(0, opts.delay || 0),
      dur: Math.max(0.3, opts.dur || 1),
      side: opts.side === -1 ? -1 : 1,
      tx: Number.isFinite(opts.tx) ? opts.tx : null,
      tz: Number.isFinite(opts.tz) ? opts.tz : null,
      rel: 0,
      pose: opts.pose || null,
      seed: this._seed,
    };
    return true;
  }

  /** Ends the running cue of this kind early (fading out over its usual last 0.3 s). */
  endCue(kind) {
    const c = this._cue;
    if (!c || c.kind !== kind) return;
    if (c.t < 0) this._cue = null;
    else c.dur = Math.min(c.dur, c.t + 0.3);
  }

  /** The cue running now (kind) or null. */
  get cueKind() {
    return this._cue ? this._cue.kind : null;
  }

  /** Turn the head to a world point for a moment: a look over the shoulder, a glance at his man. */
  glanceAt(x, z, dur = 0.45) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || this.official) return;
    this._glance = { x, z, t: 0, dur: Math.max(0.2, dur) };
  }

  /** One frame of the body-language cue over P (weight under the actions). Returns its weight. */
  _runCue(P, step, speed, actW, diving) {
    const c = this._cue;
    c.t += step;
    const full = CUE_FULL.has(c.kind);
    if (c.t >= c.dur || diving || (full && (speed > 0.7 || actW > 0.05))) {
      this._cue = null;
      return 0;
    }
    if (c.t < 0) return 0;
    if (c.tx !== null) {
      c.rel = wrapAngleDiff(Math.atan2(c.tx - this.root.position.x, c.tz - this.root.position.z), this.curYaw);
    }
    const o = this._cueOut;
    for (const k in o) delete o[k];
    CUES[c.kind](c, o);
    const w = smoothstep(0, 0.18, c.t) * (1 - smoothstep(c.dur - 0.3, c.dur, c.t)) * (1 - actW);
    for (const k in o) this._mixCh(P, k, o[k], w);
    return w;
  }

  /**
   * This frame's body contact targets (weights 0..1; sides +1 = on his left, -1 = on his right; behind 0..1 =
   * the opponent he shields from is beside .. straight behind him).
   */
  setBodyContact(shieldW, shieldSide, shoulderW, shoulderSide, behind = 0) {
    const c = this._contact;
    c.shieldT = shieldW > 0 ? shieldW : 0;
    if (shieldW > 0) {
      c.shieldSideT = shieldSide;
      c.behindT = behind;
    }
    c.shoulderT = shoulderW > 0 ? shoulderW : 0;
    if (shoulderW > 0) c.shoulderSideT = shoulderSide;
  }

  /**
   * Hands on a rival this frame: weight 0..1, (dirX, dirZ) = world unit direction to him, mode = GRAPPLE.*
   * (push / grab from behind / fend off / jostle for position / pull out of the keeper), phase = the pair's
   * push-pull rhythm (the two of them half a turn apart).
   */
  setGrapple(w, dirX, dirZ, mode, phase) {
    const g = this._grapple;
    g.wT = w > 0 ? w : 0;
    if (w > 0) {
      g.dx = dirX;
      g.dz = dirZ;
      g.mode = mode;
      g.phase = phase;
    }
  }

  /** Bumped by another player: (dirX, dirZ) = world direction he is pushed in, strength 0..1. */
  triggerBump(dirX, dirZ, strength = 0.5) {
    const k = clamp01(strength);
    if (this._bump && this._bump.t < 0.12 && this._bump.k >= k) return;
    const fX = Math.sin(this.curYaw);
    const fZ = Math.cos(this.curYaw);
    const b = this._bumpRec || (this._bumpRec = { t: 0, f: 0, l: 0, k: 0 });
    b.t = 0;
    b.f = dirX * fX + dirZ * fZ;
    b.l = dirX * fZ - dirZ * fX;
    b.k = k;
    this._bump = b;
  }

  /** First-touch timeline (FIRST_TOUCH), its contact time following the ball's approach. Returns the weight. */
  _runFirstTouch(P, step, speed) {
    const ft = this._ft;
    const def = FIRST_TOUCH[ft.kind];
    ft.t += step;
    const ta = firstTouchTime(def, ft.t, ft.tc);
    if (ta >= def.dur) {
      this._ft = null;
      return 0;
    }
    const act = this._anim.act;
    sampleKeys(act, def.keys, ta);
    if (ft.mirror) mirrorPose(act);
    const w = smoothstep(0, 0.05, ft.t) * (1 - smoothstep(def.fade, def.dur, ta));
    // received on the run: the standing leg (both legs on a chest trap) keeps most of the stride
    const keep = 0.75 * smoothstep(2, 6, speed);
    const sup = def.legs === 'both' ? 'B' : ft.mirror ? 'R' : 'L';
    for (let i = 0; i < POSE_KEYS.length; i++) {
      const k = POSE_KEYS[i];
      const legSide = FT_LEG_SIDE[k];
      const wk = legSide && (sup === 'B' || legSide === sup) ? w * (1 - keep) : w;
      this._mixCh(P, k, act[k], wk);
    }
    return w;
  }

  /** Shielding, shoulder-to-shoulder lean and bump recoil, added over the pose (free = 1 - action weight). */
  _contactLayer(P, step, actW) {
    const CP = CONTACT_POSE;
    const c = this._contact;
    const a = 1 - Math.exp(-CP.RATE * step);
    const as = 1 - Math.exp(-CP.SIDE_RATE * step);
    c.shield += (c.shieldT - c.shield) * a;
    c.shieldSide += (c.shieldSideT - c.shieldSide) * as;
    c.behind += (c.behindT - c.behind) * as;
    c.shoulder += (c.shoulderT - c.shoulder) * a;
    c.shoulderSide += (c.shoulderSideT - c.shoulderSide) * as;
    if (c.shield < 1e-3 && c.shieldT === 0) c.shield = 0;
    if (c.shoulder < 1e-3 && c.shoulderT === 0) c.shoulder = 0;
    const free = 1 - clamp01(actW);

    // Shielding: lower, arm out toward the opponent, back turned to him, weight into him
    const ws = c.shield * free;
    if (ws > 0.002) {
      const s = c.shieldSide;
      const kc = CP.SHIELD_CROUCH * ws;
      P.legL -= 0.5 * kc;
      P.kneeL += kc;
      P.footL -= 0.5 * kc;
      P.legR -= 0.5 * kc;
      P.kneeR += kc;
      P.footR -= 0.5 * kc;
      P.pitch += CP.SHIELD_PITCH * ws;
      P.lean += CP.SHIELD_LEAN * ws;
      const wl = ws * clamp01(s);
      const wr = ws * clamp01(-s);
      const arm = CP.SHIELD_ARM + (CP.SHIELD_ARM_BACK - CP.SHIELD_ARM) * c.behind;
      this._mixCh(P, 'armL', arm, wl);
      this._mixCh(P, 'sprL', CP.SHIELD_SPR, wl);
      this._mixCh(P, 'elbL', CP.SHIELD_ELB, wl);
      this._mixCh(P, 'armR', arm, wr);
      this._mixCh(P, 'sprR', -CP.SHIELD_SPR, wr);
      this._mixCh(P, 'elbR', CP.SHIELD_ELB, wr);
      P.twist += s * CP.SHIELD_TWIST * ws;
      P.hipYaw += s * CP.SHIELD_HIPYAW * ws;
      P.roll -= s * CP.SHIELD_ROLL * ws * 0.65;
      P.bend -= s * 0.1 * ws;
      P.legZL += 0.12 * ws;
      P.legZR -= 0.12 * ws;
      P.nod += 0.08 * ws;
    }

    // Shoulder to shoulder: lean into the rival beside him, that arm tucked in
    const wo = c.shoulder * free * (1 - 0.6 * c.shield);
    if (wo > 0.002) {
      const s = c.shoulderSide;
      P.roll -= s * CP.SHOULDER_ROLL * wo * 0.55;
      P.bend -= s * 0.15 * wo;
      P.hipYaw += s * 0.09 * wo;
      const inside = s > 0 ? 'L' : 'R';
      const outside = s > 0 ? 'R' : 'L';
      const load = Math.abs(s) * wo;
      this._mixCh(P, 'elb' + inside, 1.18, 0.65 * load);
      P['spr' + outside] -= s * 0.32 * wo;
      P['knee' + inside] += 0.15 * load;
      P['leg' + inside] -= 0.08 * load;
      P.twist -= s * CP.SHOULDER_TWIST * wo;
      if (s > 0) P.sprL -= P.sprL * CP.SHOULDER_TUCK * wo * s;
      else P.sprR -= P.sprR * CP.SHOULDER_TUCK * wo * -s;
    }

    this._grappleLayer(P, step, free);

    // Bump: knocked the way he was hit, tips away from it, knees give, arms flare, head jolts; a hard one
    // makes him stagger (longer, arms wheeling)
    const b = this._bump;
    if (b) {
      b.t += step;
      const hard = smoothstep(CP.BUMP_HARD, 1, b.k);
      const dur = CP.BUMP_DUR * (1 + (CP.BUMP_HARD_DUR - 1) * hard);
      if (b.t >= dur) this._bump = null;
      else {
        const env = smoothstep(0, 0.05, b.t) * (1 - smoothstep(0.1, dur, b.t)) * b.k * (1 - 0.7 * clamp01(actW));
        // the body itself gives way (whole figure moved, back by the end of the bump)
        const shift =
          (CP.BUMP_SHIFT * smoothstep(0.16, 0.3, b.t) * (1 - smoothstep(0.34, dur, b.t)) - CP.BUMP_IN * smoothstep(0, 0.05, b.t) * (1 - smoothstep(0.12, 0.24, b.t))) *
          b.k *
          (1 - clamp01(actW));
        P.fwd += b.f * shift;
        P.sway += b.l * shift;
        if (hard > 0) {
          const wheel = Math.sin(b.t * 21) * hard * env;
          P.armL += -0.5 * env * hard + 0.9 * wheel;
          P.armR += -0.5 * env * hard - 0.9 * wheel;
          P.sprL += 0.35 * env * hard;
          P.sprR -= 0.35 * env * hard;
          P.twist += b.l * 0.22 * env * hard;
        }
        P.roll -= b.l * CP.BUMP_ROLL * env;
        P.pitch += b.f * CP.BUMP_PITCH * env;
        P.lean += b.f * 0.5 * CP.BUMP_PITCH * env;
        const dip = CP.BUMP_DIP * env;
        P.legL -= 0.5 * dip;
        P.kneeL += dip;
        P.footL -= 0.5 * dip;
        P.legR -= 0.5 * dip;
        P.kneeR += dip;
        P.footR -= 0.5 * dip;
        P.sprL += CP.BUMP_ARMS * env * (0.6 + 0.4 * clamp01(-b.l));
        P.sprR -= CP.BUMP_ARMS * env * (0.6 + 0.4 * clamp01(b.l));
        P.armL -= 0.3 * env;
        P.armR -= 0.3 * env;
        P.head += b.l * CP.BUMP_HEAD * env;
      }
    }
  }

  /**
   * Hands on a rival (ballContact.js GRAPPLE): the arm on his side reaches for him and works in the pair's
   * rhythm (shove / tug), the body leans into him and rocks back when he shoves. free = 1 - action weight.
   */
  _grappleLayer(P, step, free) {
    const CP = CONTACT_POSE;
    const g = this._grapple;
    g.w += (g.wT - g.w) * (1 - Math.exp(-CP.GRAPPLE_RATE * step));
    if (g.w < 1e-3 && g.wT === 0) {
      g.w = 0;
      return;
    }
    // where he is, in the body frame
    const fX = Math.sin(this.curYaw);
    const fZ = Math.cos(this.curYaw);
    const tf = g.dx * fX + g.dz * fZ;
    const tl = g.dx * fZ - g.dz * fX;
    const ad = 1 - Math.exp(-CP.GRAPPLE_DIR_RATE * step);
    g.f += (tf - g.f) * ad;
    g.l += (tl - g.l) * ad;
    if (g.l > 0.15) g.side = 1;
    else if (g.l < -0.15) g.side = -1;
    const w = g.w * free;
    if (w < 0.003) return;
    const s = g.side; // +1: he is on my left (left arm), -1: on my right
    const L = s > 0;
    const near = (az, elev, elbow, wk) => this._armToward(P, L, az, elev, elbow, wk);
    const far = (az, elev, elbow, wk) => this._armToward(P, !L, az, elev, elbow, wk);
    const az = Math.min(2.5, Math.max(0.12, Math.atan2(Math.abs(g.l), g.f))); // from straight ahead round to that side
    const p = 0.5 + 0.5 * Math.sin(g.phase); // my shove / tug
    const q = 1 - p; // his
    const crouch = (kc) => {
      P.legL -= 0.5 * kc;
      P.kneeL += kc;
      P.footL -= 0.5 * kc;
      P.legR -= 0.5 * kc;
      P.kneeR += kc;
      P.footR -= 0.5 * kc;
    };
    const mode = g.mode;
    if (mode === GRAPPLE.YIELD) {
      // the keeper has it: hands up and away, weight back, brakes on
      this._mixCh(P, 'armL', -0.9, w);
      this._mixCh(P, 'armR', -0.9, w);
      this._mixCh(P, 'sprL', 1.05, w);
      this._mixCh(P, 'sprR', -1.05, w);
      this._mixCh(P, 'elbL', 1.15, w);
      this._mixCh(P, 'elbR', 1.15, w);
      P.pitch += CP.YIELD_PITCH * w;
      crouch(CP.YIELD_CROUCH * w);
      return;
    }
    // rocked away from him when he shoves, weight into him otherwise
    const shove = CP.GRAPPLE_SHOVE * w * q * q;
    P.fwd -= g.f * shove;
    P.sway -= g.l * shove;
    P.roll -= s * CP.GRAPPLE_ROLL * w * Math.min(1, Math.abs(g.l) * 1.4) * (0.5 + 0.5 * p) * (1 - 0.7 * this._contact.shoulder);
    // into him: the engine leaves a gap between the two bodies
    const close = (mode === GRAPPLE.FEND ? CP.GRAPPLE_CLOSE_FEND : CP.GRAPPLE_CLOSE) * w;
    P.fwd += g.f * Math.abs(g.f) * close;
    P.sway += g.l * CP.GRAPPLE_CLOSE_SIDE * w;
    if (mode === GRAPPLE.GRAB) {
      // chasing the carrier: both hands out for his shirt, a tug on every beat
      near(az, -0.1, 0.12 + 0.65 * p, w);
      far(0.3, -0.16, 0.45 + 0.3 * p, w * 0.7);
      P.pitch += CP.GRAB_PITCH * w;
      P.lean += 0.06 * w * p;
    } else if (mode === GRAPPLE.FEND) {
      // the carrier: a stiff arm into him; a man behind drags his shoulders back on every tug
      near(az, -0.22, 0.5 - 0.4 * p, w);
      const behind = clamp01(-g.f * 1.6);
      P.lean -= CP.GRAB_TUG * w * q * behind;
      P.twist += s * 0.12 * w * q * behind;
    } else if (mode === GRAPPLE.JOSTLE) {
      // off the ball: an arm across him, the other hand finding his shirt, low and wide, rocking with him
      near(az, CP.GRAPPLE_ELEV, 0.9 - 0.7 * p, w);
      far(0.45, -0.34, 0.95 - 0.3 * q, w * 0.6);
      crouch(CP.GRAPPLE_CROUCH * w);
      P.twist += s * 0.1 * w * p;
      P.roll += Math.sin(g.phase * 0.5) * 0.03 * w;
    } else {
      // push: the arm drives into his chest / shoulder
      near(az, CP.GRAPPLE_ELEV, 0.95 - 0.8 * p, w);
      P.twist += s * 0.12 * w * p;
    }
  }

  /**
   * One arm pointed az radians round from straight ahead toward its own side (0 = ahead, PI/2 = straight
   * out, more = behind), elev above (+) / below (-) the horizontal, elbow bent; blended in with weight w.
   */
  _armToward(P, left, az, elev, elbow, w) {
    const ce = Math.cos(elev);
    const spr = Math.asin(Math.min(1, ce * Math.sin(az)));
    const arm = Math.atan2(-ce * Math.cos(az), -Math.sin(elev));
    if (left) {
      this._mixCh(P, 'armL', arm, w);
      this._mixCh(P, 'sprL', spr, w);
      this._mixCh(P, 'elbL', elbow, w);
    } else {
      this._mixCh(P, 'armR', arm, w);
      this._mixCh(P, 'sprR', -spr, w);
      this._mixCh(P, 'elbR', elbow, w);
    }
  }

  /**
   * Acceleration along his facing (u/s^2): into the sprint, back on the brakes. From a standstill and through
   * a plant it is the (smoothed) change of his velocity; at a run only the change of his speed counts: the
   * sideways pull of a curve trails the turn once smoothed and would read as a push forward (the bank and
   * the stride of a curve are TURN_*, not a drive phase).
   */
  _accForward(speed, vf) {
    const world = this._accX * Math.sin(this.curYaw) + this._accZ * Math.cos(this.curYaw);
    const k = smoothstep(2.5, 4.5, speed);
    if (k <= 0) return world;
    return world + ((this._accel * vf) / speed - world) * k;
  }

  _locomotion(P, speed, vf, vs, step, state, anim) {
    const T = ANIM_TUNING;
    const sprinting = anim === 'sprint' || speed > T.SPRINT_SPEED;
    this._sprintW += ((sprinting ? 1 : 0) - this._sprintW) * (1 - Math.exp(-5 * step));
    // drive phase: accelerating hard along his facing (in quickly, out slowly)
    const accF = this._accForward(speed, vf);
    const drive = vf > 1 ? smoothstep(T.DRIVE_ACC_LO, T.DRIVE_ACC_HI, accF) * smoothstep(1.2, 3.5, speed) : 0;
    this._driveW += (drive - this._driveW) * (1 - Math.exp(-(drive > this._driveW ? 10 : 3.5) * step));
    this._gait(P, speed, vf, vs, step, state, GAIT_RUN);
  }

  /**
   * Stride-locked gait written into P (and kept as the gait pose, see _animate).
   * Per leg: stance = the boot's ground point slides back at the ground speed (heel strike / flat /
   * forefoot touchdown, roll onto the toe for the push-off), swing = Hermite path forward with the heel
   * kick early and the knee drive late, sweeping back into the touchdown. Knees / hips by 2-bone IK.
   * o: { crouch, wide, stagger, shuffle (side-steps, no crossing), cadence, swingK, pitch, lean }
   */
  _gait(P, speed, vf, vs, step, state, o) {
    const T = ANIM_TUNING;
    const G = this._anim.gait;
    const v = speed;
    const sty = this._style;
    const mv = smoothstep(0.06, 1.3, v); // stride amplitude fades in from a standstill
    const dn = Math.hypot(vf, vs);
    const dz = dn > 0.05 ? vf / dn : 1; // travel direction in the body frame (+z forward, +x = left)
    const dx = dn > 0.05 ? vs / dn : 0;
    const fwd = clamp01(dz);
    const runW = smoothstep(T.WALK_RUN_LO, T.WALK_RUN_HI, v) * (o.shuffle ? 0.3 : 1);
    const walkW = 1 - runW;
    const sw = this._sprintW * runW;
    // sprint mechanics (see ANIM_TUNING): drive phase while accelerating hard, the high cycle at top speed
    const dr = o === GAIT_RUN ? this._driveW * runW * fwd : 0;
    const top = o === GAIT_RUN ? sw * (1 - dr) * fwd : 0;

    // cadence, duty factor, contact length (= ground speed x contact time, capped by what the legs reach)
    // running a curve (_turnK): quicker, shorter steps on lower hips, the boots kept near the turf
    const tk = o === GAIT_RUN ? this._turnK : 0;
    const tka = Math.abs(tk);
    const f = Math.min(T.CAD_MAX, T.CAD_BASE + T.CAD_PER_SPEED * v) * (o.cadence || 1) * sty.cad * (1 + T.DRIVE_CADENCE * dr) * (1 + T.TURN_CADENCE * tka);
    const duty = o.shuffle ? 0.62 : T.DUTY_WALK + (T.DUTY_RUN + (T.DUTY_SPRINT - T.DUTY_RUN) * sw - T.DUTY_WALK) * runW;
    this.stridePhase += step * f * Math.PI * 2;
    if (this.stridePhase > 2e4) this.stridePhase -= Math.PI * 2 * 3000;
    const ph = this.stridePhase / (Math.PI * 2);
    const C = (o.inPlace ? 0.06 : Math.min((v * duty) / f, T.STRIDE_MAX * (o.shuffle ? 0.55 : 1))) * (1 - T.DRIVE_STRIDE * dr);
    const front = C * (dz < 0 ? 0.5 : T.STRIDE_FRONT - 0.14 * dr);
    const back = C - front;
    const vg = (C * f) / duty; // speed of the planted boot relative to the hips
    const Tsw = (1 - duty) / f;

    // hips: lower when running, bob twice per cycle (running: lowest at mid-stance; walking: highest)
    const sig = ph * 2 - Math.floor(ph * 2);
    const bobPh = Math.cos(Math.PI * 2 * (sig - duty));
    const H =
      RIG.HIP_Y -
      (0.006 + T.HIP_DROP_RUN * runW + T.HIP_DROP_SPRINT * sw) * mv -
      (o.crouch || 0) -
      T.TURN_CROUCH * tka * mv -
      (T.BOB_RUN * runW - T.BOB_WALK * walkW) * mv * bobPh * sty.bob;
    // whole-body lean about the feet (backpedalling: a little back)
    const tired = this._tired || 0;
    const pitch =
      (T.RUN_LEAN * runW + (T.SPRINT_LEAN - T.RUN_LEAN) * sw + sty.lean * runW + 0.05 * tired * runW) * mv * (dz >= 0 ? dz : 0.6 * dz) +
      T.DRIVE_PITCH * dr * mv +
      (o.pitch || 0);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    // boot pitch at the touchdown (heel walking, flat jogging, forefoot sprinting) and the push-off
    const land = ((runW * (0.05 + 0.24 * sw) - walkW * 0.16) * fwd + 0.12 * (1 - fwd)) * mv;
    const toeOff = (T.TOE_OFF * (0.45 + 0.55 * runW) * fwd + 0.15 * (1 - fwd)) * mv;
    const peel = toeOff + (0.12 + 0.38 * runW) * mv * fwd; // the trailing toe keeps peeling after it leaves
    const hs = (T.SWING_H_WALK * walkW + (T.SWING_H_RUN + (T.SWING_H_SPRINT - T.SWING_H_RUN) * sw) * runW) * mv * (o.swingK ?? 1) * (1 - 0.4 * dr) * (1 - T.TURN_SWING * tka);
    const wide = o.wide || 0;
    const narrow = 0.035 * runW * fwd; // running boots land close to the line under the body
    let inAir = 2;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 'L' : 'R';
      const side = i === 0 ? 1 : -1;
      let phi = ph + i * 0.5;
      phi -= Math.floor(phi);
      let zg;
      let psi;
      let ay;
      let rollZ;
      let cap = 0; // swing: share of the ankle-under-the-hip cap (see below)
      if (phi < duty) {
        inAir--;
        // a running boot lands: the rain splash under it (world.js footSplash)
        if (!this._legDown[i] && runW > 0.3 && mv > 0.6) this.footfall = { side, k: clamp01(v / 9) };
        this._legDown[i] = true;
        const u = phi / duty;
        zg = front - C * u;
        psi = u < 0.3 ? land * (1 - smoothstep(0, 0.3, u)) : u > 0.45 ? toeOff * smoothstep(0.45, 1, u) : 0;
        ankleOverGround(psi, zg, _ank);
        ay = _ank.y;
        rollZ = _ank.z - zg;
      } else {
        this._legDown[i] = false;
        const sN = (phi - duty) / (1 - duty);
        const s2 = sN * sN;
        const s3 = s2 * sN;
        const m0 = -vg * Tsw * 0.5; // keep moving back off the push-off...
        const m1 = -vg * Tsw * 0.18; // ...and sweep back into the touchdown
        zg = (2 * s3 - 3 * s2 + 1) * -back + (s3 - 2 * s2 + sN) * m0 + (-2 * s3 + 3 * s2) * front + (s3 - s2) * m1;
        psi = sN < 0.3 ? toeOff + (peel - toeOff) * smoothstep(0, 0.3, sN) : peel + (land - peel) * smoothstep(0.3, 0.92, sN);
        const e = smoothstep(0, 1, sN);
        ankleOverGround(toeOff, 0, _ank);
        ankleOverGround(land, 0, _ank2);
        const bump = Math.pow(Math.sin(Math.PI * Math.pow(sN, 0.8)), 1.3);
        ay = _ank.y + (_ank2.y - _ank.y) * e + hs * bump;
        rollZ = _ank.z + (_ank2.z - _ank.z) * e;
        cap = smoothstep(0, 0.22, sN);
        if (top > 0.01) {
          // top speed: heel up under the backside early in the swing, then the knee drives up in front (toe
          // pulled up) and the boot reaches out before it claws back into the touchdown
          const heel = Math.pow(Math.sin(Math.PI * clamp01((sN - 0.04) / 0.5)), 1.5);
          const knee = Math.pow(Math.sin(Math.PI * clamp01((sN - 0.42) / 0.5)), 1.5);
          ay += top * mv * (T.SPRINT_HEEL * heel + T.SPRINT_KNEE * knee);
          zg += top * mv * T.SPRINT_REACH * knee;
          psi -= 0.32 * top * mv * knee;
        }
      }
      // ankle relative to the hip pin: world-aligned axes, then into the pitched body frame
      let ax = dx * zg + side * (wide - narrow) + T.TURN_STEP_IN * tk;
      ax = side > 0 ? Math.max(ax, 0.07 - RIG.HIP_X) : Math.min(ax, RIG.HIP_X - 0.07); // never cross the midline
      const az = dz * zg + rollZ + side * (o.stagger || 0);
      // swinging, the ankle never rises to the hip: the long boot pitched at the toe-off plus a sprint's swing
      // height would put it there, and the 2-bone IK would flip the thigh over the top in one frame (eased in
      // off the push-off, so the boot still on the turf is never pulled into it)
      let yy = ay - H;
      if (cap > 0 && yy > -T.ANKLE_BELOW_HIP) yy += (-T.ANKLE_BELOW_HIP - yy) * cap;
      legIK(G, s, ax, yy * cp + az * sp, -yy * sp + az * cp);
      const kf = G['leg' + s] + G['knee' + s];
      G['foot' + s] = THREE.MathUtils.clamp(psi - kf - pitch, -0.5, 0.85);
    }

    // arms: opposite to the legs, forward swing longer than the back swing, elbows bent at a run
    const peak = duty + 0.06;
    const cL = Math.cos(Math.PI * 2 * (ph - peak));
    const cR = -cL;
    const boost = (1 + (T.SPRINT_ARM_BOOST - 1) * sw) * (1 + 0.22 * dr); // drive phase: pistons
    const armTired = 1 - 0.32 * tired; // heavy arms
    const af = (0.2 * walkW + T.ARM_FWD * runW) * boost * mv * (o.armK ?? 1) * sty.arm * armTired;
    const ab = (0.2 * walkW + T.ARM_BACK * runW) * boost * mv * (o.armK ?? 1) * sty.arm * armTired;
    const armBase = -0.06 * runW - 0.08 * sw;
    G.armL = armBase - (cL > 0 ? af : ab) * cL;
    G.armR = armBase - (cR > 0 ? af : ab) * cR;
    const eb = 0.12 + (T.ELBOW_WALK - 0.12) * walkW * mv + (T.ELBOW_RUN + (T.ELBOW_SPRINT - T.ELBOW_RUN) * sw + sty.elb - 0.12) * runW;
    // (sprinting: the elbow closes on the forward drive, hand up by the chin, and opens past the hip)
    G.elbL = eb + (0.24 + 0.22 * sw) * cL * runW;
    G.elbR = eb + (0.24 + 0.22 * sw) * cR * runW;
    const spr = 0.09 + 0.05 * runW + 0.05 * sw;
    // out a little on the back swing, in toward the chest on the forward swing
    G.sprL = spr + (0.04 * Math.max(0, -cL) - T.ARM_ACROSS * Math.max(0, cL)) * runW * mv;
    G.sprR = -(spr + (0.04 * Math.max(0, -cR) - T.ARM_ACROSS * Math.max(0, cR)) * runW * mv);
    // shoulders and pelvis counter-rotate with the stride (+1 = left arm / right leg forward)
    const ct = cL;
    G.twist = -(0.05 * walkW + T.TWIST_RUN * runW * (1 + 0.25 * sw)) * mv * ct * fwd * sty.twist;
    G.hipYaw = (0.05 * walkW + T.HIP_YAW_RUN * runW) * mv * ct * fwd;
    G.pitch = pitch;
    G.lean = ((T.TORSO_LEAN_RUN * runW + (T.TORSO_LEAN_SPRINT - T.TORSO_LEAN_RUN) * sw) * fwd + 0.025 * runW * bobPh + 0.06 * dr) * mv + (o.lean || 0);
    G.nod = -(pitch + G.lean) * 0.55 + 0.12 * tired * mv; // eyes stay on the play (tired: the head drops)
    // a tired sprint: the head goes back and the arms lose their line
    G.nod -= 0.2 * tired * sw * mv;
    G.sprL += 0.08 * tired * sw * mv;
    G.sprR -= 0.08 * tired * sw * mv;
    // weight shift over the stance boot; side-steps lean into the step
    G.roll = -(0.022 * walkW + 0.014 * runW) * mv * Math.sin(Math.PI * 2 * ph) - THREE.MathUtils.clamp(vs * (o.shuffle ? 0.03 : 0.012), -0.14, 0.14);
    if (tka > 0.01) {
      // a curve: the shoulders turn into it ahead of the hips, the outside arm goes out (and straighter) for
      // balance while the inside one tucks in; with the ball at his feet the arms already do it (below)
      const armK = (state?.hasBall ? 0.45 : 1) * (o.armK ?? 1);
      G.twist += T.TURN_TWIST * tk;
      G.hipYaw += T.TURN_HIP_YAW * tk;
      const left = Math.max(0, tk); // turning left: the right arm is the outside one
      const right = Math.max(0, -tk);
      G.sprL += (T.TURN_ARM_OUT * right - 0.04 * left) * armK;
      G.sprR -= (T.TURN_ARM_OUT * left - 0.04 * right) * armK;
      G.elbL += (T.TURN_ARM_IN * left - T.TURN_ARM_ELBOW * right) * armK;
      G.elbR += (T.TURN_ARM_IN * right - T.TURN_ARM_ELBOW * left) * armK;
      G.armL -= 0.1 * right * armK; // the outside hand a little forward of the body
      G.armR -= 0.1 * left * armK;
    }
    G.bend = 0.035 * runW * mv * Math.sin(Math.PI * 2 * ph);
    G.head = 0;
    G.spin = 0;
    G.lock = 1;
    G.lift = 0;

    // Dribbling: the strong boot nudges the ball as it swings through, eyes down on it
    if (state?.hasBall && !this.isGK && v > 1.5) {
      const s = this.leftFooted ? 'L' : 'R';
      let phi = ph + (this.leftFooted ? 0 : 0.5);
      phi -= Math.floor(phi);
      // the drawn ball follows the touch (ballContact.js): phase since the boot met it (pulse peak, sN ~0.85)
      const touchPh = phi - (duty + 0.85 * (1 - duty));
      this.dribbleTouchU = touchPh - Math.floor(touchPh);
      // no poke while shielding it or in the middle of a first touch
      const poke = this._ft ? 0 : 1 - this._contact.shield;
      this.dribbleTouchK = poke;
      const real = this._ballNow && this._ballNow.touchSeq != null ? touchPulse(this._ballNow, state) : null;
      if (real != null) {
        // PIŁKA ODKLEJONA (game/dribbleTouch.js): the ball really rolls; the boot goes out when it is there to be
        // kicked, the one that is swinging through at that moment
        if (real <= 0.001) this._touchLeg = null;
        else {
          if (!this._touchLeg) {
            let l = ph + 0.06 * f;
            l -= Math.floor(l);
            const away = Math.abs(l - (duty + 0.8 * (1 - duty))); // the left boot's phase from its swing-through
            this._touchLeg = Math.min(away, 1 - away) < 0.25 ? 'L' : 'R';
          }
          const w = real * smoothstep(1.5, 4, v) * poke;
          const q = this._touchLeg;
          G['leg' + q] -= T.DRIBBLE_TOUCH_REAL * w;
          G['knee' + q] *= 1 - 0.6 * w;
          G['foot' + q] += 0.16 * w;
        }
      } else if (phi > duty) {
        const sN = (phi - duty) / (1 - duty);
        const pulse = smoothstep(0.55, 0.82, sN) * (1 - smoothstep(0.88, 1, sN)) * smoothstep(1.5, 5, v) * poke;
        G['leg' + s] -= T.DRIBBLE_TOUCH * pulse;
        G['knee' + s] *= 1 - 0.55 * pulse;
        G['foot' + s] += 0.12 * pulse;
      }
      G.nod += 0.16;
      G.sprL += 0.05;
      G.sprR -= 0.05;
      // Low-slung nimble dribble posture & counterweight arm flair on tight directional turns
      const turnRate = this._turnRate || 0;
      const turnMag = clamp01(Math.abs(turnRate) / 5.2) * smoothstep(2.0, 5.5, v);
      if (turnMag > 0.02) {
        const drop = 0.18 * turnMag;
        G.legL -= 0.45 * drop;
        G.kneeL += drop;
        G.footL -= 0.45 * drop;
        G.legR -= 0.45 * drop;
        G.kneeR += drop;
        G.footR -= 0.45 * drop;
        G.hipYaw += THREE.MathUtils.clamp(turnRate * 0.042, -0.18, 0.18) * turnMag;
        G.sprL += 0.26 * clamp01(-turnRate / 4.2) * turnMag;
        G.sprR -= 0.26 * clamp01(turnRate / 4.2) * turnMag;
      }
    }

    // flight: both boots off the turf by design -> lift the body to the designed hip height
    if (inAir === 2) G.lift = Math.max(0, H - RIG.HIP_Y * cp - groundLift(G));

    for (let i = 0; i < POSE_KEYS.length; i++) {
      const k = POSE_KEYS[i];
      P[k] = G[k];
      this._anim.cw[k] = 1;
    }
  }

  /** Feet planted under the hips with the knees bent by `crouch` (flat boots), written into o. */
  _stance(o, crouch, wide, stagger, pitch) {
    const H = RIG.HIP_Y - crouch;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 'L' : 'R';
      const side = i === 0 ? 1 : -1;
      const yy = RIG.ANKLE_Y - H;
      const az = side * stagger;
      legIK(o, s, side * wide, yy * cp + az * sp, -yy * sp + az * cp);
      o['foot' + s] = THREE.MathUtils.clamp(-(o['leg' + s] + o['knee' + s]) - pitch, -0.5, 0.85);
    }
    return o;
  }

  /** Contain / jockey: low, side-on shuffle (no crossing), arms out, eyes on the carrier. */
  _jockeyPose(P, speed, vf, vs, step, state) {
    this._sprintW *= Math.exp(-5 * step);
    this._gait(P, speed, vf, vs, step, state, GAIT_JOCKEY);
    const mv = clamp01(speed / 4);
    this._mixCh(P, 'armL', -0.5, 1);
    this._mixCh(P, 'armR', -0.5, 1);
    this._mixCh(P, 'sprL', 0.62, 1);
    this._mixCh(P, 'sprR', -0.62, 1);
    this._mixCh(P, 'elbL', 0.55, 1);
    this._mixCh(P, 'elbR', 0.55, 1);
    P.lift += (1 - mv) * 0.015 * Math.abs(Math.sin(this._clock * 7)); // on the toes
  }

  /** Keeper stance footwork wanted at this speed? (hysteresis: no stance / jog flicker around the threshold) */
  _gkShuffleOn(speed) {
    const T = ANIM_TUNING;
    if (this._gkShuffling) {
      if (speed > T.GK_SHUFFLE_OFF) this._gkShuffling = false;
    } else if (speed < T.GK_SHUFFLE_ON) this._gkShuffling = true;
    return this._gkShuffling;
  }

  /**
   * Keeper set / block / ready / spread: crouched stance, side-steps along the line (lead boot out, trail boot in).
   * Block (a shot straight at him) takes the ball's height (engine gkSaveY): down behind a low one (gloves low,
   * knees bent), a basket of the arms at the chest, or both hands up for a high one. Spread (1v1, the attacker
   * on him): low and wide, gloves out by his knees — making himself big.
   */
  _gkSetPose(P, gkPose, speed, vf, vs, step, state) {
    const block = gkPose === 'block';
    const ready = gkPose === 'ready';
    const spread = gkPose === 'spread';
    this._sprintW *= Math.exp(-5 * step);
    this._gait(P, speed, vf, vs, step, state, block || spread ? GAIT_GK_BLOCK : ready ? GAIT_GK_READY : GAIT_GK_SET);
    if (block) {
      const y = Number.isFinite(state.gkSaveY) ? state.gkSaveY : 1;
      if (y < 0.6) {
        this._mixCh(P, 'armL', -0.5, 1);
        this._mixCh(P, 'armR', -0.5, 1);
        this._mixCh(P, 'sprL', 0.2, 1);
        this._mixCh(P, 'sprR', -0.2, 1);
        this._mixCh(P, 'elbL', 0.2, 1);
        this._mixCh(P, 'elbR', 0.2, 1);
        this._mixCh(P, 'kneeL', 1.0, 0.7);
        this._mixCh(P, 'kneeR', 1.0, 0.7);
        P.pitch += 0.28;
        P.nod += 0.3;
        P.lift -= 0.12;
        return;
      }
      if (y < 1.55) {
        this._mixCh(P, 'armL', -1.3, 1);
        this._mixCh(P, 'armR', -1.3, 1);
        this._mixCh(P, 'sprL', 0.12, 1);
        this._mixCh(P, 'sprR', -0.12, 1);
        this._mixCh(P, 'elbL', 1.0, 1);
        this._mixCh(P, 'elbR', 1.0, 1);
        P.pitch += 0.1;
        P.nod += 0.18;
        return;
      }
      this._mixCh(P, 'armL', -2.6, 1);
      this._mixCh(P, 'armR', -2.6, 1);
      this._mixCh(P, 'sprL', 0.28, 1);
      this._mixCh(P, 'sprR', -0.28, 1);
      this._mixCh(P, 'elbL', 0.3, 1);
      this._mixCh(P, 'elbR', 0.3, 1);
      P.nod -= 0.35;
      P.lift += 0.03;
      return;
    }
    if (spread) {
      this._mixCh(P, 'armL', -0.5, 1);
      this._mixCh(P, 'armR', -0.5, 1);
      this._mixCh(P, 'sprL', 1.15, 1);
      this._mixCh(P, 'sprR', -1.15, 1);
      this._mixCh(P, 'elbL', 0.3, 1);
      this._mixCh(P, 'elbR', 0.3, 1);
      P.pitch += 0.14;
      P.lift -= 0.04;
      P.nod += 0.1;
      return;
    }
    const arm = ready ? -0.6 : -0.72;
    const spr = ready ? 0.52 : 0.62;
    const elb = ready ? 0.5 : 0.55;
    // gloves up and out; a touch of rhythm in them while he side-steps
    const sway = ready ? Math.sin(this._clock * 3.9 + this._seed * 5) * 0.05 : 0;
    this._mixCh(P, 'armL', arm + sway, 1);
    this._mixCh(P, 'armR', arm - sway, 1);
    this._mixCh(P, 'sprL', spr, 1);
    this._mixCh(P, 'sprR', -spr, 1);
    this._mixCh(P, 'elbL', elb, 1);
    this._mixCh(P, 'elbR', elb, 1);
    // PROWOKACJA: dancing on his line before a penalty, waving at the taker (TAUNT_KEYS)
    const taunt = ready ? state.gkTaunt || 0 : 0;
    if (taunt > 0) {
      const tp = (this._tauntPose ||= {});
      sampleKeys(tp, TAUNT_KEYS, (taunt + this._seed * 0.8) % TAUNT_CYCLE);
      const w = smoothstep(0.15, 0.7, taunt);
      for (const k of TAUNT_CHANNELS) this._mixCh(P, k, tp[k], w);
    }
    if (speed <= 0.6) P.lift += (ready ? 0.03 * Math.abs(Math.sin(this._clock * 7.8)) : 0.012 * Math.sin(this._clock * 11)); // on the toes
    // set the feet before the shot: as he slows into his stance the weight drops a little lower
    const settle = clamp01(1 - speed / 2.5) * (block ? 0 : 1);
    P.pitch += 0.03 * settle;
    P.nod -= 0.06 * settle;
  }

  /**
   * Lifts the body pivot so the lowest point of the posed figure (its per-pivot part meshes: the source
   * of the skinned mesh, posed with the rig) stays on the turf. Diving keepers and outfield players
   * who end an aerial on the turf (posed = true): a couple of figures, a few dozen boxes.
   */
  _keepAboveTurf(posed = false) {
    if (!this._turfParts) {
      this._turfParts = [];
      this.modelAlign.traverse((o) => {
        if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && o.geometry) {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          this._turfParts.push(o);
        }
      });
    }
    if (!this._turfParts.length) return;
    this.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const m of this._turfParts) {
      // posed: the parts are hidden sources of the skinned meshes and skip their own world matrix
      // (klocuchFigure.js skipHiddenLeaf), so it is taken from the posed pivot they hang on
      _turfBox.copy(m.geometry.boundingBox).applyMatrix4(posed ? _turfMat.multiplyMatrices(m.parent.matrixWorld, m.matrix) : m.matrixWorld);
      if (_turfBox.min.y < minY) minY = _turfBox.min.y;
    }
    // the pitch surface is world y 0; a touch of clearance for the studs
    const under = 0.012 - minY;
    if (!(under > 0)) return;
    const sy = this.root.getWorldScale(_turfScale).y || 1;
    this.bodyPivot.position.y += Math.min(under, 1.5) / sy;
  }

  /**
   * Keeper's save on the move (engine gkSaves.js: snapshot gkSave = technique, gkDiveElapsed / gkDiveDuration
   * its clock, gkDiveTheta / gkDiveLift the stretch the engine aimed, gkSaveReach how far he had to go):
   *   side   the classic full-length dive: top glove leading, both hands to the ball, top knee tucked
   *   top    robinsonada: soaring, the back arched, chest open to the pitch, legs scissoring; at full stretch
   *          only the top glove goes (the other arm flung back for balance)
   *   low    collapse along the turf: the near knee folds, he goes down flat behind the bottom glove
   *   tip    up and back off one foot, the near knee driven up, one hand pushing it over the bar
   *   leg / star: on his feet (_legSavePose / _starSavePose)
   * Every dive: a power step (load + the near boot out), the engine's parabola (gkSaves diveArc, so the body is
   * where the engine's capsule is), the touch-down and the slide, then lying ('down') — curled round the ball
   * when he caught it. Returns true while he is in the air (the pose smoothing follows the push-off).
   */
  _divePose(P, state, diveDir, gkPose, step) {
    const G = GK_TUNING;
    const held = Boolean(state.hasBall);
    const elapsed = state.gkDiveElapsed || 0;
    if (gkPose === 'smother') {
      // Spread at the attacker's feet: explosive low forward launch, arms sweeping wide (ball under him once won)
      const smProg = clamp01(elapsed / 0.18);
      const smArc = Math.sin(clamp01(elapsed / 0.42) * Math.PI);
      P.lift = 0.08 + 0.16 * smArc;
      P.pitch = 1.36;
      if (held) {
        // won it: up on his knees over the ball, hugging it to his chest (physics.js holds it there, in
        // front of his knees). Lying flat on it, the ball (r 0.44) stuck out through his back.
        P.lift = 0.02;
        P.pitch = 0.85;
        P.armL = -1.35;
        P.armR = -1.35;
        P.sprL = -0.25;
        P.sprR = 0.25;
        P.elbL = 1.3;
        P.elbR = 1.3;
        P.legL = -0.6;
        P.legR = -0.6;
        P.kneeL = 1.57;
        P.kneeR = 1.57;
        P.nod = -0.1;
      } else {
        P.armL = -2.75;
        P.armR = -2.75;
        P.sprL = 0.62 * smProg;
        P.sprR = -0.62 * smProg;
        P.legL = 0.28;
        P.legR = -0.15;
        P.kneeL = 0.55;
      }
      P.lock = 0;
      return true;
    }
    const kind = state.gkSave || 'side';
    // this dive's look (animLooks.js SAVE_LOOKS), from the roll at the take-off
    const look = saveLook(kind, this._diveVar);
    this._saveLookNow = look;
    if (kind === 'leg') return this._legSavePose(P, state, diveDir, look);
    if (kind === 'star') return this._starSavePose(P, state, diveDir, look);

    const dir = Math.sign(diveDir || 1);
    // R: +1 = the dive goes to his right (positive roll tips the head toward world (-cos(rotY), sin(rotY)))
    const s = Math.sin(this.curYaw);
    const R = Math.abs(s) > 0.2 ? Math.sign(s * dir) : attackDir(this.team) > 0 ? dir : -dir;
    const top = R > 0 ? 'L' : 'R'; // the arm / leg on top while he flies
    const bot = R > 0 ? 'R' : 'L';
    const outT = top === 'L' ? 1 : -1; // spr / legZ sign that takes a limb away from the body
    const outB = -outT;
    const lying = gkPose === 'down';
    const dur = Math.max(0.35, state.gkDiveDuration || G.DIVE_DURATION);
    const arc = lying ? 0 : diveArc(elapsed, dur, kind);
    const airEnd = diveAirEnd(dur, kind);
    // touched down and sliding (still in the dive) -> blends into the lying pose
    const td = lying ? 1 : smoothstep(airEnd - 0.04, airEnd + 0.1, elapsed);
    const stretch = EASE.out(clamp01((elapsed - 0.02) / (kind === 'low' ? 0.15 : kind === 'tip' ? 0.17 : 0.2)));
    const oneHand = (state.gkSaveReach || 0) > G.FULL_STRETCH && kind !== 'tip' && !held;
    const theta = Math.max(kind === 'tip' ? 0.45 : kind === 'low' ? 1.32 : 0.82, state.gkDiveTheta || 1.32);
    const hip = (0.28 + (state.gkDiveLift || 0) * 0.88) * arc;

    // ---- In the air
    P.lift = 0.09 + (kind === 'low' ? Math.min(hip, G.LOW_LIFT_MAX) : hip);
    P.lock = 0;
    if (kind === 'top') {
      // robinsonada: soaring, arched, chest open, legs scissoring behind
      P.roll = R * theta * (0.14 + 0.86 * stretch);
      P.lift += 0.08 * arc;
      P.pitch = 0.04;
      P.lean = -0.06 - 0.4 * arc;
      P.twist = -R * 0.42 * stretch;
      P.nod = -0.45 * stretch;
      P['arm' + top] = -3.14;
      P['spr' + top] = outT * 0.1;
      P['elb' + top] = 0;
      if (oneHand) {
        P['arm' + bot] = -0.95;
        P['spr' + bot] = outB * 0.95;
        P['elb' + bot] = 0.5;
      } else {
        P['arm' + bot] = -2.95;
        P['spr' + bot] = outB * 0.06;
        P['elb' + bot] = 0.1;
      }
      P['leg' + top] = -0.55 * stretch;
      P['knee' + top] = 1.1 * stretch;
      P['leg' + bot] = 0.38 * stretch;
      P['knee' + bot] = 0.06;
      P['foot' + top] = 0.45 * stretch;
      P['foot' + bot] = 0.55 * stretch;
    } else if (kind === 'low') {
      // down along the turf behind the bottom glove, chest toward the ball
      P.roll = R * theta * (0.25 + 0.75 * stretch);
      P.pitch = 0.3 * stretch;
      P.lean = 0.06;
      P.twist = -R * 0.1 * stretch;
      P.nod = 0.18 * stretch;
      P['arm' + bot] = -3.05;
      P['spr' + bot] = outB * 0.05;
      P['arm' + top] = -2.8;
      P['spr' + top] = -outT * 0.18; // reaching over toward the bottom glove
      P['elb' + top] = 0.2;
      P['leg' + bot] = -0.35 * stretch;
      P['knee' + bot] = 0.3 + 0.8 * (1 - stretch); // the near knee folds first, then the leg goes long
      P['leg' + top] = 0.25 * stretch;
      P['knee' + top] = 0.12;
      P['foot' + top] = 0.4 * stretch;
      P['foot' + bot] = 0.3 * stretch;
    } else if (kind === 'tip') {
      // up and back: leaning away, eyes up, the near hand reaching up and over, the near knee driven up
      P.roll = R * Math.min(theta, 0.78) * (0.2 + 0.8 * stretch);
      P.lift += 0.1 * arc;
      P.pitch = -0.38 * stretch;
      P.lean = -0.22 * arc;
      P.twist = -R * 0.2 * stretch;
      P.nod = -0.55 * stretch;
      P['arm' + bot] = -3.12;
      P['spr' + bot] = outB * 0.18;
      P['elb' + bot] = 0.05;
      P['arm' + top] = -0.85;
      P['spr' + top] = outT * 0.7;
      P['elb' + top] = 0.6;
      P['leg' + bot] = -1.0 * stretch;
      P['knee' + bot] = 1.45 * stretch;
      P['leg' + top] = 0.15 * stretch;
      P['knee' + top] = 0.1;
      P['foot' + top] = 0.45 * stretch;
    } else {
      // the classic: top glove leading, both hands to the ball, top knee tucked, a little arch
      P.roll = R * theta * (0.14 + 0.86 * stretch);
      P.pitch = 0.12 * stretch;
      P.lean = -0.16 * arc;
      P.twist = -R * 0.26 * stretch;
      P.nod = -0.2 * stretch;
      P['arm' + top] = -3.08;
      P['spr' + top] = outT * 0.06;
      if (oneHand) {
        P['arm' + bot] = -1.5;
        P['spr' + bot] = outB * 0.65;
        P['elb' + bot] = 0.55;
      } else {
        P['arm' + bot] = -2.7;
        P['spr' + bot] = outB * 0.22;
      }
      P['leg' + top] = -0.2 * stretch;
      P['knee' + top] = 0.75 * stretch;
      P['leg' + bot] = 0.3 * stretch;
      P['knee' + bot] = 0.15 * stretch;
      P.footL = 0.42 * stretch;
      P.footR = 0.42 * stretch;
      if (look === 'plank') {
        // ...or flat out like a plank: legs together and long, the head between the arms, both gloves together
        P.lean = -0.06 * arc;
        P.nod = -0.08 * stretch;
        P['leg' + top] = 0.08 * stretch;
        P['knee' + top] = 0.06;
        P['leg' + bot] = 0.12 * stretch;
        P['knee' + bot] = 0.06;
        P.footL = 0.55 * stretch;
        P.footR = 0.55 * stretch;
        if (!oneHand) {
          P['arm' + bot] = -2.95;
          P['spr' + bot] = outB * 0.04;
        }
      } else if (look === 'highLeg') {
        // ...or the top leg kicked high for the extra yard, the bottom one trailing straight
        P.lean = -0.24 * arc;
        P.twist = -R * 0.34 * stretch;
        P['leg' + top] = -0.95 * stretch;
        P['knee' + top] = 0.35 * stretch;
        P['legZ' + top] = outT * 0.25 * stretch;
        P['leg' + bot] = 0.45 * stretch;
        P['knee' + bot] = 0.1;
      } else if (look === 'bicycle') {
        // ...or rowerek: the legs pedal through the flight as if he could run on the air to the corner
        const ped = (state.gkDiveElapsed || 0) * 21;
        const air = arc > 0 ? 1 : 0;
        P.lean = -0.2 * arc;
        P['leg' + top] = (-0.55 + Math.sin(ped) * 0.55 * air) * stretch;
        P['knee' + top] = (0.85 + Math.cos(ped) * 0.6 * air) * stretch;
        P['leg' + bot] = (-0.1 - Math.sin(ped) * 0.55 * air) * stretch;
        P['knee' + bot] = (0.85 - Math.cos(ped) * 0.6 * air) * stretch;
        P.footL = 0.3 * stretch;
        P.footR = 0.3 * stretch;
      }
    }
    if (kind === 'top' && look === 'twist') {
      // robinsonada, the other look: twisting toward the pitch, the top leg flung up for the height
      P.twist = -R * 0.6 * stretch;
      P['leg' + top] = -1.05 * stretch;
      P['knee' + top] = 0.4 * stretch;
      P['leg' + bot] = 0.2 * stretch;
      P['knee' + bot] = 0.5 * stretch;
    } else if (kind === 'top' && look === 'scorpion') {
      // skorpion: the back arched hard, both heels flicked up behind toward the head, the gloves at full length
      P.lean = -0.3 - 0.45 * arc;
      P.nod = -0.6 * stretch;
      P['leg' + top] = 0.55 * stretch;
      P['knee' + top] = 1.75 * stretch;
      P['leg' + bot] = 0.45 * stretch;
      P['knee' + bot] = 1.6 * stretch;
      P.footL = -0.35 * stretch;
      P.footR = -0.35 * stretch;
    } else if (kind === 'low' && look === 'split') {
      // down low with the hands stacked one over the other at the ball, the top leg kicked out wide for
      // the extra cover, the head tucked in behind the gloves
      P['arm' + top] = -3.08;
      P['spr' + top] = -outT * 0.04;
      P['elb' + top] = 0;
      P['leg' + top] = -0.75 * stretch;
      P['legZ' + top] = outT * 0.55 * stretch;
      P['knee' + top] = 0.08;
      P['leg' + bot] = 0.3 * stretch;
      P['knee' + bot] = 0.2;
      P.nod = 0.3 * stretch;
    }
    if (this._gkSlapT >= 0 && !held) {
      // a parry / tip: the glove (both, on a two-handed one) snaps out through the ball and back
      this._gkSlapT += step;
      const u = this._gkSlapT / 0.2;
      if (u >= 1) this._gkSlapT = -1;
      else {
        const env = Math.sin(Math.PI * Math.pow(u, 0.6));
        P['spr' + top] += outT * 0.38 * env;
        P['elb' + top] = (P['elb' + top] || 0) * (1 - env);
        P['arm' + top] += 0.12 * env;
        if (!oneHand) P['spr' + bot] += outB * 0.22 * env;
        P.nod -= 0.12 * env;
      }
    }
    if (held && !lying) {
      // caught in flight: the ball is pulled into the chest, the arms wrap it (the dive smoothing eases it in)
      const g = 1;
      this._mixCh(P, 'arm' + top, -1.25, g);
      this._mixCh(P, 'arm' + bot, -1.15, g);
      this._mixCh(P, 'spr' + top, -outT * 0.15, g);
      this._mixCh(P, 'spr' + bot, -outB * 0.15, g);
      this._mixCh(P, 'elbL', 1.5, g);
      this._mixCh(P, 'elbR', 1.5, g);
      this._mixCh(P, 'nod', 0.3, g);
    }

    // ---- Power step out of the stance: knees loaded, the near boot steps out, gloves cocked low
    if (!lying) {
      const load = 1 - smoothstep(0.02, kind === 'low' ? 0.1 : 0.14, elapsed);
      if (load > 0) {
        P.kneeL += 0.55 * load;
        P.kneeR += 0.55 * load;
        P.legL -= 0.25 * load;
        P.legR -= 0.25 * load;
        P['legZ' + bot] += outB * 0.32 * load;
        P.lift -= (kind === 'low' ? 0.12 : 0.07) * load;
        P.roll *= 1 - 0.6 * load;
        P.pitch += 0.15 * load;
        this._mixCh(P, 'armL', -1.0, load * 0.6);
        this._mixCh(P, 'armR', -1.0, load * 0.6);
        this._mixCh(P, 'sprL', 0.55, load * 0.6);
        this._mixCh(P, 'sprR', -0.55, load * 0.6);
      }
    }

    // ---- Touch-down, slide, lying on the grass
    if (td > 0) {
      const L = this._anim.act;
      setPose(L, A_ZERO);
      L.lock = 0;
      L.lift = 0.06;
      L.roll = R * (kind === 'tip' ? 1.3 : 1.52);
      L.pitch = 0.06;
      L.lean = 0.04;
      L.twist = -R * 0.14;
      L.nod = 0.1;
      L['arm' + top] = -2.5;
      L['spr' + top] = outT * 0.1;
      L['arm' + bot] = -2.45;
      L['spr' + bot] = outB * 0.35;
      L['leg' + top] = 0.14;
      L['knee' + top] = 0.28;
      L['leg' + bot] = -0.12;
      L['knee' + bot] = 0.18;
      L.footL = 0.15;
      L.footR = 0.15;
      if (held) {
        // curled round the ball, chin on it
        L.roll = R * 1.42;
        L.pitch = 0.18;
        L.armL = L.armR = -1.15;
        L.elbL = L.elbR = 1.55;
        L['spr' + top] = -outT * 0.15;
        L['spr' + bot] = -outB * 0.15;
        L.legL = L.legR = -0.55;
        L.kneeL = L.kneeR = 1.1;
        L.nod = 0.35;
      } else if (kind === 'top') {
        // crashed down off the flight: rolled onto the front a little, the top arm thrown forward
        L.roll = R * 1.6;
        L.pitch = 0.32;
        L['arm' + top] = -2.75;
        L['spr' + top] = outT * 0.35;
        L.nod = 0.2;
      } else if (kind === 'tip' && look === 'back') {
        // pushed it over and went with it: onto his back, legs up, arms out on the grass, eyes on the bar
        L.roll = R * 0.22;
        L.pitch = -1.42;
        L.twist = 0;
        L.nod = -0.15;
        L.armL = -2.7;
        L.armR = -2.7;
        L.sprL = 1.0;
        L.sprR = -1.0;
        L.elbL = L.elbR = 0.2;
        L.legL = -1.2;
        L.legR = -1.05;
        L.kneeL = 0.6;
        L.kneeR = 0.4;
        L.footL = L.footR = 0.3;
      } else if (kind === 'low') {
        // flat along the turf, both gloves still out
        L['arm' + top] = -2.95;
        L['arm' + bot] = -3.0;
        L['spr' + bot] = outB * 0.1;
        L['knee' + bot] = 0.55;
      }
      this._mix(P, L, td);
    }

    if (lying && this._thudT >= 0) {
      // Landing thud: crisp turf impact bounce, gloves bracing & legs rebounding slightly
      this._thudT += step;
      const tt = this._thudT;
      if (tt < 0.32) {
        const b = Math.sin((tt / 0.32) * Math.PI) * Math.exp(-tt * 3.8);
        P.lift += 0.16 * b;
        P.armL += 0.5 * b;
        P.armR += 0.42 * b;
        P.legL -= 0.32 * b;
        P.legR += 0.28 * b;
        P.roll -= R * 0.08 * b;
      } else {
        this._thudT = -1;
      }
    }
    return !lying && td < 0.5;
  }

  /**
   * Krokodyl za murem (engine setPieces.js: snapshot croc = { u: 0 standing .. 1 down, s: the side his head
   * lies to }). The engine pins him just behind the wall facing his own goal, so the roll lays him along the
   * wall line with his back to the ball: a rigid, readable Klocuch on his side, the bottom elbow on the grass
   * and the head propped on that hand, the top arm along the hip, the legs long and together (the top knee a
   * touch forward). u eases him down from his stance and back up when the engine lets him go.
   */
  _crocPose(P, croc, step) {
    const u = clamp01(croc.u);
    const e = u * u * (3 - 2 * u);
    const R = croc.s < 0 ? -1 : 1;
    const top = R > 0 ? 'L' : 'R';
    const bot = R > 0 ? 'R' : 'L';
    const outT = top === 'L' ? 1 : -1;
    const outB = -outT;
    this._idlePose(P, step, Infinity, null);
    const L = this._crocL || (this._crocL = newPose());
    setPose(L, A_ZERO);
    L.lock = 0;
    L.lift = 0;
    L.roll = R * CROC_POSE.ROLL;
    // the roll turns about his boots: slide the body back over the spot the engine pinned
    L.sway = CROC_POSE.SWAY * Math.sin(L.roll);
    L.pitch = CROC_POSE.PITCH;
    L.nod = CROC_POSE.NOD;
    L.tilt = R * CROC_POSE.TILT;
    L.head = R * CROC_POSE.HEAD;
    L['arm' + bot] = CROC_POSE.PROP_ARM;
    L['spr' + bot] = outB * CROC_POSE.PROP_SPR;
    L['elb' + bot] = CROC_POSE.PROP_ELB;
    L['arm' + top] = CROC_POSE.TOP_ARM;
    L['spr' + top] = outT * CROC_POSE.TOP_SPR;
    L['elb' + top] = CROC_POSE.TOP_ELB;
    L['leg' + top] = CROC_POSE.TOP_LEG;
    L['knee' + top] = CROC_POSE.TOP_KNEE;
    L['leg' + bot] = CROC_POSE.BOT_LEG;
    L['knee' + bot] = CROC_POSE.BOT_KNEE;
    // the torso is up on the elbow: the legs come down onto the grass
    L.legZL = outB * CROC_POSE.LEG_Z;
    L.legZR = outB * CROC_POSE.LEG_Z;
    L.footL = CROC_POSE.FOOT;
    L.footR = CROC_POSE.FOOT;
    this._mix(P, L, e);
    this._crocUp = e;
  }

  /** Which body side a save goes to: +1 = his right (see _divePose). */
  _saveSide(diveDir) {
    const dir = Math.sign(diveDir || 1);
    const s = Math.sin(this.curYaw);
    return Math.abs(s) > 0.2 ? Math.sign(s * dir) : attackDir(this.team) > 0 ? dir : -dir;
  }

  /**
   * Parada nogą (gkSave 'leg'): down on the standing knee, the near boot shoots out along the turf (the splits),
   * the body over it, the near glove down the leg, the other arm up and out for balance; back into his stance.
   */
  _legSavePose(P, state, diveDir, look = 'splits') {
    const G = GK_TUNING;
    const e = state.gkDiveElapsed || 0;
    const dur = state.gkDiveDuration || G.LEG_SAVE_SEC;
    const R = this._saveSide(diveDir);
    const kick = R > 0 ? 'R' : 'L';
    const stand = R > 0 ? 'L' : 'R';
    const oK = kick === 'L' ? 1 : -1;
    const ext = smoothstep(0, G.LEG_OUT_SEC, e) * (1 - 0.85 * smoothstep(dur * 0.62, dur, e));
    P['legZ' + kick] = oK * 1.3 * ext;
    P['leg' + kick] = -0.28 * ext;
    P['knee' + kick] = 0.05;
    P['foot' + kick] = -0.2 * ext;
    P['leg' + stand] = -0.2 * ext;
    P['knee' + stand] = 1.1 * ext;
    P['legZ' + stand] = -oK * 0.12 * ext;
    P.roll = R * 0.32 * ext;
    P.lift = -0.22 * ext;
    P.pitch = 0.2 * ext;
    P.twist = -R * 0.15 * ext;
    P.nod = 0.32 * ext;
    P['arm' + kick] = -0.8 * ext;
    P['spr' + kick] = oK * 1.0 * ext;
    P['elb' + kick] = 0.2;
    P['arm' + stand] = -1.65 * ext;
    P['spr' + stand] = -oK * 1.15 * ext;
    P['elb' + stand] = 0.3;
    P.lock = 0.35;
    if (look === 'hipSlide') {
      // ...or down on the hip like a slide tackle: the boot out along the turf, the near hand on the grass
      // behind, the far arm up and over for the extra reach
      P.roll = R * 0.95 * ext;
      P.lift = -0.05 * ext;
      P.pitch = -0.25 * ext;
      P.lean = -0.1 * ext;
      P.nod = 0.25 * ext;
      P['legZ' + kick] = oK * 1.15 * ext;
      P['leg' + kick] = -0.4 * ext;
      P['knee' + kick] = 0.05;
      P['foot' + kick] = 0.3 * ext;
      P['leg' + stand] = -0.5 * ext;
      P['knee' + stand] = 1.35 * ext;
      P['legZ' + stand] = oK * 0.2 * ext;
      P['arm' + kick] = 0.3 * ext;
      P['spr' + kick] = oK * 0.9 * ext;
      P['elb' + kick] = 0.15;
      P['arm' + stand] = -2.6 * ext;
      P['spr' + stand] = oK * 0.5 * ext;
      P['elb' + stand] = 0.1;
      P.lock = 0;
    }
    return true;
  }

  /** Gwiazda (gkSave 'star'): a spring off the turf, arms and legs spread wide into a big X, leaning into it. */
  _starSavePose(P, state, diveDir, look = 'wide') {
    const G = GK_TUNING;
    const e = state.gkDiveElapsed || 0;
    const dur = state.gkDiveDuration || G.STAR_SAVE_SEC;
    const R = this._saveSide(diveDir);
    const ext = smoothstep(0, G.STAR_OUT_SEC, e) * (1 - 0.9 * smoothstep(dur * 0.7, dur, e));
    const j = Math.sin(Math.PI * clamp01(e / dur));
    P.lift = 0.24 * j - 0.04;
    P.armL = -0.7 - 1.55 * ext;
    P.armR = -0.7 - 1.55 * ext;
    P.sprL = 0.3 + 1.0 * ext;
    P.sprR = -0.3 - 1.0 * ext;
    P.elbL = 0.15;
    P.elbR = 0.15;
    P.legZL = 0.62 * ext;
    P.legZR = -0.62 * ext;
    P.kneeL = 0.14;
    P.kneeR = 0.14;
    P.footL = 0.25 * ext;
    P.footR = 0.25 * ext;
    P.roll = R * 0.12 * ext;
    P.pitch = 0.1;
    P.lean = 0.05;
    P.nod = 0.12;
    P.lock = 0.2;
    if (look === 'brave') {
      // odważny blok: the face turned away from the strike, eyes shut, one knee up to cover, arms still wide
      const knee = R > 0 ? 'L' : 'R';
      P.head = -R * 1.05 * ext;
      P.nod = 0.3 * ext;
      P.lean = 0.12 * ext;
      P['leg' + knee] = -1.0 * ext;
      P['knee' + knee] = 1.35 * ext;
      P['legZ' + knee] *= 0.3;
      P.lift = 0.3 * j - 0.02;
    }
    return true;
  }

  /** Up off the grass after a save: the way he went down decides how he gets up (and he keeps the ball). */
  _startGkUp(held) {
    const kind = this._lastSave || 'side';
    const r0 = this.curBodyRoll;
    const p0 = this.curBodyPitch;
    const arms = held ? { armL: -1.2, armR: -1.2, sprL: -0.14, sprR: 0.14, elbL: 1.3, elbR: 1.3 } : null;
    let keys;
    let dur = 0.44;
    if (kind === 'tip' && this._lastLook === 'back' && !held) {
      // kip-up off his back: knees to the chest, hands by the ears, rock back, then a kick and a spring
      // straight up onto his feet, landing in a crouch
      dur = 0.64;
      keys = [
        K(0, { roll: r0, pitch: p0, lift: 0.06, legL: -1.2, legR: -1.05, kneeL: 0.6, kneeR: 0.4, armL: -2.7, armR: -2.7, sprL: 1.0, sprR: -1.0, lock: 0 }),
        K(0.16, { roll: 0, pitch: -1.62, lift: 0.04, legL: -1.75, legR: -1.75, kneeL: 1.9, kneeR: 1.9, armL: -2.9, armR: -2.9, sprL: 0.35, sprR: -0.35, elbL: 1.7, elbR: 1.7, nod: 0.35, lock: 0 }, 'out'),
        K(0.3, { pitch: -0.8, lift: 0.5, legL: -1.2, legR: -1.2, kneeL: 0.1, kneeR: 0.1, footL: 0.4, footR: 0.4, armL: -2.6, armR: -2.6, sprL: 0.5, sprR: -0.5, elbL: 0.3, elbR: 0.3, nod: 0.1, lock: 0 }, 'out'),
        K(0.44, { pitch: 0.28, lift: 0.04, legL: -0.45, legR: -0.45, kneeL: 1.2, kneeR: 1.2, armL: -1.2, armR: -1.2, sprL: 0.9, sprR: -0.9, nod: 0.15, lock: 0.7 }, 'in'),
        K(0.64, { pitch: 0.12, armL: -0.45, sprL: 0.45, armR: -0.45, sprR: -0.45 }),
      ];
    } else if (kind === 'leg' || kind === 'star') {
      // back into the stance from the splits / the X
      dur = 0.32;
      keys = [
        K(0, { kneeL: 0.55, kneeR: 0.55, armL: -0.9, armR: -0.9, sprL: 0.6, sprR: -0.6, pitch: 0.2, lift: -0.06, lock: 0.6 }),
        K(0.2, { kneeL: 0.25, kneeR: 0.25, armL: -0.7, armR: -0.7, sprL: 0.6, sprR: -0.6, elbL: 0.5, elbR: 0.5, pitch: 0.14 }, 'out'),
        K(0.32, { armL: -0.5, armR: -0.5, sprL: 0.45, sprR: -0.45, pitch: 0.1 }),
      ];
    } else if (kind === 'low' && !held) {
      // a roll up off the turf: knees tucked under, a push off the glove, straight back into the stance
      keys = [
        K(0, { roll: r0, pitch: p0, lift: 0.05, legL: -0.8, legR: -0.8, kneeL: 1.3, kneeR: 1.3, armL: -1.6, armR: -1.6, sprL: 0.5, sprR: -0.5, lock: 0 }),
        K(0.14, { roll: r0 * 0.35, pitch: 0.45, lift: 0.0, legL: -0.7, legR: -0.4, kneeL: 1.2, kneeR: 1.0, armL: -0.4, armR: -0.4, sprL: 0.7, sprR: -0.7, lock: 0.3 }, 'out'),
        K(0.3, { pitch: 0.2, kneeL: 0.45, kneeR: 0.45, armL: -0.6, armR: -0.6, sprL: 0.55, sprR: -0.55 }),
        K(0.44, { pitch: 0.12, armL: -0.55, sprL: 0.5, armR: -0.55, sprR: -0.5 }),
      ];
    } else if (!held && (kind === 'side' || kind === 'top') && Math.random() < 0.5) {
      // over onto the front, palms under the shoulders, a push off the turf with one knee under him and he
      // springs back up into his stance
      dur = 0.56;
      keys = [
        K(0, { roll: r0, pitch: p0, lift: 0.06, armL: -2.6, armR: -2.6, sprL: 0.15, sprR: -0.15, legL: 0.2, legR: -0.2, lock: 0 }),
        K(0.15, { roll: r0 * 0.4, pitch: 0.95, lift: 0.04, armL: -0.9, armR: -0.9, sprL: 0.35, sprR: -0.35, elbL: 0.9, elbR: 0.9, legL: -0.2, legR: 0.1, kneeL: 0.8, kneeR: 0.4, lock: 0.2 }, 'out'),
        K(0.3, { pitch: 0.7, lift: 0.02, armL: 0.2, armR: 0.2, sprL: 0.3, sprR: -0.3, elbL: 0.1, elbR: 0.1, legL: -1.2, kneeL: 1.6, legR: 0.3, kneeR: 0.6, lock: 0.6 }),
        K(0.43, { pitch: 0.22, lift: 0.06, armL: -0.7, armR: -0.7, sprL: 0.55, sprR: -0.55, legL: -0.3, kneeL: 0.6, legR: 0.1, kneeR: 0.4 }, 'out'),
        K(0.56, { pitch: 0.12, armL: -0.45, sprL: 0.45, armR: -0.45, sprR: -0.45 }),
      ];
    } else {
      keys = [
        K(0, { roll: r0, pitch: p0, lift: 0.06, armL: -2.6, armR: -2.6, sprL: 0.15, sprR: -0.15, legL: 0.2, legR: -0.2, lock: 0 }),
        K(0.17, { roll: r0 * 0.2, pitch: 0.3, lift: 0.0, armL: -0.55, sprL: 0.75, armR: -0.55, sprR: -0.75, legL: -0.4, legR: 0.35 }, 'out'),
        K(0.44, { pitch: 0.12, armL: -0.4, sprL: 0.4, armR: -0.4, sprR: -0.4, legL: -0.15, legR: 0.15 }),
      ];
    }
    if (arms) keys = keys.map((k) => K(k.t, { ...k.p, ...arms, nod: 0.2 }, k.e));
    this._gkUp = { t: 0, dur, keys };
  }

  /** The keeper touched the ball (engine gkSaveSeq): the gather / claim / push on his feet, the cheer after. */
  _onKeeperTouch(state, diving) {
    const res = state.gkSaveRes || null;
    const y = Number.isFinite(state.gkSaveY) ? state.gkSaveY : 1;
    if (diving && ['parry', 'parry_wide', 'tip', 'spill'].includes(res)) this._gkSlapT = 0;
    if (!diving) {
      let kind = null;
      if (res === 'claim') kind = 'claim';
      else if (res === 'catch' || res === 'collect') kind = y < 0.55 ? 'scoop' : 'chest';
      else if (res === 'parry' || res === 'parry_wide' || res === 'spill' || res === 'tip') kind = 'push';
      this._gkTouch = kind ? { t: 0, kind, mirror: false } : null;
    }
    if (state.gkSaveSpec && ['catch', 'smother', 'tip', 'parry_wide', 'parry'].includes(res)) {
      const r = hashStr(`${this.id}:save${state.gkSaveSeq}`);
      this._gkCheer = { t: 0, kind: GK_REACTIONS[Math.floor(r * GK_REACTIONS.length) % GK_REACTIONS.length], side: r > 0.5 ? 1 : -1 };
    }
  }

  /**
   * Full-time joy (the winners, whistleWindDown.js): not a squad of identical pogo hops, each man has his
   * own seeded celebration and tempo, the energy is in the first beats and then settles:
   *   pump  three right-fist pumps over a knee dip, then both arms up
   *   vee   arms up wide straight away, a couple of bounces, swaying, head back
   *   yes   two "YES!" pulls (fists drawn down, crouch), then arms up
   *   leap  one big jump with the arms up, a soft landing, then claps over the head
   */
  _ftJoyPose(P, step) {
    if (!(this._clock - (this._ftJoyLast ?? -9) < step * 1.5 + 1e-4)) this._ftJoyT = 0; // a fresh celebration
    this._ftJoyLast = this._clock;
    const t = (this._ftJoyT = (this._ftJoyT || 0) + step);
    const sd = this._seed;
    const kind = ['pump', 'vee', 'yes', 'leap'][Math.floor(sd * 997) % 4];
    const u = t * (0.85 + ((sd * 7.7) % 1) * 0.3);
    const pulse = (x) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, x))), 2);
    // arms up wide, a slow sway: where every variant ends
    const vee = (o, from) => {
      const s = u - from;
      o.armL = -2.62 + Math.sin(s * 2.1 + sd * 5) * 0.08;
      o.armR = -2.62 - Math.sin(s * 2.1 + sd * 5) * 0.08;
      o.sprL = 0.5;
      o.sprR = -0.5;
      o.elbL = 0.2;
      o.elbR = 0.2;
      o.roll = Math.sin(s * 2.1 + sd * 5) * 0.05;
      o.pitch = -0.1;
      o.nod = -0.22;
      o.head = Math.sin(s * 0.9 + sd * 4) * 0.35;
      const b = Math.abs(Math.sin(s * 5.6)) * (0.3 + 0.7 * Math.exp(-s * 1.1)); // bounces that settle, never quite stop
      o.lift = 0.1 * b;
      o.kneeL = o.kneeR = 0.12 + 0.2 * (1 - b);
      o.legL = o.legR = -0.06;
    };
    if (kind === 'vee') {
      vee(P, 0);
    } else if (kind === 'pump') {
      if (u < 1.65) {
        const p = pulse((u % 0.55) / 0.55);
        P.armR = -1.65 - 1.15 * p;
        P.sprR = -0.22;
        P.elbR = 1.55 - 1.3 * p;
        P.armL = -0.35;
        P.sprL = 0.38;
        P.elbL = 0.7;
        P.kneeL = P.kneeR = 0.32 - 0.22 * p;
        P.legL = P.legR = -0.12 + 0.08 * p;
        P.lift = 0.05 * p;
        P.pitch = 0.06 - 0.16 * p;
        P.twist = -0.12 * p;
        P.nod = -0.18 * p;
        P.head = 0.15;
      } else vee(P, 1.65);
    } else if (kind === 'yes') {
      if (u < 1.4) {
        const p = pulse((u % 0.7) / 0.7);
        P.armL = P.armR = -1.25 + 0.75 * p;
        P.sprL = 0.22;
        P.sprR = -0.22;
        P.elbL = P.elbR = 1.75;
        P.pitch = 0.04 + 0.2 * p;
        P.kneeL = P.kneeR = 0.15 + 0.5 * p;
        P.legL = P.legR = -0.08 - 0.32 * p;
        P.footL = P.footR = -0.18 * p;
        P.nod = 0.12 * p - 0.08;
        P.head = 0;
      } else vee(P, 1.4);
    } else {
      // leap: crouch, a big jump with arms flung up, landing, then claps over the head
      const crouch = smoothstep(0, 0.16, u) * (1 - smoothstep(0.16, 0.22, u)) + smoothstep(0.72, 0.8, u) * (1 - smoothstep(0.8, 1.05, u));
      const air = u > 0.2 && u < 0.76 ? Math.sin((Math.PI * (u - 0.2)) / 0.56) : 0;
      P.lift = 0.62 * air;
      P.kneeL = 0.2 + 0.65 * crouch + 0.75 * air;
      P.kneeR = 0.2 + 0.65 * crouch + 0.55 * air;
      P.legL = -0.1 - 0.4 * crouch - 0.55 * air;
      P.legR = -0.1 - 0.4 * crouch - 0.35 * air;
      P.footL = P.footR = -0.25 * crouch;
      P.pitch = 0.22 * crouch - 0.12 * air;
      if (u < 1.05) {
        const up = smoothstep(0.12, 0.3, u);
        P.armL = P.armR = -0.5 - 2.35 * up;
        P.sprL = 0.2 + 0.45 * up;
        P.sprR = -P.sprL;
        P.elbL = P.elbR = 0.6 - 0.45 * up;
        P.nod = -0.25 * up;
      } else {
        const k = 0.5 + 0.5 * Math.sin((u - 1.05) * 14);
        P.armL = P.armR = -2.55;
        P.sprL = 0.03 + 0.2 * k;
        P.sprR = -P.sprL;
        P.elbL = P.elbR = 0.55;
        P.nod = -0.15;
        P.head = Math.sin(u * 1.1 + sd * 3) * 0.3;
      }
    }
  }

  _joyPose(P, clk) {
    const t = clk * 7.2 + this._seed * 6;
    const hop = Math.abs(Math.sin(t));
    P.lift = hop * 0.46;
    P.legL = -0.38 * hop;
    P.legR = 0.3 * hop;
    const beat = Math.sin(t * 0.5) > 0; // fists pump in turn with every hop
    P.armL = beat ? -2.9 : -2.05;
    P.armR = beat ? -2.05 : -2.9;
    P.sprL = 0.32;
    P.sprR = -0.32;
    P.head = Math.sin(t * 0.5) * 0.35;
    P.pitch = -0.08;
  }

  _dejectedPose(o, kind, clk) {
    setPose(o, DEJECTED[kind] || DEJECTED.head);
    const sd = this._seed * 9;
    if (kind === 'head') {
      o.head = Math.sin(clk * 4.2 + sd) * 0.35; // head shake under the hands
    } else if (kind === 'knees') {
      o.lift = Math.sin(clk * 3.6 + sd) * 0.02; // heavy breathing
      o.head = Math.sin(clk * 1.1 + sd) * 0.25;
    } else if (kind === 'hips') {
      o.head = Math.sin(clk * 1.4 + sd) * 0.5;
      o.legR = -0.42 * Math.pow(Math.max(0, Math.sin(clk * 2.6 + sd)), 3); // kicks the turf
    } else if (kind === 'sit') {
      o.head = Math.sin(clk * 3.4 + sd) * 0.3;
      o.armR += Math.pow(Math.max(0, Math.sin(clk * 5 + sd)), 4) * -0.7; // thumps the grass
    }
    return o;
  }

  _idlePose(P, step, ballDist, phase) {
    const T = ANIM_TUNING;
    const clk = this._clock;
    const sd = this._seed * 10;
    const tired = this._tired || 0;
    // Fatigue-driven breathing: faster, deeper chest heave & heavier shoulders when winded after a sprint
    this._breathPh += step * (2.5 + 2.3 * tired);
    if (this._breathPh > 2e4) this._breathPh -= Math.PI * 2 * 3000;
    const breath = Math.sin(this._breathPh);
    const breathAmp = 1 + 1.2 * tired;
    P.armL = -0.12 + 0.08 * tired + breath * 0.035 * breathAmp;
    P.armR = -0.12 + 0.08 * tired - breath * 0.035 * breathAmp;
    P.sprL = (this.isGK ? 0.22 : 0.09) + 0.05 * tired;
    P.sprR = -P.sprL;
    // Soft knees (nobody stands with locked legs), boots a little apart and staggered, the weight resting
    // on his favourite leg and slowly moving across now and then
    const shift = Math.sin(clk * 0.55 + sd) * 0.6 + this._style.idleW * 0.4;
    const st = this._stance(this._anim.tmp, 0.022 + 0.018 * tired + 0.008 * breathAmp * (0.5 + 0.5 * breath), 0.045, 0.035 * this._style.idleW, 0);
    for (const k of ['legL', 'legR', 'legZL', 'legZR', 'kneeL', 'kneeR', 'footL', 'footR']) P[k] = st[k];
    const relaxR = 0.12 * Math.max(0, shift); // the unweighted knee bends a little more
    const relaxL = 0.12 * Math.max(0, -shift);
    P.kneeR += relaxR;
    P.legR -= relaxR * 0.35;
    P.footR -= relaxR * 0.5;
    P.kneeL += relaxL;
    P.legL -= relaxL * 0.35;
    P.footL -= relaxL * 0.5;
    P.lift = breath * 0.008 * breathAmp;
    P.roll = shift * 0.03; // weight shifting foot to foot
    P.twist = shift * 0.04;
    P.hipYaw = -shift * 0.03;
    // relaxed arms, slightly bent; the chest rises and falls with the breath
    P.elbL = 0.14 + 0.1 * tired + breath * 0.03 * breathAmp;
    P.elbR = 0.14 + 0.1 * tired - breath * 0.03 * breathAmp;
    P.lean = 0.012 + 0.065 * tired + breath * 0.014 * breathAmp;
    P.nod = 0.09 * tired - breath * 0.014 * breathAmp;

    // Keeper on his toes when the ball is coming his way: knees bent, weight forward, gloves up
    const ready = this.isGK && phase === 'playing' && ballDist < 24;
    this._gkReadyW += ((ready ? 1 : 0) - this._gkReadyW) * (1 - Math.exp(-5 * step));
    const gw = this._gkReadyW;
    if (gw > 0.01) {
      const st = this._stance(this._anim.tmp, 0.075, 0.06, 0.03, P.pitch + 0.14 * gw);
      for (const k of ['legL', 'legR', 'legZL', 'legZR', 'kneeL', 'kneeR', 'footL', 'footR']) P[k] += (st[k] - P[k]) * gw;
      P.pitch += 0.14 * gw;
      P.lean += 0.08 * gw;
      P.nod -= 0.12 * gw;
      P.armL += (-0.62 - P.armL) * gw;
      P.armR += (-0.62 - P.armR) * gw;
      P.sprL += (0.55 - P.sprL) * gw;
      P.sprR += (-0.55 - P.sprR) * gw;
      P.elbL += (0.5 - P.elbL) * gw;
      P.elbR += (0.5 - P.elbR) * gw;
      P.lift += 0.045 * Math.abs(Math.sin(clk * 7.8)) * gw;
      P.roll += Math.sin(clk * 3.9) * 0.03 * gw;
    }

    // Occasional fidget while standing around (set pieces, kickoff, waiting)
    this._idleT += step;
    if (!this._fidget && !ready && phase && this._idleT > this._fidgetAt) {
      const kinds = this.isGK ? ['clap', 'bounce', 'stretch'] : ['stretch', 'hips', 'bounce', 'swing', 'look'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const dur = { stretch: 1.6, hips: 2.0, bounce: 1.3, swing: 1.5, look: 1.6, clap: 1.0 }[kind];
      this._fidget = { kind, t: 0, dur };
      this._fidgetAt = this._idleT + dur + T.FIDGET_MIN + Math.random() * (T.FIDGET_MAX - T.FIDGET_MIN);
    }
    const f = this._fidget;
    if (f) {
      f.t += step;
      if (f.t >= f.dur || ready) {
        this._fidget = null;
        return;
      }
      const o = setPose(this._anim.act, P);
      const t = f.t;
      if (f.kind === 'stretch') {
        o.armL = -2.95;
        o.armR = -2.95;
        o.sprL = 0.12;
        o.sprR = -0.12;
        o.roll = Math.sin(t * 3.2) * 0.2;
        o.lift = 0.05;
      } else if (f.kind === 'hips') {
        o.armL = 0.38;
        o.sprL = 0.62;
        o.armR = 0.38;
        o.sprR = -0.62;
        o.head = Math.sin(t * 2) * 0.9;
      } else if (f.kind === 'bounce') {
        o.lift = 0.08 * Math.abs(Math.sin(t * 9.5));
        o.armL = -0.25 + Math.sin(t * 19) * 0.15;
        o.armR = -0.25 - Math.sin(t * 19) * 0.15;
        o.sprL = 0.2;
        o.sprR = -0.2;
      } else if (f.kind === 'swing') {
        const first = t < f.dur / 2;
        const sw = Math.sin(t * 8.4) * 0.85;
        o.legL = first ? 0 : sw;
        o.legR = first ? sw : 0;
        o.armL = -0.25;
        o.armR = -0.25;
        o.sprL = 0.45;
        o.sprR = -0.45;
      } else if (f.kind === 'look') {
        o.head = Math.sin(t * 2.2) * 1.1;
        o.armL = 0.25;
        o.armR = 0.25;
      } else if (f.kind === 'clap') {
        o.armL = -1.3;
        o.armR = -1.3;
        o.sprL = -0.15 - 0.27 * (0.5 + 0.5 * Math.sin(t * 15));
        o.sprR = -o.sprL;
      }
      blendPose(P, o, smoothstep(0, 0.25, t) * (1 - smoothstep(f.dur - 0.3, f.dur, t)));
    }
  }

  dispose() {
    this.shadowMesh.geometry.dispose();
    this.shadowMat.dispose();
    this.controlRingMesh.geometry.dispose();
    this.controlRingMat.dispose();
    this.facingArrow.geometry.dispose();
    this.facingArrow.material.dispose();
    this.shotArcMesh.geometry.dispose();
    this.shotArcMesh.material.dispose();
    this.powerBar.trackMat.dispose(); // (its texture is shared)
    this.powerBar.fillMat.dispose();
    if (this.superAuraMesh) {
      this.superAuraMesh.geometry.dispose();
      this.superAuraMat.dispose();
    }
    if (this.superPulseMesh) {
      this.superPulseMesh.geometry.dispose();
      this.superPulseMat.dispose();
    }
    this.passRingMesh.geometry.dispose();
    this.passRingMat.dispose();
    this.hintRingMat.dispose(); // (the dashed geometry is shared)
    this.teamRingMesh.geometry.dispose();
    this.teamRingMat.dispose();
    this.nametagTex.dispose();
    this.nametagMat.dispose();
    this.faceController?.dispose?.();
    this.faceController = null;
    for (const m of this.ownedMaterials) {
      m?.dispose?.();
    }
    this.ownedMaterials.length = 0;
    // merged figure parts own their geometry (klocuchFigure mergeRigidParts)
    this.modelAlign?.traverse((o) => {
      if (o.isMesh && o.userData.ownGeometry) o.geometry.dispose();
    });
  }
}

// OPASKA KAPITANA (game/captain.js): a yellow band with a C round the captain's upper left sleeve. One shared
// geometry and two shared materials (never disposed with a figure); shown while his state carries captain.
const ARMBAND = Object.freeze({ W: 0.255, H: 0.075, D: 0.275, Y: -0.17, COLOR: '#ffc21a', INK: '#14110a' });
let armbandParts = null;
function getArmbandParts() {
  if (armbandParts) return armbandParts;
  const geo = new THREE.BoxGeometry(ARMBAND.W, ARMBAND.H, ARMBAND.D);
  const plain = new THREE.MeshStandardMaterial({ color: ARMBAND.COLOR, roughness: 0.62, metalness: 0 });
  let lettered = plain;
  if (typeof document !== 'undefined') {
    const cv = document.createElement('canvas');
    cv.width = 144;
    cv.height = 40;
    const g = cv.getContext('2d');
    g.fillStyle = ARMBAND.COLOR;
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = ARMBAND.INK;
    g.font = '900 34px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('C', cv.width / 2, cv.height / 2 + 2);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    lettered = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0 });
  }
  // box faces: +X (outside of the left arm), -X (against the body), +Y, -Y, +Z (front), -Z (back)
  armbandParts = { geo, mats: [lettered, plain, plain, plain, lettered, lettered] };
  return armbandParts;
}

export class PlayerMeshFactory {
  constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = maxAnisotropy;
    this.texLoader = new THREE.TextureLoader();
    this.texCache = new Map();
    this.faceBaseCache = new Map(); // cached static base face canvases (skin + hair + beard + nose)

    this.ready = false;
    this.manifest = null;
    this.gkManifest = null;
    this.shadowTex = createSoftShadowTex();

    // Klocuch faces +Z and swings its limbs like the old rig: no axis fix-up needed
    this.modelFacingYawOffset = 0;
    this.limbSwingSign = 1;
  }

  async init(gltfLoader, manifest, gkManifest = null) {
    // gltfLoader is unused since the Klocuch figure is built in code (kept for the call signature)
    this.manifest = manifest || {};
    this.gkManifest = gkManifest || null;
    this.ready = true;
  }

  _getTextureExt() {
    return (
      this.manifest?.texExtension ||
      this.manifest?.textures?.ext ||
      this.manifest?.texExt ||
      'png'
    ).replace(/^\./, '');
  }

  _getTexBaseDir(kit) {
    if (kit === 'gk') {
      return (
        this.gkManifest?.basePath ||
        this.manifest?.kits?.gk?.texDir ||
        this.manifest?.paths?.texGkDir ||
        `${import.meta.env.BASE_URL}assets/gk`
      ).replace(/\/$/, '');
    }
    if (kit === 'black') {
      return (this.manifest?.kits?.black?.texDir || `${import.meta.env.BASE_URL}assets/tex/black`).replace(/\/$/, '');
    }
    if (kit === 'blue') {
      return (
        this.manifest?.kits?.blue?.texDir ||
        this.manifest?.paths?.texBlueDir ||
        `${import.meta.env.BASE_URL}assets/tex/blue`
      ).replace(/\/$/, '');
    }
    return (
      this.manifest?.kits?.red?.texDir ||
      this.manifest?.paths?.texRedDir ||
      `${import.meta.env.BASE_URL}assets/tex/red`
    ).replace(/\/$/, '');
  }

  _loadTexture(url, wrapRepeat = false) {
    const cacheKey = `${url}|${wrapRepeat ? 'R' : 'C'}`;
    if (this.texCache.has(cacheKey)) {
      return this.texCache.get(cacheKey);
    }
    const tex = this.texLoader.load(
      url,
      (loaded) => {
        loaded.needsUpdate = true;
      },
      undefined,
      () => {
        // Silent fallback if an optional texture is missing
      }
    );
    // Kit prints use image-space UVs (v = 0 at the top), as the old glTF rig did
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.wrapS = wrapRepeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.texCache.set(cacheKey, tex);
    return tex;
  }

  _createFaceController(look, id) {
    // Match players: 512x256 on desktop, 256x128 on mobile (16x lighter GPU uploads!); GUI cards ('lm_*'): 256x128
    const compact = IS_MOBILE_DEVICE || (typeof id === 'string' && id.startsWith('lm_'));
    const width = compact ? 256 : 512;
    const height = compact ? 128 : 256;
    const key = [
      width,
      look.texKey,
      look.skinHex,
      look.hairHex,
      look.hairStyle,
      look.beard,
      look.beardHex,
    ].join('|');
    let baseCanvas = this.faceBaseCache.get(key);
    if (!baseCanvas) {
      baseCanvas = createKlocuchFaceBase(look, { width, height });
      this.faceBaseCache.set(key, baseCanvas);
    }
    return createKlocuchFaceController(look, {
      maxAnisotropy: this.maxAnisotropy,
      width,
      height,
      baseCanvas,
    });
  }

  createPlayerVisual({ id, team, slot, isGK, playerData }) {
    // AMP FUTBOL (game/ampRules.js): the one-legged figure on crutches, the one-armed keeper
    if (playerData?.amp) {
      return createAmpVisual(LegoPlayerVisual, {
        id,
        team,
        slot,
        isGK,
        playerData,
        face: this._createFaceController(playerData, id),
        modelFacingYawOffset: this.modelFacingYawOffset,
        limbSwingSign: this.limbSwingSign,
        shadowTex: this.shadowTex,
        maxAnisotropy: this.maxAnisotropy,
        height: TARGET_MINIFIG_HEIGHT,
        gui: isGuiFigure(id),
      });
    }
    const isGkKit = Boolean(isGK || slot === 0 || playerData?.pos === 'Bramkarze');
    // Twierdza Reymonta clubs: kit prints drawn at runtime for any colours (src/fortress/kitTextures.js)
    if (playerData?.kit) return this._createProceduralKitVisual({ id, team, slot, isGK, isGkKit, playerData });
    const kit = isGkKit ? 'gk' : bakedKitOf(playerData, team);
    // BLIND FUTBOL's own shirts (scripts/build_bf_kit.mjs): the same kits, their names and sponsors
    const own = Boolean(playerData?.bf);
    const ext = own
      ? 'png'
      : isGkKit
        ? (this.gkManifest?.texExt || this.gkManifest?.ext || 'png').replace(/^\./, '')
        : this._getTextureExt();
    const kitDir = own ? `${import.meta.env.BASE_URL}assets/bf/kits/${kit}` : this._getTexBaseDir(kit);

    const skinKey = playerData?.skin || 'light_nougat';
    const skinHex = playerData?.skinHex || SKIN_HEX_FALLBACK[skinKey] || '#F2C89E';
    const hairHex = playerData?.hairHex || '#2A1810';
    const baseHex = isGkKit
      ? this.gkManifest?.baseHex || this.manifest?.kits?.gk?.jerseyHex || KIT_BASE_HEX.gk
      : this.manifest?.kits?.[kit]?.jerseyHex || KIT_BASE_HEX[kit];
    const gloveHex =
      this.gkManifest?.gloveHex || this.manifest?.kits?.gk?.gloveHex || GK_GLOVE_HEX;
    const partHex = KIT_PART_HEX[kit] || KIT_PART_HEX.red;
    const stripeHex = isGkKit ? this.gkManifest?.colors?.accentLimeHex || '#D4FF28' : partHex.bootStripe;
    const texKey = getTexKey(playerData);

    // Cached kit prints (same files as before: numbers, names, stars, sponsors)
    const textures = {
      torsoFront: this._loadTexture(`${kitDir}/torso_front_${skinKey}.${ext}`, false),
      torsoBack: this._loadTexture(`${kitDir}/torso_back_${texKey}.${ext}`, false),
      legsFront: this._loadTexture(`${kitDir}/legs_front_${texKey}.${ext}`, false),
      legsBack: this._loadTexture(`${kitDir}/legs_back_${skinKey}.${ext}`, false),
      sleeveL: this._loadTexture(`${kitDir}/sleeve_left.${ext}`, true),
      sleeveR: this._loadTexture(`${kitDir}/sleeve_right.${ext}`, true),
    };
    // the 1. liga shirt (comebackMode.js scenario.shirt): its own front and sleeves; back, number and legs stay baked
    if (!isGkKit && kit === 'red' && playerData?.shirt === 'liga1') Object.assign(textures, getWislaLiga1Prints(skinKey, this.maxAnisotropy));
    const look = { ...(playerData || {}), texKey, skinHex, hairHex };
    const faceController = this._createFaceController(look, id);
    textures.face = faceController.texture;

    const fig = buildKlocuchFigure({
      textures,
      colors: {
        skin: skinHex,
        hair: hairHex,
        jersey: baseHex,
        glove: gloveHex,
        bootStripe: stripeHex,
        // white polo collar only on the blue outfield kit (as the old PoloCollar node)
        collar: kit === 'blue' ? '#F4F6F9' : null,
      },
      look,
      preset: 'standard',
      height: TARGET_MINIFIG_HEIGHT,
      gloves: isGkKit,
      longSleeves: isGkKit,
      kitAtlas: !isGuiFigure(id),
      lod: !isGuiFigure(id),
      maxAnisotropy: this.maxAnisotropy,
    });

    const visual = new LegoPlayerVisual({
      id,
      team,
      slot,
      isGK,
      playerData,
      modelRoot: fig.root,
      rigNodes: fig.nodes,
      modelFacingYawOffset: this.modelFacingYawOffset,
      limbSwingSign: this.limbSwingSign,
      shadowTex: this.shadowTex,
      faceController,
    });
    visual.ownedMaterials = fig.materials;
    // BRUDNE STROJE: mud / grass / snow on the kit (a match figure; the menu's figures stay clean)
    if (!isGuiFigure(id)) visual.kitDirt = attachKitDirt(visual, fig);
    // what a re-dress needs (game/legend.js): the figure's dims, its swappable materials, the kit
    // coverHex: a woven print has no single cloth colour to read back from the texture (scene/legendLook.js)
    visual.figure = { dims: fig.dims, parts: fig.parts, head: fig.nodes.head, root: fig.root, kit: null, jerseyHex: baseHex, coverHex: kit === 'black' ? baseHex : null, isGkKit };
    visual.kitColor = new THREE.Color(baseHex); // sleeve / jersey colour (super shot arm debris)
    visual.partColors = {
      jersey: baseHex,
      shorts: isGkKit ? baseHex : partHex.shorts,
      socks: isGkKit ? baseHex : partHex.socks,
      skin: skinHex,
      hair: hairHex,
      boot: '#181C22',
      bootStripe: stripeHex,
      glove: isGkKit ? gloveHex : null,
      longSleeves: Boolean(isGkKit),
    };
    return visual;
  }

  _createProceduralKitVisual({ id, team, slot, isGK, isGkKit, playerData }) {
    const kit = playerData.kit;
    const skinKey = playerData.skin || 'light_nougat';
    const skinHex = playerData.skinHex || SKIN_HEX_FALLBACK[skinKey] || '#F2C89E';
    const hairHex = playerData.hairHex || '#2A1810';
    const texKey = getTexKey(playerData);
    const textures = getKitTextures(kit, { ...playerData, texKey }, this.maxAnisotropy);
    const look = { ...playerData, texKey, skinHex, hairHex };
    const faceController = this._createFaceController(look, id);
    textures.face = faceController.texture;
    const fig = buildKlocuchFigure({
      textures,
      colors: {
        skin: skinHex,
        hair: hairHex,
        jersey: kit.jersey,
        glove: kit.glove,
        boot: kit.boot,
        bootStripe: kit.bootAccent,
        collar: !isGkKit && kit.collar === 'polo' ? kit.trim : null,
      },
      look,
      preset: 'standard',
      height: TARGET_MINIFIG_HEIGHT,
      gloves: isGkKit,
      longSleeves: isGkKit,
      kitAtlas: !isGuiFigure(id),
      lod: !isGuiFigure(id),
      maxAnisotropy: this.maxAnisotropy,
    });
    const visual = new LegoPlayerVisual({
      id,
      team,
      slot,
      isGK,
      playerData,
      modelRoot: fig.root,
      rigNodes: fig.nodes,
      modelFacingYawOffset: this.modelFacingYawOffset,
      limbSwingSign: this.limbSwingSign,
      shadowTex: this.shadowTex,
      faceController,
    });
    visual.ownedMaterials = fig.materials;
    // BRUDNE STROJE: mud / grass / snow on the kit (a match figure; the menu's figures stay clean)
    if (!isGuiFigure(id)) visual.kitDirt = attachKitDirt(visual, fig);
    visual.figure = { dims: fig.dims, parts: fig.parts, head: fig.nodes.head, root: fig.root, kit, jerseyHex: kit.jersey, isGkKit };
    visual.kitColor = new THREE.Color(kit.sleeve || kit.jersey);
    visual.partColors = {
      jersey: kit.sleeve || kit.jersey,
      shorts: kit.shorts || kit.jersey,
      socks: kit.socks || kit.jersey,
      skin: skinHex,
      hair: hairHex,
      boot: kit.boot || '#181C22',
      bootStripe: kit.bootAccent || '#F4F6F9',
      glove: isGkKit ? kit.glove || '#1B2028' : null,
      longSleeves: Boolean(isGkKit),
    };
    return visual;
  }

  _isDescendant(node, ancestor) {
    let p = node.parent;
    while (p) {
      if (p === ancestor) return true;
      p = p.parent;
    }
    return false;
  }

  dispose() {
    this.shadowTex.dispose();
    for (const tex of this.texCache.values()) {
      tex?.dispose?.();
    }
    this.texCache.clear();
    this.faceBaseCache.clear();
  }
}
