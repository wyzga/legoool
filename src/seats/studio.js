// MIEJSCA: a small stage of its own (transparent canvas) with one fan on it: in the hero of the page, where a new
// face comes along every few seconds, and in the fan maker, where the visitor turns their own fan round.
import * as THREE from 'three';
import { FanFigure } from './fanFigure.js';

const FOV = 20;
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

export class Studio {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 60);
    // the studio light of the other figures on our pages (about/stage.js)
    const L = (c, i, x, y, z) => {
      const l = new THREE.DirectionalLight(c, i);
      l.position.set(x, y, z);
      this.scene.add(l);
    };
    this.scene.add(new THREE.HemisphereLight(0xe6ecff, 0x1b2645, 1.3));
    L(0xfff3e2, 2.7, 2.4, 4.6, 6.2);
    L(0xdce6ff, 0.65, -4.5, 1.6, 4);
    L(0xff2b3d, 1.7, -5, 3.2, -4.2);
    L(0x6d98ff, 1.35, 5, 3.6, -4.2);
    this.fan = null;
    this.yaw = -0.35;
    this.toYaw = -0.35;
    this.zoom = 0; // 0: head to toe, 1: the head
    this.toZoom = 0;
    this.pop = 1;
    this.cheer = 0;
    this.pointer = 0;
    this.seq = 0;
    this.running = false;
    this.last = 0;
    this._frame = (now) => this._tick(now);
    this._drag();
  }

  /** The visitor turns the fan with a finger or the mouse (setTurnable). */
  _drag() {
    let id = null;
    let x = 0;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (!this.turnable) return;
      id = e.pointerId;
      x = e.clientX;
      c.setPointerCapture(id);
    });
    c.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      this.toYaw += (e.clientX - x) * 0.011;
      x = e.clientX;
    });
    const end = (e) => {
      if (e.pointerId === id) id = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') this.pointer = (e.clientX / window.innerWidth) * 2 - 1;
    }, { passive: true });
  }

  /** Dress the fan; the newest call wins. pop: a little jump on the change of person. */
  async setLook(look, { pop = false } = {}) {
    const seq = ++this.seq;
    const fan = await FanFigure.create(look);
    if (seq !== this.seq) {
      fan.dispose();
      return;
    }
    if (this.fan) {
      fan.t = this.fan.t;
      fan.blinkAt = this.fan.blinkAt;
      fan.lookYaw = this.fan.lookYaw;
      this.fan.dispose();
    }
    this.fan = fan;
    this.scene.add(fan.root);
    if (pop) this.pop = 0;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = 0;
    requestAnimationFrame(this._frame);
  }

  stop() {
    this.running = false;
  }

  _tick(now) {
    if (!this.running) return;
    requestAnimationFrame(this._frame);
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    if (W < 2 || H < 2 || !this.fan) return;
    const pr = Math.min(window.devicePixelRatio || 1, IS_MOBILE ? 1.6 : 2);
    if (W !== this.W || H !== this.H || pr !== this.pr) {
      Object.assign(this, { W, H, pr });
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(W, H, false);
      this.camera.aspect = W / H;
    }
    const k = 1 - Math.exp(-dt * 8);
    this.yaw += (this.toYaw - this.yaw) * k;
    this.zoom += (this.toZoom - this.zoom) * (1 - Math.exp(-dt * 5));
    this.pop = Math.min(1, this.pop + dt * 2.6);
    this.cheer = Math.max(0, this.cheer - dt * 0.8);
    const facing = Math.cos(this.yaw);
    this.fan.update(dt, { yaw: facing > 0.3 ? Math.max(-0.5, Math.min(0.5, this.pointer * 0.45 - this.yaw * 0.6)) : 0, cheer: this.cheer });
    const r = this.fan.root;
    const e = 1 - (1 - this.pop) ** 3;
    r.rotation.y = this.yaw + (1 - e) * -2.2;
    r.position.y = Math.sin(Math.PI * this.pop) * (this.pop < 1 ? 0.22 : 0);
    r.scale.setScalar(0.86 + 0.14 * e);

    // the frame: 2.7 units high and wide enough for the raised scarf, or the head
    const tall = this.fan.look.scarf === 'up' ? 3.05 : 2.6;
    const mid = (1 - this.zoom) * (tall / 2 - 0.12) + this.zoom * (this.fan.kid ? 1.35 : 1.7);
    const span = (1 - this.zoom) * tall + this.zoom * 1.35;
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const wide = ((1 - this.zoom) * 1.95 + this.zoom * 1.35) / this.camera.aspect;
    const dist = Math.max(span, wide) / (2 * half);
    this.camera.position.set(0, mid + 0.35, dist);
    this.camera.lookAt(0, mid, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }
}
