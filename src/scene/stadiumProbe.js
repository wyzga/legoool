import * as THREE from 'three';

// Figure materials are shared with the menu and the cards. The reflection belongs to
// the match renderer only, even when two WebGL contexts draw the same material.
const probes = new WeakMap();

export function patchStadiumReflection(shader, renderer) {
  const uniforms = probes.get(renderer);
  if (!uniforms) return;
  Object.assign(shader.uniforms, uniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform samplerCube uStadium;
      uniform float uStadiumGain;
      uniform float uRimPower;`)
    .replace('#include <opaque_fragment>', `
      if (uStadiumGain > 0.0) {
        vec3 eye = normalize(vViewPosition);
        vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
        // A broad lobe on the soles, a crisp image on the polished kit and ball.
        float gloss = 1.0 - smoothstep(0.18, 0.58, roughnessFactor);
        float lod = clamp(roughnessFactor * 12.0 - 0.45, 1.15, 5.0);
        vec3 stadium = textureLod(uStadium, ray, lod).rgb;
        float edge = pow(1.0 - clamp(dot(eye, normal), 0.0, 1.0), 4.0);
        float k = (0.055 + 0.38 * edge) * gloss * uStadiumGain;
        outgoingLight = mix(outgoingLight, stadium, k);
        // The two banks grazing the silhouette, strongest on shoulders facing the roof.
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float rim = edge * smoothstep(-0.15, 0.55, wn.y + abs(wn.z) * 0.5);
        vec3 rimColor = mix(vec3(0.38, 0.65, 1.0), vec3(1.0, 0.79, 0.54), smoothstep(-0.5, 0.5, wn.z));
        outgoingLight += rimColor * (0.62 * rim * uRimPower);
      }
      #include <opaque_fragment>`);
}

export class StadiumProbe {
  constructor(renderer) {
    this.uniforms = { uStadium: { value: null }, uStadiumGain: { value: 0 }, uRimPower: { value: 0 } };
    this.uniforms.uAbsLight = { value: new THREE.Vector2() };
    this.uniforms.uBoardColor = { value: new THREE.Color(0) };
    probes.set(renderer, this.uniforms);
  }

  attachBall(model) {
    model?.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m?.isMeshStandardMaterial) {
          m.onBeforeCompile = patchStadiumReflection;
          m.needsUpdate = true;
        }
      }
    });
  }

  // Capture the complete stadium from head height, without players, UI or effects.
  // Six faces once per venue / time of day, never six extra renders per frame.
  update(world) {
    const { renderer, stadium, scene, dayLight, weather } = world;
    const key = stadium.venue + ':' + dayLight.kind;
    const u = this.uniforms;
    u.uRimPower.value = stadium.venue === 'training' ? 0 : dayLight.lampK * (1 + stadium.lampSurge);
    if (this.key === key) return;
    if (!this.target) {
      this.target = new THREE.WebGLCubeRenderTarget(256, {
        type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      });
      this.camera = new THREE.CubeCamera(0.15, 650, this.target);
      this.camera.position.set(0, 1.65, 0);
    }
    const cut = stadium.matchCutawayActive;
    const shadow = renderer.shadowMap.autoUpdate;
    const hidden = scene.children.filter(o => o.visible && o !== stadium.group && !o.isLight);
    const lamps = stadium.floodlightSprites;
    const colors = lamps.map(({ sprite }) => sprite.material.color.clone());
    const strength = weather.pitchU.uWxReflK;
    const prev = strength.value;
    u.uStadium.value = null;
    u.uStadiumGain.value = 0;
    try {
      if (cut) stadium.setMatchCutaway(false);
      for (const o of hidden) o.visible = false;
      // Lamp sprites are painted for the camera. Restore HDR radiance for their tiny reflected images.
      for (const { sprite } of lamps) sprite.material.color.multiplyScalar(24);
      strength.value = 0;
      renderer.shadowMap.autoUpdate = false;
      this.camera.update(renderer, scene);
      this.key = key;
    } finally {
      renderer.shadowMap.autoUpdate = shadow;
      strength.value = prev;
      lamps.forEach(({ sprite }, i) => sprite.material.color.copy(colors[i]));
      for (const o of hidden) o.visible = true;
      if (cut) stadium.setMatchCutaway(true);
    }
    u.uStadium.value = this.target.texture;
    u.uStadiumGain.value = dayLight.day ? 0.72 : 1;
  }

  dispose() {
    this.uniforms.uStadiumGain.value = 0;
    this.uniforms.uStadium.value = null;
    this.target?.dispose();
    this.target = this.camera = this.key = null;
  }
}
