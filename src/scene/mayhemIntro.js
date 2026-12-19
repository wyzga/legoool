// ROZWAŁKA's intro (game/mayhem.js): its own film, nothing like the normal match intro. The players already stand
// at the kickoff inside the glass cage; the match clock waits (main.js: preUpdate returns 0) while:
//
//   dark    wide over the cage: the floodlight masts go out pair by pair (a contactor's clunk each), then three
//           seconds of dark on the roof, only the stands' lamps, the LED boards and the phones (world.setBlackout);
//           a flicker, and all of them back at once
//   roof    night, rain: on the roof of the stand opposite the cameras SMOCZYCA rears up and roars at the sky
//   flight  she springs off, goes round high over the pitch against the floodlights, dives and slams down on the
//           far touchline at the halfway line (turf thrown up, the stadium shakes, the crowd roars)
//   faces   close-ups of every man on the pitch, cut on a film-trailer hit each, red and blue in turn, forwards
//           first, keepers last: narrowed eyes, a deep frown, a sneer or the teeth bared (klocuchFigure.js
//           'menace' / 'growl'), the shirt number and the name sliding in
//   fire    low in front of her: a breath in, then a column of fire into the night sky and her second roar;
//           ROZWAŁKA slams onto the screen, BEZ ZASAD · BEZ SĘDZIEGO under it
//   out     she takes off over the stand behind her, the crane rises over the cage; a dip to black and the
//           normal kickoff
//
// Skippable at any time (Space / Enter / Esc, a tap, the pad's A / Start, the button). The dragon is the one of
// the LEGENDA and SMOCZYCA (scene/legendDragon.js, with its roar): if the model is not in after a short wait the
// film goes straight to the faces. Owns only its DOM layer; the dragon is hidden again at the end.
import * as THREE from 'three';
import '../ui/mayhemIntro.css';
import { PITCH } from '../game/constants.js';
import { DRAGON_PATH } from './introShots.js';
import { legendDragonFor, playRoar } from './legendDragon.js';
import { listGamepads } from '../game/virtualPads.js';
import { getShirtNumber, getSurname } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';

const HW = PITCH.HALF_WIDTH;
const SCALE = 0.62; // the intro's dragon x this on the pitch (≈10.5 long)
const WAIT_SEC = 2.5; // the model may still be loading: this long at most, then the film without her
const FADE_IN = 0.7;
const FACE_SEC = 0.58;
const TL = Object.freeze({
  // GASNĄ ŚWIATŁA, before all of it (its own clock: 0 = the film's start, the rest counts from its end)
  DARK: 4.7, // the lights are back on here: the rest of the film starts
  DARK_CUT: 2.2, // the wide shot of the stadium ends, the dark roof starts
  BANKS_AT: 0.7, // the first pair of floodlight masts goes out...
  BANK_GAP: 0.24, // ...then the next pair along, and the next (all off by ~1.7: 3 s of dark)
  FLICKER: 0.3, // before they come back: one flicker
  ROAR: 0.35,
  LEAP: 2.4,
  SKY_END: 4.1, // the low shot under her ends, the wide one of the dive and the slam starts
  LAND: 5.3,
  FACES: 6.0, // + FACE_SEC a player
  FIRE_IN: 0.55, // (from the end of the faces) the breath in...
  FIRE_SEC: 2.0, // ...the fire
  TITLE: 0.2, // (from the end of the fire: on the cut to the crane)
  SUB: 0.6,
  OUT_SEC: 2.6, // she takes off, the crane rises
  END_FADE: 0.35,
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const angLerp = (a, b, k) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};
/** Uniform Catmull-Rom through p0..p3 at u (0..1 between p1 and p2), one axis. */
const cr = (a, b, c, d, u) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _h = new THREE.Vector3();
const _box = new THREE.Box3();

export class MayhemIntro {
  /**
   * @param {object} o
   * @param {object} o.engine MatchEngine
   * @param {import('./world.js').LegoNightWorld} o.world
   * @param {object} [o.audio] GameAudio
   * @param {() => object} [o.getSfx] SuperShotAudio (the roar's bus)
   * @param {HTMLElement} [o.container]
   */
  constructor({ engine, world, audio = null, getSfx = null, container = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.getSfx = getSfx || (() => null);
    this.phase = 'idle'; // 'idle' | 'wait' | 'film'
    this.t = 0;
    this.cam = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0 };
    this._look = new THREE.Vector3();
    this._st = {
      visible: false,
      mode: 'perch',
      pos: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      bank: 0,
      scale: SCALE,
      flapRate: 1.1,
      flapAmp: 0.4,
      phase: null,
      glide: 0,
      roar: 0,
      fire: 0,
      sweep: 0,
      pose: null,
      poseRate: 4.5,
      lift: 1.3,
    };
    this._buildHud(container);
    this._onKey = (e) => {
      if (this.phase === 'idle') return;
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space' || e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation(); // (not the pause menu, not a pass at the kickoff)
        this.skip();
      }
    };
    window.addEventListener('keydown', this._onKey, true);
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__mayhemIntro = { self: this, status: () => ({ phase: this.phase, t: +this.t.toFixed(2), shot: this._shot || null }) };
    }
  }

  get active() {
    return this.phase !== 'idle';
  }

  // ---------------------------------------------------------------------------------------------
  // The DOM: letterbox, the black, the name captions, the title, the skip button
  // ---------------------------------------------------------------------------------------------
  _buildHud(container) {
    const root = document.createElement('div');
    root.className = 'mi-root';
    root.innerHTML = `
      <div class="mi-bar mi-bar-top"></div><div class="mi-bar mi-bar-bottom"></div>
      <div class="mi-cap" aria-hidden="true"><b class="mi-num"></b><span class="mi-name"></span></div>
      <div class="mi-title" aria-hidden="true"><span>${t('Rozwałka')}</span></div>
      <div class="mi-sub" aria-hidden="true">${t('Bez zasad')} <i></i> ${t('Bez sędziego')}</div>
      <button type="button" class="mi-skip">${t('Pomiń')}</button>
      <div class="mi-fade"></div>`;
    (container || document.body).appendChild(root);
    this.root = root;
    this.el = {
      cap: root.querySelector('.mi-cap'),
      num: root.querySelector('.mi-num'),
      name: root.querySelector('.mi-name'),
      title: root.querySelector('.mi-title'),
      sub: root.querySelector('.mi-sub'),
      fade: root.querySelector('.mi-fade'),
    };
    root.querySelector('.mi-skip').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.skip();
    });
    // a tap anywhere on the film skips it too
    root.addEventListener('pointerdown', (e) => {
      if (this.phase === 'idle' || e.target?.closest?.('.mi-skip')) return;
      e.preventDefault();
      this.skip();
    });
  }

  _toggle(el, cls, on) {
    el?.classList.toggle(cls, Boolean(on));
  }

  _pop(el, on) {
    if (!el) return;
    el.classList.remove('is-on');
    if (on) {
      void el.offsetWidth; // restart the animation
      el.classList.add('is-on');
    }
  }

  // ---------------------------------------------------------------------------------------------
  // The dragon
  // ---------------------------------------------------------------------------------------------
  preload() {
    this.legend ||= legendDragonFor(this.world);
    this.legend?.preload(this.getSfx());
  }

  get dragon() {
    return this.legend?.dragon || null;
  }

  _roar(sec, vol = 1) {
    playRoar(this.getSfx(), this.legend?.roar, { sec, fade: Math.min(1.2, sec * 0.35), vol });
  }

  _hideDragon() {
    const d = this.dragon;
    if (!d || !this._st.visible) return;
    this._st.visible = false;
    d.update(0, { visible: false }, null);
    d.fire.age.fill(1); // (no old flames hanging in the air next time)
    d.fire.points.visible = false;
    d.glow.visible = false;
  }

  // ---------------------------------------------------------------------------------------------
  // Start / skip / end
  // ---------------------------------------------------------------------------------------------
  /** Right after the match is set up (main.js startMayhem): the film, then onEnd(). */
  play({ onEnd = null } = {}) {
    if (!this.engine || !this.world) return false;
    this.preload();
    this.onEnd = onEnd;
    this.phase = 'wait';
    this.t = 0;
    this._wait = 0;
    this._beats = new Set();
    this._shot = null;
    this._shake = 0;
    this._cast = this._castList();
    this.engine.userControlLock = true;
    this.world.hideDecor = true; // a clean picture: no rings, no name tags
    document.body.classList.add('smok-cine', 'mi-cine'); // (the match HUD goes: superShot.css / mayhemIntro.css)
    this.root.classList.add('is-on');
    this.el.fade.style.opacity = '1';
    this._pop(this.el.title, false);
    this._pop(this.el.sub, false);
    this._pop(this.el.cap, false);
    return true;
  }

  /** The men on the pitch, as the faces go: red and blue in turn, the forwards first, the keepers last. */
  _castList() {
    const e = this.engine;
    const order = (p) => (p.isGK ? 99 : -(p.slotIndex ?? 0));
    const side = (team) => e.players.filter((p) => p.team === team && !p.sentOff && !p.offPitch).sort((a, b) => order(a) - order(b));
    const red = side('red');
    const blue = side('blue');
    const out = [];
    for (let i = 0; i < Math.max(red.length, blue.length); i++) {
      if (red[i]) out.push(red[i]);
      if (blue[i]) out.push(blue[i]);
    }
    return out.slice(0, 8);
  }

  skip() {
    if (this.phase === 'idle' || this._skipping) return;
    this._skipping = true;
    this.el.fade.style.transition = `opacity ${TL.END_FADE}s linear`;
    this.el.fade.style.opacity = '1';
    setTimeout(() => this._end(), TL.END_FADE * 1000);
  }

  _end() {
    if (this.phase === 'idle') return;
    this.phase = 'idle';
    this._skipping = false;
    const w = this.world;
    for (const p of this._cast || []) {
      const v = w.playerById?.get(p.id);
      if (v) v.faceExprOverride = null;
    }
    this._hideDragon();
    if (w.cameraController?.cinematic === this.cam) w.cameraController.setCinematic(null);
    w.postfx?.setFocus?.(null);
    w.hideDecor = false;
    w.setBlackout?.(0);
    this._darkOn = false;
    this.engine.userControlLock = false;
    this.engine.input?.consumeActions?.();
    if (this.engine.localVersus) this.engine.inputs?.blue?.consumeActions?.(); // (ROZWAŁKA WE DWÓCH: blue's skip too)
    document.body.classList.remove('smok-cine', 'mi-cine');
    this._pop(this.el.title, false);
    this._pop(this.el.sub, false);
    this._pop(this.el.cap, false);
    // the match fades in from the black
    this.el.fade.style.transition = 'opacity 0.45s linear';
    this.el.fade.style.opacity = '0';
    setTimeout(() => {
      if (this.phase === 'idle') this.root.classList.remove('is-on');
    }, 480);
    const cb = this.onEnd;
    this.onEnd = null;
    cb?.();
  }

  /** The match was left (main.js leaveMatch) while the film ran: just stop. */
  cancel() {
    if (this.phase === 'idle') return;
    this.onEnd = null;
    this._end();
    this.root.classList.remove('is-on');
  }

  // ---------------------------------------------------------------------------------------------
  // The frame (main.js, before engine.update): the engine stands still while it runs
  // ---------------------------------------------------------------------------------------------
  preUpdate(dt) {
    if (this.phase === 'idle') return 1;
    const d = clamp(dt || 0, 0, 0.05);
    if (this.engine.paused) return 0;
    this._pollPad();
    if (this.phase === 'wait') {
      this._wait += d;
      if (!this.dragon && this._wait < WAIT_SEC) return 0;
      this.phase = 'film';
      this.noDragon = !this.dragon;
      this.t = this.noDragon ? TL.FACES - 0.4 : 0; // (no dragon: no dark either, straight to the faces)
      this.world.cameraController?.setCinematic?.(this.cam);
      this.el.fade.style.transition = `opacity ${FADE_IN}s linear`;
      this.el.fade.style.opacity = '0';
    }
    if (this._skipping) return 0;
    this.t += d;
    this._step(this.t, d);
    return 0;
  }

  _pollPad() {
    let down = false;
    for (const p of listGamepads()) {
      if (p?.buttons?.[0]?.pressed || p?.buttons?.[9]?.pressed) down = true;
    }
    // (a press held from the menu does not count: only a new one)
    if (down && this._padUp && this.phase === 'film') this.skip();
    this._padUp = !down;
  }

  _once(key, at, fn) {
    if ((this._T ?? this.t) < at || this._beats.has(key)) return;
    this._beats.add(key);
    fn();
  }

  get _facesEnd() {
    return TL.FACES + this._cast.length * FACE_SEC;
  }

  _step(T0, d) {
    // (the dark comes first: T counts from the moment the lights are back)
    const T = T0 - (this.noDragon ? 0 : TL.DARK);
    this._T = T;
    if (!this.noDragon) this._darkness(T);
    const fe = this._facesEnd;
    const fire0 = fe + TL.FIRE_IN;
    const out0 = fire0 + TL.FIRE_SEC;
    const end = out0 + TL.OUT_SEC;
    const w = this.world;
    const a = this.audio;

    // the beats
    if (!this.noDragon) {
      this._once('roar1', TL.ROAR, () => {
        this._roar(2.8);
        w.triggerCrowdExcitement?.(0.6);
      });
      this._once('leap', TL.LEAP, () => a?.playDiveWhoosh?.());
      this._once('land', TL.LAND, () => this._land());
    }
    this._once('faces', TL.FACES, () => {
      // from here on every one of them glares
      for (const p of this._cast) {
        const v = w.playerById?.get(p.id);
        if (v) v.faceExprOverride = 'menace';
      }
    });
    this._cast.forEach((p, i) => {
      const at = TL.FACES + i * FACE_SEC;
      this._once(`face${i}`, at, () => this._faceCut(p, i));
      if (i % 2 === 0) this._once(`growl${i}`, at + FACE_SEC * 0.4, () => this._face(p, 'growl'));
    });
    this._once('facesOut', fe, () => this._pop(this.el.cap, false));
    if (!this.noDragon) this._once('roar2', fire0 - 0.1, () => this._roar(3, 1));
    if (!this.noDragon) this._once('fireSound', fire0, () => a?.playScorch?.(0.9)); // (scorch.mp3: the flames' roar)
    this._once('title', out0 + TL.TITLE, () => {
      this._pop(this.el.title, true);
      a?.playTrailerHit?.(1);
      a?.playCheer?.();
      w.triggerCrowdExcitement?.(1);
      w.postfx?.pulse?.('hit', 0.6);
      this._shake = Math.max(this._shake, 0.5);
    });
    this._once('sub', out0 + TL.SUB, () => this._pop(this.el.sub, true));
    if (T >= end) {
      this.skip(); // (the same dip to black)
      return;
    }

    if (!this.noDragon) this._dragon(T, d, fire0, out0);
    this._camera(T, d, fe, fire0, out0);
  }

  /**
   * GASNĄ ŚWIATŁA: the floodlight masts go out pair by pair along the stadium (a contactor's clunk each), three
   * seconds of dark (only the stands' lamps, the LED boards and the phones), a flicker, then all of them at once.
   */
  _darkness(T) {
    const w = this.world;
    if (T > 0.15) {
      if (this._darkOn) {
        this._darkOn = false;
        w.setBlackout?.(0);
      }
      return;
    }
    const t = T + TL.DARK;
    const sprites = w.stadium?.floodlightSprites || [];
    if (!this._banks || this._banks.length !== sprites.length) {
      // a bank = the masts at one x (one on each side), in order along the pitch
      const xs = [...new Set(sprites.map((fs) => Math.round(fs.sprite.position.x)))].sort((a, b) => a - b);
      this._banks = sprites.map((fs) => xs.indexOf(Math.round(fs.sprite.position.x)));
      this._nBanks = xs.length;
    }
    const lamps = (this._lamps ||= []);
    lamps.length = sprites.length;
    const flick = T >= -TL.FLICKER && T < -TL.FLICKER + 0.07 ? 0.6 : 0;
    let sum = 0;
    for (let i = 0; i < sprites.length; i++) {
      const at = TL.BANKS_AT + this._banks[i] * TL.BANK_GAP;
      let off = smooth(at, at + 0.07, t);
      off = T >= 0 ? 1 - smooth(0, 0.06, T) : off - flick;
      lamps[i] = clamp(off, 0, 1);
      sum += lamps[i];
    }
    const k = sprites.length ? sum / sprites.length : smooth(TL.BANKS_AT, TL.BANKS_AT + 1, t) * (T < 0 ? 1 : 0);
    w.setBlackout?.(k, lamps);
    this._darkOn = true;
    // the sounds: a clunk a bank, the crowd, the flicker, and all of them back with a bang
    const a = this.audio;
    for (let j = 0; j < (this._nBanks || 0); j++) this._once(`bank${j}`, TL.BANKS_AT + j * TL.BANK_GAP - TL.DARK, () => a?.playFloodlightClunk?.(false, 0.75));
    this._once('darkCrowd', TL.BANKS_AT + 0.5 - TL.DARK, () => w.triggerCrowdExcitement?.(0.5));
    this._once('flicker', -TL.FLICKER, () => a?.playFloodlightClunk?.(true, 0.45));
    this._once('lightsOn', 0, () => {
      a?.playFloodlightClunk?.(true, 1.4);
      a?.playTrailerHit?.(1);
      w.postfx?.pulse?.('flash', 0.35);
    });
  }

  _land() {
    const w = this.world;
    const L = this._landAt();
    const fx = w.brickFx;
    fx?.slam?.(L.x, L.z, 1);
    fx?._ring?.(L.x, L.z, 9, 0xf4f5f7, 0.7);
    fx?._burst?.({ x: L.x, z: L.z, y: 0.3, count: 34, fwd: 0, speed: [5, 14], up: [5, 13], palette: [[0x2a8a3a, 0x1f6b2c, 0x3aa34b, 0xf4f5f7]], scale: [0.8, 1.5], life: [1, 1.9] });
    w.triggerCrowdExcitement?.(1);
    w.postfx?.pulse?.('hit', 0.7);
    this.audio?.playShotImpact?.(1);
    this.audio?.playTrailerHit?.(0.9);
    this._shake = 1.4;
    // they all flinch at it
    for (const p of this._cast) w.triggerPlayerExpression?.(p.id, 'shock', 0.6);
  }

  _face(p, expr) {
    const v = this.world.playerById?.get(p.id);
    if (v) v.faceExprOverride = expr;
  }

  _faceCut(p, i) {
    this._face(p, 'menace');
    this.audio?.playTrailerHit?.(i === this._cast.length - 1 ? 0.85 : 0.55);
    const blue = p.team === 'blue';
    this.el.cap.classList.toggle('is-blue', blue);
    this.el.cap.classList.toggle('is-right', i % 2 === 1);
    this.el.num.textContent = String(getShirtNumber(p.data) ?? '');
    this.el.name.textContent = getSurname(p.data) || t('Zawodnik');
    this._pop(this.el.cap, true);
  }

  /** Where she comes down: the far touchline (her roof's side) at the halfway line. */
  _landAt() {
    const s = Math.sign(DRAGON_PATH.perch.z) || 1;
    return { x: 0, z: s * (HW - 6), s }; // (her tail stays inside the glass)
  }

  _flight(T, out) {
    const P = DRAGON_PATH.perch;
    const L = this._landAt();
    const s = L.s;
    const t0 = TL.LEAP;
    const K = (this._fk ||= [
      [t0, P.x, P.y, P.z],
      [t0 + 0.5, P.x + 2, P.y + 7, P.z - s * 7],
      [t0 + 1.1, 13, 34, s * 4],
      [t0 + 1.7, 5, 41, -s * 9],
      [TL.LAND - 0.8, -10, 26, -s * 3],
      [TL.LAND - 0.4, L.x - 4, 8, L.z - s * 3],
      [TL.LAND - 0.13, L.x - 0.8, 1.8, L.z - s * 0.6],
      [TL.LAND, L.x, 0, L.z],
    ]);
    const n = K.length;
    if (T <= K[0][0]) return out.set(K[0][1], K[0][2], K[0][3]);
    if (T >= K[n - 1][0]) return out.set(K[n - 1][1], K[n - 1][2], K[n - 1][3]);
    let i = 0;
    while (i < n - 2 && T > K[i + 1][0]) i++;
    const u = (T - K[i][0]) / (K[i + 1][0] - K[i][0]);
    const p0 = K[Math.max(0, i - 1)];
    const p1 = K[i];
    const p2 = K[i + 1];
    const p3 = K[Math.min(n - 1, i + 2)];
    return out.set(cr(p0[1], p1[1], p2[1], p3[1], u), Math.max(0, cr(p0[2], p1[2], p2[2], p3[2], u)), cr(p0[3], p1[3], p2[3], p3[3], u));
  }

  _dragon(T, d, fire0, out0) {
    const dr = this.dragon;
    if (!dr) return;
    const st = this._st;
    const P = DRAGON_PATH.perch;
    const L = this._landAt();
    const face = L.s > 0 ? Math.PI : 0; // she faces the pitch (and the cameras' stand)
    st.visible = true;
    st.mode = 'perch';
    st.glide = 0;
    st.phase = null;
    st.bank = 0;
    st.roar = 0;
    st.fire = 0;
    st.sweep = 0;
    st.poseRate = 4.5;
    st.lift = 1.3;
    st.flapAmp = 0.4;
    if (T < TL.LEAP) {
      // on the roof: rears up, the wings wide, roars at the sky, crouches for the spring
      st.pos.set(P.x, P.y, P.z);
      st.yaw = P.yaw;
      st.scale = SCALE * 1.2;
      st.lift = 2;
      st.flapRate = 0.9;
      const k = smooth(0.05, TL.ROAR + 0.25, T);
      const crouch = smooth(TL.LEAP - 0.3, TL.LEAP, T);
      st.pitch = -0.28 * k * (1 - crouch) + 0.15 * crouch;
      st.pose = { spread: lerp(0.1, 1, k), flapAmp: 0.2, neck: lerp(0.8, -0.2, k) + 0.5 * crouch, head: lerp(0.1, -0.85, k) + 0.7 * crouch, legs: 0.25 * k, arms: 0, tail: 0.1 };
      st.roar = T > TL.ROAR ? 0.95 * (1 - crouch) : 0;
      st.poseRate = 6;
    } else if (T < TL.LAND) {
      // the flight: a banked loop high over the pitch, the dive, the flare
      const fp = this._flight(T, st.pos);
      const prev = this._flight(T - 0.06, _a);
      const prev2 = this._flight(T - 0.12, _b);
      const vx = fp.x - prev.x;
      const vy = fp.y - prev.y;
      const vz = fp.z - prev.z;
      const yaw = Math.atan2(vx, vz);
      let turn = yaw - Math.atan2(prev.x - prev2.x, prev.z - prev2.z);
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      const flare = smooth(TL.LAND - 0.42, TL.LAND - 0.1, T);
      const dive = smooth(TL.LAND - 1.2, TL.LAND - 0.8, T) * (1 - flare);
      st.yaw = angLerp(yaw, face, flare);
      st.pitch = clamp(-Math.atan2(vy, Math.hypot(vx, vz)) * 0.8, -0.9, 1.0) * (1 - flare) - 0.75 * flare;
      st.bank = clamp(-(turn / 0.06) * 0.7, -0.9, 0.9) * (1 - flare);
      const u = (T - TL.LEAP) / (TL.LAND - TL.LEAP);
      st.scale = lerp(SCALE * 1.2, SCALE, smooth(0, 0.4, u));
      st.lift = lerp(2, 1.3, smooth(0, 0.6, u));
      const launch = 1 - smooth(TL.LEAP + 0.7, TL.LEAP + 1.3, T);
      st.flapRate = lerp(1.3, 2.1, launch) * (1 - flare) + 2.6 * flare;
      st.pose = {
        spread: lerp(1, 0.3, dive),
        flapAmp: lerp(0.25, 0.75, Math.max(launch, flare)) * (1 - dive),
        neck: lerp(0.15, -0.1, dive) - 0.25 * flare,
        head: lerp(-0.1, 0.25, dive) - 0.3 * flare,
        legs: lerp(0.9, 0.2, flare),
        arms: lerp(0.7, 0.2, flare),
        tail: -0.25 + 0.2 * dive,
      };
      st.roar = flare * 0.6;
      st.poseRate = 7;
    } else if (T < out0) {
      st.pos.set(L.x, 0, L.z);
      st.yaw = face;
      st.scale = SCALE;
      st.flapRate = 1.1;
      const land = smooth(TL.LAND, TL.LAND + 0.12, T) * (1 - smooth(TL.LAND + 0.2, TL.LAND + 0.8, T));
      st.pitch = 0.22 * land;
      st.pos.y = -0.9 * land;
      if (T < fire0 - TL.FIRE_IN) {
        // down: she watches them, the head swaying, the wings half folded
        const k = smooth(TL.LAND, TL.LAND + 0.9, T);
        st.pose = { spread: lerp(1, 0.45, k), flapAmp: 0.1, neck: 0.1, head: 0.1 + 0.25 * Math.sin(T * 1.3), legs: 0, arms: 0, tail: 0.1 };
        st.yaw = face + 0.25 * Math.sin(T * 0.9) * k;
        st.roar = 0.15 + 0.15 * Math.sin(T * 2.1);
        st.poseRate = 3;
      } else if (T < fire0) {
        // the breath in: head up and back, the wings opening
        const k = smooth(fire0 - TL.FIRE_IN, fire0, T);
        st.pose = { spread: lerp(0.45, 0.9, k), flapAmp: 0.1, neck: lerp(0.1, -0.2, k), head: lerp(0.1, -0.9, k), legs: 0, arms: 0, tail: lerp(0.1, -0.2, k) };
        st.roar = 0.35 * k;
        st.poseRate = 4;
      } else {
        // a column of fire up into the night
        st.pose = { spread: 1, flapAmp: 0.4, neck: -0.25, head: -0.75, legs: 0, arms: 0, tail: -0.2 };
        st.pitch = -0.22;
        st.poseRate = 8;
        st.roar = 1;
        st.fire = smooth(fire0, fire0 + 0.15, T) * (1 - smooth(out0 - 0.3, out0, T));
        st.sweep = Math.sin((T - fire0) * 2.1) * 0.35;
      }
    } else {
      // off and away over the stand behind her
      const u = clamp((T - out0) / TL.OUT_SEC, 0, 1);
      const k = u * u;
      st.mode = 'fly';
      st.pos.set(L.x + 4 * k, 2 + 34 * k, L.z + L.s * 30 * k);
      st.yaw = face + Math.PI * smooth(0, 0.35, u);
      st.pitch = -0.55 * smooth(0, 0.3, u);
      st.flapRate = 2.6;
      st.flapAmp = 0.7;
      st.scale = SCALE;
      st.pose = { spread: 1, flapAmp: 0.75, neck: 0, head: -0.1, legs: 0.6, arms: 0.4, tail: -0.2 };
      st.poseRate = 6;
    }
    dr.update(d, st, this.world.cameraController?.camera || null);
  }

  // ---------------------------------------------------------------------------------------------
  // The camera
  // ---------------------------------------------------------------------------------------------
  _camera(T, d, fe, fire0, out0) {
    const c = this.cam;
    const P = DRAGON_PATH.perch;
    const L = this._landAt();
    const s = L.s;
    const st = this._st;
    let shot;
    if (this.noDragon) shot = T < TL.FACES ? 'wide' : T < fe ? 'face' : T < out0 ? 'wide' : 'crane';
    else shot = T < TL.DARK_CUT - TL.DARK ? 'est' : T < TL.LEAP ? 'roof' : T < TL.SKY_END ? 'sky' : T < TL.FACES ? 'land' : T < fe ? 'face' : T < out0 ? 'fire' : 'crane';
    const faceI = shot === 'face' ? Math.min(this._cast.length - 1, Math.floor((T - TL.FACES) / FACE_SEC)) : -1;
    const key = shot === 'face' ? `face${faceI}` : shot;
    const snap = key !== this._shot;
    if (snap) {
      if (this._shot && shot !== 'face') this.world.postfx?.pulse?.('cut', 0.45);
      this._shot = key;
    }
    const pos = c.position;
    const look = this._look;
    let fov = 45;
    let roll = 0;
    let focus = null;
    let focusK = 0.75;
    if (shot === 'est') {
      // the dark: wide from high on the cameras' side over the cage to the far stand, its masts going out
      const k = (T + TL.DARK) / TL.DARK_CUT;
      pos.set(lerp(-17, -14, k), lerp(9.5, 8.5, k), -s * (HW - 2));
      look.set(lerp(-3, 0, k), 12, s * 24);
      fov = 60;
    } else if (shot === 'roof') {
      // from the pitch below the stand, looking up at her on the roof; a slow push-in (in the dark first,
      // T < 0: the same push, so the lights come back on without a cut)
      const k = T / TL.LEAP;
      pos.set(P.x + 5, 4.5, P.z - s * (26 - 3 * k));
      look.set(P.x, P.y + 4, P.z);
      fov = lerp(26, 20, k);
      focus = st.pos;
    } else if (shot === 'sky') {
      // low from the centre circle: she goes over against the floodlights
      const dp = st.pos;
      pos.set(-3, 1.6, -s * 6);
      const a = snap ? 1 : 1 - Math.exp(-d * 6);
      look.x += (dp.x - look.x) * a;
      look.y += (dp.y + 2 - look.y) * a;
      look.z += (dp.z - look.z) * a;
      const dist = Math.hypot(dp.x - pos.x, dp.y - pos.y, dp.z - pos.z);
      fov = clamp((2 * Math.atan2(13, dist) * 180) / Math.PI, 26, 62);
      focus = st.pos;
    } else if (shot === 'land') {
      // wide from the cameras' side, over the players at the kickoff: the dive, the flare, the slam
      const dp = st.pos;
      const k = smooth(TL.SKY_END, TL.FACES, T);
      pos.set(lerp(-8, -5, k), lerp(5.5, 3.2, k), -s * lerp(HW - 1.2, HW - 3, k));
      look.set(lerp(dp.x, L.x, 0.4), Math.max(2.5, dp.y * 0.8 + 1.5), lerp(dp.z, L.z, 0.5));
      fov = 44;
      focus = st.pos;
    } else if (shot === 'face') {
      // a close-up: straight at his face, a slow push-in, the frame tipped a little one way or the other
      const p = this._cast[faceI];
      const u = (T - TL.FACES - faceI * FACE_SEC) / FACE_SEC;
      const v = this.world.playerById?.get(p.id);
      const head = v?.nodes?.head;
      if (head) {
        head.getWorldPosition(_h);
        if (snap || !this._headH) {
          // (the head's node sits at its base: frame its middle)
          _box.setFromObject(head);
          this._headH = Math.max(0.3, _box.max.y - _box.min.y);
          this._headMid = (_box.max.y + _box.min.y) / 2 - _h.y;
        }
        _h.y += this._headMid;
      } else _h.set(p.pos.x, 1.9, p.pos.z);
      const yaw = p.yaw || 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const side = faceI % 2 ? -1 : 1;
      // (the head about 60% of the frame's height, between the bars)
      const hh = this._headH || 0.9;
      const dist = hh * lerp(3.3, 2.6, smooth(0, 1, u));
      pos.set(_h.x + fx * dist - fz * 0.12 * dist * side, _h.y - 0.05 * hh, _h.z + fz * dist + fx * 0.12 * dist * side);
      look.set(_h.x, _h.y - 0.04 * hh, _h.z);
      fov = 32;
      roll = 0.05 * side;
      focus = _h;
      focusK = 0.45;
    } else if (shot === 'fire') {
      // low in front of her, a little to the side: her whole height, the fire going up into the night
      const k = smooth(fe, out0, T);
      pos.set(L.x + lerp(9, 8, k), 0.9, L.z - s * lerp(7.5, 6.5, k));
      look.set(L.x + 0.5, lerp(3.4, 5, smooth(fire0 - 0.2, fire0 + 0.8, T)), L.z);
      fov = 60;
      focus = this.noDragon ? null : st.pos;
    } else if (shot === 'wide') {
      // (no dragon) over the cage from the cameras' side
      const k = smooth(0, 3, T - (T < TL.FACES ? TL.FACES - 0.4 : fe));
      pos.set(lerp(-12, -8, k), 9, -s * (HW + 9));
      look.set(0, 1, 0);
      fov = 52;
    } else {
      // the crane: up from behind the players over the whole cage, her going away over the stand
      const k = smooth(out0, out0 + TL.OUT_SEC, T);
      // (over the pitch, not behind the glass: no rail across the lens)
      pos.set(lerp(-4, -2, k), lerp(3.5, 17, k), -s * lerp(HW - 3, HW - 5, k));
      look.set(0, lerp(3.5, 0.5, k), s * lerp(8, 2, k));
      fov = lerp(50, 58, k);
    }
    // the landing / the title: a hard shake that dies away
    const sh = this._shake || 0;
    c.lookAt.copy(look);
    if (sh > 0.001 && shot !== 'face') {
      // (smooth, not a new random each frame: the motion blur would smear the whole picture)
      const j = (a, b) => Math.sin(T * a + b) * 0.6 + Math.sin(T * a * 1.7 + b * 2.3) * 0.4;
      c.lookAt.x += j(19, 0.3) * sh * 0.6;
      c.lookAt.y += j(23, 1.7) * sh * 0.6;
      c.lookAt.z += j(17, 2.9) * sh * 0.3;
      c.position.y += j(21, 4.1) * sh * 0.1;
    }
    this._shake = Math.max(0, sh - d * (sh > 1 ? 2.2 : 1.4));
    c.fov = fov;
    c.roll = roll;
    if (focus) this.world.postfx?.setFocus?.(focus, focusK);
    else this.world.postfx?.setFocus?.(null);
  }

  dispose() {
    window.removeEventListener('keydown', this._onKey, true);
    this.cancel();
    this.root?.remove();
  }
}
