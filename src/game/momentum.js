// Doping (crowd momentum): good moments fill a team's meter (zwód, odbiór, przechwyt, blok, obrona, strzał, klepka,
// puść, gol); a full meter sets the stands roaring: ~7 s of a little more pace and quicker stamina for the whole
// team. The meter drains slowly while play runs. Engine side, so the online server runs it the same way.
import { MOMENTUM_TUNING } from './constants.js';
import { liderGainMult } from './traits.js';

const TEAMS = ['red', 'blue'];
const other = (t) => (t === 'red' ? 'blue' : 'red');

export function resetMomentum(engine) {
  engine.momentum = { red: 0, blue: 0 };
  engine.doping = { red: 0, blue: 0 }; // boost seconds left
  for (const p of engine.players || []) p.dopingBoost = false;
}

/** How much this event lifts its team's meter (0 = nothing). */
function gainFor(evt) {
  const G = MOMENTUM_TUNING.GAIN;
  switch (evt.type) {
    case 'skill_move':
      return evt.beatId ? G.SKILL_BEAT : 0;
    case 'tackle':
      return evt.success ? G.TACKLE : 0;
    case 'interception':
      return G.INTERCEPTION;
    case 'save':
      return evt.spectacular ? G.SAVE_SPECTACULAR : G.SAVE;
    case 'shot':
      return (evt.power || 0) >= 0.8 ? G.SHOT_HARD : G.SHOT;
    case 'one_two':
      return G.ONE_TWO;
    case 'shot_block': // OFIARNY BLOK (matchEngine._resolveShotBlock)
      return evt.clean ? G.BLOCK : 0;
    case 'dummy': // PUŚĆ! (letItRun.js)
      return evt.beatId ? G.DUMMY_BEAT : G.DUMMY;
    case 'first_touch': // PRZYJĘCIE KIERUNKOWE (firstTouch.js): only past a marker
      return evt.beatId ? G.TOUCH_BEAT : 0;
    case 'goal':
      return G.GOAL;
    default:
      return 0;
  }
}

/** Called for every engine event (MatchEngine._emitEvent). */
export function momentumOnEvent(engine, evt) {
  if (!engine.momentum || !evt || evt.shootout || engine.shootout) return;
  const team = evt.team;
  if (team !== 'red' && team !== 'blue') return;
  const base = gainFor(evt);
  if (base <= 0) return;
  const gain = base * liderGainMult(engine, team); // liders on the pitch lift the stands faster (traits.js)
  const T = MOMENTUM_TUNING;
  const opp = other(team);
  // the other end goes a little quieter
  engine.momentum[opp] = Math.max(0, engine.momentum[opp] - gain * (evt.type === 'goal' ? T.GOAL_DRAIN : T.OPP_DRAIN));
  if (engine.doping[team] > 0) return; // already roaring: no stacking
  engine.momentum[team] = Math.min(1, engine.momentum[team] + gain);
  if (engine.momentum[team] >= 1) {
    engine.momentum[team] = 0;
    engine.doping[team] = T.BOOST_SEC;
    for (const p of engine.players) if (p.team === team) p.dopingBoost = true;
    engine._emitEvent({ type: 'doping', team });
  }
}

export function stepMomentum(engine, dt) {
  if (!engine.momentum) return;
  if (engine.phase !== 'playing' || engine.shootout) return; // frozen through stoppages and the shootout
  const T = MOMENTUM_TUNING;
  for (const team of TEAMS) {
    engine.momentum[team] = Math.max(0, engine.momentum[team] - T.DECAY_PER_SEC * dt);
    if (engine.doping[team] > 0) {
      engine.doping[team] = Math.max(0, engine.doping[team] - dt);
      if (engine.doping[team] === 0) {
        for (const p of engine.players) if (p.team === team) p.dopingBoost = false;
        engine._emitEvent({ type: 'doping_end', team });
      }
    }
  }
}

export function momentumSnapshot(engine) {
  if (!engine.momentum) return null;
  const r2 = (v) => Math.round(v * 100) / 100;
  return {
    red: r2(engine.momentum.red),
    blue: r2(engine.momentum.blue),
    boost: { red: r2(engine.doping.red), blue: r2(engine.doping.blue) },
    boostSec: MOMENTUM_TUNING.BOOST_SEC,
  };
}
