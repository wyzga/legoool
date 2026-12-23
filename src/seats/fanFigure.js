// MIEJSCA: the visitor's own fan. The players' brick figure (scene/klocuchFigure.js) in a fan's clothes, with a face,
// hair, glasses, a hat and a scarf put together from the options in fanLook.js. The same figure stands in the studio of the
// maker (studio.js), sits on the bought seat (arena.js) and waves in the game's intro (scene/introGuest.js).
import * as THREE from 'three';
import { applyKlocuchPose, buildKlocuchFigure, createKlocuchFaceController, roundedBox } from '../scene/klocuchFigure.js';

const BASE = import.meta.env.BASE_URL;
const FAN_K = 0.786; // the figure's units -> the crowd's (klocuchFan.js K)

export { DEFAULT_LOOK, HAIR_FOR, OPTIONS, cleanLook, cleanName, cleanNum, randomLook } from './fanLook.js';

// ---------------------------------------------------------------------------------------------
// Prints
// ---------------------------------------------------------------------------------------------
const TW = 512;
const TH = 426;
/** The skin as painted: the lights wash a pale colour out, so the paint is a little deeper than the swatch. */
const paintedSkin = (hex) => {
  const c = new THREE.Color(hex);
  const { h, s, l } = c.getHSL({}, THREE.SRGBColorSpace);
  return `#${c.setHSL(h - 0.006, Math.min(1, s * 1.05), l * (l > 0.7 ? 0.91 : 0.96), THREE.SRGBColorSpace).getHexString()}`;
};
const FONT = '"Archivo", "Arial Black", Arial, sans-serif';
const images = new Map();
function image(url) {
  if (!images.has(url)) {
    images.set(url, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    }));
  }
  return images.get(url);
}
function canvas(w, h, fill) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = fill;
  g.fillRect(0, 0, w, h);
  return [cv, g];
}
function texture(cv, repeat = false) {
  const t = new THREE.CanvasTexture(cv);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = THREE.RepeatWrapping;
  return t;
}
function star(g, cx, cy, R) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? R * 0.42 : R;
    g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
}
function text(g, s, x, y, size, fill, maxW = 440, weight = 900) {
  g.font = `${weight} ${size}px ${FONT}`;
  g.fillStyle = fill;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(s, x, y, maxW);
}

const OUTFITS = {
  red: { base: '#A60615', ink: '#ffffff', kit: 'red' },
  blue: { base: '#0340A8', ink: '#ffffff', kit: 'blue', collar: '#F4F6F9' },
  white: { base: '#EEF0F3', ink: '#A60615' },
  tee: { base: '#15171C', ink: '#F4F6F8' },
  hoodie: { base: '#1A1C22', ink: '#D9DDE4', long: true },
  jacket: { base: '#1F2D4A', ink: '#ffffff', long: true },
};
// (the kits' prints come with the neck in five skin colours)
const NECKS = { fair_nougat: '#F6D0AE', light_nougat: '#F2C89E', warm_tan: '#CF9A6B', deep_brown: '#8A5A3A', very_deep_brown: '#523322' };
function neckFor(hex) {
  const c = new THREE.Color(hex);
  let best = 'light_nougat';
  let d = Infinity;
  for (const [key, h] of Object.entries(NECKS)) {
    const k = new THREE.Color(h);
    const e = (c.r - k.r) ** 2 + (c.g - k.g) ** 2 + (c.b - k.b) ** 2;
    if (e < d) {
      d = e;
      best = key;
    }
  }
  return best;
}

async function torsoFront(look) {
  const o = OUTFITS[look.outfit];
  const [cv, g] = canvas(TW, TH, o.base);
  const cx = TW / 2;
  if (o.kit) {
    const img = await image(`${BASE}assets/tex/${o.kit}/torso_front_${neckFor(look.skin)}.png`);
    if (img) g.drawImage(img, 0, 0, TW, TH);
    return cv;
  }
  if (look.outfit === 'white') {
    g.fillStyle = '#A60615';
    g.fillRect(0, 292, TW, 24);
    g.fillStyle = '#0340A8';
    g.fillRect(0, 316, TW, 14);
    g.beginPath();
    g.fillStyle = paintedSkin(look.skin);
    g.moveTo(190, 0);
    g.lineTo(cx, 64);
    g.lineTo(322, 0);
    g.fill();
    g.strokeStyle = '#A60615';
    g.lineWidth = 14;
    g.stroke();
    g.fillStyle = '#A60615';
    star(g, 356, 132, 42);
    text(g, 'WISŁA', cx, 230, 78, '#0B2A6B');
  } else if (look.outfit === 'tee') {
    g.strokeStyle = '#3A3E46';
    g.lineWidth = 12;
    g.beginPath();
    g.arc(cx, -8, 72, 0.12 * Math.PI, 0.88 * Math.PI);
    g.stroke();
    g.fillStyle = '#F4F6F8';
    star(g, cx, 176, 84);
    text(g, 'WISŁA', cx, 322, 88, '#E0203A');
  } else if (look.outfit === 'hoodie') {
    g.fillStyle = '#0C0D10';
    g.beginPath();
    g.moveTo(180, 0);
    g.quadraticCurveTo(cx, 96, 332, 0);
    g.fill();
    g.strokeStyle = '#D9DDE4';
    g.lineWidth = 9;
    g.lineCap = 'round';
    for (const x of [222, 290]) {
      g.beginPath();
      g.moveTo(x, 40);
      g.lineTo(x + (x < cx ? -6 : 6), 132);
      g.stroke();
    }
    for (const [c, y, h] of [['#C8102E', 168, 32], ['#F1F5F9', 200, 20], ['#0A4BC4', 220, 32]]) {
      g.fillStyle = c;
      g.fillRect(0, y, TW, h);
    }
    g.fillStyle = '#ffffff';
    star(g, cx, 208, 62);
    g.strokeStyle = '#343943';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(96, TH);
    g.lineTo(140, 304);
    g.lineTo(372, 304);
    g.lineTo(416, TH);
    g.stroke();
  } else {
    g.fillStyle = '#31415F';
    g.beginPath();
    g.moveTo(156, 0);
    g.lineTo(cx, 116);
    g.lineTo(356, 0);
    g.fill();
    g.fillStyle = '#C3CAD6';
    g.fillRect(cx - 5, 60, 10, TH);
    g.strokeStyle = '#3C4E72';
    g.lineWidth = 10;
    for (const x of [78, 330]) {
      g.beginPath();
      g.moveTo(x, 312);
      g.lineTo(x + 104, 312);
      g.stroke();
    }
    g.fillStyle = '#ffffff';
    star(g, 372, 150, 30);
  }
  return cv;
}

function torsoBack(look) {
  const o = OUTFITS[look.outfit];
  const [cv, g] = canvas(TW, TH, o.base);
  if (o.collar) {
    g.fillStyle = o.collar;
    g.fillRect(156, 0, 200, 46);
  }
  if (look.outfit === 'white') {
    g.fillStyle = '#A60615';
    g.fillRect(0, 392, TW, 14);
    g.fillStyle = '#0340A8';
    g.fillRect(0, 406, TW, 8);
  }
  const name = (look.name || (look.num ? '' : 'WISŁA')).toUpperCase();
  const cx = TW / 2;
  if (o.long) {
    // (below the hood)
    text(g, name || 'WISŁA', cx, 246, 74, o.ink, 440);
    if (look.num) text(g, look.num, cx, 346, 112, o.ink, 420);
    else {
      g.fillStyle = o.ink;
      star(g, cx, 346, 48);
    }
  } else if (look.num) {
    if (name) text(g, name, cx, 104, 66, o.ink, 440, 800);
    text(g, look.num, cx, name ? 256 : 226, 220, o.ink, 420);
  } else {
    text(g, name, cx, 126, 84, o.ink, 450);
    g.fillStyle = o.ink;
    star(g, cx, 278, 84);
  }
  return cv;
}

function sleeve(look, side) {
  const o = OUTFITS[look.outfit];
  const [cv, g] = canvas(512, 489, o.base);
  if (look.outfit === 'white') {
    g.fillStyle = '#A60615';
    g.fillRect(0, 430, 512, 34);
  } else if (look.outfit === 'red') {
    g.fillStyle = '#8E0512';
    g.fillRect(0, 442, 512, 47);
  } else if (look.outfit === 'blue') {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 426, 512, 63);
  } else if (o.long) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(0, 452, 512, 37);
  }
  g.fillStyle = look.outfit === 'white' ? '#A60615' : '#ffffff';
  if (!o.long && look.outfit !== 'tee') star(g, side > 0 ? 220 : 292, 130, 54);
  return cv;
}

function trousers(look, back) {
  const c = new THREE.Color(look.legsHex);
  const shade = (k) => `#${c.clone().multiplyScalar(k).getHexString()}`;
  const [cv, g] = canvas(512, 595, look.legsHex);
  g.fillStyle = shade(0.72);
  g.fillRect(0, 0, 512, 30); // belt
  g.fillRect(226, 30, 60, 565);
  g.fillStyle = shade(0.82);
  g.fillRect(0, 412, 512, 20); // turn-ups
  g.strokeStyle = shade(0.72);
  g.lineWidth = 5;
  for (const x of [64, 352]) {
    if (back) g.strokeRect(x, 74, 96, 74);
    else {
      g.beginPath();
      g.moveTo(x, 40);
      g.quadraticCurveTo(x + 14, 92, x + 92, 84);
      g.stroke();
    }
  }
  return cv;
}

let scarfTex = null;
function scarfTexture() {
  if (scarfTex) return scarfTex;
  const [cv, g] = canvas(1024, 128, '#C8102E');
  const band = (a, b, c) => {
    g.fillStyle = c;
    g.fillRect(0, a * 128, 1024, (b - a) * 128);
  };
  band(0.17, 0.33, '#F1F3F6');
  band(0.33, 0.67, '#0A3FB0');
  band(0.67, 0.83, '#F1F3F6');
  g.fillStyle = '#C8102E';
  g.fillRect(270, 18, 484, 92);
  text(g, 'WISŁA KRAKÓW', 512, 68, 64, '#ffffff', 450);
  g.fillStyle = '#ffffff';
  star(g, 170, 64, 34);
  star(g, 854, 64, 34);
  for (let y = 0; y < 128; y += 14) {
    g.fillRect(0, y, 22, 7);
    g.fillRect(1002, y, 22, 7);
  }
  scarfTex = texture(cv);
  scarfTex.userData.shared = true;
  return scarfTex;
}

// ---------------------------------------------------------------------------------------------
// The figure
// ---------------------------------------------------------------------------------------------
const plain = (hex, roughness = 0.45, extra = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness, metalness: 0.02, ...extra });
const put = (parent, geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
};

function addGlasses(head, D, kind) {
  const sun = kind === 'sun';
  const rim = plain(sun ? '#0c0d10' : kind === 'round' ? '#2b1c12' : '#101318', 0.25);
  const glass = new THREE.MeshStandardMaterial({
    color: sun ? '#07080b' : '#dfeaff', roughness: 0.06, metalness: sun ? 0.4 : 0, transparent: !sun, opacity: sun ? 1 : 0.16, depthWrite: sun,
  });
  const z = D.headD / 2 + 0.03;
  const y = D.headH * GLASSES_Y;
  const x = 0.135;
  const w = kind === 'round' ? 0.1 : 0.115;
  const h = kind === 'round' ? 0.1 : sun ? 0.082 : 0.078;
  const shape = (a, b, r) => {
    const s = new THREE.Shape();
    if (kind === 'round') s.absarc(0, 0, a, 0, Math.PI * 2);
    else {
      s.moveTo(-a + r, -b);
      s.lineTo(a - r, -b);
      s.quadraticCurveTo(a, -b, a, -b + r);
      s.lineTo(a, b - r);
      s.quadraticCurveTo(a, b, a - r, b);
      s.lineTo(-a + r, b);
      s.quadraticCurveTo(-a, b, -a, b - r);
      s.lineTo(-a, -b + r);
      s.quadraticCurveTo(-a, -b, -a + r, -b);
    }
    return s;
  };
  for (const sx of [-1, 1]) {
    const frame = shape(w, h, 0.03);
    frame.holes.push(shape(w - 0.02, h - 0.02, 0.018));
    put(head, new THREE.ExtrudeGeometry(frame, { depth: 0.03, bevelEnabled: false, curveSegments: 20 }), rim, sx * x, y, z - 0.015);
    put(head, new THREE.ShapeGeometry(shape(w - 0.015, h - 0.015, 0.018), 20), glass, sx * x, y, z + 0.004).renderOrder = 2;
    put(head, new THREE.BoxGeometry(0.02, 0.026, D.headD * 0.62), rim, sx * (D.headW / 2 - 0.008), y + 0.01, z - D.headD * 0.31 - 0.07);
    // (the hinge follows the rounded edge of the face)
    const from = x + w - 0.012;
    const run = D.headW / 2 - 0.018 - from;
    put(head, new THREE.BoxGeometry(Math.hypot(run, 0.075) + 0.012, 0.026, 0.022), rim, sx * (from + run / 2), y + 0.01, z - 0.0375, 0, sx * Math.atan2(0.075, run));
  }
  put(head, new THREE.BoxGeometry(0.06, 0.022, 0.024), rim, 0, y + 0.012, z);
}
const GLASSES_Y = 0.592; // (the eyes' height on the face print)

function addHat(head, D, kind, hex, wide) {
  const cloth = plain(hex, kind === 'beanie' ? 0.85 : 0.6);
  const accent = plain(hex === '#F1F5F9' ? '#C8102E' : '#F1F5F9', 0.85);
  const top = D.headH;
  if (kind === 'cap') {
    put(head, roundedBox(D.headW + wide, 0.24, D.headD + wide, 0.09), cloth, 0, top - 0.03, -0.01);
    put(head, roundedBox(D.headW * 0.92, 0.26, D.headD * 0.92, 0.12), cloth, 0, top + 0.08, -0.02);
    put(head, roundedBox(D.headW * 0.86, 0.045, 0.42, 0.021), plain(new THREE.Color(hex).multiplyScalar(0.8), 0.6), 0, top - 0.115, D.headD / 2 + 0.17, 0.2);
    put(head, new THREE.SphereGeometry(0.035, 12, 8), accent, 0, top + 0.215, -0.02);
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 0.032 : 0.076;
      s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    put(head, new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false }), accent, 0, top + 0.03, (D.headD + wide) / 2 - 0.012);
    return;
  }
  put(head, roundedBox(D.headW + wide, 0.4, D.headD + wide, 0.17), cloth, 0, top + 0.02, -0.01);
  put(head, roundedBox(D.headW + wide + 0.04, 0.14, D.headD + wide + 0.04, 0.06), accent, 0, top - 0.15, -0.01);
  put(head, new THREE.IcosahedronGeometry(0.12, 2), accent, 0, top + 0.25, -0.02);
}

/** What the game's own hair makes of a style; the rest comes from addLongHair. */
const HAIR_BASE = {
  long: 'side_part_swept', long_fringe: 'fringe_straight', wavy: 'side_part_swept', curls: 'curly_top_fade', bob: 'side_part_swept',
  bob_fringe: 'fringe_straight', pixie: 'side_part_swept', pony: 'slicked', pony_high: 'slicked', pigtails: 'fringe_straight',
  braid: 'slicked', braids: 'side_part_swept', bun: 'slicked', space_buns: 'fringe_straight',
};
const UP_ON_TOP = new Set(['bun', 'space_buns', 'pixie']); // (nothing of them shows under a hat)

function addLongHair(head, D, kind, mat, hat) {
  const w = D.headW;
  const top = D.headH;
  const back = -D.headD / 2;
  const front = D.headD / 2;
  const box = (bw, h, d, rad, ...at) => put(head, roundedBox(bw, h, d, rad), mat, ...at);
  const ball = (rad, x, y, z, sy = 1) => {
    const m = put(head, new THREE.SphereGeometry(rad, 16, 12), mat, x, y, z);
    m.scale.y = sy;
    return m;
  };
  const band = (rad, x, y, z, rx = 0, rz = 0) => put(head, new THREE.TorusGeometry(rad, 0.03, 8, 18), plain('#C8102E', 0.6), x, y, z, rx, 0, rz);
  /** Hair down the back and over the ears, to `len` under the top of the head. */
  const curtain = (len, side = len - 0.08) => {
    box(w + 0.08, len, 0.22, 0.09, 0, top - len / 2 - 0.02, back - 0.005);
    for (const sx of [-1, 1]) box(0.115, side, 0.42, 0.05, sx * (w / 2 + 0.015), top - side / 2 - 0.04, -0.045);
  };
  const fringe = () => {
    if (!hat) box(w + 0.035, 0.17, 0.1, 0.045, 0, top - 0.075, front + 0.005, -0.06);
  };
  /** A plait: knots getting smaller from one point to another. */
  const plait = (from, to, n = 6) => {
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const rad = 0.1 - u * 0.028;
      ball(rad, from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u, from[2] + (to[2] - from[2]) * Math.sin((u * Math.PI) / 2), 0.86);
    }
    const [x, y, z] = to;
    band(0.05, x, y - 0.075, z, Math.PI / 2);
    box(0.1, 0.13, 0.09, 0.04, x, y - 0.15, z);
  };

  // hair combed up or back: it starts at the nape
  if (/^(pony|pigtails|braid|bun|space_buns)/.test(kind)) box(w + 0.035, 0.52, 0.34, 0.13, 0, top - 0.3, back + 0.145);
  switch (kind) {
    case 'long':
      curtain(0.78, 0.68);
      break;
    case 'long_fringe':
      curtain(0.78, 0.68);
      fringe();
      break;
    case 'wavy':
      curtain(0.7, 0.58);
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 4; i++) box(0.17, 0.2, 0.3, 0.075, sx * (w / 2 + (i % 2 ? 0.015 : 0.06)), top - 0.22 - i * 0.165, i > 1 ? 0.03 : -0.02);
      }
      for (let j = 0; j < 4; j++) {
        const n = j % 2 ? 3 : 4;
        for (let i = 0; i < n; i++) box(0.27, 0.22, 0.17, 0.08, (i - (n - 1) / 2) * 0.23, top - 0.2 - j * 0.19, back - 0.075);
      }
      break;
    case 'curls':
      curtain(0.62, 0.5);
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          ball(0.13, sx * (w / 2 + (i % 2 ? 0.03 : 0.075)), top - 0.1 - i * 0.17, 0.1 - (i % 2) * 0.05);
          ball(0.14, sx * (w / 2 + 0.03), top - 0.16 - i * 0.17, back + 0.12);
        }
      }
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) ball(0.14, (i - 1.5) * 0.23 + (j % 2 ? 0.05 : -0.05), top - 0.14 - j * 0.17, back - 0.07);
      break;
    case 'bob':
    case 'bob_fringe':
      box(w + 0.14, 0.56, 0.36, 0.13, 0, top - 0.32, back + 0.1);
      for (const sx of [-1, 1]) {
        box(0.14, 0.5, 0.42, 0.06, sx * (w / 2 + 0.02), top - 0.3, 0.0);
        box(0.13, 0.17, 0.3, 0.06, sx * (w / 2 + 0.015), top - 0.5, 0.12, 0, sx * -0.1);
      }
      if (kind === 'bob_fringe') fringe();
      break;
    case 'pixie':
      box(w * 0.7, 0.15, 0.1, 0.045, 0.1, top - 0.055, front + 0.0, -0.08, 0, -0.16);
      for (const sx of [-1, 1]) box(0.07, 0.24, 0.13, 0.03, sx * (w / 2 + 0.008), top - 0.2, 0.13);
      break;
    case 'pony':
      band(0.075, 0, top - 0.08, back - 0.06, 0.5);
      box(0.2, 0.2, 0.2, 0.085, 0, top - 0.07, back - 0.13, 0.5);
      box(0.17, 0.52, 0.16, 0.075, 0, top - 0.36, back - 0.17, 0.12);
      break;
    case 'pony_high': {
      const y = hat ? top - 0.3 : top + 0.09; // (a hat pushes it down)
      const z = hat ? back - 0.02 : back + 0.1;
      band(0.085, 0, y, z, hat ? 0.3 : 0.95);
      ball(0.16, 0, y + (hat ? -0.02 : 0.1), z - 0.12);
      box(0.24, 0.34, 0.2, 0.09, 0, y - 0.1, z - 0.24, 0.35);
      box(0.2, 0.42, 0.17, 0.08, 0, y - 0.38, z - 0.27, -0.06);
      break;
    }
    case 'pigtails':
      for (const sx of [-1, 1]) {
        const x = sx * (w / 2 + 0.07);
        band(0.07, x, top - 0.23, -0.1, 0, Math.PI / 2);
        ball(0.12, x + sx * 0.09, top - 0.24, -0.1);
        box(0.18, 0.4, 0.19, 0.08, x + sx * 0.13, top - 0.44, -0.09, 0, 0, sx * 0.14);
      }
      break;
    case 'braid': // over the shoulder, so that it is seen from the front
      box(w + 0.05, 0.34, 0.16, 0.07, 0, top - 0.34, back + 0.0);
      plait([w / 2 - 0.02, 0.1, back + 0.16], [w / 2 - 0.1, -0.46, front + 0.02], 7);
      break;
    case 'braids':
      for (const sx of [-1, 1]) {
        box(0.09, 0.42, 0.3, 0.04, sx * (w / 2 + 0.01), top - 0.26, -0.06);
        plait([sx * (w / 2 + 0.03), 0.16, -0.02], [sx * (w / 2 - 0.08), -0.4, front + 0.02], 6);
      }
      break;
    case 'bun':
      ball(0.17, 0, top + 0.13, back + 0.18);
      band(0.115, 0, top + 0.055, back + 0.2, Math.PI / 2 - 0.25);
      break;
    case 'space_buns':
      for (const sx of [-1, 1]) {
        ball(0.155, sx * 0.27, top + 0.13, -0.05);
        band(0.105, sx * 0.25, top + 0.05, -0.05, Math.PI / 2, sx * -0.2);
      }
      break;
    default:
  }
}

/** Eyelashes over the printed eyes (klocuchFigure.js drawKlocuchFaceFeatures: the places are its own). */
function lashes(tex, look, { expr, blink }) {
  const cv = tex.image;
  const g = cv.getContext('2d');
  const face = cv.width / 2; // the front of the head is the middle half of the print
  const X = (x) => cv.width / 2 + (x / 0.66) * face;
  const Y = (y) => (0.5 - y / 0.54) * cv.height;
  const w = (0.072 / 0.66) * face;
  const h = (0.104 / 0.54) * cv.height;
  g.save();
  g.strokeStyle = '#1a1411';
  g.lineWidth = h * 0.13;
  g.lineCap = 'round';
  for (const sx of [-1, 1]) {
    const cx = X(sx * 0.118);
    const cy = Y(0.045);
    const shut = blink === 2 || (expr === 'wink' && sx > 0);
    g.beginPath();
    for (const [x, y, dx, dy] of shut
      ? [[0.6, 0.06, 0.3, 0.1], [0.42, 0.14, 0.2, 0.2]]
      : [[0.2, -0.46, 0.2, -0.22], [0.42, -0.36, 0.34, -0.16], [0.5, -0.2, 0.36, -0.04]]) {
      if (blink === 1 && !shut && y < -0.3) continue;
      g.moveTo(cx + sx * x * w, cy + y * h);
      g.lineTo(cx + sx * (x + dx) * w, cy + (y + dy) * h);
    }
    g.stroke();
  }
  g.restore();
  tex.needsUpdate = true;
}

/** Two hands' width of scarf, bowed: rebuilt between the hands each frame (raised scarf). */
function raisedScarf() {
  const g = new THREE.PlaneGeometry(1, 1, 14, 1);
  const uv = g.attributes.uv; // (canvas prints run from the top down)
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const mat = new THREE.MeshStandardMaterial({ map: scarfTexture(), roughness: 0.8, side: THREE.DoubleSide });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

export class FanFigure {
  /** @param {object} look cleanLook() @param {{ detail?: boolean }} [opts] */
  static async create(look) {
    const front = await torsoFront(look);
    if (document.fonts?.load) await document.fonts.load(`900 60px ${FONT}`, 'WISŁA').catch(() => {});
    return new FanFigure(look, front);
  }

  constructor(look, front) {
    this.look = look;
    const o = OUTFITS[look.outfit];
    const hat = look.head !== 'none';
    // (under a hat only the hair that shows below it)
    let hairStyle = HAIR_BASE[look.hair] || look.hair;
    if (hat && hairStyle !== 'seventies' && hairStyle !== 'bald') hairStyle = 'receding_short_buzz';
    const skin = paintedSkin(look.skin);
    const faceLook = { skinHex: skin, hairHex: look.hairHex, hairStyle, beard: look.beard, beardHex: look.hairHex, expr: look.expr, browK: look.sex === 'f' ? 0.62 : 1 };
    if (hat) faceLook.hairHex = look.hair === 'bald' ? null : look.hairHex;
    this.face = createKlocuchFaceController(faceLook, { width: 512, height: 256 });
    if (look.sex === 'f') lashes(this.face.texture, look, { expr: look.expr, blink: 0 });
    this.textures = {
      torsoFront: texture(front),
      torsoBack: texture(torsoBack(look)),
      sleeveL: texture(sleeve(look, 1), true),
      sleeveR: texture(sleeve(look, -1), true),
      legsFront: texture(trousers(look, false)),
      legsBack: texture(trousers(look, true)),
    };
    const fig = buildKlocuchFigure({
      textures: { ...this.textures, face: this.face.texture },
      colors: { skin, hair: look.hairHex, jersey: o.base, collar: o.collar || null, boot: '#F4F5F7', bootStripe: '#C8102E', bootStripe2: '#0A3FB0', sole: '#E9EBEF' },
      look: { ...faceLook, hairStyle },
      longSleeves: Boolean(o.long),
      castShadow: false,
      shadowProxy: false,
      kitAtlas: false,
      dims: look.sex === 'f' ? { torsoW: 0.75, waistPinch: 0.13, shoulderGap: 0.105, padW: 0.24, sleeveW: 0.21, foreW: 0.175 } : {},
      height: null,
    });
    this.fig = fig;
    const { nodes, dims: D } = fig;
    const hair = fig.parts.mHair;
    if (look.glasses !== 'none') addGlasses(nodes.head, D, look.glasses);
    if (hat) addHat(nodes.head, D, look.head, look.headHex, hairStyle === 'seventies' ? 0.2 : 0.09); // (over thick hair: a bigger one)
    if (HAIR_BASE[look.hair] && !(hat && UP_ON_TOP.has(look.hair))) addLongHair(nodes.head, D, look.hair, hair, hat);
    if (o.long) {
      // the hood / the collar behind the neck
      const m = plain(look.outfit === 'jacket' ? '#31415F' : o.base, 0.6);
      put(nodes.torso, roundedBox(D.torsoW * 0.8, 0.2, 0.22, 0.09), m, 0, D.torsoH - 0.04, -D.torsoD / 2 - 0.05);
      if (look.outfit === 'hoodie') put(nodes.torso, roundedBox(D.torsoW * 0.58, 0.34, 0.1, 0.045), m, 0, D.torsoH - 0.24, -D.torsoD / 2 - 0.04);
    }
    if (look.scarf === 'neck') this._neckScarf(nodes.torso, D);
    this.scarf = look.scarf === 'up' ? raisedScarf() : null;
    if (this.scarf) {
      nodes.torso.add(this.scarf);
      for (const arm of [nodes.armL, nodes.armR]) arm.scale.y = 1.3; // (the short arms reach over the head: as SCARF_HOLD in klocuchFan.js)
    }

    this.root = new THREE.Group(); // origin: the soles (standing) or the seat (seated); +z = the way they face
    this.root.name = 'MyFan';
    this.body = fig.root;
    this.root.add(this.body);
    this.dims = D;
    this.kid = look.size === 'kid';
    this.t = Math.random() * 20;
    this.blinkAt = this.t + 2;
    this.lookYaw = 0;
    this.setPose('stand');
  }

  _neckScarf(torso, D) {
    const tex = scarfTexture().clone();
    tex.repeat.set(0.2, 1);
    tex.offset.set(0.02, 0);
    tex.needsUpdate = true;
    this.textures.neck = tex;
    const cloth = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
    const red = plain('#C8102E', 0.85);
    put(torso, roundedBox(D.torsoW + 0.02, 0.17, D.torsoD + 0.13, 0.075), red, 0, D.torsoH - 0.05, 0.0);
    // the ends down the chest: the scarf's stripes across
    for (const [sx, len, tilt] of [[-1, 0.56, 0.05], [1, 0.46, -0.07]]) {
      const g = new THREE.BoxGeometry(len, 0.19, 0.045);
      put(torso, g, cloth, sx * 0.15, D.torsoH - 0.1 - len / 2, D.torsoD / 2 + 0.05, 0, 0, Math.PI / 2 + tilt);
    }
  }

  /** 'stand' | 'sit' */
  setPose(pose) {
    this.pose = pose;
    const D = this.dims;
    const s = this.kid ? 0.8 : 1;
    this.body.scale.setScalar(s);
    this.baseY = pose === 'sit' ? -(D.hipY - D.thighD / 2) * s : 0;
    this.update(0);
  }

  /** The batched plain parts (hands, hair, boots) are drawn with one material of every figure in the game: a copy for this one. */
  _ownMaterials() {
    if (this.owned) return;
    this.owned = new Map();
    const own = (m) => {
      if (!m?.vertexColors) return m;
      if (!this.owned.has(m)) {
        const c = m.clone();
        c.onBeforeCompile = m.onBeforeCompile;
        c.customProgramCacheKey = m.customProgramCacheKey;
        this.owned.set(m, c);
      }
      return this.owned.get(m);
    };
    this.root.traverse((o) => {
      if (o.material) o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
    });
  }

  /** Onto a seat of the stands (seatMap.js), in the size and the matter plastic of the people around. */
  seatOn(seat, pose) {
    this._ownMaterials();
    this.root.traverse((o) => {
      for (const m of [o.material].flat()) {
        if (!m || m.userData.seated) continue;
        m.userData.seated = true;
        if (m.envMapIntensity !== undefined) m.envMapIntensity *= 0.3;
        if (m.roughness !== undefined) m.roughness = Math.max(m.roughness, 0.42);
        m.color?.multiplyScalar(0.86);
      }
    });
    this.root.scale.setScalar(FAN_K * 1.04);
    this.root.position.set(seat.x, seat.y, seat.z);
    this.root.rotation.y = seat.yaw;
    this.setPose(pose);
  }

  /** @param {number} dt @param {{ yaw?: number, cheer?: number, wave?: number }} [o] the head's turn; both arms up; a wave of the right hand (0..1) */
  update(dt, { yaw = 0, cheer = 0, wave = 0 } = {}) {
    this.t += dt;
    const t = this.t;
    const sit = this.pose === 'sit';
    const up = this.look.scarf === 'up';
    const breath = Math.sin(t * 1.9) * 0.5 + 0.5;
    this.lookYaw += (yaw - this.lookYaw) * (1 - Math.exp(-dt * 5));
    const hop = cheer * Math.abs(Math.sin(t * 8.5));
    const p = {
      lean: sit ? 0.04 + breath * 0.012 : breath * 0.01,
      head: this.lookYaw + Math.sin(t * 0.7) * 0.06,
      nod: Math.sin(t * 0.9 + 1) * 0.025,
      tilt: Math.sin(t * 0.55) * 0.03,
      armL: (sit ? -0.62 : 0.03) + Math.sin(t * 1.1) * 0.03,
      armR: (sit ? -0.62 : -0.03) - Math.sin(t * 1.1) * 0.03,
      sprL: 0.05,
      sprR: -0.05,
      elbL: sit ? 0.55 : 0.18 + breath * 0.04,
      elbR: sit ? 0.55 : 0.18 + breath * 0.04,
    };
    if (sit) Object.assign(p, { legL: -1.5, legR: -1.5, legZL: 0.05, legZR: -0.05, kneeL: 1.45, kneeR: 1.45 });
    if (up) {
      const sway = Math.sin(t * 1.5) * 0.07;
      Object.assign(p, { armL: -2.86, armR: -2.86, sprL: 0.2 + sway, sprR: -0.2 + sway, elbL: 0.06, elbR: 0.06, tilt: sway * 0.5 });
    } else if (cheer > 0) {
      const k = Math.min(1, cheer * 1.5);
      const lift = -2.5 - Math.sin(t * 11) * 0.22;
      Object.assign(p, { armL: p.armL + (lift - p.armL) * k, armR: p.armR + (lift - p.armR) * k, sprL: 0.05 + 0.3 * k, sprR: -0.05 - 0.3 * k });
    }
    if (wave > 0) {
      const k = wave * wave * (3 - 2 * wave);
      const swing = Math.sin(t * 9);
      p.armR += (-2.72 - p.armR) * k;
      p.sprR += (-0.42 + swing * 0.3 - p.sprR) * k;
      p.elbR += (0.2 - p.elbR) * k;
      p.tilt += (0.06 + swing * 0.025) * k;
    }
    applyKlocuchPose(this.fig.nodes, p);
    this.body.position.y = this.baseY + hop * 0.2;
    // blinking (sunglasses: nobody sees it)
    if (t > this.blinkAt) {
      const into = t - this.blinkAt;
      const state = { expr: this.look.expr, blink: into < 0.05 ? 1 : into < 0.12 ? 2 : 0 };
      if (this.face.setState(state) && this.look.sex === 'f') lashes(this.face.texture, this.look, state);
      if (into >= 0.12) this.blinkAt = t + 1.8 + Math.random() * 3.4;
    }
    if (this.scarf) this._stretchScarf();
  }

  _stretchScarf() {
    const { handL, handR, torso } = this.fig.nodes;
    torso.updateWorldMatrix(true, true);
    const inv = _m.copy(torso.matrixWorld).invert();
    const a = handR.localToWorld(_a.set(0, -0.12, 0)).applyMatrix4(inv);
    const b = handL.localToWorld(_b.set(0, -0.12, 0)).applyMatrix4(inv);
    const pos = this.scarf.geometry.attributes.position;
    const N = 14;
    const over = 0.16; // the scarf goes on past the hands
    for (let j = 0; j <= 1; j++) {
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const k = -over + u * (1 + 2 * over);
        const bow = 1 - (2 * u - 1) ** 2;
        pos.setXYZ(j * (N + 1) + i,
          a.x + (b.x - a.x) * k,
          a.y + (b.y - a.y) * k + 0.34 - j * 0.34 + bow * 0.05,
          a.z + (b.z - a.z) * k + 0.1 + bow * 0.12);
      }
    }
    pos.needsUpdate = true;
    this.scarf.geometry.computeVertexNormals();
  }

  dispose() {
    this.root.parent?.remove(this.root);
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => m?.dispose?.());
    });
    for (const t of Object.values(this.textures)) t.dispose();
    this.face.texture?.dispose?.();
  }
}
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
