// LEGENDA, the second look: RAJD LEGENDY (picked about half the time instead of the ATOMOWE UDERZENIE).
//
//   intro  the same transformation into Kmiecik (legendPaths.js), but at the start of the run: deep, near the
//          halfway line (the run needs the room), straight after a flash cut from the aim view.
//   run    he dribbles at speed through every opposing outfield player, one by one, in a slalom. Each one
//          closes him down and is beaten by a different trick (zwód, siatka, przeskok nad wślizgiem,
//          sombrero, ruletka), misses, falls over comically and loses a leg (or two), Lego-style. The run is
//          on a story clock that crawls round every beat (slow motion) and races between them.
//   strike he brakes at the edge of the box (the "16"), a huge wind-up, and the ball is struck off the grass:
//          the legend's three-camera freeze-frame (legendPaths.js), then the usual flight and goal.
//
// Pure (no THREE / DOM), like legendPaths.js: the layout is picked once (offline superShot.js, or the server,
// server/superDirector.js, which sends it to both clients in the sequence), legendRunPlan() expands it the
// same way everywhere, and the positions, limb poses and cameras are functions of the plan and the real
// time t from the start of the run. The detached legs and the defenders' poses are scene/legendRunFx.js.
import { PITCH, BALL_RADIUS } from './constants.js';
import { t } from '../i18n.js';

const HL = PITCH.HALF_LENGTH;
const HW = PITCH.HALF_WIDTH;

export const RAJD = Object.freeze({
  word: t('Rajd legendy!'),
  kinds: Object.freeze(['feint', 'nutmeg', 'slide', 'sombrero', 'spin']),
  // the pop-up word over each beaten defender
  words: Object.freeze({ feint: t('Zwód!'), nutmeg: t('Siatka!'), slide: t('Przeskok!'), sombrero: t('Sombrero!'), spin: t('Ruletka!') }),
});

export const RAJD_TUNING = Object.freeze({
  MAX_DEF: 5, // all of a 6v6 side's outfield players
  V_RUN: 7.2, // m per story s at full tilt
  GO_SEC: 0.5, // story s from standing to full speed
  STOP_SEC: 0.55, // story s braking into the strike spot
  LEAD: 4.2, // m from the start to the first defender
  GAP: 3.9, // m between two defenders
  TAIL: 3.8, // m from the last defender to the strike spot
  OUT: 1.6, // the strike spot: this far outside the box line
  SIDE: 1.35, // his swerve past each defender
  SWERVE: 2.1, // m: half width of that swerve along the run
  TOUCH: 0.36, // story s between two touches of the ball
  SLOW: 0.14, // the story clock at a beat (slow motion)
  SLOW_W: 0.17, // story s either side of a beat over which it eases back to full speed
  WIND_SEC: 1.15, // real s: the plant and the big back-swing
  STRIKE_SEC: 0.11, // real s: the leg comes through
  WHIP_SEC: 0.24, // real s: the whip pan between two camera set-ups
  STEP: 1 / 240, // real s per entry of the story-clock table
  // the direction prompt before each defender (game/superQte.js RajdJudge): the story clock crawls at Q_SLOW
  // from Q_LEAD story s before the beat (easing in over Q_EASE), so the arrow is up for about 0.55 s real
  Q_LEAD: 0.2,
  Q_SLOW: 0.38,
  Q_EASE: 0.07,
  // a missed prompt: Kmiecik stumbles from ST_A to ST_B story s after the beat (he keeps going)
  ST_A: 0.1,
  ST_B: 0.38,
});

// the arrow asked for before each trick: over (up), through the legs (down), round him (left / right, seeded)
const DIR_OF = Object.freeze({ nutmeg: 'down', sombrero: 'up', slide: 'up' });
// the finale after the run: all prompts hit / at most one stumble / more (game/superShot.js, the server)
export const RAJD_FINALE = Object.freeze({
  perfect: Object.freeze({ freeze: 1.3, fx: 1.35, word: t('Rajd idealny!') }),
  ok: Object.freeze({ freeze: 1, fx: 1, word: null }),
  weak: Object.freeze({ freeze: 0.6, fx: 0.55, word: null }),
});

const RT = RAJD_TUNING;
// story s after the beat at which the defender hits the turf (his leg(s) pop off)
const POP = Object.freeze({ feint: 0.24, nutmeg: 0.26, slide: 0.2, sombrero: 0.26, spin: 0.22 });
// how much the ball follows his swerve at the beat (0: it goes straight on, through the legs / over the head)
const BALL_FOLLOW = Object.freeze({ feint: 1, nutmeg: 0, slide: 0.35, sombrero: 0.25, spin: 1 });
// how far ahead of him the ball runs at the beat
const BEAT_LEAD = Object.freeze({ feint: 0.55, nutmeg: 1.05, slide: 0.85, sombrero: 0.95, spin: 0.3 });
// legs lost (both: the comic ones)
const LEGS = Object.freeze({ feint: 1, nutmeg: 2, slide: 2, sombrero: 1, spin: 1 });

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeInOut = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
/** 0 -> 1 -> 0 over [a, b]. */
const bump = (t, a, b) => Math.sin(Math.PI * clamp((t - a) / (b - a), 0, 1));
/** Raised cosine: 1 at x = 0, 0 from |x| >= 1. */
const win = (x) => (x <= -1 || x >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * x));

/** Small seeded generator (both clients and the server pick the same tricks / legs). */
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Opposing outfield players who can take part: [{id, x, z}] (players = the engine's). */
export function rajdOpponents(players, team) {
  const out = [];
  for (const p of players) {
    if (p.team === team || p.isGK || p.sentOff || p.hidden || p.aerial) continue;
    out.push({ id: p.id, x: p.pos.x, z: p.pos.z });
  }
  return out;
}

/**
 * The layout (plain data, sent online): where the run starts / ends, who is beaten where and how.
 * p0 = the shooter's spot, D = attack direction, aimZ = the aimed spot across the goal, opponents from
 * rajdOpponents(). null when there is nobody to beat.
 */
export function legendRunLayout({ p0, D, aimZ = 0, opponents, seed = 1 }) {
  if (!opponents?.length) return null;
  const rnd = rng(seed);
  // the ones nearest to the halfway line go first: fewest crossings when they step into the slalom
  const picked = opponents
    .slice()
    .sort((a, b) => D * a.x - D * b.x)
    .slice(0, RT.MAX_DEF);
  const n = picked.length;
  const uF = HL - PITCH.PENALTY_DEPTH - RT.OUT;
  const need = RT.LEAD + (n - 1) * RT.GAP + RT.TAIL;
  const uS = Math.min(D * p0.x, uF - need);
  const zS = clamp(p0.z, -8, 8);
  const zF = clamp(aimZ * 0.35 + zS * 0.15, -2.5, 2.5);
  const kinds = RAJD.kinds.slice();
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  // the first swerve goes towards the middle of the pitch, then they alternate
  const s0 = zS > 0.5 ? -1 : zS < -0.5 ? 1 : rnd() < 0.5 ? -1 : 1;
  const defs = picked.map((p, i) => {
    const kind = kinds[i % kinds.length];
    return { id: p.id, kind, side: i % 2 ? -s0 : s0, legs: LEGS[kind], leg: rnd() < 0.5 ? 'legL' : 'legR' };
  });
  for (const d of defs) d.dir = DIR_OF[d.kind] || (rnd() < 0.5 ? 'left' : 'right');
  return { D, uS: +uS.toFixed(3), zS: +zS.toFixed(3), uF: +uF.toFixed(3), zF: +zF.toFixed(3), defs, seed };
}

// KUBA (game/kubaRun.js): the run down the RIGHT wing from the kickoff to the corner of their box, where the
// last of them takes him down (the free kick). Distances up the pitch (u) from the halfway line.
export const KUBA_RUN = Object.freeze({
  MAX_DEF: 4, // beaten on the way (the fifth one fouls him)
  WING_Z: 13.2, // the right wing (the attacker's right: world z = D · WING_Z)
  OUT_LEN: 8.5, // m up the pitch over which he goes out to the wing
  FOUL_OUT: 1.1, // the foul: this far outside the box line...
  FOUL_Z: 10.4, // ...and this far across (the box's side line is at 9.5): the corner of the box
  CUT_LEN: 6.5, // m over which he comes in off the wing towards it
  BRAKE: 2.4, // the plan runs on this far past the foul (so he is at full tilt when he is hit)
});

/**
 * Kuba's layout (the same shape as legendRunLayout, plus `flank` and `foul`): p0 = where he took the kickoff
 * pass, D = attack direction, opponents from rajdOpponents(). The opponent nearest the corner of the box fouls
 * him (foul.id); up to MAX_DEF of the others, the nearest to the halfway line first, are beaten on the way (one
 * of them always with the przeskok: he jumps the slide). null with fewer than two opponents.
 */
export function kubaRunLayout({ p0, D, opponents, seed = 1 }) {
  if (!opponents || opponents.length < 2) return null;
  const K = KUBA_RUN;
  const rnd = rng(seed);
  const uFoul = HL - PITCH.PENALTY_DEPTH - K.FOUL_OUT;
  const zF = D * K.FOUL_Z;
  const zW = D * K.WING_Z;
  const near = (o) => Math.hypot(D * o.x - uFoul, o.z - zF);
  const fouler = opponents.slice().sort((a, b) => near(a) - near(b))[0];
  const picked = opponents
    .filter((o) => o.id !== fouler.id)
    .sort((a, b) => D * a.x - D * b.x)
    .slice(0, K.MAX_DEF);
  const n = picked.length;
  const need = RT.LEAD + (n - 1) * RT.GAP + RT.TAIL;
  const uS = Math.min(D * p0.x, uFoul - need);
  const zS = clamp(p0.z, -6, 6);
  const kinds = RAJD.kinds.slice();
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const use = kinds.slice(0, n);
  if (!use.includes('slide')) use[Math.floor(rnd() * n)] = 'slide'; // he always jumps one
  // on the wing: the first swerve goes infield, then they alternate
  const s0 = -Math.sign(D) || -1;
  const defs = picked.map((p, i) => {
    const kind = use[i];
    return { id: p.id, kind, side: i % 2 ? -s0 : s0, legs: LEGS[kind], leg: rnd() < 0.5 ? 'legL' : 'legR' };
  });
  for (const d of defs) d.dir = DIR_OF[d.kind] || (rnd() < 0.5 ? 'left' : 'right');
  return {
    D,
    uS: +uS.toFixed(3),
    zS: +zS.toFixed(3),
    uF: +(uFoul + K.BRAKE).toFixed(3),
    zF: +zF.toFixed(3),
    defs,
    seed,
    flank: { zW: +zW.toFixed(3), outLen: K.OUT_LEN, uIn0: +(uFoul - K.CUT_LEN).toFixed(3), uIn1: +uFoul.toFixed(3) },
    foul: { id: fouler.id, u: +uFoul.toFixed(3), z: +zF.toFixed(3) },
  };
}

/** Expands a layout into the plan everything else reads (deterministic: the same on every machine). */
export function legendRunPlan(lay) {
  const { D, uS, zS, uF, zF } = lay;
  const V = RT.V_RUN;
  const plan = { D, uS, zS, uF, zF, defs: [], tab: null, tauEnd: 0, runEnd: 0, windEnd: 0, strikeAt: 0, res: null };
  plan.flank = lay.flank || null; // Kuba's wing route (baseZ)
  plan.defs = lay.defs.map((d, i) => {
    const u = uS + RT.LEAD + i * RT.GAP;
    return { ...d, dir: d.dir || 'up', i, u, z: 0, tau: (u - uS) / V + RT.GO_SEC / 2, t: 0, tPop: 0, tWord: 0, qOpen: 0, qClose: 0 };
  });
  plan.res = plan.defs.map(() => null);
  for (const d of plan.defs) d.z = baseZ(plan, d.u);
  plan.tauEnd = (uF - uS) / V + (RT.GO_SEC + RT.STOP_SEC) / 2;
  // story clock, integrated in real time steps: it crawls round every beat
  const tab = [0];
  let tau = 0;
  while (tau < plan.tauEnd && tab.length < 20000) {
    tau += RT.STEP * storyRate(plan, tau);
    tab.push(Math.min(tau, plan.tauEnd));
  }
  plan.tab = tab;
  plan.runEnd = (tab.length - 1) * RT.STEP;
  plan.windEnd = plan.runEnd + RT.WIND_SEC;
  plan.strikeAt = plan.windEnd + RT.STRIKE_SEC;
  for (const d of plan.defs) {
    d.t = realAt(plan, d.tau);
    d.tPop = realAt(plan, d.tau + POP[d.kind]);
    d.tWord = realAt(plan, d.tau - 0.05);
    // the direction prompt: up from Q_LEAD story s before the beat to the beat itself
    d.qOpen = realAt(plan, d.tau - RT.Q_LEAD);
    d.qClose = d.t;
  }
  // camera set-ups: the opening, one per defender (from a little before his beat), the last stretch
  const shots = [{ kind: 'open', i: -1, t0: 0 }];
  for (const d of plan.defs) shots.push({ kind: d.kind, i: d.i, t0: realAt(plan, d.tau - 0.25) });
  const last = plan.defs[plan.defs.length - 1];
  shots.push({ kind: 'through', i: -1, t0: realAt(plan, last.tau + POP[last.kind] + 0.12) });
  shots.push({ kind: 'wind', i: -1, t0: plan.runEnd });
  plan.shots = shots;
  if (lay.foul) {
    // Kuba: the moment the slide takes his legs (at full tilt, before the plan's braking)
    const tau = (lay.foul.u - uS) / V + RT.GO_SEC / 2;
    plan.foul = { ...lay.foul, tau, t: realAt(plan, tau) };
  }
  return plan;
}

function storyRate(plan, tau) {
  let w = 0;
  let q = 0;
  for (const d of plan.defs) {
    const r = tau - d.tau;
    w = Math.max(w, win(r / RT.SLOW_W));
    // the prompt's crawl before the beat (the beat's own slow motion takes over round it)
    q = Math.max(q, smooth(-RT.Q_LEAD - RT.Q_EASE, -RT.Q_LEAD, r) * (1 - smooth(0, 0.1, r)));
  }
  return Math.min(1 - (1 - RT.SLOW) * w, 1 - (1 - RT.Q_SLOW) * q);
}

/**
 * The prompts' results (game/superQte.js RajdJudge / the server's seq.rajdRes): res[i] = 1 clean, 0 stumble,
 * null not yet. legendRunFrame / legendRunLimbs stagger him after a 0.
 */
export function setLegendRunResults(plan, res) {
  if (!plan || !Array.isArray(res)) return;
  for (let i = 0; i < plan.defs.length; i++) {
    const v = res[i];
    plan.res[i] = v === 1 || v === true ? 1 : v === 0 || v === false ? 0 : null;
  }
}

/** The finale the results earn: 'perfect' (all clean), 'ok' (at most one stumble) or 'weak'. */
export function legendRunFinale(plan) {
  const n = plan?.defs?.length || 0;
  let miss = 0;
  for (let i = 0; i < n; i++) if (plan.res?.[i] !== 1) miss += 1;
  const tier = n > 0 && miss === 0 ? 'perfect' : miss <= 1 ? 'ok' : 'weak';
  return { tier, hits: n - miss, misses: miss, n, ...RAJD_FINALE[tier] };
}

/** How far into his stumble after defender d he is at story time tau (0: none). */
function stumbleAt(plan, d, tau) {
  if (plan.res?.[d.i] !== 0) return 0;
  return bump(tau - d.tau, RT.ST_A, RT.ST_B);
}

/** Real s from the start of the run at which the story clock reaches tau. */
export function realAt(plan, tau) {
  const tab = plan.tab;
  if (tau <= 0) return 0;
  if (tau >= plan.tauEnd) return plan.runEnd;
  let lo = 0;
  let hi = tab.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (tab[m] < tau) lo = m;
    else hi = m;
  }
  const k = (tau - tab[lo]) / Math.max(1e-9, tab[hi] - tab[lo]);
  return (lo + k) * RT.STEP;
}

/**
 * Real time of the run at which he is at x (online: the clients read the clock off the interpolated
 * snapshot, so the poses match the positions they show). runEnd once he has stopped.
 */
export function legendRunClock(plan, x) {
  const u = plan.D * x;
  if (u <= plan.uS) return 0;
  if (u >= plan.uF - 1e-3) return plan.runEnd;
  let lo = 0;
  let hi = plan.tauEnd;
  for (let i = 0; i < 36; i++) {
    const m = (lo + hi) / 2;
    if (runU(plan, m) < u) lo = m;
    else hi = m;
  }
  return realAt(plan, (lo + hi) / 2);
}

/** Story clock at real time t. */
export function storyAt(plan, t) {
  const tab = plan.tab;
  const x = t / RT.STEP;
  if (x <= 0) return 0;
  if (x >= tab.length - 1) return plan.tauEnd;
  const i = Math.floor(x);
  return lerp(tab[i], tab[i + 1], x - i);
}

/** The run's line across the pitch at u (before the swerves). */
export function legendRunLineZ(plan, u) {
  return baseZ(plan, u);
}

function baseZ(plan, u) {
  const f = plan.flank;
  if (f) {
    // Kuba: out to the wing, down it, then in towards the corner of the box
    const out = smooth(plan.uS, plan.uS + f.outLen, u);
    return lerp(lerp(plan.zS, f.zW, out), plan.zF, smooth(f.uIn0, f.uIn1, u));
  }
  return lerp(plan.zS, plan.zF, clamp((u - plan.uS) / Math.max(1, plan.uF - plan.uS), 0, 1));
}

/** His line: the straight run plus a swerve round each defender. */
function runZ(plan, u) {
  let z = baseZ(plan, u);
  for (const d of plan.defs) {
    z += d.side * RT.SIDE * win((u - d.u) / RT.SWERVE);
    if (d.kind === 'feint') z -= d.side * 0.55 * win((u - d.u + 1.5) / 1.1); // the dip the wrong way first
  }
  return clamp(z, -HW + 1, HW - 1);
}

/** The ball's line: his, except where a trick sends it straight on (through the legs, over the head). */
function ballZ(plan, u) {
  let z = baseZ(plan, u);
  for (const d of plan.defs) z += d.side * RT.SIDE * win((u - d.u) / RT.SWERVE) * BALL_FOLLOW[d.kind];
  return clamp(z, -HW + 1, HW - 1);
}

/** Distance up the pitch at story time tau. */
function runU(plan, tau) {
  const V = RT.V_RUN;
  const go = RT.GO_SEC;
  const st = RT.STOP_SEC;
  if (tau <= 0) return plan.uS;
  if (tau < go) return plan.uS + (V * tau * tau) / (2 * go);
  if (tau >= plan.tauEnd) return plan.uF;
  if (tau > plan.tauEnd - st) {
    const r = plan.tauEnd - tau;
    return plan.uF - (V * r * r) / (2 * st);
  }
  return plan.uS + V * (tau - go / 2);
}

/** Running speed 0..1 at story time tau. */
function runSpeed(plan, tau) {
  if (tau <= 0 || tau >= plan.tauEnd) return 0;
  if (tau < RT.GO_SEC) return tau / RT.GO_SEC;
  if (tau > plan.tauEnd - RT.STOP_SEC) return (plan.tauEnd - tau) / RT.STOP_SEC;
  return 1;
}

const xOf = (plan, u) => plan.D * u;

/**
 * Where everybody is at real time t of the run: tau (story clock), shooter {x, z, airY, face}, ball {x, y, z},
 * defs [{id, x, z, face}] (face = unit direction he looks). Pure: callers turn `face` into a yaw.
 */
export function legendRunFrame(plan, t) {
  const D = plan.D;
  const tau = storyAt(plan, t);
  const u = runU(plan, tau);
  const z = runZ(plan, u);
  const dz = (runZ(plan, u + 0.06) - runZ(plan, u - 0.06)) / 0.12;
  const hl = Math.hypot(1, dz);
  let fx = D / hl;
  let fz = dz / hl;
  let airY = 0;
  // ball: a touch every TOUCH story s (out ahead, back to his boot), its own line at the tricks
  let lead = 0.55 + 0.6 * (0.5 - 0.5 * Math.cos((2 * Math.PI * tau) / RT.TOUCH)) * runSpeed(plan, tau);
  let by = BALL_RADIUS;
  for (const d of plan.defs) {
    const r = tau - d.tau;
    const w = win(r / 0.32);
    if (w > 0) lead = lerp(lead, BEAT_LEAD[d.kind], w);
    if (d.kind === 'slide') airY = Math.max(airY, 0.78 * bump(r, -0.26, 0.2));
    if (d.kind === 'spin' && r > -0.3 && r < 0.3) {
      // ruletka: a full turn on the ball
      const a = 2 * Math.PI * easeInOut((r + 0.3) / 0.6) * -d.side * D;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const nx = fx * c - fz * s;
      fz = fx * s + fz * c;
      fx = nx;
    }
  }
  if (tau >= plan.tauEnd - RT.STOP_SEC) lead = lerp(lead, 0.95, smooth(plan.tauEnd - RT.STOP_SEC, plan.tauEnd, tau));
  // a missed prompt: he stumbles out of the trick — lurches off his line, the ball runs away from him, his
  // shoulders swing round (only z / the ball / the facing: x stays on the run, online clocks read it)
  let sz = z;
  for (const d of plan.defs) {
    const s = stumbleAt(plan, d, tau);
    if (s <= 0) continue;
    sz += -d.side * 0.55 * s;
    lead += 1.0 * s;
    const a = 0.5 * s * -d.side * D;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const nx = fx * c - fz * sn;
    fz = fx * sn + fz * c;
    fx = nx;
  }
  const ub = u + lead;
  for (const d of plan.defs) {
    if (d.kind === 'sombrero') by += 2.7 * bump(ub, d.u - 1.5, d.u + 1.7);
    else if (d.kind === 'slide') by += 1.0 * bump(ub, d.u - 1.2, d.u + 1.3);
  }
  // after the run he stands at the strike spot, facing the aimed goal
  if (t >= plan.runEnd) {
    fx = D;
    fz = 0;
  }
  const defs = plan.defs.map((d) => defFrame(plan, d, tau, { x: xOf(plan, u), z }));
  return {
    tau,
    stage: t < plan.runEnd ? 'run' : t < plan.windEnd ? 'wind' : t < plan.strikeAt ? 'strike' : 'done',
    shooter: { x: xOf(plan, u), z: sz, airY, face: { x: fx, z: fz } },
    ball: { x: xOf(plan, ub), y: by, z: ballZ(plan, ub) },
    defs,
  };
}

/** A defender's spots: E where he meets him, R where he waits before closing him down. */
function defSpots(plan, d) {
  const D = plan.D;
  const s = d.side;
  if (d.kind === 'slide') {
    // he slides in from the side the runner is going, across his line
    return {
      R: { u: d.u + 1.3, z: d.z + s * 4.4 },
      E: { u: d.u + 0.5, z: d.z + s * 3.5 },
      E2: { u: d.u - 0.8, z: d.z - s * 1.1 },
      D,
    };
  }
  const off = { feint: -0.3, nutmeg: 0, sombrero: 0, spin: -0.2 }[d.kind] || 0;
  const E = { u: d.u + 0.25, z: d.z + s * off };
  return { R: { u: E.u + 2.6, z: E.z - s * 0.8 }, E, E2: E, D };
}

function defFrame(plan, d, tau, sh) {
  const D = plan.D;
  const r = tau - d.tau;
  const sp = defSpots(plan, d);
  let u = sp.R.u;
  let z = sp.R.z;
  // closing him down
  const k = easeInOut(smooth(-0.95, -0.32, r));
  u = lerp(sp.R.u, sp.E.u, k);
  z = lerp(sp.R.z, sp.E.z, k);
  let face = null;
  if (d.kind === 'slide') {
    const ks = easeOut(smooth(-0.36, 0.26, r));
    if (r > -0.36) {
      u = lerp(sp.E.u, sp.E2.u, ks);
      z = lerp(sp.E.z, sp.E2.z, ks);
      const fu = sp.E2.u - sp.E.u;
      const fz = sp.E2.z - sp.E.z;
      const l = Math.hypot(fu, fz) || 1;
      face = { x: (D * fu) / l, z: fz / l };
    }
  } else if (d.kind === 'feint') {
    // throws himself the wrong way
    const kl = easeOut(smooth(-0.3, 0.05, r));
    z += -d.side * 1.2 * kl;
    u -= 0.3 * kl;
  } else if (d.kind === 'sombrero') {
    u += 0.6 * easeOut(smooth(-0.1, 0.3, r)); // stumbles back looking up at it
  } else if (d.kind === 'spin') {
    u -= 0.85 * easeOut(smooth(-0.2, 0.12, r)); // lunges at where the ball was
  }
  const x = D * u;
  if (!face) {
    // looks at him; after the trick he turns after the ball (siatka: right round)
    let fx = sh.x - x;
    let fz = sh.z - z;
    const freeze = d.kind === 'nutmeg' ? 0.02 : 0.08;
    if (r > freeze) {
      fx = -D; // where he met him
      fz = 0;
    }
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    if (d.kind === 'nutmeg' && r > 0.02) {
      const a = Math.PI * easeInOut((r - 0.02) / 0.2) * d.side;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const nx = fx * c - fz * s;
      fz = fx * s + fz * c;
      fx = nx;
    }
    face = { x: fx, z: fz };
  }
  return { id: d.id, x, z, face };
}

/** Lateral world direction (sign along z) a figure facing `face` falls to when it rolls by +1 (its right). */
function rightZ(face) {
  // the figure's left is (face.z, -face.x): its right is (-face.z, face.x)
  return face.x;
}

const ZERO = () => ({
  legL: 0, legR: 0, legZL: 0, legZR: 0, kneeL: 0, kneeR: 0, footL: 0, footR: 0,
  armL: 0, armR: 0, sprL: 0.1, sprR: -0.1, elbL: 0, elbR: 0,
  pitch: 0, roll: 0, lift: 0, twist: 0, hipYaw: 0, lean: 0, nod: 0, head: 0,
});

/** Running stride (phase ph, amount a 0..1). */
function stride(o, ph, a) {
  const s = Math.sin(ph);
  o.legL = 0.8 * s * a;
  o.legR = -0.8 * s * a;
  o.kneeL = (0.25 + 0.95 * Math.max(0, s)) * a;
  o.kneeR = (0.25 + 0.95 * Math.max(0, -s)) * a;
  o.footL = 0.2 * Math.max(0, s) * a;
  o.footR = 0.2 * Math.max(0, -s) * a;
  o.armL = -0.75 * s * a;
  o.armR = 0.75 * s * a;
  o.elbL = 1.05 * a;
  o.elbR = 1.05 * a;
  o.sprL = 0.12 + 0.05 * a;
  o.sprR = -0.12 - 0.05 * a;
  o.pitch = 0.2 * a;
  o.lean = 0.1 * a;
  o.lift = 0.05 * Math.abs(Math.cos(ph)) * a;
  o.twist = 0.12 * s * a;
}

/** Kmiecik's limbs (Klocuch pose channels, applyKlocuchPose) at real time t of the run; time = a free clock. */
export function legendRunLimbs(plan, t, time = 0) {
  const o = ZERO();
  if (t < plan.runEnd) {
    const tau = storyAt(plan, t);
    const u = runU(plan, tau);
    stride(o, (Math.PI * (u - plan.uS)) / 1.25, Math.max(0.25, runSpeed(plan, tau)));
    for (const d of plan.defs) {
      const r = tau - d.tau;
      if (r < -0.45 || r > 0.4) continue;
      const w = win(r / 0.4);
      if (d.kind === 'feint') {
        // przekładanka: the right boot circles over the ball, the shoulders dip the wrong way
        const b = bump(r, -0.36, -0.02);
        o.legR = lerp(o.legR, -0.75, b);
        o.legZR = 0.55 * b;
        o.kneeR = lerp(o.kneeR, 0.5, b);
        o.roll += 0.32 * Math.sin(Math.PI * clamp((r + 0.36) / 0.5, 0, 1) * 2) * -d.side;
        o.sprL += 0.6 * w;
        o.sprR -= 0.6 * w;
      } else if (d.kind === 'nutmeg') {
        // the toe-poke between the legs
        const b = bump(r, -0.34, -0.06);
        o.legR = lerp(o.legR, -0.95, b);
        o.kneeR = lerp(o.kneeR, 0.15, b);
        o.legL = lerp(o.legL, 0.35, b);
        o.pitch += 0.12 * b;
        o.sprL += 0.5 * w;
        o.sprR -= 0.5 * w;
      } else if (d.kind === 'slide') {
        // over the sliding boots: knees tucked, arms up
        const b = bump(r, -0.28, 0.22);
        o.legL = lerp(o.legL, -1.05, b);
        o.kneeL = lerp(o.kneeL, 1.7, b);
        o.legR = lerp(o.legR, 0.55, b);
        o.kneeR = lerp(o.kneeR, 1.5, b);
        o.armL = lerp(o.armL, -1.7, b);
        o.armR = lerp(o.armR, -1.5, b);
        o.sprL += 0.7 * b;
        o.sprR -= 0.7 * b;
        o.pitch += 0.1 * b;
      } else if (d.kind === 'sombrero') {
        // the heel flick up over his head
        const b = bump(r, -0.4, -0.12);
        o.legR = lerp(o.legR, 0.9, b);
        o.kneeR = lerp(o.kneeR, 1.9, b);
        o.footR = lerp(o.footR, -0.4, b);
        o.pitch -= 0.08 * b;
        o.sprL += 0.6 * w;
        o.sprR -= 0.6 * w;
      } else if (d.kind === 'spin') {
        // ruletka: arms out, short steps round the ball
        const b = bump(r, -0.32, 0.32);
        o.sprL += 0.85 * b;
        o.sprR -= 0.85 * b;
        o.armL = lerp(o.armL, -0.4, b);
        o.armR = lerp(o.armR, -0.4, b);
        o.legL *= 1 - 0.5 * b;
        o.legR *= 1 - 0.5 * b;
        o.pitch -= 0.1 * b;
      }
    }
    // a missed prompt: the stagger — pitched forward, a knee buckling, arms windmilling for balance
    for (const d of plan.defs) {
      const s = stumbleAt(plan, d, tau);
      if (s <= 0) continue;
      const wm = Math.sin(tau * 38 + d.i);
      o.pitch += 0.6 * s;
      o.roll += 0.32 * s * -d.side * plan.D;
      o.lift -= 0.12 * s;
      o.kneeL = lerp(o.kneeL, 1.25, s);
      o.legL = lerp(o.legL, -0.55, s);
      o.legR = lerp(o.legR, 0.6, s);
      o.kneeR = lerp(o.kneeR, 0.35, s);
      o.armL = lerp(o.armL, -1.9 + 0.9 * wm, s);
      o.armR = lerp(o.armR, -1.3 - 0.9 * wm, s);
      o.sprL += 0.95 * s;
      o.sprR -= 0.95 * s;
      o.elbL = lerp(o.elbL, 0.2, s);
      o.elbR = lerp(o.elbR, 0.2, s);
      o.nod = (o.nod || 0) - 0.35 * s;
    }
    return o;
  }
  // the plant and the big back-swing (classic wind-up, bigger), then the strike
  const tremble = Math.sin(time * 70) * 0.03;
  if (t < plan.windEnd) {
    const k = easeInOut((t - plan.runEnd) / RT.WIND_SEC);
    o.legR = lerp(0.3, 2.05, k);
    o.kneeR = lerp(0.4, 1.65, k);
    o.footR = 0.45 * k;
    o.legL = -0.25 * k;
    o.kneeL = 0.45 * k;
    o.armL = lerp(-0.3, -2.1, k);
    o.armR = lerp(0.2, 1.2, k);
    o.sprL = lerp(0.3, 1.15, k);
    o.sprR = lerp(-0.3, -1.05, k);
    o.twist = lerp(0.1, 0.75, k) + tremble * k;
    o.pitch = lerp(0.1, -0.32, k);
    o.roll = -0.16 * k + tremble * k;
    o.lift = 0.14 * k;
    o.elbL = 0.3;
    o.elbR = 0.6;
    return o;
  }
  const e = Math.pow(clamp((t - plan.windEnd) / RT.STRIKE_SEC, 0, 1), 2);
  o.legR = lerp(2.05, -1.85, e);
  o.kneeR = lerp(1.65, 0.05, e);
  o.footR = lerp(0.45, -0.2, e);
  o.legL = lerp(-0.2, 0.3, e);
  o.kneeL = 0.3;
  o.armL = lerp(-2.1, 0.8, e);
  o.armR = lerp(1.2, -1.6, e);
  o.sprL = lerp(1.15, 0.9, e);
  o.sprR = lerp(-1.05, -0.8, e);
  o.twist = lerp(0.75, -0.5, e);
  o.pitch = lerp(-0.32, 0.34, e);
  o.roll = lerp(-0.16, 0.06, e);
  o.lift = lerp(0.14, 0.28, e);
  return o;
}

/**
 * Defender i's pose at real time t: Klocuch channels + `lie` (0..1, how far down he is) and `hit` (his legs
 * are off: t >= tPop). face = his facing (legendRunFrame) to work out which way "his right" is.
 */
export function legendRunDefPose(plan, i, t, face, time = 0) {
  const d = plan.defs[i];
  const o = ZERO();
  const tau = storyAt(plan, Math.min(t, plan.runEnd));
  const r = tau - d.tau;
  // set, half crouched, arms out
  o.legL = 0.12;
  o.legR = -0.08;
  o.kneeL = 0.45;
  o.kneeR = 0.45;
  o.footL = -0.1;
  o.footR = -0.1;
  o.pitch = 0.14;
  o.lean = 0.12;
  o.sprL = 0.35;
  o.sprR = -0.35;
  o.armL = -0.3;
  o.armR = -0.3;
  o.elbL = 0.5;
  o.elbR = 0.5;
  o.lift = -0.04;
  // closing him down: a jog
  const jog = bump(r, -0.95, -0.3);
  if (jog > 0) {
    const s = Math.sin(r * 26);
    o.legL += 0.55 * s * jog;
    o.legR -= 0.55 * s * jog;
    o.armL -= 0.5 * s * jog;
    o.armR += 0.5 * s * jog;
  }
  // which way his roll (+ = his right) sends him in world z
  const rz = rightZ(face || { x: -plan.D, z: 0 });
  const toward = (zDir) => (Math.sign(zDir * rz) || 1); // roll sign that tips him towards world zDir
  let lie = 0;
  if (d.kind === 'feint') {
    // throws himself (and a leg) the wrong way, then over he goes on to his side
    const lunge = smooth(-0.3, 0.0, r);
    const rs = toward(-d.side);
    const legIsLeft = rs < 0; // tipping left: the left leg goes out
    if (legIsLeft) {
      o.legZL = 0.85 * lunge;
      o.legL = lerp(o.legL, -0.4, lunge);
      o.kneeL = lerp(o.kneeL, 0.1, lunge);
    } else {
      o.legZR = -0.85 * lunge;
      o.legR = lerp(o.legR, -0.4, lunge);
      o.kneeR = lerp(o.kneeR, 0.1, lunge);
    }
    o.roll = rs * 0.55 * lunge;
    o.pitch = lerp(o.pitch, 0.35, lunge);
    o.sprL = lerp(o.sprL, 1.2, lunge);
    o.sprR = lerp(o.sprR, -1.2, lunge);
    lie = easeOut(smooth(0.0, POP.feint, r));
    o.roll = lerp(o.roll, rs * 1.5, lie);
    o.pitch = lerp(o.pitch, 0.1, lie);
  } else if (d.kind === 'nutmeg') {
    // legs wide, the ball through them, he spins round and sits down hard
    const wide = smooth(-0.4, -0.12, r);
    o.legZL = 0.5 * wide;
    o.legZR = -0.5 * wide;
    o.kneeL = lerp(o.kneeL, 0.75, wide);
    o.kneeR = lerp(o.kneeR, 0.75, wide);
    o.lift -= 0.08 * wide;
    o.nod = 0.6 * bump(r, -0.2, 0.1); // looks down between his legs
    lie = easeOut(smooth(0.08, POP.nutmeg, r));
    o.pitch = lerp(o.pitch, -1.45, lie);
    o.legL = lerp(o.legL, -1.2, lie);
    o.legR = lerp(o.legR, -0.8, lie);
    o.legZL *= 1 - lie;
    o.legZR *= 1 - lie;
    o.lift += 0.18 * lie;
  } else if (d.kind === 'slide') {
    // the sliding tackle at the boots that are no longer there
    const sl = smooth(-0.42, -0.26, r);
    o.pitch = lerp(o.pitch, -1.2, sl);
    o.legL = lerp(o.legL, -1.45, sl);
    o.kneeL = lerp(o.kneeL, 0.05, sl);
    o.legR = lerp(o.legR, -0.55, sl);
    o.kneeR = lerp(o.kneeR, 1.25, sl);
    o.armL = lerp(o.armL, 0.6, sl);
    o.armR = lerp(o.armR, 0.4, sl);
    o.sprL = lerp(o.sprL, 0.6, sl);
    o.sprR = lerp(o.sprR, -0.6, sl);
    o.lift += 0.16 * sl;
    lie = smooth(-0.32, POP.slide, r);
    o.roll = toward(d.side) * 0.5 * smooth(0.1, 0.5, r); // flops over on the stop
  } else if (d.kind === 'sombrero') {
    // looks up at it going over, backpedals, and goes over backwards
    const up = smooth(-0.3, -0.05, r);
    o.nod = -0.75 * up;
    o.pitch = lerp(o.pitch, -0.3, up);
    o.armL = lerp(o.armL, -1.4, up);
    o.armR = lerp(o.armR, -1.1, up);
    lie = easeOut(smooth(0.04, POP.sombrero, r));
    o.pitch = lerp(o.pitch, -1.48, lie);
    o.legL = lerp(o.legL, -1.0, lie);
    o.legR = lerp(o.legR, -1.3, lie);
    o.lift += 0.16 * lie;
  } else if (d.kind === 'spin') {
    // lunges at thin air and lands flat on his face, arms out in front
    const ln = smooth(-0.22, 0.0, r);
    o.pitch = lerp(o.pitch, 0.6, ln);
    o.legR = lerp(o.legR, -0.9, ln);
    o.kneeR = lerp(o.kneeR, 0.2, ln);
    o.armL = lerp(o.armL, -1.4, ln);
    o.armR = lerp(o.armR, -1.4, ln);
    lie = easeOut(smooth(-0.02, POP.spin, r));
    o.pitch = lerp(o.pitch, 1.5, lie);
    o.legL = lerp(o.legL, 0.7, lie);
    o.legR = lerp(o.legR, 0.5, lie);
    o.armL = lerp(o.armL, -2.8, lie);
    o.armR = lerp(o.armR, -2.8, lie);
    o.lift += 0.16 * lie;
  }
  if (lie > 0.98) {
    // down on the turf: the arms flap about
    const k = smooth(POP[d.kind], POP[d.kind] + 0.5, r);
    o.sprL += 0.35 * Math.sin(time * 9 + i) * k;
    o.sprR -= 0.35 * Math.sin(time * 9 + i + 1.3) * k;
  }
  o.lie = lie;
  o.hit = t >= d.tPop;
  return o;
}

/** Index of the camera set-up at real time t. */
export function legendRunShot(plan, t) {
  const s = plan.shots;
  let k = 0;
  for (let i = 1; i < s.length; i++) if (t >= s[i].t0) k = i;
  return k;
}

/** Defenders a camera set-up is about (never hidden from it): this beat's and the one just beaten. */
export function legendRunKeep(plan, k) {
  const shot = plan.shots[k];
  if (!shot) return [];
  if (shot.kind === 'open') return [];
  return shot.i >= 0 ? [shot.i, shot.i - 1] : [];
}

/**
 * The run's camera. fr = legendRunFrame(plan, t), L = unit side the cameras sit on. Writes out.pos / out.look
 * ({x, y, z}); returns {fov, roll, shot}. Each set-up whips in from the last one over WHIP_SEC.
 */
export function legendRunCamera(plan, t, fr, L, out) {
  const k = legendRunShot(plan, t);
  const a = { pos: { x: 0, y: 0, z: 0 }, look: { x: 0, y: 0, z: 0 } };
  const ca = shotCamera(plan, plan.shots[k], t, fr, L, a);
  const w = (t - plan.shots[k].t0) / RT.WHIP_SEC;
  if (k > 0 && w < 1 && plan.shots[k].kind !== 'wind') {
    const b = { pos: { x: 0, y: 0, z: 0 }, look: { x: 0, y: 0, z: 0 } };
    const cb = shotCamera(plan, plan.shots[k - 1], t, fr, L, b);
    const e = easeInOut(w);
    for (const key of ['x', 'y', 'z']) {
      out.pos[key] = lerp(b.pos[key], a.pos[key], e);
      out.look[key] = lerp(b.look[key], a.look[key], e);
    }
    // the whip: a quick roll into the swing
    return { fov: lerp(cb.fov, ca.fov, e) + 8 * Math.sin(Math.PI * e), roll: ca.roll + 0.09 * Math.sin(Math.PI * e) * (k % 2 ? 1 : -1), shot: k, whip: 1 - e };
  }
  for (const key of ['x', 'y', 'z']) {
    out.pos[key] = a.pos[key];
    out.look[key] = a.look[key];
  }
  return { fov: ca.fov, roll: ca.roll, shot: k, whip: 0 };
}

function shotCamera(plan, shot, t, fr, L, out) {
  const D = plan.D;
  const sh = fr.shooter;
  // f = up the pitch, n = towards the camera side
  const f = { x: D, z: 0 };
  const n = { x: 0, z: L.z < 0 ? -1 : 1 };
  const at = (base, a, b, y, o) => {
    o.x = base.x + f.x * a + n.x * b;
    o.z = base.z + f.z * a + n.z * b;
    o.y = y;
    return o;
  };
  let fov = 44;
  let roll = 0;
  if (shot.kind === 'open') {
    // low, out in front and to the side: he comes at us, the first defender waiting
    at(sh, 6.8, 4.4, 1.35, out.pos);
    at(sh, 1.8, 0, 0.95, out.look);
    fov = 46;
  } else if (shot.kind === 'through') {
    // behind him, a little high: the box and the goal open up ahead
    at(sh, -4.8, 2.0, 2.1, out.pos);
    at(sh, 7, -0.3, 1.0, out.look);
    fov = 52;
  } else if (shot.kind === 'wind') {
    // three-quarters from behind his right shoulder (the kicking leg swings back towards us), the goal
    // beyond him, a slow push-in
    const k = easeInOut((t - plan.runEnd) / RT.WIND_SEC);
    const fl = Math.hypot(HL * D - sh.x, plan.zF - sh.z) || 1;
    const gx = (HL * D - sh.x) / fl;
    const gz = (plan.zF - sh.z) / fl;
    // his right: (-gz, gx)
    const dist = lerp(5.9, 5.0, k);
    const back = lerp(3.0, 2.2, k);
    out.pos.x = sh.x - gz * dist - gx * back;
    out.pos.z = sh.z + gx * dist - gz * back;
    out.pos.y = lerp(1.5, 1.05, k);
    out.look.x = sh.x + gx * 2.0;
    out.look.z = sh.z + gz * 2.0;
    out.look.y = 1.0;
    fov = lerp(44, 38, k);
    roll = 0.05 * k;
  } else {
    const d = plan.defs[shot.i];
    const ex = D * d.u;
    const ez = d.z;
    const E = { x: ex, z: ez };
    // s = the side he goes past on (the cameras keep clear of his line)
    const s = { x: 0, z: d.side };
    const atS = (base, a, b, y, o) => {
      o.x = base.x + f.x * a + s.x * b;
      o.z = base.z + f.z * a + s.z * b;
      o.y = y;
      return o;
    };
    // a dolly along with the run (up the pitch only: the set-up keeps its side)
    const along = (sh.x - ex) * D;
    const base = { x: ex + D * along * 0.45, z: ez };
    const mid = { x: (sh.x + ex) / 2, z: (sh.z + ez) / 2 };
    if (shot.kind === 'feint') {
      // ahead of the defender, wide on the side he goes: he comes at us, the defender dives the other way
      atS(base, 5.6, 4.6, 1.35, out.pos);
      at(mid, 0.3, 0, 0.85, out.look);
      fov = 40;
    } else if (shot.kind === 'nutmeg') {
      // on the grass ahead of the defender (off his line), looking back between his legs
      atS(base, 6.6 + Math.max(0, along) * 0.45, -0.25, 0.42, out.pos);
      at(E, -0.6, 0, 0.62, out.look);
      fov = 34;
      roll = 0.04 * d.side;
    } else if (shot.kind === 'slide') {
      // side-on and low, on the far side of the slide: it comes at us under the jump
      atS(base, 0.8, -7.2, 0.95, out.pos);
      at(mid, 0.4, 0, 0.8, out.look);
      fov = 40;
    } else if (shot.kind === 'sombrero') {
      // low, ahead and off to the side, looking up as the ball goes over his head
      atS(base, 5.4, -3.2, 0.45, out.pos);
      atS(E, 0.2, 0.3, 1.55, out.look);
      fov = 48;
      roll = -0.05 * d.side;
    } else {
      // ruletka: a high crane on the side he turns: the turn round the ball and the lunge at nothing
      atS(base, 3.2, 5.6, 2.9, out.pos);
      at(mid, 0.4, 0, 0.55, out.look);
      fov = 42;
    }
  }
  // stay out of the stands
  out.pos.x = clamp(out.pos.x, -(HL + 3.5), HL + 3.5);
  out.pos.z = clamp(out.pos.z, -(HW + 3.5), HW + 3.5);
  return { fov, roll };
}
