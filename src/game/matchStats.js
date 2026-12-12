// Post-match statistics: per-player stats, team totals, 1.0–10.0 ratings and the player of the match.
// Fed only from engine events (main.js forwards onEvent) plus one snapshot per frame (ownership + positions),
// so matchEngine.js stays untouched. Read-only peeks at engine.stats keep shots on target / saves identical
// to the engine's own team counters (the engine bumps them right before it emits the event).

import { PITCH } from './constants.js';
import { oppGoalX } from './sides.js';
import { t, isEn } from '../i18n.js';

// --------------------------------------------------------------------------------------------------
// xG (expected goals): logistic model on distance to the goal centre and the visible goal-mouth angle,
// tuned for this pitch (goal ≈ real size, distances ≈ metres). Set pieces / special shots get fixed floors.
// 6 m central ≈ 0.53 · 8 m ≈ 0.36 · 11 m ≈ 0.21 · 20 m ≈ 0.07 · 30 m ≈ 0.03
// --------------------------------------------------------------------------------------------------
export const XG = { B0: -2.0, ANGLE: 2.2, DIST: -0.07, PENALTY: 0.76, FREE_KICK_MULT: 0.8, SUPER_MIN: 0.45, HYPER_MIN: 0.35, MAX: 0.95 };

export function shotXg(team, pos, kind) {
  if (kind === 'penalty') return XG.PENALTY;
  let xg = 0.05;
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
    const gx = oppGoalX(team);
    const dx = Math.abs(gx - pos.x);
    const dist = Math.hypot(dx, pos.z);
    const hw = PITCH.GOAL_HALF_WIDTH;
    // angle subtended by the goal mouth from the shot position
    const angle = Math.abs(Math.atan2(pos.z + hw, Math.max(dx, 0.01)) - Math.atan2(pos.z - hw, Math.max(dx, 0.01)));
    xg = 1 / (1 + Math.exp(-(XG.B0 + XG.ANGLE * angle + XG.DIST * dist)));
  }
  if (kind === 'free_kick') xg *= XG.FREE_KICK_MULT;
  if (kind === 'super') xg = Math.max(xg, XG.SUPER_MIN);
  if (kind === 'hyper') xg = Math.max(xg, XG.HYPER_MIN);
  return Math.min(XG.MAX, Math.max(0.01, xg));
}

// --------------------------------------------------------------------------------------------------
// Rating table: every weight in one place. Base 6.0, clamped 1.0–10.0, shown with one decimal.
// --------------------------------------------------------------------------------------------------
export const RATING = {
  BASE: 6.0,
  MIN: 1.0,
  MAX: 10.0,

  // Volume stats (passes, tackles, saves...) pile up fast in 6v6, so each group saturates softly:
  // a positive sum x counts as CAP × (1 − e^(−x / CAP)), a negative one is floored at −CAP.
  GOAL: 1.2, // + per goal
  ASSIST: 0.6,
  KEY_PASS: 0.12, // completed pass the receiver shot from (an assist also counts as one)
  KEY_PASS_CAP: 0.5,
  SHOT_ON_TARGET: 0.1, // on target, not scored
  SHOT_OFF_TARGET: -0.05,
  SPECIAL_GOAL: 0.2, // super / hiper shot that went in (on top of GOAL)

  PASS_COMPLETED: 0.02, // small per-pass reward for involvement...
  PASS_FAILED: -0.04, // ...a misplaced pass costs more
  PASS_CAP: { pos: 0.4, neg: 0.5 },
  PASS_ACC_MIN_ATTEMPTS: 5, // accuracy bonus/malus only with enough passes
  PASS_ACC_PIVOT: 0.75, // accuracy above this helps, below hurts
  PASS_ACC_WEIGHT: 0.8, // (acc − pivot) × weight

  TACKLE_WON: 0.1,
  TACKLE_FAILED: -0.03, // beaten in a body tackle (tackle_fail)
  INTERCEPTION: 0.07,
  DEFENCE_CAP: 0.9, // tackles + interceptions together
  DISPOSSESSED: -0.05, // lost the ball to a tackle
  DISPOSSESSED_CAP: 0.5,

  SAVE: 0.4, // keeper save (counted like the engine's team saves)
  SAVE_SPECTACULAR: 0.1, // extra for a diving fingertip / smother
  SAVE_CAP: 3.0,

  CONCEDED: { GK: -0.35, DEF: -0.15, MID: 0, FWD: 0 }, // per goal conceded, by role
  CLEAN_SHEET: { GK: 0.8, DEF: 0.4, MID: 0.1, FWD: 0 }, // whole match without conceding
  OWN_GOAL: -1.0,

  FOUL: -0.1,
  YELLOW: -0.4,
  RED: -1.5,

  RESULT: { win: 0.2, draw: 0, loss: -0.1 }, // team result, small

  MOTM_WINNER_BONUS: 0.3, // player of the match: rating + this for the winning side
};

// Assist window: last completed pass by a team-mate up to this many match seconds before the goal
export const ASSIST_WINDOW_SEC = 8;
// Key pass: the receiver shoots within this many seconds of the pass
const KEY_PASS_WINDOW_SEC = 5;
// Distance: ignore per-frame jumps above this (kickoff resets / scripted teleports)
const MAX_STEP_UNITS = 2.5;

const TEAMS = ['red', 'blue'];
const other = (team) => (team === 'red' ? 'blue' : 'red');
const roleOf = (slot) => {
  const s = String(slot || '');
  if (s === 'GK') return 'GK';
  if (s.startsWith('DEF')) return 'DEF';
  if (s.startsWith('MID')) return 'MID';
  return 'FWD';
};

function emptyPlayerStats() {
  return {
    goals: 0,
    ownGoals: 0,
    assists: 0,
    keyPasses: 0,
    shots: 0,
    onTarget: 0,
    xg: 0, // expected goals summed over shots
    superShots: 0,
    hyperShots: 0,
    specialGoals: 0,
    passes: 0, // attempted
    passesCompleted: 0,
    tackles: 0, // lunges
    tacklesWon: 0,
    tacklesFailed: 0,
    interceptions: 0,
    dispossessed: 0,
    saves: 0,
    spectacularSaves: 0,
    fouls: 0,
    yellow: 0,
    red: 0,
    distance: 0, // pitch units (≈ metres)
    conceded: 0,
  };
}

function emptyTeamExtras() {
  return { corners: 0, fouls: 0, yellow: 0, red: 0 };
}

export class MatchStats {
  constructor({ engine = null } = {}) {
    this.engine = engine;
    this.reset();
    // Debug (?debug=1): window.__matchStats — getSummary()
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__matchStats = this;
    }
  }

  reset() {
    this.players = new Map(); // id -> { id, team, slot, role, data, slotIndex, s }
    this.team = { red: emptyTeamExtras(), blue: emptyTeamExtras() };
    this.t = 0; // match seconds of live play (assist / key-pass windows)
    this.ownerId = null;
    this.pending = null; // pass in flight: { passerId, team, t }
    this.recentPasses = { red: [], blue: [] }; // completed: { passerId, receiverId, t }
    this.lastPos = new Map();
    this.cardsSeen = false;
    this.foulsSeen = false;
    this._engStats = null;
    this._seen = { onTarget: { red: 0, blue: 0 }, saves: { red: 0, blue: 0 } };
  }

  // --------------------------------------------------------------------------------------------
  // Player registry (from the engine's players or a snapshot)
  // --------------------------------------------------------------------------------------------
  _syncRoster(list) {
    if (!Array.isArray(list)) return;
    for (const p of list) {
      if (!p?.id) continue;
      let rec = this.players.get(p.id);
      if (!rec) {
        rec = { id: p.id, team: p.team, slot: p.slot, role: roleOf(p.slot), data: p.data, s: emptyPlayerStats() };
        rec.slotIndex = Number(String(p.id).split('_')[1]) || 0;
        this.players.set(p.id, rec);
      } else if (p.data && rec.data !== p.data) {
        rec.data = p.data;
      }
    }
  }

  /**
   * ZMIANY W PRZERWIE (game/halftimeSubs.js): the six in a team's slots changed. A man's record follows
   * him (to another slot, or back on after he went off); the men who went off keep theirs under a key of
   * their own (subOff) for the full-time table; a man new to the match starts a fresh one.
   */
  _lineup(evt) {
    const team = evt.team === 'blue' ? 'blue' : 'red';
    const before = Array.isArray(evt.before) ? evt.before : [];
    const after = Array.isArray(evt.after) ? evt.after : [];
    const pool = new Map(); // data -> rec (on the pitch before, or off earlier)
    for (let i = 0; i < before.length; i++) {
      const id = `${team}_${i}`;
      const rec = this.players.get(id);
      if (rec) pool.set(rec.data, rec);
      this.players.delete(id);
      this.lastPos.delete(id);
    }
    for (const [key, rec] of this.players) {
      if (rec.team === team && rec.subOff && !pool.has(rec.data)) {
        pool.set(rec.data, rec);
        this.players.delete(key);
      }
    }
    const men = this.engine?.players || [];
    after.forEach((data, i) => {
      const id = `${team}_${i}`;
      const p = men.find((m) => m.id === id);
      let rec = pool.get(data);
      if (rec) pool.delete(data);
      else rec = { data, s: emptyPlayerStats(), subOn: true }; // came on at half time
      Object.assign(rec, { id, team, slot: p?.slot ?? rec.slot, role: roleOf(p?.slot ?? rec.slot), slotIndex: i, subOff: false });
      this.players.set(id, rec);
    });
    this._offSeq ||= 0;
    for (const rec of pool.values()) {
      rec.subOff = true;
      rec.id = `${team}_off${++this._offSeq}`;
      this.players.set(rec.id, rec);
    }
    if (this.ownerId && !this.players.has(this.ownerId)) this.ownerId = null;
  }

  /** ZMIANY W PRZERWIE: a man's match so far for the line-up board: { rating, goals, yellow } | null. */
  lineFor(data, team) {
    const rec = this._recByData(data, team);
    if (!rec || rec.team !== team) return null;
    const score = this.engine?.score || { red: 0, blue: 0 };
    const mine = score[team] ?? 0;
    const theirs = score[other(team)] ?? 0;
    const result = mine > theirs ? 'win' : mine < theirs ? 'loss' : 'draw';
    return { rating: this._rating(rec, result), goals: rec.s.goals || 0, yellow: rec.s.yellow || 0 };
  }

  _rec(id) {
    if (!id) return null;
    if (!this.players.has(id)) this._syncRoster(this.engine?.players);
    return this.players.get(id) || null;
  }

  _recByData(data, teamHint) {
    if (!data) return null;
    this._syncRoster(this.engine?.players);
    for (const r of this.players.values()) if (r.data === data) return r;
    // fallback: same shirt + slug (data objects copied somewhere along the way)
    for (const r of this.players.values()) {
      if (teamHint && r.team !== teamHint) continue;
      if (r.data && r.data.slug === data.slug && String(r.data.num) === String(data.num)) return r;
    }
    for (const r of this.players.values()) {
      if (r.data && r.data.slug === data.slug && String(r.data.num) === String(data.num)) return r;
    }
    return null;
  }

  /** Engine counters snapshot: new object after startMatch -> baselines back to 0. */
  _engineDelta(key, team) {
    const es = this.engine?.stats;
    if (!es) return 1;
    if (es !== this._engStats) {
      this._engStats = es;
      this._seen = { onTarget: { red: 0, blue: 0 }, saves: { red: 0, blue: 0 } };
    }
    const now = Number(es[key]?.[team] ?? 0);
    const d = now - this._seen[key][team];
    this._seen[key][team] = now;
    return d;
  }

  // --------------------------------------------------------------------------------------------
  // Passes: resolved by whoever touches the ball next
  // --------------------------------------------------------------------------------------------
  _resolvePending(receiverId) {
    const pend = this.pending;
    if (!pend) return;
    const rec = this._rec(receiverId);
    if (!rec) return;
    this.pending = null;
    const passer = this._rec(pend.passerId);
    if (!passer) return;
    if (rec.id === passer.id) {
      passer.s.passes = Math.max(0, passer.s.passes - 1); // played it to himself: not a pass
      return;
    }
    if (rec.team === pend.team) {
      passer.s.passesCompleted += 1;
      const list = this.recentPasses[pend.team];
      list.push({ passerId: passer.id, receiverId: rec.id, t: this.t, keyCounted: false });
      if (list.length > 8) list.shift();
    } else {
      this.recentPasses[pend.team].length = 0; // possession lost
    }
  }

  _failPending() {
    if (!this.pending) return;
    const team = this.pending.team;
    this.pending = null;
    this.recentPasses[team].length = 0;
  }

  _startPass(passerId) {
    const rec = this._rec(passerId);
    if (!rec) return;
    this._resolvePending(passerId); // one-touch: he received the previous one
    rec.s.passes += 1;
    this.pending = { passerId: rec.id, team: rec.team, t: this.t };
  }

  _gainPossession(id) {
    const rec = this._rec(id);
    if (!rec) return;
    this._resolvePending(id);
    // opposition on the ball: the passing move is over
    this.recentPasses[other(rec.team)].length = 0;
  }

  // --------------------------------------------------------------------------------------------
  // Events
  // --------------------------------------------------------------------------------------------
  handleEvent(evt) {
    const type = evt?.type;
    if (!type || evt.shootout) return; // penalty shootout kicks are not match stats
    const pid = evt.playerId ?? null;

    switch (type) {
      case 'kickoff':
      case 'second_half':
      case 'whistle':
      case 'halftime':
      case 'fulltime':
        this.pending = null;
        this.recentPasses.red.length = 0;
        this.recentPasses.blue.length = 0;
        this.ownerId = null;
        break;

      case 'lineup':
        this._lineup(evt);
        break;

      case 'pass':
        this._startPass(pid);
        break;

      case 'kick': {
        if (evt.kind === 'lob') this._startPass(pid);
        // clearance / punch / block: a touch that ends a pending pass, not a pass itself
        else if (pid) this._resolvePending(pid);
        break;
      }

      case 'shot': {
        const rec = this._rec(pid);
        if (!rec) break;
        this._resolvePending(pid);
        this.pending = null;
        rec.s.shots += 1;
        rec.s.xg += shotXg(rec.team, evt.pos, evt.kind);
        if (this._engineDelta('onTarget', rec.team) > 0) rec.s.onTarget += 1;
        if (evt.kind === 'super') rec.s.superShots += 1;
        if (evt.kind === 'hyper') rec.s.hyperShots += 1;
        rec.lastShotKind = evt.kind || 'shot';
        rec.lastShotT = this.t;
        // key pass: the last completed team-mate pass to the shooter, shortly before
        const list = this.recentPasses[rec.team];
        const last = list[list.length - 1];
        if (last && last.receiverId === rec.id && !last.keyCounted && this.t - last.t <= KEY_PASS_WINDOW_SEC) {
          last.keyCounted = true;
          const passer = this._rec(last.passerId);
          if (passer) passer.s.keyPasses += 1;
        }
        break;
      }

      case 'save': {
        const rec = this._rec(pid);
        if (!rec) break;
        this._resolvePending(pid);
        this.pending = null;
        if (this._engineDelta('saves', rec.team) > 0) {
          rec.s.saves += 1;
          if (evt.spectacular) rec.s.spectacularSaves += 1;
        }
        break;
      }

      case 'tackle': {
        const rec = this._rec(pid);
        if (!rec) break;
        if (evt.success) {
          rec.s.tacklesWon += 1;
          const victim = this._rec(evt.fromId);
          if (victim) victim.s.dispossessed += 1;
          this._gainPossession(pid);
          this.ownerId = rec.id;
        } else {
          rec.s.tackles += 1;
        }
        if (evt.foul) this._foul(evt, rec);
        break;
      }

      case 'tackle_fail': {
        const rec = this._rec(pid);
        if (rec) rec.s.tacklesFailed += 1;
        break;
      }

      case 'interception': {
        const rec = this._rec(pid);
        if (!rec) break;
        rec.s.interceptions += 1;
        this._gainPossession(pid);
        this.ownerId = rec.id;
        break;
      }

      case 'throw_in':
      case 'corner':
      case 'goal_kick':
        // a pass that ran out of play is incomplete
        this._failPending();
        if (type === 'corner' && (evt.team === 'red' || evt.team === 'blue')) this.team[evt.team].corners += 1;
        this.ownerId = null;
        break;

      case 'free_kick':
      case 'penalty':
        // whistle for a foul: whatever was in flight is dead
        this.pending = null;
        this.ownerId = null;
        break;

      case 'goal':
        this._goal(evt);
        break;

      case 'foul':
        // (PRZYWILEJ KORZYŚCI brought back: counted when it happened, the 'advantage' event)
        if (!evt.advantageBack) this._foul(evt);
        break;

      case 'advantage':
        this._foul(evt); // a foul all the same, the referee just played on (fouls.js)
        break;

      case 'var_decision':
        // the VAR took the foul back (varCore.js): no foul for him after all
        if (evt.outcome !== 'stands') this._unfoul(evt);
        break;

      case 'card':
      case 'yellow_card':
      case 'red_card':
      case 'booking':
        this._card(evt, type);
        break;

      default:
        break;
    }
  }

  _offender(evt, fallbackRec = null) {
    const id = evt.offenderId ?? evt.foulerId ?? evt.byId ?? evt.playerId ?? null;
    return this._rec(id) || fallbackRec;
  }

  _foul(evt, fallbackRec = null) {
    const rec = this._offender(evt, fallbackRec);
    const team = rec?.team || (evt.team === 'red' || evt.team === 'blue' ? evt.team : null);
    if (!team) return;
    this.foulsSeen = true;
    this.team[team].fouls += 1;
    if (rec) rec.s.fouls += 1;
    if (evt.card) this._card({ ...evt, playerId: rec?.id ?? evt.playerId }, 'card');
  }

  _unfoul(evt) {
    const rec = this._rec(evt.foulerId);
    const team = rec?.team || (evt.foulTeam === 'red' || evt.foulTeam === 'blue' ? evt.foulTeam : null);
    if (!team) return;
    this.team[team].fouls = Math.max(0, this.team[team].fouls - 1);
    if (rec) rec.s.fouls = Math.max(0, rec.s.fouls - 1);
  }

  _card(evt, type) {
    const raw = String(evt.card ?? evt.color ?? evt.colour ?? evt.kind ?? (type === 'red_card' ? 'red' : 'yellow')).toLowerCase();
    const isRed = raw.includes('red') || raw.includes('czerw') || raw === 'second_yellow';
    const rec = this._offender(evt);
    const team = rec?.team || (evt.team === 'red' || evt.team === 'blue' ? evt.team : null);
    if (!team) return;
    this.cardsSeen = true;
    if (isRed) {
      this.team[team].red += 1;
      if (rec) rec.s.red += 1;
      if (evt.secondYellow) {
        // second booking: the yellow counts too (same as the engine's yellowCards)
        this.team[team].yellow += 1;
        if (rec) rec.s.yellow += 1;
      }
    } else {
      this.team[team].yellow += 1;
      if (rec) rec.s.yellow += 1;
    }
  }

  _goal(evt) {
    const scoringTeam = evt.team === 'blue' ? 'blue' : 'red';
    const concedingTeam = other(scoringTeam);
    this._syncRoster(this.engine?.players);
    const scorer = this._recByData(evt.player, evt.isOwnGoal ? concedingTeam : scoringTeam);

    for (const r of this.players.values()) if (r.team === concedingTeam && !r.subOff) r.s.conceded += 1;

    if (evt.isOwnGoal) {
      if (scorer) scorer.s.ownGoals += 1;
    } else if (scorer) {
      this._resolvePending(scorer.id);
      scorer.s.goals += 1;
      if ((scorer.lastShotKind === 'super' || scorer.lastShotKind === 'hyper') && this.t - (scorer.lastShotT ?? -99) < 6) {
        scorer.s.specialGoals += 1;
      }
      // assist: the latest completed pass by a team-mate within the window
      const list = this.recentPasses[scoringTeam];
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (this.t - p.t > ASSIST_WINDOW_SEC) break;
        if (p.passerId === scorer.id) continue;
        const passer = this._rec(p.passerId);
        if (passer && passer.team === scoringTeam) {
          passer.s.assists += 1;
          if (!p.keyCounted && p.receiverId === scorer.id) {
            p.keyCounted = true;
            passer.s.keyPasses += 1;
          }
          scorer.lastAssistBy = passer.id;
        }
        break;
      }
    }
    this.pending = null;
    this.recentPasses.red.length = 0;
    this.recentPasses.blue.length = 0;
    this.ownerId = null;
  }

  // --------------------------------------------------------------------------------------------
  // Per-frame snapshot: ownership changes + distance covered
  // --------------------------------------------------------------------------------------------
  update(state, dt = 0) {
    if (!state || !Array.isArray(state.players)) return;
    if (this.players.size === 0) this._syncRoster(state.players);
    const phase = state.phase;
    const live = phase === 'playing' || phase === 'set_piece';
    if (phase === 'playing') this.t += Math.max(0, dt);

    let owner = null;
    for (const p of state.players) {
      if (p.hasBall) owner = p;
      if (!p.pos) continue;
      const last = this.lastPos.get(p.id);
      if (live && last && !p.sentOff) {
        const d = Math.hypot(p.pos.x - last.x, p.pos.z - last.z);
        if (d < MAX_STEP_UNITS) {
          const rec = this.players.get(p.id) || this._rec(p.id);
          if (rec) rec.s.distance += d;
        }
      }
      if (last) {
        last.x = p.pos.x;
        last.z = p.pos.z;
      } else {
        this.lastPos.set(p.id, { x: p.pos.x, z: p.pos.z });
      }
    }

    const ownerId = owner ? owner.id : null;
    if (ownerId && ownerId !== this.ownerId && phase === 'playing') this._gainPossession(ownerId);
    this.ownerId = ownerId;
  }

  // --------------------------------------------------------------------------------------------
  // Ratings + summary
  // --------------------------------------------------------------------------------------------
  _rating(rec, result) {
    const s = rec.s;
    const W = RATING;
    const soft = (x, capPos, capNeg = capPos) => (x >= 0 ? capPos * (1 - Math.exp(-x / capPos)) : Math.max(-capNeg, x));
    let r = W.BASE;
    r += s.goals * W.GOAL + s.assists * W.ASSIST + soft(s.keyPasses * W.KEY_PASS, W.KEY_PASS_CAP);
    r += s.specialGoals * W.SPECIAL_GOAL;
    const nonGoalOnTarget = Math.max(0, s.onTarget - s.goals);
    r += nonGoalOnTarget * W.SHOT_ON_TARGET + Math.max(0, s.shots - s.onTarget) * W.SHOT_OFF_TARGET;
    const failed = Math.max(0, s.passes - s.passesCompleted);
    r += soft(s.passesCompleted * W.PASS_COMPLETED + failed * W.PASS_FAILED, W.PASS_CAP.pos, W.PASS_CAP.neg);
    if (s.passes >= W.PASS_ACC_MIN_ATTEMPTS) r += (s.passesCompleted / s.passes - W.PASS_ACC_PIVOT) * W.PASS_ACC_WEIGHT;
    r += soft(s.tacklesWon * W.TACKLE_WON + s.tacklesFailed * W.TACKLE_FAILED + s.interceptions * W.INTERCEPTION, W.DEFENCE_CAP);
    r += Math.max(-W.DISPOSSESSED_CAP, s.dispossessed * W.DISPOSSESSED);
    r += soft(s.saves * W.SAVE + s.spectacularSaves * W.SAVE_SPECTACULAR, W.SAVE_CAP);
    r += s.conceded * (W.CONCEDED[rec.role] ?? 0);
    if (s.conceded === 0) r += W.CLEAN_SHEET[rec.role] ?? 0;
    r += s.ownGoals * W.OWN_GOAL;
    r += s.fouls * W.FOUL + s.yellow * W.YELLOW + s.red * W.RED;
    r += W.RESULT[result] ?? 0;
    return Math.round(Math.min(W.MAX, Math.max(W.MIN, r)) * 10) / 10;
  }

  /** Everything the full-time screen needs. `state` = engine snapshot (score, possession). */
  getSummary(state = null) {
    this._syncRoster(this.engine?.players || state?.players);
    const score = state?.score || this.engine?.score || { red: 0, blue: 0 };
    const winner = score.red > score.blue ? 'red' : score.blue > score.red ? 'blue' : null;
    const resultOf = (team) => (!winner ? 'draw' : winner === team ? 'win' : 'loss');

    // the six on the pitch at the end in slot order, then the men taken off at half time
    const players = Array.from(this.players.values())
      .sort((a, b) => (a.team !== b.team ? (a.team === 'red' ? -1 : 1) : (a.subOff ? 1 : 0) - (b.subOff ? 1 : 0) || a.slotIndex - b.slotIndex))
      .map((rec) => {
        const s = { ...rec.s, distance: Math.round(rec.s.distance) };
        const passAcc = s.passes > 0 ? Math.round((s.passesCompleted / s.passes) * 100) : null;
        return {
          id: rec.id,
          team: rec.team,
          slot: rec.slot,
          role: rec.role,
          slotIndex: rec.slotIndex,
          data: rec.data,
          subOff: Boolean(rec.subOff),
          subOn: Boolean(rec.subOn),
          stats: s,
          passAcc,
          rating: this._rating(rec, resultOf(rec.team)),
        };
      });

    const poss = state?.stats?.possessionSec || this.engine?.stats?.possessionSec || { red: 0, blue: 0 };
    const pr = Number(poss.red) || 0;
    const pb = Number(poss.blue) || 0;
    const possRed = pr + pb > 0.01 ? Math.round((pr / (pr + pb)) * 100) : 50;

    const teams = {};
    for (const team of TEAMS) {
      const mine = players.filter((p) => p.team === team);
      const sum = (k) => mine.reduce((a, p) => a + (p.stats[k] || 0), 0);
      const passes = sum('passes');
      const completed = sum('passesCompleted');
      teams[team] = {
        goals: score[team] ?? 0,
        possession: team === 'red' ? possRed : 100 - possRed,
        shots: sum('shots'),
        onTarget: sum('onTarget'),
        xg: Math.round(sum('xg') * 100) / 100,
        passes,
        passesCompleted: completed,
        passAcc: passes > 0 ? Math.round((completed / passes) * 100) : 0,
        tacklesWon: sum('tacklesWon'),
        interceptions: sum('interceptions'),
        saves: sum('saves'),
        corners: this.team[team].corners,
        fouls: Math.max(this.team[team].fouls, sum('fouls')),
        yellow: this.team[team].yellow,
        red: this.team[team].red,
        superShots: sum('superShots') + sum('hyperShots'),
        distance: sum('distance'),
        avgRating: mine.length ? Math.round((mine.reduce((a, p) => a + p.rating, 0) / mine.length) * 10) / 10 : 0,
      };
    }

    // Player of the match: best rating, the winners nudged up; ties -> goals, assists, saves
    let motm = null;
    let best = -Infinity;
    for (const p of players) {
      const score2 =
        p.rating +
        (winner && p.team === winner ? RATING.MOTM_WINNER_BONUS : 0) +
        p.stats.goals * 0.001 +
        p.stats.assists * 0.0005 +
        p.stats.saves * 0.0002;
      if (score2 > best) {
        best = score2;
        motm = p;
      }
    }

    return {
      score: { red: score.red ?? 0, blue: score.blue ?? 0 },
      winner,
      teams,
      players,
      motm: motm ? { ...motm, headline: headlineStats(motm) } : null,
      showFouls: this.foulsSeen || teams.red.fouls + teams.blue.fouls > 0,
      showCards: this.cardsSeen || teams.red.yellow + teams.red.red + teams.blue.yellow + teams.blue.red > 0,
      showSuper: teams.red.superShots + teams.blue.superShots > 0,
    };
  }
}

// --------------------------------------------------------------------------------------------------
// Polish headline stats: "2 gole · 1 asysta · 87% podań"
// --------------------------------------------------------------------------------------------------
export function plural(n, one, few, many) {
  const a = Math.abs(n);
  if (a === 1) return one;
  const d = a % 10;
  const dd = a % 100;
  if (d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14)) return few;
  return many;
}

// Polish plural, or the English one / other form
const plu = (n, one, few, many, en1, enN) => (isEn ? (Math.abs(n) === 1 ? en1 : enN) : plural(n, one, few, many));

export function headlineStats(p) {
  const s = p.stats;
  const out = [];
  if (s.goals) out.push(`${s.goals} ${plu(s.goals, 'gol', 'gole', 'goli', 'goal', 'goals')}`);
  if (s.assists) out.push(`${s.assists} ${plu(s.assists, 'asysta', 'asysty', 'asyst', 'assist', 'assists')}`);
  if (s.saves) out.push(`${s.saves} ${plu(s.saves, 'obrona', 'obrony', 'obron', 'save', 'saves')}`);
  if (p.role === 'GK' && s.conceded === 0) out.push(t('czyste konto'));
  const wins = s.tacklesWon + s.interceptions;
  if (out.length < 3 && wins >= 2) {
    out.push(`${wins} ${plu(wins, 'odzyskana piłka', 'odzyskane piłki', 'odzyskanych piłek', 'recovery', 'recoveries')}`);
  }
  if (out.length < 3 && p.passAcc != null && s.passes >= 3) out.push(t('{n}% podań', { n: p.passAcc }));
  if (out.length < 3 && s.keyPasses && !s.assists) out.push(`${s.keyPasses} ${plu(s.keyPasses, 'kluczowe podanie', 'kluczowe podania', 'kluczowych podań', 'key pass', 'key passes')}`);
  if (out.length < 3 && s.onTarget) out.push(`${s.onTarget} ${plu(s.onTarget, 'celny strzał', 'celne strzały', 'celnych strzałów', 'shot on target', 'shots on target')}`);
  if (out.length < 2 && s.distance > 0) out.push(t('{n} m przebiegnięte', { n: s.distance }));
  return out.slice(0, 3);
}
