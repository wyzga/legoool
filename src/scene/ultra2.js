import * as THREE from 'three';
import { OUTFIT } from './crowd.js';
import { LED_CELLS } from './ledBoards.js';
import { StandDepth } from './standDepth.js';

const { clamp, lerp } = THREE.MathUtils;
const banks = [[-25, -19.6], [25, -19.6], [-25, 19.6], [25, 19.6]];
const ledColors = [
  0xff2444, 0x5daaff, 0xeeeeff, 0x238bff, 0xf9f9ff, 0xff1736, 0x295aff, 0xff2241,
  0xff1235, 0x2068ff, 0xffffff, 0x5dbaff, 0x33ff75, 0xff2545, 0xffbb33,
].map(c => new THREE.Color(c));

function batch(parent, name, geometry, material, count) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  parent.add(mesh);
  return mesh;
}

// Four projections in one draw, one per floodlight corner: clear at the boots, softer and paler towards the
// head, as from a wide bank of lamps. The key light still casts the detailed shadow.
function makeShadows(parent) {
  return batch(parent, 'Floodlight shadows', new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { power: { value: 0 } },
      vertexShader: `
        varying vec2 vP;
        void main() {
          vP = vec2(uv.x - 0.5, 1.0 - uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float power;
        varying vec2 vP;
        void main() {
          float penumbra = 0.035 + 0.2 * vP.y;
          float width = 0.115 + 0.095 * smoothstep(0.15, 0.5, vP.y);
          float body = length(vec2(max(0.0, abs(vP.x) - width),
            max(0.0, abs(vP.y - 0.385) - 0.28)));
          float head = length(vec2(vP.x, vP.y - 0.745)) - 0.078;
          float shade = 1.0 - smoothstep(0.0, penumbra, min(head, body));
          gl_FragColor = vec4(0.008, 0.016, 0.04, shade * power * (1.0 - 0.72 * vP.y));
        }`,
    }), 4 * 24);
}

// Under each boot: a small dark patch where the sole shuts out the light. Fades as the boot leaves the turf.
function makeContacts(parent) {
  const mesh = batch(parent, 'Boot contact shadows', new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        varying vec2 vP;
        varying float vK;
        void main() {
          vP = uv * 2.0 - 1.0;
          vK = instanceColor.r;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec2 vP;
        varying float vK;
        void main() {
          // a rounded box: dark under the sole, gone a few centimetres past it
          float d = length(max(abs(vP) - vec2(0.28, 0.36), 0.0)) / 0.68;
          float a = 1.0 - smoothstep(0.0, 1.0, d);
          gl_FragColor = vec4(0.004, 0.01, 0.014, a * a * vK);
        }`,
    }), 2 * 24);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(2 * 24 * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

// Move dust in the same ten cones as the stadium lights, with a fixed, repeatable distribution.
function makeDust(parent) {
  const geo = new THREE.BufferGeometry();
  const data = new Float32Array(1500 * 3);
  const fract = x => x - Math.floor(x);
  for (let i = 0; i < data.length / 3; i++) {
    const y = 2 + 29 * fract(i * 0.783013);
    const radius = (34 - y) * 0.22 * Math.sqrt(fract(i * 0.32891));
    data[3*i] = (i % 5 - 2) * 12.54 + radius * Math.sin(i * 1.79);
    data[3*i+1] = y;
    data[3*i+2] = (i % 2 ? 1 : -1) * (7 + y * 0.38) + radius * Math.cos(i * 1.79);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(data, 3));
  const dust = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { clock: { value: 0 }, gain: { value: 0 } },
    vertexShader: `
      uniform float clock;
      varying float glint;
      void main() {
        vec3 p = position;
        float phase = p.y * 19.0 + clock * 0.84;
        p += vec3(sin(phase), cos(phase * 0.68), cos(phase)) * 0.52;
        vec4 mv = modelViewMatrix * vec4(p,1.0);
        glint = (0.53 + 0.47 * cos(phase * 2.2)) * smoothstep(2.0, 7.0, -mv.z);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(56.0 / max(1.0, -mv.z), 1.0, 4.0);
      }`,
    fragmentShader: `
      uniform float gain;
      varying float glint;
      void main() {
        gl_FragColor = vec4(0.75, 0.86, 1.0, gain * glint * (1.0 - smoothstep(0.0,0.5,length(gl_PointCoord-0.5))));
      }`,
  }));
  dust.name = 'Dust in the lamp beams';
  parent.add(dust);
  return dust;
}

// Called by the crowd's visibility and pose pass, including the fan camera.
class Phones {
  constructor(parent, kit) {
    this.shoulder = kit.shoulderY;
    this.object = new THREE.Object3D();
    this.mesh = batch(parent, 'Recording phones', new THREE.BoxGeometry(0.225, 0.125, 0.042),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.9, 2.6) }), 512);
  }
  begin() { this.mesh.count = 0; }
  hold(s, dy, angle) {
    if (this.mesh.count >= this.mesh.instanceMatrix.count) return;
    const o = this.object;
    const f = -Math.sin(angle) * 0.72;
    const h = this.shoulder - Math.cos(angle) * 0.72;
    o.position.set(s.x + (s.sinYaw * f + s.cosYaw * 0.41) * s.scale,
      s.bodyY + dy + (h + 0.065) * s.scale, s.z + (s.cosYaw * f - s.sinYaw * 0.41) * s.scale);
    o.rotation.set(0.23, s.yaw, 0.12 * Math.sin(s.phase), 'YXZ');
    o.updateMatrix();
    this.mesh.setMatrixAt(this.mesh.count++, o.matrix);
  }
  end() { this.mesh.instanceMatrix.needsUpdate = true; }
}

// Reuse the game's brick minifig rig, face atlas and caps. Each part is batched across the entire crew.
class Touchline {
  constructor(parent, kit) {
    this.kit = kit;
    this.staff = [];
    this.obj = new THREE.Object3D();
    this.pose = new THREE.Matrix4();
    this.tint = new THREE.Color();
    for (const sign of [-1, 1]) {
      for (const side of [-1, 1]) {
        this.staff.push({ x: 34.6 * sign, z: 8 * side, role: 'photo' },
          { x: 24 * sign, z: 22.65 * side, role: 'ball' },
          { x: 18 * sign, z: 23.1 * side, role: 'security' });
      }
      this.staff.push({ x: 10 * sign, z: 22.7, role: 'tv' });
    }
    const looks = this.staff.map(({ role }, i) => ({
      face: (3 + 7 * i) % kit.faceCount, outfit: OUTFIT.TEE, skinHex: i % 3 ? 0xf5c38b : 0xb87e59,
      hatHex: 0x17203d, legHex: 0x14203b, sleeveHex: 0x1d2b42,
      torsoHex: { security: 0xdbf532, photo: 0x378dde, tv: 0x313442, ball: 0xff673a }[role],
    }));
    this.parts = {};
    for (const key of ['hips', 'legL', 'legR', 'arms', 'torso', 'head', 'cap']) {
      const m = kit.makeMesh(key, looks, 'Touchline ' + key);
      m.userData.borrowedMaterial = true;
      parent.add(m);
      this.parts[key] = m;
    }
    this.gear = batch(parent, 'Telephoto lenses and TV cameras', new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ roughness: 0.32 }), 64);
    this.balls = batch(parent, 'Spare balls', new THREE.IcosahedronGeometry(0.265, 1),
      new THREE.MeshStandardMaterial({ color: 0xe7edea }), 4);
  }

  update(ball, dt) {
    const { obj, kit, gear, balls, pose } = this;
    gear.count = balls.count = 0;
    for (let i = 0; i < this.staff.length; ++i) {
      const s = this.staff[i];
      const secure = s.role === 'security', kid = s.role === 'ball';
      const size = kid ? 0.9 : 1.13;
      const yaw = secure ? Math.atan2(s.x * 0.1, s.z) : Math.atan2(ball.x - s.x, ball.z - s.z);
      s.yaw = (s.yaw ?? yaw) + Math.atan2(Math.sin(yaw - (s.yaw ?? yaw)), Math.cos(yaw - (s.yaw ?? yaw))) * (1 - Math.exp(-7 * dt));
      obj.position.set(s.x, 0.02, s.z);
      obj.rotation.set(0, s.yaw, 0);
      obj.scale.setScalar(size);
      obj.updateMatrix();
      for (const key in this.parts) {
        const legs = key === 'legL' || key === 'legR';
        pose.makeRotationX(key === 'arms' ? (secure ? -0.08 : kid ? -1.32 : -2.04) : 0);
        pose.setPosition(0, (legs ? 0 : kit.lift) + kit.parts[key].pivotY, 0);
        this.parts[key].setMatrixAt(i, pose.premultiply(obj.matrix));
      }
      if (secure) continue;
      const y = kit.lift + kit.shoulderY;
      if (kid) {
        pose.makeTranslation(0, y - 0.12, 0.54);
        balls.setMatrixAt(balls.count++, pose.premultiply(obj.matrix));
        continue;
      }
      const tv = s.role === 'tv';
      const box = (z, w, h, depth, hex, dy = 0) => {
        pose.makeScale(w, h, depth).setPosition(0, y + 0.29 + dy, z).premultiply(obj.matrix);
        gear.setColorAt(gear.count, this.tint.setHex(hex));
        gear.setMatrixAt(gear.count++, pose);
      };
      box(0.45, 0.68, tv ? 0.43 : 0.33, 0.36, 0x101524);
      box(0.83, 0.31, 0.31, 0.5, tv ? 0x232e46 : 0xd7d8d0);
      box(1.09, 0.35, 0.35, 0.11, 0x141829);
      box(1.15, 0.24, 0.24, 0.025, 0x265079);
      if (tv) box(0.47, 0.13, 0.09, 0.13, 0xee0019, 0.25);
    }
    for (const key in this.parts) this.parts[key].instanceMatrix.needsUpdate = true;
    gear.instanceMatrix.needsUpdate = balls.instanceMatrix.needsUpdate = true;
    gear.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const m of [...Object.values(this.parts), this.gear, this.balls]) {
      m.removeFromParent();
      m.dispose();
      m.geometry.dispose();
      if (!m.userData.borrowedMaterial) m.material.dispose();
    }
  }
}

// The extras of the top level: on Ultra all but the dear ones, on Ultra 2.0 (chosen by hand) with them too
// (setFull). Measured one by one on an integrated Radeon 740M (1080p, Ultra 27.5 ms a frame): the people by
// the line 1.1-1.4 ms and the chairs 0.7-1.0 ms stay in 2.0, the rest is under 0.6 ms each, most of it too
// little to measure. No physics or network state is modified.
export class UltraMatch {
  constructor(world, full = false) {
    this.w = world;
    this.root = new THREE.Group();
    this.root.name = 'Ultra';
    world.scene.add(this.root);
    this.modern = new THREE.Group();
    this.root.add(this.modern);
    this.dust = makeDust(this.modern);
    this.shadows = makeShadows(this.root);
    this.contacts = makeContacts(this.root);
    this.obj = new THREE.Object3D();
    this.ankle = new THREE.Vector3();
    this.oldLight = { position: new THREE.Vector3(), color: new THREE.Color() };
    this.waves = world.weather.pitchU.uWxWaves.value;
    this.light = world.stadiumProbe.uniforms;
    this.flare = world.pyro.smokeMat.uniforms.uFlareLight.value;
    this.slides = new Set();
    this.kit = world.stadium.crowd?.kit;
    if (this.kit) {
      this.phones = new Phones(this.modern, this.kit);
      this.stands = new StandDepth(world.stadium, this.modern);
    }
    this.setFull(full);
    world.ballVisual.ultra2 = true;
    world.stadium.pitchUniforms.uBpFilter.value = 1;
    for (const g of world.stadium.goals) {
      g.ultra2 = true;
      g.setThickNet?.(true);
    }
    this.reset();
  }

  /** Ultra 2.0: the people by the line, a chair at every place of the stands and the lightning. */
  setFull(on) {
    this.full = Boolean(on);
    if (!this.kit) return;
    this.stands.setChairs(this.full);
    if (this.full) this.crew ||= new Touchline(this.modern, this.kit);
    else if (this.crew) {
      this.crew.dispose();
      this.crew = null;
    }
  }

  reset() {
    this.slides.clear();
    this.wave = this.ballDelay = this.time = 0;
    this.stormIn = 14;
    this.lightning = 0;
    this.shot = this.rolling = false;
    this.w.ballVisual._compression = 0;
    this.waves.forEach(v => v.set(0, 0, 0, 0));
    if (this.w.stadium.crowd) this.w.stadium.crowd.closeCall = null;
    if (this.struck) this.struck.group.position.set(0, 0, 0);
    this.struck = null;
    this.shadows.count = this.contacts.count = 0;
  }

  nearMiss(pos) {
    if (!this.modern.visible || !pos) return;
    if (this.w.stadium.crowd?.closeCall?.age < 0.08) return;
    if (this.w.stadium.crowd) this.w.stadium.crowd.closeCall = { age: 0, x: pos.x };
    this.w.lightShow?.cameraBurst(18);
  }

  woodwork(pos) {
    if (!pos) return;
    if (this.struck) this.struck.group.position.set(0, 0, 0);
    this.struck = this.w.stadium.goals.find(g => g.side === Math.sign(pos.x));
    this.vibration = 0;
    this.postSide = Math.sign(pos.z);
    this.nearMiss(pos);
  }

  impact(pos, dx, dz, heavy = false) {
    const { weather, footSplash, brickFx, stadium } = this.w;
    const wet = weather.pitchU.uWxWet.value;
    if (wet > 0.25) {
      this.waves[this.wave++ % this.waves.length].set(pos.x, pos.z, 0.06, heavy ? 1.65 : 0.93);
      if (heavy) footSplash?.burst(pos.x, pos.z, dx, dz, 0.84);
    }
    const snow = weather.snowCover > 0.04;
    if (snow || stadium.pitchUniforms.uBpMud.value > 0 || (wet > 0.4 && heavy)) {
      brickFx.bootChips(pos.x, pos.z, dx, dz, snow, heavy);
    }
  }

  boot(p, footfall) {
    const slide = p.tackleTimer > 0.02 && !p.isGK && p.tackleKind !== 'poke';
    if (!slide) this.slides.delete(p.id);
    const start = slide && !this.slides.has(p.id);
    if (!start && !footfall) return;
    if (start) this.slides.add(p.id);
    const speed = Math.hypot(p.vel?.x || 0, p.vel?.z || 0);
    if (!start && speed < 4.5) return;
    const dx = speed > 0.1 ? p.vel.x / speed : Math.sin(p.yaw || 0);
    const dz = speed > 0.1 ? p.vel.z / speed : Math.cos(p.yaw || 0);
    this.impact(p.pos, start ? dx : -dx, start ? dz : -dz, start);
  }

  // the figure that stands for a man of the match state (the referee is not one of the players)
  figure(p) { return p === this.referee ? this.w.refereeVisual?.visual : this.w.playerById.get(p.id); }

  project(players, lamp) {
    const m = this.shadows;
    m.count = 0;
    m.material.uniforms.power.value = 0.46 * lamp;
    if (lamp < 0.01) return;
    const o = this.obj;
    for (const p of players) {
      if (p.hidden || !p.pos || this.figure(p)?.root.visible === false) continue;
      const { x, z } = p.pos;
      const down = p.gkPose === 'down' || p.tackleTimer > 0.02;
      for (const [lx, lz] of banks) {
        if (m.count >= m.instanceMatrix.count) break;
        const dx = x - lx, dz = z - lz;
        const k = down ? 0.042 : 0.082;
        o.position.set(x + dx * k * 0.48, 0.054, z + dz * k * 0.48);
        o.rotation.y = Math.atan2(dx, dz);
        o.scale.set(down ? 2.8 : 1.95, 1, 0.72 + Math.hypot(dx, dz) * k);
        o.updateMatrix();
        m.setMatrixAt(m.count++, o.matrix);
      }
    }
    m.instanceMatrix.needsUpdate = true;
  }

  // One patch per boot, from where the rig's ankles really are (dives, slides and jumps included).
  touch(players) {
    const m = this.contacts;
    m.count = 0;
    const { obj: o, ankle } = this;
    for (const p of players) {
      const v = this.figure(p);
      if (p.hidden || !v?.root.visible || !v.nodes?.ankleL) continue;
      for (const foot of [v.nodes.ankleL, v.nodes.ankleR]) {
        if (m.count >= m.instanceMatrix.count) break;
        foot.updateWorldMatrix(true, false);
        const e = foot.matrixWorld.elements;
        ankle.setFromMatrixPosition(foot.matrixWorld);
        // how much the sole faces the ground, and how far up it is
        const scale = Math.hypot(e[4], e[5], e[6]) || 1;
        const k = clamp(e[5] / scale, 0, 1) * (1 - clamp((ankle.y - 0.3 * scale) / 0.45, 0, 1));
        if (k < 0.02) continue;
        const yaw = Math.atan2(e[8], e[10]);
        const ahead = 0.1 * scale;
        o.position.set(ankle.x + Math.sin(yaw) * ahead, 0.058, ankle.z + Math.cos(yaw) * ahead);
        o.rotation.y = yaw;
        o.scale.set(0.86 * scale, 1, 1.16 * scale);
        o.updateMatrix();
        m.setMatrixAt(m.count, o.matrix);
        m.instanceColor.setX(m.count++, 0.86 * k * k);
      }
    }
    m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
  }

  // Borrow an existing roof accent just for the main pass. No extra light variants for the shader cache.
  lightFlare() {
    const l = this.w.stadium.accentLights?.[2];
    if (this.lightning > 0.01) {
      const key = this.w.stadium.keyLight;
      this.keyIntensity = key.intensity;
      key.intensity *= 1 + this.lightning * 1.4;
    }
    if (!l || this.flare.w <= 0.001) return this.keyIntensity != null;
    const saved = this.oldLight;
    saved.position.copy(l.position);
    saved.color.copy(l.color);
    saved.intensity = l.intensity;
    this.borrowed = l;
    l.position.copy(this.flare);
    l.position.y += 3;
    l.color.setHex(0xff4419);
    l.intensity = (this.w.dayLight.day ? 45 : 130) * this.flare.w; // (by day it is no match for the sun)
    return true;
  }

  restoreLight() {
    if (this.keyIntensity != null) {
      this.w.stadium.keyLight.intensity = this.keyIntensity;
      this.keyIntensity = null;
    }
    const l = this.borrowed;
    if (!l) return;
    this.borrowed = null;
    l.position.copy(this.oldLight.position);
    l.color.copy(this.oldLight.color);
    l.intensity = this.oldLight.intensity;
  }

  lighting(modern, lamp) {
    const { pyro, stadium } = this.w;
    const color = this.light.uBoardColor.value;
    const u = modern && stadium.ledBoards?.uniforms;
    if (u) {
      color.copy(ledColors[u.uSlotA.value.x]).lerp(ledColors[u.uSlotB.value.x], u.uP.value);
      color.lerp(ledColors[u.uGoalCell.value] || ledColors[LED_CELLS.GOAL_WHITE], u.uGoal.value);
      color.multiplyScalar(u.uBright.value * (0.32 + lamp * 0.45));
    } else color.setHex(0);
    this.w.weather.pitchU.uWxBoard?.value.copy(color);
    this.flare.w = 0;
    if (!modern) return;
    const f = pyro.bengalList || pyro.flares;
    if (f?.list.length) {
      const fl = f.list[Math.floor(f.list.length * (pyro.bengalList ? 0.5 : f.s > 0 ? 0.16 : 0.84))];
      const power = pyro.bengalList ? pyro.heat() : clamp(Math.min(f.t * 5, 6 - f.t), 0, 1);
      this.flare.set(fl.x, fl.y, fl.z, power * (0.88 + 0.12 * Math.sin(this.time * 33)));
    }
  }

  update(state, dt) {
    const { stadium, weather, dayLight, postfx, lightShow } = this.w;
    const modern = !stadium.venue || stadium.venue === 'stadium';
    const lamp = dayLight.lampK * (1 - (this.w._blackout?.k || 0));
    const rain = weather.rainfall;
    const crowd = stadium.crowd;
    const ball = state?.ball;
    this.root.visible = Boolean(ball?.pos);
    this.modern.visible = modern && this.root.visible;
    if (crowd) crowd.phones = this.modern.visible ? this.phones : null;
    this.light.uAbsLight.value.set(1, modern ? lamp : 0);
    this.lighting(modern, lamp);
    this.stands?.update(modern, dayLight.day);
    postfx.ultraLook.set(1, dayLight.day ? 1 : 0, rain, state?.replay ? 1 : 0);
    if (!this.root.visible) { this.lightning = 0; return; }
    if (state.paused) dt = 0;
    this.time += dt;
    if (modern) {
      this.crew?.update(ball.pos, dt);
      this.dust.material.uniforms.clock.value = this.time;
      this.dust.material.uniforms.gain.value = lamp * (1 - rain) * 0.34;
      this.dust.visible = this.dust.material.uniforms.gain.value > 0.01;
      if (crowd?.closeCall && (crowd.closeCall.age += dt) > 2.5) crowd.closeCall = null;
      if (ball.shotInFlight && !this.shot) lightShow?.cameraBurst(12);
    }
    this.shot = Boolean(ball.shotInFlight);
    this.lightning *= Math.exp(-13 * dt);
    if (this.full && rain > 0.88 && !state.replay && (this.stormIn -= dt) <= 0) {
      this.stormIn = 29 + 9 * Math.sin(this.time);
      this.lightning = 1;
      postfx.pulse('flash', 0.32);
    }
    if (this.struck) {
      this.vibration += dt;
      const t = this.vibration;
      const a = t < 0.7 ? 0.082 * Math.exp(-6 * t) : 0;
      this.struck.group.position.set(this.struck.side * a * Math.sin(69*t), 0, this.postSide * a * Math.sin(93*t));
      if (!a) this.struck = null;
    }
    const men = state.players ? [...state.players] : [];
    this.referee = this.w.refereeVisual && !this.w.hideReferee && !this.w.noReferee && state.referee?.pos ? state.referee : null;
    if (this.referee) men.push(this.referee);
    this.project(men, modern || stadium.venue === 'reymonta1979' ? lamp : 0);
    this.touch(men);
    for (const wave of this.waves) {
      if (wave.w <= 0) continue;
      wave.z += 2.2 * dt;
      wave.w = Math.max(0, wave.w - dt * 2.35);
    }
    this.ballDelay -= dt;
    const v = ball.vel;
    const speed = Math.hypot(v?.x || 0, v?.z || 0);
    const rolling = ball.pos.y <= (ball.radius || 0.44) + 0.08 && speed > 1.5;
    if (dt && rolling && (!this.rolling || this.ballDelay <= 0) && weather.pitchU.uWxWet.value > 0.25) {
      const dx = v.x / speed, dz = v.z / speed;
      this.impact(ball.pos, -dx, -dz);
      this.w.footSplash?.step(ball.pos.x, ball.pos.z, dx, dz, Math.min(1, speed / 24), weather.pitchU.uWxWet.value);
      this.ballDelay = 0.13;
    }
    this.rolling = rolling;
  }

  dispose() {
    this.reset();
    const { stadium, postfx, ballVisual } = this.w;
    postfx.ultraLook.set(0, 0, 0, 0);
    this.light.uAbsLight.value.set(0, 0);
    this.light.uBoardColor.value.setHex(0);
    this.w.weather.pitchU.uWxBoard?.value.setHex(0);
    this.flare.w = 0;
    if (stadium.crowd) stadium.crowd.phones = null;
    stadium.pitchUniforms.uBpFilter.value = 0;
    for (const g of stadium.goals) {
      g.ultra2 = false;
      g.setThickNet?.(false);
    }
    ballVisual.ultra2 = false;
    this.stands?.dispose();
    this.root.removeFromParent();
    this.root.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      o.geometry?.dispose();
      if (!o.userData.borrowedMaterial) o.material?.dispose();
    });
  }
}
