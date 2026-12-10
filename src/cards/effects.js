// WISŁA CARDS: copied unchanged from the wislacards repo (app/src/effects.js); keep the two in step.
import * as THREE from 'three';
import { backgroundShader, burstShader, flashShader, sparkShader } from './shaders.js';

const fullscreenTriangle = () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return geometry;
};

export function makeBackground(stadium) {
  const material = new THREE.ShaderMaterial({
    ...backgroundShader,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uStadium: { value: stadium },
      uStadiumSize: { value: new THREE.Vector2(stadium.image.width, stadium.image.height) },
      uAspect: { value: 1 }, uGlow: { value: 0 }, uGold: { value: 0 }, uDim: { value: 0 }, uSilver: { value: 0 },
      uParallax: { value: new THREE.Vector2() },
    },
  });
  const mesh = new THREE.Mesh(fullscreenTriangle(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

export function makeBurst() {
  const material = new THREE.ShaderMaterial({
    ...burstShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uRays: { value: 0 }, uRing: { value: -1 }, uRare: { value: 0 }, uSilver: { value: 0 } },
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.position.z = -1.2;
  mesh.renderOrder = -5;
  return mesh;
}

export function makeFlash() {
  const material = new THREE.ShaderMaterial({
    ...flashShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uFlash: { value: 0 }, uSilver: { value: 0 } },
  });
  const mesh = new THREE.Mesh(fullscreenTriangle(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;
  mesh.visible = false;
  return mesh;
}

const random = (a, b) => a + Math.random() * (b - a);

// A fixed pool of glowing particles. Their paths are computed on the GPU, so a burst costs nothing per frame.
export class Sparks {
  constructor(count = 900) {
    this.count = count;
    this.next = 0;
    this.time = 0;
    this.start = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.velocity = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.meta = new THREE.BufferAttribute(new Float32Array(count * 4).fill(-99), 4);
    this.gravity = new THREE.BufferAttribute(new Float32Array(count), 1);
    for (const a of [this.start, this.velocity, this.meta, this.gravity]) a.setUsage(THREE.DynamicDrawUsage);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.start); // only there because three.js needs one to size the draw
    geometry.setAttribute('aStart', this.start);
    geometry.setAttribute('aVelocity', this.velocity);
    geometry.setAttribute('aMeta', this.meta);
    geometry.setAttribute('aGravity', this.gravity);

    this.material = new THREE.ShaderMaterial({
      ...sparkShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uSilver: { value: 0 } },
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  spawn(x, y, z, vx, vy, vz, { life = 1, size = .1, drag = 1.6, gravity = 1 } = {}) {
    const i = this.next;
    this.next = (i + 1) % this.count;
    this.start.setXYZ(i, x, y, z);
    this.velocity.setXYZ(i, vx, vy, vz);
    this.meta.setXYZW(i, this.time, life * random(.65, 1.2), size * random(.55, 1.3), drag);
    this.gravity.setX(i, gravity);
    this.dirty = true;
  }

  // Every direction, flattened a little towards the screen plane.
  burst(x, y, z, n, { speed = 6, life = 1.1, size = .12, gravity = 1.6 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = random(0, Math.PI * 2), s = speed * random(.25, 1);
      this.spawn(x, y, z, Math.cos(a) * s, Math.sin(a) * s, random(-.3, .9) * s * .4, { life, size, gravity, drag: 1.9 });
    }
  }

  // Upwards from a line, as out of the torn pack.
  fountain(x, y, z, width, n, { speed = 6, life = 1.3, size = .1 } = {}) {
    for (let i = 0; i < n; i++) {
      const s = speed * random(.3, 1);
      this.spawn(x + random(-width / 2, width / 2), y, z, random(-.34, .34) * s, s, random(-.1, .5) * s, { life, size, gravity: 2.4, drag: 1.3 });
    }
  }

  // Slow dust hanging in the air: gold, or silver while a Silver card is out.
  dust(worldW, worldH) {
    this.spawn(random(-worldW / 2, worldW / 2), random(-worldH / 2, worldH / 2), random(-2.5, 1.5),
      random(-.1, .1), random(.03, .16), 0, { life: 6, size: .05, drag: .1, gravity: 0 });
  }

  rain(worldW, worldH, n) {
    for (let i = 0; i < n; i++) {
      this.spawn(random(-worldW / 2, worldW / 2), worldH / 2 + random(0, 1.6), random(-1.2, 1.4),
        random(-.2, .2), random(-3, -1.4), 0, { life: 2.8, size: .085, drag: .35, gravity: .35 });
    }
  }

  update(dt) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    if (this.dirty) {
      for (const a of [this.start, this.velocity, this.meta, this.gravity]) a.needsUpdate = true;
      this.dirty = false;
    }
  }
}

// The random facet directions behind the foil's glints.
export function makeNoiseTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 256;
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
