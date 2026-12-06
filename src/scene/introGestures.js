// Intro lineup (introCinematic.js, shot D): while the two sixes stand facing the main stand for the anthem,
// every player does a little something of his own, picked at random each intro: a wave to the camera, a wink,
// a grin, small hops, a leg swing, claps, arm swings, a fist pump, pointing at the camera, a stretch, a dance,
// a hand up to the stands. The referee stays still.
//
// Applied after LegoPlayerVisual.sync() every frame (the procedural idle pose is the base): each channel is
// blended toward the gesture by a soft envelope, in bursts of a few seconds with short rests, so the line looks
// alive rather than drilled. Pose conventions as in playerMesh.js / celebrations.js: shoulder / hip pin
// rotation.x (negative = forward / up), shoulder splay rotation.z (sprL > 0, sprR < 0 = arms out), elbows
// rotation.x = -flex, head yaw rotation.y and nod rotation.x, body lift / roll on bodyPivot.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const pos = (v) => Math.max(0, v);

/** Per gesture: (τ seconds into the gesture, w walker) -> pose targets (+ face). */
const GESTURES = {
  wave: (τ) => ({ armR: -2.75, sprR: -0.25 + 0.32 * Math.sin(τ * 7.5), elbR: 0.35 + 0.25 * Math.sin(τ * 7.5), face: 'smile' }),
  wink: (τ) => ({ nod: -0.05, head: 0.1, face: τ % 2.6 < 0.6 ? 'wink' : 'smile' }),
  grin: (τ) => ({ nod: 0.04 * Math.sin(τ * 2.2), face: τ % 3.4 < 1.4 ? 'joy' : 'smile' }),
  hop: (τ) => {
    const b = Math.abs(Math.sin(τ * 5.2));
    return { lift: 0.17 * b, armL: -0.25 * b, armR: -0.25 * b, sprL: 0.18, sprR: -0.18, face: 'smile' };
  },
  legSwing: (τ) => {
    const swing = -0.22 - 0.72 * Math.sin(τ * 4.2);
    const right = Math.floor(τ / 2.4) % 2 === 0;
    return { ...(right ? { legR: swing } : { legL: swing }), sprL: 0.4, sprR: -0.4, pitch: 0.03, face: 'focused' };
  },
  clap: (τ) => {
    const s = -0.12 + 0.2 * (0.5 + 0.5 * Math.cos(τ * TAU * 2.4));
    return { armL: -1.15, armR: -1.15, elbL: 0.55, elbR: 0.55, sprL: s, sprR: -s, face: 'cheer' };
  },
  armSwing: (τ) => ({ armL: -1.4 + 1.6 * Math.sin(τ * 4.5), armR: -1.4 + 1.6 * Math.sin(τ * 4.5 + Math.PI), face: 'focused' }),
  fistPump: (τ) => {
    const p = pos(Math.sin(τ * 6));
    return { armR: -2.3 - 0.5 * p, elbR: 0.9 - 0.6 * p, sprR: -0.15, face: 'cheer' };
  },
  point: (τ) => ({ armR: -1.55 + 0.06 * Math.sin(τ * 3), elbR: 0.05, nod: -0.04, face: 'smile' }),
  stretch: (τ) => ({ armL: -2.95, armR: -2.95, sprL: 0.12, sprR: -0.12, roll: 0.16 * Math.sin(τ * 1.6), face: 'neutral' }),
  dance: (τ) => ({
    roll: 0.09 * Math.sin(τ * 6),
    lift: 0.05 * Math.abs(Math.sin(τ * 6)),
    armL: -0.5 + 0.4 * Math.sin(τ * 6),
    armR: -0.5 - 0.4 * Math.sin(τ * 6),
    elbL: 1.0,
    elbR: 1.0,
    head: 0.25 * Math.sin(τ * 3),
    face: 'joy',
  }),
  toStands: (τ) => ({ armL: -2.6, sprL: 0.3, head: 0.55 * Math.sin(τ * 1.1), face: 'smile' }),
};
export const INTRO_GESTURES = Object.keys(GESTURES);

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A different gesture for every player in the line (random each intro); the referee gets none. */
export function assignIntroGestures(walkers) {
  let pool = [];
  for (const w of walkers || []) {
    if (w.isRef) {
      w.gesture = null;
      continue;
    }
    if (!pool.length) pool = shuffle(INTRO_GESTURES);
    w.gesture = {
      kind: pool.pop(),
      phase: Math.random() * 3, // bursts out of step with each other
      period: 4.4 + Math.random() * 1.8, // one burst + rest
      on: 0.72 + Math.random() * 0.12, // share of the period spent doing it
      weight: 0, // eases in once he is standing in the line
    };
  }
}

const smooth = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Pose one walker for this frame (call after visual.sync()). t: intro clock, step: frame time,
 * active: standing in the lineup now. Returns nothing; writes the rig and the face override.
 */
export function applyIntroGesture(w, t, step, active) {
  const g = w.gesture;
  const v = w.visual;
  if (!g || !v) return;
  g.weight = THREE.MathUtils.clamp(g.weight + (active ? step / 0.8 : -step / 0.4), 0, 1);
  if (g.weight <= 0) {
    if (v.faceExprOverride) v.faceExprOverride = null;
    return;
  }
  const local = (t + g.phase) % g.period;
  const onEnd = g.period * g.on;
  const burst = smooth(0, 0.4, local) * (1 - smooth(onEnd - 0.4, onEnd, local));
  const k = g.weight * burst;
  const pose = GESTURES[g.kind]((t + g.phase) % 60);
  // the face changes in steps (texture repaint): only while the burst is well under way
  v.faceExprOverride = k > 0.5 ? pose.face || null : null;
  if (k <= 0.001) return;

  const n = v.nodes || {};
  const sign = v.limbSwingSign || 1;
  const L = THREE.MathUtils.lerp;
  const rotX = (node, val, s = sign) => {
    if (node && val != null) node.rotation.x = L(node.rotation.x, val * s, k);
  };
  rotX(n.armL, pose.armL);
  rotX(n.armR, pose.armR);
  rotX(n.legL, pose.legL);
  rotX(n.legR, pose.legR);
  if (n.armL && pose.sprL != null) n.armL.rotation.z = L(n.armL.rotation.z, pose.sprL * sign, k);
  if (n.armR && pose.sprR != null) n.armR.rotation.z = L(n.armR.rotation.z, pose.sprR * sign, k);
  if (n.elbowL && pose.elbL != null) n.elbowL.rotation.x = L(n.elbowL.rotation.x, -pose.elbL, k);
  if (n.elbowR && pose.elbR != null) n.elbowR.rotation.x = L(n.elbowR.rotation.x, -pose.elbR, k);
  if (n.head) {
    if (pose.head != null) n.head.rotation.y = L(n.head.rotation.y, pose.head, k);
    if (pose.nod != null) n.head.rotation.x = L(n.head.rotation.x, pose.nod, k);
  }
  const bp = v.bodyPivot;
  if (bp) {
    if (pose.lift) bp.position.y += pose.lift * k;
    if (pose.roll) bp.rotation.z = L(bp.rotation.z, pose.roll, k);
    if (pose.pitch) bp.rotation.x = L(bp.rotation.x, pose.pitch, k);
  }
}
