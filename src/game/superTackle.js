// SUPER ODBIÓR — Opcja A ("Atak ładuje Obronę"):
//   - 3 cyan shields on the player card, charged by positive attacking play:
//       * 3 consecutive completed Red passes forward (each gains PASS_GAIN m) -> +1 shield (streak resets on
//         turnover; a pass to or from the keeper starts it over)
//       * Blue keeps the ball for DEF_CHAIN completed passes in a row -> +1 shield (the defence charges too)
//       * nothing charges for RECHARGE_LOCK_SEC after a SUPER ODBIÓR; the shields start from zero each half
//       (the same rules as online: server/superDirector.js)
//       * Red skill move that beats or challenges a nearby opponent -> +1 shield (2.2 s cooldown)
//       * Red shot on goal (power >= 0.35) -> +1 shield (2.0 s cooldown)
//   - Readiness signal: when 3 shields are full AND the controlled Red outfielder is within
//     TRIGGER_RANGE (6.8 m) of the Blue ball carrier, a cyan shield aura pulses at his feet,
//     a top HUD callout appears, and mobile Odbiór/Wślizg buttons glow cyan.
//   - Execution (press D / Space / A / Pad X or B / Touch Odbiór or Wślizg):
//     brief snappy slow-mo lunge -> guaranteed 100% clean ball steal (zero foul/card!) ->
//     brick shockwave + "SUPER ODBIÓR!" flag + instant ball control + 2.4 s counter-attack sprint boost
//     (and awards +1 Super Shot star via the standard tackle event!).
//   - AMP FUTBOL: the same charge and steal, but standing (no slide tackles): he hooks the ball off on his
//     crutches and the man robbed stays on his.
import { yawFromDir } from './ai.js';
import { SuperShotAudio } from './superShotAudio.js';
import { SuperTackleHud } from '../ui/superTackleHud.js';

export const SUPER_TACKLE_TUNING = Object.freeze({
  SHIELDS: 3,
  PASS_COMBO: 3,
  PASS_GAIN: 3, // m towards the rival goal for a pass to count in the streak
  DEF_CHAIN: 6, // Blue completed passes in a row -> +1 shield
  RECHARGE_LOCK_SEC: 15, // after a SUPER ODBIÓR no shields charge
  TRIGGER_RANGE: 6.8,
  SKILL_OPP_DIST: 7.8,
  SKILL_COOLDOWN: 2.2,
  SHOT_COOLDOWN: 2.0,
  LUNGE_SEC: 0.28, // snappy slow-motion approach to the ball
  LUNGE_TIME_SCALE: 0.26,
  IMPACT_SEC: 0.14, // dramatic hit-stop freeze on steal
  IMPACT_TIME_SCALE: 0.04,
  BURST_SEC: 0.34, // smooth ramp back to 1.0x as counter-attack launches
  COUNTER_BOOST_SEC: 2.4,
  CARRIER_STUN_SEC: 1.25,
});

const T = SUPER_TACKLE_TUNING;

export class SuperTackle {
  constructor({ engine, world, audio = null, isBusy = null, onToast = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.sfx = new SuperShotAudio(audio);
    this.isBusy = isBusy;
    this.onToast = onToast;
    this.hud = new SuperTackleHud({ maxShields: T.SHIELDS, passCombo: T.PASS_COMBO });

    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = null;
    }
    this.debugFill = params?.get('supertackle') === 'fill';

    this.shields = this.debugFill ? T.SHIELDS : 0;
    this.passStreak = 0;
    this._blueChain = 0;
    this._lockUntil = -99;
    this._prevOwnerId = null;
    this._prevOwnerTeam = null;
    this._prevOwnerX = 0;
    this._lastSkillAward = -99;
    this._lastShotAward = -99;
    this._clock = 0;

    this.phase = 'idle'; // 'idle' | 'lunge' | 'impact' | 'burst'
    this.t = 0;
    this.timeScale = 1;
    this.tackler = null;
    this.carrier = null;
    this._startPos = { x: 0, z: 0 };

    engine.onSuperTackle = (active, owner) => this.tryEngage(active, owner);
    this.hud.setShields(this.shields, this.shields >= T.SHIELDS, this.passStreak);
    this.world.superTackleReady = false;

    if (params?.get('debug') === '1') window.__superTackle = this;
  }

  get active() {
    return this.phase !== 'idle';
  }

  resetMatch() {
    this.cancel();
    this.shields = this.debugFill ? T.SHIELDS : 0;
    this.passStreak = 0;
    this._blueChain = 0;
    this._lockUntil = -99;
    this._prevOwnerId = null;
    this._prevOwnerTeam = null;
    this._lastSkillAward = -99;
    this._lastShotAward = -99;
    this.hud.setShields(this.shields, this.shields >= T.SHIELDS, this.passStreak);
  }

  /** Debug helper (?debug=1) */
  fill() {
    this.shields = T.SHIELDS;
    this.passStreak = 0;
    this.hud.setShields(this.shields, true, 0);
    return this.status();
  }

  status() {
    return {
      phase: this.phase,
      shields: this.shields,
      passStreak: this.passStreak,
      ready: Boolean(this.world?.superTackleReady),
      timeScale: this.timeScale,
    };
  }

  /** +1 shield from outside the attack combo (scuffle.js: ODEPCHNIJ). */
  awardShield(reason = '') {
    if (this.phase !== 'idle') return;
    this._award(reason);
  }

  _award(reason = '') {
    if (this.shields >= T.SHIELDS) return;
    if (this._clock < this._lockUntil) return; // just used the SUPER ODBIÓR
    this.shields = Math.min(T.SHIELDS, this.shields + 1);
    if (this.shields >= T.SHIELDS) {
      this.passStreak = 0;
      this.sfx.whoosh(0.45, { from: 480, to: 3800, vol: 0.1 });
    }
    this.hud.setShields(this.shields, this.shields >= T.SHIELDS, this.passStreak);
    void reason;
  }

  handleEvent(evt) {
    if (!evt) return;
    // a new half: the charge does not carry over the break
    if (evt.type === 'halftime') {
      this.shields = this.debugFill ? T.SHIELDS : 0;
      this.passStreak = 0;
      this._blueChain = 0;
      this._lockUntil = -99;
      this.hud.setShields(this.shields, this.shields >= T.SHIELDS, this.passStreak);
      return;
    }
    if (this.phase !== 'idle') return;
    if (evt.team !== 'red') return;
    if (evt.type === 'skill_move') {
      if (this._clock - this._lastSkillAward < T.SKILL_COOLDOWN) return;
      const e = this.engine;
      const p = e.players.find((x) => x.id === evt.playerId);
      const nearOpp =
        Boolean(evt.beatId) ||
        (p &&
          e.players.some(
            (o) => o.team === 'blue' && !o.isGK && Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) <= T.SKILL_OPP_DIST
          ));
      if (nearOpp) {
        this._lastSkillAward = this._clock;
        this._award('skill');
      }
      return;
    }
    if (evt.type === 'shot' && (evt.power ?? 0) >= 0.35) {
      if (this._clock - this._lastShotAward < T.SHOT_COOLDOWN) return;
      this._lastShotAward = this._clock;
      this._award('shot');
    }
  }

  _trackAttackCombo(state) {
    if (state?.phase !== 'playing') {
      this._prevOwnerId = null;
      this._prevOwnerTeam = null;
      this.passStreak = 0;
      this._blueChain = 0;
      return;
    }
    const e = this.engine;
    const owner = e.ball?.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
    if (!owner) return;
    if (owner.id === this._prevOwnerId) {
      this._prevOwnerX = owner.pos.x; // where the pass leaves from
      return;
    }
    const passed = this._prevOwnerTeam === owner.team && this._prevOwnerId;

    if (owner.team === 'red') {
      this._blueChain = 0;
      if (!passed) this.passStreak = 0;
      else if (owner.isGK || e.players.find((p) => p.id === this._prevOwnerId)?.isGK) this.passStreak = 0;
      else if ((owner.pos.x - this._prevOwnerX) * (e.sidesSwapped ? -1 : 1) >= T.PASS_GAIN) {
        this.passStreak += 1;
        if (this.passStreak >= T.PASS_COMBO) {
          this.passStreak = 0;
          this._award('pass_combo');
        }
      }
    } else {
      // Blue has it: the attack's streak is over, and a long spell of Blue passing charges the defence
      this.passStreak = 0;
      this._blueChain = passed ? this._blueChain + 1 : 0;
      if (this._blueChain > 0 && this._blueChain % T.DEF_CHAIN === 0) this._award('def_chain');
    }
    this._prevOwnerId = owner.id;
    this._prevOwnerTeam = owner.team;
    this._prevOwnerX = owner.pos.x;
  }

  _findEligibleTarget(state) {
    if (this.shields < T.SHIELDS || this.phase !== 'idle' || state?.phase !== 'playing') return null;
    if (this.isBusy?.()) return null;
    const e = this.engine;
    const active = e.players.find((p) => p.id === e.controlledId);
    if (!active || active.team !== 'red' || active.isGK || active.hasBall || active.stunTimer > 0) return null;
    const carrier = e.ball?.ownerId ? e.players.find((p) => p.id === e.ball.ownerId) : null;
    if (!carrier || carrier.team !== 'blue' || carrier.isGK) return null;
    if (Math.hypot(carrier.pos.x - active.pos.x, carrier.pos.z - active.pos.z) > T.TRIGGER_RANGE) return null;
    return { active, carrier };
  }

  tryEngage(active, owner) {
    if (this.phase !== 'idle' || this.shields < T.SHIELDS) return false;
    if (this.isBusy?.()) return false;
    const e = this.engine;
    if (e.phase !== 'playing') return false;
    if (!active || active.team !== 'red' || active.isGK || active.hasBall || active.stunTimer > 0) return false;
    if (!owner || owner.team !== 'blue' || owner.isGK) return false;
    const dist = Math.hypot(owner.pos.x - active.pos.x, owner.pos.z - active.pos.z);
    if (dist > T.TRIGGER_RANGE) return false;

    this.shields = 0;
    this.passStreak = 0;
    this._lockUntil = this._clock + T.RECHARGE_LOCK_SEC;
    this.phase = 'lunge';
    this.t = 0;
    this.timeScale = T.LUNGE_TIME_SCALE;
    this.tackler = active;
    this.carrier = owner;
    this._startPos = { x: active.pos.x, z: active.pos.z };

    // Clear readiness banners & lock user input briefly during the lunge
    this.world.superTackleReady = false;
    this.hud.setShields(0, false, 0);
    this.hud.setInZone(false);
    this.hud.setSpeedLines(true);

    e.userControlLock = true;
    // Keep the carrier from passing/shooting or being tackled by an AI teammate during the 0.07 s sim lunge
    owner.stunTimer = Math.max(owner.stunTimer || 0, 0.22);
    owner.stealImmuneTimer = Math.max(owner.stealImmuneTimer || 0, 0.28);
    const dx = owner.pos.x - active.pos.x;
    const dz = owner.pos.z - active.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    active.yaw = yawFromDir(dx / l, dz / l, active.yaw);
    active.tackleKind = e.amp ? 'poke' : 'slide'; // (AMP FUTBOL: a standing steal)
    owner.noFall = Boolean(e.amp);
    active.tackleTimer = 0.65;
    active.tackleCooldown = 0.7;
    active.animState = 'tackle';

    this.world.postfx?.setGrade?.({ saturation: 1.15, tint: [0.92, 1.04, 1.14] }, { rate: 8 });
    this.sfx.whoosh(0.32, { from: 260, to: 2200, vol: 0.18 });
    this.audio?.playTackle?.(true);
    return true;
  }

  _executeImpact() {
    const e = this.engine;
    const p = this.tackler;
    const c = this.carrier;
    if (!p || !c) {
      this._finish();
      return;
    }

    const bx = e.ball.pos.x;
    const bz = e.ball.pos.z;
    const dx = c.pos.x - p.pos.x;
    const dz = c.pos.z - p.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    const nx = dx / l;
    const nz = dz / l;

    // Guaranteed 100% clean ball steal (zero foul/card!) + dramatic counter-attack spring
    c.hasBall = false;
    c.stealImmuneTimer = 0;
    c.stunTimer = T.CARRIER_STUN_SEC;
    c.vel.x = nx * 6.5;
    c.vel.z = nz * 6.5;
    c.animState = 'idle';

    p.tackleTimer = 0.14;
    p.vel.x = nx * 5.2;
    p.vel.z = nz * 5.2;
    p.stamina = 1.0;
    p.sprintExhausted = false;
    p.stealImmuneTimer = 1.35;
    p.pressGuardTimer = 0.9;
    p.superCounterBoost = T.COUNTER_BOOST_SEC;

    e._giveBallTo(p);
    e.rumble?.({ duration: 240, strong: 0.85, weak: 0.95 });

    // Emit standard tackle event -> brick shockwave + crowd + awards +1 Super Shot star!
    e._emitEvent?.({
      type: 'tackle',
      team: 'red',
      success: true,
      superTackle: true,
      slide: !e.amp,
      tackleKind: e.amp ? 'poke' : 'slide',
      playerId: p.id,
      fromId: c.id,
      pos: { x: bx, y: 0.35, z: bz },
      human: true,
    });

    this.world.triggerCrowdExcitement?.(0.95);
    this.world.cameraController?.addShake?.(0.38);
    this.world.postfx?.pulse?.('hit', 0.9);
    this.world.triggerPlayerExpression?.(p.id, 'joy', 1.35);
    this.world.triggerPlayerExpression?.(c.id, 'wince', 1.25);
    this.hud.showImpact(p.data?.surname || p.data?.display || '');
    this.sfx.impact?.(0.85);
  }

  preUpdate(dt) {
    if (this.phase === 'idle') return 1;
    return this.timeScale;
  }

  update(state, dt) {
    const d = Math.min(Math.max(dt || 0, 0), 0.05);
    const paused = Boolean(state?.paused);
    if (!paused) this._clock += d;

    if (this.phase === 'idle') {
      if (!paused) this._trackAttackCombo(state);
      const hit = this._findEligibleTarget(state);
      const ready = Boolean(hit);
      this.world.superTackleReady = ready;
      this.hud.setShields(this.shields, this.shields >= T.SHIELDS, this.passStreak);
      const info = ready ? this.engine.getGamepadInfo?.() : null;
      this.hud.setInZone(
        ready,
        this.engine.input?.lastInputSource || 'keyboard',
        Boolean(info?.isPlayStation)
      );
      return;
    }

    if (paused) return;

    // Abort cleanly if match phase leaves playing (goal, whistle, set piece)
    if (state?.phase !== 'playing') {
      this.cancel();
      return;
    }

    this.t += d;
    if (this.phase === 'lunge') {
      const p = this.tackler;
      const c = this.carrier;
      if (!p || !c || !c.hasBall) {
        this._finish();
        return;
      }
      // Glide smoothly into perfect contact position right beside the ball
      const u = Math.min(1, this.t / T.LUNGE_SEC);
      const ease = 1 - Math.pow(1 - u, 2.2);
      const bx = this.engine.ball.pos.x;
      const bz = this.engine.ball.pos.z;
      const dx = bx - this._startPos.x;
      const dz = bz - this._startPos.z;
      const l = Math.hypot(dx, dz) || 1;
      const stop = Math.min(0.9, l * 0.35);
      const tx = bx - (dx / l) * stop;
      const tz = bz - (dz / l) * stop;
      p.pos.x = this._startPos.x + (tx - this._startPos.x) * ease;
      p.pos.z = this._startPos.z + (tz - this._startPos.z) * ease;
      p.yaw = yawFromDir(dx / l, dz / l, p.yaw);
      p.animState = 'tackle';
      p.tackleTimer = Math.max(0.25, p.tackleTimer);

      if (u >= 1) {
        this.phase = 'impact';
        this.t = 0;
        this.timeScale = T.IMPACT_TIME_SCALE;
        this._executeImpact();
      }
      return;
    }

    if (this.phase === 'impact') {
      if (this.t >= T.IMPACT_SEC) {
        this.phase = 'burst';
        this.t = 0;
        this.engine.userControlLock = false;
        this.world.postfx?.setGrade?.(null, { rate: 5 });
      }
      return;
    }

    if (this.phase === 'burst') {
      const u = Math.min(1, this.t / T.BURST_SEC);
      this.timeScale = T.IMPACT_TIME_SCALE + (1 - T.IMPACT_TIME_SCALE) * u * u;
      if (u >= 1) this._finish();
    }
  }

  _finish() {
    this.phase = 'idle';
    this.t = 0;
    this.timeScale = 1;
    if (this.carrier) this.carrier.noFall = false;
    this.tackler = null;
    this.carrier = null;
    this.engine.userControlLock = false;
    this.world.postfx?.setGrade?.(null, { rate: 6 });
    if (this.debugFill) this.shields = T.SHIELDS;
  }

  cancel() {
    this.world.superTackleReady = false;
    this.hud.reset();
    if (this.phase === 'idle') return;
    this.sfx.release();
    this._finish();
  }

  dispose() {
    this.cancel();
    if (this.engine.onSuperTackle) this.engine.onSuperTackle = null;
    this.hud.dispose();
    this.sfx.dispose();
    if (window.__superTackle === this) delete window.__superTackle;
  }
}
