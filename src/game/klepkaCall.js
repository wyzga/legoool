// RĘCZNA KLEPKA — the give-and-go as a deliberate, learnable move.
//
// The one-two itself lives in matchEngine (_startOneTwo: player.oneTwo = the passer's run into space,
// _oneTwoRunnerId: the receiver's next pass prefers him, 'one_two' event when he gets it back) and ai.js
// (the runner's sprint, the AI's return pass). Two ways to call it for the human:
//   - pass while sprinting (E + S), as before;
//   - HOLD the pass button (S / pad A / touch PODANIE) a moment longer: the pass goes on the press as
//     always (no added delay, first-time passes unchanged), and if the button is still down KLEPKA_TUNING.HOLD_SEC
//     after the press, the passer sets off for the return. Holding pass means nothing else while our pass
//     rolls (contain = hold pass only while the rivals have the ball), so the hold is free.
// While the run is on, the receiver's next pass press plays the return first-time into the runner's path
// (matchEngine: a pass whose target is the runner becomes a through ball), the runner gets a KLEPKA marker
// and the receiver a HUD hint (src/scene/playCues.js, src/ui/playCuesHud.js; both read the snapshot field
// players[].oneTwoFor = the receiver's id, so the online client shows them too).
//
// Engine bookkeeping per team: engine._klepka[team] = { held, pending } (lazily created).

export const KLEPKA_TUNING = Object.freeze({
  HOLD_SEC: 0.26, // pass button still down this long after the press = klepka (a normal tap is ~0.08-0.15 s)
  ARM_WINDOW_SEC: 1.4, // the hold has to complete within this of the press (the pass may still be turning)
});

const K = KLEPKA_TUNING;

function track(engine, team) {
  if (!engine._klepka) {
    engine._klepka = { red: { held: 0, pending: null }, blue: { held: 0, pending: null } };
  }
  return engine._klepka[team] || engine._klepka.red;
}

/**
 * The human just pressed pass with the ball (direct or first-time): remember it; stepKlepkaHold turns it
 * into a klepka if the button stays down. No-op for a keeper, a pass into space or a run already on.
 */
export function armKlepkaHold(engine, team, passer, receiver) {
  const k = track(engine, team);
  k.pending = null;
  if (!passer || !receiver || passer.isGK || receiver.isGK || passer.id === receiver.id) return;
  k.pending = { passerId: passer.id, receiverId: receiver.id, t: 0 };
}

/** Per tick for a human team (before the pass buttons are read). */
export function stepKlepkaHold(engine, team, inp, dt) {
  const k = track(engine, team);
  const held = Boolean(inp?.isPassHeld?.());
  k.held = held ? k.held + dt : 0;
  const pend = k.pending;
  if (!pend) return;
  pend.t += dt;
  if (!held || pend.t > K.ARM_WINDOW_SEC || engine.phase !== 'playing') {
    k.pending = null;
    return;
  }
  if (k.held < K.HOLD_SEC) return;
  const passer = engine.players.find((p) => p.id === pend.passerId);
  const receiver = engine.players.find((p) => p.id === pend.receiverId);
  if (!passer || !receiver) {
    k.pending = null;
    return;
  }
  const ball = engine.ball;
  if (ball.ownerId === passer.id || passer.passTurn) return; // still turning onto the pass: wait for the strike
  const toHim = ball.ownerId === receiver.id || (ball.ownerId === null && ball.passTargetId === receiver.id);
  k.pending = null;
  if (!toHim || passer.oneTwo) return; // cut out / gone elsewhere, or the sprint already sent him
  engine._startOneTwo(passer, receiver);
  engine._emitEvent({ type: 'one_two_call', team, playerId: passer.id, receiverId: receiver.id, pos: { ...passer.pos } });
}

