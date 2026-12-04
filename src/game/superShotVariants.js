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
// The geometry, the timings and the limb poses are superShotPaths.js (shared with the online server/client).
//
// The juggle's timing QTE (game/superQte.js): the variant runs on atomClock(t) — it slows down once he is in
// the air and hangs at the top of the leap — and a ring closes on the sweet spot (the top). The volley goes
// off at the shoot press (or LATE_SEC after the sweet spot: 'late'); the grade sets the outcome: perfect =
// "Nie do obrony!" with extra rings, good = as before, early / late = a P_GOAL chance, else the post / the
// bar / the keeper's save (superShot.js _atomMissStep). ss._autoAtom / ss._forcedAtomOut: debug hooks.
import * as THREE from 'three';
import { yawFromDir } from './ai.js';
import {
  VARIANT_TUNING,
  VARIANT_WORDS,
  goalDirXZ,
  findVariantMate,
  variantKinds,
  pickFrom,
  variantDuration,
  variantGeometry,
  variantFrame,
  variantFallY,
  variantShooterLimbs,
  variantMateLimbs,
  smooth,
  easeInOut,
} from './superShotPaths.js';
import { ATOM_QTE, ATOM_OPEN, ATOM_SWEET, ATOM_END, atomClock, atomGrade, atomOutcome, atomRing, woodworkTarget } from './superQte.js';
import { mergeAtom } from './superShotRisk.js';
import { t } from '../i18n.js';

export { VARIANT_TUNING, variantDuration };

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const UP = new THREE.Vector3(0, 1, 0);
const GOLD = new THREE.Color('#ffd76a');
const ORANGE = new THREE.Color('#ff8a1f');
const WHITE = new THREE.Color('#ffffff');
const V = VARIANT_TUNING;

/** Unit direction from (x, z) to the aimed spot on the goal line. */
function goalDir(ss, x, z) {
  return goalDirXZ(ss.GX, ss.target?.z ?? 0, x, z);
}

/** Which look this super shot gets (red only; never the same twice in a row while there is a choice). */
export function pickVariant(ss) {
  const list = variantKinds(ss.engine.players, ss.shooter, ss.D);
  if (ss._forcedVariant && list.includes(ss._forcedVariant)) return ss._forcedVariant;
  const k = pickFrom(list, ss._lastVariant);
  ss._lastVariant = k;
  return k;
}

/** Called from SuperShot._fire once the variant is picked (not for 'classic'). */
export function startVariant(ss) {
  const s = ss.shooter;
  const e = ss.engine;
  const b = e.ball;
  const kind = ss.variant;
  const mate = kind === 'one2' ? findVariantMate(e.players, s) : null;
  const st = {
    ...variantGeometry(kind, s.pos, ss.GX, ss.target?.z ?? 0, ss.D, mate),
    launched: false,
    fall: 0,
    apexY: 0,
    sounds: 0,
    vt: 0,
    // the timing QTE (the human's atomic volley only; the rival's super shot is always the classic one)
    atom: kind === 'juggle' && ss.qteHud ? { shown: false, grade: null, outcome: null, autoFired: false, ring: null } : null,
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
  ss.phase = kind;

  if (kind === 'one2' && mate) {
    st.mate = mate;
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
  ss.hud.theme?.({ word: t(VARIANT_WORDS[kind]) });
  placeActors(ss);
}

/** Ball / shooter / team-mate positions for the current real time ss.t (before the engine step). */
function placeActors(ss) {
  const st = ss._var;
  const s = ss.shooter;
  const b = ss.engine.ball;
  st.vt = st.atom ? atomClock(ss.t) : ss.t;
  const fr = variantFrame(st, st.vt, ss.GX, ss.target?.z ?? 0);
  s.pos.x = fr.shooter.x;
  s.pos.z = fr.shooter.z;
  if (st.kind === 'juggle') {
    s.airY = fr.shooter.airY;
    st.apexY = s.airY;
  }
  s.yaw = yawFromDir(fr.shooter.face.x, fr.shooter.face.z, s.yaw);
  const m = st.mate;
  if (m && fr.mate) {
    m.pos.x = fr.mate.x;
    m.pos.z = fr.mate.z;
    m.vel.x = 0;
    m.vel.z = 0;
    m.yaw = yawFromDir(fr.mate.face.x, fr.mate.face.z, m.yaw);
  }
  s.vel.x = 0;
  s.vel.z = 0;
  s.speed = 0;
  s.stealImmuneTimer = 9;
  // ball velocity = the scripted path's (spin / trail look right; the slowed engine barely moves it)
  const { x: bx, y: by, z: bz } = fr.ball;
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
export function stepVariant(ss, acts = null) {
  const st = ss._var;
  if (!st || st.launched) return;
  const t = st.atom ? atomClock(ss.t) : ss.t; // the variant clock (the atomic volley hangs at the top)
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
    if (st.atom) {
      if (atomStep(ss, st, acts)) launch(ss, true);
      else placeActors(ss);
    } else if (t >= strikeAt) launch(ss, true);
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

/** The ring (real time ss.t of the juggle): true when the volley goes off in this frame. */
function atomStep(ss, st, acts) {
  const q = st.atom;
  const rt = ss.t;
  const e = ss.engine;
  if (!q.shown && rt >= ATOM_OPEN) {
    q.shown = true;
    const info = e.getGamepadInfo?.();
    ss.qteHud?.showRing(e.input.lastInputSource || 'keyboard', Boolean(info?.isPlayStation));
    ss.sfx.setHeartbeat?.(true);
    ss.sfx.setMuffle?.(0.8, 0.1);
    e.rumble?.({ duration: 140, strong: 0.2, weak: 0.45 });
  }
  if (!q.shown) return false;
  q.ring = atomRing(rt);
  let pressed = Boolean(acts?.shootPressed) && rt >= ATOM_OPEN + ATOM_QTE.ARM;
  if (ss._autoAtom != null && !q.autoFired && rt >= ATOM_SWEET + ss._autoAtom) {
    q.autoFired = true;
    pressed = true;
  }
  if (!pressed && rt < ATOM_END) return false;
  q.grade = atomGrade(pressed ? rt - ATOM_SWEET : null);
  // on top of the aim's outcome (superShotRisk.js; ss._risk null for the LEGENDA: the timing alone)
  q.outcome = ss._forcedAtomOut || mergeAtom(ss._risk, q.grade, atomOutcome(q.grade));
  ss._atomGrade = q.grade;
  ss._atomOut = q.outcome;
  ss.qteHud?.hideRing();
  ss.qteHud?.grade(q.grade);
  ss.sfx.setHeartbeat?.(false);
  ss.sfx.setMuffle?.(0.3, 0.06);
  // the volley meets the ball where it is now (a late one: lower, dropping past his boot)
  placeActors(ss);
  return true;
}

function launch(ss, atomic) {
  const st = ss._var;
  st.launched = true;
  const b = ss.engine.ball;
  const from = { x: st.last?.x ?? b.pos.x, y: st.last?.y ?? b.pos.y, z: st.last?.z ?? b.pos.z };
  const q = st.atom;
  // a mistimed volley sent at the woodwork: the post / bar on the aimed side
  if (q && (q.outcome === 'post' || q.outcome === 'bar')) ss.target = woodworkTarget(q.outcome, ss.target);
  ss._launch(from);
  ss.phase = 'freeze';
  ss.t = 0;
  if (!atomic) return;
  // ATOMOWE UDERZENIE: a shock wave in the air round the ball and a wide one on the grass under him
  // (timed: perfect = a bigger bang and one more ring, early / late = a smaller one)
  const g = q?.grade || 'good';
  const k = g === 'perfect' ? 1.3 : g === 'good' ? 1 : 0.7;
  const dir = ss._v2.set(b.vel.x, b.vel.y, b.vel.z).normalize();
  ss.fx.ring(ss._ballPos(), dir, { from: 0.5, to: 9 * k, dur: 0.9, color: GOLD, delay: 0.05 });
  ss.fx.ring(ss._v.set(ss.shooter.pos.x, 0.06, ss.shooter.pos.z), UP, { from: 1, to: 15 * k, dur: 1.15, color: ORANGE, delay: 0.1 });
  if (g === 'perfect') {
    ss.fx.ring(ss._ballPos(), dir, { from: 0.3, to: 13, dur: 1.1, color: WHITE, delay: 0.18 });
    ss.fx.setIgnite(1.4);
    ss.hud.speedLines(1);
    ss.qteHud?.banner(t('Nie do obrony!'), 'gold');
  }
  ss.fx.shake(0.95 * k);
  ss.world.postfx?.pulse('flash', 1.9 * k);
  ss.sfx.whoosh(1.8, { from: 120, to: 900, vol: 0.4 * Math.min(1, k), delay: 0.05 });
  ss.engine.rumble?.({ duration: Math.round(800 * k), strong: Math.min(1, k), weak: 1 });
}

/** During the ball flight: the juggler comes back down to earth. */
export function variantFlight(ss, d) {
  const st = ss._var;
  const s = ss.shooter;
  if (!st || st.kind !== 'juggle' || !s || !(s.airY > 0)) return;
  st.fall += d;
  s.airY = variantFallY(st.apexY, st.fall);
}

/** Limb pose of the shooter in a variant's own phases (null: superShot.js's own pose for this phase). */
export function poseVariant(ss) {
  const st = ss._var;
  const ph = ss.phase;
  if (!st || (ph !== 'juggle' && ph !== 'one2')) return null;
  // the atomic volley: cocked at the top until the press (the swing itself is the strike's freeze-frame)
  const t = st.atom ? Math.min(atomClock(ss.t), V.J_STRIKE - 0.09) : ss.t;
  return variantShooterLimbs(st.kind, t, ss.fx.time);
}

/** The team-mate's limbs: waits, takes the pass and chips it back first time, then watches. */
function poseMate(ss, v) {
  const st = ss._var;
  const m = st?.mate;
  if (!m) return;
  const t = ss.phase === 'one2' ? ss.t : 9;
  const o = variantMateLimbs(t);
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
  const t = st.atom && ph === 'juggle' ? atomClock(ss.t) : ss.t;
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
