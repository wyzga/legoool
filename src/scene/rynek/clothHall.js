import * as T from 'three';
import { Bricks, decal, paint, star } from '../park1932/bricks.js';

// Local x follows the terrace towards the tower, +z looks out onto the square.
export const hallYaw = Math.PI - 0.457;
export function hallPoint(x, y, z) {
  const c = Math.cos(hallYaw),
    s = Math.sin(hallYaw);
  return new T.Vector3(23 + c * x + s * z, y, 14.05 - s * x + c * z);
}
// Halve shoulder-to-wrist reach for props, keeping the grip and prop dimensions intact.
const reachScale = 0.5;
const gripDrop = 0.44;
const flareReach = 1.51 * reachScale;
const phoneReach = 0.55 * reachScale;
export const torch = hallPoint(10.65, 1.25 + flareReach + gripDrop, 5.75);
export const torchHeight = (t) => torch.y + 0.18 * reachScale * Math.sin(t * 4.3 + torch.x);
const stone = 0xffe6c6,
  cream = 0xfff1dc,
  shade = 0xb88e75,
  iron = 0x251e26;

function arcade(b, x) {
  // The two halves of the pointed arch spring from the capitals.
  for (const sign of [-1, 1]) {
    const point = (a, depth) => [x + sign * (4.4 * Math.cos(a) - 1.35), 4.12 + 4.4 * Math.sin(a), depth];
    const step = Math.acos(1.35 / 4.4) / 11;
    for (let j = 0; j < 11; j++) {
      const p = point(j * step, 0),
        q = point((j + 1) * step, 0);
      b.face([p, q, [q[0], 9.18, 0], [p[0], 9.18, 0]], stone);
      b.face([p, q, [q[0], q[1], -3.4], [p[0], p[1], -3.4]], 0xc49983);
      for (const [w, depth, color] of [
        [0.59, 0.09, shade],
        [0.51, 0.17, cream],
        [0.36, 0.25, shade],
        [0.27, 0.34, stone],
      ]) {
        b.beam(point(j * step - 0.004, 0.01), point((j + 1) * step + 0.004, 0.01), w, depth, color);
      }
    }
  }
  const pier = x - 3.6;
  b.box(pier, -0.5, 1.1, 1, 4.12, 5.06, stone);
  b.box(pier, -0.3, 0.93, 1, 0, 4.12, stone);
  for (let i = 0; i < 3; i++) {
    b.box(pier, -0.22, 1.1 + 0.18 * i, 1.08 + 0.2 * i, 3.61 + i * 0.17, 0.17, i === 1 ? shade : cream, i === 2);
  }
  b.box(pier, 0.18, 0.055, 0.12, 4.38, 1.24, iron);
  for (const s of [-1, 1]) {
    b.beam([pier, 5.38, 0.22], [pier + s * 0.22, 5, 0.22], 0.065, 0.09, iron);
    b.beam([pier, 4.8, 0.22], [pier + s * 0.22, 5, 0.22], 0.065, 0.09, iron);
  }
  b.box(x, -3.55, 7.19, 0.32, 0, 9.2, 0xe7c7a6);
  b.box(x, -1.32, 0.035, 0.035, 6.84, 1.74, iron);
  b.box(x, -1.32, 0.22, 0.22, 6.52, 0.34, iron);
  b.box(x, -1.32, 0.16, 0.25, 6.57, 0.21, 0xffca71);

  // Cornice, open balustrade and the stepped attic behind it.
  b.box(x, -1.61, 7.2, 3.76, 9.12, 0.32, shade);
  b.box(x, -1.82, 7.2, 3.3, 9.44, 0.66, 0x695048);
  b.box(x, 0, 7.19, 0.72, 9.34, 0.11, cream);
  b.box(x, 0, 7.19, 0.64, 10.37, 0.18, stone, true);
  for (let i = 0; i < 3; i++) b.box(pier + i * 2.4, 0, 0.25, 0.51, 9.44, 0.94, shade);
  b.box(x, -3.5, 7.19, 0.64, 9.38, 5.29, stone);
  b.box(x, -3.46, 7.2, 0.87, 14.48, 0.17, shade, true);
  for (const u of [x - 1.8, x + 1.8]) {
    for (let j = 0; j < 3; j++) b.box(u, -3.51, 3.56 - 0.83 * j, 0.62, 14.62 + j * 0.18, 0.18, stone);
    b.box(u, -3.5, 0.66, 0.89, 15.12, 0.21, shade, true);
    b.box(u, -3.5, 0.38, 0.43, 15.33, 0.33, cream, true);
  }
}

function cafe(g, w, sign) {
  g.translate(w / 2, 735);
  g.fillStyle = '#301e23';
  g.font = 'bold 84px Georgia';
  g.textAlign = 'center';
  if (sign) g.fillText('1910', 0, -554);
  const name = sign ? 'J.NOWOROLSKI' : '';
  for (let i = 0; i < name.length; i++) {
    g.save();
    g.rotate((i - (name.length - 1) / 2) * 0.157);
    g.fillText(name[i], 0, -417);
    g.restore();
  }
  g.beginPath();
  g.arc(0, 0, 333, Math.PI, 2 * Math.PI);
  g.lineTo(333, 300);
  g.lineTo(-333, 300);
  g.fill();
  g.clip();
  for (let i = -10; i < 10; i++) {
    for (let j = -10; j < 9; j++) {
      g.fillStyle = ['#604038', '#97714e', '#483437', '#886545'][(i * i + j * j + i + 21) % 4];
      g.fillRect(i * 35 + 2, j * 35 + 2, 31, 31);
    }
  }
  g.fillStyle = '#261b21';
  for (const dx of [-305, -158, 0, 158, 305]) g.fillRect(dx - 12, -340, 24, 680);
  g.fillRect(-333, -10, 666, 20);
}

function tracery(g, w, h) {
  g.fillStyle = '#e9ceb4';
  g.fillRect(0, 0, w, h);
  for (const center of [256, 768]) {
    g.save();
    g.translate(center, h / 2);
    g.rotate(Math.PI / 4);
    g.strokeStyle = '#b08b73';
    g.lineWidth = 19;
    g.strokeRect(-167, -167, 334, 334);
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.beginPath();
      g.arc(77, 77, 76, 0, Math.PI * 2);
      g.stroke();
      g.globalCompositeOperation = 'destination-out';
      g.fill();
      g.fillRect(0, 0, 78, 78);
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();
  }
}

function banners(root) {
  const flag = paint('Biała Gwiazda', 512, 384, (g, w, h) => {
    g.fillStyle = '#ed0728';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1747be';
    g.beginPath();
    g.moveTo(0, 290);
    g.lineTo(420, 0);
    g.lineTo(w, 0);
    g.lineTo(w, 70);
    g.lineTo(60, h);
    g.lineTo(0, h);
    g.fill();
    g.fillStyle = '#fff';
    star(g, 264, 193, 159);
  });
  const red = paint('Wisła Kraków', 512, 640, (g, w, h) => {
    g.fillStyle = '#ce0024';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fbe2a9';
    star(g, 256, 155, 94);
    g.textAlign = 'center';
    g.font = 'italic bold 118px Georgia';
    g.fillText('Wisła', 256, 375);
    g.font = 'bold 65px Georgia';
    g.fillText('KRAKÓW', 256, 465);
  });
  const cloths = [
    [-9.5, red, 2.65, 3.35],
    [-4.7, flag, 2.85, 2.08],
    [11.4, flag, 2.85, 2.08],
  ].map(([x, map, w, h]) => {
    const mesh = new T.Mesh(new T.PlaneGeometry(w, h, 22, 14), new T.MeshStandardMaterial({ map, side: T.DoubleSide }));
    mesh.position.set(x, 10.64 - h / 2, 0.46);
    root.add(mesh);
    return mesh;
  });
  return (time) => {
    for (const { geometry, position } of cloths) {
      const { position: p, uv } = geometry.attributes;
      for (let i = 0; i < p.count; i++) {
        const u = uv.getX(i),
          drop = 1 - uv.getY(i);
        const wave = time * 3.3 - drop * 3 + u * 5 + position.x;
        p.setZ(i, drop * (0.32 + 0.18 * Math.sin(wave) + 0.095 * Math.sin(u * 26 + wave)));
        p.setY(i, geometry.parameters.height * (0.5 - drop) + drop * 0.1 * Math.cos(wave));
      }
      p.needsUpdate = true;
      geometry.computeVertexNormals();
    }
  };
}

function raisedHands(root) {
  const screen = paint('Nagrywanie', 96, 160, (g, w, h) => {
    g.fillStyle = '#342145';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ff927f';
    g.fillRect(0, 47, w, 75);
    for (let x = 0; x < w; x += 32) {
      g.fillStyle = '#542036';
      g.beginPath();
      g.arc(x + 16, 86, 13, Math.PI, 2 * Math.PI);
      g.lineTo(x + 29, 122);
      g.lineTo(x + 3, 122);
      g.fill();
    }
    g.fillStyle = '#ff2a3d';
    g.beginPath();
    g.arc(48, 141, 10, 0, Math.PI * 2);
    g.fill();
  });
  const arms = [
    [10.65, 5.75, 'flare'],
    [5.4, 8.7, 'phone'],
    [9, 9.4, 'phone'],
    [1.65, 7.3, 'phone'],
    [12, 10.1],
    [12.4, 7.3],
    [8, 8.5],
    [6.8, 11.6],
    [3.4, 6.2],
    [-3, 6.6],
    [14.2, 9.4],
  ].map(([x, z, prop], i) => {
    const b = new Bricks(root, 'Uniesiona ręka');
    const scale = prop ? reachScale : 1;
    const reach = prop === 'flare' ? flareReach : prop === 'phone' ? phoneReach : 0.88;
    b.beam(
      [(i % 2 ? 0.24 : -0.28) * scale, -gripDrop - reach, 0.03 * scale],
      [0, -gripDrop, 0],
      0.2,
      0.23,
      i % 3 ? 0xcc0e29 : 0xe59a71,
    );
    b.box(0, 0, 0.23, 0.24, -0.54, 0.21, 0xe59a71);
    if (prop === 'flare') {
      b.box(0, 0, 0.11, 0.12, -0.61, 0.6, iron);
      b.box(0, 0, 0.14, 0.15, -0.22, 0.21, 0xffc28d);
    } else if (prop === 'phone') {
      b.box(0, 0.09, 0.25, 0.08, -0.43, 0.45, iron);
      const display = decal(b.root, 'Ekran', screen, 0.21, 0.37, [0, -0.21, 0.134]);
      display.material.emissiveMap = screen;
      display.material.emissive.setScalar(0.7);
    } else {
      b.box(0, 0, 0.22, 0.22, -0.34, 0.16, 0xe59a71);
    }
    const arm = b.finish();
    arm.position.set(x, 0, z);
    arm.rotation.y = Math.atan2(3.8 - x, 11.8 - z);
    return { arm, prop, reach };
  });
  return (t) => {
    arms.forEach(({ arm, prop, reach }, i) => {
      const sway = (prop === 'phone' ? 0.09 * reachScale : 0.19) * Math.sin((t - 30.65) * 2.493 + i * 0.7);
      arm.position.y = prop === 'flare' ? torchHeight(t) : 1.32 + reach + gripDrop + sway;
      arm.rotation.z = 0.12 * Math.sin(t * 2.1 + i);
    });
  };
}

export function clothHall(scene) {
  const root = new T.Group();
  root.position.copy(hallPoint(0, 0, 0));
  root.rotation.y = hallYaw;
  root.userData.low = scene.userData.low;
  scene.add(root);
  const b = new Bricks(root, 'Sukiennice • podcienia i attyka');
  const door = paint('Kawiarnia', 1024, 1024, (g, w) => cafe(g, w, true));
  const shop = paint('Witryna', 1024, 1024, (g, w) => cafe(g, w, false));
  const rail = paint('Maswerk', 1024, 512, tracery);
  rail.wrapS = T.RepeatWrapping;
  rail.repeat.x = 3;
  for (let i = -6; i <= 2; i++) {
    const x = i * 7.2;
    arcade(b, x);
    decal(root, 'Balustrada', rail, 7.2, 0.97, [x, 9.91, 0.09]);
    decal(root, 'Witryna', i === 1 ? door : shop, 6.75, 6.75, [x, 3.38, -3.36]);
  }
  b.box(16, -5, 6, 6, 0, 16, 0xb98365);
  for (const y of [12, 15.9]) b.box(16, -5, 6.48, 6.48, y, 0.29, cream, true);
  for (let i = 0; i < 8; i++) b.box(16, -5, 6 - i * 0.74, 6 - i * 0.74, 16.19 + i * 0.36, 0.36, 0x664a41);
  for (const x of [13, 19]) b.box(x, -2, 0.51, 0.51, 16.15, 1.3, cream, true);
  for (const x of [-7, 9, 15]) {
    const z = x === -7 ? 3 : 6;
    b.box(x, z, 0.11, 0.11, 0, 4.8, shade);
    for (let j = 0; j < 6; j++) b.box(x, z, 0.78 - j * 0.1, 0.78 - j * 0.1, 1.5 + j * 0.53, 0.53, cream, true);
    if (x !== 15) {
      const end = x === -7 ? 9 : 15;
      const mid = [(x + end) / 2, 3.98, (z + 6) / 2];
      b.beam([x, 4.68, z], mid, 0.028, 0.028, iron);
      b.beam(mid, [end, 4.68, 6], 0.028, 0.028, iron);
    }
  }
  b.finish();
  const flutter = banners(root);
  const hands = raisedHands(root);
  const front = new T.DirectionalLight(0xffe6ec, 1.12);
  front.position.set(1, 3, 10);
  front.target.position.set(0, 0, 0);
  root.add(front, front.target);
  const blue = new T.PointLight(0x235dff, 63, 12);
  blue.position.set(-5.3, 14.4, -1.5);
  const rose = new T.PointLight(0xff153c, 160, 25);
  rose.position.set(8.7, 8, 6);
  const gold = new T.PointLight(0xffcc79, 120, 10);
  gold.position.set(15, 17.45, -0.15);
  root.add(blue, rose, gold);
  return (t, street) => {
    root.visible = street;
    if (!street) return;
    flutter(t);
    hands(t);
    rose.intensity = 106 + 8 * Math.sin(t * 27) + 6 * Math.sin(t * 17);
    blue.intensity = 135 + 18 * Math.sin(t * 4.3);
  };
}
