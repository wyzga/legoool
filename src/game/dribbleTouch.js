// PIŁKA ODKLEJONA OD NOGI: the ball at a man's feet is really kicked ahead and rolls, instead of riding a fixed
// metre in front of him (physics.js updateDribbleMagnetism, which stays for everything that is not a plain run
// with the ball: a wind-up, a skill move, shielding, standing still, a keeper's hands).
//
//   - every touch is a kick: the ball leaves the boot a little faster than he runs, rolls out, he catches it up;
//   - at a jog it stays close; at full pace he pushes it well ahead, and there it is anybody's;
//   - the better his technique the shorter and straighter the push (technique(): passing and pace, DRYBLER);
//   - now and then a poor technician at full pace pushes it too far and it gets away from him: a loose ball;
//   - a tackle is about timing: with the ball just off the boot it is hard to win, with it out ahead it is not
//     (touchExposure(), matchEngine.js _resolveBallInteractions).
//
// ball.ownerId stays his between the touches (the AI, the stats and the HUD see one spell on the ball).
// OFFLINE ONLY and behind a switch: MatchEngine.touchDribble (main.js sets it; the online server never does).
// Tested by scripts/test_dribble_touch.mjs, balance: scripts/sim_dribble_touch.mjs.

export const TOUCH = Object.freeze({
  SLOW: 2.0, // u/s: below this he has it under his sole (the close-control spot)
  SPOT: 1.0, // where a touch is made: this far ahead of him
  GAP_JOG: 0.3, // how much further the ball runs before he is on it again: at a jog...
  GAP_SPRINT: 1.2, // ...and flat out
  JOG: 5.0, // u/s
  SPRINT: 8.2,
  TECH_GAP: 0.42, // the best technician's push is shorter by this share, the worst one's longer by it
  HEAVY_P: 0.11, // chance of a heavy touch at full pace, worst technique (0 for the best)
  HEAVY_GAP: 1.55, // ...it runs this much further
  WOBBLE: 0.11, // rad: how far off his line a push goes at most (full pace, worst technique)
  GUIDE_MIN: 2.6, // rad/s: he bends its run after his own turn while it is near (worst / best technique)
  GUIDE_MAX: 5.2,
  LATERAL: 3.2, // 1/s: it comes back under his line
  GATHER: 13, // 1/s: brought to the spot when it is beside or behind his boots
  SETTLE: 11, // 1/s: into a wind-up / a move from further out (24 = the old magnet once it is close)
  REEL_FROM: 1.75, // u: slowing down with the ball out ahead he drags it back...
  REEL: 9, // u/s2
  LOSE: 2.75, // u: this far from him it is not his any more
  LINE_ROOM: 0.4, // near a line he shortens the push: at most this share of the room ahead
  LOOSE_COOLDOWN: 0.16, // s before he can have it back
  // tackles: the chance to win the ball at his boot / out ahead of him (1 = the old one)
  WIN_NEAR: 0.8,
  WIN_FAR: 1.4,
  PASSIVE_NEAR: 0.62,
  PASSIVE_FAR: 1.75,
  NICK_REACH: 1.05, // a rival this near a ball that is out ahead, and nearer to it than the carrier by NICK_MARGIN...
  NICK_MARGIN: 0.4,
  NICK_P: 0.7, // ...takes it with this chance (at most one try a PASSIVE_INTERVAL)
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 0 (clumsy) .. 1 (the ball obeys him). */
export function technique(p) {
  const s = p?.stats || {};
  const base = 0.6 * clamp(((s.pas ?? 70) - 55) / 35, 0, 1) + 0.4 * clamp(((s.pac ?? 70) - 60) / 32, 0, 1);
  return clamp(base + (p?.legend ? 0.3 : 0), 0, 1);
}

/** Is this a plain run with the ball (else physics.js keeps the magnet)? */
export function touchesOn(ball, owner) {
  return Boolean(
    ball.touchDribble && owner && !owner.isGK && !owner.kickWind && !owner.passTurn && !owner.skillMove && !owner.dribbleHold &&
      !owner.scripted && !owner.shield && !owner.aerial && !(owner.stunTimer > 0) && (owner.speed || 0) >= TOUCH.SLOW
  );
}

/** How far out ahead the ball is: 0 at his boot .. 1 (a metre and more beyond the touch spot). */
export function touchExposure(ball, owner) {
  if (!ball.touchDribble || !owner || owner.isGK) return 0;
  return smooth(1.15, 2.0, Math.hypot(ball.pos.x - owner.pos.x, ball.pos.z - owner.pos.z));
}

/** Tackle-chance multipliers for the ball where it is now (1 without the switch). */
export function touchWinMult(ball, owner) {
  if (!ball.touchDribble || !owner || owner.isGK) return 1;
  return TOUCH.WIN_NEAR + (TOUCH.WIN_FAR - TOUCH.WIN_NEAR) * touchExposure(ball, owner);
}
export function touchPassiveMult(ball, owner) {
  if (!ball.touchDribble || !owner || owner.isGK) return 1;
  return TOUCH.PASSIVE_NEAR + (TOUCH.PASSIVE_FAR - TOUCH.PASSIVE_NEAR) * touchExposure(ball, owner);
}
/** A rival standing where the ball has run: it is at his feet. */
export function canNick(ball, owner, p) {
  if (!ball.touchDribble || !owner || owner.isGK) return false;
  const dOwn = Math.hypot(ball.pos.x - owner.pos.x, ball.pos.z - owner.pos.z);
  const d = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
  return dOwn > 1.4 && d < TOUCH.NICK_REACH && d < dOwn - TOUCH.NICK_MARGIN;
}

/**
 * For the drawn boot (playerMesh.js): 0..1, 1 at the kick itself: how close in time the ball is to the touch,
 * worked out from its run against his (so a replay, which has only positions, shows the same).
 */
export function touchPulse(ball, owner) {
  const vx = owner.vel?.x || 0;
  const vz = owner.vel?.z || 0;
  const sp = Math.hypot(vx, vz);
  if (sp < TOUCH.SLOW || !ball.vel) return 0;
  const mx = vx / sp;
  const mz = vz / sp;
  const out = (ball.pos.x - owner.pos.x) * mx + (ball.pos.z - owner.pos.z) * mz - TOUCH.SPOT;
  const rel = ball.vel.x * mx + ball.vel.z * mz - sp;
  if (rel > 0.3) return 1 - smooth(0, 0.07, Math.max(0, out) / rel); // just kicked, running away
  // coming back to him: x + v t - a t2 / 2 = 0
  const a = 1.12 * Math.max(sp + rel, 0) + 0.95;
  const t = (rel + Math.sqrt(rel * rel + 2 * a * Math.max(0, out))) / a;
  return 1 - smooth(0, 0.11, t);
}

/**
 * One step of a run with the ball. env: { friction, coulomb (rolling resistance now), halfLen, halfWid, radius, rnd }.
 * Moves the ball; returns 'touch' on a kick, 'lost' when it got away, else null.
 */
export function stepDribbleTouch(ball, owner, dt, env) {
  const T = TOUCH;
  const { friction = 1.12, coulomb = 0.95, halfLen = 30, halfWid = 19, radius = 0.44, rnd = Math.random } = env || {};
  const sp = Math.hypot(owner.vel.x, owner.vel.z) || 1e-4;
  const mx = owner.vel.x / sp;
  const mz = owner.vel.z / sp;
  let rx = ball.pos.x - owner.pos.x;
  let rz = ball.pos.z - owner.pos.z;
  let along = rx * mx + rz * mz;
  let lat = rx * -mz + rz * mx;
  const dist = Math.hypot(rx, rz);
  const tech = technique(owner);
  ball.pos.y += (radius - ball.pos.y) * Math.min(1, 22 * dt);
  ball.vel.y = 0;

  // a new spell: from wherever it came to him, first bring it to the spot
  if (ball.touchOwner !== owner.id) {
    ball.touchOwner = owner.id;
    ball.touchGather = true;
    ball.touchPush = 0;
  }
  if (!ball.touchGather && dist < 1.6 && (along < 0.45 || Math.abs(lat) > 0.75)) ball.touchGather = true;

  if (ball.touchGather) {
    const a = 1 - Math.exp(-T.GATHER * dt);
    const ox = ball.pos.x;
    const oz = ball.pos.z;
    ball.pos.x += owner.vel.x * dt + (mx * T.SPOT - rx) * a;
    ball.pos.z += owner.vel.z * dt + (mz * T.SPOT - rz) * a;
    ball.vel.x = (ball.pos.x - ox) / dt;
    ball.vel.z = (ball.pos.z - oz) / dt;
    const v = Math.hypot(ball.vel.x, ball.vel.z);
    if (v > 16) {
      ball.vel.x *= 16 / v;
      ball.vel.z *= 16 / v;
    }
    if (Math.hypot(mx * T.SPOT - rx, mz * T.SPOT - rz) > 0.3) return null;
    ball.touchGather = false;
    return kick();
  }

  // it rolls
  let bv = Math.hypot(ball.vel.x, ball.vel.z);
  let decel = friction * bv + coulomb;
  if (!ball.touchHeavy && dist > T.REEL_FROM && bv > sp + 0.6 && sp < T.SPRINT - 1) decel += T.REEL * (1 - smooth(T.JOG, T.SPRINT, sp) * 0.7);
  const nv = Math.max(0, bv - decel * dt);
  if (bv > 1e-4) {
    ball.vel.x *= nv / bv;
    ball.vel.z *= nv / bv;
  }
  bv = nv;
  // he bends its run after his own turn
  if (dist < 2.3 && bv > 0.5) {
    const want = Math.atan2(mx, mz);
    const now = Math.atan2(ball.vel.x, ball.vel.z);
    let d = want - now;
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    const s = (T.GUIDE_MIN + (T.GUIDE_MAX - T.GUIDE_MIN) * tech) * dt;
    const y = now + clamp(d, -s, s);
    ball.vel.x = Math.sin(y) * bv;
    ball.vel.z = Math.cos(y) * bv;
  }
  ball.pos.x += ball.vel.x * dt;
  ball.pos.z += ball.vel.z * dt;
  if (dist < 2.3) {
    const pull = lat * (1 - Math.exp(-T.LATERAL * (0.6 + 0.8 * tech) * dt));
    ball.pos.x += mz * pull;
    ball.pos.z -= mx * pull;
  }
  rx = ball.pos.x - owner.pos.x;
  rz = ball.pos.z - owner.pos.z;
  along = rx * mx + rz * mz;
  lat = rx * -mz + rz * mx;
  if (Math.hypot(rx, rz) > T.LOSE) {
    ball.touchOwner = null;
    return 'lost';
  }
  const closing = ball.vel.x * mx + ball.vel.z * mz < sp + 0.05;
  if (along <= T.SPOT && closing) return kick();
  return null;

  function kick() {
    const fast = smooth(T.JOG, T.SPRINT, sp);
    let gap = (T.GAP_JOG + (T.GAP_SPRINT - T.GAP_JOG) * fast) * (1 + T.TECH_GAP * (1 - 2 * tech));
    const heavy = fast > 0.5 && rnd() < T.HEAVY_P * fast * (1 - tech);
    if (heavy) gap += T.HEAVY_GAP;
    if (ball.touchPush > 0) gap = Math.max(gap, ball.touchPush); // the first touch of a pass (firstTouch.js)
    ball.touchPush = 0;
    // the room to the line he runs at
    const toX = mx > 0.05 ? (halfLen - ball.pos.x) / mx : mx < -0.05 ? (-halfLen - ball.pos.x) / mx : Infinity;
    const toZ = mz > 0.05 ? (halfWid - ball.pos.z) / mz : mz < -0.05 ? (-halfWid - ball.pos.z) / mz : Infinity;
    gap = Math.max(0.12, Math.min(gap, Math.max(0, Math.min(toX, toZ)) * T.LINE_ROOM));
    const push = Math.sqrt(2 * (friction * sp + coulomb) * gap);
    const off = (rnd() - 0.5) * 2 * T.WOBBLE * fast * (1 - 0.8 * tech);
    const c = Math.cos(off);
    const s = Math.sin(off);
    ball.vel.x = (mx * c + mz * s) * (sp + push);
    ball.vel.z = (mz * c - mx * s) * (sp + push);
    ball.touchSeq = ((ball.touchSeq || 0) + 1) % 100000;
    ball.touchHeavy = heavy;
    return 'touch';
  }
}
