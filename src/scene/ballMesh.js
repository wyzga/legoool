import * as THREE from 'three';
import { oppGoalX } from '../game/sides.js';

const TARGET_BALL_RADIUS = 0.44;
const TRAIL_COUNT = 18; // samples of the streak behind a fast ball (one ribbon mesh, one draw call)
const TRAIL_COUNT_RICH = 32; // ...on strong devices (setRichTrail): a longer, finer ribbon
const STUD_POOL = 84;
const SPARK_POOL = 90;
const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);

// How a struck ball reads on screen. Speeds in pitch units / s (a tap shot leaves at ~22, a thunderbolt at ~46,
// a firm pass at ~25).
const BALL_FEEL = Object.freeze({
  TRAIL_MIN_SPEED: 13.5, // slower balls leave no streak
  TRAIL_LIFE: 0.26, // s
  TRAIL_TAIL_SHARE: 0.45, // this share of a full-length streak, at its far end, narrows and fades to a point
  TRAIL_HALF_WIDTH_SHOT: 0.4, // at the ball; tapers to a point (ball radius 0.44)
  TRAIL_HALF_WIDTH_PASS: 0.25,
  // Strong devices (world.js: setRichTrail): the streak lives longer, is drawn by a shader (a thin bright
  // core that feeds the bloom, a soft body in the team colour, wisps streaming back along it) and a hard
  // shot sheds a few embers.
  RICH_TRAIL_LIFE: 0.42,
  RICH_HALF_WIDTH_SHOT: 0.54,
  RICH_HALF_WIDTH_PASS: 0.33,
  EMBER_MIN_SPEED: 26, // shots faster than this shed embers...
  EMBER_EVERY: 0.034, // ...one every this many seconds
  SHOT_HOT_FROM: 22, // shots: the streak's head goes white-hot between these speeds
  SHOT_HOT_FULL: 44,
  STRETCH_FROM: 20, // the ball stretches along its flight between these speeds (volume kept)...
  STRETCH_FULL: 46,
  STRETCH_MAX: 0.36, // ...up to this much longer
  FLASH_SEC: 0.13, // boot-on-ball flash when a shot is struck
  FLASH_MIN_SPEED: 21,
  FLASH_SIZE: 2.0, // + FLASH_SIZE_POWER at full pace
  FLASH_SIZE_POWER: 2.6,
});

function smooth01(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Soft-edged strip for the ball streak: opaque along the middle, fading to both long edges (u across). */
function createStreakTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 4;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 32, 0);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.68, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The rich streak (strong devices): same ribbon geometry, drawn by a shader instead of the strip texture. */
function createRichTrailMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float along;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vAlong;
      void main() {
        vColor = color;
        vUv = uv;
        vAlong = along;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vAlong;
      void main() {
        float x = abs(vUv.x - 0.5) * 2.0; // 0 on the centre line .. 1 at the edge
        float body = pow(max(0.0, 1.0 - x), 1.25);
        float core = exp(-x * x * 26.0);
        // wisps streaming back from the ball (vAlong = metres behind it), showing toward the edges
        float w1 = sin(vAlong * 8.0 - uTime * 27.0 + x * 5.0) * 0.5 + 0.5;
        float w2 = sin(vAlong * 19.0 - uTime * 43.0 - x * 9.0) * 0.5 + 0.5;
        float wisps = mix(1.0, 0.3 + 0.95 * w1 * w2 + 0.3 * w1, smoothstep(0.12, 0.7, x));
        float lum = max(vColor.r, max(vColor.g, vColor.b));
        vec3 hot = mix(vColor, vec3(lum), 0.6) * 1.9; // the core: whitened, above 1 (bloom picks it up)
        gl_FragColor = vec4(vColor * body * 1.05 * wisps + hot * core, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

function createSoftShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.38)');
  grad.addColorStop(0.8, 'rgba(0, 0, 0, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 240, 195, 0.72)');
  grad.addColorStop(0.65, 'rgba(255, 190, 90, 0.18)');
  grad.addColorStop(1.0, 'rgba(255, 150, 40, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Impact star for the strike flash: a hot core with eight rays (four long, four short). */
function createImpactTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const core = ctx.createRadialGradient(c, c, 1, c, c, c * 0.5);
  core.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  core.addColorStop(0.4, 'rgba(255, 244, 210, 0.7)');
  core.addColorStop(1.0, 'rgba(255, 220, 150, 0.0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);
  ctx.translate(c, c);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  for (let k = 0; k < 8; k++) {
    const len = k % 2 === 0 ? c * 0.98 : c * 0.6;
    const w = k % 2 === 0 ? 5.5 : 4;
    ctx.beginPath();
    ctx.moveTo(0, -w);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, w);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(Math.PI / 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFallbackSoccerBall() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f6f7f9';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#181c22';
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 8; col++) {
      if ((row + col) % 2 === 0) {
        const cx = (col + 0.5) * 64;
        const cy = (row + 0.5) * 64;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a = -Math.PI / 2 + (k * Math.PI * 2) / 5;
          const px = cx + Math.cos(a) * 18;
          const py = cy + Math.sin(a) * 18;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.SphereGeometry(TARGET_BALL_RADIUS, 28, 20);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.22,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// MECZ Z 1932 (world.setVenue('park1932')): the ball of its day - brown leather in 18 panels (three strips to each
// face of a cube, the strips of the next face across them), dark stitched seams, puffy panels, worn patches and a
// laced slot on one panel. A cube made round (each face a texture: strips one way or the other).
function leatherFace(vertical, lace, seed) {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const g = canvas.getContext('2d');
  let s = seed;
  const rnd = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
  if (vertical) {
    g.translate(S, 0);
    g.rotate(Math.PI / 2);
  }
  const tones = ['#6e3b1d', '#62331a', '#74411f'];
  for (let i = 0; i < 3; i++) {
    const y0 = (i * S) / 3;
    const h = S / 3;
    g.fillStyle = tones[(i + seed) % 3];
    g.fillRect(0, y0, S, h);
    // the panel's puff: lighter across its middle, darker at the seams
    const gr = g.createLinearGradient(0, y0, 0, y0 + h);
    gr.addColorStop(0, 'rgba(20,8,2,0.55)');
    gr.addColorStop(0.25, 'rgba(255,200,150,0.05)');
    gr.addColorStop(0.5, 'rgba(255,214,170,0.12)');
    gr.addColorStop(0.75, 'rgba(255,200,150,0.04)');
    gr.addColorStop(1, 'rgba(20,8,2,0.55)');
    g.fillStyle = gr;
    g.fillRect(0, y0, S, h);
  }
  // the ends of the strips (the cube's edges) darker too
  for (const x of [0, S]) {
    const gr = g.createLinearGradient(x, 0, x === 0 ? 26 : S - 26, 0);
    gr.addColorStop(0, 'rgba(20,8,2,0.55)');
    gr.addColorStop(1, 'rgba(20,8,2,0)');
    g.fillStyle = gr;
    g.fillRect(x === 0 ? 0 : S - 26, 0, 26, S);
  }
  // worn leather: lighter scuffs and dark grain
  for (let k = 0; k < 90; k++) {
    g.fillStyle = rnd() < 0.5 ? `rgba(196,140,90,${0.04 + rnd() * 0.08})` : `rgba(30,12,4,${0.05 + rnd() * 0.1})`;
    g.beginPath();
    g.ellipse(rnd() * S, rnd() * S, 2 + rnd() * 14, 1 + rnd() * 6, rnd() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  // the seams with their stitches (between the strips and round the face)
  g.strokeStyle = '#1e0d05';
  g.lineWidth = 3;
  g.beginPath();
  for (const y of [S / 3, (2 * S) / 3]) {
    g.moveTo(0, y);
    g.lineTo(S, y);
  }
  g.rect(1.5, 1.5, S - 3, S - 3);
  g.stroke();
  g.fillStyle = 'rgba(214,170,120,0.55)';
  for (const y of [S / 3, (2 * S) / 3]) for (let x = 6; x < S; x += 12) g.fillRect(x, y - 4, 2, 8);
  // the lace: a slot with the crossed thong in the middle strip
  if (lace) {
    const cx = S / 2;
    const cy = S / 2;
    g.fillStyle = '#2a1408';
    g.fillRect(cx - 46, cy - 9, 92, 18);
    g.strokeStyle = '#c9a77a';
    g.lineWidth = 3;
    g.beginPath();
    for (let x = cx - 40; x <= cx + 34; x += 12) {
      g.moveTo(x, cy - 12);
      g.lineTo(x + 6, cy + 12);
      g.moveTo(x + 6, cy - 12);
      g.lineTo(x, cy + 12);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The 1932 / 1936 leather ball (also the 1936 film's walkout ball: game/parkFilm1932.js). */
export function createLeatherBall() {
  const geo = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize().multiplyScalar(TARGET_BALL_RADIUS);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  // faces px nx py ny pz nz: strips along y on the x faces, along z on the y faces, along x on the z faces
  const mat = (vertical, lace, seed) =>
    new THREE.MeshStandardMaterial({ map: leatherFace(vertical, lace, seed), roughness: 0.58, metalness: 0 });
  const mesh = new THREE.Mesh(geo, [mat(true, false, 3), mat(true, false, 7), mat(true, false, 11), mat(true, false, 13), mat(false, true, 17), mat(false, false, 19)]);
  mesh.name = 'Ball_Leather_1932';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export class BallVisual {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'BallAndFxGroup';

    // ballPivot: the ball's position; at speed it also turns to face the flight and stretches along it.
    // ballSpin (inside): the model and its rolling / side-spin rotation, kept in world terms (_spin).
    this.ballPivot = new THREE.Group();
    this.ballPivot.position.set(0, TARGET_BALL_RADIUS, 0);
    this.group.add(this.ballPivot);
    this.ballSpin = new THREE.Group();
    this.ballPivot.add(this.ballSpin);

    this.radius = TARGET_BALL_RADIUS;
    this.ballModel = null;
    this.prevPos = new THREE.Vector3(0, TARGET_BALL_RADIUS, 0);
    this.hasPrev = false;
    this.speed = 0; // last synced ball speed (u/s): the net ripple scales with it (world.triggerGoalFx)

    this._rollAxis = new THREE.Vector3();
    this._deltaQuat = new THREE.Quaternion();
    this._spin = new THREE.Quaternion();
    this._velVec = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._side = new THREE.Vector3();
    this._toCam = new THREE.Vector3();
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._stretch = 1;
    this._wasShot = false;
    this._prevOffset = { x: 0, y: 0, z: 0 }; // last renderOffset (update)

    // Grounded soft shadow blob
    this.shadowTex = createSoftShadowTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.45), this.shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.set(0, 0.024, 0);
    this.group.add(this.shadowMesh);

    // Streak behind a fast ball: one camera-facing ribbon through the last TRAIL_COUNT positions, tapering
    // and fading toward the tail (shots: wide, white-hot at the ball; firm passes: a thin team-coloured line).
    // trailSamples[0] is the newest; replay.js clears the streak with trailSamples.length = 0.
    this.glowTex = createGlowTexture();
    this.streakTex = createStreakTexture();
    this.trailSamples = [];
    this._trailPool = [];
    for (let i = 0; i < TRAIL_COUNT_RICH + 2; i++) {
      this._trailPool.push({ x: 0, y: 0, z: 0, life: 0, r: 1, g: 1, b: 1, intensity: 0, half: 0, hot: 0 });
    }
    this._trailNext = 0;
    this._rich = false; // setRichTrail
    this._trailCount = TRAIL_COUNT;
    this._trailLife = BALL_FEEL.TRAIL_LIFE;
    this._emberAcc = 0;
    const rows = TRAIL_COUNT_RICH + 1; // + the ball itself
    this._trailPos = new Float32Array(rows * 2 * 3);
    this._trailCol = new Float32Array(rows * 2 * 3);
    this._trailAlong = new Float32Array(rows * 2); // metres behind the ball (the rich streak's wisps)
    const trailUv = new Float32Array(rows * 2 * 2);
    const trailIdx = [];
    for (let i = 0; i < rows; i++) {
      trailUv[i * 4] = 0;
      trailUv[i * 4 + 1] = 0.5;
      trailUv[i * 4 + 2] = 1;
      trailUv[i * 4 + 3] = 0.5;
      if (i < rows - 1) {
        const a = i * 2;
        trailIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this._trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(this._trailCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.trailGeo.setAttribute('uv', new THREE.BufferAttribute(trailUv, 2));
    this.trailGeo.setAttribute('along', new THREE.BufferAttribute(this._trailAlong, 1).setUsage(THREE.DynamicDrawUsage));
    this.trailGeo.setIndex(trailIdx);
    this.trailGeo.setDrawRange(0, 0);
    this.trailMat = new THREE.MeshBasicMaterial({
      map: this.streakTex,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.trailMatRich = createRichTrailMaterial();
    this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.group.add(this.trailMesh);

    // Boot-on-ball flash: one additive impact star at the strike point, gone in a few frames
    this.impactTex = createImpactTexture();
    this.flashMat = new THREE.MeshBasicMaterial({
      map: this.impactTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.flashMat);
    this.flashMesh.visible = false;
    this.flashMesh.renderOrder = 5;
    this.group.add(this.flashMesh);
    this._flashT = 0;
    this._flashSize = 1;

    // Celebratory 3D LEGO studs (InstancedMesh)
    this.studs = [];
    const studGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.14, 12);
    const studMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.08,
      emissive: 0x222222,
      emissiveIntensity: 0.35,
    });
    this.studInstanced = new THREE.InstancedMesh(studGeo, studMat, STUD_POOL);
    this.studInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.studInstanced.frustumCulled = false;
    this.studInstanced.visible = false;
    this.group.add(this.studInstanced);

    for (let i = 0; i < STUD_POOL; i++) {
      this.studs.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        scale: 1,
      });
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.studInstanced.setMatrixAt(i, this._dummy.matrix);
      this.studInstanced.setColorAt(i, this._color.setHex(0xffffff));
    }
    this.studInstanced.instanceMatrix.needsUpdate = true;
    if (this.studInstanced.instanceColor) this.studInstanced.instanceColor.needsUpdate = true;

    // Additive spark particles (Points)
    this.sparks = [];
    const sparkPositions = new Float32Array(SPARK_POOL * 3);
    const sparkColors = new Float32Array(SPARK_POOL * 3);
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
    this.sparkMat = new THREE.PointsMaterial({
      size: 0.85,
      map: this.glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.sparkPoints.visible = false;
    this.group.add(this.sparkPoints);

    for (let i = 0; i < SPARK_POOL; i++) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        color: new THREE.Color(0xffffff),
        life: 0,
        maxLife: 1,
      });
    }
  }

  async init(gltfLoader, manifest) {
    const ballPath =
      manifest?.paths?.ball ||
      manifest?.ball?.path ||
      manifest?.assets?.ball ||
      `${import.meta.env.BASE_URL}assets/ball.glb`;

    try {
      const gltf = await gltfLoader.loadAsync(ballPath);
      const model = gltf.scene;

      // Center & normalize ball radius to TARGET_BALL_RADIUS (0.44)
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const measuredRadius =
        Math.max(size.x, size.y, size.z) * 0.5 ||
        manifest?.ball?.radius ||
        manifest?.ballRadius ||
        0.005;

      const scale = TARGET_BALL_RADIUS / measuredRadius;
      model.position.sub(center);

      const wrapper = new THREE.Group();
      wrapper.add(model);
      wrapper.scale.setScalar(scale);

      wrapper.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            mats.forEach((m) => {
              if ('roughness' in m) m.roughness = Math.min(m.roughness ?? 0.25, 0.28);
              if ('envMapIntensity' in m) m.envMapIntensity = 1.25;
            });
          }
        }
      });

      this.ballModel = wrapper;
      this.ballSpin.add(wrapper);
      if (this.leather) wrapper.visible = false; // (1932 chosen before the model came)
    } catch (err) {
      console.warn('[BallVisual] Failed to load ball.glb, using procedural soccer ball:', err);
      this.ballModel = createFallbackSoccerBall();
      this.ballSpin.add(this.ballModel);
      if (this.leather) this.ballModel.visible = false;
    }
  }

  /** MECZ Z 1932: the brown leather ball of its day instead of today's (built on the first use); off: today's. */
  setLeather(on) {
    this.leather = Boolean(on);
    if (on && !this.leatherModel) {
      this.leatherModel = createLeatherBall();
      this.ballSpin.add(this.leatherModel);
    }
    if (this.leatherModel) this.leatherModel.visible = this.leather;
    if (this.ballModel) this.ballModel.visible = !this.leather;
  }

  setVisible(visible) {
    this.ballPivot.visible = visible;
    this.shadowMesh.visible = visible;
    if (!visible) {
      this.trailSamples.length = 0;
      this.trailMesh.visible = false;
      this.flashMesh.visible = false;
      this._flashT = 0;
    }
  }

  /** Boot-on-ball flash at pos; power 0..1 sets its size and brightness. */
  triggerStrikeFlash(pos, power = 0.6, tint = 0xffffff) {
    const p = Math.min(1, Math.max(0, power));
    this.flashMesh.position.set(pos?.x ?? 0, Math.max(0.3, pos?.y ?? TARGET_BALL_RADIUS), pos?.z ?? 0);
    this.flashMat.color.setHex(tint).lerp(this._color.setHex(0xffffff), 0.55);
    this._flashSize = BALL_FEEL.FLASH_SIZE + BALL_FEEL.FLASH_SIZE_POWER * p;
    this._flashPeak = 0.7 + 0.3 * p;
    this._flashT = BALL_FEEL.FLASH_SEC;
  }

  triggerGoalBurst(team, goalPos) {
    const origin = new THREE.Vector3(
      goalPos?.x ?? oppGoalX(team),
      Math.max(1.2, goalPos?.y ?? 1.5),
      goalPos?.z ?? 0
    );
    const inwardX = origin.x >= 0 ? -1 : 1;

    const palette =
      team === 'red'
        ? [0xd9102e, 0xff2a48, 0xffffff, 0xffd23f, 0x0a4bc4]
        : [0x0a4bc4, 0x2c82ff, 0xffffff, 0xffd23f, 0xd9102e];

    // Burst 3D LEGO studs
    let spawned = 0;
    for (let i = 0; i < STUD_POOL && spawned < 72; i++) {
      const s = this.studs[i];
      if (s.active && spawned > 30) continue;
      s.active = true;
      s.pos.set(
        origin.x + (Math.random() - 0.5) * 1.4,
        origin.y + (Math.random() - 0.5) * 1.2,
        origin.z + (Math.random() - 0.5) * 4.2
      );
      const speed = 7 + Math.random() * 14;
      const spreadAngle = (Math.random() - 0.5) * Math.PI * 0.85;
      s.vel.set(
        inwardX * Math.cos(spreadAngle) * speed * (0.65 + Math.random() * 0.55),
        6.5 + Math.random() * 11.5,
        Math.sin(spreadAngle) * speed * 1.15
      );
      s.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      s.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      );
      s.maxLife = 1.8 + Math.random() * 1.4;
      s.life = s.maxLife;
      s.scale = 0.85 + Math.random() * 0.75;

      const hex = palette[spawned % palette.length];
      this.studInstanced.setColorAt(i, this._color.setHex(hex));
      spawned++;
    }
    if (this.studInstanced.instanceColor) this.studInstanced.instanceColor.needsUpdate = true;

    // Burst glowing sparks
    this._spawnSparks(origin, inwardX, 65, palette, 16);
  }

  triggerPostSpark(pos) {
    const origin = new THREE.Vector3(pos?.x ?? 0, pos?.y ?? 1.5, pos?.z ?? 0);
    const inwardX = origin.x >= 0 ? -1 : 1;
    this._spawnSparks(origin, inwardX, 24, [0xffffff, 0xffe484, 0xffaa33], 10);
  }

  /** Bright glove impact spark burst on goalkeeper diving & spectacular saves. */
  triggerSaveSpark(pos, team = 'red', spectacular = false) {
    const origin = new THREE.Vector3(pos?.x ?? 0, Math.max(0.5, pos?.y ?? 1.3), pos?.z ?? 0);
    const inwardX = origin.x >= 0 ? -1 : 1;
    const palette = spectacular
      ? [0xffffff, 0xff4fa8, 0xd4ff28, 0xffe878]
      : team === 'red'
        ? [0xffffff, 0xff62b0, 0xd4ff28]
        : [0xffffff, 0x70c8ff, 0xd4ff28];
    this._spawnSparks(origin, inwardX, spectacular ? 36 : 20, palette, spectacular ? 13.5 : 9.5);
  }

  /** Crisp boot-strike sparks on powerful shots & one-touch volleys. */
  triggerKickSpark(pos, power = 0.8, team = 'red') {
    const origin = new THREE.Vector3(pos?.x ?? 0, Math.max(0.35, pos?.y ?? 0.45), pos?.z ?? 0);
    const inwardX = team === 'red' ? 1 : -1;
    const count = power >= 0.85 ? 18 : 11;
    const palette = team === 'red' ? [0xffffff, 0xffe066, 0xff5a4f] : [0xffffff, 0x99d8ff, 0xffe066];
    this._spawnSparks(origin, inwardX, count, palette, 7.5 + power * 4.5);
  }

  _spawnSparks(origin, inwardX, count, palette, speedScale) {
    let spawned = 0;
    for (let i = 0; i < SPARK_POOL && spawned < count; i++) {
      const p = this.sparks[i];
      if (p.active) continue;
      p.active = true;
      p.pos.set(
        origin.x + (Math.random() - 0.5) * 0.6,
        origin.y + (Math.random() - 0.5) * 0.6,
        origin.z + (Math.random() - 0.5) * 0.9
      );
      const theta = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.95) * speedScale;
      p.vel.set(
        inwardX * Math.abs(Math.cos(theta)) * spd + (Math.random() - 0.5) * 4,
        3.5 + Math.random() * speedScale * 0.75,
        Math.sin(theta) * spd
      );
      p.color.setHex(palette[spawned % palette.length]);
      p.maxLife = 0.65 + Math.random() * 0.85;
      p.life = p.maxLife;
      spawned++;
    }
  }

  /** Strong devices: the longer shader-drawn streak with embers (world.js; off again if the device struggles). */
  setRichTrail(on) {
    on = Boolean(on);
    if (on === this._rich) return;
    this._rich = on;
    this._trailCount = on ? TRAIL_COUNT_RICH : TRAIL_COUNT;
    this._trailLife = on ? BALL_FEEL.RICH_TRAIL_LIFE : BALL_FEEL.TRAIL_LIFE;
    this.trailMesh.material = on ? this.trailMatRich : this.trailMat;
    this.trailSamples.length = 0;
    this.trailMesh.visible = false;
  }

  /** One ember dropped behind a hard shot (rich streak): drifts off the line, falls and fades. */
  _shedEmber(x, y, z, hex) {
    for (let i = 0; i < SPARK_POOL; i++) {
      const p = this.sparks[i];
      if (p.active) continue;
      p.active = true;
      p.pos.set(x + (Math.random() - 0.5) * 0.3, y + (Math.random() - 0.5) * 0.3, z + (Math.random() - 0.5) * 0.3);
      p.vel.set((Math.random() - 0.5) * 2.6, 0.4 + Math.random() * 1.6, (Math.random() - 0.5) * 2.6);
      p.color.setHex(hex);
      p.maxLife = 0.28 + Math.random() * 0.3;
      p.life = p.maxLife;
      return;
    }
  }

  /**
   * Camera-facing ribbon through the ball (while it is still fast enough to leave a streak) and the trail
   * samples, newest first: full width and brightness at the ball, a dim point at the tail.
   */
  _buildTrail(camera, withBall) {
    const samples = this.trailSamples;
    const n = samples.length;
    const lead = withBall ? 1 : 0;
    const rows = n + lead;
    if (!camera || !this.ballPivot.visible || n === 0 || rows < 2) {
      if (this.trailMesh.visible) this.trailMesh.visible = false;
      return;
    }
    const pos = this._trailPos;
    const col = this._trailCol;
    const cam = camera.position;
    const ball = this.ballPivot.position;
    const side = this._side;
    side.set(0, 1, 0);
    const along = this._trailAlong;
    const life = this._trailLife;
    const tailRows = this._trailCount * BALL_FEEL.TRAIL_TAIL_SHARE;
    let run = 0;
    let lastP = null;
    for (let k = 0; k < rows; k++) {
      const s = samples[Math.max(0, k - lead)];
      const p = k < lead ? ball : s;
      if (lastP) run += Math.hypot(p.x - lastP.x, p.y - lastP.y, p.z - lastP.z);
      lastP = p;
      along[k * 2] = along[k * 2 + 1] = run;
      const a = k - 1 < lead ? (k === 0 ? p : ball) : samples[k - 1 - lead];
      const b = k + 1 < rows ? samples[k + 1 - lead] : p;
      // side = tangent x view direction (kept from the previous row where the two are parallel)
      this._dir.set(a.x - b.x, a.y - b.y, a.z - b.z);
      this._toCam.set(cam.x - p.x, cam.y - p.y, cam.z - p.z);
      this._dir.cross(this._toCam);
      const len = this._dir.length();
      if (len > 1e-5) side.copy(this._dir).multiplyScalar(1 / len);
      const t = k < lead ? 1 : Math.max(0, s.life / life);
      // the far end always comes to a faint point, also while the streak is young (just struck: its oldest
      // sample is still fresh, and the streak used to start at the boot with a blunt full-width edge)
      const e = Math.min(1, (rows - 1 - k) / Math.max(1, Math.min(rows - 1, tailRows)));
      const tail = e * e * (3 - 2 * e);
      // no wider than the ball where it leaves it, its full width a metre and a half behind
      const wide = s.half * (0.1 + 0.9 * t) * (0.05 + 0.95 * tail);
      const half = Math.min(wide, this.radius * 0.8 + Math.min(1, run / 1.5) * wide);
      const fade = Math.min(1, t * Math.sqrt(t) * s.intensity * (1 + 0.35 * s.hot)) * tail;
      const hot = s.hot * t * t * t * t; // white only right behind the ball, the team colour after it
      const o = k * 6;
      pos[o] = p.x - side.x * half;
      pos[o + 1] = p.y - side.y * half;
      pos[o + 2] = p.z - side.z * half;
      pos[o + 3] = p.x + side.x * half;
      pos[o + 4] = p.y + side.y * half;
      pos[o + 5] = p.z + side.z * half;
      col[o] = col[o + 3] = (s.r + (1 - s.r) * hot) * fade;
      col[o + 1] = col[o + 4] = (s.g + (1 - s.g) * hot) * fade;
      col[o + 2] = col[o + 5] = (s.b + (1 - s.b) * hot) * fade;
    }
    this.trailGeo.attributes.position.needsUpdate = true;
    this.trailGeo.attributes.color.needsUpdate = true;
    if (this._rich) this.trailGeo.attributes.along.needsUpdate = true;
    this.trailGeo.setDrawRange(0, (rows - 1) * 6);
    this.trailMesh.visible = true;
  }

  /**
   * cinematic: a film camera is running (super shots, replays...): no stretch / strike flash / hot streak.
   * renderOffset: { x, y, z } drawn on top of the physics position (ballContact.js: dribble touches, first
   * touch); the spin follows the drawn motion.
   */
  update(ballState, dt, camera, { cinematic = false, renderOffset = null } = {}) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const F = BALL_FEEL;
    let trailHead = false; // the streak starts at the ball itself this frame

    if (ballState?.pos) {
      const r = ballState.radius || this.radius;
      const ox = renderOffset?.x || 0;
      const oy = renderOffset?.y || 0;
      const oz = renderOffset?.z || 0;
      const bx = (ballState.pos.x ?? 0) + ox;
      const by = Math.max(r, (ballState.pos.y ?? r) + oy);
      const bz = (ballState.pos.z ?? 0) + oz;

      this.ballPivot.position.set(bx, by, bz);

      // Authentic rolling / airborne spin (+ the rate of change of the drawn offset: a touch spins it up)
      // (speed, streak, stretch and flash stay on the physics velocity)
      const po = this._prevOffset;
      const hasVel = Boolean(ballState.vel);
      const dox = this.hasPrev && hasVel ? (ox - po.x) / step : 0;
      const doz = this.hasPrev && hasVel ? (oz - po.z) / step : 0;
      po.x = ox;
      po.y = oy;
      po.z = oz;
      const vx = ballState.vel?.x ?? (this.hasPrev ? (bx - this.prevPos.x) / step : 0);
      const vy = ballState.vel?.y ?? (this.hasPrev ? (by - this.prevPos.y) / step : 0);
      const vz = ballState.vel?.z ?? (this.hasPrev ? (bz - this.prevPos.z) / step : 0);
      this._velVec.set(vx + dox, 0, vz + doz);
      const horizSpeed = this._velVec.length();
      const totalSpeed = Math.hypot(vx, vy, vz);
      this.speed = totalSpeed;

      if (horizSpeed > 0.05) {
        this._rollAxis.crossVectors(UP, this._velVec).normalize();
        const airborne = by > r + 0.08;
        // Authentic topspin / backspin roll rate in flight (backspin chips visibly spin backward!)
        const topSpin = ballState.topSpin || 0;
        const spinMult = airborne && Math.abs(topSpin) > 0.2 ? 1 + topSpin * 0.28 : 1;
        const angle = ((horizSpeed * step) / Math.max(r, 0.1)) * spinMult;
        this._deltaQuat.setFromAxisAngle(this._rollAxis, angle);
        this._spin.premultiply(this._deltaQuat);
      }
      // Side-spin on curling shots (engine ball.curve = lateral accel): visible whirl around the vertical axis
      const curve = ballState.curve || 0;
      if (Math.abs(curve) > 0.2) {
        this._deltaQuat.setFromAxisAngle(UP, curve * step * 2.2);
        this._spin.premultiply(this._deltaQuat);
      }

      // (a kickoff / set-piece reset or a replay cut moves the ball at once: no streak/squash across the pitch)
      const jumped = this.hasPrev && Math.hypot(bx - this.prevPos.x, bz - this.prevPos.z) > 6;
      if (jumped) {
        this.trailSamples.length = 0;
        this._squashT = 0;
      }

      // Detect crisp ground bounce -> elastic vertical squash impact + tiny grass puff!
      const prevVy = this._prevVy ?? 0;
      const bounced =
        this.hasPrev &&
        !cinematic &&
        !jumped &&
        !(this._squashT > 0.07) &&
        ((by <= r + 0.08 && this.prevPos.y > r + 0.05 && prevVy < -2.6) ||
          (by <= r + 0.36 && prevVy < -3.0 && vy > 1.0));
      if (bounced) {
        const imp = Math.min(1, Math.max(0, (Math.abs(prevVy) - 2.6) / 14));
        this._squashT = 0.13;
        this._squashAmp = 0.1 + 0.14 * imp;
        if (Math.abs(prevVy) > 5.8) {
          this._spawnSparks(this.ballPivot.position, 0, Math.round(4 + 5 * imp), [0x2a8f45, 0x1b7a37, 0xdfe5dc], 3.2 + imp * 3.5);
        }
      }
      this._prevVy = vy;

      // A hard-hit ball stretches along its flight (and thins, keeping its volume); on turf bounce it squashes vertically
      const stretchTo =
        !cinematic && totalSpeed > F.STRETCH_FROM ? 1 + F.STRETCH_MAX * smooth01(F.STRETCH_FROM, F.STRETCH_FULL, totalSpeed) : 1;
      this._stretch += (stretchTo - this._stretch) * (1 - Math.exp(-26 * step));
      if (this._squashT > 0) this._squashT = Math.max(0, this._squashT - step);
      const squashU = this._squashT > 0 ? this._squashT / 0.13 : 0;
      const squashK = squashU > 0 ? squashU * squashU * (this._squashAmp || 0) : 0;

      const shot = Boolean(ballState.shotInFlight);
      if (jumped || totalSpeed <= 1) this._compression = 0;
      if (this.ultra2 && shot && !this._wasShot && !jumped && this.hasPrev && totalSpeed > 16) {
        this._compression = 0.105;
      }
      if (this.ultra2 && this._compression > 0 && !jumped && totalSpeed > 1) {
        const k = this._compression / 0.105;
        const length = this._stretch * (1 - 0.24 * k * k);
        this._dir.set(vx, vy, vz).multiplyScalar(1 / totalSpeed);
        this.ballPivot.quaternion.setFromUnitVectors(FWD, this._dir);
        this.ballPivot.scale.set(1 / Math.sqrt(length), 1 / Math.sqrt(length), length);
        this.ballSpin.quaternion.copy(this.ballPivot.quaternion).invert().multiply(this._spin);
        this._compression -= step;
      } else if (squashK > 0.008 && by <= r + 0.42) {
        const sy = Math.max(0.76, 1 - squashK);
        const sxz = 1 / Math.sqrt(sy);
        this.ballPivot.quaternion.identity();
        this.ballPivot.scale.set(sxz, sy, sxz);
        this.ballPivot.position.y = Math.max(r * sy, by - r * (1 - sy) * 0.85);
        this.ballSpin.quaternion.copy(this._spin);
      } else if (this._stretch > 1.01 && totalSpeed > 1) {
        this._dir.set(vx, vy, vz).multiplyScalar(1 / totalSpeed);
        this.ballPivot.quaternion.setFromUnitVectors(FWD, this._dir);
        const thin = 1 / Math.sqrt(this._stretch);
        this.ballPivot.scale.set(thin, thin, this._stretch);
        this.ballSpin.quaternion.copy(this.ballPivot.quaternion).invert().multiply(this._spin);
      } else {
        this._stretch = stretchTo > 1 ? this._stretch : 1;
        this.ballPivot.quaternion.identity();
        this.ballPivot.scale.set(1, 1, 1);
        this.ballSpin.quaternion.copy(this._spin);
      }

      // A shot has just been struck (engine ball.shotInFlight goes up; also true for online snapshots and
      // replays): flash where the boot met the ball
      if (shot && !this._wasShot && !cinematic && !jumped && this.hasPrev && totalSpeed >= F.FLASH_MIN_SPEED) {
        const tintHex = ballState.lastTouchTeam === 'blue' ? 0x8fd4ff : 0xffb08a;
        // just behind the ball, which hangs there for the frames of the engine's hit-stop
        this.flashMesh.position.set(bx - (vx / totalSpeed) * 0.3, by - (vy / totalSpeed) * 0.3, bz - (vz / totalSpeed) * 0.3);
        this.triggerStrikeFlash(this.flashMesh.position, smooth01(F.FLASH_MIN_SPEED, F.SHOT_HOT_FULL, totalSpeed), tintHex);
      }
      this._wasShot = shot;

      this.prevPos.set(bx, by, bz);
      this.hasPrev = true;

      // Ground shadow scaling/fading with altitude
      const altitude = Math.max(0, by - r);
      const shadowScale = 1.0 + altitude * 0.14;
      this.shadowMesh.position.set(bx, 0.024, bz);
      this.shadowMesh.scale.set(shadowScale, shadowScale, 1);
      this.shadowMat.opacity = 0.64 / (1 + altitude * 0.34);

      // Streak behind crisp passes and shots: one sample every TRAIL_LIFE / TRAIL_COUNT s (frame-rate
      // independent), taken from a fixed pool
      this._trailAcc = (this._trailAcc || 0) + step;
      if (totalSpeed > F.TRAIL_MIN_SPEED) {
        trailHead = true;
        const every = this._trailLife / (this._trailCount - 1);
        if (this._trailAcc >= every || this.trailSamples.length === 0) {
          this._trailAcc = 0;
          const s = this._trailPool[this._trailNext];
          this._trailNext = (this._trailNext + 1) % this._trailPool.length;
          this._color.setHex(
            ballState.lastTouchTeam === 'red' ? 0xff7052 : ballState.lastTouchTeam === 'blue' ? 0x5cc4ff : 0xffe488
          );
          s.x = bx;
          s.y = by;
          s.z = bz;
          s.life = this._trailLife;
          s.r = this._color.r;
          s.g = this._color.g;
          s.b = this._color.b;
          s.intensity = Math.min(1, (totalSpeed - 13) / 13);
          s.half = this._rich
            ? shot ? F.RICH_HALF_WIDTH_SHOT : F.RICH_HALF_WIDTH_PASS
            : shot ? F.TRAIL_HALF_WIDTH_SHOT : F.TRAIL_HALF_WIDTH_PASS;
          s.hot = shot && !cinematic ? smooth01(F.SHOT_HOT_FROM, F.SHOT_HOT_FULL, totalSpeed) : 0;
          this.trailSamples.unshift(s);
          if (this.trailSamples.length > this._trailCount) this.trailSamples.length = this._trailCount;
        }
        // rich streak: a hard shot sheds embers
        if (this._rich && shot && totalSpeed > F.EMBER_MIN_SPEED) {
          this._emberAcc += step;
          if (this._emberAcc >= F.EMBER_EVERY) {
            this._emberAcc = 0;
            this._shedEmber(
              bx,
              by,
              bz,
              Math.random() < 0.4 ? 0xfff2c4 : ballState.lastTouchTeam === 'red' ? 0xff8a5c : ballState.lastTouchTeam === 'blue' ? 0x7fd2ff : 0xffd978
            );
          }
        }
      }
    }

    // Age the streak (oldest samples are last) and rebuild the ribbon
    const samples = this.trailSamples;
    for (let i = 0; i < samples.length; i++) samples[i].life -= step;
    if (this._rich) this.trailMatRich.uniforms.uTime.value = (this.trailMatRich.uniforms.uTime.value + step) % 1000;
    while (samples.length && samples[samples.length - 1].life <= 0) samples.length -= 1;
    this._buildTrail(camera, trailHead);

    // Strike flash: pops to full size in a frame, then fades
    if (this._flashT > 0) {
      this._flashT -= step;
      const u = Math.max(0, this._flashT / F.FLASH_SEC);
      const size = this._flashSize * (1.2 - 0.45 * u);
      this.flashMesh.visible = this.ballPivot.visible && u > 0;
      this.flashMesh.scale.set(size, size, 1);
      if (camera) this.flashMesh.quaternion.copy(camera.quaternion);
      this.flashMat.opacity = this._flashPeak * u * u;
    } else if (this.flashMesh.visible) {
      this.flashMesh.visible = false;
    }

    // Update LEGO stud celebratory burst
    let anyStud = false;
    for (let i = 0; i < STUD_POOL; i++) {
      const s = this.studs[i];
      if (!s.active) continue;
      s.life -= step;
      if (s.life <= 0) {
        s.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.studInstanced.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      anyStud = true;
      s.vel.y -= 24.0 * step;
      s.pos.addScaledVector(s.vel, step);
      if (s.pos.y < 0.08) {
        s.pos.y = 0.08;
        s.vel.y = Math.abs(s.vel.y) * 0.42;
        s.vel.x *= 0.78;
        s.vel.z *= 0.78;
      }
      s.rot.x += s.rotVel.x * step;
      s.rot.y += s.rotVel.y * step;
      s.rot.z += s.rotVel.z * step;

      const fade = Math.min(1, s.life / 0.45);
      const sc = s.scale * fade;
      this._dummy.position.copy(s.pos);
      this._dummy.rotation.copy(s.rot);
      this._dummy.scale.set(sc, sc, sc);
      this._dummy.updateMatrix();
      this.studInstanced.setMatrixAt(i, this._dummy.matrix);
    }
    this.studInstanced.visible = anyStud;
    if (anyStud) {
      this.studInstanced.instanceMatrix.needsUpdate = true;
    }

    // Update spark particles
    let anySpark = false;
    const posAttr = this.sparkGeo.getAttribute('position');
    const colAttr = this.sparkGeo.getAttribute('color');
    for (let i = 0; i < SPARK_POOL; i++) {
      const p = this.sparks[i];
      if (!p.active) {
        posAttr.setXYZ(i, 0, -200, 0);
        continue;
      }
      p.life -= step;
      if (p.life <= 0) {
        p.active = false;
        posAttr.setXYZ(i, 0, -200, 0);
        continue;
      }
      anySpark = true;
      p.vel.y -= 18.0 * step;
      p.vel.multiplyScalar(Math.exp(-1.1 * step));
      p.pos.addScaledVector(p.vel, step);
      if (p.pos.y < 0.05) {
        p.pos.y = 0.05;
        p.vel.y *= -0.35;
      }
      const fade = p.life / p.maxLife;
      posAttr.setXYZ(i, p.pos.x, p.pos.y, p.pos.z);
      colAttr.setXYZ(i, p.color.r * fade, p.color.g * fade, p.color.b * fade);
    }
    this.sparkPoints.visible = anySpark;
    if (anySpark) {
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }
  }

  dispose() {
    if (this.leatherModel) {
      this.leatherModel.geometry.dispose();
      for (const m of this.leatherModel.material) {
        m.map?.dispose();
        m.dispose();
      }
      this.leatherModel = null;
    }
    this.shadowTex.dispose();
    this.glowTex.dispose();
    this.shadowMesh.geometry.dispose();
    this.shadowMat.dispose();
    this.streakTex.dispose();
    this.impactTex.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.trailMatRich.dispose();
    this.flashMesh.geometry.dispose();
    this.flashMat.dispose();
    this.studInstanced.geometry.dispose();
    this.studInstanced.material.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    if (this.ballModel) {
      this.ballModel.traverse((c) => {
        if (c.isMesh) {
          c.geometry?.dispose();
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach((m) => m?.dispose?.());
        }
      });
    }
  }
}
