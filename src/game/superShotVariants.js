// SUPER STRZAŁ variants — the red super shot does not always look the same (superShot.js picks one per shot,
// never the same twice in a row while there is a choice):
//
//   classic  — the original: side-on wind-up and the strike off the grass (superShot.js itself).
//   juggle   — ATOMOWE UDERZENIE: two keepy-ups, the second one high; he leaps a few metres and meets the
//              falling ball at the top of the jump with an "atomic" volley (extra shock rings, bigger flash).
//   one2     — KLEPKA Z WOLEJA: a ground pass to the nearest team-mate (brought in a few metres to the side),
//              who chips it straight back first time; he runs onto it and volleys it from the air.
//
// Everything here runs in real time while the world sits in WINDUP_TIME_SCALE slow motion (like the classic
// wind-up): the ball, the shooter (and the team-mate) are placed kinematically in preUpdate, before the engine
// step, so the state snapshot the renderer gets already has them. The pose overrides also pin the minifigs'
// root to those positions (the renderer's position smoothing runs at the slowed clock). The jump height rides
// on player.airY (the engine zeroes pos.y every step). After the strike the shot is the classic one: the same
// freeze-frame, ball flight, scripted keeper and goal (superShot.js _launch with the ball's real position).
import * as THREE from 'three';
import { PITCH } from './constants.js';
import { yawFromDir } from './ai.js';

const HL = PITCH.HALF_LENGTH;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOut = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
/** 0 -> 1 -> 0 over [a, b]. */
const bump = (t, a, b) => Math.sin(Math.PI * clamp((t - a) / (b - a), 0, 1));
const UP = new THREE.Vector3(0, 1, 0);
const GOLD = new THREE.Color('#ffd76a');
const ORANGE = new THREE.Color('#ff8a1f');

export const VARIANT_TUNING = Object.freeze({
  // juggle (real seconds from the start of the sequence)
  J_HOP1: 0.6, // first keepy-up: up to ~1.8 m, back down to the knee
  J_TAKEOFF: 1.3,
  J_STRIKE: 1.9,
  J_JUMP: 2.7, // feet off the grass at the top of the leap
  J_BALL_TOP: 6.0, // the second touch sends it this high
  J_FWD: 1.2, // he leaps this far towards goal
  // one-two
  O_PASS_AT: 0.22,
  O_PASS_SEC: 0.5, // ground pass to the team-mate
  O_CHIP_SEC: 1.0, // his first-time chip back
  O_CHIP_TOP: 2.6, // arc height over the straight line
  O_SIDE: 7, // the team-mate stands this far to the side...
  O_AHEAD: 1.5, // ...and this far ahead
  O_RUN: 3.2, // the shooter runs this far onto the return
  O_MIN_GOAL_DIST: 8, // not when he is already almost on the goal line
});
const V = VARIANT_TUNING;

/** Unit direction from (x, z) to the aimed spot on the goal line. */
function goalDir(ss, x, z) {
  const fx = ss.GX - x;
  const fz = (ss.target?.z ?? 0) - z;
  const l = Math.hypot(fx, fz) || 1;
  return { x: fx / l, z: fz / l };
}

function findMate(ss) {
  const s = ss.shooter;
  let best = null;
  let bestD = Infinity;
  for (const p of ss.engine.players) {
    if (p === s || p.team !== s.team || p.isGK || p.sentOff || p.hidden || p.aerial) continue;
    const d = Math.hypot(p.pos.x - s.pos.x, p.pos.z - s.pos.z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** Which look this super shot gets (red only; never the same twice in a row while there is a choice). */
export function pickVariant(ss) {
  const s = ss.shooter;
  const list = ['classic', 'juggle'];
  if ((HL - ss.D * s.pos.x) > V.O_MIN_GOAL_DIST && findMate(ss)) list.push('one2');
  if (ss._forcedVariant && list.includes(ss._forcedVariant)) return ss._forcedVariant;
  const fresh = list.filter((k) => k !== ss._lastVariant);
  const pool = fresh.length ? fresh : list;
  const k = pool[Math.floor(Math.random() * pool.length)];
  ss._lastVariant = k;
  return k;
}

/** Real seconds from the fire press to the strike (charge-up sound length). */
export function variantDuration(kind) {
  if (kind === 'juggle') return V.J_STRIKE;
  if (kind === 'one2') return V.O_PASS_AT + V.O_PASS_SEC + V.O_CHIP_SEC;
  return 0;
}

/** Called from SuperShot._fire once the variant is picked (not for 'classic'). */
export function startVariant(ss) {
  const s = ss.shooter;
  const e = ss.engine;
  const b = e.ball;
  const kind = ss.variant;
  const f = goalDir(ss, s.pos.x, s.pos.z);
  const st = {
    kind,
    f,
    p0: { x: s.pos.x, z: s.pos.z },
    launched: false,
    fall: 0,
    apexY: 0,
    sounds: 0,
  };
  ss._var = st;
  // the ball leaves his feet: free (no pickups, no keeper) and placed by us until the strike
  s.hasBall = false;
  s.airY = 0;
  b.ownerId = null;
  b.superShot = true;
  b.pickupCooldown = 9;
  b.vel.x = 0;
  b.vel.y = 0;
  b.vel.z = 0;
  ss.t = 0;

  if (kind === 'juggle') {
    ss.phase = 'juggle';
    st.foot = { x: s.pos.x + f.x * 0.55, z: s.pos.z + f.z * 0.55 };
    st.land = { x: s.pos.x + f.x * V.J_FWD, z: s.pos.z + f.z * V.J_FWD };
    st.strike = { x: st.land.x + f.x * 0.55, y: V.J_JUMP + 0.85, z: st.land.z + f.z * 0.55 };
    ss.hud.theme?.({ word: 'Atomowe uderzenie!' });
  } else {
    ss.phase = 'one2';
    const mate = findMate(ss);
    st.mate = mate;
    // a few metres to the side (towards the middle of the pitch) and a little ahead
    const nx = -f.z;
    const nz = f.x;
    const sign = Math.abs(s.pos.z + nz * V.O_SIDE) <= Math.abs(s.pos.z - nz * V.O_SIDE) ? 1 : -1;
    const D = ss.D;
    const mx = s.pos.x + nx * sign * V.O_SIDE + f.x * V.O_AHEAD;
    const mz = s.pos.z + nz * sign * V.O_SIDE + f.z * V.O_AHEAD;
    st.M = {
      x: D * Math.min(D * mx, HL - 3),
      z: clamp(mz, -PITCH.HALF_WIDTH + 1.5, PITCH.HALF_WIDTH - 1.5),
    };
    const run = clamp(HL - D * s.pos.x - 5, 0, V.O_RUN);
    st.Vp = { x: s.pos.x + f.x * run, z: s.pos.z + f.z * run };
    const fm = { x: st.M.x - s.pos.x, z: st.M.z - s.pos.z };
    const ml = Math.hypot(fm.x, fm.z) || 1;
    fm.x /= ml;
    fm.z /= ml;
    st.fm = fm;
    st.foot = { x: s.pos.x + fm.x * 0.55, z: s.pos.z + fm.z * 0.55 };
    st.mateFoot = { x: st.M.x - fm.x * 0.55, z: st.M.z - fm.z * 0.55 };
    const fv = goalDir(ss, st.Vp.x, st.Vp.z);
    st.volley = { x: st.Vp.x + fv.x * 0.6, y: 1.0, z: st.Vp.z + fv.z * 0.6 };
    if (mate) {
      mate.scripted = true;
      mate.pos.x = st.M.x;
      mate.pos.z = st.M.z;
      mate.vel.x = 0;
      mate.vel.z = 0;
      mate.speed = 0;
      mate.animState = 'idle';
      mate.yaw = yawFromDir(s.pos.x - mate.pos.x, s.pos.z - mate.pos.z, mate.yaw);
      const mv = ss.world.playerById?.get(mate.id) || null;
      st.mateVisual = mv;
      if (mv) {
        if (ss._hidden) {
          const i = ss._hidden.indexOf(mv);
          if (i >= 0) ss._hidden.splice(i, 1);
        }
        mv.root.visible = true;
        st.matePose = (vv) => poseMate(ss, vv);
        mv.poseOverride = st.matePose;
      }
    }
    ss.hud.theme?.({ word: 'Klepka z woleja!' });
  }
  placeActors(ss);
}

/** Ball / shooter / team-mate positions for the current real time ss.t (before the engine step). */
function placeActors(ss) {
  const st = ss._var;
  const s = ss.shooter;
  const b = ss.engine.ball;
  const t = ss.t;
  let bx;
  let by;
  let bz;
  if (st.kind === 'juggle') {
    if (t < V.J_HOP1) {
      const u = t / V.J_HOP1;
      bx = st.foot.x;
      bz = st.foot.z;
      by = lerp(0.22, 0.65, u) + 4 * 1.3 * u * (1 - u);
    } else {
      const u = clamp((t - V.J_HOP1) / (V.J_STRIKE - V.J_HOP1), 0, 1);
      const A = V.J_BALL_TOP - (0.65 + st.strike.y) / 2;
      bx = lerp(st.foot.x, st.strike.x, u);
      bz = lerp(st.foot.z, st.strike.z, u);
      by = lerp(0.65, st.strike.y, u) + 4 * A * u * (1 - u);
    }
    const k = clamp((t - V.J_TAKEOFF) / (V.J_STRIKE - V.J_TAKEOFF), 0, 1);
    s.pos.x = lerp(st.p0.x, st.land.x, easeOut(k));
    s.pos.z = lerp(st.p0.z, st.land.z, easeOut(k));
    s.airY = t < V.J_TAKEOFF ? 0 : V.J_JUMP * Math.sin(k * Math.PI * 0.5);
    st.apexY = s.airY;
    s.yaw = yawFromDir(ss.GX - s.pos.x, ss.target.z - s.pos.z, s.yaw);
  } else {
    const t1 = V.O_PASS_AT;
    const t2 = t1 + V.O_PASS_SEC;
    const t3 = t2 + V.O_CHIP_SEC;
    if (t < t1) {
      bx = st.foot.x;
      bz = st.foot.z;
      by = 0.22;
    } else if (t < t2) {
      const u = (t - t1) / V.O_PASS_SEC;
      bx = lerp(st.foot.x, st.mateFoot.x, u);
      bz = lerp(st.foot.z, st.mateFoot.z, u);
      by = 0.22;
    } else {
      const u = clamp((t - t2) / V.O_CHIP_SEC, 0, 1);
      bx = lerp(st.mateFoot.x, st.volley.x, u);
      bz = lerp(st.mateFoot.z, st.volley.z, u);
      by = lerp(0.22, st.volley.y, u) + 4 * V.O_CHIP_TOP * u * (1 - u);
    }
    const k = easeInOut((t - (t1 + 0.12)) / (t3 - 0.14 - (t1 + 0.12)));
    s.pos.x = lerp(st.p0.x, st.Vp.x, k);
    s.pos.z = lerp(st.p0.z, st.Vp.z, k);
    s.yaw =
      t < t1 + 0.16
        ? yawFromDir(st.M.x - s.pos.x, st.M.z - s.pos.z, s.yaw)
        : yawFromDir(ss.GX - s.pos.x, ss.target.z - s.pos.z, s.yaw);
    const m = st.mate;
    if (m) {
      m.pos.x = st.M.x;
      m.pos.z = st.M.z;
      m.vel.x = 0;
      m.vel.z = 0;
      const lookX = t < t2 - 0.1 ? b.pos.x : st.volley.x;
      const lookZ = t < t2 - 0.1 ? b.pos.z : st.volley.z;
      m.yaw = yawFromDir(lookX - m.pos.x, lookZ - m.pos.z, m.yaw);
    }
  }
  s.vel.x = 0;
  s.vel.z = 0;
  s.speed = 0;
  s.stealImmuneTimer = 9;
  // ball velocity = the scripted path's (spin / trail look right; the slowed engine barely moves it)
  const rd = Math.max(ss._realDt || 1 / 60, 1 / 240);
  if (st.last) {
    b.vel.x = (bx - st.last.x) / rd;
    b.vel.y = (by - st.last.y) / rd;
    b.vel.z = (bz - st.last.z) / rd;
  }
  st.last = { x: bx, y: by, z: bz };
  b.pos.x = bx;
  b.pos.y = by;
  b.pos.z = bz;
  b.ownerId = null;
}

/** One real-time frame of a variant's own phase (preUpdate). Fires the shot when the ball is met. */
export function stepVariant(ss) {
  const st = ss._var;
  if (!st || st.launched) return;
  const t = ss.t;
  const audio = ss.matchAudio;
  const s = ss.shooter;
  if (st.kind === 'juggle') {
    const strikeAt = V.J_STRIKE;
    if (st.sounds === 0) {
      st.sounds = 1;
      audio?.playKick?.(0.22);
    } else if (st.sounds === 1 && t >= V.J_HOP1) {
      st.sounds = 2;
      audio?.playKick?.(0.42);
      ss.sfx.whoosh(0.9, { from: 400, to: 2600, vol: 0.16 });
    } else if (st.sounds === 2 && t >= V.J_TAKEOFF - 0.05) {
      st.sounds = 3;
      ss.sfx.whoosh(0.7, { from: 260, to: 1800, vol: 0.22 });
      ss.fx.ring(ss._v.set(s.pos.x, 0.06, s.pos.z), UP, { from: 0.3, to: 3.2, dur: 0.5, color: GOLD });
      ss.fx.shake(0.12);
    }
    ss.fx.setGather(smooth(V.J_TAKEOFF - 0.2, strikeAt, t), ss._ballPos());
    if (t >= strikeAt) launch(ss, true);
    else placeActors(ss);
  } else {
    const t2 = V.O_PASS_AT + V.O_PASS_SEC;
    const strikeAt = t2 + V.O_CHIP_SEC;
    if (st.sounds === 0 && t >= V.O_PASS_AT) {
      st.sounds = 1;
      audio?.playPass?.('pass', 0.36);
    } else if (st.sounds === 1 && t >= t2) {
      st.sounds = 2;
      audio?.playPass?.('lob', 0.42);
      ss.sfx.whoosh(1.0, { from: 500, to: 2200, vol: 0.14 });
    }
    ss.fx.setGather(smooth(strikeAt - 0.45, strikeAt, t), ss._ballPos());
    if (t >= strikeAt) launch(ss, false);
    else placeActors(ss);
  }
}

function launch(ss, atomic) {
  const st = ss._var;
  st.launched = true;
  const b = ss.engine.ball;
  const from = { x: st.last?.x ?? b.pos.x, y: st.last?.y ?? b.pos.y, z: st.last?.z ?? b.pos.z };
  ss._launch(from);
  ss.phase = 'freeze';
  ss.t = 0;
  if (!atomic) return;
  // ATOMOWE UDERZENIE: a shock wave in the air round the ball and a wide one on the grass under him
  const dir = ss._v2.set(b.vel.x, b.vel.y, b.vel.z).normalize();
  ss.fx.ring(ss._ballPos(), dir, { from: 0.5, to: 9, dur: 0.9, color: GOLD, delay: 0.05 });
  ss.fx.ring(ss._v.set(ss.shooter.pos.x, 0.06, ss.shooter.pos.z), UP, { from: 1, to: 15, dur: 1.15, color: ORANGE, delay: 0.1 });
  ss.fx.shake(0.95);
  ss.world.postfx?.pulse('flash', 1.9);
  ss.sfx.whoosh(1.8, { from: 120, to: 900, vol: 0.4, delay: 0.05 });
  ss.engine.rumble?.({ duration: 800, strong: 1, weak: 1 });
}

/** During the ball flight: the juggler comes back down to earth. */
export function variantFlight(ss, d) {
  const st = ss._var;
  const s = ss.shooter;
  if (!st || st.kind !== 'juggle' || !s || !(s.airY > 0)) return;
  st.fall += d;
  const k = st.fall / 0.75;
  s.airY = k >= 1 ? 0 : st.apexY * (1 - k * k);
}

/** Limb pose of the shooter in a variant's own phases (null: superShot.js's own pose for this phase). */
export function poseVariant(ss) {
  const st = ss._var;
  const ph = ss.phase;
  if (!st || (ph !== 'juggle' && ph !== 'one2')) return null;
  const t = ss.t;
  const o = { legR: 0, legL: 0, armL: -0.3, armR: -0.3, spreadL: 0.35, spreadR: -0.35, twist: 0, pitch: 0, roll: 0, lift: 0 };
  if (st.kind === 'juggle') {
    // two flicks of the right foot, a crouch, the leap with knees up, the cocked leg, the volley
    o.legR = -0.6 * bump(t, 0, 0.16) - 1.0 * bump(t, V.J_HOP1 - 0.06, V.J_HOP1 + 0.14);
    o.pitch = 0.08 * bump(t, 0, 0.2) - 0.1 * bump(t, V.J_HOP1 - 0.05, V.J_HOP1 + 0.2);
    const crouch = bump(t, 0.85, V.J_TAKEOFF + 0.06);
    o.lift = -0.16 * crouch;
    o.pitch += 0.28 * crouch;
    o.armL = lerp(o.armL, 0.9, crouch);
    o.armR = lerp(o.armR, 0.9, crouch);
    const air = smooth(V.J_TAKEOFF - 0.04, V.J_TAKEOFF + 0.12, t);
    const cock = smooth(V.J_STRIKE - 0.36, V.J_STRIKE - 0.08, t);
    const hit = smooth(V.J_STRIKE - 0.08, V.J_STRIKE, t);
    if (air > 0) {
      o.legL = lerp(o.legL, -1.0, air);
      o.legR = lerp(o.legR, 0.5, air);
      o.armL = lerp(o.armL, -2.3, air);
      o.armR = lerp(o.armR, -2.1, air);
      o.spreadL = lerp(0.35, 0.6, air);
      o.spreadR = lerp(-0.35, -0.6, air);
    }
    if (cock > 0) {
      o.legR = lerp(o.legR, 1.7, cock);
      o.legL = lerp(o.legL, -0.4, cock);
      o.armL = lerp(o.armL, -1.6, cock);
      o.armR = lerp(o.armR, 0.95, cock);
      o.spreadL = lerp(o.spreadL, 0.9, cock);
      o.spreadR = lerp(o.spreadR, -0.8, cock);
      o.twist = 0.65 * cock + Math.sin(ss.fx.time * 70) * 0.02 * cock;
      o.pitch = lerp(o.pitch, -0.35, cock);
    }
    if (hit > 0) {
      const h = hit * hit;
      o.legR = lerp(o.legR, -1.7, h);
      o.legL = lerp(o.legL, 0.25, h);
      o.armL = lerp(o.armL, 0.7, h);
      o.armR = lerp(o.armR, -1.5, h);
      o.twist = lerp(o.twist, -0.45, h);
      o.pitch = lerp(o.pitch, 0.32, h);
    }
    return o;
  }
  // one-two: the pass, the run onto the return, the volley
  const t1 = V.O_PASS_AT;
  const t3 = t1 + V.O_PASS_SEC + V.O_CHIP_SEC;
  o.legR = 0.9 * smooth(0, t1 - 0.04, t) - 1.6 * smooth(t1 - 0.04, t1 + 0.06, t) * (1 - smooth(t1 + 0.1, t1 + 0.3, t));
  const run = smooth(t1 + 0.12, t1 + 0.3, t) * (1 - smooth(t3 - 0.34, t3 - 0.2, t));
  if (run > 0) {
    const ph2 = (t - t1) * 19;
    o.legR = lerp(o.legR, 0.95 * Math.sin(ph2), run);
    o.legL = lerp(o.legL, -0.95 * Math.sin(ph2), run);
    o.armL = lerp(o.armL, 0.75 * Math.sin(ph2), run);
    o.armR = lerp(o.armR, -0.75 * Math.sin(ph2), run);
    o.pitch = lerp(o.pitch, 0.16, run);
    o.lift = 0.06 * Math.abs(Math.sin(ph2)) * run;
  }
  const cock = smooth(t3 - 0.3, t3 - 0.12, t);
  const hit = smooth(t3 - 0.12, t3, t);
  if (cock > 0) {
    o.legR = lerp(o.legR, 1.55, cock);
    o.legL = lerp(o.legL, -0.15, cock);
    o.armL = lerp(o.armL, -1.6, cock);
    o.armR = lerp(o.armR, 0.95, cock);
    o.spreadL = lerp(o.spreadL, 0.85, cock);
    o.spreadR = lerp(o.spreadR, -0.75, cock);
    o.twist = 0.6 * cock;
    o.pitch = lerp(o.pitch, -0.25, cock);
    o.lift = lerp(o.lift, 0.22, cock); // springs off the grass into the volley
  }
  if (hit > 0) {
    const h = hit * hit;
    o.legR = lerp(o.legR, -1.8, h);
    o.legL = lerp(o.legL, 0.25, h);
    o.armL = lerp(o.armL, 0.7, h);
    o.armR = lerp(o.armR, -1.5, h);
    o.twist = lerp(o.twist, -0.45, h);
    o.pitch = lerp(o.pitch, 0.3, h);
    o.lift = lerp(o.lift, 0.3, h);
  }
  return o;
}

/** The team-mate's limbs: waits, takes the pass and chips it back first time, then watches. */
function poseMate(ss, v) {
  const st = ss._var;
  const m = st?.mate;
  if (!m) return;
  const t = ss.phase === 'one2' ? ss.t : 9;
  const t2 = V.O_PASS_AT + V.O_PASS_SEC;
  const o = { legR: 0, legL: 0, armL: -0.15, armR: -0.15, spreadL: 0.15, spreadR: -0.15, twist: 0, pitch: 0, roll: 0, lift: 0 };
  const cock = smooth(t2 - 0.2, t2 - 0.03, t);
  const hit = smooth(t2 - 0.03, t2 + 0.07, t);
  const rest = smooth(t2 + 0.2, t2 + 0.6, t);
  o.legR = (1.1 * cock - 2.3 * hit) * (1 - rest) + 0 * rest;
  o.armL = -0.15 - 0.8 * cock * (1 - rest);
  o.spreadL = 0.15 + 0.5 * cock * (1 - rest);
  o.spreadR = -0.15 - 0.4 * cock * (1 - rest);
  o.pitch = -0.2 * hit * (1 - rest); // leaning back under it: a chip, not a drive
  applyLimbs(v, o);
  // face where he is looking in real time; pin the root (the renderer's smoothing runs slowed)
  v.curYaw += wrapAngle(m.yaw - v.curYaw) * (1 - Math.exp(-14 * (ss._realDt || 1 / 60)));
  v.yawGroup.rotation.y = v.curYaw;
  v.root.position.set(m.pos.x, 0, m.pos.z);
  if (v.controlRingGroup) v.controlRingGroup.visible = false;
}

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/** Same channels as SuperShot._poseShooter writes. */
export function applyLimbs(v, o) {
  const sign = v.limbSwingSign || 1;
  v.curLegL = o.legL;
  v.curLegR = o.legR;
  v.curArmL = o.armL;
  v.curArmR = o.armR;
  v.curArmSpreadL = o.spreadL;
  v.curArmSpreadR = o.spreadR;
  v.curBodyPitch = o.pitch;
  v.curBodyRoll = o.roll;
  v.curBodyY = o.lift;
  if (v.nodes.legL) v.nodes.legL.rotation.x = o.legL * sign;
  if (v.nodes.legR) v.nodes.legR.rotation.x = o.legR * sign;
  if (v.nodes.armL) {
    v.nodes.armL.rotation.x = o.armL * sign;
    v.nodes.armL.rotation.z = o.spreadL * sign;
  }
  if (v.nodes.armR) {
    v.nodes.armR.rotation.x = o.armR * sign;
    v.nodes.armR.rotation.z = o.spreadR * sign;
  }
  v.bodyPivot.rotation.x = o.pitch;
  v.bodyPivot.rotation.z = o.roll;
  v.bodyPivot.rotation.y = o.twist;
  v.bodyPivot.position.y = o.lift;
}

/**
 * Camera for a variant's own phases (and the juggle's freeze-frame up in the air). Returns false when
 * superShot.js's own camera should run.
 */
export function cameraVariant(ss, pos, look) {
  const st = ss._var;
  const ph = ss.phase;
  if (!st) return false;
  const s = ss.shooter;
  const fx = ss.fx;
  const pf = ss.world.postfx;
  const L = ss.camSide || { x: 0, z: -1 };
  const f = goalDir(ss, s.pos.x, s.pos.z);
  const b = ss._ballPos();
  const t = ss.t;
  if (st.kind === 'juggle' && (ph === 'juggle' || ph === 'freeze')) {
    const ay = s.airY || 0;
    if (ph === 'freeze') {
      // punch-in on the strike, up in the air, looking slightly up at him
      pos.set(s.pos.x + L.x * 5.4 + f.x * 1.3, ay + 0.6, s.pos.z + L.z * 5.4 + f.z * 1.3);
      look.set(s.pos.x + f.x * 0.7, ay + 1.15, s.pos.z + f.z * 0.7);
      fx.setCamera(pos, look, 32, 0.08 * (L.z * ss.D < 0 ? 1 : -1));
      pf?.setFocus(ss.shooterVisual?.root || look, 0.85);
      return true;
    }
    // side-on, wide enough for the keepy-ups, then rising with the leap and the ball
    const rise = smooth(V.J_HOP1, V.J_STRIKE, t);
    const midY = clamp((b.y + ay + 1.0) * 0.5, 1.1, 4.6);
    const dist = lerp(6.6, 9.4, smooth(0.5, V.J_TAKEOFF, t)) - 1.6 * smooth(V.J_TAKEOFF + 0.2, V.J_STRIKE, t);
    pos.set(s.pos.x + L.x * dist + f.x * 1.1, lerp(1.35, 2.2 + ay * 0.55, rise), s.pos.z + L.z * dist + f.z * 1.1);
    look.set(s.pos.x + f.x * 0.6, midY, s.pos.z + f.z * 0.6);
    fx.setCamera(pos, look, lerp(42, 48, rise), 0);
    pf?.setFocus(ss.shooterVisual?.root || look, 0.7);
    return true;
  }
  if (st.kind === 'one2' && ph === 'freeze') {
    // the volley's freeze-frame: a step further out and lower than the classic one, the ball is up at his hip
    pos.set(s.pos.x + L.x * 7 + f.x * 1.8, 1.05, s.pos.z + L.z * 7 + f.z * 1.8);
    look.set(s.pos.x + f.x * 0.9, 1.05, s.pos.z + f.z * 0.9);
    fx.setCamera(pos, look, 34, 0.07 * (L.z * ss.D < 0 ? 1 : -1));
    pf?.setFocus(ss.shooterVisual?.root || look, 0.85);
    return true;
  }
  if (st.kind === 'one2' && ph === 'one2') {
    const t3 = V.O_PASS_AT + V.O_PASS_SEC + V.O_CHIP_SEC;
    // high and wide behind the play: both men and the ball's trip out and back...
    const mx = (st.p0.x + st.M.x + st.Vp.x) / 3;
    const mz = (st.p0.z + st.M.z + st.Vp.z) / 3;
    const f0 = st.f;
    const wx = mx - f0.x * 9 + L.x * 5.5;
    const wz = mz - f0.z * 9 + L.z * 5.5;
    // ...then down into the side-on profile of the volley
    const k = easeInOut(smooth(t3 - 0.6, t3 - 0.05, t));
    const sx = s.pos.x + L.x * 6.2 + f.x * 1.2;
    const sz = s.pos.z + L.z * 6.2 + f.z * 1.2;
    pos.set(lerp(wx, sx, k), lerp(5.4, 1.45, k), lerp(wz, sz, k));
    look.set(lerp(mx + f0.x * 3, s.pos.x + f.x * 0.75, k), lerp(0.9, 1.2, k), lerp(mz + f0.z * 3, s.pos.z + f.z * 0.75, k));
    fx.setCamera(pos, look, lerp(50, 40, k), 0);
    pf?.setFocus(k > 0.5 ? ss.shooterVisual?.root || look : b, 0.6);
    return true;
  }
  return false;
}

/** The cut to the goal camera / cancel / reset: everybody back on the grass, the team-mate back to the AI. */
export function releaseVariant(ss) {
  const st = ss._var;
  if (ss.shooter) ss.shooter.airY = 0;
  if (!st) return;
  if (st.mate) {
    st.mate.scripted = false;
    const mv = st.mateVisual;
    if (mv && mv.poseOverride === st.matePose) mv.poseOverride = null;
    if (mv) mv.bodyPivot.rotation.y = 0;
    st.mate = null;
  }
}
