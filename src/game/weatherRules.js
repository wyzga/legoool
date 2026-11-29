// Weather: the one place that says how rain / snow / mist change the match.
//
// WEATHER_RULES is a live object read every step by physics.js (ball friction, bounce,
// keeper prediction), matchEngine.js (pass launch speed, keeper catch chance) and ai.js
// (player acceleration). setWeatherRules(kind) overwrites it in place, so every reader
// sees the new values without holding a reference to the engine.
//
// All values are multipliers on the clear-weather constants (1 = unchanged).
//   friction  exponential rolling resistance (physics GROUND_FRICTION)   < 1 = ball runs further
//   coulomb   constant rolling deceleration  (physics GROUND_COULOMB)
//   bounce    vertical restitution on a ground bounce (BOUNCE_RESTITUTION)
//   skid      horizontal speed kept through a ground bounce (rain skids on, snow digs in)
//   gkCatch   keeper's catch probability (the rest become parries / spills)
//   accel     player acceleration (ai.movePlayerToward blend rate)
//   passSpeed launch speed of ground / through passes
export const WEATHER_PRESETS = Object.freeze({
  clear: Object.freeze({ friction: 1, coulomb: 1, bounce: 1, skid: 1, gkCatch: 1, accel: 1, passSpeed: 1 }),
  rain: Object.freeze({ friction: 0.84, coulomb: 0.8, bounce: 0.85, skid: 1.0, gkCatch: 0.8, accel: 1, passSpeed: 1.02 }),
  snow: Object.freeze({ friction: 1.15, coulomb: 1.2, bounce: 0.8, skid: 0.88, gkCatch: 0.93, accel: 0.87, passSpeed: 1.08 }),
  mist: Object.freeze({ friction: 1, coulomb: 1, bounce: 1, skid: 1, gkCatch: 1, accel: 1, passSpeed: 1 }),
});

export const WEATHER_KINDS = Object.freeze(['clear', 'rain', 'snow', 'mist']);

/** Draft choices (Pogoda), 'random' resolves at kickoff via resolveWeather(). */
export const WEATHER_CHOICES = Object.freeze([
  { key: 'clear', label: 'Bezchmurnie' },
  { key: 'rain', label: 'Deszcz' },
  { key: 'snow', label: 'Śnieg' },
  { key: 'mist', label: 'Mgła' },
  { key: 'random', label: 'Losowa' },
]);

// 'Losowa' leans toward a clear night
export const RANDOM_WEIGHTS = Object.freeze({ clear: 0.46, rain: 0.24, snow: 0.15, mist: 0.15 });

// Intro lower third (stadium caption) per weather
export const WEATHER_CAPTIONS = Object.freeze({
  clear: 'Mecz nocny · 6 na 6',
  rain: 'Deszczowy wieczór przy Reymonta · 6 na 6',
  snow: 'Śnieżny wieczór przy Reymonta · 6 na 6',
  mist: 'Mglisty wieczór przy Reymonta · 6 na 6',
});

/** Live multipliers (mutated in place by setWeatherRules). */
export const WEATHER_RULES = { kind: 'clear', ...WEATHER_PRESETS.clear };

export function normalizeWeather(kind) {
  return WEATHER_KINDS.includes(kind) ? kind : 'clear';
}

/** 'random' / unknown -> a concrete kind (weighted toward clear). */
export function resolveWeather(choice, rnd = Math.random) {
  if (WEATHER_KINDS.includes(choice)) return choice;
  let r = rnd();
  for (const k of WEATHER_KINDS) {
    r -= RANDOM_WEIGHTS[k];
    if (r < 0) return k;
  }
  return 'clear';
}

export function setWeatherRules(kind) {
  const k = normalizeWeather(kind);
  Object.assign(WEATHER_RULES, WEATHER_PRESETS[k], { kind: k });
  return WEATHER_RULES;
}
