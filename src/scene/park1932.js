// PARK GIER TS WISŁA 1932 (POWROTY NA REYMONTA, game/comebackMode.js 'pasy32'): the timber ground of the
// club's park as the makieta has it (design/park-gier, here in scene/park1932/): the wooden grandstand with
// its turrets and pediment, the running track, the plank fence with the onlookers at the knot holes, the
// boys up the trees, the gate, the park round it; the crowd of the day in coats and hats.
// stadium.setVenue('park1932') builds it once (lazily) and shows it instead of today's stadium; the game's
// own pitch (brickPitch.js), goals and corner flags stay. The makieta stands on its own pitch in the game's
// dimensions (60 x 38), turned round so the grandstand is across the pitch from the match camera
// (camera.js MATCH_CAMERA_SIDE = -1), as in the photograph of the derby. Static: no update per frame.
import * as THREE from 'three';
import { parkGier } from './park1932/park.js';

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

export class Park1932 {
  constructor({ low = false } = {}) {
    this.group = parkGier({ low });
    this.group.name = 'Park1932';
    this.group.rotation.y = Math.PI; // the grandstand across from the camera
    this.group.position.y = PARK_1932.Y;
    this.group.scale.setScalar(PARK_1932.SCALE);
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    this.setMatchMode(true);
    this.group.updateMatrixWorld(true);
    this.group.traverse((o) => {
      o.matrixAutoUpdate = false;
    });
  }

  /** Each frame (stadium.update): the crowd's own clock (real time: it sways under a paused engine too). */
  update() {
    const u = this.group.userData.crowdUniforms;
    if (u) u.uCrowdT.value = (performance.now() / 1000) % 3600;
  }

  /** The film's clock for the queue shuffling on to the gate (game/parkFilm1932.js). */
  setQueueTime(t) {
    const u = this.group.userData.crowdUniforms;
    if (u) u.uQueueT.value = Math.max(0, t || 0);
  }

  /** The crowd's excitement 0..1 (the film: the teams coming out). */
  setCheer(k) {
    const u = this.group.userData.crowdUniforms;
    if (u) u.uCheer.value = Math.min(1, Math.max(0, k || 0));
  }

  /**
   * The match: the gate shut and the queue in (by the rail at the gate); off: the gate open and the queue going in
   * (the film before the match, game/parkFilm1932.js).
   */
  setMatchMode(on) {
    const u = this.group.userData;
    if (u.gateDoors) u.gateDoors.visible = Boolean(on);
    if (u.crowdQueue) u.crowdQueue.visible = !on;
    if (u.crowdInside) u.crowdInside.visible = Boolean(on);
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
