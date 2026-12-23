// BLIND FUTBOL's own short intro (main.js startBlind), before the kickoff. The match stands still (preUpdate
// returns 0, like ROZWAŁKA's film) while:
//
//   out     both teams come out of the tunnel in file, each man's hand on the shoulder of the one ahead, the
//           coach leading (the way a blind football side walks on) with the staff's man behind him, and fan out
//           along one line
//   squad   the camera goes along the line, face by face: number, surname, what he does; no blindfolds yet, so
//           the lads can be seen. The spare man of the pick is in the line too (nobody of the squad left out)
//   joke    close on Ryszka, when the speech comes to him
//   both    the two teams wide, the stands up; a dip to black and the kickoff
//
// Over it Marcin Ryszka's speech (game/blindCommentary.js): the shots last as long as its parts
// (BF_INTRO_MARKS), and at "Zamknijcie oczy" the screen goes dark until "To Reymonta". With no voice the
// film is short and silent, as BF_INTRO says.
//
// Skippable at any time (Space / Enter / Esc, a tap, the pad's A / Start, the button). Its own figures; the
// match's players, guides and coaches are hidden while it runs.
import * as THREE from 'three';
import '../ui/blindIntro.css';
import { BF_INTRO_MARKS } from '../game/blindCommentary.js';
import { BF_COACHES, BF_PLAYERS, BF_STAFF } from '../game/bfSquad.js';
import { listGamepads } from '../game/virtualPads.js';
import { getShirtNumber, getSurname } from '../ui/playerHelpers.js';
import { t } from '../i18n.js';
import { dressStaff } from './blindFootballFx.js';
import { BF_NAVY, BF_TROUSERS, bfCoachData, bfStaffData, dressCoach } from './coach.js';
import { applyIntroGesture } from './introGestures.js';
import { createInflatableTunnel } from './introProps.js';
import { LINEUP, TUNNEL } from './introShots.js';

export const BF_INTRO = Object.freeze({
  SPEED: 2.7, // m/s, the walk
  HEAD: 3.2, // m: the leaders are this far out already on the first frame
  GAP: 1.55, // m between two men, in the file and in the line (an arm reaches the shoulder ahead)
  INNER: 2.0, // |x| of the innermost man of each team in the line
  WALK_SEC: 6.2,
  FACE_SEC: 0.75, // the camera's time on one face
  BOTH_SEC: 2.4,
  DIP: 0.28, // the fade at a cut and at the ends
  CAM_BACK: 4.0, // m in front of the line, on the faces
  LEAD: 0.5, // s of picture before the speech starts
  WAIT: 4, // s the film waits at the start for the speech to load, at most
});

/** The film's times in seconds, for `faces` in the line. voiced: to the speech. Pure. */
export function blindTimeline(faces, voiced) {
  const B = BF_INTRO;
  if (!voiced) {
    const joke = B.WALK_SEC + faces * B.FACE_SEC;
    return { lead: 0, walk: B.WALK_SEC, face: B.FACE_SEC, joke, eyes: joke, open: joke, end: joke + B.BOTH_SEC, speed: B.SPEED };
  }
  const M = BF_INTRO_MARKS;
  const walk = B.LEAD + 15.2; // ("...zrobi się cicho")
  const joke = B.LEAD + M.joke;
  return {
    lead: B.LEAD,
    walk,
    face: (joke - walk) / Math.max(1, faces),
    joke,
    eyes: B.LEAD + M.eyes,
    open: B.LEAD + M.play,
    end: B.LEAD + M.end + 0.9,
    speed: (B.SPEED * B.WALK_SEC) / (walk - 1.6), // (the same way out, strolled)
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

const WAVES = ['wave', 'grin', 'fistPump', 'wink', 'clap', 'point'];

/**
 * Who walks out, in file order for each team (the coach first, then the staff's man): { red: [...],
 * blue: [...] } of { data, team, coach, staff, isGK, role }. The men of the squad in neither side (the pick's spare) close Wisła's
 * file. Pure.
 */
export function blindCast(redSquad = [], blueSquad = []) {
  const playing = (squad) => [0, 1, 2, 3, 5].map((i) => squad?.[i]).filter(Boolean);
  const man = (data, team, role) => ({ data, team, coach: false, isGK: Boolean(data.isGK), role });
  const coach = (team) => ({ data: BF_COACHES[team], team, coach: true, isGK: false, role: team === 'red' ? 'coach' : 'coach2' });
  const staff = (team) => ({ data: BF_STAFF[team], team, coach: false, staff: true, isGK: false, role: BF_STAFF[team].role });
  const red = playing(redSquad);
  const blue = playing(blueSquad);
  const used = new Set([...red, ...blue].map((p) => p.slug));
  const spare = BF_PLAYERS.filter((p) => !used.has(p.slug));
  const role = (p) => (p.isGK ? 'keeper' : 'field');
  return {
    red: [coach('red'), staff('red'), ...red.map((p) => man(p, 'red', role(p))), ...spare.map((p) => man(p, 'red', 'spare'))],
    blue: [coach('blue'), staff('blue'), ...blue.map((p) => man(p, 'blue', role(p)))],
  };
}

/** A team's way out: from the tunnel to just short of the line, then along it outwards. side: -1 red, +1 blue. */
export function blindPath(side, count) {
  const end = BF_INTRO.INNER + (count - 1) * BF_INTRO.GAP;
  const z = LINEUP.z;
  const pts = [
    [0.75, -21.6],
    [0.75, TUNNEL.zMouth + 0.3],
    [0.8, -12.2],
    [1.0, z - 0.9],
    [1.9, z],
    [(1.9 + end) / 2, z],
    [end, z],
  ].map(([x, zz]) => new THREE.Vector3(side * x, 0, zz));
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  c.arcLengthDivisions = 300;
  return c;
}

export class BlindIntro {
  /**
   * @param {object} o
   * @param {object} o.engine MatchEngine
   * @param {import('./world.js').LegoNightWorld} o.world
   * @param {object} [o.fx] BlindFootballFx (the gate in the boards)
   * @param {object} [o.audio] MatchAudio
   * @param {import('../game/blindCommentary.js').BlindCommentary} [o.voice] the speech over the film
   * @param {object[]} [o.roster] (the coaches' face shapes)
   * @param {HTMLElement} [o.container]
   */
  constructor({ engine, world, fx = null, audio = null, voice = null, roster = [], container = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.fx = fx;
    this.audio = audio;
    this.voice = voice;
    this.roster = roster;
    this.phase = 'idle'; // 'idle' | 'film'
    this.t = 0;
    this.walkers = [];
    this.cam = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0 };
    this._buildHud(container);
    this._onKey = (e) => {
      if (this.phase === 'idle') return;
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space' || e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation(); // (not the pause menu, not a pass at the kickoff)
        if (!e.repeat) this.skip();
      }
    };
    window.addEventListener('keydown', this._onKey, true);
  }

  get active() {
    return this.phase !== 'idle';
  }

  _buildHud(container) {
    const root = document.createElement('div');
    root.className = 'bi-root';
    root.innerHTML = `
      <div class="bi-bar bi-bar-top"></div><div class="bi-bar bi-bar-bottom"></div>
      <div class="bi-cap" aria-hidden="true"><b class="bi-num"></b><div><span class="bi-name"></span><small class="bi-role"></small></div></div>
      <div class="bi-title" aria-hidden="true"><span>${t('Blind futbol')}</span><small>${t('Biała Gwiazda gra na słuch')}</small></div>
      <button type="button" class="bi-skip">${t('Pomiń')}</button>
      <div class="bi-fade"></div>`;
    (container || document.body).appendChild(root);
    this.root = root;
    const q = (s) => root.querySelector(s);
    this.el = { cap: q('.bi-cap'), num: q('.bi-num'), name: q('.bi-name'), role: q('.bi-role'), title: q('.bi-title'), fade: q('.bi-fade') };
    q('.bi-skip').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.skip();
    });
    root.addEventListener('pointerdown', (e) => {
      if (this.phase === 'idle' || e.target?.closest?.('.bi-skip')) return;
      e.preventDefault();
      this.skip();
    });
  }

  /** Right after the match is set up (main.js startBlind): the film, then onEnd(). False: no film. */
  play({ redSquad, blueSquad, onEnd = null } = {}) {
    const factory = this.world?.playerFactory;
    if (!this.engine || !factory || factory.ready === false || this.phase !== 'idle') return false;
    try {
      this._spawn(factory, blindCast(redSquad, blueSquad));
    } catch (err) {
      console.warn('[blind] intro not built:', err);
      this._disposeScene();
      return false;
    }
    this.onEnd = onEnd;
    this.phase = 'film';
    this.t = 0;
    this.tl = blindTimeline(this.line.length, Boolean(this.voice?.active));
    this._voiced = !this.tl.lead; // (the speech has been started, or there is none)
    this._waited = 0;
    this._resume = false;
    this._shot = null;
    this._face = -1;
    this.engine.userControlLock = true;
    this.fx?.setGate?.(true);
    this._showMatch(false);
    this.world.hideDecor = true;
    document.body.classList.add('smok-cine', 'bi-cine'); // (the match HUD goes)
    this.el.cap.classList.remove('is-on');
    this.el.title.classList.remove('is-on');
    this.el.fade.style.opacity = '1';
    this.root.classList.add('is-on');
    this.world.cameraController?.setCinematic?.(this.cam);
    this._step(0, 1 / 60);
    this.world.triggerCrowdExcitement?.(1);
    if (!this.tl.lead) this.audio?.playCheer?.(); // (a cheer would cover the greeting)
    return true;
  }

  _showMatch(on) {
    const w = this.world;
    if (w.playersGroup) w.playersGroup.visible = on;
    w.ballVisual?.setVisible?.(on);
  }

  _spawn(factory, cast) {
    this.group = new THREE.Group();
    this.group.name = 'BlindIntro';
    this.world.scene.add(this.group);
    this.tunnel = createInflatableTunnel(TUNNEL);
    this.group.add(this.tunnel.group);
    this.walkers = [];
    for (const team of ['red', 'blue']) {
      const list = cast[team];
      const side = team === 'red' ? -1 : 1;
      const path = blindPath(side, list.length);
      const length = path.getLength();
      list.forEach((m, i) => {
        const data = m.coach ? bfCoachData(team, this.roster) : m.staff ? bfStaffData(team, this.roster) : m.data;
        const visual = factory.createPlayerVisual({ id: `bf_intro_${team}_${i}`, team, slot: m.coach || m.staff ? 5 : m.isGK ? 0 : 1, isGK: m.isGK, playerData: data });
        if (m.coach) dressCoach(visual, { jacket: BF_NAVY, trousers: BF_TROUSERS });
        else if (m.staff) dressStaff(visual);
        visual.official = true; // (no team reactions of the match's)
        visual.root.visible = false;
        this.group.add(visual.root);
        this.walkers.push({
          ...m,
          i,
          path,
          length,
          stop: length - i * BF_INTRO.GAP,
          visual,
          state: { id: visual.id, team, pos: new THREE.Vector3(), vel: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, animState: 'idle', isControlled: false, hasBall: false },
          gesture: null,
        });
      });
    }
    // the line as the camera meets it, west to east
    this.line = [...this.walkers].sort((a, b) => a.path.getPointAt(a.stop / a.length).x - b.path.getPointAt(b.stop / b.length).x);
    this.line.forEach((w, k) => {
      w.gesture = { kind: WAVES[k % WAVES.length], phase: 0, period: 30, on: 0.9, weight: 1 };
    });
  }

  get duration() {
    return this.tl.end;
  }

  skip() {
    if (this.phase === 'idle' || this._skipping) return;
    this._skipping = true;
    this.voice?.stop();
    this.el.fade.style.opacity = '1';
    this._skipTimer = setTimeout(() => this._end(), BF_INTRO.DIP * 1000);
  }

  _disposeScene() {
    for (const w of this.walkers) {
      w.visual.root.removeFromParent();
      w.visual.dispose?.();
    }
    this.walkers = [];
    this.tunnel?.dispose?.();
    this.tunnel = null;
    this.group?.removeFromParent();
    this.group = null;
  }

  _end() {
    if (this.phase === 'idle') return;
    clearTimeout(this._skipTimer);
    this.phase = 'idle';
    this._skipping = false;
    if (this.voice?.introSpeaking) this.voice.stop();
    const w = this.world;
    this._disposeScene();
    this._showMatch(true);
    this.fx?.setGate?.(false);
    if (w.cameraController?.cinematic === this.cam) w.cameraController.setCinematic(null);
    w.postfx?.setFocus?.(null);
    w.hideDecor = false;
    this.engine.userControlLock = false;
    this.engine.input?.consumeActions?.();
    document.body.classList.remove('smok-cine', 'bi-cine');
    this.el.cap.classList.remove('is-on');
    this.el.title.classList.remove('is-on');
    this.el.fade.style.opacity = '0'; // the match fades in from the black
    setTimeout(() => {
      if (this.phase === 'idle') this.root.classList.remove('is-on');
    }, 500);
    const cb = this.onEnd;
    this.onEnd = null;
    cb?.();
  }

  /** The match was left (main.js leaveMatch) while the film ran: just stop. */
  cancel() {
    if (this.phase === 'idle') return;
    this.onEnd = null;
    this._end();
    this.root.classList.remove('is-on');
  }

  /** Each frame, before engine.update (main.js): 0 while the film runs. */
  preUpdate(dt) {
    if (this.phase === 'idle') return 1;
    if (this.engine.paused) {
      if (this.voice?.introSpeaking) {
        this.voice.stop();
        this._resume = true;
      }
      return 0;
    }
    if (this._resume) {
      this._resume = false;
      this.voice.playIntro(Math.max(0, this.t - this.tl.lead));
    }
    const d = clamp(dt || 0, 0, 0.05);
    this._pollPad();
    if (this._skipping) return 0;
    this.t += d;
    this._speak(d);
    if (this.t >= this.duration) this.skip();
    else this._step(this.t, d);
    return 0;
  }

  /** Start the speech on time (waiting for it to load), then keep the film to it. */
  _speak(d) {
    if (!this.tl.lead) return;
    if (!this._voiced && this.t >= this.tl.lead) {
      if (this.voice.playIntro(0)) this._voiced = true;
      else if ((this._waited += d) < BF_INTRO.WAIT) this.t = this.tl.lead;
      else this._voiced = true; // (no sound: the film goes on)
    }
    const at = this.voice.introTime();
    if (at != null) this.t = Math.max(this.t, this.tl.lead + at);
  }

  _pollPad() {
    let down = false;
    for (const p of listGamepads()) {
      if (p?.buttons?.[0]?.pressed || p?.buttons?.[9]?.pressed) down = true;
    }
    // (a press held from the menu does not count: only a new one)
    if (down && this._padUp) this.skip();
    this._padUp = !down;
  }

  _step(T, d) {
    const B = BF_INTRO;
    const tl = this.tl;
    const squad0 = tl.walk;
    const both0 = tl.eyes;
    const shot = T < squad0 ? 'out' : T < tl.joke ? 'squad' : T < both0 ? 'joke' : 'both';
    if (shot !== this._shot) {
      this._shot = shot;
      this.el.cap.classList.remove('is-on');
      // (the last shot looks from over the tunnel: not through its roof)
      this.tunnel.group.visible = shot !== 'both';
      if (shot === 'joke') this._caption(this._ryszka(), t('Przy mikrofonie'));
    }
    const opened = shot === 'both' && T >= tl.open;
    if (opened && !this.el.title.classList.contains('is-on')) {
      this.el.title.classList.add('is-on');
      this.world.triggerCrowdExcitement?.(1);
      this.audio?.playCheer?.();
    }
    // the dips: in from black, and round the cut to the faces (the men are moved to their places in the dark)
    // "Zamknijcie oczy": dark until "To Reymonta"
    const eyes = tl.open > tl.eyes ? smooth(tl.eyes - 0.1, tl.eyes + 0.4, T) * (1 - smooth(tl.open - 0.1, tl.open + 0.25, T)) : 0;
    const dip = Math.max(eyes, 1 - smooth(0, B.DIP * 2, T), 1 - clamp(Math.abs(T - squad0) / B.DIP, 0, 1), smooth(this.duration - B.DIP, this.duration, T));
    this.el.fade.style.opacity = String(dip.toFixed(3));
    this._walk(T, d, shot);
    this._camera(T, shot, squad0, both0);
  }

  _walk(T, d, shot) {
    const B = BF_INTRO;
    const face = shot === 'squad' ? this._face : -1;
    for (const w of this.walkers) {
      const out = B.HEAD + this.tl.speed * T - w.i * B.GAP;
      const s = shot === 'out' ? clamp(out, 0, w.stop) : w.stop;
      const v = w.visual;
      v.root.visible = shot !== 'out' || out > 0;
      if (!v.root.visible) continue;
      const st = w.state;
      const u = clamp(s / w.length, 0, 1);
      w.path.getPointAt(u, st.pos);
      const tan = w.path.getTangentAt(u);
      const moving = shot === 'out' && s < w.stop;
      // (in the line: round to the main stand (-z), where the camera is - in the dark of the cut)
      st.yaw = shot === 'out' ? Math.atan2(tan.x, tan.z) : Math.PI;
      st.speed = moving ? this.tl.speed : 0;
      st.animState = moving ? 'run' : 'idle';
      v.sync(st, d, { elapsed: T, yawConvention: 'z_forward' });
      for (const key of ['controlRingGroup', 'passRingMesh', 'hintRingMesh', 'teamRingMesh', 'nametagSprite']) if (v[key]) v[key].visible = false;
      if (moving && w.i > 0) this._handOn(v);
      else if (shot === 'squad' && this.line[face] === w) applyIntroGesture(w, (T - this.tl.walk) % this.tl.face, d, true);
      else if (shot === 'joke' && this._ryszka() === w) applyIntroGesture(w, Math.max(0, T - this.tl.joke - 3), d, true);
      else if (shot === 'both' && !w.coach && T >= this.tl.open) applyIntroGesture({ visual: v, gesture: w.cheer ||= { kind: 'fistPump', phase: w.i * 0.23, period: 30, on: 0.9, weight: 1 } }, T - this.tl.open, d, true);
    }
  }

  /** His right hand on the shoulder of the man ahead. */
  _handOn(v) {
    const n = v.nodes || {};
    if (n.armR) {
      n.armR.rotation.x = -1.45 * (v.limbSwingSign || 1);
      n.armR.rotation.z = 0;
    }
    if (n.elbowR) n.elbowR.rotation.x = -0.12;
  }

  _camera(T, shot, squad0, both0) {
    const B = BF_INTRO;
    const c = this.cam;
    const pos = c.position;
    const look = c.lookAt;
    let fov = 45;
    let focus = null;
    if (shot === 'out') {
      // from out on the pitch, a little to one side: the two files coming out of the tunnel towards the lens
      const k = smooth(0, squad0, T);
      pos.set(lerp(3.2, 6.2, k), lerp(2.6, 3.8, k), lerp(-8.6, -2.5, k));
      look.set(lerp(0, -0.4, k), lerp(1.5, 1.2, k), lerp(-17, -11, k));
      fov = lerp(44, 56, k);
    } else if (shot === 'squad') {
      // along the line: hold on a face, glide on to the next
      const u = (T - squad0) / this.tl.face;
      const i = Math.min(this.line.length - 1, Math.floor(u));
      const glide = smooth(0.34, 1, u - i);
      const here = this.line[i].state.pos.x;
      const next = this.line[Math.min(this.line.length - 1, i + 1)].state.pos.x;
      const x = lerp(here, next, glide);
      pos.set(x, 2.1, LINEUP.z - B.CAM_BACK);
      look.set(x, 1.74, LINEUP.z);
      fov = 33;
      focus = this.line[i].visual.root.position;
      if (i !== this._face) {
        this._face = i;
        this._caption(this.line[i]);
      }
    } else if (shot === 'joke') {
      // on Ryszka, creeping closer
      const man = this._ryszka();
      const k = smooth(this.tl.joke, both0, T);
      const x = man.state.pos.x;
      pos.set(x + lerp(0.5, 0.15, k), 2.05, LINEUP.z - lerp(3.6, 2.7, k));
      look.set(x, 1.76, LINEUP.z);
      fov = 33;
      focus = man.visual.root.position;
    } else {
      // both teams, from over the tunnel side
      const k = smooth(both0, this.duration, T);
      const dist = 10.2;
      const half = Math.max(...this.line.map((w) => Math.abs(w.state.pos.x))) + 1.1; // (the longer line, whole)
      const aspect = this.world.cameraController?.camera?.aspect || 16 / 9;
      pos.set(0, lerp(3.6, 6, k), LINEUP.z - lerp(dist - 1, dist + 0.3, k));
      look.set(0, 1.25, LINEUP.z);
      fov = clamp((2 * Math.atan2(half, dist * aspect) * 180) / Math.PI, 40, 80);
    }
    c.fov = fov;
    c.roll = 0;
    this.world.postfx?.setFocus?.(focus, 0.45);
  }

  /** The commentator's figure in the line (else the middle man). */
  _ryszka() {
    return this.line.find((w) => w.data?.slug === 'ryszka') || this.line[this.line.length >> 1];
  }

  _caption(w, role = null) {
    const ROLE = { coach: t('Trener'), coach2: t('Drugi trener'), keeper: t('Bramkarz'), field: t('Z pola'), spare: t('Rezerwowy'), physio: t('Fizjoterapeuta'), gkcoach: t('Trener bramkarzy') };
    const el = this.el;
    el.cap.classList.toggle('is-blue', w.team === 'blue');
    el.num.textContent = w.coach || w.staff ? '' : String(getShirtNumber(w.data) ?? '');
    el.name.textContent = w.coach || w.staff ? w.data.display : getSurname(w.data) || w.data.display;
    el.role.textContent = role || ROLE[w.role];
    el.cap.classList.remove('is-on');
    void el.cap.offsetWidth; // restart the slide
    el.cap.classList.add('is-on');
  }

  dispose() {
    window.removeEventListener('keydown', this._onKey, true);
    this.cancel();
    this.root?.remove();
  }
}
