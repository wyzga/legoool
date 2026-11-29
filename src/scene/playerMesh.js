import * as THREE from 'three';
import { attackDir } from '../game/sides.js';

const TARGET_MINIFIG_HEIGHT = 2.35;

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
  gk: '#FF1B8D',
};

const GK_GLOVE_HEX = '#1B2028';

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

function createNametagSprite(playerData, team, isGkKit) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  const num = playerData?.num ? `#${playerData.num}` : '';
  const label = (playerData?.surname || playerData?.display || 'WISŁA').toUpperCase();
  const fullText = num ? `${num} ${label}` : label;

  ctx.font = '900 25px "Segoe UI", Arial, sans-serif';
  const textW = Math.min(220, ctx.measureText(fullText).width);
  const pillW = Math.max(112, textW + 38);
  const pillH = 42;
  const x0 = (256 - pillW) / 2;
  const y0 = 11;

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

  const accent = team === 'red' ? '#f21f3d' : '#2e86ff';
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
  ctx.fillText(fullText, 128 + 3, y0 + pillH / 2 + 1, pillW - 22);
  ctx.shadowBlur = 0;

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

function createShotArcMesh() {
  const segs = 32;
  const geo = new THREE.RingGeometry(1.18, 1.44, segs, 1, 0, Math.PI * 1.4);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffe045,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.036;
  mesh.visible = false;
  mesh.renderOrder = 4;
  return mesh;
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
//   sprL/sprR             shoulder splay rotation.z (sprL > 0 and sprR < 0 = arms out)
//   lift                  extra body height on top of the ground lock
//   pitch                 whole-body lean about the feet (+ = forward)
//   roll                  whole-body tip (+ = toward the player's right)
//   head                  neck yaw relative to the hips (+ = look left)
//   twist                 torso yaw on the hip pin (small; + = right shoulder forward)
//   spin                  whole-body yaw (stumble pirouettes; applied unsmoothed)
//   lock                  0..1: drop / raise the body so the lowest boot / hip touches the turf
// Every timing below runs on the (slow-motion scaled) step that world.js hands to sync().
export const ANIM_TUNING = {
  POSE_RATE: 18, // smoothing toward the target pose (1/s)
  ACTION_RATE: 34, // ...while a kick / tackle / stumble drives the pose
  DIVE_RATE: 30,
  // Run cycle
  CADENCE_BASE: 4.6, // stride phase speed (rad/s) = BASE + speed * PER_SPEED
  CADENCE_PER_SPEED: 1.12,
  CADENCE_MAX: 19,
  SPRINT_SPEED: 10.4, // u/s: above this (or animState 'sprint') the sprint pose blends in
  LEG_AMP: 0.84,
  SPRINT_LEG_BOOST: 1.22,
  ARM_AMP: 0.62,
  SPRINT_ARM_BOOST: 1.45,
  RUN_LEAN: 0.1,
  SPRINT_LEAN: 0.26,
  RUN_BOB: 0.13, // flight lift at full stride split
  RUN_LOCK: 0.6, // how much the ground lock pulls the hips down at stride split
  TURN_LEAN_K: 0.012, // roll = -turnRate (velocity heading, rad/s) * speed * K
  TURN_LEAN_MAX: 0.42,
  ACCEL_LEAN_K: 0.006,
  BRAKE_DECEL: 22, // u/s^2 deceleration that triggers the plant-and-stop pose
  DRIBBLE_TOUCH: 0.42, // extra forward poke of the strong foot once per stride while carrying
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
};

// Rig dimensions in game units (minifig-base.glb scaled to 2.35 tall)
const RIG = {
  HIP_Y: 0.5875,
  HIP_X: 0.2516,
  TOE_Z: 0.326,
  HEEL_Z: -0.224,
};
const BODY_PTS = [
  // hip block corners, shoulders, head top (used by the ground lock)
  [0.455, RIG.HIP_Y - 0.065, 0.234],
  [-0.455, RIG.HIP_Y - 0.065, 0.234],
  [0.455, RIG.HIP_Y - 0.065, -0.234],
  [-0.455, RIG.HIP_Y - 0.065, -0.234],
  [0.46, 1.5, 0],
  [-0.46, 1.5, 0],
  [0, 2.3, 0],
];

const POSE_KEYS = ['legL', 'legR', 'armL', 'armR', 'sprL', 'sprR', 'lift', 'pitch', 'roll', 'head', 'twist', 'spin', 'lock'];
const newPose = () => ({ legL: 0, legR: 0, armL: 0, armR: 0, sprL: 0, sprR: 0, lift: 0, pitch: 0, roll: 0, head: 0, twist: 0, spin: 0, lock: 1 });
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
  let t = p.legL;
  p.legL = p.legR;
  p.legR = t;
  t = p.armL;
  p.armL = p.armR;
  p.armR = t;
  t = p.sprL;
  p.sprL = -p.sprR;
  p.sprR = -t;
  p.roll = -p.roll;
  p.head = -p.head;
  p.twist = -p.twist;
  p.spin = -p.spin;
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

// Kicks, right-footed (mirrored for left-footers). The ball has already left when the engine
// starts the kick timer, so the backswing is a 3-4 frame snap into a strike + follow-through.
// dur = total, fade = when the blend back to locomotion starts.
const KICKS = {
  pass: {
    dur: 0.42,
    fade: 0.22,
    keys: [
      K(0, { legR: 0.55, legL: -0.08, armL: -0.45, sprL: 0.45, armR: 0.3, sprR: -0.25, twist: 0.22, pitch: 0.05, head: -0.1 }),
      K(0.07, { legR: -0.95, legL: 0.16, armL: 0.08, sprL: 0.6, armR: -0.45, sprR: -0.32, twist: -0.18, pitch: 0.1 }, 'in'),
      K(0.17, { legR: -1.08, legL: 0.18, armL: 0.12, sprL: 0.55, armR: -0.5, sprR: -0.3, twist: -0.2, pitch: 0.08 }, 'out'),
      K(0.42, { legR: -0.15, armL: -0.1, sprL: 0.12, armR: -0.12, sprR: -0.1 }),
    ],
  },
  shot: {
    dur: 0.64,
    fade: 0.4,
    keys: [
      K(0, { legR: 1.05, legL: -0.15, armL: -1.15, sprL: 0.75, armR: 0.75, sprR: -0.6, twist: 0.45, pitch: -0.12, lift: 0.03 }),
      K(0.075, { legR: -1.6, legL: 0.3, armL: 0.6, sprL: 0.85, armR: -1.3, sprR: -0.75, twist: -0.42, pitch: 0.2, lift: 0.14 }, 'in'),
      K(0.22, { legR: -1.4, legL: 0.38, armL: 0.55, sprL: 0.8, armR: -1.2, sprR: -0.7, twist: -0.38, pitch: 0.24, lift: 0.22 }, 'out'),
      K(0.38, { legR: -0.25, legL: 0.45, armL: 0.15, sprL: 0.5, armR: -0.55, sprR: -0.45, twist: -0.15, pitch: 0.14, lift: 0.0 }),
      K(0.64, { legR: 0, legL: 0.05, armL: -0.12, sprL: 0.12, armR: -0.15, sprR: -0.12, pitch: 0.06 }),
    ],
  },
  lob: {
    dur: 0.58,
    fade: 0.36,
    keys: [
      K(0, { legR: 0.65, legL: -0.05, armL: -0.55, sprL: 0.6, armR: 0.3, sprR: -0.5, twist: 0.22, pitch: 0.02 }),
      K(0.08, { legR: -1.3, legL: 0.12, armL: -1.45, sprL: 0.9, armR: -0.95, sprR: -0.85, twist: -0.2, pitch: -0.3, lift: 0.08 }, 'in'),
      K(0.24, { legR: -1.45, legL: 0.14, armL: -1.65, sprL: 0.85, armR: -1.05, sprR: -0.8, twist: -0.22, pitch: -0.32, lift: 0.1 }, 'out'),
      K(0.58, { legR: -0.1, armL: -0.2, sprL: 0.15, armR: -0.15, sprR: -0.12 }),
    ],
  },
  punt: {
    dur: 0.66,
    fade: 0.42,
    keys: [
      K(0, { armL: -1.35, armR: -1.35, sprL: -0.1, sprR: 0.1, legR: 0.65, legL: -0.1, pitch: 0.06 }),
      K(0.09, { legR: -1.9, legL: 0.25, armL: -0.25, sprL: 0.95, armR: 0.35, sprR: -0.85, pitch: -0.22, lift: 0.24, twist: -0.2 }, 'in'),
      K(0.3, { legR: -1.65, legL: 0.28, armL: -0.3, sprL: 0.9, armR: 0.3, sprR: -0.8, pitch: -0.2, lift: 0.2, twist: -0.18 }, 'out'),
      K(0.66, { legR: -0.1, armL: -0.2, sprL: 0.2, armR: -0.15, sprR: -0.2 }),
    ],
  },
  throw: {
    // keeper bowls the ball out underarm, stepping into it
    dur: 0.62,
    fade: 0.4,
    keys: [
      K(0, { armR: 1.15, sprR: -0.25, armL: -0.65, sprL: 0.45, legL: -0.55, legR: 0.4, pitch: 0.32, twist: 0.35 }),
      K(0.11, { armR: -1.15, sprR: -0.15, armL: -0.4, sprL: 0.55, legL: -0.6, legR: 0.42, pitch: 0.38, twist: -0.25 }, 'in'),
      K(0.28, { armR: -1.55, sprR: -0.1, armL: -0.3, sprL: 0.5, legL: -0.5, legR: 0.4, pitch: 0.26, twist: -0.25 }, 'out'),
      K(0.62, { armR: -0.2, armL: -0.15, sprL: 0.15, sprR: -0.1 }),
    ],
  },
  punch: {
    dur: 0.46,
    fade: 0.26,
    keys: [
      K(0, { armL: -1.6, armR: -1.6, sprL: -0.05, sprR: 0.05, lift: 0.1, legL: -0.2, legR: 0.25 }),
      K(0.07, { armL: -2.75, armR: -2.75, sprL: -0.12, sprR: 0.12, lift: 0.32, legL: -0.45, legR: 0.35, pitch: -0.1 }, 'snap'),
      K(0.46, { armL: -0.4, armR: -0.4, sprL: 0.2, sprR: -0.2 }),
    ],
  },
};
KICKS.clear = KICKS.shot;

const TACKLES = {
  // Slide: drop on the hip, leading leg out, arms out for balance, then spring back up
  slide: {
    dur: 0.7,
    fade: 0.5,
    keys: [
      K(0, { pitch: 0.2, legR: -0.4, legL: 0.38, armL: -0.45, sprL: 0.5, armR: -0.45, sprR: -0.5 }),
      K(0.09, { pitch: -1.02, legR: -0.52, legL: 0.1, armL: 1.0, sprL: 0.75, armR: -1.25, sprR: -1.0, roll: 0.16, twist: 0.12 }, 'out'),
      K(0.31, { pitch: -0.96, legR: -0.62, legL: 0.08, armL: 1.05, sprL: 0.8, armR: -1.35, sprR: -1.05, roll: 0.13, twist: 0.1 }),
      K(0.47, { pitch: -0.1, legR: -0.25, legL: 0.48, armL: -0.45, sprL: 0.55, armR: -0.75, sprR: -0.6, lift: 0.08 }, 'out'),
      K(0.7, { pitch: 0.06, armL: -0.15, sprL: 0.12, armR: -0.15, sprR: -0.12 }),
    ],
  },
  // Standing poke: lunge with the leading boot stabbing at the ball
  poke: {
    dur: 0.52,
    fade: 0.3,
    keys: [
      K(0, { pitch: 0.06, legR: 0.3, legL: -0.12, armL: -0.3, sprL: 0.3, armR: 0.2, sprR: -0.3 }),
      K(0.075, { pitch: 0.3, legR: -1.25, legL: 0.62, armL: -0.95, sprL: 0.6, armR: 0.65, sprR: -0.65, twist: -0.22 }, 'snap'),
      K(0.27, { pitch: 0.27, legR: -1.12, legL: 0.6, armL: -0.85, sprL: 0.55, armR: 0.6, sprR: -0.6, twist: -0.2 }),
      K(0.52, { pitch: 0.08, legR: -0.2, legL: 0.15, armL: -0.2, sprL: 0.15, sprR: -0.15 }),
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

// Pratfall after losing the ball: feet go out, flump onto the backside, bounce back up
const FALL_KEYS = [
  K(0, { pitch: -0.1, legL: -0.3, legR: -0.4, armL: -1.2, sprL: 0.6, armR: -1.0, sprR: -0.6, lift: 0.05 }),
  K(0.14, { pitch: -0.62, legL: -1.0, legR: -1.2, armL: -2.5, sprL: 0.75, armR: -2.2, sprR: -0.75, lift: 0.28 }, 'out'),
  K(0.24, { pitch: -0.5, legL: -1.45, legR: -1.45, armL: -2.2, sprL: 0.7, armR: -2.0, sprR: -0.7 }, 'in'),
  K(0.74, { pitch: -0.42, legL: -1.4, legR: -1.4, armL: -1.8, sprL: 0.6, armR: -1.8, sprR: -0.6 }),
  K(0.9, { pitch: 0.22, legL: 0.1, legR: -0.15, armL: -0.7, sprL: 0.5, armR: -0.7, sprR: -0.5, lift: 0.26 }, 'out'),
  K(1.1, { armL: -0.15, sprL: 0.1, armR: -0.15, sprR: -0.1 }),
];

// Conceded a goal
const DEJECTED = {
  head: { armL: -2.92, armR: -2.92, sprL: -0.34, sprR: 0.34, pitch: -0.05 }, // hands on head
  knees: { pitch: 0.5, legL: -0.42, legR: -0.46, armL: -0.6, armR: -0.6, sprL: 0.1, sprR: -0.1 }, // hands on knees
  hips: { armL: 0.38, sprL: 0.62, armR: 0.38, sprR: -0.62, pitch: 0.04 }, // hands on hips
  sit: { legL: -1.45, legR: -1.32, pitch: -0.42, armL: 0.85, sprL: 0.32, armR: 0.85, sprR: -0.32 }, // keeper sits down
  shrug: { armL: -0.55, sprL: 0.85, armR: -0.55, sprR: -0.85, pitch: -0.03, lift: 0.015 }, // half-time whistle: palms out
};

const A_ZERO = newPose();

/**
 * Ground lock: how far to move the body pivot up (or down) so the lowest boot, hip or shoulder
 * point sits on the turf, for the given hip angles and whole-body pitch / roll.
 */
function groundLift(legL, legR, pitch, roll) {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  let minY = Infinity;
  const test = (x, y, z) => {
    const y1 = x * sr + y * cr; // roll about Z, then pitch about X (Euler XYZ)
    const y2 = y1 * cp - z * sp;
    if (y2 < minY) minY = y2;
  };
  for (let i = 0; i < 2; i++) {
    const ang = i === 0 ? legL : legR;
    const xs = i === 0 ? RIG.HIP_X : -RIG.HIP_X;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (const z of [RIG.TOE_Z, RIG.HEEL_Z]) {
      const ly = -RIG.HIP_Y;
      test(xs, ly * ca - z * sa + RIG.HIP_Y, ly * sa + z * ca);
    }
  }
  for (const p of BODY_PTS) test(p[0], p[1], p[2]);
  return -minY;
}

// Shared between the 12 visuals: the last near miss (shooter's team + world time)
const SHARED = { nearMissTeam: null, nearMissT: -1 };

function getTexKey(playerData) {
  if (playerData?.texKey) return playerData.texKey;
  const idxStr = String(playerData?.idx ?? 1).padStart(2, '0');
  return `${idxStr}_${playerData?.slug || 'player'}`;
}

function buildFallbackMinifigRig() {
  const root = new THREE.Group();
  root.name = 'FallbackMinifig';

  const makeBox = (name, w, h, d, color) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, roughness: 0.22 })
    );
    m.name = name;
    return m;
  };

  const hips = makeBox('Hips', 0.015, 0.004, 0.008, 0xf4f5f7);
  hips.position.y = 0.014;
  root.add(hips);

  const legL = new THREE.Group();
  legL.name = 'Leg_L';
  legL.position.set(0.004, 0.01, 0);
  const legLM = makeBox('Leg_L_Mesh', 0.0068, 0.013, 0.008, 0xf4f5f7);
  legLM.position.y = -0.0035;
  legL.add(legLM);
  root.add(legL);

  const legR = new THREE.Group();
  legR.name = 'Leg_R';
  legR.position.set(-0.004, 0.01, 0);
  const legRM = makeBox('Leg_R_Mesh', 0.0068, 0.013, 0.008, 0xf4f5f7);
  legRM.position.y = -0.0035;
  legR.add(legRM);
  root.add(legR);

  const torso = makeBox('Torso', 0.0145, 0.0126, 0.008, 0xa60615);
  torso.position.y = 0.022;
  root.add(torso);

  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  armL.position.set(0.009, 0.0265, 0);
  const armLM = makeBox('Arm_L_Mesh', 0.0042, 0.011, 0.0042, 0xa60615);
  armLM.position.y = -0.005;
  armL.add(armLM);
  const handL = makeBox('Hand_L', 0.0035, 0.0035, 0.0035, 0xf2c89e);
  handL.position.y = -0.011;
  armL.add(handL);
  root.add(armL);

  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  armR.position.set(-0.009, 0.0265, 0);
  const armRM = makeBox('Arm_R_Mesh', 0.0042, 0.011, 0.0042, 0xa60615);
  armRM.position.y = -0.005;
  armR.add(armRM);
  const handR = makeBox('Hand_R', 0.0035, 0.0035, 0.0035, 0xf2c89e);
  handR.position.y = -0.011;
  armR.add(handR);
  root.add(armR);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.0293, 0);
  const headM = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0051, 0.0051, 0.009, 20),
    new THREE.MeshStandardMaterial({ color: 0xf2c89e, roughness: 0.22 })
  );
  headM.position.y = 0.0045;
  head.add(headM);
  root.add(head);

  return root;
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
    this._lastShotCharge = -1;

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

    // Subtle team badge ring (always shown on GKs so Pink Red-GK vs Blue-GK is instant; also subtle on ball carrier)
    const teamGeo = new THREE.RingGeometry(0.84, 1.0, 28);
    teamGeo.rotateX(-Math.PI / 2);
    this.teamRingMat = new THREE.MeshBasicMaterial({
      color: team === 'red' ? 0xe51937 : 0x267dff,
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

    // Procedural animation state (see _animate)
    this._anim = { base: newPose(), act: newPose(), zero: newPose() };
    this._seed = hashStr(id ?? `${team}_${slot}`);
    this.leftFooted = hashStr(`${id}:foot`) < ANIM_TUNING.LEFT_FOOTED_ODDS;
    this._clock = this._seed * 10;
    this._turnRate = 0;
    this._prevHeading = null;
    this._accel = 0;
    this._prevSpeed = 0;
    this._peakSpeed = 0;
    this._sprintW = 0;
    this._shuffle = 0;
    this._gkReadyW = 0;
    this._brakeT = 0;
    this._burstT = 0;
    this._thudT = -1;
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
    this._agony = null;
    this._fidget = null;
    this._react = null;
    this._shotWatchT = -1;
    this._nearMissSeen = SHARED.nearMissT;
  }

  _updateShotArc(charge) {
    const c = Math.max(0, Math.min(1, charge || 0));
    if (c < 0.02) {
      this.shotArcMesh.visible = false;
      this._lastShotCharge = 0;
      return;
    }
    this.shotArcMesh.visible = true;
    if (Math.abs(c - this._lastShotCharge) > 0.025) {
      this._lastShotCharge = c;
      this.shotArcMesh.geometry.dispose();
      const span = Math.max(0.15, c * Math.PI * 1.65);
      const startAngle = -Math.PI / 2 - span * 0.5;
      const geo = new THREE.RingGeometry(1.18, 1.48, 28, 1, startAngle, span);
      geo.rotateX(-Math.PI / 2);
      this.shotArcMesh.geometry = geo;
    }
    // Shift gold -> orange -> blazing crimson as shot power fills
    if (c < 0.55) {
      this.shotArcMesh.material.color.setRGB(1.0, 0.88 - c * 0.6, 0.25 - c * 0.3);
    } else {
      const t = (c - 0.55) / 0.45;
      this.shotArcMesh.material.color.setRGB(1.0, 0.55 * (1 - t), 0.12);
    }
  }

  sync(
    state,
    dt,
    {
      shotCharge = 0,
      incomingPass = false,
      ballPos = null,
      elapsed = 0,
      yawConvention = 'z_forward',
      match = null, // full match snapshot (phase, ball, lastGoal...) for kick kinds and reactions
    } = {}
  ) {
    if (!state) return;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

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

    const diff = wrapAngleDiff(targetRotY, this.curYaw);
    this.curYaw += diff * (1 - Math.exp(-18 * step));
    this.yawGroup.rotation.y = this.curYaw;

    if (teleported) this._prevHeading = null; // kickoff resets etc. are not turns

    // Procedural LEGO pose (see ANIM_TUNING); returns the body pivot height
    const bodyY = this._animate(state, step, { shotCharge, ballPos, elapsed, match });

    // Ground shadow reacts gently to jumps / dives
    const lift = Math.max(0, bodyY + py);
    const shScale = 1 + lift * 0.25;
    this.shadowMesh.scale.set(shScale, shScale, 1);
    this.shadowMat.opacity = 0.52 / (1 + lift * 0.55);

    // Controlled player indicator ring + shot-power arc
    const isCtrl = Boolean(state.isControlled);
    this.controlRingGroup.visible = isCtrl;
    if (isCtrl) {
      const pulse = 1 + Math.sin(elapsed * 6.5) * 0.045;
      this.controlRingMesh.scale.set(pulse, pulse, 1);
      this._updateShotArc(shotCharge);
    }

    // Teammate pass-target ring
    const isPassTgt = Boolean(state.isPassTarget) && !isCtrl;
    this.passRingMesh.visible = isPassTgt;
    if (isPassTgt) {
      const pPulse = 1 + Math.sin(elapsed * 8.0) * 0.06;
      this.passRingMesh.scale.set(pPulse, pPulse, 1);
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
      if (this.nodes.torso) this.nodes.torso.rotation.y = 0;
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
  _animate(state, step, { shotCharge = 0, ballPos = null, elapsed = 0, match = null }) {
    const T = ANIM_TUNING;
    const A = this._anim;
    const P = setPose(A.base, A.zero);
    const act = A.act;
    this._clock += step;
    const clk = this._clock;

    const speed = Number.isFinite(state.speed) ? state.speed : Math.hypot(state.vel?.x || 0, state.vel?.z || 0);
    const anim = (state.animState || 'idle').toLowerCase();
    const kickT = state.kickTimer || 0;
    const tackleT = state.tackleTimer || 0;
    const stunT = state.stunTimer || 0;
    const diveDir = state.diveDir || 0;
    const gkPose = state.gkPose || null;
    const phase = match?.phase || null;
    const hasBall = Boolean(state.hasBall);
    const diving = gkPose === 'smother' || anim === 'dive' || Math.abs(diveDir) > 0.1;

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
    const accRaw = (speed - this._prevSpeed) / step;
    this._accel += (THREE.MathUtils.clamp(accRaw, -90, 90) - this._accel) * (1 - Math.exp(-14 * step));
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
    if (stunT > this._prevStunT + 0.04) this._startStun();
    else if (tackleT > this._prevTackleT + 0.04) this._startTackle(state);
    if (kickT > this._prevKickT + 0.04) this._startKick(match);
    if (this._wasDiving && !diving) {
      const r0 = this.curBodyRoll;
      this._gkUp = {
        t: 0,
        keys: [
          K(0, { roll: r0, pitch: this.curBodyPitch, lift: 0.06, armL: -2.6, armR: -2.6, sprL: 0.15, sprR: -0.15, legL: 0.2, legR: -0.2, lock: 0 }),
          K(0.17, { roll: r0 * 0.2, pitch: 0.3, lift: 0.0, armL: -0.55, sprL: 0.75, armR: -0.55, sprR: -0.75, legL: -0.4, legR: 0.35 }, 'out'),
          K(0.44, { pitch: 0.12, armL: -0.4, sprL: 0.4, armR: -0.4, sprR: -0.4, legL: -0.15, legR: 0.15 }),
        ],
      };
    }
    if (gkPose === 'down' && this._prevGkPose !== 'down') this._thudT = 0;

    // Goal: the conceding side slumps (the scorer's side runs the 'celebrate' state / celebrations.js)
    const whistle = phase === 'halftime' || phase === 'fulltime';
    if (phase === 'goal' && this._prevPhase !== 'goal' && match?.lastGoal) {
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
    if (SHARED.nearMissTeam === this.team && SHARED.nearMissT > this._nearMissSeen) {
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
      rate = this._divePose(P, state, diveDir, gkPose, step) ? T.DIVE_RATE : T.POSE_RATE;
      layers = false;
    } else if (anim === 'celebrate' || anim === 'celebration') {
      this._joyPose(P, clk);
      layers = false;
    } else if (this._react && (phase === 'goal' || whistle) && !(whistle && (kickT > 0 || tackleT > 0 || stunT > 0))) {
      const rc = this._react;
      rc.t += step;
      if (speed > 1.2) this._locomotion(P, speed, vf, vs, step, state, anim);
      else this._idlePose(P, step, Infinity, null);
      this._dejectedPose(act, rc.kind, clk);
      let w = smoothstep(rc.delay, rc.delay + 0.4, rc.t);
      if (rc.kind === 'shrug') w *= 1 - smoothstep(rc.delay + 0.9, rc.delay + 1.4, rc.t); // a short one
      blendPose(P, act, w * (speed > 1.2 && rc.kind !== 'head' ? 0.35 : 1));
      layers = speed > 1.2;
    } else if (gkPose === 'set' || gkPose === 'block') {
      this._gkSetPose(P, gkPose, speed, vs, step);
      lookW = 0.8;
      lookLim = 1.0;
    } else if (state.jockey && vf < 6.5) {
      this._jockeyPose(P, speed, vs, step);
      lookW = 1;
      lookLim = 0.9;
    } else if (speed > 0.45 || ((anim === 'run' || anim === 'sprint') && speed > 0.1)) {
      this._locomotion(P, speed, vf, vs, step, state, anim);
      lookW = hasBall ? 0.15 : 0.75;
      lookLim = T.HEAD_LOOK_RUN;
    } else {
      this._idlePose(P, step, ballDist, phase);
      idling = true;
      lookW = 1;
    }
    if (!idling) {
      this._idleT = 0;
      this._fidget = null;
    }
    if (gkPose === 'hold' && hasBall && !diving) {
      // Cradling the ball after a catch
      P.armL = -1.35;
      P.armR = -1.35;
      P.sprL = -0.14;
      P.sprR = 0.14;
      P.twist = 0;
    }

    // ---- Layers
    if (layers) {
      // Shot charge wind-up: plant, draw the striking leg back, opposite arm out
      const c = state.isControlled && hasBall ? clamp01(shotCharge) : 0;
      if (c > 0.02) {
        setPose(act, {
          legR: 0.45 + 0.65 * c,
          legL: -0.12,
          armL: -0.45 - 0.75 * c,
          sprL: 0.45 + 0.3 * c,
          armR: 0.3 + 0.45 * c,
          sprR: -0.3 - 0.3 * c,
          twist: 0.18 + 0.3 * c,
          pitch: -0.04 - 0.08 * c,
          head: -0.1,
        });
        if (this.leftFooted) mirrorPose(act);
        blendPose(P, act, smoothstep(0.02, 0.3, c) * 0.9);
      }
      // Lean into curves (yaw rate x speed) and let the head lead the turn
      const turnK = smoothstep(3.5, 8, speed);
      P.roll += THREE.MathUtils.clamp(-this._turnRate * speed * T.TURN_LEAN_K, -T.TURN_LEAN_MAX, T.TURN_LEAN_MAX) * turnK;
      P.head += THREE.MathUtils.clamp(this._turnRate * 0.07, -0.45, 0.45) * turnK;
      // Lean into acceleration, back when braking
      if (live) P.pitch += THREE.MathUtils.clamp(this._accel * T.ACCEL_LEAN_K, -0.16, 0.12);
      // Hard stop: plant the lead boot, arms out
      if (live && this._accel < -T.BRAKE_DECEL && speed < 7 && speed > 0.3 && this._peakSpeed > 5.5 && this._brakeT <= 0) {
        this._brakeT = 0.32;
      }
      if (this._brakeT > 0) {
        this._brakeT -= step;
        setPose(act, { legR: -0.62, legL: 0.34, pitch: -0.2, armL: -0.6, sprL: 0.55, armR: -0.5, sprR: -0.5, twist: 0.1 });
        if (this.leftFooted) mirrorPose(act);
        blendPose(P, act, smoothstep(0, 0.14, this._brakeT) * 0.85);
      }
      // Explosive first step out of a standstill
      if (live && this._prevSpeed < 1.5 && speed >= 1.5 && this._accel > 10) this._burstT = 0.26;
      if (this._burstT > 0) {
        this._burstT -= step;
        const w = Math.sin(clamp01(this._burstT / 0.26) * Math.PI);
        P.pitch += 0.12 * w;
        P.armL -= 0.5 * w;
        P.armR += 0.4 * w;
      }
      // Watch the ball
      if (lookW > 0 && ballPos) {
        const rel = THREE.MathUtils.clamp(ballRel, -lookLim, lookLim);
        P.head += (rel - P.head) * lookW;
      }
    } else {
      this._brakeT = 0;
      this._burstT = 0;
    }

    // ---- Action timelines (blend over the base pose)
    let actW = 0;
    if (this._stun) actW = this._runStun(P, step, speed);
    if (this._tackle) actW = Math.max(actW, this._runTimeline(P, this._tackle, TACKLES[this._tackle.kind], step));
    if (this._kick) actW = Math.max(actW, this._runTimeline(P, this._kick, KICKS[this._kick.kind], step));
    if (state.skillMove && !this._kick && !this._stun) actW = Math.max(actW, this._runSkill(P, state.skillMove));
    if (this._gkUp) {
      const g = this._gkUp;
      g.t += step;
      if (g.t >= 0.44 || diving) {
        this._gkUp = null;
      } else {
        sampleKeys(act, g.keys, g.t);
        const w = 1 - smoothstep(0.2, 0.44, g.t);
        blendPose(P, act, w);
        actW = Math.max(actW, w);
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
        P.armL += (-2.92 - P.armL) * w;
        P.armR += (-2.92 - P.armR) * w;
        P.sprL += (-0.34 - P.sprL) * w;
        P.sprR += (0.34 - P.sprR) * w;
        P.head += (Math.sin(g.t * 4.5) * 0.35 - P.head) * w;
        P.pitch -= 0.06 * w;
        P.twist *= 1 - w;
      }
    }

    // ---- Smooth toward the target and apply
    const r = actW > 0.3 ? Math.max(rate, T.ACTION_RATE) : rate;
    const a = 1 - Math.exp(-r * step);
    this.curLegL += (P.legL - this.curLegL) * a;
    this.curLegR += (P.legR - this.curLegR) * a;
    this.curArmL += (P.armL - this.curArmL) * a;
    this.curArmR += (P.armR - this.curArmR) * a;
    this.curArmSpreadL += (P.sprL - this.curArmSpreadL) * a;
    this.curArmSpreadR += (P.sprR - this.curArmSpreadR) * a;
    this.curBodyY += (P.lift - this.curBodyY) * a;
    this.curBodyPitch += (P.pitch - this.curBodyPitch) * a;
    this.curBodyRoll += (P.roll - this.curBodyRoll) * a;
    this.curHeadYaw += (P.head - this.curHeadYaw) * a;
    this.curTwist += (P.twist - this.curTwist) * a;
    this.curLock += (P.lock - this.curLock) * (1 - Math.exp(-Math.max(14, r) * step));
    this.curSpin = P.spin; // pirouettes wrap through 2*PI: never smoothed

    const lockLift = groundLift(this.curLegL, this.curLegR, this.curBodyPitch, this.curBodyRoll);
    const bodyY = this.curBodyY + lockLift * this.curLock;

    const sign = this.limbSwingSign;
    const n = this.nodes;
    if (n.legL) n.legL.rotation.x = this.curLegL * sign;
    if (n.legR) n.legR.rotation.x = this.curLegR * sign;
    if (n.armL) {
      n.armL.rotation.x = this.curArmL * sign;
      n.armL.rotation.z = this.curArmSpreadL * sign;
    }
    if (n.armR) {
      n.armR.rotation.x = this.curArmR * sign;
      n.armR.rotation.z = this.curArmSpreadR * sign;
    }
    if (n.torso) n.torso.rotation.y = this.curTwist;
    // The head sits on the torso: counter the twist so it keeps looking where we want
    if (n.head) n.head.rotation.y = this.curHeadYaw - (n.torso ? this.curTwist : 0);

    this.bodyPivot.position.y = bodyY;
    this.bodyPivot.rotation.x = this.curBodyPitch;
    this.bodyPivot.rotation.z = this.curBodyRoll;
    this.bodyPivot.rotation.y = this.curSpin;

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

  _startKick(match) {
    const ball = match?.ball;
    let kind = 'pass';
    let power = 0.5;
    if (ball?.vel) {
      const hs = Math.hypot(ball.vel.x, ball.vel.z);
      const vy = ball.vel.y;
      if (this.isGK && this._wasHolding) kind = vy > 5 ? 'punt' : 'throw';
      else if (this.isGK && !ball.shotInFlight && (ball.pos?.y ?? 0) > 1.5) kind = 'punch';
      else if (ball.shotInFlight) {
        kind = vy > 6 ? 'lob' : 'shot';
        power = clamp01((hs - 18) / 26);
      } else if (vy > 5) {
        kind = hs > 21 ? 'clear' : 'lob';
        power = 0.8;
      } else {
        power = clamp01((hs - 14) / 20);
      }
      if (ball.shotInFlight) this._shotWatchT = 0;
    }
    const gkKind = kind === 'throw' || kind === 'punch';
    this._kick = { kind, power, t: 0, mirror: !gkKind && this.leftFooted };
    this._tackle = null;
    this._fidget = null;
  }

  _startTackle(state) {
    const kind = state.tackleKind === 'poke' ? 'poke' : 'slide';
    this._tackle = { kind, t: 0, power: 1, mirror: kind === 'slide' ? Math.random() < 0.3 : this.leftFooted };
    this._kick = null;
    this._fidget = null;
  }

  _startStun() {
    const T = ANIM_TUNING;
    let kind = 'stumble';
    if (!this._tackle) {
      const r = Math.random() * (T.STUN_SPIN + T.STUN_FALL + T.STUN_STUMBLE);
      kind = r < T.STUN_SPIN ? 'spin' : r < T.STUN_SPIN + T.STUN_FALL ? 'fall' : 'stumble';
    }
    const dur = kind === 'spin' ? 0.95 : kind === 'fall' ? 1.1 : 0.75;
    this._stun = { kind, t: 0, dur, dir: Math.random() < 0.5 ? -1 : 1, mirror: Math.random() < 0.5 };
    this._tackle = null;
    this._kick = null;
    this._fidget = null;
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
    if (tl.kind === 'shot' || tl.kind === 'clear') {
      const p = tl.kind === 'clear' ? 0.8 : tl.power;
      act.legR *= 0.8 + 0.28 * p;
      act.lift *= 0.55 + 0.6 * p;
      act.twist *= 0.8 + 0.3 * p;
    } else if (tl.kind === 'pass') {
      act.legR *= 0.85 + 0.25 * tl.power;
    }
    if (tl.mirror) mirrorPose(act);
    const w = 1 - smoothstep(def.fade, def.dur, tl.t);
    blendPose(P, act, w);
    return w;
  }

  /** Skill move pose from the engine's { kind, t, dur, side } (time-driven by the engine, no own clock). */
  _runSkill(P, sm) {
    const def = SKILLS[sm.kind];
    if (!def) return 0;
    const t = Math.max(0, Number(sm.t) || 0);
    const dur = Number(sm.dur) || def.keys[def.keys.length - 1].t;
    if (t >= dur) return 0;
    const act = this._anim.act;
    sampleKeys(act, def.keys, t);
    if (def.spin) {
      // full turn toward the move side; ends exactly on 2*PI (= 0) before the fade starts
      const u = clamp01((t - def.spin.from) / (def.spin.to - def.spin.from));
      act.spin = u >= 1 ? 0 : EASE.io(u) * Math.PI * 2;
    }
    if ((sm.side || 1) < 0) mirrorPose(act);
    const w = smoothstep(0, 0.05, t) * (1 - smoothstep(def.fade, dur, t));
    blendPose(P, act, w);
    return w;
  }

  /** Losing the ball: pirouette, pratfall or stumble, comic LEGO flailing, then back up. */
  _runStun(P, step, speed) {
    const s = this._stun;
    // Already running off again: get up quicker
    s.t += step * (s.t > 0.45 && speed > 3 ? 2.2 : 1);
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
    blendPose(P, o, w);
    return w;
  }

  _locomotion(P, speed, vf, vs, step, state, anim) {
    const T = ANIM_TUNING;
    const sprinting = anim === 'sprint' || speed > T.SPRINT_SPEED;
    this._sprintW += ((sprinting ? 1 : 0) - this._sprintW) * (1 - Math.exp(-5 * step));
    const sw = this._sprintW;
    const back = speed > 0.6 && vf < -0.35 * speed ? -1 : 1; // backpedal
    const strafe = speed > 0.3 ? clamp01(Math.abs(vs) / speed) : 0;
    const cadence = Math.min(T.CADENCE_MAX, T.CADENCE_BASE + speed * T.CADENCE_PER_SPEED);
    this.stridePhase += step * cadence * back;
    const s = Math.sin(this.stridePhase);
    const sh = Math.sign(s) * Math.pow(Math.abs(s), 0.72); // snappier: more time near the extremes
    const sp01 = clamp01(speed / 9);
    const amp = Math.max(0.22, sp01) * (1 + (T.SPRINT_LEG_BOOST - 1) * sw) * (1 - 0.4 * strafe);

    P.legL = sh * T.LEG_AMP * amp;
    P.legR = -P.legL;
    // the swing-through reaches further than the push-off when sprinting
    const reach = 1 + 0.18 * sw;
    if (P.legL < 0) P.legL *= reach;
    if (P.legR < 0) P.legR *= reach;
    const armAmp = T.ARM_AMP * amp * (1 + (T.SPRINT_ARM_BOOST - 1) * sw);
    P.armL = -0.2 - 0.12 * sw - sh * armAmp;
    P.armR = -0.2 - 0.12 * sw + sh * armAmp;
    P.sprL = 0.1 + 0.14 * sw;
    P.sprR = -P.sprL;
    P.pitch = sp01 * (T.RUN_LEAN + (T.SPRINT_LEAN - T.RUN_LEAN) * sw) * (back < 0 ? -0.5 : 1) * (1 - 0.6 * strafe);
    P.lock = T.RUN_LOCK;
    P.lift = Math.abs(sh) * T.RUN_BOB * amp;
    P.twist = -sh * 0.13 * amp; // shoulders counter the hips
    P.roll = s * 0.035 * amp - THREE.MathUtils.clamp(vs * 0.022, -0.14, 0.14);
    P.head = 0;

    // Dribbling: the strong foot pokes the ball once per stride as it swings through
    if (state.hasBall && !this.isGK && speed > 1.5) {
      const strong = this.leftFooted ? -s : s;
      const pulse = Math.pow(Math.max(0, strong), 8);
      const poke = T.DRIBBLE_TOUCH * pulse * smoothstep(1.5, 5, speed);
      if (this.leftFooted) P.legL -= poke;
      else P.legR -= poke;
      P.pitch += 0.05 * pulse;
      P.sprL += 0.08;
      P.sprR -= 0.08;
    }
  }

  /** Contain / jockey: low, side-on shuffle, arms out, eyes on the carrier. */
  _jockeyPose(P, speed, vs, step) {
    const mv = clamp01(speed / 4);
    if (speed > 0.4) this._shuffle += step * (7 + speed * 2.4);
    const s = Math.sin(this._shuffle);
    const a = 0.26 * mv;
    P.legL = -0.3 + s * a;
    P.legR = 0.24 - s * a;
    P.pitch = 0.2;
    P.lift = Math.abs(s) * 0.07 * mv + (1 - mv) * 0.02 * Math.abs(Math.sin(this._clock * 7));
    P.armL = -0.5 + s * 0.08 * mv;
    P.armR = -0.5 - s * 0.08 * mv;
    P.sprL = 0.62;
    P.sprR = -0.62;
    P.roll = s * 0.05 * mv - THREE.MathUtils.clamp(vs * 0.035, -0.18, 0.18);
  }

  _gkSetPose(P, gkPose, speed, vs, step) {
    const block = gkPose === 'block';
    const spread = block ? 0.95 : 0.62;
    P.legL = -0.3;
    P.legR = 0.3;
    P.pitch = 0.2;
    P.armL = block ? -0.95 : -0.72;
    P.armR = P.armL;
    P.sprL = spread;
    P.sprR = -spread;
    if (speed > 0.6) {
      // set-shuffle across the goal
      this._shuffle += step * (9 + speed * 2);
      const s = Math.sin(this._shuffle);
      const mv = clamp01(speed / 4);
      P.legL += s * 0.22 * mv;
      P.legR -= s * 0.22 * mv;
      P.lift = Math.abs(s) * 0.06 * mv;
      P.roll = -THREE.MathUtils.clamp(vs * 0.03, -0.15, 0.15);
    } else {
      P.lift = 0.012 * Math.sin(this._clock * 11); // tense on the toes
    }
  }

  _divePose(P, state, diveDir, gkPose, step) {
    if (gkPose === 'smother') {
      // Spread at the attacker's feet: thrown forward, arms out low
      P.lift = 0.12;
      P.pitch = 1.32;
      P.armL = -2.7;
      P.armR = -2.7;
      P.sprL = 0.55;
      P.sprR = -0.55;
      P.legL = 0.25;
      P.legR = 0.1;
      P.lock = 0;
      return true;
    }
    const dir = Math.sign(diveDir || 1);
    // Roll toward the dive side: positive roll tips the head toward world (-cos(rotY), sin(rotY)) on XZ
    const s = Math.sin(this.curYaw);
    const rollSign = Math.abs(s) > 0.2 ? Math.sign(s * dir) : attackDir(this.team) > 0 ? dir : -dir;
    const lying = gkPose === 'down';
    // Engine stretch angle (rad from vertical) ramps over the first part of the dive
    const theta = lying ? 1.5 : Math.max(0.7, state.gkDiveTheta || 1.25);
    const prog = lying ? 1 : Math.min(1, (state.gkDiveElapsed || 0) / 0.3);
    P.roll = rollSign * theta * (0.35 + 0.65 * prog);
    P.lift = lying ? 0.08 : 0.12 + (state.gkDiveLift || 0) * prog;
    P.pitch = 0.08;
    // Fully stretched: both gloves leading past the head toward the ball, legs scissoring
    P.armL = -2.95;
    P.armR = -2.95;
    P.sprL = 0.12;
    P.sprR = -0.12;
    P.legL = 0.22 + (lying ? 0 : Math.sin(this._clock * 17) * 0.14 * prog);
    P.legR = -0.18 - (lying ? 0 : Math.sin(this._clock * 17) * 0.14 * prog);
    P.lock = 0;
    if (lying && this._thudT >= 0) {
      // Landing thud: a little bounce off the turf, gloves slapping down
      this._thudT += step;
      const tt = this._thudT;
      if (tt < 0.3) {
        const b = Math.sin((tt / 0.3) * Math.PI) * Math.exp(-tt * 4);
        P.lift += 0.13 * b;
        P.armL += 0.45 * b;
        P.armR += 0.35 * b;
        P.legL -= 0.3 * b;
        P.legR += 0.25 * b;
      } else {
        this._thudT = -1;
      }
    }
    return !lying;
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
    const breath = Math.sin(clk * 2.5 + sd);
    P.armL = -0.12 + breath * 0.035;
    P.armR = -0.12 - breath * 0.035;
    P.sprL = this.isGK ? 0.22 : 0.09;
    P.sprR = -P.sprL;
    P.lift = breath * 0.012;
    const shift = Math.sin(clk * 0.8 + sd);
    P.roll = shift * 0.022; // weight shifting foot to foot
    P.legL = shift * 0.025;
    P.legR = -shift * 0.025;

    // Keeper on his toes when the ball is coming his way
    const ready = this.isGK && phase === 'playing' && ballDist < 24;
    this._gkReadyW += ((ready ? 1 : 0) - this._gkReadyW) * (1 - Math.exp(-5 * step));
    const gw = this._gkReadyW;
    if (gw > 0.01) {
      P.legL += (-0.24 - P.legL) * gw;
      P.legR += (0.24 - P.legR) * gw;
      P.pitch += 0.14 * gw;
      P.armL += (-0.62 - P.armL) * gw;
      P.armR += (-0.62 - P.armR) * gw;
      P.sprL += (0.55 - P.sprL) * gw;
      P.sprR += (-0.55 - P.sprR) * gw;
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
    this.passRingMesh.geometry.dispose();
    this.passRingMat.dispose();
    this.teamRingMesh.geometry.dispose();
    this.teamRingMat.dispose();
    this.nametagTex.dispose();
    this.nametagMat.dispose();
    for (const m of this.ownedMaterials) {
      m?.dispose?.();
    }
    this.ownedMaterials.length = 0;
  }
}

export class PlayerMeshFactory {
  constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = maxAnisotropy;
    this.texLoader = new THREE.TextureLoader();
    this.texCache = new Map();

    this.baseMinifig = null;
    this.hairLibrary = new Map();
    this.defaultHairName = null;

    this.manifest = null;
    this.gkManifest = null;
    this.shadowTex = createSoftShadowTex();

    this.scaleFactor = 58.0;
    this.soleOffsetY = 0;
    this.modelFacingYawOffset = 0;
    this.limbSwingSign = 1;
  }

  async init(gltfLoader, manifest, gkManifest = null) {
    this.manifest = manifest || {};
    this.gkManifest = gkManifest || null;

    const minifigPath =
      manifest?.paths?.minifigBase ||
      manifest?.paths?.minifig ||
      manifest?.minifig?.path ||
      `${import.meta.env.BASE_URL}assets/minifig-base.glb`;
    const hairsPath =
      manifest?.paths?.hairs ||
      manifest?.hairs?.path ||
      `${import.meta.env.BASE_URL}assets/hairs.glb`;

    // Determine facing offset so local +Z is ALWAYS player's forward facing direction
    const facing = String(
      manifest?.minifig?.facingAxis ||
        manifest?.minifig?.facing ||
        manifest?.minifigFacing ||
        '+Z'
    )
      .trim()
      .toUpperCase();

    if (facing === '+Z' || facing === 'Z') {
      this.modelFacingYawOffset = 0;
      this.limbSwingSign = 1;
    } else if (facing === '-Z') {
      this.modelFacingYawOffset = Math.PI;
      this.limbSwingSign = -1;
    } else if (facing === '+X' || facing === 'X') {
      this.modelFacingYawOffset = -Math.PI / 2;
      this.limbSwingSign = 1;
    } else if (facing === '-X') {
      this.modelFacingYawOffset = Math.PI / 2;
      this.limbSwingSign = -1;
    }

    // Load minifig-base.glb and hairs.glb in parallel
    const [minifigRes, hairsRes] = await Promise.allSettled([
      gltfLoader.loadAsync(minifigPath),
      gltfLoader.loadAsync(hairsPath),
    ]);

    if (minifigRes.status === 'fulfilled') {
      this.baseMinifig = minifigRes.value.scene;
      this.baseMinifig.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(this.baseMinifig);
      const size = new THREE.Vector3();
      box.getSize(size);

      if (Number.isFinite(manifest?.minifig?.scaleToGame235) && manifest.minifig.scaleToGame235 > 0) {
        this.scaleFactor = manifest.minifig.scaleToGame235;
      } else {
        const measuredH =
          manifest?.minifig?.height ||
          manifest?.minifigHeight ||
          (size.y > 0.001 ? size.y : 0.0396);
        this.scaleFactor = TARGET_MINIFIG_HEIGHT / measuredH;
      }
      this.soleOffsetY = -box.min.y * this.scaleFactor;
    } else {
      console.warn('[PlayerMeshFactory] Failed to load minifig-base.glb, using fallback rig:', minifigRes.reason);
      this.baseMinifig = buildFallbackMinifigRig();
      this.scaleFactor = TARGET_MINIFIG_HEIGHT / 0.0396;
      this.soleOffsetY = 0;
    }

    if (hairsRes.status === 'fulfilled') {
      const hairScene = hairsRes.value.scene;
      hairScene.updateMatrixWorld(true);
      hairScene.children.forEach((child) => {
        const key = (child.name || '').trim();
        if (key) {
          this.hairLibrary.set(key, child);
          this.hairLibrary.set(key.toLowerCase(), child);
          if (!this.defaultHairName) this.defaultHairName = key;
        }
      });
      if (this.hairLibrary.size === 0) {
        hairScene.traverse((node) => {
          if (node !== hairScene && (node.isMesh || node.children.length > 0) && node.name) {
            const k = node.name.trim();
            if (!this.hairLibrary.has(k)) {
              this.hairLibrary.set(k, node);
              this.hairLibrary.set(k.toLowerCase(), node);
              if (!this.defaultHairName) this.defaultHairName = k;
            }
          }
        });
      }
    } else {
      console.warn('[PlayerMeshFactory] Failed to load hairs.glb:', hairsRes.reason);
    }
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
    // CRITICAL for Blender glTF UVs: glTF uses flipY = false!
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.wrapS = wrapRepeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.texCache.set(cacheKey, tex);
    return tex;
  }

  _findNode(root, candidates) {
    const lowerSet = candidates.map((c) => c.toLowerCase());
    let exactMatch = null;
    let partialMatch = null;
    root.traverse((n) => {
      if (exactMatch) return;
      const ln = (n.name || '').toLowerCase();
      for (const c of lowerSet) {
        if (ln === c) {
          exactMatch = n;
          return;
        }
        if (!partialMatch && ln.includes(c)) {
          partialMatch = n;
        }
      }
    });
    return exactMatch || partialMatch;
  }

  createPlayerVisual({ id, team, slot, isGK, playerData }) {
    const clone = this.baseMinifig.clone(true);
    clone.scale.setScalar(this.scaleFactor);
    clone.position.y = this.soleOffsetY;

    const isGkKit = Boolean(isGK || slot === 0 || playerData?.pos === 'Bramkarze');
    const kit = isGkKit ? 'gk' : team === 'blue' ? 'blue' : 'red';
    const ext = isGkKit
      ? (this.gkManifest?.texExt || this.gkManifest?.ext || 'png').replace(/^\./, '')
      : this._getTextureExt();
    const faceExt = this._getTextureExt();

    const kitDir = this._getTexBaseDir(kit);
    const faceDir = this._getTexBaseDir('red');

    const skinKey = playerData?.skin || 'light_nougat';
    const skinHex = playerData?.skinHex || SKIN_HEX_FALLBACK[skinKey] || '#F2C89E';
    const hairHex = playerData?.hairHex || '#2A1810';
    const baseHex = isGkKit
      ? this.gkManifest?.baseHex || this.manifest?.kits?.gk?.jerseyHex || KIT_BASE_HEX.gk
      : this.manifest?.kits?.[kit]?.jerseyHex || KIT_BASE_HEX[kit];
    const gloveHex =
      this.gkManifest?.gloveHex || this.manifest?.kits?.gk?.gloveHex || GK_GLOVE_HEX;
    const texKey = getTexKey(playerData);

    // Cached textures
    const texFace = this._loadTexture(`${faceDir}/face_${texKey}.${faceExt}`, true);
    const texTorsoFront = this._loadTexture(`${kitDir}/torso_front_${skinKey}.${ext}`, false);
    const texTorsoBack = this._loadTexture(`${kitDir}/torso_back_${texKey}.${ext}`, false);
    const texLegsFront = this._loadTexture(`${kitDir}/legs_front_${texKey}.${ext}`, false);
    const texLegsBack = this._loadTexture(`${kitDir}/legs_back_${skinKey}.${ext}`, false);
    const texSleeveL = this._loadTexture(`${kitDir}/sleeve_left.${ext}`, true);
    const texSleeveR = this._loadTexture(`${kitDir}/sleeve_right.${ext}`, true);

    const ownedMaterials = [];
    const makeAbsMat = (hex, roughness = 0.22, metalness = 0.03) => {
      const m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        roughness,
        metalness,
      });
      ownedMaterials.push(m);
      return m;
    };
    const makePrintMat = (tex, roughness = 0.2) => {
      const m = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xffffff,
        roughness,
        metalness: 0.02,
      });
      ownedMaterials.push(m);
      return m;
    };

    const matSkin = makeAbsMat(skinHex, 0.24);
    const matHand = isGkKit ? makeAbsMat(gloveHex, 0.34, 0.06) : matSkin;
    const matJerseyBase = makeAbsMat(baseHex, 0.2);
    const matPoloWhite = makeAbsMat('#F4F6F9', 0.22);
    const matFace = makePrintMat(texFace, 0.22);
    const matTorsoFront = makePrintMat(texTorsoFront, 0.2);
    const matTorsoBack = makePrintMat(texTorsoBack, 0.2);
    const matLegsFront = makePrintMat(texLegsFront, 0.2);
    const matLegsBack = makePrintMat(texLegsBack, 0.2);
    const matSleeveL = makePrintMat(texSleeveL, 0.2);
    const matSleeveR = makePrintMat(texSleeveR, 0.2);

    // Exact material-slot lookup table matching minifig-base.glb & manifest.json!
    const byMatName = {
      mat_legs_front: matLegsFront,
      mat_legs_back: matLegsBack,
      mat_torso_base: matJerseyBase,
      mat_torso_front: matTorsoFront,
      mat_torso_back: matTorsoBack,
      mat_sleeve_left: matSleeveL,
      mat_sleeve_right: matSleeveR,
      mat_skin: matSkin,
      mat_head_face: matFace,
      mat_hand: matHand,
      mat_polo_collar: matPoloWhite,
    };

    // Locate articulated rig nodes
    const nodeHips = this._findNode(clone, ['Hips', 'Minifig_Hips']);
    const nodeLegL = this._findNode(clone, ['Leg_L', 'Minifig_Leg_Left', 'Leg_Left']);
    const nodeLegR = this._findNode(clone, ['Leg_R', 'Minifig_Leg_Right', 'Leg_Right']);
    const nodeTorso = this._findNode(clone, ['Torso', 'Minifig_Torso']);
    const nodePolo = this._findNode(clone, ['PoloCollar', 'Minifig_Polo_Collar', 'Polo_Collar']);
    const nodeArmL = this._findNode(clone, ['Arm_L', 'Minifig_Arm_Left', 'Arm_Left']);
    const nodeArmR = this._findNode(clone, ['Arm_R', 'Minifig_Arm_Right', 'Arm_Right']);
    const nodeHandL = this._findNode(clone, ['Hand_L', 'Minifig_Hand_Left', 'Hand_Left']);
    const nodeHandR = this._findNode(clone, ['Hand_R', 'Minifig_Hand_Right', 'Hand_Right']);
    const nodeHead = this._findNode(clone, ['Head', 'Minifig_Head']);

    // Show 3D PoloCollar ONLY on Blue outfield kit (never Red or Pink GK!)
    if (nodePolo) {
      nodePolo.visible = !isGkKit && team === 'blue';
    }

    // Single exact material-slot assignment pass across all glTF primitives!
    const resolveMaterial = (origMat, meshName) => {
      const mname = (origMat?.name || '').toLowerCase();
      if (byMatName[mname]) return byMatName[mname];

      const nlow = (meshName || '').toLowerCase();
      if (mname.includes('head_face') || mname.includes('face')) return matFace;
      if (mname.includes('torso_front')) return matTorsoFront;
      if (mname.includes('torso_back')) return matTorsoBack;
      if (mname.includes('torso_base')) return matJerseyBase;
      if (mname.includes('legs_front')) return matLegsFront;
      if (mname.includes('legs_back')) return matLegsBack;
      if (mname.includes('sleeve_left')) return matSleeveL;
      if (mname.includes('sleeve_right')) return matSleeveR;
      if (mname.includes('polo')) return matPoloWhite;
      if (mname.includes('hand') || nlow.includes('hand')) return matHand;
      if (mname.includes('skin') || nlow.includes('neck') || nlow.includes('head')) return matSkin;
      if (nlow.includes('leg') || nlow.includes('hip')) return matLegsFront;
      return matJerseyBase;
    };

    clone.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      if (Array.isArray(child.material)) {
        child.material = child.material.map((m) => resolveMaterial(m, child.name));
      } else {
        child.material = resolveMaterial(child.material, child.name);
      }
    });

    // Attach sculpted 3D LEGO hairpiece directly to Head node in Head_local space!
    if (nodeHead && this.hairLibrary.size > 0) {
      const styleKey = playerData?.hairStyle || this.defaultHairName;
      const hairTemplate =
        this.hairLibrary.get(styleKey) ||
        this.hairLibrary.get((styleKey || '').toLowerCase()) ||
        this.hairLibrary.get(this.defaultHairName);

      if (hairTemplate) {
        const hairClone = hairTemplate.clone(true);
        hairClone.position.set(0, 0, 0);
        hairClone.rotation.set(0, 0, 0);
        hairClone.scale.set(1, 1, 1);

        const matHair = makeAbsMat(hairHex, 0.34, 0.02);
        hairClone.traverse((c) => {
          if (c.isMesh) {
            c.material = matHair;
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        nodeHead.add(hairClone);
      }
    }

    const visual = new LegoPlayerVisual({
      id,
      team,
      slot,
      isGK,
      playerData,
      modelRoot: clone,
      rigNodes: {
        hips: nodeHips,
        legL: nodeLegL,
        legR: nodeLegR,
        torso: nodeTorso,
        polo: nodePolo,
        armL: nodeArmL,
        armR: nodeArmR,
        handL: nodeHandL,
        handR: nodeHandR,
        head: nodeHead,
      },
      modelFacingYawOffset: this.modelFacingYawOffset,
      limbSwingSign: this.limbSwingSign,
      shadowTex: this.shadowTex,
    });
    visual.ownedMaterials = ownedMaterials;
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
  }
}
