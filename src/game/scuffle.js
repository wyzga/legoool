// ZWARCIE — the post-foul scuffle.
//
// After a hard foul (a card, or a fast slide from behind) both teams' outfielders rush to the spot and
// start shoving each other. The restart waits (engine.scuffleHold -> setPieces.holdSetPiece) while the
// human side picks:
//   USPOKÓJ   (pass: S / pad A / touch) — mash it: every press cools the heat and our man steps in
//             between them with his arms out; at zero everybody walks away, no cards;
//   ODEPCHNIJ (shoot: D / Space / pad X / touch) — one of ours shoves a rival over: a yellow card for him
//             (a second yellow = red), but +1 SUPER ODBIÓR shield.
// Doing nothing: the heat boils over and the referee books one player of each side.
//
// Offline matches only (main.js wires it next to the foul cam). The players are placed here every frame
// (preUpdate, before engine.update) and posed through the visuals' poseOverride.

import * as THREE from 'three';
import { PITCH } from './constants.js';
import { yawFromDir, lerpAngle } from './ai.js';
import { bookPlayer } from './fouls.js';
import { releaseSetPieceHold } from './setPieces.js';
import { applyLimbs } from './superShotVariants.js';
import { ScuffleHud } from '../ui/scuffleHud.js';

export const SCUFFLE_TUNING = Object.freeze({
  // When
  HARD_SPEED: 7.2, // a slide from behind at least this fast is hard even without a card...
  HARD_SLIDE_P: 0.7, // ...and starts a scuffle this often
  BEHIND_P: 0.2, // any other foul from behind
  COOLDOWN_HALF_SHARE: 0.3, // at most one scuffle per this share of a half (match clock)
  START_DELAY: 0.3, // real s after the foul close-up is over
  MAX_WAIT: 8, // the close-up has to be over by then, otherwise no scuffle
  // Gathering
  RUN_SPEED: 7.4,
  GATHER_MAX: 2.2,
  RINGS: Object.freeze([
    [1.0, 4],
    [1.9, 6],
    [2.8, 99],
  ]), // [radius, players] around the foul spot
  // Heat (0..1): starts here, rises on its own, every USPOKÓJ press cools it
  HEAT_START: 0.55,
  HEAT_RATE: 0.075, // per s: ~6 s of doing nothing until the referee steps in
  CALM_STEP: 0.08,
  SPREAD_MAX: 1.8, // rings widen by this much as the heat drops to zero
  JOSTLE: 0.17, // back-and-forth shoving amplitude (m)
  BUMP_EVERY: [0.35, 0.8], // a random push inside the pack every this many s (faster when hot)
  BUMP_KNOCK: 0.7,
  // ODEPCHNIJ
  SHOVE_RUN_SEC: 0.3,
  SHOVE_SEC: 1.05,
  SHOVE_KNOCK: 2.3,
  // Camera: a slow orbit around the pack
  CAM_DIST: 11.5,
  CAM_HEIGHT: 7.4,
  CAM_LOOK_Y: 0.9,
  CAM_LOOK_PAST: 2.6,
  CAM_FOV: 38,
  CAM_SWAY: 0.24, // rad either side of where the match camera was
  CAM_BLEND: 3.2, // swoop-in rate
  // Safety
  MAX_SEC: 14,
});

const T = SCUFFLE_TUNING;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Scuffle {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {object} o.world  the scene (playerById -> visuals)
   * @param {object} [o.audio]
   * @param {() => boolean} [o.isBusy]  the foul close-up etc. still running
   * @param {() => void} [o.onShield]  ODEPCHNIJ reward: +1 SUPER ODBIÓR shield
   * @param {(text: string, ms?: number) => void} [o.onToast]
   */
  constructor({ engine, world, audio = null, isBusy = null, onShield = null, onToast = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.isBusy = isBusy;
    this.onShield = onShield;
    this.onToast = onToast;
    this.hud = new ScuffleHud({ onCalm: () => this._calm(), onShove: () => this._startShove() });
    this.phase = 'idle'; // 'idle' | 'armed' | 'gather' | 'brawl' | 'shove'
    this.t = 0;
    this.heat = 0;
    this.actors = [];
    this._lastClock = -1e9;
    this.pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: T.CAM_FOV };

    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = null;
    }
    this.debugAlways = params?.get('scuffle') === 'always';
    if (params?.get('debug') === '1') window.__scuffle = this;
  }

  get active() {
    return this.phase !== 'idle' && this.phase !== 'armed';
  }

  /** Touch buttons: 'scuffle' while the choice is open. */
  get choosing() {
    return this.phase === 'gather' || this.phase === 'brawl';
  }

  status() {
    return { phase: this.phase, heat: Math.round(this.heat * 100) / 100, t: this.t, actors: this.actors.length };
  }

  resetMatch() {
    this.cancel();
    this._lastClock = -1e9;
  }

  // -------------------------------------------------------------------------------------------------
  // Trigger
  // -------------------------------------------------------------------------------------------------

  handleEvent(evt) {
    if (!evt || evt.type !== 'foul' || this.phase !== 'idle') return;
    const e = this.engine;
    if (e.shootout && !e.shootout.done) return;
    const cooldown = (e.halfDurationSec || 180) * T.COOLDOWN_HALF_SHARE;
    if (!this.debugAlways && (e.clockSec || 0) - this._lastClock < cooldown) return;
    if (!this.debugAlways && !this._isHard(evt)) return;
    this.phase = 'armed';
    this.t = 0;
    this._wait = 0;
    this.center = {
      x: clamp(evt.pos?.x ?? 0, -PITCH.HALF_LENGTH + 3, PITCH.HALF_LENGTH - 3),
      z: clamp(evt.pos?.z ?? 0, -PITCH.HALF_WIDTH + 3, PITCH.HALF_WIDTH - 3),
    };
    this.foulerId = evt.playerId;
    this.victimId = evt.victimId;
  }

  _isHard(evt) {
    if (evt.booking) return true;
    if (evt.slide && evt.fromBehind && (evt.speed ?? 0) >= T.HARD_SPEED) return Math.random() < T.HARD_SLIDE_P;
    if (evt.fromBehind || evt.kind === 'behind') return Math.random() < T.BEHIND_P;
    return false;
  }

  // -------------------------------------------------------------------------------------------------
  // Per frame (before engine.update): real dt, 0 while paused
  // -------------------------------------------------------------------------------------------------

  preUpdate(dt) {
    if (this.phase === 'idle' || !(dt > 0)) return;
    const e = this.engine;
    if (e.phase !== 'set_piece' || !e.setPiece) {
      this.cancel();
      return;
    }
    if (this.phase === 'armed') {
      this.t += dt;
      if (this.isBusy?.()) {
        this._wait = 0;
        if (this.t > T.MAX_WAIT) this.cancel();
        return;
      }
      this._wait += dt;
      if (this._wait >= T.START_DELAY) this._start();
      return;
    }
    this._step(Math.min(dt, 0.05));
    if (this.phase !== 'idle') this._camStep(dt);
  }

  // the match camera swoops to the pack and slowly orbits it
  _camStart() {
    const cc = this.world?.cameraController;
    if (!cc?.camera) return;
    const cp = cc.camera.position;
    const c = this.center;
    this._camYaw = Math.atan2(cp.x - c.x, cp.z - c.z);
    this._camT = 0;
    const fwd = new THREE.Vector3();
    cc.camera.getWorldDirection(fwd);
    this.pose.position.copy(cp);
    this.pose.lookAt.copy(cp).addScaledVector(fwd, 10);
    this.pose.fov = cc.camera.fov;
    cc.setCinematic(this.pose);
  }

  _camStep(dt) {
    const cc = this.world?.cameraController;
    if (!cc || cc.cinematic !== this.pose) return;
    this._camT += dt;
    const c = this.center;
    const yaw = this._camYaw + Math.sin(this._camT * 0.35) * T.CAM_SWAY;
    const k = 1 - Math.exp(-T.CAM_BLEND * dt);
    const p = this.pose.position;
    p.x += (c.x + Math.sin(yaw) * T.CAM_DIST - p.x) * k;
    p.y += (T.CAM_HEIGHT - p.y) * k;
    p.z += (c.z + Math.cos(yaw) * T.CAM_DIST - p.z) * k;
    const l = this.pose.lookAt;
    // aim a little past the pack: it sits in the lower half, clear of the ZWARCIE panel
    l.x += (c.x - Math.sin(yaw) * T.CAM_LOOK_PAST - l.x) * k;
    l.y += (T.CAM_LOOK_Y - l.y) * k;
    l.z += (c.z - Math.cos(yaw) * T.CAM_LOOK_PAST - l.z) * k;
    this.pose.fov += (T.CAM_FOV - this.pose.fov) * k;
  }

  _camRelease() {
    const cc = this.world?.cameraController;
    if (cc && cc.cinematic === this.pose) cc.setCinematic(null);
  }

  _start() {
    const e = this.engine;
    const players = e.players.filter((p) => !p.isGK && !p.sentOff);
    if (players.filter((p) => p.team === 'red').length < 1 || players.filter((p) => p.team === 'blue').length < 1 || players.length < 4) {
      this.cancel();
      return;
    }
    const c = this.center;
    // closest players make the inner ring; inside a ring they keep their side of the spot (no crossing)
    players.sort((a, b) => Math.hypot(a.pos.x - c.x, a.pos.z - c.z) - Math.hypot(b.pos.x - c.x, b.pos.z - c.z));
    this.actors = [];
    let i = 0;
    for (const [r, n] of T.RINGS) {
      const ring = players.slice(i, i + n);
      i += ring.length;
      if (!ring.length) continue;
      const ang = (p) => Math.atan2(p.pos.z - c.z, p.pos.x - c.x);
      ring.sort((a, b) => ang(a) - ang(b));
      const a0 = ang(ring[0]);
      ring.forEach((p, k) => {
        this.actors.push({
          p,
          r,
          a: a0 + (k / ring.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.3,
          ph: Math.random() * Math.PI * 2,
          w: 5 + Math.random() * 3,
          knock: { x: 0, z: 0 },
          pushT: 0,
          hitT: 0,
          arrived: false,
          opp: null,
          pose: null,
        });
      });
      if (i >= players.length) break;
    }
    // "our man": the red player nearest to the spot who isn't taking the free kick (a red card must not
    // take the taker away)
    const takerId = e.setPiece?.takerId;
    const reds = this.actors.filter((a) => a.p.team === 'red');
    this.me = reds.find((a) => a.p.id !== takerId) || reds[0];
    this.peacemaking = false;
    this.heat = T.HEAT_START;
    this.t = 0;
    this._bumpIn = 0.4;
    this._oppIn = 0;
    this.phase = 'gather';
    e.scuffleHold = true;
    e.input?.consumeActions?.(); // presses from before the scuffle don't count
    for (const a of this.actors) {
      a.p.hasBall = false;
      a.p.tackleTimer = 0;
      a.p.kickTimer = 0;
      a.p.stunTimer = 0;
    }
    this._camStart();
    this.hud.show({ input: e.input, isPlayStation: Boolean(e.getGamepadInfo?.()?.isPlayStation) });
    this.hud.setHeat(this.heat);
    this.audio?.playOoh?.();
  }

  _target(a) {
    const c = this.center;
    if (a === this.me && this.peacemaking && this.phase === 'brawl') {
      return { x: c.x + Math.cos(a.a) * 0.35, z: c.z + Math.sin(a.a) * 0.35 };
    }
    const spread = T.SPREAD_MAX * clamp(1 - this.heat / T.HEAT_START, 0, 1);
    const r = a.r + spread * (0.6 + a.r * 0.25);
    return { x: c.x + Math.cos(a.a) * r, z: c.z + Math.sin(a.a) * r };
  }

  _nearestOpp(a, maxD = Infinity) {
    let best = null;
    let bd = maxD;
    for (const b of this.actors) {
      if (b.p.team === a.p.team || b.p.sentOff) continue;
      const d = Math.hypot(b.p.pos.x - a.p.pos.x, b.p.pos.z - a.p.pos.z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  _step(dt) {
    const e = this.engine;
    this.t += dt;
    this.actors = this.actors.filter((a) => e.players.includes(a.p));

    // buttons (the engine leaves them alone while it holds the restart)
    const inp = e.input;
    if (inp?.pending && (this.phase === 'gather' || this.phase === 'brawl')) {
      const calm = Boolean(inp.pending.passPressed);
      const shove = Boolean(inp.pending.shootPressed);
      inp.consumeActions();
      if (shove) this._startShove();
      else if (calm) this._calm();
    } else {
      inp?.consumeActions?.();
    }
    if (this.phase === 'idle') return;

    if (this.phase === 'gather' || this.phase === 'brawl') {
      if (this.phase === 'brawl') this.heat += T.HEAT_RATE * dt;
      this.hud.setHeat(this.heat);
      if (this.heat <= 0) return this._end('calm');
      if (this.heat >= 1 || this.t > T.MAX_SEC) return this._end('ref');
    }
    if (this.phase === 'shove') {
      this._stepShove(dt);
      if (this.phase === 'idle') return;
    }

    // who faces whom (re-picked a few times a second)
    this._oppIn -= dt;
    if (this._oppIn <= 0) {
      this._oppIn = 0.35;
      for (const a of this.actors) a.opp = this._nearestOpp(a);
    }

    // random pushes inside the pack, more of them when it's hot
    if (this.phase === 'brawl') {
      this._bumpIn -= dt;
      if (this._bumpIn <= 0) {
        const [lo, hi] = T.BUMP_EVERY;
        this._bumpIn = hi - (hi - lo) * clamp(this.heat, 0, 1) + Math.random() * 0.2;
        const pool = this.actors.filter((a) => a.arrived && a !== this.me && a.opp);
        const a = pool[Math.floor(Math.random() * pool.length)];
        const b = a?.opp;
        if (a && b && Math.hypot(b.p.pos.x - a.p.pos.x, b.p.pos.z - a.p.pos.z) < 2.2 && !(b === this.me && this.peacemaking)) {
          const dx = b.p.pos.x - a.p.pos.x;
          const dz = b.p.pos.z - a.p.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          const k = T.BUMP_KNOCK * (0.6 + this.heat * 0.6);
          b.knock.x += (dx / d) * k;
          b.knock.z += (dz / d) * k;
          a.pushT = 0.32;
          b.hitT = 0.38;
        }
      }
    }

    let allIn = true;
    for (const a of this.actors) {
      const p = a.p;
      const shoving = this.phase === 'shove' && (a === this.me || a === this._victim);
      a.pushT = Math.max(0, a.pushT - dt);
      a.hitT = Math.max(0, a.hitT - dt);
      const kd = Math.exp(-5 * dt);
      a.knock.x *= kd;
      a.knock.z *= kd;
      if (shoving) continue; // driven by _stepShove

      const tgt = this._target(a);
      let ox = 0;
      let oz = 0;
      if (a.arrived && a.opp && !(a === this.me && this.peacemaking)) {
        const dx = a.opp.p.pos.x - p.pos.x;
        const dz = a.opp.p.pos.z - p.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        const s = Math.sin(this.t * a.w + a.ph) * T.JOSTLE * (0.5 + this.heat);
        ox = (dx / d) * s;
        oz = (dz / d) * s;
      }
      const gx = tgt.x + ox + a.knock.x;
      const gz = tgt.z + oz + a.knock.z;
      const dx = gx - p.pos.x;
      const dz = gz - p.pos.z;
      const d = Math.hypot(dx, dz);
      const speed = a.arrived ? 4.2 : T.RUN_SPEED * (0.85 + ((a.ph * 7) % 1) * 0.3);
      const stepLen = Math.min(d, speed * dt);
      const px = p.pos.x;
      const pz = p.pos.z;
      if (d > 1e-4) {
        p.pos.x += (dx / d) * stepLen;
        p.pos.z += (dz / d) * stepLen;
      }
      p.vel.x = (p.pos.x - px) / dt;
      p.vel.z = (p.pos.z - pz) / dt;
      p.speed = Math.hypot(p.vel.x, p.vel.z);
      if (!a.arrived) {
        if (d < 0.4) this._arrive(a);
        else allIn = false;
        if (p.speed > 0.3) p.yaw = lerpAngle(p.yaw, yawFromDir(p.vel.x, p.vel.z, p.yaw), 1 - Math.exp(-12 * dt));
        p.animState = p.speed > 7 ? 'sprint' : 'run';
      } else {
        // face the man you are squaring up to (the peacemaker: the middle of the pack)
        const f = a === this.me && this.peacemaking ? null : a.opp?.p;
        const fx = f ? f.pos.x - p.pos.x : this.center.x - p.pos.x;
        const fz = f ? f.pos.z - p.pos.z : this.center.z - p.pos.z;
        p.yaw = lerpAngle(p.yaw, yawFromDir(fx, fz, p.yaw), 1 - Math.exp(-9 * dt));
        p.animState = 'idle';
        p.speed = Math.min(p.speed, 0.3); // the legs come from the pose, not the run cycle
      }
    }
    if (this.phase === 'gather' && (allIn || this.t >= T.GATHER_MAX)) {
      for (const a of this.actors) if (!a.arrived) this._arrive(a);
      this.phase = 'brawl';
    }
  }

  _arrive(a) {
    a.arrived = true;
    const v = this.world?.playerById?.get(a.p.id);
    if (!v) return;
    a.visual = v;
    a.pose = (vv) => this._pose(a, vv);
    v.poseOverride = a.pose;
  }

  // -------------------------------------------------------------------------------------------------
  // USPOKÓJ / ODEPCHNIJ
  // -------------------------------------------------------------------------------------------------

  _calm() {
    if (this.phase !== 'gather' && this.phase !== 'brawl') return;
    this.heat = Math.max(0, this.heat - T.CALM_STEP);
    this.peacemaking = true;
    this.hud.pulse('calm');
    this.hud.setHeat(this.heat);
  }

  _startShove() {
    if (this.phase !== 'gather' && this.phase !== 'brawl') return;
    const me = this.me;
    if (!me) return;
    if (!me.arrived) this._arrive(me);
    const v = this._nearestOpp(me);
    if (!v) return;
    if (!v.arrived) this._arrive(v);
    this._victim = v;
    this.phase = 'shove';
    this._shoveT = 0;
    this._shoveHit = false;
    this.peacemaking = false;
    this.hud.pulse('shove');
    this.hud.lock('shove');
  }

  _stepShove(dt) {
    const me = this.me;
    const vic = this._victim;
    this._shoveT += dt;
    const t = this._shoveT;
    if (!me || !vic || !this.engine.players.includes(me.p)) {
      this._end('calm');
      return;
    }
    const p = me.p;
    const q = vic.p;
    const dx = q.pos.x - p.pos.x;
    const dz = q.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    if (!this._shoveHit) {
      // step in to arm's length, arms back
      const want = 0.85;
      const move = Math.min(Math.max(0, d - want), 6 * dt);
      p.pos.x += ux * move;
      p.pos.z += uz * move;
      p.vel.x = (ux * move) / dt;
      p.vel.z = (uz * move) / dt;
      p.yaw = lerpAngle(p.yaw, yawFromDir(dx, dz, p.yaw), 1 - Math.exp(-16 * dt));
      q.yaw = lerpAngle(q.yaw, yawFromDir(-dx, -dz, q.yaw), 1 - Math.exp(-10 * dt));
      if (t >= T.SHOVE_RUN_SEC) {
        this._shoveHit = true;
        this._shoveDir = { x: ux, z: uz };
        this._shoveFrom = { x: q.pos.x, z: q.pos.z };
        me.pushT = 0.45;
        vic.hitT = 0.9;
        this.audio?.playBrickCrunch?.(0.55);
        this.audio?.playOoh?.();
      }
      return;
    }
    // the rival flies back and stumbles; ours stands over him
    const u = clamp((t - T.SHOVE_RUN_SEC) / 0.38, 0, 1);
    const ease = 1 - (1 - u) * (1 - u);
    q.pos.x = this._shoveFrom.x + this._shoveDir.x * T.SHOVE_KNOCK * ease;
    q.pos.z = this._shoveFrom.z + this._shoveDir.z * T.SHOVE_KNOCK * ease;
    q.vel.x = 0;
    q.vel.z = 0;
    q.speed = 0;
    p.vel.x = 0;
    p.vel.z = 0;
    p.speed = 0;
    if (t >= T.SHOVE_SEC) this._end('shove');
  }

  // -------------------------------------------------------------------------------------------------
  // Poses (visual.poseOverride: runs after the procedural animation)
  // -------------------------------------------------------------------------------------------------

  _pose(a, v) {
    if (this.phase === 'idle') return;
    const s = Math.sin(this.t * a.w + a.ph);
    const heat = clamp(this.heat, 0, 1);
    const o = { legL: 0.16 * s, legR: -0.16 * s, armL: 0, armR: 0, spreadL: 0, spreadR: 0, twist: 0, pitch: 0, roll: 0, lift: 0 };
    if (a === this.me && this.peacemaking && this.phase !== 'shove') {
      // arms wide: "easy, easy"
      const wave = Math.sin(this.t * 7) * 0.18;
      o.armL = -0.5 + wave;
      o.armR = -0.5 - wave;
      o.spreadL = 1.25;
      o.spreadR = -1.25;
      o.legL = 0.05 * s;
      o.legR = -0.05 * s;
    } else {
      // squaring up: chest out, arms half up and waving
      o.armL = -0.75 - 0.35 * heat + 0.25 * s;
      o.armR = -0.75 - 0.35 * heat - 0.25 * s;
      o.spreadL = 0.28;
      o.spreadR = -0.28;
      o.pitch = -0.06 + 0.05 * s;
    }
    if (a.pushT > 0) {
      const k = Math.min(1, a.pushT / 0.2);
      o.armL = -1.55 * k + o.armL * (1 - k);
      o.armR = -1.55 * k + o.armR * (1 - k);
      o.spreadL = 0.12;
      o.spreadR = -0.12;
      o.pitch = 0.24 * k;
      o.legL = 0.45 * k;
      o.legR = -0.2 * k;
    }
    if (a.hitT > 0) {
      const big = this.phase === 'shove' && a === this._victim;
      const k = Math.min(1, a.hitT / 0.25);
      o.pitch = (big ? -0.55 : -0.28) * k;
      o.armL = -1.1 * k;
      o.armR = -1.1 * k;
      o.spreadL = 0.8 * k;
      o.spreadR = -0.8 * k;
      o.legL = (big ? -0.5 : -0.25) * k;
      o.legR = (big ? 0.35 : 0.2) * k;
      o.lift = big ? -0.08 * k : 0;
    }
    applyLimbs(v, o);
  }

  // -------------------------------------------------------------------------------------------------
  // End
  // -------------------------------------------------------------------------------------------------

  _end(outcome) {
    const e = this.engine;
    const takerId = e.setPiece?.takerId;
    this.audio?.playWhistle?.('short');
    if (outcome === 'shove') {
      const p = this.me?.p;
      if (p && e.players.includes(p)) {
        const booking = bookPlayer(e, p, 'yellow', 'scuffle');
        this.onShield?.();
        this.onToast?.(booking?.card === 'red' ? 'Druga żółta! Czerwona kartka' : 'Kartka, ale +1 Super odbiór', 2400);
      }
    } else if (outcome === 'ref') {
      // one of each side: whoever is in the thick of it, never a player already booked or the taker
      const c = this.center;
      const byCenter = (a, b) =>
        Math.hypot(a.p.pos.x - c.x, a.p.pos.z - c.z) - Math.hypot(b.p.pos.x - c.x, b.p.pos.z - c.z);
      const pool = this.actors.filter((a) => e.players.includes(a.p) && !(a.p.yellowCards > 0) && a.p.id !== takerId).sort(byCenter);
      let booked = 0;
      for (const team of ['red', 'blue']) {
        const a = pool.find((x) => x.p.team === team);
        if (a) {
          bookPlayer(e, a.p, 'yellow', 'scuffle');
          booked += 1;
        }
      }
      this.onToast?.(booked ? 'Sędzia stracił cierpliwość: kartki dla obu stron' : 'Sędzia rozdziela zawodników', 2400);
    } else {
      this.onToast?.('Spokój! Gramy dalej', 1800);
    }
    this.hud.result(outcome);
    this._release();
    this._lastClock = e.clockSec || 0;
  }

  _release() {
    const e = this.engine;
    for (const a of this.actors) {
      if (a.visual && a.visual.poseOverride === a.pose) a.visual.poseOverride = null;
      a.p.vel.x = 0;
      a.p.vel.z = 0;
      a.p.speed = 0;
      a.p.animState = 'idle';
    }
    this.actors = [];
    this.me = null;
    this._victim = null;
    this._camRelease();
    if (e.scuffleHold) {
      e.scuffleHold = false;
      releaseSetPieceHold(e);
    }
    this.phase = 'idle';
  }

  cancel() {
    if (this.phase === 'idle') return;
    this._release();
    this.hud.hide();
  }

  dispose() {
    this.cancel();
    this.hud.dispose();
    if (window.__scuffle === this) delete window.__scuffle;
  }
}
