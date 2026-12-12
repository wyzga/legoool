// KLOCKOWY VAR — the presenter (offline and online). The review itself: varCore.js.
//
// Offline it owns the VarCore (main.js: handleEvent(evt) for every match event BEFORE the scuffle, which
// leaves a reviewed foul alone; preUpdate(dt) before engine.update). Online the server runs the core and
// this only plays the events. Both: record(state, simDt) after the referee update, update(state, dt) and
// view(dt) before world.syncState (view() = the replayed snapshot to render instead of the live one).
//
// What it shows, per core phase:
//   check    — the camera swoops onto the referee (hand at his ear); the caption chip "VAR sprawdza…",
//              the LED ring and the hung scoreboards switch to "VAR · SPRAWDZANIE", the stands murmur;
//              the fouled side's nearest men draw TV rectangles at him, the defenders wave it off;
//              a LEGO TV on a stand pops up at the touchline (varMonitorSpot);
//   replay   — the VAR feed: the foul again from its own recorder (the goal replay's SnapshotRecorder),
//              a high broadcast angle easing into slow motion, a freeze frame on the contact while lines
//              of LEGO plates click into place on the pitch (the box edge in VAR cyan, the contact lines
//              like offside lines, a ring round the contact + "KONTAKT?"), then a low close angle in slow
//              motion. Cyan brackets, scan lines, timecode, "Sprawdzanie: rzut karny";
//   signal   — at the monitor: the referee draws the TV rectangle, "Analiza VAR";
//   decision — the call slammed onto the screen as a LEGO plate, on the LED ring and the scoreboard, the
//              home stands cheer it or whistle it (home = red), the monitor shows it too;
//   end      — camera back to the match (the penalty framing of setPieceHud.js takes over).
// Skip (offline): Space / Enter / Esc / D / S, pad A / X / Start, touch: the button — straight to the call
// (or out of it). Online the review runs on the server clock: a skip only cuts the local replay short.
//
// Debug (?debug=1, dev): window.__var — status(), force(outcome) (the next penalty foul is reviewed),
// boxFoul(outcome, victimTeam) (a foul in the box right now, reviewed with that outcome), skip().
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PITCH } from './constants.js';
import { VarCore, VAR_TUNING, varMonitorSpot, varWinner } from './varCore.js';
import { SnapshotRecorder } from './replay.js';
import { attackDir } from './sides.js';
import { awardFoul } from './fouls.js';
import { varGesturePose } from '../scene/refereeVisual.js';
import { VarHud } from '../ui/varHud.js';
import { getSurname, getShirtNumber } from '../ui/playerHelpers.js';
import { t, isEn } from '../i18n.js';
import { isKbAction } from './inputBindings.js';

export const VAR_REVIEW_TUNING = Object.freeze({
  SAMPLE_HZ: 64,
  // replay (game seconds around the contact tF; real seconds for the freeze)
  A_PRE: 0.95, // wide angle from this long before the contact...
  A_SPEED: 1.0, // ...at this speed, easing down to...
  A_SLOW: 0.36, // ...this at the contact
  FREEZE_SEC: 0.55, // freeze frame on the contact (real s): the lines click in
  B_PRE: 0.22, // close angle: from this long before the contact...
  B_POST: 0.55, // ...to this long after
  B_SPEED: 0.5,
  STUN_WAIT: 1.5, // game s after the foul event to find the fall in the recording (online lag)
  // cameras
  CHECK_DIST: 4.3,
  CHECK_UP: 2.05,
  CHECK_FOV: 36,
  WIDE_UP: 9.5,
  WIDE_BACK: 15.5,
  WIDE_FOV: 34,
  CLOSE_DIST: 8.2,
  CLOSE_UP: 2.7,
  CLOSE_FOV: 30,
  MON_DIST: 6.4,
  MON_UP: 2.35,
  MON_FOV: 38,
  // LEGO lines
  PLATE_STEP: 0.52,
  LINE_Y: 0.035,
  BUILD_SEC: 0.42, // all plates in by then (first one at 0)
  // players on the spot during the check
  APPEALS: 2, // fouled side: TV rectangles at the referee
  PROTESTS: 2, // defenders: waving it off
});

const R = VAR_REVIEW_TUNING;
const HOME = 'red'; // the stands are Wisła's: their cheers / whistles follow the red side
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

// ===========================================================================
// Props: the pitch-side monitor (a LEGO TV on a stand) and the plate lines
// ===========================================================================
function stud(r = 0.075, h = 0.06) {
  return new THREE.CylinderGeometry(r, r, h, 14);
}

class VarMonitor {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'VarMonitor';
    this.group.visible = false;
    this.mats = [];
    this.geos = [];
    const mat = (hex, rough = 0.3, extra = {}) => {
      const m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0.03, ...extra });
      this.mats.push(m);
      return m;
    };
    const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
      this.geos.push(geo);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    const dark = mat(0x3a3f47);
    const grey = mat(0xa9b0b9);
    const black = mat(0x15171c, 0.22);
    const cyan = mat(0x19d3e6, 0.25, { emissive: 0x0c6a74, emissiveIntensity: 0.6 });
    const red = mat(0xc8102e, 0.25, { emissive: 0x500612, emissiveIntensity: 0.5 });
    // 2x4 base plate + studs
    add(new THREE.BoxGeometry(1.04, 0.14, 0.56), dark, 0, 0.07, 0);
    const sg = stud();
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) add(sg, dark, -0.39 + i * 0.26, 0.17, -0.13 + j * 0.26);
    // 1x1 column
    add(new THREE.BoxGeometry(0.22, 1.06, 0.22), grey, 0, 0.67, 0);
    // the TV: body, bezel, studs on top, a knob, two antennae with cyan / red tips
    add(new THREE.BoxGeometry(1.36, 0.94, 0.44), black, 0, 1.66, 0);
    add(new THREE.BoxGeometry(1.24, 0.82, 0.02), grey, 0, 1.66, 0.225);
    const tg = stud(0.085, 0.07);
    for (let i = 0; i < 4; i++) add(tg, black, -0.48 + i * 0.32, 2.16, 0);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12), red, 0.58, 1.36, 0.235, Math.PI / 2);
    const ag = new THREE.CylinderGeometry(0.022, 0.022, 0.66, 8);
    add(ag, grey, -0.2, 2.42, 0, 0, 0, 0.5);
    add(ag, grey, 0.2, 2.42, 0, 0, 0, -0.5);
    const tip = new THREE.SphereGeometry(0.065, 12, 10);
    add(tip, cyan, -0.36, 2.71, 0);
    add(tip, red, 0.36, 2.71, 0);
    // screen: canvas
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 160;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const screenMat = new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false });
    this.mats.push(screenMat);
    const screen = add(new THREE.PlaneGeometry(1.14, 0.72), screenMat, 0, 1.66, 0.237);
    screen.castShadow = false;
    this.mode = 'check';
    this.t = 0;
    this.scale = 0;
    this.showing = false;
    this._key = '';
  }

  place(spot) {
    this.group.position.set(spot.x, 0, spot.z);
    // facing the pitch, turned a little toward where the referee stands
    const dx = (spot.refX - spot.x) * 0.9;
    const dz = spot.faceZ * 1.4;
    this.group.rotation.y = Math.atan2(dx, dz);
  }

  show(on) {
    this.showing = on;
    if (on) {
      this.group.visible = true;
      this.t = 0;
    }
  }

  setMode(mode) {
    this.mode = mode;
  }

  update(dt) {
    if (!this.group.visible) return;
    this.t += dt;
    // pops up like a brick snapped on (overshoot), drops away at the end
    const target = this.showing ? 1 : 0;
    if (this.showing) {
      const k = clamp(this.t / 0.5, 0, 1);
      this.scale = k >= 1 ? 1 : 1 + Math.sin(k * Math.PI * 1.5) * (1 - k) * 0.35 - (1 - k) ** 3;
    } else {
      this.scale = Math.max(0, this.scale - dt / 0.28);
    }
    this.group.scale.setScalar(Math.max(0.001, this.scale));
    if (!this.showing && this.scale <= 0) {
      this.group.visible = false;
      return;
    }
    if (target) this._draw();
  }

  _draw() {
    const tick = Math.floor(this.t * 8);
    const key = `${this.mode}:${tick}`;
    if (key === this._key) return;
    this._key = key;
    const c = this.ctx;
    const W = 256;
    const H = 160;
    const look = {
      check: ['#0a1226', '#19d3e6', '#ffffff', t('ANALIZA')],
      stands: ['#c8102e', '#ffffff', '#ffffff', t('KARNY ✓')],
      cancelled: ['#0b2a8c', '#ffffff', '#ffffff', t('BRAK ✗')],
      dive: ['#ffd21a', '#111318', '#111318', t('SYMULACJA')],
    }[this.mode] || ['#0a1226', '#19d3e6', '#ffffff', t('ANALIZA')];
    c.fillStyle = look[0];
    c.fillRect(0, 0, W, H);
    // the VAR brick
    c.fillStyle = look[1];
    for (let i = 0; i < 3; i++) c.fillRect(70 + i * 44, 22, 28, 12);
    c.fillRect(56, 34, 144, 62);
    c.fillStyle = look[0];
    c.font = 'italic 900 50px "Arial Black", Impact, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('VAR', W / 2, 67);
    c.fillStyle = look[2];
    c.font = '900 26px "Arial Black", Arial, sans-serif';
    c.fillText(look[3], W / 2, 124, W - 20);
    if (this.mode === 'check') {
      if (tick % 2 === 0) {
        c.fillStyle = '#ff2a3d';
        c.fillRect(14, 12, 12, 12);
      }
      // rolling scan bar
      const y = ((this.t * 90) % (H + 30)) - 15;
      c.fillStyle = 'rgba(25, 211, 230, 0.16)';
      c.fillRect(0, y, W, 14);
    }
    c.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (let y = 0; y < H; y += 4) c.fillRect(0, y, W, 1);
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const g of new Set(this.geos)) g.dispose();
    for (const m of this.mats) m.dispose();
    this.tex.dispose();
  }
}

/** Lines of 1x2 LEGO plates on the pitch, clicking in one after another. */
class VarLines {
  constructor(max = 220) {
    const plate = new THREE.BoxGeometry(0.5, 0.08, 0.24);
    plate.translate(0, 0.04, 0);
    const s1 = new THREE.CylinderGeometry(0.068, 0.068, 0.05, 12);
    s1.translate(-0.125, 0.105, 0);
    const s2 = new THREE.CylinderGeometry(0.068, 0.068, 0.05, 12);
    s2.translate(0.125, 0.105, 0);
    const parts = [plate, s1, s2].map((g) => (g.index ? g.toNonIndexed() : g));
    this.geo = mergeGeometries(parts, false);
    for (const g of [plate, s1, s2, ...parts]) if (g !== this.geo) g.dispose();
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.02 });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, max);
    this.mesh.name = 'VarLines';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.castShadow = false;
    this.max = max;
    this.items = []; // { x, z, yaw, delay }
    this.t = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this._c = new THREE.Color();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  /** segs: [{ x0, z0, x1, z1, color }], rings: [{ x, z, r, color }] — laid out from the contact outward. */
  build(segs, rings, from) {
    this.items.length = 0;
    const push = (x, z, yaw, color) => {
      if (this.items.length >= this.max) return;
      this.items.push({ x, z, yaw, color, d: Math.hypot(x - from.x, z - from.z) });
    };
    for (const s of segs) {
      const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
      const n = Math.max(1, Math.round(len / R.PLATE_STEP));
      const yaw = Math.atan2(s.x1 - s.x0, s.z1 - s.z0) + Math.PI / 2;
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        push(lerp(s.x0, s.x1, k), lerp(s.z0, s.z1, k), yaw, s.color);
      }
    }
    for (const r of rings) {
      const n = Math.max(8, Math.round((Math.PI * 2 * r.r) / R.PLATE_STEP));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        push(r.x + Math.cos(a) * r.r, r.z + Math.sin(a) * r.r, -a, r.color);
      }
    }
    const maxD = Math.max(1, ...this.items.map((it) => it.d));
    for (const it of this.items) it.delay = (it.d / maxD) * R.BUILD_SEC;
    this.mesh.count = this.items.length;
    this.items.forEach((it, i) => {
      this._c.set(it.color);
      this.mesh.setColorAt(i, this._c);
    });
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.t = 0;
    this.on = false;
    this._place();
  }

  start() {
    this.t = 0;
    this.on = true;
    this.mesh.visible = this.items.length > 0;
  }

  hide() {
    this.on = false;
    this.mesh.visible = false;
  }

  update(dt) {
    if (!this.on) return;
    this.t += dt;
    this._place();
  }

  _place() {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const k = clamp((this.t - it.delay) / 0.16, 0, 1);
      // drops in from above and clicks down (tiny overshoot)
      const y = R.LINE_Y + (1 - k) * (1 - k) * 0.9 - Math.sin(k * Math.PI) * 0.03;
      const sc = k <= 0 ? 0.0001 : 0.6 + 0.4 * k;
      this._p.set(it.x, y, it.z);
      this._q.setFromAxisAngle(this._up, it.yaw);
      this._s.set(sc, sc, sc);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
  }
}

// ===========================================================================
// Presenter
// ===========================================================================
export class VarReview {
  /**
   * @param {object} o
   * @param {object} o.world  the scene (cameraController, stadium, postfx, playerById, refereeVisual)
   * @param {import('./matchEngine.js').MatchEngine} [o.engine]  offline: runs the review (VarCore)
   * @param {object} [o.audio]
   * @param {boolean} [o.online]  events come from the server, no core here
   * @param {() => boolean} [o.isBusy]  the foul close-up etc. (offline: the review waits for it)
   * @param {() => object} [o.getInput]  the InputController (skip keys, device glyphs)
   */
  constructor({ world, engine = null, audio = null, online = false, isBusy = null, getInput = null } = {}) {
    this.world = world;
    this.engine = engine;
    this.audio = audio;
    this.online = Boolean(online);
    this.isBusy = isBusy || (() => false);
    this.getInput = getInput || (() => engine?.input || null);
    this.core = !this.online && engine ? new VarCore({ engine }) : null;
    this.hud = new VarHud({ onSkip: () => this.skip() });
    this.rec = new SnapshotRecorder();
    this.simTime = 0;
    this.prevPhase = null;
    this.foul = null; // last foul: { t, victimId, foulerId, pos, waitStun, waited }
    this.stage = null; // null | 'check' | 'replay' | 'signal' | 'decision'
    this.stageT = 0;
    this.info = null;
    this.mon = null;
    this.timeScale = 1;
    this.pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 40, roll: 0, shot: 'var' };
    this._want = new THREE.Vector3();
    this._wantLook = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._snapCam = false;
    this._decorHidden = false;
    this._gestured = []; // { visual, g, kind, t0 }
    this.plan = null; // replay plan while the feed runs
    this.monitor = null;
    this.lines = null;

    this._onKeyDown = this._onKeyDown.bind(this);
    window.addEventListener('keydown', this._onKeyDown, true);
    try {
      const params = new URLSearchParams(window.location.search);
      // (the online presenter has no core: window.__varOnline for its status)
      if (params.get('debug') === '1' && this.online) window.__varOnline = this;
      else if (params.get('debug') === '1') {
        window.__var = {
          status: () => this.status(),
          force: (outcome) => this.core?.force(outcome) ?? null,
          boxFoul: (outcome = 'stands', victimTeam = 'red') => this.debugBoxFoul(outcome, victimTeam),
          skip: () => this.skip(),
          review: this,
        };
      }
    } catch {
      // no window
    }
  }

  get active() {
    return this.stage != null || Boolean(this.core?.active);
  }

  /** The skip button / keys apply (offline: the whole review; online: only the replay). */
  get skippable() {
    if (this.online) return this.stage === 'replay' && Boolean(this.plan);
    return Boolean(this.core?.active) && this.stage != null;
  }

  status() {
    return {
      stage: this.stage,
      stageT: +this.stageT.toFixed(2),
      core: this.core?.status() || null,
      plan: this.plan ? { shot: this.plan.shots[this.plan.idx]?.id || null, head: +this.plan.head.toFixed(3), tF: +this.plan.tF.toFixed(3), freeze: +this.plan.freezeT.toFixed(2) } : null,
      buffered: +(this.rec.newest - this.rec.oldest).toFixed(2),
      foul: this.foul ? { t: +this.foul.t.toFixed(2), waitStun: this.foul.waitStun } : null,
      outcome: this.info?.outcome || null,
    };
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------
  /** Every match event (offline: before the scuffle). True when the VAR took this foul. */
  handleEvent(evt) {
    const type = evt?.type;
    if (!type) return false;
    const armed = this.core ? this.core.handleEvent(evt) : false;
    switch (type) {
      case 'foul':
        this.foul = {
          t: this.simTime,
          victimId: evt.victimId,
          foulerId: evt.playerId,
          pos: { x: evt.pos?.x ?? 0, z: evt.pos?.z ?? 0 },
          waitStun: true,
          waited: 0,
        };
        break;
      case 'var_check':
        this._beginCheck(evt);
        break;
      case 'var_replay':
        this._beginReplay(evt);
        break;
      case 'var_signal':
        this._beginSignal(evt);
        break;
      case 'var_decision':
        this._beginDecision(evt);
        break;
      case 'var_end':
        this._finish(true);
        break;
      case 'kickoff':
      case 'second_half':
      case 'halftime':
      case 'fulltime':
      case 'goal':
        if (this.stage) this.cancel();
        break;
      default:
        break;
    }
    return armed;
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------
  /** Offline, before engine.update: real dt (0 while paused). Runs the core, reads the skip buttons. */
  preUpdate(dt) {
    const core = this.core;
    if (this._stage) this._stepDebugFoul(Math.min(dt, 0.05));
    if (!core || core.phase === 'idle' || !(dt > 0)) return;
    // the engine leaves the buttons alone while it holds the restart: nothing carries over to the penalty
    const p = this.engine?.input?.pending;
    const pressed = Boolean(p && (p.shootPressed || p.passPressed || p.lobPressed || p.throughPressed));
    this.engine?.input?.consumeActions?.();
    if (core.phase === 'armed') {
      core.tickArmed(dt, Boolean(this.isBusy()));
      return;
    }
    if (pressed && this.stageT > 0.25) this.skip();
    core.step(Math.min(dt, 0.05));
  }

  /** After the referee update: the foul build-up for the replay (game time). */
  record(state, simDt) {
    if (!state) return;
    const phase = state.phase;
    const prev = this.prevPhase;
    this.prevPhase = phase;
    if (phase === 'idle' || phase === 'halftime' || phase === 'fulltime') {
      this.rec.clear();
      this.foul = null;
      return;
    }
    if (phase === 'kickoff' && prev !== 'kickoff') {
      this.rec.clear();
      this.foul = null;
    }
    if (state.paused || this.stage === 'replay') return; // the feed reads the buffer: keep it still
    const step = Math.min(Math.max(Number(simDt) || 0, 0), 0.05);
    if (step <= 0) return;
    this.simTime += step;
    // the moment he goes down (online the event runs ahead of the interpolated picture)
    const f = this.foul;
    if (f?.waitStun) {
      f.waited += step;
      const v = state.players?.find((q) => q.id === f.victimId);
      if (v && (v.stunTimer || 0) > 0.45) {
        f.t = this.simTime;
        f.pos = { x: v.pos.x, z: v.pos.z };
        f.waitStun = false;
        this.rec.push(state, this.simTime); // the contact frame itself, whatever the sample rate says
        return;
      } else if (f.waited > R.STUN_WAIT) f.waitStun = false;
    }
    if (this.rec.count && this.simTime - this.rec.newest < 1 / R.SAMPLE_HZ - 1e-6) return;
    this.rec.push(state, this.simTime);
  }

  /** Before world.syncState: cameras, props, HUD. dt: real seconds (0 while paused). */
  update(state, dt) {
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.05);
    this.monitor?.update(step);
    // he is the subject of the live shots: the close-up occluder must not hide him
    const rv = this.world?.refereeVisual;
    if (rv) rv.featured = this.stage === 'check' || this.stage === 'signal' || this.stage === 'decision' || (this.stage === 'replay' && !this.plan);
    if (!this.stage) {
      this._stepGestures(step);
      return;
    }
    this.stageT += step;
    if (this.online && step > 0) this._readOnlineSkip();
    this._stepGestures(step);
    this.lines?.update(step);
    if (this.stage === 'replay' && this.plan) return; // the feed camera runs in view()
    this._liveCamera(step);
  }

  /** The replayed snapshot to render (or null). Sets timeScale. */
  view(dt) {
    const plan = this.plan;
    if (this.stage !== 'replay' || !plan) {
      this.timeScale = 1;
      return null;
    }
    const real = Math.min(Math.max(Number(dt) || 0, 0), 0.05);
    this._advance(plan, real);
    const snap = this.rec.sample(plan.head);
    if (!snap) return null;
    const live = this.engine;
    if (live) {
      if (snap.score && live.score) {
        snap.score.red = live.score.red;
        snap.score.blue = live.score.blue;
      }
      snap.clockSec = live.clockSec;
      snap.displayClockSec = typeof live.displayClockSec === 'function' ? live.displayClockSec() : live.clockSec;
    }
    if (plan.snapVisuals) {
      plan.snapVisuals = false;
      this._snapVisuals(snap);
    }
    this._feedCamera(plan, real);
    this.hud.setTimecode(plan.head - plan.tF + 12.4, Math.max(0, Math.floor((live?.clockSec || 0) / 60)));
    return snap;
  }

  // -------------------------------------------------------------------------
  // Stages
  // -------------------------------------------------------------------------
  _cc() {
    return this.world?.cameraController || null;
  }

  _camSide() {
    return (this._cc()?.side ?? 1) < 0 ? -1 : 1;
  }

  _refPos() {
    return this.world?.refereeVisual?.root?.position || null;
  }

  _takeCamera() {
    const cc = this._cc();
    if (!cc?.camera) return;
    if (cc.cinematic !== this.pose) {
      // swoop from wherever the camera is
      const cam = cc.camera;
      this.pose.position.copy(cam.position);
      cam.getWorldDirection(this._v);
      this.pose.lookAt.copy(cam.position).addScaledVector(this._v, 12);
      this.pose.fov = cam.fov;
      this.pose.roll = 0;
      cc.setCinematic(this.pose);
    }
    if (this.world && !this.world.hideDecor) {
      this.world.hideDecor = true;
      this._decorHidden = true;
    }
  }

  _beginCheck(evt) {
    if (this.stage) this._finish(false);
    this.info = { team: evt.team, foulTeam: evt.foulTeam, victimId: evt.victimId, foulerId: evt.foulerId, pos: { ...(evt.pos || { x: 0, z: 0 }) }, outcome: null };
    this.stage = 'check';
    this.stageT = 0;
    this._takeCamera();
    this.hud.show({ input: this.getInput(), skippable: !this.online });
    this.hud.setStage('check');
    this.hud.setChip(t('VAR sprawdza…'));
    this.world?.stadium?.setVar?.('check');
    this.audio?.playVarCheck?.(VAR_TUNING.CHECK_SEC + VAR_TUNING.REPLAY_SEC + VAR_TUNING.SIGNAL_SEC + 0.3);
    // the monitor pops up by the far touchline
    this.mon = varMonitorSpot(this.info.pos.x, this._camSide());
    this._ensureProps();
    this.monitor.place(this.mon);
    this.monitor.setMode('check');
    this.monitor.show(true);
    this._startGestures();
  }

  _beginReplay() {
    if (!this.info) return;
    this.stage = 'replay';
    this.stageT = 0;
    this._clearGestures();
    this.hud.setStage('replay');
    this.hud.setChip(t('Analiza VAR'));
    this.plan = this._plan();
    if (!this.plan) return; // nothing recorded (joined late): the live camera follows the referee
    const w = this.world;
    this.hud.cut();
    this.hud.setFeed(true, { strap: t('Rzut karny — możliwe przewinienie') });
    w?.postfx?.setGrade?.({ saturation: 0.62, tint: [0.9, 1.02, 1.08] }, { rate: 14 });
    w?.postfx?.pulse?.('cut', 1);
    this._buildLines(this.plan);
    this._startShot(0);
  }

  _beginSignal() {
    if (!this.info) return;
    this._endFeed();
    this.stage = 'signal';
    this.stageT = 0;
    this.hud.setStage('signal');
    this.hud.setChip(t('Analiza VAR'));
    this._snapCam = true;
  }

  _beginDecision(evt) {
    if (!this.info) this.info = { team: evt.team, foulTeam: evt.foulTeam, victimId: evt.victimId, foulerId: evt.foulerId, pos: { ...(evt.pos || { x: 0, z: 0 }) } };
    const fromFeed = this.stage === 'replay' || this.stage === 'check';
    this._endFeed();
    this._clearGestures();
    if (!this.stage) this._takeCamera();
    if (!this.mon) {
      this.mon = varMonitorSpot(this.info.pos.x, this._camSide());
      this._ensureProps();
      this.monitor.place(this.mon);
      this.monitor.show(true);
    }
    this.stage = 'decision';
    this.stageT = 0;
    if (fromFeed) this._snapCam = true;
    const outcome = evt.outcome || 'stands';
    this.info.outcome = outcome;
    const winner = varWinner(outcome, this.info.team);
    const good = winner === HOME;
    let player = null;
    if (outcome === 'dive') {
      const v = this.world?.playerById?.get(this.info.victimId);
      const data = v?.playerData || v?.data || null;
      if (data) {
        const num = getShirtNumber(data);
        player = `${num ? `#${num} ` : ''}${getSurname(data)}`;
      }
    }
    this.hud.show({ input: this.getInput(), skippable: !this.online });
    this.hud.setStage('decision');
    this.hud.showCall(outcome, { player, good: outcome === 'dive' ? good : good });
    this.world?.stadium?.setVar?.(outcome);
    this.monitor?.setMode(outcome);
    this.audio?.playVarDecision?.();
    // the home stands: a cheer for a call that suits Wisła, a wall of whistles otherwise
    setTimeout(() => {
      if (this.stage !== 'decision') return;
      if (good) {
        this.audio?.playCheer?.();
        this.world?.triggerCrowdExcitement?.(1.1);
      } else {
        this.audio?.playCrowdWhistles?.(0.95);
        this.world?.triggerCrowdExcitement?.(0.55);
      }
    }, 260);
    this.world?.postfx?.pulse?.('hit', 0.5);
    this._cc()?.addShake?.(0.18);
    const myTeam = this.online ? null : 'red';
    if (!myTeam || winner === myTeam) this.engine?.rumble?.({ duration: 200, strong: 0.45, weak: 0.4 });
  }

  /** Back to the match: camera released, overlay and props away. */
  _finish(glide = true) {
    if (!this.stage) return;
    this._endFeed();
    this._clearGestures();
    this.stage = null;
    this.stageT = 0;
    this.info = null;
    this.hud.hide();
    this.world?.stadium?.setVar?.(null);
    this.monitor?.show(false);
    const cc = this._cc();
    if (cc && cc.cinematic === this.pose) {
      if (glide) {
        cc.currentPos?.copy?.(this.pose.position);
        cc.currentLook?.copy?.(this.pose.lookAt);
        cc.snapNext = false;
      }
      cc.setCinematic(null);
    }
    if (this._decorHidden && this.world) this.world.hideDecor = false;
    this._decorHidden = false;
    this.world?.postfx?.setFocus?.(null, 0);
  }

  _endFeed() {
    if (!this.plan) return;
    this.plan = null;
    this.timeScale = 1;
    const w = this.world;
    this.hud.setFeed(false);
    this.hud.setTag(null);
    this.hud.cut();
    this.lines?.hide();
    w?.postfx?.setGrade?.(null, { rate: 10 });
    w?.postfx?.pulse?.('cut', 1);
    // live poses snap back
    for (const v of w?.playerVisuals || []) v.hasSynced = false;
    const bv = w?.ballVisual;
    if (bv) {
      bv.hasPrev = false;
      if (bv.trailSamples) bv.trailSamples.length = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Live cameras (check / signal / decision)
  // -------------------------------------------------------------------------
  _liveCamera(dt) {
    const cc = this._cc();
    if (!cc || cc.cinematic !== this.pose) return;
    const side = this._camSide();
    const want = this._want;
    const look = this._wantLook;
    let fov;
    let rate = 4.2;
    const ref = this._refPos();
    if (this.stage === 'check' || (this.stage === 'replay' && !this.plan)) {
      // the referee, hand at his ear, the play behind him
      const rx = ref ? ref.x : this.info.pos.x;
      const rz = ref ? ref.z : this.info.pos.z;
      const inward = rx > 0 ? -1 : 1;
      want.set(rx + inward * 1.5, R.CHECK_UP, rz + side * R.CHECK_DIST);
      look.set(rx - inward * 0.3, 1.5, rz);
      fov = R.CHECK_FOV - smoothstep(0, 1.4, this.stageT) * 4;
      rate = this.stageT < 0.6 ? 3.4 : 4.2;
    } else {
      // at the monitor: referee + TV, the far stand behind
      const m = this.mon;
      const s = m.x < 0 ? -1 : 1;
      const midX = m.x * 0.45 + m.refX * 0.55;
      const midZ = m.z * 0.4 + m.refZ * 0.6;
      const back = this.stage === 'decision' ? smoothstep(0.2, 1.6, this.stageT) * 1.6 : 0;
      want.set(midX - s * 1.6, R.MON_UP + back * 0.35, midZ + m.faceZ * (R.MON_DIST + back));
      look.set(midX + s * 0.1, 1.5 + back * 0.45, midZ);
      fov = R.MON_FOV + back * 2;
    }
    const pose = this.pose;
    if (this._snapCam) {
      this._snapCam = false;
      pose.position.copy(want);
      pose.lookAt.copy(look);
      pose.fov = fov;
    } else {
      pose.position.lerp(want, damp(rate, dt));
      pose.lookAt.lerp(look, damp(rate * 1.4, dt));
      pose.fov += (fov - pose.fov) * damp(3, dt);
    }
    pose.roll = 0;
    this.world?.postfx?.setFocus?.(look, 0.6);
  }

  // -------------------------------------------------------------------------
  // The VAR feed (replay)
  // -------------------------------------------------------------------------
  _plan() {
    const rec = this.rec;
    const f = this.foul;
    if (!f || rec.count < 8) return null;
    const tF = clamp(f.t, rec.oldest, rec.newest);
    if (tF - rec.oldest < 0.3) return null;
    // contact: between the two at the moment of the foul
    const snap = rec.sample(tF);
    const vic = snap?.players?.find((p) => p.id === f.victimId);
    const fou = snap?.players?.find((p) => p.id === f.foulerId);
    const c = vic ? { x: vic.pos.x, z: vic.pos.z } : { ...f.pos };
    let dir = { x: 1, z: 0 };
    if (vic && fou) {
      const dx = vic.pos.x - fou.pos.x;
      const dz = vic.pos.z - fou.pos.z;
      const l = Math.hypot(dx, dz);
      if (l > 0.05) {
        dir = { x: dx / l, z: dz / l };
        c.x = (vic.pos.x * 2 + fou.pos.x) / 3;
        c.z = (vic.pos.z * 2 + fou.pos.z) / 3;
      }
    }
    const close = this._closeAngle(c, dir, [rec.sample(Math.max(rec.oldest, tF - R.B_PRE)), snap, rec.sample(Math.min(rec.newest, tF + R.B_POST))], f);
    const aStart = Math.max(rec.oldest, tF - R.A_PRE);
    const bStart = Math.max(rec.oldest, tF - R.B_PRE);
    const bEnd = Math.min(rec.newest, tF + R.B_POST);
    return {
      tF,
      c,
      dir,
      close,
      s: c.x < 0 ? -1 : 1,
      head: aStart,
      idx: 0,
      shots: [
        { id: 'wide', label: t('Kamera 2 · szeroko'), t0: aStart, t1: tF },
        { id: 'close', label: t('Kamera 5 · zbliżenie'), t0: bStart, t1: Math.max(bStart + 0.1, bEnd) },
      ],
      freezeT: 0,
      frozen: false,
      snapVisuals: true,
      snapCam: true,
      done: false,
    };
  }

  /**
   * Where the close-up stands (unit vector from the contact): side-on to the challenge, the camera's side
   * first, but swung round (either side, up to 50° off square) when somebody else would block the lens.
   */
  _closeAngle(c, dir, snaps, f) {
    const side = this._camSide();
    let best = null;
    for (const flip of [1, -1]) {
      let px = -dir.z;
      let pz = dir.x;
      if (pz * side * flip < 0) {
        px = -px;
        pz = -pz;
      }
      for (const deg of [0, -25, 25, -50, 50]) {
        const a = (deg * Math.PI) / 180;
        const ux = px * Math.cos(a) - pz * Math.sin(a);
        const uz = px * Math.sin(a) + pz * Math.cos(a);
        const camX = c.x + ux * R.CLOSE_DIST;
        const camZ = c.z + uz * R.CLOSE_DIST;
        let block = 0;
        for (const snap of snaps) {
          for (const p of snap?.players || []) {
            if (p.id === f.victimId || p.id === f.foulerId || p.sentOff) continue;
            // distance to the sight line, lens to contact
            const ax = p.pos.x - camX;
            const az = p.pos.z - camZ;
            const along = (ax * -ux + az * -uz) / R.CLOSE_DIST;
            if (along < -0.05 || along > 0.92) continue;
            const off = Math.abs(ax * uz - az * ux);
            if (off < 1.25) block += 1.25 - off;
          }
        }
        // behind the goal / outside the stands' reach: no
        if (Math.abs(camX) > PITCH.HALF_LENGTH + 1.5 || Math.abs(camZ) > PITCH.HALF_WIDTH + 3) block += 5;
        const score = block * 10 + Math.abs(deg) / 50 + (flip < 0 ? 0.6 : 0);
        if (!best || score < best.score) best = { score, x: ux, z: uz };
      }
    }
    return best;
  }

  _startShot(i) {
    const plan = this.plan;
    plan.idx = i;
    const s = plan.shots[i];
    plan.head = s.t0;
    plan.snapCam = true;
    plan.snapVisuals = true;
    this.hud.setCamera(s.label);
    if (i > 0) {
      this.world?.postfx?.pulse?.('flash', 0.4);
      this.world?.postfx?.pulse?.('cut', 1);
    }
  }

  _advance(plan, real) {
    const s = plan.shots[plan.idx];
    if (!s || plan.done) {
      this.timeScale = 0;
      return;
    }
    if (s.id === 'wide') {
      if (plan.head >= s.t1) {
        // the freeze frame on the contact: the lines click in
        if (!plan.frozen) {
          plan.frozen = true;
          this.hud.setFreeze(true);
          this.lines?.start();
          this.world?.postfx?.pulse?.('flash', 0.3);
          this.audio?.playBrickCrunch?.(0.45);
        }
        plan.freezeT += real;
        this.timeScale = 0;
        if (plan.freezeT >= R.FREEZE_SEC) {
          this.hud.setFreeze(false);
          this._startShot(1);
        }
        return;
      }
      const speed = lerp(R.A_SPEED, R.A_SLOW, smoothstep(s.t1 - 0.45, s.t1, plan.head));
      this.timeScale = speed;
      plan.head = Math.min(s.t1, plan.head + real * speed);
      return;
    }
    this.timeScale = R.B_SPEED;
    plan.head += real * R.B_SPEED;
    if (plan.head >= s.t1) {
      plan.head = s.t1;
      plan.done = true; // hold the last frame until the core moves on
      this.timeScale = 0;
    }
  }

  _feedCamera(plan, dt) {
    const cc = this._cc();
    if (!cc) return;
    if (cc.cinematic !== this.pose) cc.setCinematic(this.pose);
    const s = plan.shots[plan.idx];
    const c = plan.c;
    const side = this._camSide();
    const want = this._want;
    const look = this._wantLook;
    let fov;
    if (s.id === 'wide') {
      // high broadcast angle from the camera side, a touch toward halfway, slow push in
      const prog = clamp((plan.head - s.t0) / Math.max(0.1, s.t1 - s.t0), 0, 1);
      const k = 1 - 0.16 * smoothstep(0, 1, prog) - (plan.frozen ? 0.05 * smoothstep(0, R.FREEZE_SEC, plan.freezeT) : 0);
      const ball = this.rec.ballAt(plan.head, this._v);
      want.set(c.x - plan.s * 6.5 * k, R.WIDE_UP * k, c.z + side * R.WIDE_BACK * k);
      look.set(lerp(c.x, ball.x, 0.3), 0.5, lerp(c.z, ball.z, 0.3));
      fov = R.WIDE_FOV;
    } else {
      // low, side-on to the challenge (swung clear of anybody in the way), zooming in as he goes down
      const px = plan.close.x;
      const pz = plan.close.z;
      const prog = clamp((plan.head - s.t0) / Math.max(0.1, s.t1 - s.t0), 0, 1);
      want.set(c.x + px * R.CLOSE_DIST - plan.dir.x * 0.8, R.CLOSE_UP - prog * 0.5, c.z + pz * R.CLOSE_DIST - plan.dir.z * 0.8);
      look.set(c.x + plan.dir.x * 0.4, 0.75, c.z + plan.dir.z * 0.4);
      fov = R.CLOSE_FOV - prog * 6;
    }
    const pose = this.pose;
    if (plan.snapCam) {
      plan.snapCam = false;
      pose.position.copy(want);
      pose.lookAt.copy(look);
      pose.fov = fov;
    } else {
      pose.position.lerp(want, damp(5, dt));
      pose.lookAt.lerp(look, damp(7, dt));
      pose.fov += (fov - pose.fov) * damp(4, dt);
    }
    pose.roll = 0;
    this.world?.postfx?.setFocus?.(look, 0.5);
    // the "KONTAKT?" tag on the contact while the lines are down
    this.hud.setTag(this.lines?.on ? this._project(c.x, 0.25, c.z) : null);
  }

  _project(x, y, z) {
    const cam = this._cc()?.camera;
    if (!cam) return null;
    this._v.set(x, y, z).project(cam);
    if (this._v.z > 1 || Math.abs(this._v.x) > 1.1 || Math.abs(this._v.y) > 1.1) return null;
    return { x: (this._v.x * 0.5 + 0.5) * window.innerWidth, y: (-this._v.y * 0.5 + 0.5) * window.innerHeight };
  }

  _snapVisuals(snap) {
    const w = this.world;
    for (const p of snap.players) {
      const v = w?.playerById?.get(p.id);
      if (!v) continue;
      v.hasSynced = false;
      if (Number.isFinite(p.yaw)) {
        v.curYaw = p.yaw;
        if (v.yawGroup) v.yawGroup.rotation.y = p.yaw;
      }
    }
    const bv = w?.ballVisual;
    if (bv) {
      bv.hasPrev = false;
      if (bv.trailSamples) bv.trailSamples.length = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Props
  // -------------------------------------------------------------------------
  _ensureProps() {
    const parent = this.world?.scene;
    if (!parent) return;
    if (!this.monitor) {
      this.monitor = new VarMonitor();
      parent.add(this.monitor.group);
    }
    if (!this.lines) {
      this.lines = new VarLines();
      parent.add(this.lines.mesh);
    }
  }

  /** The box edges in VAR cyan, the contact lines like offside lines, a ring round the contact. */
  _buildLines(plan) {
    this._ensureProps();
    if (!this.lines) return;
    const c = plan.c;
    const s = plan.s;
    const L = PITCH.HALF_LENGTH;
    const front = s * (L - PITCH.PENALTY_DEPTH);
    const hw = PITCH.PENALTY_HALF_WIDTH;
    const sz = c.z < 0 ? -1 : 1;
    const CYAN = 0x19d3e6;
    const YELLOW = 0xffd21a;
    const RED = 0xff3348;
    const segs = [
      { x0: front, z0: -hw, x1: front, z1: hw, color: CYAN },
      { x0: front, z0: sz * hw, x1: s * (L - 0.3), z1: sz * hw, color: CYAN },
      { x0: c.x, z0: -hw, x1: c.x, z1: hw, color: YELLOW },
      { x0: c.x, z0: c.z, x1: front, z1: c.z, color: RED },
    ];
    this.lines.build(segs, [{ x: c.x, z: c.z, r: 0.95, color: YELLOW }], c);
    // the comic precision: how deep in the box (pitch metres, "+" = inside)
    const depth = Math.abs(c.x) - Math.abs(front);
    const txt = `${depth >= 0 ? '+' : '−'}${Math.abs(depth).toFixed(2).replace('.', isEn ? '.' : ',')} m`;
    this.hud.setFeed(true, { strap: t('Linia pola karnego: {txt} · kontakt?', { txt }) });
  }

  // -------------------------------------------------------------------------
  // Players on the spot: appeals for the TV, waving it off (the gesture layer of PlayerVisual)
  // -------------------------------------------------------------------------
  _startGestures() {
    this._clearGestures();
    const w = this.world;
    const info = this.info;
    if (!w?.playerVisuals || !info) return;
    const c = info.pos;
    const near = (team) =>
      w.playerVisuals
        .filter((v) => v.team === team && !v.isGK && v.id !== info.victimId && v.root?.visible !== false)
        .sort((a, b) => a.root.position.distanceToSquared(this._v.set(c.x, 0, c.z)) - b.root.position.distanceToSquared(this._v.set(c.x, 0, c.z)));
    const add = (v, kind, t0) => {
      if (!v || v.gesture) return; // (never the referee's own layer)
      const g = { pose: {}, w: 0 };
      v.gesture = g;
      this._gestured.push({ visual: v, g, kind, t: -t0 });
    };
    near(info.team).slice(0, R.APPEALS).forEach((v, i) => add(v, 'tv', 0.15 + i * 0.35));
    near(info.foulTeam).slice(0, R.PROTESTS).forEach((v, i) => add(v, 'no', 0.3 + i * 0.3));
  }

  _stepGestures(dt) {
    for (const x of this._gestured) {
      x.t += dt;
      for (const k in x.g.pose) delete x.g.pose[k];
      if (x.t <= 0) {
        x.g.w = 0;
        continue;
      }
      x.g.w = varGesturePose(x.kind, x.t, x.kind === 'no' ? 2.4 : 30, x.g.pose);
    }
  }

  _clearGestures() {
    for (const x of this._gestured) if (x.visual.gesture === x.g) x.visual.gesture = null;
    this._gestured.length = 0;
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  skip() {
    if (this.online) {
      // the server's clock runs the review: only the replay can be cut short here
      if (this.stage === 'replay' && this.plan) {
        this._endFeed();
        this._snapCam = true;
        return true;
      }
      return false;
    }
    if (!this.core?.active) return false;
    return this.core.skip();
  }

  /** main.js: Esc / P / Start while the review runs skips it instead of pausing. */
  handlePauseRequest() {
    if (!this.skippable || this.engine?.paused) return false;
    this.skip();
    return true;
  }

  _readOnlineSkip() {
    const p = this.getInput()?.pending;
    if (!p || this.stage !== 'replay' || !this.plan) return;
    if ((p.shootPressed || p.passPressed) && this.stageT > 0.3) {
      // (online the presses also go to the server, which ignores them while it holds the restart)
      this.skip();
    }
  }

  _onKeyDown(e) {
    if (!this.skippable) return;
    const code = e.code || '';
    const isSkip =
      code === 'Space' || code === 'Enter' || code === 'NumpadEnter' || code === 'Escape' || isKbAction(code, 'shoot') || isKbAction(code, 'pass');
    if (!isSkip || this.engine?.paused) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat || this.stageT < 0.25) return;
    const inp = this.getInput();
    if (inp) inp.lastInputSource = 'keyboard';
    this.skip();
  }

  // -------------------------------------------------------------------------
  // Debug
  // -------------------------------------------------------------------------
  /**
   * A foul in the box (offline, open play), reviewed with `outcome`: a run at goal with a defender on his
   * heels for STAGE s (so the replay has a real build-up), then the trip from behind.
   */
  debugBoxFoul(outcome = 'stands', victimTeam = 'red') {
    const e = this.engine;
    if (!e || !this.core || e.phase !== 'playing' || this._stage) return false;
    const vt = victimTeam === 'blue' ? 'blue' : 'red';
    const ft = vt === 'red' ? 'blue' : 'red';
    const dir = attackDir(vt);
    const free = (p) => !p.isGK && !(e.isControlledId?.(p.id));
    const victim = e.players.find((p) => p.team === vt && free(p)) || e.players.find((p) => p.team === vt && !p.isGK);
    const fouler = e.players.find((p) => p.team === ft && free(p) && !(p.yellowCards > 0)) || e.players.find((p) => p.team === ft && !p.isGK);
    if (!victim || !fouler) return false;
    const gx = dir * PITCH.HALF_LENGTH;
    victim.pos.x = gx - dir * 15.5;
    victim.pos.z = 3.2;
    fouler.pos.x = victim.pos.x - dir * 2.6;
    fouler.pos.z = 4.4;
    for (const p of [victim, fouler]) {
      p.scripted = true;
      p.yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      p.animState = 'run';
    }
    const ball = e.ball;
    ball.ownerId = victim.id;
    ball.passTargetId = null;
    for (const p of e.players) p.hasBall = p.id === victim.id;
    this.core.force(outcome);
    this._stage = { victim, fouler, dir, t: 0, dur: 1.15 };
    return true;
  }

  _stepDebugFoul(dt) {
    const st = this._stage;
    const e = this.engine;
    if (!st || !(dt > 0)) return;
    if (e.phase !== 'playing') {
      st.victim.scripted = false;
      st.fouler.scripted = false;
      this._stage = null;
      return;
    }
    st.t += dt;
    const { victim, fouler, dir } = st;
    const vs = 7.2;
    victim.vel.x = dir * vs;
    victim.vel.z = -0.6;
    victim.pos.x += victim.vel.x * dt;
    victim.pos.z += victim.vel.z * dt;
    victim.speed = vs;
    // the defender closes in from behind
    const gap = lerp(2.6, 0.85, smoothstep(0, st.dur, st.t));
    const tx = victim.pos.x - dir * gap;
    const tz = victim.pos.z + lerp(1.2, 0.35, st.t / st.dur);
    fouler.vel.x = (tx - fouler.pos.x) / dt;
    fouler.vel.z = (tz - fouler.pos.z) / dt;
    fouler.pos.x = tx;
    fouler.pos.z = tz;
    fouler.speed = Math.hypot(fouler.vel.x, fouler.vel.z);
    if (st.t > st.dur - 0.3) {
      fouler.tackleKind = 'slide';
      fouler.tackleTimer = 0.3;
    }
    if (st.t < st.dur) return;
    victim.scripted = false;
    fouler.scripted = false;
    this._stage = null;
    awardFoul(e, fouler, victim, { fromBehind: true, slide: true, speed: 8, lateBy: 0.4, kind: 'behind', human: false });
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------
  /** Abort (rematch, back to the draft, a new kickoff). */
  cancel() {
    this.core?.cancel();
    this._finish(false);
    this.hud.hide();
  }

  resetMatch() {
    this.cancel();
    this.core?.resetMatch();
    this.rec.clear();
    this.foul = null;
    this.prevPhase = null;
  }

  dispose() {
    this.cancel();
    if (this.world?.refereeVisual) this.world.refereeVisual.featured = false;
    window.removeEventListener('keydown', this._onKeyDown, true);
    this.hud.dispose();
    this.monitor?.dispose();
    this.lines?.dispose();
    try {
      if (window.__var?.review === this) delete window.__var;
    } catch {
      // no window
    }
  }
}
