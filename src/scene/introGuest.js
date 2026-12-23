// "JAK ZWYKLE JEST Z NAMI ...": the fan from a Bricket link (seats/fanLink.js, ?kibic=...) on its own seat in the film
// before the match, waving to the camera (introShots.js GUEST_SHOT, introCinematic.js). Loaded only with such a link.
import { GUEST_SHOT } from './introShots.js';
import { FanFigure } from '../seats/fanFigure.js';
import { readFanLink } from '../seats/fanLink.js';
import { buildSeatMap, inFrontOf } from '../seats/seatMap.js';

const WAVE_FROM = 0.7; // s into the shot
const WAVE_EASE = 0.35;
const LOOK_MAX = 0.75;
const GLOW = 0.32;
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

/** The stands are dim under the roof: the guest glows a little by itself, so the eye finds them at once. */
function light(root) {
  const seen = new Set();
  root.traverse((o) => {
    for (const m of [o.material].flat()) {
      if (!m?.isMeshStandardMaterial || seen.has(m)) continue;
      seen.add(m);
      m.envMapIntensity *= 0.4; // (no blue sky of the match in the face)
      m.emissiveMap = m.map;
      m.emissive.copy(m.color);
      m.emissiveIntensity = GLOW;
      if (m.vertexColors) {
        // (their own colours are on the vertices)
        const { onBeforeCompile, customProgramCacheKey } = m;
        m.onBeforeCompile = function glow(sh, r) {
          onBeforeCompile.call(this, sh, r);
          sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;');
        };
        m.customProgramCacheKey = () => `${customProgramCacheKey.call(m)}|guest`;
      }
      m.needsUpdate = true;
    }
  });
}

export class IntroGuest {
  constructor(seat, name, fan) {
    this.seat = seat; // seatMap.js
    this.name = name;
    this.fan = fan;
    const { x, y, z, yaw } = seat;
    this.spot = { x, y, z, yaw, head: GUEST_SHOT.head * (fan.kid ? 0.8 : 1) }; // (for the camera)
    this._unhide = null;
  }

  /** @returns {Promise<IntroGuest | null>} null: not a link of ours, or a seat that is not there */
  static async load(code) {
    const link = readFanLink(code);
    const seat = link && buildSeatMap().byId.get(link.seat);
    if (!seat) return null;
    // (a scarf held up takes both hands: here it hangs on the neck, one hand waves)
    const look = link.look.scarf === 'up' ? { ...link.look, scarf: 'neck' } : link.look;
    const fan = await FanFigure.create(look);
    fan.seatOn(seat, 'stand');
    light(fan.root);
    return new IntroGuest(seat, link.name, fan);
  }

  attach(group, crowd) {
    group.add(this.fan.root);
    const front = inFrontOf(this.seat, 8.5);
    const { x, y, z } = this.seat;
    this._unhide = crowd.hide((s) => (Math.hypot(s.x - x, s.z - z) < 0.75 && Math.abs(s.y - y) < 0.6) || front(s));
  }

  detach() {
    this.fan.root.parent?.remove(this.fan.root);
    this._unhide?.();
    this._unhide = null;
  }

  update(t, step, tl, camera) {
    const on = t >= tl.guest0 && t < tl.guest1;
    this.fan.root.visible = on || t < tl.guest0; // (in the stand before its shot too)
    if (!on || !camera) return;
    const at = this.seat;
    const yaw = wrap(Math.atan2(camera.position.x - at.x, camera.position.z - at.z) - at.yaw);
    const wave = Math.min(1, Math.max(0, (t - tl.guest0 - WAVE_FROM) / WAVE_EASE));
    this.fan.update(step, { yaw: Math.max(-LOOK_MAX, Math.min(LOOK_MAX, yaw)), wave });
  }
}
