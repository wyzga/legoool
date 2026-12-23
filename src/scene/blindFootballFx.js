// BLIND FUTBOL (game/blindFootball.js): the look of the mode on the R22 stadium.
//   - blind football's own lines on the pitch (brickPitch.js, constants.js BLIND_PITCH);
//   - our LED advertising boards all round the pitch on its lines (the stadium's screens and campaign,
//     ledBoards.js buildRing), the goal mouths open;
//   - blindfolds: a black band over the eyes of every outfield player (the keepers see), on the head node;
//   - the guides: one of each side behind the goal his side attacks (they change ends with the teams), in
//     his side's jacket. He helps the attackers, so he lives their move: turns to his man on the ball, steps
//     along behind the goal after him, waves him in and points the way he calls; on his call (blind_guide) he
//     taps the posts; his side's goal: arms up. With the BLIND FUTBOL squad the two are the team's own staff
//     (bfSquad.js BF_STAFF) in the navy top with the white star.
// Presentation only, offline (main.js: setBlind); the engine events come through handleEvent.
import * as THREE from 'three';
import { PITCH } from '../game/constants.js';
import { BLIND } from '../game/blindFootball.js';
import { isBfSquad } from '../game/bfSquad.js';
import { BF_NAVY, BF_TROUSERS, bfStaffData, rivalCoachData } from './coach.js';
import { refreshKlocuchSkin } from './klocuchFigure.js';

// The boards' lines, all round the pitch, the goal mouths open (the boards' face BOARD_OFF outside the lines,
// where the ball bounces: blindFootball.js blindCage)
const BX = PITCH.HALF_LENGTH + BLIND.BOARD_OFF;
const BZ = PITCH.HALF_WIDTH + BLIND.BOARD_OFF;
export const BOARD_RUNS = Object.freeze([
  [[-BX, BZ], [BX, BZ]], // south touchline
  [[BX, -BZ], [-BX, -BZ]], // north touchline (none behind the goals: corners and goal kicks there)
]);

/** The same with a way through the north boards, in front of the tunnel: the walk out (blindIntro.js). */
export const GATE_HALF = 2.4;
export const BOARD_RUNS_OPEN = Object.freeze([
  BOARD_RUNS[0],
  [[BX, -BZ], [GATE_HALF, -BZ]],
  [[-GATE_HALF, -BZ], [-BX, -BZ]],
]);

export const GUIDE = Object.freeze({
  BEHIND: PITCH.GOAL_DEPTH + 0.95, // m behind the goal line
  TAP_SEC: 0.9, // his arms out at the posts
  JOY_SEC: 3.0, // his side scored
  FOLLOW: 0.45, // he steps to his man's z times this...
  SIDE_MAX: 4.2, // ...at most this far either side of the goal's middle
  WALK: 2.6, // u/s along behind the goal
  TURN: 7, // 1/s
});

/**
 * What the guide of `team` does this frame: { mine, near, target, z }: is the ball his side's, is it close
 * enough to be called in, whom he turns to and where along the goal line he stands. Pure.
 */
export function guideFocus(state, team, dir) {
  const ball = state.ball?.pos || { x: 0, z: 0 };
  const man = (state.players || []).find((p) => p.team === team && (p.hasBall || p.id === state.ball?.passTargetId) && !p.hidden && !p.isGK);
  const target = man?.pos || ball;
  const near = Boolean(man) && PITCH.HALF_LENGTH - dir * target.x <= BLIND.GUIDE_RANGE;
  const z = man ? Math.max(-GUIDE.SIDE_MAX, Math.min(GUIDE.SIDE_MAX, target.z * GUIDE.FOLLOW)) : 0;
  return { mine: Boolean(man), near, target, z };
}

/**
 * The guide's arms and head (gesture channels, playerMesh.js: arm < 0 up / forward, sprL > 0 and sprR < 0 out).
 * kind: 'tap' | 'joy' | 'point' (the way to the middle, `left`: with his left arm) | 'shoot' | 'come' | 'wave'
 * | 'rest'. t: s, for the beat. Writes into `o`.
 */
export function guideGesture(o, kind, t, left = true) {
  for (const k in o) delete o[k];
  const beat = Math.sin(t * 9);
  if (kind === 'tap') {
    const b = Math.sin(t * 22) * 0.12;
    Object.assign(o, { armL: -1.35 + b, armR: -1.35 - b, sprL: -0.55, sprR: 0.55 });
  } else if (kind === 'joy') {
    Object.assign(o, { armL: -2.85, armR: -2.85, sprL: 0.5 + 0.15 * beat, sprR: -0.5 - 0.15 * beat, lift: 0.08 * Math.max(0, beat), nod: -0.15 });
  } else if (kind === 'point') {
    // one arm straight out to the side he must go, the other beckons
    const [a, b, s] = left ? ['L', 'R', 1] : ['R', 'L', -1];
    Object.assign(o, { [`arm${a}`]: -1.45, [`spr${a}`]: s * (1.15 + 0.12 * beat), [`elb${a}`]: 0.05 });
    Object.assign(o, { [`arm${b}`]: -1.25, [`spr${b}`]: 0, [`elb${b}`]: 0.9 + 0.55 * beat, lean: 0.12, head: s * 0.35 });
  } else if (kind === 'shoot') {
    // both arms pumping up: now!
    Object.assign(o, { armL: -2.3 + 0.55 * Math.sin(t * 13), armR: -2.3 + 0.55 * Math.sin(t * 13), sprL: 0.2, sprR: -0.2, elbL: 0.3, elbR: 0.3, lean: 0.14 });
  } else if (kind === 'come') {
    // here, come on: both forearms curling in
    Object.assign(o, { armL: -1.5, armR: -1.5, sprL: 0.15, sprR: -0.15, elbL: 0.8 + 0.6 * beat, elbR: 0.8 + 0.6 * beat, lean: 0.1 });
  } else if (kind === 'wave') {
    // his man is still far: one arm up, waving
    Object.assign(o, { armR: -2.8, sprR: -0.35 - 0.3 * beat, elbR: 0.2, armL: 0.1 });
  } else {
    Object.assign(o, { armL: 0.38, sprL: 0.62, armR: 0.38, sprR: -0.62, elbL: 0.9, elbR: 0.9 }); // hands on hips
  }
  return o;
}

/** Where the guide of `team` stands (attackDir: +1 / -1 for the end his side attacks). Pure. */
export function guideSpot(dir) {
  return { x: dir * (PITCH.HALF_LENGTH + GUIDE.BEHIND), z: 0, yaw: -dir * Math.PI / 2 };
}

export class BlindFootballFx {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'BlindFootball';
    this.group.visible = false;
    world.matchGroup?.add(this.group);
    this.active = false;
    this.guides = { red: null, blue: null };
    this.bands = new Map(); // visual -> band mesh
    this._owned = [];
    this.ring = null; // the boards round the pitch (_boards)
    this._ringOf = null;
    this._gate = false;
    this.bandMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.85, metalness: 0 });
    this._owned.push(this.bandMat);
  }

  /**
   * The boards: a ring of the stadium's LED advertising boards on the pitch's lines (ledBoards.js
   * buildRing), built once the stadium has its boards and again if the stadium was rebuilt.
   */
  _boards() {
    const led = this.world.stadium?.ledBoards || null;
    // the stadium's own ring, 2.7 m further out, would be a second row of the same ads (and hide the guides)
    if (led?.group) led.group.visible = false;
    if (led === this._ringOf) return;
    this._clearBoards();
    this._ringOf = led;
    this.ring = led?.buildRing?.(this._gate ? BOARD_RUNS_OPEN : BOARD_RUNS) || null;
    if (this.ring) this.group.add(this.ring);
  }

  /** The gate in the north boards open (the walk out) or shut (the match). */
  setGate(open) {
    if (Boolean(open) === this._gate) return;
    this._gate = Boolean(open);
    if (!this.active) return;
    this._clearBoards();
    this._boards();
  }

  _clearBoards() {
    // (the stadium's ring back; a venue change sets it itself)
    const venue = this.world.stadium?.venue;
    if (this._ringOf?.group) this._ringOf.group.visible = !venue || venue === 'stadium';
    if (this.ring) {
      this.ring.removeFromParent();
      this.ring.traverse((c) => c.geometry?.dispose());
      this.ring = null;
    }
    this._ringOf = null;
  }

  /** The match starts / ends (roster: the guides' faces). */
  setActive(on, { roster = [], redSquad = [], blueSquad = [] } = {}) {
    this.active = Boolean(on);
    this.setGate(false);
    this.group.visible = this.active;
    this.world.stadium?.setPitchLayout?.(this.active);
    this._clearGuides();
    this._clearBands();
    if (!this.active) {
      this._clearBoards();
      return;
    }
    this._boards();
    const factory = this.world.playerFactory;
    if (!factory || factory.ready === false) return;
    for (const team of ['red', 'blue']) {
      try {
        const staff = isBfSquad(redSquad);
        const data = staff ? bfStaffData(team, roster) : guideData(roster, redSquad, blueSquad, team);
        const v = factory.createPlayerVisual({ id: `blind_guide_${team}`, team, slot: 5, isGK: false, playerData: data });
        const kit = team === 'blue' ? (blueSquad || []).find((p) => p?.kit && !p.isGK)?.kit : null;
        if (staff) dressStaff(v);
        else dressGuide(v, { bib: team === 'red' ? '#C8102E' : kit?.jersey || '#1D5BD8', trousers: '#1B1D24' });
        v.official = true;
        for (const key of ['controlRingGroup', 'passRingMesh', 'teamRingMesh', 'hintRingMesh', 'nametagSprite']) if (v[key]) v[key].visible = false;
        v.root.name = `BlindGuide_${team}`;
        const g = { visual: v, tap: 0, joy: 0, call: null, t: 0, z: 0, yaw: null, gesture: { pose: {}, w: 1 }, state: { id: `blind_guide_${team}`, team, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, animState: 'idle', isControlled: false, hasBall: false } };
        v.gesture = g.gesture;
        this.world.playersGroup.add(v.root);
        this.guides[team] = g;
      } catch (err) {
        console.warn('[blind] guide not built:', err);
      }
    }
  }

  _clearGuides() {
    for (const team of ['red', 'blue']) {
      const g = this.guides[team];
      if (!g) continue;
      g.visual.root.removeFromParent();
      g.visual.dispose?.();
      this.guides[team] = null;
    }
  }

  _clearBands() {
    for (const [visual, band] of this.bands) {
      band.removeFromParent();
      if (visual._blindBand === band) visual._blindBand = null;
    }
    this.bands.clear();
  }

  /** A blindfold on an outfield player's head (once per visual). */
  _band(visual) {
    if (!visual || visual._blindBand || !visual.nodes?.head) return;
    const D = visual.figure?.dims || {};
    // a cloth band hugging the (rounded) head, a hair wider than it; tall enough to cover the eyes of every
    // face (they sit between ~47 % and ~58 % of the head's height, face to face)
    const w = (D.headW || 0.98) + 0.018;
    const h = (D.headH || 0.62) * 0.24;
    const d = (D.headD || 0.82) + 0.018;
    const band = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.bandMat);
    band.name = 'Blindfold';
    band.position.y = (D.headH || 0.62) * 0.54 + 0.005;
    band.castShadow = false;
    visual.nodes.head.add(band);
    visual._blindBand = band;
    this.bands.set(visual, band);
  }

  handleEvent(evt) {
    if (!this.active) return;
    const g = this.guides[evt?.team];
    if (!g) return;
    if (evt.type === 'blind_guide') {
      g.tap = GUIDE.TAP_SEC;
      g.call = evt.call;
    } else if (evt.type === 'goal') {
      g.joy = GUIDE.JOY_SEC;
      g.tap = 0;
    }
  }

  update(state, dt) {
    if (!this.active || !state) return;
    const world = this.world;
    this._boards();
    // blindfolds: every outfield man on the pitch (visuals are rebuilt with the teams: checked each frame)
    for (const ps of state.players || []) {
      if (ps.isGK || ps.hidden) continue;
      const v = world._findVisualForState?.(ps);
      if (v && !v._blindBand) this._band(v);
    }
    const dirs = state.attackDir || { red: 1, blue: -1 };
    const hide = Boolean(world.hideDecor) || Boolean(world.hideReferee);
    for (const team of ['red', 'blue']) {
      const g = this.guides[team];
      if (!g) continue;
      const dir = dirs[team] || (team === 'red' ? 1 : -1);
      const spot = guideSpot(dir);
      const step = Math.max(dt, 0.0001);
      g.t += step;
      g.tap = Math.max(0, g.tap - dt);
      g.joy = Math.max(0, g.joy - dt);
      const focus = guideFocus(state, team, dir);
      if (!focus.mine) g.call = null;
      // along behind the goal after his man
      const s = g.state;
      const dz = focus.z - g.z;
      const move = Math.sign(dz) * Math.min(Math.abs(dz), GUIDE.WALK * step);
      g.z += move;
      s.pos.x = spot.x;
      s.pos.z = g.z;
      s.vel.z = move / step;
      s.speed = Math.abs(s.vel.z);
      s.animState = s.speed > 0.45 ? 'run' : 'idle';
      // turned to him (never his back to the pitch)
      const to = Math.atan2(focus.target.x - spot.x, focus.target.z - g.z);
      if (g.yaw == null) g.yaw = to;
      g.yaw += Math.atan2(Math.sin(to - g.yaw), Math.cos(to - g.yaw)) * (1 - Math.exp(-GUIDE.TURN * step));
      s.yaw = g.yaw;
      // the arms: the post tap, the goal, else what he is telling his man
      let kind = 'rest';
      let left = true;
      if (g.joy > 0) kind = 'joy';
      else if (g.tap > 0) kind = 'tap';
      else if (focus.near && (g.call === 'left' || g.call === 'right')) {
        // the way is towards the middle from where the man is; which of the guide's arms that is
        kind = 'point';
        left = -Math.sin(g.yaw) * -Math.sign(focus.target.z || 1) > 0;
      } else if (focus.near) kind = g.call === 'shoot' ? 'shoot' : 'come';
      else if (focus.mine) kind = 'wave';
      guideGesture(g.gesture.pose, kind, g.t, left);
      g.visual.root.visible = !hide;
      g.visual.sync(s, Math.max(dt, 0.0001), { elapsed: world.elapsed || 0, match: state, yawConvention: 'z_forward' });
    }
  }

  dispose() {
    this.setActive(false);
    this._clearBoards();
    this.group.removeFromParent();
    for (const o of this._owned) o.dispose?.();
  }
}

/**
 * The guide's clothes: a long-sleeved top in his side's colour (torso and arms), dark trousers (hips and legs),
 * dark shoes; head and hands bare. (coach.js dressCoach paints the hips' whole subtree as trousers, the torso
 * included, on this rig.) Then the skinned meshes are rebuilt from the parts.
 */
function dressGuide(visual, { bib, trousers }) {
  const n = visual.nodes || {};
  const top = new THREE.MeshStandardMaterial({ color: bib, roughness: 0.6, metalness: 0.02 });
  const legs = new THREE.MeshStandardMaterial({ color: trousers, roughness: 0.72, metalness: 0.02 });
  const shoes = new THREE.MeshStandardMaterial({ color: '#121316', roughness: 0.35, metalness: 0.05 });
  visual.ownedMaterials?.push(top, legs, shoes);
  const under = (node, anc) => {
    for (let p = node; p; p = p.parent) if (p === anc) return true;
    return false;
  };
  const hands = [n.handL, n.handR].filter(Boolean);
  visual.root.traverse((c) => {
    if (!c.isMesh || c.isSkinnedMesh || c === visual.shadowMesh) return;
    if (visual.modelAlign && !under(c, visual.modelAlign)) return;
    if ((n.head && under(c, n.head)) || hands.some((h) => under(c, h))) return;
    if (String(c.name).split('+').some((x) => /^(Boot|Sole)/.test(x))) {
      c.material = shoes;
      return;
    }
    c.material = n.torso && under(c, n.torso) ? top : legs;
  });
  refreshKlocuchSkin(visual.modelAlign || visual.root);
  if (n.polo) n.polo.visible = false;
}

const STAR_GEOS = new Map(); // radius -> ShapeGeometry (shared, kept)

/** The staff's clothes: the club's navy top and trousers, the white star with the small gold one on his left. */
export function dressStaff(visual) {
  dressGuide(visual, { bib: BF_NAVY, trousers: BF_TROUSERS });
  const torso = visual.nodes?.torso;
  if (!torso) return;
  const D = visual.figure?.dims || {};
  const w = D.torsoW || 0.82;
  const h = D.torsoH || 0.74;
  const star = (r, x, y, color) => {
    if (!STAR_GEOS.has(r)) {
      const shape = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 5;
        const q = i % 2 ? r * 0.42 : r;
        shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q);
      }
      STAR_GEOS.set(r, new THREE.ShapeGeometry(shape));
    }
    const mesh = new THREE.Mesh(STAR_GEOS.get(r), new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
    mesh.position.set(x, y, (D.torsoD || 0.45) / 2 + 0.008);
    mesh.name = 'StaffStar';
    visual.ownedMaterials?.push(mesh.material);
    torso.add(mesh);
  };
  star(w * 0.12, w * 0.22, h * 0.64, '#FFFFFF');
  star(w * 0.035, w * 0.22, h * 0.83, '#E2B33C');
}

/** A guide's face: a roster man not in either six (the visitors' coach's look for their guide). */
function guideData(roster, red, blue, team) {
  const base = rivalCoachData(roster, red, blue);
  if (team === 'blue') return { ...base, display: 'Przewodnik' };
  const used = new Set([...(red || []), ...(blue || [])].map((p) => p?.slug).filter(Boolean));
  const pool = (roster || []).filter((p) => p && !used.has(p.slug) && p.pos !== 'Bramkarze');
  const pick = pool[Math.floor(pool.length / 2)] || base;
  return { ...pick, display: 'Przewodnik', surname: '', num: '', hairStyle: pick.hairStyle || 'short_crop' };
}
