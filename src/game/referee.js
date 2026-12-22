// Match referee (sędzia): a Klocuch in black who runs with the play. Visual only: he is not one of
// engine.players, so the ball, the physics, the AI and the controls never see him (no collisions, no
// selection). main.js: update(state, simDt) right after engine.update (writes state.referee, which the
// goal replay records like any other snapshot field), handleEvent(evt) for every match event.
// The mesh / gestures live in scene/refereeVisual.js.
//
// Positioning: the classic diagonal system. His spot is on the pitch diagonal level with the (led) ball,
// DIST_MIN..DIST_MAX from it, pushed off the lines the ball may travel (a pass / shot in flight, the
// carrier's lane to goal, the free-kick lane) and off the broadcast camera's line of sight, and away
// from players. Jog / run / sprint by how far behind play he is (a counter = a sprint), with the
// accelerations and top speeds a touch below the players'.
//
// Signals: whistle (hand to mouth) on every whistle the audio plays (kick-off, foul, out of play, half /
// full time); a foul: he sprints to the spot, books the player (card raised above his head) and points
// the free-kick direction / at the penalty spot; a goal: points to the centre and jogs to the centre
// circle; kick-off: stands at the centre circle. Pause = simDt 0 (frozen), half / full time: he brakes
// and strolls like the players (whistleWindDown.js).
// Klockowy VAR (varCore.js): 'var_check' — he stops, hand to his ear; 'var_replay' — off to the pitch-side
// monitor, bent over it; 'var_signal' — turns to the pitch and draws the TV rectangle; 'var_decision' —
// points to the spot / waves it off (the booking for a dive comes as a 'card' event).
// KLOCKOWA PIANKA SĘDZIEGO (vanishing spray): a direct free kick with a wall (and a quick one near goal):
// he cuts his signal short, marks a dot under the ball, walks the line in front of the wall bent over with the
// can ('spray' gesture, gPart 'dot' / 'line'), then shows a booking. scene/refSpray.js paints the foam as he
// goes; a kick taken first drops the rest like any signal (_abortPlan).
// PRZYWILEJ KORZYŚCI (fouls.js 'advantage'): no whistle; both arms swept forward toward the fouled side's attack
// (gesture 'advantage', gDir = that way) while he keeps running with play. Brought back, the 'foul' that
// follows is an ordinary one (whistle, to the spot, the card).
import { PITCH, BLIND_PITCH } from './constants.js';
import { attackDir } from './sides.js';
import { varMonitorSpot } from './varCore.js';
import { freeKickSprayLine, sameSprayLine, sprayLinePoint } from './setPieces.js';

export const REFEREE_TUNING = Object.freeze({
  WALK: 1.5,
  JOG: 4.7, // players: ~6.5..7.6 jog, ~9.5..11 sprint
  RUN: 6.5,
  SPRINT: 8.4,
  ACCEL: 15, // u/s^2 (players ~23..32)
  DECEL: 19,
  ARRIVE_DECEL: 9, // speed = sqrt(2 * this * dist) close to the target: no overshoot
  YAW_RATE: 7.5, // rad/s cap, facing
  YAW_SNAP: 10, // 1/s exponential approach
  FACE_MOVE_SPEED: 3.6, // faster than this he faces where he runs, slower he side-steps facing the ball
  DIST_PREF: 9,
  DIST_MIN: 6.5,
  DIST_MAX: 13.5,
  BALL_LEAD_SEC: 0.4,
  DIAG_X: 0.74, // along the diagonal: share of the (led) ball x...
  DIAG_X_MAX: 21.5, // ...capped this far from the centre
  DIAG_Z: 11.0, // the diagonal reaches |z| = this at DIAG_X_MAX
  LINE_CLEAR: 2.7, // clearance from pass / shot / camera lines
  LANE_LEN: 17, // the carrier's lane toward goal is checked this far
  CAM_LINE_LEN: 14,
  // NA ROGU: at a corner he waits outside the box on the corner's side, this far from the goal line and in
  // from the touchline: out of the picture of the camera behind the taker (setPieceHud) and off the crosses
  CORNER_BACK: 15,
  CORNER_IN: 5,
  SEP_TARGET: 2.5, // his spot keeps this far from any player
  SEP_SELF: 1.9, // running past players: steering away inside this
  BODY_GAP: 1.2, // hard minimum centre distance to a player
  BALL_CLEAR: 1.6,
  FOUL_STAND: 3.2, // stops this far from the foul spot
  PEN_STAND: 3.0, // ...and from the penalty spot
  KICKOFF_X: -2.4,
  KICKOFF_Z: PITCH.CENTER_CIRCLE_RADIUS + 1.5, // on the far side (from the camera) of the centre circle
  // gesture durations (s)
  WHISTLE: { kickoff: 0.8, short: 0.6, halftime: 0.95, fulltime: 1.2 },
  POINT_SEC: 2.2, // (the whistle covers the first ~0.8 s)
  CARD_SEC: 1.8,
  ADVANTAGE_SEC: 1.9, // both arms forward: "play on!"
  PEN_POINT_SEC: 2.4,
  GOAL_POINT_DELAY: 0.6,
  GOAL_POINT_SEC: 1.5,
  VAR_HOLD_SEC: 30, // VAR gestures run until the next VAR event replaces them
  VAR_NO_SEC: 1.7,
  VAR_POINT_SEC: 1.7,
  VAR_TELEPORT: 3.0, // at the TV signal: still this far from the monitor -> he is simply there (a cut)
  WIND_BRAKE: 2.3, // half / full time: same braking as the players (whistleWindDown.js)
  WIND_STROLL_DELAY: 1.1,
  // KLOCKOWA PIANKA SĘDZIEGO
  SPRAY_POINT_SEC: 0.9, // the free-kick signal is cut to this (he has a line to paint)
  SPRAY_DOT_SEC: 0.5, // bent over the ball
  SPRAY_DOT_STAND: 0.85, // beside the ball, on his side of it
  SPRAY_LINE_SEC: 1.3, // walking the line
  SPRAY_LINE_BACK: 0.75, // his path: this far toward the ball from the line (the wall's boots are past it)
  SPRAY_WALK: 4.2, // pace along the line (u/s cap: a brisk walk, the line is 3-5 m)
  // the free kick waits for him (setPieces.js SPRAY_HOLD_SEC, snapshot setPiece.sh = seconds left): running late, the
  // dot and the line are cut short (to this share at most) so he is done this much before the kick may come
  SPRAY_FIT_MARGIN: 0.25,
  SPRAY_FIT_MIN_K: 0.3,
});

const T = REFEREE_TUNING;
const L = PITCH.HALF_LENGTH;
const W = PITCH.HALF_WIDTH;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/** Closest point on segment a->b to p (2D xz). */
function closestOnSeg(ax, az, bx, bz, px, pz, out) {
  const dx = bx - ax;
  const dz = bz - az;
  const ll = dx * dx + dz * dz;
  const t = ll > 1e-6 ? clamp(((px - ax) * dx + (pz - az) * dz) / ll, 0, 1) : 0;
  out.x = ax + dx * t;
  out.z = az + dz * t;
  return out;
}

export class Referee {
  /** getCameraSide(): +1 / -1, the touchline the broadcast camera sits on; getCameraPos(): {x,z} | null */
  constructor({ getCameraSide = null, getCameraPos = null } = {}) {
    this.getCameraSide = getCameraSide;
    this.getCameraPos = getCameraPos;
    this.snap = {
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      yaw: 0,
      speed: 0,
      anim: 'idle',
      g: null, // gesture: 'whistle' | 'point' | 'card' | null
      gT: 0,
      gDur: 0,
      gDir: 0, // world yaw the arm points along (point)
      gElev: 0, // pointing elevation (rad, < 0 = down)
      card: null, // 'yellow' | 'red' while the card is up
      gPart: null, // spray: 'dot' (under the ball) | 'line' (in front of the wall)
      tp: 0, // teleport counter (kick-offs): the mesh snaps instead of sliding
    };
    this._tmp = { x: 0, z: 0 };
    this.reset();
  }

  reset() {
    this.pos = { x: T.KICKOFF_X, z: -this._camSide() * T.KICKOFF_Z };
    this.vel = { x: 0, z: 0 };
    this.yaw = 0;
    this.plan = []; // sequential steps: { kind: 'move' | 'point' | 'card' | 'wait', ... }
    this.whistle = null; // { t, dur } hand-to-mouth overlay
    this.adv = null; // PRZYWILEJ KORZYŚCI: { t, dur, dir } both arms forward, over his run
    this.spPos = null; // current set piece spot (from its event)
    this.spType = null; // ...and its type
    this.sprayLine = null; // KLOCKOWA PIANKA: the free kick he planned the spray for (freeKickSprayLine)
    this.wind = null; // half / full time wind-down { t, kind }
    this.phase = null;
    this.prevPhase = null;
    this.tp = this.tp || 0; // never reset: the mesh compares it with the last one it saw
    this.started = false;
  }

  _camSide() {
    const s = this.getCameraSide?.();
    return s < 0 ? -1 : 1;
  }

  _kickoffSpot() {
    return { x: T.KICKOFF_X, z: -this._camSide() * T.KICKOFF_Z };
  }

  _teleport(x, z, yaw = null) {
    this.pos.x = x;
    this.pos.z = z;
    this.vel.x = 0;
    this.vel.z = 0;
    if (yaw != null) this.yaw = yaw;
    this.tp++;
  }

  _whistle(kind) {
    this.whistle = { t: 0, dur: T.WHISTLE[kind] || T.WHISTLE.kickoff };
  }

  // ---------------------------------------------------------------- events
  handleEvent(evt) {
    const type = evt?.type;
    if (!type) return;
    switch (type) {
      case 'kickoff':
      case 'second_half': {
        // start of a half (or a rematch): at the centre circle, facing the ball
        const s = this._kickoffSpot();
        if (type === 'kickoff') this.reset(); // match start / rematch
        this.plan.length = 0;
        this.wind = null;
        this.spPos = null;
        this._teleport(s.x, s.z, Math.atan2(-s.x, -s.z));
        this.started = true;
        this._whistle('kickoff');
        break;
      }
      case 'whistle': {
        // kick-off after a goal: he should be at the centre already (players are reset now too)
        const s = this._kickoffSpot();
        this.plan.length = 0;
        this.spPos = null;
        if (Math.hypot(this.pos.x - s.x, this.pos.z - s.z) > 6) this._teleport(s.x, s.z, Math.atan2(-s.x, -s.z));
        this._whistle('kickoff');
        break;
      }
      case 'throw_in':
      case 'corner':
      case 'goal_kick':
        if (evt.pos) this.spPos = { x: evt.pos.x, z: evt.pos.z };
        this.spType = type;
        this._whistle('short');
        break;
      case 'free_kick':
      case 'free_kick_quick':
      case 'penalty':
        if (evt.pos) this.spPos = { x: evt.pos.x, z: evt.pos.z };
        this.spType = type;
        if (type === 'penalty' && evt.pos) this._retargetPenalty(evt.pos);
        break;
      case 'foul':
        this.adv = null;
        this._onFoul(evt);
        break;
      case 'blind_keeper_out': // BLIND FUTBOL: a penalty like any other, from 6 m
        this.adv = null;
        this._onFoul({ ...evt, restart: 'penalty', spotX: BLIND_PITCH.SPOT_X, booking: null });
        break;
      case 'advantage':
        // play on: no whistle, both arms forward toward the fouled side's attack (he keeps up with play)
        this.adv = { t: 0, dur: T.ADVANTAGE_SEC, dir: attackDir(evt.victimTeam || 'red') };
        break;
      case 'var_check':
      case 'var_replay':
      case 'var_signal':
      case 'var_decision':
        this._onVar(evt);
        break;
      case 'card':
        this._onCard(evt);
        break;
      case 'goal':
        this.plan.length = 0;
        this.plan.push({ kind: 'wait', t: 0, dur: T.GOAL_POINT_DELAY });
        this.plan.push({ kind: 'point', t: 0, dur: T.GOAL_POINT_SEC, at: { x: 0, z: 0 }, elev: -0.12, offset: 0.55 });
        break;
      case 'halftime':
      case 'fulltime':
        this.plan.length = 0;
        this.wind = { t: 0, kind: type };
        this._whistle(type);
        break;
      default:
        break;
    }
  }

  _onFoul(evt) {
    this._whistle('kickoff');
    const spot = evt.pos || { x: this.pos.x, z: this.pos.z };
    this.plan.length = 0;
    // he runs in while signalling (the set piece is often taken within a few seconds), then books
    if (evt.restart === 'penalty') {
      const gx = attackDir(evt.victimTeam || 'red') * (evt.spotX ?? PITCH.PENALTY_SPOT_X); // (spotX: BLIND FUTBOL)
      const pen = { x: gx, z: 0 };
      const mv = this._approach(pen, T.PEN_STAND, true);
      this.plan.push({ kind: 'point', t: 0, dur: T.PEN_POINT_SEC, at: pen, elev: -0.5, offset: 0.35, penalty: true, move: mv, active: false, nearAt: 6.5 });
    } else {
      const mv = this._approach(spot, T.FOUL_STAND, false);
      const dir = attackDir(evt.victimTeam || 'red');
      this.plan.push({ kind: 'point', t: 0, dur: T.POINT_SEC, dirYaw: dir > 0 ? Math.PI / 2 : -Math.PI / 2, elev: 0.08, faceAt: spot, move: mv, active: false, nearAt: 9 });
    }
    if (evt.booking) {
      this.plan.push({ kind: 'card', t: 0, dur: T.CARD_SEC, card: evt.booking === 'red' ? 'red' : 'yellow', playerId: evt.playerId, show: false, approachT: 0 });
    }
  }

  _onVar(evt) {
    const type = evt.type;
    const cam = this._camSide();
    const toCam = cam > 0 ? 0 : Math.PI; // square on to the broadcast camera
    const mon = varMonitorSpot(evt.pos?.x ?? this.pos.x, cam);
    this.plan.length = 0;
    if (type === 'var_check') {
      // stop, hand to the ear, half turned to the TV camera
      this._whistle('short');
      const foul = evt.pos || this.pos;
      const fy = Math.atan2(foul.x - this.pos.x, foul.z - this.pos.z);
      this.plan.push({ kind: 'var', g: 'ear', t: 0, dur: T.VAR_HOLD_SEC, faceYaw: toCam + wrapAngle(fy - toCam) * 0.25 });
    } else if (type === 'var_replay') {
      // off to the monitor (the screen shows the replay meanwhile), then bent over it
      this.plan.push({ kind: 'move', x: mon.refX, z: mon.refZ, tol: 0.4, t: 0, maxT: 6, sprint: true });
      this.plan.push({ kind: 'var', g: 'watch', t: 0, dur: T.VAR_HOLD_SEC, faceYaw: Math.atan2(mon.x - mon.refX, mon.z - mon.refZ) });
    } else if (type === 'var_signal') {
      if (Math.hypot(this.pos.x - mon.refX, this.pos.z - mon.refZ) > T.VAR_TELEPORT) this._teleport(mon.refX, mon.refZ, toCam);
      this.plan.push({ kind: 'move', x: mon.refX, z: mon.refZ, tol: 0.4, t: 0, maxT: 1.5, sprint: false });
      this.plan.push({ kind: 'var', g: 'tv', t: 0, dur: T.VAR_HOLD_SEC, faceYaw: toCam });
    } else if (type === 'var_decision') {
      if (Math.hypot(this.pos.x - mon.refX, this.pos.z - mon.refZ) > T.VAR_TELEPORT) this._teleport(mon.refX, mon.refZ, toCam);
      if (evt.outcome === 'stands') {
        const gx = attackDir(evt.team || 'red') * PITCH.PENALTY_SPOT_X;
        this.plan.push({ kind: 'point', t: 0, dur: T.VAR_POINT_SEC, at: { x: gx, z: 0 }, elev: -0.2, offset: 0.35, penalty: true });
      } else if (evt.outcome === 'cancelled') {
        this.plan.push({ kind: 'var', g: 'no', t: 0, dur: T.VAR_NO_SEC, faceYaw: toCam });
      } else if (evt.outcome === 'dive' && evt.victimId) {
        // the diver is booked from right here, card held up across the pitch at him (the 'card' event that
        // follows finds this step)
        this.plan.push({ kind: 'card', t: 0, dur: T.CARD_SEC + 0.4, card: 'yellow', playerId: evt.victimId, show: true, approachT: 0 });
      }
    }
  }

  _approach(spot, stand, penalty) {
    // from the side he is coming from, but never inside a goal / off the pitch; a penalty: from the field
    let dx = this.pos.x - spot.x;
    let dz = this.pos.z - spot.z;
    if (penalty) {
      dx = -Math.sign(spot.x) * 0.6; // beside the spot, off the taker's run-up
      dz = this.pos.z >= 0 ? 1 : -1;
    }
    const d = Math.hypot(dx, dz) || 1;
    const x = clamp(spot.x + (dx / d) * stand, -L + 1.2, L - 1.2);
    const z = clamp(spot.z + (dz / d) * stand, -W + 0.8, W - 0.8);
    return { kind: 'move', x, z, tol: 0.7, t: 0, maxT: 4.5, sprint: true, spot: { x: spot.x, z: spot.z } };
  }

  _retargetPenalty(pos) {
    for (const st of this.plan) {
      if (st.kind === 'point' && st.penalty) st.at = { x: pos.x, z: pos.z };
    }
  }

  _onCard(evt) {
    // the booking that counts (a second yellow = red): the card step the foul queued shows this one
    const card = evt.card === 'red' ? 'red' : 'yellow';
    const st = this.plan.find((q) => q.kind === 'card' && q.playerId === evt.playerId);
    if (st) {
      st.card = card;
      st.dur = T.CARD_SEC + (card === 'red' ? 0.3 : 0);
    } else {
      this.plan.push({ kind: 'card', t: 0, dur: T.CARD_SEC, card, playerId: evt.playerId, show: false, approachT: 0 });
    }
  }

  // ---------------------------------------------------------------- frame
  /** After engine.update(simDt): move, signal, write state.referee. */
  update(state, dt) {
    if (!state) return;
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.05);
    const phase = state.phase;
    if (phase === 'idle') {
      this.started = false;
      return;
    }
    if (!this.started) {
      // joined mid-match (e.g. hot reload): stand at the centre
      this.reset();
      this.started = true;
    }
    if (step > 0) {
      this.prevPhase = this.phase;
      this.phase = phase;
      this._step(state, step);
    }
    this._writeSnap();
    state.referee = this.snap;
  }

  _ball(state) {
    return state.ball?.pos || { x: 0, z: 0 };
  }

  _step(state, dt) {
    const ball = this._ball(state);
    const bv = state.ball?.vel || { x: 0, z: 0 };
    const players = state.players || [];

    // a set piece taken / play restarted: the remaining signals are dropped (the current one ends quickly)
    if (this.plan.length && state.phase === 'playing' && this.prevPhase === 'set_piece') {
      this._abortPlan();
    }
    this._planSpray(state);
    if (this.whistle) {
      this.whistle.t += dt;
      if (this.whistle.t >= this.whistle.dur) this.whistle = null;
    }
    if (this.adv) {
      this.adv.t += dt;
      if (this.adv.t >= this.adv.dur || state.phase !== 'playing') this.adv = null;
    }

    // ---- where to go, how fast, which way to face
    let tx;
    let tz;
    let cap = T.RUN;
    let faceYaw = null;
    let tol = 0.45;
    const cur = this.plan[0] || null;
    if (cur) cur.t += dt;
    const sprayLeft = state.phase === 'set_piece' ? Number(state.setPiece?.sh) : NaN;
    if (Number.isFinite(sprayLeft)) this._fitSpray(sprayLeft);

    if (this.wind) {
      this.wind.t += dt;
      const stroll = this.wind.t > T.WIND_STROLL_DELAY && !(state.phase === 'fulltime' && !(state.whistleWindDown > 0.6));
      if (stroll) {
        tx = this.pos.x * 0.55;
        tz = this.pos.z * 0.55;
        cap = T.WALK;
      } else {
        tx = this.pos.x;
        tz = this.pos.z;
        cap = 0;
      }
      faceYaw = Math.atan2(-this.pos.x, -this.pos.z);
      if (state.phase === 'fulltime' && !(state.whistleWindDown > 0)) cap = 0;
    } else if (cur && cur.kind === 'move') {
      tx = cur.x;
      tz = cur.z;
      tol = cur.tol;
      const d = Math.hypot(tx - this.pos.x, tz - this.pos.z);
      cap = cur.sprint && d > 6 ? T.SPRINT : d > 2.5 ? T.RUN : T.JOG;
      if (d < tol || cur.t > cur.maxT) this.plan.shift();
    } else if (cur && cur.kind === 'card') {
      // up to the offender (a couple of metres off), face him, card up
      const p = players.find((q) => q.id === cur.playerId);
      tx = this.pos.x;
      tz = this.pos.z;
      cap = 0;
      if (p?.pos) {
        const ox = this.pos.x - p.pos.x;
        const oz = this.pos.z - p.pos.z;
        const od = Math.hypot(ox, oz) || 1;
        if (!cur.show) {
          cur.approachT += dt;
          cur.t = 0;
          tx = p.pos.x + (ox / od) * 2.3;
          tz = p.pos.z + (oz / od) * 2.3;
          cap = od > 6 ? T.RUN : T.JOG;
          if (od < 3.0 || cur.approachT > 1.3) cur.show = true;
        }
        faceYaw = Math.atan2(-ox, -oz);
      } else {
        cur.show = true;
      }
      if (cur.show && cur.t >= cur.dur) this.plan.shift();
    } else if (cur && cur.kind === 'spray') {
      // KLOCKOWA PIANKA: bent over the ball (the dot), then walking the line with the can
      if (cur.part === 'line') {
        const u = clamp(cur.t / cur.dur, 0, 1);
        const p = sprayLinePoint(cur.line, cur.a0 + (cur.a1 - cur.a0) * u, T.SPRAY_LINE_BACK);
        tx = p.x;
        tz = p.z;
        // (a line cut short: a quicker walk, so he keeps up with the painted end)
        cap = Math.max(T.SPRAY_WALK, ((cur.line.radius * Math.abs(cur.a1 - cur.a0)) / Math.max(cur.dur, 0.2)) * 1.3);
        tol = 0.2;
        const q = sprayLinePoint(cur.line, cur.a1, T.SPRAY_LINE_BACK);
        if (Math.hypot(q.x - this.pos.x, q.z - this.pos.z) > 0.3) faceYaw = Math.atan2(q.x - this.pos.x, q.z - this.pos.z);
      } else {
        tx = this.pos.x;
        tz = this.pos.z;
        cap = 0;
        faceYaw = Math.atan2(cur.line.ball.x - this.pos.x, cur.line.ball.z - this.pos.z);
      }
      if (cur.t >= cur.dur) this.plan.shift();
    } else if (cur && cur.kind === 'var') {
      // VAR gestures: standing still
      tx = this.pos.x;
      tz = this.pos.z;
      cap = 0;
      faceYaw = cur.faceYaw ?? null;
      if (cur.t >= cur.dur) this.plan.shift();
    } else if (cur && (cur.kind === 'point' || cur.kind === 'wait')) {
      tx = this.pos.x;
      tz = this.pos.z;
      cap = 0;
      if (cur.kind === 'point') {
        if (cur.move) {
          // signalling on the way in
          tx = cur.move.x;
          tz = cur.move.z;
          const d = Math.hypot(tx - this.pos.x, tz - this.pos.z);
          cap = d > 7 ? T.SPRINT : d > 2.5 ? T.RUN : T.JOG;
          tol = cur.move.tol;
          if (cur.active === false) {
            // the arm goes out once he is close (or has been running for a while)
            cur.t = 0;
            cur.runT = (cur.runT || 0) + dt;
            if (d < cur.nearAt || cur.runT > 1.8) cur.active = true;
          }
        }
        if (Math.hypot(this.vel.x, this.vel.z) < T.FACE_MOVE_SPEED) faceYaw = this._pointFacing(cur);
        if (cur.t >= cur.dur) {
          this.plan.shift();
          // still short of the spot: carry on there without the arm
          const mv = cur.move;
          if (mv && !cur.sprayNext && Math.hypot(mv.x - this.pos.x, mv.z - this.pos.z) > 1.5) this.plan.unshift({ ...mv, t: 0, maxT: 2.5 });
        }
      } else if (cur.t >= cur.dur) this.plan.shift();
    } else {
      // ---- the diagonal system
      const tgt = this._followTarget(state, ball, bv, players);
      tx = tgt.x;
      tz = tgt.z;
      cap = tgt.cap;
    }

    // ---- steering: arrive at the target, steer around players / the ball
    let dx = tx - this.pos.x;
    let dz = tz - this.pos.z;
    const dist = Math.hypot(dx, dz);
    let want = 0;
    if (dist > tol * 0.5) {
      want = Math.min(cap, Math.sqrt(2 * T.ARRIVE_DECEL * Math.max(0, dist - tol * 0.5)));
      dx /= dist;
      dz /= dist;
    } else {
      dx = 0;
      dz = 0;
    }
    let wvx = dx * want;
    let wvz = dz * want;
    if (!this.wind) {
      for (const p of players) {
        if (!p?.pos || p.hidden) continue;
        const ox = this.pos.x - p.pos.x;
        const oz = this.pos.z - p.pos.z;
        const od = Math.hypot(ox, oz);
        if (od < T.SEP_SELF && od > 1e-3) {
          const k = ((T.SEP_SELF - od) / T.SEP_SELF) * 4.5;
          wvx += (ox / od) * k;
          wvz += (oz / od) * k;
        }
      }
      const ox = this.pos.x - ball.x;
      const oz = this.pos.z - ball.z;
      const od = Math.hypot(ox, oz);
      if (od < T.BALL_CLEAR && od > 1e-3 && (ball.y ?? 0) < 1.6) {
        const k = ((T.BALL_CLEAR - od) / T.BALL_CLEAR) * 4;
        wvx += (ox / od) * k;
        wvz += (oz / od) * k;
      }
    }
    // acceleration-limited velocity (decelerating is quicker than speeding up)
    const ax = wvx - this.vel.x;
    const az = wvz - this.vel.z;
    const am = Math.hypot(ax, az);
    const curSp = Math.hypot(this.vel.x, this.vel.z);
    const slowing = wvx * this.vel.x + wvz * this.vel.z < curSp * curSp;
    let maxDv = (slowing ? T.DECEL : T.ACCEL) * dt;
    if (this.wind) {
      // half / full time: the players' exponential brake
      const f = Math.exp(-T.WIND_BRAKE * dt);
      maxDv = Math.max(curSp * (1 - f), T.ACCEL * 0.25 * dt);
    }
    if (am > maxDv) {
      this.vel.x += (ax / am) * maxDv;
      this.vel.z += (az / am) * maxDv;
    } else {
      this.vel.x = wvx;
      this.vel.z = wvz;
    }
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 0.08 && want === 0) {
      this.vel.x = 0;
      this.vel.z = 0;
    }
    this.pos.x = clamp(this.pos.x + this.vel.x * dt, -L - 1.5, L + 1.5);
    this.pos.z = clamp(this.pos.z + this.vel.z * dt, -W - 1.0, W + 1.0);
    // never inside a player (they do not know he is there): he gives way
    for (const p of players) {
      if (!p?.pos || p.hidden) continue;
      const ox = this.pos.x - p.pos.x;
      const oz = this.pos.z - p.pos.z;
      const od = Math.hypot(ox, oz);
      if (od < T.BODY_GAP && od > 1e-4) {
        this.pos.x = p.pos.x + (ox / od) * T.BODY_GAP;
        this.pos.z = p.pos.z + (oz / od) * T.BODY_GAP;
      }
    }

    // ---- facing
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (faceYaw == null) {
      if (speed > T.FACE_MOVE_SPEED) faceYaw = Math.atan2(this.vel.x, this.vel.z);
      else {
        const fx = ball.x - this.pos.x;
        const fz = ball.z - this.pos.z;
        faceYaw = Math.hypot(fx, fz) > 0.5 ? Math.atan2(fx, fz) : this.yaw;
        // jogging away from the ball: face the run instead of backpedalling for long
        if (speed > 1.5 && Math.abs(wrapAngle(Math.atan2(this.vel.x, this.vel.z) - faceYaw)) > 2.2) {
          faceYaw = Math.atan2(this.vel.x, this.vel.z);
        }
      }
    }
    const dy = wrapAngle(faceYaw - this.yaw);
    const k = 1 - Math.exp(-T.YAW_SNAP * dt);
    this.yaw = wrapAngle(this.yaw + clamp(dy * k, -T.YAW_RATE * dt, T.YAW_RATE * dt));
  }

  /**
   * KLOCKOWA PIANKA: a direct free kick (or a quick one near goal) seen for the first time: the free-kick
   * signal is cut short, then the dot under the ball and the line in front of the wall, before any booking.
   */
  _planSpray(state) {
    if (state.phase !== 'set_piece') {
      this.sprayLine = null;
      return;
    }
    const line = freeKickSprayLine(state);
    if (!line || sameSprayLine(line, this.sprayLine)) return;
    this.sprayLine = line;
    if (this.wind) return;
    // the free-kick signal: shorter (the arm goes out now if he is still running in)
    for (const st of this.plan) {
      if (st.kind !== 'point' || st.penalty) continue;
      if (st.active === false) st.active = true;
      st.sprayNext = true; // (no run on to the foul spot after it: the spray steps take him to the ball)
      st.dur = Math.min(st.dur, Math.max(st.t + 0.3, T.SPRAY_POINT_SEC));
    }
    // his side of the ball, then the end of the line nearer him
    const bx = line.ball.x;
    const bz = line.ball.z;
    let ox = this.pos.x - bx;
    let oz = this.pos.z - bz;
    const od = Math.hypot(ox, oz);
    if (od < 0.3) {
      ox = -line.perp.x;
      oz = -line.perp.z;
    } else {
      ox /= od;
      oz /= od;
    }
    const dot = { x: clamp(bx + ox * T.SPRAY_DOT_STAND, -L - 1, L + 1), z: clamp(bz + oz * T.SPRAY_DOT_STAND, -W - 0.8, W + 0.8) };
    const ends = [-line.halfAngle, line.halfAngle];
    const pts = ends.map((a) => sprayLinePoint(line, a, T.SPRAY_LINE_BACK));
    const near = Math.hypot(pts[0].x - dot.x, pts[0].z - dot.z) <= Math.hypot(pts[1].x - dot.x, pts[1].z - dot.z) ? 0 : 1;
    const start = pts[near];
    const steps = [
      { kind: 'move', x: dot.x, z: dot.z, tol: 0.5, t: 0, maxT: 3.5, sprint: true },
      { kind: 'spray', part: 'dot', t: 0, dur: T.SPRAY_DOT_SEC, line },
      { kind: 'move', x: start.x, z: start.z, tol: 0.45, t: 0, maxT: 3, sprint: true },
      { kind: 'spray', part: 'line', t: 0, dur: T.SPRAY_LINE_SEC, line, a0: ends[near], a1: ends[1 - near] },
    ];
    // after the (shortened) signal, before a booking
    const at = this.plan.findIndex((q) => q.kind === 'card');
    if (at < 0) this.plan.push(...steps);
    else this.plan.splice(at, 0, ...steps);
  }

  /**
   * KLOCKOWA PIANKA: the kick may come in `left` s (snapshot setPiece.sh): what is left of his spray (the runs
   * at a sprint, the signal, the dot, the line) must fit; if not, the dot and the line are cut short.
   */
  _fitSpray(left) {
    let last = -1;
    for (let i = 0; i < this.plan.length; i++) if (this.plan[i].kind === 'spray') last = i;
    if (last < 0) return;
    let total = 0;
    let spray = 0;
    let px = this.pos.x;
    let pz = this.pos.z;
    for (let i = 0; i <= last; i++) {
      const q = this.plan[i];
      if (q.kind === 'spray') {
        const r = Math.max(0, q.dur - q.t);
        total += r;
        spray += r;
        if (q.part === 'line') {
          const e = sprayLinePoint(q.line, q.a1, T.SPRAY_LINE_BACK);
          px = e.x;
          pz = e.z;
        }
      } else if (q.kind === 'move') {
        const d = Math.hypot(q.x - px, q.z - pz);
        total += d / T.SPRINT + (d > 0.5 ? 0.25 : 0);
        px = q.x;
        pz = q.z;
      } else if (Number.isFinite(q.dur)) {
        total += Math.max(0, q.dur - q.t);
      }
    }
    const room = left - T.SPRAY_FIT_MARGIN;
    if (total <= room || spray < 1e-3) return;
    const k = clamp(1 - (total - room) / spray, T.SPRAY_FIT_MIN_K, 1);
    for (let i = 0; i <= last; i++) {
      const q = this.plan[i];
      if (q.kind === 'spray') q.dur = q.t + Math.max(0, q.dur - q.t) * k;
    }
  }

  _abortPlan() {
    // play is back on: a booking still gets shown, the rest is dropped (a signal in progress ends quickly)
    const cur = this.plan[0];
    const card = this.plan.find((q) => q.kind === 'card');
    const keep = [];
    if (cur && cur.kind === 'point' && cur.active !== false) {
      cur.dur = Math.min(cur.dur, cur.t + 0.3);
      cur.move = null;
      keep.push(cur);
    }
    if (card) keep.push(card);
    this.plan = keep;
  }

  /** World yaw the arm points along for a 'point' step (fixed for the step once known). */
  _pointYaw(st) {
    if (st.dirYaw != null) return st.dirYaw;
    if (st.at) return Math.atan2(st.at.x - this.pos.x, st.at.z - this.pos.z);
    return this.yaw;
  }

  _pointFacing(st) {
    const dir = this._pointYaw(st);
    if (st.faceAt) {
      // free kick: look at the spot, the arm out to the side toward the attacking end
      const fy = Math.atan2(st.faceAt.x - this.pos.x, st.faceAt.z - this.pos.z);
      const rel = wrapAngle(dir - fy);
      if (Math.abs(rel) <= 1.45) return fy;
      return wrapAngle(dir - Math.sign(rel) * 1.45);
    }
    // goal / penalty: square on, the arm a little off the chest line so the TV sees it
    return wrapAngle(dir - (st.offset || 0));
  }

  _followTarget(state, ball, bv, players) {
    const phase = state.phase;
    const out = { x: 0, z: 0, cap: T.RUN };
    if (phase === 'kickoff' || phase === 'goal') {
      const s = this._kickoffSpot();
      out.x = s.x;
      out.z = s.z;
      out.cap = phase === 'goal' ? T.JOG : T.RUN;
      return out;
    }
    const sp = phase === 'set_piece' && this.spPos ? this.spPos : null;
    const bx = sp ? sp.x : ball.x;
    const bz = sp ? sp.z : ball.z;
    // led ball (a moving ball: where it will be)
    const lead = sp ? 0 : T.BALL_LEAD_SEC;
    const lx = clamp(bx + bv.x * lead, -L, L);
    const lz = clamp(bz + bv.z * lead, -W, W);
    // the diagonal (corner to corner) level with the play
    const diag = this._camSide(); // the near-camera end of the diagonal is on the left of the TV picture
    let px = clamp(lx * T.DIAG_X, -T.DIAG_X_MAX, T.DIAG_X_MAX);
    let pz = diag * (px / T.DIAG_X_MAX) * T.DIAG_Z;
    // DIST_MIN..DIST_MAX from the play
    let vx = px - lx;
    let vz = pz - lz;
    let d = Math.hypot(vx, vz);
    if (d < 1e-3) {
      vx = 0;
      vz = -diag;
      d = 1;
    }
    const want = clamp(d, T.DIST_MIN, T.DIST_MAX);
    px = lx + (vx / d) * want;
    pz = lz + (vz / d) * want;
    if (sp && this.spType === 'corner') {
      // NA ROGU: outside the box on the corner's side (not between the camera behind the taker and the box)
      px = (sp.x >= 0 ? 1 : -1) * (L - T.CORNER_BACK);
      pz = (sp.z >= 0 ? 1 : -1) * (W - T.CORNER_IN);
    }

    // keep off the lines the ball may travel and the camera's line of sight
    const segs = [];
    const bsp = Math.hypot(bv.x, bv.z);
    if (!sp && bsp > 5) segs.push([bx, bz, bx + bv.x * 1.1, bz + bv.z * 1.1]);
    const owner = !sp ? players.find((p) => p.hasBall) : null;
    const laneTeam = owner ? owner.team : sp && state.setPieceTeam ? state.setPieceTeam : null;
    if (laneTeam) {
      const gx = attackDir(laneTeam) * L;
      const ox = sp ? sp.x : owner.pos.x;
      const oz = sp ? sp.z : owner.pos.z;
      const gl = Math.hypot(gx - ox, -oz) || 1;
      const len = Math.min(gl, T.LANE_LEN);
      segs.push([ox, oz, ox + ((gx - ox) / gl) * len, oz + (-oz / gl) * len]);
    }
    const cam = this.getCameraPos?.();
    if (cam) {
      const cl = Math.hypot(cam.x - bx, cam.z - bz) || 1;
      const len = Math.min(cl, T.CAM_LINE_LEN);
      segs.push([bx, bz, bx + ((cam.x - bx) / cl) * len, bz + ((cam.z - bz) / cl) * len]);
    }
    const c = this._tmp;
    for (let pass = 0; pass < 2; pass++) {
      for (const s of segs) {
        closestOnSeg(s[0], s[1], s[2], s[3], px, pz, c);
        let ex = px - c.x;
        let ez = pz - c.z;
        let ed = Math.hypot(ex, ez);
        if (ed >= T.LINE_CLEAR) continue;
        if (ed < 1e-3) {
          // right on the line: step to the side nearer the diagonal spot
          ex = -(s[3] - s[1]);
          ez = s[2] - s[0];
          ed = Math.hypot(ex, ez) || 1;
          if (ex * (this.pos.x - c.x) + ez * (this.pos.z - c.z) < 0) {
            ex = -ex;
            ez = -ez;
          }
        }
        px += (ex / ed) * (T.LINE_CLEAR - Math.min(ed, T.LINE_CLEAR));
        pz += (ez / ed) * (T.LINE_CLEAR - Math.min(ed, T.LINE_CLEAR));
      }
      // ...and off the players
      for (const p of players) {
        if (!p?.pos || p.hidden) continue;
        const ox = px - p.pos.x;
        const oz = pz - p.pos.z;
        const od = Math.hypot(ox, oz);
        if (od < T.SEP_TARGET && od > 1e-3) {
          px += (ox / od) * (T.SEP_TARGET - od) * 0.8;
          pz += (oz / od) * (T.SEP_TARGET - od) * 0.8;
        }
      }
    }
    // on the pitch, out of the goal mouths
    px = clamp(px, -L + 1.0, L - 1.0);
    pz = clamp(pz, -W + 0.7, W - 0.7);
    if (Math.abs(px) > L - 3 && Math.abs(pz) < PITCH.GOAL_HALF_WIDTH + 1.5) {
      pz = (pz >= 0 ? 1 : -1) * (PITCH.GOAL_HALF_WIDTH + 1.5);
    }
    out.x = px;
    out.z = pz;

    // pace: how far behind play he is; a counter attack (fast ball / carrier toward an end) = sprint
    const gap = Math.hypot(px - this.pos.x, pz - this.pos.z);
    const counter = !sp && (Math.abs(bv.x) > 6.5 || (owner && Math.abs(owner.vel?.x || 0) > 6.5));
    if (gap > 9 || (counter && gap > 4)) out.cap = T.SPRINT;
    else if (gap > 3.5) out.cap = T.RUN;
    else out.cap = T.JOG;
    if (sp) out.cap = Math.min(out.cap, gap > 6 ? T.RUN : T.JOG);
    return out;
  }

  _writeSnap() {
    const s = this.snap;
    s.x = this.pos.x;
    s.z = this.pos.z;
    s.vx = this.vel.x;
    s.vz = this.vel.z;
    s.yaw = this.yaw;
    s.speed = Math.hypot(this.vel.x, this.vel.z);
    s.anim = s.speed > 0.45 ? 'run' : 'idle';
    s.tp = this.tp;
    // gesture: the whistle overlay wins (it is short), then the plan's signal
    const cur = this.plan[0];
    s.card = null;
    s.gPart = null; // KLOCKOWA PIANKA: 'dot' | 'line' while g === 'spray'
    if (this.whistle) {
      s.g = 'whistle';
      s.gT = this.whistle.t;
      s.gDur = this.whistle.dur;
    } else if (this.adv) {
      // PRZYWILEJ KORZYŚCI: both arms forward, the way the fouled side attacks
      s.g = 'advantage';
      s.gT = this.adv.t;
      s.gDur = this.adv.dur;
      s.gDir = this.adv.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      s.gElev = 0.18;
    } else if (cur && cur.kind === 'panic') {
      // SMOCZYCA (game/smoczyca.js): running for his life, then cowering at the touchline
      s.g = cur.cower ? 'cower' : 'panic';
      s.gT = cur.t;
      s.gDur = cur.dur;
    } else if (cur && cur.kind === 'spray') {
      s.g = 'spray';
      s.gT = cur.t;
      s.gDur = cur.dur;
      s.gPart = cur.part;
    } else if (cur && cur.kind === 'var') {
      s.g = cur.g;
      s.gT = cur.t;
      s.gDur = cur.dur;
    } else if (cur && ((cur.kind === 'point' && cur.active !== false) || (cur.kind === 'card' && cur.show))) {
      s.g = cur.kind;
      s.gT = cur.t;
      s.gDur = cur.dur;
      if (cur.kind === 'point') {
        s.gDir = this._pointYaw(cur);
        s.gElev = cur.elev || 0;
      } else {
        s.card = cur.card;
      }
    } else {
      s.g = null;
      s.gT = 0;
      s.gDur = 0;
    }
  }
}
