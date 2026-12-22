// Weather: the one place that says how rain / snow / mist change the match.
//
// WEATHER_RULES is a live object read every step by physics.js (ball friction, bounce,
// keeper prediction), matchEngine.js (pass launch speed, keeper catch chance) and ai.js
// (player acceleration). setWeatherRules(kind) overwrites it in place, so every reader
// sees the new values without holding a reference to the engine. Zmienna (variable weather)
// blends it in place too (blendWeatherRules, driven by game/weatherShift.js).
//
// All values are multipliers on the clear-weather constants (1 = unchanged).
//   friction  exponential rolling resistance (physics GROUND_FRICTION)   < 1 = ball runs further
//   coulomb   constant rolling deceleration  (physics GROUND_COULOMB)
//   bounce    vertical restitution on a ground bounce (BOUNCE_RESTITUTION)
//   skid      horizontal speed kept through a ground bounce (rain skids on, snow digs in)
//   gkCatch   keeper's catch probability (the rest become parries / spills)
//   accel     player acceleration (ai.movePlayerToward blend rate)
//   passSpeed launch speed of ground / through passes
import { t } from '../i18n.js';

export const WEATHER_PRESETS = Object.freeze({
  clear: Object.freeze({ friction: 1, coulomb: 1, bounce: 1, skid: 1, gkCatch: 1, accel: 1, passSpeed: 1 }),
  rain: Object.freeze({ friction: 0.84, coulomb: 0.8, bounce: 0.85, skid: 1.0, gkCatch: 0.8, accel: 1, passSpeed: 1.02 }),
  snow: Object.freeze({ friction: 1.15, coulomb: 1.2, bounce: 0.8, skid: 0.88, gkCatch: 0.93, accel: 0.87, passSpeed: 1.08 }),
  mist: Object.freeze({ friction: 1, coulomb: 1, bounce: 1, skid: 1, gkCatch: 1, accel: 1, passSpeed: 1 }),
});

export const WEATHER_KINDS = Object.freeze(['clear', 'rain', 'snow', 'mist']);

/** Draft choices (Pogoda), 'variable' / 'random' resolve at kickoff via resolveWeatherPlan(). */
export const WEATHER_CHOICES = Object.freeze([
  { key: 'clear', label: t('Bezchmurnie') },
  { key: 'rain', label: t('Deszcz') },
  { key: 'snow', label: t('Śnieg') },
  { key: 'mist', label: t('Mgła') },
  { key: 'variable', label: t('Zmienna') },
  { key: 'random', label: t('Losowa') },
]);

/** Online host choices (no 'random' there): the four kinds + 'variable'. The server validates against it. */
export const ONLINE_WEATHER_CHOICES = Object.freeze([...WEATHER_KINDS, 'variable']);

// 'Losowa' leans toward a clear night; `variable` is the share of evenings that change mid-match
export const RANDOM_WEIGHTS = Object.freeze({ clear: 0.4, rain: 0.21, snow: 0.13, mist: 0.13, variable: 0.13 });

/** Pora meczu: 'night' (under the floodlights, the default), 'day' (a late afternoon) or 'sunset'. */
export const DAYTIME_KINDS = Object.freeze(['night', 'day', 'sunset']);
export const DAYTIME_CHOICES = Object.freeze([
  { key: 'night', label: t('Noc') },
  { key: 'day', label: t('Dzień') },
  { key: 'sunset', label: t('Zachód') },
]);

export function normalizeDaytime(kind) {
  return DAYTIME_KINDS.includes(kind) ? kind : 'night';
}

// Intro lower third (stadium caption) per weather
export const WEATHER_CAPTIONS = Object.freeze({
  clear: t('Mecz 6 na 6'),
  rain: t('Deszczowy wieczór przy Reymonta · 6 na 6'),
  snow: t('Śnieżny wieczór przy Reymonta · 6 na 6'),
  mist: t('Mglisty wieczór przy Reymonta · 6 na 6'),
  variable: t('Zmienna aura nad Reymonta · 6 na 6'),
});
// ...and by day
export const WEATHER_CAPTIONS_DAY = Object.freeze({
  clear: WEATHER_CAPTIONS.clear,
  rain: t('Deszczowe popołudnie przy Reymonta · 6 na 6'),
  snow: t('Śnieżne popołudnie przy Reymonta · 6 na 6'),
  mist: t('Mgliste popołudnie przy Reymonta · 6 na 6'),
  variable: WEATHER_CAPTIONS.variable,
});
// ...and at sunset
export const WEATHER_CAPTIONS_SUNSET = Object.freeze({ ...WEATHER_CAPTIONS, clear: t('Zachód słońca przy Reymonta · 6 na 6') });

/** Live multipliers (mutated in place by setWeatherRules / blendWeatherRules). */
export const WEATHER_RULES = { kind: 'clear', ...WEATHER_PRESETS.clear };

export function normalizeWeather(kind) {
  return WEATHER_KINDS.includes(kind) ? kind : 'clear';
}

/** 'random' / unknown -> a concrete kind (weighted toward clear; never 'variable', see resolveWeatherPlan). */
export function resolveWeather(choice, rnd = Math.random) {
  if (WEATHER_KINDS.includes(choice)) return choice;
  let r = rnd() * (1 - RANDOM_WEIGHTS.variable);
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

const RULE_KEYS = Object.freeze(Object.keys(WEATHER_PRESETS.clear));

/** Mid-change: every multiplier blended from `from` to `to` (t 0..1), in place (no allocation). */
export function blendWeatherRules(from, to, t) {
  const f = normalizeWeather(from);
  const g = normalizeWeather(to);
  const a = WEATHER_PRESETS[f];
  const b = WEATHER_PRESETS[g];
  const k = Math.min(1, Math.max(0, t));
  for (const key of RULE_KEYS) WEATHER_RULES[key] = a[key] + (b[key] - a[key]) * k;
  WEATHER_RULES.kind = k < 0.5 ? f : g;
  return WEATHER_RULES;
}

// ---------------------------------------------------------------------------------------------
// Zmienna (variable weather): the match starts in one weather and changes once or twice.
//
// A plan is plain data, rolled once (offline at kickoff, online by the server and sent in
// match_start), so both online clients change at the same moment of match time:
//   { start: 'clear', changes: [{ at: 141.2, ht: false, from: 'clear', to: 'rain', dur: 26 }] }
//   at   match clock (engine.clockSec, runs on across halves) when the change starts
//   ht   true: it starts at the half-time whistle instead (the break and the 2nd half kickoff
//        happen in the turning weather); `at` is then the end of the 1st half
//   dur  seconds of play the visual / gameplay blend takes (game/weatherShift.js)
// ---------------------------------------------------------------------------------------------
const VARIABLE_START = Object.freeze({ clear: 0.45, rain: 0.3, mist: 0.15, snow: 0.1 });
// what each weather may turn into (weights); snow only stops (melting into rain / mist reads oddly)
const VARIABLE_NEXT = Object.freeze({
  clear: Object.freeze({ rain: 0.5, mist: 0.3, snow: 0.2 }),
  rain: Object.freeze({ clear: 0.55, mist: 0.2, snow: 0.25 }),
  mist: Object.freeze({ clear: 0.6, rain: 0.4 }),
  snow: Object.freeze({ clear: 1 }),
});

/** Announcement when the weather starts to change (match HUD caption, kicker "Pogoda"). */
export const WEATHER_CHANGE_CAPTIONS = Object.freeze({
  'clear>rain': t('Zaczyna padać'),
  'clear>mist': t('Nad Reymonta wchodzi mgła'),
  'clear>snow': t('Zaczyna sypać śnieg'),
  'rain>clear': t('Przestaje padać'),
  'rain>mist': t('Deszcz ustaje, nad murawą mgła'),
  'rain>snow': t('Deszcz przechodzi w śnieg'),
  'mist>clear': t('Mgła się podnosi'),
  'mist>rain': t('Mgła ustępuje, zaczyna padać'),
  'snow>clear': t('Przestaje sypać'),
});

function pickWeighted(weights, rnd) {
  const keys = Object.keys(weights);
  let r = rnd();
  for (const k of keys) {
    r -= weights[k];
    if (r < 0) return k;
  }
  return keys[keys.length - 1];
}

const lerp = (a, b, t) => a + (b - a) * t;

/** Seconds of play a change takes: about a tenth of the match, 13..32 s. */
function changeDuration(to, totalSec) {
  const base = Math.min(32, Math.max(13, totalSec * 0.11));
  const k = to === 'mist' ? 1.1 : to === 'clear' ? 0.85 : 1;
  return Math.round(base * k * 10) / 10;
}

/** A variable-weather plan for a match of 2 x halfDurationSec (see the comment block above). */
export function rollWeatherPlan(halfDurationSec = 120, rnd = Math.random) {
  const H = Math.max(30, Number(halfDurationSec) || 120);
  const total = H * 2;
  const start = pickWeighted(VARIABLE_START, rnd);
  // not too early (the first minutes stay as the intro showed them), never in the last minutes
  const slots = [];
  if (rnd() < 0.42) {
    slots.push({ at: lerp(0.16, 0.36, rnd()) * total, ht: false });
    slots.push(rnd() < 0.35 ? { at: H, ht: true } : { at: lerp(0.62, 0.86, rnd()) * total, ht: false });
  } else if (rnd() < 0.3) {
    slots.push({ at: H, ht: true });
  } else {
    slots.push({ at: lerp(0.22, 0.8, rnd()) * total, ht: false });
  }
  const changes = [];
  let from = start;
  for (const s of slots) {
    const to = pickWeighted(VARIABLE_NEXT[from], rnd);
    changes.push({ at: Math.round(s.at * 10) / 10, ht: s.ht, from, to, dur: changeDuration(to, total) });
    from = to;
  }
  return { start, changes };
}

/** A one-off change from the current weather (debug hook); `to` picks the target. */
export function rollWeatherChange(from, rnd = Math.random, to = null) {
  const f = normalizeWeather(from);
  const t = WEATHER_KINDS.includes(to) && to !== f ? to : pickWeighted(VARIABLE_NEXT[f], rnd);
  return { at: 0, ht: false, from: f, to: t, dur: changeDuration(t, 240) };
}

/** A plan received from the network, re-checked (kinds, chained from / to, sane times). */
export function normalizeWeatherPlan(plan) {
  if (!plan || typeof plan !== 'object') return null;
  const start = normalizeWeather(plan.start);
  const list = Array.isArray(plan.changes) ? plan.changes.slice(0, 4) : [];
  const changes = [];
  let from = start;
  for (const c of list) {
    const to = normalizeWeather(c?.to);
    const at = Number(c?.at);
    const dur = Number(c?.dur);
    if (to === from || !Number.isFinite(at) || at < 0) continue;
    changes.push({ at, ht: Boolean(c.ht), from, to, dur: Number.isFinite(dur) ? Math.min(60, Math.max(4, dur)) : 20 });
    from = to;
  }
  return { start, changes };
}

/**
 * Draft / online choice -> { start, changes, variable }: a fixed kind has no changes, 'variable'
 * rolls a plan, 'random' is now and then a variable evening too (RANDOM_WEIGHTS.variable).
 */
export function resolveWeatherPlan(choice, halfDurationSec = 120, rnd = Math.random) {
  if (WEATHER_KINDS.includes(choice)) return { start: choice, changes: [], variable: false };
  if (choice === 'variable' || rnd() < RANDOM_WEIGHTS.variable) {
    return { ...rollWeatherPlan(halfDurationSec, rnd), variable: choice === 'variable' };
  }
  return { start: resolveWeather('random', rnd), changes: [], variable: false };
}
