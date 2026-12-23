// STRZAŁKI DO PARTNERÓW POZA KADREM (off-screen teammate pips): on the close match cameras (camera.js 'action',
// 'pitch', 'top') while our team has the ball, every team-mate the lens does not see gets a small arrow at the
// screen edge, in the team colour with his shirt number, pointing where he is. It pulses green when he is worth
// the pass: on a give-and-go run for our man (players[].oneTwoFor, klepkaCall.js) or running into open space
// (forward, at pace, no rival near him). Read from the match state alone (players, ball, attackDir), so it
// works offline and online (snapshot) alike; no physics, no network. Owned by PlayCuesHud (playCuesHud.js),
// which passes null in replays, the VAR feed, pause and menus; the camera gate here keeps it off the
// broadcast / tactical views and every cinematic camera.
//
// The pure parts (pipFromView, placePip, spreadPips, isOpenRun, pipsGate) live in offscreenPipsCore.js.
import './offscreenPips.css';
import * as THREE from 'three';
import { PIPS, collectPips, pipsGate } from './offscreenPipsCore.js';

// HUD boxes the pips keep clear of (whichever are on screen)
const AVOID_SELECTORS = ['.scorebug', '.hud-player-card', '.hud-minimap-wrap', '.hud-icon-controls', '.tc-actions', '.tc-top', '.tc-stick'];

const _v = new THREE.Vector3();

export class OffscreenPips {
  constructor() {
    const layer = document.createElement('div');
    layer.className = 'op-layer';
    layer.setAttribute('aria-hidden', 'true'); // a glance aid: the minimap carries the same information
    document.body.appendChild(layer);
    this.layer = layer;
    this.pool = [];
    this._avoid = [];
    this._avoidAt = 0;
    this._on = false;
  }

  /**
   * Per frame. state: the match state or null (hidden); team: the human side; camCtl: the camera controller
   * (camera.js: .camera, .mode, .cinematic).
   */
  update(state, team, camCtl) {
    const cam = camCtl?.camera;
    const gate = cam && pipsGate(state, team, { mode: camCtl.mode, cinematic: Boolean(camCtl.cinematic) });
    if (!gate) {
      this._hideAll();
      return;
    }
    this._refreshAvoid();
    const { W, H } = this;
    if (!W || !H) return this._hideAll();
    cam.updateMatrixWorld();
    const out = collectPips(state, team, (x, y, z) => projectView(cam, x, y, z), W, H, this._avoid);
    this._draw(out, team);
  }

  _draw(pips, team) {
    while (this.pool.length < pips.length) {
      const el = document.createElement('div');
      el.className = 'op-pip';
      el.innerHTML = '<i class="op-arrow"></i><b class="op-num"></b>';
      this.layer.appendChild(el);
      this.pool.push({ el, arrow: el.firstChild, num: el.lastChild, key: '' });
    }
    this.pool.forEach((slot, i) => {
      const p = pips[i];
      if (!p) {
        if (slot.key) {
          slot.el.classList.remove('is-on');
          slot.key = '';
        }
        return;
      }
      const key = `${team}:${p.num}:${p.open ? 1 : 0}`;
      if (key !== slot.key) {
        slot.key = key;
        slot.num.textContent = p.num;
        slot.el.className = `op-pip is-on is-${team === 'blue' ? 'blue' : 'red'}${p.open ? ' is-open' : ''}`;
      }
      slot.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      // (screen y grows downwards: the NDC angle turns the other way)
      slot.arrow.style.transform = `rotate(${(-p.angle).toFixed(3)}rad)`;
    });
    this._on = pips.length > 0;
  }

  _refreshAvoid() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this._avoidAt < PIPS.AVOID_EVERY_MS) return;
    this._avoidAt = now;
    // (the window's size too: reading it every frame makes the browser lay the page out every frame)
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    const list = [];
    for (const sel of AVOID_SELECTORS) {
      document.querySelectorAll(sel).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) return;
        list.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      });
    }
    this._avoid = list;
  }

  _hideAll() {
    if (!this._on) return;
    for (const slot of this.pool) {
      slot.el.classList.remove('is-on');
      slot.key = '';
    }
    this._on = false;
  }

  dispose() {
    this.layer.remove();
    this.pool = [];
  }
}

const _proj = { behind: false, nx: 0, ny: 0, vx: 0, vy: 0 };
/** A world point in the camera's view space (+ NDC when in front of the lens). */
function projectView(cam, x, y, z) {
  _v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
  _proj.behind = _v.z > -0.05;
  _proj.vx = _v.x;
  _proj.vy = _v.y;
  if (_proj.behind) {
    _proj.nx = 0;
    _proj.ny = 0;
  } else {
    _v.applyMatrix4(cam.projectionMatrix);
    _proj.nx = _v.x;
    _proj.ny = _v.y;
  }
  return _proj;
}
