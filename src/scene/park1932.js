// PARK GIER TS WISŁA 1932 (POWROTY NA REYMONTA, game/comebackMode.js 'pasy32'): the timber ground of the
// club's park as the makieta has it (design/park-gier, here in scene/park1932/): the wooden grandstand with
// its turrets and pediment, the running track, the plank fence with the onlookers at the knot holes, the
// boys up the trees, the gate, the park round it; the crowd of the day in coats and hats: the game's own Klocuch
// fans, as at Reymonta 1979 (stadium.js builds a StadiumCrowd from parkSeats / createParkFanLook on the shared
// FanKit), in the makieta's places (park1932/crowd.js crowdPlaces); the queue walks in the film (queueFans.js).
// stadium.setVenue('park1932') builds it once (lazily) and shows it instead of today's stadium; the game's
// own pitch (brickPitch.js), goals and corner flags stay. The makieta stands on its own pitch in the game's
// dimensions (60 x 38), turned round so the grandstand is across the pitch from the match camera
// (camera.js MATCH_CAMERA_SIDE = -1), as in the photograph of the derby. Static: no update per frame.
import * as THREE from 'three';
import { parkGier } from './park1932/park.js';
import { grandstand } from './park1932/stand.js';
import { grandstand1936 } from './park1932/stand1936.js';
import { crowdPlaces } from './park1932/crowd.js';

export const PARK_1932 = Object.freeze({
  Y: -0.03, // the makieta's turf just under the game's pitch overlay (+0.004)
  // the whole ground a little bigger than the makieta: its track (layout.js TC 19.2, TR 22) round the game's pitch
  // overlay with room at the corners (|x| 31.55, |z| 20.45: the corner flags on the grass, not on the cinders)
  SCALE: 1.15,
});

/** A point of the makieta (park1932/layout.js, crowd.js: metres, the grandstand at -z) in the game's world. */
export function parkPoint(x, y, z) {
  const s = PARK_1932.SCALE;
  return [-x * s, y * s + PARK_1932.Y, -z * s]; // (turned round: rotation.y = PI)
}

// ------------------------------------------------------------------------------------------------- the fans
// 1932: coats in browns, greys and navy, felt hats and straw boaters (FanKit 'hat'), flat caps, now and then bare
// heads with short 1930s cuts; the boys in caps. Faces and skin as the 1979 crowd.
const COATS = [0x333237, 0x44332a, 0x344452, 0x252631, 0x56514a, 0x4e4934, 0x694937, 0x695a4c, 0x504434, 0x434b50, 0x233440, 0x35312d];
const FELT = [0x241d1c, 0x2e2f30, 0x463729, 0x3a3a3c, 0x584139, 0x2c3340];
const STRAW = [0xe0b876, 0xdec493, 0xd2a568, 0xf4daad];
const TWEED = [0x756047, 0x374151, 0x5e4936, 0x4a4f36, 0x5a5146];
const TROUSERS = [0x1c1d21, 0x26282d, 0x2f2b27, 0x3a3833, 0x4a4238];
const SKIN = [0xfff3e6, 0xf8dcc0, 0xf0caa6, 0xf8dcc0, 0xe2b386];
const HAIR = [0x3e2d22, 0x271f1a, 0x5d3925, 0xa96534, 0x83512c, 0x574034, 0x91786a];
const CUTS = [0, 4, 0, 5, 1, 4]; // (klocuchFan.js HAIR_STYLES: short crop, side part, buzz, quiff)

/** A fan of 1932 in the crowd's terms (crowd.js createFanLook). child: a boy (a cap or his own hair). */
export function createParkFanLook(rand, { hairStyles = 6, faces = 16 } = {}, child = false) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const coat = pick(COATS);
  const r = rand();
  let headgear;
  let hatHex;
  if (child) {
    headgear = r < 0.6 ? 'cap' : 'hair';
    hatHex = pick(TWEED);
  } else if (r < 0.48) {
    headgear = 'hat';
    hatHex = pick(FELT);
  } else if (r < 0.64) {
    headgear = 'hat';
    hatHex = pick(STRAW);
  } else if (r < 0.88) {
    headgear = 'cap';
    hatHex = pick(TWEED);
  } else {
    headgear = 'hair';
    hatHex = pick(FELT);
  }
  return {
    outfit: 6, // OUTFIT.JACKET: the tinted jacket (a coat)
    torsoHex: coat,
    sleeveHex: coat,
    hoodHex: coat,
    hoodDown: rand() < 0.3, // a coat's collar
    legHex: rand() < 0.6 ? coat : pick(TROUSERS),
    skinHex: pick(SKIN),
    face: Math.floor(rand() * faces),
    hairStyle: CUTS[Math.floor(rand() * CUTS.length)] % Math.max(1, hairStyles),
    hairHex: pick(HAIR),
    hatHex,
    headgear,
    hasNeckScarf: !child && rand() < 0.04,
    hasRaisedScarf: false,
  };
}

/** The makieta figure's scale -> the fan's (a makieta figure ~2 m tall at 1, a Klocuch fan ~1.7; the park x1.15). */
export const PARK_FAN_SCALE = (2.0 / 1.7) * PARK_1932.SCALE;

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The crowd of the park (crowd.js seats: x, y, z, yaw, standing, scale, look...): everybody of the makieta but the
 * queue (the film's walkers). On the benches and the branches seated, the rest on their feet. No flat fans.
 */
export function parkSeats(kit, { density = 'high', venue = 'park1932' } = {}) {
  const lookRand = mulberry(1932);
  const rand = mulberry(612);
  const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };
  const seats = [];
  for (const p of crowdPlaces(venue, density)) {
    if (p.group === 'queue') continue;
    // (a weaker device: a third fewer on their feet round the rail; the stand stays full)
    if (venue === 'park1932' && density === 'low' && p.pose === 'stand' && rand() < 0.33) continue;
    const [x, y, z] = parkPoint(p.x, p.y, p.z);
    const look = createParkFanLook(lookRand, lookOpts, p.child);
    const seated = p.pose === 'sit' || p.pose === 'tree';
    seats.push({
      x,
      y,
      z,
      yaw: p.a + Math.PI, // (the park turned round)
      scale: p.scale * PARK_FAN_SCALE,
      upperSide: 0,
      isUltra: false,
      standing: !seated,
      phase: lookRand() * Math.PI * 2,
      bobSpeed: 1.5 + lookRand() * 1.3,
      jumpAmp: 0.26 + lookRand() * 0.2,
      look,
      hasRaisedScarf: false,
      pose: p.pose,
    });
  }
  seats.fills = [];
  return seats;
}

/** The queue at the gate in the game's world (queueFans.js): feet, heading (yaw), fan scale, a boy or not. */
export function parkQueuePlaces() {
  return crowdPlaces()
    .filter((p) => p.group === 'queue')
    .map((p) => {
      const [x, y, z] = parkPoint(p.x, p.y, p.z);
      return { x, y, z, yaw: p.a + Math.PI, scale: p.scale * PARK_FAN_SCALE, child: p.child };
    });
}

export class Park1932 {
  constructor({ low = false, venue = 'park1932' } = {}) {
    this.group = parkGier({ low });
    this.stands = new Map();
    this.setStand(venue);
    this.group.rotation.y = Math.PI; // the grandstand across from the camera
    this.group.position.y = PARK_1932.Y;
    this.group.scale.setScalar(PARK_1932.SCALE);
    this._freeze(this.group);
    this.setMatchMode(true);
  }

  // The park, trees, track and gate are shared. Build only the requested architecture.
  setStand(venue) {
    if (!this.stands.has(venue)) {
      const build = venue === 'park1936' ? grandstand1936 : grandstand;
      const stand = build(this.group);
      this._freeze(stand);
      this.stands.set(venue, stand);
    }
    for (const [id, stand] of this.stands) stand.visible = id === venue;
    // Keep daylight through the new arcade as in the pitch-side photographs.
    const trees = this.group.userData.behindStand;
    trees.scale.y = venue === 'park1936' ? 0.44 : 1;
    trees.updateMatrix();
    this.group.name = venue === 'park1936' ? 'Park1936' : 'Park1932';
  }

  _freeze(root) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
      o.matrixAutoUpdate = false;
    });
  }

  /**
   * The match: the gate shut; off: the gate open for the queue (the film before the match, game/parkFilm1932.js,
   * which walks the queue in: queueFans.js).
   */
  setMatchMode(on) {
    const u = this.group.userData;
    if (u.gateDoors) u.gateDoors.visible = Boolean(on);
  }

  dispose() {
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) {
        m.map?.dispose();
        m.dispose();
      }
    });
    this.group.removeFromParent();
  }
}
