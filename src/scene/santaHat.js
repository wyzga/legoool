// Świąteczne cieszynki: in a snowy match during the Christmas season (SANTA_SEASON, the player's local
// date) the goal scorer celebrates in a Santa hat. GoalCelebrations (scene/celebrations.js) puts it on
// his head node when the celebration starts and takes it off when the goal sequence ends.
//
// The hat is built in the head node's local space (the minifig head: ±0.49 wide, hair top ~0.73,
// +Y up, +Z = the way he faces): a white fur brim over the hair, a red cone that flops backwards
// and a white bobble on its tip. It pops on with a little overshoot.
//
// Debug (?debug=1 or not): ?xmas=1 forces the season on, ?xmas=0 off.

import * as THREE from 'three';

// month 1..12, day: inclusive range of the season
export const SANTA_SEASON = Object.freeze({ from: Object.freeze([12, 3]), to: Object.freeze([12, 26]) });

const POP_SEC = 0.42;
const FLOP = 1.2; // rad the tip flops over to the side

function seasonOverride() {
  try {
    const v = new URLSearchParams(window.location.search).get('xmas');
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    // no URL
  }
  return null;
}

/** Is `date` (local time) inside the Christmas season? */
export function isSantaSeason(date = new Date()) {
  const forced = seasonOverride();
  if (forced != null) return forced;
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  const from = SANTA_SEASON.from[0] * 100 + SANTA_SEASON.from[1];
  const to = SANTA_SEASON.to[0] * 100 + SANTA_SEASON.to[1];
  return md >= from && md <= to;
}

/** The scorer gets the hat: snow on the pitch and the season is on. */
export function wantsSantaHat(weatherKind, date = new Date()) {
  return weatherKind === 'snow' && isSantaSeason(date);
}

let shared = null;
function parts() {
  if (shared) return shared;
  const red = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.42, metalness: 0 });
  // the fur stays white under the night floodlights
  const fur = new THREE.MeshStandardMaterial({ color: 0xf6f8fc, roughness: 0.95, metalness: 0, emissive: 0x3a3e46 });
  shared = {
    red,
    fur,
    brim: new THREE.CylinderGeometry(0.535, 0.545, 0.17, 28),
    body: new THREE.CylinderGeometry(0.21, 0.47, 0.5, 24),
    tip: new THREE.ConeGeometry(0.21, 0.58, 20),
    bobble: new THREE.IcosahedronGeometry(0.135, 1),
  };
  return shared;
}

function mesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A hat on a minifig head node; update(dt) pops it on, remove() takes it off. */
export class SantaHat {
  constructor(headNode) {
    const p = parts();
    this.node = headNode;
    this.t = 0;
    const g = new THREE.Group();
    g.name = 'SantaHat';
    g.position.set(0, 0.6, -0.02);
    g.rotation.x = -0.12; // sits a little back on the head

    const brim = mesh(p.brim, p.fur);
    brim.scale.z = 0.94;
    brim.position.y = 0.04;
    g.add(brim);

    const body = mesh(p.body, p.red);
    body.position.y = 0.37;
    g.add(body);

    // the floppy end: hinged at the top of the body, flopping over to one side (bobble by his ear,
    // seen from the front) and a little back
    const hinge = new THREE.Group();
    hinge.position.y = 0.6;
    hinge.rotation.set(-0.3, 0, FLOP);
    const tip = mesh(p.tip, p.red);
    tip.position.y = 0.27;
    hinge.add(tip);
    const bobble = mesh(p.bobble, p.fur);
    bobble.position.y = 0.58;
    hinge.add(bobble);
    g.add(hinge);
    this.hinge = hinge;

    g.scale.setScalar(0.001);
    this.group = g;
    headNode.add(g);
  }

  update(dt) {
    if (!this.group) return;
    this.t += dt;
    const u = Math.min(1, this.t / POP_SEC);
    // ease-out-back: a little overshoot as it lands on his head
    const k = 1.9;
    const s = 1 + (k + 1) * Math.pow(u - 1, 3) + k * Math.pow(u - 1, 2);
    this.group.scale.setScalar(Math.max(0.001, s));
    // the end swings with his moves
    this.hinge.rotation.z = FLOP + Math.sin(this.t * 7.5) * 0.12 * Math.exp(-this.t * 0.4) + Math.sin(this.t * 3.1) * 0.05;
  }

  remove() {
    if (!this.group) return;
    this.group.removeFromParent();
    this.group = null;
  }
}
