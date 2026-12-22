// ROZWAŁKA on the pitch (game/mayhem.js runs the rules; this only draws them, from the engine's snapshot
// state.mayhem and its 'mayhem_*' events):
//
//   the cage     glass panes on the four lines (an opening for each goal), steel posts and a top rail, and a
//                ripple where the ball hits the glass
//   the walls    the bricked-up goal mouths (game/mayhem.js WALL_BRICKS): one instanced brick each; a brick
//                knocked out is gone at once and flies off as small bricks (world.brickFx), a wall built
//                again pops back in course by course
//   the crates   a brick crate with its power's sign on it, dropped down a beam of light
//   the scorch   charred turf plates on the pitch's stud grid where SMOCZYCA breathed fire
//   SMOCZYCA     the intro's dragon (scene/dragon.js, the instance of scene/legendDragon.js), flown in,
//                landed, breathing fire, gone
//   frost        blocks of ice round the frozen side; the super shot's burning trail
//   TARCZA       a pane of light over the goal mouth (a honeycomb, bowed out to the pitch), a ring round the
//                keeper who holds it; it ripples when the ball bounces off and bursts into shards when it breaks
//   MAGNES       pink rings round the man's feet, and sparks drawn from the ball to him while it is pulled
//   TRĄBA        a whirlwind: three spinning funnels of streaks, turf and bricks whirled up round it
//   TRZĘSIENIE   the camera and the cage shake, turf jumps all over the pitch
//   GRUZ         heaps of small bricks in the box where a wall lost some: they fly out of the wall, lie there
//                and sink into the grass when their time is up
//   ZAMIANA      the walls change goals: the bricks a goal gets pop in, the ones it loses fly off
//   KAUCZUK      a lime glow round the ball(s), a ring on the grass at every bounce
//   TYKAJĄCA     a red glow, the seconds counted down over the ball, the blast's ring on the grass
//   KLON         a tube of light round the fifth man, a scan line running up it
//   KSIĘŻYC      (the 'moon' crate, low gravity) a cool silver-violet sheen on the panes, motes of dust
//                floating up in the cage and a ring of light round the ball(s); thinned out on LOW_END
//
// One group under world.matchGroup, shown only while a ROZWAŁKA match is on (setActive).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PITCH } from '../game/constants.js';
import { MAYHEM as M, WALL_BRICKS } from '../game/mayhem.js';
import { MYSTERY } from '../game/mayhemMystery.js';
import { ownGoalX } from '../game/sides.js';
import { legendDragonFor } from './legendDragon.js';
import { makeDragonState } from './introShots.js';
import { t } from '../i18n.js';
import { LOW_END, isLowEnd } from './perfTier.js';

const HL = PITCH.HALF_LENGTH;
const HW = PITCH.HALF_WIDTH;
const G = PITCH.GOAL_HALF_WIDTH;
const GLASS_H = M.GLASS_HEIGHT;
const DRAGON_SCALE = 0.58; // (the intro's dragon is ≈17 long: here ≈10)
const DRAGON_GROUND_Y = 1.25; // her body's height over the grass when she sits
const DIM_EXPOSURE = 0.6; // PRZYGASZONE ŚWIATŁA: the whole picture's exposure while the mode is on
// FINAŁ: for the last half minute (state.mayhem.finale: also the extra time after it) the floodlights go out:
// the stands are almost black, the pitch is dark, and one lamp on the far stand follows the ball with a beam
// (world.setBlackout + world.setFollowSpot). Everything comes back at the final whistle.
const FINALE = {
  FADE_SEC: 2.6, // the lights blink once, then sink (a plain fade with reduced motion)
  BLACKOUT: 0.9, // how far the floodlights are off (world.setBlackout)
  EXPOSURE: 0.62, // ...and the picture's exposure on top (the stands' own lamps and the LED boards sink with it)
  SPOT_INTENSITY: 300, // the follow spot (the pitch's own spots: 68, three of them, very wide)
  SPOT_ANGLE: 0.13, // half-angle of its cone (rad): a pool about 10 m wide round the ball
  SPOT_PENUMBRA: 0.6,
  SPOT_LAG: 7, // 1/s: the lamp swings after the ball like a hand-held follow spot
  BEAM_OPACITY: 0.42, // the beam in the air
  BEAM_COLOR: 0xdce8ff,
};
const BEAM_AXIS = new THREE.Vector3(0, -1, 0);
const BEAM_DIR = new THREE.Vector3();
const QUAKE_SEC = 1.15; // SMOCZYCA lands: the stadium shakes this long
const BOLT_SEGS = 30; // PIORUN: the main channel + two forks (boxes)
const BOLT_SEC = 0.42; // it is in the sky this long (struck twice: a flicker)
const BOLT_TOP = 46;
const SCORCH_CELL = 0.8; // the pitch's stud grid
const SCORCH_CAP = 180;
const TORNADO_H = 15; // the whirlwind's height
const TORNADO_DEBRIS = 70;
const tornadoR = (h) => 0.55 + 5.4 * Math.pow(Math.max(0, h) / TORNADO_H, 1.7); // its funnel's radius at height h
// PĘKNIĘCIA SZYBY: a crack where the glass takes a big hit; it heals ("zrasta się") over CRACK_LIFE
const CRACK_LIFE = 15;
const CRACK_SPEED = 19; // a ball at least this fast into the glass cracks it (the super shot always)
// DWIE PIŁKI: the second ball's burning trail
const XBALL_TRAIL = 30;
const XBALL_SPARKS = 120; // (LOW_END: half)
const XBALL_R = 0.44; // (the match ball's drawn radius, ballMesh.js)
// SZRON / SADZA on the glass (the panes' shader): this many smears of soot and steam at once
const SOOT_SPOTS = 4;
const SOOT_SEC = 40; // the soot fades over this long...
const STEAM_SEC = 7; // ...the steam much sooner
const SHIELD_COLOR = 0x8fd6ff;
const MAGNET_COLOR = 0xff3fa4;
const RUBBER_COLOR = 0xb6e21e;
const TICK_COLOR = 0xff2d3d;
const CLONE_COLOR = 0x35e0ff;
// KSIĘŻYCOWA KLATKA: silver-violet; motes of dust in the cage (LOW_END: fewer), how fast it all fades in / out
const MOON_COLOR = 0xb9a8ff;
const MOON_DUST = 150;
const MOON_DUST_LOW = 56;
const MOON_FADE_SEC = 0.7;
// GRUZ: small bricks a heap, heaps at once (RUBBLE_MAX a goal)
const RUBBLE_BRICKS = 12;
const RUBBLE_HEAPS = M.RUBBLE_MAX * 2 + 2;
const RUBBLE_SINK_SEC = 1.3; // a heap's last moments: it sinks into the grass
const RUBBLE_STAGGER = 0.16; // its bricks leave the wall within this long

export const CRATE_LOOK = Object.freeze({
  bomb: { color: 0xffc400, dark: '#8a5a00', label: t('SUPER STRZAŁ!') },
  turbo: { color: 0x2ee6a6, dark: '#0b6b4c', label: t('TURBO!') },
  frost: { color: 0x7fd4ff, dark: '#1c5f8f', label: t('MRÓZ!') },
  hammer: { color: 0xff5a36, dark: '#8f2410', label: t('MŁOT!') },
  mason: { color: 0xd9a066, dark: '#7a4a1e', label: t('MURARZ!') },
  mushroom: { color: 0xa24bff, dark: '#4a1478', label: t('OLBRZYM!') }, // GRZYBEK: once a match
  shield: { color: 0xcfe3ff, dark: '#2f4f86', label: t('TARCZA!') },
  magnet: { color: MAGNET_COLOR, dark: '#7a0f4a', label: t('MAGNES!') },
  multiball: { color: 0xffb21e, dark: '#a3101f', label: t('DWIE PIŁKI!') }, // DWIE PIŁKI: gold and red, rare
  swap: { color: 0x6f7cff, dark: '#1d2380', label: t('ZAMIANA MURÓW!') },
  rubber: { color: RUBBER_COLOR, dark: '#3f6a00', label: t('KAUCZUK!') },
  ticking: { color: TICK_COLOR, dark: '#4a0510', label: t('TYKAJĄCA PIŁKA!') },
  clone: { color: CLONE_COLOR, dark: '#075a6e', label: t('KLON!') },
  moon: { color: MOON_COLOR, dark: '#3b2a78', label: t('KSIĘŻYCOWA KLATKA!') }, // rare: low gravity
  mystery: { color: 0xffffff, dark: '#16121f', label: '?' }, // SKRZYNKA „?”: striped, its light runs through the colours
});

// SKRZYNKA „?”: what the roulette over the taker's head shows, and the colour of good / bad / both
const MYSTERY_CARDS = {
  turbo: t('TURBO!'),
  bomb: t('SUPER STRZAŁ!'),
  keeper: t('WIELKI BRAMKARZ!'),
  hammer: t('MŁOT!'),
  slug: t('ŚLIMAK!'),
  boom: t('BUM!'),
  mini: t('MIKRUS!'),
  reverse: t('NA ODWRÓT!'),
  sabotage: t('SABOTAŻ!'),
  cube: t('KLOCEK!'),
  blackout: t('AWARIA PRĄDU!'),
};
const TONE_CSS = { good: '#12924c', bad: '#c81e32', both: '#6d28d9' };
const TONE_COLOR = { good: 0x2ee67a, bad: 0xff3b4e, both: 0xa06bff };
const MYSTERY_CARD_SEC = 1.7; // the result stays over him this long
const MYSTERY_SPIN_SEC = 0.09; // a card of the roulette
const BLACKOUT_DARK = 0.03; // AWARIA PRĄDU: what is left of the light (next to nothing: the map and the HUD stay)

// the walls' bricks, by course: Wisła's red-white-blue, the rivals' blues
const WALL_COLORS = {
  red: [0xd9102e, 0xf4f5f7, 0x0a3c9c],
  blue: [0x0340a8, 0x267dff, 0xe8eaee],
};
const WALL_BURST = {
  red: [[0xd9102e, 0xd9102e, 0xf4f5f7, 0x0a3c9c]],
  blue: [[0x0340a8, 0x267dff, 0xe8eaee]],
};

const smooth = (a, b, x) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const lerp = (a, b, k) => a + (b - a) * k;

/** A crate's face: planks in the power's colour with its sign in white. */
function crateTexture(kind) {
  const look = CRATE_LOOK[kind];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const col = `#${look.color.toString(16).padStart(6, '0')}`;
  g.fillStyle = col;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = look.dark;
  g.lineWidth = 10;
  g.strokeRect(5, 5, 118, 118);
  g.lineWidth = 3;
  g.globalAlpha = 0.35;
  for (const y of [44, 84]) {
    g.beginPath();
    g.moveTo(10, y);
    g.lineTo(118, y);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = '#fff';
  g.strokeStyle = look.dark;
  g.lineWidth = 5;
  g.lineJoin = 'round';
  const path = (pts) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.stroke();
    g.fill();
  };
  if (kind === 'mystery') {
    // five stripes of the powers' colours, a big question mark
    ['#ff3b4e', '#ffb21e', '#2ee67a', '#2f9bff', '#a24bff'].forEach((stripe, i) => {
      g.fillStyle = stripe;
      g.fillRect(0, (i * 128) / 5, 128, 128 / 5 + 1);
    });
    g.strokeStyle = look.dark;
    g.lineWidth = 10;
    g.strokeRect(5, 5, 118, 118);
    g.font = '900 100px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 14;
    g.strokeText('?', 64, 70);
    g.fillStyle = '#fff';
    g.fillText('?', 64, 70);
  } else if (kind === 'bomb') {
    // the white star
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 17 : 42;
      pts.push([64 + Math.cos(a) * r, 66 + Math.sin(a) * r]);
    }
    path(pts);
  } else if (kind === 'turbo') {
    path([[74, 18], [34, 72], [60, 72], [50, 112], [94, 54], [68, 54]]);
  } else if (kind === 'frost') {
    g.lineCap = 'round';
    for (const w of [11, 6]) {
      g.lineWidth = w;
      g.strokeStyle = w > 8 ? look.dark : '#fff';
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        g.beginPath();
        g.moveTo(64 - Math.cos(a) * 42, 64 - Math.sin(a) * 42);
        g.lineTo(64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42);
        g.stroke();
        for (const s of [-1, 1]) {
          for (const b of [-0.6, 0.6]) {
            const bx = 64 + Math.cos(a) * 28 * s;
            const by = 64 + Math.sin(a) * 28 * s;
            g.beginPath();
            g.moveTo(bx, by);
            g.lineTo(bx + Math.cos(a + b) * 13 * s, by + Math.sin(a + b) * 13 * s);
            g.stroke();
          }
        }
      }
    }
  } else if (kind === 'hammer') {
    g.save();
    g.translate(64, 64);
    g.rotate(-0.6);
    path([[-8, -14], [8, -14], [8, 50], [-8, 50]]);
    path([[-36, -40], [36, -40], [36, -10], [-36, -10]]);
    g.restore();
  } else if (kind === 'shield') {
    // a heater shield with a bar across
    g.beginPath();
    g.moveTo(30, 24);
    g.lineTo(98, 24);
    g.lineTo(98, 62);
    g.quadraticCurveTo(98, 96, 64, 112);
    g.quadraticCurveTo(30, 96, 30, 62);
    g.closePath();
    g.stroke();
    g.fill();
    g.fillStyle = look.dark;
    g.fillRect(36, 52, 56, 10);
  } else if (kind === 'magnet') {
    // a horseshoe magnet, its poles down
    g.lineCap = 'butt';
    g.beginPath();
    g.arc(64, 56, 30, Math.PI, 0);
    g.lineTo(94, 100);
    g.lineTo(74, 100);
    g.lineTo(74, 56);
    g.arc(64, 56, 10, 0, Math.PI, true);
    g.lineTo(54, 100);
    g.lineTo(34, 100);
    g.closePath();
    g.stroke();
    g.fill();
    g.fillStyle = look.dark;
    g.fillRect(36, 86, 16, 12);
    g.fillRect(76, 86, 16, 12);
  } else if (kind === 'mushroom') {
    // GRZYBEK: a plain white mushroom
    g.beginPath();
    g.moveTo(16, 74);
    g.bezierCurveTo(16, 26, 112, 26, 112, 74);
    g.closePath();
    g.stroke();
    g.fill();
    path([[48, 74], [80, 74], [84, 110], [44, 110]]);
  } else if (kind === 'multiball') {
    // DWIE PIŁKI: a red band across the gold, two balls on it
    g.fillStyle = look.dark;
    g.beginPath();
    g.moveTo(10, 84);
    g.lineTo(84, 10);
    g.lineTo(118, 10);
    g.lineTo(118, 44);
    g.lineTo(44, 118);
    g.lineTo(10, 118);
    g.closePath();
    g.fill();
    g.fillStyle = '#fff';
    g.strokeStyle = '#3a0508';
    g.lineWidth = 5;
    for (const [x, y, r] of [[44, 50, 25], [86, 82, 25]]) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // a stud on each: brick-built balls
      g.fillStyle = '#ffb21e';
      g.fillRect(x - 7, y - 7, 14, 14);
      g.fillStyle = '#fff';
    }
  } else if (kind === 'swap') {
    // ZAMIANA MURÓW: two arrows, there and back
    path([[22, 36], [78, 36], [78, 22], [108, 46], [78, 70], [78, 56], [22, 56]]);
    path([[106, 72], [50, 72], [50, 58], [20, 82], [50, 106], [50, 92], [106, 92]]);
  } else if (kind === 'rubber') {
    // KAUCZUK: a ball and the bounces behind it
    g.lineCap = 'round';
    for (const w of [12, 6]) {
      g.lineWidth = w;
      g.strokeStyle = w > 8 ? look.dark : '#fff';
      g.beginPath();
      g.moveTo(14, 106);
      g.quadraticCurveTo(26, 52, 40, 106);
      g.quadraticCurveTo(56, 30, 72, 78);
      g.stroke();
    }
    g.lineWidth = 5;
    g.strokeStyle = look.dark;
    g.beginPath();
    g.arc(88, 42, 24, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = look.dark;
    g.fillRect(81, 35, 14, 14);
  } else if (kind === 'ticking') {
    // TYKAJĄCA PIŁKA: a round bomb with a clock's hands, its fuse lit
    g.lineCap = 'round';
    for (const w of [11, 5]) {
      g.lineWidth = w;
      g.strokeStyle = w > 8 ? look.dark : '#fff';
      g.beginPath();
      g.moveTo(74, 44);
      g.quadraticCurveTo(84, 22, 100, 26);
      g.stroke();
    }
    g.lineWidth = 5;
    g.strokeStyle = look.dark;
    g.beginPath();
    g.arc(58, 76, 34, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(58, 54);
    g.lineTo(58, 76);
    g.lineTo(76, 84);
    g.stroke();
    const spark = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 ? 5 : 13;
      spark.push([104 + Math.cos(a) * r, 24 + Math.sin(a) * r]);
    }
    g.lineWidth = 4;
    g.fillStyle = '#ffd34a';
    path(spark);
  } else if (kind === 'clone') {
    // KLON: a man and his copy (the copy only an outline)
    const man = (x, solid) => {
      g.fillStyle = solid ? '#fff' : look.dark;
      g.strokeStyle = solid ? look.dark : '#fff';
      g.lineWidth = solid ? 5 : 6;
      g.beginPath();
      g.arc(x, 38, 15, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(x - 12, 60);
      g.lineTo(x + 12, 60);
      g.lineTo(x + 20, 108);
      g.lineTo(x - 20, 108);
      g.closePath();
      g.fill();
      g.stroke();
    };
    man(86, false);
    man(42, true);
  } else if (kind === 'moon') {
    // KSIĘŻYCOWA KLATKA: a crescent moon and two stars
    g.lineWidth = 5;
    g.beginPath();
    g.arc(58, 66, 38, 0, Math.PI * 2);
    g.arc(76, 54, 31, 0, Math.PI * 2, true);
    g.fill('evenodd');
    g.save();
    g.beginPath();
    g.arc(58, 66, 38, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    g.fillStyle = look.dark;
    g.beginPath();
    g.arc(76, 54, 31, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    for (const [x, y, r] of [[96, 30, 10], [104, 82, 7]]) {
      const star = [];
      for (let i = 0; i < 8; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 4;
        star.push([x + Math.cos(a) * (i % 2 ? r * 0.38 : r), y + Math.sin(a) * (i % 2 ? r * 0.38 : r)]);
      }
      g.lineWidth = 3;
      path(star);
    }
  } else {
    // mason: three bricks
    path([[20, 70], [60, 70], [60, 98], [20, 98]]);
    path([[66, 70], [108, 70], [108, 98], [66, 98]]);
    path([[42, 36], [86, 36], [86, 64], [42, 64]]);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** KSIĘŻYCOWA KLATKA: a thin bright ring with a few beads of light on it (a billboard round the ball). */
function moonRingTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(235,228,255,0.95)';
  g.shadowColor = 'rgba(185,168,255,1)';
  g.shadowBlur = 10;
  g.lineWidth = 4;
  g.beginPath();
  g.arc(64, 64, 50, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#fff';
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    g.beginPath();
    g.arc(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50, 4.5, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** TYKAJĄCA PIŁKA: a second of its countdown, shown over the ball. */
function digitTexture(n) {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  g.font = '900 78px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 14;
  g.strokeStyle = '#4a0510';
  g.strokeText(String(n), 48, 52);
  g.fillStyle = '#fff';
  g.fillText(String(n), 48, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * PĘKNIĘCIE: a brick-built spider web in the glass, drawn on an 8 px grid so its lines are blocky studs, not
 * hairlines: arms running out from the point of impact, two rough rings, a shattered middle. seed: the variant.
 */
function crackTexture(seed = 0) {
  const S = 256;
  const C = 8; // the grid
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let st = (seed + 1) * 9973;
  const rnd = () => {
    st = (st * 16807) % 2147483647;
    return st / 2147483647;
  };
  const cells = new Map();
  const put = (x, y, k = 1) => {
    const cx = Math.round(x / C);
    const cy = Math.round(y / C);
    if (cx < 1 || cy < 1 || cx > S / C - 2 || cy > S / C - 2) return;
    const key = cx * 1000 + cy;
    cells.set(key, Math.max(cells.get(key) || 0, k));
  };
  const line = (x0, y0, x1, y1, k) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (C * 0.7));
    for (let i = 0; i <= n; i++) put(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, k);
  };
  const mid = S / 2;
  const arms = 7 + Math.floor(rnd() * 4);
  const rings = [[], []];
  for (let a = 0; a < arms; a++) {
    let ang = (a / arms) * Math.PI * 2 + rnd() * 0.5;
    let x = mid;
    let y = mid;
    const len = 70 + rnd() * 50;
    let r = 0;
    while (r < len) {
      const step = 10 + rnd() * 8;
      ang += (rnd() - 0.5) * 0.5;
      const nx = x + Math.cos(ang) * step;
      const ny = y + Math.sin(ang) * step;
      line(x, y, nx, ny, 1 - (r / len) * 0.55);
      x = nx;
      y = ny;
      r += step;
      if (rings[0].length <= a && r > 34) rings[0].push([x, y]);
      if (rings[1].length <= a && r > 72) rings[1].push([x, y]);
    }
  }
  rings.forEach((ring, k) => {
    for (let i = 0; i < ring.length; i++) {
      if (rnd() < 0.2) continue; // (a gap here and there)
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % ring.length];
      line(x0, y0, x1, y1, k ? 0.55 : 0.8);
    }
  });
  for (let i = 0; i < 14; i++) put(mid + (rnd() - 0.5) * 30, mid + (rnd() - 0.5) * 30, 1); // the shattered middle
  for (const [key, k] of cells) {
    const x = Math.floor(key / 1000) * C;
    const y = (key % 1000) * C;
    g.fillStyle = `rgba(10, 24, 40, ${0.45 * k})`; // the edge's shadow
    g.fillRect(x - C / 2 + 1, y - C / 2 + 2, C - 1, C - 1);
    g.fillStyle = `rgba(236, 246, 255, ${0.95 * k})`;
    g.fillRect(x - C / 2, y - C / 2, C - 2, C - 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * The panes' shader (on top of the plain glass): SZRON — blocky frost creeping in from the edges (the grass,
 * the rail, the posts) while a side stands frozen (uFrost 0..1) — and SADZA / PARA — smears of soot and warm
 * steam where SMOCZYCA flew over the glass or breathed fire at it (uSoot[i] = world x, z, soot, steam).
 * mhGlass(colour, world position, distance along the pane, post spacing).
 */
const GLASS_FX_GLSL = `
uniform float uFrost;
uniform float uTime;
uniform float uMoon;
uniform vec4 uSoot[MH_SOOT_N];
varying vec3 vMhW;
float mhHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void mhGlass(inout vec4 col, vec3 w, float along, float postGap) {
  if (uMoon > 0.002) {
    // KSIĘŻYCOWA KLATKA: a cool silver-violet sheen, slow bands of it drifting up the glass
    float band = 0.55 + 0.45 * sin(uTime * 1.3 - w.y * 0.9 + along * 0.12);
    float top = smoothstep(0.0, ${GLASS_H.toFixed(2)}, w.y);
    col.rgb = mix(col.rgb, vec3(0.8, 0.74, 1.0), uMoon * (0.28 + 0.22 * band) * (0.6 + 0.4 * top));
    col.a = max(col.a, uMoon * (0.12 + 0.12 * band));
  }
  if (uFrost > 0.002) {
    float dy = min(w.y * 1.15, ${GLASS_H.toFixed(2)} - w.y);
    float dp = abs(fract(along / postGap + 0.5) - 0.5) * postGap;
    float edge = min(dy, dp);
    vec2 cell = floor(vec2(along, w.y) * 5.0); // (a crystal a stud wide)
    float reach = uFrost * (0.1 + 0.5 * mhHash(cell)); // a ragged rim, at most half a metre in
    float f = step(edge, reach) * (0.55 + 0.45 * mhHash(cell + 17.0));
    f = max(f, uFrost * 0.16 * (1.0 - smoothstep(0.0, reach * 1.8 + 0.01, edge))); // a faint rime past it
    col.rgb = mix(col.rgb, vec3(0.83, 0.94, 1.0), f * 0.75);
    col.a = max(col.a, f * 0.42);
  }
  for (int i = 0; i < MH_SOOT_N; i++) {
    vec4 s = uSoot[i];
    if (s.z + s.w > 0.003) {
      vec2 d = w.xz - s.xy;
      float r2 = dot(d, d);
      float up = 0.45 + 0.55 * smoothstep(0.0, 4.5, w.y); // (smoke rises: more of it high up)
      float streak = 0.72 + 0.28 * mhHash(vec2(floor(along * 2.5), 3.0)); // runs of it down the pane
      float soot = s.z * exp(-r2 / 40.0) * up * streak;
      col.rgb = mix(col.rgb, vec3(0.15, 0.115, 0.085), clamp(soot * 1.15, 0.0, 1.0)); // a smoky brown film
      col.a = max(col.a, clamp(soot, 0.0, 1.0) * 0.72);
      float steam = s.w * exp(-r2 / 52.0) * (0.72 + 0.28 * sin(uTime * 1.6 + w.y * 1.4 + along * 0.45));
      col.rgb = mix(col.rgb, vec3(1.0, 0.9, 0.77), clamp(steam, 0.0, 1.0) * 0.6);
      col.a = max(col.a, clamp(steam, 0.0, 1.0) * 0.34);
    }
  }
}
`;

/** Faint diagonal streaks: the floodlights on the panes. */
function glassTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(160, 210, 255, 0.055)';
  g.fillRect(0, 0, 256, 128);
  for (const [x, w, a] of [[30, 26, 0.1], [70, 8, 0.07], [150, 40, 0.06], [214, 10, 0.09]]) {
    const gr = g.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, `rgba(255,255,255,${a})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.save();
    g.transform(1, 0, -0.55, 1, 60, 0);
    g.fillRect(x, 0, w, 128);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** TARCZA: a honeycomb of light, brighter at the rim. */
function shieldTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0.32)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  gr.addColorStop(1, 'rgba(255,255,255,0.3)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 2;
  const R = 14;
  const w = R * Math.sqrt(3);
  for (let row = -1; row < 128 / (R * 1.5) + 1; row++) {
    for (let col = -1; col < 256 / w + 1; col++) {
      const cx = col * w + (row % 2 ? w / 2 : 0);
      const cy = row * R * 1.5;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        const x = cx + Math.cos(a) * (R - 1.5);
        const y = cy + Math.sin(a) * (R - 1.5);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.closePath();
      g.stroke();
    }
  }
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 250, 122);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** TRĄBA: streaks of wind and dust, darker and lighter, wrapping round. */
function windTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(205,210,220,0.3)'; // the body of it: dust and rain
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 230; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const len = 40 + Math.random() * 120;
    const a = 0.12 + Math.random() * 0.4;
    const light = Math.random() < 0.6;
    g.strokeStyle = light ? `rgba(235,240,248,${a})` : `rgba(90,80,70,${a * 1.3})`;
    g.lineWidth = 1 + Math.random() * 5;
    for (const ox of [-256, 0, 256]) {
      g.beginPath();
      g.moveTo(x + ox, y);
      g.lineTo(x + ox + len, y - len * 0.35);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class MayhemFx {
  /**
   * @param {import('./world.js').LegoNightWorld} world
   * @param {object} [o]
   * @param {() => object} [o.getSfx] SuperShotAudio, for her roar (scene/legendDragon.js playRoar)
   */
  constructor(world, { getSfx = null } = {}) {
    this.world = world;
    this.getSfx = getSfx;
    this.group = new THREE.Group();
    this.group.name = 'Mayhem';
    this.group.visible = false;
    world.matchGroup.add(this.group);
    this.active = false;
    this.time = 0;
    this.owned = [];
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._c = new THREE.Color();
    this._dragonState = makeDragonState();
    this._legend = null;
    this._dragonId = null;
    this._finale = 0; // 0..1: how far the finale's lights are down
    this._finaleHeld = false; // this effect holds the world's blackout and follow spot
    this._spotAt = null; // where the follow spot points (it lags the ball)
    this._buildBeam();
    this._buildCage();
    this._buildWalls();
    this._buildCrates();
    this._buildScorch();
    this._buildExtras();
    this._buildBolt();
    this._buildShields();
    this._buildMagnet();
    this._buildTornado();
    this._buildCracks(); // (after the cage: the cracks hang on it)
    this._buildExtraBall();
    this._buildRubble();
    this._buildBallFx();
    this._buildMoon(); // KSIĘŻYCOWA KLATKA
    this._buildClone();
    this._buildMystery();
  }

  _own(...things) {
    this.owned.push(...things);
    return things[0];
  }

  // ---------------------------------------------------------------------------------------------
  // The cage
  // ---------------------------------------------------------------------------------------------
  _buildCage() {
    const tex = this._own(glassTexture());
    const glass = (repeat) => {
      const t = tex.clone();
      t.needsUpdate = true;
      t.repeat.set(repeat, 1);
      this._own(t);
      return this._own(new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    };
    const cage = new THREE.Group();
    cage.name = 'MayhemCage';
    // the long sides
    const sideGeo = this._own(new THREE.PlaneGeometry(HL * 2, GLASS_H));
    const sideMat = glass(6);
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(sideGeo, sideMat);
      m.position.set(0, GLASS_H / 2, s * HW);
      m.renderOrder = 4;
      cage.add(m);
    }
    // the ends: a pane with the goal mouth cut out
    const shape = new THREE.Shape();
    shape.moveTo(-HW, 0);
    shape.lineTo(HW, 0);
    shape.lineTo(HW, GLASS_H);
    shape.lineTo(-HW, GLASS_H);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-G, 0);
    hole.lineTo(-G, PITCH.GOAL_HEIGHT);
    hole.lineTo(G, PITCH.GOAL_HEIGHT);
    hole.lineTo(G, 0);
    hole.closePath();
    shape.holes.push(hole);
    const endGeo = this._own(new THREE.ShapeGeometry(shape));
    // (ShapeGeometry's uvs are the shape's own coordinates: bring them to 0..1 like the plane's)
    const uv = endGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + HW) / (HW * 2), uv.getY(i) / GLASS_H);
    const endMat = glass(4);
    // SZRON / SADZA: both materials share the uniforms (the side panes run along x, the ends along z)
    this.glassU = {
      uFrost: { value: 0 },
      uMoon: { value: 0 }, // KSIĘŻYCOWA KLATKA (_syncMoon)
      uTime: { value: 0 },
      uSoot: { value: Array.from({ length: LOW_END ? 2 : SOOT_SPOTS }, () => new THREE.Vector4()) },
    };
    this._glassShader(sideMat, 'x', 7.5);
    this._glassShader(endMat, 'z', 6.25);
    this.soot = this.glassU.uSoot.value.map(() => ({ x: 0, z: 0, soot: 0, steam: 0, want: 0 }));
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(endGeo, endMat);
      m.rotation.y = Math.PI / 2;
      m.position.set(s * HL, 0, 0);
      m.renderOrder = 4;
      cage.add(m);
    }
    // steel: a rail on top, posts every few steps
    const steel = this._own(new THREE.MeshStandardMaterial({ color: 0xd7deea, roughness: 0.35, metalness: 0.7 }));
    const railX = this._own(new THREE.BoxGeometry(HL * 2 + 0.3, 0.14, 0.14));
    const railZ = this._own(new THREE.BoxGeometry(0.14, 0.14, HW * 2 + 0.3));
    for (const s of [-1, 1]) {
      const a = new THREE.Mesh(railX, steel);
      a.position.set(0, GLASS_H, s * HW);
      const b = new THREE.Mesh(railZ, steel);
      b.position.set(s * HL, GLASS_H, 0);
      cage.add(a, b);
    }
    const spots = [];
    for (let x = -HL; x <= HL + 1e-3; x += 7.5) spots.push([x, -HW], [x, HW]);
    for (const z of [-12.5, -6.2, 6.2, 12.5]) spots.push([-HL, z], [HL, z]);
    const postGeo = this._own(new THREE.BoxGeometry(0.14, GLASS_H, 0.14));
    const posts = new THREE.InstancedMesh(postGeo, steel, spots.length);
    spots.forEach(([x, z], i) => posts.setMatrixAt(i, this._m.makeTranslation(x, GLASS_H / 2, z)));
    posts.instanceMatrix.needsUpdate = true;
    cage.add(posts);
    this.group.add(cage);
    this.cage = cage; // (it rattles when SMOCZYCA lands: _syncQuake)

    // ripples where the ball hits the glass
    const ringGeo = this._own(new THREE.RingGeometry(0.72, 1, 40));
    this.ripples = [];
    for (let i = 0; i < 6; i++) {
      const mat = this._own(
        new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false })
      );
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.ripples.push({ mesh, t: 0, k: 1 });
    }
    this._ripple = 0;
  }

  /** The panes' frost and soot (GLASS_FX_GLSL), hooked into the plain glass material. */
  _glassShader(mat, along, postGap) {
    const u = this.glassU;
    const n = u.uSoot.value.length;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMhW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMhW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n#define MH_SOOT_N ${n}\n${GLASS_FX_GLSL}`)
        .replace('#include <map_fragment>', `#include <map_fragment>\nmhGlass(diffuseColor, vMhW, vMhW.${along}, ${postGap.toFixed(2)});`);
    };
    mat.customProgramCacheKey = () => `mayhem-glass-${along}-${n}`;
    mat.needsUpdate = true;
  }

  /** SADZA / PARA: a smear of soot and steam on the pane nearest to (x, z) (soot, steam 0..1). */
  _smear(x, z, soot = 0.85, steam = 1) {
    // the nearest point of the glass
    const dx = HL - Math.abs(x);
    const dz = HW - Math.abs(z);
    let px = x;
    let pz = z;
    if (dz <= dx) pz = Math.sign(z || 1) * HW;
    else {
      px = Math.sign(x || 1) * HL;
      if (Math.abs(pz) < G + 2.5) pz = Math.sign(pz || 1) * (G + 2.5); // (no glass in the goal mouth)
    }
    px = Math.max(-HL, Math.min(HL, px));
    pz = Math.max(-HW, Math.min(HW, pz));
    let slot = this.soot.find((sp) => sp.soot + sp.steam > 0.01 && Math.hypot(sp.x - px, sp.z - pz) < 4);
    if (!slot) slot = this.soot.reduce((a, b) => (a.soot + a.steam <= b.soot + b.steam ? a : b));
    if (slot.soot + slot.steam <= 0.01) {
      slot.soot = 0;
      slot.steam = 0;
    }
    slot.x = px;
    slot.z = pz;
    slot.want = Math.min(1, Math.max(slot.want, slot.soot) + soot * (LOW_END ? 0.8 : 1)); // (it darkens in over a moment)
    slot.steam = Math.max(slot.steam, steam);
  }

  /** Where a flight from (x, z) along (dx, dz) crosses the glass (the cage's edge). */
  _glassCrossing(x, z, dx, dz) {
    let tMin = Infinity;
    if (Math.abs(dx) > 1e-4) tMin = Math.min(tMin, (Math.sign(dx) * HL - x) / dx);
    if (Math.abs(dz) > 1e-4) tMin = Math.min(tMin, (Math.sign(dz) * HW - z) / dz);
    if (!Number.isFinite(tMin)) return null;
    return { x: x + dx * tMin, z: z + dz * tMin };
  }

  /** Frost while a side stands frozen, soot and steam after SMOCZYCA; per frame. */
  _syncGlassFx(m, dt) {
    const u = this.glassU;
    u.uTime.value = this.time;
    const frozen = m.frost && (m.frost.red > 0 || m.frost.blue > 0);
    const f = u.uFrost.value;
    // the frost races in, melts away slowly
    u.uFrost.value = frozen ? Math.min(1, f + dt * 2.6) : Math.max(0, f - dt * 0.35);
    // SMOCZYCA flies in over the glass, and off again: where her path crosses it, soot and steam
    const dr = m.dragon;
    if (dr && this._sootFor !== `${dr.id}:${dr.phase}`) {
      const fx = Math.sin(dr.yaw);
      const fz = Math.cos(dr.yaw);
      let at = null;
      if (dr.phase === 'in' && dr.t > M.DRAGON_IN_SEC * 0.35) at = this._glassCrossing(dr.x, dr.z, -fx, -fz);
      else if (dr.phase === 'out' && dr.t > M.DRAGON_OUT_SEC * 0.3) at = this._glassCrossing(dr.x, dr.z, fx, fz);
      if (at) {
        this._sootFor = `${dr.id}:${dr.phase}`;
        this._smear(at.x, at.z, dr.phase === 'in' ? 0.7 : 0.9, 1);
      }
    }
    this.soot.forEach((sp, i) => {
      if (sp.want > sp.soot) sp.soot = Math.min(sp.want, sp.soot + dt * 1.4);
      else {
        sp.soot = Math.max(0, sp.soot - dt / SOOT_SEC);
        sp.want = sp.soot;
      }
      sp.steam = Math.max(0, sp.steam - dt / STEAM_SEC);
      u.uSoot.value[i].set(sp.x, sp.z, sp.soot, sp.steam);
    });
  }

  _clearGlassFx() {
    this.glassU.uFrost.value = 0;
    this.glassU.uMoon.value = 0;
    for (const sp of this.soot) {
      sp.soot = 0;
      sp.steam = 0;
      sp.want = 0;
    }
    for (const v of this.glassU.uSoot.value) v.set(0, 0, 0, 0);
    this._sootFor = null;
  }

  // ---------------------------------------------------------------------------------------------
  // PĘKNIĘCIA: cracks in the glass (a pool of flat decals on the panes), healing over CRACK_LIFE
  // ---------------------------------------------------------------------------------------------
  _buildCracks() {
    const tex = [0, 1, 2].map((i) => this._own(crackTexture(i)));
    const geo = this._own(new THREE.PlaneGeometry(1, 1));
    this.cracks = [];
    for (let i = 0; i < (LOW_END ? 6 : 12); i++) {
      const mat = this._own(new THREE.MeshBasicMaterial({ map: tex[i % tex.length], transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 5; // (over the panes)
      this.cage.add(mesh); // (rattles with the cage)
      this.cracks.push({ mesh, t: 0, life: CRACK_LIFE, size: 1 });
    }
  }

  /** A crack at pos on the glass whose inward normal is n; k 0..1 = how big. */
  _crack(pos, n, k = 0.5) {
    if (!pos || !n) return;
    const slot = this.cracks.find((c) => !c.mesh.visible) || this.cracks.reduce((a, b) => (a.t >= b.t ? a : b));
    const size = 1.3 + 1.9 * k;
    const half = size * 0.45;
    const y = Math.max(half, Math.min(GLASS_H - half, pos.y));
    const mesh = slot.mesh;
    if (Math.abs(n.x) > 0.5) {
      // an end pane (the glass beside / over the goal mouth)
      const side = -Math.sign(n.x);
      let z = Math.max(-HW + half, Math.min(HW - half, pos.z));
      if (Math.abs(z) < G + half && y < PITCH.GOAL_HEIGHT + half) z = Math.sign(z || 1) * (G + half);
      mesh.position.set(side * HL - side * 0.03, y, z);
      mesh.rotation.set(0, Math.PI / 2, Math.random() * Math.PI * 2);
    } else {
      const side = -Math.sign(n.z || 1);
      mesh.position.set(Math.max(-HL + half, Math.min(HL - half, pos.x)), y, side * HW - side * 0.03);
      mesh.rotation.set(0, 0, Math.random() * Math.PI * 2);
    }
    slot.t = 0;
    slot.size = size;
    slot.life = CRACK_LIFE * (0.8 + 0.4 * k);
    mesh.scale.setScalar(size * 0.5);
    mesh.material.opacity = 1;
    mesh.visible = true;
    this.onSound?.('crack', k);
  }

  _syncCracks(dt) {
    for (const c of this.cracks) {
      if (!c.mesh.visible) continue;
      c.t += dt;
      if (c.t >= c.life) {
        c.mesh.visible = false;
        continue;
      }
      // it runs out in a blink, holds, then heals: fading and drawing in a little
      const heal = smooth(c.life * 0.2, c.life, c.t);
      const grow = c.t < 0.07 ? 0.5 + (0.5 * c.t) / 0.07 : 1;
      c.mesh.scale.setScalar(c.size * grow * (1 - 0.2 * heal));
      c.mesh.material.opacity = 0.95 * (1 - heal);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // DWIE PIŁKI: the second ball, brick-built and burning, with a trail of fire and sparks
  // ---------------------------------------------------------------------------------------------
  _buildExtraBall() {
    const g = new THREE.Group();
    g.name = 'MayhemSecondBall';
    g.visible = false;
    // a faceted ball with a stud at each of the twelve corners of its icosahedron
    const parts = [new THREE.IcosahedronGeometry(XBALL_R, 1)];
    const ico = new THREE.IcosahedronGeometry(1, 0).attributes.position;
    const dirs = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < ico.count; i++) {
      v.fromBufferAttribute(ico, i).normalize();
      if (!dirs.some((d) => d.distanceTo(v) < 1e-3)) dirs.push(v.clone());
    }
    const up = new THREE.Vector3(0, 1, 0);
    for (const d of dirs) {
      const stud = new THREE.CylinderGeometry(0.09, 0.09, 0.1, 8).toNonIndexed();
      stud.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d));
      stud.translate(d.x * XBALL_R * 0.97, d.y * XBALL_R * 0.97, d.z * XBALL_R * 0.97);
      parts.push(stud);
    }
    const geo = this._own(mergeGeometries(parts));
    for (const p of parts) p.dispose();
    this.xMat = this._own(new THREE.MeshStandardMaterial({ color: 0xffb21e, emissive: 0xff3a0a, emissiveIntensity: 1.5, roughness: 0.35, metalness: 0.1, flatShading: true }));
    this.xCore = new THREE.Mesh(geo, this.xMat);
    this.xCore.castShadow = false;
    const glowTex = this._own(glowTexture());
    this.xHalo = new THREE.Sprite(this._own(new THREE.SpriteMaterial({ map: glowTex, color: 0xff7a1a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    this.xHalo.scale.setScalar(2.8);
    this.xHalo.renderOrder = 7;
    g.add(this.xCore, this.xHalo);
    // its fire on the grass under it (and where it will land while it falls)
    const plate = this._own(new THREE.PlaneGeometry(1, 1));
    plate.rotateX(-Math.PI / 2);
    this.xGround = new THREE.Mesh(plate, this._own(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xff6a1a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    this.xGround.renderOrder = 3;
    this.xGround.visible = false;
    // the trail: a ring of points behind it (as the super shot's), and sparks thrown off it
    const N = XBALL_TRAIL;
    this.xTrailPos = new Float32Array(N * 3);
    this.xTrailCol = new Float32Array(N * 3);
    this.xTrailAge = new Float32Array(N).fill(9);
    const tg = this._own(new THREE.BufferGeometry());
    tg.setAttribute('position', new THREE.BufferAttribute(this.xTrailPos, 3));
    tg.setAttribute('color', new THREE.BufferAttribute(this.xTrailCol, 3));
    this.xTrail = new THREE.Points(tg, this._own(new THREE.PointsMaterial({ size: 1.5, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false })));
    this.xTrail.frustumCulled = false;
    this.xTrail.renderOrder = 7;
    this.xTrail.visible = false;
    const S = LOW_END ? XBALL_SPARKS / 2 : XBALL_SPARKS;
    this.xSpark = { n: S, pos: new Float32Array(S * 3), col: new Float32Array(S * 3), vel: new Float32Array(S * 3), age: new Float32Array(S).fill(9), life: new Float32Array(S).fill(1), next: 0, acc: 0 };
    const sg = this._own(new THREE.BufferGeometry());
    sg.setAttribute('position', new THREE.BufferAttribute(this.xSpark.pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.xSpark.col, 3));
    this.xSparks = new THREE.Points(sg, this._own(new THREE.PointsMaterial({ size: 0.32, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false })));
    this.xSparks.frustumCulled = false;
    this.xSparks.renderOrder = 8;
    this.xSparks.visible = false;
    this.group.add(g, this.xGround, this.xTrail, this.xSparks);
    this.xBall = g;
    this.xId = null;
    this._xTrailAt = 0;
    this._xSpin = new THREE.Quaternion();
    this._xAxis = new THREE.Vector3();
    this._xDq = new THREE.Quaternion();
  }

  _clearExtraBall() {
    this.xBall.visible = false;
    this.xGround.visible = false;
    this.xTrailAge.fill(9);
    this.xTrail.visible = false;
    this.xSpark.age.fill(9);
    this.xSparks.visible = false;
    this.xId = null;
  }

  _syncExtraBall(xb, dt) {
    const sp = this.xSpark;
    let sparks = false;
    if (xb) {
      if (this.xId !== xb.id) {
        this._clearExtraBall();
        this.xId = xb.id;
        this._xLanded = false;
      }
      const { pos, vel } = xb;
      const speed = Math.hypot(vel.x, vel.y, vel.z);
      this.xBall.visible = true;
      this.xBall.position.set(pos.x, Math.max(XBALL_R, pos.y), pos.z);
      // it rolls / spins with its flight
      const h = Math.hypot(vel.x, vel.z);
      if (h > 0.05 && dt > 0) {
        this._xAxis.set(vel.z / h, 0, -vel.x / h);
        this._xDq.setFromAxisAngle(this._xAxis, (speed / XBALL_R) * dt);
        this._xSpin.premultiply(this._xDq);
        this.xCore.quaternion.copy(this._xSpin);
      }
      // it burns: a flicker, and the last seconds it gutters
      const gutter = xb.left < 3 ? 0.55 + 0.45 * Math.abs(Math.sin(this.time * (9 + (3 - xb.left) * 5))) : 1;
      const flick = 0.85 + 0.15 * Math.sin(this.time * 31) * Math.sin(this.time * 17);
      this.xMat.emissiveIntensity = (1.2 + 0.5 * flick) * gutter;
      this.xHalo.material.opacity = 0.85 * flick * gutter;
      this.xHalo.scale.setScalar((2.5 + Math.min(1.4, speed * 0.04)) * (0.9 + 0.1 * flick));
      // the glow on the grass: under it, brighter as it comes down
      const lowK = 1 - Math.min(1, pos.y / M.XBALL_DROP_Y);
      this.xGround.visible = true;
      this.xGround.position.set(pos.x, 0.05, pos.z);
      this.xGround.scale.setScalar(2.2 + 4 * (1 - lowK));
      this.xGround.material.opacity = (0.18 + 0.5 * lowK * lowK) * gutter;
      // lands from the roof
      if (!this._xLanded && pos.y < 0.8) {
        this._xLanded = true;
        this.world.brickFx?._ring?.(pos.x, pos.z, 3, 0xffb21e, 0.8);
        this.world.cameraController?.addShake?.(0.2);
        this.onSound?.('xball_land');
      }
      // trail
      const i = this._xTrailAt;
      this._xTrailAt = (i + 1) % XBALL_TRAIL;
      this.xTrailPos[i * 3] = pos.x;
      this.xTrailPos[i * 3 + 1] = Math.max(XBALL_R, pos.y);
      this.xTrailPos[i * 3 + 2] = pos.z;
      this.xTrailAge[i] = 0;
      // sparks: more the faster it goes
      if (dt > 0) {
        sp.acc += dt * (14 + speed * 3.2) * (LOW_END ? 0.5 : 1) * gutter;
        while (sp.acc >= 1) {
          sp.acc -= 1;
          const j = sp.next;
          sp.next = (j + 1) % sp.n;
          sp.pos[j * 3] = pos.x + (Math.random() - 0.5) * 0.5;
          sp.pos[j * 3 + 1] = Math.max(XBALL_R, pos.y) + (Math.random() - 0.5) * 0.5;
          sp.pos[j * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.5;
          sp.vel[j * 3] = -vel.x * 0.12 + (Math.random() - 0.5) * 4;
          sp.vel[j * 3 + 1] = -vel.y * 0.1 + 1.5 + Math.random() * 3;
          sp.vel[j * 3 + 2] = -vel.z * 0.12 + (Math.random() - 0.5) * 4;
          sp.age[j] = 0;
          sp.life[j] = 0.35 + Math.random() * 0.5;
        }
      }
    } else if (this.xId != null) {
      this.xBall.visible = false;
      this.xGround.visible = false;
      this.xId = null;
    }
    // the trail and the sparks die away (also after it is gone)
    let trail = false;
    for (let i = 0; i < XBALL_TRAIL; i++) {
      this.xTrailAge[i] += dt;
      const k = Math.max(0, 1 - this.xTrailAge[i] / 0.38);
      if (k > 0) trail = true;
      this.xTrailCol[i * 3] = k;
      this.xTrailCol[i * 3 + 1] = k * k * 0.42;
      this.xTrailCol[i * 3 + 2] = k * k * k * 0.08;
    }
    this.xTrail.visible = trail;
    if (trail) {
      this.xTrail.geometry.attributes.position.needsUpdate = true;
      this.xTrail.geometry.attributes.color.needsUpdate = true;
    }
    const drag = Math.exp(-2.2 * dt);
    for (let j = 0; j < sp.n; j++) {
      if (sp.age[j] >= sp.life[j]) {
        sp.col[j * 3] = sp.col[j * 3 + 1] = sp.col[j * 3 + 2] = 0;
        continue;
      }
      sparks = true;
      sp.age[j] += dt;
      sp.vel[j * 3] *= drag;
      sp.vel[j * 3 + 1] = sp.vel[j * 3 + 1] * drag - 5 * dt;
      sp.vel[j * 3 + 2] *= drag;
      sp.pos[j * 3] += sp.vel[j * 3] * dt;
      sp.pos[j * 3 + 1] = Math.max(0.05, sp.pos[j * 3 + 1] + sp.vel[j * 3 + 1] * dt);
      sp.pos[j * 3 + 2] += sp.vel[j * 3 + 2] * dt;
      // white-gold, orange, red, out
      const u = Math.min(1, sp.age[j] / sp.life[j]);
      const k = 1 - u;
      sp.col[j * 3] = k * 1.2;
      sp.col[j * 3 + 1] = k * (0.95 - 0.75 * u);
      sp.col[j * 3 + 2] = k * Math.max(0, 0.6 - u * 1.4);
    }
    this.xSparks.visible = sparks;
    if (sparks) {
      this.xSparks.geometry.attributes.position.needsUpdate = true;
      this.xSparks.geometry.attributes.color.needsUpdate = true;
    }
  }

  _glassRipple(pos, n, speed) {
    const r = this.ripples[this._ripple];
    this._ripple = (this._ripple + 1) % this.ripples.length;
    r.t = 0.0001;
    r.k = Math.min(1, speed / 28);
    r.mesh.position.set(pos.x - (n?.x || 0) * 0.03, Math.max(0.3, pos.y), pos.z - (n?.z || 0) * 0.03);
    r.mesh.rotation.set(0, Math.abs(n?.x || 0) > 0.5 ? Math.PI / 2 : 0, 0);
    r.mesh.visible = true;
  }

  // ---------------------------------------------------------------------------------------------
  // The walls
  // ---------------------------------------------------------------------------------------------
  _buildWalls() {
    const geo = this._own(new THREE.BoxGeometry(1, 1, 1));
    this.walls = {};
    for (const team of ['red', 'blue']) {
      const mat = this._own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.02 }));
      const mesh = new THREE.InstancedMesh(geo, mat, WALL_BRICKS.length);
      mesh.name = `MayhemWall_${team}`;
      mesh.frustumCulled = false;
      const cols = WALL_COLORS[team];
      WALL_BRICKS.forEach((b, i) => {
        // courses in the club's colours, the odd brick a shade off so the wall reads as bricks
        this._c.setHex(cols[b.row % cols.length]);
        if ((i * 7 + b.row) % 3 === 0) this._c.multiplyScalar(0.86);
        mesh.setColorAt(i, this._c);
      });
      mesh.instanceColor.needsUpdate = true;
      this.group.add(mesh);
      this.walls[team] = {
        mesh,
        seq: -1,
        side: 0,
        scale: new Float32Array(WALL_BRICKS.length).fill(1), // each brick's drawn size 0..1
        delay: new Float32Array(WALL_BRICKS.length), // a brick coming back waits this long
        moving: true,
      };
    }
  }

  _layoutWall(team, wallState, dt) {
    const w = this.walls[team];
    const side = Math.sign(ownGoalX(team)) || 1;
    let dirty = w.moving || side !== w.side;
    w.side = side;
    w.moving = false;
    for (let i = 0; i < WALL_BRICKS.length; i++) {
      const want = wallState[i] ? 1 : 0;
      let s = w.scale[i];
      if (want === 0 && s !== 0) {
        s = 0; // knocked out: gone at once (the flying bricks take over)
        dirty = true;
      } else if (want === 1 && s < 1) {
        if (w.delay[i] > 0) w.delay[i] -= dt;
        else s = Math.min(1, s + dt * 6);
        w.moving = true;
        dirty = true;
      }
      w.scale[i] = s;
    }
    if (!dirty) return;
    const gap = 0.03;
    for (let i = 0; i < WALL_BRICKS.length; i++) {
      const b = WALL_BRICKS[i];
      const s = w.scale[i];
      // (a brick coming back overshoots a little: it is pressed into place)
      const pop = s <= 0 ? 0 : s < 1 ? s * (1.18 - 0.18 * s) : 1;
      this._p.set(side * (HL + M.DEPTH / 2), b.cy, b.cz);
      this._s.set(M.DEPTH * pop, (b.y1 - b.y0 - gap) * pop, (b.z1 - b.z0 - gap) * pop);
      w.mesh.setMatrixAt(i, this._m.compose(this._p, this._q, this._s));
    }
    w.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------
  // Crates
  // ---------------------------------------------------------------------------------------------
  _buildCrates() {
    const box = this._own(new THREE.BoxGeometry(1.15, 1.15, 1.15));
    const beamGeo = this._own(new THREE.CylinderGeometry(0.85, 0.85, 1, 20, 1, true));
    beamGeo.translate(0, 0.5, 0);
    const ringGeo = this._own(new THREE.RingGeometry(1.15, 1.45, 36));
    ringGeo.rotateX(-Math.PI / 2);
    this.crateMats = {};
    for (const kind of Object.keys(CRATE_LOOK)) {
      const tex = this._own(crateTexture(kind));
      this.crateMats[kind] = this._own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22 }));
    }
    this.crates = [];
    for (let i = 0; i < M.CRATE_MAX + 3; i++) { // (+ one landing, + GRZYBEK, + the „?”)
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(box, this.crateMats.bomb);
      const beam = new THREE.Mesh(
        beamGeo,
        this._own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }))
      );
      beam.scale.y = 16;
      const ring = new THREE.Mesh(
        ringGeo,
        this._own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
      );
      ring.position.y = 0.05;
      g.add(mesh, beam, ring);
      g.visible = false;
      this.group.add(g);
      this.crates.push({ g, mesh, beam, ring, id: null, landed: false });
    }
  }

  _syncCrates(list) {
    for (const slot of this.crates) if (slot.id != null && !list.some((c) => c.id === slot.id)) {
      slot.id = null;
      slot.g.visible = false;
    }
    for (const c of list) {
      let slot = this.crates.find((s) => s.id === c.id);
      if (!slot) {
        slot = this.crates.find((s) => s.id == null);
        if (!slot) continue;
        slot.id = c.id;
        slot.landed = false;
        const look = CRATE_LOOK[c.kind] || CRATE_LOOK.bomb;
        slot.mesh.material = this.crateMats[c.kind] || this.crateMats.bomb;
        slot.beam.material.color.setHex(look.color);
        slot.ring.material.color.setHex(look.color);
        slot.g.position.set(c.x, 0, c.z);
        slot.g.scale.setScalar(c.kind === 'mushroom' ? 1.35 : 1); // GRZYBEK: the big one
        slot.g.visible = true;
      }
      if (c.kind === 'mystery') {
        const hue = (this.time * 0.35) % 1;
        slot.beam.material.color.setHSL(hue, 1, 0.6);
        slot.ring.material.color.setHSL(hue, 1, 0.6);
      }
      const u = Math.min(1, c.age / M.CRATE_FALL_SEC);
      const landed = u >= 1;
      const since = c.age - M.CRATE_FALL_SEC;
      slot.mesh.position.y = landed ? 0.62 + Math.abs(Math.sin(since * 2.2)) * 0.16 * Math.exp(-since * 0.25) + 0.05 * Math.sin(this.time * 2.4) : 0.6 + M.CRATE_FALL_HEIGHT * (1 - u * u);
      slot.mesh.rotation.y = landed ? this.time * 0.9 : this.time * 5;
      slot.mesh.rotation.z = landed ? 0 : 0.3;
      slot.beam.material.opacity = landed ? 0.07 + 0.03 * Math.sin(this.time * 5) : 0.16;
      slot.ring.scale.setScalar(landed ? 1 + 0.08 * Math.sin(this.time * 5) : 0.4 + 0.6 * u);
      // the last seconds: it blinks
      const left = M.CRATE_FALL_SEC + (c.life ?? M.CRATE_LIFE_SEC) - c.age;
      slot.mesh.visible = left > 3 || Math.sin(this.time * 18) > -0.2;
      if (landed && !slot.landed) {
        slot.landed = true;
        this.world.brickFx?._ring?.(c.x, c.z, 2.2, (CRATE_LOOK[c.kind] || CRATE_LOOK.bomb).color, 0.5);
        this.onSound?.('crate_land');
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Scorched turf
  // ---------------------------------------------------------------------------------------------
  _buildScorch() {
    const plate = new THREE.BoxGeometry(SCORCH_CELL * 0.95, 0.08, SCORCH_CELL * 0.95);
    plate.translate(0, 0.04, 0);
    const stud = new THREE.CylinderGeometry(0.2, 0.2, 0.07, 10);
    stud.translate(0, 0.115, 0);
    const geo = this._own(mergeGeometries([plate, stud]));
    plate.dispose();
    stud.dispose();
    const mat = this._own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 }));
    const glowTex = this._own(glowTexture());
    const glowGeo = this._own(new THREE.PlaneGeometry(1, 1));
    glowGeo.rotateX(-Math.PI / 2);
    this.zones = [];
    for (let i = 0; i < M.SCORCH_MAX; i++) {
      const mesh = new THREE.InstancedMesh(geo, mat, SCORCH_CAP);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      const glow = new THREE.Mesh(
        glowGeo,
        this._own(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xff6a1a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
      );
      glow.visible = false;
      glow.renderOrder = 3;
      this.group.add(mesh, glow);
      this.zones.push({ mesh, glow, id: null, cells: [], from: { x: 0, z: 0 } });
    }
  }

  _layScorch(slot, zone, from) {
    slot.id = zone.id;
    slot.cells = [];
    slot.from = from || { x: zone.x, z: zone.z };
    const n0 = Math.ceil(zone.r / SCORCH_CELL);
    const gx0 = Math.round(zone.x / SCORCH_CELL);
    const gz0 = Math.round(zone.z / SCORCH_CELL);
    for (let ix = -n0; ix <= n0; ix++) {
      for (let iz = -n0; iz <= n0; iz++) {
        const x = (gx0 + ix) * SCORCH_CELL;
        const z = (gz0 + iz) * SCORCH_CELL;
        const d = Math.hypot(x - zone.x, z - zone.z);
        if (d > zone.r || Math.abs(x) > HL - 0.4 || Math.abs(z) > HW - 0.4) continue;
        const rim = d / zone.r;
        if (Math.random() < Math.max(0, rim - 0.72) * 2.6) continue; // a ragged edge
        if (slot.cells.length >= SCORCH_CAP) break;
        const k = Math.random();
        // charcoal in the middle, burnt brown at the rim (sRGB values: the stadium's lights lift them a lot)
        this._c.setRGB(0.1 + k * 0.07 + rim * 0.12, 0.085 + k * 0.045 + rim * 0.1, 0.075 + k * 0.03 + rim * 0.03, THREE.SRGBColorSpace);
        slot.mesh.setColorAt(slot.cells.length, this._c);
        slot.cells.push({ x, z, at: Math.hypot(x - slot.from.x, z - slot.from.z) / 24 });
      }
    }
    slot.mesh.count = slot.cells.length;
    slot.mesh.visible = true;
    if (slot.mesh.instanceColor) slot.mesh.instanceColor.needsUpdate = true;
    slot.glow.position.set(zone.x, 0.14, zone.z);
    slot.glow.scale.set(zone.r * 2.5, 1, zone.r * 2.5);
    slot.glow.visible = true;
    slot.settled = false;
  }

  _syncScorch(list) {
    for (const slot of this.zones) if (slot.id != null && !list.some((z) => z.id === slot.id)) {
      slot.id = null;
      slot.mesh.visible = false;
      slot.glow.visible = false;
    }
    for (const z of list) {
      let slot = this.zones.find((s) => s.id === z.id);
      if (!slot) {
        slot = this.zones.find((s) => s.id == null);
        if (!slot) continue;
        this._layScorch(slot, z, this._fireFrom);
      }
      // embers for the first seconds, a last glimmer before it burns out
      slot.glow.material.opacity = 0.75 * Math.exp(-z.age * 0.7) + 0.1 * smooth(3, 0, z.left) + 0.045 * (1 + Math.sin(this.time * 3 + z.id));
      const sinking = z.left < 1.4;
      if (slot.settled && !sinking) continue;
      const sink = sinking ? (1 - z.left / 1.4) * 0.2 : 0;
      let settled = true;
      for (let i = 0; i < slot.cells.length; i++) {
        const c = slot.cells[i];
        const k = Math.min(1, Math.max(0, (z.age - c.at) * 7));
        if (k < 1) settled = false;
        this._p.set(c.x, 0.002 - sink, c.z);
        this._s.set(k, k, k);
        slot.mesh.setMatrixAt(i, this._m.compose(this._p, this._q, this._s));
      }
      slot.mesh.instanceMatrix.needsUpdate = true;
      slot.settled = settled;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Ice blocks, the super shot's trail
  // ---------------------------------------------------------------------------------------------
  _buildExtras() {
    const ice = this._own(new THREE.BoxGeometry(1.5, 2.7, 1.5));
    ice.translate(0, 1.35, 0);
    const iceMat = this._own(new THREE.MeshStandardMaterial({ color: 0xa8e0ff, transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0.1, emissive: 0x2b7fc2, emissiveIntensity: 0.35, depthWrite: false }));
    this.ice = [];
    for (let i = 0; i < 5; i++) { // (four men a side, and KLON)
      const m = new THREE.Mesh(ice, iceMat);
      m.visible = false;
      m.renderOrder = 6;
      this.group.add(m);
      this.ice.push(m);
    }
    // trail: a ring buffer of points behind the ball
    const N = 28;
    this.trailN = N;
    this.trailPos = new Float32Array(N * 3);
    this.trailCol = new Float32Array(N * 3);
    this.trailAge = new Float32Array(N).fill(9);
    const tg = this._own(new THREE.BufferGeometry());
    tg.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    tg.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 3));
    this.trail = new THREE.Points(
      tg,
      this._own(new THREE.PointsMaterial({ size: 2.1, map: this._own(glowTexture()), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false }))
    );
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    this.trail.renderOrder = 7;
    this.group.add(this.trail);
    this._trailAt = 0;
  }

  // ---------------------------------------------------------------------------------------------
  // PIORUN: a jagged channel of bright boxes from the sky to the turf, a glow where it lands
  // ---------------------------------------------------------------------------------------------
  _buildBolt() {
    const seg = this._own(new THREE.BoxGeometry(1, 1, 1));
    const mat = this._own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    mat.color.setRGB(2.6, 3.2, 4.6); // (over 1: the bloom picks it up)
    this.bolt = new THREE.InstancedMesh(seg, mat, BOLT_SEGS);
    this.bolt.count = 0;
    this.bolt.visible = false;
    this.bolt.frustumCulled = false;
    this.bolt.renderOrder = 9;
    const glowGeo = this._own(new THREE.PlaneGeometry(1, 1));
    glowGeo.rotateX(-Math.PI / 2);
    this.boltGlow = new THREE.Mesh(
      glowGeo,
      this._own(new THREE.MeshBasicMaterial({ map: this._own(glowTexture()), color: 0xa9d6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
    );
    this.boltGlow.visible = false;
    this.boltGlow.renderOrder = 4;
    this.group.add(this.bolt, this.boltGlow);
    this._bolt = null; // { t, x, z, drawn }
    this._calm = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  }

  /** SMOCZYCA has landed: the camera keeps shaking and the cage rattles while the quake dies away. */
  _syncQuake(dt) {
    if (!(this._quake > 0)) return;
    this._quake = Math.max(0, this._quake - dt);
    const k = this._quake / (this._quakeDur || QUAKE_SEC);
    this.world.cameraController?.addShake?.(1.1 * k * k);
    if (this._calm || this._quake <= 0) {
      this.cage.position.set(0, 0, 0);
      return;
    }
    const a = 0.09 * k;
    this.cage.position.set(Math.sin(this.time * 71) * a, Math.abs(Math.sin(this.time * 53)) * a * 1.4, Math.cos(this.time * 67) * a);
  }

  /** FINAŁ: the follow spot's beam in the air, from its lamp under the roof down to the ball. */
  _buildBeam() {
    const geo = this._own(new THREE.CylinderGeometry(0.07, 1, 1, 32, 1, true));
    geo.translate(0, -0.5, 0); // the lamp at the origin, the pool at y = -1
    const mat = this._own(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: { uColor: { value: new THREE.Color(FINALE.BEAM_COLOR) }, uOpacity: { value: 0 } },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vV = -mv.xyz;
            vN = normalMatrix * normal;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            // thick through the middle of the cone, nothing at its rim; bright at the lamp, thin near the grass
            float core = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
            float along = (0.5 + 0.5 * vUv.y) * smoothstep(0.0, 0.05, vUv.y);
            gl_FragColor = vec4(uColor * core * along * uOpacity, 1.0);
          }`,
      })
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'MayhemFollowBeam';
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.visible = false;
    this.group.add(mesh);
    this.beam = { mesh, mat };
  }

  /** The world's lights back as they were (the finale is over, a new match, the mode is off). */
  _releaseFinale() {
    if (this.beam) this.beam.mesh.visible = false;
    this._spotAt = null;
    if (!this._finaleHeld) return;
    this._finaleHeld = false;
    this.world.setFollowSpot?.(0);
    this.world.setBlackout?.(0);
  }

  /**
   * FINAŁ: the floodlights out, the follow spot on the ball. Returns the picture's exposure factor (1: the
   * mode's usual dimmed night). Driven by the state alone, so a rematch, a page that joins late and a watcher
   * all get it right. (The world's blackout is touched only while the finale holds it: the intro film uses it too.)
   */
  _syncFinale(m, state) {
    const F = FINALE;
    const w = this.world;
    const dark = Boolean(m.finale) && state.phase !== 'fulltime';
    // (real time, not the match's: the lights also come back through the slow motion after the final whistle)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const step = Math.min(0.1, Math.max(0, (now - (this._finaleAt ?? now)) / 1000)) / F.FADE_SEC;
    this._finaleAt = now;
    this._finale = dark ? Math.min(1, this._finale + step) : Math.max(0, this._finale - step);
    const f = this._finale;
    if (f <= 0) {
      this._releaseFinale();
      return 1;
    }
    this._finaleHeld = true;
    // going down, the floodlights blink once first (one slow dip, no flicker), then sink; coming back up
    // (and with reduced motion) it is a plain fade
    const blink = dark && !this._calm;
    const down = blink ? smooth(0.3, 1, f) : smooth(0, 1, f);
    const dip = blink ? smooth(0, 0.14, f) * (1 - smooth(0.14, 0.3, f)) : 0;
    w.setBlackout?.(F.BLACKOUT * Math.max(down, 0.75 * dip));
    // the follow spot comes on once it is dark
    const on = smooth(0.55, 1, f);
    const ball = state.ball?.pos;
    if (ball) {
      const at = (this._spotAt ||= { x: ball.x, z: ball.z, t: now });
      const a = 1 - Math.exp(-F.SPOT_LAG * Math.min(0.1, Math.max(0, (now - at.t) / 1000)));
      at.x += (ball.x - at.x) * a;
      at.z += (ball.z - at.z) * a;
      at.t = now;
      w.setFollowSpot?.(on, at.x, at.z, { intensity: F.SPOT_INTENSITY, angle: F.SPOT_ANGLE, penumbra: F.SPOT_PENUMBRA });
      const lamp = w.followSpotLamp;
      const B = this.beam;
      if (lamp && on > 0.01) {
        const dx = at.x - lamp.x;
        const dy = -lamp.y;
        const dz = at.z - lamp.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        B.mesh.position.copy(lamp);
        B.mesh.quaternion.setFromUnitVectors(BEAM_AXIS, BEAM_DIR.set(dx / len, dy / len, dz / len));
        const r = Math.tan(F.SPOT_ANGLE) * len;
        B.mesh.scale.set(r, len, r);
        B.mat.uniforms.uOpacity.value = F.BEAM_OPACITY * on;
        B.mesh.visible = true;
      } else {
        B.mesh.visible = false;
      }
    }
    return 1 - (1 - F.EXPOSURE) * down;
  }

  /** A fresh path down to (x, z): the channel and two forks that die out in the air. */
  _drawBolt(x, z) {
    const up = this._s.set(0, 1, 0);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const dir = new THREE.Vector3();
    // (its own rotation: the walls and the scorched patches compose with this._q and need it unrotated)
    const q = new THREE.Quaternion();
    let n = 0;
    const run = (x0, y0, z0, x1, y1, z1, steps, jag, thick) => {
      a.set(x0, y0, z0);
      for (let i = 1; i <= steps && n < BOLT_SEGS; i++) {
        const k = i / steps;
        const j = jag * (i === steps ? 0 : 1);
        b.set(lerp(x0, x1, k) + (Math.random() * 2 - 1) * j, lerp(y0, y1, k), lerp(z0, z1, k) + (Math.random() * 2 - 1) * j);
        dir.subVectors(b, a);
        const len = dir.length() || 0.01;
        q.setFromUnitVectors(up, dir.multiplyScalar(1 / len));
        this._p.addVectors(a, b).multiplyScalar(0.5);
        const th = thick * (1 - 0.35 * k);
        this._m.compose(this._p, q, dir.set(th, len * 1.04, th));
        this.bolt.setMatrixAt(n++, this._m);
        if (steps > 6 && (i === 5 || i === 9) && n < BOLT_SEGS - 6) {
          // a fork: off to the side and down, thinner
          const fx = b.x + (Math.random() * 2 - 1) * 9;
          const fz = b.z + (Math.random() * 2 - 1) * 9;
          const keep = a.clone();
          const from = b.clone();
          run(from.x, from.y, from.z, fx, from.y - 9 - Math.random() * 5, fz, 5, 1.1, thick * 0.45);
          a.copy(keep);
          b.copy(from);
        }
        a.copy(b);
      }
    };
    run(x + (Math.random() * 2 - 1) * 9, BOLT_TOP, z + (Math.random() * 2 - 1) * 9, x, 0.05, z, 16, 1.7, 0.3);
    this.bolt.count = n;
    this.bolt.instanceMatrix.needsUpdate = true;
  }

  _strike(pos) {
    this._bolt = { t: 0, x: pos.x, z: pos.z, drawn: 0 };
    this._drawBolt(pos.x, pos.z);
    this._bolt.drawn = 1;
    this.bolt.visible = true;
    this.boltGlow.position.set(pos.x, 0.16, pos.z);
    this.boltGlow.visible = true;
  }

  /** The bolt's frame; returns how much the whole picture lights up (0..1). */
  _syncBolt(dt) {
    const s = this._bolt;
    if (!s) return this._rumble > 0 ? (this._rumble = Math.max(0, this._rumble - dt * 2.4)) * 0.3 : 0;
    s.t += dt;
    if (s.t >= BOLT_SEC) {
      this._bolt = null;
      this.bolt.visible = false;
      this.boltGlow.visible = false;
      return 0;
    }
    // struck twice: there, gone for a blink, there again by another path, fading
    const gap = !this._calm && s.t > 0.08 && s.t < 0.13;
    if (!this._calm && s.t >= 0.13 && s.drawn < 2) {
      this._drawBolt(s.x, s.z);
      s.drawn = 2;
    }
    const fade = 1 - smooth(0.2, BOLT_SEC, s.t);
    this.bolt.visible = !gap;
    this.bolt.material.opacity = fade;
    const g = gap ? 0.25 : fade;
    this.boltGlow.material.opacity = 0.9 * g;
    this.boltGlow.scale.setScalar(16 + 10 * (1 - fade));
    return this._calm ? 0 : g;
  }

  _syncTrail(on, ball, dt) {
    let any = false;
    if (on && ball?.pos) {
      const i = this._trailAt;
      this._trailAt = (i + 1) % this.trailN;
      this.trailPos[i * 3] = ball.pos.x;
      this.trailPos[i * 3 + 1] = ball.pos.y;
      this.trailPos[i * 3 + 2] = ball.pos.z;
      this.trailAge[i] = 0;
    }
    for (let i = 0; i < this.trailN; i++) {
      this.trailAge[i] += dt;
      const k = Math.max(0, 1 - this.trailAge[i] / 0.45);
      if (k > 0) any = true;
      this.trailCol[i * 3] = k;
      this.trailCol[i * 3 + 1] = k * k * 0.55;
      this.trailCol[i * 3 + 2] = k * k * k * 0.15;
    }
    this.trail.visible = any;
    if (any) {
      this.trail.geometry.attributes.position.needsUpdate = true;
      this.trail.geometry.attributes.color.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // TARCZA: the keeper's shield over the goal mouth
  // ---------------------------------------------------------------------------------------------
  _buildShields() {
    const tex = this._own(shieldTexture());
    tex.wrapT = THREE.RepeatWrapping;
    const W = G * 2 + 0.5;
    const H = PITCH.GOAL_HEIGHT + 0.35;
    const geo = this._own(new THREE.PlaneGeometry(W, H, 24, 6));
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / (W / 2);
      pos.setZ(i, 0.7 * (1 - u * u)); // bowed out to the pitch
      pos.setY(i, pos.getY(i) + H / 2);
    }
    pos.needsUpdate = true;
    const ringGeo = this._own(new THREE.RingGeometry(0.85, 1.08, 6)); // a hexagon round the keeper's feet
    ringGeo.rotateX(-Math.PI / 2);
    this.shields = {};
    for (const team of ['red', 'blue']) {
      const mesh = new THREE.Mesh(
        geo,
        this._own(new THREE.MeshBasicMaterial({ map: tex, color: SHIELD_COLOR, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }))
      );
      mesh.visible = false;
      mesh.renderOrder = 6;
      const ring = new THREE.Mesh(
        ringGeo,
        this._own(new THREE.MeshBasicMaterial({ color: SHIELD_COLOR, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
      );
      ring.visible = false;
      ring.renderOrder = 6;
      this.group.add(mesh, ring);
      this.shields[team] = { mesh, ring, a: 0, hit: 0 };
    }
  }

  _syncShields(m, players, dt) {
    for (const team of ['red', 'blue']) {
      const sh = this.shields[team];
      const left = m.shield?.[team] || 0;
      const want = left > 0 ? 1 : 0;
      sh.a += (want - sh.a) * (1 - Math.exp(-(want ? 6 : 9) * dt));
      if (sh.hit > 0) sh.hit = Math.max(0, sh.hit - dt * 3);
      const on = sh.a > 0.01;
      sh.mesh.visible = on;
      sh.ring.visible = on;
      if (!on) continue;
      const side = Math.sign(ownGoalX(team)) || 1;
      sh.mesh.position.set(side * (HL - 0.08), 0, 0);
      sh.mesh.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      // its last seconds: it flickers
      const blink = want && left < 3 && Math.sin(this.time * 22) < 0 ? 0.35 : 1;
      sh.mesh.material.opacity = Math.min(1, sh.a * blink * (0.5 + 0.12 * Math.sin(this.time * 4.2)) + 0.8 * sh.hit);
      sh.mesh.material.map.offset.y = (this.time * 0.08) % 1;
      // the keeper holds it
      const gk = players.find((p) => p.team === team && p.isGK && !p.hidden && !p.sentOff);
      if (!gk) {
        sh.ring.visible = false;
        continue;
      }
      sh.ring.position.set(gk.pos.x, 0.06, gk.pos.z);
      sh.ring.rotation.y = this.time * 1.5;
      sh.ring.scale.setScalar(1 + 0.08 * Math.sin(this.time * 5));
      sh.ring.material.opacity = 0.8 * sh.a * blink;
    }
  }

  _shieldHit(evt) {
    const sh = this.shields[evt.team];
    if (!sh) return;
    const fx = this.world.brickFx;
    sh.hit = evt.broken ? 1 : 0.6;
    this._glassRipple(evt.pos, { x: -evt.side, z: 0 }, Math.max(14, evt.speed || 0));
    if (evt.broken) {
      // it bursts: shards of light all over the mouth
      for (let i = 0; i < 6; i++) {
        const z = -G + (G * 2 * (i + 0.5)) / 6;
        fx?._burst?.({ x: evt.side * (HL - 0.3), z, y: 0.4 + Math.random() * (PITCH.GOAL_HEIGHT - 0.4), dx: -evt.side, dz: 0, fwd: 0.4, count: 5, speed: [3, 9], up: [2, 7], palette: [[SHIELD_COLOR, 0xffffff, 0xcfe3ff]], scale: [0.6, 1.1], life: [0.8, 1.4] });
      }
      fx?._ring?.(evt.side * (HL - 0.8), evt.pos.z, 4, SHIELD_COLOR, 1);
      fx?._pop?.(t('TARCZA PĘKA!'), evt.pos.x, 3.4, evt.pos.z, evt.team);
      this.world.cameraController?.addShake?.(0.35);
      this.world.postfx?.pulse?.('hit', 0.35);
    }
    this.onSound?.('shield', evt.broken ? 1 : 0.5, Boolean(evt.broken));
  }

  // ---------------------------------------------------------------------------------------------
  // MAGNES: rings round the man's feet, sparks drawn from the ball to him
  // ---------------------------------------------------------------------------------------------
  _buildMagnet() {
    const arc = this._own(new THREE.RingGeometry(0.95, 1.2, 20, 1, 0, Math.PI * 0.45));
    arc.rotateX(-Math.PI / 2);
    const inner = this._own(new THREE.RingGeometry(0.5, 0.6, 32));
    inner.rotateX(-Math.PI / 2);
    const mat = this._own(new THREE.MeshBasicMaterial({ color: MAGNET_COLOR, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    const ring = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const a = new THREE.Mesh(arc, mat);
      a.rotation.y = (i * Math.PI * 2) / 3;
      ring.add(a);
    }
    ring.add(new THREE.Mesh(inner, mat));
    ring.visible = false;
    ring.renderOrder = 6;
    this.group.add(ring);
    const N = 14;
    const geo = this._own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const sparks = new THREE.Points(
      geo,
      this._own(new THREE.PointsMaterial({ size: 0.55, map: this._own(glowTexture()), color: MAGNET_COLOR, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false }))
    );
    sparks.frustumCulled = false;
    sparks.visible = false;
    sparks.renderOrder = 7;
    this.group.add(sparks);
    this.magnetFx = { ring, mat, sparks, n: N };
  }

  _syncMagnet(m, state) {
    const F = this.magnetFx;
    const mg = m.magnet;
    const p = mg ? (state.players || []).find((q) => q.id === mg.id) : null;
    if (!p || p.hidden || p.sentOff) {
      F.ring.visible = false;
      F.sparks.visible = false;
      return;
    }
    F.ring.visible = true;
    F.ring.position.set(p.pos.x, 0.07, p.pos.z);
    F.ring.rotation.y = -this.time * 3.2;
    F.ring.scale.setScalar(1 + 0.1 * Math.sin(this.time * 7));
    F.mat.opacity = mg.t < 2 && Math.sin(this.time * 20) < 0 ? 0.3 : 0.85;
    // the ball on its way to him
    const b = state.ball?.pos;
    const held = (state.players || []).some((q) => q.hasBall);
    const d = b ? Math.hypot(b.x - p.pos.x, b.z - p.pos.z) : Infinity;
    const pulling = !held && d < M.MAGNET_R && d > 1 && b.y < 2.4;
    F.sparks.visible = pulling;
    if (!pulling) return;
    const arr = F.sparks.geometry.attributes.position.array;
    for (let i = 0; i < F.n; i++) {
      const u = (i / F.n + this.time * 1.6) % 1;
      const w = Math.sin(u * Math.PI) * 0.35;
      arr[i * 3] = lerp(b.x, p.pos.x, u) + Math.sin(this.time * 9 + i * 1.7) * w;
      arr[i * 3 + 1] = lerp(b.y, 0.5, u) + Math.cos(this.time * 7 + i * 2.3) * w * 0.6;
      arr[i * 3 + 2] = lerp(b.z, p.pos.z, u) + Math.cos(this.time * 9 + i * 1.3) * w;
    }
    F.sparks.geometry.attributes.position.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------
  // TRĄBA POWIETRZNA: three spinning funnels of streaks, debris whirled up round them, dust at the foot
  // ---------------------------------------------------------------------------------------------
  _buildTornado() {
    const g = new THREE.Group();
    g.name = 'MayhemTornado';
    g.visible = false;
    const tex = this._own(windTexture());
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const h = (i / 18) * TORNADO_H;
      pts.push(new THREE.Vector2(tornadoR(h), h));
    }
    const geo = this._own(new THREE.LatheGeometry(pts, 40));
    const layers = [];
    for (const [k, col, op, rep, spin] of [
      [0.72, 0x6a635c, 0.85, 2, 5.2],
      [1, 0xc3ccd8, 0.7, 3, 7],
      [1.14, 0xe8eef6, 0.4, 4, 9.5],
    ]) {
      const tx = tex.clone();
      tx.needsUpdate = true;
      tx.repeat.set(rep, 1.4);
      this._own(tx);
      const mesh = new THREE.Mesh(geo, this._own(new THREE.MeshBasicMaterial({ map: tx, color: col, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide })));
      mesh.scale.set(k, 1, k);
      mesh.renderOrder = 5;
      g.add(mesh);
      layers.push({ mesh, tex: tx, op, spin });
    }
    // turf, bricks and dust whirled round it
    const box = this._own(new THREE.BoxGeometry(1, 0.7, 1));
    const debris = new THREE.InstancedMesh(box, this._own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 })), TORNADO_DEBRIS);
    debris.frustumCulled = false;
    const pal = [0x2a8a3a, 0x1f6b2c, 0x3aa34b, 0x6b5a3e, 0xd9102e, 0xf4f5f7, 0x0a3c9c, 0x267dff];
    const bits = [];
    for (let i = 0; i < TORNADO_DEBRIS; i++) {
      this._c.setHex(pal[i % pal.length]);
      debris.setColorAt(i, this._c);
      bits.push({ f: Math.random(), a: Math.random() * Math.PI * 2, s: 0.12 + Math.random() * 0.24, r: 0.75 + Math.random() * 0.5, w: 4 + Math.random() * 3, up: 0.05 + Math.random() * 0.08, tum: Math.random() * 6 });
    }
    debris.instanceColor.needsUpdate = true;
    g.add(debris);
    const dustGeo = this._own(new THREE.PlaneGeometry(1, 1));
    dustGeo.rotateX(-Math.PI / 2);
    const dust = new THREE.Mesh(dustGeo, this._own(new THREE.MeshBasicMaterial({ map: this._own(glowTexture()), color: 0x9b8a6a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    dust.position.y = 0.12;
    dust.renderOrder = 4;
    g.add(dust);
    this.group.add(g);
    this.tornadoFx = { g, layers, debris, bits, dust, id: null, s: 0, x: 0, z: 0, burstT: 0, eu: new THREE.Euler(), q: new THREE.Quaternion() };
  }

  _syncTornado(tw, dt) {
    const T = this.tornadoFx;
    if (tw) {
      if (T.id !== tw.id) T.id = tw.id;
      T.x = tw.x;
      T.z = tw.z;
      T.s = tw.phase === 'in' ? smooth(0, M.TORNADO_IN_SEC, tw.t) : tw.phase === 'out' ? 1 - smooth(0, M.TORNADO_OUT_SEC, tw.t) : 1;
    } else if (T.id != null) {
      // over (or cut short by a restart): it dies away
      T.s = Math.max(0, T.s - dt * 2);
      if (T.s <= 0) {
        T.id = null;
        this._windStop?.();
        this._windStop = null;
      }
    }
    const on = T.s > 0.001;
    T.g.visible = on;
    if (!on) return;
    const w = 0.3 + 0.7 * T.s;
    T.g.position.set(T.x, 0, T.z);
    T.g.scale.set(w, Math.max(0.05, T.s), w);
    T.g.rotation.z = Math.sin(this.time * 1.3) * 0.07;
    T.g.rotation.x = Math.cos(this.time * 1.05) * 0.06;
    for (const L of T.layers) {
      L.mesh.rotation.y += L.spin * dt;
      L.tex.offset.y -= dt * 0.7;
      L.mesh.material.opacity = L.op * Math.min(1, T.s * 1.5);
    }
    for (let i = 0; i < T.bits.length; i++) {
      const b = T.bits[i];
      b.f += b.up * dt;
      if (b.f > 1) b.f -= 1;
      const h = b.f * TORNADO_H * 0.85 + 0.2;
      b.a += b.w * (1.4 - b.f) * dt;
      const r = tornadoR(h) * b.r;
      this._p.set(Math.cos(b.a) * r, h, Math.sin(b.a) * r);
      T.eu.set(b.a * 1.3 + b.tum, b.a * 2.1, b.tum);
      T.q.setFromEuler(T.eu);
      const sc = b.s * (b.f > 0.9 ? (1 - b.f) * 10 : 1);
      this._s.set(sc, sc, sc);
      T.debris.setMatrixAt(i, this._m.compose(this._p, T.q, this._s));
    }
    T.debris.instanceMatrix.needsUpdate = true;
    T.dust.material.opacity = 0.5 * T.s;
    T.dust.scale.setScalar(8.5 + Math.sin(this.time * 3) * 0.8);
    // turf thrown up round its foot
    T.burstT -= dt;
    if (T.burstT <= 0 && T.s > 0.5) {
      T.burstT = 0.16;
      const a = Math.random() * Math.PI * 2;
      const r = 1.2 + Math.random() * 1.8;
      this.world.brickFx?._burst?.({ x: T.x + Math.cos(a) * r, z: T.z + Math.sin(a) * r, y: 0.2, dx: -Math.sin(a), dz: Math.cos(a), fwd: 0.7, count: 3, speed: [3, 7], up: [3, 8], palette: [[0x2a8a3a, 0x1f6b2c, 0x3aa34b, 0x6b5a3e]], scale: [0.6, 1], life: [0.6, 1.1] });
    }
  }

  // ---------------------------------------------------------------------------------------------
  // SMOCZYCA
  // ---------------------------------------------------------------------------------------------
  _syncDragon(dr, dt) {
    const legend = (this._legend ||= legendDragonFor(this.world));
    const d = legend?.dragon;
    if (!d) return;
    const st = this._dragonState;
    if (!dr) {
      if (this._dragonId != null) {
        this._dragonId = null;
        st.visible = false;
        d.update(dt, st, this.world.cameraController?.camera || null);
      }
      return;
    }
    if (this._dragonId !== dr.id) {
      this._dragonId = dr.id;
      d.pose.mode = ''; // snap into the first pose
    }
    const cam = this.world.cameraController?.camera || null;
    const fx = Math.sin(dr.yaw);
    const fz = Math.cos(dr.yaw);
    st.visible = true;
    st.scale = DRAGON_SCALE;
    st.yaw = dr.yaw;
    st.bank = 0;
    st.phase = null;
    st.glide = 0;
    st.roar = 0;
    st.fire = 0;
    st.sweep = 0;
    st.pitch = 0;
    st.lift = 1.5;
    if (dr.phase === 'in') {
      // down out of the night, from behind where she will look
      const u = Math.min(1, dr.t / M.DRAGON_IN_SEC);
      const k = 1 - (1 - u) * (1 - u);
      st.mode = 'fly';
      st.pos.set(dr.x - fx * 30 * (1 - k), DRAGON_GROUND_Y + 30 * (1 - k) * (1 - k * 0.2), dr.z - fz * 30 * (1 - k));
      st.pitch = lerp(0.5, -0.25, smooth(0.55, 1, u)); // a dive, then she flares
      st.flapRate = lerp(1.2, 2.6, u);
      st.flapAmp = 0.6;
    } else if (dr.phase === 'sit') {
      st.mode = 'perch';
      st.pos.set(dr.x, DRAGON_GROUND_Y, dr.z);
      st.flapRate = 1.1;
      st.roar = smooth(0.1, M.DRAGON_SIT_SEC, dr.t);
    } else if (dr.phase === 'fire') {
      st.mode = 'perch';
      st.pos.set(dr.x, DRAGON_GROUND_Y, dr.z);
      st.flapRate = 1.3;
      st.roar = 1;
      st.fire = smooth(0, 0.18, dr.t) * smooth(M.DRAGON_FIRE_SEC, M.DRAGON_FIRE_SEC - 0.25, dr.t);
      st.sweep = Math.sin(dr.t * 4.2) * 0.32;
    } else {
      const u = Math.min(1, dr.t / M.DRAGON_OUT_SEC);
      st.mode = 'fly';
      st.pos.set(dr.x + fx * 16 * u * u, DRAGON_GROUND_Y + 34 * u * u, dr.z + fz * 16 * u * u);
      st.pitch = -0.45 * smooth(0, 0.5, u);
      st.flapRate = 2.4;
      st.flapAmp = 0.65;
    }
    d.update(dt, st, cam);
  }

  // ---------------------------------------------------------------------------------------------
  // The match
  // ---------------------------------------------------------------------------------------------
  // GRUZ: heaps of small bricks in the box (one instanced mesh for all of them)
  // ---------------------------------------------------------------------------------------------
  _buildRubble() {
    const body = new THREE.BoxGeometry(0.62, 0.3, 0.32);
    body.translate(0, 0.15, 0);
    const studs = [-0.16, 0.16].map((x) => {
      const st = new THREE.CylinderGeometry(0.09, 0.09, 0.07, 8);
      st.translate(x, 0.335, 0);
      return st;
    });
    const geo = this._own(mergeGeometries([body, ...studs]));
    body.dispose();
    for (const st of studs) st.dispose();
    const mat = this._own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.02 }));
    this.rubble = new THREE.InstancedMesh(geo, mat, RUBBLE_HEAPS * RUBBLE_BRICKS);
    this.rubble.name = 'MayhemRubble';
    this.rubble.count = 0;
    this.rubble.visible = false;
    this.rubble.frustumCulled = false;
    this.rubble.castShadow = true;
    this.group.add(this.rubble);
    this.rubbleSlots = new Map(); // heap id -> { team, bricks, from, landed }
    this._rubbleFrom = new Map(); // heap id -> where in the wall its bricks came from ('mayhem_rubble')
    this._e = new THREE.Euler();
    this._q2 = new THREE.Quaternion();
  }

  /** A heap's bricks: two courses and a top, the same for a heap every time (seeded with its id). */
  _layRubble(h) {
    let seed = (h.id * 9301 + 49297) % 233280;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const cols = WALL_COLORS[h.team] || WALL_COLORS.red;
    const n = Math.min(RUBBLE_BRICKS, 6 + (h.n || 1) * 2);
    const bricks = [];
    for (let i = 0; i < n; i++) {
      const layer = i < n * 0.6 ? 0 : i < n * 0.9 ? 1 : 2;
      const rad = h.r * (layer === 0 ? 0.25 + 0.55 * Math.sqrt(rnd()) : layer === 1 ? 0.42 * rnd() : 0.12 * rnd());
      const a = rnd() * Math.PI * 2;
      bricks.push({
        dx: Math.cos(a) * rad,
        dz: Math.sin(a) * rad,
        y: layer * 0.27,
        yaw: rnd() * Math.PI,
        tilt: (rnd() - 0.5) * (layer ? 0.7 : 0.22),
        roll: (rnd() - 0.5) * (layer ? 0.5 : 0.14),
        at: rnd() * RUBBLE_STAGGER,
        col: cols[Math.floor(rnd() * cols.length) % cols.length],
        k: 0.85 + rnd() * 0.3,
      });
    }
    const from = this._rubbleFrom.get(h.id) || { x: h.x, y: 5, z: h.z };
    this._rubbleFrom.delete(h.id);
    return { team: h.team, bricks, from, landed: false };
  }

  _syncRubble(list) {
    const mesh = this.rubble;
    if (!list.length) {
      if (mesh.count || this.rubbleSlots.size) {
        mesh.count = 0;
        mesh.visible = false;
        this.rubbleSlots.clear();
      }
      return;
    }
    for (const id of this.rubbleSlots.keys()) if (!list.some((h) => h.id === id)) this.rubbleSlots.delete(id);
    const fly = M.RUBBLE_LAND_SEC - RUBBLE_STAGGER;
    let n = 0;
    for (const h of list) {
      let slot = this.rubbleSlots.get(h.id);
      if (!slot) {
        slot = this._layRubble(h);
        this.rubbleSlots.set(h.id, slot);
      }
      if (!slot.landed && h.age >= M.RUBBLE_LAND_SEC) {
        slot.landed = true;
        this.world.brickFx?._burst?.({ x: h.x, z: h.z, y: 0.2, count: 6, fwd: 0, speed: [1.5, 4], up: [2, 5], palette: WALL_BURST[h.team], scale: [0.5, 0.9], life: [0.6, 1] });
        this.onSound?.('rubble');
      }
      const sink = h.left < RUBBLE_SINK_SEC ? 1 - Math.max(0, h.left) / RUBBLE_SINK_SEC : 0;
      for (const b of slot.bricks) {
        if (n >= mesh.instanceMatrix.count) break;
        const u = Math.max(0, Math.min(1, (h.age - b.at) / fly));
        if (u <= 0) continue; // (still in the wall)
        const air = 1 - u;
        const size = b.k * (1 - sink * 0.85);
        this._p.set(lerp(slot.from.x, h.x + b.dx, u), lerp(slot.from.y, b.y, u) + 1.7 * Math.sin(Math.PI * u) - sink * 0.28, lerp(slot.from.z, h.z + b.dz, u));
        this._e.set(b.tilt + air * 5, b.yaw + air * 7, b.roll + air * 4);
        this._q2.setFromEuler(this._e);
        this._s.set(size, size, size);
        mesh.setMatrixAt(n, this._m.compose(this._p, this._q2, this._s));
        this._c.setHex(b.col);
        mesh.setColorAt(n, this._c);
        n++;
      }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------
  // KAUCZUK and TYKAJĄCA PIŁKA: what the ball wears
  // ---------------------------------------------------------------------------------------------
  _buildBallFx() {
    const tex = this._own(glowTexture());
    const glow = (color) => {
      const sp = new THREE.Sprite(this._own(new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
      sp.visible = false;
      sp.renderOrder = 7;
      this.group.add(sp);
      return sp;
    };
    this.rubberGlow = [glow(RUBBER_COLOR), glow(RUBBER_COLOR)]; // the match ball, the second ball
    this._bounceVy = [0, 0];
    this.tickGlow = glow(TICK_COLOR);
    this.tickTex = [1, 2, 3, 4, 5].map((n) => this._own(digitTexture(n)));
    this.tickNum = new THREE.Sprite(this._own(new THREE.SpriteMaterial({ map: this.tickTex[4], transparent: true, depthWrite: false, depthTest: false, fog: false })));
    this.tickNum.visible = false;
    this.tickNum.renderOrder = 12;
    const ringGeo = this._own(new THREE.RingGeometry(0.94, 1, 56));
    ringGeo.rotateX(-Math.PI / 2);
    this.tickRing = new THREE.Mesh(ringGeo, this._own(new THREE.MeshBasicMaterial({ color: TICK_COLOR, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    this.tickRing.visible = false;
    this.tickRing.renderOrder = 4;
    this.group.add(this.tickNum, this.tickRing);
    this._tickBeat = null;
  }

  // ---------------------------------------------------------------------------------------------
  // KSIĘŻYCOWA KLATKA: the panes' sheen, motes of dust floating in the cage, a ring of light round the ball(s)
  // ---------------------------------------------------------------------------------------------
  _buildMoon() {
    const n = isLowEnd() ? MOON_DUST_LOW : MOON_DUST;
    const pos = new Float32Array(n * 3);
    this.moonDust = [];
    for (let i = 0; i < n; i++) {
      const d = { x: 0, y: 0, z: 0, vy: 0, ph: Math.random() * Math.PI * 2, sw: 0.25 + Math.random() * 0.5 };
      this._moonMote(d, true);
      this.moonDust.push(d);
    }
    const geo = this._own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = this._own(
      new THREE.PointsMaterial({
        map: this._own(glowTexture()),
        color: MOON_COLOR,
        size: isLowEnd() ? 0.5 : 0.36,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      })
    );
    this.moonPoints = new THREE.Points(geo, mat);
    this.moonPoints.frustumCulled = false;
    this.moonPoints.visible = false;
    this.moonPoints.renderOrder = 6;
    this.group.add(this.moonPoints);
    // the ring round the ball (a billboard), and its soft halo: the match ball, the second ball
    const ringTex = this._own(moonRingTexture());
    const halo = this._own(glowTexture());
    this.moonRings = [0, 1].map(() => {
      const ring = new THREE.Sprite(this._own(new THREE.SpriteMaterial({ map: ringTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
      const glow = new THREE.Sprite(this._own(new THREE.SpriteMaterial({ map: halo, color: MOON_COLOR, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
      ring.visible = false;
      glow.visible = false;
      ring.renderOrder = 8;
      glow.renderOrder = 7;
      this.group.add(glow, ring);
      return { ring, glow };
    });
    this._moon = 0;
  }

  /** A mote somewhere in the cage (fresh: anywhere in it, else from the grass). */
  _moonMote(d, fresh = false) {
    d.x = (Math.random() * 2 - 1) * (HL - 1);
    d.z = (Math.random() * 2 - 1) * (HW - 1);
    d.y = fresh ? Math.random() * GLASS_H * 1.3 : 0.1 + Math.random() * 0.4;
    d.vy = 0.22 + Math.random() * 0.4;
  }

  _syncMoon(m, state, dt) {
    const mo = m.moon;
    const want = mo ? 1 : 0;
    const k = dt > 0 ? dt / MOON_FADE_SEC : 0;
    this._moon = want > this._moon ? Math.min(want, this._moon + k) : Math.max(want, this._moon - k);
    // (it blinks out over its last two seconds)
    const blink = mo && mo.t < 2 ? 0.55 + 0.45 * Math.cos(this.time * 14) : 1;
    const a = this._moon * blink;
    this.glassU.uMoon.value = a;
    const on = this._moon > 0.001;
    this.moonPoints.visible = on;
    if (on && dt > 0) {
      const arr = this.moonPoints.geometry.attributes.position.array;
      for (let i = 0; i < this.moonDust.length; i++) {
        const d = this.moonDust[i];
        d.y += d.vy * dt;
        d.ph += dt * d.sw;
        if (d.y > GLASS_H * 1.4) this._moonMote(d);
        arr[i * 3] = d.x + Math.sin(d.ph) * 0.6;
        arr[i * 3 + 1] = d.y;
        arr[i * 3 + 2] = d.z + Math.cos(d.ph * 0.8) * 0.6;
      }
      this.moonPoints.geometry.attributes.position.needsUpdate = true;
    }
    this.moonPoints.material.opacity = 0.75 * a;
    const balls = [state.ball, m.extraBall];
    for (let i = 0; i < 2; i++) {
      const b = balls[i];
      const r = this.moonRings[i];
      const vis = on && Boolean(b?.pos);
      r.ring.visible = vis;
      r.glow.visible = vis;
      if (!vis) continue;
      r.ring.position.set(b.pos.x, b.pos.y, b.pos.z);
      r.glow.position.set(b.pos.x, b.pos.y, b.pos.z);
      r.ring.scale.setScalar(1.75 + 0.18 * Math.sin(this.time * 3.2 + i));
      r.ring.material.rotation = this.time * 0.9 * (i ? -1 : 1);
      r.ring.material.opacity = 0.9 * a;
      r.glow.scale.setScalar(2.6);
      r.glow.material.opacity = 0.35 * a;
    }
  }

  _clearMoon() {
    this._moon = 0;
    this.glassU.uMoon.value = 0;
    this.moonPoints.visible = false;
    this.moonPoints.material.opacity = 0;
    for (const r of this.moonRings) {
      r.ring.visible = false;
      r.glow.visible = false;
    }
  }

  _syncBallFx(m, state, dt) {
    // KAUCZUK: a lime glow, a ring and a boing where it comes off the grass
    const rub = m.rubber;
    const balls = [state.ball, m.extraBall];
    for (let i = 0; i < 2; i++) {
      const b = balls[i];
      const g = this.rubberGlow[i];
      const on = Boolean(rub && b?.pos);
      g.visible = on;
      if (!on) {
        this._bounceVy[i] = 0;
        continue;
      }
      const blink = rub.t < 2 && Math.sin(this.time * 20) < 0 ? 0.35 : 1;
      g.position.set(b.pos.x, b.pos.y, b.pos.z);
      g.scale.setScalar(2.2 + 0.3 * Math.sin(this.time * 9 + i));
      g.material.opacity = 0.8 * blink;
      const vy = b.vel?.y || 0;
      if (dt > 0 && this._bounceVy[i] < -2.5 && vy > 1 && b.pos.y < 1.3) {
        this.world.brickFx?._ring?.(b.pos.x, b.pos.z, 1.7, RUBBER_COLOR, 0.4);
        this.onSound?.('boing', Math.min(1, -this._bounceVy[i] / 16));
      }
      this._bounceVy[i] = vy;
    }
    // TYKAJĄCA PIŁKA: it pulses faster and faster, the seconds over it, the blast's reach on the grass
    const tk = m.ticking;
    const bp = state.ball?.pos;
    const on = Boolean(tk && bp);
    this.tickGlow.visible = on;
    this.tickNum.visible = on;
    this.tickRing.visible = on;
    if (!on) {
      this._tickBeat = null;
      return;
    }
    const last = tk.t < 2;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (last ? 26 : 11));
    this.tickGlow.position.set(bp.x, bp.y, bp.z);
    this.tickGlow.scale.setScalar(2.5 + 1 * pulse);
    this.tickGlow.material.opacity = 0.5 + 0.45 * pulse;
    const sec = Math.max(1, Math.min(5, Math.ceil(tk.t)));
    this.tickNum.material.map = this.tickTex[sec - 1];
    this.tickNum.position.set(bp.x, bp.y + 2.3, bp.z);
    this.tickNum.scale.setScalar(1.7 + 0.9 * Math.max(0, tk.t - (sec - 1) - 0.6)); // (each new second pops)
    this.tickRing.position.set(bp.x, 0.06, bp.z);
    this.tickRing.scale.setScalar(M.TICK_BLAST_R);
    this.tickRing.material.opacity = 0.3 + 0.4 * pulse;
    // a tick a second, four a second at the end
    const beat = last ? Math.ceil(tk.t * 4) : 100 + sec;
    if (beat !== this._tickBeat) {
      this._tickBeat = beat;
      if (dt > 0) this.onSound?.('tick', 1 - tk.t / M.TICK_SEC);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // SKRZYNKA „?”: the card over the taker's head (roulette, then the result), KLOCEK's cube
  // ---------------------------------------------------------------------------------------------
  _buildMystery() {
    const card = (text, css) => {
      const c = document.createElement('canvas');
      c.width = 384;
      c.height = 112;
      const g = c.getContext('2d');
      g.fillStyle = css;
      g.beginPath();
      g.roundRect(6, 6, 372, 100, 26);
      g.fill();
      g.lineWidth = 8;
      g.strokeStyle = '#fff';
      g.stroke();
      let size = 58;
      const font = () => (g.font = `italic 900 ${size}px system-ui, sans-serif`);
      for (font(); g.measureText(text).width > 336 && size > 24; size -= 2) font();
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 192, 59);
      const tex = this._own(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };
    this.mystTex = {};
    for (const [kind, , tone] of MYSTERY.KINDS) this.mystTex[kind] = card(MYSTERY_CARDS[kind], TONE_CSS[tone]);
    this.mystCard = new THREE.Sprite(this._own(new THREE.SpriteMaterial({ map: this.mystTex.turbo, transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false })));
    this.mystCard.visible = false;
    this.mystCard.renderOrder = 13;
    this.group.add(this.mystCard);
    this._mystShow = null; // the result: { kind, playerId, t }
    this._mystSpin = -1;

    // KLOCEK: a studded cube in the ball's place
    const R = XBALL_R;
    const parts = [new THREE.BoxGeometry(R * 1.75, R * 1.75, R * 1.75).toNonIndexed()];
    const up = new THREE.Vector3(0, 1, 0);
    for (const axis of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const d = new THREE.Vector3(...axis);
      for (const a of [-1, 1]) {
        for (const b of [-1, 1]) {
          const stud = new THREE.CylinderGeometry(R * 0.24, R * 0.24, R * 0.2, 10).toNonIndexed();
          stud.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d));
          const at = [d.x, d.y, d.z];
          const rest = [0, 1, 2].filter((i) => !at[i]);
          const p = [d.x * R * 0.94, d.y * R * 0.94, d.z * R * 0.94];
          p[rest[0]] = a * R * 0.42;
          p[rest[1]] = b * R * 0.42;
          stud.translate(...p);
          parts.push(stud);
        }
      }
    }
    const geo = this._own(mergeGeometries(parts));
    for (const p of parts) p.dispose();
    this.cubeMesh = new THREE.Mesh(geo, this._own(new THREE.MeshStandardMaterial({ color: 0xffd21e, emissive: 0x6a4a00, emissiveIntensity: 0.6, roughness: 0.35, metalness: 0 })));
    this.cubeMesh.visible = false;
    this._cubeAxis = new THREE.Vector3();
    this._cubeDq = new THREE.Quaternion();
  }

  /** The cube takes the ball's place in the drawn ball (ballMesh.js), so it goes wherever the ball goes. */
  _setCube(on) {
    const visual = this.world.ballVisual;
    if (!visual?.ballPivot || this.cubeMesh.visible === on) return;
    if (on && this.cubeMesh.parent !== visual.ballPivot) visual.ballPivot.add(this.cubeMesh);
    this.cubeMesh.visible = on;
    visual.ballSpin.visible = !on;
  }

  _syncMystery(m, state, dt) {
    const my = m.mystery;
    // KLOCEK: it tumbles with the ball's run
    this._setCube(Boolean(my?.cube > 0));
    const v = state.ball?.vel;
    if (this.cubeMesh.visible && v && dt > 0) {
      const h = Math.hypot(v.x, v.z);
      if (h > 0.05) {
        this._cubeAxis.set(v.z / h, 0, -v.x / h);
        this._cubeDq.setFromAxisAngle(this._cubeAxis, (h / XBALL_R) * 0.6 * dt);
        this.cubeMesh.quaternion.premultiply(this._cubeDq);
      }
    }
    // the card: the roulette while it runs, then what it gave
    let kind = null;
    let id = null;
    let pop = 1;
    if (my?.roll) {
      const i = Math.floor(this.time / MYSTERY_SPIN_SEC);
      kind = MYSTERY.KINDS[(i + my.roll.id * 3) % MYSTERY.KINDS.length][0];
      id = my.roll.playerId;
      pop = 0.82;
      if (i !== this._mystSpin) {
        this._mystSpin = i;
        if (dt > 0) this.onSound?.('tick', 0.25);
      }
    } else if (this._mystShow) {
      this._mystShow.t -= dt;
      if (this._mystShow.t <= 0) this._mystShow = null;
      else {
        ({ kind, playerId: id } = this._mystShow);
        pop = 1 + 0.45 * smooth(MYSTERY_CARD_SEC - 0.22, MYSTERY_CARD_SEC, this._mystShow.t);
      }
    }
    const p = kind ? (state.players || []).find((q) => q.id === id) : null;
    this.mystCard.visible = Boolean(p && !p.hidden && !p.sentOff);
    if (!this.mystCard.visible) return;
    this.mystCard.material.map = this.mystTex[kind];
    this.mystCard.position.set(p.pos.x, 4.3 * Math.max(1, p.scale || 1), p.pos.z);
    this.mystCard.scale.set(4.1 * pop, 1.2 * pop, 1);
  }

  _clearMystery() {
    this._mystShow = null;
    this.mystCard.visible = false;
    this._setCube(false);
  }

  // ---------------------------------------------------------------------------------------------
  // KLON: a tube of light round the fifth man
  // ---------------------------------------------------------------------------------------------
  _buildClone() {
    const tube = this._own(new THREE.CylinderGeometry(0.82, 0.82, 2.7, 24, 1, true));
    tube.translate(0, 1.35, 0);
    const ringGeo = this._own(new THREE.RingGeometry(0.82, 1.02, 32));
    ringGeo.rotateX(-Math.PI / 2);
    const tubeMat = this._own(new THREE.MeshBasicMaterial({ color: CLONE_COLOR, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    const ringMat = this._own(new THREE.MeshBasicMaterial({ color: CLONE_COLOR, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    const g = new THREE.Group();
    g.name = 'MayhemClone';
    const foot = new THREE.Mesh(ringGeo, ringMat);
    foot.position.y = 0.06;
    const scan = new THREE.Mesh(ringGeo, ringMat);
    g.add(new THREE.Mesh(tube, tubeMat), foot, scan);
    g.visible = false;
    g.renderOrder = 6;
    this.group.add(g);
    this.cloneFx = { g, tubeMat, ringMat, scan };
  }

  _syncClone(m, state) {
    const F = this.cloneFx;
    const c = m.clone;
    const p = c ? (state.players || []).find((q) => q.id === c.id) : null;
    if (!p || p.hidden || p.sentOff) {
      F.g.visible = false;
      return;
    }
    F.g.visible = true;
    F.g.position.set(p.pos.x, 0, p.pos.z);
    // his last seconds: the picture breaks up
    const fade = c.t < 2.5 && Math.sin(this.time * 24) < 0 ? 0.3 : 1;
    const glitch = Math.sin(this.time * 31) * Math.sin(this.time * 7.3) > 0.82 ? 0.14 : 0;
    F.tubeMat.opacity = (0.13 + 0.04 * Math.sin(this.time * 13) + glitch) * fade;
    F.ringMat.opacity = 0.85 * fade;
    F.scan.position.y = 0.15 + 2.5 * ((this.time * 0.8) % 1);
  }

  // ---------------------------------------------------------------------------------------------
  /** A ROZWAŁKA match starts / is over: show or clear everything. */
  setActive(on) {
    this.active = Boolean(on);
    this.group.visible = this.active;
    this._clearMystery();
    // the floodlights turned down: fire, crates and the super shot's trail stand out against the dark
    const renderer = this.world.renderer;
    if (renderer) {
      if (this._exposure == null) this._exposure = renderer.toneMappingExposure;
      renderer.toneMappingExposure = this._exposure * (this.active ? DIM_EXPOSURE : 1);
    }
    this._finale = 0;
    this._finaleAt = null;
    this._releaseFinale();
    for (const w of Object.values(this.walls)) {
      w.scale.fill(1);
      w.delay.fill(0);
      w.moving = true;
    }
    for (const c of this.crates) {
      c.id = null;
      c.g.visible = false;
    }
    for (const z of this.zones) {
      z.id = null;
      z.mesh.visible = false;
      z.glow.visible = false;
    }
    for (const r of this.ripples) r.mesh.visible = false;
    for (const m of this.ice) m.visible = false;
    this._bolt = null;
    this._rumble = 0;
    this._quake = 0;
    this.cage.position.set(0, 0, 0);
    this.bolt.visible = false;
    this.boltGlow.visible = false;
    this.trailAge.fill(9);
    this.trail.visible = false;
    for (const sh of Object.values(this.shields)) {
      sh.a = 0;
      sh.hit = 0;
      sh.mesh.visible = false;
      sh.ring.visible = false;
    }
    this.magnetFx.ring.visible = false;
    this.magnetFx.sparks.visible = false;
    this.tornadoFx.id = null;
    this.tornadoFx.s = 0;
    this.tornadoFx.g.visible = false;
    this._windStop?.();
    this._windStop = null;
    // the second ball, the cracks, the frost and the soot: a clean cage for every match
    this._clearExtraBall();
    for (const c of this.cracks) c.mesh.visible = false;
    this._clearGlassFx();
    this._superCrackT = 0;
    // the heaps, the ball's glows, the clone's light
    this.rubble.count = 0;
    this.rubble.visible = false;
    this.rubbleSlots.clear();
    this._rubbleFrom.clear();
    for (const g of this.rubberGlow) g.visible = false;
    this._bounceVy.fill(0);
    this.tickGlow.visible = false;
    this.tickNum.visible = false;
    this.tickRing.visible = false;
    this._tickBeat = null;
    this._clearMoon();
    this.cloneFx.g.visible = false;
    if (this.active) {
      this._legend ||= legendDragonFor(this.world);
      this._legend?.preload(this.getSfx?.() || null); // her model (and her roar, once the sound is unlocked)
    } else if (this._dragonId != null) {
      this._syncDragon(null, 0);
    }
  }

  /** The engine's events of the mode (main.js handleMatchEvent). */
  handleEvent(evt) {
    if (!this.active || !evt) return;
    const w = this.world;
    const fx = w.brickFx;
    switch (evt.type) {
      case 'mayhem_glass': {
        this._glassRipple(evt.pos, evt.n, evt.speed);
        this.onSound?.('glass', evt.speed);
        // PĘKNIĘCIE: a hard hit cracks the glass (the super shot's always, and big)
        const sup = Boolean(evt.super) || this._superCrackT > 0;
        if (sup || evt.speed >= CRACK_SPEED) this._crack(evt.pos, evt.n, sup ? 1 : Math.min(0.85, 0.35 + (evt.speed - CRACK_SPEED) / 16));
        break;
      }
      case 'mayhem_giant_glass':
        // OLBRZYM threw a rival into the glass: a big crack where he hit it
        this._glassRipple(evt.pos, evt.n, 30);
        this._crack(evt.pos, evt.n, 1);
        w.cameraController?.addShake?.(0.45);
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: evt.pos.y, count: 12, fwd: 0, speed: [2, 6], up: [2, 6], palette: [[0xcfeaff, 0xffffff, 0x9fc8e8]], scale: [0.6, 1.1], life: [0.7, 1.3] });
        break;
      case 'mayhem_multiball': {
        // DWIE PIŁKI: a second ball falls from the roof
        const look = CRATE_LOOK.multiball;
        fx?._pop?.(look.label, evt.pos.x, evt.again ? 3 : 4.5, evt.pos.z, evt.team);
        if (!evt.again) {
          fx?._ring?.(evt.pos.x, evt.pos.z, 3.5, look.color, 1);
          this.onSound?.('xball_drop');
        }
        break;
      }
      case 'mayhem_xball_kick':
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: evt.pos.y, count: evt.kind === 'save' ? 10 : 7, fwd: 0, speed: [2, 7], up: [2, 6], palette: [[0xffd34a, 0xff7a1a, 0xd9102e]], scale: [0.6, 1.1], life: [0.5, 1] });
        this.onSound?.('xball_kick', Math.min(1, evt.speed / 30));
        break;
      case 'mayhem_multiball_end':
        // it burns out (time up / a goal): a puff of embers where it was
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: Math.max(0.5, evt.pos.y), count: 16, fwd: 0, speed: [2, 7], up: [3, 8], palette: [[0xffd34a, 0xff7a1a, 0xd9102e, 0x3a2a22]], scale: [0.7, 1.3], life: [0.7, 1.4] });
        fx?._ring?.(evt.pos.x, evt.pos.z, 2.2, 0xff7a1a, 0.6);
        if (evt.why !== 'kickoff') this.onSound?.('xball_gone');
        break;
      case 'mayhem_wall': {
        const side = evt.side;
        const k = Math.min(1, evt.bricks.length / 8);
        for (const i of evt.bricks) {
          const b = WALL_BRICKS[i];
          // most of a brick is driven into the net, a few chips come back onto the pitch
          fx?._burst?.({ x: side * (HL + 0.3), z: b.cz, y: b.cy, dx: side, dz: 0, fwd: 0.55, count: evt.super ? 7 : 5, speed: [3, 9], up: [1.5, 7], palette: WALL_BURST[evt.team], scale: [1.1, 1.9], life: [1.1, 1.9] });
          fx?._burst?.({ x: side * (HL - 0.4), z: b.cz, y: b.cy, dx: -side, dz: 0, fwd: 0.6, count: 2, speed: [3, 8], up: [2, 6], palette: WALL_BURST[evt.team], scale: [0.8, 1.3], life: [0.9, 1.5] });
        }
        if (evt.bricks.length) {
          fx?._ring?.(side * (HL - 0.8), evt.pos.z, evt.super ? 5 : 1.6 + 2 * k, evt.super ? 0xffc400 : 0xf4f5f7, evt.super ? 1 : 0.5);
          w.cameraController?.addShake?.(evt.super ? 0.55 : 0.1 + 0.2 * k);
          if (evt.super) w.postfx?.pulse?.('hit', 0.5);
          if (evt.super) fx?._pop?.('BUM!', evt.pos.x, evt.pos.y + 1.6, evt.pos.z, evt.by || 'red');
        }
        this.onSound?.(evt.bricks.length ? 'wall' : 'wall_thud', k, evt.super);
        break;
      }
      case 'mayhem_rebuild': {
        const wall = this.walls[evt.team];
        for (const i of evt.bricks) {
          wall.scale[i] = 0;
          wall.delay[i] = WALL_BRICKS[i].row * 0.07 + Math.random() * 0.08;
        }
        wall.moving = true;
        this.onSound?.('rebuild');
        break;
      }
      case 'mayhem_pickup': {
        const look = CRATE_LOOK[evt.kind] || CRATE_LOOK.bomb;
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 0.6, count: 20, fwd: 0, speed: [3, 9], up: [4, 10], palette: [[look.color, look.color, 0xffffff]], scale: [0.9, 1.5], life: [0.9, 1.5] });
        fx?._ring?.(evt.pos.x, evt.pos.z, 3.2, look.color, 1);
        if (evt.kind !== 'mystery') fx?._pop?.(look.label, evt.pos.x, 2.6, evt.pos.z, evt.team); // (the „?” has its card)
        this.onSound?.('pickup', evt.kind);
        break;
      }
      case 'mayhem_mystery': {
        const color = TONE_COLOR[evt.tone] || TONE_COLOR.both;
        this._mystShow = { kind: evt.kind, playerId: evt.playerId, t: MYSTERY_CARD_SEC };
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 1.8, count: 22, fwd: 0, speed: [3, 8], up: [3, 9], palette: [[color, color, 0xffffff]], scale: [0.8, 1.4], life: [0.8, 1.4] });
        fx?._ring?.(evt.pos.x, evt.pos.z, 3.4, color, 1);
        if (evt.kind === 'boom') {
          fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 0.8, count: 30, fwd: 0, speed: [5, 14], up: [4, 12], palette: [[0xffb21e, 0xff3b4e, 0x444450]], scale: [0.9, 1.7], life: [0.8, 1.5] });
          this.onSound?.('blast');
        } else if (evt.kind === 'blackout') this.onSound?.('lights_out');
        else this.onSound?.(evt.tone === 'bad' ? 'mystery_bad' : 'pickup', evt.kind);
        break;
      }
      case 'mayhem_bigsave':
        fx?._ring?.(evt.pos.x, evt.pos.z, 2.6, 0xffffff, 0.8);
        w.cameraController?.addShake?.(0.25);
        this.onSound?.('shield', 1);
        break;
      case 'mayhem_crate':
        // GRZYBEK: everybody should see it coming
        if (evt.kind === 'mushroom') {
          fx?._pop?.(t('GRZYBEK!'), evt.pos.x, 5, evt.pos.z, 'red');
          this.onSound?.('pickup');
        }
        break;
      case 'mayhem_giant': {
        // OLBRZYM: he grows (playerMesh.js), the turf jumps round him
        fx?.slam?.(evt.pos.x, evt.pos.z, 0.8);
        fx?._ring?.(evt.pos.x, evt.pos.z, 5, CRATE_LOOK.mushroom.color, 1);
        w.cameraController?.addShake?.(0.6);
        w.postfx?.pulse?.('hit', 0.5);
        w.triggerCrowdExcitement?.(0.8);
        this.onSound?.('land');
        break;
      }
      case 'mayhem_giant_end':
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 1.6, count: 14, fwd: 0, speed: [2, 6], up: [2, 6], palette: [[CRATE_LOOK.mushroom.color, 0xffffff]], scale: [0.7, 1.2], life: [0.7, 1.2] });
        break;
      case 'mayhem_crate_gone':
        fx?._ring?.(evt.pos.x, evt.pos.z, 1.6, 0x9aa3b5, 0);
        break;
      case 'mayhem_dragon':
        this.onSound?.('dragon');
        break;
      case 'mayhem_dragon_land':
        // the stadium shakes: a long camera quake, the glass rattles, turf thrown up all round her, the stands jump
        this._quake = this._quakeDur = QUAKE_SEC;
        fx?.slam?.(evt.pos.x, evt.pos.z, 1);
        fx?._ring?.(evt.pos.x, evt.pos.z, 8, 0xf4f5f7, 0.6);
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 0.3, count: 30, fwd: 0, speed: [5, 14], up: [5, 13], palette: [[0x2a8a3a, 0x1f6b2c, 0x3aa34b, 0xf4f5f7]], scale: [0.8, 1.5], life: [1, 1.9] });
        w.cameraController?.addShake?.(1.1);
        w.triggerCrowdExcitement?.(1);
        w.postfx?.pulse?.('hit', 0.7);
        this.onSound?.('land');
        break;
      case 'mayhem_fire':
        // her fire near the glass: soot and steam on it
        if (evt.zone && Math.min(HL - Math.abs(evt.zone.x), HW - Math.abs(evt.zone.z)) < evt.zone.r + 3) this._smear(evt.zone.x, evt.zone.z, 0.75, 1);
        this._fireFrom = { x: evt.pos.x, z: evt.pos.z };
        this.onSound?.('fire');
        break;
      case 'mayhem_knock': {
        const pal = evt.team === 'blue' ? [[0x0340a8, 0x267dff, 0xf4f5f7]] : [[0xd9102e, 0xf4f5f7, 0x0a3c9c]];
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 0.9, count: evt.cause === 'super' ? 16 : 10, fwd: 0, speed: [3, 8], up: [4, 9], palette: pal, scale: [0.8, 1.3], life: [0.9, 1.5] });
        w.triggerPlayerExpression?.(evt.playerId, 'wince', 1.3);
        this.onSound?.('knock');
        break;
      }
      case 'mayhem_storm':
        // the sky flickers before it strikes
        this._rumble = 1;
        this.onSound?.('rumble');
        break;
      case 'mayhem_bolt':
        this._strike(evt.pos);
        fx?.slam?.(evt.pos.x, evt.pos.z, 1);
        fx?._ring?.(evt.pos.x, evt.pos.z, 7, 0xbfe3ff, 1);
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 0.3, count: 26, fwd: 0, speed: [4, 13], up: [6, 15], palette: [[0xbfe3ff, 0xffffff, 0x2a8a3a, 0x1f6b2c]], scale: [0.8, 1.4], life: [1, 1.8] });
        w.cameraController?.addShake?.(1);
        if (!this._calm) w.postfx?.pulse?.('flash', 0.9);
        this.onSound?.('thunder');
        break;
      case 'mayhem_shield':
        this._shieldHit(evt);
        break;
      case 'mayhem_magnet_grab':
        fx?._ring?.(evt.pos.x, evt.pos.z, 1.8, MAGNET_COLOR, 0.4);
        this.onSound?.('magnet');
        break;
      case 'mayhem_quake_warn':
        w.cameraController?.addShake?.(0.25);
        this.onSound?.('rumble');
        break;
      case 'mayhem_quake': {
        // the ground shakes: a long quake, the glass rattles, the stands jump
        this._quake = this._quakeDur = evt.dur || 2.6;
        for (let i = 0; i < 5; i++) fx?.slam?.((Math.random() * 2 - 1) * (HL - 8), (Math.random() * 2 - 1) * (HW - 4), 0.7);
        w.triggerCrowdExcitement?.(0.9);
        w.postfx?.pulse?.('hit', 0.5);
        this.onSound?.('quake', evt.dur || 2.6);
        break;
      }
      case 'mayhem_quake_jolt':
        for (let i = 0; i < 6; i++) {
          const x = (Math.random() * 2 - 1) * (HL - 6);
          const z = (Math.random() * 2 - 1) * (HW - 3);
          fx?._burst?.({ x, z, y: 0.2, count: 6, fwd: 0, speed: [2, 6], up: [4, 9], palette: [[0x2a8a3a, 0x1f6b2c, 0x3aa34b, 0x6b5a3e]], scale: [0.7, 1.2], life: [0.8, 1.4] });
        }
        w.cameraController?.addShake?.(0.7);
        this.onSound?.('jolt');
        break;
      case 'mayhem_tornado':
        this._windStop?.();
        this._windStop = this.onSound?.('tornado', M.TORNADO_IN_SEC + M.TORNADO_SEC + M.TORNADO_OUT_SEC) || null;
        break;
      case 'mayhem_tornado_catch':
        fx?._ring?.(evt.pos.x, evt.pos.z, 2.5, 0xe3e9f2, 0.3);
        break;
      case 'mayhem_tornado_fling':
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: evt.pos.y, count: 12, fwd: 0, speed: [4, 10], up: [1, 5], palette: [[0x2a8a3a, 0x6b5a3e, 0xe3e9f2]], scale: [0.7, 1.2], life: [0.8, 1.4] });
        this.onSound?.('fling');
        break;
      case 'mayhem_finale': {
        // the last half minute: both walls start to crumble
        const b = this._ballPos || { x: 0, z: 0 };
        fx?._pop?.(t('OSTATNIE 30 SEKUND!'), b.x, 5, b.z, 'red');
        this._quake = this._quakeDur = 0.9;
        w.triggerCrowdExcitement?.(1);
        w.postfx?.pulse?.('hit', 0.4);
        this.onSound?.('finale');
        break;
      }
      case 'mayhem_rubble':
        // GRUZ: the bricks of the heap come out of the wall here
        this._rubbleFrom.set(evt.id, evt.from);
        if (this._rubbleFrom.size > 24) this._rubbleFrom.delete(this._rubbleFrom.keys().next().value);
        break;
      case 'mayhem_rubble_hit': {
        const heap = this.rubbleSlots.get(evt.id);
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 0.3, count: 5, fwd: 0, speed: [2, 5], up: [2, 6], palette: WALL_BURST[heap?.team || 'red'], scale: [0.5, 0.9], life: [0.6, 1.1] });
        this.onSound?.('rubble_hit', Math.min(1, (evt.speed || 0) / 22));
        break;
      }
      case 'mayhem_swap': {
        // ZAMIANA MURÓW: what a goal gets pops in course by course, what it loses flies off
        const look = CRATE_LOOK.swap;
        for (const team of ['red', 'blue']) {
          const wall = this.walls[team];
          const side = Math.sign(ownGoalX(team)) || 1;
          for (const i of evt.got?.[team] || []) {
            wall.scale[i] = 0;
            wall.delay[i] = 0.2 + WALL_BRICKS[i].row * 0.06 + Math.random() * 0.1;
          }
          const lost = evt.lost?.[team] || [];
          const step = Math.max(1, Math.ceil(lost.length / 14)); // (a few of them: the rest just go)
          for (let k = 0; k < lost.length; k += step) {
            const b = WALL_BRICKS[lost[k]];
            fx?._burst?.({ x: side * (HL - 0.3), z: b.cz, y: b.cy, dx: -side, dz: 0, fwd: 0.4, count: 3, speed: [2, 7], up: [3, 8], palette: WALL_BURST[team], scale: [0.9, 1.5], life: [0.9, 1.5] });
          }
          wall.moving = true;
          fx?._ring?.(side * (HL - 0.8), 0, 7, look.color, 1);
          fx?._pop?.(t('ZAMIANA!'), side * (HL - 3), 4.2, 0, team);
        }
        w.cameraController?.addShake?.(0.5);
        w.postfx?.pulse?.('hit', 0.45);
        w.triggerCrowdExcitement?.(0.8);
        this.onSound?.('swap');
        break;
      }
      case 'mayhem_moon_end': {
        // KSIĘŻYCOWA KLATKA: gravity is back: a ring where the ball is, a soft fall of the note
        if (evt.pos) fx?._ring?.(evt.pos.x, evt.pos.z, 2.4, MOON_COLOR, 0);
        this.onSound?.('moon_end');
        break;
      }
      case 'mayhem_rubber_end': {
        const b = this._ballPos || { x: 0, z: 0 };
        fx?._ring?.(b.x, b.z, 1.6, RUBBER_COLOR, 0);
        break;
      }
      case 'mayhem_blast': {
        // TYKAJĄCA PIŁKA went off
        const { x, z } = evt.pos;
        fx?.slam?.(x, z, 0.9);
        fx?._ring?.(x, z, M.TICK_BLAST_R * 2, TICK_COLOR, 1);
        fx?._ring?.(x, z, 4, 0xffc400, 0.6);
        fx?._burst?.({ x, z, y: 0.6, count: 34, fwd: 0, speed: [5, 15], up: [5, 14], palette: [[TICK_COLOR, 0xffc400, 0x30343f, 0xffffff]], scale: [0.8, 1.5], life: [1, 1.8] });
        fx?._pop?.('BUM!', x, 3.6, z, evt.team || 'red');
        w.cameraController?.addShake?.(0.95);
        if (!this._calm) w.postfx?.pulse?.('flash', 0.6);
        w.postfx?.pulse?.('hit', 0.6);
        w.triggerCrowdExcitement?.(1);
        this.onSound?.('blast');
        break;
      }
      case 'mayhem_clone':
        fx?._ring?.(evt.pos.x, evt.pos.z, 3, CLONE_COLOR, 1);
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 1.2, count: 16, fwd: 0, speed: [2, 6], up: [3, 8], palette: [[CLONE_COLOR, 0xffffff, 0x9af1ff]], scale: [0.6, 1.1], life: [0.7, 1.3] });
        this.onSound?.('clone');
        break;
      case 'mayhem_clone_end':
        fx?._burst?.({ x: evt.pos.x, z: evt.pos.z, y: 1.2, count: 18, fwd: 0, speed: [2, 6], up: [2, 7], palette: [[CLONE_COLOR, 0xffffff, 0x9af1ff]], scale: [0.6, 1.1], life: [0.6, 1.1] });
        fx?._ring?.(evt.pos.x, evt.pos.z, 2, CLONE_COLOR, 0);
        this.onSound?.('clone_end');
        break;
      case 'mayhem_super':
        this._superCrackT = M.SUPER_SEC; // (a pane it hits on its way cracks big)
        fx?._ring?.(evt.pos.x, evt.pos.z, 4, 0xffc400, 1);
        w.cameraController?.addShake?.(0.5);
        w.postfx?.pulse?.('hit', 0.4);
        this.onSound?.('super');
        break;
      default:
    }
  }

  /** Every frame of a ROZWAŁKA match, before world.syncState. dt 0 while the match is paused. */
  update(state, dt) {
    const m = state?.mayhem;
    if (!this.active || !m) return;
    this.time += dt;
    this._layoutWall('red', m.walls.red, dt);
    this._layoutWall('blue', m.walls.blue, dt);
    this._syncCrates(m.crates || []);
    this._syncScorch(m.zones || []);
    this._syncDragon(m.dragon, dt);
    this._syncTrail(Boolean(m.superBall), state.ball, dt);
    this._syncShields(m, state.players || [], dt);
    this._syncMagnet(m, state);
    this._syncTornado(m.tornado, dt);
    this._syncExtraBall(m.extraBall, dt);
    this._syncRubble(m.rubble || []);
    this._syncBallFx(m, state, dt);
    this._syncMoon(m, state, dt);
    this._syncClone(m, state);
    this._syncMystery(m, state, dt);
    this._syncCracks(dt);
    this._syncGlassFx(m, dt);
    if (this._superCrackT > 0) this._superCrackT = Math.max(0, this._superCrackT - dt);
    if (state.ball?.pos) this._ballPos = state.ball.pos;
    // lightning lights the dimmed stadium up for a moment
    this._syncQuake(dt);
    const lit = this._syncBolt(dt);
    const renderer = this.world.renderer;
    // AWARIA PRĄDU: the floodlights go out, flicker and come back
    const out = m.mystery?.blackout || 0;
    const dark = out > 0 ? 1 - (1 - BLACKOUT_DARK) * smooth(0, 0.6, out) * (out < 0.9 && Math.sin(this.time * 40) > 0.3 ? 0.35 : 1) : 1;
    if (renderer && this._exposure != null) renderer.toneMappingExposure = this._exposure * DIM_EXPOSURE * this._syncFinale(m, state) * (1 + 1.5 * lit) * dark;
    // ripples on the glass
    for (const r of this.ripples) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const u = r.t / 0.42;
      if (u >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(0.5 + (1.4 + 1.6 * r.k) * u);
      r.mesh.material.opacity = (0.25 + 0.5 * r.k) * (1 - u) * (1 - u);
    }
    // the frozen side stands in ice
    let n = 0;
    for (const team of ['red', 'blue']) {
      if (!(m.frost?.[team] > 0)) continue;
      for (const p of state.players || []) {
        if (p.team !== team || p.sentOff || p.hidden || n >= this.ice.length) continue;
        const ice = this.ice[n++];
        ice.position.set(p.pos.x, 0, p.pos.z);
        ice.scale.y = Math.min(1, 0.3 + (M.FROST_SEC - m.frost[team]) * 6) * smooth(0, 0.25, m.frost[team]);
        ice.visible = true;
      }
    }
    for (; n < this.ice.length; n++) this.ice[n].visible = false;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const o of this.owned) o.dispose?.();
    for (const w of Object.values(this.walls)) w.mesh.dispose?.();
    for (const z of this.zones) z.mesh.dispose?.();
    this.rubble.dispose?.();
  }
}
