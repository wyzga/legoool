// The match referee's Klocuch (logic: game/referee.js). Built by PlayerMeshFactory like the players and
// dressed like the intro referee (black kit, no prints, own boots; a fluorescent yellow shirt when Wisła
// plays in its black third kit, i.e. the Twierdza derby with Pasiaki), with the same face. It runs the
// players' procedural gait; its signals go through PlayerVisual.gesture (an upper-body layer over the
// gait): whistle to the mouth, an arm pointing (free-kick direction, penalty spot, centre after a goal),
// a yellow / red card held up above the head, both arms swept forward for PRZYWILEJ KORZYŚCI (advantagePose).
// No ring, arrow or name tag (never controlled).
//
// attachReferee({ world, roster }) wraps world.spawnMatchTeams (new mesh per match), world.syncState
// (pose / position before the frame renders; nothing while paused, slow motion like the players) and
// world.dispose, so scene/world.js itself is untouched. main.js feeds the logic: update(state, simDt)
// after engine.update and handleEvent(evt) for every match event.
import * as THREE from 'three';
import { Referee } from '../game/referee.js';
import { refreshKlocuchSkin } from './klocuchFigure.js';
import { t } from '../i18n.js';
import { eraOfWorld, refereeKitOf, showsCards } from '../game/retroEra.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/** Which shirt the referee wears: 'yellow' when Wisła (red side) plays in black, so he never matches them. */
export function refereeKitFor(red = []) {
  return (red || []).some((p) => p?.kitVariant === 'black') ? 'yellow' : 'black';
}

/** The referee's face / hair: a roster player who is in neither squad (same pick as the intro). */
export function pickRefereeData(roster = [], red = [], blue = []) {
  const used = new Set([...(red || []), ...(blue || [])].map((p) => p?.slug).filter(Boolean));
  const pool = (roster || []).filter((p) => p && !used.has(p.slug) && p.pos !== 'Bramkarze');
  const base = pool[Math.floor(pool.length / 2)] || roster?.[0] || {};
  return {
    ...base,
    kitVariant: undefined,
    refereeKit: refereeKitFor(red),
    display: t('Sędzia'),
    surname: t('SĘDZIA'),
    num: '',
    hairStyle: base.hairStyle,
  };
}

const REF_SHIRT = {
  black: { color: 0x15171c, roughness: 0.32, metalness: 0.02 },
  // fluorescent referee yellow (no emissive: it stays batchable with the other plain parts, klocuchFigure.js)
  yellow: { color: 0xeaf51c, roughness: 0.4, metalness: 0.02 },
  // MECZ Z 1932 (retroEra.js refereeKitOf): a black wool jacket (a white collar added on top: RefereeVisual)
  jacket1932: { color: 0x1b1b20, roughness: 0.86, metalness: 0 },
};

/**
 * Referee kit: every non-head, non-skin material on the rig (boots and soles stay). Black shorts and socks;
 * the shirt is black, or fluorescent yellow (kit 'yellow') when Wisła wears black.
 */
export function dressReferee(visual, kit = 'black') {
  const head = visual.nodes?.head;
  let skinMat = null;
  visual.nodes?.handR?.traverse((c) => {
    if (!skinMat && c.isMesh) skinMat = c.material;
  });
  const shirt = new THREE.MeshStandardMaterial(REF_SHIRT[kit] || REF_SHIRT.black);
  const shorts = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.36, metalness: 0.02 });
  visual.ownedMaterials.push(shirt, shorts);
  // shorts: the legs and the pelvis piece (the torso and arms hang under the hips node too, so not by node)
  const legNodes = [visual.nodes?.legL, visual.nodes?.legR].filter(Boolean);
  const under = (node, anc) => {
    for (let p = node; p; p = p.parent) if (p === anc) return true;
    return false;
  };
  visual.root.traverse((c) => {
    // the figure's parts (skinned meshes are rebuilt from them below)
    if (!c.isMesh || c.isSkinnedMesh || c === visual.shadowMesh) return;
    if (head && under(c, head)) return;
    if (!under(c, visual.modelAlign)) return;
    if (c.material === skinMat) return;
    if (/^(Boot|Sole)/.test(c.name)) return; // keep the boots
    const isLeg = /^Hips/.test(c.name) || legNodes.some((n) => under(c, n));
    c.material = isLeg ? shorts : shirt;
  });
  refreshKlocuchSkin(visual.modelAlign || visual.root);
  if (visual.nodes?.polo) visual.nodes.polo.visible = false;
}

// gesture poses (PlayerVisual channels; arms: x < 0 forward / up, spr = out to the side)
// (the torso turns the right shoulder in so the fist reaches the mouth in front of the big head)
const WHISTLE_POSE = { armR: -1.62, sprR: 0.4, elbR: 1.0, twist: 0.42, armL: 0.08, sprL: 0.12, elbL: 0.25 };
const CARD_POSE = { armR: -3.0, sprR: -0.1, elbR: 0.04, armL: 0.05, sprL: 0.1, elbL: 0.2, nod: -0.1, twist: 0 };
const CARD_COLORS = { yellow: 0xffd21a, red: 0xe01822 };
// 1932 (no cards until 1970): a wagged finger, then the name in the black notebook (left hand up at the chest, the
// right one writing); a sending-off: the wag, then the arm out to the touchline (rules as ever: game/referee.js)
const WAG_SEC = 0.85;
const NOTE_POSE = { armL: -1.05, sprL: -0.32, elbL: 1.45, armR: -0.95, sprR: 0.3, elbR: 1.35, nod: 0.3, twist: 0.05 };
const OFF_POSE = { armR: -1.62, sprR: -1.15, elbR: 0.04, armL: 0.06, sprL: 0.1, elbL: 0.25, nod: -0.06 };// Klockowy VAR (game/varCore.js): hand cupped at the ear (listening to the VAR room), hands behind the back
// bent over the monitor, the TV rectangle drawn with both hands, arms crossing to wave a penalty off
const EAR_POSE = { armR: -1.75, sprR: -0.62, elbR: 2.15, twist: -0.12, head: -0.22, nod: 0.08, armL: 0.12, sprL: 0.3, elbL: 0.9 };
const WATCH_POSE = { armL: 0.55, armR: 0.55, sprL: 0.12, sprR: -0.12, elbL: 1.1, elbR: 1.1, nod: 0.32, lean: 0.2 };
const TV_PERIOD = 1.05;
// KLOCKOWA PIANKA SĘDZIEGO (game/referee.js 'spray'): bent over, the can in the right mitten aimed at the turf;
// the dot under the ball a little lower, the line walked with a small sweep of the arm
const SPRAY_POSE = { armR: -0.62, sprR: 0.1, elbR: 0.32, armL: 0.32, sprL: 0.2, elbL: 0.55, lean: 0.44, nod: 0.36, twist: 0.12 };
const VAR_GESTURES = new Set(['ear', 'watch', 'tv', 'no']);

/**
 * Klockowy VAR gesture channels into pose (PlayerVisual.gesture), t = seconds into it, dur = its length;
 * returns the layer weight. Also used on the players (game/varReview.js: appeals for the TV, waving it off).
 */
export function varGesturePose(kind, t, dur, pose) {
  if (kind === 'ear' || kind === 'watch') {
    Object.assign(pose, kind === 'ear' ? EAR_POSE : WATCH_POSE);
    if (kind === 'ear') pose.head += Math.sin(t * 2.2) * 0.08; // listening, a little nod along
    else pose.head = Math.sin(t * 1.3) * 0.12;
    return smooth(0, 0.22, t);
  }
  if (kind === 'tv') {
    // index fingers trace the screen: top edge out, down the sides, bottom edge in, up again
    const u = (t % TV_PERIOD) / TV_PERIOD;
    const hi = -1.95;
    const lo = -1.2;
    const wide = 0.62;
    let arm;
    let spr;
    if (u < 0.3) {
      arm = hi;
      spr = wide * smooth(0, 0.3, u);
    } else if (u < 0.5) {
      arm = hi + (lo - hi) * smooth(0.3, 0.5, u);
      spr = wide;
    } else if (u < 0.8) {
      arm = lo;
      spr = wide * (1 - smooth(0.5, 0.8, u));
    } else {
      arm = lo + (hi - lo) * smooth(0.8, 1, u);
      spr = 0;
    }
    Object.assign(pose, { armL: arm, armR: arm, sprL: 0.1 + spr, sprR: -0.1 - spr, elbL: 0.12, elbR: 0.12, nod: -0.06, twist: 0 });
    return smooth(0, 0.2, t);
  }
  if (kind === 'no') {
    // waving it off: straight arms swinging across each other in front of the hips, head shaking
    const sw = Math.sin(t * 9);
    Object.assign(pose, { armL: -1.05, armR: -1.05, sprL: 0.6 * sw, sprR: -0.6 * sw, elbL: 0.06, elbR: 0.06, head: Math.sin(t * 9 + 1.2) * 0.3, twist: 0 });
    return smooth(0, 0.2, t) * (1 - smooth(dur - 0.3, dur, t));
  }
  return 0;
}

/**
 * PRZYWILEJ KORZYŚCI: both arms sweep up from the hips to straight out in front (a little above the shoulder),
 * spread a touch, toward rel (rad, + = his left) where the play goes on; t / dur as the other gestures. Writes
 * pose, returns the layer weight.
 */
export function advantagePose(t, dur, rel = 0, elev = 0.18, pose = {}) {
  const sweep = smooth(0, 0.38, t); // from low at the hips to out in front
  const arm = -0.35 + (-Math.PI / 2 - elev + 0.35) * sweep;
  const turn = clamp(rel, -1.1, 1.1) * sweep;
  const spread = 0.34 + 0.06 * Math.sin(t * 5) * sweep; // a little "go on, go on" pump
  Object.assign(pose, {
    armL: arm,
    armR: arm,
    sprL: spread + turn,
    sprR: -spread + turn,
    elbL: 0.06,
    elbR: 0.06,
    twist: clamp(rel * 0.35, -0.4, 0.4),
    head: clamp(rel * 0.6, -0.8, 0.8),
    nod: -0.05,
  });
  return smooth(0, 0.16, t) * (1 - smooth(dur - 0.35, dur, t));
}
const T_OCC_DIST = 6.5; // cinematic / replay cameras: hidden when this close in front of the lens

export class RefereeVisual {
  constructor(factory, playerData, { era = null } = {}) {
    const v = factory.createPlayerVisual({ id: 'referee', team: 'red', slot: 3, isGK: false, playerData });
    this.era = era;
    this.noCards = !showsCards(era);
    const periodKit = refereeKitOf(era);
    dressReferee(v, periodKit || playerData?.refereeKit);
    this._extraGeos = [];
    this._extraMats = [];
    if (periodKit) this._addCollar(v);
    v.official = true;
    v.controlRingGroup.visible = false;
    v.passRingMesh.visible = false;
    v.teamRingMesh.visible = false;
    v.nametagSprite.visible = false;
    this.visual = v;
    this.root = v.root;
    this.root.name = 'Referee';

    // the card, held in the right mitten (sticks out past the fingertips)
    this.cardMat = new THREE.MeshStandardMaterial({ color: CARD_COLORS.yellow, roughness: 0.4, metalness: 0, emissive: CARD_COLORS.yellow, emissiveIntensity: 0.4 });
    this.cardGeo = new THREE.BoxGeometry(0.24, 0.33, 0.018);
    this.card = new THREE.Mesh(this.cardGeo, this.cardMat);
    this.card.name = 'RefereeCard';
    this.card.castShadow = true;
    this.card.position.set(0, -0.33, 0.01);
    this.card.visible = false;
    v.nodes?.handR?.add(this.card);

    // KLOCKOWA PIANKA: the white brick spray can (a stud on its cap, a grey nozzle at the bottom end, which
    // points at the turf when the arm is down), only in his hand while he sprays
    this.canMats = [
      new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.35, metalness: 0.05 }),
      new THREE.MeshStandardMaterial({ color: 0x8a96a6, roughness: 0.5, metalness: 0.2 }),
      new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.45, metalness: 0 }),
    ];
    this.canGeos = [new THREE.CylinderGeometry(0.065, 0.065, 0.2, 12), new THREE.CylinderGeometry(0.03, 0.038, 0.05, 8), new THREE.CylinderGeometry(0.068, 0.068, 0.022, 12)];
    this.can = new THREE.Group();
    this.can.name = 'RefereeSprayCan';
    const body = new THREE.Mesh(this.canGeos[0], this.canMats[0]);
    const nozzle = new THREE.Mesh(this.canGeos[1], this.canMats[1]);
    nozzle.position.y = -0.125;
    const band = new THREE.Mesh(this.canGeos[2], this.canMats[2]); // a red band round the can
    band.position.y = 0.04;
    const stud = new THREE.Mesh(this.canGeos[1], this.canMats[0]);
    stud.position.y = 0.118;
    stud.scale.set(1.2, 0.5, 1.2);
    for (const m of [body, nozzle, band, stud]) {
      m.castShadow = true;
      this.can.add(m);
    }
    this.can.position.set(0, -0.24, 0.03);
    this.can.visible = false;
    v.nodes?.handR?.add(this.can);

    // 1932: the black notebook (left mitten), shown while he notes a name
    this.notebook = null;
    if (this.noCards) {
      const g = new THREE.BoxGeometry(0.17, 0.23, 0.035);
      const m = new THREE.MeshStandardMaterial({ color: 0x141210, roughness: 0.7, metalness: 0 });
      const band = new THREE.MeshStandardMaterial({ color: 0x5a4a36, roughness: 0.8, metalness: 0 });
      const bg = new THREE.BoxGeometry(0.02, 0.235, 0.04);
      this._extraGeos.push(g, bg);
      this._extraMats.push(m, band);
      this.notebook = new THREE.Group();
      this.notebook.name = 'RefereeNotebook';
      const book = new THREE.Mesh(g, m);
      const strap = new THREE.Mesh(bg, band);
      strap.position.x = 0.055;
      this.notebook.add(book, strap);
      this.notebook.position.set(0, -0.3, 0.02);
      this.notebook.visible = false;
      v.nodes?.handL?.add(this.notebook);
    }

    this.gesture = { pose: {}, w: 0 };
    v.gesture = this.gesture;
    this.state = {
      id: 'referee',
      team: 'ref',
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      speed: 0,
      animState: 'idle',
      isControlled: false,
      hasBall: false,
      isPassTarget: false,
    };
    this._tp = null;
    this._replay = false;
    this._pointSide = 0;
    this._gKey = null;
    this.noOcclude = false; // debug / capture: never hidden by the occluder check
    this.featured = false; // a shot about him (VAR review): never hidden either
  }

  /** 1932: a white shirt collar showing above the jacket (a thin band round the top of the torso). */
  _addCollar(v) {
    const torso = v.nodes?.torso;
    if (!torso) return;
    let tm = null;
    torso.traverse((c) => {
      if (!tm && c.isMesh && /^TorsoMesh/.test(String(c.name))) tm = c;
    });
    const geo = tm?.geometry;
    if (!geo) return;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const b = geo.boundingBox;
    const w = b.max.x - b.min.x;
    const d = b.max.z - b.min.z;
    const g = new THREE.BoxGeometry(w * 0.56, 0.075, d + 0.025);
    const m = new THREE.MeshStandardMaterial({ color: 0xf3f1ea, roughness: 0.5, metalness: 0 });
    this._extraGeos.push(g);
    this._extraMats.push(m);
    const collar = new THREE.Mesh(g, m);
    collar.name = 'RefereeCollar1932';
    collar.position.y = tm.position.y + b.max.y - 0.02;
    collar.castShadow = false;
    torso.add(collar);
  }

  /** snap: matchState.referee (live or replayed). */
  sync(snap, step, { ballPos = null, match = null, elapsed = 0, camera = null, cinematic = false } = {}) {
    const v = this.visual;
    if (!snap) {
      this.root.visible = false;
      return;
    }
    const replay = Boolean(match?.replay);
    if (snap.tp !== this._tp || replay !== this._replay) {
      // kick-off reset / cut into or out of a replay: snap, no slide across the pitch
      v.hasSynced = false;
      this._tp = snap.tp;
      this._replay = replay;
    }
    const s = this.state;
    s.pos.x = snap.x;
    s.pos.z = snap.z;
    s.vel.x = snap.vx;
    s.vel.z = snap.vz;
    s.yaw = snap.yaw;
    s.speed = snap.speed;
    s.animState = snap.anim || 'idle';
    this._gesturePose(snap);
    v.sync(s, step, { ballPos, elapsed, match, yawConvention: 'z_forward' });
    v.controlRingGroup.visible = false;
    v.passRingMesh.visible = false;
    v.teamRingMesh.visible = false;
    v.nametagSprite.visible = false;
    this.root.visible = !(camera && (cinematic || replay) && !this.noOcclude && !this.featured && this._occludes(camera));
  }

  /** Close-up / replay cameras: out of the picture while he stands right in front of the lens. */
  _occludes(camera) {
    const e = camera.matrixWorld.elements; // camera looks down its -Z
    let fx = -e[8];
    let fz = -e[10];
    const fl = Math.hypot(fx, fz);
    if (fl < 0.2) return false; // looking straight down: nothing to block
    fx /= fl;
    fz /= fl;
    const rx = this.root.position.x - camera.position.x;
    const rz = this.root.position.z - camera.position.z;
    const along = rx * fx + rz * fz;
    if (along < -0.3) return false;
    if (along < 0.6) return Math.hypot(rx, rz) < 1.4; // at the lens
    if (along > T_OCC_DIST) return false;
    return Math.abs(rx * fz - rz * fx) < 0.85 + 0.1 * along;
  }

  _gesturePose(snap) {
    const g = this.gesture;
    const kind = snap.g;
    const t = snap.gT || 0;
    const dur = snap.gDur || 0;
    const key = kind ? `${kind}:${snap.tp}` : null;
    this.can.visible = false;
    if (this.notebook) this.notebook.visible = false;
    if (!kind || dur <= 0) {
      g.w = 0;
      this.card.visible = false;
      this._gKey = null;
      return;
    }
    const pose = g.pose;
    for (const k in pose) delete pose[k];
    if (kind === 'spray') {
      // KLOCKOWA PIANKA: bent over the ball / walking the line, the can out (short ins and outs: he goes
      // straight from the dot to the line)
      g.w = smooth(0, 0.16, t) * (1 - smooth(dur - 0.16, dur, t));
      Object.assign(pose, SPRAY_POSE);
      if (snap.gPart === 'dot') {
        pose.lean += 0.12;
        pose.armR += 0.18;
        pose.sprR += Math.sin(t * 14) * 0.1; // a little circle round the ball
      } else {
        pose.sprR += Math.sin(t * 7) * 0.14; // the sweep along the line
      }
      this.card.visible = false;
      this.can.visible = g.w > 0.25;
      this._gKey = `${kind}:${snap.tp}`;
      return;
    }
    if (kind === 'whistle') {
      // hand at the mouth fast (the sound plays on the event), down again after
      g.w = smooth(0, 0.1, t) * (1 - smooth(dur - 0.25, dur, t));
      Object.assign(pose, WHISTLE_POSE);
      this.card.visible = false;
    } else if (kind === 'card' && this.noCards) {
      // 1932: the finger wagged at him, then the notebook (a caution) or the arm to the touchline (off)
      g.w = smooth(0, 0.22, t) * (1 - smooth(dur - 0.3, dur, t));
      this.card.visible = false;
      if (t < WAG_SEC) {
        Object.assign(pose, { armR: -1.95, sprR: -0.08 + Math.sin(t * 16) * 0.2, elbR: 0.55, armL: 0.06, sprL: 0.12, elbL: 0.25, nod: -0.06, head: Math.sin(t * 16) * 0.05 });
        if (this.notebook) this.notebook.visible = false;
      } else if (snap.card === 'red') {
        Object.assign(pose, OFF_POSE);
        pose.head = -0.5;
        if (this.notebook) this.notebook.visible = false;
      } else {
        Object.assign(pose, NOTE_POSE);
        pose.sprR += Math.sin(t * 11) * 0.05; // the pencil
        pose.elbR += Math.sin(t * 7) * 0.04;
        if (this.notebook) this.notebook.visible = g.w > 0.3;
      }
    } else if (kind === 'card') {
      g.w = smooth(0, 0.28, t) * (1 - smooth(dur - 0.3, dur, t));
      Object.assign(pose, CARD_POSE);
      const col = CARD_COLORS[snap.card] || CARD_COLORS.yellow;
      this.cardMat.color.setHex(col);
      this.cardMat.emissive.setHex(col);
      this.card.visible = g.w > 0.35;
    } else if (kind === 'panic' || kind === 'cower') {
      // the dragon on the pitch (game/smoczyca.js): arms flailing over his head / hands on his head
      g.w = 1;
      if (kind === 'panic') {
        Object.assign(pose, { armL: -2.55 + 0.45 * Math.sin(t * 15), armR: -2.55 + 0.45 * Math.sin(t * 15 + Math.PI), sprL: 0.55, sprR: -0.55, elbL: 0.5, elbR: 0.5 });
      } else {
        Object.assign(pose, { armL: -2.95, armR: -2.95, sprL: -0.12, sprR: 0.12, elbL: 0.25, elbR: 0.25, nod: 0.2 });
      }
      this.card.visible = false;
    } else if (VAR_GESTURES.has(kind)) {
      g.w = varGesturePose(kind, t, dur, pose);
      this.card.visible = false;
    } else if (kind === 'advantage') {
      // PRZYWILEJ KORZYŚCI (game/referee.js): both arms swept up and forward, palms out, the way the fouled side
      // attacks (gDir); held over his run, then down. The sweep turns with him toward that way (spr).
      g.w = advantagePose(t, dur, wrapAngle((snap.gDir || 0) - this.visual.curYaw), snap.gElev || 0, pose);
      this.card.visible = false;
    } else if (kind === 'point') {
      g.w = smooth(0.05, 0.3, t) * (1 - smooth(dur - 0.3, dur, t));
      const rel = wrapAngle((snap.gDir || 0) - this.visual.curYaw);
      // which arm: picked when the signal starts (no swapping arms mid-signal)
      if (this._gKey !== key || t < 0.06) this._pointSide = rel > 0.15 ? 1 : -1;
      const phi = clamp(Math.abs(rel), 0, 1.7);
      const arm = -Math.PI / 2 - (snap.gElev || 0);
      if (this._pointSide > 0) {
        pose.armL = arm;
        pose.sprL = rel > 0 ? phi : 0;
        pose.elbL = 0.04;
        pose.armR = 0.06;
        pose.sprR = -0.1;
        pose.elbR = 0.25;
      } else {
        pose.armR = arm;
        pose.sprR = rel < 0 ? -phi : 0;
        pose.elbR = 0.04;
        pose.armL = 0.06;
        pose.sprL = 0.1;
        pose.elbL = 0.25;
      }
      pose.head = clamp(rel, -0.7, 0.7);
      this.card.visible = false;
    }
    this._gKey = key;
  }

  dispose() {
    this.root.parent?.remove(this.root);
    this.notebook?.parent?.remove(this.notebook);
    for (const g of this._extraGeos) g.dispose();
    for (const m of this._extraMats) m.dispose();
    this.card.parent?.remove(this.card);
    this.cardGeo.dispose();
    this.cardMat.dispose();
    this.can.parent?.remove(this.can);
    for (const g of this.canGeos) g.dispose();
    for (const m of this.canMats) m.dispose();
    this.visual.dispose();
  }
}

/** Hooks the referee into the world (see the header); returns { referee, update, handleEvent, visual }. */
export function attachReferee({ world, roster = [] } = {}) {
  if (!world) return null;
  const referee = new Referee({
    getCameraSide: () => world.cameraController?.side ?? 1,
    getCameraPos: () => world.cameraController?.camera?.position || null,
  });
  let rv = null;

  const spawn = world.spawnMatchTeams;
  world.spawnMatchTeams = function refereeSpawn(redSquad = [], blueSquad = [], ...rest) {
    const r = spawn.call(this, redSquad, blueSquad, ...rest);
    try {
      rv?.dispose();
      rv = null;
      if (this.playerFactory?.ready !== false) {
        rv = new RefereeVisual(this.playerFactory, pickRefereeData(roster, redSquad, blueSquad), { era: eraOfWorld(this) });
        rv.root.visible = false; // until the first referee snapshot
        this.playersGroup.add(rv.root);
      }
    } catch (err) {
      console.warn('[referee] mesh not built:', err);
      rv = null;
    }
    this.refereeVisual = rv;
    return r;
  };

  const sync = world.syncState;
  world.syncState = function refereeSync(matchState, dt = 0.016, ...rest) {
    if (rv && !this.disposed && matchState && !this.draftMode) {
      // same clocks as the players in world.syncState: frozen while paused, slow motion at timeScale
      const frozen = Boolean(this.frozen);
      if (!frozen) {
        const realStep = clamp(dt || 0.016, 0.001, 0.05);
        const ts = Number.isFinite(this.timeScale) ? clamp(this.timeScale, 0, 1) : 1;
        const cc = this.cameraController;
        rv.sync(matchState.referee, Math.max(realStep * ts, 0.0001), {
          ballPos: matchState.ball?.pos || null,
          match: matchState,
          elapsed: this.elapsed,
          camera: cc?.camera || null,
          cinematic: Boolean(cc?.cinematic) || Boolean(this.hideDecor),
        });
        // a film that runs right through his spot (the legend's run, game/superShot.js) sends him off screen
        // TRENING (main.js sets noReferee): no referee on the training ground
        if (this.hideReferee || this.noReferee) rv.root.visible = false;
      }
    }
    return sync.call(this, matchState, dt, ...rest);
  };

  const disp = world.dispose;
  world.dispose = function refereeDispose(...args) {
    rv?.dispose();
    rv = null;
    return disp.call(this, ...args);
  };

  const api = {
    referee,
    update: (state, simDt) => referee.update(state, simDt),
    handleEvent: (evt) => referee.handleEvent(evt),
    get visual() {
      return rv;
    },
  };
  try {
    if (new URLSearchParams(window.location.search).get('debug') === '1') window.__referee = api;
  } catch {
    // no window
  }
  return api;
}
