// LEGENDA — the third super shot of a side in a match: the shooter becomes Kazimierz Kmiecik.
//
//   dragon (DRAGON_SEC real, before everything below; its clock starts after it): the cut to the brick
//          dragon on the roof of the stand opposite (scene/legendDragon.js), it roars and breathes fire,
//          then the cut back to him. The server's 'legend' phase lasts DRAGON_SEC + INTRO_SEC.
//   intro  (INTRO_SEC real, world near-frozen): the camera behind him; his back print rewrites itself into
//          10 KMIECIK (a golden scan line, top to bottom), then a flash: the 1970s mop, the face; the camera
//          swings round to the front ("LEGENDA!" / Kazimierz Kmiecik) while he stands with his arms raised.
//   juggle the ATOMOWE UDERZENIE keepy-ups and the leap (superShotPaths.js), struck at the top of the jump.
//   freeze longer than usual: the atomic strike seen from three cameras (CUTS cuts of FREEZE_SEC / CUTS),
//          each cut re-firing the shock rings / flash / bang; then the normal ball flight.
//
// Pure (no THREE / DOM): the timings, the intro limbs and the cameras are shared by the offline super shot
// (superShot.js), the server (server/superDirector.js: only the timings) and the online client
// (net/onlineCinematics.js). The look itself (hair, face, back print) is scene/legendLook.js.
import { smooth, easeInOut } from './superShotPaths.js';
import { t } from '../i18n.js';

export const LEGEND = Object.freeze({
  AT: 3, // the side's 3rd super shot in a match
  surname: 'KMIECIK',
  num: '10',
  name: 'Kazimierz Kmiecik',
  word: t('LEGENDA!'),
});

export const LEGEND_TUNING = Object.freeze({
  DRAGON_SEC: 2.6, // real s: the dragon's roar on the roof, before the intro below
  INTRO_SEC: 3.1, // real s from the fire press to the first keepy-up
  BLEND_SEC: 0.45, // camera from the aim view to behind him
  WIPE_AT: 0.55, // the back print starts rewriting itself...
  WIPE_SEC: 0.85, // ...top to bottom
  SWAP_AT: 1.5, // flash: hair + face
  TITLE_AT: 1.55,
  TITLE_OFF: 2.85,
  FREEZE_SEC: 1.95, // the strike from three cameras
  CUTS: 3,
  FX_SCALE: 0.4, // effects' clock during that freeze (the shock rings visibly grow)
});

const LT = LEGEND_TUNING;
/** The whole 'legend' phase (the dragon, then the intro), real s: the server's and both clients' clock. */
export const LEGEND_PHASE_SEC = LT.DRAGON_SEC + LT.INTRO_SEC;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;

/** Index of the freeze-frame camera (0..CUTS-1) at real time t into the freeze. */
export function legendCut(t) {
  return clamp(Math.floor(t / (LT.FREEZE_SEC / LT.CUTS)), 0, LT.CUTS - 1);
}

/**
 * The shooter's limbs during the intro (same channels as superShot.js _poseShooter): he stands, fists
 * down and out, trembling while the print rewrites; the flash throws his arms up; then he settles for
 * the keepy-ups.
 */
export function legendIntroLimbs(t, time = 0) {
  const tense = smooth(0.2, LT.WIPE_AT + 0.3, t) * (1 - smooth(LT.SWAP_AT - 0.06, LT.SWAP_AT, t));
  const up = smooth(LT.SWAP_AT - 0.05, LT.SWAP_AT + 0.22, t) * (1 - smooth(LT.TITLE_OFF - 0.25, LT.INTRO_SEC - 0.05, t));
  const tremble = Math.sin(time * 63) * 0.03 * tense;
  return {
    legL: -0.06 * tense,
    legR: 0.06 * tense,
    armL: lerp(lerp(-0.14, 0.12, tense), -2.45, up),
    armR: lerp(lerp(-0.14, 0.12, tense), -2.45, up),
    spreadL: lerp(lerp(0.1, 0.62, tense), 0.95, up) + tremble,
    spreadR: lerp(lerp(-0.1, -0.62, tense), -0.95, up) - tremble,
    twist: 0,
    pitch: lerp(0.06 * tense, -0.2, up),
    roll: tremble * 0.5,
    lift: 0.05 * tense + 0.16 * up,
  };
}

/**
 * Intro camera. s = {x, z} the shooter, f = unit direction to the goal, L = unit side the cameras sit on,
 * from = {pos, look, fov} where the camera was (blended out over BLEND_SEC). Writes out.pos / out.look
 * ({x, y, z}) and returns {fov, roll}.
 */
export function legendIntroCamera(t, s, f, L, out, from = null) {
  // angle round him: π = behind (his back to us), π/2 = side-on, small = in front
  const swing = easeInOut(smooth(LT.SWAP_AT + 0.12, LT.TITLE_OFF - 0.1, t));
  const th = lerp(Math.PI - 0.22, 0.62, swing);
  const dist = lerp(lerp(3.7, 3.25, smooth(0, LT.SWAP_AT, t)), 3.9, swing);
  const ux = f.x * Math.cos(th) + L.x * Math.sin(th);
  const uz = f.z * Math.cos(th) + L.z * Math.sin(th);
  out.pos.x = s.x + ux * dist;
  out.pos.z = s.z + uz * dist;
  out.pos.y = lerp(2.1, 1.7, swing);
  out.look.x = s.x;
  out.look.z = s.z;
  out.look.y = lerp(1.78, 1.85, swing);
  let fov = lerp(42, 38, swing);
  const k = from ? easeInOut(clamp(t / LT.BLEND_SEC, 0, 1)) : 1;
  if (k < 1) {
    for (const key of ['x', 'y', 'z']) {
      out.pos[key] = lerp(from.pos[key], out.pos[key], k);
      out.look[key] = lerp(from.look[key], out.look[key], k);
    }
    fov = lerp(from.fov ?? fov, fov, k);
  }
  return { fov, roll: 0 };
}

/**
 * The freeze-frame cameras of the legend's strike (up in the air). s = {x, z}, ay = his height off the
 * grass, b = ball {x, y, z}, f / L as above, D = attack direction (the roll's side). Returns {fov, roll, cut}.
 */
export function legendFreezeCamera(t, s, ay, b, f, L, out, D = 1) {
  const cut = legendCut(t);
  const len = LT.FREEZE_SEC / LT.CUTS;
  const k = smooth(0, len, t - cut * len); // slow drift inside each cut
  const side = L.z * D < 0 ? 1 : -1;
  if (cut === 0) {
    // worm's-eye from in front, below him: he hangs over the camera
    out.pos.x = s.x + f.x * lerp(3.4, 3.0, k) + L.x * 2.3;
    out.pos.z = s.z + f.z * lerp(3.4, 3.0, k) + L.z * 2.3;
    out.pos.y = 0.35;
    out.look.x = s.x + f.x * 0.3;
    out.look.z = s.z + f.z * 0.3;
    out.look.y = ay + 1.25;
    return { fov: lerp(48, 42, k), roll: 0.1 * side, cut };
  }
  if (cut === 1) {
    // the ball's eye: in front of the ball, looking back at the boot
    out.pos.x = b.x + f.x * lerp(4.4, 3.8, k) - L.x * 2.6;
    out.pos.z = b.z + f.z * lerp(4.4, 3.8, k) - L.z * 2.6;
    out.pos.y = b.y + 0.9;
    out.look.x = (s.x + b.x) / 2;
    out.look.z = (s.z + b.z) / 2;
    out.look.y = (ay + 1.0 + b.y) / 2;
    return { fov: lerp(40, 35, k), roll: -0.06 * side, cut };
  }
  // high crane behind him, turning: him, the ball and the goal far below
  const a = lerp(-0.5, -0.2, k);
  const bx = -f.x * Math.cos(a) + L.x * Math.sin(a);
  const bz = -f.z * Math.cos(a) + L.z * Math.sin(a);
  out.pos.x = s.x + bx * 5.2;
  out.pos.z = s.z + bz * 5.2;
  out.pos.y = ay + lerp(5.4, 4.8, k);
  out.look.x = (s.x + b.x) / 2 + f.x * 1.5;
  out.look.z = (s.z + b.z) / 2 + f.z * 1.5;
  out.look.y = Math.max(0.5, (ay + b.y) / 2 - 0.4);
  return { fov: 50, roll: 0, cut };
}
