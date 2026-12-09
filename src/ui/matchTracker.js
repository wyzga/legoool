// MAPA STRZAŁÓW + PIŁKARZ MECZU — a light client-side collector for the full-time card (matchSummary.js).
//
// Fed by main.js with what this page already receives — the match events (offline: engine.onEvent; online:
// the server's event batches, same shapes, 'goal_scored' for the goal) and one state per frame (the ball's
// owner, attack directions) — so it works offline, in a two-player match and online without a single change
// to the server or the protocol. It never writes to the engine.
//
// It keeps:
//   - every shot: who, from where (pitch coordinates folded so the shooter attacks +X) and how it ended —
//     'goal' | 'woodwork' (post / bar, no goal) | 'save' (the keeper) | 'miss' (wide, over, blocked, out);
//   - the longest KRAKOSKA PIŁKA run of each side: completed passes in a row (passCombo.js counts the same
//     way: the ball from one team-mate to another, any rival touch or stoppage ends it);
//   - per player: volleys / headers at goal, golden volleys, woodwork hits, one-twos (klepka) and the skill
//     moves that fooled somebody — for the player of the match's title (mvpTitle).
//
// getAnalysis(summary) -> { shots, streak: { red, blue }, mvpTitle } for renderMatchSummary.
import { t } from '../i18n.js';

export const TRACKER_TUNING = Object.freeze({
  SHOT_RESOLVE_SEC: 3.2, // a shot not resolved by a goal / save / woodwork within this: a miss
  WOODWORK_GOAL_SEC: 2.2, // a goal this soon after the woodwork: still that shot's goal
  MAX_SHOTS: 120,
});

const T = TRACKER_TUNING;
const SHOT_KINDS_AERIAL = new Set(['header', 'dive']);
const SHOT_KINDS_VOLLEY = new Set(['volley', 'scissor', 'bicycle']);
const RESTARTS = new Set(['throw_in', 'corner', 'goal_kick', 'free_kick', 'free_kick_quick', 'penalty', 'kickoff', 'second_half', 'whistle', 'halftime', 'fulltime']);

const other = (team) => (team === 'red' ? 'blue' : 'red');
const teamOf = (v) => (v === 'blue' ? 'blue' : v === 'red' ? 'red' : null);

function emptyPlayer() {
  return { volleys: 0, volleyGoals: 0, golden: 0, headers: 0, headerGoals: 0, woodwork: 0, oneTwos: 0, skills: 0, shots: 0, goals: 0 };
}

export class MatchTracker {
  constructor() {
    this.reset();
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') window.__matchTracker = this;
  }

  reset() {
    this.t = 0;
    this.shots = []; // { team, playerId, x, z, kind, outcome, t, golden }
    this.pending = null; // the shot in flight: index into shots
    this.players = new Map(); // id -> emptyPlayer()
    this.streak = { red: 0, blue: 0 }; // longest pass runs
    this._run = { team: null, n: 0, ownerId: null };
    this.attackDir = { red: 1, blue: -1 };
    this._shootout = false; // penalty shootout: its kicks are not the match's shots
  }

  _p(id) {
    if (!id) return null;
    let r = this.players.get(id);
    if (!r) {
      r = emptyPlayer();
      this.players.set(id, r);
    }
    return r;
  }

  _resolve(outcome) {
    const s = this.pending != null ? this.shots[this.pending] : null;
    if (!s) return;
    if (outcome === 'goal' || s.outcome == null || s.outcome === 'woodwork') {
      // a woodwork hit stays the outcome unless the shot still went in
      if (!(s.outcome === 'woodwork' && outcome === 'miss')) s.outcome = outcome;
    }
    if (outcome !== 'woodwork') this.pending = null;
  }

  /** One match event (offline engine event or online server event; same shapes). */
  handleEvent(evt) {
    const type = evt?.type;
    if (!type) return;
    if (type === 'shootout_start') this._shootout = true;
    if (this._shootout || evt.shootout) return; // penalty shootout kicks are not the match's shots
    const pend = this.pending != null ? this.shots[this.pending] : null;
    switch (type) {
      case 'shot': {
        const team = teamOf(evt.team);
        if (!team) break;
        if (pend) this._resolve(pend.outcome === 'woodwork' ? 'woodwork' : 'miss');
        this.pending = null;
        const dir = this.attackDir[team] || (team === 'red' ? 1 : -1);
        const x = Number(evt.pos?.x);
        const z = Number(evt.pos?.z);
        const kind = String(evt.kind || 'shot');
        const s = {
          team,
          playerId: evt.playerId || null,
          // folded so the shooter attacks +X (the map draws red to the right, blue mirrored to the left)
          x: Number.isFinite(x) ? x * dir : 0,
          z: Number.isFinite(z) ? z * dir : 0,
          kind,
          outcome: null,
          t: this.t,
          golden: Boolean(evt.volleyPerfect),
        };
        this.shots.push(s);
        if (this.shots.length > T.MAX_SHOTS) this.shots.shift();
        this.pending = this.shots.length - 1;
        const p = this._p(s.playerId);
        if (p) {
          p.shots += 1;
          if (SHOT_KINDS_VOLLEY.has(kind)) p.volleys += 1;
          if (SHOT_KINDS_AERIAL.has(kind)) p.headers += 1;
          if (s.golden) p.golden += 1;
        }
        break;
      }
      case 'aerial': {
        // ZŁOTY WOLEJ flag (the 'shot' of the same volley carries it too; this is the fallback)
        if (evt.volleyPerfect && pend && pend.playerId === evt.playerId && !pend.golden) {
          pend.golden = true;
          const p = this._p(evt.playerId);
          if (p) p.golden += 1;
        }
        break;
      }
      case 'post':
      case 'crossbar':
        if (pend) {
          pend.outcome = 'woodwork';
          pend.wwT = this.t;
          const p = this._p(pend.playerId);
          if (p) p.woodwork += 1;
        }
        break;
      case 'save':
        if (pend && teamOf(evt.team) === other(pend.team)) this._resolve('save');
        break;
      case 'kick':
        // a block / a clearance off the line: the shot is over (a miss unless it hit the woodwork first)
        if (pend && evt.block && teamOf(evt.team) === other(pend.team)) this._resolve(pend.outcome === 'woodwork' ? 'woodwork' : 'miss');
        break;
      case 'near_miss':
        if (pend && pend.outcome !== 'woodwork') this._resolve('miss');
        break;
      case 'goal':
      case 'goal_scored': {
        const team = teamOf(evt.team);
        if (pend && team === pend.team && !evt.isOwnGoal) {
          this._resolve('goal');
          const p = this._p(pend.playerId);
          if (p) {
            p.goals += 1;
            if (SHOT_KINDS_VOLLEY.has(pend.kind)) p.volleyGoals += 1;
            if (SHOT_KINDS_AERIAL.has(pend.kind)) p.headerGoals += 1;
          }
        } else if (pend) {
          this._resolve(pend.outcome === 'woodwork' ? 'woodwork' : 'miss');
        }
        this.pending = null;
        this._endRun();
        break;
      }
      case 'one_two': {
        const a = this._p(evt.playerId);
        const b = this._p(evt.passerId);
        if (a) a.oneTwos += 1;
        if (b && evt.passerId !== evt.playerId) b.oneTwos += 1;
        break;
      }
      case 'skill_move':
        if (evt.beatId) {
          const p = this._p(evt.playerId);
          if (p) p.skills += 1;
        }
        break;
      default:
        if (RESTARTS.has(type)) {
          if (pend) this._resolve(pend.outcome === 'woodwork' ? 'woodwork' : 'miss');
          this._endRun();
        }
        break;
    }
  }

  _endRun() {
    this._run.team = null;
    this._run.n = 0;
    this._run.ownerId = null;
  }

  /** Per frame with the state being shown (offline engine snapshot / online interpolated). dt = match time. */
  update(state, dt = 0) {
    if (!state) return;
    if (state.shootout) this._shootout = true;
    if (state.attackDir && Number.isFinite(state.attackDir.red)) {
      this.attackDir = { red: state.attackDir.red, blue: Number.isFinite(state.attackDir.blue) ? state.attackDir.blue : -state.attackDir.red };
    }
    if (state.phase !== 'playing') {
      if (state.phase !== 'set_piece') this._endRun();
      return;
    }
    this.t += Math.max(0, Number(dt) || 0);
    const pend = this.pending != null ? this.shots[this.pending] : null;
    if (pend) {
      const age = this.t - pend.t;
      if (pend.outcome === 'woodwork' ? this.t - (pend.wwT ?? pend.t) > T.WOODWORK_GOAL_SEC : age > T.SHOT_RESOLVE_SEC) {
        this._resolve(pend.outcome === 'woodwork' ? 'woodwork' : 'miss');
        this.pending = null;
      }
    }
    // KRAKOSKA PIŁKA: the ball from one team-mate to another in a row (as passCombo.js counts it)
    const owner = Array.isArray(state.players) ? state.players.find((p) => p.hasBall) : null;
    if (!owner || owner.id === this._run.ownerId) return;
    const team = teamOf(owner.team);
    if (team && team === this._run.team && this._run.ownerId != null) {
      this._run.n += 1;
      if (this._run.n > this.streak[team]) this.streak[team] = this._run.n;
    } else {
      this._run.n = 0;
    }
    this._run.team = team;
    this._run.ownerId = owner.id;
  }

  /** Counters of one player (by id), zeros when none. */
  playerExtras(id) {
    return { ...emptyPlayer(), ...(this.players.get(id) || {}) };
  }

  /** Everything the full-time card adds: the shot map, the pass runs and the player of the match's title. */
  getAnalysis(summary = null) {
    // anything still in flight at the whistle is over now
    const shots = this.shots.map((s) => ({
      team: s.team,
      playerId: s.playerId,
      x: Math.round(s.x * 10) / 10,
      z: Math.round(s.z * 10) / 10,
      kind: s.kind,
      outcome: s.outcome === 'woodwork' || s.outcome === 'goal' || s.outcome === 'save' ? s.outcome : 'miss',
      golden: s.golden,
    }));
    const motm = summary?.motm || null;
    return {
      shots,
      streak: { ...this.streak },
      mvpTitle: motm ? mvpTitle(motm, this.playerExtras(motm.id), summary) : null,
    };
  }
}

// --------------------------------------------------------------------------------------------------
// The player of the match's title: the first rule that fits wins (ordered from the rarest feat down)
// --------------------------------------------------------------------------------------------------
export const MVP_TITLES = [
  {
    id: 'hattrick',
    title: () => t('Klasyczny hat-trick'),
    test: (s) => s.goals >= 3,
    why: (s) => t('gole w meczu: {n}', { n: s.goals }),
  },
  {
    id: 'wall',
    title: () => t('Mur w bramce'),
    test: (s, x, m) => m.role === 'GK' && (s.saves >= 3 || (s.saves >= 2 && s.conceded === 0)),
    why: (s) => (s.conceded === 0 ? t('obrony: {n}, czyste konto', { n: s.saves }) : t('obrony: {n}', { n: s.saves })),
  },
  {
    id: 'volley',
    title: () => t('Łowca wolejów'),
    test: (s, x) => x.volleyGoals >= 1 || x.golden >= 1 || x.volleys >= 2,
    why: (s, x) => (x.golden ? t('złoty wolej w meczu') : x.volleyGoals ? t('gol z woleja') : t('strzały z woleja: {n}', { n: x.volleys })),
  },
  {
    id: 'header',
    title: () => t('Król powietrza'),
    test: (s, x) => x.headerGoals >= 1 || x.headers >= 2,
    why: (s, x) => (x.headerGoals ? t('gol głową') : t('strzały głową: {n}', { n: x.headers })),
  },
  {
    id: 'posts',
    title: () => t('Kat słupków'),
    test: (s, x) => x.woodwork >= 2,
    why: (s, x) => t('słupki i poprzeczki: {n}', { n: x.woodwork }),
  },
  {
    id: 'klepka',
    title: () => t('Król klepki'),
    test: (s, x) => x.oneTwos >= 2,
    why: (s, x) => t('klepki: {n}', { n: x.oneTwos }),
  },
  {
    id: 'sniper',
    title: () => t('Snajper'),
    test: (s) => s.goals >= 2 || (s.goals >= 1 && s.shots > 0 && s.onTarget === s.shots && s.shots >= 2),
    why: (s) => t('gole / strzały: {g} / {n}', { g: s.goals, n: Math.max(s.shots, s.goals) }),
  },
  {
    id: 'magician',
    title: () => t('Czarodziej zwodów'),
    test: (s, x) => x.skills >= 3,
    why: (s, x) => t('udane zwody: {n}', { n: x.skills }),
  },
  {
    id: 'playmaker',
    title: () => t('Maestro podań'),
    test: (s) => s.assists >= 2 || (s.keyPasses >= 3 && s.assists >= 1),
    why: (s) => t('asysty: {n}', { n: s.assists }),
  },
  {
    id: 'hoover',
    title: () => t('Odkurzacz'),
    test: (s) => (s.tacklesWon || 0) + (s.interceptions || 0) >= 4,
    why: (s) => t('odzyskane piłki: {n}', { n: (s.tacklesWon || 0) + (s.interceptions || 0) }),
  },
  {
    id: 'metronome',
    title: () => t('Metronom'),
    test: (s, x, m) => s.passes >= 10 && m.passAcc != null && m.passAcc >= 88,
    why: (s, x, m) => t('celność podań: {n}%', { n: m.passAcc }),
  },
  {
    id: 'cleansheet',
    title: () => t('Spokój w obronie'),
    test: (s, x, m) => (m.role === 'GK' || m.role === 'DEF') && s.conceded === 0,
    why: () => t('czyste konto'),
  },
  {
    id: 'scorer',
    title: () => t('Bohater Reymonta'),
    test: (s) => s.goals >= 1,
    why: (s) => t('gol na wagę wyniku'),
  },
  {
    id: 'leader',
    title: () => t('Serce drużyny'),
    test: () => true,
    why: (s, x, m) => t('ocena {r}', { r: Number(m.rating || 0).toFixed(1) }),
  },
];

/** { id, title, why } for the player of the match (summary motm + the tracker's extras). */
export function mvpTitle(motm, extras = {}, summary = null) {
  const s = { goals: 0, assists: 0, saves: 0, conceded: 0, shots: 0, onTarget: 0, passes: 0, keyPasses: 0, tacklesWon: 0, interceptions: 0, ...(motm?.stats || {}) };
  const x = { ...emptyPlayer(), ...extras };
  for (const r of MVP_TITLES) {
    try {
      if (r.test(s, x, motm || {}, summary)) return { id: r.id, title: r.title(), why: r.why(s, x, motm || {}) };
    } catch {
      /* a field missing online: the next rule */
    }
  }
  return null;
}
