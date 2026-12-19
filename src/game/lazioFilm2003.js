// POWROTY NA REYMONTA, MROŹNA MURAWA 2003 (comebackMode.js 'lazio03'): the film before Wisła – Biancocelesti Rzym
// (Lazio; UEFA Cup 4th round, 2nd leg, Wednesday 5 March 2003, 18:00) under the floodlights of Reymonta. The match
// is set up and waits under it (comebackFilm.js ComebackMatchFilm): the lit ground from above on a freezing night,
// low over the frozen pitch (the tie had been put off a week for it: "Wisla and Lazio frozen out", uefa.com), the
// east stand where the fans pull the sektorówka (the giant WISŁA banner) over the whole sector (scene/giantFlag.js; the photo of
// historiawisly.pl), the scoreboard (3:3 in Rome: any lower draw takes Wisła through on away goals), both sides out
// of the main stand, a slow pass along Wisła's six, the three at the centre spot, then the centre spot: that night
// 1:2 after Kuźba's goal in the 4th minute. Any key / tap / pad button skips it.
//
// The walkout is parkFilm1932.js's (ParkFilmStage1932: the film's own figures, the match hidden until the kickoff
// shot), mirrored as in the 1979 snow derby: out of the main stand on the match camera's side (-z).
import * as THREE from 'three';
import { t } from '../i18n.js';
import { ParkFilmStage1932, PARK_WALK } from './parkFilm1932.js';
import { GiantFlag } from '../scene/giantFlag.js';

const LINE_Z = -PARK_WALK.lineZ; // (mirrored: the line between the centre circle and the main stand)

/** The flag's timing in the film (s from the start of its shots): up in the flag shot, down in the kickoff shot. */
export const LAZIO_FLAG = Object.freeze({
  UP_DELAY: 0.5, // s into the flag shot before it starts up...
  UP_SEC: 3.4, // ...and how long until it covers the stand
  DOWN_SEC: 2.6, // rolled down again over the kickoff shot
});

export const LAZIO_FILM_2003 = Object.freeze([
  {
    id: 'stadium',
    sec: 4.4,
    dof: 0.15,
    kicker: () => t('KRAKÓW · 5 MARCA 2003 · GODZ. 18:00'),
    title: () => t('Puchar UEFA, 1/8 finału: Wisła – Biancocelesti Rzym'),
    // from high over the east stand, a slow crane across the lit ground to the main stand and its colonnade
    pose: () => ({
      from: { p: [-60, 36, 70], l: [0, 4, -12], fov: 50 },
      to: { p: [-20, 44, 78], l: [6, 4, -10], fov: 46 },
    }),
  },
  {
    id: 'frost',
    sec: 3.8,
    dof: 0.12, // (a night sky: a stronger blur turns the stars into snowflakes)
    kicker: () => t('MRÓZ · MURAWA TWARDA JAK BETON'),
    title: () => t('Tydzień wcześniej mecz odwołano z powodu zamarzniętego boiska'),
    // low over the frozen pitch along the halfway line, towards the east stand
    pose: () => ({
      from: { p: [-5, 0.9, -16], l: [2, 0.2, 2], fov: 42 },
      to: { p: [-1.5, 1.2, -12], l: [4, 0.2, 6], fov: 38 },
    }),
  },
  {
    id: 'flag',
    sec: 5.4,
    dof: 0.04,
    kicker: () => t('15 000 NA TRYBUNACH'),
    title: () => t('Kibice rozwijają sektorówkę na całą trybunę'),
    // from the near touchline, the whole east stand in the frame as the flag goes up over it
    pose: () => ({
      from: { p: [-4, 3.2, -13], l: [0, 7.5, 30], fov: 56 },
      to: { p: [3, 4.6, -10], l: [0, 8.5, 30], fov: 52 },
    }),
  },
  {
    id: 'rome',
    sec: 3.6,
    dof: 0.04,
    kicker: () => t('W RZYMIE 3:3 · TRZY GOLE NA WYJEŹDZIE'),
    title: () => t('Remis 0:0, 1:1 lub 2:2 daje Wiśle ćwierćfinał'),
    // up at the scoreboard on the colonnade's roof, a slow push in
    pose: ({ board: b }) => ({
      from: { p: [b.x - 6, 4, -4], l: [b.x, b.y, b.z], fov: 26 },
      to: { p: [b.x - 3.5, 5.5, -9], l: [b.x, b.y, b.z], fov: 22 },
    }),
  },
  {
    id: 'walkout',
    sec: 5.5,
    dof: 0.3,
    kicker: () => t('WYCHODZĄ DRUŻYNY'),
    title: () => t('Wisła i Biancocelesti w świetle jupiterów'),
    // from the pitch, the two files trotting at the camera out of the main stand, which backs off as they fan out
    pose: () => ({
      from: { p: [5, 1.4, 3], l: [0, 1.7, -16], fov: 44 },
      to: { p: [1, 2.0, 5], l: [0, 1.4, LINE_Z], fov: 46 },
    }),
  },
  {
    id: 'faces',
    sec: 6.6,
    dof: 0.6,
    kicker: () => 'WISŁA KRAKÓW',
    title: () => '',
    // a slow pass along Wisła's six, from the keeper to Kuźba (the name follows the face in the middle)
    pose: ({ faces }) => {
      const a = faces?.[0]?.x ?? 8;
      const b = faces?.at(-1)?.x ?? 1.7;
      const z = LINE_Z + 5.4;
      const d = Math.sign(b - a) || -1;
      return {
        from: { p: [a - d * 0.6, 2.2, z], l: [a + d * 0.3, 1.6, LINE_Z], fov: 30 },
        to: { p: [b + d * 0.2, 2.2, z], l: [b + d * 0.6, 1.6, LINE_Z], fov: 30 },
      };
    },
    caption: ({ faces }, look) => {
      let best = null;
      for (const f of faces || []) if (!best || Math.abs(f.x - look.x) < Math.abs(best.x - look.x)) best = f;
      return best ? [best.kicker, best.title] : null;
    },
  },
  {
    id: 'captains',
    sec: 4.4,
    dof: 0.5,
    kicker: () => t('TRENER HENRYK KASPERCZAK'),
    title: () => t('Lider ligi. W tym pucharze Wisła wyrzuciła już dwóch gigantów'),
    // close on the three at the centre spot, the main stand behind them
    pose: () => ({
      from: { p: [1.6, 1.75, 7.6], l: [0.75, 1.15, -0.4], fov: 30 },
      to: { p: [1.2, 1.6, 6.5], l: [0.7, 1.1, -0.4], fov: 29 },
    }),
  },
  {
    id: 'kickoff',
    sec: 3.4,
    dof: 0.8,
    kicker: () => t('W DWUMECZU 3:3 · BRAMKI NA WYJEŹDZIE DLA WISŁY'),
    title: () => t('Wtedy 1:2, choć Kuźba trafił już w 4. minucie. A dziś?'),
    // low behind the ball on the centre spot (the match's own figures again), the goal Wisła attack beyond it
    pose: ({ goal: u }) => {
      const sx = -u.z;
      const sz = u.x;
      return {
        from: { p: [-u.x * 9 + sx * 4, 2.4, -u.z * 9 + sz * 4], l: [u.x * 6, 0.8, u.z * 6], fov: 40 },
        to: { p: [-u.x * 5.5 + sx * 1.6, 1.3, -u.z * 5.5 + sz * 1.6], l: [u.x * 4, 0.7, u.z * 4], fov: 34 },
      };
    },
  },
]);

/** Start (s) of a shot of the film (null: none). */
export function lazioShotStart(id, shots = LAZIO_FILM_2003) {
  let t0 = 0;
  for (const s of shots) {
    if (s.id === id) return t0;
    t0 += s.sec;
  }
  return null;
}

/** The flag at film time t: 0 rolled up .. 1 over the whole stand (up in the flag shot, down over the kickoff). */
export function lazioFlagAt(t, shots = LAZIO_FILM_2003) {
  const f0 = lazioShotStart('flag', shots);
  const k0 = lazioShotStart('kickoff', shots);
  if (f0 === null) return 0;
  const ease = (k) => k * k * (3 - 2 * k);
  const up = Math.max(0, Math.min(1, (t - f0 - LAZIO_FLAG.UP_DELAY) / LAZIO_FLAG.UP_SEC));
  const down = k0 === null ? 0 : Math.max(0, Math.min(1, (t - k0) / LAZIO_FLAG.DOWN_SEC));
  return ease(up) * (1 - ease(down));
}

const _v = new THREE.Vector3();

/** The walkout of the park's film on the Reymonta of 2003, mirrored (as the 1979 snow derby), and the giant flag. */
export class LazioFilmStage2003 extends ParkFilmStage1932 {
  constructor(opts) {
    super({
      ...opts,
      shots: LAZIO_FILM_2003,
      park: false,
      zSign: -1,
      startZ: 21.6, // (just inside the boards in front of the main stand)
      gap: 0.9,
      bow: false,
      captainKicker: () => t('NAPASTNIK'),
    });
    this.flag = null;
    try {
      this.flag = new GiantFlag({ parent: this.group });
    } catch (err) {
      console.warn('[LazioFilm2003] the flag is unavailable:', err);
    }
  }

  ctx() {
    // the scoreboard on the colonnade (reymonta1998.js): the middle of its face
    let board = { x: 20, y: 18, z: -46 };
    const sb = this.world.scene?.getObjectByName?.('Reymonta1998Scoreboard');
    if (sb) {
      sb.getWorldPosition(_v);
      board = { x: _v.x, y: _v.y + 2.45, z: _v.z + 0.3 };
    }
    return { ...super.ctx(), board };
  }

  update(t, step) {
    super.update(t, step);
    const p = lazioFlagAt(t);
    if (this.flag && (p > 0 || this.flag.progress > 0)) this.flag.setProgress(p, t);
    // (no cheer while it goes up: the fans under it would jump through the cloth)
  }

  dispose() {
    this.flag?.dispose();
    this.flag = null;
    super.dispose();
  }
}
