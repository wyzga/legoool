// Visuals for the HIPER STRZAŁ (src/game/hyperShot.js drives them):
//   - landing marker on the turf under the meeting point while the QTE runs (gold target rings)
//   - energy swirl: sparks spiralling around the airborne striker during the 360° orbit
//   - charged ball: gold / white / blue aura, then a lightning-gold braided trail after the strike
//   - strike: air shock rings along the shot + LEGO bricks bursting from the contact point
//   - camera pose for StadiumCameraController.setCinematic() with a decaying shake
// Ribbons / glow texture / brick pool come from superShotFx.js (shared helpers, separate instances).
import * as THREE from 'three';
import { Ribbon, BrickPool, makeGlowTexture, makeBrickGeometry } from './superShotFx.js';

const clamp = THREE.MathUtils.clamp;
const UP = new THREE.Vector3(0, 1, 0);

const COL = {
  gold: new THREE.Color('#ffd23f'),
  amber: new THREE.Color('#ff9f1c'),
  white: new THREE.Color('#ffffff'),
  blue: new THREE.Color('#3d8bff'),
  red: new THREE.Color('#ff1f3d'),
};

export class HyperShotFx {
  constructor(world) {
    this.world = world;
    this.parent = world.matchGroup || world.scene;
    this.camera = world.cameraController?.camera || null;
    this.root = new THREE.Group();
    this.root.name = 'HyperShotFx';
    this.parent.add(this.root);

    this.glowTex = makeGlowTexture();
    this.time = 0;

    // camera pose for setCinematic (mutated in place every frame)
    this.pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 44, roll: 0, shot: 'hypershot' };
    this.basePos = new THREE.Vector3();
    this.baseLook = new THREE.Vector3();
    this.baseFov = 44;
    this.baseRoll = 0;
    this.shakeAmp = 0;

    this._buildMarker();
    this._buildBall();
    this._buildTrail();
    this._buildRings();
    this._buildSwirl();

    this.brickGeo = makeBrickGeometry();
    this.debrisMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.05 });
    this.bricks = new BrickPool(this.root, this.brickGeo, this.debrisMat, 64, 'HyperShotBricks');

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  // ---------------------------------------------------------------- landing marker
  _buildMarker() {
    const g = new THREE.Group();
    g.name = 'HyperShotMarker';
    g.visible = false;
    const mk = (r0, r1, color, opacity) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(r0, r1, 48),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 5;
      g.add(m);
      return m;
    };
    this.markerInner = mk(0.55, 0.72, 0xffd23f, 0.95);
    this.markerOuter = mk(0.92, 1.0, 0xffffff, 0.6);
    const dot = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd23f, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    dot.scale.setScalar(1.6);
    dot.position.y = 0.05;
    g.add(dot);
    this.markerDot = dot;
    g.position.y = 0.04;
    this.root.add(g);
    this.marker = g;
    this.markerOn = 0;
    this.markerWant = 0;
  }

  /** Gold target rings on the turf at (x, z); on = false fades them out. */
  showMarker(on, x = 0, z = 0) {
    this.markerWant = on ? 1 : 0;
    if (on) this.marker.position.set(x, 0.04, z);
  }

  _updateMarker(dt) {
    this.markerOn += (this.markerWant - this.markerOn) * (1 - Math.exp(-10 * dt));
    const k = this.markerOn;
    this.marker.visible = k > 0.01;
    if (!this.marker.visible) return;
    const p = (this.time * 1.6) % 1;
    this.markerOuter.scale.setScalar(1 + p * 1.4);
    this.markerOuter.material.opacity = 0.6 * (1 - p) * k;
    this.markerInner.material.opacity = 0.95 * k;
    this.markerInner.rotation.z = this.time * 2;
    this.markerDot.material.opacity = (0.5 + Math.sin(this.time * 9) * 0.2) * k;
  }

  // ---------------------------------------------------------------- ball aura
  _buildBall() {
    const mk = (color, opacity) => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
      );
      s.visible = false;
      s.renderOrder = 7;
      this.root.add(s);
      return s;
    };
    this.auraOuter = mk(0xffb21f, 0.9);
    this.auraMid = mk(0xffffff, 0.85);
    this.auraCore = mk(0x4a90ff, 0.95);
    this.ignite = 0;
    this.igniteTarget = 0;
  }

  setIgnite(v) {
    this.igniteTarget = clamp(v, 0, 1.6);
  }

  _updateBall(dt, ballPos) {
    this.ignite += (this.igniteTarget - this.ignite) * (1 - Math.exp(-10 * dt));
    const on = this.ignite > 0.01 && ballPos;
    for (const s of [this.auraOuter, this.auraMid, this.auraCore]) s.visible = Boolean(on);
    if (!on) return;
    const f = 1 + Math.sin(this.time * 37) * 0.09 + Math.sin(this.time * 19) * 0.05;
    const k = this.ignite;
    for (const s of [this.auraOuter, this.auraMid, this.auraCore]) s.position.copy(ballPos);
    this.auraOuter.scale.setScalar(2.4 * k * f);
    this.auraMid.scale.setScalar(1.3 * k * f);
    this.auraCore.scale.setScalar(0.8 * k);
    this.auraOuter.material.opacity = Math.min(1, 0.8 * k);
    this.auraMid.material.opacity = Math.min(1, 0.7 * k);
  }

  // ---------------------------------------------------------------- trail (gold lightning braid)
  _buildTrail() {
    this.trailMax = 44;
    this.samples = Array.from({ length: this.trailMax }, () => new THREE.Vector3());
    this.sampleCount = 0;
    this.trailOn = false;
    this.trailIntensity = 0;
    this.trailGain = 1; // < 1: toned-down ribbon (goal replay)
    this.ribbons = [
      new Ribbon(this.root, this.trailMax, { width: 0.9, color: new THREE.Color(1.0, 0.62, 0.08), power: 1.15 }),
      new Ribbon(this.root, this.trailMax, { width: 0.4, color: new THREE.Color(1, 1, 0.92), power: 1.6 }),
      new Ribbon(this.root, this.trailMax, { width: 0.18, color: new THREE.Color(0.3, 0.6, 1.7), power: 0.9 }),
      new Ribbon(this.root, this.trailMax, { width: 0.1, color: new THREE.Color(1.4, 1.1, 0.3), spiral: 0.7, phase: 0, power: 1.2 }),
      new Ribbon(this.root, this.trailMax, { width: 0.08, color: new THREE.Color(1, 1, 1), spiral: 0.7, phase: Math.PI * 0.66, power: 1.2 }),
      new Ribbon(this.root, this.trailMax, { width: 0.08, color: new THREE.Color(1.3, 0.2, 0.3), spiral: 0.7, phase: Math.PI * 1.33, power: 1.2 }),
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
      const head = this.samples[0];
      if (head.distanceTo(ballPos) > 0.2) {
        const last = this.samples.pop();
        last.copy(ballPos);
        this.samples.unshift(last);
        this.sampleCount = Math.min(this.trailMax, this.sampleCount + 1);
      } else {
        head.copy(ballPos);
      }
    } else {
      this.trailIntensity *= Math.exp(-5 * dt);
      if (this.trailIntensity < 0.01) this.sampleCount = 0;
    }
    const cam = this.camera?.position || this._v.set(0, 20, -30);
    for (const r of this.ribbons) r.update(this.samples, this.sampleCount, cam, this.time, this.trailIntensity * this.trailGain);
  }

  // ---------------------------------------------------------------- shock rings
  _buildRings() {
    this.rings = [];
    const geo = new THREE.RingGeometry(0.8, 1, 64);
    this.ringGeo = geo;
    for (let i = 0; i < 7; i++) {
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

  ring(pos, normal, { from = 0.3, to = 6, dur = 0.6, color = COL.white, delay = 0 } = {}) {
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

  // ---------------------------------------------------------------- swirl around the striker
  _buildSwirl() {
    const n = 56;
    this.swirlN = n;
    this.swirl = Array.from({ length: n }, (_, i) => ({ a: (i / n) * Math.PI * 2, h: 0, r: 1, life: 0, speed: 1 }));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.swirlPts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map: this.glowTex, size: 0.34, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    this.swirlPts.frustumCulled = false;
    this.swirlPts.visible = false;
    this.root.add(this.swirlPts);
    this.swirlAmount = 0;
    this.swirlCenter = new THREE.Vector3();
  }

  /** amount 0..1 of sparks spiralling up around `center` (the striker's body). */
  setSwirl(amount, center) {
    this.swirlAmount = amount;
    if (center) this.swirlCenter.copy(center);
  }

  _updateSwirl(dt) {
    const pos = this.swirlPts.geometry.attributes.position.array;
    const col = this.swirlPts.geometry.attributes.color.array;
    let any = false;
    for (let i = 0; i < this.swirlN; i++) {
      const s = this.swirl[i];
      if (s.life <= 0 && this.swirlAmount > 0 && Math.random() < this.swirlAmount * dt * 22) {
        s.a = Math.random() * Math.PI * 2;
        s.h = -1.2 + Math.random() * 0.4;
        s.r = 1.3 + Math.random() * 0.7;
        s.life = 0.9;
        s.speed = 5 + Math.random() * 4;
      }
      if (s.life > 0) {
        any = true;
        s.life -= dt;
        s.a += s.speed * dt;
        s.h += 2.6 * dt;
        s.r *= Math.exp(-0.9 * dt);
      }
      const c = this.swirlCenter;
      pos[i * 3] = c.x + Math.cos(s.a) * s.r;
      pos[i * 3 + 1] = c.y + s.h;
      pos[i * 3 + 2] = c.z + Math.sin(s.a) * s.r;
      const k = s.life > 0 ? Math.min(1, s.life * 3) * Math.min(1, (0.9 - s.life) * 8) : 0;
      const cc = i % 3 === 0 ? COL.blue : i % 3 === 1 ? COL.gold : COL.white;
      col[i * 3] = cc.r * k;
      col[i * 3 + 1] = cc.g * k;
      col[i * 3 + 2] = cc.b * k;
    }
    this.swirlPts.visible = any;
    if (any) {
      this.swirlPts.geometry.attributes.position.needsUpdate = true;
      this.swirlPts.geometry.attributes.color.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- strike
  /** Contact at `pos` (ball centre), shot direction `dir` (unit Vector3); camPos: rings face the camera. */
  strike(pos, dir, camPos = null) {
    const n = camPos ? new THREE.Vector3().subVectors(camPos, pos) : dir.clone();
    if (n.lengthSq() < 1e-6) n.copy(dir);
    this.ring(pos, n, { from: 0.2, to: 1.9, dur: 0.38, color: COL.white });
    this.ring(pos, n, { from: 0.2, to: 2.6, dur: 0.55, color: COL.gold, delay: 0.04 });
    this.ring(this._v.copy(pos).addScaledVector(dir, 1.6), dir, { from: 0.15, to: 1.2, dur: 0.45, color: COL.blue, delay: 0.07 });
    this.ring(this._v.copy(pos).addScaledVector(dir, 3.0), dir, { from: 0.1, to: 0.9, dur: 0.45, color: COL.amber, delay: 0.11 });
    // LEGO bricks popping off the contact point (gold, white, Wisła red / blue)
    const palette = ['#ffd23f', '#ffffff', '#d9102e', '#0a3c9c', '#ffb21f'];
    const side = this._v2.crossVectors(dir, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    for (let i = 0; i < 26; i++) {
      const v = new THREE.Vector3()
        .addScaledVector(dir, -1 + Math.random() * 3)
        .addScaledVector(side, (Math.random() - 0.5) * 5);
      v.y = 1 + Math.random() * 4;
      this._c.set(palette[i % palette.length]);
      this.bricks.spawn(pos, v, 0.08 + Math.random() * 0.08, this._c, { life: 3 + Math.random(), spin: 22 });
    }
  }

  /** Ground ring where the striker lands. */
  landing(x, z) {
    this.ring(this._v.set(x, 0.06, z), UP, { from: 0.3, to: 4.5, dur: 0.6, color: COL.gold });
  }

  // ---------------------------------------------------------------- camera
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
   * @param {number} realDt  wall-clock step (camera, glow, marker)
   * @param {number} fxDt    slow-mo step for physical particles
   * @param {THREE.Vector3|null} ballPos
   */
  update(realDt, fxDt, ballPos) {
    this.time += realDt;
    this._updateMarker(realDt);
    this._updateBall(realDt, ballPos);
    this._updateTrail(realDt, ballPos);
    this._updateRings(Math.max(fxDt, realDt * 0.35));
    this._updateSwirl(Math.max(fxDt, realDt * 0.5));
    this.bricks.update(Math.max(fxDt, realDt * 0.15));
    this._updateCamera(realDt);
  }

  /** Everything off (cancel / after the sequence). */
  clear() {
    this.showMarker(false);
    this.markerOn = 0;
    this.marker.visible = false;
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
    for (const s of this.swirl) s.life = 0;
    this.swirlAmount = 0;
    this.swirlPts.visible = false;
    for (const s of [this.auraOuter, this.auraMid, this.auraCore]) s.visible = false;
    this.bricks.clear();
    this.shakeAmp = 0;
  }

  dispose() {
    this.clear();
    this.bricks.dispose();
    this.ribbons.forEach((r) => r.dispose());
    this.root.traverse((o) => {
      if (o.isMesh || o.isSprite || o.isPoints) {
        if (o.geometry && !o.isSprite && o.geometry !== this.ringGeo) o.geometry.dispose?.();
        o.material?.dispose?.();
      }
    });
    this.ringGeo.dispose();
    this.brickGeo.dispose();
    this.debrisMat.dispose();
    this.glowTex.dispose();
    this.parent.remove(this.root);
  }
}
