// Global gap between slow-motion "sequences" — engine side only (no THREE, no DOM), shared offline and online.
//
// Every sequence has its own cooldown, but nothing kept different kinds apart: a hiper strzał QTE, then a
// SAM NA SAM, then a line clearance, back to back. This keeps one marker on the engine,
// engine.lastSequenceEndSec: the play clock (clockSec + stoppageSec) at the last moment any sequence was
// running. Spontaneous open-play sequences (SAM NA SAM, RATUNEK NA LINII, the hiper strzał trigger, the
// rival's super shot, ZWARCIE) do not start until GAP_SEC of play have gone by since then
// (sequenceGapOpen). Event-bound ones (the set-piece QTEs on a corner / a wall, VAR on a penalty, the human's
// own super shot) still run whenever their event happens, but they move the marker like any other.
// Debug "always" / force flags bypass the gap (the callers skip the check).
//
// The marker is moved by trackSequences(engine, active), called once per step by the runtime that knows
// which sequences are live (offline: main.js, online: server/room.js), plus the engine's own flags
// (set-piece QTE, scuffle / VAR holds, a super / hiper shot ball in flight) folded in here.
// Clock going backwards (a new half's stoppage reset, a new match): the marker is dropped.

export const SEQUENCE_GAP_TUNING = Object.freeze({
  GAP_SEC: 10, // s of play after any sequence before a spontaneous one may start
});

/** Monotonic within a half: the match clock plus the added time played. */
export function playClock(e) {
  return (Number(e?.clockSec) || 0) + (Number(e?.stoppageSec) || 0);
}

/** A sequence is running (or just ended) now: the gap counts from here. */
export function markSequence(e) {
  if (e) e.lastSequenceEndSec = playClock(e);
}

/** Forget the marker (new match). */
export function resetSequenceGap(e) {
  if (e) e.lastSequenceEndSec = null;
}

/** Engine-side sequences the engine itself can see. */
export function engineSequenceLive(e) {
  return Boolean(e && (e.spQte || e.scuffleHold || e.varHold || e.ball?.superShot || e.ball?.hyperShot));
}

/** Per step: `active` = any of the runtime's sequences is live. */
export function trackSequences(e, active = false) {
  if (!e) return;
  if (active || engineSequenceLive(e)) markSequence(e);
}

/** May a spontaneous open-play sequence start now? */
export function sequenceGapOpen(e, gap = SEQUENCE_GAP_TUNING.GAP_SEC) {
  const m = e?.lastSequenceEndSec;
  if (m == null) return true;
  const now = playClock(e);
  if (now < m - 0.001) {
    e.lastSequenceEndSec = null; // new half / new match: the clock went back
    return true;
  }
  return now - m >= gap;
}

/** Play seconds until the gap opens (0 = open). Debug / status. */
export function sequenceGapLeft(e, gap = SEQUENCE_GAP_TUNING.GAP_SEC) {
  const m = e?.lastSequenceEndSec;
  if (m == null) return 0;
  return Math.max(0, gap - (playClock(e) - m));
}
