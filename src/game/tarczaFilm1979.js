// POWROTY NA REYMONTA, DERBY NA ŚNIEGU 1979 (comebackMode.js 'tarcza79'): the film before the winter derby for the
// Herbowa Tarcza Krakowa (14 January 1979, 12:00) on the old Reymonta under snow. The match is set up and waits
// under it (comebackFilm.js ComebackMatchFilm): the white bowl from above in the falling snow, low over the
// snowed-in pitch and its orange lines ("ośnieżone, ale doskonale przygotowane boisko", Echo Krakowa), the
// terraces of fur hats (the 144th derby), the bulb clock on the colonnade (the whole gate for the city's
// monuments), both sides out of the main stand behind the referee and across the snow, a slow pass along Wisła's
// six, the referee with the two men at the centre spot (Zdzisław Kapka's 500th match for Wisła, Mieczysław
// Wójcik's 1000th as a referee: flowers for both that day), then the centre spot. Any key / tap / pad button skips it.
//
// The walkout is parkFilm1932.js's (ParkFilmStage1932: the film's own figures, the match hidden until the
// kickoff shot), mirrored: out of the main stand on the match camera's side (-z), the line facing the far terraces.
import { t } from '../i18n.js';
import { ParkFilmStage1932, PARK_WALK } from './parkFilm1932.js';

const LINE_Z = -PARK_WALK.lineZ; // (mirrored: the line between the centre circle and the main stand)

export const TARCZA_FILM_1979 = Object.freeze([
  {
    id: 'bowl',
    sec: 4.4,
    dof: 0.15,
    kicker: () => t('KRAKÓW · 14 STYCZNIA 1979'),
    title: () => t('Derby na śniegu przy Reymonta'),
    // from high over the far terraces, a slow crane across the white bowl to the main stand and its colonnade
    pose: () => ({
      from: { p: [-60, 34, 66], l: [2, 2, -14], fov: 50 },
      to: { p: [-22, 42, 76], l: [6, 1, -10], fov: 46 },
    }),
  },
  {
    id: 'snow',
    sec: 3.8,
    dof: 0.3,
    kicker: () => t('GODZ. 12:00 · ECHO KRAKOWA'),
    title: () => t('„Ośnieżone, ale doskonale przygotowane boisko”'),
    // low over the empty pitch in the falling snow, along the orange halfway line
    pose: () => ({
      from: { p: [-5, 1.0, -16], l: [2, 0.2, 2], fov: 42 },
      to: { p: [-1.5, 1.3, -12], l: [4, 0.2, 6], fov: 38 },
    }),
  },
  {
    id: 'terraces',
    sec: 3.4,
    dof: 0.35,
    kicker: () => t('HERBOWA TARCZA KRAKOWA'),
    title: () => t('144. derby Krakowa'),
    // from the pitch, a long lens along the far terraces: winter coats, fur hats, snow on the steps
    pose: () => ({
      from: { p: [-14, 3, 8], l: [-7, 6.5, 40], fov: 34 },
      to: { p: [8, 3, 8], l: [13, 6.5, 40], fov: 34 },
    }),
  },
  {
    id: 'clock',
    sec: 3.4,
    dof: 0.2,
    kicker: () => t('WISŁA – PASY'),
    title: () => t('Cały dochód na odnowę zabytków Krakowa'),
    // the bulb clock on the colonnade, from the pitch, a slow push in
    pose: ({ clock: c }) => ({
      from: { p: [c.x - 35, 4, -12], l: [c.x, c.y - 2.8, c.z], fov: 33 },
      to: { p: [c.x - 27, 7, -4], l: [c.x, c.y - 1, c.z], fov: 31 },
    }),
  },
  {
    id: 'walkout',
    sec: 5.5,
    dof: 0.3,
    kicker: () => t('WYCHODZĄ DRUŻYNY'),
    title: () => t('Wisła i Pasy na śniegu'),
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
    // a slow pass along Wisła's six, from the keeper to Kapka (the name follows the face in the middle)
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
    sec: 5.2,
    dof: 0.5,
    kicker: () => t('PRZED MECZEM · KWIATY'),
    title: () => t('500. mecz Kapki, 1000. sędziego Wójcika'),
    // close on the three at the centre spot, the main stand behind them
    pose: () => ({
      from: { p: [1.6, 1.75, 7.6], l: [0.75, 1.15, -0.4], fov: 30 },
      to: { p: [1.2, 1.6, 6.5], l: [0.7, 1.1, -0.4], fov: 29 },
    }),
  },
  {
    id: 'kickoff',
    sec: 3.0,
    dof: 0.8,
    kicker: () => t('ŚRODEK BOISKA · POMARAŃCZOWA PIŁKA'),
    title: () => t('Wtedy było 5:0. A dziś?'),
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

/** The walkout of the park's film on the old Reymonta: no park, mirrored, Kapka beside the referee (no bow). */
export class TarczaFilmStage1979 extends ParkFilmStage1932 {
  constructor(opts) {
    super({
      ...opts,
      captain: 'w79-kapka',
      shots: TARCZA_FILM_1979,
      park: false,
      zSign: -1,
      startZ: 20.6, // (on the cinder track in front of the main stand: inside its low wall)
      gap: 0.9,
      bow: false,
      captainKicker: () => t('500. MECZ W WIŚLE'),
    });
  }
}
