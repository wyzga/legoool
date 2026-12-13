// Smooth 60 FPS state interpolator for authoritative 25 Hz server snapshots.
// Buffers ~55 ms behind the latest received snapshot, linearly interpolating ball & player
// positions and shortest-angle player yaws while hydrating static squad metadata locally.

export const INTERP_DELAY_MS = 55;
const MAX_BUFFER = 10;

const lerp = (a, b, t) => a + (b - a) * t;
function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** A wall off the wire ('1' / '0' a brick, server/room.js compactMayhem) as the bricks the scene reads. */
const bricksOf = (w) => (typeof w === 'string' ? Uint8Array.from(w, (c) => (c === '1' ? 1 : 0)) : w);

/**
 * ROZWAŁKA's state between two snapshots: what moves or runs on a clock is drawn in between (the second ball,
 * the tornado, SMOCZYCA's entry, a falling crate, the ground's timers); the rest is the newer snapshot's.
 */
function lerpMayhem(ma, mb, a) {
  if (!mb) return ma || null;
  if (!ma) return mb;
  const out = { ...mb };
  const byId = (la, lb, keys) =>
    (lb || []).map((o) => {
      const p = la?.find((q) => q.id === o.id);
      if (!p) return o;
      const r = { ...o };
      for (const k of keys) if (typeof p[k] === 'number' && typeof o[k] === 'number') r[k] = lerp(p[k], o[k], a);
      return r;
    });
  out.crates = byId(ma.crates, mb.crates, ['age']);
  out.zones = byId(ma.zones, mb.zones, ['age', 'left']);
  out.rubble = byId(ma.rubble, mb.rubble, ['age', 'left']);
  const xa = ma.extraBall;
  const xb = mb.extraBall;
  if (xa && xb && xa.id === xb.id) {
    out.extraBall = { ...xb, pos: { x: lerp(xa.pos.x, xb.pos.x, a), y: lerp(xa.pos.y, xb.pos.y, a), z: lerp(xa.pos.z, xb.pos.z, a) } };
  }
  const ta = ma.tornado;
  const tb = mb.tornado;
  if (ta && tb && ta.id === tb.id) {
    out.tornado = { ...tb, x: lerp(ta.x, tb.x, a), z: lerp(ta.z, tb.z, a), t: ta.phase === tb.phase ? lerp(ta.t, tb.t, a) : tb.t };
  }
  const da = ma.dragon;
  const db = mb.dragon;
  if (da && db && da.id === db.id && da.phase === db.phase) {
    out.dragon = { ...db, t: lerp(da.t, db.t, a), x: lerp(da.x, db.x, a), z: lerp(da.z, db.z, a), yaw: lerpAngle(da.yaw, db.yaw, a) };
  }
  if (ma.quake && mb.quake && ma.quake.phase === mb.quake.phase) out.quake = { ...mb.quake, t: lerp(ma.quake.t, mb.quake.t, a) };
  return out;
}

export class StateInterpolator {
  constructor() {
    this.buffer = []; // [{ recvMs, state }]
    this.playerDataMap = new Map(); // playerId -> static roster/club player object
    this.myTeam = 'red';
  }

  reset({ myTeam = 'red', redSquad = [], blueSquad = [] } = {}) {
    this.buffer = [];
    this.myTeam = myTeam;
    this.playerDataMap.clear();
    redSquad.forEach((p, idx) => this.playerDataMap.set(`red_${idx}`, p));
    blueSquad.forEach((p, idx) => this.playerDataMap.set(`blue_${idx}`, p));
  }

  push(state, recvMs = performance.now()) {
    if (!state) return;
    // ROZWAŁKA: the walls arrive as strings
    const mw = state.mayhem?.walls;
    if (mw && typeof mw.red === 'string') state.mayhem.walls = { red: bricksOf(mw.red), blue: bricksOf(mw.blue) };
    // Detect hard reset / teleport (kickoff, goal, halftime) and flush old interpolation buffer
    const prev = this.buffer.length ? this.buffer[this.buffer.length - 1].state : null;
    if (prev && (prev.phase !== state.phase || prev.half !== state.half)) {
      this.buffer.length = 0;
    }
    this.buffer.push({ recvMs, state });
    if (this.buffer.length > MAX_BUFFER) this.buffer.shift();
  }

  /** Build a render-ready match state interpolated at `nowMs - INTERP_DELAY_MS`. */
  sample(nowMs = performance.now()) {
    if (this.buffer.length === 0) return null;
    if (this.buffer.length === 1) {
      return this._project(this.buffer[0].state, null, 0);
    }

    const targetMs = nowMs - INTERP_DELAY_MS;
    let a = this.buffer[0];
    let b = this.buffer[1];

    if (targetMs <= a.recvMs) {
      return this._project(a.state, null, 0);
    }
    const last = this.buffer[this.buffer.length - 1];
    if (targetMs >= last.recvMs) {
      // Tiny bounded extrapolation (max 35 ms) if a packet arrives slightly late
      const prev = this.buffer[this.buffer.length - 2];
      const dt = Math.min(0.035, (targetMs - last.recvMs) / 1000);
      return this._projectExtrapolated(last.state, prev.state, dt);
    }

    for (let i = 0; i < this.buffer.length - 1; i++) {
      if (this.buffer[i].recvMs <= targetMs && targetMs <= this.buffer[i + 1].recvMs) {
        a = this.buffer[i];
        b = this.buffer[i + 1];
        break;
      }
    }
    const span = Math.max(1, b.recvMs - a.recvMs);
    const alpha = Math.min(1, Math.max(0, (targetMs - a.recvMs) / span));
    return this._project(a.state, b.state, alpha);
  }

  _project(sa, sb, alpha) {
    const src = sb || sa;
    const myTeam = this.myTeam;
    const myCtrlId = src.controlledIds?.[myTeam] ?? src.controlledId ?? null;
    const myPassId = src.passTargetIds?.[myTeam] ?? null;
    const myHintId = src.switchHintIds?.[myTeam] ?? null; // PODPOWIEDŹ ZMIANY
    const myCharge = src.shotCharges?.[myTeam] ?? src.shotCharge ?? 0;

    const ball = sb
      ? {
          ...sb.ball,
          pos: {
            x: lerp(sa.ball.pos.x, sb.ball.pos.x, alpha),
            y: lerp(sa.ball.pos.y, sb.ball.pos.y, alpha),
            z: lerp(sa.ball.pos.z, sb.ball.pos.z, alpha),
          },
        }
      : { ...sa.ball, pos: { ...sa.ball.pos } };

    const mapA = sb ? new Map(sa.players.map((p) => [p.id, p])) : null;
    const players = src.players.map((p) => {
      const pa = mapA?.get(p.id);
      const pos = pa
        ? {
            x: lerp(pa.pos.x, p.pos.x, alpha),
            y: lerp(pa.pos.y, p.pos.y, alpha),
            z: lerp(pa.pos.z, p.pos.z, alpha),
          }
        : { ...p.pos };
      const yaw = pa ? lerpAngle(pa.yaw, p.yaw, alpha) : p.yaw;
      // a keeper's dive / save timeline (playerMesh poses it from gkDiveElapsed): smooth between snapshots
      // while it is the same action
      const sameDive = pa && p.diveTimer > 0 && pa.diveTimer > 0 && p.gkDiveElapsed >= (pa.gkDiveElapsed || 0);
      const gkDiveElapsed = sameDive ? lerp(pa.gkDiveElapsed || 0, p.gkDiveElapsed, alpha) : p.gkDiveElapsed;
      return {
        ...p,
        gkDiveElapsed,
        data: this.playerDataMap.get(p.id) || p.data || { display: p.id, surname: p.id, number: 9 },
        pos,
        yaw,
        isControlled: p.id === myCtrlId,
        isPassTarget: p.id === myPassId,
        isSwitchHint: p.id === myHintId,
      };
    });

    return {
      ...src,
      ball,
      players,
      controlledId: myCtrlId,
      shotCharge: myCharge,
      shotSweet: src.shotSweets?.[myTeam] ?? null, // the green window on our power bar
      passCharge: src.passCharges?.[myTeam] ?? 0, // the through ball's power bar
      passSweet: src.passSweets?.[myTeam] ?? null,
      ...(src.mayhem ? { mayhem: lerpMayhem(sa.mayhem, sb ? sb.mayhem : null, alpha) } : {}),
      online: true,
      myTeam,
    };
  }

  _projectExtrapolated(last, _prev, dt) {
    const out = this._project(last, null, 0);
    if (dt > 0 && last.phase === 'playing') {
      out.ball.pos.x += (out.ball.vel?.x || 0) * dt;
      out.ball.pos.z += (out.ball.vel?.z || 0) * dt;
      for (const p of out.players) {
        p.pos.x += (p.vel?.x || 0) * dt;
        p.pos.z += (p.vel?.z || 0) * dt;
      }
    }
    return out;
  }
}
