// BLIND FUTBOL (game/blindFootball.js): the look of the mode on the R22 stadium.
//   - the boards along both touchlines (BLIND.BOARD_H high): brick panels, white with a Wisła-blue foot and a
//     red top rail, studs along the top;
//   - blindfolds: a black band over the eyes of every outfield player (the keepers see), on the head node;
//   - the guides: one of each side behind the goal his side attacks (they change ends with the teams), in
//     his side's jacket; on his call (blind_guide) he taps the posts with both arms out at them.
// Presentation only, offline (main.js: setBlind); the engine events come through handleEvent.
import * as THREE from 'three';
import { PITCH } from '../game/constants.js';
import { BLIND } from '../game/blindFootball.js';
import { rivalCoachData } from './coach.js';
import { refreshKlocuchSkin } from './klocuchFigure.js';

const PANEL = 2.4; // m: one board panel
const DEPTH = 0.2;
const FOOT = 0.22; // the blue foot of a panel
const RAIL = 0.07; // the red rail on top
const STUD_STEP = 0.4;
const WHITE = 0xf4f2ec;
const BLUE = 0x163d8c;
const RED = 0xc8102e;

export const GUIDE = Object.freeze({
  BEHIND: PITCH.GOAL_DEPTH + 0.95, // m behind the goal line
  TAP_SEC: 0.9, // his arms out at the posts
});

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
    this._buildBoards();
    this.bandMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.85, metalness: 0 });
    this._owned.push(this.bandMat);
  }

  _buildBoards() {
    const n = Math.round(PITCH.LENGTH / PANEL);
    const len = PITCH.LENGTH / n;
    const H = BLIND.BOARD_H;
    const z0 = PITCH.HALF_WIDTH + 0.06 + DEPTH / 2;
    const parts = [
      { h: FOOT, y: FOOT / 2, color: BLUE },
      { h: H - FOOT - RAIL, y: FOOT + (H - FOOT - RAIL) / 2, color: WHITE },
      { h: RAIL, y: H - RAIL / 2, color: RED },
    ];
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 });
    const count = n * 2 * parts.length;
    const panels = new THREE.InstancedMesh(geo, mat, count);
    panels.name = 'BlindBoards';
    panels.castShadow = true;
    panels.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    let i = 0;
    for (const side of [-1, 1]) {
      for (let k = 0; k < n; k++) {
        const x = -PITCH.HALF_LENGTH + len * (k + 0.5);
        for (const part of parts) {
          // (a hair narrower than the panel: the joints between the bricks show)
          m.compose(p.set(x, part.y, side * z0), q, s.set(len - 0.035, part.h, DEPTH));
          panels.setMatrixAt(i, m);
          // every other white panel a touch warmer: the boards read as bricks, not one strip
          c.setHex(part.color);
          if (part.color === WHITE && k % 2) c.multiplyScalar(0.94);
          panels.setColorAt(i, c);
          i++;
        }
      }
    }
    this.group.add(panels);
    const studGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12);
    const studMat = new THREE.MeshStandardMaterial({ color: RED, roughness: 0.45, metalness: 0 });
    const per = Math.floor(PITCH.LENGTH / STUD_STEP);
    const studs = new THREE.InstancedMesh(studGeo, studMat, per * 2);
    studs.name = 'BlindBoardStuds';
    let j = 0;
    for (const side of [-1, 1]) {
      for (let k = 0; k < per; k++) {
        m.compose(p.set(-PITCH.HALF_LENGTH + STUD_STEP * (k + 0.5), H + 0.025, side * z0), q, s.set(1, 1, 1));
        studs.setMatrixAt(j++, m);
      }
    }
    this.group.add(studs);
    this._owned.push(geo, mat, studGeo, studMat);
    this.boards = panels;
  }

  /** The match starts / ends (roster: the guides' faces). */
  setActive(on, { roster = [], redSquad = [], blueSquad = [] } = {}) {
    this.active = Boolean(on);
    this.group.visible = this.active;
    this._clearGuides();
    this._clearBands();
    if (!this.active) return;
    const factory = this.world.playerFactory;
    if (!factory || factory.ready === false) return;
    for (const team of ['red', 'blue']) {
      try {
        const data = guideData(roster, redSquad, blueSquad, team);
        const v = factory.createPlayerVisual({ id: `blind_guide_${team}`, team, slot: 5, isGK: false, playerData: data });
        const kit = team === 'blue' ? (blueSquad || []).find((p) => p?.kit && !p.isGK)?.kit : null;
        dressGuide(v, { bib: team === 'red' ? '#C8102E' : kit?.jersey || '#1D5BD8', trousers: '#1B1D24' });
        v.official = true;
        for (const key of ['controlRingGroup', 'passRingMesh', 'teamRingMesh', 'hintRingMesh', 'nametagSprite']) if (v[key]) v[key].visible = false;
        v.root.name = `BlindGuide_${team}`;
        const g = { visual: v, tap: 0, call: null, state: { id: `blind_guide_${team}`, team, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, animState: 'idle', isControlled: false, hasBall: false } };
        v.poseOverride = (vis) => guidePose(vis, g);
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
    if (!this.active || evt?.type !== 'blind_guide') return;
    const g = this.guides[evt.team];
    if (!g) return;
    g.tap = GUIDE.TAP_SEC;
    g.call = evt.call;
  }

  update(state, dt) {
    if (!this.active || !state) return;
    const world = this.world;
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
      const spot = guideSpot(dirs[team] || (team === 'red' ? 1 : -1));
      g.tap = Math.max(0, g.tap - dt);
      const s = g.state;
      s.pos.x = spot.x;
      s.pos.z = spot.z;
      // he faces the pitch, turned a little to the ball
      const bx = state.ball?.pos?.x ?? 0;
      const bz = state.ball?.pos?.z ?? 0;
      s.yaw = Math.atan2(bx - spot.x, bz - spot.z);
      g.visual.root.visible = !hide;
      g.visual.sync(s, Math.max(dt, 0.0001), { elapsed: world.elapsed || 0, match: state, yawConvention: 'z_forward' });
    }
  }

  dispose() {
    this.setActive(false);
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

/** The guide's tap: both arms out at the posts, a short beat of the hands; at rest the arms hang. */
function guidePose(v, g) {
  const n = v.nodes;
  if (!n?.armL || g.tap <= 0) return;
  const k = Math.min(1, g.tap / 0.15, (GUIDE.TAP_SEC - g.tap) / 0.12 + 0.2);
  const beat = Math.sin((GUIDE.TAP_SEC - g.tap) * 22) * 0.12;
  n.armL.rotation.x = -1.35 * k + beat;
  n.armR.rotation.x = -1.35 * k - beat;
  n.armL.rotation.z = -0.55 * k;
  n.armR.rotation.z = 0.55 * k;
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
