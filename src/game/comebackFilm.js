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
import { OLD_REYMONTA } from '../scene/oldReymonta.js';

const smooth = (k) => k * k * (3 - 2 * k);
const lerp = (a, b, k) => a + (b - a) * k;

// the bulb clock on the colonnade's roof behind the left goal (+x: the left of the match picture)
function clockAt() {
  const O = OLD_REYMONTA;
  const rTop = O.ROW0 + O.CURVE_ROWS * O.ROW_D;
  const roofY = O.GY + 0.55 + O.CURVE_ROWS * O.ROW_RISE + 5.6;
  return { x: O.S + rTop + 1.2, y: roofY + 0.81 + O.CLOCK.H / 2, z: 0 };
}

/**
 * The shots: sec (real), the caption, and pose(k, ctx) -> { from, to } camera poses (eased by k 0..1).
 * ctx: { hero: { x, z }, dir: { x, z } (hero -> their goal), clock: { x, y, z } }.
 */
export const COMEBACK_FILMS = Object.freeze({
  malmo: [
    {
      sec: 3.8,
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
      kicker: () => t('PUCHAR EUROPY · ĆWIERĆFINAŁ'),
      title: () => t('Wisła – Malmö 1:1'),
      // the bulb clock on the colonnade, from the pitch, a slow push in
      pose: ({ clock: c }) => ({
        from: { p: [c.x - 34, 5, -15], l: [c.x, c.y, c.z], fov: 32 },
        to: { p: [c.x - 24, 7, -7], l: [c.x, c.y, c.z], fov: 24 },
      }),
    },
    {
      sec: 2.9,
      kicker: () => t('85. MINUTA'),
      title: () => t('45 000 czeka na gola'),
      // low along the far terraces: coats, fur hats, the odd red and white scarf
      pose: () => ({
        from: { p: [-15, 4.5, 15], l: [-7, 8.5, 36], fov: 42 },
        to: { p: [11, 4.5, 15], l: [19, 8.5, 36], fov: 40 },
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
    this.world.postfx?.setFocus?.(this._focus.copy(pose.lookAt), 0.8);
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
});

export class ComebackMatchFilm {
  /** engine: MatchEngine; hud: comebackHud (its film layer and captions). */
  constructor({ engine, world, hud = null }) {
    this.engine = engine;
    this.world = world;
    this.hud = hud;
    this.active = false;
    this.t = 0;
    this._shots = null;
    this._sc = null;
    this._pose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0 };
    this._focus = new THREE.Vector3();
    this._shot = -1;
    this._padUp = false;
    this._end = 0;
  }

  /** Right after beginMatch: the film for this scenario (false: it has none). */
  play(sc) {
    const shots = MATCH_FILMS[sc?.id];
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
    this.t += Math.min(0.1, Math.max(0, dt || 0));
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
      if (i > 0) this.world.postfx?.pulse?.('cut', 1);
      this.hud?.setFilmCaption?.(s.kicker(), s.title(), i);
    }
    const { from: A, to: B } = s.pose(this._ctx());
    const pose = this._pose;
    pose.position.set(lerp(A.p[0], B.p[0], k), lerp(A.p[1], B.p[1], k), lerp(A.p[2], B.p[2], k));
    pose.lookAt.set(lerp(A.l[0], B.l[0], k), lerp(A.l[1], B.l[1], k), lerp(A.l[2], B.l[2], k));
    pose.fov = lerp(A.fov, B.fov, k);
    if (cc && cc.cinematic !== pose) cc.setCinematic(pose);
    this.world.postfx?.setFocus?.(this._focus.copy(pose.lookAt), 0.8);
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
    return { hero, dir: { x: dx / l, z: dz / l }, goal: { x: gx / gl, z: 0 }, clock: clockAt() };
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
    const cc = this.world.cameraController;
    if (cc?.cinematic === this._pose) cc.setCinematic(null, { glide: true });
    this.world.hideDecor = false;
    this.world.postfx?.setCinematic?.(null);
    this.world.postfx?.setFocus?.(null);
    document.body.classList.remove('smok-cine');
    this.hud?.hide?.();
    this.engine.userControlLock = false;
    this.engine.input?.consumeActions?.();
  }

  /** The match was left while the film ran. */
  cancel() {
    this._finish();
  }
}
