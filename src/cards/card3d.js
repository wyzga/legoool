// WISŁA CARDS: copied unchanged from the wislacards repo (app/src/card3d.js); keep the two in step.
import * as THREE from 'three';
import { cardShader } from './shaders.js';

// Sized to fit inside the pack; the app scales it up when showing it.
export const CARD_W = 1.7;
export const CARD_H = CARD_W * 2100 / 1500;
const RADIUS = CARD_W * 64 / 1500;
const THICKNESS = .014;

function outline() {
  const w = CARD_W / 2, h = CARD_H / 2, r = RADIUS;
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.absarc(w - r, -h + r, r, -Math.PI / 2, 0);
  shape.lineTo(w, h - r);
  shape.absarc(w - r, h - r, r, 0, Math.PI / 2);
  shape.lineTo(-w + r, h);
  shape.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI);
  shape.lineTo(-w, -h + r);
  shape.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  return shape;
}

function faceGeometry(shape) {
  const geometry = new THREE.ShapeGeometry(shape, 10);
  const position = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / CARD_W + .5, position.getY(i) / CARD_H + .5);
  return geometry;
}

export class Card3D {
  constructor(shared, reverse) {
    this.group = new THREE.Group();
    this.group.visible = false;
    const shape = outline();
    const face = faceGeometry(shape);

    const material = (map, mask) => new THREE.ShaderMaterial({
      ...cardShader,
      uniforms: {
        ...shared,
        uMap: { value: map },
        uMask: { value: mask },
        uMaskTexel: { value: new THREE.Vector2(1 / 750, 1 / 1050) },
        uRare: { value: 0 },
        uSweep: { value: -1 },
      },
    });

    this.frontMaterial = material(reverse.map, reverse.mask);
    this.front = new THREE.Mesh(face, this.frontMaterial);
    this.front.position.z = THICKNESS / 2;

    const backMaterial = material(reverse.map, reverse.mask);
    const back = new THREE.Mesh(face, backMaterial);
    back.position.z = -THICKNESS / 2;
    back.rotation.y = Math.PI;

    const edgeGeometry = new THREE.ExtrudeGeometry(shape, { depth: THICKNESS, bevelEnabled: false, curveSegments: 10 });
    edgeGeometry.translate(0, 0, -THICKNESS / 2);
    const edge = new THREE.Mesh(edgeGeometry, [
      new THREE.MeshBasicMaterial({ visible: false }),
      new THREE.MeshBasicMaterial({ color: 0xc69a4e }),
    ]);

    this.group.add(this.front, back, edge);
    this.layers = [[edge, 2], [this.front, 2.1], [back, 2.1]];
  }

  // See Pack3D.sandwich.
  sandwich(on) {
    for (const [mesh, order] of this.layers) {
      mesh.renderOrder = on ? order : 0;
      for (const material of [].concat(mesh.material)) material.depthFunc = on ? THREE.AlwaysDepth : THREE.LessEqualDepth;
    }
  }

  // rarity: 'base', 'golden' or 'silver'. The foil's colour comes from the shared uSilver.
  show(textures, rarity) {
    const u = this.frontMaterial.uniforms;
    u.uMap.value = textures.map;
    u.uMask.value = textures.mask;
    u.uRare.value = rarity === 'base' ? 0 : 1;
    u.uSweep.value = -1;
  }

  set sweep(value) { this.frontMaterial.uniforms.uSweep.value = value; }
}
