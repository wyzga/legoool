// O GRZE: the page's one WebGL canvas. It lies over the whole page (no pointer events) and draws the game's own
// figures where the page's boxes are:
//
//   Ángel Rodado   the match figure (scene/playerMesh.js: the same factory, kit prints, face and animations as on
//                  the pitch). He stands in the .fig-slot that is most on screen; when another slot takes over he
//                  runs in from the side of the screen (the game's own gait) and does that slot's act:
//                    idle       turns a little, juggles now and then, follows the pointer with his head
//                    shoot      charges (onCharge 0..1), strikes with the game's 'shot' kick, the ball flies along
//                               a dotted arc into the slot's target element (onGoal)
//                    celebrate  a celebration on arrival, the next one every few seconds
//                  poke(slot) = a click on him: the next celebration, or another shot.
//   the dragon     scene/dragon.js IntroDragon perched in .dragon-slot; roar() = she rears up and breathes fire.
//   the AMP man    Krystian Kapłon of the AMP futbol section (scene/ampFutbol.js) on his crutches in .amp-slot: lifts a
//                  crutch when he comes on screen; amp() = a somersault, a kiss for the crest, by turns.
//   the peek       a second dragon, drawn huge: while the page scrolls past a [data-peek="right|left"] element her
//                  head slides in from that edge of the screen, looks at the visitor (or the pointer) and goes back.
//
// One unrotated perspective camera per actor, moved sideways / up so that the actor's origin lands on its slot:
// a world unit at z = 0 is exactly 1 / k CSS pixels, so the ball can be aimed at a DOM element, and a figure high
// or low on the screen is seen a little from below or above, as a real toy would be.
//
// The canvas is absolutely positioned and moved by the scroll offset every frame, so between two frames it
// scrolls with the page and the figures never swim against the boxes they stand on.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { PlayerMeshFactory } from '../scene/playerMesh.js';
import { IntroDragon, loadDragonAsset } from '../scene/dragon.js';
import { createAmpFigure } from '../scene/ampFutbol.js';
import { AMP_SCRIPTS, STAND as AMP_STAND, blend as ampBlend } from '../scene/ampCelebrations.js';
import { createKlocuchFaceTexture } from '../scene/klocuchFigure.js';
import { getAmpKitTextures, AMP_COLORS } from '../fortress/kitTextures.js';
import { AMP_WISLA } from '../game/ampSquad.js';

const BASE = import.meta.env.BASE_URL;
const FOV = 18;
const FRAME_H = 2.55; // world units a .fig-slot's height shows (the figure is 2.35 tall)
const HEAD_Y = 1.95; // his eyes above his soles
const LOOK_DEPTH = 2.4; // how far in front of him the pointer is taken to be (smaller = the head turns more)
const LOOK_HOLD_MS = 6000; // he keeps looking this long after the pointer stopped
const FEET_AT = 0.955; // where in the slot his soles are (share of its height)
const RUN_SPEED = 7.6; // u/s
const BALL_R = 0.44;
const DRAGON_FRAME_H = 11.2; // world units the .dragon-slot's height shows
const DRAGON_LOOK_DEPTH = 5.5; // as LOOK_DEPTH, for her
const DRAGON_FEET_AT = 0.86;
const FIRE_GAIN = 0.34; // share of the game's flame brightness (see DragonActor)
// the peek: her head from the edge of the screen (PeekDragon)
const PEEK_IN = 0.55; // s sliding in
const PEEK_HOLD = 2.6; // s looking at us
const PEEK_OUT = 0.42; // s going back
const PEEK_HEAD_U = 3.0; // world units that take the head's size on the screen (smaller = a bigger head)
const PEEK_YAW = 0.75; // how far she stands turned away from the camera (0 = nose at us, the body behind the head)
const PEEK_NECK = 0.5; // neck and head pitch while she looks straight at us (+ = down)
const PEEK_HEAD = -0.5;
const PEEK_FACE = 0.42; // head yaw (toward the screen's middle) with which she looks straight at the visitor
const PEEK_LOOK_DEPTH = 7; // as LOOK_DEPTH, for the big head
const PEEK_LINE = 0.55; // a [data-peek] element's top crossing this share of the screen height calls her
const PEEK_GAP_MS = 7000; // not more often than this
const PEEK_AGAIN_MS = 25000; // ...and from the same element
const FAKE_MATCH = Object.freeze({ phase: 'kickoff', players: Object.freeze([]) });
const BRICK_COLORS = [0xc8102e, 0xf4f6f9, 0x0a1f44, 0x2563d9, 0xffd34d, 0xf4f6f9];
const CONFETTI_N = 44;
const TRAIL_N = 26;
const CELEB_DUR = { jump: 2.1, plane: 2.2, knee: 2.35, kiss: 2.4 };
const CELEB_ORDER = ['jump', 'plane', 'knee', 'kiss'];
const JUGGLE = { contacts: [0.55, 1.08, 1.61, 2.14], end: 2.7, top: 4.6, contactY: 0.6, apex: 1.55, z: 0.72 };
const POSE = ['legL', 'legR', 'armL', 'armR', 'sprL', 'sprR', 'lift', 'pitch', 'roll', 'head'];

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const bump = (t, c, w) => Math.exp(-(((t - c) / w) ** 2));
const reducedMQ = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const reduced = () => Boolean(reducedMQ?.matches);
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

/** The match ball, centred and scaled to the game's radius (as scene/ballMesh.js does). */
async function loadBall(loader) {
  try {
    const gltf = await loader.loadAsync(`${BASE}assets/ball.glb`);
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    model.position.sub(box.getCenter(new THREE.Vector3()));
    const wrapper = new THREE.Group();
    wrapper.add(model);
    wrapper.scale.setScalar(BALL_R / (Math.max(size.x, size.y, size.z) * 0.5 || 1));
    wrapper.traverse((o) => {
      if (o.isMesh && o.material && 'roughness' in o.material) o.material.roughness = Math.min(o.material.roughness ?? 0.25, 0.28);
    });
    return wrapper;
  } catch {
    return new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.35 }));
  }
}

/** Studio light with the night-stadium accents (the same rig as the menu's figures, ui/liveMinifig.js). */
function studioLights(scene) {
  scene.add(new THREE.HemisphereLight(0xe6ecff, 0x1b2645, 1.3));
  const key = new THREE.DirectionalLight(0xfff3e2, 2.7);
  key.position.set(2.4, 4.6, 6.2);
  const fill = new THREE.DirectionalLight(0xdce6ff, 0.65);
  fill.position.set(-4.5, 1.6, 4);
  const rimRed = new THREE.DirectionalLight(0xff2b3d, 1.7);
  rimRed.position.set(-5, 3.2, -4.2);
  const rimBlue = new THREE.DirectionalLight(0x6d98ff, 1.35);
  rimBlue.position.set(5, 3.6, -4.2);
  scene.add(key, fill, rimRed, rimBlue);
}

/** Put an unrotated camera so the world origin lands on (px, py) and a world unit at z = 0 is 1 / k pixels. */
function frameCamera(camera, px, py, k, W, H) {
  const dist = (k * H) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  camera.aspect = W / H;
  camera.near = Math.max(0.5, dist - 60);
  camera.far = dist + 120;
  camera.position.set((W / 2 - px) * k, (py - H / 2) * k, dist);
  camera.rotation.set(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

// ---------------------------------------------------------------------------------------------
// Brick confetti (world space of the hero's scene)
// ---------------------------------------------------------------------------------------------
class Confetti {
  constructor(scene) {
    this.geo = new THREE.BoxGeometry(0.17, 0.1, 0.17);
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.02 });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, CONFETTI_N);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    const col = new THREE.Color();
    for (let i = 0; i < CONFETTI_N; i++) this.mesh.setColorAt(i, col.setHex(BRICK_COLORS[i % BRICK_COLORS.length]));
    this.parts = Array.from({ length: CONFETTI_N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, delay: 0 }));
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    scene.add(this.mesh);
  }

  /** @param {number} n how many bricks @param {number} power launch speed scale */
  burst(x, y, z, n = 22, power = 1, delay = 0) {
    let left = n;
    for (const p of this.parts) {
      if (left <= 0) break;
      if (p.life > 0) continue;
      left--;
      const a = Math.random() * Math.PI * 2;
      const sp = (0.8 + Math.random() * 1.8) * power;
      p.p.set(x + (Math.random() - 0.5) * 0.4, y + Math.random() * 0.3, z + Math.random() * 0.2);
      p.v.set(Math.cos(a) * sp, (3.2 + Math.random() * 2.8) * power, Math.sin(a) * sp * 0.5 + 0.5);
      p.r.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      p.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      p.life = 1.3 + Math.random() * 0.5;
      p.delay = delay;
    }
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < CONFETTI_N; i++) {
      const p = this.parts[i];
      let sc = 0;
      if (p.life > 0) {
        any = true;
        if (p.delay > 0) p.delay -= dt;
        else {
          p.life -= dt;
          p.v.y -= 9.5 * dt;
          p.p.addScaledVector(p.v, dt);
          p.r.x += p.w.x * dt;
          p.r.y += p.w.y * dt;
          p.r.z += p.w.z * dt;
          sc = Math.min(1, Math.max(0, p.life) * 3);
        }
      }
      this._s.setScalar(sc);
      this._q.setFromEuler(p.r);
      this._m.compose(p.p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = any;
    return any;
  }
}

// ---------------------------------------------------------------------------------------------
// The ball of a shot: flight along an arc and the poster's dotted trail behind it
// ---------------------------------------------------------------------------------------------
class ShotBall {
  constructor(scene, ballModel) {
    this.mesh = ballModel.clone(true);
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.trailPos = new Float32Array(TRAIL_N * 3);
    this.trailAge = new Float32Array(TRAIL_N).fill(1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.trailAge, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uPx: { value: 9 } };
    this.trail = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: /* glsl */ `
          attribute float aAge;
          uniform float uPx;
          varying float vAge;
          void main() {
            vAge = aAge;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aAge >= 1.0 ? 0.0 : uPx * (1.0 - 0.35 * aAge);
          }`,
        fragmentShader: /* glsl */ `
          varying float vAge;
          void main() {
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float d = dot(p, p);
            if (d > 1.0 || vAge >= 1.0) discard;
            float a = smoothstep(1.0, 0.55, d) * (1.0 - vAge);
            gl_FragColor = vec4(vec3(1.0, 0.965, 0.847) * a, a);
          }`,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      })
    );
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 5;
    this.trail.visible = false;
    scene.add(this.trail);
    this._next = 0;
    this._gap = 0;
    this.flight = null;
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
  }

  /** Rest at a point (before the strike). */
  place(x, y, z) {
    this.flight = null;
    this.mesh.visible = true;
    this.mesh.scale.setScalar(this._baseScale ?? (this._baseScale = this.mesh.scale.x));
    this.mesh.position.set(x, y, z);
  }

  hide() {
    this.flight = null;
    this.mesh.visible = false;
  }

  /** @param {() => {x:number,y:number}} aim the target in world units, asked again every frame (the page may scroll) */
  launch(aim, dur, onHit) {
    this.from.copy(this.mesh.position);
    this.flight = { t: 0, dur, aim, onHit, hit: false };
    this._gap = 0;
  }

  update(dt, pxRatio) {
    this.uniforms.uPx.value = 9 * pxRatio;
    let trailAlive = false;
    for (let i = 0; i < TRAIL_N; i++) {
      if (this.trailAge[i] >= 1) continue;
      this.trailAge[i] = Math.min(1, this.trailAge[i] + dt / 0.9);
      trailAlive = true;
    }
    const f = this.flight;
    if (f) {
      f.t += dt;
      const base = this._baseScale ?? 1;
      if (!f.hit) {
        const u = clamp01(f.t / f.dur);
        const a = f.aim();
        this.to.set(a.x, a.y, 0);
        const lift = Math.sin(u * Math.PI) * Math.max(1.4, Math.abs(this.to.x - this.from.x) * 0.2);
        this.mesh.position.lerpVectors(this.from, this.to, u);
        this.mesh.position.y += lift;
        this.mesh.rotation.x -= dt * 22;
        this.mesh.rotation.z -= dt * 9;
        this.mesh.scale.setScalar(base * (1 - 0.3 * u));
        // a dot of the trail every 0.55 world units
        this._gap += dt;
        if (this._gap > 0.034) {
          this._gap = 0;
          const i = this._next;
          this._next = (this._next + 1) % TRAIL_N;
          this.trailPos[i * 3] = this.mesh.position.x;
          this.trailPos[i * 3 + 1] = this.mesh.position.y;
          this.trailPos[i * 3 + 2] = this.mesh.position.z;
          this.trailAge[i] = 0;
          trailAlive = true;
        }
        if (u >= 1) {
          f.hit = true;
          f.t = 0;
          f.onHit?.();
        }
      } else {
        // in the net: it drops and fades
        this.mesh.position.y -= dt * (1.5 + f.t * 6);
        this.mesh.scale.setScalar(base * 0.7 * (1 - smoothstep(0.3, 0.6, f.t)));
        if (f.t > 0.6) this.hide();
      }
    }
    this.trail.visible = trailAlive;
    if (trailAlive) {
      this.trail.geometry.attributes.position.needsUpdate = true;
      this.trail.geometry.attributes.aAge.needsUpdate = true;
    }
    return Boolean(this.flight) || trailAlive;
  }
}

// ---------------------------------------------------------------------------------------------
// Ángel Rodado
// ---------------------------------------------------------------------------------------------
class Hero {
  constructor({ factory, player, ballModel, scene, hooks }) {
    this.hooks = hooks;
    this.scene = scene;
    this.visual = factory.createPlayerVisual({ id: 'lm_about_hero', team: 'red', slot: 1, isGK: false, playerData: player });
    this.root = this.visual.root;
    scene.add(this.root);
    this.root.visible = false;
    this.state = {
      id: 'lm_about_hero',
      team: 'red',
      slot: 1,
      isGK: false,
      data: player,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      speed: 0,
      yaw: 0.22,
      animState: 'idle',
      kickTimer: 0,
      kickContactIn: 0,
    };
    this.created = performance.now();
    this._ready = false;
    this.clock = 0;
    this.home = null; // the slot he stands in
    this.mode = 'away'; // away | drop | enter | stand
    this.xOff = 0; // px from the slot's middle
    this.px = 0; // his soles on the canvas (CSS px) and the scale there
    this.py = 0;
    this.k = 0.01;
    this.act = null; // { kind, t, ... } what he is doing in the slot
    this.celeb = null;
    this.celebIndex = 0;
    this.juggle = null;
    this.nextJuggle = 5;
    this.jugBall = ballModel.clone(true);
    this.jugBall.visible = false;
    this.visual.yawGroup.add(this.jugBall);
    this.ball = new ShotBall(scene, ballModel);
    this.confetti = new Confetti(scene);
    this.pointer = { x: 0, y: 0, at: -1e9 };
    this._P = {};
    this._C = {};
    this._box = new THREE.Box3();
    this._overlay = (v, step) => this._applyOverlay(v, step);
  }

  /** All print textures decoded (or waited long enough): he is not shown half dressed. */
  isReady(now) {
    if (this._ready) return true;
    let ok = true;
    for (const m of this.visual.ownedMaterials || []) {
      const img = m?.map?.image;
      if (m?.map && !(img && img.width > 0 && img.complete !== false)) {
        ok = false;
        break;
      }
    }
    if (ok || now - this.created > 4500) this._ready = true;
    return this._ready;
  }

  /** The slot to stand in changed (null: none on screen). */
  setHome(slot, W) {
    if (slot === this.home) return;
    const first = this.home === null && this.mode === 'away' && !this._everShown;
    this.home = slot;
    this._endAct();
    if (!slot) {
      this.mode = 'away';
      return;
    }
    this._everShown = true;
    const r = slot.rect;
    const cx = r.left + r.width / 2;
    if (reduced()) {
      this.mode = 'stand';
      this.xOff = 0;
      this._arrive();
    } else if (first && slot.act === 'idle') {
      // the page opens on him: dropped onto the card like a brick
      this.mode = 'drop';
      this.xOff = 0;
      this.state.pos.y = 4.2;
      this._dropV = 0;
      this.visual.hasSynced = false;
    } else {
      this.mode = 'enter';
      this.xOff = slot.enter < 0 ? -(cx + r.height * 0.5) : W - cx + r.height * 0.5;
      this.visual.hasSynced = false;
    }
  }

  _endAct() {
    this.act = null;
    this.celeb = null;
    this.juggle = null;
    this.jugBall.visible = false;
    this.state.kickTimer = 0;
    this.state.kickContactIn = 0;
    this.state.kickKind = null;
    if (!this.ball.flight) this.ball.hide();
    this.hooks.onCharge?.(0, false);
  }

  _arrive() {
    const kind = this.home?.act || 'idle';
    this.act = { kind, t: 0, done: false };
    this.nextJuggle = this.clock + 4 + Math.random() * 3;
    if (kind === 'celebrate' && !reduced()) this.celebrate('knee');
  }

  /** A click / tap on him. */
  poke() {
    if (this.mode !== 'stand' || !this.act) return false;
    if (this.act.kind === 'shoot') {
      if (this.act.phase && this.act.phase !== 'after') return false;
      this._startShot(true);
    } else {
      this.celebrate();
    }
    return true;
  }

  celebrate(kind) {
    const order = CELEB_ORDER;
    const k = CELEB_DUR[kind] ? kind : order[this.celebIndex++ % order.length];
    this.celeb = { kind: k, t: 0, dur: CELEB_DUR[k] };
    this.juggle = null;
    this.jugBall.visible = false;
    this.nextJuggle = this.clock + 6;
    this.visual._fidget = null;
    if (!reduced()) this.confetti.burst(0, 2.4, 0.3, 24, 1, k === 'knee' ? 0.45 : 0.25);
    this.hooks.onCelebrate?.(k);
    return k;
  }

  _startShot(byClick) {
    this.act.phase = 'charge';
    this.act.t = 0;
    this.act.byClick = Boolean(byClick);
    this.celeb = null;
    this.juggle = null;
    this.jugBall.visible = false;
  }

  /** Where the slot's target element is, in his world units. */
  _aim() {
    const el = this.home?.target;
    if (!el) return { x: 8, y: 2 };
    const r = el.getBoundingClientRect();
    const a = this.act?.aim || { u: 0.5, v: 0.45 };
    return { x: (r.left + r.width * a.u - this.px) * this.k, y: (this.py - (r.top + r.height * a.v)) * this.k };
  }

  update(dt, now, W) {
    const v = this.visual;
    const s = this.state;
    const slot = this.home;
    this.clock += dt;
    s.vel.x = 0;
    s.speed = 0;
    s.animState = 'idle';
    let face = null;
    let yaw = 0.22 + Math.sin(this.clock * 0.21) * 0.14;

    if (this.mode === 'drop') {
      this._dropV += 26 * dt;
      s.pos.y = Math.max(0, s.pos.y - this._dropV * dt);
      face = 'cheer';
      if (s.pos.y <= 0) {
        this.mode = 'stand';
        this._arrive();
        this.confetti.burst(0, 0.2, 0.3, 14, 0.7);
        this.hooks.onLand?.();
      }
    } else if (this.mode === 'enter') {
      const dir = this.xOff > 0 ? -1 : 1;
      const dist = Math.abs(this.xOff) * this.k; // world units to go
      const speed = Math.min(RUN_SPEED, 1.6 + dist * 4.2); // eases up over the last strides
      const stepPx = (speed * dt) / this.k;
      if (Math.abs(this.xOff) <= stepPx) {
        this.xOff = 0;
        this.mode = 'stand';
        this._arrive();
      } else {
        this.xOff += dir * stepPx;
        s.vel.x = dir * speed;
        s.speed = speed;
        yaw = dir * 1.28; // side on, a little toward the camera
      }
    }

    const act = this.mode === 'stand' ? this.act : null;
    if (act) {
      act.t += dt;
      if (act.kind === 'shoot') {
        const tx = this._aim().x;
        const side = tx >= 0 ? 1 : -1;
        const aimYaw = side * 1.12;
        if (!act.phase && !act.done && !reduced() && slot.vis > 0.72 && act.t > 0.35) this._startShot(false);
        if (act.phase === 'charge') {
          yaw = aimYaw;
          face = 'focused';
          const c = clamp01(act.t / 1.15);
          this.hooks.onCharge?.(c, true);
          if (!this.ball.flight) this.ball.place(Math.sin(aimYaw) * 0.82 + 0.18 * side, BALL_R, Math.cos(aimYaw) * 0.82 + 0.25);
          if (c >= 1) {
            act.phase = 'wind';
            act.t = 0;
            act.aim = { u: 0.22 + Math.random() * 0.56, v: 0.3 + Math.random() * 0.3 };
            s.kickKind = 'shot';
            s.kickPower = 1;
            s.kickContactIn = 0.3;
            s.kickTimer = 0.95;
          }
        } else if (act.phase === 'wind') {
          yaw = aimYaw;
          face = 'effort';
          s.kickContactIn = Math.max(0, s.kickContactIn - dt);
          s.kickTimer = Math.max(0, s.kickTimer - dt);
          if (s.kickContactIn <= 0) {
            act.phase = 'fly';
            act.t = 0;
            this.hooks.onKick?.(act.byClick);
            this.ball.launch(
              () => this._aim(),
              0.58,
              () => {
                this.hooks.onGoal?.(Boolean(this.act?.byClick));
                if (this.act?.kind === 'shoot') {
                  this.act.phase = 'after';
                  this.act.t = 0;
                  this.act.done = true;
                  this.celebrate('jump');
                }
              }
            );
          }
        } else if (act.phase === 'fly') {
          yaw = aimYaw;
          face = 'effort';
          s.kickTimer = Math.max(0, s.kickTimer - dt);
        } else if (act.phase === 'after') {
          s.kickTimer = Math.max(0, s.kickTimer - dt);
          this.hooks.onCharge?.(Math.max(0, 1 - act.t * 1.6), false);
        }
      } else if (act.kind === 'celebrate') {
        if (!this.celeb && !reduced() && act.t > 5.5 && slot.vis > 0.5) {
          act.t = 0;
          this.celebrate();
        }
      }
      // keepy-uppies while he waits
      if (!reduced() && !this.celeb && !this.juggle && !act.phase && this.clock > this.nextJuggle) {
        if (v._fidget) this.nextJuggle = this.clock + 1.2;
        else {
          this.juggle = { t: 0 };
          this.nextJuggle = this.clock + 8 + Math.random() * 8;
          v._fidget = null;
        }
      }
      if (!reduced() && !v._fidget && Number.isFinite(v._fidgetAt) && v._fidgetAt - v._idleT > 6) v._fidgetAt = v._idleT + 2.5 + Math.random() * 5;
    }

    s.yaw = yaw;
    if (this.celeb) face = 'joy';
    else if (this.juggle) face = 'focused';
    v.faceExprOverride = face;
    v.poseOverride = this.celeb || this.juggle ? this._overlay : null;
    v.sync(s, dt, { elapsed: this.clock, match: FAKE_MATCH, yawConvention: 'z_forward' });
    this._lookAtPointer(dt, now, this.mode === 'stand' && !this.celeb && !this.juggle && !act?.phase);
    if (v.controlRingGroup) v.controlRingGroup.visible = false;
    if (v.passRingMesh) v.passRingMesh.visible = false;
    if (v.teamRingMesh) v.teamRingMesh.visible = false;
    if (v.nametagSprite) v.nametagSprite.visible = false;
    if (!this.juggle) this.jugBall.visible = false;
  }

  /**
   * His head follows the pointer, sideways and up / down, for as long as it keeps moving (and a few seconds after).
   * The pointer is taken as a point a little in front of the page, so with the pointer on him he looks straight out
   * of the screen. Written onto the head after the game's own pose (which sets the head again every frame).
   */
  _lookAtPointer(dt, now, free) {
    const head = this.visual.nodes?.head;
    if (!head) return;
    const L = this._look || (this._look = { yaw: 0, nod: 0, w: 0 });
    const on = free && now - this.pointer.at < LOOK_HOLD_MS;
    if (on) {
      const dx = (this.pointer.x - this.px) * this.k; // world units right of him
      const dy = (this.py - this.pointer.y) * this.k - HEAD_Y; // ...and above his eyes
      const yaw = Math.atan2(dx, LOOK_DEPTH) - (this.visual.curYaw ?? this.state.yaw);
      const nod = -Math.atan2(dy, Math.hypot(dx, LOOK_DEPTH)) * 0.85;
      const ease = 1 - Math.exp(-dt * 11);
      L.yaw += (Math.max(-1.15, Math.min(1.15, yaw)) - L.yaw) * ease;
      L.nod += (Math.max(-0.5, Math.min(0.42, nod)) - L.nod) * ease;
    }
    L.w += ((on ? 1 : 0) - L.w) * (1 - Math.exp(-dt * (on ? 9 : 3.5)));
    if (L.w < 0.002) return;
    head.rotation.y += (L.yaw - head.rotation.y) * L.w;
    head.rotation.x += L.nod * L.w;
  }

  // ---- pose overlay: the celebrations and keepy-uppies of the menu's figures (ui/liveMinifig.js) ----
  _applyOverlay(v, step) {
    const P = this._P;
    P.legL = v.curLegL;
    P.legR = v.curLegR;
    P.armL = v.curArmL;
    P.armR = v.curArmR;
    P.sprL = v.curArmSpreadL;
    P.sprR = v.curArmSpreadR;
    P.lift = v.bodyPivot.position.y;
    P.pitch = v.curBodyPitch;
    P.roll = v.curBodyRoll;
    P.head = v.curHeadYaw;
    let spin = 0;
    let lockW = 0;
    let elbL = 0;

    if (this.juggle) this._juggle(P, step);
    if (this.celeb) {
      const c = this.celeb;
      c.t += step;
      if (c.t >= c.dur) {
        this.celeb = null;
      } else {
        const C = this._C;
        for (const k of POSE) C[k] = P[k];
        C.elbL = 0;
        const r = celebPose(C, c.kind, c.t, c.dur);
        const w = smoothstep(0, 0.16, c.t) * (1 - smoothstep(c.dur - 0.32, c.dur, c.t));
        for (const k of POSE) P[k] += (C[k] - P[k]) * w;
        elbL = C.elbL * w;
        spin = r.spin;
        lockW = r.lock * w;
      }
    }

    const sign = v.limbSwingSign || 1;
    const n = v.nodes || {};
    if (n.legL) n.legL.rotation.x = P.legL * sign;
    if (n.legR) n.legR.rotation.x = P.legR * sign;
    if (n.armL) {
      n.armL.rotation.x = P.armL * sign;
      n.armL.rotation.z = P.sprL * sign;
    }
    if (n.armR) {
      n.armR.rotation.x = P.armR * sign;
      n.armR.rotation.z = P.sprR * sign;
    }
    if (n.elbowL && (elbL > 0 || this._elbBent)) {
      n.elbowL.rotation.set(-elbL, 0, -0.16 * Math.min(1, elbL));
      this._elbBent = elbL > 0;
    }
    if (n.head) n.head.rotation.y = P.head;
    v.bodyPivot.position.y = P.lift;
    v.bodyPivot.rotation.x = P.pitch;
    v.bodyPivot.rotation.z = P.roll;
    v.bodyPivot.rotation.y = spin;

    if (lockW > 0.001 && n.legL && n.legR) {
      // kneeling: drop the body until the folded legs rest on the ground
      v.root.updateMatrixWorld(true);
      const box = this._box.makeEmpty();
      box.expandByObject(n.legL, true);
      box.expandByObject(n.legR, true);
      if (Number.isFinite(box.min.y)) v.bodyPivot.position.y -= box.min.y * lockW;
    }
    const lift = Math.max(0, v.bodyPivot.position.y);
    v.shadowMesh?.scale.set(1 + lift * 0.25, 1 + lift * 0.25, 1);
    if (v.shadowMat) v.shadowMat.opacity = 0.42 / (1 + lift * 0.55);
  }

  _juggle(P, step) {
    const J = this.juggle;
    J.t += step;
    const t = J.t;
    const { contacts, end, top, contactY, apex, z } = JUGGLE;
    const ball = this.jugBall;
    if (t >= end) {
      this.juggle = null;
      ball.visible = false;
      return;
    }
    const foot = (i) => (i % 2 === 0 ? -0.24 : 0.24); // right foot (-X) first
    let y;
    let x;
    const last = contacts.length - 1;
    if (t < contacts[0]) {
      const u = t / contacts[0];
      y = top - (top - contactY) * u * u;
      x = foot(0);
    } else if (t < contacts[last]) {
      let i = 0;
      while (t >= contacts[i + 1]) i++;
      const u = (t - contacts[i]) / (contacts[i + 1] - contacts[i]);
      y = contactY + 4 * (apex - contactY) * u * (1 - u);
      x = foot(i) + (foot(i + 1) - foot(i)) * u;
    } else {
      const s = t - contacts[last];
      y = contactY + 9 * s;
      x = foot(last);
    }
    ball.visible = true;
    ball.position.set(x, y, z);
    ball.rotation.x += step * 9;
    const w = smoothstep(0, 0.3, t) * (1 - smoothstep(end - 0.35, end, t));
    let kickR = 0;
    let kickL = 0;
    contacts.forEach((c, i) => {
      const k = 0.85 * bump(t, c - 0.02, 0.1);
      if (i % 2 === 0) kickR += k;
      else kickL += k;
    });
    P.legR += (-kickR - P.legR) * w;
    P.legL += (-kickL - P.legL) * w;
    P.sprL += (0.38 - P.sprL) * w;
    P.sprR += (-0.38 - P.sprR) * w;
    P.armL += (-0.35 - P.armL) * w;
    P.armR += (-0.35 - P.armR) * w;
    P.pitch += 0.06 * w;
    P.head += (x * 0.6 - P.head) * w;
  }
}

/** Writes a celebration pose into C (pre-filled with the idle pose); returns { spin, lock }. */
function celebPose(C, kind, t, dur) {
  let spin = 0;
  let lock = 0;
  if (kind === 'jump') {
    // crouch, leap with both fists up, then fist pumps on little hops
    if (t < 0.24) {
      const k = smoothstep(0, 0.24, t);
      C.pitch = 0.2 * k;
      C.armL = 0.55 * k;
      C.armR = 0.55 * k;
      C.sprL = 0.25;
      C.sprR = -0.25;
      C.legL = -0.15 * k;
      C.legR = 0.15 * k;
    } else if (t < 0.84) {
      const u = (t - 0.24) / 0.6;
      C.lift = Math.sin(u * Math.PI) * 0.72;
      C.armL = -2.95;
      C.armR = -2.95;
      C.sprL = 0.3;
      C.sprR = -0.3;
      C.legL = -0.4 * Math.sin(u * Math.PI);
      C.legR = 0.3 * Math.sin(u * Math.PI);
      C.pitch = -0.12;
      C.head = 0;
    } else {
      const u = t - 0.84;
      const beat = Math.sin(u * 9);
      C.lift = Math.abs(Math.sin(u * 9)) * 0.16;
      C.armR = -2.55 - 0.4 * Math.max(0, beat);
      C.sprR = -0.18;
      C.armL = -0.85 + 0.25 * beat;
      C.sprL = 0.42;
      C.pitch = -0.06;
      C.head = Math.sin(u * 4) * 0.3;
      C.legL = 0;
      C.legR = 0;
    }
  } else if (kind === 'plane') {
    // arms straight out, banking, one full lap on the spot (the back shows the name and number)
    const turnEnd = dur - 0.4;
    const u = clamp01((t - 0.12) / (turnEnd - 0.12));
    spin = Math.PI * 2 * (u * u * (3 - 2 * u));
    const s = Math.sin(t * 13);
    C.armL = -0.05;
    C.armR = -0.05;
    C.sprL = 1.52;
    C.sprR = -1.52;
    C.roll = Math.sin(t * 4.6) * 0.34;
    C.pitch = 0.14;
    C.legL = s * 0.5;
    C.legR = -s * 0.5;
    C.lift = Math.abs(s) * 0.07;
    C.head = -C.roll * 0.6;
  } else if (kind === 'knee') {
    // drop onto the knees, lean back and roar with both fists to the sky
    const drop = smoothstep(0.05, 0.4, t);
    const pump = Math.sin(t * 9) * 0.16;
    C.pitch = -0.28 * drop;
    C.lift = 0;
    C.legL = (1.57 - C.pitch) * drop;
    C.legR = C.legL;
    C.armL = -2.85 + pump;
    C.armR = -2.85 - pump;
    C.sprL = 0.42;
    C.sprR = -0.42;
    C.roll = 0;
    C.head = Math.sin(t * 3.2) * 0.2;
    lock = drop;
  } else {
    // kiss: the left hand on the crest, two kisses with a bow, then both arms up with a hop
    C.legL = 0;
    C.legR = 0;
    C.roll = 0;
    if (t < 1.4) {
      const k = Math.max(smoothstep(0.3, 0.52, t) * (1 - smoothstep(0.68, 0.86, t)), smoothstep(0.9, 1.1, t) * (1 - smoothstep(1.22, 1.4, t)));
      C.armL = -1.05 - 0.45 * k;
      C.sprL = -0.85;
      C.elbL = 0.5 + 0.6 * k;
      C.armR = 0.04;
      C.sprR = -0.1;
      C.pitch = 0.04 + 0.16 * k;
      C.lift = 0;
      C.head = 0.32 * k;
    } else {
      const hop = Math.max(0, Math.sin(((t - 1.4) * Math.PI) / 0.55));
      C.armL = -2.95;
      C.armR = -2.95;
      C.sprL = 0.16;
      C.sprR = -0.16;
      C.pitch = -0.12;
      C.lift = hop * 0.34;
      C.head = 0;
    }
  }
  return { spin, lock };
}

/** Night light for the dragon: a warm key from the front, the fire's orange and a cool blue from behind. */
function dragonLights(scene, side = 1) {
  scene.add(new THREE.HemisphereLight(0xcfd9ff, 0x1c1016, 1.25));
  const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
  key.position.set(-6 * side, 14, 20);
  const rim = new THREE.DirectionalLight(0xff5a2c, 2.2);
  rim.position.set(10 * side, 8, -14);
  const cool = new THREE.DirectionalLight(0x6d98ff, 1.1);
  cool.position.set(-14 * side, 6, -8);
  scene.add(key, rim, cool);
}

// ---------------------------------------------------------------------------------------------
// The dragon on her perch
// ---------------------------------------------------------------------------------------------
class DragonActor {
  constructor(asset, hooks) {
    this.hooks = hooks;
    this.scene = new THREE.Scene();
    dragonLights(this.scene);
    this.camera = new THREE.PerspectiveCamera(22, 1, 1, 400);
    this.dragon = new IntroDragon(asset);
    this.scene.add(this.dragon.group, ...this.dragon.extras);
    // The game draws her fire over an opaque frame. Here the canvas is see-through, and an additive material also
    // adds its alpha: the page behind every flame sprite went black. The colour still adds, the alpha is left alone,
    // so the flames light up the page behind the canvas instead of covering it.
    for (const extra of this.dragon.extras) {
      extra.traverse((o) => {
        const m = o.material;
        if (!m || m.blending !== THREE.AdditiveBlending) return;
        m.blending = THREE.CustomBlending;
        m.blendEquation = THREE.AddEquation;
        // (the flame sprites are far bigger on the page than on the pitch and pile up to plain white: a constant
        // factor keeps the yellow and orange of the flame, and the text under it readable)
        m.blendSrc = m.isShaderMaterial ? THREE.ConstantAlphaFactor : THREE.SrcAlphaFactor;
        m.blendAlpha = FIRE_GAIN;
        m.blendDst = THREE.OneFactor;
        m.blendSrcAlpha = THREE.ZeroFactor;
        m.blendDstAlpha = THREE.OneFactor;
        m.needsUpdate = true;
      });
    }
    this.t = 0;
    this.roarT = -1; // seconds into the roar, < 0 = calm
    this.st = {
      visible: true,
      mode: 'perch',
      pos: new THREE.Vector3(0, 0, 0),
      yaw: -0.82,
      pitch: 0.06,
      bank: 0,
      scale: 1,
      flapRate: 0.32,
      roar: 0,
      fire: 0,
      sweep: 0,
      lift: 1.9,
      pose: {},
      poseRate: 7,
    };
    this.look = { yaw: 0, pitch: 0, w: 0 };
    this._head = new THREE.Vector3();
  }

  get busy() {
    return this.roarT >= 0 || this.dragon.fire.alive > 0;
  }

  roar() {
    if (this.roarT >= 0 && this.roarT < 3.1) return false;
    this.roarT = 0;
    return true;
  }

  /**
   * @param {number} dt
   * @param {{ x: number, y: number, at: number, now: number, k: number, W: number, H: number }} ptr the pointer
   *   (CSS px in the viewport, when it last moved), world units per px and the canvas size
   */
  update(dt, ptr) {
    const st = this.st;
    this.t += dt;
    let roar = 0;
    let fire = 0;
    if (this.roarT >= 0) {
      const t = (this.roarT += dt);
      roar = smoothstep(0, 0.45, t) * (1 - smoothstep(2.9, 3.5, t));
      fire = reduced() ? 0 : smoothstep(0.5, 0.75, t) * (1 - smoothstep(2.55, 2.85, t));
      const onFire = fire > 0.05;
      if (onFire !== this._onFire) {
        this._onFire = onFire;
        this.hooks.onFire?.(onFire);
      }
      if (t > 3.6) this.roarT = -1;
    }
    // Her eyes on the pointer: where her head is on the page (last frame's pose), then the angles from there to the
    // pointer, taken as a point a little in front of the page. Sideways it is the neck and head yaw on top of the
    // way she stands, up and down the neck and head pitch. With the pointer still for a while she looks ahead again.
    const L = this.look;
    const following = ptr.now - ptr.at < LOOK_HOLD_MS;
    if (following) {
      this.camera.updateMatrixWorld();
      const h = this._head.copy(this.dragon._mouthPos).project(this.camera);
      const dx = (ptr.x - (h.x * 0.5 + 0.5) * ptr.W) * ptr.k;
      const dy = ((1 - (h.y * 0.5 + 0.5)) * ptr.H - ptr.y) * ptr.k; // up
      const yaw = Math.atan2(dx, DRAGON_LOOK_DEPTH) - st.yaw;
      const pitch = -Math.atan2(dy, Math.hypot(dx, DRAGON_LOOK_DEPTH)); // + = down
      const ease = 1 - Math.exp(-dt * 9);
      L.yaw += (Math.max(-0.95, Math.min(1.3, yaw)) - L.yaw) * ease;
      L.pitch += (Math.max(-1.0, Math.min(0.6, pitch)) - L.pitch) * ease;
    }
    L.w += ((following ? 1 : 0) - L.w) * (1 - Math.exp(-dt * (following ? 8 : 2.5)));
    const calm = (1 - roar) * L.w;
    // calm: wings folded up, slow breath, the head on the pointer; roaring: she rears, wings beating
    const breath = Math.sin(this.t * 1.1);
    st.roar = roar;
    st.fire = fire;
    st.flapRate = 0.3 + 1.9 * roar;
    const idleSweep = roar > 0.1 ? Math.sin(this.t * 2.3) * 0.22 : Math.sin(this.t * 0.45) * 0.12;
    st.sweep = idleSweep * (1 - calm) + L.yaw * calm;
    st.pose.spread = 0.2 + 0.36 * roar + 0.02 * breath;
    st.pose.flapAmp = 0.06 + 0.42 * roar;
    st.pose.neck = 0.62 - 0.12 * roar + 0.03 * breath + 0.4 * L.pitch * calm;
    st.pose.head = 0.12 - 0.52 * roar - 0.03 * breath + 0.75 * L.pitch * calm; // not thrown right back: the fire goes out over the page
    st.pose.tail = 0.1 + 0.06 * breath;
    this.dragon.update(dt, st, this.camera);
  }
}

// ---------------------------------------------------------------------------------------------
// The AMP futbol player
// ---------------------------------------------------------------------------------------------
const AMP_YAW = 0.3; // how far he stands turned (his crutches apart, the empty side of his shorts in view)
const AMP_MOVES = [
  { id: 'ampFlip', dur: 4.4 },
  { id: 'ampKiss', dur: 4.6 },
];
class AmpActor {
  constructor(maxAnisotropy) {
    const man = AMP_WISLA.find((p) => p.slug === 'kaplon');
    const side = man.stumpSide;
    const color = AMP_COLORS.red;
    const textures = getAmpKitTextures('red', man, { logoLeg: side === 'L' ? 'R' : 'L', maxAnisotropy });
    textures.face = createKlocuchFaceTexture(man, maxAnisotropy);
    this.amp = createAmpFigure({
      role: 'player',
      side,
      textures,
      colors: { skin: man.skinHex, hair: man.hairHex, jersey: color, glove: '#1B2028', bootStripe: color },
      look: man,
      preset: 'standard',
      height: 2.35,
      crutch: { lower: color },
      maxAnisotropy,
    });
    this.scene = new THREE.Scene();
    studioLights(this.scene);
    this.scene.add(this.amp.group);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 200);
    // what a celebration's script needs of its actor: here he stays on his spot
    this.man = { yaw: AMP_YAW, speed: 0, turnRate: 0, x: 0, z: 0, ampPhase: 0, visual: { stumpRight: side === 'R' }, steer() {}, move() {} };
    this.ctl = { runYaw: () => AMP_YAW, faceCameraYaw: () => AMP_YAW, noTurf: true };
    this.t = 0;
    this.move = null; // { id, dur, t }
    this.next = 0;
    this.hello = -1; // seconds into the greeting; < 0 = not yet
    this.head = 0;
    this.nod = 0;
  }

  play() {
    if (this.move && this.move.t < this.move.dur - 0.6) return false;
    this.move = { ...AMP_MOVES[this.next++ % AMP_MOVES.length], t: 0 };
    this.man.ampPhase = 0;
    return true;
  }

  update(dt, ptr, seen) {
    this.t += dt;
    if (seen && this.hello < 0) this.hello = 0;
    if (this.hello >= 0) this.hello += dt;
    // standing: a slow breath, his eyes on the pointer, one crutch up to the stands as he comes on the screen
    const still = reduced();
    const breath = still ? 0 : Math.sin(this.t * 1.7);
    const look = ptr.now - ptr.at < LOOK_HOLD_MS && !still;
    const ease = 1 - Math.exp(-dt * 7);
    this.head += ((look ? Math.max(-0.7, Math.min(0.7, Math.atan2((ptr.x - ptr.px) * ptr.k, LOOK_DEPTH) - AMP_YAW)) : 0) - this.head) * ease;
    this.nod += ((look ? Math.max(-0.35, Math.min(0.35, Math.atan2((ptr.y - ptr.py) * ptr.k + HEAD_Y, LOOK_DEPTH))) : -0.05) - this.nod) * ease;
    const stand = {
      ...AMP_STAND,
      // (frames are written for a missing right leg and mirrored for the other side)
      p: { ...AMP_STAND.p, lean: 0.03 + 0.015 * breath, head: this.head * (this.man.visual.stumpRight ? 1 : -1), nod: this.nod },
    };
    const up = still ? 0 : smoothstep(0.7, 1.2, this.hello) * (1 - smoothstep(2.9, 3.4, this.hello));
    let f = up > 0 ? ampBlend(stand, { ...stand, tips: { L: stand.tips.L, R: [-0.95 + Math.sin(this.t * 5) * 0.18, 1.95, 0.2] } }, up) : stand;
    const m = this.move;
    if (m) {
      m.t += dt;
      this.man.speed = m.t < 0.8 ? 4 : this.man.speed; // (the run before the leap, on the spot)
      const w = smoothstep(0, 0.2, m.t) * (1 - smoothstep(m.dur - 0.5, m.dur, m.t));
      f = ampBlend(f, AMP_SCRIPTS[m.id](this.ctl, this.man, Math.min(m.t, m.dur), dt, m.dur), w);
      if (m.t >= m.dur) this.move = null;
    }
    this.amp.group.rotation.y = AMP_YAW;
    this.amp.frame(f);
  }
}

// ---------------------------------------------------------------------------------------------
// The peek: her head, huge, from the edge of the screen
// ---------------------------------------------------------------------------------------------
class PeekDragon {
  constructor(asset) {
    this.scene = new THREE.Scene();
    dragonLights(this.scene);
    this.camera = new THREE.PerspectiveCamera(22, 1, 1, 400);
    this.dragon = new IntroDragon(asset); // (no fire here: her extras stay out of the scene)
    this.scene.add(this.dragon.group);
    this.st = {
      visible: true,
      mode: 'perch',
      pos: new THREE.Vector3(0, 0, 0),
      yaw: 0,
      pitch: 0,
      bank: 0,
      scale: 1,
      flapRate: 0.3,
      roar: 0,
      fire: 0,
      sweep: 0,
      lift: 1.9,
      pose: { spread: 0.12, flapAmp: 0.03, tail: 0.1 },
      poseRate: 10,
    };
    this.t = -1; // seconds into the peek, < 0 = out of sight
    this.side = 1; // 1 = from the right edge, -1 = from the left
    this.hold = PEEK_HOLD;
    this.startedAt = 0;
    this.look = { yaw: 0, pitch: 0 };
    this._c = new THREE.Vector3();
    this.dragon.update(1 / 60, this.st, this.camera); // posed and visible, so her shaders can be compiled ahead
  }

  get active() {
    return this.t >= 0;
  }

  /** @param {number} side 1 = from the right edge, -1 = from the left @param {number} now ms @param {number} [hold] s */
  start(side, now, hold = PEEK_HOLD) {
    if (this.active) return false;
    this.side = side < 0 ? -1 : 1;
    this.t = 0;
    this.hold = hold;
    this.startedAt = now;
    this.look.yaw = 0;
    this.look.pitch = 0;
    this.dragon.pose.mode = ''; // the pose snaps to the first frame instead of easing in from the last peek
    return true;
  }

  /** Enough: she goes back now (the page has scrolled on, or the pointer came too close). */
  leave() {
    if (this.active && this.t < PEEK_IN + this.hold) this.hold = Math.max(0, this.t - PEEK_IN);
  }

  /**
   * One frame: her pose, and the camera put so that her head is where the peek has it on the screen.
   * @param {{ x: number, y: number, at: number, now: number }} ptr the pointer (CSS px, when it last moved)
   * @returns {boolean} false: she is gone again, nothing to draw
   */
  update(dt, ptr, W, H) {
    const t = (this.t += dt);
    if (t >= PEEK_IN + this.hold + PEEK_OUT) {
      this.t = -1;
      return false;
    }
    // 0 = behind the edge .. 1 = out (a little past it on the way in)
    let out;
    if (t < PEEK_IN) {
      const u = t / PEEK_IN - 1;
      out = 1 + 2.1 * u * u * u + 1.1 * u * u;
    } else if (t < PEEK_IN + this.hold) out = 1;
    else {
      const u = (t - PEEK_IN - this.hold) / PEEK_OUT;
      out = 1 - u * u * u;
    }
    const side = this.side;
    const size = Math.min(H * 0.54, W * 0.64, 620); // her head on the screen, px
    const k = PEEK_HEAD_U / size;
    const sx = W / 2 + side * (W / 2 + size * (0.6 - 0.98 * out));
    const sy = H * 0.57 + size * (0.1 * (1 - out) + 0.014 * Math.sin(t * 2.3));

    // her eyes: on the pointer while it moves, else straight out of the screen
    const st = this.st;
    st.yaw = -side * PEEK_YAW;
    const L = this.look;
    const following = ptr.now - ptr.at < LOOK_HOLD_MS;
    const dx = following ? (ptr.x - sx) * k : 0;
    const dy = following ? (sy - ptr.y) * k : 0;
    const yaw = Math.max(-1.2, Math.min(1.2, Math.atan2(dx, PEEK_LOOK_DEPTH) + side * PEEK_FACE));
    const pitch = Math.max(-0.5, Math.min(0.5, -Math.atan2(dy, Math.hypot(dx, PEEK_LOOK_DEPTH))));
    const ease = 1 - Math.exp(-dt * 8);
    L.yaw += (yaw - L.yaw) * ease;
    L.pitch += (pitch - L.pitch) * ease;
    // the pointer came right up to her: she ducks back at once
    if (t > PEEK_IN + 0.5 && ptr.at > this.startedAt + 400 && Math.hypot(ptr.x - sx, ptr.y - sy) < size * 0.4) this.leave();
    const w = clamp01(out);
    const sniff = Math.sin(t * 5.2) * 0.035 * smoothstep(PEEK_IN + 0.5, PEEK_IN + 0.9, t) * (1 - smoothstep(PEEK_IN + 1.5, PEEK_IN + 2.0, t));
    st.sweep = L.yaw * (0.25 + 0.75 * w); // she turns to us as she comes out
    st.bank = side * (0.16 * (1 - w) + 0.07 * Math.sin(t * 1.4)); // head a little to one side, like a curious dog
    st.pose.neck = PEEK_NECK + 0.35 * L.pitch;
    st.pose.head = PEEK_HEAD + 0.75 * L.pitch + sniff;
    this.dragon.update(dt, st, this.camera);

    // the middle of her head (between the head hinge and the mouth) goes to (sx, sy)
    const c = this.dragon.parts.head.getWorldPosition(this._c).add(this.dragon._mouthPos).multiplyScalar(0.5);
    frameCamera(this.camera, W / 2, H / 2, k, W, H);
    const dist = this.camera.position.z;
    const px = (k * (dist - c.z)) / dist; // world units per pixel at her head's depth
    this.camera.position.set(c.x - (sx - W / 2) * px, c.y + (sy - H / 2) * px, dist);
    this.camera.updateMatrixWorld(true);
    return true;
  }
}

// ---------------------------------------------------------------------------------------------
// The stage
// ---------------------------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.canvas
 * @param {object} o.hooks onCharge(0..1, charging), onKick(byClick), onGoal(byClick), onCelebrate(kind), onLand(),
 *   onFire(on)
 * @returns {Promise<{ factory, ballModel, roster, poke(name), roar(), amp(), peek(side, hold), pointer(x, y) } | null>} null: no WebGL
 */
export async function createStage({ canvas, hooks = {} }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const PX_CAP = IS_MOBILE ? 1.5 : 2;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = false;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const factory = new PlayerMeshFactory(Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4));
  const [roster, gkManifest, ballModel, dragonAsset] = await Promise.all([
    fetchJson(`${BASE}assets/roster.json`),
    fetchJson(`${BASE}assets/gk/gk-manifest.json`).catch(() => null),
    loadBall(loader),
    loadDragonAsset(loader),
  ]);
  // (an empty manifest: the factory then reads every kit print from BASE_URL, wherever the page is served from)
  await factory.init(loader, {}, gkManifest ? { ...gkManifest, basePath: `${BASE}assets/gk` } : null);

  const heroScene = new THREE.Scene();
  studioLights(heroScene);
  const heroCam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 200);
  const rodado = roster.find((p) => p.slug === 'rodado') || roster.find((p) => String(p.num) === '9') || roster[0];
  const hero = new Hero({ factory, player: rodado, ballModel, scene: heroScene, hooks });

  const slots = [...document.querySelectorAll('.fig-slot')].map((el) => ({
    el,
    name: el.dataset.slot,
    act: el.dataset.act || 'idle',
    enter: el.dataset.enter === 'right' ? 1 : -1,
    target: el.dataset.target ? document.querySelector(el.dataset.target) : null,
    rect: null,
    vis: 0,
  }));
  const dragonEl = document.getElementById('dragon-slot');
  const dragon = dragonAsset && dragonEl ? new DragonActor(dragonAsset, hooks) : null;
  const ampEl = document.querySelector('.amp-slot');
  const amp = ampEl ? new AmpActor(Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4)) : null;
  const peekMarks = [...document.querySelectorAll('[data-peek]')].map((el) => ({ el, side: el.dataset.peek === 'left' ? -1 : 1, above: null, at: -1e9 }));
  const peek = dragonAsset && peekMarks.length ? new PeekDragon(dragonAsset) : null;
  let lastPeek = -1e9;
  let peekY = 0; // the scroll offset where she came out
  let quietUntil = 0; // no peek before this time (quiet(): the page is jumping to a section)
  const peekOff = [...document.querySelectorAll('[data-peek-off]')]; // on the screen: her head would cover them

  let W = 0;
  let H = 0;
  let pxRatio = 1;
  const resize = () => {
    const w = document.documentElement.clientWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, PX_CAP);
    if (w === W && h === H && pr === pxRatio) return;
    W = w;
    H = h;
    pxRatio = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, true);
  };
  resize();
  window.addEventListener('resize', resize);

  const pointer = { x: 0, y: 0 };
  const ptr = { x: 0, y: 0, at: -1e9, now: 0, k: 1, W: 1, H: 1 }; // what the dragon needs to look at the pointer
  let last = 0;
  const visOf = (r) => clamp01((Math.min(r.bottom, H) - Math.max(r.top, 0)) / Math.max(1, r.height));

  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(Math.max((now - last) / 1000, 0.001), 0.05) : 1 / 60;
    last = now;
    resize();
    canvas.style.transform = `translate3d(0,${window.scrollY}px,0)`;

    // ---- which slot he stands in
    let best = null;
    for (const s of slots) {
      s.rect = s.el.getBoundingClientRect();
      s.vis = s.rect.width > 0 ? visOf(s.rect) : 0;
      if (s.vis > 0.12 && (!best || s.vis > best.vis)) best = s;
    }
    const home = hero.home;
    if (!hero.isReady(now)) {
      /* still loading his kit */
    } else if (!home) {
      if (best) hero.setHome(best, W);
    } else if (home.vis <= 0.02) {
      hero.setHome(best, W);
    } else if (best && best !== home && best.vis > home.vis + 0.25) {
      hero.setHome(best, W);
    }

    renderer.clear();
    ptr.x = pointer.x;
    ptr.y = pointer.y;
    ptr.at = hero.pointer.at;
    ptr.now = now;

    // ---- the dragon
    let dragonSeen = false; // her own chapter is on the screen: no second dragon then
    if (dragon) {
      const r = dragonEl.getBoundingClientRect();
      const on = r.width > 0 && r.bottom > -H * 0.5 && r.top < H * 1.5;
      dragonSeen = r.width > 0 && r.bottom > 0 && r.top < H;
      if (on || dragon.busy) {
        // (a phone: the slot is as wide as the screen, so she is drawn smaller and her wings stay on it)
        const k = (r.width < 520 ? DRAGON_FRAME_H * 1.04 : DRAGON_FRAME_H) / Math.max(1, r.height);
        frameCamera(dragon.camera, r.left + r.width * 0.51, r.top + r.height * DRAGON_FEET_AT, k, W, H);
        ptr.k = k;
        ptr.W = W;
        ptr.H = H;
        dragon.update(dt, ptr);
        if (on) {
          renderer.render(dragon.scene, dragon.camera);
          renderer.clearDepth();
        }
      }
    }

    // ---- the AMP futbol player
    if (amp) {
      const r = ampEl.getBoundingClientRect();
      if (r.width > 0 && r.bottom > -r.height * 0.3 && r.top < H + r.height * 0.1) {
        ptr.k = FRAME_H / Math.max(1, r.height);
        ptr.px = r.left + r.width / 2;
        ptr.py = r.top + r.height * FEET_AT;
        amp.update(dt, ptr, visOf(r) > 0.55);
        frameCamera(amp.camera, ptr.px, ptr.py, ptr.k, W, H);
        renderer.render(amp.scene, amp.camera);
        renderer.clearDepth();
      }
    }

    // ---- Rodado
    const slot = hero.home;
    if (slot) {
      hero.k = FRAME_H / Math.max(1, slot.rect.height);
      hero.px = slot.rect.left + slot.rect.width / 2 + hero.xOff;
      hero.py = slot.rect.top + slot.rect.height * FEET_AT;
      hero.update(dt, now, W);
    }
    const fxAlive = hero.confetti.update(dt) | hero.ball.update(dt, pxRatio);
    hero.root.visible = Boolean(slot);
    if (slot && (slot.vis > 0 || fxAlive)) {
      frameCamera(heroCam, hero.px, hero.py, hero.k, W, H);
      renderer.render(heroScene, heroCam);
    }

    // ---- the peek: the page scrolled a [data-peek] element across the line
    if (peek) {
      const line = H * PEEK_LINE;
      const keepOff = peekOff.some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < H;
      });
      for (const m of peekMarks) {
        const above = m.el.getBoundingClientRect().top < line;
        const crossed = m.above !== null && above !== m.above;
        m.above = above;
        if (!crossed || peek.active || dragonSeen || keepOff || reduced() || now < quietUntil) continue;
        if (now - lastPeek < PEEK_GAP_MS || now - m.at < PEEK_AGAIN_MS) continue;
        peek.start(m.side, now);
        peekY = window.scrollY;
        m.at = now;
        lastPeek = now;
      }
      // she belongs to the place where she came out: a screen further on (or in her own chapter) she is gone
      if (peek.active && (dragonSeen || keepOff || Math.abs(window.scrollY - peekY) > H * 1.1)) peek.leave();
      if (peek.active && peek.update(dt, ptr, W, H)) {
        renderer.clearDepth();
        renderer.render(peek.scene, peek.camera);
      }
    }
  };

  // shaders compiled before the first visible frame where the browser can do it off the main thread
  try {
    await renderer.compileAsync?.(heroScene, heroCam);
    if (dragon) await renderer.compileAsync?.(dragon.scene, dragon.camera);
    if (amp) await renderer.compileAsync?.(amp.scene, amp.camera);
    if (peek) await renderer.compileAsync?.(peek.scene, peek.camera);
  } catch {
    /* compiled on first use instead */
  }
  requestAnimationFrame(frame);

  return {
    factory,
    ballModel,
    roster,
    /** A click on the figure standing in the slot of this name. */
    poke(name) {
      return hero.home?.name === name ? hero.poke() : false;
    },
    roar() {
      return dragon ? dragon.roar() : false;
    },
    /** The AMP futbol player's next celebration. */
    amp() {
      return amp && !reduced() ? amp.play() : false;
    },
    /** Her head from the edge of the screen now (side: 1 right, -1 left; hold: seconds she stays). */
    peek(side = 1, hold) {
      if (!peek || reduced()) return false;
      lastPeek = performance.now();
      peekY = window.scrollY;
      return peek.start(side, lastPeek, hold);
    },
    /** No peek for this many ms, and she goes if she is out: a jump to a section flies past her marks. */
    quiet(ms) {
      quietUntil = performance.now() + ms;
      if (peek?.active) peek.leave();
    },
    pointer(x, y) {
      pointer.x = x;
      pointer.y = y;
      hero.pointer.x = x;
      hero.pointer.y = y;
      hero.pointer.at = performance.now();
    },
  };
}
