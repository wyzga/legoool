// POWROTY NA REYMONTA, Wisła – Bolesław Głogów 2026 (comebackMode.js scenario.victoryFilm): the scene after
// the promotion, drawn by the game itself in the match's own stadium (world.js) after a win. 52 seconds over
// the original recording from the club's film (14:44–15:36): the team sprints to the Młyn behind the goal,
// two close-ups, everybody jumps under the goal, the green dragon and the coaches join in, then the stand
// with its flares from behind the net. Ported from the clip (design/awans: stage.js, team.js, pyro.js): the
// same shots, routes and flares, as a function of the recording's time t (0..AWANS_FILM_SEC).
//
// The stadium is the match's: its stand, crowd and floodlights; the match figures are hidden (world.hideMatch)
// and the film's own ones stand in. No extra lights (a new light count recompiles every material in the
// scene: a stall on a phone); the flares glow with additive sprites. Weaker devices get fewer sparks and puffs.
import * as T from 'three';
import { buildKlocuchFigure, createKlocuchFaceController, applyKlocuchPose, setKlocuchDetail, getKlocuchDetail, roundedBox } from './klocuchFigure.js';
import { paint, random, star } from './park1932/bricks.js';
import { isLowEnd } from './perfTier.js';
import { getWislaLiga1Prints, preloadWislaLiga1Prints } from '../fortress/kitTextures.js';

export const AWANS_FILM_SEC = 52;
export const AWANS_FILM_SOUND = 'po-awansie'; // public/assets/audio/po-awansie.mp3 (the recording)

const { sin, cos, PI, abs, max, min, pow } = Math;
const H = PI / 2;
const mix = T.MathUtils.lerp;
export const s = (a, b, t) => T.MathUtils.smoothstep(t, a, b);
const saturate = (x) => min(1, max(0, x));

// Brake smoothly over the last part of the path. Until then keep an even pace.
export function remaining(seconds, speed, brake = 0.85) {
  const t = max(0, seconds);
  return speed * (t >= brake ? t - 0.5 * brake : (t * t) / (2 * brake));
}
export function approach(t, toX, toZ, arrival, pace, yaw, brake = 0.85) {
  const dt = arrival - t;
  const distance = remaining(dt, pace, brake);
  return { x: toX - sin(yaw) * distance, z: toZ - cos(yaw) * distance, yaw, distance, speed: pace * saturate(dt / brake) };
}

/** Player i's run to the Młyn (36 of them in three rows), on one continuous track across the cuts. */
export function route(i, t) {
  const row = Math.floor(i / 12);
  const lane = i % 12;
  const z = (lane - 5.5) * 0.944 + row * 0.16;
  const x = 27.92 - row * 1.32 - 0.038 * z * z + 0.26 * sin(i * 2.59);
  const pair = i === 29 || i === 30;
  // The three rows arrive in order.
  let at = row === 0 ? 9.35 + 0.98 * sin(2.4 * i) : row === 1 ? 12.68 + 1.01 * sin(i * 4.1) : 18.5 + 1.83 * cos(i * 2.23);
  let speed = row === 0 ? 3.37 + 0.15 * cos(i) : row === 1 ? 3.11 + 0.18 * sin(i) : 2.73 + 0.06 * cos(i);
  if (i === 0) {
    at = 7.6;
    speed = 2.93;
  }
  if (i === 12) {
    at = 12.4;
    speed = 3.54;
  }
  if (i === 18) at += 0.85;
  if (i === 28) at = 17.42;
  if (pair) {
    at = 17.16;
    speed = 2.58;
  }
  if (i === 27 || i === 33 || i === 35) {
    at = i === 33 ? 21.9 : 21.1;
    speed = 2.64;
  }
  // Fan out across the pitch as the players approach from midfield.
  const yaw = H + Math.atan((lane - 5.5) * (pair ? 0.008 : 0.022) + 0.041);
  const q = approach(t, x, z, at, speed, yaw, 1.08);
  return { ...q, at, pair };
}

/** The camera at film time t: { x, y, z } position, { tx, ty, tz } target, fov, roll (the clip's hand-held shots). */
export function awansCamera(t) {
  let x, y, z, tx, ty, tz, fov;
  let roll = 0;
  let jog = 1;
  if (t < 10.6) {
    const pan = -0.242 + 0.166 * t - 0.068 * (1 - s(3.2, 5.5, t)) + 0.37 * s(3.1, 6.6, t) - 0.34 * s(7.5, 10.6, t);
    x = 3.5 + 0.54 * t;
    z = -16.8 + 1.39 * t - 1.6 * (1 - s(0, 5, t));
    y = 1.55;
    tx = x + 22 * sin(pan);
    ty = 4.88;
    tz = z + 22 * cos(pan);
    fov = 56;
    roll = -0.044 * sin(PI * s(3, 7, t));
  } else if (t < 13.48) {
    const u = t - 10.6;
    x = 3;
    z = 0;
    y = 1.57;
    tx = 1.5;
    ty = 1.5 - 0.34 * s(1.05, 2.38, u);
    tz = 0.46 * s(1.35, 2.68, u);
    fov = 69 + 8 * s(1, 2, u);
    roll = 0.058 * sin(u * 5);
    jog = 0.47;
  } else if (t < 16.36) {
    const u = t - 13.48;
    x = 11.6 + 1.15 * u;
    z = -1.95 + 0.61 * u;
    y = 1.53;
    tx = 29;
    ty = 3.33;
    tz = -0.65;
    fov = 62;
  } else if (t < 18.84) {
    const u = t - 16.36;
    x = 25;
    z = 6;
    y = 1.55;
    tx = 26.42;
    ty = 1.5 + 0.06 * sin(4 * u);
    tz = 6 + 0.42 * s(1.7, 2.5, u);
    fov = 73;
    roll = 0.08 * sin(4 * u);
    jog = 0.52;
  } else if (t < 37.48) {
    const u = (t - 18.84) / 18.64;
    x = 15.45 + 3.63 * u;
    z = -4.85 + 9.32 * u;
    y = 1.46;
    tx = 27;
    tz = 0.8 * sin(u * PI) + 1.4 * u + 2.42 * s(32, 36.8, t);
    ty = 2.91 - 0.81 * u;
    fov = 54 + 5 * sin(PI * u);
    jog = 0.71;
    roll = 0.017 * sin(t * 1.6);
  } else {
    const u = (t - 37.48) / 14.52;
    x = 29.25;
    z = 8.5 + 4.75 * u;
    y = 2.03;
    tx = 40;
    ty = 6.35 + 0.32 * sin(u * PI);
    tz = z - 1.42 + 3.8 * u;
    fov = 55;
    roll = 0.023 * sin(t * 2);
    jog = 0.62;
  }
  const shake = 0.042 * sin(t * 13.8) + 0.02 * sin(t * 21.4) + 0.011 * sin(t * 29);
  const px = x + 0.021 * sin(t * 9.1);
  const py = y + shake * jog;
  const pz = z + 0.036 * sin(t * 7);
  // the clip's small yaw sway (a turn about the vertical through the camera): folded into the target
  const yawJ = 0.009 * sin(t * 4.62);
  const dx = tx - px;
  const dz = tz - pz;
  const c = cos(yawJ);
  const sn = sin(yawJ);
  return {
    x: px,
    y: py,
    z: pz,
    tx: px + dx * c + dz * sn,
    ty: ty + jog * (0.067 * sin(4 * t) + 0.024 * sin(7.5 * t)),
    tz: pz - dx * sn + dz * c,
    fov,
    roll: roll + 0.012 * sin(t * 7.12) + 0.003 * sin(t * 15.3),
  };
}

/** The Młyn's banners, the LED boards under them and the net with its poles behind the goal. */
function buildStand(group, own) {
  function banner(map, width, height, x, y, z, opts = {}) {
    const b = new T.Mesh(own(new T.PlaneGeometry(width, height)), own(new T.MeshBasicMaterial({ map, toneMapped: false, ...opts })));
    b.position.set(x, y, z);
    b.rotation.y = -H;
    group.add(b);
    return b;
  }
  for (let i = -1; i <= 1; i++) {
    const tifo = own(
      paint('flaga', 2048, 192, (g, w, h) => {
        g.fillStyle = '#14111a';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#be0016';
        g.fillRect(0, 0, w, 9);
        g.fillRect(0, h - 9, w, 9);
        g.fillStyle = '#efebdc';
        g.textAlign = 'center';
        g.font = 'italic 900 ' + (i === 1 ? 116 : 159) + 'px Georgia';
        g.fillText(['WISŁA', 'KRAKÓW', 'Wychowani Białą Gwiazdą'][i + 1], w / 2, 147, 1680);
        star(g, 91, 96, 63);
        star(g, 1958, 96, 63);
        for (let j = 0; j < w; j++) {
          g.fillStyle = 'rgba(0,0,0,' + (0.09 + 0.048 * sin(j * 0.048) + 0.048 * sin(j * 0.1)) + ')';
          g.fillRect(j, 0, 1, h);
        }
      })
    );
    banner(tifo, 15, 1.42, 35.8, 1.52, i * 15);
    const led = own(
      paint('awans', 2048, 128, (g) => {
        g.fillStyle = '#ad001b';
        g.fillRect(0, 0, 2048, 128);
        g.fillStyle = '#fff9dc';
        g.font = 'italic 900 101px Arial';
        g.textAlign = 'center';
        g.fillText(i ? 'JEST PIĘKNIE!' : 'WRACAMY DO EKSTRAKLASY!', 1024, 99);
        star(g, 114, 64, 55);
        star(g, 1934, 64, 55);
      })
    );
    banner(led, 15, 0.9, 33.23, 0.47, i * 15);
  }
  const mesh = own(
    paint('siatka', 128, 128, (g) => {
      g.fillStyle = '#183d2e';
      g.fillRect(0, 0, 4, 128);
      g.fillRect(0, 0, 128, 4);
    })
  );
  mesh.wrapS = mesh.wrapT = T.RepeatWrapping;
  mesh.repeat.set(340, 76);
  banner(mesh, 44, 10, 34.65, 5, 0, { transparent: true, opacity: 0.57, depthWrite: false, side: T.DoubleSide }).renderOrder = 12;
  const poleGeo = own(new T.CylinderGeometry(0.047, 0.054, 10.45, 12));
  const poleMat = own(new T.MeshStandardMaterial({ color: 0x187546 }));
  for (let i = -3; i <= 3; i++) {
    const pole = new T.Mesh(poleGeo, poleMat);
    pole.position.set(34.62, 5.2, 3.8 + i * 7.6);
    group.add(pole);
  }
}

/** The flares on the Młyn, their smoke, the haze over the stand and the two spark fountains by the pitch. */
function buildPyro(group, own, lite) {
  const rng = random(914);
  function glow(g, x, y, r, a) {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,' + a + ')');
    grad.addColorStop(1, '#ffffff00');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const vapor = Array.from({ length: 5 }, () =>
    own(
      paint('pył', 256, 256, (g) => {
        glow(g, 128, 128, 125, 0.53);
        for (let i = 0; i < 650; i++) {
          const a = 6.28 * rng();
          const d = pow(rng(), 0.65) * 97;
          glow(g, 128 + cos(a) * d, 128 + sin(a) * d, 3 + rng() ** 2 * (48 - d * 0.24), (0.08 + 0.27 * rng()) * (1 - d * 0.006));
        }
      })
    )
  );
  const light = own(
    paint('łuna', 128, 128, (g) => {
      glow(g, 64, 64, 64, 0.25);
      glow(g, 64, 64, 41, 0.31);
      glow(g, 64, 64, 19, 0.32);
      glow(g, 64, 64, 8, 0.31);
    })
  );
  const flame = own(
    paint('ogień', 64, 64, (g) => {
      glow(g, 32, 32, 32, 0.87);
      glow(g, 32, 32, 20, 1);
      glow(g, 32, 32, 15, 1);
    })
  );
  function sprite(map, color, order, parent = group) {
    const o = new T.Sprite(
      own(new T.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: order > 1 ? T.AdditiveBlending : T.NormalBlending, fog: false, toneMapped: false }))
    );
    parent.add(o);
    o.renderOrder = order;
    return o;
  }
  const jet = own(
    paint('płomień', 96, 192, (g) => {
      const grad = g.createLinearGradient(0, 0, 0, 192);
      grad.addColorStop(0, '#ff630300');
      grad.addColorStop(0.24, '#ff721d');
      grad.addColorStop(0.6, '#ffe28a');
      grad.addColorStop(0.86, '#fffada');
      grad.addColorStop(1, '#ffbd5200');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(44, 0);
      g.bezierCurveTo(32, 45, 68, 52, 61, 83);
      g.lineTo(76, 53);
      g.bezierCurveTo(71, 120, 99, 141, 48, 192);
      g.bezierCurveTo(8, 160, 14, 100, 26, 81);
      g.lineTo(37, 111);
      g.bezierCurveTo(51, 77, 18, 57, 44, 0);
      g.fill();
      glow(g, 48, 142, 38, 1);
    })
  );
  const PUFFS = lite ? 6 : 12;
  const stickGeo = own(new T.CylinderGeometry(0.032, 0.024, 0.49, 7));
  const stickMat = own(new T.MeshBasicMaterial({ color: 0xc70c19 }));
  const tmpA = new T.Color();
  const tmpB = new T.Color(0xff9982);
  const tmpC = new T.Color(0x714451);
  const tmpD = new T.Color(0xe37c71);
  const tmpE = new T.Color(0xf3d7c6);
  const torches = Array.from({ length: 38 }, (_, i) => {
    const z = (i - 18.5) * 1.12;
    const x = 36.75 + (i % 3 === 0 ? 1.54 : 0);
    const y = 3.64 + (i % 3 === 0 ? 1.24 : 0);
    const a = rng() * 6.28;
    const hot = sprite(flame, 0xffdca1, 4);
    const red = sprite(light, 0xff0f1f, 3);
    const pink = sprite(light, 0xff1520, 2);
    const tip = sprite(jet, 0xffffff, 5);
    const puffs = Array.from({ length: PUFFS }, (_, j) => ({ p: sprite(vapor[(i + j) % 5], 0xffffff, 1), ph: rng() * 6, r: rng() }));
    const stick = new T.Mesh(stickGeo, stickMat);
    group.add(stick);
    const lastLit = [5, 11, 15, 21, 24, 29, 34].includes(i);
    return (t) => {
      const last = t >= 37.48;
      const lit = !last || lastLit;
      const pz = z + 0.27 * sin(t * 4.4 + a);
      const py = y + 0.14 * sin(9 * t + a);
      const f = 0.95 + 0.1 * sin(37 * t + a) + 0.09 * sin(22 * t - a);
      tip.visible = stick.visible = hot.visible = red.visible = pink.visible = lit;
      if (lit) {
        stick.rotation.x = 0.52 * sin(t * 4.4 + a);
        stick.position.set(x, py - 0.2, pz - 0.12 * sin(t * 4.4 + a));
        for (const o of [hot, red, pink]) o.position.set(x, py, pz);
        const power = last ? 0.58 : 1 + 0.16 * sin(a * 22);
        const len = power * (1.38 + 0.23 * sin(t * 16.5 + a) + 0.21 * sin(t * 24 - a));
        tip.position.set(x - 0.12, py + len * 0.34, pz + 0.11 * sin(t * 4.4 + a));
        tip.material.rotation = 0.34 * sin(t * 4.4 + a) + 0.117 * sin(t * 18 + a);
        tip.scale.set(0.67 * power * f, len, 1);
        tip.material.opacity = 1.06;
        hot.scale.set(0.68 * f * power, 0.99 * f * power, 1);
        red.scale.setScalar(4.39 * f);
        pink.scale.setScalar(8.7 * f);
        pink.material.opacity = 0.59 * f;
        red.material.opacity = 1.21;
        hot.material.opacity = 1.71;
      }
      for (let j = 0; j < puffs.length; j++) {
        const { p, ph, r } = puffs[j];
        const u = ((j + r * 0.44) / PUFFS + t * (0.112 + 0.007 * sin(a))) % 1;
        p.visible = lit || u > 0.28;
        if (!p.visible) continue;
        const dx = u * u * ((last ? 5 : 9) + 3 * sin(a));
        const dy = (last ? 8 : 11.5) * u + (last ? 0 : 0.58);
        p.position.set(x - 0.12 - dx + 0.6 * u * sin(a + 8 * u), y + dy + 0.19 * sin(12 * u + ph), z + u * (2.2 + 1.6 * sin(a)) + 0.34 * sin(9 * u + a) + u * sin(ph));
        const size = 0.54 + u * (3.6 + 4 * r) + u * u * 4.6;
        p.scale.set(size, size * (1 + 0.29 * r), 1);
        p.material.rotation = ph + 0.65 * sin(4 * u + ph);
        p.material.opacity = (lit ? 0.61 : 0.26) * s(0, 0.104, u) * (1 - s(0.7, 1, u)) * (0.76 + 0.24 * r);
        if (!lit) {
          p.material.color.setHex(0xb49890);
          continue;
        }
        tmpA.setHex(last ? 0xff8277 : 0xff2548).lerp(tmpB, s(0.055, 0.37, u)).lerp(r > 0.5 ? tmpC : tmpD, s(0.16, 0.56, u)).lerp(tmpE, s(0.47, 0.98, u));
        p.material.color.copy(tmpA);
      }
    };
  });
  const haze = Array.from({ length: lite ? 30 : 75 }, (_, i) => {
    const p = sprite(vapor[i % 5], i % 3 === 0 ? 0xebd2bc : 0xb5afaf, 1);
    const a = rng() * 6.28;
    const x = rng() * 58 - 22;
    const z = rng() * 32 - 9;
    const y = 9 + rng() * 5;
    p.scale.set(10 + rng() * 9, 5 + rng() * 6, 1);
    p.material.opacity = 0.13 + rng() * 0.16;
    return (t) => {
      p.position.set(x + 2 * sin(0.34 * t + a), y + sin(0.51 * t + a), z + sin(0.21 * t + a) * 3);
      p.material.rotation = 0.18 * cos(0.38 * t + a);
    };
  });
  // Five angled jets per fountain. Their narrow bases stay bright as the sparks cool and fall.
  const spray = new T.Group();
  group.add(spray);
  const streak = own(
    paint('smuga', 32, 128, (g) => {
      const grad = g.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, '#fffde0');
      grad.addColorStop(0.22, '#ffdf67');
      grad.addColorStop(0.74, '#ff9226a0');
      grad.addColorStop(1, '#ff6a0000');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(4, 0);
      g.lineTo(28, 0);
      g.lineTo(16, 128);
      g.closePath();
      g.fill();
    })
  );
  const SPARKS = lite ? 40 : 94;
  const CORE = Math.round(SPARKS * 0.67);
  const sparks = [];
  const fireRng = random(379);
  for (const [x, start] of [
    [6.55, 2.1],
    [0.05, 2.19],
  ]) {
    const z = 18.45;
    const base = sprite(light, 0xff9f09, 6, spray);
    base.position.set(x, 1.02, z);
    sparks.push((t) => {
      const energy = s(start, start + 0.13, t) * (1 - s(4.35, 4.76, t)) * (1 + 0.07 * sin(32 * t + x));
      base.scale.setScalar(9 * energy);
      base.material.opacity = 1.9 * energy;
    });
    for (let j = 0; j < 5; j++) {
      const angle = (j - 2) * 0.365;
      for (let i = 0; i < SPARKS; i++) {
        const a = angle + (fireRng() - 0.5) * (i < CORE ? 0.062 : 0.22);
        const life = 0.6 + 0.34 * fireRng();
        const offset = fireRng();
        const v = 9 + 4.4 * fireRng();
        const side = (fireRng() - 0.5) * 1.6;
        const dx = sin(a) * v;
        const dy = cos(a) * v;
        const p = sprite(streak, i % 3 === 0 ? 0xffae38 : 0xffe994, 7, spray);
        const halo = i % 7 === 0 ? sprite(light, 0xff9520, 6, spray) : null;
        sparks.push((t) => {
          const age = (t + offset) % life;
          const u = age / life;
          const launch = t - age;
          p.visible = launch > start && launch < 4.54;
          if (halo) halo.visible = p.visible;
          if (!p.visible) return;
          p.position.set(x + dx * age, 1.02 + dy * age - 4.9 * age * age, z + side * age);
          p.material.rotation = Math.atan2(dx, dy - 9.8 * age);
          p.scale.set(0.066 + 0.071 * (1 - u), 0.15 + 0.065 * Math.hypot(dx, dy - 9.8 * age), 1);
          p.material.opacity = (1 - s(0.56, 1, u)) * 1.18;
          if (halo) {
            halo.position.copy(p.position);
            halo.scale.setScalar(1.62);
            halo.material.opacity = 0.61 * p.material.opacity;
          }
        });
      }
    }
  }
  return (t) => {
    for (const f of torches) f(t);
    for (const f of haze) f(t);
    spray.visible = t >= 2.1 && t <= 5.55;
    if (spray.visible) for (const f of sparks) f(t);
  };
}

/** The green dragon's costume over one figure (the mascot running in with the coaches). */
function dress(guy, own) {
  const green = 0x13ad51;
  const gold = 0xffbc22;
  const mats = new Map();
  function part(node, color, w, h, d, x, y, z, angle = 0) {
    if (!mats.has(color)) mats.set(color, own(new T.MeshStandardMaterial({ color, roughness: 0.36 })));
    // (roundedBox's geometry is cached and shared with every figure: never disposed here)
    const piece = new T.Mesh(roundedBox(w, h, d, Math.min(w, h, d) * 0.26), mats.get(color));
    node.add(piece);
    piece.position.set(x, y, z);
    piece.rotation.x = angle;
    return piece;
  }
  const head = guy.nodes.head;
  part(head, green, 0.88, 0.81, 0.82, 0, 0.32, 0);
  part(head, green, 0.76, 0.35, 0.48, 0, 0.19, 0.45);
  for (const side of [-1, 1]) {
    part(head, 0xfffee1, 0.21, 0.23, 0.13, side * 0.216, 0.49, 0.39);
    part(head, 0x141b2f, 0.095, 0.15, 0.06, side * 0.216, 0.49, 0.46);
    part(head, 0x174c33, 0.09, 0.04, 0.09, side * 0.195, 0.37, 0.56);
    part(head, green, 0.18, 0.27, 0.15, side * 0.45, 0.54, -0.22, -0.4).rotation.z = -side * 0.6;
    part(head, gold, 0.12, 0.27, 0.13, side * 0.32, 0.75, -0.21, -0.42);
  }
  for (let j = 0; j < 6; j++) {
    const a = j * 0.49;
    part(head, gold, 0.14, 0.23, 0.16, 0, 0.33 + 0.5 * cos(a), -0.49 * sin(a), -a);
  }
  const tail = new T.Group();
  guy.root.add(tail);
  tail.position.set(0, 0.84, -0.23);
  for (let j = 0; j < 8; j++) {
    const y = -0.37 * sin(j * 0.39);
    const z = -j * 0.145;
    const r = 0.37 - 0.035 * j;
    part(tail, green, r, r, 0.26, 0, y, z);
    if (j % 2 === 0) part(tail, gold, 0.095, 0.135, 0.11, 0, y + r * 0.54, z, -0.48);
  }
  guy.tail = tail;
}

const KIT_PRINTS = ['legs_back_light_nougat'];

/**
 * The team, the staff, the dragon and the two close-up figures (42 minifigs). Built a few per frame (a phone
 * keeps drawing the handshakes meanwhile). Returns animate(t).
 */
async function buildTeam(group, own, owned, { base, yieldFrame, alive }) {
  const loader = new T.TextureLoader();
  // the 1. liga shirt of the match (shared, cached: not disposed with the scene)
  await preloadWislaLiga1Prints();
  const { torsoFront: front, sleeveL, sleeveR } = getWislaLiga1Prints('light_nougat');
  const [legs] = await Promise.all(
    KIT_PRINTS.map(async (name) => {
      const tex = own(await loader.loadAsync(`${base}assets/tex/red/${name}.png`));
      tex.colorSpace = T.SRGBColorSpace;
      tex.flipY = false;
      return tex;
    })
  );
  const rng = random(1978);
  function print(n, shade, back = true) {
    const tex = own(
      paint('kit', 384, 350, (g) => {
        g.fillStyle = shade;
        g.fillRect(0, 0, 384, 350);
        g.fillStyle = shade === '#ffc322' ? '#191c39' : 'white';
        g.textAlign = 'center';
        if (back) {
          g.font = '900 48px Arial';
          g.fillText('WISŁA', 192, 80);
          g.font = n ? '900 218px Arial' : '900 64px Arial';
          g.fillText(n || 'KRAKÓW', 192, n ? 282 : 160);
          if (!n) star(g, 192, 241, 50);
        } else star(g, 288, 104, 40);
      })
    );
    tex.flipY = false;
    return tex;
  }
  const pants = own(
    paint('training', 64, 64, (g) => {
      g.fillStyle = '#19223a';
      g.fillRect(0, 0, 64, 64);
    })
  );
  pants.flipY = false;
  const shadow = own(
    paint('shadow', 128, 128, (g) => {
      const a = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      a.addColorStop(0, '#000000ee');
      a.addColorStop(0.52, '#00000070');
      a.addColorStop(1, '#00000000');
      g.fillStyle = a;
      g.fillRect(0, 0, 128, 128);
    })
  );
  const shadowGeo = own(new T.PlaneGeometry(1.9, 1.35));
  const plainFront = new Map();
  const front0 = (shade) => {
    if (!plainFront.has(shade)) plainFront.set(shade, print('', shade, false));
    return plainFront.get(shade);
  };
  function actor(i) {
    const keeper = i === 0;
    const dragon = i === 36;
    const staff = (i > 21 && i < 36) || i === 40;
    const shade = keeper ? '#ffc322' : staff && i % 3 === 0 ? '#19223a' : '#ae071d';
    const look = {
      hairStyle: ['quiff', 'thick_curly', 'buzz', 'short_crop', 'fauxhawk', 'short_crop', 'buzz'][i % 7],
      hairHex: ['#361e16', '#28170c', '#a97842', '#191513', '#522b12', '#251611'][i % 6],
      skinHex: dragon ? '#0caa55' : ['#e7b78c', '#e7b78c', '#efa676', '#aa6848', '#f2bf95', '#e7b78c', '#7d462d'][i % 7],
      beard: i % 4 === 1 ? 'short_beard' : i % 3 ? '' : 'stubble_very_light',
      expr: 'cheer',
    };
    const close = i >= 37;
    const face = createKlocuchFaceController(look, { width: close ? 1024 : 512, height: close ? 256 : 128 });
    owned.faces.push(face);
    const number = staff ? '' : dragon ? '00' : [1, 16, 5, 21, 8, 7, 23, 11, 14, 9, 27, 6, 12, 4, 19, 3, 18, 24, 2, 20, 10, 17][i] ?? i + 1;
    const bottom = staff ? pants : keeper ? front0(shade) : legs;
    const red = shade === '#ae071d';
    const guy = buildKlocuchFigure({
      look,
      colors: { jersey: shade, boot: ['#fafafa', '#151927', '#fe6542', '#54c0ee', '#ffffff'][i % 5] },
      height: close ? 1.95 : dragon ? 2.16 : 1.88 + rng() * 0.16,
      textures: {
        face: face.texture,
        torsoFront: red ? front : front0(shade),
        torsoBack: print(number, shade),
        legsFront: bottom,
        legsBack: bottom,
        ...(red ? { sleeveL, sleeveR } : {}),
      },
      gloves: keeper,
      castShadow: false,
      shadowProxy: false,
      kitAtlas: false,
    });
    owned.figures.push(guy);
    if (dragon) dress(guy, own);
    const sh = new T.Mesh(shadowGeo, own(new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false })));
    sh.rotation.x = -H;
    group.add(guy.root, sh);
    const phase = rng() * 6.28;
    function place(t, x, z, yaw, travel, jump = 0, hug = 0, overrides = {}, height = 0) {
      const { speed, distance } = travel;
      const run = s(0, 1.32, speed);
      const effort = s(0.55, 3.55, speed);
      // One complete gait cycle per two strides. A stopped figure cannot keep cycling.
      const a = phase - (distance * PI) / (0.905 * guy.root.scale.x);
      const f = sin(a);
      const c = cos(a);
      const swing = run * (0.64 + 0.16 * effort);
      const leg = (f, c) => {
        const lift = max(0, c);
        const back = max(0, -f);
        const knee = 0.19 + run * (0.14 + lift * (0.64 + 0.52 * effort) + 0.36 * back);
        const thigh = -0.1 - swing * f - run * (0.07 + 0.75 * lift);
        return [thigh, knee, run * (0.44 * back + 0.16 * lift) - (thigh + knee)];
      };
      const [l, lk, lf] = leg(f, c);
      const [r, rk, rf] = leg(-f, -c);
      const beat = 2 * PI * ((t - 20) * 1.79 + 0.026 * sin(phase) + 0.014 * sin(t * 4 + phase));
      const b = sin(beat);
      const bounce = max(0, b * 0.82 + 0.18) * jump;
      const flex = max(0, -b) * jump;
      const arms = 0.5 + 0.5 * sin(t * 4 + phase);
      const spread = mix(0.28 + 0.14 * arms + (0.25 + 0.35 * arms) * jump, 1.52 + 0.08 * b, hug);
      const raise = mix(-0.27 - jump * (2.18 + 0.36 * b + 0.23 * sin(phase)), -0.19, hug);
      const pose = {
        legL: l - 0.29 * flex,
        legR: r - 0.29 * flex,
        kneeL: lk + 0.59 * flex,
        kneeR: rk + 0.59 * flex,
        footL: lf,
        footR: rf,
        armL: mix(raise, 0.28 + 0.86 * f, run),
        armR: mix(raise, 0.28 - 0.86 * f, run),
        elbL: mix(0.32 + 0.2 * arms, 1.13, run),
        elbR: mix(0.42, 1.09, run),
        sprL: mix(spread, 0.19, run),
        sprR: -mix(spread, 0.19, run),
        hipYaw: -swing * f * 0.09,
        lean: run * (0.08 + 0.13 * effort) + 0.06 * flex,
        twist: 0.18 * run * c + 0.058 * sin(3 * t + phase),
        nod: -0.12 - 0.07 * b,
        head: 0.17 * sin(2 * t + phase),
        tilt: 0.05 * sin(3 * t + phase),
        ...overrides,
      };
      applyKlocuchPose(guy.nodes, pose);
      const y = 0.015 + height + run * (-0.006 + (0.045 + 0.044 * effort) * f * f) + 0.398 * bounce - 0.052 * flex;
      guy.root.position.set(x, y, z);
      guy.root.rotation.y = yaw;
      sh.position.set(x, 0.023, z);
      sh.material.opacity = 0.68 - 0.8 * y;
      if (guy.tail) guy.tail.rotation.y = 0.35 * sin(5 * t);
      sh.visible = guy.root.visible = true;
    }
    return {
      place,
      face,
      hide() {
        sh.visible = guy.root.visible = false;
      },
    };
  }
  const team = [];
  for (let i = 0; i < 42; i++) {
    if (!alive()) return null;
    const g = actor(i);
    g.hide();
    team.push(g);
    if (i % 4 === 3) await yieldFrame();
  }
  return (t) => {
    for (const g of team) g.hide();
    if (t >= 37.48) return;
    const first = t >= 10.6 && t < 13.48;
    const second = t >= 16.36 && t < 18.84;
    for (let i = 0; i < 36; i++) {
      const q = route(i, t);
      const { x, z, at, pair } = q;
      if (first || (second && i % 12 >= 9)) continue;
      const settled = s(at - 0.18, at + 0.55, t);
      const chant = s(18.9 + 0.08 * (i % 9), 20.1 + 0.08 * (i % 9), t);
      const jmp = settled * mix(0.15 + 0.34 * s(0.05, 0.94, sin(3 * t + i)), 1, chant);
      const yaw = mix(q.yaw, H + 0.13 * sin(t * 1.9 + i) + 0.072 * z + 0.46 * sin(i * 3.1 + t * 1.7) * (1 - chant), settled);
      const hug = pair ? 1 : i % 5 === 3 ? 0 : s(20.3 + (i % 3), 22.4 + (i % 3), t);
      const extra = pair ? (i === 29 ? { armR: -0.35, sprR: -1.6, elbR: 0.19 } : { armL: -0.3, sprL: 1.6, elbL: 0.2 }) : {};
      if (settled > 0 && !pair && (i % 3 !== 0 || chant < 1)) {
        const up = settled * (0.55 + 0.45 * sin(t * 2.1 + i)) ** 0.45 * (i % 3 === 0 ? 1 - chant : 1);
        Object.assign(
          extra,
          i % 2
            ? { armL: -0.3 - 2.37 * up, sprL: 0.4 + 0.53 * settled - 0.62 * up, elbL: 0.4 + 0.25 * sin(t * 11 + i) }
            : { armR: -0.3 - 2.37 * up, sprR: -0.4 - 0.53 * settled + 0.62 * up, elbR: 0.4 + 0.25 * sin(t * 11 + i) }
        );
      }
      if (t < 10.6 && i % 6 === 0) Object.assign(extra, { armL: -2.61, sprL: 0.44, elbL: 0.27 });
      team[i].place(t, x, z + jmp * 0.065 * sin(4 * t), yaw, q, jmp, hug, extra);
    }
    if (first || second) {
      const u = first ? t - 10.6 : t - 16.36;
      const guy = team[first ? 37 : 38];
      const rush = s(0, first ? 0.44 : 0.73, u);
      const out = s(first ? 1.22 : 1.72, first ? 2.34 : 2.49, u);
      const shout = s(0.14, 0.37, u) - s(1.3, 1.62, u);
      const d = mix(first ? 1.62 : 2.85, 1.08 + 0.053 * sin(6 * u), rush) + out * (first ? 1.15 : 1);
      const side = 0.075 * sin(u * 6) + out * (first ? 0.24 : 3.3);
      const turn = s(1.64, 2.38, u);
      guy.face.setState({ expr: shout > 0.45 ? 'shout' : u > 1.3 ? 'grin' : 'cheer', blink: abs(u - 1.42) < 0.05 ? 2 : 0 });
      const duration = first ? 0.44 : 0.73;
      const close = { speed: (first ? 1.23 : 2.43) * 6 * saturate(u / duration) * saturate(1 - u / duration), distance: (first ? 0.54 : 1.77) * (1 - rush) };
      if (!first && u > 1.72) {
        const progress = saturate((u - 1.72) / 0.77);
        close.speed = 4.48 * 6 * progress * (1 - progress);
        close.distance = -3.45 * out;
      }
      guy.place(
        t,
        first ? 3 - d : 25 + d,
        first ? -side : 6 + side,
        (first ? H : -H) + 0.15 * sin(u * 5) + (first ? -1 : 1) * turn * 1.24,
        close,
        0,
        0,
        { nod: 0.04 - 0.07 * shout, lean: 0.04 + 0.12 * shout, head: -0.105 * sin(u * 5), tilt: 0.09 * sin(u * 7), armL: -0.99 - 0.43 * shout, armR: -1 - 0.49 * shout, sprL: 1.25 - 0.74 * turn, sprR: -1.18 + 0.65 * turn, elbL: 0.35, elbR: 0.25 },
        0.035 * sin(u * 14) + 0.13 * sin(PI * out)
      );
      if (first && u > 1.55) {
        team[39].place(
          t,
          1.01,
          3.8 - 3.44 * s(1.55, 2.7, u),
          PI + 0.28,
          { distance: 3.44 * (1 - s(1.55, 2.7, u)), speed: 3 * 6 * saturate((u - 1.55) / 1.15) * saturate((2.7 - u) / 1.15) },
          0,
          0,
          { armL: -1.23, armR: -1.36, sprL: 0.47, sprR: -0.51 }
        );
      }
    }
    if (t > 23) {
      for (const i of [36, 40]) {
        const end = i === 36 ? 29.12 : 29.55;
        const q = approach(t, 23.21, i === 36 ? 1.35 : 2.47, end, 2.44, 2.95, 1.14);
        const j = s(end - 0.18, end + 0.46, t);
        team[i].place(t, q.x, q.z, mix(q.yaw, H, s(end - 0.79, end + 0.27, t)), q, j, j);
      }
    }
    if (t > 28) {
      const j = s(34.19, 34.92, t);
      const a = (t - 34.38) * 1.84 * j;
      const x = 21.93;
      const z = 4.29;
      for (const k of [-1, 1]) {
        const q = approach(t, x, z, 34.48, k < 0 ? 2.54 : 2.36, k < 0 ? 0 : PI, 0.77);
        team[k < 0 ? 39 : 41].place(
          t,
          x + k * 0.322 * sin(a) + k * 0.13 * cos(a),
          q.z + k * 0.322 * cos(a) - k * 0.13 * sin(a),
          a + q.yaw,
          q,
          j * 0.62,
          0,
          { armL: -1.31 - 0.33 * j, sprL: 0.62 - 0.54 * j, armR: -1.51 - 0.25 * j, sprR: -0.62 + 0.51 * j, elbL: 0.53, elbR: 0.39, nod: -0.13, tilt: 0.12 * j }
        );
      }
    }
  };
}

const nextFrame = () =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });

/** The film's scene in the match's world: build() it (async), then update(t) each frame, dispose() after. */
export class AwansFilmStage2026 {
  constructor(world, { base = import.meta.env?.BASE_URL ?? '/', lite = isLowEnd() } = {}) {
    this.world = world;
    this.base = base;
    this.lite = Boolean(lite);
    this.group = new T.Group();
    this.group.name = 'AwansFilm2026';
    this.group.visible = false;
    this.ready = false;
    this.disposed = false;
    this._owned = { list: [], figures: [], faces: [] };
    // shot 'tifo' (postfx.js): the film's grade with no depth of field (the clip is sharp end to end)
    this._pose = { shot: 'tifo', position: new T.Vector3(), lookAt: new T.Vector3(), fov: 55, roll: 0 };
  }

  async build() {
    const own = (x) => {
      this._owned.list.push(x);
      return x;
    };
    const detail = getKlocuchDetail();
    // the clip's figure detail: 42 figures at once (a match has 13)
    setKlocuchDetail(min(detail, 0.56));
    try {
      buildStand(this.group, own);
      this._pyro = buildPyro(this.group, own, this.lite);
      await nextFrame();
      if (this.disposed) return false;
      this._team = await buildTeam(this.group, own, this._owned, { base: this.base, yieldFrame: nextFrame, alive: () => !this.disposed });
    } finally {
      setKlocuchDetail(detail);
    }
    if (this.disposed || !this._team) return false;
    this.world.scene?.add(this.group);
    this.ready = true;
    return true;
  }

  /** Show the film's scene in place of the match (or give the match back). */
  setOn(on) {
    const world = this.world;
    this.group.visible = Boolean(on);
    world.hideMatch = Boolean(on);
    if (world.matchGroup) world.matchGroup.visible = !on && !world.draftMode;
    const cc = world.cameraController;
    if (on) cc?.setCinematic(this._pose);
    else if (cc?.cinematic === this._pose) cc.setCinematic(null, { glide: true });
  }

  /** Film time t (s): the camera, the team, the flares, the crowd celebrating. */
  update(t) {
    if (!this.ready || this.disposed) return;
    const c = awansCamera(t);
    this._pose.position.set(c.x, c.y, c.z);
    this._pose.lookAt.set(c.tx, c.ty, c.tz);
    this._pose.fov = c.fov;
    this._pose.roll = c.roll;
    const cc = this.world.cameraController;
    if (cc && cc.cinematic !== this._pose) cc.setCinematic(this._pose);
    this._team(t);
    this._pyro(t);
    const crowd = this.world.stadium?.crowd;
    if (crowd) crowd.celebrationTimer = 3;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.ready) this.setOn(false);
    this.group.removeFromParent();
    const o = this._owned;
    for (const f of o.faces) f?.dispose?.();
    for (const fig of o.figures) {
      for (const m of fig.materials || []) m?.dispose?.();
      fig.root?.traverse((x) => {
        if (x.isMesh && x.userData?.ownGeometry) x.geometry.dispose();
      });
    }
    for (const x of o.list) x?.dispose?.();
    o.list.length = o.figures.length = o.faces.length = 0;
  }
}
