// POWROTY NA REYMONTA, OSTATNIA SZANSA 2000 (comebackMode.js 'saragossa', game/lateStart.js): the film before the
// 88th minute. The action is staged underneath it (88:00, 3:1, the ball in Sarnat's hands) and waits (comebackFilm.js
// ComebackMatchFilm: the engine's step is 0 while it runs). The story of that afternoon (historiawisly.pl): the
// stadium without floodlights at 15:00, the stands far from full (1:4 in Zaragoza, nobody believed: some 7 000 of
// the most faithful came), 0:1 at half time and only complaints in the stands - and then the miracle: Iheanacho,
// Frankowski, Moskal (the stands' "Jeszcze trzy!", "Jeszcze dwa!", "Jeszcze jeden!"), each in a close-up of his
// own; the scoreboard at the 88th minute, Sarnat with the ball: it is in your hands now - the 4:1, then the
// penalties. Any key / tap / pad button skips it.
//
// The three scorers are the film's own figures (world.playerFactory, as the walkout of parkFilm1932.js): Iheanacho
// is not among the six on the pitch (comebackMode.js WISLA_2000_SCORERS), Frankowski and Moskal are. While their close-ups run the
// match's own figures are hidden (nothing walks through the frame), at the scoreboard they are back.
import * as THREE from 'three';
import { t } from '../i18n.js';
import { WISLA_2000_SCORERS } from './comebackMode.js';

/** Where the scorers stand for their close-ups: by the far touchline, the east stand behind them. */
export const SCORER_SPOTS = Object.freeze([
  Object.freeze({ x: -9, z: 15 }),
  Object.freeze({ x: 0, z: 15 }),
  Object.freeze({ x: 9, z: 15 }),
]);
const SCORER_IDS = Object.freeze(['iheanacho', 'frankowski', 'moskal']);

const scorerShot = (i, kicker, title) => ({
  id: SCORER_IDS[i],
  sec: 3.0,
  dof: 0.55,
  kicker,
  title,
  // in front of him, a slow push in on his face (the east stand behind him)
  pose: () => {
    const s = SCORER_SPOTS[i];
    return {
      from: { p: [s.x + 1.7, 1.95, s.z - 5.6], l: [s.x, 1.45, s.z], fov: 30 },
      to: { p: [s.x + 0.7, 1.7, s.z - 3.7], l: [s.x, 1.5, s.z], fov: 26 },
    };
  },
});

export const SARAGOSSA_FILM_2000 = Object.freeze([
  {
    id: 'stadium',
    sec: 4.4,
    dof: 0.15,
    kicker: () => t('KRAKÓW · 28 WRZEŚNIA 2000'),
    title: () => t('Puchar UEFA: Wisła – Królewscy Saragossa'),
    // from high over the east stand, a slow crane across the ground to the main stand and its colonnade
    pose: () => ({
      from: { p: [-60, 36, 70], l: [0, 4, -12], fov: 50 },
      to: { p: [-20, 44, 78], l: [6, 4, -10], fov: 46 },
    }),
  },
  {
    id: 'empty',
    sec: 3.8,
    dof: 0.3,
    kicker: () => t('W SARAGOSSIE 1:4'),
    title: () => t('Nikt nie wierzył. Przyszło 7 000 najwierniejszych'),
    // from the pitch, a long lens along the half-empty east stand
    pose: () => ({
      from: { p: [-14, 3, 6], l: [-8, 6.5, 36], fov: 34 },
      to: { p: [8, 3, 6], l: [12, 6.5, 36], fov: 34 },
    }),
  },
  {
    id: 'half',
    sec: 3.4,
    dof: 0.3,
    kicker: () => t('DO PRZERWY 0:1'),
    title: () => t('Na trybunach same narzekania'),
    // the other way: the main stand, its colonnade and the scoreboard
    pose: () => ({
      from: { p: [8, 2.6, -1], l: [3, 8, -40], fov: 36 },
      to: { p: [-6, 2.6, -1], l: [-4, 8, -40], fov: 36 },
    }),
  },
  {
    id: 'miracle',
    sec: 3.2,
    dof: 0.5,
    kicker: () => t('DRUGA POŁOWA'),
    title: () => t('Ale tego dnia zdarzył się cud'),
    // low on the grass by the centre spot, along the pitch at their goal
    pose: ({ goal: u }) => ({
      from: { p: [-u.x * 3, 0.55, -6], l: [u.x * 24, 1.6, 0], fov: 40 },
      to: { p: [u.x * 1.5, 0.8, -4.5], l: [u.x * 28, 1.3, 0], fov: 36 },
    }),
  },
  scorerShot(0, () => t('51′ · 1:1 · TRYBUNY: „JESZCZE TRZY!”'), () => 'Kelechi Iheanacho'),
  scorerShot(1, () => t('55′ · 2:1 · TRYBUNY: „JESZCZE DWA!”'), () => 'Tomasz Frankowski'),
  scorerShot(2, () => t('61′ · 3:1 · TRYBUNY: „JESZCZE JEDEN!”'), () => 'Kazimierz Moskal'),
  {
    id: 'board',
    sec: 3.2,
    dof: 0.25,
    kicker: () => t('88. MINUTA · WISŁA 3:1'),
    title: () => t('Do dogrywki brakuje jednego gola'),
    // up at the scoreboard on the colonnade's roof, a slow push in
    pose: ({ board: b }) => ({
      from: { p: [b.x - 6, 4, -4], l: [b.x, b.y, b.z], fov: 26 },
      to: { p: [b.x - 3.5, 5.5, -9], l: [b.x, b.y, b.z], fov: 22 },
    }),
  },
  {
    id: 'keeper',
    sec: 3.4,
    dof: 0.6,
    kicker: () => t('PIŁKA U ARTURA SARNATA'),
    title: () => t('Wszystko w twoich rękach'),
    // in front of Sarnat (the ball in his hands), a push in on him
    pose: ({ keeper: k }) => ({
      from: { p: [k.x + k.ax * 5.2, 2.1, k.z + 1.8], l: [k.x, 1.25, k.z], fov: 32 },
      to: { p: [k.x + k.ax * 3.2, 1.7, k.z + 0.9], l: [k.x, 1.3, k.z], fov: 28 },
    }),
  },
  {
    id: 'go',
    sec: 3.4,
    dof: 0.8,
    kicker: () => t('STRZEL NA 4:1 · DOGRYWKA BEZ GOLI, WIĘC OD RAZU KARNE'),
    title: () => t('Pokaż wyższość Wisły!'),
    // over his shoulder, down the whole pitch to their goal
    pose: ({ keeper: k }) => ({
      from: { p: [k.x - k.ax * 2.6, 2.3, k.z - 1.2], l: [k.x + k.ax * 30, 1.0, 0], fov: 44 },
      to: { p: [k.x - k.ax * 1.5, 2.0, k.z - 0.7], l: [k.x + k.ax * 34, 0.9, 0], fov: 40 },
    }),
  },
]);

// After the 4:1 (OSTATNIA SZANSA): extra time went by without a goal that day, so the game skips it - a card first:
// the scoreboard at 120' with 4:1, then the ground: the penalties decide it all (main.js plays it on lateStart's
// 'extra_time' cue; the engine's break before the shootout waits for it)
export const SARAGOSSA_ET_2000 = Object.freeze([
  {
    id: 'et-board',
    sec: 3.2,
    dof: 0.25,
    kicker: () => t('120. MINUTA · W DWUMECZU 5:5'),
    title: () => t('Dogrywka bez rozstrzygnięcia'),
    pose: ({ board: b }) => ({
      from: { p: [b.x - 3.5, 5.5, -9], l: [b.x, b.y, b.z], fov: 22 },
      to: { p: [b.x - 5.5, 4.2, -5], l: [b.x, b.y, b.z], fov: 25 },
    }),
  },
  {
    id: 'et-pens',
    sec: 3.6,
    dof: 0.15,
    kicker: () => t('RZUTY KARNE · WISŁA STRZELA PIERWSZA'),
    title: () => t('O wszystkim zadecydują rzuty karne!'),
    // high over the ground, a slow crane the other way than the film's first shot
    pose: () => ({
      from: { p: [-20, 44, 78], l: [6, 4, -10], fov: 46 },
      to: { p: [-52, 32, 66], l: [0, 2, -10], fov: 50 },
    }),
  },
]);

/** Start (s) of a shot of the film. */
function shotStart(id, shots) {
  let t0 = 0;
  for (const s of shots) {
    if (s.id === id) return t0;
    t0 += s.sec;
  }
  return null;
}

const _v = new THREE.Vector3();

/** The film's own scene: the three scorers (one at a time), the places the shots need (the scoreboard, Sarnat). */
export class SaragossaFilmStage2000 {
  constructor({ world, config, shots = SARAGOSSA_FILM_2000, keeper = 'w00-sarnat', engine = null }) {
    this.world = world;
    this.engine = engine;
    this.keeperSlug = keeper;
    this.group = new THREE.Group();
    this.group.name = 'SaragossaFilm2000';
    world.scene.add(this.group);
    this.windows = SCORER_IDS.map((id) => {
      const t0 = shotStart(id, shots);
      const s = shots.find((x) => x.id === id);
      return t0 === null ? null : { t0, t1: t0 + s.sec };
    });
    this.figures = [];
    this._hidden = null;
    const factory = world.playerFactory;
    if (!factory?.ready || !this.windows.some(Boolean)) return; // (the card after the 4:1: no close-ups)
    const red = Array.isArray(config?.redSquad) ? config.redSquad : [];
    const kit = red.find((p) => p && !p.isGK)?.kit || null;
    const frank = red.find((p) => p?.slug === 'w00-frankowski') || null;
    const mos = red.find((p) => p?.slug === 'w00-moskal') || null;
    const [ihe] = WISLA_2000_SCORERS;
    const people = [ihe && { ...ihe, kit }, frank, mos];
    try {
      people.forEach((p, i) => {
        if (!p) return;
        const v = factory.createPlayerVisual({ id: `sar00_${SCORER_IDS[i]}`, team: 'red', slot: 4, isGK: false, playerData: p });
        v.root.visible = false;
        this.group.add(v.root);
        this.figures.push({
          i,
          visual: v,
          state: { id: v.id, pos: { x: SCORER_SPOTS[i].x, y: 0, z: SCORER_SPOTS[i].z }, yaw: Math.PI, speed: 0, animState: 'celebrate', isControlled: false },
        });
      });
    } catch (err) {
      console.warn('[SaragossaFilm2000] the scorers are unavailable:', err);
    }
  }

  /** Which scorer's close-up runs at film time t (-1: none). */
  scorerAt(t) {
    return this.windows.findIndex((w) => w && t >= w.t0 && t < w.t1);
  }

  ctx() {
    // the scoreboard on the colonnade (reymonta1998.js): the middle of its face
    let board = { x: 20, y: 18, z: -46 };
    const sb = this.world.scene?.getObjectByName?.('Reymonta1998Scoreboard');
    if (sb) {
      sb.getWorldPosition(_v);
      board = { x: _v.x, y: _v.y + 2.45, z: _v.z + 0.3 };
    }
    // Sarnat (the ball in his hands) and the way to the pitch's middle from him
    const gk = this.engine?.players?.find((p) => String(p.data?.slug || '').toLowerCase() === this.keeperSlug) || null;
    const kx = gk ? gk.pos.x : 26;
    const kz = gk ? gk.pos.z : 0;
    return { board, keeper: { x: kx, z: kz, ax: -Math.sign(kx || 1) } };
  }

  update(t, step) {
    const on = this.scorerAt(t);
    // the match's own figures out of the close-ups
    const hide = on >= 0;
    if (this._hidden !== hide) {
      this._hidden = hide;
      this.world.hideMatch = hide;
      if (this.world.matchGroup) this.world.matchGroup.visible = !hide && !this.world.draftMode;
    }
    for (const f of this.figures) {
      const v = f.visual;
      v.root.visible = f.i === on;
      if (!v.root.visible) continue;
      v.sync(f.state, step, { elapsed: t, yawConvention: 'z_forward' });
      for (const key of ['controlRingGroup', 'passRingMesh', 'hintRingMesh', 'teamRingMesh', 'nametagSprite']) {
        if (v[key]) v[key].visible = false;
      }
    }
    if (hide && !this._cheer?.[on]) {
      (this._cheer ||= {})[on] = true;
      this.world.stadium?.triggerCrowdExcitement?.(1);
    }
  }

  dispose() {
    for (const f of this.figures) {
      f.visual.root.parent?.remove(f.visual.root);
      f.visual.dispose?.();
    }
    this.figures = [];
    this.group.removeFromParent();
    this.world.hideMatch = false;
    if (this.world.matchGroup) this.world.matchGroup.visible = !this.world.draftMode;
  }
}
