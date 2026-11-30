// Networked InputSource compatible with InputController (src/game/controls.js).
// Used on the authoritative Node.js match server so MatchEngine drives both 'red' and 'blue'
// humans through the exact same API as local keyboard / gamepad / touch controls.

export const HOLD_SPRINT = 1 << 0;
export const HOLD_SHOOT = 1 << 1;
export const HOLD_PASS = 1 << 2;
export const HOLD_FINESSE = 1 << 3;

export const EDGE_SHOOT_PRESS = 1 << 0;
export const EDGE_SHOOT_RELEASE = 1 << 1;
export const EDGE_PASS_PRESS = 1 << 2;
export const EDGE_LOB_PRESS = 1 << 3;
export const EDGE_THROUGH_PRESS = 1 << 4;
export const EDGE_SWITCH_PRESS = 1 << 5;
export const EDGE_SKILL_PRESS = 1 << 6;
export const EDGE_TACTIC_PRESS = 1 << 7;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Extract a tiny wire packet from a local InputController once per client frame.
 * Consumes local edge presses so every tap is transmitted exactly once.
 */
export function packInputFrame(input) {
  const move = input.getMoveVector();
  const actions = input.consumeActions();
  let hold = 0;
  if (input.isSprinting()) hold |= HOLD_SPRINT;
  if (input.isShootHeld()) hold |= HOLD_SHOOT;
  if (input.isPassHeld?.()) hold |= HOLD_PASS;
  if (input.isFinesseHeld?.()) hold |= HOLD_FINESSE;

  let edge = 0;
  if (actions.shootPressed) edge |= EDGE_SHOOT_PRESS;
  if (actions.shootReleased) edge |= EDGE_SHOOT_RELEASE;
  if (actions.passPressed) edge |= EDGE_PASS_PRESS;
  if (actions.lobPressed) edge |= EDGE_LOB_PRESS;
  if (actions.throughPressed) edge |= EDGE_THROUGH_PRESS;
  if (actions.switchPressed) edge |= EDGE_SWITCH_PRESS;
  if (actions.skillPressed) edge |= EDGE_SKILL_PRESS;
  if (actions.tacticPressed) edge |= EDGE_TACTIC_PRESS;

  const pkt = {
    mx: move.active ? Math.round(clamp(move.x, -1, 1) * 1000) / 1000 : 0,
    mz: move.active ? Math.round(clamp(move.z, -1, 1) * 1000) / 1000 : 0,
    mag: move.active ? Math.round(clamp(Number.isFinite(move.magnitude) ? move.magnitude : 1, 0, 1) * 1000) / 1000 : 0,
    hold,
    edge,
  };
  if (actions.skillDir) {
    pkt.sdx = Math.round(clamp(actions.skillDir.x, -1, 1) * 1000) / 1000;
    pkt.sdz = Math.round(clamp(actions.skillDir.z, -1, 1) * 1000) / 1000;
  }
  return pkt;
}

/**
 * Server-side virtual input fed by client WebSocket packets.
 * Edge flags are latched (OR'd) until the next 60 Hz engine tick calls consumeActions(),
 * ensuring quick taps never get dropped between network frames.
 */
export class RemoteInput {
  constructor() {
    this.move = { x: 0, z: 0, magnitude: 0, active: false };
    this.hold = 0;
    this.latchedEdge = 0;
    // Second, independent latch for the server super-power director (QTE / aim confirm presses):
    // MatchEngine.update consumes latchedEdge every tick before the director runs, so without its own
    // copy the director never saw a press (hyper QTE never fired, SUPER OBRONA always missed).
    this.superEdge = 0;
    this.skillDir = null;
    this.screenBasis = { right: { x: 1, z: 0 }, down: { x: 0, z: 1 } };
    this.lastInputSource = 'keyboard';
    this.inMatch = true;
    this.paused = false;
    this.lastSeq = 0;
  }

  applyPacket(pkt) {
    if (!pkt || typeof pkt !== 'object') return;
    if (typeof pkt.seq === 'number') {
      if (pkt.seq < this.lastSeq && this.lastSeq - pkt.seq < 10000) return;
      this.lastSeq = pkt.seq;
    }
    const mx = Number(pkt.mx) || 0;
    const mz = Number(pkt.mz) || 0;
    const len = Math.hypot(mx, mz);
    if (len > 0.04) {
      this.move = {
        x: mx / len,
        z: mz / len,
        magnitude: clamp(Number(pkt.mag) || Math.min(1, len), 0, 1),
        active: true,
      };
    } else {
      this.move = { x: 0, z: 0, magnitude: 0, active: false };
    }
    this.hold = (pkt.hold | 0) & 0xff;
    const edge = (pkt.edge | 0) & 0xff;
    this.latchedEdge |= edge;
    this.superEdge |= edge;
    if ((edge & EDGE_SKILL_PRESS) && Number.isFinite(pkt.sdx) && Number.isFinite(pkt.sdz)) {
      const sl = Math.hypot(pkt.sdx, pkt.sdz) || 1;
      this.skillDir = { x: pkt.sdx / sl, z: pkt.sdz / sl };
    }
    if (pkt.basis && pkt.basis.rx != null) {
      this.screenBasis = {
        right: { x: Number(pkt.basis.rx) || 1, z: Number(pkt.basis.rz) || 0 },
        down: { x: Number(pkt.basis.dx) || 0, z: Number(pkt.basis.dz) || 1 },
      };
    }
  }

  getMoveVector() {
    return this.move;
  }

  isSprinting() {
    return Boolean(this.hold & HOLD_SPRINT);
  }

  isShootHeld() {
    return Boolean(this.hold & HOLD_SHOOT);
  }

  isPassHeld() {
    return Boolean(this.hold & HOLD_PASS);
  }

  isFinesseHeld() {
    return Boolean(this.hold & HOLD_FINESSE);
  }

  consumeActions() {
    const e = this.latchedEdge;
    this.latchedEdge = 0;
    const sd = this.skillDir;
    this.skillDir = null;
    return {
      shootPressed: Boolean(e & EDGE_SHOOT_PRESS),
      shootReleased: Boolean(e & EDGE_SHOOT_RELEASE),
      passPressed: Boolean(e & EDGE_PASS_PRESS),
      lobPressed: Boolean(e & EDGE_LOB_PRESS),
      throughPressed: Boolean(e & EDGE_THROUGH_PRESS),
      switchPressed: Boolean(e & EDGE_SWITCH_PRESS),
      skillPressed: Boolean(e & EDGE_SKILL_PRESS),
      skillDir: sd,
      tacticPressed: Boolean(e & EDGE_TACTIC_PRESS),
    };
  }

  /** Presses since the last call, for ServerSuperDirector only (independent of consumeActions). */
  consumeSuperActions() {
    const e = this.superEdge;
    this.superEdge = 0;
    return {
      shootPressed: Boolean(e & EDGE_SHOOT_PRESS),
      shootReleased: Boolean(e & EDGE_SHOOT_RELEASE),
      passPressed: Boolean(e & EDGE_PASS_PRESS),
      lobPressed: Boolean(e & EDGE_LOB_PRESS),
    };
  }

  reset() {
    this.move = { x: 0, z: 0, magnitude: 0, active: false };
    this.hold = 0;
    this.latchedEdge = 0;
    this.superEdge = 0;
    this.skillDir = null;
  }

  setInMatch(v) {
    this.inMatch = Boolean(v);
  }

  setPaused(v) {
    this.paused = Boolean(v);
  }

  setScreenBasis(basis) {
    if (basis?.right && basis?.down) this.screenBasis = basis;
  }

  pollGamepad() {}
  rumble() {}
  getGamepadInfo() {
    return { connected: false, isPlayStation: false };
  }
  dispose() {}
}
