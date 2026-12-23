// Reflections in the wet pitch: on a rainy night the turf mirrors what stands on it and round it.
//
// One extra, small render of the scene from the camera mirrored in the pitch plane (the classic planar
// reflection), into a low-resolution target the pitch shader (weather.js patch) reads: mirror-sharp in the
// puddles, broken up by the studs and faint on the merely wet plates, stronger the flatter the view.
//
// Only what matters in a wet pitch is drawn into it, picked by render layer (never the stands or the crowd):
//   LAYER_GLOW   LED boards, floodlight lamp heads, the ball                 ('medium' and up)
//   LAYER_SOLID  the players, goals and corner flags                         ('high' and 'ultra')
// so the pass costs a handful of draw calls on 'medium' and the figures' own draws at a quarter of the
// pixels on 'high'. Ultra also catches a soft reflection on polished dry plastic.
import * as THREE from 'three';

export const PITCH_REFLECTION = {
  LAYER_GLOW: 3,
  LAYER_SOLID: 4,
  MIN_WET: 0.12, // pitch wetness (weather.js uWxWet) below which nothing is rendered
  SCALE: { ultra: 0.625, high: 0.5, medium: 0.34 }, // target size relative to the picture...
  MAX_HEIGHT: { ultra: 720, high: 560, medium: 320 }, // ...and its cap (pixels)
  STRENGTH: 0.95, // at full wetness, in a puddle, at a grazing view
  CLIP_BIAS: 0.02, // the mirror plane sits this far above the pitch (keeps ground-hugging things out)
};

export class PitchReflection {
  constructor(renderer, { halfFloat = true } = {}) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      format: THREE.RGBAFormat,
      type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.target.texture.name = 'PitchReflection';
    this.texture = this.target.texture;
    this.matrix = new THREE.Matrix4(); // world position -> reflection texture uv (projective)
    this.camera = new THREE.PerspectiveCamera();
    this.camera.matrixAutoUpdate = true;
    this.active = false;
    /** a picture is in the target, taken at this quality (world.js may show it for one more frame) */
    this.drawn = false;
    this.quality = 'high';
    this._plane = new THREE.Plane();
    this._normal = new THREE.Vector3(0, 1, 0);
    this._onPlane = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._rot = new THREE.Matrix4();
    this._look = new THREE.Vector3();
    this._view = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._clip = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._size = new THREE.Vector2();
    this._clear = new THREE.Color();
    this.stats = { draws: 0, w: 0, h: 0 };
  }

  setQuality(q) {
    if (q === this.quality) return;
    this.quality = q;
    this.drawn = false;
    // Sample a wider reflection lobe on dry studs, a narrow one on wet plates.
    const mip = q === 'ultra';
    if (this.texture.generateMipmaps !== mip) {
      this.target.dispose();
      this.texture.generateMipmaps = mip;
      this.texture.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    }
  }

  wanted(wet) {
    const P = PITCH_REFLECTION;
    return this.quality === 'ultra' || (wet >= P.MIN_WET && Boolean(P.SCALE[this.quality]));
  }

  /**
   * Render the mirrored view. Call before the main render of the frame (camera already placed).
   * @param {THREE.Object3D[] | null} only what the mirror shows, lights included (null: the whole scene is searched)
   * @returns {boolean} whether the target holds this frame's reflection
   */
  render(scene, camera, wet, only = null) {
    const P = PITCH_REFLECTION;
    this.active = false;
    this.drawn = false;
    if (!this.wanted(wet)) return false;
    const r = this.renderer;
    const N = this._normal;
    this._onPlane.set(0, P.CLIP_BIAS, 0);
    this._camPos.setFromMatrixPosition(camera.matrixWorld);
    // camera below the pitch (never in play): nothing to mirror
    this._view.subVectors(this._onPlane, this._camPos);
    if (this._view.dot(N) > 0) return false;
    this._view.reflect(N).negate().add(this._onPlane);
    this._rot.extractRotation(camera.matrixWorld);
    this._look.set(0, 0, -1).applyMatrix4(this._rot).add(this._camPos);
    this._target.subVectors(this._onPlane, this._look).reflect(N).negate().add(this._onPlane);

    const vc = this.camera;
    vc.position.copy(this._view);
    vc.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(N);
    vc.lookAt(this._target);
    vc.near = camera.near;
    vc.far = camera.far;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    vc.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    vc.layers.set(P.LAYER_GLOW);
    if (this.quality !== 'medium') vc.layers.enable(P.LAYER_SOLID);

    // world -> uv of the mirrored picture
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.matrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);

    // oblique near plane: nothing under the pitch is drawn (Lengyel's clip-plane trick)
    const plane = this._plane.setFromNormalAndCoplanarPoint(N, this._onPlane).applyMatrix4(vc.matrixWorldInverse);
    const clip = this._clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = vc.projectionMatrix.elements;
    const q = this._q;
    q.x = (Math.sign(clip.x) + pm[8]) / pm[0];
    q.y = (Math.sign(clip.y) + pm[9]) / pm[5];
    q.z = -1;
    q.w = (1 + pm[10]) / pm[14];
    clip.multiplyScalar(2 / clip.dot(q));
    pm[2] = clip.x;
    pm[6] = clip.y;
    pm[10] = clip.z + 1;
    pm[14] = clip.w;

    // target size follows the picture
    r.getDrawingBufferSize(this._size);
    const k = Math.min(P.SCALE[this.quality], P.MAX_HEIGHT[this.quality] / Math.max(1, this._size.y));
    const w = Math.max(8, Math.round(this._size.x * k));
    const h = Math.max(8, Math.round(this._size.y * k));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);

    const prevTarget = r.getRenderTarget();
    const prevShadow = r.shadowMap.autoUpdate;
    const prevBg = scene.background;
    const prevAuto = r.autoClear;
    const prevAlpha = r.getClearAlpha();
    r.getClearColor(this._clear);
    r.shadowMap.autoUpdate = false; // the shadow maps of the main view serve this one too
    scene.background = null;
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    r.setRenderTarget(this.target);
    // three.js looks through every object of the scene for the few on the mirror's layers: here it gets those alone
    const children = scene.children;
    const autoWorld = scene.matrixWorldAutoUpdate;
    if (only) {
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      scene.children = only;
    }
    try {
      r.render(scene, vc);
    } finally {
      scene.children = children;
      scene.matrixWorldAutoUpdate = autoWorld;
      r.setRenderTarget(prevTarget);
      r.setClearColor(this._clear, prevAlpha);
      r.autoClear = prevAuto;
      scene.background = prevBg;
      r.shadowMap.autoUpdate = prevShadow;
    }
    this.stats.draws = r.info.render.calls;
    this.stats.w = w;
    this.stats.h = h;
    this.active = true;
    this.drawn = true;
    return true;
  }

  dispose() {
    this.target.dispose();
  }
}

/** Put an object (and everything under it) on a reflection layer, skipping the subtrees in `skip`. */
export function tagReflected(obj, layer, skip = null) {
  if (!obj || (skip && skip.includes(obj))) return;
  obj.layers.enable(layer);
  const ch = obj.children;
  for (let i = 0; i < ch.length; i++) tagReflected(ch[i], layer, skip);
}
