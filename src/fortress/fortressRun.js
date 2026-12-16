// Twierdza Reymonta: one attempt ("podejście") = the 17 clubs in a fresh random order, all at Reymonta.
// A win moves on, any defeat ends the attempt (sudden death); 17 wins = the fortress stands.
// Draws never happen: the engine plays one golden-goal extra-time period, then a penalty shootout
// (matchEngine.js goldenGoal + shootout options, shootout.js).
//
// Progress lives in localStorage (every access in try/catch: the game works without it):
//   run    { id, order[17], results[], status: 'active' | 'lost' | 'won', startedAt }
//   best   longest winning streak ever (one attempt = one streak)
//   titles attempts won 17/17
//   pending "match in progress" flag, written at kickoff, cleared with the result. Still there on the
//          next load (page refreshed / closed mid-match) -> the match counts as a defeat (forfeit)
//
// Leaving a fortress match early (pause menu "Przerwij", a refresh) is a defeat: the current score
// when Wisła is behind, otherwise a 0:3 walkover (forfeitScore).
import { DIFFICULTY, MATE_DIFFICULTY } from '../game/constants.js';
import { CLUB_IDS, getClub } from './clubs.js';

const STORAGE_KEY = 'hejwislagoool.twierdza.v1';
export const FORTRESS_LENGTH = 17;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function readStorage() {
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(data) {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** Score recorded for an abandoned match: the real one if Wisła is losing, else a 0:3 walkover. */
export function forfeitScore(score) {
  const red = Number(score?.red) || 0;
  const blue = Number(score?.blue) || 0;
  return blue > red ? { red, blue, walkover: false } : { red: 0, blue: 3, walkover: true };
}

function validPending(p, run) {
  return Boolean(
    p && run && run.status === 'active' && p.runId === run.id && p.matchIndex === run.results.length && p.clubId === run.order[p.matchIndex]
  );
}

function validRun(run) {
  if (!run || !Array.isArray(run.order) || run.order.length !== FORTRESS_LENGTH) return false;
  if (new Set(run.order).size !== FORTRESS_LENGTH || !run.order.every((id) => getClub(id))) return false;
  if (!Array.isArray(run.results) || run.results.length > FORTRESS_LENGTH) return false;
  return ['active', 'lost', 'won'].includes(run.status);
}

const goals = (v) => Math.min(99, Math.max(0, Math.trunc(Number(v)) || 0));

/**
 * The stored attempt rebuilt field by field: localStorage is shared by everything on this origin and
 * the ladder writes these values into HTML, so nothing is taken from it as is (numbers stay numbers,
 * no unknown keys, no markup).
 */
function cleanRun(run) {
  const results = run.results.map((r, i) => ({
    clubId: run.order[i],
    red: goals(r?.red),
    blue: goals(r?.blue),
    extraTime: Boolean(r?.extraTime),
    pens: r?.pens && typeof r.pens === 'object' ? { red: goals(r.pens.red), blue: goals(r.pens.blue) } : null,
    win: Boolean(r?.win),
    forfeit: r?.forfeit === 'reload' || r?.forfeit === 'quit' ? r.forfeit : null,
    walkover: Boolean(r?.walkover),
    xg: { red: Math.max(0, Number(r?.xg?.red) || 0), blue: Math.max(0, Number(r?.xg?.blue) || 0) },
    scorers: (Array.isArray(r?.scorers) ? r.scorers : []).slice(0, 40).map((s) => ({
      team: s?.team === 'blue' ? 'blue' : 'red',
      name: String(s?.name ?? '').slice(0, 40),
      num: String(s?.num ?? '').replace(/[^0-9]/g, '').slice(0, 2),
      own: Boolean(s?.own),
    })),
  }));
  return {
    id: String(run.id ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 24) || 'run',
    order: run.order.slice(),
    results,
    status: run.status,
    startedAt: Number(run.startedAt) || 0,
    // chosen before match 1 (runs from before the choice existed play on Normalny)
    level: LEVEL_KEYS.includes(run.level) ? run.level : 'normal',
  };
}

function cleanPending(p) {
  return { runId: p.runId, matchIndex: p.matchIndex, clubId: p.clubId, score: { red: goals(p.score?.red), blue: goals(p.score?.blue) }, at: Number(p.at) || 0 };
}

export class FortressRun {
  constructor() {
    const saved = readStorage();
    this.best = Math.max(0, Number(saved?.best) || 0);
    this.titles = Math.max(0, Number(saved?.titles) || 0);
    this.attempts = Math.max(0, Number(saved?.attempts) || 0);
    // the level picked for the last series: the next one starts with it selected
    this.lastLevel = LEVEL_KEYS.includes(saved?.lastLevel) ? saved.lastLevel : 'normal';
    this.run = validRun(saved?.run) ? cleanRun(saved.run) : null;
    this.pending = validPending(saved?.pending, this.run) ? cleanPending(saved.pending) : null;
    // a match was still in progress when the page went away: it is lost (shown on the ladder)
    this.resolvedForfeit = null;
    if (this.pending) {
      const s = forfeitScore(this.pending.score);
      this.resolvedForfeit = this.recordResult({ red: s.red, blue: s.blue, forfeit: 'reload', walkover: s.walkover });
    }
  }

  save() {
    return writeStorage({ v: 1, best: this.best, titles: this.titles, attempts: this.attempts, lastLevel: this.lastLevel, run: this.run, pending: this.pending });
  }

  /** Kickoff of the current match: from now on leaving it (even by a refresh) is a defeat. */
  markInProgress() {
    const run = this.run;
    if (!run || run.status !== 'active') return;
    const matchIndex = run.results.length;
    this.pending = { runId: run.id, matchIndex, clubId: run.order[matchIndex], score: { red: 0, blue: 0 }, at: Date.now() };
    this.save();
  }

  /** Keep the stored score of the match in progress current (a refresh while losing keeps that score). */
  updatePending(score) {
    if (!this.pending) return;
    this.pending.score = { red: Number(score?.red) || 0, blue: Number(score?.blue) || 0 };
    this.save();
  }

  /** A fresh attempt: new random order, nothing played. */
  newRun() {
    this.pending = null;
    this.run = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      order: shuffle(CLUB_IDS),
      results: [],
      status: 'active',
      startedAt: Date.now(),
      level: this.lastLevel,
    };
    this.attempts += 1;
    this.save();
    return this.run;
  }

  /** Current attempt, started on demand. */
  ensureRun() {
    if (!this.run) this.newRun();
    return this.run;
  }

  /** Difficulty of the series: 'easy' | 'normal' | 'hard'. */
  get level() {
    return this.run?.level || this.lastLevel;
  }

  /** The level can be changed only before the first match of the series. */
  get levelOpen() {
    return Boolean(this.run && this.run.status === 'active' && this.run.results.length === 0 && !this.pending);
  }

  setLevel(key) {
    if (!LEVEL_KEYS.includes(key) || !this.levelOpen) return false;
    this.run.level = key;
    this.lastLevel = key;
    this.save();
    return true;
  }

  abandon() {
    this.run = null;
    this.pending = null;
    this.save();
  }

  get active() {
    return this.run?.status === 'active';
  }

  /** Index (0..16) of the next match. */
  get index() {
    return this.run ? this.run.results.length : 0;
  }

  get wins() {
    return this.run ? this.run.results.filter((r) => r.win).length : 0;
  }

  currentClub() {
    if (!this.run || this.run.status !== 'active') return null;
    return getClub(this.run.order[this.index]) || null;
  }

  /**
   * Record a finished match. result: { red, blue, pens: { red, blue, winner } | null, extraTime, xg: { red, blue }, scorers: [{ team, name, num, own }] }
   * Returns { win, completed, matchNo, club, newBest }.
   */
  recordResult(result) {
    const run = this.ensureRun();
    this.pending = null; // the match in progress has its result now
    if (run.status !== 'active') {
      this.save();
      return null;
    }
    const club = this.currentClub();
    // a level score is decided on penalties (shootout.js)
    const win =
      !result.forfeit &&
      ((result.red ?? 0) > (result.blue ?? 0) || ((result.red ?? 0) === (result.blue ?? 0) && result.pens?.winner === 'red'));
    const entry = {
      clubId: club?.id,
      red: result.red ?? 0,
      blue: result.blue ?? 0,
      extraTime: Boolean(result.extraTime),
      pens: result.pens ? { red: result.pens.red | 0, blue: result.pens.blue | 0 } : null,
      win,
      forfeit: result.forfeit || null, // 'quit' (pause menu) | 'reload' (page left mid-match) | null
      walkover: Boolean(result.walkover),
      xg: { red: Number(result.xg?.red) || 0, blue: Number(result.xg?.blue) || 0 },
      scorers: Array.isArray(result.scorers) ? result.scorers.slice(0, 40) : [],
    };
    run.results.push(entry);
    const matchNo = run.results.length;
    const streak = this.wins;
    const newBest = streak > this.best;
    if (newBest) this.best = streak;
    let completed = false;
    if (!win) run.status = 'lost';
    else if (matchNo >= FORTRESS_LENGTH) {
      run.status = 'won';
      completed = true;
      this.titles += 1;
    }
    this.save();
    return { win, completed, matchNo, club, newBest, streak, forfeit: entry.forfeit, walkover: entry.walkover, red: entry.red, blue: entry.blue };
  }

  /** Series totals for the triumph screen. */
  totals() {
    const res = this.run?.results || [];
    const t = { played: res.length, wins: 0, gf: 0, ga: 0, xgFor: 0, xgAgainst: 0, extraTime: 0, top: null };
    const goals = new Map();
    for (const r of res) {
      if (r.win) t.wins += 1;
      t.gf += r.red;
      t.ga += r.blue;
      t.xgFor += r.xg?.red || 0;
      t.xgAgainst += r.xg?.blue || 0;
      if (r.extraTime) t.extraTime += 1;
      for (const s of r.scorers || []) {
        if (s.team !== 'red' || s.own) continue;
        const k = s.name || '?';
        const g = goals.get(k) || { name: k, num: s.num || '', goals: 0 };
        g.goals += 1;
        goals.set(k, g);
      }
    }
    t.xgFor = Math.round(t.xgFor * 100) / 100;
    t.xgAgainst = Math.round(t.xgAgainst * 100) / 100;
    t.scorers = Array.from(goals.values()).sort((a, b) => b.goals - a.goals);
    t.top = t.scorers[0] || null;
    return t;
  }
}

// ---------------------------------------------------------------------------------------------
// Difficulty: the menu level, the club's strength and the progress through the series
// ---------------------------------------------------------------------------------------------
export const LEVEL_KEYS = ['easy', 'normal', 'hard'];
const BASE_LEVEL = { easy: 0.0, normal: 0.8, hard: 1.4 };

/**
 * Level on the easy (0) .. normal (1) .. hard (2) scale.
 * Normal: the weakest club in match 1 plays at ~0.4, the strongest in match 17 at ~1.8.
 */
export function fortressLevel(baseKey, strength, matchIndex) {
  const base = BASE_LEVEL[baseKey] ?? BASE_LEVEL.normal;
  const prog = Math.max(0, Math.min(1, matchIndex / (FORTRESS_LENGTH - 1)));
  const lvl = base + (strength - 3) * 0.2 + prog * 0.6;
  return Math.max(0, Math.min(2, lvl));
}

/** The numeric fields of one preset table blended at level (0..2). */
function blendLevel(presets, level) {
  const i = Math.min(1, Math.floor(level));
  const t = level - i;
  const a = presets[LEVEL_KEYS[i]];
  const b = presets[LEVEL_KEYS[i + 1]];
  const out = {};
  for (const key of Object.keys(a)) {
    const va = a[key];
    const vb = b[key];
    out[key] = typeof va === 'number' && typeof vb === 'number' ? va + (vb - va) * t : va;
  }
  return out;
}

/**
 * Engine difficulty object: the numeric fields of the presets blended at `level`; .mates: the same level of the
 * human side's AI mates (MATE_DIFFICULTY, MatchEngine.mateDifficulty).
 */
export function fortressDifficulty(baseKey, strength, matchIndex) {
  const level = fortressLevel(baseKey, strength, matchIndex);
  const out = blendLevel(DIFFICULTY, level);
  out.mates = Object.freeze({ ...blendLevel(MATE_DIFFICULTY, level), id: LEVEL_KEYS[Math.round(level)] });
  out.id = LEVEL_KEYS[Math.round(level)];
  out.label = `Twierdza ${level.toFixed(2)}`;
  out.fortressLevel = Math.round(level * 100) / 100;
  return Object.freeze(out);
}
