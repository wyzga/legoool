// WISŁA CARDS: copied unchanged from the wislacards repo (app/src/stage.js); keep the two in step.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const FOV = 30;
const DISTANCE = 11;

// Can this GPU render to a floating point target? Bloom needs that to see values above 1.
function supportsHdrTarget() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  const ok = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return ok;
}

export class Stage {
  constructor(canvas) {
    const hdr = supportsHdrTarget();
    if (hdr === null) throw new Error('webgl2');

    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !hdr, alpha: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x16030a);
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, .1, 60);
    this.camera.position.z = DISTANCE;

    // Level 2 is everything on. The frame monitor below steps down on phones that cannot keep up.
    this.quality = 2;
    this.dprCap = [1.25, 1.6, 2];

    if (hdr) {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .3, .42, 1);
      // Bloom is a blur, so a quarter of the pixels look the same and cost far less on a phone.
      const setSize = this.bloom.setSize.bind(this.bloom);
      this.bloom.setSize = (w, h) => setSize(Math.round(w / 2), Math.round(h / 2));
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.frames = 0;
    this.frameTime = 0;
    this.cooldown = 3;

    this.view = { width: 1, height: 1, worldW: 1, worldH: 1, perPixel: 1, dpr: 1, pointScale: 1 };
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();

    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
  }

  resize() {
    const width = Math.max(1, this.canvas.clientWidth), height = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap[this.quality]);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
    }
    const worldH = 2 * DISTANCE * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.view = {
      width, height, dpr, worldH, worldW: worldH * width / height, perPixel: worldH / height,
      pointScale: height * dpr / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))),
    };
    this.onResize?.(this.view);
  }

  // Screen position in CSS pixels to world position at z = 0.
  toWorld(x, y) {
    const { width, height, perPixel } = this.view;
    return { x: (x - width / 2) * perPixel, y: (height / 2 - y) * perPixel };
  }

  monitor(dt) {
    this.frames++;
    this.frameTime += dt;
    this.cooldown -= dt;
    if (this.frames < 45) return;
    const average = this.frameTime / this.frames;
    this.frames = 0;
    this.frameTime = 0;
    if (this.cooldown > 0 || this.quality === 0 || average < 1 / 38 || document.hidden) return;
    this.quality--;
    if (this.bloom && this.quality === 0) this.bloom.enabled = false;
    this.cooldown = 3;
    this.resize();
  }

  render(dt) {
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (dt < .25) this.monitor(dt);
  }
}
