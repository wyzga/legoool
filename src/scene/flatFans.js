// PEŁNE TRYBUNY: flat fans on the seats the low crowd density (phones, weak GPUs: crowd.js detectCrowdDensity)
// leaves empty, so the stands look full without the cost of more 3D fans.
//
// The pictures are the real fans: once, after the crowd is built, BAKE.LOOKS looks of the FanKit figure are
// rendered (seated and standing legs, at rest and on their feet with the arms / a scarf up) into one atlas
// with an orthographic camera, lit by a flat ambient light of PI (the colour of the cloth, before any light).
// Each flat fan is then one quad (two triangles) of one instanced draw per stand group, turned to the camera
// about the vertical (cylindrical billboard), shaded by the stadium's lights like the figures (a
// MeshStandardMaterial whose normal faces the camera, with the crowd's stand grade on top: sectorLamps.js).
// Everything moving runs in the vertex shader from a few uniforms (StadiumCrowd.update / prepareRender): the
// bob, the ultras' arms, the wave, a near miss, a goal (hops, the "arms up" picture), the anthem (on their
// feet, scarves up, with the 3D fans' stagger) and the silence after a rival goal. Nothing per fan runs on
// the CPU per frame.
// The match-camera side's upper tier goes in the cutaway group with its 3D fans (hidden with them).
import * as THREE from 'three';
import { applyStandGrade, SECTOR_LAMPS } from './sectorLamps.js';

export const FLAT_FANS = Object.freeze({
  LOOKS: 24, // ordinary looks (+ ULTRA_LOOKS for the Młyn): each baked seated and standing, at rest and up
  ULTRA_LOOKS: 8,
  COLS: 16, // atlas cells per row (rows: (LOOKS + ULTRA_LOOKS) * 2 legs / COLS per pose, two poses)
  CELL_PX: [64, 128],
  W: 1.6, // world size of a cell (fan units at scale 1)
  H: 3.2,
  BASE: 0.7, // the seat origin above the cell's bottom (the seated legs hang below it)
  BAKE_AT: 5000, // x of the bake set: far outside the bowl (the stand grade's mask is 0 there)
  ROUGHNESS: 0.62,
});
const F = FLAT_FANS;

const VERT_PARS = /* glsl */ `
attribute vec4 aSeat; // x, y, z, scale
attribute vec2 aCell; // the cell's corner (at rest) in the atlas
attribute vec4 aAnim; // phase, bob speed, goal hop, flags (1 ultra, 2 standing)
uniform vec3 uFanCam; // the camera in the crowd group's space
uniform float uFanT;
uniform vec4 uFanMood; // goal, near miss, silence weights; the wave's head angle (-100: none)
uniform float uFanAnthem; // StadiumCrowd.anthemT
uniform vec2 uFanCell; // a cell's size in uv
uniform vec3 uFanSize; // W, H, BASE
uniform float uFanWave; // the wave's strength (crowd.js _waveAmp)
uniform vec4 uFanPlay; // crowd.js setPlay: up for a man through on goal, that goal's x, hush, clapping
`;

const VERT_MAIN = /* glsl */ `
  float fPh = aAnim.x;
  float fUltra = mod( aAnim.w, 2.0 );
  float fT = uFanT;
  float fDy = sin( fT * aAnim.y + fPh ) * mix( 0.018, 0.036, fUltra );
  float fUp = 0.0;
  if ( fUltra > 0.5 && sin( fT * 0.45 + fPh * 0.25 ) > 0.2 ) {
    fUp = 1.0;
    fDy += abs( sin( fT * 5.2 + fPh ) ) * 0.09;
  }
  float fAw = clamp( ( uFanAnthem - fPh * 0.2387324 ) / 0.55, 0.0, 1.0 ); // (phase / 2PI * 1.5 s stagger)
  if ( fAw > 0.5 ) fUp = 1.0;
  fDy *= 1.0 - 0.75 * fAw;
  if ( uFanMood.w > -50.0 ) {
    float fD = atan( aSeat.z, aSeat.x ) - ( uFanMood.w - PI );
    fD = mod( fD + PI, PI2 ) - PI;
    float fEnv = uFanWave * exp( -fD * fD * 6.0 ); // (crowd.js WAVE.SHARP)
    fDy += fEnv * 0.34;
    if ( fEnv > 0.45 ) fUp = 1.0;
  }
  float fKeen = fract( fPh * 7.31 );
  if ( uFanPlay.x > 0.0 && fKeen < 0.75 ) {
    float fR = clamp( ( uFanPlay.x * 1.5 - abs( uFanPlay.y - aSeat.x ) * 0.01 - fKeen * 0.33 ) / 0.35, 0.0, 1.0 ); // (crowd.js riseAt)
    fDy += 0.12 * fR;
    if ( fR > 0.5 ) fUp = 1.0;
  }
  fDy += abs( sin( uFanPlay.w ) ) * 0.05 * step( 0.6, fKeen );
  fDy *= 1.0 - 0.9 * uFanPlay.z;
  if ( uFanPlay.z > 0.5 ) fUp = 0.0;
  fDy += abs( sin( fT * 8.5 + fPh ) ) * 0.24 * uFanMood.y;
  if ( uFanMood.y > 0.4 ) fUp = 1.0;
  fDy += abs( sin( fT * 9.8 + fPh ) ) * aAnim.z * uFanMood.x;
  if ( uFanMood.x > 0.3 ) fUp = 1.0;
  fDy = fDy * ( 1.0 - uFanMood.z ) - 0.015 * uFanMood.z;
  if ( uFanMood.z > 0.5 ) fUp = 0.0;
  // turned to the camera about the vertical
  vec3 fTo = uFanCam - aSeat.xyz;
  fTo.y = 0.0;
  float fLen = length( fTo );
  vec3 fFwd = fLen > 0.001 ? fTo / fLen : vec3( 0.0, 0.0, 1.0 );
  vec3 fRight = vec3( fFwd.z, 0.0, -fFwd.x );
  float fS = aSeat.w;
  vec3 fanPos = aSeat.xyz + fRight * ( position.x * uFanSize.x * fS )
    + vec3( 0.0, ( position.y * uFanSize.y - uFanSize.z ) * fS + fDy, 0.0 );
  vec3 fanNormal = fFwd;
#ifdef USE_MAP
  // (a hair inside the cell: no bleeding from the neighbours in the mip levels)
  vMapUv = aCell + vec2( 0.0, fUp * 0.5 ) + ( 0.015 + uv * 0.97 ) * uFanCell;
#endif
`;

/** The flat fans of one crowd: bake(renderer) once, then build() puts them in the stand groups. */
export class FlatFans {
  constructor(crowd, fills) {
    this.crowd = crowd;
    this.fills = fills || [];
    this.target = null;
    this.material = null;
    this.meshes = [];
    this.uniforms = {
      uFanCam: { value: new THREE.Vector3(0, 20, 60) },
      uFanT: { value: 0 },
      uFanMood: { value: new THREE.Vector4(0, 0, 0, -100) },
      uFanAnthem: { value: 0 },
      uFanWave: { value: 0 },
      uFanPlay: { value: new THREE.Vector4(0, 0, 0, 0) },
      uFanCell: { value: new THREE.Vector2() },
      uFanSize: { value: new THREE.Vector3(F.W, F.H, F.BASE) },
    };
    this._camLocal = new THREE.Vector3();
  }

  get count() {
    return this.fills.length;
  }

  /**
   * Renders the atlas (crowd's FanKit, its bucket code for the poses). Returns false when there is
   * nothing to fill or it failed (the stands then stay as they were).
   */
  bake(renderer) {
    const crowd = this.crowd;
    const kit = crowd?.kit;
    if (!this.fills.length || !kit || !renderer) return false;
    const nLooks = F.LOOKS + F.ULTRA_LOOKS;
    const perPose = nLooks * 2; // seated / standing legs
    const rows = Math.ceil(perPose / F.COLS);
    const [cw, ch] = F.CELL_PX;
    const width = F.COLS * cw;
    const height = rows * ch * 2; // two poses
    const rand = mulberry(20260613);
    const lookOpts = { hairStyles: kit.hairKeys.length, faces: kit.faceCount };
    this.looks = Array.from({ length: nLooks }, (_, i) => (crowd.createLook || crowd.constructor.createLook)(rand, { ...lookOpts, isUltra: i >= F.LOOKS }));

    // the bake set: one fan per cell, in the crowd's own bucket (same parts, same pose code)
    const seats = [];
    for (let i = 0; i < perPose; i++) {
      const look = this.looks[i >> 1];
      const standing = (i & 1) === 1;
      const col = i % F.COLS;
      const row = Math.floor(i / F.COLS);
      const y = row * F.H + F.BASE;
      seats.push({
        x: F.BAKE_AT + (col + 0.5) * F.W,
        y,
        z: 0,
        yaw: 0,
        cosYaw: 1,
        sinYaw: 0,
        scale: 1,
        isUltra: i >> 1 >= F.LOOKS,
        standing,
        phase: 0,
        bobSpeed: 0,
        jumpAmp: 0,
        anthemDelay: 0,
        look,
        hasRaisedScarf: look.hasRaisedScarf,
        bodyY: y + (standing ? kit.lift : 0),
        upperSide: 0,
      });
    }
    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI));
    const keep = crowd.disposables.length;
    const saved = {
      anthemT: crowd.anthemT,
      celebrationTimer: crowd.celebrationTimer,
      excitementTimer: crowd.excitementTimer,
      waveTimer: crowd.waveTimer,
      gloomTimer: crowd.gloomTimer,
      play: crowd.play,
    };
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;
    let ok = false;
    try {
      const bucket = crowd._buildBucket(seats, group);
      const target = new THREE.WebGLRenderTarget(width, height, {
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        colorSpace: THREE.SRGBColorSpace,
        depthBuffer: true,
      });
      const cam = new THREE.OrthographicCamera(F.BAKE_AT, F.BAKE_AT + F.COLS * F.W, rows * F.H, 0, 0.1, 40);
      cam.position.set(0, 0, 20);
      cam.updateMatrixWorld();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = false;
      renderer.clear(true, true, true);
      crowd.celebrationTimer = 0;
      crowd.excitementTimer = 0;
      crowd.waveTimer = 0;
      crowd.gloomTimer = 0;
      crowd.play = { rise: 0, endX: 0, hush: 0, whistle: 0, swell: 0 };
      for (let pose = 0; pose < 2; pose++) {
        crowd.anthemT = pose ? crowd.constructor.ANTHEM_TOTAL : 0;
        bucket.layoutDirty = true;
        crowd._updateBucketTransforms(bucket, 0);
        target.viewport.set(0, pose * rows * ch, width, rows * ch);
        target.scissor.set(0, pose * rows * ch, width, rows * ch);
        target.scissorTest = true;
        renderer.setRenderTarget(target); // (picks up the viewport)
        renderer.clearDepth();
        renderer.render(scene, cam);
      }
      target.scissorTest = false;
      target.viewport.set(0, 0, width, height);
      this.target = target;
      this.uniforms.uFanCell.value.set(1 / F.COLS, 1 / (rows * 2));
      this._rows = rows;
      ok = true;
    } catch (err) {
      console.warn('[flatFans] bake failed', err);
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClear, prevAlpha);
      renderer.autoClear = prevAuto;
      Object.assign(crowd, saved);
      // the bake set's meshes (their geometry clones; the materials are the kit's)
      for (const d of crowd.disposables.splice(keep)) d?.dispose?.();
      for (const b of crowd.buckets) b.layoutDirty = true;
    }
    return ok;
  }

  /** The instanced quads: the main stands' into mainGroup, the camera-side upper tier's into cutawayGroup. */
  build() {
    if (!this.target) return;
    const crowd = this.crowd;
    const material = new THREE.MeshStandardMaterial({
      map: this.target.texture,
      roughness: F.ROUGHNESS,
      metalness: 0,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    const uniforms = this.uniforms;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n${VERT_MAIN}`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = fanNormal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = fanPos;');
    };
    material.customProgramCacheKey = () => 'flatFans1';
    applyStandGrade(material, SECTOR_LAMPS.crowdDim); // (the fans' grade, chained after the patch above)
    this.material = material;

    const quad = new THREE.PlaneGeometry(1, 1);
    quad.translate(0, 0.5, 0);
    const rows = this._rows;
    const nLooks = F.LOOKS + F.ULTRA_LOOKS;
    const groups = [
      { group: crowd.mainGroup, seats: this.fills.filter((s) => s.upperSide !== crowd.cutawaySide) },
      { group: crowd.cutawayGroup, seats: this.fills.filter((s) => s.upperSide === crowd.cutawaySide) },
    ];
    for (const { group, seats } of groups) {
      const n = seats.length;
      if (!n) continue;
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = quad.index;
      geo.setAttribute('position', quad.getAttribute('position'));
      geo.setAttribute('normal', quad.getAttribute('normal'));
      geo.setAttribute('uv', quad.getAttribute('uv'));
      const seat = new Float32Array(n * 4);
      const cell = new Float32Array(n * 2);
      const anim = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const s = seats[i];
        const look = s.isUltra ? F.LOOKS + Math.floor(s.pick * F.ULTRA_LOOKS) : Math.floor(s.pick * F.LOOKS);
        const idx = Math.min(nLooks - 1, look) * 2 + (s.standing ? 1 : 0);
        seat.set([s.x, s.y, s.z, s.scale], i * 4);
        cell.set([(idx % F.COLS) / F.COLS, Math.floor(idx / F.COLS) / (rows * 2)], i * 2);
        anim.set([s.phase, s.bobSpeed, s.jumpAmp, (s.isUltra ? 1 : 0) + (s.standing ? 2 : 0)], i * 4);
      }
      geo.setAttribute('aSeat', new THREE.InstancedBufferAttribute(seat, 4));
      geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2));
      geo.setAttribute('aAnim', new THREE.InstancedBufferAttribute(anim, 4));
      geo.instanceCount = n;
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `${group.name}_flatFans`;
      mesh.frustumCulled = false; // (one draw for the whole group; the quads are cheap)
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
      this.meshes.push(mesh);
    }
    quad.dispose(); // (its attributes live on in the instanced geometries)
  }

  /** StadiumCrowd.hide() for the flat ones. @returns {() => void} brings them back */
  hide(test) {
    const gone = [];
    for (const m of this.meshes) {
      const at = m.geometry.getAttribute('aSeat');
      for (let i = 0; i < at.count; i++) {
        const w = at.getW(i);
        if (!w || !test({ x: at.getX(i), y: at.getY(i), z: at.getZ(i) })) continue;
        gone.push([at, i, w]);
        at.setW(i, 0);
        at.needsUpdate = true;
      }
    }
    return () => {
      for (const [at, i, w] of gone) {
        at.setW(i, w);
        at.needsUpdate = true;
      }
    };
  }

  /** Per frame (StadiumCrowd.update): the shared animation state. */
  update(state) {
    const u = this.uniforms;
    u.uFanT.value = state.t;
    u.uFanMood.value.set(state.goal, state.excite, state.gloom, state.waveHead);
    u.uFanAnthem.value = state.anthemT;
    u.uFanWave.value = state.waveAmp ?? 0;
    const p = state.play;
    if (p) u.uFanPlay.value.set(p.rise, p.endX, p.hush, p.swell > 0.05 ? state.clapPh : 0);
    else u.uFanPlay.value.set(0, 0, 0, 0);
  }

  /** Per render (StadiumCrowd.prepareRender): the camera in the crowd group's space. */
  setCamera(camera, group) {
    if (!camera || !group) return;
    group.updateWorldMatrix(true, false);
    this.uniforms.uFanCam.value.copy(group.worldToLocal(this._camLocal.setFromMatrixPosition(camera.matrixWorld)));
  }

  /**
   * The WebGL context came back (the app left and resumed, world.js): the atlas lived only on the GPU and
   * is empty now. Paints it again into a new target and hands that to the built quads.
   */
  rebake(renderer) {
    const old = this.target;
    if (!old || !this.material || !this.bake(renderer) || this.target === old) return false;
    this.material.map = this.target.texture;
    this.material.needsUpdate = true;
    old.dispose();
    return true;
  }

  dispose() {
    for (const m of this.meshes) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
    this.meshes.length = 0;
    this.material?.dispose();
    this.target?.dispose();
    this.material = null;
    this.target = null;
  }
}

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
