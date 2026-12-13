// MECZ WE CZWORO (2 na 2 on one computer): two humans in a team, each on a device of their own, each
// with a player of their own; they switch among their team's men and leave the partner's man alone.
//
// The engine keeps one human's things per team (controlledIds[team], the shot / through-ball charge,
// the pass target ring, the first-touch buffer, the control track, klepka, inputs[team]). A team with
// two humans has two SEATS: each holds its own copy of those, and the engine works with one of them
// at a time (the team's ACTIVE seat). Each frame every seat takes its turn (_handleUserControls with
// its own input); between the turns, and for everything else (a pass arriving, set pieces, fouls, the
// kickoff), the active seat is the team's BALL SEAT: the one whose man has the ball, is the target of
// the pass in flight, or touched it last. A pass to the partner's man hands the ball seat over to the
// partner; a pass to a computer teammate takes the passer's control along with the ball, as usual.
//
// A team with one human (MECZ WE DWÓCH, against the computer, online) has no seats: nothing changes.

/** A seat's own copy of the engine's per-team human state. */
function blankState() {
  return {
    controlledId: null,
    passTargetId: null,
    charge: { charging: false, time: 0, value: 0, finesse: false, sweet: null },
    throughCharge: { charging: false, time: 0, value: 0, lofted: false, sweet: null, kind: 'through' },
    firstTouch: null,
    lock: false,
    track: { fresh: false, stale: null, tackle: null },
    klepka: { held: 0, pending: null },
  };
}

/** seats: { red: [input, input?], blue: [input, input?] } -> engine.seats (null when nobody has two). */
export function initSeats(engine, inputsByTeam) {
  const seats = {};
  let any = false;
  for (const team of ['red', 'blue']) {
    const list = (inputsByTeam?.[team] || []).filter(Boolean);
    if (list.length > 1) any = true;
    seats[team] = list.map((input, k) => ({ input, no: k + 1, st: blankState() }));
  }
  engine.seats = any ? seats : null;
  engine._seatAt = { red: 0, blue: 0 };
  engine._ballSeat = { red: 0, blue: 0 };
  engine._inSeatTurn = null; // { team, k } while a seat takes its turn
  engine._seatHandOver = { red: null, blue: null }; // a seat to hand the ball to after the turn
  if (!any) return;
  for (const team of ['red', 'blue']) {
    const list = seats[team];
    if (list.length < 2) continue;
    // seat 0 starts active: the engine's own slots are its state; the other seats start blank
    engine.inputs[team] = list[0].input;
  }
}

export function hasSeats(engine, team) {
  return Boolean(engine.seats?.[team] && engine.seats[team].length > 1);
}

function track(engine, team) {
  return engine._controlTrack(team);
}

function stash(engine, team, seat) {
  const st = seat.st;
  st.controlledId = engine.controlledIds[team];
  st.passTargetId = engine.passTargetIds[team];
  st.charge = engine._charge[team];
  st.throughCharge = engine._throughCharge[team];
  st.firstTouch = engine._firstTouchBuffers[team];
  st.lock = engine.userControlLocks[team];
  st.track = track(engine, team);
  st.klepka = engine._klepka?.[team] || st.klepka;
}

function load(engine, team, seat) {
  const st = seat.st;
  engine.controlledIds[team] = st.controlledId;
  engine.passTargetIds[team] = st.passTargetId;
  engine._charge[team] = st.charge;
  engine._throughCharge[team] = st.throughCharge;
  engine._firstTouchBuffers[team] = st.firstTouch;
  engine.userControlLocks[team] = st.lock;
  track(engine, team); // makes sure the map exists
  engine._ctrlTrack[team] = st.track;
  if (!engine._klepka) engine._klepka = { red: { held: 0, pending: null }, blue: { held: 0, pending: null } };
  engine._klepka[team] = st.klepka;
  engine.inputs[team] = seat.input;
}

/** Make seat k the team's active one (its state in the engine's slots). */
export function useSeat(engine, team, k) {
  if (!hasSeats(engine, team)) return;
  const list = engine.seats[team];
  const cur = engine._seatAt[team];
  if (cur === k || !list[k]) return;
  stash(engine, team, list[cur]);
  load(engine, team, list[k]);
  engine._seatAt[team] = k;
}

/** The seat whose man this is (-1: nobody's). */
export function seatOf(engine, team, id) {
  if (!id || !hasSeats(engine, team)) return -1;
  const list = engine.seats[team];
  for (let k = 0; k < list.length; k++) {
    const cid = k === engine._seatAt[team] ? engine.controlledIds[team] : list[k].st.controlledId;
    if (cid === id) return k;
  }
  return -1;
}

/** Ids of the men the team's other (not active) seats control. */
export function partnerIds(engine, team) {
  if (!hasSeats(engine, team)) return [];
  const out = [];
  const list = engine.seats[team];
  for (let k = 0; k < list.length; k++) {
    if (k !== engine._seatAt[team] && list[k].st.controlledId) out.push(list[k].st.controlledId);
  }
  return out;
}

/** Every man a human controls, per team (AI roles leave them all out). */
export function humanIds(engine) {
  const out = { red: [], blue: [] };
  for (const team of ['red', 'blue']) {
    if (engine.controlledIds[team]) out[team].push(engine.controlledIds[team]);
    out[team].push(...partnerIds(engine, team));
  }
  return out;
}

/** Every human's input (seats or the plain per-team ones). */
export function allHumanInputs(engine) {
  const out = [];
  for (const team of engine.humanTeams) {
    if (hasSeats(engine, team)) for (const s of engine.seats[team]) out.push(s.input);
    else out.push(engine.getInput(team));
  }
  return [...new Set(out.filter(Boolean))];
}

/** The team's inputs, one per human. */
export function teamInputs(engine, team) {
  if (hasSeats(engine, team)) return engine.seats[team].map((s) => s.input);
  const inp = engine.getInput(team);
  return inp ? [inp] : [];
}

/**
 * _setControlled for a team with seats: the man another seat controls is not taken from it. During a
 * seat's turn the hand-over waits until the turn is over (seatTurns); outside, the ball seat moves now.
 * true = handled (the caller does nothing more).
 */
export function seatSetControlled(engine, team, id) {
  if (!hasSeats(engine, team)) return false;
  const k = seatOf(engine, team, id);
  if (k < 0 || k === engine._seatAt[team]) return false; // nobody's man / already the active seat's
  if (engine._inSeatTurn?.team === team) {
    engine._seatHandOver[team] = k;
  } else {
    useSeat(engine, team, k);
    engine._ballSeat[team] = k;
  }
  return true;
}

/** The seat that has the ball now (its man owns it, is the pass's target or touched it last). */
function ballSeatNow(engine, team) {
  const ball = engine.ball;
  for (const id of [ball.ownerId, ball.passTargetId, ball.lastTouchTeam === team ? ball.lastTouchPlayerId : null]) {
    const k = seatOf(engine, team, id);
    if (k >= 0) return k;
  }
  return engine._ballSeat[team];
}

/**
 * Every seat of the team takes its turn: actionsBySeat[k] are its presses. Afterwards the ball seat is
 * the active one again (or the partner, when the ball went to his man).
 */
export function seatTurns(engine, team, actionsBySeat, turn) {
  const list = engine.seats[team];
  for (let k = 0; k < list.length; k++) {
    useSeat(engine, team, k);
    engine._inSeatTurn = { team, k };
    engine._seatHandOver[team] = null;
    try {
      turn(actionsBySeat[k] || {});
    } finally {
      engine._inSeatTurn = null;
    }
    const handOver = engine._seatHandOver[team];
    if (handOver != null) engine._ballSeat[team] = handOver;
  }
  engine._ballSeat[team] = ballSeatNow(engine, team);
  useSeat(engine, team, engine._ballSeat[team]);
}

/** Presses of every human: { team: actions of the active seat }, bySeat: { team: [actions per seat] }. */
export function consumeSeatActions(engine, team) {
  const list = engine.seats[team];
  return list.map((s) => (s.input ? s.input.consumeActions() : {}));
}

/** Kickoff: seat 1 on the striker (he kicks off), seat 2 on a midfielder; seat 1 has the ball. */
export function seatKickoff(engine, team, pick) {
  const list = engine.seats[team];
  for (let k = 0; k < list.length; k++) {
    useSeat(engine, team, k);
    engine.controlledIds[team] = null;
  }
  const taken = new Set();
  for (let k = list.length - 1; k >= 0; k--) {
    useSeat(engine, team, k);
    const id = pick(k, taken);
    if (id) taken.add(id);
    engine.controlledIds[team] = id || null;
    engine._controlTrack(team).fresh = true;
  }
  engine._ballSeat[team] = 0;
  useSeat(engine, team, 0);
  for (const p of engine.players) p.isControlled = engine.isControlledId(p.id);
}
