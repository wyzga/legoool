// The controlled player's marker on the edge of the picture.
//
// Control jumps to the receiver the moment a pass is struck, to the keeper on a back pass, to the man
// best placed for a loose ball: often somebody the camera (which follows the ball) does not show yet, and
// for that moment there is no control ring anywhere on the screen. While the controlled player is out of
// the picture a small square badge with his number sits on the screen edge in his direction, an arrow on
// it pointing at him; it goes the moment he (and his ring) is back in view.
//
// A DOM badge inside the canvas container (under the HUD), one per controlled player (two humans on one
// screen get one each); hidden with the rings: replays, film cameras, the full-time ceremony.
import * as THREE from 'three';

export const CONTROL_MARKER = {
  SIDE: 34, // px the badge keeps from the left / right edge
  TOP: 84, // from the top (the scoreboard and the top bar run along it)
  BOTTOM: 0.19, // of the picture height from the bottom (the player card, the minimap, the touch controls)
  OUT: 6, // px outside the picture before the badge shows (and inside it before it goes)
  MISSED_FRAMES: 3, // frames without an update (a frozen frame, no match) before it hides by itself
};

const RING = '#ffd54a';
const _v = new THREE.Vector3();
const _c = new THREE.Vector3();

function makeBadge(parent) {
  const el = document.createElement('div');
  el.className = 'control-marker';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText =
    'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;opacity:0;transition:opacity .1s linear;z-index:2;will-change:transform,opacity;';
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:-17px;top:-17px;width:34px;height:34px;box-sizing:border-box;background:rgba(4,12,29,.92);border:3px solid ${RING};color:#fff;font:900 italic 15px/28px 'Archivo','Arial Narrow',system-ui,sans-serif;text-align:center;letter-spacing:0;`;
  const arrow = document.createElement('div');
  arrow.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;border-left:13px solid ${RING};border-top:9px solid transparent;border-bottom:9px solid transparent;transform-origin:0 0;`;
  el.append(box, arrow);
  parent.appendChild(el);
  return { el, box, arrow, on: false, num: null };
}

export class ControlMarker {
  /** @param {HTMLElement} containerEl the canvas container (the badges are laid over the canvas) */
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.badges = [];
    this._missed = 0;
    this._w = 0;
    this._h = 0;
    this._sizeAge = 0;
  }

  /**
   * Once a frame after the figures were synced.
   * @param {object[]} players match state players
   * @param {(state: object) => object | null} findVisual the figure of a player state
   * @param {THREE.Camera} camera the camera this frame is drawn with
   * @param {boolean} show false in replays / film cameras (nothing is shown)
   */
  update(players, findVisual, camera, show) {
    this._missed = 0;
    let n = 0;
    if (show && this.containerEl) {
      // (asking the page for its size makes it lay the HUD out on the spot: twice a second is enough)
      if (--this._sizeAge <= 0) {
        this._sizeAge = 30;
        this._w = this.containerEl.clientWidth;
        this._h = this.containerEl.clientHeight;
      }
      const w = this._w;
      const h = this._h;
      for (let i = 0; i < players.length && w > 0 && h > 0; i++) {
        const p = players[i];
        if (!p.isControlled) continue;
        const visual = findVisual(p);
        if (!visual || !visual.root.visible || !visual.controlRingGroup?.visible) continue;
        const b = this.badges[n] || (this.badges[n] = makeBadge(this.containerEl));
        n++;
        this._place(b, visual, camera, w, h);
      }
    }
    for (let i = n; i < this.badges.length; i++) this._set(this.badges[i], false);
  }

  _place(b, visual, camera, w, h) {
    const M = CONTROL_MARKER;
    visual.root.getWorldPosition(_v);
    _c.copy(_v).applyMatrix4(camera.matrixWorldInverse);
    let x;
    let y;
    if (_c.z > -0.05) {
      // behind the camera: straight out of the picture on his side
      const l = Math.hypot(_c.x, _c.y) || 1;
      x = w * 0.5 + (_c.x / l) * (w + h);
      y = h * 0.5 - (_c.y / l) * (w + h);
    } else {
      _v.project(camera);
      x = (_v.x * 0.5 + 0.5) * w;
      y = (-_v.y * 0.5 + 0.5) * h;
    }
    // (a little hysteresis: a man standing on the very edge does not make it blink)
    const out = b.on ? -M.OUT : M.OUT;
    const outside = x < -out || x > w + out || y < -out || y > h + out;
    if (!outside) {
      this._set(b, false);
      return;
    }
    // on the line from the middle of the picture to him, as far as the frame allows
    const cx = w * 0.5;
    const cy = h * 0.5;
    const dx = x - cx;
    const dy = y - cy;
    let t = 1;
    if (dx > 0) t = Math.min(t, (w - M.SIDE - cx) / dx);
    else if (dx < 0) t = Math.min(t, (M.SIDE - cx) / dx);
    if (dy > 0) t = Math.min(t, (h - Math.max(44, M.BOTTOM * h) - cy) / dy);
    else if (dy < 0) t = Math.min(t, (M.TOP - cy) / dy);
    b.el.style.transform = `translate(${(cx + dx * t).toFixed(1)}px,${(cy + dy * t).toFixed(1)}px)`;
    b.arrow.style.transform = `rotate(${Math.atan2(dy, dx).toFixed(3)}rad) translate(22px,-9px)`;
    const num = visual.playerData?.num ?? '';
    if (b.num !== num) {
      b.num = num;
      b.box.textContent = String(num);
    }
    this._set(b, true);
  }

  _set(b, on) {
    if (b.on === on) return;
    b.on = on;
    b.el.style.opacity = on ? '1' : '0';
  }

  /** Every drawn frame: a frame the match did not update (frozen, no match on) lets the badges go. */
  endFrame() {
    if (++this._missed > CONTROL_MARKER.MISSED_FRAMES) for (const b of this.badges) this._set(b, false);
  }

  dispose() {
    for (const b of this.badges) b.el.remove();
    this.badges.length = 0;
  }
}
