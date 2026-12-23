// MIEJSCA: the game's own night stadium (scene/stadium.js), where the visitor picks a seat, sits down on it and looks
// round. One canvas, four views:
//
//   tour    over the roofs, turning slowly (behind the loader and while the page's text covers it)
//   choose  over the pitch, facing a stand: drag = round the ground, wheel / pinch = closer. The sold seats have their
//           fans on them, the free ones are empty chairs; hover / tap picks the nearest chair
//   sit     the eyes of somebody on the picked seat, on a match night: every seat taken; drag = look round
//   show    in front of the visitor's own fan (fanFigure.js) on that seat
//
// The stands are one StadiumCrowd (scene/crowd.js) with a fan on every seat; whoever is not there in a view has the
// scale 0.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { NightStadium } from '../scene/stadium.js';
import { StadiumCrowd, createFanLook, detectCrowdDensity } from '../scene/crowd.js';
import { printedColors } from '../scene/standDepth.js';
import { LOW_END, initPerfTier } from '../scene/perfTier.js';
import { STANDS, buildSeatMap } from './seatMap.js';
import { FanFigure } from './fanFigure.js';

const BASE = import.meta.env.BASE_URL;
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
const NAVY = 0x070d26; // the night of our pages (about/ground.js)
const FOG = 0x0b1538;
const FAN_K = 0.786; // the figure's units -> the crowd's (klocuchFan.js K)
const EYES_SIT = 1.32; // eyes over the seat
const EYES_STAND = 1.62;
const EMPTY_ON_MATCH = 0.05; // share of the seats nobody came to
const PICK_PX = 26;
const PICK_PX_TOUCH = 40;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const reduced = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

async function centreBall(loader) {
  try {
    const { scene } = await loader.loadAsync(`${BASE}assets/ball.glb`);
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    scene.position.sub(box.getCenter(new THREE.Vector3()));
    const ball = new THREE.Group();
    ball.add(scene);
    ball.scale.setScalar(0.44 / (Math.max(size.x, size.y, size.z) * 0.5 || 1));
    ball.position.set(0, 0.44, 0);
    return ball;
  } catch {
    return null;
  }
}

/** The picked / hovered seat's star over it. */
function starPin(hex) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.24 : 0.56;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }).translate(0, 0, -0.08);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.75, roughness: 0.35, fog: false }));
  m.visible = false;
  return m;
}

/** A chair at a seat's place: the back and a thin pan (+z towards the pitch). */
function chairGeometry() {
  const back = new THREE.BoxGeometry(0.98, 0.78, 0.13).translate(0, 0.34, -0.5);
  const pan = new THREE.BoxGeometry(0.98, 0.1, 0.62).translate(0, -0.02, -0.16);
  const g = new THREE.BufferGeometry();
  const pos = [];
  const nor = [];
  for (const part of [back, pan]) {
    const n = part.toNonIndexed();
    pos.push(...n.attributes.position.array);
    nor.push(...n.attributes.normal.array);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

export class Arena {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ onHover?: (seat: object | null, x: number, y: number) => void, onPick?: (seat: object) => void,
   *   onStand?: (id: string) => void }} hooks
   */
  constructor(canvas, hooks = {}) {
    this.canvas = canvas;
    this.hooks = hooks;
    this.map = buildSeatMap();
    this.view = 'tour';
    this.running = false;
    this.mine = null; // { seat, look }
    this.fan = null;
    this.hovered = null;
    this.seat = null;
    // choose: which way the camera faces (rad, 0 = the Młyn), how high, how close
    this.dirYaw = Math.PI / 2;
    this.toDir = Math.PI / 2;
    this.tilt = 0;
    this.toTilt = 0;
    this.zoom = 0;
    this.toZoom = 0;
    this.head = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 };
    this.fly = null;
    // px of the screen under a panel of the page: the picture is centred in what is left
    this.inset = { left: 0, right: 0, bottom: 0 };
    this._in = { x: 0, y: 0 };
    this.t = 0;
    this.last = 0;
    this._pos = new THREE.Vector3();
    this._at = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._frame = (now) => this._tick(now);
  }

  /** @returns {Promise<boolean>} false: no WebGL, or the stadium did not load */
  async load() {
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    } catch {
      return false;
    }
    const r = this.renderer;
    initPerfTier(r.getContext());
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.98;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.22, 900);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const stadium = new NightStadium({ cutawaySide: 1 });
    this.stadium = stadium;
    this.low = LOW_END;
    stadium.crowd = new StadiumCrowd({ cutawaySide: 1, density: detectCrowdDensity() === 'packed' ? 'packed' : 'high', seats: (kit) => this._fans(kit) });
    try {
      const [ball] = await Promise.all([
        centreBall(loader),
        stadium.init(this.scene, loader, null, Math.min(8, r.capabilities.getMaxAnisotropy() || 4)),
      ]);
      if (ball) this.scene.add(ball);
    } catch (err) {
      console.info('[miejsca] stadium off:', err?.message || err);
      return false;
    }
    if (!stadium.stadiumModel) return false;
    stadium.setMatchCutaway(false);
    this.scene.background = new THREE.Color(NAVY);
    if (this.scene.fog) this.scene.fog.color.setHex(FOG);
    this._chairs();
    this.pin = starPin(0xffd34d);
    this.minePin = starPin(0xd8102f);
    this.scene.add(this.pin, this.minePin);
    this._light = new THREE.PointLight(0xfff0dc, 0, 9, 1.4); // on the visitor's fan (show)
    this.scene.add(this._light);
    this._people('choose');
    this._input();
    this._resize();
    this._pose(this._tourPose());
    try {
      await r.compileAsync?.(this.scene, this.camera);
    } catch {
      /* compiled on first use */
    }
    return true;
  }

  // ---- people and chairs ----------------------------------------------------------------------

  /** StadiumCrowd's seats: a fan on every seat of the plan + the ones in wheelchairs. */
  _fans(kit) {
    const place = rng(19062026);
    const looks = rng(1906);
    const opts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };
    const fans = this.map.seats.map((seat) => {
      const look = createFanLook(looks, { ...opts, isUltra: seat.stand === 'C' });
      const fan = {
        x: seat.x + (place() - 0.5) * 0.1,
        y: seat.y,
        z: seat.z + (place() - 0.5) * 0.1,
        yaw: seat.yaw + (place() - 0.5) * 0.14,
        scale: 0.95 + place() * 0.1,
        upperSide: 0,
        isUltra: seat.stand === 'C',
        standing: seat.standing && place() < 0.75,
        phase: looks() * Math.PI * 2,
        bobSpeed: 1.9 + looks() * 1.6,
        jumpAmp: 0.34 + looks() * 0.26,
        look,
        hasRaisedScarf: look.hasRaisedScarf,
      };
      fan.full = fan.scale;
      fan.absent = place() < (this.low ? 0.3 : EMPTY_ON_MATCH); // (phones: a few hundred figures fewer)
      seat.fan = fan;
      return fan;
    });
    for (const f of this.map.residents) f.full = f.scale;
    return [...fans, ...this.map.residents.map((f) => ({ ...f, upperSide: 0 }))];
  }

  /**
   * Who is in the stands: 'choose' = the buyers, 'match' = everybody, 'show' = everybody but the ones between the
   * camera and the visitor's fan; nobody on the visitor's own seat.
   */
  _people(kind) {
    this.crowdKind = kind;
    const at = this.seat;
    const inFront = (s) => {
      const dx = s.x - at.x;
      const dz = s.z - at.z;
      const ahead = dx * Math.sin(at.yaw) + dz * Math.cos(at.yaw);
      return ahead > 0.4 && ahead < 5.5 && Math.abs(dx * Math.cos(at.yaw) - dz * Math.sin(at.yaw)) < 0.7 + ahead * 0.5 && Math.abs(s.y - at.y) < 4;
    };
    const match = kind !== 'choose';
    for (const seat of this.map.seats) {
      const own = seat === this.mine?.seat || (match && seat === at);
      const there = !own && (seat.sold || (match && !seat.fan.absent)) && !(kind === 'show' && inFront(seat));
      seat.fan.scale = there ? seat.fan.full : 0;
    }
    const { crowd } = this.stadium;
    for (const b of crowd.buckets) b.layoutDirty = true;
    crowd._lastPrepMs = -1;
  }

  _chairs() {
    const { seats } = this.map;
    const straight = seats.filter((s) => s.stand === 'A' || s.stand === 'C' || s.stand === 'E' || s.stand === 'G');
    const colors = printedColors(this.stadium.group, straight);
    const rgb = new Map(straight.map((s, i) => [s, colors[i]]));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.4 });
    const mesh = new THREE.InstancedMesh(chairGeometry(), mat, seats.length);
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    const white = new THREE.Color(1, 1, 1);
    seats.forEach((s, i) => {
      o.position.set(s.x, s.y, s.z);
      o.rotation.y = s.yaw;
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      const p = rgb.get(s) || [31, 99, 230];
      mesh.setColorAt(i, c.setRGB(p[0] / 255, p[1] / 255, p[2] / 255, THREE.SRGBColorSpace).multiplyScalar(1.1).lerp(white, 0.05));
      s.index = i;
      s.color = c.clone();
    });
    mesh.frustumCulled = false;
    this.chairs = mesh;
    this.scene.add(mesh);
  }

  _tint(seat, on) {
    if (!seat) return;
    this.chairs.setColorAt(seat.index, on ? _gold : seat.color);
    this.chairs.instanceColor.needsUpdate = true;
  }

  async setMine(seat, look) {
    const seq = (this._mineSeq = (this._mineSeq || 0) + 1);
    if (!seat) {
      this.mine = null;
      this.fan?.dispose();
      this.fan = null;
      this._people(this.crowdKind);
      return;
    }
    const fan = await FanFigure.create(look);
    if (seq !== this._mineSeq) {
      fan.dispose();
      return;
    }
    this.fan?.dispose();
    this.fan = fan;
    // the studio's plastic -> the matter plastic of the people around
    fan.root.traverse((o) => {
      for (const m of [o.material].flat()) {
        if (!m || m.userData.seated) continue;
        m.userData.seated = true;
        if (m.envMapIntensity !== undefined) m.envMapIntensity *= 0.3;
        if (m.roughness !== undefined) m.roughness = Math.max(m.roughness, 0.42);
        m.color?.multiplyScalar(0.86);
      }
    });
    fan.root.scale.setScalar(FAN_K * 1.04);
    fan.setPose(seat.standing ? 'stand' : 'sit');
    fan.root.position.set(seat.x, seat.y, seat.z);
    fan.root.rotation.y = seat.yaw;
    this.scene.add(fan.root);
    this.mine = { seat, look };
    this._people(this.crowdKind);
  }

  // ---- views ----------------------------------------------------------------------------------

  tour() {
    this.view = 'tour';
    this._setHover(null);
    this._people('choose');
    this._flyTo(1.4);
  }

  choose(standId = null) {
    if (standId) this.faceStand(standId, true);
    if (this.view !== 'choose') {
      const far = this.view === 'tour';
      this.view = 'choose';
      this.seat = null;
      this.toZoom = this.zoom = 0;
      this.toTilt = this.tilt = 0;
      this._people('choose');
      this._flyTo(far ? 2.8 : 1.7);
    }
  }

  faceStand(id, instant = false) {
    const [x, z] = STANDS.find((s) => s.id === id).dir;
    this.toDir = this.dirYaw + wrap(Math.atan2(z, x) - this.dirYaw);
    this.toTilt = 0;
    if (instant) this.dirYaw = this.toDir;
  }

  sit(seat) {
    this.view = 'sit';
    this.seat = seat;
    this._setHover(null);
    this._people('match');
    Object.assign(this.head, { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 });
    this.dirYaw = this.toDir = Math.atan2(seat.z, seat.x);
    this._flyTo(2.1);
  }

  show(seat) {
    this.view = 'show';
    this.seat = seat;
    this._setHover(null);
    this._people('show');
    Object.assign(this.head, { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 });
    this.showAt = this.t;
    this._flyTo(2.4);
  }

  _flyTo(sec) {
    const c = this.camera;
    this.fly = { t: 0, sec: reduced() ? 0.01 : sec, pos: c.position.clone(), quat: c.quaternion.clone(), fov: c.fov };
  }

  _fov(base) {
    const a = this.camera.aspect;
    return a < 0.8 ? Math.min(82, base * 1.42) : a < 1.2 ? base * 1.18 : base;
  }

  _tourPose() {
    const a = 0.75 + this.t * 0.045;
    this._pos.set(Math.cos(a) * 88, 58, Math.sin(a) * 78);
    return { pos: this._pos, at: this._at.set(0, -4, 0), fov: this._fov(46) };
  }

  _choosePose() {
    const cx = Math.cos(this.dirYaw);
    const cz = Math.sin(this.dirYaw);
    // the camera hangs over the far half of the pitch and looks across it at the stand
    const back = 1 / Math.hypot(cx / 24, cz / 19);
    const out = 1 / Math.hypot(cx / 45, cz / 33);
    const z = this.zoom;
    const near = -back + z * (back + out * 0.42);
    this._pos.set(cx * near, 14.5 + this.tilt * 5 - z * 3, cz * near);
    this._at.set(cx * out, 7.6 + this.tilt * 9, cz * out);
    return { pos: this._pos, at: this._at, fov: this._fov(45) };
  }

  _sitPose() {
    const s = this.seat;
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const eye = s.standing ? EYES_STAND : EYES_SIT;
    this._pos.set(s.x + fx * 0.12, s.y + eye, s.z + fz * 0.12);
    // rest: at the near half of the pitch
    const dx = s.x * -0.8;
    const dz = s.z * -0.8;
    const flat = Math.hypot(dx, dz) || 1;
    const yaw = Math.atan2(dx, dz) + this.head.yaw;
    const pitch = Math.atan2(-(this._pos.y - 0.5), flat) * 0.86 + this.head.pitch;
    const k = Math.cos(pitch);
    this._at.set(this._pos.x + Math.sin(yaw) * k, this._pos.y + Math.sin(pitch), this._pos.z + Math.cos(yaw) * k);
    return { pos: this._pos, at: this._at, fov: this._fov(62) };
  }

  _showPose(centred = false) {
    const s = this.seat;
    const age = this.t - (this.showAt || 0);
    const swing = Math.sin(age * 0.35) * 0.3 + this.head.yaw;
    const yaw = s.yaw + swing;
    const headY = s.y + (s.standing ? 1.45 : 1.02);
    const tall = this.camera.aspect < 0.8;
    const room = centred ? 1 : this.H / Math.max(120, this.H - this.inset.bottom);
    const d = (tall ? 4.1 : 3.7) * Math.min(1.9, room) - Math.sin(Math.min(1, age / 6) * Math.PI * 0.5) * 0.5;
    this._pos.set(s.x + Math.sin(yaw) * d, headY + 1.0 + this.head.pitch * -1.5, s.z + Math.cos(yaw) * d);
    this._at.set(s.x, headY - (tall && !centred ? 0.2 : 0.12), s.z);
    return { pos: this._pos, at: this._at, fov: tall ? 44 : 38 };
  }

  _pose(p) {
    const c = this.camera;
    const f = this.fly;
    c.position.copy(p.pos);
    c.lookAt(p.at);
    let fov = p.fov;
    if (f) {
      const k = ease(clamp(f.t / f.sec, 0, 1));
      c.quaternion.slerpQuaternions(f.quat, _q.copy(c.quaternion), k);
      c.position.lerpVectors(f.pos, _p.copy(p.pos), k);
      fov = f.fov + (p.fov - f.fov) * k;
      if (f.t >= f.sec) this.fly = null;
    }
    const { x, y } = this._in;
    const v = c.view;
    if (Math.abs(c.fov - fov) > 0.001 || !v?.enabled || Math.abs(v.offsetX - x) + Math.abs(v.offsetY - y) > 0.05 || v.fullWidth !== this.W || v.fullHeight !== this.H) {
      c.fov = fov;
      c.setViewOffset(this.W, this.H, x, y, this.W, this.H); // (updates the projection)
    }
    c.updateMatrixWorld();
  }

  // ---- pointer --------------------------------------------------------------------------------

  _input() {
    const c = this.canvas;
    const pts = new Map();
    let moved = 0;
    let pinch = 0;
    c.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) moved = 0;
      else {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
        moved = 99;
      }
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is gone already */
      }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse' && this.view === 'choose' && !this.fly) this._setHover(this._seatAt(e.clientX, e.clientY, PICK_PX), e.clientX, e.clientY);
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.view === 'choose') this.toZoom = clamp(this.toZoom + (d - pinch) / 260, 0, 1);
        pinch = d;
        return;
      }
      if (moved > 7) this._setHover(null);
      this._turn(dx, dy);
    });
    const end = (e) => {
      if (!pts.delete(e.pointerId) || e.type === 'pointercancel') return;
      if (moved > 7 || this.view !== 'choose' || this.fly) return;
      const seat = this._seatAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? PICK_PX : PICK_PX_TOUCH);
      if (seat) this.hooks.onPick?.(seat, e.clientX, e.clientY);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => this._setHover(null));
    c.addEventListener('wheel', (e) => {
      if (this.view !== 'choose') return;
      e.preventDefault();
      this.toZoom = clamp(this.toZoom - e.deltaY * 0.0011, 0, 1);
      this._setHover(null);
    }, { passive: false });
    c.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 50], ArrowDown: [0, -50] }[e.key];
      if (!step) return;
      e.preventDefault();
      this._turn(...step);
    });
  }

  _turn(dx, dy) {
    const k = this.camera.fov / 62 / Math.max(320, this.H || 700);
    if (this.view === 'choose') {
      this.toDir -= dx * k * 1.25;
      this.toTilt = clamp(this.toTilt + dy * k * 2.2, -0.7, 1);
    } else {
      const h = this.head;
      const show = this.view === 'show';
      h.toYaw = show ? clamp(h.toYaw - dx * k * 1.4, -0.9, 0.9) : h.toYaw + dx * k * 1.35;
      h.toPitch = clamp(h.toPitch + dy * k * 1.2, show ? -0.4 : -0.6, show ? 0.4 : 0.95);
    }
  }

  /** The seat nearest to a point of the screen (its chair, as seen from the pitch), or null. */
  _seatAt(px, py, reach) {
    const rect = this.canvas.getBoundingClientRect();
    const x = px - rect.left;
    const y = py - rect.top;
    let best = null;
    let bestD = reach * reach;
    const cam = this.camera.position;
    for (const s of this.map.seats) {
      const v = this._v.set(s.x, s.y + 0.35, s.z);
      if ((cam.x - s.x) * Math.sin(s.yaw) + (cam.z - s.z) * Math.cos(s.yaw) < 0) continue; // (from behind)
      v.project(this.camera);
      if (v.z > 1) continue;
      const dx = (v.x * 0.5 + 0.5) * rect.width - x;
      const dy = (-v.y * 0.5 + 0.5) * rect.height - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  _setHover(seat, x = 0, y = 0) {
    if (seat !== this.hovered) {
      this._tint(this.hovered, false);
      this.hovered = seat;
      if (seat && !seat.sold) this._tint(seat, true);
      this.canvas.style.cursor = seat ? (seat.sold ? 'not-allowed' : 'pointer') : '';
    }
    this.hooks.onHover?.(seat, x, y);
  }

  // ---- frames ---------------------------------------------------------------------------------

  start() {
    if (this.running || !this.stadium?.stadiumModel) return;
    this.running = true;
    this.last = 0;
    requestAnimationFrame(this._frame);
  }

  stop() {
    this.running = false;
  }

  _resize() {
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.low || IS_MOBILE ? 1.25 : 1.75);
    if (W < 2 || H < 2 || (W === this.W && H === this.H && pr === this.pr)) return;
    Object.assign(this, { W, H, pr });
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
  }

  _tick(now) {
    if (!this.running) return;
    requestAnimationFrame(this._frame);
    const dt = this.last ? clamp((now - this.last) / 1000, 0.001, 0.05) : 1 / 60;
    // (a flight keeps the clock's time on a slow machine too)
    if (this.fly) this.fly.t += this.last ? Math.min(0.3, (now - this.last) / 1000) : dt;
    this.last = now;
    this._resize();
    this._step(dt);
    this._draw();
  }

  _step(dt) {
    this.t += dt;
    const k = 1 - Math.exp(-dt * 7);
    this._in.x += ((this.inset.right - this.inset.left) / 2 - this._in.x) * k * 0.6;
    this._in.y += (this.inset.bottom / 2 - this._in.y) * k * 0.6;
    this.dirYaw += (this.toDir - this.dirYaw) * k;
    this.tilt += (this.toTilt - this.tilt) * k;
    this.zoom += (this.toZoom - this.zoom) * k;
    this.head.yaw += (this.head.toYaw - this.head.yaw) * (k * 1.2);
    this.head.pitch += (this.head.toPitch - this.head.pitch) * (k * 1.2);
    const pose = { tour: () => this._tourPose(), choose: () => this._choosePose(), sit: () => this._sitPose(), show: () => this._showPose() }[this.view]();
    this._pose(pose);

    if (this.view === 'choose') {
      const facing = this._facing();
      if (facing !== this._lastFacing) {
        this._lastFacing = facing;
        this.hooks.onStand?.(facing);
      }
    }
    const hover = this.view === 'choose' && this.hovered && !this.hovered.sold ? this.hovered : null;
    this._pinOver(this.pin, hover, 1.75);
    this._pinOver(this.minePin, this.view === 'choose' && this.mine ? this.mine.seat : null, 2.5);
    if (this.fan) {
      const seen = !(this.view === 'sit' && this.seat === this.mine.seat);
      this.fan.root.visible = seen;
      if (seen && this.view === 'show') {
        const s = this.seat;
        const to = Math.atan2(this.camera.position.x - s.x, this.camera.position.z - s.z);
        this.fan.update(dt, { yaw: clamp(wrap(to - s.yaw), -0.6, 0.6), cheer: this.cheer || 0 });
      }
    }
    this.cheer = Math.max(0, (this.cheer || 0) - dt * 0.5);
    const lit = this.view === 'show' ? 1.7 : 0;
    this._light.intensity += (lit - this._light.intensity) * k;
    if (this.view === 'show') this._light.position.copy(this.camera.position).y += 1;
    this.stadium.update(dt);
  }

  _draw() {
    const buf = this.renderer.getDrawingBufferSize(_size);
    this.stadium.crowd.prepareRender(this.camera, buf.y);
    this.renderer.render(this.scene, this.camera);
  }

  _facing() {
    const x = Math.cos(this.dirYaw);
    const z = Math.sin(this.dirYaw);
    let best = 'E';
    let top = -2;
    for (const s of STANDS) {
      // (a corner only when it is right ahead)
      const d = x * s.dir[0] + z * s.dir[1] - (s.name.startsWith('Róg') ? 0.02 : 0);
      if (d > top) {
        top = d;
        best = s.id;
      }
    }
    return best;
  }

  _pinOver(pin, seat, h) {
    pin.visible = Boolean(seat);
    if (!seat) return;
    pin.position.set(seat.x, seat.y + h + Math.sin(this.t * 3.4) * 0.12, seat.z);
    pin.rotation.y = seat.yaw + Math.sin(this.t * 1.7) * 0.5;
  }

  goal() {
    this.stadium.crowd.triggerGoal();
    this.cheer = 1.6;
  }

  /** The visitor's fan on the seat as a picture of w x h pixels (view 'show'). */
  photo(w, h) {
    const { renderer: r, camera: c } = this;
    const old = { pr: r.getPixelRatio(), aspect: c.aspect };
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    c.aspect = w / h;
    this.fly = null;
    this._pose(this._showPose(true));
    c.clearViewOffset();
    c.aspect = w / h;
    c.updateProjectionMatrix();
    this.stadium.crowd._lastPrepMs = -1;
    this._draw();
    out.getContext('2d').drawImage(r.domElement, 0, 0);
    r.setPixelRatio(old.pr);
    r.setSize(this.W, this.H, false);
    c.aspect = old.aspect;
    c.updateProjectionMatrix();
    return out;
  }
}

const _gold = new THREE.Color(0xffc21a).multiplyScalar(1.6);
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _size = new THREE.Vector2();
