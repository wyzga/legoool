import * as THREE from 'three';
import { oppGoalX } from '../game/sides.js';

const TARGET_BALL_RADIUS = 0.44;
const TRAIL_COUNT = 16;
const STUD_POOL = 84;
const SPARK_POOL = 90;
const UP = new THREE.Vector3(0, 1, 0);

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

export class BallVisual {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'BallAndFxGroup';

    this.ballPivot = new THREE.Group();
    this.ballPivot.position.set(0, TARGET_BALL_RADIUS, 0);
    this.group.add(this.ballPivot);

    this.radius = TARGET_BALL_RADIUS;
    this.ballModel = null;
    this.prevPos = new THREE.Vector3(0, TARGET_BALL_RADIUS, 0);
    this.hasPrev = false;

    this._rollAxis = new THREE.Vector3();
    this._deltaQuat = new THREE.Quaternion();
    this._velVec = new THREE.Vector3();
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();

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

    // Shot glow streak sprites
    this.glowTex = createGlowTexture();
    this.trailSamples = [];
    this.trailMeshes = [];
    const trailGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < TRAIL_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.glowTex,
        color: 0xffdf7a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(trailGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.trailMeshes.push(mesh);
    }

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
      this.ballPivot.add(wrapper);
    } catch (err) {
      console.warn('[BallVisual] Failed to load ball.glb, using procedural soccer ball:', err);
      this.ballModel = createFallbackSoccerBall();
      this.ballPivot.add(this.ballModel);
    }
  }

  setVisible(visible) {
    this.ballPivot.visible = visible;
    this.shadowMesh.visible = visible;
    if (!visible) {
      this.trailSamples.length = 0;
      for (const m of this.trailMeshes) m.visible = false;
    }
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

  update(ballState, dt, camera) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    if (ballState?.pos) {
      const r = ballState.radius || this.radius;
      const bx = ballState.pos.x ?? 0;
      const by = Math.max(r, ballState.pos.y ?? r);
      const bz = ballState.pos.z ?? 0;

      this.ballPivot.position.set(bx, by, bz);

      // Authentic rolling / airborne spin
      const vx = ballState.vel?.x ?? (this.hasPrev ? (bx - this.prevPos.x) / step : 0);
      const vy = ballState.vel?.y ?? (this.hasPrev ? (by - this.prevPos.y) / step : 0);
      const vz = ballState.vel?.z ?? (this.hasPrev ? (bz - this.prevPos.z) / step : 0);
      this._velVec.set(vx, 0, vz);
      const horizSpeed = this._velVec.length();
      const totalSpeed = Math.hypot(vx, vy, vz);

      if (horizSpeed > 0.05) {
        this._rollAxis.crossVectors(UP, this._velVec).normalize();
        const angle = (horizSpeed * step) / Math.max(r, 0.1);
        this._deltaQuat.setFromAxisAngle(this._rollAxis, angle);
        this.ballPivot.quaternion.premultiply(this._deltaQuat);
      }
      // Side-spin on curling shots (engine ball.curve = lateral accel): visible whirl around the vertical axis
      const curve = ballState.curve || 0;
      if (Math.abs(curve) > 0.2) {
        this._deltaQuat.setFromAxisAngle(UP, curve * step * 2.2);
        this.ballPivot.quaternion.premultiply(this._deltaQuat);
      }

      this.prevPos.set(bx, by, bz);
      this.hasPrev = true;

      // Ground shadow scaling/fading with altitude
      const altitude = Math.max(0, by - r);
      const shadowScale = 1.0 + altitude * 0.14;
      this.shadowMesh.position.set(bx, 0.024, bz);
      this.shadowMesh.scale.set(shadowScale, shadowScale, 1);
      this.shadowMat.opacity = 0.64 / (1 + altitude * 0.34);

      // Glowing shot streak trail for crisp passes and scorching shots
      if (totalSpeed > 13.5) {
        const tint =
          ballState.lastTouchTeam === 'red'
            ? 0xff7052
            : ballState.lastTouchTeam === 'blue'
              ? 0x5cc4ff
              : 0xffe488;
        this.trailSamples.unshift({
          x: bx,
          y: by,
          z: bz,
          life: 0.25,
          maxLife: 0.25,
          color: tint,
          intensity: Math.min(1, (totalSpeed - 13) / 13),
        });
        if (this.trailSamples.length > TRAIL_COUNT) {
          this.trailSamples.length = TRAIL_COUNT;
        }
      }
    }

    // Update trail sprites
    for (let i = this.trailSamples.length - 1; i >= 0; i--) {
      this.trailSamples[i].life -= step;
      if (this.trailSamples[i].life <= 0) {
        this.trailSamples.splice(i, 1);
      }
    }
    for (let i = 0; i < TRAIL_COUNT; i++) {
      const mesh = this.trailMeshes[i];
      const sample = this.trailSamples[i];
      if (sample && this.ballPivot.visible) {
        const t = sample.life / sample.maxLife;
        const size = (0.35 + t * 0.95) * (0.7 + sample.intensity * 0.5);
        mesh.visible = true;
        mesh.position.set(sample.x, sample.y, sample.z);
        mesh.scale.set(size, size, 1);
        if (camera) mesh.quaternion.copy(camera.quaternion);
        mesh.material.color.setHex(sample.color);
        mesh.material.opacity = t * t * 0.52 * sample.intensity;
      } else {
        mesh.visible = false;
      }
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
    this.shadowTex.dispose();
    this.glowTex.dispose();
    this.shadowMesh.geometry.dispose();
    this.shadowMat.dispose();
    if (this.trailMeshes.length > 0) {
      this.trailMeshes[0].geometry.dispose();
      this.trailMeshes.forEach((m) => m.material.dispose());
    }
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
