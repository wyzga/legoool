// GŁOS Z BOISKA: the players talk. Read off the match state every frame (offline and online alike: presentation
// only, nothing in the engine or the protocol), three calls with a small bubble over the one who shouts and his
// voice (audio.js playCall, call_*.mp3: every player one of four pitches, keepers the deepest):
//
//   PLECY!  a rival closes in from behind on your ball carrier (the one you control): the nearest teammate warns
//   CZAS!   your carrier has room, nobody near him: the nearest teammate tells him to take his time
//   MOJA!   a keeper (either side) goes for a cross dropping into his area, and every time his human calls him off
//           his line (WYJŚCIE BRAMKARZA NA ŻĄDANIE, state gkCalled): that one always, it answers a button
//
// Each at most once per possession / per ball in the air, and only now and then (a chance, long gaps between
// any two): muffled and quiet in audio.js, voices from out on the pitch, not a commentary.
import { GRAVITY } from './physics.js';
import { PITCH } from './constants.js';
import { CALL_VOICES } from './audio.js';

export const FIELD_CALLS = Object.freeze({
  // PLECY
  BACK_DIST: 3.6, // the rival this close...
  BACK_DOT: -0.2, // ...behind him (cos of the angle to his heading)...
  BACK_CLOSING: 1.0, // ...and closing at least this fast (u/s)
  BACK_P: 0.12, // now and then, not every time
  BACK_GAP_SEC: 22,
  // CZAS
  TIME_HELD_SEC: 0.7, // on the ball this long
  TIME_CLEAR: 7, // no rival nearer than this
  TIME_RUSH: 11, // nor one within this range coming at him fast
  TIME_RUSH_SPEED: 3.5,
  TIME_P: 0.35, // not every time he is free
  TIME_GAP_SEC: 30,
  // MOJA
  MINE_HIGH: 1.3, // the ball up here...
  MINE_LAND_SEC: 1.3, // ...coming down within this long...
  MINE_AREA_X: 6.5, // ...into his area (from the goal line)...
  MINE_AREA_Z: 7.5,
  MINE_REACH: 4.5, // ...where he can get to it...
  MINE_P: 0.6,
  MINE_GAP_SEC: 10,
  CALLED_GAP_SEC: 2.5, // his human's call (gkCalled): at most once in this long per keeper
  // who shouts
  MATE_RANGE: 22,
  GAP_SEC: 12, // any two calls at least this far apart: they shout now and then, not all the time
});

const C = FIELD_CALLS;

function hash01(s) {
  let h = 2166136261;
  const str = String(s);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** His own voice (audio.js CALL_VOICES, 0 = the deepest): the same all match, keepers the deepest. */
export function callVoice(p) {
  if (p.isGK) return 0;
  // by squad number (red_1 .. red_5): the outfield three higher voices in turn, so the next man along never
  // sounds the same (a hash of the id bunches a small squad up); the deepest one is the keeper's
  const n = Number(String(p.id).split('_').pop());
  if (Number.isFinite(n) && n > 0) return 1 + ((n - 1 + (p.team === 'blue' ? 1 : 0)) % (CALL_VOICES - 1));
  return Math.min(CALL_VOICES - 1, Math.floor(hash01(p.id) * CALL_VOICES));
}

function heading(p) {
  const vx = p.vel?.x || 0;
  const vz = p.vel?.z || 0;
  const s = Math.hypot(vx, vz);
  if (s > 1) return { x: vx / s, z: vz / s };
  return { x: Math.sin(p.yaw || 0), z: Math.cos(p.yaw || 0) };
}

export class FieldCalls {
  /** audio: MatchAudio (playCall); bubble(text, playerId, team): the bubble over him (world.brickFx.call). */
  constructor({ audio = null, bubble = null } = {}) {
    this.audio = audio;
    this.bubble = bubble;
    this.reset();
  }

  reset() {
    this.t = 0;
    this._lastAny = -99;
    this._lastBack = -99;
    this._lastTime = -99;
    this._lastMine = -99;
    this._carrierId = null;
    this._heldSec = 0;
    this._backDone = false;
    this._timeDone = false;
    this._mineKey = null;
    this._called = new Map(); // keeper id -> { on, last } (WYJŚCIE NA ŻĄDANIE)
  }

  update(state, dt) {
    if (!state || state.paused || !(dt > 0)) return;
    this.t += dt;
    if (state.phase !== 'playing') {
      this._carrierId = null;
      return;
    }
    const players = state.players || [];
    let carrier = null;
    for (const p of players) if (p.hasBall && !p.hidden && !p.sentOff) carrier = p;
    if (carrier?.id !== this._carrierId) {
      this._carrierId = carrier?.id ?? null;
      this._heldSec = 0;
      this._backDone = false;
      this._timeDone = false;
    } else if (carrier) this._heldSec += dt;

    if (carrier?.isControlled) {
      if (!this._backDone) this._checkBack(players, carrier);
      if (!this._timeDone && !this._backDone) this._checkTime(players, carrier);
    }
    this._checkMine(state, players);
    this._checkCalled(players);
  }

  /** WYJŚCIE BRAMKARZA NA ŻĄDANIE: the keeper his human just called out shouts, every time (not the random chance). */
  _checkCalled(players) {
    for (const k of players) {
      if (!k.isGK) continue;
      let c = this._called.get(k.id);
      if (!c) this._called.set(k.id, (c = { on: false, last: -99 }));
      const on = Boolean(k.gkCalled) && !k.hidden && !k.sentOff;
      if (on && !c.on && this.t - c.last >= C.CALLED_GAP_SEC) {
        c.last = this.t;
        this._lastMine = this.t;
        this._say('moja', 'MOJA!', k);
      }
      c.on = on;
    }
  }

  _ready(gap, last) {
    return this.t - last >= gap && this.t - this._lastAny >= C.GAP_SEC;
  }

  _say(kind, text, p) {
    this._lastAny = this.t;
    this.audio?.playCall?.(kind, { voice: callVoice(p) });
    this.bubble?.(text, p.id, p.isGK ? 'gk' : p.team);
  }

  /** The nearest teammate (an outfield one if there is any in range). */
  _mate(players, carrier) {
    let best = null;
    let bd = C.MATE_RANGE;
    let gk = null;
    for (const p of players) {
      if (p === carrier || p.team !== carrier.team || p.hidden || p.sentOff) continue;
      const d = Math.hypot(p.pos.x - carrier.pos.x, p.pos.z - carrier.pos.z);
      if (p.isGK) {
        if (d < C.MATE_RANGE) gk = p;
        continue;
      }
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best || gk;
  }

  _checkBack(players, carrier) {
    if (!this._ready(C.BACK_GAP_SEC, this._lastBack)) return;
    const h = heading(carrier);
    for (const r of players) {
      if (r.team === carrier.team || r.hidden || r.sentOff || r.isGK) continue;
      const dx = r.pos.x - carrier.pos.x;
      const dz = r.pos.z - carrier.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > C.BACK_DIST || d < 0.05) continue;
      const ux = dx / d;
      const uz = dz / d;
      if (ux * h.x + uz * h.z > C.BACK_DOT) continue; // in front of him or beside: he sees him
      const closing = -(ux * ((r.vel?.x || 0) - (carrier.vel?.x || 0)) + uz * ((r.vel?.z || 0) - (carrier.vel?.z || 0)));
      if (closing < C.BACK_CLOSING) continue;
      const mate = this._mate(players, carrier);
      this._backDone = true; // once per possession, called or not
      if (!mate || Math.random() > C.BACK_P) return;
      this._lastBack = this.t;
      this._say('plecy', 'PLECY!', mate);
      return;
    }
  }

  _checkTime(players, carrier) {
    if (this._heldSec < C.TIME_HELD_SEC || !this._ready(C.TIME_GAP_SEC, this._lastTime)) return;
    for (const r of players) {
      if (r.team === carrier.team || r.hidden || r.sentOff) continue;
      const dx = r.pos.x - carrier.pos.x;
      const dz = r.pos.z - carrier.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < C.TIME_CLEAR) return;
      if (d < C.TIME_RUSH) {
        const closing = -((dx / d) * (r.vel?.x || 0) + (dz / d) * (r.vel?.z || 0));
        if (closing > C.TIME_RUSH_SPEED) return;
      }
    }
    this._timeDone = true; // once per possession, called or not
    if (Math.random() > C.TIME_P) return;
    const mate = this._mate(players, carrier);
    if (!mate) return;
    this._lastTime = this.t;
    this._say('czas', 'CZAS!', mate);
  }

  _checkMine(state, players) {
    const b = state.ball;
    if (!b?.pos || !b.vel || b.shotInFlight) return;
    const y = b.pos.y;
    if (y < C.MINE_HIGH) {
      if (y < 0.6) this._mineKey = null; // down again: the next one in the air is a new ball
      return;
    }
    if (this._mineKey || !this._ready(C.MINE_GAP_SEC, this._lastMine)) return;
    const vy = b.vel.y;
    const g = Math.abs(GRAVITY);
    const land = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * (y - 1.4)))) / g; // to keeper height
    if (!(land < C.MINE_LAND_SEC) || vy > 2) return;
    const lx = b.pos.x + b.vel.x * land;
    const lz = b.pos.z + b.vel.z * land;
    if (Math.abs(lz) > C.MINE_AREA_Z) return;
    for (const k of players) {
      if (!k.isGK || k.hidden || k.sentOff || k.hasBall) continue;
      const gx = Math.sign(k.pos.x || 1) * PITCH.HALF_LENGTH;
      if (Math.abs(gx - lx) > C.MINE_AREA_X || Math.sign(lx) !== Math.sign(gx)) continue;
      const dx = lx - k.pos.x;
      const dz = lz - k.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > C.MINE_REACH) continue;
      const toward = d < 0.6 || ((k.vel?.x || 0) * dx + (k.vel?.z || 0) * dz) / d > 1.2; // he goes for it
      if (!toward) continue;
      this._mineKey = `${Math.round(b.pos.x)}:${Math.round(b.pos.z)}`; // this ball: decided, called or not
      if (Math.random() > C.MINE_P) return;
      this._lastMine = this.t;
      this._say('moja', 'MOJA!', k);
      return;
    }
  }
}
