// ZWARCIE — the post-foul scuffle, engine side only (no THREE, no DOM). Shared by:
//   - scuffle.js            offline: our side is red; HUD, camera and poses on top of this;
//   - server/scuffleDirector.js  online: both sides are human, both get the choice.
//
// After a hard foul (a card, or a fast slide from behind) both teams' outfielders rush to the spot and
// start shoving each other. The restart waits (engine.scuffleHold -> setPieces.holdSetPiece) while each
// human side picks:
//   USPOKÓJ   — mash it: every press cools the heat and that side's man steps in between them with his
//               arms out; at zero everybody walks away, no cards (online both players' presses count);
//   ODEPCHNIJ — that side's man shoves a rival over: a yellow card for him (a second yellow = red), but
//               +1 SUPER ODBIÓR shield. The first shove ends the choice.
// Doing nothing: the heat boils over and the referee books one player of each side.
import { PITCH } from './constants.js';
import { yawFromDir, lerpAngle } from './ai.js';
import { bookPlayer } from './fouls.js';
import { releaseSetPieceHold } from './setPieces.js';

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
const TEAMS = ['red', 'blue'];

/**
 * Limbs of one man in the pack. x: { t, heat, ph, w, peace (arms out, "easy, easy"), pushT, hitT,
 * big (the shoved one) }. Same channels as superShotVariants.applyLimbs.
 */
export function scuffleLimbs(x) {
  const s = Math.sin(x.t * x.w + x.ph);
  const heat = clamp(x.heat, 0, 1);
  const o = { legL: 0.16 * s, legR: -0.16 * s, armL: 0, armR: 0, spreadL: 0, spreadR: 0, twist: 0, pitch: 0, roll: 0, lift: 0 };
  if (x.peace) {
    const wave = Math.sin(x.t * 7) * 0.18;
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
  if (x.pushT > 0) {
    const k = Math.min(1, x.pushT / 0.2);
    o.armL = -1.55 * k + o.armL * (1 - k);
    o.armR = -1.55 * k + o.armR * (1 - k);
    o.spreadL = 0.12;
    o.spreadR = -0.12;
    o.pitch = 0.24 * k;
    o.legL = 0.45 * k;
    o.legR = -0.2 * k;
  }
  if (x.hitT > 0) {
    const k = Math.min(1, x.hitT / 0.25);
    o.pitch = (x.big ? -0.55 : -0.28) * k;
    o.armL = -1.1 * k;
    o.armR = -1.1 * k;
    o.spreadL = 0.8 * k;
    o.spreadR = -0.8 * k;
    o.legL = (x.big ? -0.5 : -0.25) * k;
    o.legR = (x.big ? 0.35 : 0.2) * k;
    o.lift = x.big ? -0.08 * k : 0;
  }
  return o;
}

export class ScuffleCore {
  /**
   * @param {object} o
   * @param {import('./matchEngine.js').MatchEngine} o.engine
   * @param {string[]} [o.humans]  sides that get the choice (offline ['red'], online ['red', 'blue'])
   * @param {boolean} [o.always]  every foul starts one, no cooldown (testing)
   * @param {object} [o.hooks]  onStart(), onArrive(actor), onCalm(team), onShove(team), onShoveHit(team),
   *   onEnd({ outcome, team, booking, booked }), onRelease()
   */
  constructor({ engine, humans = ['red'], always = false, hooks = {} } = {}) {
    this.engine = engine;
    this.humans = humans;
    this.always = always;
    this.hooks = hooks;
    this.phase = 'idle'; // 'idle' | 'armed' | 'gather' | 'brawl' | 'shove'
    this.t = 0;
    this.heat = 0;
    this.actors = [];
    this.mes = {}; // team -> that side's actor (the peacemaker / the shover)
    this.peace = {}; // team -> stepped in to calm it
    this.shoverTeam = null;
    this.victim = null;
    this._lastClock = -1e9;
  }

  get active() {
    return this.phase !== 'idle' && this.phase !== 'armed';
  }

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

  /** A 'foul' event: arms the scuffle when it was a hard one. */
  handleEvent(evt) {
    if (!evt || evt.type !== 'foul' || this.phase !== 'idle') return false;
    const e = this.engine;
    if (e.shootout && !e.shootout.done) return false;
    if (e.varHold) return false; // the VAR reviews this one (varCore.js handles the foul first)
    const cooldown = (e.halfDurationSec || 180) * T.COOLDOWN_HALF_SHARE;
    if (!this.always && (e.clockSec || 0) - this._lastClock < cooldown) return false;
    if (!this.always && !this._isHard(evt)) return false;
    this.phase = 'armed';
    this.t = 0;
    this._wait = 0;
    this.center = {
      x: clamp(evt.pos?.x ?? 0, -PITCH.HALF_LENGTH + 3, PITCH.HALF_LENGTH - 3),
      z: clamp(evt.pos?.z ?? 0, -PITCH.HALF_WIDTH + 3, PITCH.HALF_WIDTH - 3),
    };
    this.foulerId = evt.playerId;
    this.victimId = evt.victimId;
    return true;
  }

  _isHard(evt) {
    if (evt.booking) return true;
    if (evt.slide && evt.fromBehind && (evt.speed ?? 0) >= T.HARD_SPEED) return Math.random() < T.HARD_SLIDE_P;
    if (evt.fromBehind || evt.kind === 'behind') return Math.random() < T.BEHIND_P;
    return false;
  }

  /**
   * Per real frame while armed: waits until busy() is false for startDelay, then starts (gives up after
   * MAX_WAIT). Returns true while still waiting.
   */
  tickArmed(dt, busy = false, startDelay = T.START_DELAY) {
    if (this.phase !== 'armed') return false;
    const e = this.engine;
    if (e.phase !== 'set_piece' || !e.setPiece) {
      this.cancel();
      return false;
    }
    this.t += dt;
    if (busy) {
      this._wait = 0;
      if (this.t > T.MAX_WAIT) this.cancel();
      return true;
    }
    this._wait += dt;
    if (this._wait >= startDelay) this.start();
    return this.phase === 'armed';
  }

  start() {
    const e = this.engine;
    const players = e.players.filter((p) => !p.isGK && !p.sentOff && !p.hidden);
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
        });
      });
      if (i >= players.length) break;
    }
    // each human side's man: the one nearest to the spot who isn't taking the free kick (a red card must
    // not take the taker away)
    const takerId = e.setPiece?.takerId;
    this.mes = {};
    this.peace = {};
    for (const team of this.humans) {
      const mine = this.actors.filter((a) => a.p.team === team);
      const me = mine.find((a) => a.p.id !== takerId) || mine[0] || null;
      if (me) this.mes[team] = me;
      this.peace[team] = false;
    }
    this.shoverTeam = null;
    this.victim = null;
    this.heat = T.HEAT_START;
    this.t = 0;
    this._bumpIn = 0.4;
    this._oppIn = 0;
    this.phase = 'gather';
    e.scuffleHold = true;
    for (const a of this.actors) {
      a.p.hasBall = false;
      a.p.tackleTimer = 0;
      a.p.kickTimer = 0;
      a.p.stunTimer = 0;
    }
    this.hooks.onStart?.();
  }

  // -------------------------------------------------------------------------------------------------
  // Per real frame while active (presses fed in by the wrapper through calm() / shove())
  // -------------------------------------------------------------------------------------------------

  _isMe(a) {
    for (const t in this.mes) if (this.mes[t] === a) return true;
    return false;
  }

  /** Arms out, stepping in between them (not while a shove plays). */
  isPeacemaker(a) {
    if (this.phase === 'shove') return false;
    for (const t in this.mes) if (this.mes[t] === a && this.peace[t]) return true;
    return false;
  }

  _target(a) {
    const c = this.center;
    if (this.phase === 'brawl' && this.isPeacemaker(a)) {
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

  step(dt) {
    if (!this.active) return;
    const e = this.engine;
    if (e.phase !== 'set_piece' || !e.setPiece) {
      this.cancel();
      return;
    }
    this.t += dt;
    this.actors = this.actors.filter((a) => e.players.includes(a.p));

    if (this.phase === 'gather' || this.phase === 'brawl') {
      if (this.phase === 'brawl') this.heat += T.HEAT_RATE * dt;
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
        const pool = this.actors.filter((a) => a.arrived && !this._isMe(a) && a.opp);
        const a = pool[Math.floor(Math.random() * pool.length)];
        const b = a?.opp;
        if (a && b && Math.hypot(b.p.pos.x - a.p.pos.x, b.p.pos.z - a.p.pos.z) < 2.2 && !this.isPeacemaker(b)) {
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

    const shover = this.shoverTeam ? this.mes[this.shoverTeam] : null;
    let allIn = true;
    for (const a of this.actors) {
      const p = a.p;
      const shoving = this.phase === 'shove' && (a === shover || a === this.victim);
      a.pushT = Math.max(0, a.pushT - dt);
      a.hitT = Math.max(0, a.hitT - dt);
      const kd = Math.exp(-5 * dt);
      a.knock.x *= kd;
      a.knock.z *= kd;
      if (shoving) continue; // driven by _stepShove

      const peace = this.isPeacemaker(a);
      const tgt = this._target(a);
      let ox = 0;
      let oz = 0;
      if (a.arrived && a.opp && !peace) {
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
        const f = peace ? null : a.opp?.p;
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
    this.hooks.onArrive?.(a);
  }

  // -------------------------------------------------------------------------------------------------
  // USPOKÓJ / ODEPCHNIJ
  // -------------------------------------------------------------------------------------------------

  calm(team) {
    if (!this.choosing || !this.mes[team]) return false;
    this.heat = Math.max(0, this.heat - T.CALM_STEP);
    this.peace[team] = true;
    this.hooks.onCalm?.(team);
    return true;
  }

  shove(team) {
    if (!this.choosing) return false;
    const me = this.mes[team];
    if (!me) return false;
    if (!me.arrived) this._arrive(me);
    const v = this._nearestOpp(me);
    if (!v) return false;
    if (!v.arrived) this._arrive(v);
    this.victim = v;
    this.shoverTeam = team;
    this.phase = 'shove';
    this._shoveT = 0;
    this._shoveHit = false;
    for (const t in this.peace) this.peace[t] = false;
    this.hooks.onShove?.(team);
    return true;
  }

  _stepShove(dt) {
    const me = this.mes[this.shoverTeam];
    const vic = this.victim;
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
        this.hooks.onShoveHit?.(this.shoverTeam);
      }
      return;
    }
    // the rival flies back and stumbles; the shover stands over him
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

  /** Limbs for one actor right now (offline poses; online the clients rebuild them from snapshot()). */
  limbs(a) {
    return scuffleLimbs({
      t: this.t,
      heat: this.heat,
      ph: a.ph,
      w: a.w,
      peace: this.isPeacemaker(a),
      pushT: a.pushT,
      hitT: a.hitT,
      big: this.phase === 'shove' && a === this.victim,
    });
  }

  // -------------------------------------------------------------------------------------------------
  // End
  // -------------------------------------------------------------------------------------------------

  _end(outcome) {
    const e = this.engine;
    const takerId = e.setPiece?.takerId;
    const info = { outcome, team: null, booking: null, booked: 0 };
    if (outcome === 'shove') {
      const team = this.shoverTeam;
      const p = this.mes[team]?.p;
      info.team = team;
      if (p && e.players.includes(p)) {
        info.booking = bookPlayer(e, p, 'yellow', 'scuffle');
        info.playerId = p.id;
      }
    } else if (outcome === 'ref') {
      // one of each side: whoever is in the thick of it, never a player already booked or the taker
      const c = this.center;
      const byCenter = (a, b) =>
        Math.hypot(a.p.pos.x - c.x, a.p.pos.z - c.z) - Math.hypot(b.p.pos.x - c.x, b.p.pos.z - c.z);
      const pool = this.actors.filter((a) => e.players.includes(a.p) && !(a.p.yellowCards > 0) && a.p.id !== takerId).sort(byCenter);
      for (const team of TEAMS) {
        const a = pool.find((x) => x.p.team === team);
        if (a) {
          bookPlayer(e, a.p, 'yellow', 'scuffle');
          info.booked += 1;
        }
      }
    }
    this._release();
    this._lastClock = e.clockSec || 0;
    this.hooks.onEnd?.(info);
  }

  _release() {
    const e = this.engine;
    for (const a of this.actors) {
      a.p.vel.x = 0;
      a.p.vel.z = 0;
      a.p.speed = 0;
      a.p.animState = 'idle';
    }
    this.actors = [];
    this.mes = {};
    this.peace = {};
    this.shoverTeam = null;
    this.victim = null;
    if (e.scuffleHold) {
      e.scuffleHold = false;
      releaseSetPieceHold(e);
    }
    this.phase = 'idle';
    this.hooks.onRelease?.();
  }

  cancel() {
    if (this.phase === 'idle') return;
    this._release();
  }

  /** Plain data for the clients (server/room.js compactState -> net/onlineScuffle.js). */
  snapshot() {
    if (!this.active) return null;
    const r2 = (v) => Math.round(v * 100) / 100;
    const mes = {};
    for (const t in this.mes) mes[t] = this.mes[t]?.p.id ?? null;
    return {
      phase: this.phase,
      heat: r2(this.heat),
      center: { x: r2(this.center.x), z: r2(this.center.z) },
      mes,
      peace: { ...this.peace },
      shover: this.shoverTeam,
      victimId: this.victim?.p.id ?? null,
      // [id, ph, w, pushT, hitT, arrived]
      actors: this.actors.map((a) => [a.p.id, r2(a.ph), r2(a.w), r2(a.pushT), r2(a.hitT), a.arrived ? 1 : 0]),
    };
  }
}
