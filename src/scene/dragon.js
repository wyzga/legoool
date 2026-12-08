// The brick dragon of the pre-match intro (public/assets/dragon.glb, built from design/smok-lego):
// it glides over the roof crown in the opening shots and ends the intro perched on the south roof,
// beating its wings and breathing fire (introShots.js dragonState() says where it is and what it does).
//
// The model is ten rigid parts with no bones: every moving part hangs in a pivot group at its
// hinge (wing roots, neck, head, tail, hips, shoulders), so the wings beat like a brick-built toy.
// The wing membranes get their airbrushed gradient from a small canvas texture (their UVs carry
// "distance from the wrist / from the rib"), the fire is a pool of additive point sprites, and the
// glow it throws on the dragon is added in the dragon's own materials (no scene light: adding one
// would recompile every material of the stadium).
import * as THREE from 'three';

const DRAGON_URL = `${import.meta.env.BASE_URL}assets/dragon.glb`;

export const DRAGON = {
  SCALE: 52, // model units (≈0.33 long) -> stadium units (≈17 long, ≈19 wingspan)
  EMISSIVE: 0.14, // lift under the night sky (share of the brick colour)
  PERCH_LIFT: 2.4, // ...times this on the roof
  // hinges, model space (Y up, nose toward +Z)
  HINGE: {
    wingL: [0.0175, 0.0704, 0.005],
    wingR: [-0.0175, 0.0704, 0.005],
    neck: [0, 0.047, 0.036],
    head: [0, 0.086, 0.094],
    tail: [0, 0.052, -0.038],
    legL: [0.0225, 0.05, 0.002],
    legR: [-0.0225, 0.05, 0.002],
    armL: [0.02, 0.042, 0.026],
    armR: [-0.02, 0.042, 0.026],
  },
  MOUTH: [0, 0.074, 0.143], // between the jaws, model space
  // joint angles (rad): wings spread 0 = raised in a V as modelled .. 1 = flat out; neck / head / tail
  // + = down (tail: up); legs / arms + = swept back
  FLY: { spread: 1, neck: 0.52, head: -0.3, legs: 1.05, arms: 0.9, tail: -0.22 },
  // on the roof edge: neck stretched out over the edge and eyes on the pitch; with the roar the
  // head is thrown back (the fire goes out over the players' heads into the sky) and the wings beat
  PERCH: {
    idle: { spread: 0.08, flapAmp: 0.05, neck: 0.85, head: 0.3, legs: 0, arms: 0, tail: 0.1 },
    roar: { spread: 0.5, flapAmp: 0.47, neck: 0.6, head: -1.0, legs: 0, arms: 0, tail: 0.1 },
  },
  FIRE: {
    COUNT: 460,
    RATE: 300, // sprites per second at full blast
    SPEED: [24, 34],
    SPREAD: 0.15,
    LIFE: [0.75, 1.25],
    DRAG: 1.25,
    RISE: 5.5, // hot gas climbs as it slows
    SIZE: [1.0, 7.0], // world units, young -> old
    GLOW: 2.4, // strength of the light on the dragon
    GLOW_FALLOFF: 0.02,
  },
};

let assetPromise = null;
/** The dragon scene (shared, cloned per intro), or null when the file is missing. */
export function loadDragonAsset(gltfLoader) {
  if (!assetPromise) {
    assetPromise = new Promise((resolve) => {
      if (!gltfLoader) return resolve(null);
      gltfLoader.load(
        DRAGON_URL,
        (gltf) => resolve(gltf?.scene || null),
        undefined,
        () => {
          assetPromise = null; // retried on the next intro
          resolve(null);
        }
      );
    });
  }
  return assetPromise;
}

// brick colours (sRGB) by the model's material names
const PALETTE = {
  LEGO_BrightRed: 0xc8140c,
  LEGO_DragonGreen: 0xb2120b,
  LEGO_Black: 0x121316,
  LEGO_DarkBluishGray: 0x4d545e,
  LEGO_DarkRed: 0x7a0c08,
  LEGO_White: 0xf2f3f5,
  LEGO_Green_Scales: 0x8f0d08,
  LEGO_Eye_Yellow: 0xffb000,
  LEGO_DarkGreen: 0x5e0806,
  LEGO_Red_Scales: 0xa5100a,
};

/** Wing membrane: jet black at the wrist and along the ribs, the colour toward the scalloped edge. */
function membraneTexture(tipHex, midHex) {
  const W = 64;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = W;
  const g = c.getContext('2d');
  const img = g.createImageData(W, W);
  const black = new THREE.Color(0x07080a);
  const mid = new THREE.Color(midHex);
  const tip = new THREE.Color(tipHex);
  const col = new THREE.Color();
  const ease = (x) => x * x * (3 - 2 * x);
  for (let y = 0; y < W; y++) {
    // file V = 1 on a rib, 0 in the middle of a bay
    const bay = 1 - y / (W - 1);
    const feather = 0.58 + 0.42 * ease(Math.min(1, bay / 0.6));
    for (let x = 0; x < W; x++) {
      const v = (x / (W - 1)) * feather;
      if (v <= 0.3) col.copy(black);
      else if (v <= 0.5) col.copy(black).lerp(mid, ease((v - 0.3) / 0.2));
      else if (v <= 0.72) col.copy(mid).lerp(tip, ease((v - 0.5) / 0.22));
      else col.copy(tip);
      const o = (y * W + x) * 4;
      // (THREE.Color works in linear: back to sRGB bytes for the canvas)
      img.data[o] = Math.round(255 * linearToSrgb(col.r));
      img.data[o + 1] = Math.round(255 * linearToSrgb(col.g));
      img.data[o + 2] = Math.round(255 * linearToSrgb(col.b));
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
const linearToSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,240,200,1)');
  grad.addColorStop(0.25, 'rgba(255,170,60,0.75)');
  grad.addColorStop(0.6, 'rgba(255,80,10,0.22)');
  grad.addColorStop(1, 'rgba(255,40,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------------------------
// Fire breath: a pool of additive point sprites blown out of the mouth
// ---------------------------------------------------------------------------------------------
class DragonFire {
  constructor() {
    const F = DRAGON.FIRE;
    const n = F.COUNT;
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(1); // 0..1 (1 = dead)
    this.rate = new Float32Array(n).fill(1); // 1 / life
    this.seed = new Float32Array(n);
    for (let i = 0; i < n; i++) this.seed[i] = Math.random();
    this._next = 0;
    this._carry = 0;
    this.alive = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1));
    this.uniforms = { uPx: { value: 600 }, uSize: { value: new THREE.Vector2(F.SIZE[0], F.SIZE[1]) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aAge;
        attribute float aSeed;
        uniform float uPx;
        uniform vec2 uSize;
        varying float vAge;
        varying float vSeed;
        void main() {
          vAge = aAge;
          vSeed = aSeed;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = mix(uSize.x, uSize.y, pow(clamp(aAge, 0.0, 1.0), 0.65)) * (0.75 + 0.5 * aSeed);
          gl_PointSize = aAge >= 1.0 ? 0.0 : size * uPx / max(0.1, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        varying float vAge;
        varying float vSeed;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          if (r2 > 1.0 || vAge >= 1.0) discard;
          float disc = (1.0 - r2);
          disc *= disc;
          // white-hot at the mouth, yellow, orange, deep red at the tip of the flame
          vec3 hot = vec3(1.45, 1.0, 0.36);
          vec3 yel = vec3(1.25, 0.6, 0.09);
          vec3 org = vec3(0.95, 0.24, 0.025);
          vec3 red = vec3(0.4, 0.05, 0.01);
          float a = vAge;
          vec3 col = a < 0.14 ? mix(hot, yel, a / 0.14) : a < 0.5 ? mix(yel, org, (a - 0.14) / 0.36) : mix(org, red, (a - 0.5) / 0.5);
          float fade = smoothstep(0.0, 0.05, a) * pow(1.0 - a, 1.25);
          gl_FragColor = vec4(col * disc * fade * (0.26 + 0.12 * vSeed), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.name = 'IntroDragonFire';
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      const rt = renderer.getRenderTarget();
      const h = rt ? rt.height : renderer.getDrawingBufferSize(size).y;
      this.uniforms.uPx.value = h * camera.projectionMatrix.elements[5] * 0.5;
    };
    this.points.visible = false;
  }

  /** @param {number} power 0..1 @param {THREE.Vector3} origin @param {THREE.Vector3} dir (unit, world) */
  update(dt, power, origin, dir) {
    const F = DRAGON.FIRE;
    const { pos, vel, age, rate, n } = this;
    // a basis around dir for the cone
    _a.set(0, 1, 0);
    if (Math.abs(dir.y) > 0.95) _a.set(1, 0, 0);
    _b.crossVectors(dir, _a).normalize();
    _a.crossVectors(_b, dir).normalize();
    let spawn = 0;
    if (power > 0.01) {
      this._carry += F.RATE * power * dt;
      spawn = Math.floor(this._carry);
      this._carry -= spawn;
    }
    for (let k = 0; k < spawn; k++) {
      const i = this._next;
      this._next = (this._next + 1) % n;
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * F.SPREAD;
      const sp = (F.SPEED[0] + Math.random() * (F.SPEED[1] - F.SPEED[0])) * (0.55 + 0.45 * power);
      const cx = Math.cos(ang) * rad;
      const cy = Math.sin(ang) * rad;
      const back = Math.random() * dt; // spread the batch along the frame's travel
      const o = i * 3;
      vel[o] = (dir.x + _b.x * cx + _a.x * cy) * sp;
      vel[o + 1] = (dir.y + _b.y * cx + _a.y * cy) * sp;
      vel[o + 2] = (dir.z + _b.z * cx + _a.z * cy) * sp;
      pos[o] = origin.x + vel[o] * back;
      pos[o + 1] = origin.y + vel[o + 1] * back;
      pos[o + 2] = origin.z + vel[o + 2] * back;
      age[i] = 0;
      rate[i] = 1 / (F.LIFE[0] + Math.random() * (F.LIFE[1] - F.LIFE[0]));
    }
    const damp = Math.exp(-F.DRAG * dt);
    let alive = 0;
    for (let i = 0; i < n; i++) {
      if (age[i] >= 1) continue;
      const a = age[i] + dt * rate[i];
      if (a >= 1) {
        age[i] = 1;
        continue;
      }
      age[i] = a;
      alive++;
      const o = i * 3;
      vel[o] *= damp;
      vel[o + 1] = vel[o + 1] * damp + F.RISE * a * dt;
      vel[o + 2] *= damp;
      pos[o] += vel[o] * dt;
      pos[o + 1] += vel[o + 1] * dt;
      pos[o + 2] += vel[o + 2] * dt;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    if (alive > 0 || spawn > 0) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.aAge.needsUpdate = true;
    }
  }

  dispose() {
    this.points.parent?.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------
// The dragon
// ---------------------------------------------------------------------------------------------
const _q = new THREE.Quaternion();
const _qz = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _v = new THREE.Vector3();
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const POSE_KEYS = ['spread', 'flapAmp', 'neck', 'head', 'legs', 'arms', 'tail'];
const IDENT = new THREE.Quaternion();

/** Rotation that lays a wing (modelled raised in a V) flat out to the side. */
function wingFlatQuat(side) {
  // modelled span / chord directions (build_lego_dragon.py build_wing, in glTF axes)
  const u0 = new THREE.Vector3(side * 0.42, 0.8, -0.44).normalize();
  const v0 = new THREE.Vector3(side * 0.16, -0.48, -0.86);
  v0.addScaledVector(u0, -v0.dot(u0)).normalize();
  const w0 = new THREE.Vector3().crossVectors(u0, v0);
  // flat: span out to the side (a touch swept back), chord trailing
  const u1 = new THREE.Vector3(side, 0.02, -0.16).normalize();
  const v1 = new THREE.Vector3(0, 0, -1);
  v1.addScaledVector(u1, -v1.dot(u1)).normalize();
  const w1 = new THREE.Vector3().crossVectors(u1, v1);
  _m.makeBasis(u0, v0, w0);
  _m2.makeBasis(u1, v1, w1);
  _m2.multiply(_m.transpose());
  return new THREE.Quaternion().setFromRotationMatrix(_m2);
}

export class IntroDragon {
  /** @param {THREE.Object3D} asset the loaded dragon scene (cloned here) */
  constructor(asset) {
    this.group = new THREE.Group(); // world placement
    this.group.name = 'IntroDragon';
    this.group.rotation.order = 'YXZ';
    this.rig = new THREE.Group();
    this.rig.scale.setScalar(DRAGON.SCALE);
    this.group.add(this.rig);
    this.owned = [];
    this.bodyMaterials = [];
    this.fireUniforms = {
      uDrFirePos: { value: new THREE.Vector3() }, // view space
      uDrFire: { value: 0 },
      uDrFall: { value: DRAGON.FIRE.GLOW_FALLOFF },
    };

    const src = asset.clone(true);
    const byName = {};
    for (const child of [...src.children]) byName[child.name] = child;
    const mats = new Map();
    src.traverse((o) => {
      if (!o.isMesh) return;
      const key = o.material?.name || '';
      if (!mats.has(key)) mats.set(key, this._material(key));
      o.material = mats.get(key);
      o.castShadow = false;
      o.receiveShadow = false;
      o.frustumCulled = false; // (the pivots move the parts well outside their modelled bounds)
    });

    const H = DRAGON.HINGE;
    const pivot = (parent, parentHinge, hinge, node) => {
      const p = new THREE.Group();
      p.position.set(hinge[0] - parentHinge[0], hinge[1] - parentHinge[1], hinge[2] - parentHinge[2]);
      if (node) {
        node.position.x -= hinge[0];
        node.position.y -= hinge[1];
        node.position.z -= hinge[2];
        p.add(node);
      }
      parent.add(p);
      return p;
    };
    const O = [0, 0, 0];
    this.body = new THREE.Group(); // bobs with the wing beat
    this.rig.add(this.body);
    if (byName.Smok_Torso_Saddle) this.body.add(byName.Smok_Torso_Saddle);
    this.parts = {
      wingL: pivot(this.body, O, H.wingL, byName.Smok_Wing_Left),
      wingR: pivot(this.body, O, H.wingR, byName.Smok_Wing_Right),
      neck: pivot(this.body, O, H.neck, byName.Smok_Neck),
      tail: pivot(this.body, O, H.tail, byName.Smok_Tail),
      legL: pivot(this.body, O, H.legL, byName.Smok_Leg_Left),
      legR: pivot(this.body, O, H.legR, byName.Smok_Leg_Right),
      armL: pivot(this.body, O, H.armL, byName.Smok_Arm_Left),
      armR: pivot(this.body, O, H.armR, byName.Smok_Arm_Right),
    };
    this.parts.head = pivot(this.parts.neck, H.neck, H.head, byName.Smok_Head);
    this.mouth = new THREE.Object3D();
    this.mouth.position.set(DRAGON.MOUTH[0] - H.head[0], DRAGON.MOUTH[1] - H.head[1], DRAGON.MOUTH[2] - H.head[2]);
    this.parts.head.add(this.mouth);
    this._flat = { L: wingFlatQuat(1), R: wingFlatQuat(-1) };

    this.fire = new DragonFire();
    this.glowTex = glowTexture();
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
    );
    this.glow.visible = false;
    this.glow.renderOrder = 7;
    this.owned.push(this.glowTex, this.glow.material);

    // smoothed pose
    this.phase = 0;
    this.time = 0;
    this._bank = 0;
    this._pitch = 0;
    this.pose = { spread: 1, flapAmp: 0.5, neck: 0.4, head: -0.2, headYaw: 0, legs: 1, arms: 1, tail: -0.15, mode: '' };
    this._target = {};
    this._mouthPos = new THREE.Vector3();
    this._fireDir = new THREE.Vector3(0, 0, 1);
    this.group.visible = false;
  }

  /** The fire sprites and the mouth glow live in world space: add this next to the dragon. */
  get extras() {
    return [this.fire.points, this.glow];
  }

  _material(name) {
    const membrane = name === 'LEGO_Wing_Membrane_Red' ? [0xc41008, 0x4d0504] : name === 'LEGO_Wing_Membrane_Green' ? [0xc41008, 0x4d0504] : null;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0 });
    mat.name = `Dragon_${name}`;
    if (membrane) {
      const tex = membraneTexture(membrane[0], membrane[1]);
      this.owned.push(tex);
      mat.map = tex;
      mat.emissiveMap = tex;
      mat.emissive.setScalar(DRAGON.EMISSIVE);
      mat.side = THREE.DoubleSide;
      mat.roughness = 0.42;
    } else {
      mat.color.setHex(PALETTE[name] ?? 0x888888);
      mat.emissive.copy(mat.color).multiplyScalar(DRAGON.EMISSIVE);
      if (name === 'LEGO_Eye_Yellow') mat.emissive.setRGB(1.6, 0.7, 0.05); // the eyes burn
    }
    if (name !== 'LEGO_Eye_Yellow') this.bodyMaterials.push(mat);
    // the fire's light on the dragon itself
    const U = this.fireUniforms;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, U);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uDrFirePos;\nuniform float uDrFire;\nuniform float uDrFall;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          if (uDrFire > 0.001) {
            vec3 drL = uDrFirePos + vViewPosition;
            float drD = length(drL);
            float drN = max(dot(normal, drL / max(drD, 0.001)), 0.0) * 0.8 + 0.2;
            totalEmissiveRadiance += (diffuseColor.rgb + 0.035) * vec3(1.0, 0.44, 0.1) * (uDrFire * drN / (1.0 + drD * drD * uDrFall));
          }`
        );
    };
    mat.customProgramCacheKey = () => 'dragon-fire-1';
    this.owned.push(mat);
    return mat;
  }

  /**
   * @param {number} dt
   * @param {object} st introShots.js dragonState(): visible, mode ('fly' | 'perch'), pos, yaw, pitch, bank,
   *   scale, flapRate (Hz), flapAmp (rad), phase (wing phase set by the caller, else flapRate runs it), glide 0..1, roar 0..1, fire 0..1, sweep (head yaw, rad);
   *   optional pose ({ spread, flapAmp, neck, head, legs, arms, tail }: targets over the mode's own, game/smoczyca.js),
   *   poseRate (1/s, how fast the pose follows) and lift (the bricks' own glow, perch default DRAGON.PERCH_LIFT)
   * @param {THREE.Camera} camera for the fire glow on the dragon
   */
  update(dt, st, camera) {
    const g = this.group;
    g.visible = Boolean(st.visible);
    if (!st.visible) {
      this.fire.update(dt, 0, this._mouthPos, this._fireDir);
      this.glow.visible = false;
      this.fireUniforms.uDrFire.value = 0;
      return;
    }
    const P = this.pose;
    const perch = st.mode === 'perch';
    const roar = st.roar || 0;
    const fire = st.fire || 0;
    // pose targets
    const T = this._target;
    if (perch) {
      const A = DRAGON.PERCH.idle;
      const B = DRAGON.PERCH.roar;
      for (const key of POSE_KEYS) T[key] = A[key] + (B[key] - A[key]) * roar;
    } else {
      for (const key of POSE_KEYS) T[key] = DRAGON.FLY[key] ?? 0;
      T.flapAmp = st.flapAmp ?? 0.5;
    }
    if (st.pose) for (const key in st.pose) T[key] = st.pose[key];
    const snap = P.mode !== st.mode;
    P.mode = st.mode;
    const k = snap ? 1 : 1 - Math.exp(-dt * (st.poseRate || 4.5));
    for (const key of POSE_KEYS) P[key] += (T[key] - P[key]) * k;
    P.headYaw += ((st.sweep || 0) - P.headYaw) * (snap ? 1 : 1 - Math.exp(-dt * 6));

    this.time += dt;
    const scripted = st.phase != null; // the flight scripts every beat; the perch just runs at flapRate
    if (scripted) this.phase = st.phase;
    else this.phase += dt * (st.flapRate || 0.6) * Math.PI * 2;
    const beat = Math.sin(this.phase);
    const glide = st.glide || 0; // wings held out, barely moving
    const amp = scripted ? P.flapAmp : P.flapAmp * (1 - 0.85 * glide);
    // soaring: the wings sit a little higher and breathe slowly
    const soar = perch ? 0 : glide * (0.07 + 0.025 * Math.sin(this.time * 1.3));
    const flap = (perch ? 0.0 : 0.1) + amp * beat + soar;

    // (perched under the floodlights and seen against their glare: the bricks carry more of their own colour)
    const lift = st.lift ?? (perch ? DRAGON.PERCH_LIFT : 1);
    if (lift !== this._lift) {
      this._lift = lift;
      for (const m of this.bodyMaterials) m.emissiveIntensity = lift;
    }
    // placement
    g.position.copy(st.pos);
    // (in flight the roll and the nose follow the path with a little inertia, so the dragon leans into
    // a turn and levels out of it instead of snapping)
    const ease = perch || snap ? 1 : 1 - Math.exp(-dt * 3.2);
    this._bank += ((st.bank || 0) - this._bank) * ease;
    this._pitch += ((st.pitch || 0) - this._pitch) * ease;
    g.rotation.set(this._pitch, st.yaw || 0, this._bank);
    g.scale.setScalar(st.scale || 1);
    // the body rides the beat (down stroke lifts it), the tail and neck trail a quarter beat behind
    const lag = Math.sin(this.phase - 1.1);
    this.body.position.y = (perch ? 0.0006 : 0.0045) * -beat * (1 - glide) * (perch ? roar : 1);
    this.body.rotation.x = perch ? -0.03 * roar * beat : 0.035 * lag * (1 - glide);

    const W = this.parts;
    for (const [pivot, flat, side] of [[W.wingL, this._flat.L, 1], [W.wingR, this._flat.R, -1]]) {
      _q.copy(IDENT).slerp(flat, P.spread);
      _qz.setFromAxisAngle(AXIS_Z, side * flap);
      pivot.quaternion.copy(_qz).multiply(_q);
    }
    const drift = perch ? 0 : glide; // slow, loose movement of the neck and tail while it soars
    W.neck.rotation.set(P.neck + 0.03 * lag * (1 - glide) + 0.025 * drift * Math.sin(this.time * 0.8), P.headYaw * 0.55, 0);
    W.head.rotation.set(P.head - 0.02 * lag, P.headYaw * 0.45, 0);
    W.tail.rotation.set(
      P.tail + 0.05 * lag + 0.04 * drift * Math.sin(this.time * 1.1 + 1),
      perch ? Math.sin(this.phase * 0.5 + 0.6) * 0.1 : Math.sin(this.time * 0.9 + 0.6) * 0.13,
      0
    );
    W.legL.rotation.x = W.legR.rotation.x = P.legs + (perch ? 0 : 0.04 * lag);
    W.armL.rotation.x = W.armR.rotation.x = P.arms;

    // fire: out of the mouth along the snout
    g.updateWorldMatrix(true, true);
    this.mouth.getWorldPosition(this._mouthPos);
    this.mouth.getWorldQuaternion(_q);
    this._fireDir.set(0, -0.1, 1).normalize().applyQuaternion(_q);
    this.fire.update(dt, fire, this._mouthPos, this._fireDir);
    const flick = 0.82 + 0.18 * Math.sin(this.phase * 9.7) * Math.sin(this.phase * 4.3 + 1);
    this.glow.visible = fire > 0.02;
    if (this.glow.visible) {
      this.glow.position.copy(this._mouthPos).addScaledVector(this._fireDir, 2.2);
      this.glow.scale.setScalar(7.5 * fire * flick);
      this.glow.material.opacity = Math.min(1, fire) * 0.7;
    }
    this.fireUniforms.uDrFire.value = DRAGON.FIRE.GLOW * fire * flick;
    if (camera) {
      _v.copy(this._mouthPos).addScaledVector(this._fireDir, 3.5);
      this.fireUniforms.uDrFirePos.value.copy(_v).applyMatrix4(camera.matrixWorldInverse);
    }
  }

  dispose() {
    this.group.parent?.remove(this.group);
    this.glow.parent?.remove(this.glow);
    this.fire.dispose();
    for (const d of this.owned) d?.dispose?.();
    this.owned.length = 0;
    // (geometries belong to the shared asset: kept for the next intro)
  }
}
