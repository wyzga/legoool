// BRUDNE STROJE: how dirty each man's kit is. The pitch keeps its marks (scene/pitchMarks.js); the men keep
// theirs too: a slide tackle, a keeper's dive, a fall or a stumble leaves mud, grass or snow on the kit, and
// so does a match in the rain or the snow just by running about in it.
//
//   mud    rain: a slide / a dive / a fall is a smear of wet mud, every stride flicks a little more up the
//          socks; snow: wet patches where the snow melted on him; dry: a little dust only
//   grass  a dry pitch: green burns on the knees, the hip side of the shorts, the elbows
//   snow   snow: packed on the boots and the shins after a slide, dusted over the hair and the shoulders
//          by the snowfall (the plastic's own weather term draws the falling snow settling, this is his)
//   upper  how far up the body it got (0 = boots / socks / knees only, 1 = the shirt's sides and the
//          arms as well: dives and falls, not slides)
//   wet    the mud's shade: 0 = dry dust, 1 = dark wet mud
//
// Pure state, no three.js: world.js feeds it the match snapshot every frame of live play (offline and
// online alike: it reads tackleTimer / stunTimer / slipT / diveTimer, which both carry), each man's
// figure reads his quantized levels (scene/kitDirtFx.js turns them into a few uniforms: no texture is ever
// redrawn). A new match is a clean kit for everybody; a man who comes on at half time (game/halftimeSubs.js)
// comes on clean, while two men who only swapped places keep their own dirt.

export const KIT_DIRT = Object.freeze({
  STEPS: 10, // levels handed to the figures (0..1 in 1/STEPS): a uniform changes a few times a match per man
  // the surface now (weather.pitchEnv()): snow from this much settled snow, rain from this much wetness
  SNOW_FROM: 0.03,
  WET_FROM: 0.1,
  // one event: what it leaves, per surface. Measured on AI v AI matches (hard, 2 x 120 s): ~30 knock-downs
  // and ~15 keeper dives a match, so an active man is visibly dirty by half time and filthy by the end only
  // in the rain / snow, never from the first minutes.
  EVENTS: {
    slide: {
      dry: { grass: 0.22, mud: 0.03, upper: 0.03 },
      rain: { mud: 0.24, grass: 0.05, upper: 0.05 },
      snow: { snow: 0.22, mud: 0.09, upper: 0.03 },
    },
    dive: {
      dry: { grass: 0.1, mud: 0.02, upper: 0.12 },
      rain: { mud: 0.1, grass: 0.02, upper: 0.12 },
      snow: { snow: 0.12, mud: 0.04, upper: 0.12 },
    },
    // on the turf: a missed slide, slid into (stun >= FALL_STUN)
    fall: {
      dry: { grass: 0.12, mud: 0.02, upper: 0.12 },
      rain: { mud: 0.15, grass: 0.03, upper: 0.14 },
      snow: { snow: 0.14, mud: 0.06, upper: 0.12 },
    },
    // knocked off the ball / a beaten tackler stumbling (STUMBLE_STUN..FALL_STUN): the boots and socks only
    stumble: {
      dry: { grass: 0.04, mud: 0.01 },
      rain: { mud: 0.05, grass: 0.01 },
      snow: { snow: 0.04, mud: 0.02 },
    },
    slip: {
      dry: { grass: 0.1, mud: 0.02, upper: 0.08 },
      rain: { mud: 0.16, grass: 0.02, upper: 0.1 },
      snow: { snow: 0.14, mud: 0.05, upper: 0.08 },
    },
  },
  FALL_STUN: 0.47, // stunTimer when it starts: a missed slide 0.52, slid into 0.53 (snapshots online lag a little)
  STUMBLE_STUN: 0.3, // tackled 0.42, a missed poke 0.38 (a 0.25 body bump: nothing)
  // running about: per unit run (about 1.75 m)
  RUN_RAIN_MUD: 0.0009, // x wetness: a full 2 x 120 s match in the rain splashes the socks to ~0.4
  RUN_SNOW: 0.0004,
  RUN_SNOW_MUD: 0.00025,
  RUN_DRY_GRASS: 0.00008,
  SNOWFALL_SEC: 0.0016, // snow settling on him per second of steady snowfall
  JUMP: 2.5, // moved further than this in one frame: placed for a restart, not a run
  SLIDE_FROM: 0.02, // tackleTimer above this = down in a slide (not a poke)
  UPPER_DECAY: 0, // (the shirt stays dirty: no washing on the pitch)
});

const ZERO = Object.freeze({ mud: 0, grass: 0, snow: 0, upper: 0, wet: 0, rev: 0 });

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 'dry' | 'rain' | 'snow' for the pitch now ({ wet, snow } as weather.pitchEnv()). */
export function surfaceOf(env) {
  if (!env) return 'dry';
  if ((env.snow || 0) > KIT_DIRT.SNOW_FROM) return 'snow';
  if ((env.wet || 0) >= KIT_DIRT.WET_FROM) return 'rain';
  return 'dry';
}

/** Quantize a level 0..1 to KIT_DIRT.STEPS steps (round up from the first speck, so a little shows). */
export function quantizeDirt(v) {
  const n = KIT_DIRT.STEPS;
  const x = clamp01(Number(v) || 0);
  if (x <= 0.004) return 0;
  return Math.max(1, Math.round(x * n)) / n;
}

function newRec(data = null) {
  return {
    data,
    mud: 0,
    grass: 0,
    snow: 0,
    upper: 0,
    wet: 0,
    // quantized view handed to the figure (rev changes with it)
    q: { mud: 0, grass: 0, snow: 0, upper: 0, wet: 0, rev: 0 },
    // edges / running
    sliding: false,
    stunned: false,
    diving: false,
    aerialDive: false,
    x: 0,
    z: 0,
    has: false,
  };
}

export class KitDirt {
  constructor() {
    this.byId = new Map(); // player id -> record (the man in that slot now)
    this.all = []; // every record of this match (a man taken off keeps his: two men who swap keep theirs)
    this._clock = -1;
    this.stats = { events: 0, byKind: {} };
  }

  /** A new match: everybody clean. roster = [{ id, data }] (optional: ids register themselves on first use). */
  reset(roster = null) {
    this.byId.clear();
    this.all.length = 0;
    this._clock = -1;
    if (Array.isArray(roster)) for (const r of roster) if (r?.id != null) this.register(r.id, r.data ?? null);
  }

  register(id, data = null) {
    const rec = newRec(data);
    this.byId.set(id, rec);
    this.all.push(rec);
    return rec;
  }

  _rec(id) {
    return this.byId.get(id) || this.register(id, null);
  }

  /**
   * ZMIANY W PRZERWIE: slot `id` now holds `data`. A man from the bench comes on clean; a man who was
   * already on the pitch this match (two men trading places) keeps his own kit.
   */
  replace(id, data) {
    const known = data != null ? this.all.find((r) => r.data === data) : null;
    const rec = known || newRec(data);
    if (!known) this.all.push(rec);
    rec.has = false; // (his position jumps: no run counted across it)
    rec.sliding = rec.stunned = rec.diving = rec.aerialDive = false;
    this.byId.set(id, rec);
    rec.q.rev++;
    return rec;
  }

  /** A clean kit for the man in slot id. */
  clean(id) {
    const rec = this._rec(id);
    rec.mud = rec.grass = rec.snow = rec.upper = rec.wet = 0;
    this._quantize(rec, true);
  }

  /** Raw levels (0..1) of the man in slot id. */
  raw(id) {
    const r = this.byId.get(id);
    return r ? { mud: r.mud, grass: r.grass, snow: r.snow, upper: r.upper, wet: r.wet } : { ...ZERO };
  }

  /** Quantized levels of the man in slot id ({ mud, grass, snow, upper, wet, rev }: rev changes when they do). */
  levels(id) {
    return this.byId.get(id)?.q || ZERO;
  }

  /** One event on man id: kind 'slide' | 'dive' | 'fall' | 'stumble' | 'slip', surface 'dry' | 'rain' | 'snow', k = strength. */
  add(id, kind, surface = 'dry', k = 1) {
    const table = KIT_DIRT.EVENTS[kind];
    if (!table) return;
    const e = table[surface] || table.dry;
    const rec = this._rec(id);
    this._put(rec, e.mud || 0, e.grass || 0, e.snow || 0, e.upper || 0, surface === 'dry' ? 0 : 1, k);
    this.stats.events++;
    this.stats.byKind[kind] = (this.stats.byKind[kind] || 0) + 1;
  }

  _put(rec, mud, grass, snow, upper, wet, k = 1) {
    const m = mud * k;
    if (m > 0) {
      // the mud's shade: what was there and what came on, weighted
      const tot = rec.mud + m;
      rec.wet = tot > 0 ? (rec.wet * rec.mud + wet * m) / tot : wet;
      rec.mud = clamp01(rec.mud + m);
    }
    if (grass > 0) rec.grass = clamp01(rec.grass + grass * k);
    if (snow > 0) rec.snow = clamp01(rec.snow + snow * k);
    // how far up it reached: only ever rises (a dive leaves the shirt dirty for the rest of the match)
    if (upper > 0) rec.upper = clamp01(Math.max(rec.upper, Math.min(1, rec.upper + upper * k)));
    this._quantize(rec);
  }

  _quantize(rec, force = false) {
    const q = rec.q;
    const mud = quantizeDirt(rec.mud);
    const grass = quantizeDirt(rec.grass);
    const snow = quantizeDirt(rec.snow);
    const upper = quantizeDirt(rec.upper);
    const wet = Math.round(clamp01(rec.wet) * 4) / 4;
    if (!force && q.mud === mud && q.grass === grass && q.snow === snow && q.upper === upper && q.wet === wet) return;
    q.mud = mud;
    q.grass = grass;
    q.snow = snow;
    q.upper = upper;
    q.wet = wet;
    q.rev++;
  }

  /**
   * Once a frame of live play (not a replay, not paused) with the match snapshot.
   * @param {object} state match state (players, clockSec, half, phase)
   * @param {number} dt game seconds
   * @param {{ wet: number, snow: number, snowfall: number }} env the pitch now (weather.pitchEnv())
   */
  update(state, dt, env) {
    const players = state?.players;
    if (!players || !(dt > 0)) return;
    // a new match that came without a reset (the clock starts again in the first half)
    const clock = Number(state.clockSec) || 0;
    if ((state.half || 1) === 1 && clock < this._clock - 5) {
      const roster = players.map((p) => ({ id: p.id, data: p.data ?? null }));
      this.reset(roster);
    }
    this._clock = clock;
    const surface = surfaceOf(env);
    const K = KIT_DIRT;
    const running = state.phase === 'playing';
    const wet = clamp01(env?.wet || 0);
    const snowfall = clamp01(env?.snowfall || 0);
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p || p.id == null || !p.pos || p.hidden) continue;
      let rec = this.byId.get(p.id);
      if (!rec) rec = this.register(p.id, p.data ?? null);
      // --- events (rising edges): the snapshot both offline and online carry
      const sliding = !p.isGK && p.tackleTimer > K.SLIDE_FROM && p.tackleKind !== 'poke';
      if (sliding && !rec.sliding) this.add(p.id, 'slide', surface);
      rec.sliding = sliding;
      const stunned = p.stunTimer > 0;
      if (stunned && !rec.stunned) {
        const kind = p.slipT > 0 ? 'slip' : p.stunTimer >= K.FALL_STUN ? 'fall' : p.stunTimer >= K.STUMBLE_STUN ? 'stumble' : null;
        if (kind) this.add(p.id, kind, surface);
      }
      rec.stunned = stunned;
      const diving = Boolean(p.isGK && p.diveTimer > 0 && p.gkDiveKind !== 'block');
      if (diving && !rec.diving) this.add(p.id, 'dive', surface);
      rec.diving = diving;
      const aerialDive = p.aerial?.kind === 'dive' || p.aerial?.kind === 'bicycle' || p.aerial?.kind === 'scissor';
      if (aerialDive && !rec.aerialDive) this.add(p.id, 'fall', surface, 0.8);
      rec.aerialDive = aerialDive;
      // --- running about in it
      const moved = rec.has ? Math.hypot(p.pos.x - rec.x, p.pos.z - rec.z) : 0;
      rec.x = p.pos.x;
      rec.z = p.pos.z;
      rec.has = true;
      if (!running) continue;
      const run = moved > K.JUMP ? 0 : moved;
      if (surface === 'rain') {
        if (run > 0) this._put(rec, run * K.RUN_RAIN_MUD * wet, 0, 0, 0, 1);
      } else if (surface === 'snow') {
        const s = run * K.RUN_SNOW + dt * K.SNOWFALL_SEC * snowfall;
        if (s > 0) this._put(rec, run * K.RUN_SNOW_MUD, 0, s, 0, 1);
      } else if (run > 0) {
        this._put(rec, 0, run * K.RUN_DRY_GRASS, 0, 0, 0);
      }
    }
  }
}
