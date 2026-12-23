// Pre-match intro cinematic ("HEJ WISŁA GOOOL!").
//   A  establishing orbit over the night stadium (fans streaming to the main gate below)
//   B  FPV drone dive: main gate → past the Okrąglak → over its roof → corner gap → pitch → tunnel
//   C  walkout: referee + both drafted sixes walk out of the inflatable tunnel in two columns, every player
//      with a mini Klocuch kid in his team's shirt at his side (KLOCKOWA ESKORTA, introShots.js ESCORT;
//      not on the low tier)
//   D  anthem lineup facing the main stand: slow dolly across the faces; on the climax a full look round
//      the bowl from the centre circle (stands, roof, floodlights, fireworks), then the wide shot
//   E  fade to black → match players at kickoff, cutaway on → fade in, normal kickoff
// All along: eight fans in red hold a giant red flag with the white star over the centre circle
// (introFlag.js), nearly still at first and billowing in waves while the anthem plays.
// Skippable at any moment (Space / Enter / Esc, pad A / Start, tap on touch, button).
//
// Owns only temporary objects (intro minifigs built with the regular PlayerMeshFactory,
// inflatable tunnel, gate fans, audio nodes, DOM layer) and disposes all of them on finish.
import '../ui/intro.css';
import * as THREE from 'three';
import {
  buildTimeline,
  buildWalkPlans,
  buildEscortPlans,
  cameraAt,
  escortState,
  ESCORT,
  CameraSmoother,
  createFpvRig,
  dragonState,
  makeDragonState,
  makePose,
  walkerState,
  horizonTilt,
  tiltLook,
  FINALE,
  TIFO_SHOT,
  TUNNEL,
} from './introShots.js';
import { IntroDragon, loadDragonAsset } from './dragon.js';
import { GateFans } from './introFans.js';
import { assignIntroGestures, applyIntroGesture } from './introGestures.js';
import { applyAmpSalute } from './ampCelebrations.js';
import { IntroFlag } from './introFlag.js';
import { MlynTifo } from './introTifo.js';
import { createInflatableTunnel } from './introProps.js';
import { dressReferee, pickRefereeData } from './refereeVisual.js';
import { TEAM_IDENTITY } from '../game/teamIdentity.js';
import { LYSY_NICK } from '../game/easterEggs.js';
import { t } from '../i18n.js';
import { listGamepads } from '../game/virtualPads.js';
import { isLowEnd } from './perfTier.js';

const ANTHEM_URL = `${import.meta.env.BASE_URL}assets/audio/anthem.mp3`;
const CUES_URL = `${import.meta.env.BASE_URL}assets/audio/anthem.json`;
const ROAR_URL = `${import.meta.env.BASE_URL}assets/audio/dragon_roar.mp3`;

const PRE_FADE = 0.45; // draft → black
const START_FADE = 1.1; // black → orbit
const CUT_FADE = 0.32; // walkout → lineup dip to black (each way)
const END_FADE = 0.6; // lineup → black
const POST_FADE = 0.6; // black → match
const SKIP_FADE = 0.35;

// KLOCKOWA ESKORTA: the kids' own look over a roster face: fair skin, no beard, a plain short cut in a natural
// colour, a smile (no grown-up's stubble or fancy hairdo on a mascot)
const KID_HAIR = ['short_crop', 'side_part_swept', 'fringe_straight', 'short_textured_crop'];
const KID_HAIR_HEX = ['#6A4E35', '#B6894D', '#3B2617', '#8A6A42', '#C9A36A', '#4B3524'];
const KID_SKIN = [
  ['light_nougat', '#F2C89E'],
  ['fair_nougat', '#F6D0AE'],
];
function kidLook(p, i) {
  const [skin, skinHex] = KID_SKIN[i % KID_SKIN.length];
  const hairHex = KID_HAIR_HEX[(i * 5 + 1) % KID_HAIR_HEX.length];
  return {
    ...(p || {}),
    display: '',
    surname: '',
    num: '',
    skin,
    skinHex,
    hairStyle: KID_HAIR[i % KID_HAIR.length],
    hairHex,
    browHex: hairHex,
    browStyle: 'straight',
    beard: 'none',
    beardHex: null,
    expr: i % 2 ? 'big_smile' : 'slight_smile',
  };
}

const isHtmlResponse = (res) => /text\/html/i.test(res.headers.get('content-type') || '');

function phraseTime(p) {
  if (Number.isFinite(p)) return p;
  if (p && typeof p === 'object') {
    for (const k of ['start', 't', 'time', 'at']) if (Number.isFinite(Number(p[k]))) return Number(p[k]);
  }
  return NaN;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export class IntroCinematic {
  /**
   * @param {{ world: import('./world.js').LegoNightWorld, audio?: any, roster?: any[] }} opts
   */
  constructor({ world, audio = null, roster = [] } = {}) {
    this.world = world;
    this.audio = audio;
    /** main.js: the fan from a Bricket link (introGuest.js), null without one */
    this.guest = null;
    this.roster = Array.isArray(roster) ? roster : [];

    this.active = false;
    this.phase = 'idle'; // 'pre' | 'run' | 'skip' | 'end' | 'post'
    this.t = 0;
    this.tl = null;
    this.fpv = createFpvRig();
    this.pose = makePose();
    this._aheadPose = makePose(); // (the horizon guard looks a moment ahead)
    this._tilt = null;
    this.smoother = new CameraSmoother();
    this.camPose = { position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 45, roll: 0, shot: '' };

    this.cues = null;
    this.anthemBuffer = null;
    // the dragon (dragon.js): optional, the intro simply ends on the anthem's wide shot without it
    this.dragonAsset = null;
    this.roarBuffer = null;
    this.dragon = null;
    this._dragonState = makeDragonState();
    this._assetsPromise = null;
    this._preload();

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._padPrev = new Map();

    if (import.meta.env?.DEV && typeof window !== 'undefined') window.__intro = this;
  }

  // -------------------------------------------------------------------------
  // Assets (anthem + cue sheet are optional; fallback timeline without them)
  // -------------------------------------------------------------------------
  _preload() {
    // Cue sheet gates the timeline (tiny JSON); the decoded anthem may land a bit later and is
    // then started with a catch-up offset.
    if (!this.cues) {
      this._assetsPromise = this._loadCues().then((cues) => {
        this.cues = cues;
      });
    }
    if (!this.anthemBuffer && !this._anthemLoading) {
      this._anthemLoading = true;
      this._loadAnthem().then((buf) => {
        this._anthemLoading = false;
        if (buf) this.anthemBuffer = buf;
      });
    }
    if (!this.dragonAsset && !this._dragonLoading) {
      this._dragonLoading = true;
      loadDragonAsset(this.world?.gltfLoader).then((asset) => {
        this._dragonLoading = false;
        this.dragonAsset = asset || null;
      });
    }
    if (!this.roarBuffer && !this._roarLoading) {
      this._roarLoading = true;
      this._loadSound(ROAR_URL).then((buf) => {
        this._roarLoading = false;
        if (buf) this.roarBuffer = buf;
      });
    }
    return this._assetsPromise;
  }

  async _loadCues() {
    try {
      const res = await fetch(CUES_URL, { cache: 'no-cache' });
      if (!res.ok || isHtmlResponse(res)) return null;
      const json = await res.json();
      return json && Number.isFinite(Number(json.duration)) ? json : null;
    } catch {
      return null;
    }
  }

  _loadAnthem() {
    return this._loadSound(ANTHEM_URL);
  }

  async _loadSound(url) {
    const ctx = this.audio?.ctx;
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok || isHtmlResponse(res)) return null;
      if (!ctx) return 'html'; // play through <audio> instead
      const arr = await res.arrayBuffer();
      return await ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------
  /**
   * Run the intro for a drafted match config.
   * @param {{ redSquad:any[], blueSquad:any[] }} config
   * @param {{ onStart?:Function, onCut:Function }} hooks onStart fires once the screen is black
   *   (hide menus); onCut fires at the final black frame — start the match there.
   */
  play(config, { onStart = null, onCut } = {}) {
    if (this.active) this._teardownScene();
    this.config = config || {};
    this.hooks = { onStart, onCut };
    this.active = true;
    this.phase = 'pre';
    this.t = -PRE_FADE;
    this.runTime = 0;
    this.skipFade = 0;
    this.postT = 0;
    this._started = false;
    this._assetsReady = false;
    this._anthemStarted = false;
    this._roarStarted = false;
    this._climaxFired = false;
    this._anthemCrowd = false;
    this._capKey = null;
    this._skipQueued = false;
    this._playStamp = typeof performance !== 'undefined' ? performance.now() : 0;

    // Re-check optional assets each match (they may have been added after boot)
    const p = this._preload();
    const timeout = new Promise((r) => setTimeout(r, 1500));
    Promise.race([p, timeout]).then(() => {
      this._assetsReady = true;
    });

    this._buildDom();
    this._capturePadBaseline();
    window.addEventListener('keydown', this._onKeyDown, true);
    // Touch/pen tap anywhere (window-level, so it works on hybrid touch laptops too)
    window.addEventListener('pointerdown', this._onPointerDown, true);
  }

  /**
   * Skip works from the very first frame. During the short pre-roll (fade to black while the
   * anthem cues load) it is queued and honoured the moment the screen is black — the scene is
   * then never built at all. The key/click/button press that STARTED the match can't leak in:
   * keydowns older than play() are ignored, gamepads need a fresh press (baseline), repeats
   * are ignored.
   */
  skip() {
    if (!this.active) return;
    if (this.phase === 'pre') {
      this._skipQueued = true;
      this.layer?.classList.remove('is-skippable');
      return;
    }
    if (this.phase !== 'run') return;
    this.phase = 'skip';
    this.skipFade = this._fadeOpacity();
    this._fadeAudio(SKIP_FADE + 0.25);
    this.layer?.classList.remove('is-skippable');
  }

  /** Per-frame; call before world.syncState(). */
  update(dt) {
    if (!this.active) return;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    if (this.phase === 'pre' || this.phase === 'run') this._pollGamepad();

    if (this.phase === 'pre') {
      this.t = Math.min(0, this.t + step);
      this._setFade(1 - Math.max(0, -this.t) / PRE_FADE);
      if (this.t >= 0 && this._skipQueued) {
        // Skipped before the first shot: screen is black now — go straight to the match
        try {
          this.hooks.onStart?.();
        } catch (err) {
          console.error('[Intro] onStart failed:', err);
        }
        this.phase = 'skip';
        this._finish();
        return;
      }
      if (this.t >= 0 && this._assetsReady) this._beginRun();
      return;
    }

    if (this.phase === 'post') {
      this.postT += step;
      this._setFade(1 - Math.min(1, this.postT / POST_FADE));
      if (this.postT >= POST_FADE) this._removeDom();
      return;
    }

    // Cinematic clock: low-passed frame time (a single slow frame must not jolt the drone),
    // softly re-synced to real time so the picture never drifts from the anthem.
    this.realT += step;
    this._sdt += (step - this._sdt) * 0.18;
    const drift = THREE.MathUtils.clamp((this.realT - this.t) * 0.08, -0.004, 0.004);
    const clockStep = Math.max(0.001, this._sdt + drift);
    this.t += clockStep;
    this.runTime += clockStep;
    const tl = this.tl;

    this._updateScene(clockStep);
    this._updateAudio();
    this._updateCaptions();

    if (this.progressEl) this.progressEl.style.transform = `scaleX(${Math.min(1, this.t / tl.end).toFixed(4)})`;

    if (this.phase === 'skip') {
      this.skipFade = Math.min(1, this.skipFade + clockStep / SKIP_FADE);
      this._setFade(this.skipFade);
      if (this.skipFade >= 1) this._finish();
      return;
    }

    this._setFade(this._fadeOpacity());
    if (this.t >= tl.end + END_FADE) this._finish();
  }

  dispose() {
    this._teardownScene();
    this._removeDom();
    this.active = false;
    if (typeof window !== 'undefined' && window.__intro === this) delete window.__intro;
  }

  // -------------------------------------------------------------------------
  // Run setup / teardown
  // -------------------------------------------------------------------------
  _beginRun() {
    this.phase = 'run';
    this.t = 0;
    this.realT = 0;
    this._sdt = 1 / 60;
    this.runTime = 0;
    // the Młyn's choreo: only before the first match of a Twierdza Reymonta attempt (introTifo.js)
    this._tifoOn = this.config.mode === 'fortress' && Number(this.config.fortress?.matchIndex) === 0;
    this._bengalsLit = false;
    // ?lysy (game/easterEggs.js): the cut away to the bald capo on his nest, when he is there (today's stadium)
    const capo = this.world?.stadium?.capo;
    this._capoOn = Boolean(capo?.bald && capo.group?.visible);
    // the fan from a Bricket link (introGuest.js), with people in the stands
    const crowd = this.world?.stadium?.crowd;
    this._guest = this.guest && crowd?.hide && !crowd.empty ? this.guest : null;
    this._perSide = this.config.amp ? 7 : 6; // AMP FUTBOL: seven a side walk out
    this.tl = buildTimeline(this.cues, { finale: Boolean(this.dragonAsset), tifo: this._tifoOn, capo: this._capoOn, guest: this._guest?.spot, perSide: this._perSide });
    this.smoother.reset();
    this._tilt = null;
    this._lineupCaptionAt = this._pickAnthemCaptionTime();
    this._captionList = this._captions();

    try {
      this.hooks.onStart?.();
    } catch (err) {
      console.error('[Intro] onStart failed:', err);
    }

    const world = this.world;
    // Full stadium while flying (no camera-side cutaway); match entities hidden
    world.setDraftMode?.(true);

    this.group = new THREE.Group();
    this.group.name = 'IntroCinematic';
    world.scene.add(this.group);

    this.tunnel = createInflatableTunnel(TUNNEL);
    this.group.add(this.tunnel.group);

    try {
      this.gateFans = new GateFans(world);
    } catch (err) {
      console.warn('[Intro] gate fans unavailable:', err);
      this.gateFans = null;
    }

    this._guest?.attach(this.group, crowd);
    this._spawnWalkers();
    // the giant red flag with the white star, held over the centre circle (waved through the anthem)
    try {
      const red = Array.isArray(this.config.redSquad) ? this.config.redSquad : [];
      const blue = Array.isArray(this.config.blueSquad) ? this.config.blueSquad : [];
      const used = new Set([...red, ...blue].map((p) => p?.slug).filter(Boolean));
      const ref = this.walkers?.find((w) => w.isRef);
      const refSlug = ref && this._refereeData(red, blue)?.slug;
      if (refSlug) used.add(refSlug);
      this._spawnEscort(used);
      this.flag = new IntroFlag({ factory: this.world.playerFactory, roster: this.roster, usedSlugs: used });
      this.group.add(this.flag.group);
    } catch (err) {
      console.warn('[Intro] centre flag unavailable:', err);
      this.flag = null;
    }
    // the dragon: over the roof crown in the opening shots, on the south roof for the finale
    this.dragon = null;
    if (this.dragonAsset) {
      try {
        this.dragon = new IntroDragon(this.dragonAsset);
        this.group.add(this.dragon.group, ...this.dragon.extras);
      } catch (err) {
        console.warn('[Intro] dragon unavailable:', err);
        this.dragon = null;
        this.tl = buildTimeline(this.cues, { tifo: this._tifoOn, capo: this._capoOn, guest: this._guest?.spot, perSide: this._perSide });
        this._lineupCaptionAt = this._pickAnthemCaptionTime();
        this._captionList = this._captions();
      }
    }
    this.tifo = null;
    if (this._tifoOn) {
      try {
        const aniso = world.renderer?.capabilities?.getMaxAnisotropy?.() || 4;
        this.tifo = new MlynTifo({ stadium: world.stadium, maxAnisotropy: Math.min(8, aniso), quality: world.postfx?.quality });
        this.tifo.attach(this.group);
      } catch (err) {
        console.warn('[Intro] Młyn choreo unavailable:', err);
        this.tifo = null;
      }
    }
    this._startAudio();

    this.layer?.classList.add('is-letterboxed', 'is-skippable');
    this._updateScene(1 / 60);
    world.cameraController?.setCinematic?.(this.camPose);
    this._prewarm();
  }

  /** Compile every intro material now (screen is black) so no shader compile hitches mid-flight. */
  _prewarm() {
    const world = this.world;
    const hidden = [];
    const show = (o) => {
      if (o && !o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    };
    this.walkers?.forEach((w) => show(w.visual.root));
    this.escort?.forEach((k) => show(k.visual.root));
    show(this.gateFans?.group);
    show(this.dragon?.group);
    this.dragon?.extras.forEach(show);
    try {
      world.cameraController.update(null, 0);
      world.renderer.compile(world.scene, world.cameraController.camera);
    } catch {
      // best effort
    }
    hidden.forEach((o) => {
      o.visible = false;
    });
  }

  _spawnWalkers() {
    const factory = this.world.playerFactory;
    this.walkers = [];
    if (!factory?.ready) return;
    const red = Array.isArray(this.config.redSquad) ? this.config.redSquad : [];
    const blue = Array.isArray(this.config.blueSquad) ? this.config.blueSquad : [];
    const plans = buildWalkPlans(this.config.amp ? { perSide: this._perSide, lane: 0.85 } : {});

    for (const plan of plans) {
      let playerData;
      let team = plan.team;
      let isRef = false;
      if (plan.team === 'ref') {
        isRef = true;
        team = 'red';
        playerData = this._refereeData(red, blue);
      } else {
        const squad = plan.team === 'red' ? red : blue;
        playerData = squad[plan.slot] || null;
      }
      const visual = factory.createPlayerVisual({
        id: `intro_${plan.key}`,
        team,
        slot: isRef ? 3 : plan.slot,
        isGK: !isRef && plan.slot === 0,
        playerData,
      });
      if (isRef) this._dressReferee(visual, playerData?.refereeKit);
      visual.root.visible = false;
      this.group.add(visual.root);
      this.walkers.push({
        plan,
        visual,
        isRef,
        st: { visible: false, x: 0, z: 0, yaw: 0, speed: 0, arrived: false },
        state: { id: visual.id, pos: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, animState: 'idle', isControlled: false },
        dist: 0,
        lastX: null,
        lastZ: null,
        anthemArm: 0,
      });
    }
    assignIntroGestures(this.walkers); // the lineup: everyone does a little something of his own
  }

  /**
   * KLOCKOWA ESKORTA: a mini Klocuch beside every player of both sixes, in his team's shirt (introShots.js
   * ESCORT). Only in the
   * R22 matches the film is made for (friendly / Twierdza, never Trening or ROZWAŁKA) and not on the low tier.
   * Faces from the roster (none of them on the pitch or under the flag: their slugs go into `used`), in the kids'
   * own look (kidLook: fair skin, no beard, a plain short cut).
   */
  _spawnEscort(used) {
    this.escort = [];
    const factory = this.world.playerFactory;
    const mode = this.config.mode;
    // (AMP FUTBOL: no kids, a crutch swings where a child would walk)
    const r22 = !this.config.amp && !this.config.mayhem && !this.config.training && (!mode || mode === 'friendly' || mode === 'fortress');
    if (!factory?.ready || !this.walkers?.length || !r22 || isLowEnd()) return;
    try {
      const plans = buildEscortPlans(this.walkers.map((w) => w.plan)); // both sixes
      const pool = this.roster.filter((p) => p?.slug && !used.has(p.slug) && p.pos !== 'Bramkarze');
      // each kid in his team's shirt: the outfield kit of that six (a Twierdza club's own kit, Wisła's black
      // variant), Wisła red / blue otherwise
      const teamKit = {};
      for (const team of ['red', 'blue']) {
        const squad = Array.isArray(this.config[`${team}Squad`]) ? this.config[`${team}Squad`] : [];
        const m = squad.find((q) => q && q.pos !== 'Bramkarze' && !q.isGK) || null;
        teamKit[team] = { kit: m?.kit || undefined, kitVariant: m?.kitVariant || undefined };
      }
      plans.forEach((plan, i) => {
        const p = pool.length ? pool[(i * 5 + 2) % pool.length] : null;
        if (p) used.add(p.slug);
        const visual = factory.createPlayerVisual({
          id: `intro_${plan.key}`,
          team: plan.team,
          slot: 1 + (plan.slot % 5),
          isGK: false,
          playerData: { ...kidLook(p, i), ...teamKit[plan.team] },
        });
        visual.root.scale.setScalar(ESCORT.scale);
        visual.root.visible = false;
        this.group.add(visual.root);
        this.escort.push({
          plan,
          visual,
          st: { visible: false, x: 0, z: 0, yaw: 0, speed: 0, arrived: false, phase: 'wait' },
          state: { id: visual.id, pos: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, animState: 'idle', isControlled: false },
          // waving to the Młyn (introGestures.js): most with the right hand, every third the arm up to the stand
          gesture: {
            kind: i % 3 === 2 ? 'toStands' : 'wave',
            phase: Math.random() * 2,
            period: 3.2 + Math.random() * 1.2,
            on: 0.8 + Math.random() * 0.1,
            weight: 0,
          },
        });
      });
    } catch (err) {
      console.warn('[Intro] escort unavailable:', err);
      this._disposeEscort();
    }
  }

  _updateEscort(t, step) {
    if (!this.escort?.length) return;
    const tl = this.tl;
    const inLineup = t >= tl.lineup0 - 0.4;
    for (const k of this.escort) {
      const st = escortState(k.plan, t, tl, k.st);
      const v = k.visual;
      v.root.visible = st.visible;
      if (!st.visible) continue;
      const s = k.state;
      s.pos.x = st.x;
      s.pos.z = st.z;
      s.yaw = st.yaw;
      const moving = st.speed > 0.01;
      // the gait locks its stride to a full-size figure's legs: the kid's short legs take quicker steps
      s.speed = moving ? st.speed / ESCORT.scale : 0;
      s.animState = moving ? 'run' : 'idle';
      v.sync(s, step, { elapsed: t, yawConvention: 'z_forward' });
      for (const key of ['controlRingGroup', 'passRingMesh', 'hintRingMesh', 'teamRingMesh', 'nametagSprite']) {
        if (v[key]) v[key].visible = false;
      }
      applyIntroGesture(k, t, step, st.arrived && inLineup);
    }
  }

  _disposeEscort() {
    for (const k of this.escort || []) {
      k.visual.root.parent?.remove(k.visual.root);
      k.visual.dispose();
    }
    this.escort = null;
  }

  _refereeData(red, blue) {
    // same face / hair as the match referee (scene/refereeVisual.js), who takes over at the kick-off
    return pickRefereeData(this.roster, red, blue);
  }

  _dressReferee(visual, kit) {
    dressReferee(visual, kit);
  }

  _teardownScene() {
    if (this.walkers) {
      for (const w of this.walkers) {
        w.visual.root.parent?.remove(w.visual.root);
        w.visual.dispose();
      }
      this.walkers = null;
    }
    this._disposeEscort();
    this.tunnel?.dispose();
    this.tunnel = null;
    this.flag?.dispose();
    this.flag = null;
    if (this.dragon) {
      for (const o of this.dragon.extras) o.parent?.remove(o);
      this.dragon.dispose();
      this.dragon = null;
    }
    this.gateFans?.dispose();
    this.gateFans = null;
    this.tifo?.dispose();
    this.tifo = null;
    this._guest?.detach();
    this._guest = null;
    this.world?.pyro?.clearBengals?.();
    if (this.group) {
      this.group.parent?.remove(this.group);
      this.group = null;
    }
    this.world?.stadium?.crowd?.setAnthemMode?.(false, { instant: true });
    this.world?.pyro?.clearFireworks?.();
    this._stopAudioNow();
  }

  _finish() {
    if (this.phase === 'post') return;
    const fadeSec = this.phase === 'skip' ? SKIP_FADE : 1.2;
    this._fadeAudio(fadeSec);
    window.removeEventListener('keydown', this._onKeyDown, true);
    window.removeEventListener('pointerdown', this._onPointerDown, true);
    this._teardownScene();
    this.phase = 'post';
    this.postT = 0;
    this._setFade(1);
    this.layer?.classList.remove('is-letterboxed', 'is-skippable');
    this._showCaption(null);

    try {
      this.hooks.onCut?.();
    } catch (err) {
      console.error('[Intro] onCut failed:', err);
    }
    // Hand the camera back AFTER the match setup so the match camera snaps into place under black
    this.world?.cameraController?.setCinematic?.(null);
  }

  /**
   * The drone (orbit + FPV) never shows the empty rim past the brick city round the stadium: tipped
   * down as far as introShots.js horizonTilt says (and a moment ahead, so it is down before the rim
   * would come into the frame), let back up slowly.
   */
  _guardHorizon(pose, t, step) {
    const cp = this.camPose;
    const drone = pose.shot === 'orbit' || pose.shot === 'fpv';
    if (!drone) {
      this._tilt = null;
      return;
    }
    const aspect = this.world?.cameraController?.camera?.aspect || 16 / 9;
    let want = horizonTilt(cp.position, cp.lookAt, cp.fov, aspect);
    const ahead = cameraAt(t + 0.35, this.tl, this.fpv, this._aheadPose);
    if (ahead.shot === 'orbit' || ahead.shot === 'fpv') want = Math.max(want, horizonTilt(ahead.pos, ahead.look, ahead.fov, aspect));
    const cur = this._tilt ?? want;
    const rate = want > cur ? 9 : 1.6;
    this._tilt = cur + (want - cur) * Math.min(1, step * rate);
    tiltLook(cp.position, cp.lookAt, this._tilt);
  }

  // -------------------------------------------------------------------------
  // Scene animation
  // -------------------------------------------------------------------------
  _updateScene(step) {
    const tl = this.tl;
    const t = this.t;

    // Camera
    const pose = cameraAt(t, tl, this.fpv, this.pose);
    this.smoother.apply(pose, step);
    const cp = this.camPose;
    cp.shot = pose.shot;
    cp.position.copy(pose.pos);
    cp.lookAt.copy(pose.look);
    cp.fov = pose.fov;
    cp.roll = pose.roll || 0;
    cp.shot = pose.shot; // postfx: DOF on ground shots, motion blur / flares on orbit + FPV
    if (pose.shot === 'fpv') {
      // FPV feel: prop-wash jitter growing with speed (deterministic sum of sines)
      // FPV float: low-amplitude, low-frequency smooth noise (sum of sines), scaled by speed
      const k = THREE.MathUtils.clamp(pose.speedRel || 1, 0, 1.4) * (pose.bank || 0);
      const n1 = Math.sin(t * 5.3) * 0.6 + Math.sin(t * 8.9 + 1.3) * 0.4;
      const n2 = Math.sin(t * 4.1 + 2.1) * 0.6 + Math.sin(t * 9.7) * 0.4;
      const n3 = Math.sin(t * 3.3 + 0.7);
      cp.position.x += n1 * 0.03 * k;
      cp.position.y += n2 * 0.03 * k;
      cp.lookAt.x += n2 * 0.05 * k;
      cp.lookAt.y += n1 * 0.04 * k;
      cp.roll += n3 * 0.008 * k;
    } else if (pose.shot !== 'orbit') {
      // Soft handheld breathing on the ground cameras
      cp.position.y += Math.sin(t * 1.7) * 0.025;
      cp.lookAt.x += Math.sin(t * 0.9 + 1) * 0.03;
    }
    this._guardHorizon(pose, t, step);

    // Gate fans: only matter while the drone is outside the bowl
    if (this.gateFans) {
      const outside = t < tl.fpv0 + (tl.fpv1 - tl.fpv0) * 0.62;
      this.gateFans.setVisible(outside);
      if (outside) this.gateFans.update(t, step);
    }

    // Fireworks off the roof crown (pyroFx.js): over the establishing orbit until the drone dives into
    // the bowl, and again from the anthem's climax while the camera cranes out to the wide shot
    const pyro = this.world?.pyro;
    if (pyro) {
      const orbit = t >= 0.4 && t < tl.fpv0 + (tl.fpv1 - tl.fpv0) * 0.55;
      // (through the whole look round the bowl, when the intro has one: introShots.js SPIN)
      const on = orbit || (t >= tl.climax - 0.3 && t < Math.max(tl.climax + 6.5, (tl.spin1 ?? 0) - 0.4));
      if (on !== pyro.fireworksOn) pyro.setFireworks(on, { height: orbit ? 'low' : 'high' });
    }

    // The Młyn's choreo: the race go up round the stand a moment into its shot and burn on through
    // the anthem; their red glow on the cards
    if (this.tifo) {
      if (!this._bengalsLit && t >= tl.tifo0 + TIFO_SHOT.flares) {
        this._bengalsLit = true;
        pyro?.bengals?.(MlynTifo.flarePoints({ low: !this.tifo.fine }));
      }
      this.tifo.update(pyro?.heat?.() || 0, t);
    }

    // The dragon: flight, perch, roar and fire (introShots.js dragonState)
    if (this.dragon) {
      const ds = dragonState(t, tl, this._dragonState);
      this.dragon.update(step, ds, this.world?.cameraController?.camera || null);
      if (tl.finale0 != null && t >= tl.finale0 + FINALE.roarAt && !this._roarStarted) {
        this._roarStarted = true;
        this._startRoar();
        this.world?.stadium?.crowd?.triggerExcitement?.(0.6);
      }
    }

    // The stands rise for the anthem: everyone on their feet, scarves stretched overhead, from its
    // first notes (the anthem may start before the teams walk out) to the end of the intro
    const crowd = this.world?.stadium?.crowd;
    const anthemAt = Math.min(tl.lineup0 - 0.5, (tl.hasCues ? tl.anthemStart : tl.walk0) + 1.2);
    if (t >= anthemAt && !this._anthemCrowd) {
      this._anthemCrowd = true;
      crowd?.setAnthemMode?.(true);
    }
    if (t >= tl.climax && !this._climaxFired) {
      this._climaxFired = true;
      crowd?.triggerExcitement?.(0.75);
    }

    this._guest?.update(t, step, tl, this.world?.cameraController?.camera || null);
    this.flag?.update(t, step, tl);
    this._updateEscort(t, step);

    if (!this.walkers) return;
    const tw = t - tl.walk0;
    const inLineup = t >= tl.lineup0 - 0.4;
    for (const w of this.walkers) {
      const st = walkerState(w.plan, tw, w.st);
      const v = w.visual;
      v.root.visible = st.visible;
      if (!st.visible) continue;
      if (w.lastX != null) w.dist += Math.hypot(st.x - w.lastX, st.z - w.lastZ);
      w.lastX = st.x;
      w.lastZ = st.z;
      const s = w.state;
      s.pos.x = st.x;
      s.pos.z = st.z;
      s.yaw = st.yaw;
      const moving = st.speed > 0.01;
      // the real walking pace: the gait in playerMesh.js locks the stride to it (no skating boots)
      s.speed = moving ? st.speed : 0;
      s.animState = moving ? 'run' : 'idle';
      v.sync(s, step, { elapsed: t, yawConvention: 'z_forward' });
      if (v.teamRingMesh) v.teamRingMesh.visible = false;
      if (v.poseCelebration) {
        // AMP FUTBOL: he stands on his crutches; now and then one of them goes up to the stands
        applyAmpSalute(w, t, step, st.arrived && inLineup);
        continue;
      }
      // Standing in line: arms relaxed straight down at the sides (blended in from the walk
      // cycle, re-applied after sync() every frame so the rig's idle sway never overrides it)
      if (st.arrived) {
        w.anthemArm = Math.min(1, w.anthemArm + step * 1.8);
        const a = w.anthemArm * w.anthemArm * (3 - 2 * w.anthemArm);
        for (const arm of [v.nodes?.armL, v.nodes?.armR]) {
          if (!arm) continue;
          arm.rotation.x = THREE.MathUtils.lerp(arm.rotation.x, 0, a);
          arm.rotation.z = THREE.MathUtils.lerp(arm.rotation.z, 0, a);
        }
        if (v.nodes?.head && inLineup) v.nodes.head.rotation.y *= 1 - 0.7 * a; // eyes front for the anthem
      }
      // ...and not quite standing to attention: a wave, a wink, a hop, a stretch (introGestures.js)
      applyIntroGesture(w, t, step, st.arrived && inLineup);
    }
  }

  // -------------------------------------------------------------------------
  // Fades / captions / DOM
  // -------------------------------------------------------------------------
  _fadeOpacity() {
    const t = this.t;
    const tl = this.tl;
    let o = 0;
    if (t < START_FADE) o = Math.max(o, 1 - t / START_FADE);
    const dc = Math.abs(t - tl.cut);
    if (dc < CUT_FADE) o = Math.max(o, 1 - dc / CUT_FADE);
    if (t > tl.end) o = Math.max(o, Math.min(1, (t - tl.end) / END_FADE));
    return o;
  }

  _setFade(o) {
    if (!this.fadeEl) return;
    const v = Math.max(0, Math.min(1, o));
    if (this._lastFade !== v) {
      this.fadeEl.style.opacity = v.toFixed(3);
      this._lastFade = v;
    }
  }

  _pickAnthemCaptionTime() {
    const tl = this.tl;
    const lo = tl.lineup0 + 0.6;
    const hi = Math.max(lo, tl.climax - 7.5);
    if (tl.hasCues && Array.isArray(this.cues?.phrases)) {
      for (const p of this.cues.phrases) {
        const pt = tl.anthemStart + phraseTime(p) - tl.anthemOffset;
        if (Number.isFinite(pt) && pt >= lo && pt <= hi) return pt;
      }
    }
    return lo;
  }

  _captions() {
    const tl = this.tl;
    const red = this.config.redSquad || [];
    const blue = this.config.blueSquad || [];
    const gkR = red[0]?.display || '';
    const gkB = blue[0]?.display || '';
    return [
      {
        key: 'stadium',
        from: 1.0,
        to: Math.min(6.4, tl.fpv0 - 0.4),
        kicker: t('Stadion im. Henryka Reymana · ul. Reymonta 22'),
        title: 'Synerise Arena Kraków', // the stadium's sponsor name: the same in every language
        sub: this.config.amp ? t('Amp futbol · mecz 7 na 7') : this.config.weatherCaption || t('Mecz 6 na 6'), // e.g. 'Deszczowy wieczór przy Reymonta'
      },
      {
        key: 'teams',
        from: tl.walk0 + 2.4,
        to: tl.away0 != null ? Math.min(tl.walk0 + 8.6, tl.away0 - 0.15) : tl.walk0 + 8.6,
        kicker: t('Wyjście drużyn'),
        titleHtml: `<span class="t-red">${TEAM_IDENTITY.red.title}</span><span class="vs">vs</span><span class="t-blue">${TEAM_IDENTITY.blue.title}</span>`,
        sub: gkR && gkB ? t('Na czele bramkarze: {a} i {b}', { a: gkR, b: gkB }) : t('Na czele sędzia i bramkarze'),
      },
      ...(tl.tifo0 != null
        ? [
            {
              key: 'tifo',
              from: tl.tifo0 + 0.6,
              to: tl.tifo0 + 4.4, // (gone before all the race are up: the whole stand in the frame)
              kicker: t('Sektor C · Młyn'),
              title: t('Witamy w Twierdzy!'),
              sub: t('Mecz 1 z {n}', { n: this.config.fortress?.total || 17 }),
            },
          ]
        : []),
      ...(tl.capo0 != null
        ? [
            {
              key: 'capo',
              from: tl.capo0 + 0.9,
              to: tl.capo1 - 0.1,
              kicker: t('Na gnieździe dziś'),
              title: LYSY_NICK, // a nickname: the same in every language
            },
          ]
        : []),
      ...(tl.guest0 != null
        ? [
            {
              key: 'guest',
              from: tl.guest0 + 0.5,
              to: tl.guest1 - 0.1,
              kicker: t('Na trybunie'),
              title: t('Jak zwykle jest z nami {name}', { name: this._guest.name }),
              sub: this._guestSeat(),
            },
          ]
        : []),
      {
        key: 'anthem',
        from: this._lineupCaptionAt,
        to: this._lineupCaptionAt + 6.2,
        kicker: t('Przed pierwszym gwizdkiem'),
        title: t('Hymn Wisły Kraków'),
        sub: t('Szaliki w górę!'),
      },
    ];
  }

  _guestSeat() {
    const { stand: s, tier, row: r, no: n } = this._guest.seat;
    if (tier === 'dół') return t('Sektor {s}, dół · rząd {r} · miejsce {n}', { s, r, n });
    if (tier === 'góra') return t('Sektor {s}, góra · rząd {r} · miejsce {n}', { s, r, n });
    return t('Sektor {s} · rząd {r} · miejsce {n}', { s, r, n });
  }

  _updateCaptions() {
    if (this.phase !== 'run') return;
    const t = this.t;
    const cap = (this._captionList || []).find((c) => t >= c.from && t < c.to) || null;
    this._showCaption(cap);
  }

  _showCaption(cap) {
    const key = cap?.key || null;
    if (key === this._capKey || !this.ltEl) return;
    this._capKey = key;
    if (!cap) {
      this.ltEl.classList.remove('is-on');
      return;
    }
    this.ltKicker.textContent = cap.kicker || '';
    if (cap.titleHtml) this.ltTitle.innerHTML = cap.titleHtml;
    else this.ltTitle.textContent = cap.title || '';
    this.ltSub.textContent = cap.sub || '';
    this.ltSub.hidden = !cap.sub;
    // restart the slide-in
    this.ltEl.classList.remove('is-on');
    void this.ltEl.offsetWidth;
    this.ltEl.classList.add('is-on');
  }

  _buildDom() {
    this._removeDom();
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const layer = document.createElement('div');
    layer.className = `intro-layer is-skippable${coarse ? ' is-touch' : ''}`;
    layer.setAttribute('aria-live', 'polite');
    layer.innerHTML = `
      <div class="intro-bar intro-bar-top"></div>
      <div class="intro-bar intro-bar-bottom"></div>
      <div class="intro-lt" aria-hidden="false">
        <div class="intro-lt-kicker"></div>
        <div class="intro-lt-title"></div>
        <div class="intro-lt-sub"></div>
      </div>
      <div class="intro-progress"><span></span></div>
      <button type="button" class="intro-skip" aria-label="${t('Pomiń intro i przejdź do meczu')}">
        <span>${t('Pomiń intro')}</span><span class="intro-skip-arrow" aria-hidden="true">▶▶</span>
        <span class="intro-skip-keys" aria-hidden="true">
          <kbd class="intro-kc">${t('Spacja')}</kbd><kbd class="intro-kc">Enter</kbd><kbd class="intro-kc">Esc</kbd>
          <span class="intro-skip-sep"></span>
          <kbd class="intro-kc intro-kc-pad is-a">A</kbd><kbd class="intro-kc intro-kc-pad is-start">START</kbd>
        </span>
        <span class="intro-skip-touch" aria-hidden="true">${t('dotknij ekranu')}</span>
      </button>
      <div class="intro-fade" style="opacity:0"></div>`;
    document.body.appendChild(layer);
    this.layer = layer;
    this.fadeEl = layer.querySelector('.intro-fade');
    this.ltEl = layer.querySelector('.intro-lt');
    this.ltKicker = layer.querySelector('.intro-lt-kicker');
    this.ltTitle = layer.querySelector('.intro-lt-title');
    this.ltSub = layer.querySelector('.intro-lt-sub');
    this.progressEl = layer.querySelector('.intro-progress > span');
    this.skipBtn = layer.querySelector('.intro-skip');
    this._lastFade = 0;
    this.skipBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.skip();
    });
  }

  _removeDom() {
    window.removeEventListener('keydown', this._onKeyDown, true);
    window.removeEventListener('pointerdown', this._onPointerDown, true);
    if (this.layer) {
      this.layer.remove();
    }
    this.layer = null;
    this.fadeEl = null;
    this.ltEl = null;
    this.progressEl = null;
    this.skipBtn = null;
    if (this.phase === 'post') {
      this.phase = 'idle';
      this.active = false;
    }
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  _onKeyDown(e) {
    if (!this.active || this.phase === 'post') return;
    const code = e.code || '';
    const key = e.key || '';
    const isSkip =
      code === 'Space' || code === 'Enter' || code === 'NumpadEnter' || code === 'Escape' ||
      key === ' ' || key === 'Enter' || key === 'Escape';
    if (!isSkip) return;
    // Keep the key away from the (hidden) menus and the match input while the intro owns the screen
    // (also stops a still-focused menu button from being re-activated by Enter/Space)
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.timeStamp && this._playStamp && e.timeStamp < this._playStamp) return; // the press that started it
    this.skip();
  }

  _onPointerDown(e) {
    if (!this.active || this.phase === 'post') return;
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      if (e.target?.closest?.('.intro-skip')) return; // button click handles it
      e.preventDefault();
      this.skip();
    }
  }

  _capturePadBaseline() {
    this._padPrev.clear();
    const pads = listGamepads();
    for (const pad of pads || []) {
      if (!pad) continue;
      this._padPrev.set(pad.index, [Boolean(pad.buttons?.[0]?.pressed), Boolean(pad.buttons?.[9]?.pressed)]);
    }
  }

  _pollGamepad() {
    let pads;
    try {
      pads = listGamepads();
    } catch {
      return;
    }
    for (const pad of pads || []) {
      if (!pad) continue;
      const now = [Boolean(pad.buttons?.[0]?.pressed), Boolean(pad.buttons?.[9]?.pressed)];
      const prev = this._padPrev.get(pad.index) || [true, true]; // newly seen pad: require a release first
      if ((now[0] && !prev[0]) || (now[1] && !prev[1])) this.skip();
      this._padPrev.set(pad.index, now);
    }
  }

  // -------------------------------------------------------------------------
  // Audio: anthem + low crowd bed through MatchAudio's master gain (respects mute)
  // -------------------------------------------------------------------------
  _startAudio() {
    const ctx = this.audio?.ctx;
    const master = this.audio?.masterGain;
    this._audio = { ctx: null, nodes: [], html: null };
    if (ctx && master) {
      try {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const bus = ctx.createGain();
        bus.gain.value = 1;
        bus.connect(master);
        this._audio.ctx = ctx;
        this._audio.bus = bus;
        const bed = this.audio.buffers?.get?.('ambient') || this.audio.buffers?.get?.('doping');
        if (bed) {
          const src = ctx.createBufferSource();
          src.buffer = bed;
          src.loop = true;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, ctx.currentTime);
          g.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 2.0);
          src.connect(g);
          g.connect(bus);
          src.start();
          this._audio.bed = { src, g };
          this._audio.nodes.push(src, g);
        }
      } catch {
        // audio is optional
      }
    }
  }

  _updateAudio() {
    const A = this._audio;
    const tl = this.tl;
    if (A?.html) A.html.muted = Boolean(this.audio?.muted);
    if (!A || this._anthemStarted || this.phase !== 'run') return;
    if (!this.anthemBuffer) return; // not there (yet) — retried every frame
    const startAt = tl.hasCues ? tl.anthemStart : tl.walk0;
    if (this.t < startAt || this.t > tl.wideEnd - 3) return;
    this._anthemStarted = true;
    const offset = Math.max(0, (tl.anthemOffset || 0) + (this.t - startAt));
    if (A.ctx && this.anthemBuffer && this.anthemBuffer !== 'html') {
      try {
        const ctx = A.ctx;
        const src = ctx.createBufferSource();
        src.buffer = this.anthemBuffer;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, ctx.currentTime);
        g.gain.linearRampToValueAtTime(0.95, ctx.currentTime + 0.6);
        src.connect(g);
        g.connect(A.bus);
        src.start(0, Math.min(offset, Math.max(0, this.anthemBuffer.duration - 0.1)));
        A.nodes.push(src, g);
        A.anthem = g;
        // Duck the crowd bed under the anthem
        if (A.bed) {
          A.bed.g.gain.cancelScheduledValues(ctx.currentTime);
          A.bed.g.gain.setTargetAtTime(0.14, ctx.currentTime, 0.8);
        }
      } catch {
        // ignore
      }
    } else if (this.anthemBuffer) {
      // <audio> fallback (no Web Audio)
      try {
        const el = new Audio(ANTHEM_URL);
        el.currentTime = offset;
        el.volume = 0.9;
        el.muted = Boolean(this.audio?.muted);
        el.play()?.catch?.(() => {});
        A.html = el;
      } catch {
        // ignore
      }
    }
  }

  /** Finale: the dragon's roar over the last of the anthem (which bows out under it). */
  _startRoar() {
    const A = this._audio;
    if (!A) return;
    if (A.ctx && A.bus && this.roarBuffer && this.roarBuffer !== 'html') {
      try {
        const ctx = A.ctx;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.roarBuffer;
        const g = ctx.createGain();
        g.gain.value = 1.0;
        src.connect(g);
        g.connect(A.bus);
        src.start();
        A.nodes.push(src, g);
        if (A.anthem) {
          A.anthem.gain.cancelScheduledValues(now);
          A.anthem.gain.setTargetAtTime(0.0001, now, 0.5);
        }
        if (A.bed) {
          A.bed.g.gain.cancelScheduledValues(now);
          A.bed.g.gain.setTargetAtTime(0.32, now, 0.6); // the stands answer
        }
      } catch {
        // ignore
      }
    } else if (this.roarBuffer) {
      // <audio> fallback (no Web Audio)
      try {
        const el = new Audio(ROAR_URL);
        el.volume = 1;
        el.muted = Boolean(this.audio?.muted);
        el.play()?.catch?.(() => {});
        if (A.html) A.html.volume = 0.25;
        A.roarHtml = el;
      } catch {
        // ignore
      }
    }
  }

  _fadeAudio(sec) {
    const A = this._audio;
    if (!A) return;
    if (A.ctx && A.bus) {
      try {
        const now = A.ctx.currentTime;
        A.bus.gain.cancelScheduledValues(now);
        A.bus.gain.setValueAtTime(A.bus.gain.value, now);
        A.bus.gain.linearRampToValueAtTime(0.0001, now + sec);
      } catch {
        // ignore
      }
    }
    if (A.html) {
      const el = A.html;
      const v0 = el.volume;
      const t0 = performance.now();
      const tick = () => {
        const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
        el.volume = Math.max(0, v0 * (1 - k));
        if (k < 1) requestAnimationFrame(tick);
        else el.pause();
      };
      tick();
    }
    // Stop + disconnect once the ramp is done
    this._audio = null;
    setTimeout(() => this._killAudio(A), sec * 1000 + 120);
  }

  _stopAudioNow() {
    // Teardown path: if audio wasn't faded yet, fade it fast
    if (this._audio) this._fadeAudio(0.25);
  }

  _killAudio(A) {
    for (const n of A.nodes) {
      try {
        n.stop?.();
      } catch {
        // already stopped
      }
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    try {
      A.bus?.disconnect();
    } catch {
      // ignore
    }
    for (const el of [A.html, A.roarHtml]) {
      if (!el) continue;
      try {
        el.pause();
      } catch {
        // ignore
      }
    }
  }
}
