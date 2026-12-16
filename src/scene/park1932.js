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
});

export class Park1932 {
  constructor({ low = false } = {}) {
    this.group = parkGier({ low });
    this.group.name = 'Park1932';
    this.group.rotation.y = Math.PI; // the grandstand across from the camera
    this.group.position.y = PARK_1932.Y;
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    this.group.updateMatrixWorld(true);
    this.group.traverse((o) => {
      o.matrixAutoUpdate = false;
    });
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
