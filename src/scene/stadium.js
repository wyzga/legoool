import * as THREE from 'three';
import { StadiumCrowd } from './crowd.js';
import { MATCH_CAMERA_SIDE } from './camera.js';
import { SECTOR_LAMPS, applyStandGrade, buildSectorLamps } from './sectorLamps.js';
import { applyBrickCorners } from './brickCorners.js';

const PITCH_LEN = 60;
const PITCH_WID = 38;
const HALF_X = PITCH_LEN / 2; // 30
const HALF_Z = PITCH_WID / 2; // 19
const GOAL_HALF_W = 3.8;
const GOAL_H = 3.0;
const GOAL_DEPTH = 2.4;

function createNightSkyDome() {
  const geo = new THREE.SphereGeometry(310, 40, 28);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.54, 0.44, -0.71).normalize() },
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
      varying vec3 vDir;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      void main() {
        vec3 d = normalize(vDir);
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
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        // vUv.y = 1 at mast apex, 0 at wide bottom end
        float along = pow(max(vUv.y, 0.0), 1.65) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float edge = abs(dot(normalize(vNormalView), normalize(vViewPos)));
        float fresnel = pow(edge, 1.8);
        // clamp: an interpolated vUv.y a hair below 0 made pow() NaN, which poisons HDR targets (postfx)
        float alpha = clamp(along * fresnel * uOpacity, 0.0, 1.0);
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

function createPitchTexture(maxAnisotropy = 8) {
  // Fits strictly inside LEGO stadium pitchTileBounds (X[-31.61, +31.61], Z[-20.57, +20.57])
  // with zero overhang into brick LED boards or team dugouts!
  const PLANE_W = 63.1;
  const PLANE_H = 40.9;
  const W = 2048;
  const H = 1328;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const toX = (wx) => ((wx + PLANE_W / 2) / PLANE_W) * W;
  const toY = (wz) => ((wz + PLANE_H / 2) / PLANE_H) * H;
  const scaleX = W / PLANE_W;
  const scaleY = H / PLANE_H;

  // Base apron emerald turf
  ctx.fillStyle = '#15622c';
  ctx.fillRect(0, 0, W, H);

  // 12 crisp alternating mowed night grass stripes across pitch length [-30, +30]
  const stripes = 12;
  const stripeW = PITCH_LEN / stripes;
  for (let i = 0; i < stripes; i++) {
    const x0 = -HALF_X + i * stripeW;
    ctx.fillStyle = i % 2 === 0 ? '#1b7a37' : '#166a2f';
    ctx.fillRect(toX(x0), toY(-HALF_Z), stripeW * scaleX + 1, PITCH_WID * scaleY);
  }

  // Subtle darker mowed apron outside touchlines
  ctx.fillStyle = 'rgba(7, 36, 17, 0.24)';
  ctx.fillRect(0, 0, W, toY(-HALF_Z));
  ctx.fillRect(0, toY(HALF_Z), W, H - toY(HALF_Z));
  ctx.fillRect(0, toY(-HALF_Z), toX(-HALF_X), PITCH_WID * scaleY);
  ctx.fillRect(toX(HALF_X), toY(-HALF_Z), W - toX(HALF_X), PITCH_WID * scaleY);

  // Subtle LEGO 6x6 pitch tile seam grid (6 cols x 4 rows across playing area!)
  ctx.strokeStyle = 'rgba(7, 38, 18, 0.20)';
  ctx.lineWidth = 2.0;
  for (let ix = 0; ix <= 6; ix++) {
    const gx = -32.4 + ix * (64.8 / 6);
    ctx.beginPath();
    ctx.moveTo(toX(gx), 0);
    ctx.lineTo(toX(gx), H);
    ctx.stroke();
  }
  for (let iz = 0; iz <= 4; iz++) {
    const gz = -20.6 + iz * (41.2 / 4);
    ctx.beginPath();
    ctx.moveTo(0, toY(gz));
    ctx.lineTo(W, toY(gz));
    ctx.stroke();
  }

  // Subtle turf specular highlight in the center under floodlights
  const centerGlow = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.48);
  centerGlow.addColorStop(0, 'rgba(135, 255, 165, 0.08)');
  centerGlow.addColorStop(0.7, 'rgba(60, 160, 90, 0.02)');
  centerGlow.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, W, H);

  // Crisp pure white pitch lines matching exact physics contract X[-30,30], Z[-19,19]
  ctx.strokeStyle = '#f6f8fa';
  ctx.fillStyle = '#f6f8fa';
  ctx.lineWidth = Math.max(4.5, 0.17 * scaleX);
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  // Touchlines & goal lines
  ctx.strokeRect(toX(-HALF_X), toY(-HALF_Z), PITCH_LEN * scaleX, PITCH_WID * scaleY);

  // Halfway line
  ctx.beginPath();
  ctx.moveTo(toX(0), toY(-HALF_Z));
  ctx.lineTo(toX(0), toY(HALF_Z));
  ctx.stroke();

  // Center circle & spot
  ctx.beginPath();
  ctx.arc(toX(0), toY(0), 5.8 * scaleX, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(toX(0), toY(0), 0.36 * scaleX, 0, Math.PI * 2);
  ctx.fill();

  // Penalty boxes, 6-yard boxes, penalty spots, and arcs
  const penDepth = 10.5;
  const penHalfW = 9.5;
  const sixDepth = 3.8;
  const sixHalfW = 5.4;
  const penSpotDist = 7.4;

  for (const side of [-1, 1]) {
    const gx = side * HALF_X;
    const bx0 = side < 0 ? gx : gx - penDepth;
    ctx.strokeRect(toX(bx0), toY(-penHalfW), penDepth * scaleX, penHalfW * 2 * scaleY);

    const sx0 = side < 0 ? gx : gx - sixDepth;
    ctx.strokeRect(toX(sx0), toY(-sixHalfW), sixDepth * scaleX, sixHalfW * 2 * scaleY);

    const spotX = gx - side * penSpotDist;
    ctx.beginPath();
    ctx.arc(toX(spotX), toY(0), 0.28 * scaleX, 0, Math.PI * 2);
    ctx.fill();

    // Penalty arc protruding outside penalty box
    const arcR = 5.2;
    const dxBox = penDepth - penSpotDist;
    const halfAngle = Math.acos(Math.min(1, dxBox / arcR));
    ctx.beginPath();
    if (side < 0) {
      ctx.arc(toX(spotX), toY(0), arcR * scaleX, -halfAngle, halfAngle);
    } else {
      ctx.arc(toX(spotX), toY(0), arcR * scaleX, Math.PI - halfAngle, Math.PI + halfAngle);
    }
    ctx.stroke();
  }

  // 4 corner arcs
  const cornerR = 1.15 * scaleX;
  const corners = [
    [-HALF_X, -HALF_Z, 0, Math.PI / 2],
    [HALF_X, -HALF_Z, Math.PI / 2, Math.PI],
    [HALF_X, HALF_Z, Math.PI, Math.PI * 1.5],
    [-HALF_X, HALF_Z, Math.PI * 1.5, Math.PI * 2],
  ];
  for (const [cx, cz, a0, a1] of corners) {
    ctx.beginPath();
    ctx.arc(toX(cx), toY(cz), cornerR, a0, a1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return { tex, width: PLANE_W, height: PLANE_H };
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

class AnimatedGoal {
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

    // Animated dynamic net panels
    this.netPanels = [];
    this.rippleTimer = 0;
    this.rippleImpact = new THREE.Vector3(bx, GOAL_H * 0.5, 0);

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

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      mesh.rotation.set(rotX, rotY, 0);
      this.group.add(mesh);

      const posAttr = geo.getAttribute('position');
      const rest = new Float32Array(posAttr.array.length);
      rest.set(posAttr.array);

      this.netPanels.push({
        mesh,
        geo,
        rest,
        tex: texClone,
        halfW: w * 0.5,
        halfH: h * 0.5,
        normalDir,
      });
    };

    const goalW = GOAL_HALF_W * 2;
    const midX = 0.5 * (gx + bx);

    // Back net
    makeNetPanel(
      goalW,
      GOAL_H * 0.94,
      14,
      8,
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
      7,
      8,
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
      7,
      8,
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
      7,
      12,
      2.6,
      7.5,
      new THREE.Vector3(midX, GOAL_H * 0.96, 0),
      0,
      -Math.PI / 2,
      new THREE.Vector3(0, 1, 0)
    );
  }

  triggerRipple(worldPos, gain = 1) {
    this.rippleTimer = 2.1;
    this.rippleGain = Number.isFinite(gain) ? gain : 1; // >1: super shot rips the net
    if (worldPos) {
      this.rippleImpact.set(worldPos.x ?? this.side * HALF_X, worldPos.y ?? 1.4, worldPos.z ?? 0);
    } else {
      this.rippleImpact.set(this.side * (HALF_X + GOAL_DEPTH), 1.4, 0);
    }
  }

  update(dt, elapsed) {
    if (this.rippleTimer <= 0) return;
    this.rippleTimer = Math.max(0, this.rippleTimer - dt);
    const amp = (this.rippleTimer / 2.1) * (this.rippleTimer / 2.1);

    for (const panel of this.netPanels) {
      const posAttr = panel.geo.getAttribute('position');
      const arr = posAttr.array;
      const rest = panel.rest;
      const invW = 1 / Math.max(panel.halfW, 0.01);
      const invH = 1 / Math.max(panel.halfH, 0.01);

      for (let i = 0; i < posAttr.count; i++) {
        const ix = i * 3;
        const rx = rest[ix];
        const ry = rest[ix + 1];
        const rz = rest[ix + 2];

        // Pin outer border vertices neatly to frame posts
        const u = 1 - Math.abs(rx) * invW;
        const v = 1 - Math.abs(ry) * invH;
        const pin = Math.max(0, Math.min(1, u * 2.2)) * Math.max(0, Math.min(1, v * 2.2));

        if (amp <= 0.001) {
          arr[ix + 2] = rz;
        } else {
          const wave =
            Math.sin(rx * 2.1 + elapsed * 18.0) * 0.55 +
            Math.cos(ry * 2.7 - elapsed * 14.0) * 0.45;
          const bulge = (0.52 * amp + wave * 0.28 * amp) * (this.rippleGain ?? 1);
          arr[ix + 2] = rz + bulge * pin;
        }
      }
      posAttr.needsUpdate = true;
    }
  }

  dispose() {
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

    this.netTex = createNetTexture();
    this.flareTex = createLampFlareTexture();
    this.coneMat = createFloodlightConeMaterial();
  }

  async init(scene, gltfLoader, manifest, maxAnisotropy = 8) {
    scene.add(this.group);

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
          lname.includes('microplayer')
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
            m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, 1.25);
            this.nativeLedMats.push(m);
            node.receiveShadow = false;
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

      // Build zero-cost index-swap camera-side cutaway buffers for unobstructed Match cameras
      this._prepareCameraSideCutaway(model, scaleVec, offset);

      // The display-set "Collector plaque" next to the stadium isn't wanted in the game
      const plaqueNodes = [];
      model.traverse((node) => {
        if ((node.name || '').toLowerCase().startsWith('10_collector_plaque')) plaqueNodes.push(node);
      });
      for (const node of plaqueNodes) node.parent?.remove(node);

      this.stadiumModel = model;
      this.group.add(model);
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
    this.group.add(tableFloor);

    // 4. Crisp 6v6 emerald night grass pitch & razor-sharp markings at Y = 0
    const { tex: pitchTex, width: pw, height: ph } = createPitchTexture(maxAnisotropy);
    this.pitchTex = pitchTex;
    const pitchMat = new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.76,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const pitchMesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), pitchMat);
    pitchMesh.rotation.x = -Math.PI / 2;
    pitchMesh.position.y = 0.004;
    pitchMesh.receiveShadow = true;
    pitchMesh.name = 'PlayablePitchOverlay';
    this.group.add(pitchMesh);

    // Clean emerald turf carpet inside both goal pockets (X in [-32.45, -30] & [+30, +32.45])
    const goalTurfMat = new THREE.MeshStandardMaterial({
      color: 0x135927,
      roughness: 0.8,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const goalTurfGeo = new THREE.PlaneGeometry(GOAL_DEPTH + 0.1, GOAL_HALF_W * 2 + 0.2);
    for (const side of [-1, 1]) {
      const gt = new THREE.Mesh(goalTurfGeo, goalTurfMat);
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

    // 6. If GLB didn't expose Scoreboard_Main material, mount twin clean stadium LED scoreboards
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
          graded.set(key, applyStandGrade(m.clone(), dim));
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
        } else {
          kept.push(i0, i1, i2);
        }
      }

      if (culledAny) {
        const IndexArr = posAttr.count > 65535 ? Uint32Array : Uint16Array;
        const matchIndex = new THREE.BufferAttribute(new IndexArr(kept), 1);
        this.cutawayEntries.push({ geo, fullIndex, matchIndex });
      }
    });
  }

  setMatchCutaway(enabled) {
    const next = Boolean(enabled);
    this.matchCutawayActive = next;
    for (const entry of this.cutawayEntries) {
      entry.geo.setIndex(next ? entry.matchIndex : entry.fullIndex);
    }
    for (const obj of this.cutawayObjects) {
      obj.visible = !next;
    }
    this.crowd.setMatchCutaway(next);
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
      if (sz === this.cutawaySide) {
        board.visible = !this.matchCutawayActive;
        this.cutawayObjects.push(board);
      }
    }
  }

  _buildLightingAndFloodlights(scene, alignedFloodlights, meta) {
    // Deep dramatic night sky ambient + dark emerald ground bounce so stadium exterior reads true NIGHT!
    const hemi = new THREE.HemisphereLight(0x5a82c4, 0x0c1b11, 0.36);
    scene.add(hemi);
    this.lights.push(hemi);

    // Primary crisp floodlight shadow caster
    const keyLight = new THREE.DirectionalLight(0xf2f7ff, 1.48);
    keyLight.position.set(16, 46, 22);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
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
    this.lights.push(keyLight);

    // Subtle cool night moonlight / opposite-stand rim fill
    const fillLight = new THREE.DirectionalLight(0x9bc0ff, 0.52);
    fillLight.position.set(-18, 38, -26);
    scene.add(fillLight);
    scene.add(fillLight.target);
    this.lights.push(fillLight);

    // Focused blazing stadium floodlight spotlights concentrating vivid pools onto the 60x38 pitch & players!
    const pitchSpotSpecs = [
      { pos: [-16, 33.5, -20], target: [-11, 0, 2] },
      { pos: [16, 33.5, -20], target: [11, 0, 2] },
      { pos: [0, 33.5, 20], target: [0, 0, -2] },
    ];
    for (const sp of pitchSpotSpecs) {
      const spot = new THREE.SpotLight(0xf6faff, 68, 92, Math.PI / 3.1, 0.62, 1.12);
      spot.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
      spot.target.position.set(sp.target[0], sp.target[1], sp.target[2]);
      scene.add(spot);
      scene.add(spot.target);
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
    for (const spec of accentSpecs) {
      const pl = new THREE.PointLight(spec.color, spec.intensity, spec.dist, 1.45);
      pl.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      scene.add(pl);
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

  updateScoreboard(score = { red: 0, blue: 0 }, clockSec = 0, half = 1, goalFlashTeam = null, stoppageSec = 0) {
    const r = score?.red ?? 0;
    const b = score?.blue ?? 0;
    const secInt = Math.max(0, Math.floor(clockSec || 0));
    const added = stoppageSec > 0 ? Math.floor(stoppageSec) : -1; // stoppage time: "02:00 +7"
    const flash = goalFlashTeam || (this.goalFlashTimer > 0 ? this.goalFlashTeam : null);
    const key = `${r}:${b}:${secInt}:${added}:${half}:${flash || ''}`;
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
      ctx.fillStyle = flash === 'red' ? '#c8102e' : '#0a4bc4';
      ctx.fillRect(14, 30, W - 28, H - 44);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 84px "Arial Black", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GOOOOL!', W / 2, H * 0.44);
      ctx.fillStyle = '#ffe156';
      ctx.font = '800 38px Arial, sans-serif';
      ctx.fillText(
        flash === 'red' ? 'WISŁA CZERWONI' : 'WISŁA NIEBIESCY',
        W / 2,
        H * 0.72
      );
    } else {
      // Header
      ctx.fillStyle = '#a9c4ee';
      ctx.font = '700 26px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`WISŁA KRAKÓW  •  ${half}. POŁOWA`, W / 2, 58);

      // Red badge + Blue badge
      ctx.fillStyle = '#c8102e';
      ctx.fillRect(24, 102, 186, 152);
      ctx.fillStyle = '#0a4bc4';
      ctx.fillRect(W - 210, 102, 186, 152);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 24px "Arial Black", Arial, sans-serif';
      ctx.fillText('CZERWONI', 117, 136);
      ctx.fillText('NIEBIESCY', W - 117, 136);

      ctx.font = '900 84px "Arial Black", Arial, sans-serif';
      ctx.fillText(String(r), 117, 206);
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

  triggerNetRipple(side, impactPos, gain = 1) {
    const targetSide = side === 'left' || side === -1 ? -1 : 1;
    const goal = this.goals.find((g) => g.side === targetSide);
    if (goal) goal.triggerRipple(impactPos, gain);
  }

  triggerGoalBanner(team) {
    this.goalFlashTeam = team;
    this.goalFlashTimer = 3.0;
    this.sbLastKey = '';
    this.crowd.triggerGoal(team);
  }

  triggerCrowdExcitement(level = 0.85) {
    this.crowd.triggerExcitement(level);
  }

  update(dt) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.elapsed += step;

    if (this.skyDome?.material?.uniforms?.uTime) {
      this.skyDome.material.uniforms.uTime.value = this.elapsed;
    }

    if (this.goalFlashTimer > 0) {
      this.goalFlashTimer = Math.max(0, this.goalFlashTimer - step);
      const pulse = 0.65 + 0.35 * Math.sin(this.elapsed * 18);
      const flashHex = this.goalFlashTeam === 'red' ? 0xff2a44 : 0x2684ff;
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
      const pulse = 1 + Math.sin(this.elapsed * 2.2 + fs.phase) * 0.035;
      fs.sprite.scale.set(fs.baseScale * pulse, fs.baseScale * 0.54 * pulse, 1);
    }

    // Dynamic goal net ripples
    for (const g of this.goals) {
      g.update(step, this.elapsed);
    }

    // Seated LEGO crowd ambient sway, wave & goal jump animations
    this.crowd.update(step);
  }

  dispose(scene) {
    for (const l of this.lights) {
      scene?.remove(l);
      if (l.target) scene?.remove(l.target);
    }
    this.lights.length = 0;

    for (const g of this.goals) g.dispose();
    this.goals.length = 0;

    this.crowd.dispose();

    for (const m of this.gradedSourceMats || []) m.dispose();
    this.sbTexture?.dispose();
    this.netTex?.dispose();
    this.flareTex?.dispose();
    this.pitchTex?.dispose();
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
