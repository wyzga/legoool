// Key art scenes, staged in camera-relative coordinates and turned into stage configs (world
// coordinates) for stage_lib.js. buildScene(name, opt): wide (loading screen 16:9), mobile (4:5),
// square (cover), poster (promo key visual: Rodado celebrating a hyper shot goal).
// opt (numbers): w, h, fov, ax / ay (look-at offset), seed (brick / spark layout), hx / hz / bx, ...
let opt = {};
const num = (k, d) => (opt[k] != null ? +opt[k] : d);

function rig(origin, headingDeg) {
  const h = (headingDeg * Math.PI) / 180;
  const f = [Math.sin(h), Math.cos(h)]; // forward on the ground (x, z)
  const r = [-f[1], f[0]]; // screen right
  const P = (x, y, z) => [+(origin[0] + r[0] * x + f[0] * z).toFixed(3), +y.toFixed(3), +(origin[1] + r[1] * x + f[1] * z).toFixed(3)];
  const G = (x, z) => { const p = P(x, 0, z); return [p[0], p[2]]; };
  // facing in the camera frame: (right, forward) components -> yaw (deg from +Z toward +X)
  const Y = (fx, fz) => {
    const wx = r[0] * fx + f[0] * fz;
    const wz = r[1] * fx + f[1] * fz;
    return +((Math.atan2(wx, wz) * 180) / Math.PI).toFixed(1);
  };
  return { P, G, Y };
}
function dirOf(a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(...d);
  return d.map((x) => +(x / l).toFixed(3));
}

const KICK = { legR: -1.6, legL: 0.3, armL: 0.6, sprL: 0.85, armR: -1.3, sprR: -0.75, twist: -0.42, pitch: 0.2, lift: 0.14 };
const VOLLEY = { legR: -2.15, legL: 0.55, armL: 0.95, sprL: 1.15, armR: -1.7, sprR: -1.05, twist: -0.5, pitch: -0.32, roll: -0.18, lift: 1.05 };
const RUN_A = { legL: 0.75, legR: -0.7, armL: -0.75, armR: 0.7, sprL: 0.2, sprR: -0.2, pitch: 0.18, lift: 0.08 };
const RUN_B = { legL: -0.7, legR: 0.75, armL: 0.7, armR: -0.75, sprL: 0.2, sprR: -0.2, pitch: 0.18, lift: 0.08 };
const CHEER = { armL: -2.7, armR: -2.7, sprL: 0.45, sprR: -0.45, legL: 0.25, legR: -0.35, lift: 0.25, pitch: -0.08 };
const JUMP = { armL: -2.9, armR: -2.5, sprL: 0.55, sprR: -0.35, legL: 0.5, legR: -0.6, lift: 0.85, pitch: -0.12 };
const LUNGE = { legR: -1.1, legL: 0.6, armL: -0.9, sprL: 0.7, armR: 0.5, sprR: -0.7, pitch: 0.35, twist: 0.2, lift: 0.02 };
const GK_DIVE = { armL: -2.8, armR: -2.6, sprL: 0.35, sprR: -0.2, legL: 0.3, legR: -0.4, roll: 1.05, lift: 1.0, pitch: 0.1 };

const scenes = {
  // loading screen 16:9: Rodado on the right, ball + bricks centre, team behind; the logo overlay sits on the left
  wide() {
    const { P, G, Y } = rig([-7, -7], 46);
    const kickAt = P(1.1, 0.55, 7.0);
    const ballAt = P(-0.9, 2.5, 9.6);
    const head = P(2.3, 2.0, 7.3);
    const clear = [{ p: P(-4.6, 2.0, 15), r: 1.6 }, { p: P(-1.6, 1.8, 17), r: 1.4 }];
    return {
      name: opt.name || 'wide', w: num('w', 1920), h: num('h', 1080), seed: num('seed', 11),
      camera: { pos: P(0, 0.9, 0), at: P(num('ax', -1.1), num('ay', 3.0), 10), fov: num('fov', 40) },
      actors: [
        { slug: 'rodado', team: 'red', pos: G(2.3, 7.3), yaw: Y(-0.95, -0.3), pose: { ...KICK, head: 0.5 }, expr: 'grin' },
        { slug: 'duarte', team: 'red', pos: G(-1.6, 17), yaw: Y(-0.9, 0.2), pose: RUN_A },
        { slug: 'igbekeme', team: 'red', pos: G(-10.5, 19.5), yaw: Y(-0.3, -0.9), pose: CHEER },
        { slug: 'bozic', team: 'blue', pos: G(-4.6, 15), yaw: Y(0.75, -0.6), pose: LUNGE },
        { slug: 'carbo', team: 'blue', pos: G(5.2, 18), yaw: Y(-0.6, -0.7), pose: RUN_B },
        { slug: 'lubik', team: 'blue', gk: true, pos: G(-12, 26), yaw: Y(0.9, -0.3), pose: GK_DIVE },
      ],
      ball: { pos: ballAt, trail: [P(0.2, 1.4, 8.1), kickAt], aura: 1.1, trailWidth: 0.9, trailIntensity: 0.85 },
      bricks: [
        { center: P(0.5, 0.9, 7.7), dir: dirOf(kickAt, P(-1.2, 3.3, 9.6)), len: 4.2, spread: 3.0, count: 64, size: 0.16, avoid: [...clear, { p: head, r: 1.15 }, { p: P(1.5, 0.9, 6.9), r: 0.75 }, { p: ballAt, r: 0.9 }, { p: P(-4.6, 2.0, 15), r: 1.3 }] },
        { center: P(-1.4, 3.7, 11.5), dir: dirOf(kickAt, ballAt), len: 1.5, spread: 2.6, count: 9, size: 0.22, avoid: [...clear, { p: ballAt, r: 1.2 }] },
        { center: P(0.3, 0.2, 8.4), dir: [0, 1, 0], len: 0.25, spread: 3.2, count: 10, size: 0.12, avoid: [...clear, { p: P(1.5, 0.6, 6.9), r: 0.8 }] },
      ],
      sparks: [
        { center: kickAt, dir: dirOf(kickAt, ballAt), len: 3.6, spread: 1.4, count: 90, size: 0.22 },
        { center: ballAt, dir: [0, 1, 0], len: 0.6, spread: 1.5, count: 30, size: 0.18 },
      ],
      lights: [
        { type: 'point', color: 0xffe2c0, intensity: num('key', 14), distance: 9, pos: P(0.2, 3.8, 4.4) },
        { type: 'point', color: 0x6d98ff, intensity: num('rim', 10), distance: 7, pos: P(4.2, 3.0, 9.4) },
        { type: 'point', color: 0xff3048, intensity: num('fx', 8), distance: 6, pos: P(-0.2, 1.6, 8.4) },
      ],
    };
  },
};
scenes.mobile = () => {
  const c = scenes.wide();
  return { ...c, name: opt.name || 'mobile', w: num('w', 1080), h: num('h', 1350) };
};

// Promo key visual: Rodado celebrating mid-air right after a hyper shot, the Wisła energy trail
// sweeping from his boot into the top corner behind him; team rushing in, rivals beaten
scenes.poster = () => {
  const { P, G, Y } = rig([num('ox', 5), 0], num('hd', 90));
  const hx = num('hx', 0);
  const hz = num('hz', 6.4);
  const goalZ = 24.6; // goal line in front of the camera (x = 30)
  const net = P(hx + 2.7, 2.05, goalZ + 0.5);
  const head = P(hx, 3.4, hz);
  const clear = [{ p: head, r: 1.3 }, { p: P(hx, 2.2, hz), r: 1.0 }, { p: [num('ox', 5), 0.6, 0], r: 4.0 }];
  const helixC = P(hx, 0.3, hz);
  const trail = [net, P(hx + 0.6, 4.2, goalZ - 4.5), P(hx - 3.6, 5.4, hz + 9), P(hx - 4.4, 3.4, hz + 4), P(hx - 2.6, 1.5, hz + 1.2), P(hx - 0.9, 0.6, hz + 0.4)];
  return {
    name: opt.name || 'poster', w: num('w', 1920), h: num('h', 1080), seed: num('seed', 5),
    camera: { pos: P(num('cx', 0), num('cy', 0.55), 0), at: P(num('ax', 0), num('ay', 3.4), 10), fov: num('fov', 46) },
    actors: [
      { slug: 'rodado', team: 'red', pos: G(hx, hz), yaw: Y(0.12, -1), pose: { armR: -2.95, sprR: -0.25, armL: -0.5, sprL: 1.05, legL: 0.65, legR: -0.35, lift: num('lift', 1.15), pitch: -0.1, roll: 0.06, head: 0 }, expr: 'cheer' },
      // team rushing in (left) and beaten rivals (right / keeper in the goal)
      { slug: 'duarte', team: 'red', pos: G(hx - 2.9, hz + 9.5), yaw: Y(0.45, -0.9), pose: JUMP, expr: 'cheer' },
      { slug: 'igbekeme', team: 'red', pos: G(hx - 6.4, hz + 12), yaw: Y(0.5, -0.85), pose: { ...RUN_A, armL: -2.6, sprL: 0.5 }, expr: 'cheer' },
      { slug: 'bozic', team: 'blue', pos: G(hx + num('bx', 2.9), hz + 9.5), yaw: Y(-0.35, 0.95), pose: { armL: -2.92, armR: -2.92, sprL: -0.34, sprR: 0.34, legL: 0.2, legR: -0.2 } },
      { slug: 'carbo', team: 'blue', pos: G(hx - 7.5, hz + 13.5), yaw: Y(0.5, 0.85), pose: RUN_B },
      { slug: 'lubik', team: 'blue', gk: true, pos: G(hx - 0.6, goalZ - 1.2), yaw: Y(0, -1), pose: { ...GK_DIVE, roll: -1.05, lift: 1.1 } },
    ],
    ball: { pos: net, aura: 1.3 },
    trails: [{ pts: trail, width: num('tw', 1.15), intensity: 1 }],
    bricks: [
      { center: P(hx - 1.6, 0.6, hz + 1.0), dir: dirOf(P(hx, 0, hz), P(hx - 4.5, 4.0, hz + 4)), len: 5.0, spread: 4.2, count: 32, size: 0.17, avoid: [...clear, { p: P(hx - 4.4, 2.0, hz + 6.5), r: 1.6 }] },
      { center: P(hx - 0.5, 0.15, hz + 1), dir: [0, 1, 0], len: 0.3, spread: 3.0, count: 10, size: 0.13, avoid: clear },
      { center: net, dir: [0, 1, 0], len: 1.4, spread: 2.6, count: 26, size: 0.2, avoid: [{ p: net, r: 0.6 }] },
    ],
    sparks: [
      { center: helixC, helix: { r: 1.9, h: 4.2, turns: 2.3 }, count: 170, size: 0.2, colors: ['#ffd76a', '#ffffff', '#ff3a52', '#6fa8ff'] },
      { center: net, dir: [0, 1, 0], len: 1.2, spread: 2.4, count: 60, size: 0.3 },
    ],
    lights: [
      { type: 'point', color: 0xffe6c8, intensity: num('key', 12), distance: 10, pos: P(hx - 1.5, 4.6, hz - 3.6) },
      { type: 'point', color: 0x5d8cff, intensity: num('rim', 40), distance: 7, pos: P(hx + 2.4, 4.4, hz + 1.8) },
      { type: 'point', color: 0xff2a40, intensity: num('rimr', 34), distance: 7, pos: P(hx - 2.4, 3.0, hz + 1.8) },
    ],
  };
};
scenes.square = () => {
  const c = scenes.wide();
  return { ...c, name: opt.name || 'square', w: num('w', 1080), h: num('h', 1080) };
};


export function buildScene(name, o = {}) {
  opt = o;
  if (!scenes[name]) throw new Error(`unknown scene ${name}`);
  return scenes[name]();
}
