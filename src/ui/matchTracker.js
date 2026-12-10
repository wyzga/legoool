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
//   - MAPA GRY: every ~0.25 s of live play (phase 'playing', the clock running: no pause, celebration or
//     replay) the ball's spot and the side on it (the owner, else the last touch) into a 12 × 8 grid and the
//     pitch's three thirds, folded to the 1st half's ends (red's goal on the left), so the 2nd half's change
//     of ends does not smear it;
//   - the match's timeline: goals (scorer, minute), posts / bars, yellow / red cards and the KRAKOSKA PIŁKA
//     runs (7+ passes in a row), from the same events and states as above.
//
// getAnalysis(summary) -> { shots, streak: { red, blue }, mvpTitle, map, timeline } for renderMatchSummary.
import { t } from '../i18n.js';

export const TRACKER_TUNING = Object.freeze({
  SHOT_RESOLVE_SEC: 3.2, // a shot not resolved by a goal / save / woodwork within this: a miss
  WOODWORK_GOAL_SEC: 2.2, // a goal this soon after the woodwork: still that shot's goal
  MAX_SHOTS: 120,
  SAMPLE_SEC: 0.25, // MAPA GRY: one sample of the ball per this much live play
  GRID_COLS: 12,
  GRID_ROWS: 8,
  COMBO_PASSES: 7, // a KRAKOSKA PIŁKA run on the timeline (passCombo.js PASS_COMBO_TUNING.PASSES)
  MAX_EVENTS: 80,
});

// the pitch (constants.js PITCH: 60 × 38); golden-goal periods of 60 s = 15 broadcast minutes (matchEngine.js)
const HALF_LENGTH = 30;
const HALF_WIDTH = 19;
const GOLDEN_GOAL_PERIOD_SEC = 60;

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
    this._run = { team: null, n: 0, ownerId: null, entry: null };
    this.attackDir = { red: 1, blue: -1 };
    this._shootout = false; // penalty shootout: its kicks are not the match's shots
    this.shootoutPlayed = false;
    // MAPA GRY: ball samples per grid cell by the side on the ball (none: loose, nobody touched it yet)
    const cells = T.GRID_COLS * T.GRID_ROWS;
    this.heat = { red: new Array(cells).fill(0), blue: new Array(cells).fill(0), none: new Array(cells).fill(0) };
    this.thirds = [0, 0, 0]; // samples by third: under red's goal, the middle, under blue's goal
    this.samples = 0;
    this._sampleAcc = 0;
    this.flow = []; // per broadcast minute: [sum, n] of the push (+1: red at the rival goal, -1: blue at red's)
    // the timeline: { kind: 'goal' | 'woodwork' | 'yellow' | 'red' | 'combo', team, minute, t, ... }
    this.events = [];
    this.clock = { clockSec: 0, half: 1, halfDurationSec: 0, extraTime: 0 };
    this._names = new Map(); // player id -> roster data (the woodwork's shooter)
    this._lastTouch = null;
  }

  /** Broadcast minute of the current clock (as matchEngine.matchMinute: 1..90, extra time 91..), null: no clock yet. */
  minute() {
    const c = this.clock;
    const H = Number(c.halfDurationSec) || 0;
    if (!(H > 0)) return null;
    const sec = Math.max(1, Number(c.clockSec) || 0);
    if ((c.half || 1) <= 2 || sec <= H * 2) return Math.min(90, Math.max(1, Math.ceil((sec / (H * 2)) * 90)));
    const n = (c.half || 3) - 2;
    return Math.min(90 + 15 * n, Math.max(91, 90 + Math.ceil(((sec - H * 2) / GOLDEN_GOAL_PERIOD_SEC) * 15)));
  }

  _addEvent(e) {
    if (this.events.length >= T.MAX_EVENTS) return null;
    const m = Number(e.minute);
    const minute = Number.isFinite(m) && m > 0 ? Math.round(m) : this.minute() ?? 1;
    const rec = { ...e, minute, t: this.t };
    this.events.push(rec);
    return rec;
  }

  /** One ball sample into the grid and the thirds (pitch coordinates of the shown state). */
  sample(x, z, side) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    // folded to the 1st half's ends (a 180° turn, as sides.js mirrorSpot): red's own goal on the left
    const k = this.attackDir.red < 0 ? -1 : 1;
    const fx = Math.max(-HALF_LENGTH, Math.min(HALF_LENGTH, x * k));
    const fz = Math.max(-HALF_WIDTH, Math.min(HALF_WIDTH, z * k));
    const col = Math.min(T.GRID_COLS - 1, Math.max(0, Math.floor(((fx + HALF_LENGTH) / (HALF_LENGTH * 2)) * T.GRID_COLS)));
    const row = Math.min(T.GRID_ROWS - 1, Math.max(0, Math.floor(((fz + HALF_WIDTH) / (HALF_WIDTH * 2)) * T.GRID_ROWS)));
    const team = teamOf(side) || 'none';
    this.heat[team][row * T.GRID_COLS + col] += 1;
    const third = fx < -HALF_LENGTH / 3 ? 0 : fx > HALF_LENGTH / 3 ? 2 : 1;
    this.thirds[third] += 1;
    this.samples += 1;
    // the match's flow: where the ball is (3/4) and who has it (1/4), per minute
    const m = this.minute();
    if (m != null && m <= 240) {
      const push = 0.75 * (fx / HALF_LENGTH) + 0.25 * (team === 'red' ? 1 : team === 'blue' ? -1 : 0);
      const f = this.flow[m] || (this.flow[m] = [0, 0]);
      f[0] += push;
      f[1] += 1;
    }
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
    if (type === 'shootout_start') {
      this._shootout = true;
      this.shootoutPlayed = true;
    }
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
      case 'crossbar': {
        const team = pend ? pend.team : teamOf(evt.team) || teamOf(this._lastTouch);
        // one entry per shot on the timeline (the ball may rattle the post and the bar)
        const prev = this.events[this.events.length - 1];
        if (team && !(prev && prev.kind === 'woodwork' && this.t - prev.t < 1.2)) {
          this._addEvent({
            kind: 'woodwork',
            team,
            bar: type === 'crossbar' || Boolean(evt.bar),
            player: pend?.playerId ? this._names.get(pend.playerId) || null : null,
          });
        }
        if (pend) {
          pend.outcome = 'woodwork';
          pend.wwT = this.t;
          const p = this._p(pend.playerId);
          if (p) p.woodwork += 1;
        }
        break;
      }
      case 'card': {
        const team = teamOf(evt.team);
        if (team) {
          this._addEvent({
            kind: evt.card === 'red' ? 'red' : 'yellow',
            team,
            minute: evt.minute,
            secondYellow: Boolean(evt.secondYellow),
            player: evt.player || (evt.playerId ? this._names.get(evt.playerId) : null) || null,
          });
        }
        break;
      }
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
        this._timelineGoal(evt, team);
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

  /** A goal on the timeline (online both 'goal' and 'goal_scored' come for one goal: one entry). */
  _timelineGoal(evt, team) {
    if (!team) return;
    const score = evt.score && Number.isFinite(evt.score.red) ? `${evt.score.red}-${evt.score.blue}` : null;
    const dup = this.events.some(
      (e) => e.kind === 'goal' && e.team === team && (score && e.score ? e.score === score : Math.abs(this.t - e.t) < 1.5)
    );
    if (dup) return;
    this._addEvent({ kind: 'goal', team, minute: evt.minute, player: evt.player || null, ownGoal: Boolean(evt.isOwnGoal), score });
  }

  _endRun() {
    this._run.team = null;
    this._run.n = 0;
    this._run.ownerId = null;
    this._run.entry = null;
  }

  /** Per frame with the state being shown (offline engine snapshot / online interpolated). dt = match time. */
  update(state, dt = 0) {
    if (!state) return;
    if (state.shootout) {
      this._shootout = true;
      this.shootoutPlayed = true;
    }
    if (state.attackDir && Number.isFinite(state.attackDir.red)) {
      this.attackDir = { red: state.attackDir.red, blue: Number.isFinite(state.attackDir.blue) ? state.attackDir.blue : -state.attackDir.red };
    }
    if (Number.isFinite(state.clockSec)) {
      const c = this.clock;
      c.clockSec = state.clockSec;
      if (Number.isFinite(state.half)) c.half = state.half;
      if (Number.isFinite(state.halfDurationSec)) c.halfDurationSec = state.halfDurationSec;
      if (Number.isFinite(state.extraTime)) c.extraTime = Math.max(c.extraTime, state.extraTime);
    }
    if (state.ball?.lastTouchTeam) this._lastTouch = state.ball.lastTouchTeam;
    if (Array.isArray(state.players) && this._names.size < state.players.length) {
      for (const p of state.players) if (p?.id && p.data && !this._names.has(p.id)) this._names.set(p.id, p.data);
    }
    if (state.phase !== 'playing') {
      if (state.phase !== 'set_piece') this._endRun();
      return;
    }
    const step = Math.max(0, Number(dt) || 0);
    this.t += step;
    const owner = Array.isArray(state.players) ? state.players.find((p) => p.hasBall) : null;
    // MAPA GRY: a sample per SAMPLE_SEC of live play (dt is 0 while paused; a long frame adds at most 4)
    if (step > 0 && !this._shootout && state.ball?.pos) {
      this._sampleAcc = Math.min(this._sampleAcc + step, T.SAMPLE_SEC * 4);
      while (this._sampleAcc >= T.SAMPLE_SEC) {
        this._sampleAcc -= T.SAMPLE_SEC;
        this.sample(Number(state.ball.pos.x), Number(state.ball.pos.z), owner?.team || state.ball.lastTouchTeam || null);
      }
    }
    const pend = this.pending != null ? this.shots[this.pending] : null;
    if (pend) {
      const age = this.t - pend.t;
      if (pend.outcome === 'woodwork' ? this.t - (pend.wwT ?? pend.t) > T.WOODWORK_GOAL_SEC : age > T.SHOT_RESOLVE_SEC) {
        this._resolve(pend.outcome === 'woodwork' ? 'woodwork' : 'miss');
        this.pending = null;
      }
    }
    // KRAKOSKA PIŁKA: the ball from one team-mate to another in a row (as passCombo.js counts it)
    if (!owner || owner.id === this._run.ownerId) return;
    const team = teamOf(owner.team);
    if (team && team === this._run.team && this._run.ownerId != null) {
      this._run.n += 1;
      if (this._run.n > this.streak[team]) this.streak[team] = this._run.n;
      // on the timeline from the 7th pass (where the banner goes up), its length kept up to date
      if (this._run.entry) this._run.entry.n = this._run.n;
      else if (this._run.n >= T.COMBO_PASSES && !this._shootout) this._run.entry = this._addEvent({ kind: 'combo', team, n: this._run.n });
    } else {
      this._run.n = 0;
      this._run.entry = null;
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
      map: this.getMap(),
      timeline: this.getTimeline(),
    };
  }

  /** MAPA GRY: the grid (red's goal on the left), the thirds in % (sum 100) and each third's share of the ball. */
  getMap() {
    const cols = T.GRID_COLS;
    const rows = T.GRID_ROWS;
    const zoneTeams = [0, 1, 2].map(() => ({ red: 0, blue: 0 }));
    for (let i = 0; i < cols * rows; i++) {
      const c = i % cols;
      const z = c < cols / 3 ? 0 : c >= (cols * 2) / 3 ? 2 : 1;
      zoneTeams[z].red += this.heat.red[i];
      zoneTeams[z].blue += this.heat.blue[i];
    }
    return {
      cols,
      rows,
      samples: this.samples,
      red: this.heat.red.slice(),
      blue: this.heat.blue.slice(),
      none: this.heat.none.slice(),
      zones: this.samples ? percentages(this.thirds) : null,
      // [red %, blue %] of the ball in each third (null: nobody on it there)
      zoneTeams: zoneTeams.map((z) => (z.red + z.blue ? percentages([z.red, z.blue]) : null)),
    };
  }

  /** The timeline: events by minute, its length (90, or to the end of extra time) and the half-time mark. */
  getTimeline() {
    const extra = Math.max(this.clock.extraTime || 0, (this.clock.half || 1) > 2 ? this.clock.half - 2 : 0);
    const events = this.events
      .map((e) => ({
        kind: e.kind,
        team: e.team,
        minute: e.minute,
        player: e.player || null,
        ownGoal: Boolean(e.ownGoal),
        bar: Boolean(e.bar),
        secondYellow: Boolean(e.secondYellow),
        n: e.n || 0,
      }))
      .sort((a, b) => a.minute - b.minute);
    const last = events.length ? events[events.length - 1].minute : 0;
    // the flow: the mean push of each minute with play in it (-1..1)
    const flow = [];
    this.flow.forEach((f, m) => {
      if (f && f[1] > 0) flow.push({ m, v: Math.round((f[0] / f[1]) * 100) / 100 });
    });
    const lastFlow = flow.length ? flow[flow.length - 1].m : 0;
    return { end: Math.max(90, 90 + extra * 15, last, lastFlow), halfMinute: 45, extra, shootout: this.shootoutPlayed, events, flow };
  }
}

/** Whole percentages of counts that add up to exactly 100 (largest remainder); nothing counted: zeros. */
export function percentages(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return counts.map(() => 0);
  const raw = counts.map((c) => (c / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k][1]] += 1;
  return out;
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
