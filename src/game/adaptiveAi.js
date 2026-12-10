// Adaptive AI ("AI, które się uczy"): rubber-banding for the blue AI on top of the chosen difficulty.
//
// One signed, slowly easing value per match:
//   intensity  0 .. +1  blue "turns up the heat" (it trails, or red dominates shots / possession):
//                       more pressing, quicker decisions / passing / shooting, a little better
//                       finishing and a sharper keeper;
//   intensity  0 .. -1  blue leads by 2+ goals and eases off a little: less pressing, slower decisions.
// The value slews toward its target at most HEAT_RATE / EASE_RATE per second of game time (0 -> 1 in
// ~30 s), and every effect is a bounded offset of the base level (speed never beyond ~+5 % / -3 %).
// MatchEngine calls updateAdaptiveAi() every 'playing' frame; it swaps engine.difficulty for the blended
// tuning object (ai.js / setPieces.js / keeper code read it as before). engine.baseDifficulty = the pick.

export const ADAPTIVE_AI_TUNING = Object.freeze({
  ENABLED: true,
  // Slew rates (intensity units per second of game time)
  HEAT_RATE: 1 / 30, // rising toward a positive target
  EASE_RATE: 1 / 26, // falling toward a negative target
  RELAX_RATE: 1 / 22, // returning toward 0
  // Targets
  TRAIL_BASE: 0.5, // one goal down
  TRAIL_PER_GOAL: 0.28, // each further goal down
  TRAIL_LATE: 0.25, // + this * match progress (0..1) while trailing
  TRAIL_DOM: 0.15, // + this * red dominance while trailing
  LEVEL_DOM: 0.6, // level score: red dominance alone can push it this far
  LEAD1_DOM: 0.3, // blue one goal up but outplayed
  EASE_LEAD2: -0.55, // blue two up
  EASE_PER_GOAL: -0.2, // each further goal up
  EASE_MIN: -0.9,
  // Red dominance (0..1) from recent shots and possession (exponentially decayed windows)
  SHOT_WINDOW_SEC: 75, // shot counters decay with this time constant
  SHOT_MARGIN: 1.5, // red recent shots minus blue recent shots above this start to count...
  SHOT_RANGE: 4.0, // ...full weight this many shots later
  POSS_WINDOW_SEC: 40, // possession share time constant
  POSS_FROM: 0.56, // red possession share above this starts to count...
  POSS_RANGE: 0.18, // ...full weight this much higher
  DOM_SHOT_W: 0.6,
  DOM_POSS_W: 0.4,
  // HUD cue ("Niebiescy podkręcają tempo!") when the heat crosses HEAT_TOAST_ON; re-armed below HEAT_TOAST_OFF
  HEAT_TOAST_ON: 0.45,
  HEAT_TOAST_OFF: 0.2,
});

// Effect at full heat (+1) and full ease (-1) for each difficulty field.
// mul: base * (1 + v * |intensity|), add: base + v * |intensity|. Results are clamped to [min, max].
// The pace / pressing entries are scaled down with the calmer gameplay (PRESS_TUNING in constants.js):
// a trailing blue presses a bit sooner and harder, but never back to the old rush (old values in brackets).
const EFFECTS = {
  aiReactionSec: { mode: 'mul', heat: -0.16, ease: 0.15, min: 0.05, max: 0.5 }, // [-0.22]
  aiDecisionInterval: { mode: 'mul', heat: -0.18, ease: 0.22, min: 0.08, max: 0.6 }, // [-0.28]
  aiSpeedMult: { mode: 'mul', heat: 0.03, ease: -0.03, min: 0.75, max: 1.14 }, // [0.05]
  aiSprintChance: { mode: 'add', heat: 0.12, ease: -0.15, min: 0.1, max: 0.95 }, // [0.2]
  aiPassAccuracy: { mode: 'add', heat: 0.03, ease: 0, min: 0.6, max: 0.98 },
  aiShotAccuracy: { mode: 'add', heat: 0.07, ease: -0.03, min: 0.4, max: 0.92 },
  aiShotPowerMult: { mode: 'mul', heat: 0.03, ease: 0, min: 0.7, max: 1.12 },
  aiPressRange: { mode: 'add', heat: 2.0, ease: -2.5, min: 8, max: 21 }, // [3.5 / -3.0]
  aiTackleRange: { mode: 'add', heat: 0.08, ease: -0.1, min: 1.6, max: 2.4 }, // [0.15]
  aiTackleCooldown: { mode: 'mul', heat: -0.1, ease: 0.15, min: 1.15, max: 3.6 }, // [-0.18]
  aiTackleChance: { mode: 'add', heat: 0.06, ease: -0.12, min: 0.3, max: 0.97 }, // [0.1] feint reading only
  aiLungeChance: { mode: 'add', heat: 0.06, ease: -0.1, min: 0.2, max: 0.98 },
  aiEngageSec: { mode: 'mul', heat: -0.2, ease: 0.2, min: 0.22, max: 2.0 },
  aiInterceptChance: { mode: 'add', heat: 0.05, ease: -0.06, min: 0.4, max: 0.85 },
  gkReactionMult: { mode: 'mul', heat: 0.06, ease: 0, min: 0.8, max: 1.28 },
  gkSkillBonus: { mode: 'add', heat: 0.06, ease: 0, min: -0.4, max: 0.2 },
  aiShotSelectivity: { mode: 'add', heat: -0.08, ease: 0.05, min: 0.36, max: 0.72 },
  aiPatienceSec: { mode: 'mul', heat: -0.4, ease: 0.4, min: 0.6, max: 3.6 },
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createAdaptiveAi() {
  return {
    intensity: 0,
    target: 0,
    dominance: 0,
    redShots: 0, // decayed recent shot counts
    blueShots: 0,
    redPoss: 0.5, // decayed red share of possession
    seenShots: { red: 0, blue: 0 },
    heatSeq: 0, // +1 every time the HUD cue should show
    heatArmed: true,
    cachedFor: null, // intensity the cached blend was built for
    cachedBase: null,
    cached: null,
  };
}

/** Base difficulty blended with the signed intensity (-1..1). */
export function blendDifficulty(base, intensity) {
  const k = clamp(Number(intensity) || 0, -1, 1);
  if (!base || Math.abs(k) < 1e-4) return base;
  const out = { ...base };
  const a = Math.abs(k);
  for (const [key, fx] of Object.entries(EFFECTS)) {
    const b = base[key];
    if (!Number.isFinite(b)) continue;
    const v = k > 0 ? fx.heat : fx.ease;
    if (!v) continue;
    const raw = fx.mode === 'mul' ? b * (1 + v * a) : b + v * a;
    // never push a field past the base value in the "wrong" direction because of the clamp range
    out[key] = clamp(raw, Math.min(fx.min, b), Math.max(fx.max, b));
  }
  out.adaptive = k;
  return Object.freeze(out);
}

/** Target intensity from the score, match progress and red's recent dominance. */
function computeTarget(state, engine) {
  const T = ADAPTIVE_AI_TUNING;
  const diff = (engine.score?.blue ?? 0) - (engine.score?.red ?? 0); // from blue's point of view
  const total = Math.max(1, (engine.halfDurationSec || 120) * 2);
  const progress = clamp((engine.clockSec || 0) / total, 0, 1);
  const dom = state.dominance;
  if (diff < 0) {
    return clamp(T.TRAIL_BASE + T.TRAIL_PER_GOAL * (-diff - 1) + T.TRAIL_LATE * progress + T.TRAIL_DOM * dom, 0, 1);
  }
  if (diff === 0) return clamp(T.LEVEL_DOM * dom, 0, 1);
  if (diff === 1) return clamp(T.LEAD1_DOM * dom, 0, 1);
  return clamp(T.EASE_LEAD2 + T.EASE_PER_GOAL * (diff - 2), T.EASE_MIN, 0);
}

/**
 * Per 'playing' frame. Updates engine.adaptive (intensity, dominance...) and engine.difficulty.
 * Returns the current intensity.
 */
export function updateAdaptiveAi(engine, dt) {
  const T = ADAPTIVE_AI_TUNING;
  const s = engine.adaptive || (engine.adaptive = createAdaptiveAi());
  const base = engine.baseDifficulty || engine.difficulty;
  if (!T.ENABLED || engine.adaptiveAiEnabled === false) {
    s.intensity = 0;
    s.target = 0;
    engine.difficulty = base;
    return 0;
  }
  const step = Math.max(0, Math.min(0.1, Number(dt) || 0));

  // Recent shots (from the match stats deltas) and possession share, both exponentially decayed
  const shots = engine.stats?.shots || { red: 0, blue: 0 };
  const decay = Math.exp(-step / T.SHOT_WINDOW_SEC);
  s.redShots = s.redShots * decay + Math.max(0, shots.red - s.seenShots.red);
  s.blueShots = s.blueShots * decay + Math.max(0, shots.blue - s.seenShots.blue);
  s.seenShots.red = shots.red;
  s.seenShots.blue = shots.blue;
  const owner = engine.ball?.ownerId ? engine.players.find((p) => p.id === engine.ball.ownerId) : null;
  if (owner) {
    const a = 1 - Math.exp(-step / T.POSS_WINDOW_SEC);
    s.redPoss += ((owner.team === 'red' ? 1 : 0) - s.redPoss) * a;
  }
  const shotDom = clamp((s.redShots - s.blueShots - T.SHOT_MARGIN) / T.SHOT_RANGE, 0, 1);
  const possDom = clamp((s.redPoss - T.POSS_FROM) / T.POSS_RANGE, 0, 1);
  s.dominance = T.DOM_SHOT_W * shotDom + T.DOM_POSS_W * possDom;

  // Ease toward the target (linear slew: smooth, bounded, no jumps after a goal)
  s.target = computeTarget(s, engine);
  const d = s.target - s.intensity;
  let rate;
  if (s.target > 0 && d > 0) rate = T.HEAT_RATE;
  else if (s.target < 0 && d < 0) rate = T.EASE_RATE;
  else rate = T.RELAX_RATE;
  s.intensity += clamp(d, -rate * step, rate * step);

  // HUD cue when blue turns up the heat (hysteresis so it never spams)
  if (s.heatArmed && s.intensity >= T.HEAT_TOAST_ON) {
    s.heatArmed = false;
    s.heatSeq += 1;
  } else if (!s.heatArmed && s.intensity <= T.HEAT_TOAST_OFF) {
    s.heatArmed = true;
  }

  // Blend (rebuilt only when the intensity moved noticeably)
  if (s.cachedBase !== base || s.cachedFor === null || Math.abs(s.cachedFor - s.intensity) > 0.004) {
    s.cachedBase = base;
    s.cachedFor = s.intensity;
    s.cached = blendDifficulty(base, s.intensity);
  }
  engine.difficulty = s.cached;
  return s.intensity;
}

/** Debug / snapshot fields. */
export function adaptiveSnapshot(engine) {
  const s = engine.adaptive;
  if (!s) return { aiIntensity: 0, aiTarget: 0, aiDominance: 0, aiHeatSeq: 0 };
  return {
    aiIntensity: Math.round(s.intensity * 1000) / 1000,
    aiTarget: Math.round(s.target * 1000) / 1000,
    aiDominance: Math.round(s.dominance * 1000) / 1000,
    aiHeatSeq: s.heatSeq,
  };
}
