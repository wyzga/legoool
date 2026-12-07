// Corner flags: a springy pole with a small cloth flag at each corner of the pitch.
//
//   - The cloth flies with the wind (weather.js: rain blows hardest, a clear night has a light breeze):
//     it turns downwind, waves along its length (vertex shader) and hangs lower when the air is still.
//   - The pole is planted on a spring: the ball or a player brushing past knocks it over a little and it
//     swings back (picture only: nothing collides with it, the ball rolls on as before).
//   - Four poles + four flags share two geometries and two materials.
import * as THREE from 'three';

export const CORNER_FLAG = {
  HEIGHT: 1.55,
  POLE_R: 0.045,
  FLAG_W: 0.66,
  FLAG_H: 0.44,
  BREEZE: [0.5, 0.25], // wind when the weather has none of its own (u/s, world x / z)
  WIND_FULL: 1.8, // wind speed that flies the flag straight out
  WIND_MIN: 0.22, // share of "full" the cloth always has (never a dead rag)
  TURN_RATE: 2.2, // how fast the flag swings round to a new wind direction (1/s)
  REACH: 0.2, // a body's own radius + this far from the pole: it knocks it
  KNOCK: 0.085, // tilt speed (rad/s) per u/s of the body
  STIFF: 70, // spring back upright...
  DAMP: 4.2, // ...and how fast the swinging dies
  MAX_TILT: 0.6,
  BALL_R: 0.44,
  PLAYER_R: 0.42,
};

function makeFlagTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 88;
  const g = c.getContext('2d');
  g.fillStyle = '#d3141f';
  g.fillRect(0, 0, c.width, c.height);
  // hem on the fly edge
  g.fillStyle = '#ffffff';
  g.fillRect(c.width - 16, 0, 8, c.height);
  g.fillStyle = '#1d4fb8';
  g.fillRect(c.width - 8, 0, 8, c.height);
  // white star
  g.fillStyle = '#ffffff';
  g.beginPath();
  const cx = 54;
  const cy = 46;
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 30 : 12.5;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class CornerFlags {
  /** @param {{ halfX: number, halfZ: number }} o pitch half sizes: the flags stand on its four corners */
  constructor({ halfX, halfZ }) {
    const C = CORNER_FLAG;
    this.group = new THREE.Group();
    this.group.name = 'CornerFlags';
    this.time = 0;
    this.wind = new THREE.Vector2(C.BREEZE[0], C.BREEZE[1]);

    const poleGeo = new THREE.CylinderGeometry(C.POLE_R, C.POLE_R, C.HEIGHT, 8);
    poleGeo.translate(0, C.HEIGHT * 0.5, 0);
    // (a toy pole: chunky, with a round knob on top)
    const knob = new THREE.SphereGeometry(C.POLE_R * 1.5, 10, 8);
    knob.translate(0, C.HEIGHT, 0);
    this.knobGeo = knob;
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e4, roughness: 0.45, metalness: 0.05 });

    // the cloth: its hoist edge on the pole (local x = 0), flying along local +x
    const flagGeo = new THREE.PlaneGeometry(C.FLAG_W, C.FLAG_H, 12, 5);
    flagGeo.translate(C.FLAG_W * 0.5 + C.POLE_R, C.HEIGHT - C.FLAG_H * 0.5 - 0.03, 0);
    this.tex = makeFlagTexture();
    this.uniforms = { uCfTime: { value: 0 }, uCfWind: { value: 0.4 } };
    this.flagMat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.85, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 0.16 });
    const U = this.uniforms;
    this.flagMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCfTime = U.uCfTime;
      shader.uniforms.uCfWind = U.uCfWind;
      shader.vertexShader = `uniform float uCfTime;\nuniform float uCfWind;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  {
    float cfK = clamp((position.x - ${C.POLE_R.toFixed(3)}) / ${C.FLAG_W.toFixed(3)}, 0.0, 1.0); // 0 on the pole .. 1 at the fly edge
    float cfPh = dot(modelMatrix[3].xz, vec2(0.37, 0.21));
    float cfSp = 5.0 + 6.5 * uCfWind;
    float cfW = sin(cfK * 6.5 - uCfTime * cfSp + cfPh) * 0.11 + sin(cfK * 12.0 - uCfTime * cfSp * 1.8 + cfPh * 1.7 + position.y * 4.0) * 0.03;
    transformed.z += cfW * cfK * (0.3 + 0.7 * uCfWind);
    // still air: the cloth hangs from the pole instead of flying
    float cfDroop = (1.0 - uCfWind) * 0.8;
    transformed.y -= cfK * cfDroop * ${(C.FLAG_H * 0.95).toFixed(3)} * (0.75 + 0.25 * sin(uCfTime * 1.3 + cfPh));
    transformed.x -= cfK * cfDroop * ${(C.FLAG_W * 0.42).toFixed(3)};
  }`
      );
    };
    this.flagMat.customProgramCacheKey = () => 'corner-flag';

    this.flags = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pivot = new THREE.Group(); // tilts about the foot of the pole
        pivot.position.set(sx * halfX, 0, sz * halfZ);
        const pole = new THREE.Mesh(poleGeo, this.poleMat);
        pole.castShadow = true;
        const turn = new THREE.Group(); // turns the cloth downwind
        const flag = new THREE.Mesh(flagGeo, this.flagMat);
        flag.castShadow = true;
        turn.add(flag);
        pivot.add(pole, new THREE.Mesh(this.knobGeo, this.poleMat), turn);
        this.group.add(pivot);
        this.flags.push({ pivot, turn, x: sx * halfX, z: sz * halfZ, tx: 0, tz: 0, vx: 0, vz: 0, yaw: 0, seed: sx * 1.7 + sz * 0.9 });
      }
    }
    for (const f of this.flags) {
      f.yaw = Math.atan2(-this.wind.y, this.wind.x);
      f.turn.rotation.y = f.yaw;
    }
  }

  _knock(f, x, z, vx, vz, r) {
    const C = CORNER_FLAG;
    const dx = f.x - x;
    const dz = f.z - z;
    const reach = r + C.REACH;
    const d2 = dx * dx + dz * dz;
    if (d2 > reach * reach) return;
    const d = Math.sqrt(d2) || 0.001;
    const k = 1 - d / reach;
    // pushed the way the body moves, and a little straight away from it
    f.vx += (vx * C.KNOCK + (dx / d) * 0.9) * k;
    f.vz += (vz * C.KNOCK + (dz / d) * 0.9) * k;
  }

  /**
   * @param {number} dt game time step
   * @param {[number, number] | null} wind weather wind (world x / z, u/s) or null for the light breeze
   * @param {object | null} matchState ball + players (may be null: menus, draft)
   */
  update(dt, wind, matchState) {
    const C = CORNER_FLAG;
    this.time += dt;
    // gusts: the wind breathes, a little differently every few seconds
    const gust = 0.82 + 0.18 * Math.sin(this.time * 0.61) + 0.12 * Math.sin(this.time * 1.73 + 1.1);
    const wx = (wind?.[0] ?? C.BREEZE[0]) * gust;
    const wz = (wind?.[1] ?? C.BREEZE[1]) * gust;
    const a = 1 - Math.exp(-1.5 * dt);
    this.wind.x += (wx - this.wind.x) * a;
    this.wind.y += (wz - this.wind.y) * a;
    const speed = Math.hypot(this.wind.x, this.wind.y);
    this.uniforms.uCfTime.value = this.time;
    this.uniforms.uCfWind.value = Math.min(1, Math.max(C.WIND_MIN, speed / C.WIND_FULL));
    const wantYaw = Math.atan2(-this.wind.y, this.wind.x);

    const ball = matchState?.ball;
    const players = matchState?.players;
    for (const f of this.flags) {
      if (ball?.pos && ball.pos.y < C.HEIGHT && Math.abs(ball.pos.x - f.x) < 1.2 && Math.abs(ball.pos.z - f.z) < 1.2) {
        this._knock(f, ball.pos.x, ball.pos.z, ball.vel?.x || 0, ball.vel?.z || 0, C.BALL_R);
      }
      if (players) {
        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          if (!p.pos || p.hidden || Math.abs(p.pos.x - f.x) > 1.2 || Math.abs(p.pos.z - f.z) > 1.2) continue;
          this._knock(f, p.pos.x, p.pos.z, p.vel?.x || 0, p.vel?.z || 0, C.PLAYER_R);
        }
      }
      // the pole on its spring
      f.vx += (-C.STIFF * f.tx - C.DAMP * f.vx) * dt;
      f.vz += (-C.STIFF * f.tz - C.DAMP * f.vz) * dt;
      f.tx = Math.max(-C.MAX_TILT, Math.min(C.MAX_TILT, f.tx + f.vx * dt));
      f.tz = Math.max(-C.MAX_TILT, Math.min(C.MAX_TILT, f.tz + f.vz * dt));
      // lean in the wind too (a hair)
      const lean = 0.012 * speed;
      f.pivot.rotation.z = -(f.tx + (this.wind.x / (speed || 1)) * lean);
      f.pivot.rotation.x = f.tz + (this.wind.y / (speed || 1)) * lean;
      // the cloth swings round to the wind, each flag wandering a little on its own
      const wander = 0.22 * Math.sin(this.time * 0.9 + f.seed * 2.3) + 0.1 * Math.sin(this.time * 2.1 + f.seed);
      let dy = wantYaw + wander - f.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      f.yaw += dy * (1 - Math.exp(-C.TURN_RATE * dt));
      f.turn.rotation.y = f.yaw;
    }
  }

  dispose() {
    this.tex.dispose();
    this.poleMat.dispose();
    this.flagMat.dispose();
    this.group.traverse((c) => {
      if (c.isMesh) c.geometry?.dispose();
    });
  }
}
