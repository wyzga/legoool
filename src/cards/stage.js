// WISŁA CARDS: copied from the wislacards repo (app/src/stage.js); keep the two in step. Changed for the game, where
// the cards share the phone with the match's own WebGL context: the float target is tried for real on this GPU
// (probeHdrTarget: Mali phones offer EXT_color_buffer_half_float, yet a multisampled RGBA16F buffer can stay
// incomplete there, so the stage rendered black), and phones start one quality step down with 2x MSAA.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const FOV = 30;
const DISTANCE = 11;

const PHONE = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

// Can this GPU render to a floating point target? Bloom needs that to see values above 1. Asked of the GPU itself,
// the way three.js builds the composer's target: a half-float texture, and with MSAA a multisampled RGBA16F
// renderbuffer that resolves into it. Returns null without WebGL2, { hdr: false } or { hdr: true, samples }.
function probeHdrTarget(wantSamples) {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  const complete = (attach) => {
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    let made = null;
    try {
      made = attach();
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR;
    } catch {
      return false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      if (made instanceof WebGLTexture) gl.deleteTexture(made);
      else if (made) gl.deleteRenderbuffer(made);
    }
  };
  const texture = () => {
    const tx = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 16, 16, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
    return tx;
  };
  const multisampled = (samples) => () => {
    const rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, 16, 16);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    return rb;
  };
  let result = { hdr: false, samples: 0 };
  if (complete(texture)) {
    const max = Math.min(wantSamples, gl.getParameter(gl.MAX_SAMPLES) || 0);
    result = { hdr: true, samples: max > 0 && complete(multisampled(max)) ? max : 0 };
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return result;
}

export class Stage {
  constructor(canvas) {
    const probe = probeHdrTarget(PHONE ? 2 : 4);
    if (probe === null) throw new Error('webgl2');
    // Bloom only with a multisampled float target: the composer never uses the canvas' own antialiasing, so
    // without MSAA the card edges would stair-step. Then the stage draws straight to the antialiased canvas.
    const hdr = probe.hdr && probe.samples > 0;

    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !hdr, alpha: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x16030a);
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, .1, 60);
    this.camera.position.z = DISTANCE;

    // Level 2 is everything on. The frame monitor below steps down on phones that cannot keep up.
    // A phone starts a step down: next to the match's own context a 2x-DPR float buffer is tens of MB.
    this.quality = PHONE ? 1 : 2;
    this.dprCap = [1.25, 1.6, 2];

    if (hdr) {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: probe.samples });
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
