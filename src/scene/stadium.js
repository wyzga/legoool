import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { StadiumCrowd, createFanLook } from './crowd.js';
import { MATCH_CAMERA_SIDE } from './camera.js';
import { SECTOR_LAMPS, applyStandGrade, buildSectorLamps } from './sectorLamps.js';
import { applyBrickCorners, trimCornerCores } from './brickCorners.js';
import { buildSkyboxes } from './skyboxes.js';
import { buildWheelDeck } from './wheelchairs.js';
import { PITCH_TURF, PITCH_DAY, PITCH_NIGHT, PITCH_RAIN, createBrickPitchMaterial } from './brickPitch.js';
import { LedBoards } from './ledBoards.js';
import { CornerFlags } from './cornerFlags.js';
import { LOW_END, SOFTWARE_GPU } from './perfTier.js';
import { Surroundings } from './surroundings.js';
import { TrainingGround } from './trainingGround.js';
import { OldReymonta, oldReymontaSeats, createOldFanLook } from './oldReymonta.js';
import { Park1932, parkSeats, createParkFanLook } from './park1932.js';
import { Reymonta1998, reymonta1998Seats, reymontaYear } from './reymonta1998.js';
import { isParkVenue } from '../game/retroEra.js';
import { TEAM_IDENTITY } from '../game/teamIdentity.js';
import { t, isEn } from '../i18n.js';
import { RIVAL_GOAL_SILENCE, SILENCE_TOTAL, isRivalGoalSilence } from '../game/rivalGoalSilence.js';
import { drawGoalLineBoard } from '../ui/goalLineDraw.js';

const PITCH_LEN = 60;
const PITCH_WID = 38;
const HALF_X = PITCH_LEN / 2; // 30
const HALF_Z = PITCH_WID / 2; // 19
const GOAL_HALF_W = 3.8;
const GOAL_H = 3.0;
const GOAL_DEPTH = 2.4;
const NET_RIPPLE_SEC = 4.6; // a goal's net ripple (AnimatedGoal.update): the pocket, then a slow billow dying away
// The ball against the nets (AnimatedGoal.trackBall): any net gives where the ball really meets it, from
// inside (a goal: back, side or roof net) or from outside (a shot into the side netting, a ball dropping
// on the roof of the net).
export const NET_TOUCH = {
  TOL: 0.08, // the ball counts as on the net within its radius + this
  MIN_SPEED: 1.3, // slower into the net than this (u/s): no wave (a ball lying against it)
  MAIN_SPEED: 9, // from here on it is a full hit (deep pocket + the ring running out), below a soft dent
  GAIN_BASE: 0.12, // gain = GAIN_BASE + speed / GAIN_PER_SPEED, at most GAIN_MAX (1 = an ordinary goal)
  GAIN_PER_SPEED: 22,
  GAIN_MAX: 1.9,
  COOLDOWN: 0.3, // per net panel
  DENT_SEC: 2.4, // a soft dent's life
  MAX_DENTS: 3,
  WAIT_SEC: 0.6, // a goal waits this long for the ball to reach a net
  TELEPORT: 3, // a jump this long in one frame is a reset, not a movement
};

function createNightSkyDome() {
  const geo = new THREE.SphereGeometry(310, 40, 28);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.54, 0.44, -0.71).normalize() },
      // late-afternoon sky (dayLight.js): 0 = the night above, 1 = day; uSun: how much sun gets through
      uDay: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-0.72, 0.47, 0.51).normalize() },
      uSun: { value: 0 },
      uDusk: { value: 0 }, // ZACHÓD: 1 = the sunset's colours over the day's
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uMoonDir;
      uniform float uDay;
      uniform vec3 uSunDir;
      uniform float uSun;
      uniform float uDusk;
      varying vec3 vDir;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float dayHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float dayNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(dayHash(i), dayHash(i + vec2(1.0, 0.0)), f.x), mix(dayHash(i + vec2(0.0, 1.0)), dayHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      // Late afternoon: deep blue overhead, a pale warm haze at the horizon, gold round the low sun,
      // a few slow fair-weather clouds lit from the sun's side.
      vec3 daySky(vec3 d) {
        float h = clamp(d.y, -0.2, 1.0);
        float sd = max(dot(d, uSunDir), 0.0);
        vec3 sky = mix(vec3(0.80, 0.76, 0.70), vec3(0.36, 0.55, 0.88), smoothstep(-0.02, 0.26, h));
        sky = mix(sky, vec3(0.13, 0.30, 0.70), smoothstep(0.2, 0.9, h));
        sky = mix(vec3(0.42, 0.43, 0.42), sky, smoothstep(-0.1, 0.0, d.y));
        if (uDusk > 0.0) {
          // violet overhead, rose, then a band of orange along the horizon, hottest on the sun's side
          vec3 dusk = mix(vec3(0.95, 0.46, 0.24), vec3(0.62, 0.34, 0.46), smoothstep(0.0, 0.2, h));
          dusk = mix(dusk, vec3(0.2, 0.2, 0.46), smoothstep(0.14, 0.5, h));
          dusk = mix(dusk, vec3(0.06, 0.08, 0.25), smoothstep(0.45, 1.0, h));
          dusk *= 0.62 + 0.5 * pow(sd, 1.5);
          dusk = mix(vec3(0.17, 0.13, 0.15), dusk, smoothstep(-0.1, 0.0, d.y));
          sky = mix(sky, dusk, uDusk);
        }
        float low = 1.0 - 0.6 * smoothstep(0.0, 0.7, h);
        sky = mix(sky, vec3(1.0, 0.80, 0.52), pow(sd, 5.0) * 0.5 * low * uSun);
        if (d.y > 0.02) {
          vec2 uv = d.xz / (d.y + 0.22) * 1.15 + vec2(uTime * 0.006, uTime * 0.002);
          float n = dayNoise(uv) * 0.55 + dayNoise(uv * 2.1 + 5.3) * 0.3 + dayNoise(uv * 4.7 + 1.7) * 0.15;
          float c = smoothstep(0.56, 0.78, n) * smoothstep(0.02, 0.16, d.y);
          // lit side catches the gold, the far side stays a cool grey-white
          vec3 cc = mix(vec3(0.72, 0.76, 0.84), vec3(1.25, 1.05, 0.82), (0.25 + 0.75 * pow(sd, 2.0)) * uSun);
          cc = mix(cc, mix(vec3(0.36, 0.24, 0.4), vec3(1.35, 0.62, 0.38), 0.2 + 0.8 * sd * sd * uSun), uDusk);
          cc *= 0.82 + 0.3 * smoothstep(0.6, 0.9, n);
          sky = mix(sky, cc, c * 0.85);
        }
        // the sun: a wide glow, a tight corona, an HDR disc (bloom, streaks and flares start from it)
        sky += vec3(1.0, 0.72, 0.42) * pow(sd, 40.0) * 0.8 * uSun;
        sky += vec3(1.0, 0.85, 0.62) * pow(sd, 700.0) * 4.0 * uSun;
        sky += vec3(1.0, 0.92, 0.76) * smoothstep(0.99955, 0.99982, sd) * 30.0 * uSun;
        return sky;
      }

      void main() {
        vec3 d = normalize(vDir);
        if (uDay > 0.5) {
          gl_FragColor = vec4(daySky(d), 1.0);
          return;
        }
        float h = clamp(d.y, -0.2, 1.0);

        // Deep Kraków night sky gradient with stadium horizon light-pollution glow
        vec3 colBelow   = vec3(0.012, 0.018, 0.036);
        vec3 colHorizon = vec3(0.055, 0.095, 0.195);
        vec3 colMid     = vec3(0.022, 0.044, 0.112);
        vec3 colZenith  = vec3(0.007, 0.014, 0.042);

        vec3 sky = mix(colBelow, colHorizon, smoothstep(-0.08, 0.06, h));
        sky = mix(sky, colMid, smoothstep(0.04, 0.34, h));
        sky = mix(sky, colZenith, smoothstep(0.28, 0.85, h));

        // Subtle warm-blue stadium bowl glow rising just above horizon
        float glowBand = exp(-pow(max(h, 0.0) * 5.8, 2.0)) * step(-0.04, h);
        sky += vec3(0.045, 0.065, 0.125) * glowBand;

        // Crisp procedural starry sky above horizon
        if (h > 0.04) {
          float starMask = smoothstep(0.04, 0.22, h);
          vec3 grid1 = floor(d * 210.0);
          float r1 = hash31(grid1);
          if (r1 > 0.9945) {
            float twinkle = 0.65 + 0.35 * sin(uTime * (1.8 + fract(r1 * 41.0) * 3.0) + r1 * 62.0);
            vec3 starTint = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.94, 0.82), fract(r1 * 17.3));
            sky += starTint * (0.55 + 0.55 * fract(r1 * 97.1)) * twinkle * starMask;
          }
          vec3 grid2 = floor(d * 125.0);
          float r2 = hash31(grid2 + 19.7);
          if (r2 > 0.9968) {
            float tw = 0.72 + 0.28 * sin(uTime * 1.4 + r2 * 91.0);
            sky += vec3(0.95, 0.97, 1.0) * 0.9 * tw * starMask;
          }
        }

        // Subtle moon disc + atmospheric halo
        float moonDot = max(dot(d, uMoonDir), 0.0);
        float moonDisc = smoothstep(0.99925, 0.99958, moonDot);
        float moonHalo = pow(moonDot, 110.0) * 0.38 + pow(moonDot, 16.0) * 0.075;
        sky += vec3(0.88, 0.93, 1.0) * moonDisc * 1.25;
        sky += vec3(0.45, 0.62, 0.95) * moonHalo;

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'NightSkyDome';
  mesh.renderOrder = -10;
  return mesh;
}

function createFloodlightConeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xcde2ff) },
      uOpacity: { value: 0.072 },
      uGain: { value: 1 }, // light show (lightShow.js): stronger shafts on strong devices, a swell on a goal
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uGain;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        // vUv.y = 1 at mast apex, 0 at wide bottom end
        float along = pow(max(vUv.y, 0.0), 1.65) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float edge = abs(dot(normalize(vNormalView), normalize(vViewPos)));
        float fresnel = pow(edge, 1.8);
        // clamp: an interpolated vUv.y a hair below 0 made pow() NaN, which poisons HDR targets (postfx)
        float alpha = clamp(along * fresnel * uOpacity * uGain, 0.0, 1.0);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

function createLampFlareTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(235, 246, 255, 0.88)');
  grad.addColorStop(0.45, 'rgba(180, 215, 255, 0.26)');
  grad.addColorStop(1.0, 'rgba(120, 175, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal anamorphic stadium flare streak
  const streak = ctx.createLinearGradient(0, cx, size, cx);
  streak.addColorStop(0, 'rgba(180, 220, 255, 0)');
  streak.addColorStop(0.5, 'rgba(245, 250, 255, 0.55)');
  streak.addColorStop(1, 'rgba(180, 220, 255, 0)');
  ctx.fillStyle = streak;
  ctx.fillRect(0, cx - 3, size, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Ultra 2.0's net: twisted cords drawn round (light along the middle, dark at the edges) with a knot at every
 * crossing. Same layout as createNetTexture (4 × 4 meshes), so a panel's own repeat stays as it is.
 */
function createThickNetTexture() {
  const cell = 128;
  const size = cell * 4;
  const r = 13; // half the cord (px): about twice the plain net's body once it is opaque and shaded
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  // transparent texels carry the cord's colour, or the mip levels get dark rims
  const cord = (g) => {
    g.addColorStop(0, '#a3adbd');
    g.addColorStop(0.28, '#eef2f8');
    g.addColorStop(0.46, '#ffffff');
    g.addColorStop(0.72, '#dbe1ea');
    g.addColorStop(1, '#8f99ab');
    return g;
  };
  for (const turn of [0, 1]) {
    for (let i = 0; i <= 4; i++) {
      ctx.save();
      if (turn) ctx.transform(0, 1, 1, 0, 0, 0);
      ctx.translate(i * cell, 0);
      ctx.fillStyle = cord(ctx.createLinearGradient(-r, 0, r, 0));
      ctx.fillRect(-r, 0, 2 * r, size);
      // the twist of the strands
      ctx.beginPath();
      ctx.rect(-r, 0, 2 * r, size);
      ctx.clip();
      ctx.strokeStyle = 'rgba(70, 80, 100, 0.38)';
      ctx.lineWidth = 3;
      for (let y = -32; y < size + 32; y += 16) {
        ctx.beginPath();
        ctx.moveTo(-r, y + 14);
        ctx.quadraticCurveTo(0, y + 9, r, y - 6);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  for (let x = 0; x <= 4; x++) {
    for (let y = 0; y <= 4; y++) {
      const g = ctx.createRadialGradient(x * cell - 4, y * cell - 6, 1, x * cell, y * cell, r * 1.65);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#e4e9f1');
      g.addColorStop(1, '#929cae');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x * cell, y * cell, r * 1.65, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 16;
  return tex;
}

function createNetTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(245, 248, 255, 0.88)';
  ctx.lineWidth = 5;
  const step = 32;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Subtle knot intersections
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  for (let x = 0; x <= size; x += step) {
    for (let y = 0; y <= size; y += step) {
      ctx.fillRect(x - 3, y - 3, 6, 6);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// PARK GIER 1932 (venue 'park1932'): a goal of its day - square timber posts and crossbar, iron brackets at the
// corners, thin wooden poles holding the net behind; built on the first use (AnimatedGoal.setWooden)
const WOOD_GOAL = Object.freeze({ post: 0.2, pole: 0.085, wood: 0x9c6b3d, pole_wood: 0x7a522e, iron: 0x34312e });
function buildWoodenGoalFrame(side) {
  const gx = side * HALF_X;
  const bx = side * (HALF_X + GOAL_DEPTH);
  const W = WOOD_GOAL;
  const parts = { wood: [], pole: [], iron: [] };
  const box = (list, w, h, d, x, y, z) => list.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const beam = (list, a, b, s) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const g = new THREE.BoxGeometry(s, dir.length(), s);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    g.applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    list.push(g);
  };
  const p = W.post;
  // the posts (to the crossbar's top) and the crossbar across them
  for (const z of [-GOAL_HALF_W, GOAL_HALF_W]) box(parts.wood, p, GOAL_H + p / 2, p, gx, (GOAL_H + p / 2) / 2, z);
  box(parts.wood, p, p, GOAL_HALF_W * 2 + p, gx, GOAL_H, 0);
  // iron brackets at the top corners, a band near the foot of each post
  for (const z of [-GOAL_HALF_W, GOAL_HALF_W]) {
    box(parts.iron, p + 0.03, 0.07, p * 2.2, gx, GOAL_H - p * 0.2, z - Math.sign(z) * p * 0.55);
    box(parts.iron, p + 0.03, 0.05, p + 0.03, gx, 0.32, z);
  }
  // the net's poles behind, as today's frame (so the nets hang the same)
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const z of [-GOAL_HALF_W, GOAL_HALF_W]) {
    beam(parts.pole, v(gx, GOAL_H, z), v(bx, GOAL_H * 0.92, z), W.pole);
    beam(parts.pole, v(bx, GOAL_H * 0.92, z), v(bx, 0.04, z), W.pole);
    beam(parts.pole, v(gx, 0.05, z), v(bx, 0.05, z), W.pole);
  }
  beam(parts.pole, v(bx, GOAL_H * 0.92, -GOAL_HALF_W), v(bx, GOAL_H * 0.92, GOAL_HALF_W), W.pole);
  beam(parts.pole, v(bx, 0.05, -GOAL_HALF_W), v(bx, 0.05, GOAL_HALF_W), W.pole);
  const group = new THREE.Group();
  group.name = 'Goal_Wooden_1932';
  const mats = {
    wood: new THREE.MeshStandardMaterial({ color: W.wood, roughness: 0.82, metalness: 0 }),
    pole: new THREE.MeshStandardMaterial({ color: W.pole_wood, roughness: 0.88, metalness: 0 }),
    iron: new THREE.MeshStandardMaterial({ color: W.iron, roughness: 0.55, metalness: 0.45 }),
  };
  for (const k of Object.keys(parts)) {
    const geo = mergeGeometries(parts[k], false);
    parts[k].forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(geo, mats[k]);
    mesh.castShadow = k === 'wood';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

class AnimatedGoal {
  /** Ultra 2.0: the net's thick round cords instead of the flat print (ultra2.js). */
  setThickNet(on) {
    if (Boolean(this.thickNet) === Boolean(on)) return;
    const thick = on ? createThickNetTexture() : null;
    for (const p of this.netPanels) {
      const m = p.mesh.material;
      if (on) {
        const map = thick.clone();
        map.repeat.copy(p.tex.repeat);
        map.needsUpdate = true;
        p.thin = { map: m.map, opacity: m.opacity, color: m.color.clone() };
        m.color.multiplyScalar(1.3); // (the shaded cords are darker than the flat print)
        m.map = map;
        m.opacity = 0.97;
      } else {
        m.map.dispose();
        m.map = p.thin.map;
        m.opacity = p.thin.opacity;
        m.color.copy(p.thin.color);
      }
    }
    if (thick) thick.dispose();
    this.thickNet = Boolean(on);
  }

  /** Bake the static frame meshes built so far into one mesh per material (+ shadow flag). */
  _mergeFrame() {
    const parts = this.group.children.filter((c) => c.isMesh);
    const groups = new Map();
    for (const m of parts) {
      const key = m.material.uuid + (m.castShadow ? '|s' : '') + (m.receiveShadow ? '|r' : '');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        m.updateMatrix();
        const g = m.geometry.clone().applyMatrix4(m.matrix);
        return g;
      });
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, list[0].material);
      mesh.castShadow = list[0].castShadow;
      mesh.receiveShadow = list[0].receiveShadow;
      mesh.matrixAutoUpdate = false;
      for (const m of list) {
        this.group.remove(m);
        m.geometry.dispose();
      }
      this.group.add(mesh);
    }
  }

  /** PARK GIER 1932: the timber goal instead of today's white frame (the nets stay); off: today's frame. */
  setWooden(on) {
    if (on && !this.wooden) {
      this.wooden = buildWoodenGoalFrame(this.side);
      this.group.add(this.wooden);
    }
    for (const m of this.frame || []) m.visible = !on;
    if (this.wooden) this.wooden.visible = Boolean(on);
  }

  constructor(side, netTex) {
    this.side = side; // -1 = left (X=-30), +1 = right (X=+30)
    this.group = new THREE.Group();
    this.group.name = side < 0 ? 'Goal_Left_Red' : 'Goal_Right_Blue';

    const gx = side * HALF_X;
    const bx = side * (HALF_X + GOAL_DEPTH);
    const r = 0.115;

    const postMat = new THREE.MeshStandardMaterial({
      color: 0xf7f9fc,
      roughness: 0.2,
      metalness: 0.12,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: side < 0 ? 0xc8102e : 0x0a4bc4,
      roughness: 0.3,
      metalness: 0.15,
    });
    const backSupportMat = new THREE.MeshStandardMaterial({
      color: 0xd8dee6,
      roughness: 0.3,
      metalness: 0.25,
    });

    const addBar = (p0, p1, radius, mat, shadow = true) => {
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const len = dir.length();
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 12), mat);
      mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };

    // Posts + crossbar
    const pBotL = new THREE.Vector3(gx, 0, -GOAL_HALF_W);
    const pTopL = new THREE.Vector3(gx, GOAL_H, -GOAL_HALF_W);
    const pBotR = new THREE.Vector3(gx, 0, GOAL_HALF_W);
    const pTopR = new THREE.Vector3(gx, GOAL_H, GOAL_HALF_W);

    addBar(pBotL, pTopL, r, postMat);
    addBar(pBotR, pTopR, r, postMat);
    addBar(pTopL, pTopR, r, postMat);

    // Smooth corner joints
    for (const pt of [pTopL, pTopR]) {
      const joint = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 12, 10), postMat);
      joint.position.copy(pt);
      joint.castShadow = true;
      this.group.add(joint);
    }

    // Team-colored base collars
    for (const z of [-GOAL_HALF_W, GOAL_HALF_W]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.32, r * 1.38, 0.22, 12), accentMat);
      collar.position.set(gx, 0.11, z);
      this.group.add(collar);
    }

    // Rear stanchions & ground frame
    const bTopL = new THREE.Vector3(bx, GOAL_H * 0.92, -GOAL_HALF_W);
    const bTopR = new THREE.Vector3(bx, GOAL_H * 0.92, GOAL_HALF_W);
    const bBotL = new THREE.Vector3(bx, 0.06, -GOAL_HALF_W);
    const bBotR = new THREE.Vector3(bx, 0.06, GOAL_HALF_W);

    addBar(pTopL, bTopL, 0.065, backSupportMat, false);
    addBar(pTopR, bTopR, 0.065, backSupportMat, false);
    addBar(bTopL, bBotL, 0.065, backSupportMat, false);
    addBar(bTopR, bBotR, 0.065, backSupportMat, false);
    addBar(bTopL, bTopR, 0.06, backSupportMat, false);
    addBar(bBotL, bBotR, 0.07, backSupportMat, false);
    addBar(pBotL, bBotL, 0.07, backSupportMat, false);
    addBar(pBotR, bBotR, 0.07, backSupportMat, false);

    // The frame never moves: its 15 bars, joints and collars become one mesh per material (3 draw calls
    // instead of 15, and one shadow caster instead of 5)
    this._mergeFrame();
    this.frame = this.group.children.filter((c) => c.isMesh); // (today's white frame: setWooden hides it)
    this.wooden = null;

    // Animated dynamic net panels (ripple: triggerRipple / update; torn by some super shots: _startTear)
    this.netPanels = [];
    this.rippleTimer = 0;
    this.rippleAge = 0;
    this.rippleGain = 1;
    this.rippleImpact = new THREE.Vector3(bx, GOAL_H * 0.5, 0);
    this.rippleSign = 1; // +1: pushed outward (hit from inside the goal), -1: pushed in (hit from outside)
    this.dents = []; // soft touches: { x, y, z, age, gain, sign }
    this.pending = null; // a goal waiting for the ball to reach a net: { gain, t, y, z }
    this._ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, has: false, seen: 99 };
    this._touchCd = [0, 0, 0, 0];
    this.tear = null; // { cx, cy, rMax, seed, age, hidden } on the back net (its local plane coords)
    this._netDirty = false;

    const makeNetPanel = (w, h, segW, segH, repeatX, repeatY, pos, rotY, rotX, normalDir) => {
      const geo = new THREE.PlaneGeometry(w, h, segW, segH);
      const texClone = netTex.clone();
      texClone.needsUpdate = true;
      texClone.repeat.set(repeatX, repeatY);

      const mat = new THREE.MeshStandardMaterial({
        map: texClone,
        color: 0xf4f8ff,
        transparent: true,
        opacity: 0.78,
        roughness: 0.7,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      // torn net: a ragged hole cut in the fragment shader (x, y = centre in the panel plane, z = radius, w = seed)
      const hole = { value: new THREE.Vector4(0, 0, 0, 0) };
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uNetHole = hole;
        shader.vertexShader = `varying vec2 vNetUv;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n  vNetUv = position.xy;'
        );
        shader.fragmentShader = `uniform vec4 uNetHole;
varying vec2 vNetUv;
float netHoleEdge(vec2 hd) {
  float ha = atan(hd.y, hd.x);
  float hr = uNetHole.z * (1.0 + 0.24 * sin(ha * 5.0 + uNetHole.w) + 0.13 * sin(ha * 11.0 + uNetHole.w * 1.7) + 0.07 * sin(ha * 23.0 + uNetHole.w * 3.1));
  return length(hd) - hr;
}
${shader.fragmentShader}`
          .replace(
            '#include <clipping_planes_fragment>',
            `#include <clipping_planes_fragment>
  float netHoleD = uNetHole.z > 0.0 ? netHoleEdge(vNetUv - uNetHole.xy) : 1.0;
  if (netHoleD < 0.0) discard;`
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
  if (netHoleD < 0.2) {
    // the torn rim: mesh bunched into thick white tufts (broken up round the edge)
    vec2 hdir = vNetUv - uNetHole.xy;
    float tuft = fract(sin(floor(atan(hdir.y, hdir.x) * 9.0) * 12.9898 + uNetHole.w) * 43758.5453);
    float band = 1.0 - smoothstep(0.03 + 0.08 * tuft, 0.2, netHoleD);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.97, 1.0), band * 0.7);
    diffuseColor.a = max(diffuseColor.a, band * mix(0.45, 0.92, tuft));
  }`
          );
      };
      mat.customProgramCacheKey = () => 'net-hole';

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      mesh.rotation.set(rotX, rotY, 0);
      mesh.updateMatrix();
      this.group.add(mesh);

      const posAttr = geo.getAttribute('position');
      const rest = new Float32Array(posAttr.array.length);
      rest.set(posAttr.array);
      // rest positions in goal space (= world: the goal group sits at the origin) for the impact distances
      const world = new Float32Array(rest.length);
      const v = new THREE.Vector3();
      for (let i = 0; i < posAttr.count; i++) {
        v.set(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]).applyMatrix4(mesh.matrix);
        world[i * 3] = v.x;
        world[i * 3 + 1] = v.y;
        world[i * 3 + 2] = v.z;
      }
      // local +z bulges outward (away from the goal mouth) when this is +1
      const localZ = new THREE.Vector3(0, 0, 1).applyEuler(mesh.rotation);
      const outSign = localZ.dot(normalDir) >= 0 ? 1 : -1;

      this.netPanels.push({
        mesh,
        geo,
        rest,
        world,
        outSign,
        hole,
        tex: texClone,
        halfW: w * 0.5,
        halfH: h * 0.5,
        normalDir,
      });
    };

    const goalW = GOAL_HALF_W * 2;
    const midX = 0.5 * (gx + bx);

    // Back net (index 0: the one a shot tears)
    makeNetPanel(
      goalW,
      GOAL_H * 0.94,
      30,
      14,
      7.5,
      3.2,
      new THREE.Vector3(bx, GOAL_H * 0.47, 0),
      side > 0 ? Math.PI / 2 : -Math.PI / 2,
      0,
      new THREE.Vector3(side, 0, 0)
    );
    // Left & right side nets
    makeNetPanel(
      GOAL_DEPTH,
      GOAL_H * 0.96,
      10,
      12,
      2.6,
      3.2,
      new THREE.Vector3(midX, GOAL_H * 0.48, -GOAL_HALF_W),
      0,
      0,
      new THREE.Vector3(0, 0, -1)
    );
    makeNetPanel(
      GOAL_DEPTH,
      GOAL_H * 0.96,
      10,
      12,
      2.6,
      3.2,
      new THREE.Vector3(midX, GOAL_H * 0.48, GOAL_HALF_W),
      0,
      0,
      new THREE.Vector3(0, 0, 1)
    );
    // Top roof net
    makeNetPanel(
      GOAL_DEPTH,
      goalW,
      10,
      24,
      2.6,
      7.5,
      new THREE.Vector3(midX, GOAL_H * 0.96, 0),
      0,
      -Math.PI / 2,
      new THREE.Vector3(0, 1, 0)
    );

    // strands of a torn net flying off (instanced thin boxes)
    this.strandMax = 56;
    const strandMat = new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.6 });
    this.strands = new THREE.InstancedMesh(new THREE.BoxGeometry(0.04, 0.04, 1), strandMat, this.strandMax);
    this.strands.frustumCulled = false;
    this.strands.visible = false;
    this.strands.count = 0;
    this.group.add(this.strands);
    this.strandState = [];
    // torn ends hanging from the rim of the hole (sway, stay until the net is repaired)
    this.fringeMax = 26;
    const fringeGeo = new THREE.BoxGeometry(0.035, 1, 0.035);
    fringeGeo.translate(0, -0.5, 0); // hangs from its top end
    this.fringe = new THREE.InstancedMesh(fringeGeo, strandMat, this.fringeMax);
    this.fringe.frustumCulled = false;
    this.fringe.visible = false;
    this.group.add(this.fringe);
    this.fringeState = [];
    this._e = new THREE.Euler();
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  /**
   * Ball in the net. gain: 1 = an ordinary goal, ~2-3 = a super / hyper shot. opts.tear: true = this shot
   * rips a hole in the back net (stays until repairNet at the next kickoff); 'replay' = tear it again
   * (the replay hid it before the shot came in).
   */
  triggerRipple(worldPos, gain = 1, opts = {}) {
    const g = Number.isFinite(gain) ? gain : 1;
    // a goal in open play (opts.onContact): the net moves when and where the ball really reaches it
    // (trackBall); a ball that only just rolls over the line leaves it still. Without a tracked ball
    // (nothing is following it this frame) the wave starts at once, as under a film camera.
    if (opts.onContact && this._ball.seen < 0.2) {
      this.pending = { gain: g, t: NET_TOUCH.WAIT_SEC };
      return;
    }
    // two triggers for one goal (the goal fx + the super shot): keep the stronger, don't restart the wave
    const sameHit = this.rippleTimer > 0 && this.rippleAge < 0.3;
    this.rippleGain = sameHit ? Math.max(this.rippleGain, g) : g;
    if (!sameHit) {
      this.rippleAge = 0;
      this.rippleSign = 1;
      // the ball ends up in the back of the net: the pocket is there (a goal event gives the spot on the line)
      this.rippleImpact.set(
        this.side * (HALF_X + GOAL_DEPTH - 0.05),
        Math.max(0.25, Math.min(GOAL_H - 0.3, worldPos?.y ?? 1.2)),
        Math.max(-GOAL_HALF_W + 0.3, Math.min(GOAL_HALF_W - 0.3, worldPos?.z ?? 0))
      );
      // the same hit seen by trackBall a frame or two earlier: one wave, not two
      for (let i = this.dents.length - 1; i >= 0; i--) if (this.dents[i].age < 0.4) this.dents.splice(i, 1);
    }
    this.pending = null;
    this.rippleTimer = NET_RIPPLE_SEC;
    if (opts.tear === 'replay' && this.tear) {
      this.tear.age = 0;
      this.tear.hidden = false;
      this._spawnStrands();
    } else if (opts.tear === true) {
      this._startTear(worldPos);
    }
    this._netDirty = true;
  }

  /** Forget the tracked ball (hidden, a new match): the next position is a start, not a movement. */
  resetBall() {
    this._ball.has = false;
  }

  /**
   * The ball this frame (world position, radius; dt in game time). Where it runs into a net panel, that net
   * gives: a hard hit starts the full ripple there, a soft one a small dent. From inside the goal the net is
   * pushed out, from outside (side netting, the roof of the net) it is pushed in.
   */
  trackBall(x, y, z, r, dt) {
    const N = NET_TOUCH;
    const b = this._ball;
    b.seen = 0;
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) this.pending = null;
    }
    for (let i = 0; i < 4; i++) if (this._touchCd[i] > 0) this._touchCd[i] -= dt;
    if (!(dt > 0)) return;
    const dx = x - b.x;
    const dy = y - b.y;
    const dz = z - b.z;
    const jumped = !b.has || dx * dx + dy * dy + dz * dz > N.TELEPORT * N.TELEPORT;
    const vx = jumped ? 0 : dx / dt;
    const vy = jumped ? 0 : dy / dt;
    const vz = jumped ? 0 : dz / dt;
    // (the frame the net stops the ball its own speed is already gone: the frame before counts too)
    const pvx = jumped ? 0 : b.vx;
    const pvy = jumped ? 0 : b.vy;
    const pvz = jumped ? 0 : b.vz;
    b.x = x;
    b.y = y;
    b.z = z;
    b.vx = vx;
    b.vy = vy;
    b.vz = vz;
    b.has = true;
    if (jumped) return;

    const s = this.side;
    const u = x * s - HALF_X; // depth past the goal line
    const reach = r + N.TOL;
    if (u < -reach || u > GOAL_DEPTH + reach || Math.abs(z) > GOAL_HALF_W + reach || y > GOAL_H + reach) return;
    const inU = u >= -0.05 && u <= GOAL_DEPTH + reach;
    const inZ = Math.abs(z) <= GOAL_HALF_W + reach;
    const inY = y <= GOAL_H + reach;
    // per panel (the netPanels order: back, side -z, side +z, roof): distance to its plane (inside > 0)
    // and the speed into it
    let best = -1;
    let bestA = 0;
    let bestIn = true;
    const test = (panel, dist, into, ok) => {
      if (!ok || Math.abs(dist) > reach || this._touchCd[panel] > 0) return;
      const a = dist >= 0 ? into : -into;
      if (a > bestA) {
        bestA = a;
        best = panel;
        bestIn = dist >= 0;
      }
    };
    test(0, GOAL_DEPTH - u, GOAL_DEPTH - u >= 0 ? Math.max(vx * s, pvx * s) : Math.min(vx * s, pvx * s), inZ && inY);
    test(1, z + GOAL_HALF_W, z + GOAL_HALF_W >= 0 ? Math.max(-vz, -pvz) : Math.min(-vz, -pvz), inU && inY);
    test(2, GOAL_HALF_W - z, GOAL_HALF_W - z >= 0 ? Math.max(vz, pvz) : Math.min(vz, pvz), inU && inY);
    test(3, GOAL_H - y, GOAL_H - y >= 0 ? Math.max(vy, pvy) : Math.min(vy, pvy), inU && inZ);
    if (best < 0 || bestA < N.MIN_SPEED) return;

    this._touchCd[best] = N.COOLDOWN;
    const gain = Math.min(N.GAIN_MAX, N.GAIN_BASE + bestA / N.GAIN_PER_SPEED);
    const sign = bestIn ? 1 : -1;
    // the point on the net
    let px = x;
    let py = Math.min(y, GOAL_H);
    let pz = z;
    if (best === 0) px = s * (HALF_X + GOAL_DEPTH);
    else if (best === 1) pz = -GOAL_HALF_W;
    else if (best === 2) pz = GOAL_HALF_W;
    else py = GOAL_H * 0.96;
    px = s * Math.max(HALF_X, Math.min(HALF_X + GOAL_DEPTH, px * s));
    pz = Math.max(-GOAL_HALF_W, Math.min(GOAL_HALF_W, pz));

    if (bestA >= N.MAIN_SPEED || this.pending) {
      // a scripted wave for this very hit is already running (a film camera's own trigger)
      if (this.rippleTimer > 0 && this.rippleAge < 0.3) return;
      this.pending = null;
      this.rippleGain = gain;
      this.rippleAge = 0;
      this.rippleSign = sign;
      this.rippleImpact.set(px, py, pz);
      this.rippleTimer = NET_RIPPLE_SEC;
    } else {
      if (this.rippleTimer > 0 && this.rippleAge < 0.4) return; // the ball settling in the pocket it just made
      if (this.dents.length >= N.MAX_DENTS) this.dents.shift();
      this.dents.push({ x: px, y: py, z: pz, age: 0, gain, sign });
    }
    this._netDirty = true;
  }

  _startTear(worldPos) {
    const back = this.netPanels[0];
    const p = new THREE.Vector3(
      worldPos?.x ?? this.side * (HALF_X + GOAL_DEPTH),
      worldPos?.y ?? 1.4,
      worldPos?.z ?? 0
    ).applyMatrix4(new THREE.Matrix4().copy(back.mesh.matrix).invert());
    this.tear = {
      cx: Math.max(-back.halfW + 1.1, Math.min(back.halfW - 1.1, p.x)),
      cy: Math.max(-back.halfH + 0.75, Math.min(back.halfH - 0.7, p.y)),
      rMax: 1.1 + Math.random() * 0.35,
      seed: Math.random() * Math.PI * 2,
      age: 0,
      hidden: false,
    };
    this._spawnStrands();
  }

  _spawnStrands() {
    const t = this.tear;
    if (!t) return;
    const back = this.netPanels[0];
    const out = back.normalDir;
    const m = back.mesh.matrix;
    this.strandState = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < this.strandMax; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = t.rMax * (0.7 + Math.random() * 0.5);
      v.set(t.cx + Math.cos(a) * r, t.cy + Math.sin(a) * r, 0).applyMatrix4(m);
      // in the plane of the net, radially out from the hole
      const radial = new THREE.Vector3(Math.cos(a), Math.sin(a), 0).transformDirection(m);
      const speedOut = 4 + Math.random() * 9;
      this.strandState.push({
        pos: v.clone(),
        vel: new THREE.Vector3(
          out.x * speedOut + radial.x * (1.5 + Math.random() * 3.5),
          1.2 + Math.random() * 3.6 + radial.y * 2,
          out.z * speedOut + radial.z * (1.5 + Math.random() * 3.5)
        ),
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        ang: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 18,
        len: 0.18 + Math.random() * 0.42,
        rest: false,
      });
    }
    this.strands.count = this.strandMax;
    this.strands.visible = true;
    // the fringe: tufts on the rim, hanging and swinging out
    this.fringeState = [];
    for (let i = 0; i < this.fringeMax; i++) {
      const a = (i / this.fringeMax) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      this.fringeState.push({
        a,
        len: (0.22 + Math.random() * 0.5) * (Math.sin(a) < 0 ? 1.3 : 0.8), // longer ends hang from the lower rim
        ph: Math.random() * Math.PI * 2,
        kick: 0.9 + Math.random() * 0.9,
        pos: new THREE.Vector3(),
      });
    }
    this.fringe.visible = true;
  }

  _stepFringe(elapsed) {
    const t = this.tear;
    if (!t) return;
    const back = this.netPanels[0];
    const m = back.mesh.matrix;
    const out = back.normalDir;
    const open = Math.min(1, t.age / 0.16);
    const swing = Math.exp(-0.9 * t.age);
    for (let i = 0; i < this.fringeState.length; i++) {
      const f = this.fringeState[i];
      const r = t.rMax * open * (1.0 + 0.24 * Math.sin(f.a * 5 + t.seed) + 0.13 * Math.sin(f.a * 11 + t.seed * 1.7));
      f.pos.set(t.cx + Math.cos(f.a) * r, t.cy + Math.sin(f.a) * r, 0).applyMatrix4(m);
      f.pos.addScaledVector(out, 0.08 + 0.25 * swing);
      // hangs down, flung outward at first, then swaying
      const sway = Math.sin(elapsed * (2.2 + f.kick) + f.ph);
      const outTilt = f.kick * 1.2 * swing + 0.12 * sway;
      const sideTilt = 0.18 * sway + Math.cos(f.a) * 0.35 * swing;
      // tilt about the axis across the net (the back net faces x): the free end swings outward
      this._e.set(-out.z * outTilt + sideTilt * 0.3, 0, out.x * outTilt + sideTilt * 0.3);
      this._q.setFromEuler(this._e);
      this._s.set(1, f.len * open, 1);
      this._m4.compose(f.pos, this._q, this._s);
      this.fringe.setMatrixAt(i, this._m4);
    }
    this.fringe.count = this.fringeState.length;
    this.fringe.instanceMatrix.needsUpdate = true;
  }

  _stepStrands(dt) {
    if (!this.strands.visible) return;
    let moving = false;
    for (let i = 0; i < this.strandState.length; i++) {
      const s = this.strandState[i];
      if (!s.rest) {
        s.vel.y -= 13 * dt;
        s.vel.multiplyScalar(Math.exp(-1.6 * dt)); // light strands: lots of drag
        s.pos.addScaledVector(s.vel, dt);
        s.ang += s.spin * dt;
        if (s.pos.y <= 0.03) {
          s.pos.y = 0.03;
          s.rest = true;
          s.axis.set(0, 1, 0); // lies flat on the grass
        }
        moving = true;
      }
      this._q.setFromAxisAngle(s.axis, s.ang);
      this._s.set(1, 1, s.len);
      this._m4.compose(s.pos, this._q, this._s);
      this.strands.setMatrixAt(i, this._m4);
    }
    this.strands.instanceMatrix.needsUpdate = true;
    return moving;
  }

  /** Kickoff: a fresh net (the groundsman's quick fix) and no strands on the grass. */
  repairNet() {
    if (!this.tear && !this.strands.visible) return;
    this.tear = null;
    this.strands.visible = false;
    this.strands.count = 0;
    this.strandState = [];
    this.fringe.visible = false;
    this.fringeState = [];
    for (const panel of this.netPanels) panel.hole.value.z = 0;
    this._netDirty = true;
  }

  /** Replays: show the net as it was before the shot (hidden = true) or as it is now. */
  setTearHidden(hidden) {
    if (!this.tear) return;
    this.tear.hidden = Boolean(hidden);
    this.strands.visible = !hidden && this.strandState.length > 0;
    this.fringe.visible = !hidden && this.fringeState.length > 0;
    this._netDirty = true;
  }

  update(dt, elapsed) {
    const tear = this.tear && !this.tear.hidden ? this.tear : null;
    if (tear) tear.age += dt;
    const tearOpening = tear && tear.age < 0.8;
    if (this.strands.visible) this._stepStrands(dt);
    if (tear && this.fringe.visible) this._stepFringe(elapsed);
    this._ball.seen += dt;
    const dents = this.dents;
    if (this.rippleTimer <= 0 && !tearOpening && !this._netDirty && dents.length === 0) return;
    this._netDirty = false;
    // soft dents: a quick give, then a couple of slow swings
    for (let i = dents.length - 1; i >= 0; i--) {
      const h = dents[i];
      h.age += dt;
      if (h.age >= NET_TOUCH.DENT_SEC) {
        dents.splice(i, 1);
        this._netDirty = true; // one more pass leaves the net at rest
        continue;
      }
      const ht = h.age - 0.06;
      const hs = h.age < 0.06 ? h.age / 0.06 : Math.exp(-2.4 * ht) * Math.cos(8.5 * ht);
      h.amp = h.sign * 0.5 * h.gain * hs;
    }
    const nDents = dents.length;
    if (this.rippleTimer > 0) {
      this.rippleTimer = Math.max(0, this.rippleTimer - dt);
      this.rippleAge += dt;
    }
    const t = this.rippleAge;
    const live = this.rippleTimer > 0;
    const G = this.rippleGain ?? 1;
    const ix0 = this.rippleImpact.x;
    const iy0 = this.rippleImpact.y;
    const iz0 = this.rippleImpact.z;
    // the pocket: snaps out with the ball, then springs back and forth, dying away
    const T0 = 0.07;
    // ...and behind the quick shake a slow billow: the net takes a few seconds to hang still again
    const spring =
      t < T0
        ? t / T0
        : 0.62 * Math.exp(-3.1 * (t - T0)) * Math.cos(12.5 * (t - T0)) + 0.38 * Math.exp(-1.05 * (t - T0)) * Math.cos(4.6 * (t - T0));
    const sign = this.rippleSign;
    const pocketA = 0.5 * Math.min(G, 3.2);
    const sigma2 = (0.85 + 0.22 * Math.min(G, 3)) ** 2;
    // the ring running out across the mesh (and round the corners onto the side / roof nets)
    const ringA = 0.13 * Math.min(G, 3.2) * Math.exp(-1.5 * t);
    const front = t * 8.5;
    const swayA = 0.05 * Math.min(G, 3) * Math.exp(-1.1 * t);
    // torn hole: opens fast (a little overshoot), the frayed rim folds out
    let holeR = 0;
    if (tear) {
      const u = Math.min(1, tear.age / 0.16);
      const back = 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
      holeR = tear.rMax * Math.max(0, back);
    }

    for (let pi = 0; pi < this.netPanels.length; pi++) {
      const panel = this.netPanels[pi];
      const posAttr = panel.geo.getAttribute('position');
      const arr = posAttr.array;
      const rest = panel.rest;
      const world = panel.world;
      const invW = 1 / Math.max(panel.halfW, 0.01);
      const invH = 1 / Math.max(panel.halfH, 0.01);
      const tornPanel = pi === 0 && tear;
      panel.hole.value.set(tornPanel ? tear.cx : 0, tornPanel ? tear.cy : 0, tornPanel ? holeR : 0, tornPanel ? tear.seed : 0);

      for (let i = 0; i < posAttr.count; i++) {
        const ix = i * 3;
        const rx = rest[ix];
        const ry = rest[ix + 1];
        const rz = rest[ix + 2];

        // Pin outer border vertices neatly to frame posts
        const u = 1 - Math.abs(rx) * invW;
        const v = 1 - Math.abs(ry) * invH;
        const pin = Math.max(0, Math.min(1, u * 2.2)) * Math.max(0, Math.min(1, v * 2.2));

        let d = 0;
        let sag = 0;
        if (live) {
          const dx = world[ix] - ix0;
          const dy = world[ix + 1] - iy0;
          const dz = world[ix + 2] - iz0;
          const r2 = dx * dx + dy * dy + dz * dz;
          const r = Math.sqrt(r2);
          const pocket = pocketA * Math.exp(-r2 / sigma2) * spring;
          const ring = r < front ? ringA * Math.sin(r * 4.2 - t * 21) * Math.exp(-0.32 * r) : 0;
          const sway = swayA * Math.sin(elapsed * 7.5 + rx * 0.9 + ry * 0.6);
          d = (pocket + ring) * sign + sway;
          if (this.ultra2 && t < 2.4) {
            // Tension wave returning from the nearest tie along each axis.
            const echo = t - (r + 2 * Math.min(u / invW, v / invH)) / 9.5;
            if (echo > 0) d -= sign * ringA * 1.4 * Math.sin(echo * 25) * Math.exp(-3.8 * echo);
          }
        }
        for (let k = 0; k < nDents; k++) {
          const h = dents[k];
          const ex = world[ix] - h.x;
          const ey = world[ix + 1] - h.y;
          const ez = world[ix + 2] - h.z;
          const q2 = ex * ex + ey * ey + ez * ez;
          if (q2 < 6.5) d += h.amp * Math.exp(-q2 * 1.6);
        }
        if (tornPanel) {
          // the frayed rim: folded out and hanging, more the closer to the hole
          const hx = rx - tear.cx;
          const hy = ry - tear.cy;
          const dl = Math.sqrt(hx * hx + hy * hy);
          const reach = tear.rMax * 1.9;
          if (dl < reach) {
            const k = 1 - dl / reach;
            const open = Math.min(1, tear.age / 0.22);
            d += 0.8 * k * k * open;
            if (hy < 0) sag = 0.34 * k * open; // the lower flaps droop
          }
        }
        arr[ix + 1] = ry - sag * pin;
        arr[ix + 2] = rz + d * pin * panel.outSign;
      }
      posAttr.needsUpdate = true;
    }
    if (this.rippleTimer <= 0 && !tearOpening) this._netDirty = false;
  }

  dispose() {
    this.strands?.geometry?.dispose();
    this.strands?.material?.dispose();
    this.fringe?.geometry?.dispose();
    this.netPanels.forEach((p) => {
      p.tex.dispose();
    });
    this.group.traverse((c) => {
      if (c.isMesh) {
        c.geometry?.dispose();
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        mats.forEach((m) => m?.dispose?.());
      }
    });
  }
}

export class NightStadium {
  /**
   * @param {{ cutawaySide?: number }} [opts] cutawaySide: long side of the pitch the match
   *   cameras sit on (-1 = North / -Z, +1 = South / +Z). Overhead + upper-stand geometry on
   *   that side is hidden in Match mode so it never occludes the pitch.
   */
  constructor({ cutawaySide = MATCH_CAMERA_SIDE } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'NightStadiumRoot';

    this.stadiumModel = null;
    this.skyDome = null;
    this.goals = [];
    this.floodlightCones = [];
    this.floodlightSprites = [];
    this.cutawaySide = cutawaySide < 0 ? -1 : 1;
    this.cutawayObjects = [];
    this.cutawayEntries = [];
    this.matchCutawayActive = false;
    this.nativeLedMats = [];
    this.lights = [];
    this.hemiLight = null;
    this.keyLight = null;
    this.accentLights = [];
    this._lowLighting = LOW_END;
    this.crowd = new StadiumCrowd({ cutawaySide: this.cutawaySide });
    this.elapsed = 0;

    // Live scoreboard canvas + texture (aspect 1.22 matching LEGO Scoreboard_Main!)
    this.sbCanvas = document.createElement('canvas');
    this.sbCanvas.width = 512;
    this.sbCanvas.height = 420;
    this.sbCtx = this.sbCanvas.getContext('2d');
    this.sbTexture = new THREE.CanvasTexture(this.sbCanvas);
    this.sbTexture.colorSpace = THREE.SRGBColorSpace;
    // glTF scoreboard UV v=0 is TOP -> flipY MUST be false for GLB meshes!
    this.sbTexture.flipY = false;
    this.sbLastKey = '';
    this.goalFlashTimer = 0;
    this.goalFlashTeam = null;
    this.lampSurge = 0; // 0..1: the floodlight heads swell (light show on a goal, lightShow.js)

    this.netTex = createNetTexture();
    this.flareTex = createLampFlareTexture();
    this.coneMat = createFloodlightConeMaterial();
  }

  async init(scene, gltfLoader, manifest, maxAnisotropy = 8) {
    scene.add(this.group);
    this._maxAniso = maxAnisotropy;

    // 1. Starry night sky dome & dark night horizon fog
    scene.background = new THREE.Color(0x030712);
    scene.fog = new THREE.FogExp2(0x050a18, 0.0021);
    this.skyDome = createNightSkyDome();
    this.group.add(this.skyDome);

    // 2. Load stadium-meta.json & stadium-night.glb
    const metaPath =
      manifest?.paths?.stadiumMeta ||
      manifest?.stadium?.metaPath ||
      `${import.meta.env.BASE_URL}assets/stadium-meta.json`;
    const glbPath =
      manifest?.paths?.stadium ||
      manifest?.stadium?.path ||
      `${import.meta.env.BASE_URL}assets/stadium-night.glb`;

    let meta = manifest?.stadium || null;
    try {
      const res = await fetch(metaPath);
      if (res.ok) meta = await res.json();
    } catch {
      // Fallback to manifest.stadium
    }

    let alignedFloodlights = [];
    let stadiumBaseY = -3.1;
    let hookedNativeScoreboard = false;

    try {
      const gltf = await gltfLoader.loadAsync(glbPath);
      const model = gltf.scene;
      model.name = 'StadiumNightGLB';

      const { scaleVec, offset, floodlights, baseMinY } = this._alignStadiumModel(model, meta);
      alignedFloodlights = floodlights;
      stadiumBaseY = baseMinY;

      model.scale.copy(scaleVec);
      model.position.copy(offset);

      // Enhance materials, hook live scoreboard & native LED boards
      model.traverse((node) => {
        const lname = (node.name || '').toLowerCase();
        if (
          lname.includes('11_wisla_players') ||
          lname.includes('wisla_players') ||
          lname.includes('microplayer') ||
          lname === '03_stands_bowl_print_crest' // replaced by the raised star above the main stand suites
        ) {
          node.visible = false;
          return;
        }

        if (!node.isMesh) return;
        node.castShadow = false;
        node.receiveShadow = true;

        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach((m) => {
          if (!m) return;
          const mname = (m.name || '').toLowerCase();

          // Hook live dynamic scoreboard texture onto stadium hung scoreboards!
          if (mname.includes('scoreboard_main') || lname.includes('scoreboard_main')) {
            m.map = this.sbTexture;
            m.emissiveMap = this.sbTexture;
            m.emissive = new THREE.Color(0xffffff);
            m.emissiveIntensity = 1.4;
            m.roughness = 0.16;
            m.needsUpdate = true;
            hookedNativeScoreboard = true;
            return;
          }

          if (mname.includes('print_led_board')) {
            // the printed GLB boards are replaced by the animated LED ring (ledBoards.js)
            node.visible = false;
            return;
          }

          // Preserve & intensify night LED emissive glow
          if (mname.includes('night_led_flood') || mname.includes('translamp')) {
            m.emissive = new THREE.Color(0xf4f9ff);
            m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, 3.2);
            m.toneMapped = false;
            node.receiveShadow = false;
          } else if (mname.includes('night_led_warm')) {
            m.emissive = new THREE.Color(0xffb442);
            m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, 2.8);
            m.toneMapped = false;
            node.receiveShadow = false;
          } else if (mname.includes('night_led_amber')) {
            m.emissive = new THREE.Color(0xff921e);
            m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, 2.8);
            m.toneMapped = false;
            node.receiveShadow = false;
          } else if (mname.includes('night_led_cyan')) {
            m.emissive = new THREE.Color(0x62dcff);
            m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, 2.6);
            m.toneMapped = false;
            node.receiveShadow = false;
          } else if (mname.includes('trans')) {
            node.receiveShadow = false;
          }
        });
      });

      // Stands a bit darker than the pitch (+ warm pools under the sector lamps)
      this._gradeStandMaterials(model);

      // NE / SE / SW corner stands re-skinned as Wisła-blue bricks (shader patch, region-masked)
      applyBrickCorners(model);
      trimCornerCores(model);

      // Build zero-cost index-swap camera-side cutaway buffers for unobstructed Match cameras
      this._prepareCameraSideCutaway(model, scaleVec, offset);

      // The display-set "Collector plaque" next to the stadium isn't wanted in the game
      const plaqueNodes = [];
      model.traverse((node) => {
        if ((node.name || '').toLowerCase().startsWith('10_collector_plaque')) plaqueNodes.push(node);
      });
      for (const node of plaqueNodes) node.parent?.remove(node);

      // The GLB meshes all sit at the model origin, so three's front-to-back sort cannot order
      // them: the plaza baseplates and the pitch field under the brick pitch overlay were often
      // shaded first and then painted over. Opaque ground goes last (renderOrder only reorders
      // opaque draws here; depth testing keeps the picture identical), so the depth test rejects
      // whatever the pitch and the stands cover (~10-15 % of the scene pass on the GPU).
      model.traverse((node) => {
        if (!node.isMesh || !/^0?[12]_(baseplate|pitch_field)/i.test(node.name || '')) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        if (mats.every((m) => m && !m.transparent)) node.renderOrder = 1;
      });

      // nothing in the model moves: its local matrices are final (no per-frame compose for ~80 nodes)
      model.updateMatrixWorld(true);
      model.traverse((node) => {
        node.matrixAutoUpdate = false;
      });

      this.stadiumModel = model;
      this.group.add(model);
      this.suites = buildSkyboxes(this.cutawaySide);
      this.suites.main.add(buildWheelDeck()); // (shown and hidden with the main stand's boxes)
      this.group.add(this.suites.main, this.suites.cutaway);
      this.cutawayObjects.push(this.suites.cutaway);
    } catch (err) {
      console.warn('[NightStadium] Failed to load stadium-night.glb, building fallback arena shell:', err);
    }

    // 3. Sleek dark satin tabletop / night surroundings plane beneath stadium baseplate
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x070a12,
      roughness: 0.42,
      metalness: 0.14,
    });
    const tableFloor = new THREE.Mesh(new THREE.CircleGeometry(290, 48), floorMat);
    tableFloor.rotation.x = -Math.PI / 2;
    tableFloor.position.y = Math.min(-1.0, stadiumBaseY - 0.15);
    tableFloor.receiveShadow = true;
    tableFloor.renderOrder = 1; // below everything: drawn last, behind the depth of what covers it
    this.group.add(tableFloor);
    this.tableFloor = tableFloor; // (dayLight.js: a pale tabletop by day)

    // 3a. The neighbourhood in bricks around the plaza (surroundings.js): streets, car parks, the training
    //     ground, hotels, Park Jordana, so the model no longer floats over an empty tabletop
    try {
      this.surroundings = new Surroundings({ maxAnisotropy, low: LOW_END || SOFTWARE_GPU });
      this.group.add(this.surroundings.group);
    } catch (err) {
      console.warn('[NightStadium] surroundings not built:', err);
      this.surroundings = null;
      this.surroundingsError = String(err?.stack || err?.message || err); // (?diag=1 shows it)
    }

    // 4. LEGO baseplate pitch: green 32x32-stud plates + white tile markings at Y = 0 (brickPitch.js)
    //    PLANE 63.1 x 40.9 fits strictly inside the GLB pitchTileBounds (X[-31.61, +31.61], Z[-20.57, +20.57])
    //    with zero overhang into the LED boards or dugouts; weather.js patches this mesh by name.
    const PLANE_W = 63.1;
    const PLANE_H = 40.9;
    const brickPitch = createBrickPitchMaterial({ maxAnisotropy });
    this.pitchTex = brickPitch.texture;
    this.setPitchLayout = brickPitch.setLayout; // BLIND FUTBOL's lines (blindFootballFx.js)
    this.disposePitchLayouts = brickPitch.disposeLayouts;
    this.pitchUniforms = brickPitch.uniforms;
    this._applyPitchLook(); // (ŻYWA MURAWA on today's green)
    const pitchMat = brickPitch.material;
    const pitchMesh = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_W, PLANE_H), pitchMat);
    pitchMesh.rotation.x = -Math.PI / 2;
    pitchMesh.position.y = 0.004;
    pitchMesh.receiveShadow = true;
    pitchMesh.name = 'PlayablePitchOverlay';
    this.group.add(pitchMesh);

    // Same studded baseplate inside both goal pockets (X in [-32.45, -30] & [+30, +32.45]); the shader
    // works in world space, so the plates and stud rows continue seamlessly under the nets
    const goalTurfGeo = new THREE.PlaneGeometry(GOAL_DEPTH + 0.1, GOAL_HALF_W * 2 + 0.2);
    for (const side of [-1, 1]) {
      const gt = new THREE.Mesh(goalTurfGeo, pitchMat);
      gt.rotation.x = -Math.PI / 2;
      gt.position.set(side * (HALF_X + GOAL_DEPTH * 0.5), 0.003, 0);
      gt.receiveShadow = true;
      this.group.add(gt);
    }

    // 5. Real 3D white goalposts, crossbars & animated rippling nets
    const leftGoal = new AnimatedGoal(-1, this.netTex);
    const rightGoal = new AnimatedGoal(+1, this.netTex);
    this.goals.push(leftGoal, rightGoal);
    this.group.add(leftGoal.group, rightGoal.group);

    // 5a. Corner flags (cornerFlags.js): fly with the wind, swing when the ball or a player brushes past
    this.cornerFlags = new CornerFlags({ halfX: HALF_X, halfZ: HALF_Z });
    this.group.add(this.cornerFlags.group);
    this._removeModelCornerFlags();

    // 5b. Animated LED advertising boards round all four sides (one atlas, 2 draw calls)
    try {
      this.ledBoards = await new LedBoards({ maxAnisotropy }).init();
      this.group.add(this.ledBoards.group);
    } catch (err) {
      console.warn('[NightStadium] LED boards unavailable:', err);
      this.ledBoards = null;
    }

    // 6. If GLB didn't expose Scoreboard_Main material, mount twin clean stadium LED scoreboards
    this.hasMainScoreboard = hookedNativeScoreboard; // (the goal-line frame goes on the real one only: setGoalLine)
    if (!hookedNativeScoreboard) {
      this.sbTexture.flipY = true;
      this._buildFallbackScoreboards();
    }
    this.updateScoreboard({ red: 0, blue: 0 }, 0, 1, null);

    // 7. Blazing night stadium lights & 10 volumetric floodlight cones using exact meta positions
    this._buildLightingAndFloodlights(scene, alignedFloodlights, meta);

    // 8. Sodium-yellow lamps above every stand sector (camera-side ones hide with the cutaway)
    const lamps = buildSectorLamps({ cutawaySide: this.cutawaySide });
    this.sectorLamps = lamps;
    this.group.add(lamps.main, lamps.cutaway);
    lamps.cutaway.visible = !this.matchCutawayActive;
    this.cutawayObjects.push(lamps.cutaway);

    // 9. GPU-instanced sculpted LEGO Wisla fans seated across stadium stands & corners
    await this.crowd.init(this.group, gltfLoader, manifest);
    // Fans share the stand grade (masked to the bowl, so the intro gate walkers keep full brightness)
    const fanMats = new Set(Object.values(this.crowd.kit?.parts || {}).map((p) => p.material));
    for (const m of fanMats) applyStandGrade(m, SECTOR_LAMPS.crowdDim);
  }

  _gradeStandMaterials(model) {
    // Material-level dimming of the stand bowl, its walls and the roof decks only: pitch, LED
    // boards, scoreboards, floodlights, glass and the Okrąglak keep their brightness.
    const dimFor = (lname) => {
      if (lname.startsWith('03_stands_bowl')) return SECTOR_LAMPS.standDim;
      if (lname.startsWith('04_facades')) return SECTOR_LAMPS.facadeDim;
      if (lname.startsWith('06_roof_deck')) return SECTOR_LAMPS.roofDim;
      return null;
    };
    const graded = new Map(); // `${uuid}:${dim}` -> graded clone
    this.gradedSourceMats = [];
    model.traverse((node) => {
      if (!node.isMesh) return;
      const dim = dimFor((node.name || '').toLowerCase());
      if (dim == null) return;
      const swap = (m) => {
        const mname = (m?.name || '').toLowerCase();
        if (!m || !m.isMeshStandardMaterial || mname.includes('trans') || mname.includes('led') || mname.includes('scoreboard')) return m;
        const key = `${m.uuid}:${dim}`;
        if (!graded.has(key)) {
          const gaps = dim === SECTOR_LAMPS.standDim && !m.map; // (the prints are the seat rows themselves)
          graded.set(key, applyStandGrade(m.clone(), dim, { gaps }));
          this.gradedSourceMats.push(m);
        }
        return graded.get(key);
      };
      node.material = Array.isArray(node.material) ? node.material.map(swap) : swap(node.material);
    });
  }

  _alignStadiumModel(model, meta) {
    let scaleVec = null;
    let offset = null;

    if (
      Array.isArray(meta?.scaleVec60x38) &&
      meta.scaleVec60x38.length === 3 &&
      Array.isArray(meta?.positionOffsetForScaleVec) &&
      meta.positionOffsetForScaleVec.length === 3
    ) {
      scaleVec = new THREE.Vector3(
        meta.scaleVec60x38[0],
        meta.scaleVec60x38[1],
        meta.scaleVec60x38[2]
      );
      // Drop stadium pitch surface 0.015 below Y=0 so PlayablePitchOverlay sits seamlessly with zero Z-fighting
      offset = new THREE.Vector3(
        meta.positionOffsetForScaleVec[0],
        meta.positionOffsetForScaleVec[1] - 0.015,
        meta.positionOffsetForScaleVec[2]
      );
    } else {
      let minX = meta?.pitchMinX;
      let maxX = meta?.pitchMaxX;
      let minZ = meta?.pitchMinZ;
      let maxZ = meta?.pitchMaxZ;
      let pitchY = meta?.pitchY;

      if (
        !Number.isFinite(minX) ||
        !Number.isFinite(maxX) ||
        !Number.isFinite(minZ) ||
        !Number.isFinite(maxZ)
      ) {
        minX = -0.136543;
        maxX = 0.136543;
        minZ = -0.088413;
        maxZ = 0.08868;
        pitchY = 0.00312;
      }
      if (!Number.isFinite(pitchY)) pitchY = 0;

      const s =
        Number.isFinite(meta?.scaleToGame60x38) && meta.scaleToGame60x38 > 0
          ? meta.scaleToGame60x38
          : PITCH_LEN / Math.max(1e-4, maxX - minX);
      scaleVec = new THREE.Vector3(s, s, s);
      const cx = 0.5 * (minX + maxX);
      const cz = 0.5 * (minZ + maxZ);
      offset = new THREE.Vector3(-cx * s, -pitchY * s - 0.015, -cz * s);
    }

    // Prefer pre-computed exact game-space floodlight positions from stadium-meta.json!
    const floodlights = [];
    if (Array.isArray(meta?.floodlightsGame60x38) && meta.floodlightsGame60x38.length > 0) {
      for (const fl of meta.floodlightsGame60x38) {
        if (Array.isArray(fl) && fl.length === 3) {
          floodlights.push(new THREE.Vector3(fl[0], fl[1], fl[2]));
        }
      }
    } else if (Array.isArray(meta?.floodlights) && meta.floodlights.length > 0) {
      for (const fl of meta.floodlights) {
        if (Array.isArray(fl) && fl.length === 3) {
          floodlights.push(
            new THREE.Vector3(
              fl[0] * scaleVec.x + offset.x,
              fl[1] * scaleVec.y + offset.y,
              fl[2] * scaleVec.z + offset.z
            )
          );
        }
      }
    }

    const fullBox = new THREE.Box3().setFromObject(model);
    const minYRaw = Number.isFinite(meta?.stadiumBoundsYUp?.minY)
      ? meta.stadiumBoundsYUp.minY
      : fullBox.isEmpty()
        ? -0.0112
        : fullBox.min.y;
    const baseMinY = minYRaw * scaleVec.y + offset.y;

    return { scaleVec, offset, floodlights, baseMinY };
  }

  _prepareCameraSideCutaway(model, scaleVec, offset) {
    // Splits triangles by world-space position so Match mode cleanly hides ONLY the
    // roof/trusses/floodlights/scoreboard/upper-stand walls on the camera side
    // (cutawaySide: -1 = North / -Z, +1 = South / +Z) that would occlude broadcast,
    // action, and tactical cameras, while Draft mode keeps 100% of the stadium!
    // The opposite stand stays fully intact as the backdrop the cameras look at.
    this.cutawayEntries.length = 0;
    const side = this.cutawaySide;

    // World (= game) space through each node's matrix: the shipped GLB is quantized
    // (KHR_mesh_quantization), so raw attribute values carry a per-node dequantization transform.
    // The model has no parent yet, so matrixWorld = model scale/offset * node transform.
    model.updateMatrixWorld(true);
    const wp = new THREE.Vector3();

    model.traverse((node) => {
      if (!node.isMesh || !node.geometry) return;
      const lname = (node.name || '').toLowerCase();

      // Same mesh groups exist on both long sides (roof decks, trusses, 5 floodlight
      // masts, hung Scoreboard_Main/Side, under-roof warm LEDs). North-only extras
      // (taller AU press/VIP glazing up to Y≈20, Tan/TransLightBlue facade strips) live in
      // 03_/04_ and are caught by the upper-stand rule. 05_Rotunda (Okrąglak, NW corner)
      // and the Collector plaque stay: they sit behind/outside the camera frustum.
      const isOverhead =
        lname.startsWith('06_roof_deck') ||
        lname.startsWith('07_roof_steel_trusses') ||
        lname.startsWith('08_floodlights') ||
        lname.startsWith('09_scoreboards_details') ||
        lname.includes('night_led_flood') ||
        lname.includes('night_led_warm');

      const isUpperStand =
        lname.startsWith('03_stands_bowl') ||
        lname.startsWith('04_facades');

      if (!isOverhead && !isUpperStand) return;

      const geo = node.geometry;
      const posAttr = geo.getAttribute('position');
      if (!posAttr || posAttr.count < 3) return;

      // Ensure geometry has an index buffer we can swap instantaneously
      let fullIndex = geo.getIndex();
      if (!fullIndex) {
        const seq = new Uint32Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i++) seq[i] = i;
        fullIndex = new THREE.BufferAttribute(seq, 1);
        geo.setIndex(fullIndex);
      }

      const src = fullIndex.array;
      const kept = [];
      const cut = [];
      let culledAny = false;
      const mw = node.matrixWorld;
      // per-vertex world positions once (getX/Y/Z also dequantize normalized attributes)
      const world = new Float32Array(posAttr.count * 3);
      for (let v = 0; v < posAttr.count; v++) {
        wp.fromBufferAttribute(posAttr, v).applyMatrix4(mw);
        world[v * 3] = wp.x;
        world[v * 3 + 1] = wp.y;
        world[v * 3 + 2] = wp.z;
      }

      for (let i = 0; i < src.length; i += 3) {
        const i0 = src[i];
        const i1 = src[i + 1];
        const i2 = src[i + 2];

        // Z measured toward the camera side (positive = camera-side stand)
        const z0 = world[i0 * 3 + 2] * side;
        const z1 = world[i1 * 3 + 2] * side;
        const z2 = world[i2 * 3 + 2] * side;
        const avgZ = (z0 + z1 + z2) / 3;
        const maxZ = Math.max(z0, z1, z2);

        let cull = false;
        if (isOverhead) {
          // Cut all camera-side roof decks, trusses, floodlights, LEDs & hung scoreboard
          cull = avgZ > 17.2 || maxZ > 18.2;
        } else {
          // Cut only camera-side upper stand/facade walls behind camera sightlines, keeping pitchside lower stand intact
          const maxY = Math.max(world[i0 * 3 + 1], world[i1 * 3 + 1], world[i2 * 3 + 1]);
          const x0 = world[i0 * 3];
          const x1 = world[i1 * 3];
          const x2 = world[i2 * 3];
          const avgX = (x0 + x1 + x2) / 3;
          cull = avgZ > 22.8 && maxY > 6.8 && Math.abs(avgX) < 58.0;
        }

        if (cull) {
          culledAny = true;
          cut.push(i0, i1, i2);
        } else {
          kept.push(i0, i1, i2);
        }
      }

      if (culledAny) {
        const IndexArr = posAttr.count > 65535 ? Uint32Array : Uint16Array;
        const matchIndex = new THREE.BufferAttribute(new IndexArr(kept), 1);
        // the triangles that are cut: by day they still shade the pitch (dayLight.js)
        const cutIndex = new THREE.BufferAttribute(new IndexArr(cut), 1);
        this.cutawayEntries.push({ geo, fullIndex, matchIndex, cutIndex, mesh: node });
      }
    });
  }

  setMatchCutaway(enabled) {
    const next = Boolean(enabled);
    this.matchCutawayActive = next;
    for (const entry of this.cutawayEntries) {
      entry.geo.setIndex(next ? entry.matchIndex : entry.fullIndex);
      // cut away completely (a camera-side-only mesh): no empty draw call for it
      if (entry.mesh && entry.matchIndex.count === 0) {
        if (next && entry.mesh.visible) {
          entry.mesh.visible = false;
          entry.hiddenEmpty = true;
        } else if (!next && entry.hiddenEmpty) {
          entry.mesh.visible = true;
          entry.hiddenEmpty = false;
        }
      }
    }
    for (const obj of this.cutawayObjects) {
      obj.visible = !next;
    }
    this.crowd.setMatchCutaway(next);
    if (this.venue && this.venue !== 'stadium') this._applyVenue();
    this.onMatchCutaway?.(next);
  }

  /**
   * OŚRODEK TRENINGOWY (Trening): 'training' hides the stadium (the model, the city, the LED boards, the
   * sector lamps, the floodlight beams, the crowd) and shows Wisła's training ground round the same pitch,
   * goals and corner flags (trainingGround.js, built on the first call); 'stadium' brings it all back.
   * STARY STADION (Powroty na Reymonta, 1979): 'reymonta1979' hides the same and shows the old bowl
   * (oldReymonta.js, built on the first call) with its own crowd (this.crowd is that crowd meanwhile, so
   * goals, the wave and the rest reach it) and a churned, wintry pitch.
   * REYMONTA ~1998 (the matches of 1999-2004): 'reymonta1998' .. 'reymonta2004' the ground of that year
   * (reymonta1998.js: the 1998 main and east stands, the ends of the year), built on the first call for a year
   * (another year rebuilds it), with its seated crowd in the crowd's own looks.
   * Returns the venue in force.
   */
  setVenue(kind) {
    const year98 = reymontaYear(kind);
    const want = kind === 'training' || kind === 'reymonta1979' || isParkVenue(kind) || year98 ? kind : 'stadium';
    if (year98 && this.r98Ground?.year !== year98) {
      let crowd;
      let ground;
      try {
        ground = new Reymonta1998({ year: year98, maxAnisotropy: this._maxAniso || 8, low: LOW_END || SOFTWARE_GPU, coneMat: this.coneMat, flareTex: this.flareTex });
        this.mainCrowd ||= this.crowd;
        if (this.mainCrowd?.kit) {
          crowd = new StadiumCrowd({
            cutawaySide: this.cutawaySide,
            density: this.mainCrowd.density,
            seats: (kit, opts) => reymonta1998Seats(kit, { ...opts, year: year98, createLook: createFanLook }),
          });
          crowd.initWithKit(this.group, this.mainCrowd.kit);
          crowd.setMatchCutaway(this.matchCutawayActive);
        }
      } catch (err) {
        console.warn('[NightStadium] Reymonta ' + year98 + ' not built:', err);
        crowd?.dispose();
        ground?.dispose();
        return this.venue || 'stadium';
      }
      // (the old year's ground and crowd go; if they were in force, the new ones take over below)
      if (this.crowd === this.r98Crowd) this.crowd = crowd || this.mainCrowd;
      this.r98Crowd?.dispose();
      this.r98Ground?.dispose();
      this.r98Ground = ground;
      this.r98Crowd = crowd || null;
      this.group.add(ground.group);
      if (this.venue === want) this.venue = null; // (re-applied below)
    }
    if (isParkVenue(want) && want !== this.venue) {
      let crowd;
      try {
        if (!this.parkGround) {
          this.parkGround = new Park1932({ low: LOW_END || SOFTWARE_GPU, venue: want });
          this.group.add(this.parkGround.group);
        }
        // its crowd: the same Klocuch fans as 1979 (the main crowd's FanKit) in the makieta's places
        this.mainCrowd ||= this.crowd;
        if (this.mainCrowd?.kit && this.parkCrowdVenue !== want) {
          crowd = new StadiumCrowd({
            cutawaySide: this.cutawaySide,
            density: this.mainCrowd.density,
            seats: (kit, opts) => parkSeats(kit, { ...opts, venue: want }),
            createLook: createParkFanLook,
          });
          crowd.initWithKit(this.group, this.mainCrowd.kit);
          crowd.setMatchCutaway(this.matchCutawayActive);
        }
        this.parkGround.setStand(want);
        if (crowd) {
          this.parkCrowd?.dispose();
          this.parkCrowd = crowd;
          this.parkCrowdVenue = want;
        }
      } catch (err) {
        console.warn('[NightStadium] park ground not built:', err);
        crowd?.dispose();
        if (this.parkGround) this.parkGround.group.visible = isParkVenue(this.venue);
        return this.venue || 'stadium';
      }
    }
    if (want === 'training' && !this.trainingGround) {
      try {
        this.trainingGround = new TrainingGround({ maxAnisotropy: this._maxAniso || 8, low: LOW_END || SOFTWARE_GPU });
        this.group.add(this.trainingGround.group);
      } catch (err) {
        console.warn('[NightStadium] training ground not built:', err);
        this.trainingGround = null;
        return this.venue || 'stadium';
      }
    }
    if (want === 'reymonta1979' && !this.oldGround) {
      try {
        this.oldGround = new OldReymonta({ maxAnisotropy: this._maxAniso || 8, low: LOW_END || SOFTWARE_GPU, coneMat: this.coneMat, flareTex: this.flareTex });
        this.group.add(this.oldGround.group);
        this.mainCrowd = this.crowd;
        if (this.mainCrowd?.kit) {
          const crowd = new StadiumCrowd({
            cutawaySide: this.cutawaySide,
            density: this.mainCrowd.density,
            seats: oldReymontaSeats,
            createLook: createOldFanLook,
          });
          crowd.initWithKit(this.group, this.mainCrowd.kit);
          crowd.setMatchCutaway(this.matchCutawayActive);
          this.oldCrowd = crowd;
        }
      } catch (err) {
        console.warn('[NightStadium] old stadium not built:', err);
        this.oldGround?.dispose();
        this.oldGround = null;
        return this.venue || 'stadium';
      }
    }
    const next = want;
    if (next === (this.venue || 'stadium')) return next;
    this.venue = next;
    // the crowd in force: the old ground's fans there, the stadium's everywhere else
    this.mainCrowd ||= this.crowd;
    const crowd = next === 'reymonta1979' && this.oldCrowd ? this.oldCrowd : isParkVenue(next) && this.parkCrowd ? this.parkCrowd : reymontaYear(next) && this.r98Crowd ? this.r98Crowd : this.mainCrowd;
    if (crowd !== this.crowd) {
      crowd.setMatchCutaway(this.matchCutawayActive);
      if (this.crowd.empty !== crowd.empty) crowd.setEmpty(this.crowd.empty);
      this.crowd = crowd;
    }
    this._applyPitchLook();
    this._applyVenue();
    this.onMatchCutaway?.(this.matchCutawayActive);
    return next;
  }

  /** Reymonta's grass by day and by night are two greens (PITCH_DAY, PITCH_NIGHT); dayLight.js tells. */
  setPitchDay(day) {
    this.pitchDay = Boolean(day);
    this._applyPitchLook();
  }

  /** Rain at night: the grass goes further olive with the wet (k 0..1, PITCH_RAIN; dayLight.js passes it on). */
  setPitchRain(k) {
    const v = Math.round(Math.min(1, Math.max(0, k || 0)) * 50) / 50;
    if (v === (this.pitchRain || 0)) return;
    this.pitchRain = v;
    this._applyPitchLook();
  }

  /** The pitch's greens and mud for the venue (brickPitch.js): March 1979 is a tired winter green, churned up. */
  _applyPitchLook() {
    const u = this.pitchUniforms;
    if (!u) return;
    this._pitchGreens ||= { a: u.uBpGreenA.value.clone(), b: u.uBpGreenB.value.clone(), worn: u.uBpWorn.value.clone(), mudA: u.uBpMudA.value.clone(), mudB: u.uBpMudB.value.clone() };
    const park = isParkVenue(this.venue);
    const old = this.venue === 'reymonta1979';
    if (old) {
      u.uBpGreenA.value.set('#56662f');
      u.uBpGreenB.value.set('#4f5f2c');
    } else if (park) {
      // June 1932: a pitch of its day - faded, sunburnt grass, worn through to dry earth in the goalmouths, the
      // centre and in patches all over (uBpScatter)
      u.uBpGreenA.value.set('#7d9450');
      u.uBpGreenB.value.set('#768d4b');
    } else {
      u.uBpGreenA.value.copy(this._pitchGreens.a);
      u.uBpGreenB.value.copy(this._pitchGreens.b);
    }
    u.uBpWorn.value.copy(this._pitchGreens.worn);
    // by day: Reymonta's (today's and 1998-2004), not the training ground's
    if (this.pitchDay && !old && !park && this.venue !== 'training') {
      u.uBpGreenA.value.set(PITCH_DAY.a);
      u.uBpGreenB.value.set(PITCH_DAY.b);
      u.uBpWorn.value.set(PITCH_DAY.worn);
    } else if (!old && !park && this.venue !== 'training') {
      u.uBpGreenA.value.set(PITCH_NIGHT.a);
      u.uBpGreenB.value.set(PITCH_NIGHT.b);
      u.uBpWorn.value.set(PITCH_NIGHT.worn);
      this._rainC ||= { a: new THREE.Color(PITCH_RAIN.a), b: new THREE.Color(PITCH_RAIN.b), worn: new THREE.Color(PITCH_RAIN.worn) };
      u.uBpGreenA.value.lerp(this._rainC.a, this.pitchRain || 0);
      u.uBpGreenB.value.lerp(this._rainC.b, this.pitchRain || 0);
      u.uBpWorn.value.lerp(this._rainC.worn, this.pitchRain || 0);
    }
    u.uBpMud.value = old ? 1 : park ? 0.85 : 0;
    if (u.uBpScatter) u.uBpScatter.value = park ? 0.75 : 0;
    // ŻYWA MURAWA: today's green is not one even green (brickPitch.js PITCH_TURF); the old grounds keep their own
    const today = !old && !park;
    if (u.uBpTurf) {
      u.uBpTurf.value = today ? PITCH_TURF.TURF : 0;
      u.uBpWear.value = today && !LOW_END ? PITCH_TURF.WEAR : 0;
      u.uBpMow.value = today ? 1 : 0;
    }
    if (park) {
      u.uBpMudA.value.set('#9a8058'); // dry, sandy earth (the 1979 mud is dark and wet)
      u.uBpMudB.value.set('#b49a6c');
    } else {
      u.uBpMudA.value.copy(this._pitchGreens.mudA);
      u.uBpMudB.value.copy(this._pitchGreens.mudB);
    }
  }

  _applyVenue() {
    const stadium = !this.venue || this.venue === 'stadium';
    if (this.stadiumModel) this.stadiumModel.visible = stadium;
    if (this.suites) {
      this.suites.main.visible = stadium;
      this.suites.cutaway.visible = stadium && !this.matchCutawayActive;
    }
    if (this.surroundings) this.surroundings.group.visible = stadium;
    if (this.ledBoards) this.ledBoards.group.visible = stadium;
    if (this.tableFloor) this.tableFloor.visible = stadium;
    if (this.sectorLamps) {
      this.sectorLamps.main.visible = stadium;
      this.sectorLamps.cutaway.visible = stadium && !this.matchCutawayActive;
    }
    for (const cone of this.floodlightCones) cone.visible = stadium;
    for (const fs of this.floodlightSprites) fs.sprite.visible = stadium;
    for (const b of this.fallbackBoards || []) b.visible = stadium && (!this.cutawayObjects.includes(b) || !this.matchCutawayActive);
    const old = this.venue === 'reymonta1979';
    // the capo and his nest belong to today's Młyn (capo.js: attachCapo sets stadium.capo)
    if (this.capo?.group) this.capo.group.visible = stadium;
    // 1979 under cloud at dusk: the masts' floodlights burn by day too (dayLight.js lamp level)
    this.dayLamps = old ? 1 : 0;
    const r98 = Boolean(reymontaYear(this.venue));
    for (const crowd of new Set([this.mainCrowd || this.crowd, this.oldCrowd, this.parkCrowd, this.r98Crowd].filter(Boolean))) {
      const on = crowd === this.oldCrowd ? old : crowd === this.parkCrowd ? isParkVenue(this.venue) : crowd === this.r98Crowd ? r98 : stadium;
      if (crowd.mainGroup) crowd.mainGroup.visible = on && !crowd.empty;
      if (crowd.cutawayGroup) crowd.cutawayGroup.visible = on && !this.matchCutawayActive && !crowd.empty;
    }
    if (this.trainingGround) {
      this.trainingGround.group.visible = this.venue === 'training';
      this.trainingGround.setNearVisible(!this.matchCutawayActive);
    }
    if (this.oldGround) {
      this.oldGround.group.visible = old;
      this.oldGround.setNearVisible(!this.matchCutawayActive);
    }
    if (this.parkGround) this.parkGround.group.visible = isParkVenue(this.venue);
    if (this.r98Ground) {
      this.r98Ground.group.visible = r98;
      this.r98Ground.setNearVisible(!this.matchCutawayActive);
    }
    for (const g of this.goals || []) g.setWooden(isParkVenue(this.venue));
  }

  _buildFallbackScoreboards() {
    const sbMat = new THREE.MeshBasicMaterial({ map: this.sbTexture, toneMapped: false });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.45 });

    for (const sz of [-1, 1]) {
      const board = new THREE.Group();
      const housing = new THREE.Mesh(new THREE.BoxGeometry(10.6, 5.4, 0.7), frameMat);
      board.add(housing);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(10.0, 4.9), sbMat);
      screen.position.z = sz < 0 ? 0.38 : -0.38;
      if (sz > 0) screen.rotation.y = Math.PI;
      board.add(screen);
      board.position.set(0, 19.2, sz * 25.5);
      this.group.add(board);
      (this.fallbackBoards ||= []).push(board);
      if (sz === this.cutawaySide) {
        board.visible = !this.matchCutawayActive;
        this.cutawayObjects.push(board);
      }
    }
  }

  _buildLightingAndFloodlights(scene, alignedFloodlights, meta) {
    // Deep dramatic night sky ambient + dark emerald ground bounce so stadium exterior reads true NIGHT!
    // Low-end / integrated GPUs: no decorative point lights (below), ambient sky makes up a little of their light
    this._lowLighting = LOW_END;
    const hemi = new THREE.HemisphereLight(0x5a82c4, 0x0c1b11, LOW_END ? 0.44 : 0.36);
    scene.add(hemi);
    this.hemiLight = hemi;
    this.lights.push(hemi);

    // Primary crisp floodlight shadow caster
    const keyLight = new THREE.DirectionalLight(0xf2f7ff, 1.48);
    keyLight.position.set(16, 46, 22);
    keyLight.castShadow = true;
    // phones / integrated GPUs: 1024 (a quarter of the shadow-map pixels; the pass is filled every frame)
    const shadowSize = SOFTWARE_GPU ? 512 : LOW_END ? 1024 : 2048;
    keyLight.shadow.mapSize.setScalar(shadowSize);
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 115;
    keyLight.shadow.camera.left = -38;
    keyLight.shadow.camera.right = 38;
    keyLight.shadow.camera.top = 27;
    keyLight.shadow.camera.bottom = -27;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.035;
    scene.add(keyLight);
    scene.add(keyLight.target);
    this.keyLight = keyLight;
    this.lights.push(keyLight);

    // Subtle cool night moonlight / opposite-stand rim fill
    const fillLight = new THREE.DirectionalLight(0x9bc0ff, 0.52);
    fillLight.position.set(-18, 38, -26);
    scene.add(fillLight);
    scene.add(fillLight.target);
    this.fillLight = fillLight;
    this.lights.push(fillLight);

    // Focused blazing stadium floodlight spotlights concentrating vivid pools onto the 60x38 pitch & players!
    const pitchSpotSpecs = [
      { pos: [-16, 33.5, -20], target: [-11, 0, 2] },
      { pos: [16, 33.5, -20], target: [11, 0, 2] },
      { pos: [0, 33.5, 20], target: [0, 0, -2] },
    ];
    this.pitchSpots = [];
    for (const sp of pitchSpotSpecs) {
      const spot = new THREE.SpotLight(0xf6faff, 68, 92, Math.PI / 3.1, 0.62, 1.12);
      spot.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
      spot.target.position.set(sp.target[0], sp.target[1], sp.target[2]);
      scene.add(spot);
      scene.add(spot.target);
      this.pitchSpots.push(spot);
      this.lights.push(spot);
    }

    // Warm under-roof bowl + Okrąglak golden-amber + cool cyan entrance canopy accents
    const okrPos =
      Array.isArray(meta?.okraglakAmberGame60x38) && meta.okraglakAmberGame60x38.length > 0
        ? meta.okraglakAmberGame60x38[meta.okraglakAmberGame60x38.length - 1]
        : [-45.6, 12.0, -29.8];
    const canopyPos =
      Array.isArray(meta?.canopyCyanGame60x38) && meta.canopyCyanGame60x38.length > 0
        ? meta.canopyCyanGame60x38[0]
        : [0.35, 6.7, -53.6];
    const roofList = Array.isArray(meta?.underRoofLightsGame60x38)
      ? meta.underRoofLightsGame60x38
      : [
          [-17.6, 20.4, -30.0],
          [17.6, 20.4, -30.0],
          [-17.6, 20.4, 30.0],
          [17.6, 20.4, 30.0],
        ];

    const accentSpecs = [
      { pos: [okrPos[0], okrPos[1] + 2.0, okrPos[2]], color: 0xff9a24, intensity: 76, dist: 58 },
      { pos: [canopyPos[0], canopyPos[1] + 3.0, canopyPos[2]], color: 0x45d2ff, intensity: 64, dist: 52 },
    ];
    for (let i = 0; i < Math.min(4, roofList.length); i++) {
      const rp = roofList[i];
      accentSpecs.push({ pos: rp, color: 0xffb142, intensity: 58, dist: 56 });
    }
    // Every point light is shaded for every lit pixel of the stadium, players and crowd: phones and
    // integrated GPUs skip these six accents (warm roof / Okrąglak / canopy glow) and keep the key,
    // fill and pitch spots.
    this.accentLights = [];
    for (const spec of LOW_END ? [] : accentSpecs) {
      const pl = new THREE.PointLight(spec.color, spec.intensity, spec.dist, 1.45);
      pl.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      scene.add(pl);
      this.accentLights.push(pl);
      this.lights.push(pl);
    }

    // 10 Volumetric Floodlight Cones + glowing lamp head sprites
    let masts = alignedFloodlights;
    if (!masts || masts.length < 4) {
      masts = [];
      const xs = [-25.0, -12.5, 0, 12.5, 25.0];
      for (const sz of [-1, 1]) {
        for (const x of xs) {
          masts.push(new THREE.Vector3(x, 33.7, sz * 19.6));
        }
      }
    }

    this.coneMat.uniforms.uOpacity.value = 0.072;
    const coneLength = 35;
    const coneGeo = new THREE.ConeGeometry(9.4, coneLength, 18, 1, true);
    // Shift apex to origin (0,0,0), cone opens downward along -Y
    coneGeo.translate(0, -coneLength * 0.5, 0);

    for (let i = 0; i < masts.length; i++) {
      const mPos = masts[i];
      const isCameraSide = mPos.z * this.cutawaySide > 0;
      const aimTarget = new THREE.Vector3(mPos.x * 0.72, 0, -Math.sign(mPos.z || 1) * 5.2);
      const dir = new THREE.Vector3().subVectors(aimTarget, mPos).normalize();

      const cone = new THREE.Mesh(coneGeo, this.coneMat);
      cone.position.copy(mPos);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      cone.renderOrder = 2;
      this.group.add(cone);
      this.floodlightCones.push(cone);

      const spriteMat = new THREE.SpriteMaterial({
        map: this.flareTex,
        color: 0xf4f9ff,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.copy(mPos);
      sprite.scale.set(9.6, 5.2, 1);
      this.group.add(sprite);
      this.floodlightSprites.push({ sprite, baseScale: 9.6, phase: i * 0.7 });

      if (isCameraSide) {
        this.cutawayObjects.push(cone, sprite);
      }
    }
  }

  /**
   * Klockowy VAR (game/varCore.js): the LED ring and the hung scoreboards show the check, then the call.
   * mode: 'check' | 'stands' | 'cancelled' | 'dive' | null (back to the score).
   */
  setVar(mode) {
    this.ledBoards?.setVar(mode);
    const m = mode || null;
    if ((this.varBoard?.mode || null) === m) return;
    this.varBoard = m ? { mode: m, t0: this.elapsed } : null;
    this.sbLastKey = '';
  }

  /**
   * KAMERA KIBICA (scene/fanCam.js): the hung scoreboards show the fan cam picture. frame: { picture (canvas),
   * caption, seq (a new picture), t (s into the shot) } | null (back to the score).
   */
  setFanCam(frame) {
    this.fanCamBoard = frame || null;
    this.sbLastKey = '';
  }

  /**
   * KLOCKOWE OKO JASTRZĘBIA (ui/goalLineHud.js): the hung Scoreboard_Main shows the goal-line cut and the
   * verdict. frame: { v: { verdict, cm, margin, y }, k (the ball's run 0..1), reveal (0..1) } | null (back to
   * the score). Only on today's stadium with its own Scoreboard_Main (the old ground, the training pitch and
   * the fallback boards keep their picture).
   */
  setGoalLine(frame) {
    if (!frame) {
      if (this.goalLineBoard) {
        this.goalLineBoard = null;
        this.sbLastKey = '';
      }
      return;
    }
    if (!this.hasMainScoreboard || (this.venue && this.venue !== 'stadium')) return;
    this.goalLineBoard = frame;
  }

  _drawGoalLineBoard() {
    const f = this.goalLineBoard;
    const v = f.v || {};
    const k = Math.min(1, Math.max(0, f.k ?? 1));
    const reveal = Math.min(1, Math.max(0, f.reveal ?? 1));
    // the texture is uploaded only when the picture changes: the run in 10 steps, the reveal in 3
    const key = `goalline:${v.verdict}:${v.cm}:${Math.round(k * 10)}:${Math.round(reveal * 3)}`;
    if (key === this.sbLastKey) return;
    this.sbLastKey = key;
    drawGoalLineBoard(this.sbCtx, this.sbCanvas.width, this.sbCanvas.height, v, Math.round(k * 10) / 10, Math.round(reveal * 3) / 3);
    this.sbTexture.needsUpdate = true;
  }

  _drawFanCamBoard() {
    const f = this.fanCamBoard;
    const blink = Math.floor((f.t || 0) * 2.5) % 2 === 0;
    const key = `fancam:${f.seq}:${blink ? 1 : 0}`;
    if (key === this.sbLastKey) return;
    this.sbLastKey = key;
    const ctx = this.sbCtx;
    const W = this.sbCanvas.width;
    const H = this.sbCanvas.height;
    ctx.fillStyle = '#070c16';
    ctx.fillRect(0, 0, W, H);
    // the Wisła tri-colour strip, as on the score
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(0, 0, W / 3, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(W / 3, 0, W / 3, 18);
    ctx.fillStyle = '#0a4bc4';
    ctx.fillRect((W * 2) / 3, 0, W / 3, 18);
    // header: a blinking REC dot + KAMERA KIBICA
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = 'italic 900 40px "Arial Black", Impact, sans-serif';
    const title = t('KAMERA KIBICA');
    const tw = Math.min(W - 90, ctx.measureText(title).width);
    const dotX = W / 2 - tw / 2 - 26;
    if (blink) {
      ctx.fillStyle = '#ff2d3a';
      ctx.beginPath();
      ctx.arc(dotX, 50, 11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, W / 2 + 6, 51, W - 90);
    // the picture (16:9), framed
    const px = 16;
    const py = 80;
    const pw = W - 32;
    const ph = Math.round((pw * 9) / 16);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(f.picture, px, py, pw, ph);
    // LED rows over the picture
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = py; y < py + ph; y += 4) ctx.fillRect(px, y, pw, 1);
    ctx.strokeStyle = '#ffd24c';
    ctx.lineWidth = 4;
    ctx.strokeRect(px - 2, py - 2, pw + 4, ph + 4);
    // the caption belt under it
    const by = py + ph + 10;
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(px - 2, by, pw + 4, H - by - 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px "Arial Black", Arial, sans-serif';
    ctx.fillText(f.caption || '', W / 2, by + (H - by - 10) / 2 + 2, pw - 20);
    this.sbTexture.needsUpdate = true;
  }

  _drawVarBoard() {
    const vb = this.varBoard;
    const age = this.elapsed - vb.t0;
    const tick = Math.floor(age * 3);
    const key = `var:${vb.mode}:${vb.mode === 'check' ? tick % 4 : Math.min(tick, 4) % 2}`;
    if (key === this.sbLastKey) return;
    this.sbLastKey = key;
    const ctx = this.sbCtx;
    const W = this.sbCanvas.width;
    const H = this.sbCanvas.height;
    const look = {
      check: { bg: '#0a1226', brick: '#19d3e6', ink: '#ffffff', title: t('SPRAWDZANIE'), sub: t('ANALIZA WIDEO') },
      stands: { bg: '#c8102e', brick: '#ffffff', ink: '#ffffff', title: t('RZUT KARNY'), sub: t('PODTRZYMANY') },
      cancelled: { bg: '#0b2a8c', brick: '#ffffff', ink: '#ffffff', title: t('BRAK'), sub: t('RZUTU KARNEGO') },
      dive: { bg: '#ffd21a', brick: '#111318', ink: '#111318', title: t('SYMULACJA'), sub: t('ŻÓŁTA KARTKA') },
    }[vb.mode];
    ctx.fillStyle = look.bg;
    ctx.fillRect(0, 0, W, H);
    // scan lines
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2);
    // the VAR brick (4 studs)
    const bw = 300;
    const bh = 130;
    const bx = (W - bw) / 2;
    const by = 70;
    ctx.fillStyle = look.brick;
    for (let i = 0; i < 4; i++) ctx.fillRect(bx + 24 + i * 70, by - 26, 46, 28);
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(bx, by + bh - 14, bw, 14);
    ctx.fillStyle = look.bg;
    ctx.font = 'italic 900 112px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VAR', W / 2, by + bh / 2 + 2);
    ctx.fillStyle = look.ink;
    const dots = vb.mode === 'check' ? '.'.repeat(tick % 4) : '';
    ctx.font = '900 54px "Arial Black", Arial, sans-serif';
    ctx.fillText(look.title + dots, W / 2, 270, W - 40);
    ctx.font = '800 32px Arial, sans-serif';
    ctx.fillText(look.sub, W / 2, 330, W - 40);
    if (vb.mode !== 'check' && tick % 2 === 0 && tick < 5) {
      ctx.strokeStyle = look.ink;
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, W - 20, H - 20);
    }
    this.sbTexture.needsUpdate = true;
  }

  /**
   * The 1979 bulb clock's / the ~2000 board's minute held at this (Powroty na Reymonta: the scenario's 85', OSTATNIA
   * SZANSA's 88' and 120' before the penalties), null = the match clock.
   */
  setBulbMinute(min = null) {
    this.bulbMinute = Number.isFinite(min) ? min : null;
  }

  updateScoreboard(score = { red: 0, blue: 0 }, clockSec = 0, half = 1, goalFlashTeam = null, stoppageSec = 0) {
    // the 1979 bowl's bulb clock (oldReymonta.js) shows the same score and minute
    // (Powroty: the scenario's minute, as the HUD shows it - setBulbMinute)
    if (this.oldGround && this.venue === 'reymonta1979') this.oldGround.updateClock(score, this.bulbMinute != null ? this.bulbMinute * 60 : clockSec, TEAM_IDENTITY);
    // Reymonta ~1998: the electronic board on the colonnade
    if (this.r98Ground && reymontaYear(this.venue)) this.r98Ground.updateBoard(score, this.bulbMinute != null ? (this.bulbMinute - 1) * 60 : clockSec, TEAM_IDENTITY);
    if (this.varBoard) {
      this._drawVarBoard();
      return;
    }
    if (this.goalLineBoard) {
      this._drawGoalLineBoard();
      return;
    }
    if (this.fanCamBoard) {
      this._drawFanCamBoard();
      return;
    }
    const r = score?.red ?? 0;
    const b = score?.blue ?? 0;
    const secInt = Math.max(0, Math.floor(clockSec || 0));
    const added = stoppageSec > 0 ? Math.floor(stoppageSec) : -1; // stoppage time: "02:00 +7"
    // Twierdza Reymonta: no "GOOOOL!" for the visitors, the board just shows the new score
    const liveFlash = goalFlashTeam && !isRivalGoalSilence(goalFlashTeam) ? goalFlashTeam : null;
    const flash = liveFlash || (this.goalFlashTimer > 0 ? this.goalFlashTeam : null);
    const idRed = TEAM_IDENTITY.red;
    const idBlue = TEAM_IDENTITY.blue;
    const key = `${r}:${b}:${secInt}:${added}:${half}:${flash || ''}:${idRed.code}:${idBlue.code}`;
    if (key === this.sbLastKey) return;
    this.sbLastKey = key;

    const ctx = this.sbCtx;
    const W = this.sbCanvas.width;
    const H = this.sbCanvas.height;

    // LED panel background
    ctx.fillStyle = '#070c16';
    ctx.fillRect(0, 0, W, H);

    // Top Wisła tri-color accent strip
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(0, 0, W / 3, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(W / 3, 0, W / 3, 18);
    ctx.fillStyle = '#0a4bc4';
    ctx.fillRect((W * 2) / 3, 0, W / 3, 18);

    if (flash) {
      const fid = flash === 'red' ? idRed : idBlue;
      ctx.fillStyle = fid.boardColor;
      ctx.fillRect(14, 30, W - 28, H - 44);
      ctx.fillStyle = fid.boardInk || '#ffffff';
      ctx.font = '900 84px "Arial Black", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GOOOOL!', W / 2, H * 0.44);
      ctx.fillStyle = fid.boardSub || '#ffe156';
      ctx.font = '800 38px Arial, sans-serif';
      ctx.fillText(fid.boardLong, W / 2, H * 0.72, W - 60);
    } else {
      // Header
      ctx.fillStyle = '#a9c4ee';
      ctx.font = '700 26px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // golden-goal extra time (Twierdza Reymonta): half 3, 4, ... = "DOGRYWKA"
      const period = half > 2 ? (half > 3 ? t('DOGRYWKA {n}', { n: half - 2 }) : t('DOGRYWKA')) : isEn ? `${half === 2 ? '2ND' : '1ST'} HALF` : `${half}. POŁOWA`;
      ctx.fillText(`WISŁA KRAKÓW  •  ${period}`, W / 2, 58);

      // Red badge + Blue badge
      ctx.fillStyle = idRed.boardColor;
      ctx.fillRect(24, 102, 186, 152);
      ctx.fillStyle = idBlue.boardColor;
      ctx.fillRect(W - 210, 102, 186, 152);

      // badge names shrink to fit the 186 px badge (club names are longer than CZERWONI / NIEBIESCY)
      for (const [name, x, id] of [[idRed.board, 117, idRed], [idBlue.board, W - 117, idBlue]]) {
        ctx.fillStyle = id.boardInk || '#ffffff';
        let px = 24;
        ctx.font = `900 ${px}px "Arial Black", Arial, sans-serif`;
        while (px > 15 && ctx.measureText(name).width > 172) {
          px -= 1;
          ctx.font = `900 ${px}px "Arial Black", Arial, sans-serif`;
        }
        ctx.fillText(name, x, 136);
      }

      ctx.font = '900 84px "Arial Black", Arial, sans-serif';
      ctx.fillStyle = idRed.boardInk || '#ffffff';
      ctx.fillText(String(r), 117, 206);
      ctx.fillStyle = idBlue.boardInk || '#ffffff';
      ctx.fillText(String(b), W - 117, 206);

      ctx.fillStyle = '#ffd24c';
      ctx.font = '900 78px "Arial Black", Arial, sans-serif';
      ctx.fillText(':', W / 2, 188);

      // Clock MM:SS
      const mm = String(Math.floor(secInt / 60)).padStart(2, '0');
      const ss = String(secInt % 60).padStart(2, '0');
      ctx.fillStyle = '#101d36';
      ctx.fillRect(W / 2 - 96, 294, 192, 74);
      ctx.strokeStyle = '#3f68b5';
      ctx.lineWidth = 3;
      ctx.strokeRect(W / 2 - 96, 294, 192, 74);
      ctx.fillStyle = '#7dffb3';
      ctx.font = '900 46px monospace';
      ctx.fillText(`${mm}:${ss}`, W / 2, 333);
      if (added >= 0) {
        ctx.fillStyle = '#ffd24c';
        ctx.font = '900 40px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`+${added}`, W / 2 + 104, 333);
        ctx.textAlign = 'center';
      }
    }

    this.sbTexture.needsUpdate = true;
  }

  /** opts.tear: true rips the back net (some super shots), 'replay' tears it again in a replay. */
  triggerNetRipple(side, impactPos, gain = 1, opts = {}) {
    const targetSide = side === 'left' || side === -1 ? -1 : 1;
    const goal = this.goals.find((g) => g.side === targetSide);
    if (goal) goal.triggerRipple(impactPos, gain, opts);
  }

  /**
   * The stadium model has its own corner flags (static bricks inside two "02_Pitch_Field_*" meshes): fold
   * their triangles away, cornerFlags.js stands the moving ones in their place.
   */
  _removeModelCornerFlags() {
    const v = new THREE.Vector3();
    const inv = new THREE.Matrix4();
    this.group.traverse((o) => {
      if (!o.isMesh || !/^02_Pitch_Field_/.test(o.name)) return;
      const pos = o.geometry?.getAttribute('position');
      if (!pos) return;
      o.updateWorldMatrix(true, false);
      inv.copy(o.matrixWorld).invert();
      let moved = 0;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        if (v.y < 0.05 || v.y > 2.4 || Math.abs(Math.abs(v.x) - HALF_X) > 1.2 || Math.abs(Math.abs(v.z) - HALF_Z) > 1.2) continue;
        // every vertex of the flag to one point under the pitch: triangles of no area
        v.set(Math.sign(v.x) * HALF_X, -3, Math.sign(v.z) * HALF_Z).applyMatrix4(inv);
        pos.setXYZ(i, v.x, v.y, v.z);
        moved++;
      }
      if (moved) pos.needsUpdate = true;
    });
  }

  /** The ball this frame, for the nets (AnimatedGoal.trackBall); null = no ball to follow. */
  trackBallForNets(pos, radius, dt) {
    for (const g of this.goals) {
      if (!pos) g.resetBall();
      else if (Math.abs(pos.x - g.side * HALF_X) < GOAL_DEPTH + 3) g.trackBall(pos.x, pos.y, pos.z, radius, dt);
      else g.resetBall();
    }
  }

  /** Kickoff: torn nets are whole again. */
  repairNets() {
    for (const g of this.goals) g.repairNet();
  }

  /** Replay: hide a torn net's hole while the play runs up to the shot (setTearHidden(false) after). */
  setNetTearHidden(hidden) {
    for (const g of this.goals) g.setTearHidden(hidden);
  }

  triggerGoalBanner(team) {
    if (isRivalGoalSilence(team)) {
      // Twierdza Reymonta, the visitors score: score update only, LED boards keep rotating, the stands go quiet
      this.sbLastKey = '';
      this.crowd.triggerSilence(SILENCE_TOTAL, RIVAL_GOAL_SILENCE.returnSec);
      return;
    }
    this.goalFlashTeam = team;
    this.goalFlashTimer = 3.0;
    this.sbLastKey = '';
    this.crowd.triggerGoal(team);
    this.ledBoards?.triggerGoal(team);
  }

  triggerCrowdExcitement(level = 0.85) {
    this.crowd.triggerExcitement(level);
  }

  /** STADION, KTÓRY REAGUJE NA GRĘ (game/crowdPlay.js): the stands' moods this frame. */
  setCrowdPlay(play) {
    this.crowd?.setPlay?.(play);
  }

  update(dt) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.elapsed += step;
    if (this.venue === 'reymonta1979') this.oldGround?.updateFlags(this.elapsed);

    this.ledBoards?.update(step);

    if (this.skyDome?.material?.uniforms?.uTime) {
      this.skyDome.material.uniforms.uTime.value = this.elapsed;
    }

    if (this.goalFlashTimer > 0) {
      this.goalFlashTimer = Math.max(0, this.goalFlashTimer - step);
      const pulse = 0.65 + 0.35 * Math.sin(this.elapsed * 18);
      const flashHex = (this.goalFlashTeam === 'red' ? TEAM_IDENTITY.red : TEAM_IDENTITY.blue).flash;
      for (const lm of this.nativeLedMats) {
        lm.emissive.setHex(flashHex);
        lm.emissiveIntensity = 1.4 + pulse * 1.1;
      }
      if (this.goalFlashTimer === 0) {
        this.goalFlashTeam = null;
        this.sbLastKey = '';
        for (const lm of this.nativeLedMats) {
          lm.emissive.setRGB(0.85, 0.85, 0.85);
          lm.emissiveIntensity = 1.25;
        }
      }
    }

    // Subtle stadium floodlight shimmer
    for (const fs of this.floodlightSprites) {
      const pulse = (1 + Math.sin(this.elapsed * 2.2 + fs.phase) * 0.035) * (1 + 0.5 * this.lampSurge);
      fs.sprite.scale.set(fs.baseScale * pulse, fs.baseScale * 0.54 * pulse, 1);
    }

    // Dynamic goal net ripples
    for (const g of this.goals) {
      g.update(step, this.elapsed);
    }

    // Seated LEGO crowd ambient sway, wave & goal jump animations
    this.crowd.update(step);
  }

  setShadowSize(size) {
    const shadow = this.keyLight?.shadow;
    if (!shadow || (shadow.mapSize.x === size && shadow.mapSize.y === size)) return false;
    shadow.mapSize.setScalar(size);
    shadow.map?.dispose();
    shadow.map = null;
    return true;
  }

  // The key throws a shadow towards the camera. Add the two softer crossing shadows
  // from the opposite bank at night, using the same low-poly casters as the key.
  setCrossShadows(enabled) {
    for (let i = 0; i < 2; i++) {
      const spot = this.pitchSpots[i];
      if (spot.castShadow === enabled) continue;
      spot.castShadow = enabled;
      const s = spot.shadow;
      if (enabled) {
        s.mapSize.setScalar(1536);
        s.camera.near = 12;
        s.bias = -0.00055;
        s.normalBias = 0.035;
        s.intensity = 0.78;
      } else {
        s.dispose();
        s.map = null;
      }
    }
  }

  /**
   * Runtime lighting & shadow downgrade (called by world.js when FPS drops on an unrecognised weak GPU).
   * Hiding the 6 decorative PointLights removes them from Three.js's active light list (NUM_POINT_LIGHTS -> 0),
   * and disposing keyLight.shadow.map lets Three.js reallocate a smaller 1024x1024 shadow target next frame.
   */
  setLowEndLighting(enabled) {
    const low = Boolean(enabled);
    let lightsChanged = false;
    const shadowResized = this.setShadowSize(SOFTWARE_GPU ? 512 : low ? 1024 : 2048);

    if (this.accentLights.length > 0) {
      for (const pl of this.accentLights) {
        if (pl.visible === low) {
          pl.visible = !low;
          lightsChanged = true;
        }
      }
    }
    if (this.hemiLight) {
      const wantIntensity = low ? 0.44 : 0.36;
      if (this.hemiLight.intensity !== wantIntensity) {
        this.hemiLight.intensity = wantIntensity;
      }
    }

    const changed = low !== this._lowLighting || lightsChanged || shadowResized;
    this._lowLighting = low;
    return { changed, lightsChanged, shadowResized };
  }

  /**
   * Real-time shadows on / off (the last automatic step on very slow devices, world.js): without them the
   * figures keep their soft blob shadow on the turf, and the whole shadow pass is saved.
   */
  setShadowsEnabled(on) {
    if (!this.keyLight || this.keyLight.castShadow === Boolean(on)) return false;
    this.keyLight.castShadow = Boolean(on);
    if (!on && this.keyLight.shadow?.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    return true;
  }

  dispose(scene) {
    for (const l of this.lights) {
      l.shadow?.dispose();
      scene?.remove(l);
      if (l.target) scene?.remove(l.target);
    }
    this.lights.length = 0;
    this.accentLights.length = 0;
    this.hemiLight = null;
    this.keyLight = null;

    for (const g of this.goals) g.dispose();
    this.cornerFlags?.dispose();
    this.goals.length = 0;

    this.oldCrowd?.dispose(); // (first: it shares the main crowd's kit)
    this.oldCrowd = null;
    this.parkCrowd?.dispose();
    this.parkCrowd = null;
    this.r98Crowd?.dispose();
    this.r98Crowd = null;
    (this.mainCrowd || this.crowd).dispose();
    this.oldGround?.dispose();
    this.oldGround = null;
    this.parkGround?.dispose();
    this.parkGround = null;
    this.r98Ground?.dispose();
    this.r98Ground = null;
    this.surroundings?.dispose();
    this.surroundings = null;

    for (const m of this.gradedSourceMats || []) m.dispose();
    this.sbTexture?.dispose();
    this.netTex?.dispose();
    this.flareTex?.dispose();
    this.pitchTex?.dispose();
    this.disposePitchLayouts?.();
    this.ledBoards?.dispose();
    this.coneMat?.dispose();

    this.group.traverse((c) => {
      if (c.isMesh || c.isSprite) {
        c.geometry?.dispose?.();
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        mats.forEach((m) => m?.dispose?.());
      }
    });
    scene?.remove(this.group);
  }
}
