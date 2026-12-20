// Stadium pyro: three match-day effects, all CPU-simulated billboards in two instanced pools.
//
//   co2Jets(endSign)      a Wisła goal: three cryo / CO2 cannons behind the goal that was scored into
//                         fire white cone-shaped plumes straight up (three bursts, ~4.5 s)
//   setFireworks(on)      pre-match intro: rockets + spark fountains off the roof crown, bursts in
//                         red / white / blue / gold over the bowl (intro switches it on and off)
//   smokeFlares(side)     after the first kick of the match: a wall of coloured smoke flares along the
//                         whole front of the long stand opposite the match cameras: blue - white - red
//                         from left to right as the camera sees it. They go off at once like the CO2
//                         cannons (a fast coloured blast straight up), then keep burning as slow columns
//   bengals(points)       Twierdza Reymonta intro (introTifo.js): red hand flares held up round the Młyn,
//                         lit one by one at random, each a fierce red-white head with a big red halo,
//                         sparks and a pink-red smoke column; heat() says how much of the stand they light
//
// Pools: 'glow' (additive, sparks / stars / flare cores, velocity-stretched streaks) and 'smoke'
// (alpha-blended puffs from a small procedural atlas, sorted back to front). Nothing here touches the
// match: presentation only, the group lives in the scene root so it also shows in the intro (draft mode).
import * as THREE from 'three';

const PITCH_HALF_X = 31.6;
// Cannons behind each goal: between the LED boards (x ±33.9) and the end stand (x ±36)
const CO2 = Object.freeze({
  X: 35.0,
  Z: [-7.5, 0, 7.5],
  Y: 0.35,
  // [start, end] seconds of each burst after the goal
  BURSTS: [
    [0.15, 1.55],
    [2.05, 2.95],
    [3.45, 4.75],
  ],
  RATE: 120, // puffs per second per cannon while firing
});
// Along the long side: right behind the LED boards (|z| ≈ 22.1), on the apron before the stand (|z| ≈ 24)
const FLARES = Object.freeze({
  Z: 22.75,
  Y: 0.55,
  X0: -32.4,
  X1: 32.4,
  COUNT: 29, // flares along the boards
  RATE: 3.6, // smoke puffs per second per flare
  DUR: 6.0, // burn time
  RAMP: 0.25,
  // the opening blast: every flare fires a fast coloured jet straight up at once
  BLAST: 0.85, // seconds
  BLAST_RATE: 24, // puffs per second per flare while blasting
});
// Roof crown: the long-side roofs (y ≈ 22.4) span |z| 24…45; the end stands top out at y ≈ 21 at |x| ≈ 57
const CROWN_Y = 22.6;

const COLORS = {
  red: new THREE.Color(1.0, 0.16, 0.14),
  white: new THREE.Color(1.0, 0.97, 0.92),
  blue: new THREE.Color(0.2, 0.42, 1.0),
  gold: new THREE.Color(1.0, 0.72, 0.32),
};
const SMOKE_TINT = {
  blue: new THREE.Color(0.1, 0.27, 0.92),
  white: new THREE.Color(0.93, 0.94, 0.96),
  red: new THREE.Color(0.95, 0.17, 0.16),
  bengal: new THREE.Color(0.92, 0.42, 0.44), // the pink-red smoke of a red hand flare
};
// Hand flares (bengals): burn time, halo size, smoke puffs per second
const BENGALS = Object.freeze({ DUR: 24, HALO: 5.2, CORE_RATE: 50, HALO_RATE: 12, SMOKE_RATE: 5 });

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iVel;
attribute vec4 iColor;
attribute vec3 iMisc; // size, rotation, atlas cell
varying vec3 vSourcePos;
varying vec2 vUv;
varying vec4 vColor;
varying float vCell;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  vSourcePos = iPos;
  vec2 corner = position.xy;
  float size = iMisc.x;
  vec2 vv = (modelViewMatrix * vec4(iVel, 0.0)).xy;
  float len = length(vv);
  vec2 offs;
  if (len > 0.02) {
    // a streak: stretched along the screen-space velocity, the head at the particle
    vec2 dir = vv / len;
    vec2 perp = vec2(-dir.y, dir.x);
    offs = dir * (corner.x * (size + len) - 0.5 * len) + perp * corner.y * size;
  } else {
    float c = cos(iMisc.y), s = sin(iMisc.y);
    offs = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
  }
  mv.xy += offs;
  gl_Position = projectionMatrix * mv;
  vUv = corner + 0.5;
  vColor = iColor;
  vCell = iMisc.z;
}
`;

const GLOW_FRAG = /* glsl */ `
uniform float uGain;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  // a hot white-ish core in a thin coloured halo: crisp sparks, the bloom adds the glow
  float halo = exp(-d2 * 6.0) * 0.75;
  float core = exp(-d2 * 34.0);
  vec3 c = vColor.rgb * (halo + core * 0.9) + vec3(1.0, 0.96, 0.9) * core * 0.22;
  gl_FragColor = vec4(c * vColor.a * uGain, 1.0);
}
`;

const SMOKE_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uFlareLight;
varying vec3 vSourcePos;
varying vec2 vUv;
varying vec4 vColor;
varying float vCell;
void main() {
  vec2 cell = vec2(mod(vCell, 2.0), floor(vCell / 2.0));
  vec4 t = texture2D(uMap, (vUv + cell) * 0.5);
  float a = t.a * vColor.a;
  if (a < 0.004) discard;
  // denser cores read a little darker (self-shadowed), wisps lighter
  vec3 c = vColor.rgb * mix(1.08, 0.72, t.r);
  vec3 delta = vSourcePos - uFlareLight.xyz;
  c += vec3(1.0, 0.135, 0.032) * uFlareLight.w * exp(-0.02 * dot(delta, delta));
  gl_FragColor = vec4(c, a);
}
`;

// 2x2 atlas of soft cloud puffs (alpha = density, red = depth for the shading)
function makePuffAtlas() {
  const N = 128;
  const canvas = document.createElement('canvas');
  canvas.width = N * 2;
  canvas.height = N * 2;
  const ctx = canvas.getContext('2d');
  let seed = 0x2f6e2b1;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 100000) / 100000;
  };
  const img = ctx.createImageData(N * 2, N * 2);
  for (let cell = 0; cell < 4; cell++) {
    const ox = (cell % 2) * N;
    const oy = Math.floor(cell / 2) * N;
    const blobs = [];
    for (let i = 0; i < 9; i++) {
      const ang = rnd() * Math.PI * 2;
      const r = rnd() * 0.32;
      blobs.push([0.5 + Math.cos(ang) * r, 0.5 + Math.sin(ang) * r, 0.16 + rnd() * 0.16]);
    }
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = (x + 0.5) / N;
        const v = (y + 0.5) / N;
        let d = 0;
        for (const [bx, by, br] of blobs) {
          const q = ((u - bx) ** 2 + (v - by) ** 2) / (br * br);
          d += Math.exp(-q * 1.6);
        }
        // cheap value noise for a broken edge
        const n = Math.sin(u * 37.1 + cell * 3.1) * Math.sin(v * 29.7 - cell) * 0.5 + Math.sin((u + v) * 61.3 + cell) * 0.25;
        const edge = Math.max(0, 1 - (((u - 0.5) ** 2 + (v - 0.5) ** 2) / 0.25) ** 2);
        const dens = Math.min(1, Math.max(0, d * 0.55 + n * 0.18 - 0.08)) * edge;
        const k = ((oy + y) * N * 2 + ox + x) * 4;
        img.data[k] = Math.round(Math.min(1, d * 0.4) * 255);
        img.data[k + 1] = 0;
        img.data[k + 2] = 0;
        img.data[k + 3] = Math.round(dens * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// ---------------------------------------------------------------------------
// Particle pool (struct of arrays, compacted into instance buffers every frame)
// ---------------------------------------------------------------------------
class Pool {
  constructor(name, cap, material, { sort = false } = {}) {
    this.cap = cap;
    this.sort = sort;
    this.n = 0; // live particles (always packed at the front)
    const f = (k) => new Float32Array(cap * k);
    this.p = f(3);
    this.v = f(3);
    this.c = f(3);
    this.age = f(1);
    this.life = f(1);
    this.s0 = f(1);
    this.s1 = f(1);
    this.a0 = f(1);
    this.rot = f(1);
    this.rotV = f(1);
    this.drag = f(1);
    this.grav = f(1);
    this.stretch = f(1);
    this.fadeIn = f(1);
    this.flicker = f(1);
    this.cell = f(1);
    this.trail = f(1); // seconds between trail sparks (0 = none)
    this.trailT = f(1);

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iVel = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iMisc = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPos);
    geo.setAttribute('iVel', this.iVel);
    geo.setAttribute('iColor', this.iColor);
    geo.setAttribute('iMisc', this.iMisc);
    geo.instanceCount = 0;
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this._order = new Uint16Array(cap);
    this._dist = new Float32Array(cap);
  }

  /** o: { x,y,z, vx,vy,vz, life, s0, s1, a, color, drag, grav, rot, rotV, stretch, fadeIn, flicker, trail } */
  spawn(o) {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    const i3 = i * 3;
    this.p[i3] = o.x;
    this.p[i3 + 1] = o.y;
    this.p[i3 + 2] = o.z;
    this.v[i3] = o.vx || 0;
    this.v[i3 + 1] = o.vy || 0;
    this.v[i3 + 2] = o.vz || 0;
    this.c[i3] = o.color.r;
    this.c[i3 + 1] = o.color.g;
    this.c[i3 + 2] = o.color.b;
    this.age[i] = 0;
    this.life[i] = o.life;
    this.s0[i] = o.s0;
    this.s1[i] = o.s1 ?? o.s0;
    this.a0[i] = o.a ?? 1;
    this.rot[i] = o.rot ?? Math.random() * 6.283;
    this.rotV[i] = o.rotV ?? 0;
    this.drag[i] = o.drag ?? 0;
    this.grav[i] = o.grav ?? 0;
    this.stretch[i] = o.stretch ?? 0;
    this.fadeIn[i] = o.fadeIn ?? 0;
    this.flicker[i] = o.flicker ?? 0;
    this.cell[i] = (Math.random() * 4) | 0;
    this.trail[i] = o.trail ?? 0;
    this.trailT[i] = 0;
    return i;
  }

  _kill(i) {
    const j = --this.n;
    if (i === j) return;
    const i3 = i * 3;
    const j3 = j * 3;
    for (const a of [this.p, this.v, this.c]) {
      a[i3] = a[j3];
      a[i3 + 1] = a[j3 + 1];
      a[i3 + 2] = a[j3 + 2];
    }
    for (const a of [this.age, this.life, this.s0, this.s1, this.a0, this.rot, this.rotV, this.drag, this.grav, this.stretch, this.fadeIn, this.flicker, this.cell, this.trail, this.trailT]) a[i] = a[j];
  }

  clear() {
    this.n = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  /** Integrate; onTrail(i) is called for particles whose trail timer fired. */
  step(dt, wind, onTrail) {
    const p = this.p;
    const v = this.v;
    for (let i = this.n - 1; i >= 0; i--) {
      const age = (this.age[i] += dt);
      if (age >= this.life[i]) {
        this._kill(i);
        continue;
      }
      const i3 = i * 3;
      const k = Math.exp(-this.drag[i] * dt);
      v[i3] = v[i3] * k + wind.x * dt * this.drag[i] * 0.5;
      v[i3 + 1] = v[i3 + 1] * k + this.grav[i] * dt;
      v[i3 + 2] = v[i3 + 2] * k + wind.z * dt * this.drag[i] * 0.5;
      p[i3] += v[i3] * dt;
      p[i3 + 1] += v[i3 + 1] * dt;
      p[i3 + 2] += v[i3 + 2] * dt;
      this.rot[i] += this.rotV[i] * dt;
      if (this.trail[i] > 0 && onTrail) {
        this.trailT[i] += dt;
        while (this.trailT[i] >= this.trail[i]) {
          this.trailT[i] -= this.trail[i];
          onTrail(this, i);
        }
      }
    }
  }

  upload(camPos, t) {
    const n = this.n;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    const order = this._order;
    for (let i = 0; i < n; i++) order[i] = i;
    if (this.sort) {
      const d = this._dist;
      for (let i = 0; i < n; i++) {
        const dx = this.p[i * 3] - camPos.x;
        const dy = this.p[i * 3 + 1] - camPos.y;
        const dz = this.p[i * 3 + 2] - camPos.z;
        d[i] = dx * dx + dy * dy + dz * dz;
      }
      const sub = order.subarray(0, n);
      sub.sort((a, b) => d[b] - d[a]);
    }
    const P = this.iPos.array;
    const V = this.iVel.array;
    const C = this.iColor.array;
    const M = this.iMisc.array;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const i3 = i * 3;
      const u = this.age[i] / this.life[i];
      const grow = 1 - (1 - u) * (1 - u);
      const size = this.s0[i] + (this.s1[i] - this.s0[i]) * grow;
      let a = this.a0[i] * (1 - u) * (1 - u * 0.35);
      const fi = this.fadeIn[i];
      if (fi > 0 && u < fi) a *= u / fi;
      const fl = this.flicker[i];
      if (fl > 0 && u > 0.45) a *= 1 - fl + fl * (0.5 + 0.5 * Math.sin(t * 61 + i * 2.7) * Math.sin(t * 23 + i));
      P[k * 3] = this.p[i3];
      P[k * 3 + 1] = this.p[i3 + 1];
      P[k * 3 + 2] = this.p[i3 + 2];
      const st = this.stretch[i];
      V[k * 3] = this.v[i3] * st;
      V[k * 3 + 1] = this.v[i3 + 1] * st;
      V[k * 3 + 2] = this.v[i3 + 2] * st;
      C[k * 4] = this.c[i3];
      C[k * 4 + 1] = this.c[i3 + 1];
      C[k * 4 + 2] = this.c[i3 + 2];
      C[k * 4 + 3] = a;
      M[k * 3] = size;
      M[k * 3 + 1] = this.rot[i];
      M[k * 3 + 2] = this.cell[i];
    }
    for (const attr of [this.iPos, this.iVel, this.iColor, this.iMisc]) {
      attr.clearUpdateRanges?.();
      attr.addUpdateRange?.(0, n * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  dispose() {
    this.geo.dispose();
  }
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// ---------------------------------------------------------------------------
export class StadiumPyro {
  /**
   * @param {{ getQuality?: () => string }} opts
   */
  constructor({ getQuality = null } = {}) {
    this.getQuality = getQuality;
    this.group = new THREE.Group();
    this.group.name = 'StadiumPyro';
    this.puffTex = makePuffAtlas();

    this.glowMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: { uGain: { value: 2.4 } }, // over 1: the bloom catches the stars
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.smokeMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SMOKE_FRAG,
      uniforms: { uMap: { value: this.puffTex }, uFlareLight: { value: new THREE.Vector4(0, 0, 0, 0) } },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      fog: false,
    });
    this.smoke = new Pool('PyroSmoke', 1400, this.smokeMat, { sort: true });
    this.glow = new Pool('PyroGlow', 5000, this.glowMat);
    this.smoke.mesh.renderOrder = 4;
    this.glow.mesh.renderOrder = 5; // sparks over the smoke they burn in
    this.group.add(this.smoke.mesh, this.glow.mesh);

    this.t = 0;
    this.wind = new THREE.Vector3(0.6, 0, 0.35);
    this.jets = []; // active CO2 shows: { x, t }
    this.flares = null; // { z, t, emitAcc }
    this.bengalList = null; // { t, list } (bengals)
    this.rockets = [];
    this.fireworksOn = false;
    this._nextRocket = 0;
    this._gerbAcc = 0;
    this._camPos = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._cam = null;
    this._trail = (pool, i) => this._emitTrail(pool, i);
  }

  _low() {
    const q = typeof this.getQuality === 'function' ? this.getQuality() : 'high';
    return q === 'low' || q === 'lite' || q === 'off';
  }

  // -------------------------------------------------------------------------
  // CO2 cannons
  // -------------------------------------------------------------------------
  /** A Wisła goal: the three cannons behind the goal at x = endSign · goal line fire. */
  co2Jets(endSign) {
    const s = Math.sign(endSign) || 1;
    this.jets = this.jets.filter((j) => j.x !== s * CO2.X);
    this.jets.push({ x: s * CO2.X, t: 0, acc: [0, 0, 0] });
  }

  _updateJets(dt) {
    const low = this._low();
    const rate = CO2.RATE * (low ? 0.5 : 1);
    for (let k = this.jets.length - 1; k >= 0; k--) {
      const j = this.jets[k];
      j.t += dt;
      const last = CO2.BURSTS[CO2.BURSTS.length - 1][1];
      if (j.t > last) {
        this.jets.splice(k, 1);
        continue;
      }
      const burst = CO2.BURSTS.find(([a, b]) => j.t >= a && j.t <= b);
      if (!burst) continue;
      const bt = j.t - burst[0];
      const bLen = burst[1] - burst[0];
      // full pressure at once, a short sputter at the valve close
      const pressure = bt < 0.08 ? 0.75 + bt * 3 : bLen - bt < 0.18 ? 0.55 + (bLen - bt) * 2.5 : 1;
      CO2.Z.forEach((z, ci) => {
        j.acc[ci] += dt * rate;
        while (j.acc[ci] >= 1) {
          j.acc[ci] -= 1;
          this._co2Puff(j.x, z, pressure, bt < 0.12);
        }
      });
    }
  }

  _co2Puff(x, z, pressure, kick) {
    // narrow cone: ~7° half angle, slight lean away from the pitch so the plume stands clear of the net
    const ang = Math.random() * Math.PI * 2;
    const spread = Math.sqrt(Math.random()) * 0.17;
    const speed = rand(30, 38) * pressure;
    const lean = Math.sign(x) * 0.03;
    this.smoke.spawn({
      x: x + rand(-0.12, 0.12),
      y: CO2.Y,
      z: z + rand(-0.12, 0.12),
      vx: (Math.cos(ang) * spread + lean) * speed,
      vy: speed,
      vz: Math.sin(ang) * spread * speed,
      life: rand(1.05, 1.6),
      s0: 0.3,
      s1: rand(5.0, 7.2),
      a: kick ? 0.95 : 0.8,
      color: COLORS.white,
      drag: 2.3,
      grav: 2.0,
      rotV: rand(-0.8, 0.8),
      fadeIn: 0.03,
    });
    // ground billow where the cold gas rolls off the nozzle
    if (Math.random() < 0.12) {
      const a2 = Math.random() * Math.PI * 2;
      this.smoke.spawn({
        x,
        y: CO2.Y + 0.3,
        z,
        vx: Math.cos(a2) * rand(2, 4),
        vy: rand(0.3, 1.2),
        vz: Math.sin(a2) * rand(2, 4),
        life: rand(1.4, 2.2),
        s0: 1.0,
        s1: rand(3.0, 4.2),
        a: 0.45,
        color: COLORS.white,
        drag: 1.4,
        grav: 0.4,
        rotV: rand(-0.4, 0.4),
        fadeIn: 0.1,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Smoke flares
  // -------------------------------------------------------------------------
  /** Light the flares along the long stand on side sign(sideZ) (the one opposite the match cameras). */
  smokeFlares(sideZ) {
    const s = Math.sign(sideZ) || 1;
    const n = FLARES.COUNT;
    const list = [];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const x = FLARES.X0 + (FLARES.X1 - FLARES.X0) * u + rand(-0.35, 0.35);
      list.push({ x, z: s * (FLARES.Z + rand(-0.15, 0.6)), y: FLARES.Y + rand(-0.1, 0.25), acc: Math.random(), bAcc: Math.random(), delay: rand(0, 0.06) });
    }
    this.flares = { s, t: 0, list };
  }

  /** Blue - white - red from left to right as seen from the camera at z = -s · ∞ (looking toward s). */
  _flareTone(x, s) {
    // camera looking toward +Z (s = +1): screen-right is -X, so blue (left) sits at +X
    const u = (x * s - FLARES.X0) / (FLARES.X1 - FLARES.X0); // 0 = screen right … 1 = screen left
    return u > 2 / 3 ? 'blue' : u > 1 / 3 ? 'white' : 'red';
  }

  _updateFlares(dt) {
    const f = this.flares;
    if (!f) return;
    f.t += dt;
    if (f.t > FLARES.DUR + 7) {
      this.flares = null;
      return;
    }
    const low = this._low();
    const rate = FLARES.RATE * (low ? 0.55 : 1);
    const wall = Math.min(1, f.t / FLARES.RAMP) * (f.t > FLARES.DUR ? Math.max(0, 1 - (f.t - FLARES.DUR) / 1.5) : 1);
    if (wall <= 0) return;
    for (const fl of f.list) {
      const lt = f.t - fl.delay;
      if (lt < 0) continue;
      const tone = this._flareTone(fl.x, f.s);
      const tint = SMOKE_TINT[tone];
      if (lt < FLARES.BLAST) {
        // full pressure at once, easing off at the end of the blast
        const pressure = lt < 0.06 ? 0.8 + lt * 3 : 1 - Math.max(0, lt - FLARES.BLAST * 0.6) / FLARES.BLAST;
        fl.bAcc += dt * FLARES.BLAST_RATE * (low ? 0.5 : 1);
        while (fl.bAcc >= 1) {
          fl.bAcc -= 1;
          this._flareBlastPuff(fl, f.s, tint, pressure, lt < 0.1);
        }
      }
      fl.acc += dt * rate * wall;
      while (fl.acc >= 1) {
        fl.acc -= 1;
        // dense column off the flare: rises, swells and leans back over the stand
        this.smoke.spawn({
          x: fl.x + rand(-0.3, 0.3),
          y: fl.y + rand(0, 0.4),
          z: fl.z,
          vx: rand(-0.7, 0.7),
          vy: rand(2.4, 3.8),
          vz: f.s * rand(0.2, 1.1),
          life: rand(3.8, 5.5),
          s0: rand(1.0, 1.6),
          s1: rand(6.5, 9.0),
          a: rand(0.62, 0.8),
          color: tint,
          drag: 0.45,
          grav: 0.55,
          rotV: rand(-0.25, 0.25),
          fadeIn: 0.06,
        });
      }
      // the burning head: a fierce flickering core in the smoke's colour
      if (lt < FLARES.DUR && Math.random() < dt * (low ? 18 : 34)) {
        const c = tone === 'white' ? COLORS.white : tone === 'blue' ? COLORS.blue : COLORS.red;
        this.glow.spawn({
          x: fl.x + rand(-0.12, 0.12),
          y: fl.y + rand(0, 0.25),
          z: fl.z,
          vx: rand(-1.2, 1.2),
          vy: rand(0.5, 2.5),
          vz: rand(-0.6, 0.6),
          life: rand(0.12, 0.28),
          s0: rand(0.55, 0.85),
          s1: 0.2,
          a: 1.2,
          color: c,
          drag: 1,
          grav: -3,
        });
      }
    }
  }

  /** One puff of a flare's opening blast: a narrow coloured jet shooting up like the CO2 plumes. */
  _flareBlastPuff(fl, s, tint, pressure, kick) {
    const ang = Math.random() * Math.PI * 2;
    const spread = Math.sqrt(Math.random()) * 0.16;
    const speed = rand(24, 32) * pressure;
    this.smoke.spawn({
      x: fl.x + rand(-0.15, 0.15),
      y: fl.y,
      z: fl.z + rand(-0.15, 0.15),
      vx: Math.cos(ang) * spread * speed,
      vy: speed,
      vz: (Math.sin(ang) * spread + s * 0.05) * speed, // a slight lean back over the stand
      life: rand(1.2, 1.8),
      s0: 0.4,
      s1: rand(4.2, 6.0),
      a: kick ? 0.95 : 0.82,
      color: tint,
      drag: 2.3,
      grav: 2.0,
      rotV: rand(-0.8, 0.8),
      fadeIn: 0.03,
    });
  }

  // -------------------------------------------------------------------------
  // Hand flares (race) round the Młyn: Twierdza Reymonta intro (introTifo.js)
  // -------------------------------------------------------------------------
  /**
   * Light red hand flares at the given points ({ x, y, z, delay } world units, delay in s); each burns
   * BENGALS.DUR seconds. Replaces any still burning.
   */
  bengals(points) {
    const list = (points || []).map((p) => ({ x: p.x, y: p.y, z: p.z, delay: Math.max(0, p.delay || 0), acc: Math.random(), hAcc: Math.random(), cAcc: Math.random(), flick: Math.random() * 10 }));
    // many flares share the smoke pool with the fireworks: fewer, bigger puffs each past ~26 of them
    const smokeK = Math.min(1, 26 / Math.max(1, list.length));
    this.bengalList = list.length ? { t: 0, list, smokeK } : null;
  }

  clearBengals() {
    this.bengalList = null;
  }

  /** 0..~1: how much the burning flares light their surroundings now (flickers; 0 when none burn). */
  heat() {
    const b = this.bengalList;
    if (!b) return 0;
    let n = 0;
    for (const fl of b.list) {
      const lt = b.t - fl.delay;
      if (lt <= 0 || lt > BENGALS.DUR + 1) continue;
      n += Math.min(1, lt / 0.4) * (lt > BENGALS.DUR ? 1 - (lt - BENGALS.DUR) : 1);
    }
    const k = Math.min(1, n / Math.max(1, b.list.length * 0.6));
    return k * (0.86 + 0.14 * Math.sin(b.t * 23) * Math.sin(b.t * 7.3 + 1));
  }

  _updateBengals(dt) {
    const b = this.bengalList;
    if (!b) return;
    b.t += dt;
    if (b.t > BENGALS.DUR + 8 + Math.max(...b.list.map((f) => f.delay))) {
      this.bengalList = null;
      return;
    }
    const low = this._low();
    for (const fl of b.list) {
      const lt = b.t - fl.delay;
      if (lt < 0 || lt > BENGALS.DUR) continue;
      const ramp = Math.min(1, lt / 0.35);
      // held up in a hand: it sways a little
      const x = fl.x + Math.sin(lt * 1.3 + fl.flick) * 0.1;
      const y = fl.y + Math.sin(lt * 2.1 + fl.flick * 2) * 0.12;
      const z = fl.z + Math.sin(lt * 1.7 + fl.flick * 3) * 0.16;
      // the burning head: a white-hot core in a red flame, flickering
      fl.cAcc += dt * BENGALS.CORE_RATE * (low ? 0.55 : 1);
      while (fl.cAcc >= 1) {
        fl.cAcc -= 1;
        const hot = Math.random() < 0.4;
        this.glow.spawn({
          x: x + rand(-0.08, 0.08),
          y: y + rand(0, 0.18),
          z: z + rand(-0.08, 0.08),
          vx: rand(-0.4, 0.4),
          vy: rand(0.4, 1.6),
          vz: rand(-0.4, 0.4),
          life: rand(0.12, 0.26),
          s0: rand(0.9, 1.5) * ramp,
          s1: 0.35,
          a: 1.5,
          color: hot ? COLORS.white : COLORS.red,
          drag: 1,
          grav: -2,
        });
      }
      // the halo: the red light the flare throws on the fans round it
      fl.hAcc += dt * BENGALS.HALO_RATE * (low ? 0.55 : 1);
      while (fl.hAcc >= 1) {
        fl.hAcc -= 1;
        this.glow.spawn({
          x,
          y: y + 0.2,
          z,
          vx: 0,
          vy: 0.2,
          vz: 0,
          life: rand(0.18, 0.3),
          s0: rand(BENGALS.HALO * 0.8, BENGALS.HALO * 1.1) * ramp,
          s1: BENGALS.HALO * 0.9,
          a: rand(0.4, 0.55),
          color: COLORS.red,
          drag: 1,
          grav: 0,
        });
      }
      // sparks spitting off it
      if (!low && Math.random() < dt * 14) {
        this.glow.spawn({
          x,
          y: y + 0.15,
          z,
          vx: rand(-2.2, 2.2),
          vy: rand(1.5, 4),
          vz: rand(-2.2, 2.2),
          life: rand(0.35, 0.7),
          s0: 0.12,
          s1: 0.05,
          a: 1.1,
          color: COLORS.gold,
          drag: 0.6,
          grav: 6,
        });
      }
      // a pink-red smoke column, leaning back over the stand
      fl.acc += dt * BENGALS.SMOKE_RATE * (low ? 0.5 : 1) * ramp * b.smokeK;
      while (fl.acc >= 1) {
        fl.acc -= 1;
        this.smoke.spawn({
          x: x + rand(-0.2, 0.2),
          y: y + rand(0.2, 0.5),
          z: z + rand(-0.2, 0.2),
          vx: rand(0.3, 1.1), // back over the Młyn (+x)
          vy: rand(1.6, 2.6),
          vz: rand(-0.5, 0.5),
          life: rand(3.4, 5),
          s0: rand(0.8, 1.2),
          s1: rand(4.5, 6.5) * (1 + (1 - b.smokeK) * 0.6),
          a: rand(0.38, 0.52),
          color: SMOKE_TINT.bengal,
          drag: 0.5,
          grav: 0.35,
          rotV: rand(-0.3, 0.3),
          fadeIn: 0.1,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Fireworks off the roof crown
  // -------------------------------------------------------------------------
  /**
   * @param {boolean} on
   * @param {{ height?: 'low'|'high' }} [opts] 'low': bursts ~15 over the roof (an aerial camera looking
   *   down at the bowl still has them in frame); 'high': ~30 over it, for cameras that see the sky
   */
  setFireworks(on, { height = 'high' } = {}) {
    this.fireworksOn = Boolean(on);
    this.fireworksHeight = height;
    if (this.fireworksOn) this._nextRocket = Math.min(this._nextRocket, 0.05);
  }

  /** Stop everything at once (the intro was skipped / torn down). */
  clearFireworks() {
    this.fireworksOn = false;
    this.rockets.length = 0;
  }

  _crownPoint() {
    // inner lip of a long-side roof (both sides), or the top of an end stand
    const r = Math.random();
    if (r < 0.8) {
      const sz = Math.random() < 0.5 ? -1 : 1;
      return { x: rand(-54, 54), y: CROWN_Y, z: sz * (r < 0.55 ? rand(25.5, 29) : rand(41, 44.5)) };
    }
    const sx = Math.random() < 0.5 ? -1 : 1;
    return { x: sx * rand(52, 57), y: 21.4, z: rand(-20, 20) };
  }

  /**
   * A launch spot on the crown whose burst lands in the current camera's picture (the show is for the
   * camera: an aerial shot looking down at the bowl sees only a band of sky over the far roof, so the
   * rockets go up from the near roofs there). null if no spot works for this camera.
   */
  _pickLaunch(vy, fuse) {
    const cam = this._cam;
    for (let k = 0; k < 14; k++) {
      const o = this._crownPoint();
      // lean slightly out over the pitch / away from the roof so bursts sit over the bowl
      const lean = new THREE.Vector2(-o.x, -o.z).normalize().multiplyScalar(rand(1.5, 4.5));
      if (!cam) return { o, lean };
      const at = this._v.set(o.x + lean.x * fuse, o.y + vy * fuse - 7 * fuse * fuse, o.z + lean.y * fuse);
      at.project(cam);
      if (at.z < 1 && Math.abs(at.x) < 0.8 && at.y > -0.45 && at.y < 0.72) return { o, lean };
    }
    return null;
  }

  _launchRocket() {
    const low = this.fireworksHeight === 'low';
    const vy = low ? rand(21, 27) : rand(30, 38);
    const fuse = low ? rand(0.75, 1.0) : rand(1.0, 1.35);
    const spot = this._pickLaunch(vy, fuse);
    if (!spot) return;
    const { o, lean: toward } = spot;
    const type = pick(['peony', 'peony', 'peony', 'willow', 'ring', 'crackle']);
    const palette = pick([
      ['red', 'white'],
      ['blue', 'white'],
      ['red'],
      ['white'],
      ['blue'],
      ['red', 'blue', 'white'],
      ['gold'],
    ]);
    this.rockets.push({
      x: o.x,
      y: o.y,
      z: o.z,
      vx: toward.x + rand(-1.5, 1.5),
      vy,
      vz: toward.y + rand(-1.5, 1.5),
      fuse,
      t: 0,
      type,
      palette: type === 'willow' ? ['gold'] : palette,
      trailAcc: 0,
    });
    // muzzle flash on the roof
    for (let i = 0; i < 6; i++) {
      this.glow.spawn({ x: o.x, y: o.y, z: o.z, vx: rand(-4, 4), vy: rand(2, 8), vz: rand(-4, 4), life: rand(0.15, 0.35), s0: 0.9, s1: 0.2, a: 1.4, color: COLORS.gold, drag: 2, grav: -9 });
    }
  }

  _updateRockets(dt) {
    const low = this._low();
    if (this.fireworksOn) {
      this._nextRocket -= dt;
      if (this._nextRocket <= 0) {
        this._launchRocket();
        // volleys: sometimes two or three go together
        if (Math.random() < 0.35) this._launchRocket();
        if (!low && Math.random() < 0.18) this._launchRocket();
        this._nextRocket = rand(0.22, 0.48) * (low ? 1.7 : 1);
      }
      // spark fountains (gerbs) along the crown
      this._gerbAcc += dt * (low ? 50 : 110);
      while (this._gerbAcc >= 1) {
        this._gerbAcc -= 1;
        this._gerbSpark();
      }
    }
    for (let k = this.rockets.length - 1; k >= 0; k--) {
      const r = this.rockets[k];
      r.t += dt;
      r.vy -= 14 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      r.trailAcc += dt * (low ? 25 : 45);
      while (r.trailAcc >= 1) {
        r.trailAcc -= 1;
        this.glow.spawn({
          x: r.x + rand(-0.08, 0.08),
          y: r.y,
          z: r.z + rand(-0.08, 0.08),
          vx: rand(-0.8, 0.8),
          vy: rand(-3, -1),
          vz: rand(-0.8, 0.8),
          life: rand(0.25, 0.55),
          s0: 0.55,
          s1: 0.12,
          a: 0.9,
          color: COLORS.gold,
          drag: 2.2,
          grav: -5,
          flicker: 0.4,
        });
      }
      if (r.t >= r.fuse) {
        this._burst(r);
        this.rockets.splice(k, 1);
      }
    }
  }

  _gerbSpark() {
    // fixed fountain spots so they read as devices, not random sparks
    if (!this._gerbs) {
      this._gerbs = [];
      for (const sz of [-1, 1]) for (let i = 0; i < 9; i++) this._gerbs.push({ x: -48 + i * 12, y: CROWN_Y, z: sz * 25.6 });
    }
    const g = pick(this._gerbs);
    const ang = Math.random() * Math.PI * 2;
    const spread = Math.random() * 0.2;
    const sp = rand(15, 20);
    this.glow.spawn({
      x: g.x,
      y: g.y,
      z: g.z,
      vx: Math.cos(ang) * spread * sp,
      vy: sp,
      vz: Math.sin(ang) * spread * sp,
      life: rand(0.75, 1.15),
      s0: 0.42,
      s1: 0.18,
      a: 1.0,
      color: Math.random() < 0.7 ? COLORS.gold : COLORS.white,
      drag: 0.9,
      grav: -22,
      stretch: 0.045,
      flicker: 0.5,
    });
  }

  _burst(r) {
    const low = this._low();
    const big = r.type === 'willow' ? 1.0 : rand(0.85, 1.15);
    let n = r.type === 'ring' ? 56 : r.type === 'willow' ? 64 : r.type === 'crackle' ? 70 : 96;
    if (low) n = Math.round(n * 0.55);
    const speed = (r.type === 'willow' ? 13 : 17) * big;
    // ring: stars on a tilted circle
    const ringN = new THREE.Vector3(rand(-0.5, 0.5), 1, rand(-0.5, 0.5)).normalize();
    const ringU = new THREE.Vector3(1, 0, 0).cross(ringN).normalize();
    const ringV = ringN.clone().cross(ringU);
    for (let i = 0; i < n; i++) {
      let dx;
      let dy;
      let dz;
      if (r.type === 'ring') {
        const a = (i / n) * Math.PI * 2;
        dx = ringU.x * Math.cos(a) + ringV.x * Math.sin(a);
        dy = ringU.y * Math.cos(a) + ringV.y * Math.sin(a);
        dz = ringU.z * Math.cos(a) + ringV.z * Math.sin(a);
      } else {
        // even sphere (golden spiral) with a little jitter
        const y = 1 - ((i + 0.5) / n) * 2;
        const rr = Math.sqrt(1 - y * y);
        const th = i * 2.39996;
        dx = Math.cos(th) * rr + rand(-0.06, 0.06);
        dy = y + rand(-0.06, 0.06);
        dz = Math.sin(th) * rr + rand(-0.06, 0.06);
      }
      const sp = speed * rand(0.9, 1.08);
      const color = COLORS[r.palette[i % r.palette.length]];
      this.glow.spawn({
        x: r.x,
        y: r.y,
        z: r.z,
        vx: dx * sp + r.vx * 0.3,
        vy: dy * sp + r.vy * 0.3,
        vz: dz * sp + r.vz * 0.3,
        life: r.type === 'willow' ? rand(2.6, 3.4) : rand(1.5, 2.1),
        s0: r.type === 'willow' ? 0.9 : 1.15,
        s1: 0.4,
        a: 1.35,
        color,
        drag: r.type === 'willow' ? 1.9 : 1.55,
        grav: r.type === 'willow' ? -5.5 : -4.2,
        stretch: 0.05,
        flicker: r.type === 'crackle' ? 0.9 : 0.35,
        trail: low ? 0 : r.type === 'willow' ? 0.07 : r.type === 'peony' ? 0.2 : 0,
      });
    }
    // flash at the heart of the burst
    this.glow.spawn({ x: r.x, y: r.y, z: r.z, life: 0.13, s0: 5.5 * big, s1: 2.5, a: 0.55, color: COLORS[r.palette[0]] });
    // a little powder smoke hanging where it went off, lit by its own colour
    if (!low) {
      const tint = COLORS[r.palette[0]];
      const smokeC = new THREE.Color(0.22, 0.22, 0.26).lerp(tint, 0.25);
      for (let i = 0; i < 4; i++) {
        this.smoke.spawn({
          x: r.x + rand(-1.5, 1.5),
          y: r.y + rand(-1.5, 1.5),
          z: r.z + rand(-1.5, 1.5),
          vx: rand(-0.6, 0.6),
          vy: rand(-0.2, 0.4),
          vz: rand(-0.6, 0.6),
          life: rand(3.5, 5),
          s0: 4,
          s1: 9,
          a: 0.28,
          color: smokeC,
          drag: 0.6,
          grav: 0.1,
          rotV: rand(-0.2, 0.2),
          fadeIn: 0.15,
        });
      }
    }
  }

  _emitTrail(pool, i) {
    const i3 = i * 3;
    const u = pool.age[i] / pool.life[i];
    if (u > 0.85) return;
    this.glow.spawn({
      x: pool.p[i3],
      y: pool.p[i3 + 1],
      z: pool.p[i3 + 2],
      vx: 0,
      vy: -0.6,
      vz: 0,
      life: rand(0.35, 0.7),
      s0: pool.s0[i] * 0.55,
      s1: 0.1,
      a: 0.55 * (1 - u),
      color: COLORS.gold,
      drag: 1,
      grav: -2,
      flicker: 0.6,
    });
  }

  // -------------------------------------------------------------------------
  get active() {
    return this.smoke.n > 0 || this.glow.n > 0 || this.jets.length > 0 || this.flares != null || this.bengalList != null || this.rockets.length > 0 || this.fireworksOn;
  }

  /** Per frame (scene time step, so slow motion slows the pyro too). */
  update(dt, camera) {
    if (!this.active) return;
    const step = Math.min(Math.max(dt || 0, 0), 0.05);
    this.t += step;
    this._cam = camera || null;
    this._updateJets(step);
    this._updateFlares(step);
    this._updateBengals(step);
    this._updateRockets(step);
    this.smoke.step(step, this.wind, null);
    this.glow.step(step, this.wind, this._trail);
    if (camera) camera.getWorldPosition(this._camPos);
    this.smoke.upload(this._camPos, this.t);
    this.glow.upload(this._camPos, this.t);
  }

  /** New match / back to the menu: nothing left burning. */
  reset() {
    this.jets.length = 0;
    this.flares = null;
    this.bengalList = null;
    this.clearFireworks();
    this.smoke.clear();
    this.glow.clear();
  }

  dispose() {
    this.reset();
    this.smoke.dispose();
    this.glow.dispose();
    this.glowMat.dispose();
    this.smokeMat.dispose();
    this.puffTex.dispose();
    this.group.parent?.remove(this.group);
  }
}

export const PYRO_LAYOUT = Object.freeze({ CO2, FLARES, CROWN_Y, PITCH_HALF_X });
