// Blue-brick corners: the three open corner stands (NE, SE, SW; the NW corner is the Okrąglak)
// are re-skinned as Wisła blue LEGO-style bricks. Purely a shader patch on the stadium GLB
// materials (no extra meshes, no extra draw calls):
//   - region mask in world space (|x| > 31.45 && |z| > 23.0, not the NW quadrant, incl. the side walls of the stands that face it), so the main
//     stands sharing the same meshes keep their look;
//   - world-space running-bond brick grid on the faces (axis picked from the screen-space face
//     normal), aligned to the corner tiers' stud grid (1.72 m pitch): dark mortar-less seams that
//     fade out with distance (no moiré), per-brick tone jitter and a sprinkle of navy bricks;
//   - the bowl only: the facades (04_*) keep the ground's own white and grey, outside and in;
//   - the studs are the model's own geometry (seat bricks, wall tops), only recoloured.
// Chains any existing onBeforeCompile (the stand grade from sectorLamps.js) and extends its
// program cache key, so the night grading / sector-lamp pools still apply on top.
import * as THREE from 'three';

/** Tunables (read when the stadium is built). Colours are sRGB hex. */
export const BRICK_CORNERS = {
  // corner region (folded |x|, |z|): long stands end at |x| 31.6, end stands at |z| 23.15; the
  // bounds take in the stand side walls facing the corner
  minX: 31.45,
  minZ: 23.0,
  maxX: 61.0,
  maxZ: 46.5,
  stud: 1.72, // stud pitch of the stadium model (m)
  origin: [0.7, 0.27], // stud-grid phase in folded |x|, |z| (seams fall between studs)
  seam: 0.055, // half width of a brick seam (m)
  roles: {
    // seat bricks and steps of the corner tiers: royal blue, the odd navy brick
    seat: { base: 0x1f63e6, alt: 0x0b2a6b, altMix: 0.1, course: 0.688, len: 3.44 },
    // tier walls, balcony fronts, pitch-side wall: darker blue so the tiers read against them
    wall: { base: 0x1048b8, alt: 0x0b2a6b, altMix: 0.25, course: 2.064, len: 6.88 },
  },
};

// Stadium GLB meshes recoloured inside the corner region (lower-case node names)
const TARGETS = {
  '03_stands_bowl_blue': 'seat',
  '03_stands_bowl_lightbluishgray': 'wall',
  // printed seat ramps of the four stands: only their side walls facing a corner fall in the mask
  '03_stands_bowl_print_stand_al': 'wall',
  '03_stands_bowl_print_stand_au': 'wall',
  '03_stands_bowl_print_stand_el': 'wall',
  '03_stands_bowl_print_stand_eu': 'wall',
  '03_stands_bowl_print_stand_c': 'wall',
  '03_stands_bowl_print_stand_g': 'wall',
};

const f = (n) => Number(n).toFixed(4);

function patchMaterial(material, role) {
  if (!material || !material.isMeshStandardMaterial) return material;
  if (material.userData.brickCorners) return material; // shared material: first role wins
  const cfg = BRICK_CORNERS;
  const r = cfg.roles[role];
  const uniforms = {
    uBrickBase: { value: new THREE.Color(r.base) },
    uBrickAlt: { value: new THREE.Color(r.alt) },
    uBrickAltMix: { value: r.altMix },
    uBrickCell: { value: new THREE.Vector3(r.len, r.course, cfg.stud * 2) },
  };
  material.userData.brickCorners = { role, uniforms };
  const baseKey = material.customProgramCacheKey();
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBrickWorld;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
  vec4 brickWorld = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  brickWorld = instanceMatrix * brickWorld;
#endif
  vBrickWorld = ( modelMatrix * brickWorld ).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBrickWorld;
uniform vec3 uBrickBase;
uniform vec3 uBrickAlt;
uniform float uBrickAltMix;
uniform vec3 uBrickCell; // brick length, course height, top-face plate depth
float brickHash( vec3 p ) {
  p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
  p += dot( p, p.yxz + 33.33 );
  return fract( ( p.x + p.y ) * p.z );
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    vec3 bw = vBrickWorld;
    // derivatives in uniform control flow; the brick work below only runs inside the corners
    vec3 bdx = dFdx( bw );
    vec3 bdy = dFdy( bw );
    float ax = abs( bw.x );
    float az = abs( bw.z );
    bool inCorner = ax > ${f(cfg.minX)} && az > ${f(cfg.minZ)} && ax < ${f(cfg.maxX)} && az < ${f(cfg.maxZ)}
      && !( bw.x < 0.0 && bw.z < 0.0 ); // NW corner = Okrąglak
    if ( inCorner ) {
      vec3 gn = abs( normalize( cross( bdx, bdy ) ) );
      vec3 fw = abs( bdx ) + abs( bdy ); // fwidth of the world position
      vec3 q = vec3( ax - ${f(cfg.origin[0])}, bw.y, az - ${f(cfg.origin[1])} );
      bool top = gn.y > 0.7;
      bool sideX = gn.x > gn.z;
      // (along, up) brick coordinates per face orientation; top faces: plates along x
      vec2 buv = top ? q.xz : ( sideX ? q.zy : q.xy );
      vec2 aa = max( top ? fw.xz : ( sideX ? fw.zy : fw.xy ), vec2( 1e-4 ) );
      vec2 cell = top ? vec2( uBrickCell.x, uBrickCell.z ) : uBrickCell.xy;
      float course = floor( buv.y / cell.y );
      float bu = buv.x + mod( course, 2.0 ) * 0.5 * cell.x; // running bond
      float bidx = floor( bu / cell.x );
      vec2 fr = vec2( bu - bidx * cell.x, buv.y - course * cell.y );
      vec2 de = min( fr, cell - fr );
      vec2 sw = vec2( ${f(cfg.seam)} );
      // seams fade out once they get thinner than a pixel (no moiré in the distance)
      vec2 seam2 = ( 1.0 - smoothstep( sw - aa, sw + aa, de ) ) * clamp( 1.6 * sw / aa, 0.0, 1.0 );
      float seam = max( seam2.x, seam2.y );
      float bh = brickHash( vec3( bidx, course, top ? 7.0 : ( sideX ? 3.0 : 5.0 ) ) );
      vec3 brick = mix( uBrickBase, uBrickAlt, step( 1.0 - uBrickAltMix, bh ) );
      brick *= 0.9 + 0.16 * fract( bh * 13.7 );
      // soft top-lit bevel: a touch brighter toward each brick's upper edge
      brick *= top ? 1.0 : 0.94 + 0.1 * clamp( fr.y / cell.y, 0.0, 1.0 );
      brick *= 1.0 - 0.72 * seam;
      diffuseColor.rgb = brick;
    }
  }`
      );
  };
  material.customProgramCacheKey = () => `${baseKey}|brickCorners2`;
  material.needsUpdate = true;
  return material;
}

/** Re-skin the corner stands of the stadium GLB (call once, after the stand grade). */
export function applyBrickCorners(model) {
  // Materials also used outside the target meshes (e.g. the plaza baseplate) get a private copy
  // that keeps any existing shader patch.
  const users = new Map();
  model.traverse((node) => {
    if (!node.isMesh) return;
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!users.has(m)) users.set(m, new Set());
      users.get(m).add(TARGETS[(node.name || '').toLowerCase()] || '-');
    }
  });
  const copies = new Map();
  const own = (m, role) => {
    const u = users.get(m);
    if (!m || !u || (u.size === 1 && u.has(role))) return m;
    const key = `${m.uuid}:${role}`;
    if (!copies.has(key)) {
      const c = m.clone();
      c.onBeforeCompile = m.onBeforeCompile;
      c.customProgramCacheKey = m.customProgramCacheKey;
      delete c.userData.brickCorners;
      copies.set(key, c);
    }
    return copies.get(key);
  };
  let patched = 0;
  model.traverse((node) => {
    if (!node.isMesh) return;
    const role = TARGETS[(node.name || '').toLowerCase()];
    if (!role) return;
    const swap = (m) => {
      const out = patchMaterial(own(m, role), role);
      if (out?.userData?.brickCorners) patched++;
      return out;
    };
    node.material = Array.isArray(node.material) ? node.material.map(swap) : swap(node.material);
  });
  return patched;
}

// The three open corners are backed by a plain block under the terraces (47.5..57.6 × 33.5..43.3 m, 16 m high),
// square, while the rows in front of it run diagonally: its inner edge came up through the top rows.
const CORE = { MESH: '03_stands_bowl_darkgray', X: [47.3, 57.8], Z: [33.3, 43.5], TOP: 14.6 };

/** Cut those blocks along the diagonal behind the last row and down to its height (call before anything clones the mesh). */
export function trimCornerCores(model) {
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let moved = 0;
  model.traverse((node) => {
    if (!node.isMesh || (node.name || '').toLowerCase() !== CORE.MESH) return;
    const pos = node.geometry.attributes.position;
    const nor = node.geometry.attributes.normal;
    const inv = node.matrixWorld.clone().invert();
    const toWorld = new THREE.Matrix3().getNormalMatrix(node.matrixWorld);
    const toLocal = new THREE.Matrix3().getNormalMatrix(inv);
    const midX = (CORE.X[0] + CORE.X[1]) / 2;
    const midZ = (CORE.Z[0] + CORE.Z[1]) / 2;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
      const ax = Math.abs(v.x);
      const az = Math.abs(v.z);
      if (ax < CORE.X[0] || ax > CORE.X[1] || az < CORE.Z[0] || az > CORE.Z[1]) continue;
      const sx = Math.sign(v.x);
      const sz = Math.sign(v.z);
      if (ax < midX && az < midZ) v.set(sx * midX, v.y, sz * midZ); // the inner edge goes back onto the diagonal
      v.y = Math.min(v.y, CORE.TOP);
      v.applyMatrix4(inv);
      pos.setXYZ(i, v.x, v.y, v.z);
      moved++;
      if (!nor) continue;
      v.fromBufferAttribute(nor, i).applyMatrix3(toWorld).normalize();
      if (v.x * sx > -0.5 && v.z * sz > -0.5) continue;
      v.set(-sx, 0, -sz).applyMatrix3(toLocal).normalize(); // the two inner faces are one slanted wall now
      nor.setXYZ(i, v.x, v.y, v.z);
    }
    if (!moved) return;
    pos.needsUpdate = true;
    if (nor) nor.needsUpdate = true;
    node.geometry.computeBoundingBox();
    node.geometry.computeBoundingSphere();
  });
  return moved;
}
