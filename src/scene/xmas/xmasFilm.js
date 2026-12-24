// ŚWIĄTECZNA SCENA (24-26 December, once for every player: game/xmasDays.js; main.js plays it before the start
// menu). Reymonta 22 after the club's own "Wiślacka Wigilia" film, played by the game itself: the floodlights are
// out, red flares burn along every stand and make a White Star in the Młyn, the lads of Wisła's three teams
// (football, blind futbol, amp futbol) stand on the centre circle in Santa hats; then the fireworks, the Smoczyca
// flying through them, and the sparks of the last burst gather in the sky into WESOŁYCH ŚWIĄT.
//
// xmasScore.js has the shots, the flares and the rockets, xmasPyro.js draws them, xmas_music.mp3 is made from the
// same score (scripts/build_xmas_music.mjs) and leads the film's clock. This module: the camera, the light, the
// people, the layer over the picture and the skipping. It borrows the stadium's own lamps (no new light: no shader
// is rebuilt) and gives everything back at the end.
import * as THREE from 'three';
import '../../ui/xmasFilm.css';
import { StadiumCrowd, createFanLook } from '../crowd.js';
import { applyAmpSalute } from '../ampCelebrations.js';
import { IntroDragon, loadDragonAsset } from '../dragon.js';
import { SantaHat } from '../santaHat.js';
import { isLowEnd } from '../perfTier.js';
import { AMP_WISLA } from '../../game/ampSquad.js';
import { BF_PLAYERS } from '../../game/bfSquad.js';
import { PHONE_PORTRAIT_MQ } from '../../game/mobileFullscreen.js';
import { listGamepads } from '../../game/virtualPads.js';
import { t } from '../../i18n.js';
import { DRAGON_FLIGHT, FILM_END, FOUNTAINS, SHOTS, SKY, dragonAt, flares, seeded, shotAt, watchers } from './xmasScore.js';
import { FireShow, RaceField, SkyWishes } from './xmasPyro.js';

const MUSIC_URL = `${import.meta.env.BASE_URL}assets/audio/xmas_music.mp3`;
const FADE_IN = 1.5; // (the loading card fades out over the black first)
const FADE_OUT = 1.6;
const SKIP_FADE = 0.45;
const WIND = [0.75, 0.12, -0.55]; // the smoke drifts one way over the whole bowl

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
/** The middle of the lads' two rows on the centre circle, and who stands where in them: [squad, slug, x, z]. */
const HUDDLE = Object.freeze({ x: 0, z: 0 });
/** Her hat, in the dragon head's own space (model units, scene/dragon.js). */
const DRAGON_HAT = Object.freeze({ at: [0, 0.009, -0.002], tilt: -0.25, size: 0.031 });
const LADS = Object.freeze([
  ['wisla', 'rodado', 1.0, 0], ['bf', 'ryszka', 0.9, 1.75], ['amp', 'rosiek', 0.7, -1.95], ['wisla', 'uryga', 0.6, 3.5],
  ['bf', 'jung', 0.5, -3.8], ['amp', 'tokarski', 0.3, 5.35], ['wisla', 'carbo', 0.2, -5.5],
  ['bf', 'olech', -1.3, 0.95], ['amp', 'kozuch', -1.35, -1.1], ['wisla', 'ertlthaler', -1.45, 2.75],
  ['bf', 'pajor', -1.45, -2.95], ['amp', 'kaplon', -1.6, 4.6], ['wisla', 'jaroch', -1.6, -4.7],
]);

/**
 * The lens at `t`: position, look-at, fov, roll. Every shot drifts slowly the whole time, like the drone and the
 * hand-held camera of the club's film. Pure (numbers in, numbers out).
 */
export function xmasCamera(time, aspect = 16 / 9) {
  const s = shotAt(time);
  const k = clamp((time - s.from) / (s.to - s.from), 0, 1);
  const L = (a, b) => a.map((v, i) => lerp(v, b[i], k));
  const wide = clamp((16 / 9 / aspect) ** 0.6, 0.8, 1.35); // a narrower screen: a wider lens
  let pos;
  let look;
  let fov = 45;
  let roll = 0;
  switch (s.id) {
    case 'naroznik':
      pos = L([-22.5, 35.6, -19.6], [-19.5, 33.2, -17.8]);
      look = L([14, 1, 8], [15, 1, 8]);
      fov = 58;
      break;
    case 'druzyny': {
      // along their faces, the flares of stand G behind them
      pos = [HUDDLE.x + lerp(8.6, 9.4, k), lerp(1.35, 1.75, k), HUDDLE.z + lerp(-5.2, 3.4, k)];
      look = [HUDDLE.x, 1.85, HUDDLE.z + lerp(-2.6, 1.3, k)];
      fov = 40;
      break;
    }
    case 'zdaleka':
      pos = L([-128, 50, 5], [-137, 57, 2]);
      look = [6, lerp(12, 15, k), 0];
      fov = 40;
      break;
    case 'gwiazda':
      pos = L([5, 1.7, 9.5], [8.5, 1.9, 7.5]);
      look = L([44, 9.2, 2.6], [44, 9.2, 1.4]);
      fov = 50;
      roll = -0.02;
      break;
    case 'trybuna':
      pos = L([-6, 2.5, -9], [2, 2.3, -8]);
      look = L([-4, 7.4, 30], [6, 7.2, 30]);
      fov = 47;
      roll = 0.035;
      break;
    case 'zgory':
      pos = L([-70, 47, 1.5], [-64, 43.5, 0]);
      look = [6, -4, 0];
      fov = 50;
      break;
    case 'mlyn':
      pos = L([-25, 3.0, 13], [-22, 2.8, 10]);
      look = L([40, 9, 9], [40, 9.5, -6]);
      fov = 44;
      roll = 0.02;
      break;
    case 'niebo':
      pos = L([-26, 40, -4], [-23, 43, -2]);
      look = L([44, 64, 3], [44, 67, 2]);
      fov = 58;
      break;
    case 'trybuna2':
      pos = L([9, 2.4, -8], [5, 2.6, -9]);
      look = L([3, 7.6, 30], [-3, 7.8, 30]);
      fov = 49;
      roll = -0.03;
      break;
    case 'ludzie':
      pos = L([-13, 1.4, -5.5], [-12.4, 1.45, -5]);
      look = L([8, 6.2, 5], [8, 7.4, 5]);
      fov = 52;
      break;
    case 'maszty':
      pos = L([4, 41, -98], [-3, 44, -94]);
      look = L([0, 50, 0], [0, 53, 0]);
      fov = 47;
      break;
    case 'zloto':
      pos = L([-1, 1.8, -17], [1.5, 1.8, -15]);
      look = L([0, 29, 26], [0, 33, 26]);
      fov = 66;
      break;
    case 'fontanny':
      pos = L([-21, 1.7, 3], [-19, 1.7, 1]);
      look = L([18, 7.5, -0.6], [18, 9.5, 0]);
      fov = 55;
      break;
    default: {
      // the sky over the Młyn: up from the pitch, then an almost still drift
      const up = smooth(36, 39.2, time);
      const on = clamp((time - 36) / (FILM_END - 36), 0, 1);
      pos = [lerp(-19, -24, up) + on * 3, lerp(1.7, 4.6, up), lerp(1, 0, up)];
      look = [lerp(18, SKY.X, up), lerp(9.5, SKY.Y - 6.5, up), 0];
      // the words always fit the screen's width
      const dist = SKY.X + 22;
      const need = (2 * Math.atan((SKY.WIDTH * 0.56) / (dist * aspect)) * 180) / Math.PI;
      fov = lerp(55, Math.max(47, need), up);
      return { id: s.id, pos, look, fov, roll: 0 };
    }
  }
  return { id: s.id, pos, look, fov: fov * wide, roll };
}

export class XmasFilm {
  /** @param {{ world: object, audio?: object, roster?: object[] }} o */
  constructor({ world, audio = null, roster = [] } = {}) {
    this.world = world;
    this.audio = audio;
    this.roster = roster;
    this.phase = 'idle'; // 'idle' | 'ready' | 'film' | 'out'
    this.t = 0;
    this.low = isLowEnd();
    this.cam = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0, shot: 'spin' };
    this.uniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector3(...WIND) }, uFlash: { value: new THREE.Color(0, 0, 0) } };
    this._flash = new THREE.Color();
    this._music = null; // the decoded mp3
    this._musicReady = this._loadMusic();
    this._upright = typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_PORTRAIT_MQ) : null;
    this._onKey = this._onKey.bind(this);
  }

  get active() {
    return this.phase === 'film' || this.phase === 'out';
  }

  async _loadMusic() {
    const ctx = this.audio?.ctx;
    if (!ctx) return;
    try {
      const res = await fetch(MUSIC_URL);
      if (!res.ok || /text\/html/i.test(res.headers.get('content-type') || '')) return;
      this._music = await ctx.decodeAudioData(await res.arrayBuffer());
    } catch (err) {
      console.warn('[Święta] music unavailable:', err);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Building it
  // ---------------------------------------------------------------------------------------------
  /**
   * Build everything and draw the film's hardest frames once under the loading card (the shaders compile there,
   * not in the picture). Resolves true when it can play.
   */
  async prepare({ musicWaitMs = 5000 } = {}) {
    const w = this.world;
    const st = w?.stadium;
    if (!st?.crowd?.kit || !w.playerFactory?.ready) return false;
    this.group = new THREE.Group();
    this.group.name = 'XmasFilm';
    w.scene.add(this.group);
    this._was = { daytime: w.dayLight?.kind || 'night', weather: w.weather?.kind || 'clear' };
    if (this._was.daytime !== 'night') w.setDaytime('night');
    if (this._was.weather !== 'clear') w.setWeather('clear');

    const list = flares({ low: this.low });
    const opts = { uniforms: this.uniforms, puffTex: w.pyro.puffTex, low: this.low };
    this.race = new RaceField({ list, ...opts });
    this.show = new FireShow(opts);
    this._font = document.fonts?.load?.('600 100px Archivo').catch(() => {});
    await Promise.race([this._font, new Promise((r) => setTimeout(r, 1500))]);
    this.wishes = new SkyWishes({ lines: t('WESOŁYCH ŚWIĄT').split(' '), ...opts });
    this.group.add(this.race.group, this.show.group, this.wishes.mesh);
    this._buildPeople(list);
    const asset = await Promise.race([loadDragonAsset(w.gltfLoader), new Promise((r) => setTimeout(r, musicWaitMs, null))]);
    if (asset) this._buildDragon(asset);
    this._takeLights();
    this._buildLayer();
    await Promise.race([this._musicReady, new Promise((r) => setTimeout(r, musicWaitMs))]);

    // the warm-up: a frame of every shot (a shot drawn for the first time in the film stalls a weak card)
    this.phase = 'ready';
    this._enter();
    this._step(2.5, 0.016);
    await this._compile();
    for (const at of [2.5, 4.5, 7, 10.5, 13, 16.5, 19, 22.6, 24.6, 26.5, 28.6, 31.4, 34.6, 40]) {
      this._step(at, 0.016);
      w.syncState(null, 0.016);
      await new Promise((r) => setTimeout(r, 0));
    }
    this._step(0, 0.016);
    return true;
  }

  /** Every shader in the background first (the way world.js does it for a match): on a player's very first visit
   *  drawing them straight away froze the page for many seconds. */
  async _compile() {
    const w = this.world;
    const r = w.renderer;
    if (typeof r?.compileAsync !== 'function') return;
    const prev = r.getRenderTarget();
    let all = null;
    try {
      r.setRenderTarget(w.postfx?.sceneTarget?.() ?? null);
      all = r.compileAsync(w.scene, w.cameraController.camera).catch(() => {});
    } catch {
      /* the frames below compile whatever is missing */
    } finally {
      r.setRenderTarget(prev);
    }
    try {
      w.postfx?.prewarm?.();
    } catch {
      /* the same */
    }
    await Promise.race([all, new Promise((ok) => setTimeout(ok, 30000))]);
  }

  _buildPeople(list) {
    const w = this.world;
    const st = w.stadium;
    // whoever holds the flares in the stands, and the dark row of people on the pitch: the crowd's own fans
    const r = seeded(1225);
    const places = [...list, ...watchers().map((p) => ({ ...p, onPitch: true }))];
    this.crowd = new StadiumCrowd({
      cutawaySide: st.cutawaySide,
      density: 'high',
      seats: (kit) =>
        places.map((p) => ({
          x: p.onPitch ? p.x : p.x + 0.35 * Math.cos(p.yaw),
          y: p.onPitch ? 0.02 : p.y - 2.05,
          z: p.onPitch ? p.z : p.z - 0.35 * Math.sin(p.yaw),
          yaw: p.yaw,
          scale: 0.96 + r() * 0.1,
          upperSide: 0,
          isUltra: false,
          standing: true,
          phase: r() * Math.PI * 2,
          bobSpeed: 1.2 + r() * 0.8,
          jumpAmp: 0.1,
          look: { ...createFanLook(r, { hairStyles: kit.hairKeys.length, faces: kit.faceCount }), hasRaisedScarf: false },
          hasRaisedScarf: false,
        })),
    });
    this.crowd.initWithKit(this.group, st.crowd.kit);

    // on the centre circle: the lads of Wisła's three teams side by side, football, blind futbol, amp futbol, all
    // in Santa hats, looking at the star in the Młyn and then up at the fireworks
    const f = w.playerFactory;
    this.people = [];
    LADS.forEach(([squad, slug, x, z], i) => {
      const from = squad === 'bf' ? BF_PLAYERS : squad === 'amp' ? AMP_WISLA : this.roster;
      const data = from.find((p) => p?.slug === slug);
      if (!data || (this.low && i % 4 === 3)) return;
      const v = f.createPlayerVisual({ id: `xmas_${squad}_${slug}`, team: 'red', slot: 1 + (i % 5), isGK: false, playerData: data });
      v.official = true; // (no team reactions of the match's)
      this.group.add(v.root);
      const p = {
        v,
        visual: v,
        amp: squad === 'amp',
        hat: v.nodes?.head ? new SantaHat(v.nodes.head, { instant: true }) : null,
        kind: i % 3,
        phase: r() * 6,
        gesture: { phase: r() * 3, period: 3.4 + r(), on: 0.75, weight: 0 }, // (the crutch up: ampCelebrations.js)
        pose: {},
        state: { id: v.id, team: 'red', pos: { x: HUDDLE.x + x, y: 0, z: HUDDLE.z + z }, vel: { x: 0, y: 0, z: 0 }, yaw: Math.PI / 2 + z * 0.035 + (r() - 0.5) * 0.16, speed: 0, animState: 'idle', isControlled: false, hasBall: false },
      };
      if (!p.amp) v.gesture = { pose: p.pose, w: 1 };
      this.people.push(p);
    });
  }

  /** The Smoczyca, in a Santa hat like everybody else. */
  _buildDragon(asset) {
    const d = new IntroDragon(asset);
    const cap = new THREE.Group();
    cap.position.set(...DRAGON_HAT.at);
    cap.rotation.x = DRAGON_HAT.tilt;
    cap.scale.setScalar(DRAGON_HAT.size);
    d.parts.head.add(cap);
    this.group.add(d.group, ...d.extras);
    this.dragon = { d, cap, hat: new SantaHat(cap, { instant: true }), st: { visible: false, mode: 'fly', pos: new THREE.Vector3() }, a: [0, 0, 0], b: [0, 0, 0] };
  }

  _fly(T, d) {
    const D = this.dragon;
    if (!D) return;
    const F = DRAGON_FLIGHT;
    const { st, a, b } = D;
    st.visible = T >= F.FROM && T < F.TO;
    if (st.visible) {
      dragonAt(T, a);
      st.pos.fromArray(a);
      dragonAt(T + 0.05, b);
      const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const beat = (T - F.FROM) / F.BEAT;
      const f = beat - Math.floor(beat);
      st.yaw = Math.atan2(x, z);
      st.pitch = -Math.atan2(y, Math.hypot(x, z)) * 0.8;
      st.bank = 0.22;
      st.scale = 1.3;
      st.phase = Math.PI * 2 * beat - 0.5 * Math.sin(Math.PI * 2 * f); // (up slowly, down fast)
      st.flapAmp = 0.55;
      st.glide = 0;
      st.lift = 1.9;
      st.fire = 0.8 * smooth(F.FIRE[0], F.FIRE[0] + 0.25, T) * (1 - smooth(F.FIRE[1] - 0.3, F.FIRE[1], T));
      st.sweep = 0.35 * smooth(F.ROAR - 0.3, F.ROAR + 0.4, T); // her head toward the lens
    } else st.fire = 0;
    D.d.update(d, st, this.world.cameraController?.camera || null);
    if (st.visible) D.hat.update?.(d, T);
  }

  // ---------------------------------------------------------------------------------------------
  // The light: the stadium's own lamps, borrowed
  // ---------------------------------------------------------------------------------------------
  _takeLights() {
    const st = this.world.stadium;
    const keep = (l) => l && { l, color: l.color.clone(), ground: l.groundColor?.clone() || null, intensity: l.intensity, pos: l.position.clone(), target: l.target?.position.clone() || null, angle: l.angle, penumbra: l.penumbra, distance: l.distance, decay: l.decay };
    this.lamps = {
      hemi: keep(st.hemiLight),
      key: keep(st.keyLight),
      fill: keep(st.fillLight),
      spots: (st.pitchSpots || []).map(keep),
      accents: (st.accentLights || []).map(keep),
      fog: this.world.scene.fog ? { color: this.world.scene.fog.color.clone(), density: this.world.scene.fog.density } : null,
      bg: this.world.scene.background?.isColor ? this.world.scene.background.clone() : null,
    };
  }

  _giveLights() {
    const L = this.lamps;
    if (!L) return;
    for (const k of [L.hemi, L.key, L.fill, ...L.spots, ...L.accents]) {
      if (!k) continue;
      k.l.color.copy(k.color);
      if (k.ground) k.l.groundColor.copy(k.ground);
      k.l.intensity = k.intensity;
      k.l.position.copy(k.pos);
      if (k.target) {
        k.l.target.position.copy(k.target);
        k.l.target.updateMatrixWorld();
      }
      if (k.angle != null) k.l.angle = k.angle;
      if (k.penumbra != null) k.l.penumbra = k.penumbra;
      if (k.distance != null) k.l.distance = k.distance;
      if (k.decay != null) k.l.decay = k.decay;
    }
    const s = this.world.scene;
    if (L.fog && s.fog) {
      s.fog.color.copy(L.fog.color);
      s.fog.density = L.fog.density;
    }
    if (L.bg) s.background.copy(L.bg);
    this.lamps = null;
  }

  /** Every frame after the world has set its own lamps (world.filmLight): red from the flares, the fireworks' colours. */
  _light() {
    const L = this.lamps;
    if (!L) return;
    const T = this.t;
    const shot = this.shot;
    const lit = smooth(0.1, 2.2, T); // the flares catching
    const g = this.world.postfx?.weatherGrade;
    if (g) Object.assign(g, { sat: 1.12, exposure: 0.85, bloom: 0.72, shaft: 0 });
    const flick = 0.93 + 0.05 * Math.sin(T * 27) + 0.04 * Math.sin(T * 41 + 1);
    const F = this._flash;
    const top = Math.max(F.r, F.g, F.b);
    if (top > 0.9) F.multiplyScalar(0.9 / top); // (the big one must not turn the night into day)
    const fk = Math.min(0.9, top);
    const near = shot === 'druzyny' || shot === 'ludzie' || shot === 'fontanny' || shot === 'gwiazda';
    const far = shot === 'naroznik' || shot === 'zdaleka' || shot === 'zgory' || shot === 'maszty';
    const red = lit * flick * (shot === 'ludzie' ? 0.3 : shot === 'fontanny' || shot === 'zyczenia' ? 0.6 : far ? 1.7 : 1);
    const put = (k, color, intensity) => {
      if (!k) return;
      k.l.color.setRGB(color[0], color[1], color[2]);
      k.l.intensity = intensity;
    };
    if (L.hemi) {
      // (more of it from below: the roofs stay dark from above, their undersides glow)
      put(L.hemi, [0.05 * red + F.r * 0.1 + 0.01, 0.002 * red + F.g * 0.07 + 0.013, 0.006 * red + F.b * 0.07 + 0.028], 1.35);
      L.hemi.l.groundColor.setRGB(0.16 * red + F.r * 0.05, 0.004 * red + F.g * 0.05, 0.005 * red + F.b * 0.05);
    }
    // the key light has the shadows: the star's blaze throws the lads' long ones; the fireworks from above later
    if (L.key) {
      if (shot === 'druzyny' || shot === 'gwiazda' || shot === 'mlyn') {
        put(L.key, [1, 0.06, 0.045], (shot === 'druzyny' ? 1.9 : 0.8) * flick);
        L.key.l.position.set(38, 15, -15);
      } else {
        put(L.key, fk > 0.01 ? [F.r / fk, F.g / fk, F.b / fk] : [1, 0.1, 0.08], fk * 0.5);
        L.key.l.position.copy(L.key.pos);
      }
    }
    put(L.fill, [1, 0.02, 0.02], 0.02 * red);
    // a pool of red round the lads, the two long stands, the star's blaze
    const S = [
      [[HUDDLE.x + 4, 8.5, HUDDLE.z], [HUDDLE.x, 0, HUDDLE.z], 1.12, near ? 60 : 16],
      [[14, 12, 0], [46, 9, 0], 0.62, 130],
      [[0, 14, 2], [0, 5, 34], 1.1, 70],
    ];
    L.spots.forEach((k, i) => {
      const s = S[i];
      if (!s) return;
      put(k, [1, 0.03, 0.022], s[3] * red);
      k.l.position.set(...s[0]);
      k.l.target.position.set(...s[1]);
      k.l.target.updateMatrixWorld();
      k.l.angle = s[2];
      k.l.penumbra = 0.9;
    });
    const A = [
      [-18, 7, -27], [18, 7, -27], [-18, 7, 27], [18, 7, 27], [43, 11, 0], [-42, 7, 0],
    ];
    L.accents.forEach((k, i) => {
      if (!A[i]) return;
      put(k, [1, 0.03, 0.022], (i === 4 ? 70 : 38) * red);
      k.l.position.set(...A[i]);
    });
    const s = this.world.scene;
    if (L.bg) s.background.setRGB(0.0016 + 0.004 * red + F.r * 0.004, 0.002 + F.g * 0.004, 0.0045 + F.b * 0.004);
    if (s.fog && L.fog) {
      const haze = (shot === 'trybuna' || shot === 'trybuna2' || shot === 'mlyn' ? 0.0085 : shot === 'gwiazda' ? 0.005 : shot === 'druzyny' ? 0.006 : 0.0021) * lit;
      s.fog.color.setRGB(0.004 + 0.055 * red * (haze > 0.003 ? 1 : 0.2), 0.002, 0.005);
      s.fog.density = Math.max(0.0015, haze);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // The layer over the picture
  // ---------------------------------------------------------------------------------------------
  _buildLayer() {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const el = document.createElement('div');
    el.className = `xf-root${coarse ? ' is-touch' : ''}`;
    el.innerHTML = `
      <div class="xf-bar xf-bar-top"></div><div class="xf-bar xf-bar-bottom"></div>
      <p class="xf-wishes">${t('WESOŁYCH ŚWIĄT')}</p>
      <div class="xf-fade"></div>
      <button type="button" class="xf-skip">${t('Pomiń')}</button>`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', t('Świąteczna scena'));
    document.body.appendChild(el);
    this.el = el;
    this.fade = el.querySelector('.xf-fade');
    el.querySelector('.xf-skip').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.skip();
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.target?.closest?.('.xf-skip')) return;
      e.preventDefault();
      this._press();
    });
  }

  _onKey(e) {
    if (!this.active) return;
    if (!['Enter', 'NumpadEnter', 'Space', 'Escape'].includes(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // (not the menu waiting under it)
    if (e.repeat) return;
    this._press();
  }

  /** A tap or a key: with the sound still locked by the browser the first one only lets it in, else it skips. */
  _press() {
    const ctx = this.audio?.ctx;
    if (ctx && ctx.state === 'suspended' && !this._unlocked) {
      this._unlocked = true;
      this.audio.unlock?.();
      ctx.resume?.().catch?.(() => {});
      return;
    }
    if (this.t > 0.6) this.skip();
  }

  _pollPad() {
    let down = false;
    for (const p of listGamepads()) if (p?.buttons?.[0]?.pressed || p?.buttons?.[9]?.pressed) down = true;
    if (down && this._padUp) this._press(); // (a button held since before the film does not count)
    this._padUp = !down;
  }

  // ---------------------------------------------------------------------------------------------
  // Running it
  // ---------------------------------------------------------------------------------------------
  _enter() {
    const w = this.world;
    this._crowdWasEmpty = Boolean(w.stadium.crowd.empty);
    w.stadium.crowd.setEmpty(true);
    this._lightsOut();
    w.hideDecor = true;
    w.setBlackout?.(1);
    w.filmLight = () => this._light();
    w.cameraController?.setCinematic?.(this.cam);
  }

  /** Everything that glows by itself goes out: the boards, the scoreboards, the lamps under the roofs, the lounges, the sky. */
  _lightsOut() {
    const w = this.world;
    const st = w.stadium;
    const undo = (this._undo = []);
    const strips = /LED|Amber|Warm/i;
    const dark = (this._dark = new THREE.MeshStandardMaterial({ color: 0x0a0b0f, roughness: 0.35, metalness: 0.1 }));
    const seen = new Set();
    st.group.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const from = o.parent?.name || '';
      if (o.material.isShaderMaterial && (from === 'LedBoards' || from === 'ExecutiveBoxes')) {
        const m = o.material;
        o.material = dark;
        undo.push(() => (o.material = m));
        return;
      }
      for (const m of [].concat(o.material)) {
        if (!m.emissive || seen.has(m)) continue;
        seen.add(m);
        if (strips.test(m.name || '') && from !== 'StadiumSurroundings') {
          const was = m.color.clone();
          m.color.multiplyScalar(0.06);
          undo.push(() => m.color.copy(was));
        }
        const e = m.emissiveIntensity;
        if (!e || !(m.emissive.r + m.emissive.g + m.emissive.b)) continue;
        m.emissiveIntensity = e * (from === 'StadiumSurroundings' ? 0.3 : 0.03);
        undo.push(() => (m.emissiveIntensity = e));
      }
    });
    const hide = (o) => {
      if (!o?.visible) return;
      o.visible = false;
      undo.push(() => (o.visible = true));
    };
    hide(st.skyDome);
    hide(w.lightShow?.group);
    st.group.traverse((o) => /^SectorLamps/.test(o.name) && hide(o));
    for (const fs of st.floodlightSprites || []) hide(fs.sprite);
    const g = w.postfx?.weatherGrade;
    if (g) {
      const was = { sat: g.sat, exposure: g.exposure, bloom: g.bloom, shaft: g.shaft };
      undo.push(() => Object.assign(g, was));
    }
    const force = w.postfx?._forced;
    if (force) {
      w.postfx._forced = { flare: 0, streak: 0 }; // (no blue lens streaks: the club's film has none)
      undo.push(() => (w.postfx._forced = force));
    }
  }

  /** After prepare(): from the first frame. onEnd(): over or skipped, the screen is black. */
  play({ onEnd = null } = {}) {
    if (this.phase !== 'ready') return false;
    this.onEnd = onEnd;
    this.phase = 'film';
    this.t = 0;
    this._padUp = false;
    this.el.classList.add('is-on');
    this.fade.style.opacity = '1';
    window.addEventListener('keydown', this._onKey, true);
    if (!this._upright?.matches) this._startMusic(0);
    this._step(0, 0.016);
    return true;
  }

  _startMusic(offset) {
    const ctx = this.audio?.ctx;
    const out = this.audio?.masterGain;
    if (!ctx || !out || !this._music) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const gain = ctx.createGain();
      gain.gain.value = 0.85;
      gain.connect(out);
      const src = ctx.createBufferSource();
      src.buffer = this._music;
      src.connect(gain);
      src.start(0, offset);
      this.sound = { src, gain, zero: ctx.currentTime - offset };
    } catch {
      this.sound = null; // the picture alone
    }
  }

  _stopMusic(sec) {
    const s = this.sound;
    this.sound = null;
    if (!s) return;
    const now = this.audio.ctx.currentTime;
    s.gain.gain.setValueAtTime(s.gain.gain.value, now);
    s.gain.gain.linearRampToValueAtTime(0.0001, now + sec);
    setTimeout(() => {
      try {
        s.src.stop();
      } catch {
        /* over already */
      }
      s.src.disconnect();
      s.gain.disconnect();
    }, sec * 1000 + 80);
  }

  /** Each frame, before world.syncState (main.js). */
  update(dt) {
    if (!this.active) return;
    // a phone held upright shows "turn your phone sideways" over everything: the film waits for it
    if (this._upright?.matches && this.phase === 'film') {
      this._held = true;
      this._stopMusic(0.15);
      this._step(this.t, 0);
      return;
    }
    if (this._held) {
      this._held = false;
      this._startMusic(this.t);
    }
    const d = clamp(dt || 0, 0, 0.05);
    this.t += d;
    // the soundtrack leads: small differences are eased out, a big one (the tab was away) is jumped over
    const ctx = this.audio?.ctx;
    if (this.sound && ctx?.state === 'running') {
      const late = ctx.currentTime - (ctx.outputLatency || 0) - this.sound.zero - this.t;
      this.t += Math.abs(late) > 0.3 ? late : late * 0.08;
    }
    if (this.t < 0) this.t = 0;
    if (this.phase === 'film') {
      this._pollPad();
      if (this.t >= FILM_END) {
        this._finish();
        return;
      }
      this.fade.style.opacity = Math.max(1 - smooth(0.45, FADE_IN, this.t), smooth(FILM_END - FADE_OUT, FILM_END - 0.1, this.t)).toFixed(3);
    } else {
      this._outT += d;
      this.fade.style.opacity = Math.max(Number(this.fade.style.opacity) || 0, clamp(this._outT / SKIP_FADE, 0, 1)).toFixed(3);
      if (this._outT >= SKIP_FADE) {
        this._finish();
        return;
      }
    }
    this._step(this.t, d);
  }

  skip() {
    if (this.phase !== 'film') return;
    this.phase = 'out';
    this._outT = 0;
    this._stopMusic(SKIP_FADE);
  }

  _step(T, d) {
    this.t = T;
    const shot = shotAt(T).id;
    const cut = shot !== this.shot;
    this.shot = shot;
    const w = this.world;
    this.uniforms.uTime.value = T;
    FireShow.flash(T, this._flash);
    if (shot === 'zyczenia') this._flash.multiplyScalar(0.18); // (the biggest burst of all: the stands stay red under it)
    this.uniforms.uFlash.value.copy(this._flash);

    // the lens
    const cam = w.cameraController?.camera;
    const c = xmasCamera(T, cam?.aspect || 16 / 9);
    const hand = shot === 'druzyny' || shot === 'gwiazda' || shot.startsWith('trybuna') || shot === 'mlyn' || shot === 'ludzie' || shot === 'fontanny' ? 1 : 0.25;
    const dist = Math.hypot(c.look[0] - c.pos[0], c.look[1] - c.pos[1], c.look[2] - c.pos[2]);
    this.cam.position.set(c.pos[0], c.pos[1] + Math.sin(T * 1.9) * 0.02 * hand, c.pos[2]);
    this.cam.lookAt.set(c.look[0] + Math.sin(T * 1.1) * 0.004 * dist * hand, c.look[1] + Math.sin(T * 1.45 + 1) * 0.004 * dist * hand, c.look[2] + Math.cos(T * 0.9) * 0.003 * dist * hand);
    this.cam.fov = c.fov;
    this.cam.roll = c.roll;
    w.postfx?.setFocus?.(null);

    // the lads: a wave to the stands, then heads up for the fireworks
    const up = smooth(20.5, 21.5, T);
    const seen = shot !== 'niebo' && shot !== 'maszty' && shot !== 'zloto' && shot !== 'trybuna' && shot !== 'trybuna2';
    for (const p of this.people) {
      const v = p.v;
      v.root.visible = seen;
      if (!seen) continue;
      const b = Math.sin(T * 5.2 + p.phase);
      const calm = 0.5 + 0.5 * Math.sin(T * 1.7 + p.phase);
      if (!p.amp) {
        const wave = p.kind === 0 ? 1 : p.kind === 1 ? up : 0;
        Object.assign(p.pose, {
          nod: -0.05 - up * (0.3 + 0.05 * calm),
          armR: lerp(0.03, -2.75, wave),
          sprR: lerp(-0.06, -0.3 + 0.16 * b, wave),
          elbR: lerp(0.12, 0.35, wave),
          armL: lerp(0.03, -2.65, p.kind === 1 ? up : 0),
          sprL: lerp(0.06, 0.3 - 0.14 * b, p.kind === 1 ? up : 0),
          elbL: 0.14,
        });
      }
      v.sync(p.state, d, { elapsed: T, yawConvention: 'z_forward' });
      for (const key of ['controlRingGroup', 'passRingMesh', 'hintRingMesh', 'teamRingMesh', 'nametagSprite']) if (v[key]) v[key].visible = false;
      if (p.amp && v.poseCelebration) applyAmpSalute(p, T, d, true);
      v.faceExprOverride = 'big_smile';
      p.hat?.update?.(d, T);
    }

    this._fly(T, d);
    this.crowd?.update(d);
    if (cut && this.crowd) this.crowd._lastPrepMs = -1;
    this.wishes.mesh.visible = T >= SKY.AT - 0.1;
    this.race.group.visible = shot !== 'niebo' && shot !== 'zloto';
  }

  // ---------------------------------------------------------------------------------------------
  // The end
  // ---------------------------------------------------------------------------------------------
  _finish() {
    if (!this.active) return;
    this.phase = 'idle';
    this._stopMusic(0.2);
    this.fade.style.opacity = '1';
    const cb = this.onEnd;
    this.onEnd = null;
    this.dispose({ keepLayer: true });
    cb?.();
    // the menu comes out of the black
    const el = this.el;
    this.el = null;
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 700);
  }

  dispose({ keepLayer = false } = {}) {
    window.removeEventListener('keydown', this._onKey, true);
    const w = this.world;
    this.phase = 'idle';
    w.filmLight = null;
    w.setBlackout?.(0);
    w._applyBlackout?.(); // (now: it writes back what it found, maybe already dimmed; the film's own copies come after it)
    this._giveLights();
    w.hideDecor = false;
    if (w.cameraController?.cinematic === this.cam) w.cameraController.setCinematic(null);
    if (this._crowdWasEmpty !== undefined) w.stadium?.crowd?.setEmpty(this._crowdWasEmpty);
    for (const back of this._undo || []) back();
    this._undo = null;
    this._dark?.dispose();
    for (const p of this.people || []) {
      p.hat?.dispose?.();
      p.v.root.removeFromParent();
      p.v.dispose?.();
    }
    this.people = [];
    this.dragon?.hat.dispose?.();
    for (const o of this.dragon?.d.extras || []) o.removeFromParent();
    this.dragon?.d.dispose();
    this.dragon = null;
    this.crowd?.dispose?.();
    this.crowd = null;
    this.race?.dispose();
    this.show?.dispose();
    this.wishes?.dispose();
    this.group?.removeFromParent();
    if (this._was && this._was.daytime !== 'night') w.setDaytime(this._was.daytime);
    if (this._was && this._was.weather !== 'clear') w.setWeather(this._was.weather);
    w.syncState?.(null, 0.001); // (the blackout gives its lamps back on the next frame: the menu draws none)
    this._music = null;
    if (!keepLayer) {
      this.el?.remove();
      this.el = null;
    }
  }
}

export { FOUNTAINS, SHOTS };
