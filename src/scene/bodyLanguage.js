// Body language of the outfield players (visual only: runs on the match snapshot + events, the same offline
// and online). Decides who does what; the poses themselves are LegoPlayerVisual cues (playerMesh.js CUES).
//
//   - a free team-mate raises a hand for the ball (the human's pass target first: it shows who is free)
//   - a through ball: the passer points where the run should go
//   - KLEPKA (give-and-go): the runner's hand stays up on his run until the return comes or the run ends
//   - ZASTAWIENIE PIŁKI (shielding.js, players[].shield): arms out wide and low while he holds it up; a
//     defender leaning into his back ('shield_bump') jolts both of them
//   - foul: the fouled side appeals with both arms, the fouler shows his palms
//   - won ball / interception / save: a team-mate claps; the dispossessed man throws his arms out
//   - corner / free kick: arms out into the man beside you in the box, the keeper organises his wall
//   - a stoppage after a lot of running: hands on knees / hips
//   - glances: a receiver looks over his shoulder as the pass comes, a defender checks his man
import { PITCH } from '../game/constants.js';

const T = {
  EVAL_SEC: 0.3, // how often the open-play rules look at the pitch
  CALL_MIN: 7, // a call for the ball: distance from the carrier
  CALL_MAX: 26,
  CALL_FREE: 3.4, // no opponent this close
  CALL_CHANCE: 0.3, // per evaluation, for the best candidate
  CALL_TEAM_GAP: 2.4, // s between two calls in one team
  CALL_PLAYER_GAP: 6, // s before the same man calls again
  POINT_CHANCE: 0.55, // through ball: the passer points
  APPEAL_RADIUS: 15,
  CLAP_RADIUS: 13,
  SAVE_CLAP_RADIUS: 20,
  REST_STAMINA: 0.45, // tired enough for hands on the knees in a stoppage
  GLANCE_MAN: 7, // a defender checks an attacker this close...
  GLANCE_MAN_CHANCE: 0.12, // ...per evaluation
  GLANCE_GAP: 2.6,
  SHOULDER_PASS_MIN: 10, // a pass at least this long: the receiver looks over his shoulder
  SHOULDER_CHANCE: 0.5,
  JOSTLE_DIST: 1.8,
  KLEPKA_DELAY: 0.12, // s after the pass: the hand goes up as he sets off
  KLEPKA_MAX_SEC: 3.2, // the longest it stays up (the run ends it sooner: ONE_TWO_TUNING.RUN_SEC 2.6 s + a rolling pass)
};

// a cue only replaces one of lower or equal weight
const PRIORITY = { rest: 1, jostle: 1, call: 2, clap: 2, organize: 2, point: 3, shrug: 3, klepka: 3, appeal: 4, innocent: 4, shield: 5 };
const SHIELD_CUE_SEC = 60; // a held cue: ended by endCue('shield') when the flag drops

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const wrap = (a) => {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class BodyLanguage {
  constructor() {
    this.reset();
  }

  reset() {
    this.clock = 0;
    this.evalT = 0;
    this.events = [];
    this.lastCue = new Map(); // id -> clock of his last cue
    this.lastGlance = new Map();
    this.teamCallAt = { red: -99, blue: -99 };
    this.prevPhase = null;
    this.prevPassTarget = null;
    this.restWanted = new Map(); // id -> 'knees' | 'hips' while the stoppage lasts
    this.organizeAt = -99;
    this.klepkaOn = new Map(); // id -> the team-mate he makes a KLEPKA run for (the hand is up)
    this.shieldOn = new Set(); // ids holding the ball up (the 'shield' cue runs)
  }

  /** Match events (offline engine or online server): queued, read with the positions of the next update. */
  handleEvent(ev) {
    if (!ev || !ev.type) return;
    if (this.events.length > 24) this.events.shift();
    this.events.push(ev);
  }

  /**
   * One frame. match = snapshot (players, ball, phase, setPieceType...), visualOf(id) = LegoPlayerVisual.
   * quiet = a replay / cutscene: nothing new starts.
   */
  update(match, dt, visualOf, quiet = false) {
    this.clock += dt;
    const players = match?.players;
    if (!players || !visualOf) return;
    if (quiet) {
      this.events.length = 0;
      return;
    }
    const byId = new Map();
    for (const p of players) if (!p.hidden && !p.sentOff) byId.set(p.id, p);
    const phase = match.phase;

    for (const ev of this.events) this._onEvent(ev, match, byId, visualOf);
    this.events.length = 0;

    // a stoppage: the tired ones rest once they have reached their spot
    if (phase !== this.prevPhase) {
      this.restWanted.clear();
      if (phase === 'set_piece' || phase === 'goal' || phase === 'halftime') {
        for (const p of byId.values()) {
          if (p.isGK || !(p.stamina < T.REST_STAMINA)) continue;
          if (Math.random() < 0.8) this.restWanted.set(p.id, p.stamina < 0.3 ? 'knees' : 'hips');
        }
      }
      this.prevPhase = phase;
    }
    if (this.restWanted.size) {
      for (const [id, pose] of this.restWanted) {
        const p = byId.get(id);
        if (!p) continue;
        if ((p.speed ?? 0) < 0.25) {
          this._cue(visualOf(id), id, 'rest', { pose, dur: 2.2 + Math.random() * 1.2, delay: 0.3 + Math.random() * 0.6 });
          this.restWanted.delete(id);
        }
      }
    }

    // receiver of a pass: a look over the shoulder as it comes
    const pt = match.ball?.passTargetId ?? null;
    if (pt && pt !== this.prevPassTarget && phase === 'playing') {
      const r = byId.get(pt);
      const ball = match.ball?.pos;
      if (r && ball && !r.isGK && dist(r.pos, ball) > T.SHOULDER_PASS_MIN && Math.random() < T.SHOULDER_CHANCE) {
        const dx = r.pos.x - ball.x;
        const dz = r.pos.z - ball.z;
        const l = Math.hypot(dx, dz) || 1;
        // behind him (away from the ball), a little off to one side
        const side = Math.random() < 0.5 ? 1 : -1;
        visualOf(pt)?.glanceAt?.(r.pos.x + (dx / l) * 5 + (-dz / l) * 2.5 * side, r.pos.z + (dz / l) * 5 + (dx / l) * 2.5 * side, 0.42);
        this.lastGlance.set(pt, this.clock);
      }
    }
    this.prevPassTarget = pt;

    this._klepkaRuns(byId, visualOf, phase);
    this._shielding(byId, visualOf, phase);

    this.evalT -= dt;
    if (this.evalT > 0) return;
    this.evalT = T.EVAL_SEC;
    if (phase === 'playing') this._openPlay(match, byId, visualOf);
    else if (phase === 'set_piece') this._setPiece(match, byId, visualOf);
  }

  /**
   * KLEPKA (the give-and-go, players[].oneTwoFor in the snapshot, both teams): the runner puts a hand up
   * the moment he sets off and keeps it up while the run is on, looking back at the man with the ball;
   * it comes down when the run ends (the return played, the run over, the ball lost).
   */
  _klepkaRuns(byId, visualOf, phase) {
    const now = new Map();
    if (phase === 'playing') {
      for (const p of byId.values()) if (p.oneTwoFor != null && !p.hasBall && !p.isGK) now.set(p.id, p.oneTwoFor);
    }
    for (const [id, forId] of now) {
      if (this.klepkaOn.get(id) === forId) continue;
      const v = visualOf(id);
      const mate = byId.get(forId);
      const p = byId.get(id);
      if (!v || !mate || !p) continue;
      // the hand on the side of the team-mate he runs for
      const rel = wrap(Math.atan2(mate.pos.x - p.pos.x, mate.pos.z - p.pos.z) - (v.curYaw ?? p.yaw ?? 0));
      this._cue(v, id, 'klepka', { dur: T.KLEPKA_MAX_SEC, delay: T.KLEPKA_DELAY, side: rel >= 0 ? 1 : -1, tx: mate.pos.x, tz: mate.pos.z });
      this.klepkaOn.set(id, forId);
    }
    for (const id of this.klepkaOn.keys()) {
      if (now.has(id)) continue;
      visualOf(id)?.endCue?.('klepka');
      this.klepkaOn.delete(id);
    }
  }

  /** ZASTAWIENIE PIŁKI: the held 'shield' cue while players[].shield is on (any team, offline and online). */
  _shielding(byId, visualOf, phase) {
    for (const p of byId.values()) {
      const on = phase === 'playing' && Boolean(p.shield) && !p.isGK;
      if (on && !this.shieldOn.has(p.id)) {
        if (this._cue(visualOf(p.id), p.id, 'shield', { dur: SHIELD_CUE_SEC })) this.shieldOn.add(p.id);
      } else if (on && visualOf(p.id)?.cueKind !== 'shield') {
        // an action took the cue over (a touch, a pass): back to it while he still holds it up
        this._cue(visualOf(p.id), p.id, 'shield', { dur: SHIELD_CUE_SEC });
      }
    }
    for (const id of this.shieldOn) {
      const p = byId.get(id);
      if (p && phase === 'playing' && p.shield && !p.isGK) continue;
      visualOf(id)?.endCue?.('shield');
      this.shieldOn.delete(id);
    }
  }

  _cue(v, id, kind, opts) {
    if (!v?.playCue) return false;
    const cur = v.cueKind;
    if (cur && (PRIORITY[cur] || 0) > (PRIORITY[kind] || 0)) return false;
    if (!v.playCue(kind, opts)) return false;
    this.lastCue.set(id, this.clock);
    return true;
  }

  _since(map, id) {
    return this.clock - (map.get(id) ?? -99);
  }

  /** Nearest player of `team` to `pos` (outfield only unless gk), skipping `skip` ids. */
  _nearest(byId, team, pos, { skip = [], gk = false, max = Infinity } = {}) {
    let best = null;
    let bd = max;
    for (const p of byId.values()) {
      if (p.team !== team || skip.includes(p.id) || (p.isGK && !gk)) continue;
      const d = dist(p.pos, pos);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  _onEvent(ev, match, byId, visualOf) {
    switch (ev.type) {
      case 'shield_bump': {
        // the defender leans into the shielding man's back: both jolt (he is pushed along dir, the other back)
        const dx = ev.dir?.x ?? 0;
        const dz = ev.dir?.z ?? 0;
        const k = Math.min(1, Math.max(0.2, ev.k ?? 0.6));
        visualOf(ev.playerId)?.triggerBump?.(dx, dz, 0.55 * k);
        if (ev.againstId != null) visualOf(ev.againstId)?.triggerBump?.(-dx, -dz, 0.7 * k);
        break;
      }
      case 'foul': {
        const fouler = byId.get(ev.playerId);
        const at = ev.pos || fouler?.pos;
        if (fouler && !fouler.isGK && Math.random() < 0.75) {
          this._cue(visualOf(fouler.id), fouler.id, 'innocent', { dur: 1.4, delay: 0.35 });
        }
        if (!at || !ev.victimTeam) break;
        const mates = [...byId.values()]
          .filter((p) => p.team === ev.victimTeam && !p.isGK && p.id !== ev.victimId && dist(p.pos, at) < T.APPEAL_RADIUS)
          .sort((a, b) => dist(a.pos, at) - dist(b.pos, at))
          .slice(0, 2);
        mates.forEach((p, i) => this._cue(visualOf(p.id), p.id, 'appeal', { dur: 1.3, delay: 0.15 + i * 0.22, tx: at.x, tz: at.z }));
        break;
      }
      case 'tackle': {
        if (!ev.success) break;
        const from = ev.fromId ? byId.get(ev.fromId) : null;
        if (from && !from.isGK && Math.random() < 0.6) this._cue(visualOf(from.id), from.id, 'shrug', { dur: 1.0, delay: 0.35 });
        const tackler = byId.get(ev.playerId);
        if (tackler && Math.random() < 0.35) this._clapNear(byId, visualOf, tackler, T.CLAP_RADIUS, 1);
        break;
      }
      case 'interception': {
        const p = byId.get(ev.playerId);
        if (p && Math.random() < 0.2) this._clapNear(byId, visualOf, p, T.CLAP_RADIUS, 1);
        break;
      }
      case 'save': {
        const gk = byId.get(ev.playerId);
        if (gk && Math.random() < 0.6) this._clapNear(byId, visualOf, gk, T.SAVE_CLAP_RADIUS, 2);
        break;
      }
      case 'kick': // a lofted through ball (prostopadła górą) is a lob kick with through: true
      case 'pass': {
        if ((ev.type === 'kick' ? !ev.through : ev.kind !== 'through') || Math.random() > T.POINT_CHANCE) break;
        const passer = byId.get(ev.playerId);
        const ball = match.ball;
        if (!passer || passer.isGK || !ball?.pos) break;
        // where the ball is going (the run): a beat ahead of it, or the passer's facing
        const vx = ball.vel?.x || 0;
        const vz = ball.vel?.z || 0;
        const sp = Math.hypot(vx, vz);
        const tx = sp > 2 ? ball.pos.x + vx * 1.3 : passer.pos.x + Math.sin(passer.yaw || 0) * 15;
        const tz = sp > 2 ? ball.pos.z + vz * 1.3 : passer.pos.z + Math.cos(passer.yaw || 0) * 15;
        this._cue(visualOf(passer.id), passer.id, 'point', { dur: 0.95, delay: 0.2, tx, tz });
        break;
      }
      default:
        break;
    }
  }

  _clapNear(byId, visualOf, hero, radius, n) {
    const mates = [...byId.values()]
      .filter((p) => p.team === hero.team && p.id !== hero.id && !p.isGK && !p.hasBall && dist(p.pos, hero.pos) < radius)
      .sort((a, b) => dist(a.pos, hero.pos) - dist(b.pos, hero.pos))
      .slice(0, n);
    mates.forEach((p, i) => this._cue(visualOf(p.id), p.id, 'clap', { dur: 1.0, delay: 0.25 + i * 0.2 }));
  }

  _openPlay(match, byId, visualOf) {
    let owner = null;
    for (const p of byId.values()) if (p.hasBall) owner = p;

    // a hand up for the ball
    if (owner && !owner.isGK && this.clock - this.teamCallAt[owner.team] > T.CALL_TEAM_GAP) {
      const target = match.passTargetIds?.[owner.team] ?? null;
      let best = null;
      let bestScore = -Infinity;
      for (const p of byId.values()) {
        if (p.team !== owner.team || p.id === owner.id || p.isGK || p.isControlled) continue;
        const d = dist(p.pos, owner.pos);
        if (d < T.CALL_MIN || d > T.CALL_MAX) continue;
        if (this._since(this.lastCue, p.id) < T.CALL_PLAYER_GAP) continue;
        const opp = this._nearest(byId, owner.team === 'red' ? 'blue' : 'red', p.pos, { gk: true });
        const free = opp ? dist(opp.pos, p.pos) : 99;
        if (free < T.CALL_FREE) continue;
        const score = free + (p.id === target ? 6 : 0) - d * 0.05;
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (best && Math.random() < (best.id === target ? T.CALL_CHANCE * 1.6 : T.CALL_CHANCE)) {
        const v = visualOf(best.id);
        // the hand on the side of the ball
        const rel = wrap(Math.atan2(owner.pos.x - best.pos.x, owner.pos.z - best.pos.z) - (v?.curYaw ?? best.yaw ?? 0));
        if (this._cue(v, best.id, 'call', { dur: 1.1, side: rel >= 0 ? 1 : -1, tx: owner.pos.x, tz: owner.pos.z })) {
          this.teamCallAt[owner.team] = this.clock;
        }
      }
    }

    // a defender checks the man near him
    if (owner) {
      const defTeam = owner.team === 'red' ? 'blue' : 'red';
      for (const p of byId.values()) {
        if (p.team !== defTeam || p.isGK || p.isControlled) continue;
        if (this._since(this.lastGlance, p.id) < T.GLANCE_GAP || Math.random() > T.GLANCE_MAN_CHANCE) continue;
        const man = this._nearest(byId, owner.team, p.pos, { skip: [owner.id], max: T.GLANCE_MAN });
        if (!man) continue;
        visualOf(p.id)?.glanceAt?.(man.pos.x, man.pos.z, 0.4 + Math.random() * 0.2);
        this.lastGlance.set(p.id, this.clock);
      }
    }
  }

  _setPiece(match, byId, visualOf) {
    const type = match.setPieceType;
    const ball = match.ball?.pos;
    if (!ball || (type !== 'corner' && type !== 'free_kick')) return;
    // the box being attacked: the one on the ball's side of the halfway line
    const sx = Math.sign(ball.x) || 1;
    const inBox = (p) =>
      p.pos.x * sx > PITCH.HALF_LENGTH - PITCH.PENALTY_DEPTH - 1 && Math.abs(p.pos.z) < PITCH.PENALTY_HALF_WIDTH + 1;
    const att = match.setPieceTeam;
    const def = att === 'red' ? 'blue' : 'red';
    for (const p of byId.values()) {
      if (p.isGK || !inBox(p) || (p.speed ?? 0) > 2.5) continue;
      const v = visualOf(p.id);
      if (!v || v.cueKind === 'jostle') continue;
      const opp = this._nearest(byId, p.team === att ? def : att, p.pos, { max: T.JOSTLE_DIST });
      if (!opp) continue;
      const rel = wrap(Math.atan2(opp.pos.x - p.pos.x, opp.pos.z - p.pos.z) - (v.curYaw ?? p.yaw ?? 0));
      if (Math.abs(rel) > 2.4) continue; // straight behind him: no arm for that
      this._cue(v, p.id, 'jostle', { dur: 0.9 + Math.random() * 0.5, side: rel >= 0 ? 1 : -1 });
    }
    // the defending keeper sets his men
    if (this.clock - this.organizeAt > 3.2) {
      const gk = [...byId.values()].find((p) => p.isGK && p.team === def);
      if (gk && Math.random() < 0.6 && this._cue(visualOf(gk.id), gk.id, 'organize', { dur: 1.7, tx: ball.x, tz: ball.z })) {
        this.organizeAt = this.clock;
      }
    }
  }
}
