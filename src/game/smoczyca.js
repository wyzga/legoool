// SMOCZYCA — offline only: we have scored the 6:0 (SMOK.GOALS, the rival none), the rival kicks off and we win
// the ball back.
// The match stops and a prompt in the Cieszynka style offers AKTYWUJ SMOCZYCĘ (click / tap, Enter / Space,
// pass or shoot on the pad). Pressed: a film of about fifteen seconds with the match clock stopped (engine frozen: every
// player and the ball are placed here frame by frame):
//
//   roof    the brick dragon (scene/dragon.js) up on the roof of the stand opposite the cameras rears up and roars
//   leap    she springs off the roof and flies a banking loop high over the pitch (a spline, SMOCZYCA! title),
//           dives, flares with her legs down and slams onto our half facing the rival goal: a crater of turf
//           bricks (brickBurst.slam), a hard camera shake, every player hops off the ground, the crowd roars
//   inhale  the head goes up, a long breath in
//   fire    she breathes fire down the pitch at the rival goal (the intro's roar); the rivals, the keeper too,
//           run off the pitch to both touchlines in a panic, arms in the air, and so does the referee (a
//           'panic' plan: game/referee.js -> refereeVisual.js); where the stream meets the turf
//           it leaves lightly charred brick plates (scene/dragonScorch.js), sunk back into the pitch after the goal
//   attack  the road is clear: three passes up the pitch while our keeper sprints the whole length of it; he
//           takes the last pass, flicks the ball up and heads it into the empty net from two metres (slow motion)
//   goal    the engine's own goal (scorer: the keeper, a header): our players run to him and jump about while
//           she takes off behind them (a turf burst) and climbs away in a widening spiral, blowing a column of
//           fire into the sky (a cut to a crane that rises with her); then the normal celebration and kickoff
//
// Once a match. No replay of this goal (main.js: replay isBusy). The dragon model is shared with the intro and
// the LEGENDA (scene/legendDragon.js: the same instance, and its roar). Without the model nothing is offered.
// Debug (?debug=1): window.__smoczyca — offer() opens the window now, status().
import * as THREE from 'three';
import { PITCH, BALL_RADIUS } from './constants.js';
import { attackDir } from './sides.js';
import { yawFromDir } from './ai.js';
import { DRAGON_PATH } from '../scene/introShots.js';
import { legendDragonFor, playRoar } from '../scene/legendDragon.js';
import { DragonScorch } from '../scene/dragonScorch.js';
import '../ui/smoczyca.css';
import { t } from '../i18n.js';
import { keyCap, padGlyph } from '../ui/playerHelpers.js';

export const SMOK = Object.freeze({
  GOALS: 6, // our goals, with none against: she comes only after the 6:0
  SCALE: 0.7, // the intro's dragon x this (≈12 long on a 60 long pitch)
  LIFT: 1.25, // her bricks' own glow on the pitch (the perch on the roof uses more)
  GRACE: 0.45, // s before a pad / key press in the window counts (the press that won the ball)
  FLEE_Z: 20.7, // where the rivals stop: past the touchline (19), short of the boards (21.7)
  SLOW: 0.38, // the header's slow motion
  HOLD: 5.2, // s after the goal: the celebration and her take-off, then the normal goal flow
});

// the film's beats (scene seconds)
const TL = Object.freeze({
  ROAR0: 0.25, // on the roof: rears up and roars
  LEAP0: 1.0, // take-off: up over the stand, a banked loop high over the pitch
  DIVE0: 3.25, // wings folded: the dive
  LAND: 4.15, // the slam
  INHALE0: 4.85,
  FIRE0: 6.1,
  FIRE1: 9.7,
  FLEE0: 6.25,
  KEEPER0: 8.9, // our keeper sets off from his goal
  RUN0: 9.4, // the others start their runs
  DRIB_A: 9.7,
  PASS1: 10.9,
  RECV1: 11.6,
  PASS2: 12.5,
  RECV2: 13.2,
  PASS3: 13.9,
  RECV3: 14.5, // the keeper takes it
  FLICK: 14.65,
  HEAD: 15.55, // the header
  IN: 15.82, // over the line
  SLOW0: 15.2,
  SLOW1: 15.95,
});
const SH = TL.LAND - 2.45; // (the attack's own keys below were laid out for a landing at 2.45)

// her departure after the goal (hold seconds): the crouch, the spiral climb, the fire into the sky
const DEP = Object.freeze({ T0: 0.75, A0: Math.PI / 2, W: 1.15, R: 7, FIRE0: 2.2, FIRE1: 3.3, CUT: 2.0 });

const HL = PITCH.HALF_LENGTH;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const easeInOut = (x) => {
  const k = clamp(x, 0, 1);
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
};
const angLerp = (a, b, k) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};
const _fv = new THREE.Vector3();
const _fv2 = new THREE.Vector3();
/** Uniform Catmull-Rom through p0..p3 at u (0..1 between p1 and p2), one axis. */
const cr = (a, b, c, d, u) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);

/** A path of { t, x, z } keys: the position at time t (eased between keys, held before / after). */
function pathAt(keys, time, out) {
  if (time <= keys[0].t) {
    out.x = keys[0].x;
    out.z = keys[0].z;
    return out;
  }
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (time <= b.t) {
      const a = keys[i - 1];
      const k = (time - a.t) / Math.max(1e-6, b.t - a.t);
      const e = b.ease === 'lin' ? k : b.ease === 'out' ? 1 - (1 - k) * (1 - k) : b.ease === 'in' ? k * k : easeInOut(k);
      out.x = lerp(a.x, b.x, e);
      out.z = lerp(a.z, b.z, e);
      return out;
    }
  }
  const last = keys[keys.length - 1];
  out.x = last.x;
  out.z = last.z;
  return out;
}

const PANIC = (time, s) => ({
  armL: -2.55 + 0.45 * Math.sin(time * 15 + s),
  armR: -2.55 + 0.45 * Math.sin(time * 15 + s + Math.PI),
  sprL: 0.55,
  sprR: -0.55,
  elbL: 0.5,
  elbR: 0.5,
});
const COWER = { armL: -2.95, armR: -2.95, sprL: -0.12, sprR: 0.12, elbL: 0.25, elbR: 0.25, nod: 0.2 };
const JOY = (time, s) => ({
  armL: -2.7 + 0.25 * Math.sin(time * 9 + s),
  armR: -2.7 + 0.25 * Math.sin(time * 9 + s + 1.3),
  sprL: 0.45,
  sprR: -0.45,
  elbL: 0.2,
  elbR: 0.2,
});

export class Smoczyca {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {object} o.world
   * @param {object} [o.audio] MatchAudio
   * @param {object} [o.superShot] (its SuperShotAudio carries the roar and the whooshes)
   * @param {HTMLElement} [o.container] the HUD layer
   * @param {() => boolean} [o.isBusy] another sequence runs
   */
  constructor({ engine, world, audio = null, superShot = null, container = null, isBusy = null, getReferee = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.sfx = superShot?.sfx || null;
    this.isBusy = isBusy || (() => false);
    this.getReferee = getReferee; // the referee's logic (game/referee.js): he runs for it too
    this.phase = 'idle'; // 'idle' | 'offer' | 'film' | 'hold'
    this.used = false;
    this.armed = false;
    this.disabled = false; // the 1979 match (main.js startComebackMatch): no dragon
    this.t = 0;
    this.timeScale = 1; // the engine's
    this.worldScale = 1; // the minifigs' / effects' (0 while the window is open, slow motion round the header)
    this.legend = null;
    this._st = {
      visible: false,
      mode: 'perch',
      pos: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      bank: 0,
      scale: SMOK.SCALE,
      flapRate: 1.1,
      flapAmp: 0.4,
      phase: null,
      glide: 0,
      roar: 0,
      fire: 0,
      sweep: 0,
      pose: null,
      poseRate: 4.5,
      lift: SMOK.LIFT,
    };
    this.cam = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0 };
    this._camLook = new THREE.Vector3();
    this._v = { x: 0, z: 0 };
    this._deferred = null;
    this._buildHud(container);
    this._onKey = (e) => {
      if (this.phase !== 'offer' || this.t < SMOK.GRACE) return;
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        this._activate();
      }
    };
    window.addEventListener('keydown', this._onKey);
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__smoczyca = {
        offer: () => this._offer(true),
        status: () => ({ phase: this.phase, t: +this.t.toFixed(2), used: this.used, armed: this.armed, ready: Boolean(this.dragon) }),
        self: this,
      };
    }
  }

  get active() {
    return this.phase !== 'idle';
  }

  // ===========================================================================
  // HUD: the window, the letterbox and the title
  // ===========================================================================
  _buildHud(container) {
    const root = document.createElement('div');
    root.className = 'smok-root';
    root.innerHTML = `
      <div class="smok-bars" aria-hidden="true"><div class="smok-bar smok-bar-top"></div><div class="smok-bar smok-bar-bottom"></div></div>
      <div class="smok-title" aria-hidden="true"></div>
      <div class="smok-prompt" role="group" aria-label="${t('Smoczyca')}">
        <div class="smok-kicker"><span>${t('Smoczyca')}</span></div>
        <button type="button" class="smok-btn"><span class="smok-glyph"></span><span class="smok-name">${t('Aktywuj smoczycę')}</span></button>
      </div>`;
    (container || document.body).appendChild(root);
    this.root = root;
    this.titleEl = root.querySelector('.smok-title');
    this.glyphEl = root.querySelector('.smok-glyph');
    root.querySelector('.smok-btn').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.phase === 'offer') this._activate();
    });
  }

  _show(cls, on) {
    this.root?.classList.toggle(cls, Boolean(on));
  }

  _title(text) {
    if (!this.titleEl) return;
    if (text) {
      this.titleEl.textContent = text;
      this.titleEl.classList.remove('is-on');
      void this.titleEl.offsetWidth; // restart the animation
      this.titleEl.classList.add('is-on');
    } else this.titleEl.classList.remove('is-on');
  }

  // ===========================================================================
  // The dragon
  // ===========================================================================
  /** The LEGENDA's dragon (scene/legendDragon.js): one model for both, loaded once, with its roar. */
  _preload() {
    if (!this.world?.gltfLoader) return;
    this.legend ||= legendDragonFor(this.world);
    this.legend?.preload(this.sfx);
  }

  get dragon() {
    return this.legend?.dragon || null;
  }

  _roar(sec, offset = 0) {
    const buf = this.legend?.roar;
    playRoar(this.sfx, buf, { sec, fade: Math.min(1.2, sec * 0.35), vol: 1, offset });
  }

  // ===========================================================================
  // Trigger
  // ===========================================================================
  /** After engine.update (main.js): watches for the moment; the window's own input. */
  update(state, dt) {
    const e = this.engine;
    if (!state || !e) return;
    if (this.phase === 'offer') {
      const a = e.input?.consumeActions?.() || {};
      if (this.t >= SMOK.GRACE && (a.passPressed || a.shootPressed || a.throughPressed || a.lobPressed)) this._activate();
      return;
    }
    if (this.phase !== 'idle' || this.used || this.disabled) return;
    const ours = state.score?.red ?? 0;
    const clean = (state.score?.blue ?? 0) === 0;
    if (clean && ours >= SMOK.GOALS - 1) this._preload();
    if (!clean || ours < SMOK.GOALS) {
      this.armed = false;
      return;
    }
    // the rival kicks off (after our goal: the match restarts from their kickoff)
    if (state.phase === 'kickoff' && e.kickoffTeam === 'blue') this.armed = true;
    if (!this.armed || state.phase !== 'playing' || e.paused || e.setPiece || !this.dragon) return;
    if (this.isBusy()) return;
    const owner = e.players.find((p) => p.hasBall);
    if (owner && owner.team === 'red') this._offer();
  }

  _offer(force = false) {
    if (this.phase !== 'idle') return false;
    if (force) {
      this._preload();
      if (!this.dragon) return false;
    }
    this.phase = 'offer';
    this.t = 0;
    this.timeScale = 0;
    this.worldScale = 0;
    // the key for the device in use (like the Cieszynka prompt): Enter / the pad's A (Krzyżyk) / nothing on touch
    const src = this.engine.input?.lastInputSource || 'keyboard';
    const isPS = Boolean(this.engine.getGamepadInfo?.()?.isPlayStation);
    if (this.glyphEl) this.glyphEl.innerHTML = src === 'gamepad' ? padGlyph('a', isPS) : src === 'touch' ? '' : keyCap('Enter');
    this._show('is-offer', true);
    this.audio?.playWhistle?.('short');
    return true;
  }

  // ===========================================================================
  // The film
  // ===========================================================================
  _activate() {
    if (this.phase !== 'offer') return;
    const e = this.engine;
    const w = this.world;
    this.used = true;
    this.armed = false;
    this._show('is-offer', false);
    this._show('is-film', true);
    document.body.classList.add('smok-cine'); // (the match HUD goes, superShot.css lists it)
    this.phase = 'film';
    this.t = 0;
    this.timeScale = 0;
    this.worldScale = 1;
    this.D = attackDir('red');
    e.userControlLock = true;
    e.input?.consumeActions?.();
    this._stage();
    w.cameraController?.setCinematic?.(this.cam);
    w.postfx?.pulse?.('cut', 0.8);
    this.audio?.playCheer?.();
    w.triggerCrowdExcitement?.(0.9);
    this._beats = new Set();
    if (!this.scorch && w.scene) this.scorch = new DragonScorch(w.scene);
    this.scorch?.clear();
    this._step(0);
  }

  /** Everybody to the start of the film (the cut to the roof hides it). */
  _stage() {
    const e = this.engine;
    const D = this.D;
    const red = e.players.filter((p) => p.team === 'red' && !p.offPitch);
    const blue = e.players.filter((p) => p.team === 'blue' && !p.offPitch);
    const by = (list, slot) => list.find((p) => p.slot === slot);
    // red: A carries the ball, passes to B, B to C, C to the keeper
    const rGK = red.find((p) => p.isGK);
    const out = red.filter((p) => !p.isGK);
    const A = by(out, 'MID_L') || out[0];
    const B = by(out, 'MID_R') || out.find((p) => p !== A);
    const C = by(out, 'FWD') || out.find((p) => p !== A && p !== B);
    const rest = out.filter((p) => p !== A && p !== B && p !== C);
    this.L = { x: -D * 9, z: 3 }; // where she lands
    this._fk = null; // (her flight's keys: built from L on the first frame)
    const K = (tt, x, z, ease) => ({ t: tt, x: D * x, z, ease });
    const plan = new Map();
    if (A) plan.set(A, [K(0, -13, -8), K(TL.DRIB_A, -13, -8), K(TL.PASS1, -1.5, -8, 'lin'), K(12.6 + SH, 13, -10, 'out')]);
    if (B) plan.set(B, [K(0, -14, 9), K(TL.RUN0, -14, 9), K(TL.RECV1, 6, 6, 'in'), K(TL.PASS2, 13.5, 4, 'lin'), K(13.4 + SH, 21, 8, 'out')]);
    if (C) plan.set(C, [K(0, -4, -13), K(TL.RUN0, -4, -13), K(TL.RECV2, 18, -5.5, 'in'), K(TL.PASS3, 21.5, -4.5, 'lin'), K(13.6 + SH, 23.6, -3.2, 'out')]);
    rest.forEach((p, i) => {
      const z = i % 2 ? 7 : -5;
      plan.set(p, [K(0, -20, z), K(TL.RUN0 + 0.4, -20, z), K(12.4 + SH, -5 + i * 3, z * 1.2, 'inout')]);
    });
    const gkStart = -(HL - 1.5);
    if (rGK) {
      plan.set(rGK, [
        K(0, gkStart, 0),
        K(TL.KEEPER0, gkStart, 0),
        K(TL.RECV3, 22.6, -1.2, 'in'),
        K(TL.HEAD - 0.18, HL - 2.6, -0.65, 'lin'),
        K(TL.HEAD + 0.5, HL - 2.1, -0.6, 'out'),
      ]);
    }
    this.redPlan = plan;
    this.cast = { A, B, C, GK: rGK };
    // blue: spread over their half and the middle, the keeper in goal
    const bSpots = [
      [5.5, -6.5],
      [7.5, 6.5],
      [12, -1.5],
      [16.5, 9.5],
      [21, -9],
      [24, 3],
    ];
    const bGK = blue.find((p) => p.isGK);
    this.blue = [];
    blue
      .filter((p) => !p.isGK)
      .forEach((p, i) => {
        const [bx, bz] = bSpots[i % bSpots.length];
        const side = bz >= 0 ? 1 : -1;
        this.blue.push({ p, x0: D * bx, z0: bz, x1: D * (bx + 2.5 + (i % 3) * 1.5), z1: side * SMOK.FLEE_Z, t0: TL.FLEE0 + i * 0.16, seed: i * 1.7, speed: 9.2 + (i % 2) * 0.8 });
      });
    if (bGK) this.blue.push({ p: bGK, x0: D * (HL - 1.2), z0: 0.6, x1: D * (HL - 3.5), z1: SMOK.FLEE_Z, t0: TL.FLEE0 + 0.45, seed: 9, speed: 8.6, gk: true });
    // everybody: no ball, nothing running, nobody controlled (the ring under him)
    this._saved = [];
    for (const p of e.players) {
      this._saved.push({ p, ctrl: p.isControlled });
      p.hasBall = false;
      p.isControlled = false;
      p.isPassTarget = false;
      p.kickTimer = 0;
      p.kickWind = null;
      p.tackleTimer = 0;
      p.stunTimer = 0;
      p.diveTimer = 0;
      p.diveDir = 0;
      p.gkDownTimer = 0;
      p.gkPose = null;
      p.gkHoldTimer = 0;
      p.skillMove = null;
      p.aerial = null;
      p.airY = 0;
      p.jockey = false;
      p.vel.x = 0;
      p.vel.z = 0;
      p.speed = 0;
    }
    const b = e.ball;
    b.ownerId = null;
    b.shotInFlight = false;
    b.passTargetId = null;
    b.vel.x = b.vel.y = b.vel.z = 0;
    this._ballPrev = null;
    this._gest = new Map();
    // the referee: stands in front of her, runs off the other way
    const ref = this.getReferee?.();
    this.ref = ref ? { r: ref, x0: D * 2.5, z0: -4.5, x1: D * 5.5, z1: -SMOK.FLEE_Z, t0: TL.FLEE0 + 0.3, speed: 9.4 } : null;
    if (ref) {
      ref.plan = [];
      ref.whistle = null;
      ref._teleport?.(this.ref.x0, this.ref.z0, D > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
    this._place(0, 0);
  }

  _visual(p) {
    return this.world._findVisualForState?.(p) || this.world.playerById?.get?.(p.id) || null;
  }

  _gesture(p, pose, wTarget, dt) {
    const v = this._visual(p);
    if (!v) return;
    let g = this._gest.get(p);
    if (!g || v.gesture !== g) {
      g = { pose: {}, w: 0 };
      this._gest.set(p, g);
      v.gesture = g;
    }
    if (pose) g.pose = pose;
    g.w += (wTarget - g.w) * Math.min(1, dt * 7);
  }

  /** Frame (engine frozen): before engine.update (main.js), so its snapshot shows our positions. */
  preUpdate(dt) {
    const real = Math.min(Math.max(dt || 0, 0), 0.05);
    if (this.phase === 'idle') {
      this.timeScale = 1;
      this.worldScale = 1;
      return 1;
    }
    if (this.engine.paused) return 0;
    if (this.phase === 'offer') {
      this.t += real;
      return 0;
    }
    // slow motion round the header
    const rate = this.phase === 'film' && this.t > TL.SLOW0 && this.t < TL.SLOW1 ? SMOK.SLOW : 1;
    this.worldScale = rate;
    const d = real * rate;
    this.t += d;
    this._step(d);
    return 0;
  }

  _step(d) {
    if (this.phase === 'film') {
      this._beat();
      this._place(this.t, d);
      this._dragonFilm(this.t, d);
      this._camera(this.t, d);
      if (this.t >= TL.IN) this._goal();
    } else if (this.phase === 'hold') {
      this.h += d;
      this._holdStep(this.h, d);
      if (this.h >= SMOK.HOLD) this._finish();
    }
  }

  /** One-off moments: sounds, shakes, titles. */
  _beat() {
    const T = this.t;
    const once = (key, at, fn) => {
      if (T >= at && !this._beats.has(key)) {
        this._beats.add(key);
        fn();
      }
    };
    const w = this.world;
    const sfx = this.sfx;
    once('roofRoar', TL.ROAR0, () => this._roar(1.9, 0.1));
    once('leap', TL.LEAP0, () => {
      sfx?.whoosh?.(1.3, { from: 160, to: 900, vol: 0.32 }); // the first great wingbeat
      w.triggerCrowdExcitement?.(1.0);
      w.postfx?.pulse?.('cut', 0.6);
    });
    once('title', TL.LEAP0 + 0.45, () => this._title(t('SMOCZYCA!')));
    once('titleOff', TL.DIVE0, () => this._title(null));
    once('dive', TL.DIVE0, () => sfx?.whoosh?.(TL.LAND - TL.DIVE0 + 0.1, { from: 2400, to: 300, vol: 0.34, q: 1.2 }));
    once('land', TL.LAND, () => {
      // the slam: the ground shakes (camera, pad), turf studs fly all round, the stands go up
      sfx?.impact?.();
      sfx?.crunch?.();
      this.audio?.playBrickCrunch?.(1);
      setTimeout(() => this.audio?.playBrickCrunch?.(0.8), 120);
      w.triggerCrowdExcitement?.(1.6);
      w.postfx?.pulse?.('hit', 1);
      w.brickFx?.slam?.(this.L.x, this.L.z, 1);
      this.engine.rumble?.({ duration: 1300, strong: 1, weak: 1 });
      this._shake = 2.1;
      for (const b of this.blue) this._visual(b.p)?.triggerExpression?.('shock', 9);
    });
    once('inhale', TL.INHALE0, () => sfx?.whoosh?.(TL.FIRE0 - TL.INHALE0 + 0.1, { from: 2600, to: 320, vol: 0.24, q: 1.4 }));
    once('fire', TL.FIRE0, () => {
      this._roar(TL.FIRE1 - TL.FIRE0 + 0.9);
      sfx?.whoosh?.(TL.FIRE1 - TL.FIRE0, { from: 180, to: 900, vol: 0.2 });
      w.triggerCrowdExcitement?.(1.3);
      this.engine.rumble?.({ duration: 1800, strong: 0.5, weak: 0.9 });
      this._shake = 0.35;
    });
    once('road', TL.FIRE1 + 0.2, () => this._title(t('Droga wolna!')));
    once('roadOff', TL.FIRE1 + 1.6, () => this._title(null));
    once('p1', TL.PASS1, () => this.audio?.playKick?.(0.4));
    once('p2', TL.PASS2, () => this.audio?.playKick?.(0.4));
    once('p3', TL.PASS3, () => this.audio?.playKick?.(0.35));
    once('flick', TL.FLICK, () => this.audio?.playKick?.(0.2));
    once('head', TL.HEAD, () => {
      this.audio?.playKick?.(0.7);
      w.postfx?.pulse?.('flash', 0.5);
    });
  }

  // ---------------------------------------------------------------------------
  // Players and the ball
  // ---------------------------------------------------------------------------
  _place(T, d) {
    const e = this.engine;
    const D = this.D;
    const v = this._v;
    const step = Math.max(d, 1e-4);
    const setP = (p, x, z, faceX, faceZ, anim) => {
      const vx = d > 0 ? (x - p.pos.x) / step : 0;
      const vz = d > 0 ? (z - p.pos.z) / step : 0;
      p.pos.x = x;
      p.pos.z = z;
      const sp = Math.hypot(vx, vz);
      // (the minifig reads speed / vel for its stride; a teleport frame is no run)
      const ok = sp < 30;
      p.vel.x = ok ? vx : 0;
      p.vel.z = ok ? vz : 0;
      p.speed = ok ? sp : 0;
      if (faceX != null) p.yaw = angLerp(p.yaw, yawFromDir(faceX, faceZ, p.yaw), Math.min(1, d * 10 || 1));
      else if (ok && sp > 0.6) p.yaw = angLerp(p.yaw, yawFromDir(vx, vz, p.yaw), Math.min(1, d * 12));
      p.animState = anim || (sp > 6.5 ? 'sprint' : sp > 0.6 ? 'run' : 'idle');
    };

    // red
    for (const [p, keys] of this.redPlan) {
      pathAt(keys, T, v);
      const still = T < TL.LAND + 0.4;
      setP(p, v.x, v.z, still ? D : null, 0);
    }
    // the keeper: the header (aerials.js snapshot: { kind, t, contactT, side }) and the leap
    const gk = this.cast.GK;
    if (gk) {
      const ta = T - (TL.HEAD - 0.24);
      if (ta >= 0 && ta < 0.62) {
        gk.aerial = { kind: 'header', t: ta, contactT: 0.24, side: 0 };
        gk.airY = ta < 0.48 ? 0.55 * Math.sin((Math.PI * ta) / 0.48) : 0;
        gk.yaw = yawFromDir(D, 0.05, gk.yaw);
      } else {
        gk.aerial = null;
        gk.airY = 0;
      }
    }
    // kicks: a rising kick timer starts the minifig's kick (playerMesh.js _startKick)
    // (tagged, contact now: the minifig plays the strike from its contact key)
    const kick = (p, at, kind, power) => {
      if (!p || T < at - 0.5 || T >= at + 0.6) return;
      p.kickWind = null;
      if (T >= at && T < at + 0.45) {
        p.kickTimer = 0.45 - (T - at);
        p.kickKind = kind;
        p.kickPower = power;
      } else p.kickTimer = 0;
    };
    const { A, B, C } = this.cast;
    kick(A, TL.PASS1, 'pass', 0.45);
    kick(B, TL.PASS2, 'pass', 0.45);
    kick(C, TL.PASS3, 'pass', 0.4);
    kick(gk, TL.FLICK, 'lob', 0.15);
    for (const p of [A, B, C, gk]) if (p) p.hasBall = false;

    // blue: the panic
    for (const b of this.blue) {
      const p = b.p;
      if (T < b.t0) {
        setP(p, b.x0, b.z0, -D, 0, 'idle');
        if (T > TL.LAND) this._gesture(p, { armL: -0.6, armR: -0.6, sprL: 0.5, sprR: -0.5, elbL: 1.2, elbR: 1.2 }, 0.8, d);
        continue;
      }
      const dx = b.x1 - b.x0;
      const dz = b.z1 - b.z0;
      const len = Math.hypot(dx, dz) || 1;
      const run = T - b.t0;
      // a stumble back first, then flat out
      const dist = Math.min(len, Math.max(0, run - 0.15) * b.speed);
      const k = dist / len;
      const x = b.x0 + dx * k - D * 0.6 * smooth(0, 0.25, run) * (1 - k);
      const z = b.z0 + dz * k;
      const there = dist >= len - 0.01;
      // (there: turned back to look at her, hands on the head)
      setP(p, x, z, there ? this.L.x - x : null, there ? this.L.z - z : 0, there ? 'idle' : 'sprint');
      if (there) this._gesture(p, COWER, 1, d);
      else this._gesture(p, PANIC(T, b.seed), 1, d);
    }

    // the referee: panics with the rest (his gesture: refereeVisual.js 'panic' / 'cower')
    const rf = this.ref;
    if (rf) {
      const r = rf.r;
      const dx = rf.x1 - rf.x0;
      const dz = rf.z1 - rf.z0;
      const len = Math.hypot(dx, dz) || 1;
      const dist = T < rf.t0 ? 0 : Math.min(len, Math.max(0, T - rf.t0 - 0.15) * rf.speed);
      const there = dist >= len - 0.01;
      const nx = rf.x0 + (dx * dist) / len;
      const nz = rf.z0 + (dz * dist) / len;
      const moving = T >= rf.t0 && !there;
      r.vel.x = moving && d > 0 ? (nx - r.pos.x) / step : 0;
      r.vel.z = moving && d > 0 ? (nz - r.pos.z) / step : 0;
      r.pos.x = nx;
      r.pos.z = nz;
      r.yaw = moving ? Math.atan2(dx, dz) : there ? Math.atan2(this.L.x - nx, this.L.z - nz) : D > 0 ? -Math.PI / 2 : Math.PI / 2;
      r.whistle = null;
      r.plan = T > TL.LAND ? [{ kind: 'panic', t: T, dur: 99, cower: there }] : [];
    }
    // the slam: everybody near her is thrown off his feet for a moment (a hop that runs out from her)
    if (T > TL.LAND && T < TL.LAND + 1.2) {
      for (const p of e.players) {
        if (p === gk && p.aerial) continue;
        const r = Math.hypot(p.pos.x - this.L.x, p.pos.z - this.L.z);
        const u = (T - TL.LAND - r / 45) / 0.34;
        p.airY = u > 0 && u < 1 ? Math.sin(Math.PI * u) * 0.75 * Math.max(0.2, 1 - r / 40) : 0;
      }
    }

    // the ball
    const ball = e.ball;
    const bp = this._ballAt(T);
    const prev = this._ballPrev;
    if (prev && d > 0) {
      ball.vel.x = (bp.x - prev.x) / step;
      ball.vel.y = (bp.y - prev.y) / step;
      ball.vel.z = (bp.z - prev.z) / step;
    } else {
      ball.vel.x = ball.vel.y = ball.vel.z = 0;
    }
    this._ballPrev = { x: bp.x, y: bp.y, z: bp.z };
    ball.pos.x = bp.x;
    ball.pos.y = bp.y;
    ball.pos.z = bp.z;
    ball.ownerId = null;
    if (bp.holder) bp.holder.hasBall = true;
  }

  /** The ball at film time T: at a dribbler's feet, rolling between them, flicked up, headed in. */
  _ballAt(T) {
    const D = this.D;
    const { A, B, C, GK } = this.cast;
    const foot = (p, ahead = 0.8) => {
      if (!p) return { x: 0, y: BALL_RADIUS, z: 0 };
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      return { x: p.pos.x + fx * ahead, y: BALL_RADIUS, z: p.pos.z + fz * ahead };
    };
    const roll = (from, to, k) => ({ x: lerp(from.x, to.x, k), y: BALL_RADIUS, z: lerp(from.z, to.z, k) });
    const at = (p, tt) => {
      const keys = this.redPlan.get(p);
      if (!keys) return { x: 0, z: 0 };
      return pathAt(keys, tt, { x: 0, z: 0 });
    };
    const receive = (p, tt) => {
      const q = at(p, tt);
      return { x: q.x - D * 0.75, y: BALL_RADIUS, z: q.z };
    };
    if (T < TL.PASS1) return { ...foot(A), holder: A };
    if (T < TL.RECV1) {
      const from = foot(A);
      if (!this._p1) this._p1 = from;
      return roll(this._p1, receive(B, TL.RECV1), (T - TL.PASS1) / (TL.RECV1 - TL.PASS1));
    }
    if (T < TL.PASS2) return { ...foot(B), holder: B };
    if (T < TL.RECV2) {
      if (!this._p2) this._p2 = foot(B);
      return roll(this._p2, receive(C, TL.RECV2), (T - TL.PASS2) / (TL.RECV2 - TL.PASS2));
    }
    if (T < TL.PASS3) return { ...foot(C), holder: C };
    if (T < TL.RECV3) {
      if (!this._p3) this._p3 = foot(C);
      return roll(this._p3, receive(GK, TL.RECV3), (T - TL.PASS3) / (TL.RECV3 - TL.PASS3));
    }
    if (T < TL.FLICK) return { ...foot(GK, 0.7), holder: GK };
    const head = { x: D * (HL - 2.6 + 0.35), y: 2.15 + 0.55, z: -0.62 };
    if (T < TL.HEAD) {
      if (!this._p4) this._p4 = foot(GK, 0.7);
      const k = (T - TL.FLICK) / (TL.HEAD - TL.FLICK);
      return {
        x: lerp(this._p4.x, head.x, k),
        y: lerp(BALL_RADIUS, head.y, k) + 2.3 * 4 * k * (1 - k),
        z: lerp(this._p4.z, head.z, k),
      };
    }
    // headed down into the net
    const k = clamp((T - TL.HEAD) / (TL.IN - TL.HEAD), 0, 1.2);
    return { x: lerp(head.x, D * (HL + 1.05), k), y: Math.max(BALL_RADIUS, lerp(head.y, 1.05, k)), z: lerp(head.z, -0.35, k) };
  }

  // ---------------------------------------------------------------------------
  // The dragon's film
  // ---------------------------------------------------------------------------
  /** The flight's keys: [scene time, x, y, z] (her loop goes out over their half and comes back round). */
  _flightKeys() {
    const D = this.D;
    const P = DRAGON_PATH.perch;
    const L = this.L;
    const t0 = TL.LEAP0;
    return [
      [t0, P.x, P.y, P.z],
      [t0 + 0.5, P.x + D * 1.5, P.y + 8, P.z - 8], // the spring: up and out over the stand roof
      [t0 + 1.05, D * 9, 38, 7], // climbing out over their half
      [t0 + 1.65, D * 15, 45, -10], // the top of the loop, banked hard round
      [TL.DIVE0, D * 3, 40, -16], // over the halfway line: the wings fold
      [TL.LAND - 0.4, L.x + D * 3.5, 8, L.z - 2.5], // out of the dive
      [TL.LAND - 0.13, L.x + D * 0.7, 1.8, L.z - 0.3], // the flare
      [TL.LAND, L.x, 0, L.z],
    ];
  }

  _flight(T, out) {
    const K = (this._fk ||= this._flightKeys());
    const n = K.length;
    if (T <= K[0][0]) return out.set(K[0][1], K[0][2], K[0][3]);
    if (T >= K[n - 1][0]) return out.set(K[n - 1][1], K[n - 1][2], K[n - 1][3]);
    let i = 0;
    while (i < n - 2 && T > K[i + 1][0]) i++;
    const u = (T - K[i][0]) / (K[i + 1][0] - K[i][0]);
    const a = K[Math.max(0, i - 1)];
    const b = K[i];
    const c = K[i + 1];
    const e = K[Math.min(n - 1, i + 2)];
    return out.set(cr(a[1], b[1], c[1], e[1], u), Math.max(0, cr(a[2], b[2], c[2], e[2], u)), cr(a[3], b[3], c[3], e[3], u));
  }

  _dragonFilm(T, d) {
    const dr = this.dragon;
    if (!dr) return;
    const st = this._st;
    const D = this.D;
    const P = DRAGON_PATH.perch;
    const L = this.L;
    const face = D > 0 ? Math.PI / 2 : -Math.PI / 2;
    st.visible = true;
    st.mode = 'perch';
    st.glide = 0;
    st.phase = null;
    st.bank = 0;
    st.roar = 0;
    st.fire = 0;
    st.sweep = 0;
    st.poseRate = 4.5;
    st.lift = SMOK.LIFT;
    if (T < TL.LEAP0) {
      // on the roof: rears up, wings wide open, roars at the sky, crouches for the spring
      st.pos.set(P.x, P.y, P.z);
      st.yaw = P.yaw;
      st.scale = SMOK.SCALE * 1.15;
      st.lift = 2;
      st.flapRate = 0.9;
      const k = smooth(0.05, TL.ROAR0 + 0.2, T);
      const crouch = smooth(TL.LEAP0 - 0.3, TL.LEAP0, T);
      st.pitch = -0.25 * k * (1 - crouch) + 0.15 * crouch;
      st.pose = { spread: lerp(0.1, 1, k), flapAmp: 0.2, neck: lerp(0.8, -0.2, k) + 0.5 * crouch, head: lerp(0.1, -0.8, k) + 0.7 * crouch, legs: 0.25 * k, arms: 0, tail: 0.1 };
      st.roar = T > TL.ROAR0 ? 0.9 * (1 - crouch) : 0;
      st.poseRate = 6;
    } else if (T < TL.LAND) {
      // the flight: up off the roof, a banked loop high over the pitch, wings folded for the dive, the flare
      const fp = this._flight(T, st.pos);
      const prev = this._flight(T - 0.06, _fv);
      const prev2 = this._flight(T - 0.12, _fv2);
      const vx = fp.x - prev.x;
      const vy = fp.y - prev.y;
      const vz = fp.z - prev.z;
      const yaw = Math.atan2(vx, vz);
      let turn = yaw - Math.atan2(prev.x - prev2.x, prev.z - prev2.z);
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      const flare = smooth(TL.LAND - 0.42, TL.LAND - 0.1, T);
      const dive = smooth(TL.DIVE0 - 0.15, TL.DIVE0 + 0.25, T) * (1 - flare);
      st.yaw = angLerp(yaw, face, flare);
      st.pitch = clamp(-Math.atan2(vy, Math.hypot(vx, vz)) * 0.8, -0.9, 1.0) * (1 - flare) - 0.75 * flare;
      st.bank = clamp(-(turn / 0.06) * 0.7, -0.9, 0.9) * (1 - flare);
      const u = (T - TL.LEAP0) / (TL.LAND - TL.LEAP0);
      st.scale = lerp(SMOK.SCALE * 1.15, SMOK.SCALE, smooth(0, 0.4, u));
      st.lift = lerp(2, SMOK.LIFT, smooth(0, 0.6, u));
      // the launch: big slow strokes; the soar: wide and still; the dive: folded back; the flare: wings out, legs down
      const launch = 1 - smooth(TL.LEAP0 + 0.7, TL.LEAP0 + 1.3, T);
      st.flapRate = lerp(1.3, 2.1, launch) * (1 - flare) + 2.6 * flare;
      st.pose = {
        spread: lerp(1, 0.3, dive) + 0 * flare,
        flapAmp: lerp(0.25, 0.75, Math.max(launch, flare)) * (1 - dive),
        neck: lerp(0.15, -0.1, dive) - 0.25 * flare,
        head: lerp(-0.1, 0.25, dive) - 0.3 * flare,
        legs: lerp(0.9, 0.2, flare),
        arms: lerp(0.7, 0.2, flare),
        tail: -0.25 + 0.2 * dive,
      };
      st.roar = flare * 0.6;
      st.poseRate = 7;
    } else {
      st.pos.set(L.x, 0, L.z);
      st.yaw = face;
      st.scale = SMOK.SCALE;
      st.flapRate = 1.2;
      // the slam: the body drops into the legs and comes back up
      const land = smooth(TL.LAND, TL.LAND + 0.12, T) * (1 - smooth(TL.LAND + 0.2, TL.LAND + 0.8, T));
      st.pitch = 0.22 * land;
      st.pos.y = -0.9 * land;
      if (T < TL.INHALE0) {
        // landed: the wings fold, the head comes up
        st.pose = { spread: lerp(1, 0.3, smooth(TL.LAND, TL.INHALE0, T)), flapAmp: 0.1, neck: 0.2, head: 0.05, legs: 0, arms: 0, tail: 0.1 };
      } else if (T < TL.FIRE0) {
        // the breath in: head up and back, the wings half open
        const k = smooth(TL.INHALE0, TL.FIRE0, T);
        st.pose = { spread: lerp(0.3, 0.7, k), flapAmp: 0.08, neck: lerp(0.2, -0.15, k), head: lerp(0.05, -0.85, k), legs: 0, arms: 0, tail: lerp(0.1, -0.2, k) };
        st.roar = 0.3 * k;
        st.poseRate = 3;
      } else if (T < TL.FIRE1 + 0.3) {
        // fire down the pitch at their goal
        const k = smooth(TL.FIRE0, TL.FIRE0 + 0.2, T);
        st.pose = { spread: 0.85, flapAmp: 0.35, neck: lerp(-0.15, -0.3, k), head: lerp(-0.85, 0.5, k), legs: 0, arms: 0, tail: 0.15 }; // (mouth ~2.8 up, the stream meets the turf ~9 ahead)
        st.poseRate = 9;
        st.roar = 0.6;
        st.fire = smooth(TL.FIRE0, TL.FIRE0 + 0.15, T) * (1 - smooth(TL.FIRE1 - 0.2, TL.FIRE1 + 0.25, T));
        st.sweep = Math.sin((T - TL.FIRE0) * 1.7) * 0.32;
      } else {
        // proud, watching her team run past
        st.pose = { spread: 0.25, flapAmp: 0.08, neck: -0.1, head: 0.05, legs: 0, arms: 0, tail: 0.1 };
        st.poseRate = 2.5;
        st.flapRate = 0.6;
      }
    }
    dr.update(d, st, this.world.cameraController?.camera || null);
    // the burn on the turf where the stream lands
    this.scorch?.update(d, T, dr._mouthPos, dr._fireDir, st.fire);
  }

  // ---------------------------------------------------------------------------
  // Camera
  // ---------------------------------------------------------------------------
  _camera(T, d) {
    const c = this.cam;
    const D = this.D;
    const L = this.L;
    const P = DRAGON_PATH.perch;
    const st = this._st;
    let snap = false;
    const shot =
      T < TL.LEAP0 ? 'roof' : T < TL.DIVE0 ? 'sky' : T < TL.LAND + 0.7 ? 'leap' : T < TL.FIRE0 ? 'inhale' : T < TL.FIRE1 + 0.15 ? 'fire' : T < TL.RECV3 + 0.05 ? 'attack' : 'finish';
    if (shot !== this._shot) {
      snap = true;
      if (shot === 'attack') this._shake = 0;
      if (this._shot) this.world.postfx?.pulse?.('cut', 0.45);
      this._shot = shot;
    }
    const pos = c.position;
    const look = this._camLook;
    let fov = 45;
    if (shot === 'roof') {
      const k = T / TL.LEAP0;
      pos.set(P.x + 5, 4.5, P.z - 26 + 3 * k);
      look.set(P.x, P.y + 5, P.z);
      fov = lerp(42, 36, k);
    } else if (shot === 'sky') {
      // from the centre circle, low, looking up: she goes over against the floodlights and the sky
      const dp = st.pos;
      pos.set(-D * 3, 1.6, -6);
      const a = snap ? 1 : 1 - Math.exp(-d * 6);
      look.x += (dp.x - look.x) * a;
      look.y += (dp.y + 2 - look.y) * a;
      look.z += (dp.z - look.z) * a;
      // zoomed to her distance, so she stays big over the floodlights
      const dist = Math.hypot(dp.x - pos.x, dp.y - pos.y, dp.z - pos.z);
      fov = clamp((2 * Math.atan2(13, dist) * 180) / Math.PI, 26, 62);
    } else if (shot === 'leap') {
      // wide from the main stand's side: the dive, the flare and the slam
      const dp = st.pos;
      pos.set(L.x - D * 2, 6 + Math.min(dp.y, 30) * 0.3, L.z - 30);
      look.set(lerp(dp.x, L.x, 0.3), Math.max(3, dp.y * 0.85 + 2), lerp(dp.z, L.z, 0.3));
      fov = 54;
    } else if (shot === 'inhale') {
      // low, ahead of her and to the far side: the whole of her, the head going up
      const k = smooth(TL.LAND + 0.55, TL.FIRE0, T);
      pos.set(L.x + D * lerp(21, 19, k), 3.2, L.z + lerp(14, 12.5, k));
      look.set(L.x + D * 2.5, lerp(4.2, 5.2, k), L.z);
      fov = 38;
    } else if (shot === 'fire') {
      // behind and above her: the fire down the pitch, the rivals running for the touchlines
      const k = smooth(TL.FIRE0, TL.FIRE1, T);
      pos.set(L.x - D * lerp(17, 15, k), lerp(10.5, 12, k), L.z - lerp(6.5, 8, k));
      look.set(L.x + D * 15, 0.5, L.z * 0.3);
      fov = 54;
    } else if (shot === 'attack') {
      // tracking the ball up the pitch from the main stand's side
      const b = this.engine.ball.pos;
      const want = { x: b.x - D * 9, y: 8.5, z: b.z - 16 };
      const a = snap ? 1 : 1 - Math.exp(-d * 3.5);
      pos.x += (want.x - pos.x) * a;
      pos.y += (want.y - pos.y) * a;
      pos.z += (want.z - pos.z) * a;
      const lx = b.x + D * 5;
      look.x += (lx - look.x) * (snap ? 1 : a);
      look.y = 1.2;
      look.z += (b.z * 0.5 - look.z) * (snap ? 1 : a);
      fov = 50;
    } else {
      // low, side-on from the main stand's side of the box: the flick and the header
      const k = smooth(TL.RECV3, TL.IN, T);
      pos.set(D * (HL - 5 + 0.6 * k), 2.3, -13 + 0.8 * k);
      look.set(D * (HL - 2.2 + 0.6 * k), lerp(1.7, 2.3, k), -0.6);
      fov = lerp(40, 33, k);
    }
    // shake on the landing (hard, the lens too) / the fire (a rumble)
    const sh = this._shake || 0;
    c.lookAt.copy(look);
    if (sh > 0.001) {
      const j = () => (Math.random() - 0.5) * 2;
      c.lookAt.x += j() * sh;
      c.lookAt.y += j() * sh;
      c.lookAt.z += j() * sh * 0.5;
      c.position.y += j() * sh * 0.22;
      c.position.x += j() * sh * 0.12;
      this._shake = Math.max(0, sh - d * (shot === 'fire' ? 0.05 : sh > 1 ? 2.2 : 1.4));
    }
    c.fov = fov;
    c.roll = 0;
    // depth of field: on her while she is the shot, automatic (the ball) once the attack starts
    const pf = this.world.postfx;
    if (shot === 'attack' || shot === 'finish') {
      if (this._focusOn) pf?.setFocus?.(null);
      this._focusOn = false;
    } else {
      pf?.setFocus?.(st.pos, 0.6);
      this._focusOn = true;
    }
  }

  // ---------------------------------------------------------------------------
  // The goal and after
  // ---------------------------------------------------------------------------
  _goal() {
    const e = this.engine;
    const gk = this.cast.GK;
    const b = e.ball;
    if (gk) {
      gk.aerial = null;
      b.lastTouchPlayer = gk.data;
      b.lastShotPlayer = gk.data;
      b.lastRedTouchPlayer = gk.data;
    }
    b.lastTouchTeam = 'red';
    b.lastShotTeam = 'red';
    b.shotSeq = (b.shotSeq || 0) + 1;
    b.aerialShot = { kind: 'header', seq: b.shotSeq };
    this.phase = 'hold';
    this.h = 0;
    this.worldScale = 1;
    this._title(null);
    e._handleGoalScored?.('red');
    this._celebrators = e.players.filter((p) => p.team === 'red');
    this._goalAt = { x: this.D * (HL - 2.1), z: -0.6 };
    this._ballHold = { x: b.pos.x, y: b.pos.y, z: b.pos.z };
    this.audio?.playNetSwish?.(1);
    this.world.triggerCrowdExcitement?.(1.4);
  }

  /** main.js handleGoal: our camera keeps the screen until the take-off is over. */
  deferCelebration(fn) {
    if (this.phase !== 'hold' && this.phase !== 'film') return false;
    this._deferred = fn;
    return true;
  }

  _holdStep(h, d) {
    const e = this.engine;
    const D = this.D;
    const G = this._goalAt;
    // our players run to the keeper and jump about
    this._celebrators.forEach((p, i) => {
      const isGK = p === this.cast.GK;
      const ang = (i / Math.max(1, this._celebrators.length - 1)) * Math.PI * 1.3 - Math.PI * 0.65;
      const r = isGK ? 0 : 1.7 + (i % 2) * 0.6;
      const tx = G.x - D * Math.cos(ang) * r;
      const tz = G.z + Math.sin(ang) * r;
      const dx = tx - p.pos.x;
      const dz = tz - p.pos.z;
      const dist = Math.hypot(dx, dz);
      const sp = Math.min(dist / Math.max(d, 1e-4), 8.5);
      if (dist > 0.25 && !isGK) {
        p.pos.x += (dx / dist) * sp * d;
        p.pos.z += (dz / dist) * sp * d;
        p.vel.x = (dx / dist) * sp;
        p.vel.z = (dz / dist) * sp;
        p.speed = sp;
        p.yaw = angLerp(p.yaw, yawFromDir(dx, dz, p.yaw), Math.min(1, d * 12));
        p.animState = sp > 6.5 ? 'sprint' : 'run';
        p.airY = 0;
        this._gesture(p, JOY(h, i), 0.5, d);
      } else {
        p.vel.x = p.vel.z = 0;
        p.speed = 0;
        p.animState = 'idle';
        p.airY = Math.abs(Math.sin(h * 6.2 + i)) * 0.45;
        if (!isGK) p.yaw = angLerp(p.yaw, yawFromDir(G.x - p.pos.x, G.z - p.pos.z, p.yaw), Math.min(1, d * 8));
        else p.yaw = angLerp(p.yaw, yawFromDir(-D, 0.3, p.yaw), Math.min(1, d * 4));
        this._gesture(p, JOY(h, i), 1, d);
      }
      p.hasBall = false;
      p.kickTimer = 0;
    });
    // the ball drops in the net
    const bh = this._ballHold;
    const b = e.ball;
    const k = clamp(h / 0.5, 0, 1);
    b.pos.x = lerp(bh.x, D * (HL + 1.6), k);
    b.pos.z = bh.z;
    b.pos.y = Math.max(BALL_RADIUS, lerp(bh.y, BALL_RADIUS, k * k) + Math.abs(Math.sin(k * Math.PI)) * 0.2);
    b.vel.x = b.vel.y = b.vel.z = 0;
    b.ownerId = null;

    // she takes off and climbs away
    const dr = this.dragon;
    const st = this._st;
    const L = this.L;
    // a crouch, a leap with one huge downbeat, then a climbing spiral; at the top she throws her head back
    // and sends a column of fire into the sky
    const T0 = DEP.T0;
    // (a widening spiral round a centre DEP.R off her spot; it starts where she stands, heading at their goal)
    const cx = L.x + Math.cos(DEP.A0) * DEP.R;
    const cz = L.z + Math.sin(DEP.A0) * DEP.R;
    const dep = (hh, out) => {
      const u = Math.max(0, hh - T0);
      const a = DEP.A0 + Math.PI + D * DEP.W * u;
      const r = DEP.R + 1.5 * u;
      return out.set(cx + Math.cos(a) * r, u * 3.4 + u * u * 2.3, cz + Math.sin(a) * r);
    };
    st.visible = true;
    st.mode = 'perch';
    st.scale = SMOK.SCALE;
    st.sweep = 0;
    st.fire = 0;
    st.bank = 0;
    st.roar = 0;
    if (h < T0) {
      const k = smooth(0.15, T0, h);
      st.pos.set(L.x, -0.5 * k, L.z);
      st.yaw = D > 0 ? Math.PI / 2 : -Math.PI / 2;
      st.pitch = 0.18 * k;
      st.flapRate = 1;
      st.pose = { spread: lerp(0.25, 1, k), flapAmp: 0.12, neck: lerp(-0.1, 0.35, k), head: lerp(0.05, 0.3, k), legs: 0.35 * k, arms: 0, tail: 0 };
      st.poseRate = 5;
    } else {
      dep(h, st.pos);
      const p1 = dep(h - 0.06, _fv);
      const p2 = dep(h - 0.12, _fv2);
      const vx = st.pos.x - p1.x;
      const vy = st.pos.y - p1.y;
      const vz = st.pos.z - p1.z;
      const yaw = Math.atan2(vx, vz);
      let turn = yaw - Math.atan2(p1.x - p2.x, p1.z - p2.z);
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      const blaze = smooth(DEP.FIRE0, DEP.FIRE0 + 0.25, h) * (1 - smooth(DEP.FIRE1 - 0.2, DEP.FIRE1 + 0.2, h));
      st.yaw = h - T0 < 0.15 ? angLerp(D > 0 ? Math.PI / 2 : -Math.PI / 2, yaw, (h - T0) / 0.15) : yaw;
      st.pitch = clamp(-Math.atan2(vy, Math.hypot(vx, vz)) * 0.75, -1.0, 0.4) - 0.25 * blaze;
      st.bank = clamp(-(turn / 0.06) * 0.7, -0.85, 0.85);
      const burst = 1 - smooth(T0, T0 + 0.5, h);
      st.flapRate = lerp(1.7, 2.6, burst);
      st.pose = { spread: 1, flapAmp: lerp(0.6, 0.85, burst), neck: lerp(0.15, -0.35, blaze), head: lerp(-0.2, -1.0, blaze), legs: lerp(0.9, 0.4, burst), arms: 0.7, tail: -0.25 };
      st.poseRate = 6;
      st.fire = blaze;
      st.roar = blaze * 0.9;
    }
    if (h > T0 && !this._tookOff) {
      this._tookOff = true;
      this.sfx?.whoosh?.(1.2, { from: 150, to: 800, vol: 0.34 });
      this.audio?.playBrickCrunch?.(0.6);
      this.world.brickFx?.slam?.(L.x, L.z, 0.55);
      this.engine.rumble?.({ duration: 450, strong: 0.7, weak: 0.6 });
    }
    if (h > DEP.FIRE0 && !this._skyFire) {
      this._skyFire = true;
      this._roar(DEP.FIRE1 - DEP.FIRE0 + 1, 0.1);
      this.sfx?.whoosh?.(DEP.FIRE1 - DEP.FIRE0, { from: 200, to: 1100, vol: 0.24 });
      this.world.triggerCrowdExcitement?.(1.5);
    }
    dr?.update(d, st, this.world.cameraController?.camera || null);
    // the scorched trail goes back into the turf while she climbs away
    if (this.scorch) {
      this.scorch.update(d, this.t, null, null, 0);
      this.scorch.sink(smooth(1.4, 3.8, h));
    }

    const c = this.cam;
    const look = this._camLook;
    const dy = st.pos.y;
    if (h < DEP.CUT) {
      // beside the post, low, looking back up the pitch at the party and the dragon behind it
      c.position.set(D * (HL + 1.4), 2.4, 6.8);
      const want = { x: lerp(G.x, st.pos.x, 0.55), y: lerp(2.0, dy * 0.75 + 2, smooth(1, 2, h)), z: lerp(G.z, st.pos.z, 0.3) };
      const a = h < d * 1.5 ? 1 : 1 - Math.exp(-d * 2.2);
      look.x += (want.x - look.x) * a;
      look.y += (want.y - look.y) * a;
      look.z += (want.z - look.z) * a;
      c.fov = 50;
    } else {
      // cut: a crane from the main stand's side rising with her, the far stand and the sky behind her,
      // the lens zoomed to her distance so she stays big while she spirals up and blows fire
      const cut = !this._depCut;
      if (cut) {
        this._depCut = true;
        this.world.postfx?.pulse?.('cut', 0.45);
      }
      const k = smooth(DEP.CUT, SMOK.HOLD, h);
      c.position.set(L.x - D * lerp(15, 19, k), 2 + dy * 0.5, -22 - 3 * k);
      const a = cut ? 1 : 1 - Math.exp(-d * 7);
      look.x += (st.pos.x - look.x) * a;
      look.y += (dy + 1 - look.y) * a;
      look.z += (st.pos.z - look.z) * a;
      const dist = c.position.distanceTo(st.pos);
      c.fov = clamp((2 * Math.atan2(14, dist) * 180) / Math.PI, 30, 56);
      this.world.postfx?.setFocus?.(st.pos, 0.6);
      this._focusOn = true;
    }
    c.lookAt.copy(look);
  }

  /** Back to the match: the engine's goal phase, the normal celebration, the kickoff. */
  _finish() {
    const e = this.engine;
    const w = this.world;
    this._cleanup();
    if (w.cameraController?.cinematic === this.cam) w.cameraController.setCinematic(null);
    w.postfx?.pulse?.('cut', 0.5);
    const fn = this._deferred;
    this._deferred = null;
    if (fn && e.phase === 'goal') fn();
  }

  _cleanup() {
    const e = this.engine;
    if (this._focusOn) this.world.postfx?.setFocus?.(null);
    this._focusOn = false;
    for (const [p, g] of this._gest || []) {
      const v = this._visual(p);
      if (v && v.gesture === g) v.gesture = null;
    }
    this._gest = new Map();
    const goal = e.phase === 'goal';
    for (const s of this._saved || []) {
      const p = s.p;
      p.airY = 0;
      p.aerial = null;
      p.kickTimer = 0;
      p.kickWind = null;
      p.hasBall = false;
      p.isControlled = s.ctrl;
      p.vel.x = p.vel.z = 0;
      p.speed = 0;
      p.animState = goal && p.team === 'red' ? 'celebrate' : 'idle';
    }
    this._saved = [];
    if (this.ref) {
      // the referee's own logic again (he walks back for the kickoff)
      const r = this.ref.r;
      r.plan = [];
      r.vel.x = r.vel.z = 0;
      this.ref = null;
    }
    if (this.dragon) {
      this.dragon.update(0, { visible: false }, null);
      this.dragon.fire.age.fill(1);
      this.dragon.fire.points.visible = false;
      this.dragon.glow.visible = false;
    }
    e.userControlLock = false;
    this._show('is-film', false);
    this._show('is-offer', false);
    document.body.classList.remove('smok-cine');
    this.scorch?.clear();
    this._title(null);
    this.phase = 'idle';
    this.timeScale = 1;
    this.worldScale = 1;
    this._shot = null;
    this._p1 = this._p2 = this._p3 = this._p4 = null;
    this._tookOff = false;
    this._skyFire = false;
    this._depCut = false;
    this._fk = null;
  }

  /** Abort (rematch, back to the menu, half time mid-film): everything put back, no goal. */
  cancel() {
    if (this.phase === 'idle') return;
    const w = this.world;
    this._cleanup();
    if (w.cameraController?.cinematic === this.cam) w.cameraController.setCinematic(null);
    this._deferred = null;
  }

  /** A new match: offered again. */
  resetMatch() {
    this.cancel();
    this.used = false;
    this.armed = false;
  }

  dispose() {
    this.cancel();
    window.removeEventListener('keydown', this._onKey);
    this.root?.remove();
    // (the dragon belongs to legendDragonFor(world), disposed with the world)
    this.scorch?.dispose();
    this.scorch = null;
  }
}
