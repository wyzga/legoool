import * as T from 'three';
import { market } from './market.js';
import { atmosphere } from './atmosphere.js';
import { supporters } from './supporters.js';
import { clothHall, hallPoint, hallYaw } from './clothHall.js';
import { initPerfTier } from '../perfTier.js';

// Seconds, pan and elevation from the Cloth Hall balcony (degrees).
const dusk = [
  [0, 0, 3.8],
  [1, 0.55, 2],
  [2, 2.4, -1.2],
  [3, 4.7, -5.7],
  [4, 6.6, -9.6],
  [5, 8.9, -13.1],
  [6, 13, -15],
  [7, 19, -16.3],
  [8, 26, -16.8],
  [9, 32, -17.4],
  [10, 39, -17.55],
  [11, 46, -17.9],
  [12, 51.3, -17.9],
  [13, 59, -17.9],
  [14, 68, -17.4],
  [15, 77, -17.6],
  [16, 85, -17.6],
  [17, 90, -17.5],
  [17.6, 90.2, -17.6],
  [18, 87.6, -18],
  [19, 80.8, -19],
  [20, 70.2, -20.3],
  [21, 61.1, -21.6],
  [22, 52.4, -22.1],
  [23, 42.4, -21.9],
  [24, 28.7, -19],
  [25, 16.2, -13.7],
  [26, 5, -6.8],
  [27, -3, -1.4],
  [28, -5.3, 1.9],
  [29, -5.6, 4.9],
  [29.78, -5.5, 6.4],
];
// The second recording sweeps across the square several times. At the
// second chorus the operator turns past the arch towards the balcony.
const afterDark = [
  [0, 3.8, -7.2],
  [1, 3.4, -7.6],
  [2, 4.7, -8.5],
  [3, 7, -9.6],
  [4, 12.5, -9.4],
  [5, 23.1, -9.5],
  [6, 41.5, -9.2],
  [7, 53.8, -9.7],
  [8, 64.7, -9.5],
  [9, 73.6, -9.6],
  [10, 79.7, -7.4],
  [11, 82.6, -6.8],
  [12, 81.4, -6],
  [13, 78.8, -6.3],
  [14, 74, -7.6],
  [15, 59.7, -8.6],
  [16, 38.2, -8.2],
  [17, 25.9, -6.5],
  [18, 25.2, -6.6],
  [19, 24.3, -7.8],
  [20, 19.5, -8.6],
  [21, 13.4, -9.8],
  [22, 6, -9.2],
  [23, 3.2, -8.9],
  [24, 2.1, -7.7],
  [25, 3.2, -7.8],
  [26, 5, -8.2],
  [27, 10.2, -8.5],
  [28, 21, -10.9],
  [29, 36.3, -12.5],
  [30, 50, -13.1],
  [31, 59.3, -12.7],
  [32, 58.4, -12],
  [33, 43.6, -10.7],
  [34, 30, -10.5],
  [35, 21.2, -10.7],
  [36, 9.7, -11.2],
  [37, 1.3, -11.9],
  [38, -10.8, -10.4],
  [39, -20.3, -6.8],
  [40, -23.4, -3.3],
  [41, -20, -3.9],
  [42, -12.7, -6.4],
  [43, 0.8, -9.3],
  [44, 15, -11.2],
  [45, 34.3, -11.3],
  [46, 56.5, -11],
  [47, 73.7, -10.5],
  [48, 84.6, -8.7],
  [49, 87.6, -7.1],
  [50, 86.4, -6.8],
  [51, 82.3, -7.3],
  [52, 68.1, -8.3],
  [53, 48, -10.2],
  [54, 31, -10.4],
  [55, 20, -9.9],
  [56, 15.1, -9.5],
  [57, 8.7, -9.9],
  [58, 1.8, -10.1],
  [59, 2.5, -10],
  [60, 5.2, -9.3],
  [61, 22.9, -8.9],
  [62, 38.6, -9.5],
  [63, 56.5, -10.3],
  [64, 66, -10.6],
  [65, 74.9, -11.4],
  [66, 79.2, -11.9],
  [67, 78.6, -12.1],
  [67.82, 76.8, -12.8],
];

function panorama(camera, t, angles, path) {
  const i = Math.min(
    angles.length - 2,
    angles.findLastIndex(([sec]) => t >= sec),
  );
  const f = (t - angles[i][0]) / (angles[i + 1][0] - angles[i][0]);
  const { y, z } = path.getPoint((i + f) / (angles.length - 1));
  const rad = Math.PI / 180;
  camera.position.set(0.13 * Math.sin(0.82 * t), 8.55 + 0.05 * Math.sin(t * 1.73), 0);
  camera.rotation.set(
    (z + 0.07 * Math.sin(t * 4.18)) * rad,
    -(y + 0.08 * Math.sin(t * 3.1)) * rad,
    (0.41 * Math.sin(t * 1.22) + 0.1 * Math.sin(t * 3.45)) * rad,
    'YXZ',
  );
}

// WB83RSc-ZUA is 84.78 s ahead of the uninterrupted uvAdw80ekcI soundtrack.
// Reference seconds, pan relative to the arcade, elevation, handheld roll.
const inserts = [
  [
    [94.2, 20, 29, 1],
    [94.9, 3, 31, -2],
    [95.6, -23, 24, -4],
    [96.1, -35, 14, -2],
    [96.6, -40, 11, 1],
    [97.35, -37, 14, 3],
    [97.95, -25, 21, 1],
    [98.6, -5, 29, -2],
    [99.35, 3, 30, -1],
    [100.8, 24, 28, 1],
    [102.2, 28, 28, 2],
  ],
  [
    [111.8, 23, 28, 1],
    [112.7, 11, 29, -1],
    [113.75, -9, 28, -3],
    [114.7, -29, 18, -4],
    [115.6, -42, 12, 0],
    [116.6, -45, 13, 3],
    [117.5, -31, 18, 2],
    [118.7, -4, 29, 0],
  ],
  [
    [121.75, 29, 29, 2],
    [123.6, 32, 27, 1],
    [125.3, 23, 29, 0],
    [127.7, 18, 29, -2],
    [129.3, 22, 28, 1],
  ],
  [
    [139.55, 24, 28, 2],
    [141.15, 34, 24, 3],
    [142.45, 22, 22, 0],
    [143.35, -5, 18, -4],
    [144.4, -36, 12, -1],
    [145.85, -55, 9, 2],
    [147.4, -83, 7, 4],
    [148.6, -89, 8, 1],
  ],
].map((keys) => ({
  keys,
  path: new T.CatmullRomCurve3(
    keys.map(([, ...angles]) => new T.Vector3(...angles)),
    false,
    'catmullrom',
  ),
}));

function streetCamera(camera, t) {
  const ref = t + 84.78;
  const shot = inserts.find(({ keys }) => ref >= keys[0][0] && ref < keys.at(-1)[0]);
  if (!shot) return false;
  const { keys, path } = shot;
  const i = keys.findLastIndex(([sec]) => sec <= ref);
  const u = (ref - keys[i][0]) / (keys[i + 1][0] - keys[i][0]);
  const { x, y, z } = path.getPoint((i + u) / (keys.length - 1));
  const rad = Math.PI / 180;
  camera.position.copy(hallPoint(3.8 + 0.13 * Math.sin(t * 1.8), 2.22 + 0.045 * Math.sin(t * 4.9), 11.8));
  camera.rotation.set(
    (y + 0.37 * Math.sin(4.5 * t)) * rad,
    hallYaw + (x + 0.42 * Math.sin(3.1 * t)) * rad,
    (z + 0.38 * Math.sin(5.3 * t)) * rad,
    'YXZ',
  );
  return true;
}

export async function createRynek(width, height, manifest, night, interactive = false) {
  const angles = night ? afterDark : dusk;
  const path = new T.CatmullRomCurve3(
    angles.map((v) => new T.Vector3(...v)),
    false,
    'catmullrom',
  );
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const tier = interactive ? initPerfTier(renderer.getContext()) : null;
  const scene = new T.Scene();
  scene.userData.low = tier?.lowEnd;
  const camera = new T.PerspectiveCamera(43, width / height, 0.16, 280);
  function resize(w, h) {
    const budget = tier?.lowEnd ? 720000 : 2073600;
    const scale = interactive ? Math.min(devicePixelRatio, tier.maxPixelRatio, Math.sqrt(budget / (w * h))) : 1;
    renderer.setSize(Math.round(w * scale), Math.round(h * scale), !interactive);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize(width, height);
  const balconyView = market(scene, night);
  const hall = night && clothHall(scene);
  const lights = atmosphere(scene, night);
  const crowd = await supporters(scene, manifest, night);
  function draw(t, manual = false) {
    t = T.MathUtils.clamp(t, 0, angles.at(-1)[0]);
    if (!manual) {
      const street = night && streetCamera(camera, t);
      if (!street) panorama(camera, t, angles, path);
      if (camera.userData.street !== street) {
        camera.userData.street = street;
        camera.zoom = street ? 0.85 : 1;
        camera.updateProjectionMatrix();
      }
    }
    balconyView.visible = !camera.userData.street;
    if (hall) hall(t, camera.userData.street);
    camera.updateMatrixWorld();
    lights(t, camera.userData.street);
    crowd(t, camera);
    renderer.render(scene, camera);
    return renderer.domElement;
  }
  function dispose() {
    renderer.domElement.remove();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return { canvas: renderer.domElement, camera, draw, resize, dispose };
}

// Keep the fixed-size offline render independent of device quality settings.
export async function makeRynek(width, height, manifest, night = false) {
  return (await createRynek(width, height, manifest, night)).draw;
}
