// Visuals for the super shot (src/game/superShot.js drives them):
//   - aim reticle on the goal mouth (+ highlighted corners and a dotted preview of the flight)
//   - energy gathering at the ball during the wind-up, then the "ignited" ball: glow + a braided
//     energy trail in Wisła colours (red / white outer strands, blue core)
//   - impact: ground + air shockwave rings, turf bricks ripped out of the pitch
//   - keeper's arms breaking into bricks (arm / hand meshes hidden, debris bounces on the turf)
//   - camera pose for StadiumCameraController.setCinematic() with a decaying shake
// Geometry / materials are created once and reused; bursts write into pooled InstancedMeshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roundedBox } from './klocuchFigure.js';

const GOAL_X = 30;
const GRAV = -24;
const clamp = THREE.MathUtils.clamp;
const UP = new THREE.Vector3(0, 1, 0);

const COL = {
  red: new THREE.Color('#ff1f3d'),
  white: new THREE.Color('#ffffff'),
  blue: new THREE.Color('#3d8bff'),
  gold: new THREE.Color('#ffd76a'),
  cyan: new THREE.Color('#9fe3ff'),
};

// Trail strands per theme (outer, white, core, spiral A, spiral B): red = Wisła (the human's super
// shot), blue = the rival's super shot at our goal (rivalSuperShot.js)
const TRAIL_THEMES = {
  red: [[1.0, 0.1, 0.2], [1, 1, 1], [0.25, 0.55, 1.6], [1.2, 0.25, 0.3], [1, 1, 1]],
  blue: [[0.12, 0.38, 1.25], [1, 1, 1], [0.7, 1.25, 1.6], [0.3, 0.6, 1.5], [1, 1, 1]],
};

export function makeGlowTexture() {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Unit 1x1 LEGO brick (one stud) for debris / turf shards. */
export function makeBrickGeometry() {
  const box = new THREE.BoxGeometry(1, 0.62, 1);
  const stud = new THREE.CylinderGeometry(0.3, 0.3, 0.2, 12);
  stud.translate(0, 0.41, 0);
  const g = mergeGeometries([box.toNonIndexed(), stud.toNonIndexed()]);
  box.dispose();
  stud.dispose();
  g.computeVertexNormals();
  return g;
}

/** Klocuch mitten hand (rounded block + thumb), about 1 unit tall. */
function makeHandGeometry() {
  const palm = roundedBox(0.62, 0.95, 1.0, 0.3, null, 3).toNonIndexed(); // copy: roundedBox geometries are cached
  palm.clearGroups();
  const thumb = new THREE.CapsuleGeometry(0.2, 0.26, 4, 10);
  thumb.rotateX(0.6);
  thumb.translate(0, -0.08, 0.5);
  const g = mergeGeometries([palm, thumb.toNonIndexed()]);
  palm.dispose();
  thumb.dispose();
  return g;
}

// ----------------------------------------------------------------------------
// Pooled instanced debris with simple rigid-body-ish motion
// ----------------------------------------------------------------------------
export class BrickPool {
  constructor(parent, geometry, material, max, name) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.visible = false;
    const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, c);
    this.parts = Array.from({ length: max }, () => ({
      on: false,
      life: 0,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      w: new THREE.Vector3(),
      s: 1,
      half: 0.1,
      rest: false,
      fadeAt: Infinity,
    }));
    this.next = 0;
    this._m = new THREE.Matrix4();
    this._s = new THREE.Vector3();
    this._dq = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this.clear();
    parent.add(this.mesh);
  }

  spawn(pos, vel, scale, color, { life = 6, spin = 14 } = {}) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const p = this.parts[i];
    p.on = true;
    p.life = life;
    p.fadeAt = life;
    p.p.copy(pos);
    p.v.copy(vel);
    p.q.setFromEuler(this._e.set(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    p.w.set((Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin);
    p.s = scale;
    p.half = scale * 0.32;
    p.rest = false;
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
    return p;
  }

  update(dt) {
    if (!this.mesh.visible) return;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.parts[i];
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.on = false;
        this._m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this._m);
        continue;
      }
      any = true;
      if (!p.rest && dt > 0) {
        p.v.y += GRAV * dt;
        p.v.multiplyScalar(Math.exp(-0.25 * dt));
        p.p.addScaledVector(p.v, dt);
        if (p.p.y < p.half) {
          p.p.y = p.half;
          if (Math.abs(p.v.y) < 1.2) {
            p.v.y = 0;
            p.v.x *= Math.exp(-9 * dt);
            p.v.z *= Math.exp(-9 * dt);
            p.w.multiplyScalar(Math.exp(-8 * dt));
            if (p.v.lengthSq() < 0.02) p.rest = true;
          } else {
            p.v.y = -p.v.y * 0.38;
            p.v.x *= 0.6;
            p.v.z *= 0.6;
            p.w.multiplyScalar(0.6);
          }
        }
        const wl = p.w.length();
        if (wl > 1e-4) {
          this._dq.setFromAxisAngle(this._s.copy(p.w).divideScalar(wl), wl * dt);
          p.q.premultiply(this._dq);
        }
      }
      const k = p.life < 0.4 ? p.life / 0.4 : 1;
      const sc = p.s * k;
      this._m.compose(p.p, p.q, this._s.set(sc, sc, sc));
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (!any) this.mesh.visible = false;
  }

  clear() {
    this._m.makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) {
      this.parts[i].on = false;
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.dispose?.();
  }
}

// ----------------------------------------------------------------------------
// Camera-facing ribbon strand following the ball samples
// ----------------------------------------------------------------------------
/** The path behind the ball: samples[0] is the ball itself, then one point every STEP metres (at any frame rate). */
export const TRAIL = Object.freeze({
  STEP: 0.2,
  JUMP: 8, // the ball moved this far in one frame: a cut, not a flight
  // The strands come out of the ball: dark and a bit narrower than it at its centre, all there HEAD_LEN metres
  // behind. None is ever wider than the ball (radius 0.44), and their long edges fade out (the shader).
  HEAD_FROM: 0.15,
  HEAD_LEN: 1.5,
  HEAD_WIDTH: 0.6,
  // ...and they fade out right in front of a camera that flies along behind the ball
  NEAR: 1.2,
  NEAR_CLEAR: 4.5,
  NEAR_CLEAR_SPIRAL: 10, // (the thin spirals look angular from close up)
});

/** Moves the path along with the ball; returns the new number of samples. */
export function followBall(samples, count, ballPos) {
  const max = samples.length;
  if (count < 1 || samples[Math.min(1, count - 1)].distanceTo(ballPos) > TRAIL.JUMP) {
    samples[0].copy(ballPos);
    return 1;
  }
  if (count === 1) {
    if (samples[0].distanceToSquared(ballPos) < 1e-6) return 1;
    samples[1].copy(samples[0]);
    count = 2;
  }
  samples[0].copy(ballPos);
  let gap = samples[1].distanceTo(ballPos);
  while (gap > TRAIL.STEP) {
    const s = samples.pop();
    s.copy(samples[1]).lerp(ballPos, TRAIL.STEP / gap);
    samples.splice(1, 0, s);
    count = Math.min(max, count + 1);
    gap -= TRAIL.STEP;
  }
  return count;
}

export class Ribbon {
  /** width: half-width at its widest; soft: how quickly it fades toward its long edges. */
  constructor(parent, max, { width, color, spiral = 0, phase = 0, power = 1.4, soft = 1.5 }) {
    this.max = max;
    this.width = width;
    this.color = color.clone();
    this.spiral = spiral;
    this.phase = phase;
    this.power = power;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 2 * 3);
    this.col = new Float32Array(max * 2 * 3);
    const across = new Float32Array(max * 2);
    for (let i = 0; i < max; i++) {
      across[i * 2] = 1;
      across[i * 2 + 1] = -1;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
    const idx = [];
    for (let i = 0; i < max - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uSoft: { value: soft } },
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      vertexShader: /* glsl */ `
        attribute float across;
        varying vec3 vColor;
        varying float vAcross;
        void main() {
          vColor = color;
          vAcross = across;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uSoft;
        varying vec3 vColor;
        varying float vAcross;
        void main() {
          gl_FragColor = vec4(vColor * pow(max(0.0, 1.0 - vAcross * vAcross), uSoft), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    parent.add(this.mesh);
    this._t = new THREE.Vector3();
    this._n1 = new THREE.Vector3();
    this._n2 = new THREE.Vector3();
    this._side = new THREE.Vector3();
    this._view = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  update(samples, count, camPos, time, intensity) {
    const n = Math.min(count, this.max);
    if (n < 2 || intensity <= 0.002) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const P = this.pos;
    const C = this.col;
    const first = samples[0].distanceTo(samples[1]);
    const near = (this.spiral ? TRAIL.NEAR_CLEAR_SPIRAL : TRAIL.NEAR_CLEAR) - TRAIL.NEAR;
    // (a full path ends one step early: its last point drops off already dark)
    const length = Math.max(1e-3, Math.min(first + (n - 2) * TRAIL.STEP, (this.max - 2) * TRAIL.STEP));
    for (let j = 0; j < n; j++) {
      const s = samples[j];
      const prev = samples[Math.max(0, j - 1)];
      const nxt = samples[Math.min(n - 1, j + 1)];
      const t = this._t.subVectors(prev, nxt);
      if (t.lengthSq() < 1e-8) t.set(1, 0, 0);
      t.normalize();
      const d = j === 0 ? 0 : first + (j - 1) * TRAIL.STEP; // metres behind the ball
      const left = Math.max(0, 1 - d / length); // 1 head .. 0 tail
      const h = Math.min(1, Math.max(0, (d - TRAIL.HEAD_FROM) / TRAIL.HEAD_LEN));
      const head = h * h * (3 - 2 * h);
      const p = this._p.copy(s);
      if (this.spiral) {
        this._n1.crossVectors(t, UP);
        if (this._n1.lengthSq() < 1e-6) this._n1.set(0, 0, 1);
        this._n1.normalize();
        this._n2.crossVectors(t, this._n1);
        const a = this.phase + d * 1.7 - time * 16;
        const r = this.spiral * head;
        p.addScaledVector(this._n1, Math.cos(a) * r).addScaledVector(this._n2, Math.sin(a) * r);
      }
      this._view.subVectors(camPos, p);
      const c = Math.min(1, Math.max(0, (this._view.length() - TRAIL.NEAR) / near));
      this._side.crossVectors(t, this._view);
      if (this._side.lengthSq() < 1e-8) this._side.copy(this._n1);
      this._side.normalize();
      const w = this.width * left ** 0.7 * (TRAIL.HEAD_WIDTH + (1 - TRAIL.HEAD_WIDTH) * head);
      const fade = left ** this.power * intensity * head * c;
      const k = j * 6;
      P[k] = p.x + this._side.x * w;
      P[k + 1] = p.y + this._side.y * w;
      P[k + 2] = p.z + this._side.z * w;
      P[k + 3] = p.x - this._side.x * w;
      P[k + 4] = p.y - this._side.y * w;
      P[k + 5] = p.z - this._side.z * w;
      C[k] = C[k + 3] = this.color.r * fade;
      C[k + 1] = C[k + 4] = this.color.g * fade;
      C[k + 2] = C[k + 5] = this.color.b * fade;
    }
    this.mesh.geometry.setDrawRange(0, (n - 1) * 6);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

// ----------------------------------------------------------------------------
export class SuperShotFx {
  constructor(world) {
    this.world = world;
    this.parent = world.matchGroup || world.scene;
    this.camera = world.cameraController?.camera || null;
    this.root = new THREE.Group();
    this.root.name = 'SuperShotFx';
    this.parent.add(this.root);

    this.glowTex = makeGlowTexture();
    this.time = 0;

    // camera pose for setCinematic (mutated in place every frame)
    this.pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 44, roll: 0, shot: 'supershot' };
    this.basePos = new THREE.Vector3();
    this.baseLook = new THREE.Vector3();
    this.baseFov = 44;
    this.baseRoll = 0;
    this.shakeAmp = 0;

    this._buildReticle();
    this._buildBall();
    this._buildTrail();
    this._buildRings();
    this._buildGather();

    this.brickGeo = makeBrickGeometry();
    this.handGeo = makeHandGeometry();
    this.debrisMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.02 });
    this.turf = new BrickPool(this.root, this.brickGeo, this.debrisMat, 72, 'SuperShotTurf');
    this.debris = new BrickPool(this.root, this.brickGeo, this.debrisMat, 40, 'SuperShotArmBricks');
    this.hands = new BrickPool(this.root, this.handGeo, this.debrisMat, 6, 'SuperShotHands');

    this.broken = null; // { visual, nodes: [...] }
    this.headOff = null; // { node, holder, v, w, r, rest }: the keeper's popped head (popHead)
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  // ---------------------------------------------------------------- reticle
  _buildReticle() {
    const g = new THREE.Group();
    g.name = 'SuperShotReticle';
    g.visible = false;
    const mk = (geo, color, opacity = 1) => {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthTest: false,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        })
      );
      m.renderOrder = 50;
      return m;
    };
    // everything authored in the YZ plane (facing -X, toward the shooter)
    const face = new THREE.Group();
    face.rotation.y = Math.PI / 2;
    g.add(face);
    this.retFace = face;
    this.retRing = mk(new THREE.RingGeometry(0.36, 0.47, 48), 0xffffff, 0.95);
    face.add(this.retRing);
    this.retOuter = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const arc = mk(new THREE.RingGeometry(0.6, 0.68, 12, 1, i * (Math.PI / 2) + 0.25, Math.PI / 2 - 0.5), 0xff2a44, 0.95);
      this.retOuter.add(arc);
    }
    face.add(this.retOuter);
    this.retDot = mk(new THREE.CircleGeometry(0.09, 16), 0xffffff, 1);
    face.add(this.retDot);
    for (let i = 0; i < 4; i++) {
      const bar = mk(new THREE.PlaneGeometry(0.06, 0.26), 0xffffff, 0.95);
      const a = (i * Math.PI) / 2;
      bar.position.set(Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0);
      bar.rotation.z = a + Math.PI / 2;
      face.add(bar);
    }
    this.retGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff3a52, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false })
    );
    this.retGlow.scale.set(2.4, 2.4, 1);
    this.retGlow.renderOrder = 49;
    g.add(this.retGlow);
    this.reticle = g;
    this.root.add(g);

    // corner "best spots"
    this.corners = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd76a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false })
      );
      s.renderOrder = 48;
      s.visible = false;
      const ring = mk(new THREE.RingGeometry(0.22, 0.28, 28), 0xffd76a, 0.8);
      ring.rotation.y = Math.PI / 2;
      ring.visible = false;
      this.root.add(s, ring);
      this.corners.push({ sprite: s, ring, y: 0, z: 0 });
    }

    // dotted flight preview
    const n = 30;
    this.pathCount = n;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.path = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map: this.glowTex, color: 0xffffff, size: 0.42, sizeAttenuation: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false })
    );
    this.path.renderOrder = 47;
    this.path.frustumCulled = false;
    this.path.visible = false;
    this.root.add(this.path);
  }

  /** Which goal the reticle sits on: +1 = the +X goal (1st half), −1 = the −X goal (after the change of ends). */
  setGoalDir(dir) {
    this.goalDir = dir < 0 ? -1 : 1;
    if (this.retFace) this.retFace.rotation.y = (this.goalDir * Math.PI) / 2;
  }

  /** x just in front of the goal line red shoots at (inset toward the pitch). */
  _goalLineX(inset) {
    return (this.goalDir || 1) * (GOAL_X - inset);
  }

  showReticle(on, corners = null) {
    this.reticle.visible = on;
    this.path.visible = on;
    for (let i = 0; i < 4; i++) {
      const c = this.corners[i];
      const vis = Boolean(on && corners?.[i]);
      c.sprite.visible = vis;
      c.ring.visible = vis;
      if (vis) {
        c.y = corners[i].y;
        c.z = corners[i].z;
        c.sprite.position.set(this._goalLineX(0.05), c.y, c.z);
        c.ring.position.set(this._goalLineX(0.06), c.y, c.z);
      }
    }
  }

  /** y, z on the goal line; hot 0..1 = how close to a corner; path = array of Vector3 (or null). */
  setReticle(y, z, hot = 0, path = null) {
    this.reticle.position.set(this._goalLineX(0.08), y, z);
    this.retHot = hot;
    for (const c of this.corners) {
      const d = Math.hypot(c.y - y, c.z - z);
      c.near = clamp(1 - d / 1.3, 0, 1);
    }
    if (path) {
      const arr = this.path.geometry.attributes.position.array;
      for (let i = 0; i < this.pathCount; i++) {
        const p = path[Math.min(path.length - 1, Math.round((i / (this.pathCount - 1)) * (path.length - 1)))];
        arr[i * 3] = p.x;
        arr[i * 3 + 1] = p.y;
        arr[i * 3 + 2] = p.z;
      }
      this.path.geometry.attributes.position.needsUpdate = true;
    }
  }

  _updateReticle(dt) {
    if (!this.reticle.visible) return;
    const t = this.time;
    const hot = this.retHot || 0;
    this.retOuter.rotation.z = t * 1.6;
    const pulse = 1 + Math.sin(t * 9) * 0.06 + hot * 0.12;
    this.reticle.scale.setScalar(pulse);
    this.retOuter.children.forEach((m) => m.material.color.lerpColors(COL.red, COL.gold, hot));
    this.retGlow.material.color.lerpColors(COL.red, COL.gold, hot);
    this.retGlow.material.opacity = 0.45 + hot * 0.35;
    for (const c of this.corners) {
      if (!c.sprite.visible) continue;
      const near = c.near || 0;
      const k = 0.55 + 0.45 * Math.sin(t * 5 + c.z);
      const s = 0.9 + near * 0.9 + k * 0.25;
      c.sprite.scale.set(s, s, 1);
      c.sprite.material.opacity = 0.28 + near * 0.55 + k * 0.12;
      c.ring.material.opacity = 0.45 + near * 0.5;
      c.ring.scale.setScalar(1 + near * 0.35);
    }
    this.path.material.opacity = 0.55 + Math.sin(t * 6) * 0.15;
  }

  // ---------------------------------------------------------------- ball aura
  _buildBall() {
    const mkSprite = (color, opacity) => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
      );
      s.visible = false;
      s.renderOrder = 7;
      this.root.add(s);
      return s;
    };
    this.auraOuter = mkSprite(0xff2440, 0.9);
    this.auraMid = mkSprite(0xffffff, 0.85);
    this.auraCore = mkSprite(0x4a90ff, 0.95);
    this.ignite = 0; // 0..1 ball glow
    this.igniteTarget = 0;
  }

  setIgnite(v) {
    this.igniteTarget = clamp(v, 0, 1.6);
  }

  /** 'red' (default) or 'blue': trail / aura / impact-ring colours. */
  setTheme(team = 'red') {
    const key = team === 'blue' ? 'blue' : 'red';
    if (this._theme === key) return;
    this._theme = key;
    TRAIL_THEMES[key].forEach((c, i) => this.ribbons[i]?.color.setRGB(c[0], c[1], c[2]));
    const blue = key === 'blue';
    this.auraOuter.material.color.set(blue ? 0x2f6bff : 0xff2440);
    this.auraCore.material.color.set(blue ? 0xbfe8ff : 0x4a90ff);
    this._accA = blue ? COL.blue : COL.red;
    this._accB = blue ? COL.cyan : COL.blue;
  }

  _updateBall(dt, ballPos) {
    this.ignite += (this.igniteTarget - this.ignite) * (1 - Math.exp(-10 * dt));
    const on = this.ignite > 0.01 && ballPos;
    for (const s of [this.auraOuter, this.auraMid, this.auraCore]) s.visible = Boolean(on);
    if (!on) return;
    const f = 1 + Math.sin(this.time * 41) * 0.08 + Math.sin(this.time * 23) * 0.06;
    const k = this.ignite;
    this.auraOuter.position.copy(ballPos);
    this.auraMid.position.copy(ballPos);
    this.auraCore.position.copy(ballPos);
    this.auraOuter.scale.setScalar(2.2 * k * f);
    this.auraMid.scale.setScalar(1.35 * k * f);
    this.auraCore.scale.setScalar(0.85 * k);
    this.auraOuter.material.opacity = Math.min(1, 0.75 * k);
    this.auraMid.material.opacity = Math.min(1, 0.7 * k);
  }

  // ---------------------------------------------------------------- trail
  _buildTrail() {
    this.trailMax = 84;
    this.samples = Array.from({ length: this.trailMax }, () => new THREE.Vector3());
    this.sampleCount = 0;
    this.trailOn = false;
    this.trailIntensity = 0;
    this.ribbons = [
      new Ribbon(this.root, this.trailMax, { width: 0.44, color: new THREE.Color(1.0, 0.1, 0.2), power: 1.1, soft: 1.2 }),
      new Ribbon(this.root, this.trailMax, { width: 0.27, color: new THREE.Color(1, 1, 1), power: 1.6, soft: 2 }),
      new Ribbon(this.root, this.trailMax, { width: 0.14, color: new THREE.Color(0.25, 0.55, 1.6), power: 0.9 }),
      new Ribbon(this.root, this.trailMax, { width: 0.09, color: new THREE.Color(1.2, 0.25, 0.3), spiral: 0.33, phase: 0, power: 1.3, soft: 1 }),
      new Ribbon(this.root, this.trailMax, { width: 0.075, color: new THREE.Color(1, 1, 1), spiral: 0.33, phase: Math.PI, power: 1.3, soft: 1 }),
    ];
  }

  startTrail(ballPos) {
    this.trailOn = true;
    this.trailIntensity = 1;
    this.sampleCount = 1;
    this.samples[0].copy(ballPos);
  }

  stopTrail() {
    this.trailOn = false;
  }

  _updateTrail(dt, ballPos) {
    if (this.trailOn && ballPos) {
      this.sampleCount = followBall(this.samples, this.sampleCount, ballPos);
    } else {
      this.trailIntensity *= Math.exp(-6 * dt);
      if (this.trailIntensity < 0.01) this.sampleCount = 0;
    }
    const cam = this.camera?.position || this._v.set(0, 20, -30);
    for (const r of this.ribbons) r.update(this.samples, this.sampleCount, cam, this.time, this.trailIntensity);
  }

  // ---------------------------------------------------------------- rings
  _buildRings() {
    this.rings = [];
    const geo = new THREE.RingGeometry(0.82, 1, 64);
    this.ringGeo = geo;
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
      );
      m.visible = false;
      m.renderOrder = 8;
      this.root.add(m);
      this.rings.push({ mesh: m, t: 0, dur: 1, from: 0.2, to: 6, on: false, color: new THREE.Color() });
    }
  }

  /** Expanding shock ring. normal: Vector3 (ring plane normal). */
  ring(pos, normal, { from = 0.3, to = 7, dur = 0.6, color = COL.white, delay = 0 } = {}) {
    const r = this.rings.find((x) => !x.on) || this.rings[0];
    r.on = true;
    r.t = -delay;
    r.dur = dur;
    r.from = from;
    r.to = to;
    r.color.copy(color);
    r.mesh.position.copy(pos);
    r.mesh.quaternion.setFromUnitVectors(this._v.set(0, 0, 1), this._v2.copy(normal).normalize());
    r.mesh.visible = false;
  }

  _updateRings(dt) {
    for (const r of this.rings) {
      if (!r.on) continue;
      r.t += dt;
      if (r.t < 0) continue;
      const k = r.t / r.dur;
      if (k >= 1) {
        r.on = false;
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - k, 3);
      r.mesh.visible = true;
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.from, r.to, e));
      r.mesh.material.color.copy(r.color);
      r.mesh.material.opacity = (1 - k) * (1 - k) * 0.95;
    }
  }

  // ---------------------------------------------------------------- gathering sparks
  _buildGather() {
    const n = 48;
    this.gatherN = n;
    this.gather = Array.from({ length: n }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.gatherPts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map: this.glowTex, size: 0.32, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    this.gatherPts.frustumCulled = false;
    this.gatherPts.visible = false;
    this.root.add(this.gatherPts);
    this.gathering = 0;
    this.gatherCenter = new THREE.Vector3();
  }

  setGather(amount, center) {
    this.gathering = amount;
    if (center) this.gatherCenter.copy(center);
  }

  _updateGather(dt) {
    const pos = this.gatherPts.geometry.attributes.position.array;
    const col = this.gatherPts.geometry.attributes.color.array;
    let any = false;
    for (let i = 0; i < this.gatherN; i++) {
      const g = this.gather[i];
      if (g.life <= 0 && this.gathering > 0 && Math.random() < this.gathering * dt * 30) {
        const a = Math.random() * Math.PI * 2;
        const b = (Math.random() - 0.3) * 1.2;
        const r = 2.2 + Math.random() * 1.6;
        g.p.set(Math.cos(a) * Math.cos(b) * r, Math.sin(b) * r + 0.6, Math.sin(a) * Math.cos(b) * r).add(this.gatherCenter);
        g.life = 0.55;
      }
      if (g.life > 0) {
        any = true;
        g.life -= dt;
        // spiral inwards
        this._v.subVectors(this.gatherCenter, g.p);
        const d = this._v.length();
        this._v.normalize();
        this._v2.crossVectors(this._v, UP).multiplyScalar(2.2);
        g.p.addScaledVector(this._v, Math.min(d, (4 + 9 * (0.55 - g.life)) * dt)).addScaledVector(this._v2, dt);
        if (d < 0.25) g.life = 0;
      }
      pos[i * 3] = g.p.x;
      pos[i * 3 + 1] = g.p.y;
      pos[i * 3 + 2] = g.p.z;
      const k = g.life > 0 ? Math.min(1, g.life * 4) : 0;
      const c = i % 3 === 0 ? COL.blue : i % 3 === 1 ? COL.red : COL.white;
      col[i * 3] = c.r * k;
      col[i * 3 + 1] = c.g * k;
      col[i * 3 + 2] = c.b * k;
    }
    this.gatherPts.visible = any;
    if (any) {
      this.gatherPts.geometry.attributes.position.needsUpdate = true;
      this.gatherPts.geometry.attributes.color.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- impact
  /** Kick impact at `pos` (ball), shot direction `dir` (unit Vector3). */
  impact(pos, dir) {
    const ground = this._v3.set(pos.x, 0.06, pos.z);
    this.ring(ground, UP, { from: 0.4, to: 8.5, dur: 0.75, color: COL.white });
    const accA = this._accA || COL.red;
    const accB = this._accB || COL.blue;
    this.ring(ground, UP, { from: 0.3, to: 5.5, dur: 0.6, color: accA, delay: 0.06 });
    this.ring(pos, dir, { from: 0.3, to: 3.6, dur: 0.45, color: accB });
    this.ring(this._v.copy(pos).addScaledVector(dir, 1.6), dir, { from: 0.2, to: 2.6, dur: 0.5, color: accA, delay: 0.05 });
    // turf bricks ripped out of the pitch, thrown forward / outward
    const greens = ['#2f7d32', '#3f9a3a', '#276b2a', '#4f8f3a', '#6b4a2b', '#f4f6f9'];
    const side = this._v2.crossVectors(dir, UP).normalize();
    for (let i = 0; i < 46; i++) {
      const a = (Math.random() - 0.5) * 2;
      const p = this._v.set(pos.x + (Math.random() - 0.5) * 1.2, 0.12, pos.z + (Math.random() - 0.5) * 1.2);
      const fwd = 1.5 + Math.random() * 4;
      const v = new THREE.Vector3()
        .addScaledVector(dir, fwd * (0.4 + Math.random() * 0.8))
        .addScaledVector(side, a * (2 + Math.random() * 3.5));
      v.y = 3 + Math.random() * 4.5;
      this._c.set(greens[i % greens.length]);
      this.turf.spawn(p, v, 0.08 + Math.random() * 0.1, this._c, { life: 2.6 + Math.random() * 1.2, spin: 18 });
    }
  }

  // ---------------------------------------------------------------- keeper arms
  /**
   * Hide the keeper's arms / hands and spawn them as flying bricks. vel = ball velocity.
   * opts.head: his head pops off the neck too (popHead).
   */
  breakArms(visual, vel, opts = {}) {
    if (!visual?.nodes) return;
    this.restoreArms();
    const n = visual.nodes;
    const parts = [n.armL, n.armR, n.handL, n.handR].filter(Boolean);
    const dir = this._v3.set(vel.x, 0, vel.z);
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
    dir.normalize();

    // colours: sleeve / jersey and glove / hand of this figure
    const kitCol = visual.kitColor?.clone() || new THREE.Color('#FF1B8D');
    const handMat = this._firstMaterial(n.handL) || this._firstMaterial(n.handR);
    const handCol = handMat?.color?.clone() || new THREE.Color('#F2C89E');

    const sides = [
      [n.armL, n.handL],
      [n.armR, n.handR],
    ];
    const shoulder = new THREE.Vector3();
    const hand = new THREE.Vector3();
    for (const [arm, hnd] of sides) {
      if (!arm) continue;
      arm.getWorldPosition(shoulder);
      if (hnd) hnd.getWorldPosition(hand);
      else hand.copy(shoulder).y -= 0.7;
      for (let i = 0; i < 6; i++) {
        const t = (i + Math.random() * 0.5) / 6;
        const p = this._v.lerpVectors(shoulder, hand, t);
        // modest speeds so the pieces stay in shot (slow-mo) instead of vanishing into the net
        const sp = 2.5 + Math.random() * 3;
        const v = this._v2.copy(dir).multiplyScalar(sp);
        v.x += (Math.random() - 0.5) * 3;
        v.z += (Math.random() - 0.5) * 4.5;
        v.y = 3.5 + Math.random() * 4.5;
        const c = i % 3 === 2 ? this._c.copy(kitCol).multiplyScalar(0.8) : kitCol;
        this.debris.spawn(p, v, 0.2 + Math.random() * 0.1, c, { life: 30, spin: 16 });
      }
      // small shards
      for (let i = 0; i < 5; i++) {
        const p = this._v.lerpVectors(shoulder, hand, Math.random());
        const v = this._v2.set((Math.random() - 0.5) * 4, 3 + Math.random() * 5, (Math.random() - 0.5) * 4.5).addScaledVector(dir, 2.5);
        this.debris.spawn(p, v, 0.08 + Math.random() * 0.06, i % 2 ? kitCol : COL.white, { life: 30, spin: 30 });
      }
      const hv = this._v2.copy(dir).multiplyScalar(3.5 + Math.random() * 2);
      hv.y = 4.5 + Math.random() * 2.5;
      hv.z += (Math.random() - 0.5) * 3;
      this.hands.spawn(hand, hv, 0.28, handCol, { life: 30, spin: 16 });
    }
    for (const p of parts) p.visible = false;
    this.broken = { visual, parts };
    if (opts.head) this.popHead(visual, dir);
  }

  /**
   * The keeper's own head (face print, ears, hair: a copy of the figure's head pivot) pops off the
   * neck, flies up and tumbles / rolls on the turf until restoreArms() (the kickoff) puts it back.
   * dir = unit horizontal shot direction.
   */
  popHead(visual, dir) {
    const node = visual?.nodes?.head;
    if (!node || this.headOff) return false;
    node.updateWorldMatrix(true, true);
    // the per-pivot meshes stay in the tree (hidden) as the source of the skinned figure: copy them
    const copy = node.clone(true);
    copy.position.set(0, 0, 0);
    copy.quaternion.identity();
    copy.scale.set(1, 1, 1);
    let cy = 0.2;
    copy.traverse((o) => {
      if (o.name === 'HeadMesh') cy = o.position.y;
      if (o.isMesh) {
        o.visible = true;
        o.castShadow = true;
        o.frustumCulled = false;
      }
    });
    copy.position.y = -cy; // spin about the middle of the head, not the neck pin
    const holder = new THREE.Group();
    holder.name = 'SuperShotKeeperHead';
    holder.add(copy);
    const pos = new THREE.Vector3(0, cy, 0).applyMatrix4(node.matrixWorld);
    const ws = this._v2.setFromMatrixScale(node.matrixWorld);
    node.getWorldQuaternion(holder.quaternion);
    holder.scale.copy(ws);
    this.root.worldToLocal(holder.position.copy(pos));
    this.root.add(holder);
    node.visible = false;

    const side = this._v3.set(-dir.z, 0, dir.x);
    const v = new THREE.Vector3()
      .addScaledVector(dir, 2.6 + Math.random() * 1.6)
      .addScaledVector(side, (Math.random() - 0.5) * 3);
    v.y = 6 + Math.random() * 1.8;
    const w = new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 16);
    this.headOff = { node, holder, v, w, r: Math.max(0.12, cy * ws.y), rest: false };
    // a puff of plastic at the neck
    for (let i = 0; i < 6; i++) {
      const pv = this._v.set((Math.random() - 0.5) * 3, 3 + Math.random() * 3, (Math.random() - 0.5) * 3).addScaledVector(dir, 1.5);
      this.debris.spawn(pos, pv, 0.07 + Math.random() * 0.05, i % 2 ? COL.white : COL.gold, { life: 30, spin: 30 });
    }
    return true;
  }

  _updateHead(dt) {
    const h = this.headOff;
    if (!h || h.rest || dt <= 0) return;
    const p = h.holder.position;
    h.v.y += GRAV * dt;
    p.addScaledVector(h.v, dt);
    if (p.y < h.r) {
      p.y = h.r;
      if (h.v.y < -1.4) {
        // bounce: loses height and speed, the spin dies down
        h.v.y = -h.v.y * 0.45;
        h.v.x *= 0.7;
        h.v.z *= 0.7;
        h.w.multiplyScalar(0.55);
      } else {
        // rolling on the turf: spin about (up x velocity) / radius
        h.v.y = 0;
        h.v.x *= Math.exp(-2.2 * dt);
        h.v.z *= Math.exp(-2.2 * dt);
        h.w.set(h.v.z, 0, -h.v.x).divideScalar(h.r);
        if (h.v.x * h.v.x + h.v.z * h.v.z < 0.01) h.rest = true;
      }
    }
    const wl = h.w.length();
    if (wl > 1e-4) {
      this._q.setFromAxisAngle(this._v.copy(h.w).divideScalar(wl), wl * dt);
      h.holder.quaternion.premultiply(this._q);
    }
  }

  _firstMaterial(node) {
    let mat = null;
    node?.traverse?.((c) => {
      if (!mat && c.isMesh) mat = Array.isArray(c.material) ? c.material[0] : c.material;
    });
    return mat;
  }

  restoreArms() {
    if (this.headOff) {
      // the copy shares the figure's geometry and materials: just drop it
      this.headOff.node.visible = true;
      this.headOff.holder.removeFromParent();
      this.headOff = null;
    }
    if (!this.broken) return;
    for (const p of this.broken.parts) p.visible = true;
    this.broken = null;
  }

  // ---------------------------------------------------------------- camera
  /** Base camera pose for this frame (shake is added in update). */
  setCamera(pos, look, fov = this.baseFov, roll = 0) {
    this.basePos.copy(pos);
    this.baseLook.copy(look);
    this.baseFov = fov;
    this.baseRoll = roll;
  }

  shake(amount) {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  _updateCamera(dt) {
    const a = this.shakeAmp;
    const t = this.time * 47;
    const sx = a ? Math.sin(t * 1.13) * a * 0.5 : 0;
    const sy = a ? Math.cos(t * 1.71) * a * 0.42 : 0;
    const sz = a ? Math.sin(t * 0.83) * a * 0.35 : 0;
    this.pose.position.set(this.basePos.x + sx, this.basePos.y + sy, this.basePos.z + sz);
    this.pose.lookAt.set(this.baseLook.x + sx * 0.3, this.baseLook.y + sy * 0.3, this.baseLook.z + sz * 0.3);
    this.pose.fov = this.baseFov;
    this.pose.roll = this.baseRoll + (a ? Math.sin(t * 0.61) * a * 0.03 : 0);
    this.shakeAmp *= Math.exp(-5.5 * dt);
    if (this.shakeAmp < 0.003) this.shakeAmp = 0;
  }

  // ---------------------------------------------------------------- frame
  /**
   * @param {number} realDt  wall-clock step (camera, reticle, glow)
   * @param {number} fxDt    slow-mo step for physical particles
   * @param {THREE.Vector3|null} ballPos
   */
  update(realDt, fxDt, ballPos) {
    this.time += realDt;
    this._updateReticle(realDt);
    this._updateBall(realDt, ballPos);
    this._updateTrail(realDt, ballPos);
    this._updateRings(fxDt);
    this._updateGather(Math.max(fxDt, realDt * 0.6));
    this.turf.update(fxDt);
    this.debris.update(fxDt);
    this.hands.update(fxDt);
    this._updateHead(fxDt);
    this._updateCamera(realDt);
  }

  /** Everything off (kickoff / cancel). */
  clear() {
    this.showReticle(false);
    this.setIgnite(0);
    this.ignite = 0;
    this.stopTrail();
    this.trailIntensity = 0;
    this.sampleCount = 0;
    for (const r of this.ribbons) r.mesh.visible = false;
    for (const r of this.rings) {
      r.on = false;
      r.mesh.visible = false;
    }
    for (const g of this.gather) g.life = 0;
    this.gathering = 0;
    this.gatherPts.visible = false;
    for (const s of [this.auraOuter, this.auraMid, this.auraCore]) s.visible = false;
    this.turf.clear();
    this.debris.clear();
    this.hands.clear();
    this.restoreArms();
    this.shakeAmp = 0;
  }

  dispose() {
    this.clear();
    this.turf.dispose();
    this.debris.dispose();
    this.hands.dispose();
    this.ribbons.forEach((r) => r.dispose());
    this.root.traverse((o) => {
      if (o.isMesh || o.isSprite || o.isPoints) {
        if (o.geometry && !o.isSprite && o.geometry !== this.ringGeo) o.geometry.dispose?.();
        o.material?.dispose?.();
      }
    });
    this.ringGeo.dispose();
    this.brickGeo.dispose();
    this.handGeo.dispose();
    this.debrisMat.dispose();
    this.glowTex.dispose();
    this.parent.remove(this.root);
  }
}
