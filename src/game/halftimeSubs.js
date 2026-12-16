// ZMIANY W PRZERWIE: after the half-time whistle (1st half only) a match with halftimeSubs on waits for
// the line-up board (src/ui/halftimeBoard.js) instead of kicking the 2nd half off by itself. The board
// hands back each human team's six in slot order (0 = the keeper's goal, as in the draft) and the engine
// swaps the people in those slots: ids, positions and roles stay (the renderer rebuilds the changed
// men, world.replacePlayer), the data, stats and star trait are the new man's. No limit: anyone can
// come on or go off, a man taken off can come back, and two men on the pitch can trade places.
// A man sent off stays off: his slot is locked and he is not on the bench.
import { getPlayerStats } from './constants.js';
import { traitOf, legendOf } from './traits.js';

/** True while the engine holds the 2nd-half kickoff for the board. */
export function awaitingSubs(engine) {
  return Boolean(engine._subsHold);
}

/** Half time (1st half, no shootout / extra time to come): hold here once and tell main.js. */
export function holdForSubs(engine) {
  if (!engine.halftimeSubs || engine.half !== 1 || engine._subsDone) return false;
  if (!engine._subsHold) {
    engine._subsHold = true;
    engine._emitEvent({ type: 'halftime_board', score: { ...engine.score } });
    engine._emitStateChange();
  }
  return true;
}

/** The board is done: the 2nd half may start (the engine's halftime step kicks it off). */
export function releaseSubs(engine) {
  if (!engine._subsHold) return;
  engine._subsHold = false;
  engine._subsDone = true;
}

export function resetSubs(engine) {
  engine._subsHold = false;
  engine._subsDone = false;
  engine._bookings = new Map(); // data -> yellow cards, kept for a man who goes off and comes back
}

/**
 * Put `lineup` (6 data objects, slot order) on the pitch for `team`. Returns the slots that changed.
 * Emits { type: 'lineup', team, before, after } when anything changed (matchStats.js moves the records).
 */
export function applyLineup(engine, team, lineup) {
  const men = engine.players.filter((p) => p.team === team).sort((a, b) => a.slotIndex - b.slotIndex);
  if (!Array.isArray(lineup) || lineup.length !== men.length) return [];
  const before = men.map((p) => p.data);
  // a man sent off keeps his slot; nobody else may take it or him
  const after = men.map((p, i) => (p.sentOff ? p.data : lineup[i] || p.data));
  const sent = new Set(men.filter((p) => p.sentOff).map((p) => p.data));
  for (let i = 0; i < men.length; i++) if (!men[i].sentOff && sent.has(after[i])) after[i] = before[i];
  if (new Set(after).size !== after.length) return []; // the same man twice: refuse the whole board
  const memo = (engine._bookings ||= new Map());
  for (const p of men) memo.set(p.data, p.yellowCards || 0);
  const changed = [];
  men.forEach((p, i) => {
    const data = after[i];
    if (data === p.data) return;
    p.data = data;
    p.stats = getPlayerStats(data);
    p.trait = traitOf(data);
    p.legend = legendOf(data);
    p.yellowCards = memo.get(data) || 0;
    p.stamina = 1;
    p.sprintExhausted = false;
    changed.push(i);
  });
  if (changed.length) engine._emitEvent({ type: 'lineup', team, before, after, slots: changed });
  return changed;
}
