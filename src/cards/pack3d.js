// WISŁA CARDS: copied unchanged from the wislacards repo (app/src/pack3d.js); keep the two in step.
import * as THREE from 'three';
import { packShader } from './shaders.js';

// The same proportions as the pack pictures: 1696 x 2528.
export const PACK_H = 4;
export const PACK_W = PACK_H * 1696 / 2528;
const NX = 72, NY = 108;
const TEAR_Y = .847; // just under the top seal

// There is one card inside, so this is a thin sachet. Half of its thickness at the fullest point.
const BULGE = .05;
// The foil is lit as if it were fuller than it is, so the highlights keep rolling across the gold.
const SHADING_BULGE = .2;
// The sheets are welded along the outline, with only enough room between them not to flicker.
const SEAM = .0015;
// Wider than a grid cell, so the sheets have already met wherever the picture's edge falls between grid points.
const WELD = .075;

// The part of the picture the pack actually fills; the rest is transparent margin.
export const PACK_BODY_W = PACK_W * .725;
export const PACK_BODY_H = PACK_H * .857;

// How far each grid point lies from the pack's outline, read from the picture's transparency.
function outlineDistances(image) {
  const canvas = document.createElement('canvas');
  canvas.width = NX + 1;
  canvas.height = NY + 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, NX + 1, NY + 1);
  const { data } = context.getImageData(0, 0, NX + 1, NY + 1);
  const dx = PACK_W / NX, dy = PACK_H / NY, diagonal = Math.hypot(dx, dy);
  const d = new Float32Array((NX + 1) * (NY + 1));
  for (let i = 0; i < d.length; i++) d[i] = data[i * 4 + 3] > 128 ? 1e3 : 0;
  const at = (x, y) => (x < 0 || y < 0 || x > NX || y > NY ? 0 : d[y * (NX + 1) + x]);
  for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) {
    const i = y * (NX + 1) + x;
    d[i] = Math.min(d[i], at(x - 1, y) + dx, at(x, y - 1) + dy, at(x - 1, y - 1) + diagonal, at(x + 1, y - 1) + diagonal);
  }
  for (let y = NY; y >= 0; y--) for (let x = NX; x >= 0; x--) {
    const i = y * (NX + 1) + x;
    d[i] = Math.min(d[i], at(x + 1, y) + dx, at(x, y + 1) + dy, at(x + 1, y + 1) + diagonal, at(x - 1, y + 1) + diagonal);
  }
  return d;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// How full the pack is at each grid point, from 0 at the welds and seals to about 1 in the middle.
function fullness(distances) {
  const f = new Float32Array(distances.length);
  for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) {
    const i = y * (NX + 1) + x;
    const u = x / NX, v = 1 - y / NY;
    const body = smooth(.165, .23, v) * (1 - smooth(.79, .854, v));
    const puff = Math.pow(Math.min(1, Math.max(0, distances[i] - WELD) / (.62 - WELD)), .58);
    const lumps = .09 * Math.sin(u * 7 + 1.3) * Math.sin(v * 9 + .7) + .045 * Math.sin(u * 15 + v * 11);
    f[i] = body * puff * (1 + lumps);
  }
  return f;
}

function sheet(full, side) {
  const positions = new Float32Array((NX + 1) * (NY + 1) * 3);
  const uvs = new Float32Array((NX + 1) * (NY + 1) * 2);
  for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) {
    const i = y * (NX + 1) + x;
    const u = x / NX, v = 1 - y / NY;
    positions.set([(u - .5) * PACK_W, (v - .5) * PACK_H, (SEAM + full[i] * SHADING_BULGE) * side], i * 3);
    uvs.set([side > 0 ? u : 1 - u, v], i * 2);
  }
  const index = [];
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
    const a = y * (NX + 1) + x, b = a + 1, c = a + NX + 1, d = c + 1;
    if (side > 0) index.push(a, c, b, b, c, d);
    else index.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  for (let i = 0; i < full.length; i++) positions[i * 3 + 2] = (SEAM + full[i] * BULGE) * side;
  return geometry;
}

export class Pack3D {
  constructor(shared, front, back) {
    this.group = new THREE.Group();
    this.stripGroup = new THREE.Group();
    const y0 = (TEAR_Y - .5) * PACK_H;
    this.stripGroup.position.y = y0;
    this.stripOffset = new THREE.Group();
    this.stripOffset.position.y = -y0;
    this.stripGroup.add(this.stripOffset);
    this.group.add(this.stripGroup);

    this.tear = {
      uProgress: { value: 0 }, uOpen: { value: 0 }, uGlow: { value: 0 }, uInner: { value: 0 }, uClip: { value: 0 },
    };

    const full = fullness(outlineDistances(front.map.image));
    const material = (textures, side, strip) => new THREE.ShaderMaterial({
      ...packShader,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      uniforms: {
        ...shared,
        ...this.tear,
        uMap: { value: textures.map },
        uMask: { value: textures.mask },
        uW: { value: PACK_W },
        uH: { value: PACK_H },
        uTearY: { value: TEAR_Y },
        uSide: { value: side },
        uStrip: { value: strip },
      },
    });

    this.layers = [];
    for (const [textures, side] of [[front, 1], [back, -1]]) {
      const geometry = sheet(full, side);
      const body = new THREE.Mesh(geometry, material(textures, side, 0));
      const strip = new THREE.Mesh(geometry, material(textures, side, 1));
      this.group.add(body);
      this.stripOffset.add(strip);
      this.layers.push([body, side > 0 ? 3 : 1], [strip, side > 0 ? 5 : 4]);
    }
    this.stripGroup.visible = false;
  }

  // While the card comes out, it must stay between the two sheets however the pack tilts. Depth cannot
  // promise that for two surfaces this close, so draw strictly in order: back, card, front, strip.
  sandwich(on) {
    for (const [mesh, order] of this.layers) {
      mesh.renderOrder = on ? order : 0;
      mesh.material.depthFunc = on ? THREE.AlwaysDepth : THREE.LessEqualDepth;
    }
  }

  reset() {
    for (const u of Object.values(this.tear)) u.value = 0;
    this.stripGroup.visible = false;
    this.stripGroup.position.set(0, (TEAR_Y - .5) * PACK_H, 0);
    this.stripGroup.rotation.set(0, 0, 0);
    this.stripGroup.scale.setScalar(1);
    this.sandwich(false);
  }

  armTear() {
    this.tear.uClip.value = 1;
    this.stripGroup.visible = true;
  }

  get tearHeight() { return (TEAR_Y - .5) * PACK_H; }
}
