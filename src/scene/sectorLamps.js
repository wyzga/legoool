// Stand lighting: slightly dimmer stands + warm sodium-yellow lamps above every sector.
//
//   applyStandGrade(material, dim)   patches a MeshStandard/Physical material (stand bricks or the
//                                    crowd): lit colour × dim inside the stadium bowl (pitch and the
//                                    plaza outside are untouched) + a warm "pool" of lamp light
//                                    per sector, computed analytically in the shader (no lights,
//                                    no extra draw calls).
//   buildSectorLamps({ cutawaySide }) brick-built lamp fittings as InstancedMeshes:
//                                    { main, cutaway } groups, 3 draw calls each (housing, lens, halo).
//
// Stadium layout (game space, metres; pitch 60 × 38, cameras on cutawaySide):
//   long stands (N -Z / S +Z): lower tier |z| 24–32.6, upper tier |z| 33–43.6, stairways x = 0, ±15.2
//     lamps hang from the roof-front beam (|z| 27.2, y 20.2) over the upper tier and under the
//     upper-tier balcony lip (|z| 33.0, y 8.0) over the lower tier
//   end stands (E +X "Młyn" / W -X): |x| 36–55.5, one tier, stairways z = ±10.5
//     lamps hang from the roof front edge (|x| 36.2, y 17.2)
//   open corners NE / SE / SW (NW is the Okrąglak): two lamps each under the corner roof (y 21)
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { suiteRuns } from './skyboxes.js';
import { LOW_END } from './perfTier.js';

/** Tunables (read when the stadium is built; the shared uniforms below are live). */
export const SECTOR_LAMPS = {
  color: 0xffb21e, // sodium amber-yellow lens
  lensIntensity: 6.0, // HDR multiplier on the lens (bloom threshold ≈ 1.05)
  haloSize: 3.4, // glow billboard size (m)
  haloIntensity: 0.6,
  poolColor: 0xffa438, // warm light the lamps throw on the seats
  poolIntensity: 0.2,
  lowerPool: 0.85, // relative pool strength on the lower tiers (balcony lamps)
  // stand grade: lit colour × dim / (1 + knee × luminance), so whites (mosaics, floodlight glare)
  // drop more than mid-tones and the fans stay readable while the stands sit back
  standKnee: 0.35,
  standDim: 0.62, // stand bowl bricks (seats, steps, mosaics)
  facadeDim: 0.78, // inner/outer stand walls
  roofDim: 0.8, // roof decks
  crowdDim: 0.76, // fans (only inside the bowl: the intro gate walkers are untouched)
  scale: 1.25, // lamp size (1 ≈ 1 m wide)
  tilt: 0.33, // rad, lamps lean toward their seats
};

const LONG_SECTOR_CENTERS = [-23.4, -7.6, 7.6, 23.4]; // between stairways x = 0, ±15.2 (stand edge ±31.6)
const LONG_OFFSETS = [-4.4, 0, 4.4];
const END_SECTOR_LAMPS = [-20.0, -16.6, -13.2, -5.5, 0, 5.5, 13.2, 16.6, 20.0]; // 3 sectors (stairways z = ±10.5)
const CORNERS = [[1, -1], [1, 1], [-1, 1]];
const CORNER_LAMPS = [[40.6, 27.6], [37.2, 31.0]];

/** Lamp mounts: { x, y, z, out: [dx, dz] direction toward its seats, kind, scale } */
export function sectorLampLayout() {
  const lamps = [];
  for (const sz of [-1, 1]) {
    for (const c of LONG_SECTOR_CENTERS) {
      for (const o of LONG_OFFSETS) {
        const x = c + o;
        // upper tier: roof-front beam
        lamps.push({ x, y: 20.2, z: sz * 27.2, out: [0, sz], kind: 'roof', scale: 1 });
      }
    }
    // One lamp on the fascia above each glazed suite, clear of the star at x = 0.
    for (const { x, z, nx, nz, width, count } of suiteRuns(sz)) {
      for (let i = 0; i < count; i++) {
        const t = width * ((i + 0.5) / count - 0.5);
        lamps.push({
          x: x + nz * t + nx * 0.43, y: 8.78, z: z - nx * t + nz * 0.43,
          out: [-nx, -nz], kind: 'balcony', scale: 0.55,
        });
      }
    }
  }
  for (const sx of [-1, 1]) {
    for (const z of END_SECTOR_LAMPS) {
      lamps.push({ x: sx * 36.2, y: 17.2, z, out: [sx, 0], kind: 'roof', scale: 1 });
    }
  }
  // open corners (NE, SE, SW; the NW corner is the Okrąglak): two lamps under the corner roof
  for (const [sx, sz] of CORNERS) {
    for (const [cx, cz] of CORNER_LAMPS) {
      lamps.push({ x: sx * cx, y: 21.0, z: sz * cz, out: [sx * Math.SQRT1_2, sz * Math.SQRT1_2], kind: 'roof', scale: 1 });
    }
  }
  return lamps;
}

// ---------------------------------------------------------------------------------------------
// Shared shader uniforms (live-tunable: SECTOR_LAMP_UNIFORMS.uSectorPoolColor.value.set(...))
// ---------------------------------------------------------------------------------------------

export const SECTOR_LAMP_UNIFORMS = {
  uSectorPoolColor: { value: new THREE.Color(SECTOR_LAMPS.poolColor).multiplyScalar(SECTOR_LAMPS.poolIntensity) },
  uSectorLowerPool: { value: SECTOR_LAMPS.lowerPool },
  uStandKnee: { value: SECTOR_LAMPS.standKnee },
  // day (dayLight.js): xy = unit horizontal direction toward the sun, z = how hard the stands on the
  // sun's side sit in their own roof's shade (0 at night / under cloud); uStandShadeTint = that shade
  uStandSun: { value: new THREE.Vector4(0, 0, 0, 0) },
  uStandShadeTint: { value: new THREE.Vector3(0.64, 0.71, 0.86) },
  // goal light show on strong devices (lightShow.js): x = amount (0: off, the shader skips it), y = show
  // time (s), z = which colour leads (0 red, 2 blue)
  uStandShow: { value: new THREE.Vector4(0, 0, 0, 0) },
  // Ultra 2.0's depth in the stands (standDepth.js): x = amount (0: off, the shader skips it), y = how much
  // of the fans' own shadows (0 with the stands empty). uStandBake, seen from above: r = shade on the steps
  // under and behind each fan, g = height of the step the fan sits on
  uStandDepth: { value: new THREE.Vector2(0, 0) },
  uStandBake: { value: null },
};

/** World rectangle and scale of the uStandBake texture: x ±60, z ±46, texels per metre, height range (m) */
export const STAND_BAKE = Object.freeze({ HALF_X: 60, HALF_Z: 46, TEXELS: 10, MAX_Y: 20 });

const GLSL_COMMON = /* glsl */ `
uniform float uStandDim;
uniform float uStandKnee;
uniform vec3 uSectorPoolColor;
uniform float uSectorLowerPool;
uniform vec4 uStandSun;
uniform vec3 uStandShadeTint;
uniform vec4 uStandShow;
uniform float uStandGaps;
varying vec3 vSectorWorld;
#ifdef STAND_DEPTH
uniform vec2 uStandDepth;
uniform sampler2D uStandBake;
varying float vStandFloor;
// how deep under its roof a spot is: 0 at the front row .. 1 at the back
float slBackRow( vec3 p ) {
  float ax = abs( p.x );
  float az = abs( p.z );
  float longS = p.y < 8.0 ? smoothstep( 25.5, 33.0, az ) : smoothstep( 35.0, 44.0, az );
  return max( longS * step( ax, 34.0 ), smoothstep( 40.0, 56.0, ax ) );
}
#endif
// The seat rows are laid with a finger-wide joint between the pieces, and the white bricks below shone
// through it: a bright line up the middle of the stand. 1 on those bricks, under the slope of the seats
float slGap( vec3 p ) {
  float ax = abs( p.x );
  float az = abs( p.z );
  float lower = step( ax, 31.6 ) * step( 24.12, az ) * step( az, 32.4 ) * step( p.y, 0.9 + ( az - 24.12 ) * 0.487 );
  float upper = step( ax, 31.6 ) * step( 33.05, az ) * step( az, 43.2 ) * step( 9.05, p.y ) * step( p.y, 9.32 + ( az - 33.05 ) * 0.743 );
  float ends = step( az, 23.1 ) * step( 37.8, ax ) * step( ax, 55.3 ) * step( p.y, 1.0 + ( ax - 36.06 ) * 0.75 );
  return max( lower, max( upper, ends ) );
}
float slWin( float v, float a, float b, float s ) { return smoothstep( a - s, a + s, v ) * ( 1.0 - smoothstep( b - s, b + s, v ) ); }
// 1 inside the stadium bowl, 0 over the pitch and out on the plaza
float slStandMask( vec3 p ) {
  float bowl = ( 1.0 - smoothstep( 59.8, 61.0, abs( p.x ) ) ) * ( 1.0 - smoothstep( 45.2, 46.2, abs( p.z ) ) );
  float pitch = ( 1.0 - smoothstep( 32.5, 33.5, abs( p.x ) ) ) * ( 1.0 - smoothstep( 22.0, 23.0, abs( p.z ) ) );
  return bowl * ( 1.0 - pitch );
}
// Warm pools under the sector lamps; darker between sectors (stairways)
float slSectorPool( vec3 p ) {
  float ax = abs( p.x );
  float az = abs( p.z );
  float gx = 1.0 - 0.55 * exp( -ax * ax * 0.2 ) - 0.55 * exp( -( ax - 15.2 ) * ( ax - 15.2 ) * 0.2 );
  float lower = slWin( az, 23.6, 32.6, 0.7 ) * slWin( p.y, 0.2, 6.2, 0.8 );
  float upper = slWin( az, 33.0, 44.0, 0.8 ) * slWin( p.y, 8.2, 18.5, 0.8 ) * ( 0.75 + 0.25 * smoothstep( 9.0, 15.0, p.y ) );
  float longStands = slWin( ax, -2.0, 31.4, 1.0 ) * gx * ( lower * uSectorLowerPool + upper );
  float gz = 1.0 - 0.55 * exp( -( az - 10.5 ) * ( az - 10.5 ) * 0.2 );
  float ends = 0.75 * slWin( ax, 35.4, 56.0, 0.8 ) * slWin( az, -2.0, 22.8, 1.0 ) * slWin( p.y, 0.2, 17.0, 0.8 ) * gz;
  float corner = slWin( ax, 33.5, 56.0, 1.0 ) * slWin( az, 23.5, 44.0, 1.0 )
    * ( slWin( p.y, 0.2, 6.0, 0.8 ) * uSectorLowerPool + slWin( p.y, 9.5, 17.5, 0.8 ) )
    * ( 1.0 - step( p.x, 0.0 ) * step( p.z, 0.0 ) ); // no stand in the NW corner (Okrąglak)
  // the deck of the fans in wheelchairs (wheelchairs.js), above its row's pool: a lamp of its own
  float deck = slWin( p.x, -25.4, -16.1, 0.4 ) * slWin( p.z, 29.1, 32.6, 0.3 ) * slWin( p.y, 4.9, 8.0, 0.3 );
  return max( longStands, 1.25 * deck ) + ends + 0.8 * corner;
}
`;

/**
 * Patch a lit material in place: lit colour × dim (highlights compressed by uStandKnee) inside the
 * stadium bowl + warm sector-lamp pools.
 * gaps: the material is the bowl's own bricks, seen through the joints between the seat rows (slGap).
 * Chains any existing onBeforeCompile (crowd atlas / hand shaders) and extends its program key.
 */
export function applyStandGrade(material, dim, { gaps = false } = {}) {
  if (!material || material.userData.sectorLampGrade) return material;
  const baseKey = material.customProgramCacheKey();
  const prev = material.onBeforeCompile;
  const uStandDim = { value: dim };
  const uStandGaps = { value: gaps ? 1 : 0 };
  if (!LOW_END) material.defines = { ...material.defines, STAND_DEPTH: '' };
  material.userData.sectorLampGrade = { uStandDim, ...SECTOR_LAMP_UNIFORMS };
  material.onBeforeCompile = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    shader.uniforms.uStandDim = uStandDim;
    shader.uniforms.uStandGaps = uStandGaps;
    shader.uniforms.uStandDepth = SECTOR_LAMP_UNIFORMS.uStandDepth;
    shader.uniforms.uStandBake = SECTOR_LAMP_UNIFORMS.uStandBake;
    shader.uniforms.uSectorPoolColor = SECTOR_LAMP_UNIFORMS.uSectorPoolColor;
    shader.uniforms.uSectorLowerPool = SECTOR_LAMP_UNIFORMS.uSectorLowerPool;
    shader.uniforms.uStandKnee = SECTOR_LAMP_UNIFORMS.uStandKnee;
    shader.uniforms.uStandSun = SECTOR_LAMP_UNIFORMS.uStandSun;
    shader.uniforms.uStandShadeTint = SECTOR_LAMP_UNIFORMS.uStandShadeTint;
    shader.uniforms.uStandShow = SECTOR_LAMP_UNIFORMS.uStandShow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vSectorWorld;
#ifdef STAND_DEPTH
uniform vec2 uStandDepth;
uniform sampler2D uStandBake;
varying float vStandFloor;
#endif`)
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
  vec4 sectorWorld = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  sectorWorld = instanceMatrix * sectorWorld;
#endif
  vSectorWorld = ( modelMatrix * sectorWorld ).xyz;
#ifdef STAND_DEPTH
  // fans and chairs: the height of the step they stand on (-100: none known here)
  vStandFloor = -100.0;
#ifdef USE_INSTANCING
  if ( uStandDepth.x > 0.0 ) {
    vec2 slAt = ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).xz + vec2( ${STAND_BAKE.HALF_X}.0, ${STAND_BAKE.HALF_Z}.0 );
    if ( slAt.x > 0.0 && slAt.y > 0.0 && slAt.x < ${2 * STAND_BAKE.HALF_X}.0 && slAt.y < ${2 * STAND_BAKE.HALF_Z}.0 ) {
      float slFloor = texelFetch( uStandBake, ivec2( slAt * ${STAND_BAKE.TEXELS}.0 ), 0 ).g;
      if ( slFloor > 0.0 ) vStandFloor = slFloor * ${STAND_BAKE.MAX_Y}.0;
    }
  }
#endif
#endif`
      );
    // Scale the whole lit result (diffuse + specular + clearcoat glare from the pitch floodlights),
    // compressing highlights, then add the lamp pools so they read warm against the darker bricks.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}`)
      .replace(
        '#include <opaque_fragment>',
        `float slLum = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) );
  float slMask = slStandMask( vSectorWorld );
  outgoingLight *= mix( 1.0, uStandDim / ( 1.0 + uStandKnee * slLum ), slMask );
  // day: the stands with the low sun behind them (and their fans) are in their roof's shade; drawn
  // here because the shadow map only covers the pitch
  if ( uStandSun.z > 0.0 ) {
    float slShade = smoothstep( -2.0, 14.0, dot( vSectorWorld.xz, uStandSun.xy ) ) * slMask * uStandSun.z;
    outgoingLight *= mix( vec3( 1.0 ), uStandShadeTint, slShade );
  }
  outgoingLight += diffuseColor.rgb * uSectorPoolColor * slSectorPool( vSectorWorld );
#ifdef STAND_DEPTH
  if ( uStandDepth.x > 0.0 && slMask > 0.0 ) {
    float slShut = 0.28 * slBackRow( vSectorWorld );
    if ( vStandFloor > -50.0 ) {
      // a figure or a chair: the lamps reach the head, less and less down between the rows
      float slUp = clamp( ( vSectorWorld.y - vStandFloor ) / 1.25, 0.0, 1.0 );
      slShut = 1.0 - ( 1.0 - slShut ) * ( 1.0 - 0.62 * ( 1.0 - slUp ) * ( 1.0 - slUp ) );
    } else {
      // (on the rows only, not on the walls and beams above them)
      float slTop = max( abs( vSectorWorld.x ) > 36.0 ? 1.0 + ( abs( vSectorWorld.x ) - 36.06 ) * 0.76 : 0.0,
        vSectorWorld.y < 8.0 ? 0.9 + ( abs( vSectorWorld.z ) - 24.12 ) * 0.49 : 9.32 + ( abs( vSectorWorld.z ) - 33.05 ) * 0.745 );
      float slCast = step( vSectorWorld.y, slTop + 0.35 ) * texture2D( uStandBake, ( vSectorWorld.xz + vec2( ${STAND_BAKE.HALF_X}.0, ${STAND_BAKE.HALF_Z}.0 ) )
        / vec2( ${2 * STAND_BAKE.HALF_X}.0, ${2 * STAND_BAKE.HALF_Z}.0 ) ).r;
      slShut = 1.0 - ( 1.0 - slShut ) * ( 1.0 - slCast * uStandDepth.y );
    }
    outgoingLight *= 1.0 - slShut * uStandDepth.x * slMask;
  }
#endif
  // goal light show: six bands of red, white and blue light chase each other round the bowl
  if ( uStandShow.x > 0.0 ) {
    float slBand = atan( vSectorWorld.z, vSectorWorld.x ) * 0.95493 + uStandShow.y * 1.5;
    float slIdx = mod( floor( slBand ) + uStandShow.z, 3.0 );
    vec3 slTint = slIdx < 0.5 ? vec3( 1.0, 0.09, 0.13 ) : slIdx < 1.5 ? vec3( 0.92, 0.96, 1.0 ) : vec3( 0.14, 0.34, 1.0 );
    float slCrest = sin( fract( slBand ) * 3.14159 );
    outgoingLight += ( diffuseColor.rgb * 0.8 + 0.05 ) * slTint * ( slCrest * slCrest * uStandShow.x * slMask );
  }
  if ( uStandGaps > 0.5 ) outgoingLight *= 1.0 - 0.94 * slGap( vSectorWorld );
  #include <opaque_fragment>`
      );
  };
  material.customProgramCacheKey = () => `${baseKey}|sectorLamps7`;
  material.needsUpdate = true;
  return material;
}

// ---------------------------------------------------------------------------------------------
// Lamp fittings
// ---------------------------------------------------------------------------------------------

function housingGeometry() {
  // Local frame: mount point at the origin, lamp hangs down (-Y), lens on the bottom.
  const parts = [
    new THREE.BoxGeometry(0.22, 0.46, 0.22).translate(0, -0.23, 0), // bracket
    new THREE.BoxGeometry(1.0, 0.4, 0.66).translate(0, -0.66, 0), // hood (1×2-ish brick)
    new THREE.CylinderGeometry(0.13, 0.13, 0.1, 10).translate(-0.3, -0.41, 0), // studs
    new THREE.CylinderGeometry(0.13, 0.13, 0.1, 10).translate(0.3, -0.41, 0),
    new THREE.BoxGeometry(1.06, 0.08, 0.72).translate(0, -0.84, 0), // rim around the lens
  ];
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  parts.forEach((p) => p.dispose());
  return g;
}

const LENS_Y = -0.93;

function lensGeometry() {
  return new THREE.BoxGeometry(0.86, 0.14, 0.54).translate(0, LENS_Y, 0); // trans-yellow tile
}

function haloMaterial(color, intensity) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(intensity) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        mv.xy += position.xy * length( instanceMatrix[ 0 ].xyz );
        mv.z += 0.9; // pull toward the camera so the roof right above doesn't clip it
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 d = ( vUv - 0.5 ) * 2.0;
        float r2 = dot( d, d );
        float a = exp( -r2 * 5.5 ) * 0.85 + exp( -r2 * 40.0 ) * 0.6;
        a *= 1.0 - smoothstep( 0.8, 1.0, r2 );
        gl_FragColor = vec4( uColor * a, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
}

/**
 * @param {{ cutawaySide?: number }} opts long side whose roof + upper stand hide in Match mode
 * @returns {{ main: THREE.Group, cutaway: THREE.Group, count: number }}
 */
export function buildSectorLamps({ cutawaySide = -1 } = {}) {
  const P = SECTOR_LAMPS;
  const side = cutawaySide < 0 ? -1 : 1;
  const lamps = sectorLampLayout();

  const housingGeo = housingGeometry();
  const lensGeo = lensGeometry();
  const haloGeo = new THREE.PlaneGeometry(P.haloSize, P.haloSize);
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.45, metalness: 0.1 });
  const lensMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(P.color).multiplyScalar(P.lensIntensity),
    toneMapped: false,
  });
  const haloMat = haloMaterial(P.color, P.haloIntensity);

  const groups = { main: new THREE.Group(), cutaway: new THREE.Group() };
  groups.main.name = 'SectorLamps';
  groups.cutaway.name = 'SectorLampsCutaway';

  // Same rule as the stadium cutaway: overhead geometry beyond |z| 17.2 and upper-stand walls
  // beyond |z| 22.8 on the camera side disappear in Match mode, so their lamps go with them.
  const buckets = { main: [], cutaway: [] };
  for (const l of lamps) {
    const limit = l.kind === 'roof' ? 17.2 : 22.8;
    buckets[l.z * side > limit ? 'cutaway' : 'main'].push(l);
  }

  const up = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);
  const qYaw = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const lensC = new THREE.Vector3();

  for (const key of ['main', 'cutaway']) {
    const list = buckets[key];
    if (!list.length) continue;
    const housing = new THREE.InstancedMesh(housingGeo, housingMat, list.length);
    const lens = new THREE.InstancedMesh(lensGeo, lensMat, list.length);
    const halo = new THREE.InstancedMesh(haloGeo, haloMat, list.length);
    housing.name = `${groups[key].name}_housing`;
    lens.name = `${groups[key].name}_lens`;
    halo.name = `${groups[key].name}_halo`;
    halo.renderOrder = 3;
    list.forEach((l, i) => {
      // local +Z -> the seats' direction; then lean the lamp head toward them
      qYaw.setFromAxisAngle(up, Math.atan2(l.out[0], l.out[1]));
      qTilt.setFromAxisAngle(xAxis, -P.tilt);
      q.copy(qYaw).multiply(qTilt);
      const k = P.scale * l.scale;
      s.set(k, k, k);
      pos.set(l.x, l.y, l.z);
      m.compose(pos, q, s);
      housing.setMatrixAt(i, m);
      lens.setMatrixAt(i, m);
      lensC.set(0, LENS_Y - 0.08, 0).applyQuaternion(q).multiplyScalar(k).add(pos);
      m.makeTranslation(lensC.x, lensC.y, lensC.z);
      // halo grows with the lamp
      m.scale(s.set(l.scale, l.scale, l.scale));
      halo.setMatrixAt(i, m);
    });
    for (const im of [housing, lens, halo]) {
      im.castShadow = false;
      im.receiveShadow = false;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      groups[key].add(im);
    }
  }

  return { main: groups.main, cutaway: groups.cutaway, count: lamps.length, mats: { lens: lensMat, halo: haloMat } };
}
