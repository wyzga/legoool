// RYTMICZNA PRZEPYCHANKA — the choosing moment of the post-foul scuffle (scuffleCore.js) as a short
// rhythm duel. Plain logic, no THREE / DOM: used offline (scuffle.js, the blue side is ScuffleRhythmAi)
// and on the server (server/scuffleDirector.js, both sides human; the server judges the timing on its
// own clock).
//
// The rules (each side has two meters, 0..1; the first one full decides):
//   ODEPCHNIJ — the pack sways to a beat (BEAT_SEC). A shove press (D / Space / pad X / tap) ON a beat
//               fills the shove meter (perfect +HIT_PERFECT, good +HIT_GOOD); a press off the beat, or a
//               second press on the same beat, drains it (MISS_DRAIN). Full: that side's man shoves a
//               rival — the existing consequences: a yellow for him (second yellow = red), +1 SUPER ODBIÓR.
//   USPOKÓJ   — HOLD the pass button (S / pad A / the panel / touch PODANIE) steadily: the composure meter
//               fills in HOLD_SEC; letting go drains it (HOLD_DECAY / s), re-pressing quickly (mashing)
//               costs MASH_COST, a shove press of your own costs SHOVE_BREAKS_CALM. Full: everybody walks
//               away, no cards — unless the other side out-shoves him first.
//   OPASKA KAPITANA: a side whose man in the middle wears the armband fills composure CAPTAIN_TUNING.CALM x
//               faster (calmMult, set by scuffleCore.js); an AI captain is a cooler head (HOT less).
//   Same tick: a full shove meter beats a full composure meter; two full shove meters: the higher one
//   (better rhythm), then a coin toss. Nobody gets there before the heat boils over (scuffleCore): the
//   referee books one player of each side (the old default).
// A hold that was already on when the scuffle started (S held to contain) only counts after a release or
// a fresh press.

import { CAPTAIN_TUNING } from './captain.js';

export const RHYTHM_TUNING = Object.freeze({
  BEAT_SEC: 0.5, // 120 BPM
  FIRST_BEAT: 0.6, // s after the scuffle starts (the players are still running in)
  PERFECT: 0.045, // ± s around a beat
  GOOD: 0.09,
  LATE_BIAS: 0.03, // presses land a little late (display + input lag): the window sits this much later
  NET_SLACK: 0.04, // online: the window is this much wider (jitter)
  NET_LAT_DEFAULT: 0.06, // one-way latency when the client did not report one (s)
  NET_LAT_MAX: 0.16, // a reported one-way latency is capped here
  HIT_PERFECT: 0.4, // 3 perfect beats fill the shove meter (~1.6 s in)...
  HIT_GOOD: 0.26, // ...or 4 good ones (~2.1 s)
  MISS_DRAIN: 0.18,
  METER_MAX: 1.3, // overflow kept for the tie-break
  HOLD_SEC: 1.8, // a steady hold fills the composure meter in this long
  HOLD_DECAY: 0.9, // per s while not held
  MASH_GAP: 0.45, // a new press this soon after the previous one is mashing...
  MASH_COST: 0.12, // ...and costs this much composure
  SHOVE_BREAKS_CALM: 0.35,
  COOL: 0.62, // the heat shown drops by this times the best composure (the pack calms down visibly)
});

const R = RHYTHM_TUNING;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Beat timing at duel time t: idx of the nearest beat, off (s, + = after it), u (0..1 since the last beat). */
export function beatAt(t) {
  const x = (t - R.FIRST_BEAT) / R.BEAT_SEC;
  const idx = Math.round(x);
  const off = t - (R.FIRST_BEAT + idx * R.BEAT_SEC);
  const u = x - Math.floor(x);
  return { idx, off, u, started: t >= R.FIRST_BEAT - R.GOOD };
}

/** Grade of a shove offset (s from the nearest beat, already bias-corrected). */
export function gradeOffset(off, slack = 0) {
  const a = Math.abs(off);
  if (a <= R.PERFECT + slack * 0.5) return 'perfect';
  if (a <= R.GOOD + slack) return 'good';
  return off < 0 ? 'early' : 'late';
}

export class RhythmDuel {
  constructor(teams = ['red', 'blue']) {
    this.teams = teams;
    this.shoveM = {};
    this.calmM = {};
    this.holding = {};
    this._lastBeat = {};
    this._armed = {};
    this._lastCalmPress = {};
    this.calmMult = {}; // OPASKA KAPITANA: the captain's composure fills faster (scuffleCore.js sets it)
    for (const t of teams) {
      this.calmMult[t] = 1;
      this.shoveM[t] = 0;
      this.calmM[t] = 0;
      this.holding[t] = false;
      this._lastBeat[t] = -1;
      this._armed[t] = false;
      this._lastCalmPress[t] = -9;
    }
  }

  /**
   * A shove press at duel time tp (already latency-corrected). Returns the grade:
   * 'perfect' | 'good' | 'early' | 'late' | 'double' (a second press on the same beat).
   */
  shove(team, tp, slack = 0) {
    if (!(team in this.shoveM)) return null;
    this.calmM[team] = Math.max(0, this.calmM[team] - R.SHOVE_BREAKS_CALM);
    const { idx, off } = beatAt(tp - R.LATE_BIAS);
    let grade = idx < 0 ? 'early' : gradeOffset(off, slack);
    if ((grade === 'perfect' || grade === 'good') && this._lastBeat[team] === idx) grade = 'double';
    if (grade === 'perfect' || grade === 'good') {
      this._lastBeat[team] = idx;
      this.shoveM[team] = Math.min(R.METER_MAX, this.shoveM[team] + (grade === 'perfect' ? R.HIT_PERFECT : R.HIT_GOOD));
    } else {
      this.shoveM[team] = Math.max(0, this.shoveM[team] - R.MISS_DRAIN);
    }
    return grade;
  }

  /** A fresh pass press (the start of a hold). Returns 'mash' when it came too soon after the last one. */
  calmPress(team, t) {
    if (!(team in this.calmM)) return null;
    this._armed[team] = true;
    const mash = t - this._lastCalmPress[team] < R.MASH_GAP;
    this._lastCalmPress[team] = t;
    if (mash) this.calmM[team] = Math.max(0, this.calmM[team] - R.MASH_COST);
    return mash ? 'mash' : 'hold';
  }

  /** Per step: is the pass button held right now. */
  hold(team, held, dt) {
    if (!(team in this.calmM)) return;
    if (!held) this._armed[team] = true;
    const on = Boolean(held) && this._armed[team];
    this.holding[team] = on;
    if (on) this.calmM[team] = Math.min(1, this.calmM[team] + (dt * (this.calmMult[team] || 1)) / R.HOLD_SEC);
    else this.calmM[team] = Math.max(0, this.calmM[team] - R.HOLD_DECAY * dt);
  }

  /** Best composure of either side (0..1): the pack visibly calms down with it. */
  get calmest() {
    let m = 0;
    for (const t of this.teams) m = Math.max(m, this.calmM[t]);
    return m;
  }

  /** Who decided it: { kind: 'shove' | 'calm', team } or null. */
  winner() {
    const shovers = this.teams.filter((t) => this.shoveM[t] >= 1);
    if (shovers.length) {
      shovers.sort((a, b) => this.shoveM[b] - this.shoveM[a] || Math.random() - 0.5);
      return { kind: 'shove', team: shovers[0] };
    }
    const calm = this.teams.find((t) => this.calmM[t] >= 1);
    return calm ? { kind: 'calm', team: calm } : null;
  }

  /** For the clients: { sh: {team: meter}, co: {team: meter}, ho: {team: 0|1} }. */
  snapshot() {
    const r2 = (v) => Math.round(v * 100) / 100;
    const sh = {};
    const co = {};
    const ho = {};
    for (const t of this.teams) {
      sh[t] = r2(Math.min(1, this.shoveM[t]));
      co[t] = r2(this.calmM[t]);
      ho[t] = this.holding[t] ? 1 : 0;
    }
    return { sh, co, ho };
  }
}

/**
 * The offline rival's side of the duel. Temperament from the man's stats and situation + randomness:
 * defenders and hard tacklers boil over more easily, a booked player or a LIDER keeps his head. A hot one
 * shoves (timing from his passing / composure), a cool one holds still to calm it down; either may change
 * his mind once when the human is about to win the other way.
 */
export class ScuffleRhythmAi {
  constructor(player, rng = Math.random) {
    this.rng = rng;
    const st = player?.stats || {};
    const def = st.def ?? 70;
    const pas = st.pas ?? 72;
    let hot = 0.42 + (def - 70) / 90 + (player?.role === 'DEF' ? 0.06 : 0);
    if ((player?.yellowCards || 0) > 0) hot -= 0.38; // a second yellow is a red
    if (player?.trait === 'lider') hot -= 0.2;
    if (player?.captain) hot -= CAPTAIN_TUNING.HOT; // the armband: a cooler head
    hot += (rng() - 0.5) * 0.45;
    this.hot = clamp(hot, 0.08, 0.88);
    this.plan = rng() < this.hot ? 'shove' : 'calm';
    this.skill = clamp(0.58 + (pas - 72) / 80 + rng() * 0.18, 0.4, 0.9); // share of beats hit
    this.react = 0.35 + rng() * 0.55; // s before he does anything
    this.switched = false;
    this._nextPress = null; // duel time of the next shove press
    this._holdBreak = 0; // s left of a lost-his-cool release
  }

  _schedule(fromT) {
    // the next beat after fromT; sometimes he skips one
    let { idx } = beatAt(fromT);
    if (R.FIRST_BEAT + idx * R.BEAT_SEC < fromT + 0.08) idx += 1;
    idx = Math.max(0, idx);
    if (this.rng() < 0.08) idx += 1;
    const r = this.rng();
    let off;
    if (r < this.skill * 0.45) off = (this.rng() - 0.5) * 2 * R.PERFECT * 0.8;
    else if (r < this.skill) off = (this.rng() < 0.5 ? -1 : 1) * (R.PERFECT + this.rng() * (R.GOOD - R.PERFECT) * 0.85);
    else off = (this.rng() < 0.5 ? -1 : 1) * (R.GOOD + 0.04 + this.rng() * 0.1);
    this._nextPress = R.FIRST_BEAT + idx * R.BEAT_SEC + R.LATE_BIAS + off;
  }

  /**
   * Per step at duel time t. me / foe: { shove, calm } meters. Returns the same input shape the human side
   * feeds scuffleCore.step(): { shove, lag, calmEdge, held }.
   */
  step(t, dt, me, foe) {
    const out = { shove: false, lag: 0, calmEdge: false, held: false };
    if (t < this.react) return out;
    if (!this.switched && t > this.react + 0.8) {
      // about to lose the other way: a hot head changes his mind (once)
      if (this.plan === 'calm' && foe.shove >= 0.55 && me.calm < 0.7 && this.rng() < this.hot * dt * 3) {
        this.plan = 'shove';
        this.switched = true;
        this._nextPress = null;
      } else if (this.plan === 'shove' && foe.calm >= 0.6 && me.shove < 0.45 && this.rng() < this.hot * dt * 2) {
        this.switched = true; // goes for it harder: no more skipped beats
        this.skill = Math.min(0.9, this.skill + 0.1);
      }
    }
    if (this.plan === 'shove') {
      if (this._nextPress == null) this._schedule(t);
      if (t >= this._nextPress) {
        out.shove = true;
        out.lag = t - this._nextPress;
        this._schedule(this._nextPress + 0.05);
      }
      return out;
    }
    // calm: hold still, a hot head may lose it for a moment
    if (this._holdBreak > 0) {
      this._holdBreak -= dt;
      this._holding = false;
      return out;
    }
    if (this.rng() < this.hot * 0.12 * dt) {
      this._holdBreak = 0.25 + this.rng() * 0.35;
      this._holding = false;
      return out;
    }
    if (!this._holding) out.calmEdge = true;
    this._holding = true;
    out.held = true;
    return out;
  }
}
