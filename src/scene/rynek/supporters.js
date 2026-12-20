import * as T from 'three';
import { createFanLook, FanKit } from '../crowd.js';
import { random } from '../park1932/bricks.js';
import { umbrellas } from './market.js';
import { hallPoint, hallYaw } from './clothHall.js';

// Phrase boundaries in the original chant. Two downbeats per bar.
const bars = [
  0.44, 2.44, 4.44, 6.46, 8.44, 10.44, 12.35, 14.31, 16.1, 18.02, 19.89, 21.84, 23.8, 25.39, 26.87, 28.55, 30.23,
];
function beatAt(t) {
  const i = Math.max(
    0,
    bars.findLastIndex((time) => time <= t),
  );
  return Math.PI * 4 * (i + (t - bars[i]) / (bars[i + 1] - bars[i]));
}

function fillSquare(night, low) {
  const rand = random(1906);
  const blocks = new Map();
  const spacing = low ? 1.46 : 1;
  for (let row = 0; row * spacing < 144; row++) {
    const z0 = 36 - row * 0.84 * spacing;
    for (let i = 0; i * spacing < 175; i++) {
      const x = -55 + (i + rand() * 0.32) * 1.06 * spacing + (row % 2) * 0.5;
      const z = z0 + rand() * 0.32 + 0.29 * Math.sin(x * 0.71 + z0 * 0.18);
      const r = Math.hypot(x, z);
      if (
        r < 3.2 ||
        x < z * 0.98 - 1 ||
        (x > 76 && (z < -16 || z > -3)) ||
        z < -81 ||
        z > Math.max(1.3, x * 0.49 - 2) ||
        (x < 2 && z > -3)
      )
        continue;
      if ((Math.abs(x - 42) < 4.8 && Math.abs(z + 12) < 5) || (Math.abs(x - 5.1) < 3.3 && Math.abs(z + 50) < 3.3))
        continue;
      if (umbrellas.some(([ux, uz]) => Math.hypot(x - ux, z - uz) < 0.65)) continue;
      const key = Math.floor(x / 21) + ':' + Math.floor(z / 21);
      if (!blocks.has(key)) blocks.set(key, []);
      const look = createFanLook(rand, { isUltra: rand() < 0.86 });
      if (rand() < 0.37) {
        look.outfit = rand() < 0.5 ? 0 : 1;
        look.torsoHex = 0xffffff;
        look.sleeveHex = 0xbf0a23;
        look.hoodDown = false;
      }
      if (look.headgear === 'beanie' && rand() < 0.87) look.headgear = 'hair';
      if (rand() < 0.36) look.hasRaisedScarf = false;
      const phase = rand() * Math.PI * 2;
      const yaw = Math.atan2(-x, -z) + (rand() - 0.5) * 1.16 + (rand() < 0.14 ? Math.PI * 0.78 : 0);
      blocks.get(key).push({
        x,
        z,
        r,
        look,
        yaw,
        phase,
        scale: (0.81 + rand() * 0.21) * (low ? 1.22 : 1),
        delay: 0.036 * r + rand() * 0.95,
        mood: rand(),
        body: new T.Matrix4(),
        arms: new T.Matrix4(),
        scarf: look.hasRaisedScarf ? new T.Matrix4() : null,
        legs: new T.Matrix4(),
      });
    }
  }
  if (night) {
    // Separate group so the foreground fans stay full-detail.
    const fans = [];
    for (let i = 0; i < 10; i++) {
      const z = -0.8 - i * 1.03,
        x = 0.685 * z - 1.54;
      const look = createFanLook(rand);
      Object.assign(look, {
        outfit: i % 2,
        torsoHex: 0xffffff,
        sleeveHex: 0xcd1025,
        hasRaisedScarf: false,
        headgear: 'hair',
        hoodDown: false,
        hasNeckScarf: i % 3 === 1,
      });
      fans.push({
        x,
        z,
        r: 10,
        look,
        yaw: 2.08 + rand() * 0.45,
        phase: i * 2.7,
        scale: 0.98 + rand() * 0.16,
        delay: rand() * 0.65,
        mood: rand(),
        balcony: true,
        body: new T.Matrix4(),
        arms: new T.Matrix4(),
        legs: new T.Matrix4(),
      });
    }
    blocks.set('balcony', fans);
    const terrace = [];
    for (let i = 0; i < 53; i++) {
      const { x, z } = hallPoint(15.7 - i * 1.06, 0, -0.42 - rand() * 0.13);
      const look = createFanLook(rand);
      Object.assign(look, {
        outfit: 0,
        torsoHex: 0xd80723,
        sleeveHex: 0xd80723,
        hoodDown: false,
        headgear: 'hair',
        hasNeckScarf: i % 4 === 1,
        hasRaisedScarf: i % 9 === 2,
      });
      terrace.push({
        x,
        z,
        look,
        terrace: true,
        yaw: hallYaw + (rand() - 0.5) * 0.5,
        phase: rand() * 4,
        scale: 0.95 + rand() * 0.11,
        delay: rand() * 0.4,
        mood: rand(),
        body: new T.Matrix4(),
        arms: new T.Matrix4(),
        legs: new T.Matrix4(),
        scarf: look.hasRaisedScarf ? new T.Matrix4() : null,
      });
    }
    blocks.set('terrace', terrace);
  }
  return blocks;
}

function clapShader(mesh) {
  const amount = new T.InstancedBufferAttribute(new Float32Array(mesh.count), 1);
  mesh.geometry.setAttribute('aClap', amount);
  const mat = mesh.material;
  const shade = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader) => {
    shade(shader);
    // Rotate each arm around its own shoulder, keeping the mittens apart at contact.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aClap;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float side = sign(position.x);
        vec2 local = position.xy - vec2(.413 * side, 0.);
        float a = -.76 * side * aClap;
        transformed.xy = mat2(cos(a),sin(a),-sin(a),cos(a)) * local + vec2(.413 * side,0.);`,
      );
  };
  mat.customProgramCacheKey = () => 'rynekHands';
}

export async function supporters(scene, manifest, night) {
  const kit = await FanKit.load(null, manifest);
  const groups = [];
  const low = scene.userData.low;
  for (const fans of fillSquare(night, low).values()) {
    const far = !fans[0].balcony && !fans[0].terrace && (low || Math.min(...fans.map((f) => f.r)) > 27);
    const bounds = new T.Box3();
    for (const f of fans) bounds.expandByPoint(new T.Vector3(f.x, f.terrace ? 10.5 : f.balcony ? 8 : 1, f.z));
    const meshes = [];
    for (const key of Object.keys(kit.parts)) {
      if (key === 'legsSeated' || (far && ['legL', 'legR', 'hoodDown'].includes(key))) continue;
      const subset = fans.filter((f) => kit.hasPart(f.look, key));
      if (!subset.length) continue;
      const mesh = kit.makeMesh(
        key,
        subset.map((f) => f.look),
        'Rynek • ' + key,
        { far },
      );
      if (key === 'arms') {
        if (!groups.length) clapShader(mesh);
        else mesh.geometry.setAttribute('aClap', new T.InstancedBufferAttribute(new Float32Array(mesh.count), 1));
      }
      const pose = key === 'raisedScarf' ? 'scarf' : key === 'arms' ? 'arms' : key.startsWith('leg') ? 'legs' : 'body';
      meshes.push({ mesh, subset, pose });
      scene.add(mesh);
    }
    groups.push({ bounds: bounds.expandByScalar(1.7), fans, meshes });
  }

  const frustum = new T.Frustum(),
    matrix = new T.Matrix4(),
    swivel = new T.Matrix4();
  const pivot = new T.Matrix4().makeTranslation(0, kit.shoulderY, 0);
  const size = new T.Vector3();
  const euler = new T.Euler(0, 0, 0, 'YXZ');
  return (time, camera) => {
    const beat = night ? ((time - 30.65) * Math.PI * 2) / 1.26 : beatAt(time);
    const chorus = night
      ? T.MathUtils.smoothstep(time, 29.8, 31.1) * (1 - T.MathUtils.smoothstep(time, 54.1, 56.2))
      : T.MathUtils.smoothstep(time, 11.8, 12.65) * (1 - T.MathUtils.smoothstep(time, 21.7, 22.64));
    const applause = night ? T.MathUtils.smoothstep(time, 55, 57) : T.MathUtils.smoothstep(time, 23.2, 24.7);
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { bounds, fans, meshes } of groups) {
      const street = camera.userData.street;
      const visible = !(street ? fans[0].balcony : fans[0].terrace) && frustum.intersectsBox(bounds);
      for (const { mesh } of meshes) mesh.visible = visible;
      if (!visible) continue;
      for (const f of fans) {
        const { phase, x, z, scale, delay, mood } = f;
        const yaw = street && !f.terrace ? hallYaw + Math.PI + 0.4 * Math.sin(phase) : f.yaw;
        const pulse = beat - delay + 0.19 * Math.sin(phase + time * 2.7);
        const rock = Math.sin(pulse * 0.5 + phase * 0.28);
        const jump = Math.max(0, Math.cos(pulse * 2)) ** 1.5 * (0.04 + chorus * 0.18) * mood;
        const dy = (f.terrace ? 10.1 : f.balcony ? 6.99 : 0) + jump + 0.024 * Math.sin(phase + time * 3.1) + 0.04;
        const lean = rock * (0.045 + chorus * 0.052) + 0.032 * Math.sin(phase + time * 4.8);
        const tilt = (f.balcony || f.terrace ? 0.14 : -Math.min(0.18, 2.9 / f.r)) + 0.049 * Math.sin(pulse + phase);
        size.setScalar(scale);
        f.legs
          .makeRotationY(yaw)
          .scale(size)
          .setPosition(x, kit.hipStandY * scale + dy, z);
        f.body
          .makeRotationFromEuler(euler.set(tilt, yaw + 0.06 * rock, lean))
          .scale(size)
          .setPosition(x, kit.lift * scale + dy, z);
        f.arms.multiplyMatrices(f.body, pivot);
        let angle;
        if (f.scarf) {
          angle = -2.69 + 0.11 * Math.sin(pulse + phase * 0.39) + 0.09 * Math.sin(time * 2.5 + phase);
          f.scarf.multiplyMatrices(f.arms, swivel.makeRotationX(angle + 2.38));
        } else {
          const raise = 0.5 + 0.5 * Math.sin(time * 1.41 + phase);
          const level = Math.min(1, 0.08 + 0.67 * mood + 0.33 * raise + 0.26 * chorus + 0.42 * applause);
          angle = -0.2 - level * 2.26 - 0.29 * Math.cos(pulse + phase * 0.47);
          if (f.balcony) angle = -2.28 - 0.45 * Math.cos(pulse + phase * 0.51) - 0.28 * mood;
          f.clap = applause * (0.5 + 0.5 * Math.cos((time - 24.65) * 13.7 - delay * 1.4 + phase * 0.24)) ** 0.61;
        }
        f.arms.multiply(swivel.makeRotationX(angle));
      }
      for (const { mesh, subset, pose } of meshes) {
        const clap = mesh.geometry.attributes.aClap;
        for (let i = 0; i < subset.length; i++) {
          mesh.setMatrixAt(i, subset[i][pose]);
          if (clap) clap.setX(i, subset[i].clap || 0);
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (clap) clap.needsUpdate = true;
      }
    }
  };
}
