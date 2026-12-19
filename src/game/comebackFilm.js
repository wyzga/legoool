// POWROTY NA REYMONTA, Malmö 1979 (comebackMode.js scenario.film): the opening film before the scenario card.
// A few film-camera shots over the staged scene (the engine waits: the intro's simScale is 0, the minifigs
// keep their idle life): the old bowl at dusk under its lamps, the bulb clock on the colonnade behind the left
// goal ("1 MALMÖ 85 WISŁA 1"), the packed terraces, then a slow push-in on Kazimierz Kmiecik. Each shot has a
// caption (comebackHud.js showFilm / setFilmCaption, letterbox bars). Any key / tap / pad button skips it
// (comebackMode.skipIntro); then the card with START, as for every scenario.
//
// The mode owns the clock (comeback.film.t, real seconds, ends at scenario.filmSec); this camera follows it
// and lets go (a glide back to the game camera) once the film is over or skipped.
import * as THREE from 'three';
import { t } from '../i18n.js';
import { oppGoalX } from './sides.js';
import { oldClockCentre as clockAt } from '../scene/oldReymonta.js';
import { PARK_FILM_1932, PARK_FILM_1936, ParkFilmStage1932 } from './parkFilm1932.js';
import { TARCZA_FILM_1979, TarczaFilmStage1979 } from './tarczaFilm1979.js';
import { SARAGOSSA_FILM_2000, SARAGOSSA_ET_2000, SaragossaFilmStage2000 } from './saragossaFilm2000.js';
import { LAZIO_FILM_2003, LazioFilmStage2003 } from './lazioFilm2003.js';

const smooth = (k) => k * k * (3 - 2 * k);
const lerp = (a, b, k) => a + (b - a) * k;

/**
 * The shots: sec (real), the caption, and pose(k, ctx) -> { from, to } camera poses (eased by k 0..1).
 * ctx: { hero: { x, z }, dir: { x, z } (hero -> their goal), clock: { x, y, z } }.
 */
export const COMEBACK_FILMS = Object.freeze({
  malmo: [
    {
      sec: 3.8,
      dof: 0.18,
      kicker: () => t('KRAKÓW · 7 MARCA 1979'),
      title: () => t('Stary stadion przy Reymonta'),
      // from high over the far terraces, a slow crane across the whole bowl to the main stand (its colonnades,
      // the VIP box and the glazed press box), the lamps, the dusk. (On this side the camera-side stands are
      // not cut away: world._syncCutaway cuts them only for a camera behind them.)
      pose: () => ({
        from: { p: [-60, 34, 66], l: [2, 4, -14], fov: 50 },
        to: { p: [-22, 42, 76], l: [6, 3, -10], fov: 46 },
      }),
    },
    {
      sec: 3.4,
      dof: 0.2,
      kicker: () => t('PUCHAR EUROPY · ĆWIERĆFINAŁ'),
      title: () => t('Wisła – Malmö 1:1'),
      // the bulb clock on the colonnade, from the pitch, a slow push in
      pose: ({ clock: c }) => ({
        from: { p: [c.x - 35, 4, -12], l: [c.x, c.y - 2.8, c.z], fov: 33 },
        to: { p: [c.x - 27, 7, -4], l: [c.x, c.y - 1, c.z], fov: 31 },
      }),
    },
    {
      sec: 2.9,
      dof: 0.4,
      kicker: () => t('85. MINUTA'),
      title: () => t('45 000 czeka na gola'),
      // Across the main terrace, past the flags and the glazed press booth.
      pose: () => ({
        from: { p: [-5, 6, 1], l: [-2, 9.5, -42], fov: 36 },
        to: { p: [4, 5.5, -2], l: [3, 9.5, -42], fov: 34 },
      }),
    },
    {
      sec: 4.1,
      kicker: () => t('NR 10 · WISŁA KRAKÓW'),
      title: () => 'Kazimierz Kmiecik',
      // in front of him and off to the side, pushing in on his face as he waits for the ball
      pose: ({ hero: h, dir: u }) => {
        const sx = -u.z; // a side of his line to goal
        const sz = u.x;
        return {
          from: { p: [h.x + u.x * 8 + sx * 3.4, 2.6, h.z + u.z * 8 + sz * 3.4], l: [h.x, 1.3, h.z], fov: 30 },
          to: { p: [h.x + u.x * 5.2 + sx * 2.0, 2.0, h.z + u.z * 5.2 + sz * 2.0], l: [h.x, 1.45, h.z], fov: 26 },
        };
      },
    },
  ],
});

/** Real seconds of a scenario's film (0: none). */
export function comebackFilmSec(id) {
  return (COMEBACK_FILMS[id] || []).reduce((s, x) => s + x.sec, 0);
}

export class ComebackFilm {
  /** hud: comebackHud (its film captions). */
  constructor({ world, hud = null }) {
    this.world = world;
    this.hud = hud;
    this.active = false;
    this._pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0 };
    this._focus = new THREE.Vector3();
    this._shot = -1;
  }

  /** Each frame in the comeback branch (before world.syncState). */
  update(comeback, engine) {
    const film = comeback?.active && comeback.state === 'intro' ? comeback.film : null;
    const shots = film ? COMEBACK_FILMS[comeback.scenario?.id] : null;
    if (!shots?.length) return this.cancel();
    if (film.t >= comebackFilmSec(comeback.scenario.id)) {
      comeback.endFilm?.(); // the card with START (comebackMode.js)
      return this.cancel();
    }
    if (!this.active) this._start();
    const cc = this.world.cameraController;
    if (cc?.cinematic && cc.cinematic !== this._pose) return; // (a replay or the like has it: wait)
    // which shot, how far into it
    let t0 = 0;
    let i = 0;
    while (i < shots.length - 1 && film.t >= t0 + shots[i].sec) t0 += shots[i++].sec;
    const s = shots[i];
    const k = smooth(Math.min(1, Math.max(0, (film.t - t0) / s.sec)));
    if (i !== this._shot) {
      this._shot = i;
      if (i > 0) this.world.postfx?.pulse?.('cut', 1);
      this.hud?.setFilmCaption?.(s.kicker(), s.title(), i);
    }
    const { from: A, to: B } = s.pose(this._ctx(comeback, engine));
    const pose = this._pose;
    pose.position.set(lerp(A.p[0], B.p[0], k), lerp(A.p[1], B.p[1], k), lerp(A.p[2], B.p[2], k));
    pose.lookAt.set(lerp(A.l[0], B.l[0], k), lerp(A.l[1], B.l[1], k), lerp(A.l[2], B.l[2], k));
    pose.fov = lerp(A.fov, B.fov, k);
    if (cc && cc.cinematic !== pose) cc.setCinematic(pose);
    this.world.postfx?.setFocus?.(this._focus.copy(pose.lookAt), s.dof ?? 0.8);
  }

  _ctx(comeback, engine) {
    const slug = comeback.scenario?.hero;
    const p = engine?.players?.find((x) => String(x.data?.slug || '').toLowerCase() === slug) || null;
    const hero = p ? { x: p.pos.x, z: p.pos.z } : { x: 0, z: 0 };
    const gx = oppGoalX('red');
    const dx = gx - hero.x;
    const dz = -hero.z;
    const l = Math.hypot(dx, dz) || 1;
    return { hero, dir: { x: dx / l, z: dz / l }, clock: clockAt() };
  }

  _start() {
    this.active = true;
    this._shot = -1;
    this.world.hideDecor = true; // no rings / name tags in the film
    this.world.postfx?.setCinematic?.(1, { duration: 0 });
  }

  /** The film is over (or skipped, or the mode left): back to the game camera. */
  cancel() {
    if (!this.active) return;
    this.active = false;
    this._shot = -1;
    const cc = this.world.cameraController;
    if (cc?.cinematic === this._pose) cc.setCinematic(null, { glide: true });
    this.world.hideDecor = false;
    this.world.postfx?.setCinematic?.(null);
    this.world.postfx?.setFocus?.(null);
    this.hud?.hideFilm?.();
  }
}

// ---- MECZ Z 1979 (main.js startComebackMatch): the same film before the whole match -----------------------
// The shots of the comeback's opening film with the captions of a kickoff (0:0, the 1st minute), then the two
// sides at the centre spot. The match is set up (beginMatch) and stands still under it (preUpdate returns 0,
// the user's control is locked); any key / tap / pad button skips it, then the camera glides back to the
// game's and the referee's whistle starts the match.
const KICKOFF_SHOTS = (films) => {
  const [bowl, clock, terraces, hero] = films;
  return [
    { ...bowl },
    { ...clock, title: () => t('Wisła – Malmö') },
    { ...terraces, kicker: () => t('1. MINUTA'), title: () => t('45 000 na trybunach') },
    { ...hero },
    {
      sec: 3.0,
      kicker: () => t('ŚRODEK BOISKA'),
      title: () => t('Początek meczu'),
      // low behind the ball on the centre spot, the line of Wisła's six and the goal they attack beyond it
      pose: ({ goal: u }) => {
        const sx = -u.z;
        const sz = u.x;
        return {
          from: { p: [-u.x * 9 + sx * 4, 2.4, -u.z * 9 + sz * 4], l: [u.x * 6, 0.8, u.z * 6], fov: 40 },
          to: { p: [-u.x * 5.5 + sx * 1.6, 1.3, -u.z * 5.5 + sz * 1.6], l: [u.x * 4, 0.7, u.z * 4], fov: 34 },
        };
      },
    },
  ];
};

export const MATCH_FILMS = Object.freeze({
  malmo: KICKOFF_SHOTS(COMEBACK_FILMS.malmo),
  pasy32: PARK_FILM_1932, // 1932: the park, the queue, the trees, the fence, the walkout, the faces (parkFilm1932.js)
  blues36: PARK_FILM_1936,
  tarcza79: TARCZA_FILM_1979, // 1979 on the snow: the white bowl, the terraces, the clock, the walkout (tarczaFilm1979.js)
  // 2000: before OSTATNIA SZANSA's 88th minute (main.js plays it over lateStart's staging), not before the whole match
  'saragossa:late': SARAGOSSA_FILM_2000,
  // ...and after its 4:1: extra time without a goal, the penalties decide it (main.js, lateStart's 'extra_time' cue)
  'saragossa:et': SARAGOSSA_ET_2000,
  // 2003 on the frozen pitch: the lit ground, the frost, the giant flag over the east stand, the walkout (lazioFilm2003.js)
  lazio03: LAZIO_FILM_2003,
});

// A film's own scene (its figures, the venue's state while it runs): new Stage({ world, config, roster, captain }),
// then update(t, step) each frame, ctx() into the shots' ctx, dispose() at the end
const MATCH_FILM_STAGES = Object.freeze({ pasy32: ParkFilmStage1932, blues36: ParkFilmStage1932, tarcza79: TarczaFilmStage1979, 'saragossa:late': SaragossaFilmStage2000, 'saragossa:et': SaragossaFilmStage2000, lazio03: LazioFilmStage2003 });

export class ComebackMatchFilm {
  /** engine: MatchEngine; hud: comebackHud (its film layer and captions); roster: the referee's face. */
  constructor({ engine, world, hud = null, roster = [] }) {
    this.engine = engine;
    this.world = world;
    this.hud = hud;
    this.roster = roster;
    this._stage = null;
    this._cap = null;
    this._dt = 1 / 60;
    this.active = false;
    this.t = 0;
    this._shots = null;
    this._sc = null;
    this._pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0 };
    this._focus = new THREE.Vector3();
    this._shot = -1;
    this._padUp = false;
    this._end = 0;
    this.onEnd = null; // (main.js: what waits for the film, e.g. OSTATNIA SZANSA's start cue)
  }

  /**
   * Right after beginMatch: the film for this scenario (false: it has none). config: the match's (its squads). key:
   * another film of the scenario's (2000: 'saragossa:late' before the 88th minute).
   */
  play(sc, config = null, key = sc?.id) {
    const shots = MATCH_FILMS[key];
    if (!shots?.length || !this.engine || !this.world) return false;
    this._sc = sc;
    this._shots = shots;
    this._end = shots.reduce((s, x) => s + x.sec, 0);
    this.t = 0;
    this._shot = -1;
    this._padUp = false;
    this.active = true;
    this.engine.userControlLock = true;
    this.world.hideDecor = true;
    this.world.postfx?.setCinematic?.(1, { duration: 0 });
    document.body.classList.add('smok-cine'); // (the match HUD goes: superShot.css)
    this.hud?.showFilm?.(sc);
    this._cap = null;
    const Stage = MATCH_FILM_STAGES[key];
    try {
      this._stage = Stage ? new Stage({ world: this.world, engine: this.engine, config: config || {}, roster: this.roster, captain: sc.captain ?? sc.hero, shots }) : null;
    } catch (err) {
      console.warn('[ComebackMatchFilm] no scene for the film:', err);
      this._stage = null;
    }
    return true;
  }

  skip() {
    if (this.active) this._finish();
  }

  /** The frame, before engine.update: the match waits (0) while the film runs. */
  preUpdate(dt) {
    if (!this.active) return 1;
    if (this.engine.paused) return 0;
    this._pollPad();
    if (!this.active) return 1;
    this._dt = Math.min(0.1, Math.max(0, dt || 0));
    this.t += this._dt;
    if (this.t >= this._end) {
      this._finish();
      return 1;
    }
    this._frame();
    return 0;
  }

  _frame() {
    const cc = this.world.cameraController;
    if (cc?.cinematic && cc.cinematic !== this._pose) return;
    const shots = this._shots;
    let t0 = 0;
    let i = 0;
    while (i < shots.length - 1 && this.t >= t0 + shots[i].sec) t0 += shots[i++].sec;
    const s = shots[i];
    const k = smooth(Math.min(1, Math.max(0, (this.t - t0) / s.sec)));
    if (i !== this._shot) {
      this._shot = i;
      this._cap = null;
      if (i > 0) this.world.postfx?.pulse?.('cut', 1);
      if (!s.caption) this.hud?.setFilmCaption?.(s.kicker(), s.title(), s.id);
    }
    this._stage?.update(this.t, Math.min(0.05, Math.max(0.001, this._dt)));
    const ctx = this._ctx();
    const { from: A, to: B } = s.pose(ctx);
    const pose = this._pose;
    pose.position.set(lerp(A.p[0], B.p[0], k), lerp(A.p[1], B.p[1], k), lerp(A.p[2], B.p[2], k));
    pose.lookAt.set(lerp(A.l[0], B.l[0], k), lerp(A.l[1], B.l[1], k), lerp(A.l[2], B.l[2], k));
    pose.fov = lerp(A.fov, B.fov, k);
    // (a caption that follows the camera: the name of the face in the middle of the frame)
    const c = s.caption?.(ctx, pose.lookAt);
    if (c && c[1] !== this._cap) {
      this._cap = c[1];
      this.hud?.setFilmCaption?.(c[0], c[1], i);
    }
    if (cc && cc.cinematic !== pose) cc.setCinematic(pose);
    this.world.postfx?.setFocus?.(this._focus.copy(pose.lookAt), s.dof ?? 0.8);
  }

  _ctx() {
    const slug = this._sc?.hero;
    const p = this.engine.players?.find((x) => String(x.data?.slug || '').toLowerCase() === slug) || null;
    const hero = p ? { x: p.pos.x, z: p.pos.z } : { x: 0, z: 0 };
    const gx = oppGoalX('red');
    const dx = gx - hero.x;
    const dz = -hero.z;
    const l = Math.hypot(dx, dz) || 1;
    // (the kickoff shot: from the centre spot to their goal)
    const gl = Math.abs(gx) || 1;
    return { hero, dir: { x: dx / l, z: dz / l }, goal: { x: gx / gl, z: 0 }, clock: clockAt(), ...(this._stage?.ctx() || {}) };
  }

  _pollPad() {
    let down = false;
    for (const g of navigator.getGamepads?.() || []) {
      if (g?.buttons?.some?.((b, i) => i < 10 && b?.pressed)) down = true;
    }
    // (a press held from the menu does not count: only a new one)
    if (down && this._padUp) this._finish();
    this._padUp = !down;
  }

  _finish() {
    if (!this.active) return;
    this.active = false;
    this._shot = -1;
    this._stage?.dispose(); // (1932: the gate shut, the queue in, the match's figures back)
    this._stage = null;
    const cc = this.world.cameraController;
    if (cc?.cinematic === this._pose) cc.setCinematic(null, { glide: true });
    this.world.hideDecor = false;
    this.world.postfx?.setCinematic?.(null);
    this.world.postfx?.setFocus?.(null);
    document.body.classList.remove('smok-cine');
    this.hud?.hide?.();
    this.engine.userControlLock = false;
    this.engine.input?.consumeActions?.();
    const end = this.onEnd;
    this.onEnd = null;
    end?.();
  }

  /** The match was left while the film ran. */
  cancel() {
    this._finish();
  }
}
