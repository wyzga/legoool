// Light show for strong devices (the 'high' / 'medium' post FX levels): presentation only, nothing here
// touches the match.
//
//   goal(team)      a goal: moving-head beams on the roof edges of the far stand and of both end stands
//                   switch on and sweep the air over the bowl in red, white and blue (~8 s); the
//                   floodlights strobe and swell; bands of red, white and blue light chase each other
//                   round the stands (the stand shader, sectorLamps.js); a storm of camera flashes
//                   runs through the crowd. At night it starts with a blackout beat (DIP_SEC): the
//                   floodlights sag for a split second (cones, lamp heads and the key light), then the show
//                   explodes; goal(team, { night, onBurst }) calls onBurst at that moment (the lens flash)
//   camera flashes  all match long a phone or a camera fires somewhere in the stands; more of them before a
//                   set piece and at the kick-off. Each one is a few HDR pixels for a tenth of a second, so
//                   the lens package (postfx.js) turns it into a small star with a streak
//
// Cost: the beams are 9 additive cones drawn only during a show; the flashes are one Points draw call.
// world.js switches the whole thing off at the first automatic graphics step that drops the scene to the
// low tier (and it is never created there).
import * as THREE from 'three';
import { SECTOR_LAMP_UNIFORMS } from './sectorLamps.js';

export const LIGHT_SHOW = {
  GOAL_SEC: 8,
  BEAM_LENGTH: 74,
  BEAM_RADIUS: 3.4, // at the far end
  BEAM_OPACITY: 0.34,
  BEAM_HDR: 1.7, // colour multiplier: the beam's core reaches the bloom threshold
  HEAD_SIZE: 3.2, // the lamp head's glow (m)
  HEAD_HDR: 7, // above the lens threshold: every head streaks
  COLORS: { red: 0xff2a36, white: 0xf2f6ff, blue: 0x2f66ff },
  // the floodlights during a show: cone gain and lamp-head swell on top of the steady values
  LAMP_STEADY: 1.3, // beam cones of the 10 floodlights on strong devices, all match long
  LAMP_SURGE: 1.25,
  STAND_WASH: 1.1, // strength of the colour bands on the stands and the fans
  FLASH_SLOTS: 160,
  FLASH_SEC: 0.2,
  FLASH_HDR: 11,
  FLASH_SIZE: 1.5, // m across (most of it is the faint star; the hot core is a tenth of that)
  // flashes per second
  RATE_PLAY: 0.9,
  RATE_SET_PIECE: 7,
  RATE_KICKOFF: 9,
  RATE_GOAL: 110, // right after the goal, fading over the show
  DAY_K: 0.12, // share of all of it in daylight (flashes are for the dark)
  // PRZYGASZENIE: at night the floodlights sag for a split second right before the show bursts
  DIP_SEC: 0.36, // blackout beat before the show (scene time)
  DIP_CONE: 0.12, // floodlight cone gain at the bottom of the dip
  DIP_LAMP: -0.75, // lamp-head swell at the bottom (negative: the heads shrink)
  DIP_KEY: 0.4, // key light intensity share at the bottom
};

const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * The goal show's strength t seconds after its burst (0 outside it): it comes up in a third of a second and
 * dies away over its last 1.8 s. The beams and the stands' colour bands follow it, and so do the VIP boxes
 * (skyboxes.js ŻYWE LOŻE, fed by world.js), also on the devices that have no light show.
 */
export function goalShowEnvelope(t) {
  const L = LIGHT_SHOW;
  if (!(t >= 0 && t < L.GOAL_SEC)) return 0;
  return THREE.MathUtils.smoothstep(t, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(t, L.GOAL_SEC - 1.8, L.GOAL_SEC));
}

function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffffff) },
      uOpacity: { value: 0 },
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
        // vUv.y: 1 at the lamp, 0 at the far end. Bright at the head, thinning out along the throw
        float y = clamp(vUv.y, 0.0, 1.0);
        float along = (0.22 + 0.78 * y * y) * smoothstep(0.0, 0.2, y) * smoothstep(1.0, 0.985, y);
        // seen through its middle a cone of haze is thick, at the silhouette thin: a soft-edged shaft
        float edge = abs(dot(normalize(vNormalView), normalize(vViewPos)));
        float alpha = clamp(along * pow(edge, 2.4) * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

function flashMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 600 }, // px per metre at 1 m (set per frame from the camera and the view height)
      uGain: { value: LIGHT_SHOW.FLASH_HDR },
      uLife: { value: LIGHT_SHOW.FLASH_SEC },
      uSize: { value: LIGHT_SHOW.FLASH_SIZE },
    },
    vertexShader: `
      attribute float aT0;
      uniform float uTime;
      uniform float uScale;
      uniform float uLife;
      uniform float uSize;
      varying float vI;
      void main() {
        float age = uTime - aT0;
        // a xenon / LED pop: full at once, gone in a tenth of a second
        vI = age >= 0.0 && age < uLife ? exp(-age * 5.0 / uLife) : 0.0;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = vI > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = clamp(uScale * uSize / max(0.5, -mv.z), 5.0, 72.0);
      }
    `,
    fragmentShader: `
      uniform float uGain;
      varying float vI;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = length(p);
        float core = exp(-r * r * 90.0);
        float halo = exp(-r * 5.5) * 0.05;
        // four-point star: thin horizontal and vertical needles
        float star = (exp(-abs(p.y) * 34.0) * exp(-abs(p.x) * 3.2) + exp(-abs(p.x) * 34.0) * exp(-abs(p.y) * 3.2)) * 0.16;
        float a = (core + halo + star) * vI * smoothstep(1.0, 0.7, r);
        gl_FragColor = vec4(vec3(0.86, 0.93, 1.0) * uGain * a, 1.0);
      }
    `,
  });
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LightShow {
  /**
   * @param {object} o
   * @param {number} o.farSide -1 | 1: the long stand opposite the match cameras (z sign)
   * @param {() => Array<{x: number, bodyY: number, z: number}> | null} o.getSeats the fans the cameras see
   * @param {() => number} o.getViewHeight height in px of the picture the scene is drawn into
   * @param {() => object | null} o.getStadium floodlight cones (coneMat.uniforms.uGain) and lamp heads (lampSurge)
   */
  constructor({ farSide = -1, getSeats = () => null, getViewHeight = () => 720, getStadium = () => null } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'LightShow';
    this.getSeats = getSeats;
    this.getViewHeight = getViewHeight;
    this.getStadium = getStadium;
    this.enabled = true;
    this.time = 0;
    this._goalAt = -1e9;
    this._dipAt = -1e9; // PRZYGASZENIE: start of the blackout beat (the show bursts at _goalAt)
    this._onBurst = null;
    this._keyBase = null; // the key light's own intensity while the dip holds it down
    this._flashAcc = 0;
    this._slot = 0;
    this._rngState = 20260;
    this._tmpDir = new THREE.Vector3();

    // --- moving heads: five along the far stand's roof edge, two on each end stand's
    const L = LIGHT_SHOW;
    const heads = [];
    for (const x of [-25, -12.5, 0, 12.5, 25]) heads.push(new THREE.Vector3(x, 21.2, farSide * 27.4));
    for (const sx of [-1, 1]) for (const z of [-9.5, 9.5]) heads.push(new THREE.Vector3(sx * 36.4, 18.2, z));
    const palette = [L.COLORS.red, L.COLORS.white, L.COLORS.blue];
    this._beamGeo = new THREE.ConeGeometry(L.BEAM_RADIUS, L.BEAM_LENGTH, 20, 1, true);
    this._beamGeo.translate(0, -L.BEAM_LENGTH / 2, 0); // the lamp at the origin, the beam down -Y
    this._glowTex = glowTexture();
    this.beams = heads.map((pos, i) => {
      const mat = beamMaterial();
      const mesh = new THREE.Mesh(this._beamGeo, mat);
      mesh.position.copy(pos);
      mesh.frustumCulled = false; // long, thin, turning every frame
      mesh.renderOrder = 3;
      mesh.visible = false;
      const head = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this._glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })
      );
      head.position.copy(pos);
      head.scale.setScalar(L.HEAD_SIZE);
      head.visible = false;
      head.renderOrder = 4;
      this.group.add(mesh, head);
      // the way into the bowl from this lamp, level
      const inward = new THREE.Vector3(-pos.x, 0, -pos.z);
      if (Math.abs(pos.z) > 20) inward.x = 0;
      else inward.z = 0;
      inward.normalize();
      return { mesh, head, mat, pos, inward, color: new THREE.Color(palette[i % 3]), i };
    });

    // --- camera flashes
    const n = L.FLASH_SLOTS;
    const geo = new THREE.BufferGeometry();
    this._flashPos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this._flashT0 = new THREE.BufferAttribute(new Float32Array(n).fill(-1e6), 1);
    this._flashPos.setUsage(THREE.DynamicDrawUsage);
    this._flashT0.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this._flashPos);
    geo.setAttribute('aT0', this._flashT0);
    this.flashMat = flashMaterial();
    this.flashes = new THREE.Points(geo, this.flashMat);
    this.flashes.frustumCulled = false;
    this.flashes.renderOrder = 5;
    this.group.add(this.flashes);
  }

  _rand() {
    // (own generator: the match's Math.random stream stays as it is)
    this._rngState = (this._rngState * 1664525 + 1013904223) >>> 0;
    return this._rngState / 4294967296;
  }

  /**
   * A goal worth celebrating: beams, floodlight strobe and a storm of flashes. At night (night > 0.5) the
   * floodlights first sag for DIP_SEC and the show bursts after it; onBurst() is called at the burst (at once
   * when there is no dip). Returns true when the burst is deferred.
   */
  goal(team = 'red', { night = 1, onBurst = null } = {}) {
    if (!this.enabled) {
      onBurst?.();
      return false;
    }
    const dip = night > 0.5 ? LIGHT_SHOW.DIP_SEC : 0;
    this._dipAt = dip > 0 ? this.time : -1e9;
    this._goalAt = this.time + dip;
    this._onBurst = dip > 0 ? onBurst : null;
    if (!dip) onBurst?.();
    this._lead = team === 'blue' ? 2 : 0;
    const L = LIGHT_SHOW;
    // the scorers' colour leads: red-white-blue for the reds, blue-white-red for the blues
    const order = team === 'blue' ? [L.COLORS.blue, L.COLORS.white, L.COLORS.red] : [L.COLORS.red, L.COLORS.white, L.COLORS.blue];
    for (const b of this.beams) b.color.setHex(order[b.i % 3]);
  }

  /** Seconds since the last goal show burst (negative during the blackout beat before it; huge when none). */
  goalTime() {
    return this.time - this._goalAt;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (!this.enabled) this._quiet();
  }

  reset() {
    this._goalAt = -1e9;
    this._dipAt = -1e9;
    this._onBurst = null;
    this._flashAcc = 0;
    this._flashT0.array.fill(-1e6);
    this._flashT0.needsUpdate = true;
    this._quiet();
  }

  _quiet() {
    for (const b of this.beams) {
      b.mesh.visible = false;
      b.head.visible = false;
    }
    this.flashes.visible = false;
    SECTOR_LAMP_UNIFORMS.uStandShow.value.x = 0;
    const st = this.getStadium();
    if (st?.coneMat?.uniforms?.uGain) st.coneMat.uniforms.uGain.value = 1;
    if (st) st.lampSurge = 0;
    this._setKeyDip(st, 0);
    if (this._onBurst) {
      const fn = this._onBurst;
      this._onBurst = null;
      fn();
    }
  }

  /**
   * PRZYGASZENIE: the pitch's real lights — the key light and the floodlight spots — sag to DIP_KEY of their
   * own intensity at d = 1 (their own values are kept and put back the moment the dip ends).
   */
  _setKeyDip(st, d) {
    const lights = st ? [st.keyLight, ...(st.pitchSpots || [])].filter(Boolean) : [];
    if (!lights.length) return;
    if (d > 0.001) {
      if (!this._keyBase) this._keyBase = lights.map((l) => l.intensity);
      const k = 1 - (1 - LIGHT_SHOW.DIP_KEY) * d;
      lights.forEach((l, i) => {
        if (this._keyBase[i] != null) l.intensity = this._keyBase[i] * k;
      });
    } else if (this._keyBase) {
      lights.forEach((l, i) => {
        if (this._keyBase[i] != null) l.intensity = this._keyBase[i];
      });
      this._keyBase = null;
    }
  }

  cameraBurst(count) {
    if (!this.enabled) return;
    for (let i = 0; i < count; ++i) this._spawnFlash(0.38);
  }

  _spawnFlash(delay = 0.03) {
    const seats = this.getSeats();
    if (!seats || seats.length === 0) return;
    const s = seats[Math.floor(this._rand() * seats.length)];
    const k = this._slot;
    this._slot = (k + 1) % LIGHT_SHOW.FLASH_SLOTS;
    // held up over the head, a touch towards the pitch
    const p = this._flashPos.array;
    p[k * 3] = s.x - (s.sinYaw || 0) * 0.25;
    p[k * 3 + 1] = (s.bodyY ?? s.y) + 1.9 + this._rand() * 0.35;
    p[k * 3 + 2] = s.z - (s.cosYaw || 0) * 0.25;
    this._flashT0.array[k] = this.time + this._rand() * delay;
    this._dirty = true;
  }

  /**
   * @param {number} dt scene step (follows slow motion; 0 while paused)
   * @param {THREE.PerspectiveCamera} camera
   * @param {{ phase?: string | null, night?: number }} ctx night: 1 at night, 0 in full daylight
   */
  update(dt, camera, { phase = null, night = 1 } = {}) {
    if (!this.enabled) return;
    const L = LIGHT_SHOW;
    this.time += dt;
    const t = this.time - this._goalAt;
    const show = t >= 0 && t < L.GOAL_SEC;
    const env = goalShowEnvelope(t);
    const dark = L.DAY_K + (1 - L.DAY_K) * THREE.MathUtils.clamp(night, 0, 1);

    // --- beams
    for (const b of this.beams) {
      const on = env > 0.002;
      b.mesh.visible = on;
      b.head.visible = on;
      if (!on) continue;
      const ph = b.i * 0.83;
      // The beams stay over the bowl: they cross above the pitch and reach for the sky, never down onto
      // the grass (a coloured haze over the play would only muddy the picture). Each one swings across
      // the bowl (fan) while it nods between a flat throw over the far roof and a steep one into the sky
      const fan = 0.85 * Math.sin(1.25 * t + ph * 2.1);
      const nod = 0.5 + 0.5 * Math.cos(1.05 * t + (b.i % 2) * Math.PI * 0.55 + ph * 0.3); // 1: steep
      const dir = this._tmpDir.copy(b.inward);
      dir.x += b.inward.z !== 0 ? fan : 0;
      dir.z += b.inward.x !== 0 ? fan : 0;
      dir.y = 0.3 + 1.5 * nod;
      dir.normalize();
      b.mesh.quaternion.setFromUnitVectors(DOWN, dir);
      // a quick strobe in the first second, then steady
      const strobe = t < 1.1 ? 0.55 + 0.45 * Math.sign(Math.sin(t * 38 + b.i * 2.1)) : 1;
      b.mat.uniforms.uColor.value.copy(b.color).multiplyScalar(L.BEAM_HDR);
      b.mat.uniforms.uOpacity.value = L.BEAM_OPACITY * env * strobe * dark;
      b.head.material.color.copy(b.color).multiplyScalar(L.HEAD_HDR * env * strobe * dark);
      b.head.material.opacity = 1;
    }

    // --- PRZYGASZENIE: the blackout beat before the show (sags fast, holds, the show snaps it back)
    const td = this.time - this._dipAt;
    const dipLen = this._goalAt - this._dipAt;
    const dip = td >= 0 && td < dipLen ? THREE.MathUtils.smoothstep(td, 0, Math.min(0.1, dipLen * 0.4)) : 0;
    if (this._onBurst && t >= 0) {
      const fn = this._onBurst;
      this._onBurst = null;
      fn(); // the lens flash lands with the burst
    }

    // --- floodlights: stronger shafts all match long, a strobe and a swell on a goal
    const st = this.getStadium();
    if (st) {
      const strobe = show && t < 0.9 ? 0.5 + 0.5 * Math.sign(Math.sin(t * 44)) : 1;
      const surge = show ? env * (0.6 + 0.4 * Math.sin(t * 5.2) ** 2) : 0;
      let gain = (L.LAMP_STEADY + L.LAMP_SURGE * surge) * (show && t < 0.9 ? 0.35 + 0.65 * strobe : 1);
      let lamp = surge * (show && t < 0.9 ? strobe : 1);
      if (dip > 0) {
        gain = THREE.MathUtils.lerp(gain, L.DIP_CONE, dip);
        lamp = THREE.MathUtils.lerp(lamp, L.DIP_LAMP, dip);
      }
      if (st.coneMat?.uniforms?.uGain) st.coneMat.uniforms.uGain.value = gain;
      st.lampSurge = lamp;
      this._setKeyDip(st, dip);
    }

    // --- the stands: colour bands running round the bowl
    SECTOR_LAMP_UNIFORMS.uStandShow.value.set(show ? L.STAND_WASH * env * dark : 0, Math.max(0, t), this._lead || 0, 0);

    // --- camera flashes
    let rate = 0;
    if (phase === 'playing') rate = L.RATE_PLAY;
    else if (phase === 'set_piece' || phase === 'penalty') rate = L.RATE_SET_PIECE;
    else if (phase === 'kickoff') rate = L.RATE_KICKOFF;
    else if (phase === 'goal') rate = L.RATE_PLAY * 4;
    if (show) rate += L.RATE_GOAL * Math.exp(-t / 2.6);
    rate *= dark;
    this._flashAcc += rate * dt;
    while (this._flashAcc >= 1) {
      this._flashAcc -= 1;
      this._spawnFlash();
    }
    if (this._dirty) {
      this._dirty = false;
      this._flashPos.needsUpdate = true;
      this._flashT0.needsUpdate = true;
    }
    this.flashes.visible = true;
    const u = this.flashMat.uniforms;
    u.uTime.value = this.time;
    // px per metre at 1 m: half the picture height over tan(fov / 2)
    u.uScale.value = camera?.isPerspectiveCamera ? 0.5 * this.getViewHeight() * camera.projectionMatrix.elements[5] : 600;
  }

  dispose() {
    this._beamGeo.dispose();
    this._glowTex.dispose();
    for (const b of this.beams) {
      b.mat.dispose();
      b.head.material.dispose();
    }
    this.flashes.geometry.dispose();
    this.flashMat.dispose();
  }
}
