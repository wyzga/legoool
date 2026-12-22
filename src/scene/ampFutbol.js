/*
 * AMP FUTBOL figures. An outfield player has one leg and plays on two forearm crutches, a keeper
 * has one arm. The figure is the game's Klocuch (klocuchFigure.js, option `stump`); this file adds
 * the crutches and the poses. In a match: scene/ampVisual.js.
 *
 *   const amp = createAmpFigure({ role: 'player', side: 'R', textures, colors, look });
 *   scene.add(amp.group);          // soles / crutch tips on y = 0, facing +Z
 *   amp.pose('run');               // a still: AMP_POSES[role]
 *   amp.play('drive', t);          // an animation at time t: ampAnims.js AMP_CLIPS
 */
import * as THREE from 'three';
import { buildKlocuchFigure, applyKlocuchPose } from './klocuchFigure.js';
import { AMP_CLIPS } from './ampAnims.js';

const CRUTCH_LEN = 0.88; // grip -> tip, unscaled figure units
const CUFF_UP = 0.23; // grip -> forearm cuff
const CUFF_R = 0.145;

/**
 * `p` = applyKlocuchPose channels (armL / armR, sprL / sprR, elbL / elbR, legL / legR, ...).
 * `tips` = where the crutch tips reach on the ground, [sideways (outward), forward] from the grip.
 * `lift` = height of the sole over the grass, `roll` = the whole body tipping (a dive).
 * Written for a missing RIGHT leg / LEFT arm; `side` mirrors them.
 */
export const AMP_POSES = Object.freeze({
  player: {
    stand: {
      p: { armL: -0.12, armR: -0.12, sprL: 0.2, sprR: -0.2, elbL: 0.45, elbR: 0.45, legZL: -0.08, legR: 0.08, lean: 0.07, nod: -0.05 },
      tips: [0.55, 1],
    },
    run: {
      p: { armL: -0.75, armR: -0.75, sprL: 0.18, sprR: -0.18, elbL: 0.25, elbR: 0.25, legL: 0.55, kneeL: 0.75, footL: 0.25, legZL: -0.08, legR: 0.45, lean: 0.33, nod: -0.25 },
      tips: [0.2, 1],
      lift: 0.09,
    },
    kick: {
      p: { armL: 0.22, armR: 0.22, sprL: 0.42, sprR: -0.42, elbL: 0.4, elbR: 0.4, legL: -0.95, kneeL: 0.12, footL: 0.35, legZL: -0.1, legR: 0.3, lean: -0.13, twist: 0.18, nod: 0.3 },
      tips: [1, 0.35],
      lift: 0.14,
    },
  },
  keeper: {
    ready: {
      p: { armR: -0.7, sprR: -0.55, armL: -0.45, sprL: 0.62, legL: -0.28, legR: -0.28, kneeL: 0.55, kneeR: 0.55, footL: -0.27, footR: -0.27, legZL: 0.22, legZR: -0.22, lean: 0.22, nod: -0.2 },
    },
    save: {
      p: { armR: -0.15, sprR: -2.75, armL: -0.5, sprL: 0.6, legZL: 0.5, legZR: -0.12, legL: 0.1, kneeL: 0.7, legR: -0.05, head: -0.35, nod: -0.1, bend: 0.1 },
      lift: 0.32,
      roll: 0.55,
    },
  },
});

const MIRRORED = { armL: 'armR', sprL: 'sprR', elbL: 'elbR', legL: 'legR', legZL: 'legZR', kneeL: 'kneeR', footL: 'footR' };
const NEGATED = new Set(['sprL', 'sprR', 'legZL', 'legZR', 'twist', 'head', 'tilt', 'bend', 'hipYaw']);

function mirrorChannels(p) {
  const swap = { ...MIRRORED };
  for (const [a, b] of Object.entries(MIRRORED)) swap[b] = a;
  const out = {};
  for (const [k, v] of Object.entries(p)) out[swap[k] || k] = NEGATED.has(k) ? -v : v;
  return out;
}

export const mirrorFrame = (f) => ({
  ...f,
  free: f.free && (f.free === 'L' ? 'R' : 'L'),
  p: mirrorChannels(f.p),
  x: -(f.x || 0),
  roll: -(f.roll || 0),
  yaw: -(f.yaw || 0),
  tips: f.tips && { L: [-f.tips.R[0], f.tips.R[1], f.tips.R[2]], R: [-f.tips.L[0], f.tips.L[1], f.tips.L[2]] },
});

/** 3 x 3 linear solve (Cramer); null when singular. */
function solve3(m, r) {
  const det = (a) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const d = det(m);
  if (Math.abs(d) < 1e-12) return null;
  return [0, 1, 2].map((c) => det(m.map((row, i) => row.map((v, j) => (j === c ? r[i] : v)))) / d);
}

function createCrutch(materials) {
  const { upper: upperPaint, lower: lowerPaint, rubber } = materials;
  const group = new THREE.Group();
  group.name = 'Crutch';
  const add = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    group.add(m);
    return m;
  };
  const rod = new THREE.CylinderGeometry(1, 1, 1, 14);
  const lower = add(rod, lowerPaint);
  const upper = add(rod, upperPaint);
  const tip = add(rod, rubber);
  const grip = add(new THREE.CapsuleGeometry(0.043, 0.24, 6, 14), rubber);
  grip.rotation.x = Math.PI / 2;
  // the forearm cuff: an open ring (the gap faces forward)
  const cuffGeo = new THREE.TorusGeometry(CUFF_R, 0.03, 10, 40, Math.PI * 1.55);
  cuffGeo.rotateZ(Math.PI * 0.725);
  cuffGeo.rotateX(Math.PI / 2);
  const cuff = add(cuffGeo, rubber);

  const up = new THREE.Vector3(0, 1, 0);
  const d = new THREE.Vector3();
  const span = (mesh, a, b, r) => {
    d.subVectors(b, a);
    const len = d.length();
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(up, d.normalize());
    mesh.scale.set(r, len, r);
  };
  /** All in the group's parent units: the hand, the middle of the forearm cuff, the tip on the grass. */
  group.userData.set = (hand, cuffAt, tipAt, out) => {
    const joint = cuffAt.clone().addScaledVector(out, CUFF_R);
    span(upper, hand, joint, 0.031);
    span(lower, hand, tipAt, 0.031);
    const end = tipAt.clone().addScaledVector(d.subVectors(hand, tipAt).normalize(), 0.09);
    span(tip, tipAt, end, 0.055);
    grip.position.copy(hand);
    cuff.position.copy(cuffAt);
    cuff.quaternion.setFromUnitVectors(up, d.subVectors(cuffAt, hand).normalize());
  };
  return group;
}

/**
 * @param {object} o  buildKlocuchFigure options (textures, colors, look, gloves, longSleeves, ...)
 * @param {'player'|'keeper'} [o.role]
 * @param {'L'|'R'} [o.side] the figure's own side that is missing (player: leg, keeper: arm)
 * @param {{upper?: string, lower?: string}} [o.crutch] the crutches' colours (bare aluminium)
 */
export function createAmpFigure({ role = 'player', side = role === 'keeper' ? 'L' : 'R', crutch: paint = {}, ...options } = {}) {
  const keeper = role === 'keeper';
  const fig = buildKlocuchFigure({
    ...options,
    gloves: options.gloves ?? keeper,
    longSleeves: options.longSleeves ?? keeper,
    stump: keeper ? { arm: side } : { leg: side },
  });
  const D = fig.dims;
  const s = fig.scale;
  const group = new THREE.Group();
  group.name = 'AmpFigure';
  const body = new THREE.Group(); // the roll of a dive, about the middle of the body
  body.position.y = D.hipY * s;
  fig.root.position.y = -D.hipY * s;
  body.add(fig.root);
  group.add(body);

  const materials = {
    upper: new THREE.MeshStandardMaterial({ color: paint.upper || '#c3c9d1', roughness: 0.28, metalness: paint.upper ? 0.35 : 0.85 }),
    lower: new THREE.MeshStandardMaterial({ color: paint.lower || '#c3c9d1', roughness: 0.28, metalness: paint.lower ? 0.35 : 0.85 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#181a20', roughness: 0.5 }),
  };
  const crutches = keeper
    ? []
    : ['L', 'R'].map((armSide) => {
        const crutch = createCrutch(materials);
        const holder = new THREE.Group(); // unscaled figure units
        holder.scale.setScalar(s);
        holder.add(crutch);
        group.add(holder);
        return { armSide, crutch, holder };
      });

  const v = new THREE.Vector3();
  /** A node's point in `space`'s own units. */
  const at = (node, space, x = 0, y = 0, z = 0) => space.worldToLocal(node.localToWorld(new THREE.Vector3(x, y, z)));

  /** The lowest point of the standing sole(s), in the group's units. */
  function soleLow() {
    let low = Infinity;
    const feet = keeper ? [fig.nodes.ankleL, fig.nodes.ankleR] : [side === 'L' ? fig.nodes.ankleR : fig.nodes.ankleL];
    for (const ankle of feet) {
      for (const z of [D.bootZ - D.bootD / 2, D.bootZ + D.bootD / 2]) {
        v.copy(at(ankle, group, 0, -D.ankleY, z));
        low = Math.min(low, v.y);
      }
    }
    return low;
  }

  // points that must stay above the grass whatever the body does (dives, landings)
  const probes = [];
  for (const x of [-D.headW / 2, D.headW / 2]) {
    for (const y of [0.06, D.headH]) for (const z of [-D.headD / 2, D.headD / 2]) probes.push([fig.nodes.head, x, y, z]);
  }
  for (const ankle of keeper ? [fig.nodes.ankleL, fig.nodes.ankleR] : [side === 'L' ? fig.nodes.ankleR : fig.nodes.ankleL]) {
    for (const z of [D.bootZ - D.bootD / 2, D.bootZ + D.bootD / 2]) probes.push([ankle, 0, -D.ankleY, z], [ankle, 0, 0.05, z]);
  }
  for (const x of [-D.torsoW / 2 - 0.1, D.torsoW / 2 + 0.1]) {
    for (const z of [-D.torsoD / 2, D.torsoD / 2]) probes.push([fig.nodes.torso, x, 0, z], [fig.nodes.torso, x, D.torsoH, z]);
  }

  const last = [null, null]; // each arm's last solution
  /**
   * Turn one arm (shoulder swing, spread, elbow) until the hand holds its crutch: CRUTCH_LEN from the
   * tip, toward the shoulder. Returns the hand's place in the holder's units.
   */
  function reach(left, holder, tipAt) {
    const n = fig.nodes;
    const arm = left ? n.armL : n.armR;
    const elbow = left ? n.elbowL : n.elbowR;
    const hand = left ? n.handL : n.handR;
    const out = left ? 1 : -1;
    arm.updateWorldMatrix(true, true);
    const shoulder = at(arm, holder);
    const target = shoulder.sub(tipAt).setLength(CRUTCH_LEN).add(tipAt);
    const lo = [-2.7, left ? -0.35 : -2.3, -2.25];
    const hi = [1.9, left ? 2.3 : 0.35, -0.05];
    const q = (last[left ? 0 : 1] ||= [-0.15, out * 0.35, -0.6]).slice(); // (from last frame's: a step or two)
    const grip = (qq) => {
      arm.rotation.set(qq[0], 0, qq[1]);
      elbow.rotation.set(qq[2], 0, -out * 0.16 * Math.min(1, -qq[2]));
      arm.updateWorldMatrix(false, true);
      return at(hand, holder, 0, -0.07, 0);
    };
    for (let it = 0; it < 14; it++) {
      const p = grip(q);
      const e = [target.x - p.x, target.y - p.y, target.z - p.z];
      if (Math.hypot(...e) < 0.004) break;
      const J = [0, 1, 2].map((j) => {
        const qq = q.slice();
        qq[j] += 0.02;
        const d = grip(qq).sub(p).divideScalar(0.02);
        return [d.x, d.y, d.z];
      });
      // damped least squares
      const A = [0, 1, 2].map((a) => [0, 1, 2].map((b) => J[a][0] * J[b][0] + J[a][1] * J[b][1] + J[a][2] * J[b][2] + (a === b ? 0.004 : 0)));
      const step = solve3(A, [0, 1, 2].map((a) => J[a][0] * e[0] + J[a][1] * e[1] + J[a][2] * e[2]));
      if (!step) break;
      for (let j = 0; j < 3; j++) q[j] = Math.max(lo[j], Math.min(hi[j], q[j] + Math.max(-0.45, Math.min(0.45, step[j]))));
    }
    last[left ? 0 : 1] = q.slice();
    return grip(q);
  }

  /** One frame of an animation (see ampAnims.js). */
  function frame(f) {
    const q = side === 'R' ? f : mirrorFrame(f);
    applyKlocuchPose(fig.nodes, q.p);
    body.rotation.set(q.pitch || 0, q.yaw || 0, q.roll || 0, 'YXZ');
    body.position.set((q.x || 0) * s, D.hipY * s, (q.z || 0) * s);
    group.updateMatrixWorld(true);
    const g = q.g || 0;
    body.position.y = (q.h ?? D.hipY) * s * (1 - g) + (D.hipY * s - soleLow()) * g;
    group.updateMatrixWorld(true);
    let under = 0;
    for (const [node, x, y, z] of probes) under = Math.min(under, at(node, group, x, y, z).y);
    body.position.y -= under;
    group.updateMatrixWorld(true);

    for (const { armSide, crutch, holder } of crutches) {
      const left = armSide === 'L';
      if (q.free === armSide) {
        // the hand is off the grip (a celebration): the arm is the pose's, the crutch hangs off the cuff
        const wrist = at(left ? fig.nodes.handL : fig.nodes.handR, holder, 0, -0.07, 0);
        const bent = at(left ? fig.nodes.elbowL : fig.nodes.elbowR, holder);
        const cuffAt = bent.lerp(wrist, 0.3);
        const grip = cuffAt.clone().add(new THREE.Vector3(0, -CUFF_UP, 0));
        const end = grip.clone().add(new THREE.Vector3(left ? 0.06 : -0.06, -CRUTCH_LEN, 0));
        crutch.userData.set(grip, cuffAt, end, new THREE.Vector3(left ? 1 : -1, 0, 0));
        continue;
      }
      const tipAt = new THREE.Vector3(...q.tips[armSide]);
      const hand = reach(left, holder, tipAt);
      const elbow = at(left ? fig.nodes.elbowL : fig.nodes.elbowR, holder);
      const cuffAt = elbow.sub(hand).setLength(CUFF_UP).add(hand);
      // a planted tip stays on its spot; in the air (and carried round in a somersault) it keeps its length
      if (q.carry || tipAt.y > 0.02) tipAt.sub(hand).setLength(CRUTCH_LEN).add(hand);
      crutch.userData.set(hand, cuffAt, tipAt, new THREE.Vector3(left ? 1 : -1, 0, 0));
    }
    group.updateMatrixWorld(true);
  }

  function play(name, t) {
    const clip = AMP_CLIPS[name];
    if (!clip || clip.role !== role) return;
    frame(clip.sample(t));
  }

  /** Where the boot / the glove meets the ball, in `group`'s units (for the current frame). */
  function contactPoint(hit) {
    if (hit === 'glove') return at(side === 'R' ? fig.nodes.handL : fig.nodes.handR, group, 0, -0.12, 0);
    const ankle = side === 'R' ? fig.nodes.ankleL : fig.nodes.ankleR;
    return at(ankle, group, 0, -D.ankleY * 0.5, D.bootZ + D.bootD / 2);
  }

  function pose(name) {
    const table = AMP_POSES[role];
    const def = table[name] || Object.values(table)[0];
    const native = keeper ? 'L' : 'R';
    const mirror = side !== native;
    applyKlocuchPose(fig.nodes, mirror ? mirrorChannels(def.p) : def.p);
    body.rotation.set(0, 0, (def.roll || 0) * (mirror ? -1 : 1), 'YXZ');
    body.position.set(0, D.hipY * s, 0);
    group.updateMatrixWorld(true);
    // ground lock: the lowest sole point sits `lift` above y = 0
    body.position.y += (def.lift || 0) * s - soleLow();
    group.updateMatrixWorld(true);

    for (const { armSide, crutch, holder } of crutches) {
      const left = armSide === 'L';
      const out = left ? 1 : -1;
      const hand = at(left ? fig.nodes.handL : fig.nodes.handR, holder, 0, -0.07, 0);
      const elbow = at(left ? fig.nodes.elbowL : fig.nodes.elbowR, holder);
      const cuffAt = elbow.sub(hand).setLength(CUFF_UP).add(hand);
      const [sx, sz] = def.tips || [0.4, 1];
      const dir = new THREE.Vector3(out * sx, 0, sz).normalize();
      const tip = hand.clone();
      if (hand.y < CRUTCH_LEN) {
        tip.addScaledVector(dir, Math.sqrt(CRUTCH_LEN ** 2 - hand.y ** 2));
        tip.y = 0;
      } else {
        tip.add(dir.multiplyScalar(0.35).setY(-1).setLength(CRUTCH_LEN));
      }
      crutch.userData.set(hand, cuffAt, tip, new THREE.Vector3(out, 0, 0));
    }
  }

  pose();
  return { group, figure: fig, pose, frame, play, contactPoint };
}
