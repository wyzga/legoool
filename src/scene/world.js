import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { oppGoalX } from '../game/sides.js';
import { NightStadium } from './stadium.js';
import { isParkVenue } from '../game/retroEra.js';
import { FROST_SURFACE } from '../game/winterPitch.js';
import { reymontaYear } from './reymonta1998.js';
import { PlayerMeshFactory, setBlobShadowStrong } from './playerMesh.js';
import { getKlocuchKitAtlas, holdKlocuchPoses, refreshKlocuchSkin, setKlocuchDetail, setKlocuchKitAtlas, setKlocuchLod, setKlocuchLodDetail, setKlocuchShadowProxyVisible } from './klocuchFigure.js';
import { BallVisual } from './ballMesh.js';
import { StadiumCameraController } from './camera.js';
import { PostFX, postfxWillRender, OBJECT_BLUR_TUNING } from './postfx.js';
import { DivotFx } from './divotFx.js';
import { PitchMarks } from './pitchMarks.js';
import { KitDirt } from '../game/kitDirt.js';
import { richFxOn, setRichFxRuntimeOff } from './richFx.js';

import { ControlMarker } from './controlMarker.js';
import { PitchReflection, PITCH_REFLECTION, tagReflected } from './pitchReflection.js';
import { StadiumProbe } from './stadiumProbe.js';
import { UltraMatch } from './ultra2.js';
import { LOW_END, MAX_PIXEL_RATIO, getPerfOverride, initPerfTier } from './perfTier.js';
import { BrickBurst } from './brickBurst.js';
import { FootSplash } from './footSplash.js';
import { RefSpray } from './refSpray.js';
import { BreathVapor } from './breathVapor.js';
import { WeatherFx } from './weather.js';
import { DayLight } from './dayLight.js';
import { StadiumPyro } from './pyroFx.js';
import { LightShow } from './lightShow.js';
import { isRivalGoalSilence } from '../game/rivalGoalSilence.js';
import { vipBoxMood } from './vipBoxMood.js';
import { PlayCues } from './playCues.js';
import { BallContactDirector, VolleyRing } from './ballContact.js';
import { BodyLanguage } from './bodyLanguage.js';
import { FanCam } from './fanCam.js';
import { installFastMatrices } from './fastMatrices.js';
import { installSoftLamps } from './softLamps.js';

// phases in which the men can pick up dirt (game/kitDirt.js): play, and the restarts a foul / fall leads into
const LIVE_DIRT_PHASES = new Set(['playing', 'set_piece', 'kickoff']);

// |z| (towards the camera side) beyond which a cinematic camera is inside the cut stand (rows start ~25)
const CUTAWAY_CAMERA_Z = 24;
// figure height (game units) and its size in canvas pixels at which the full / the lighter copy takes over
const FIGURE_LOD = { HEIGHT: 2.35, FULL_PX: 260, LOW_PX: 220 };

/** Whether everything over an object in the scene is switched on (the object's own switch the renderer sees to). */
function shownInScene(o, scene) {
  for (let p = o.parent; p; p = p.parent) {
    if (p === scene) return true;
    if (!p.visible) return false;
  }
  return false;
}

/**
 * three's own order of the solid objects (by material), with the materials of one shader program kept together:
 * every change of program sends all the lamps' numbers again, and there were three times as many as programs.
 */
function sortByProgram(a, b) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  const m = a.material;
  const n = b.material;
  if (m !== n) return (m._drawGroup || 0) - (n._drawGroup || 0) || m.id - n.id;
  return a.z - b.z || a.id - b.id;
}

export class LegoNightWorld {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.disposed = false;
    this.draftMode = true;
    this.superShotReady = false;
    this.superTackleReady = false;
    this.elapsed = 0;
    this.yawConvention = 'z_forward'; // matches MatchEngine yawFromDir = atan2(dx, dz) & minifig +Z facing!

    const width = containerEl?.clientWidth || window.innerWidth || 1280;
    const height = containerEl?.clientHeight || window.innerHeight || 720;

    this.renderer = new THREE.WebGLRenderer({
      // PostFX antialiases its own scene target; the canvas only gets MSAA for the direct-render fallback
      antialias: !postfxWillRender(),
      powerPreference: 'high-performance',
      alpha: false,
    });
    // Inspect the actual WebGL context GPU before sizing the canvas or building stadium / PostFX
    this.perfTier = initPerfTier(this.renderer.getContext());
    this._pixelRatioCap = MAX_PIXEL_RATIO;
    // phones / weak GPUs: figures with half the edge segments (a third of the triangles)
    setKlocuchDetail(LOW_END ? 0.5 : 1);
    // strong devices: match figures also carry that lighter version, drawn while they are small in the
    // picture (the match cameras); close-ups get the full one (_syncFigureLod)
    setKlocuchLodDetail(LOW_END ? 0 : 0.5);
    // a figure's kit prints in one atlas texture, one draw instead of seven (strong devices: at the prints' own size)
    setKlocuchKitAtlas(this._kitAtlasScale());
    // phones / weak GPUs: canvas at the post-FX scene target's lower DPR, not full screen DPR
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this._pixelRatioCap));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = LOW_END ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this._shadowProxiesInShadowPassOnly();
    this.renderer.setOpaqueSort(sortByProgram);

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    // The app left and resumed (a phone switching apps): three.js uploads every texture again by itself
    // (their 2D canvases survive, canvasKeep.js); what was painted on the GPU alone is painted again
    this._onGlRestored = () => this._repaintAfterContextLoss();
    canvas.addEventListener('webglcontextrestored', this._onGlRestored);
    if (containerEl) {
      containerEl.innerHTML = '';
      containerEl.appendChild(canvas);
      // the controlled player out of the picture: a badge on the screen edge points at him
      this.controlMarker = new ControlMarker(containerEl);
    }

    this.scene = new THREE.Scene();
    installFastMatrices(this.scene);
    if (LOW_END) installSoftLamps();
    this.gltfLoader = new GLTFLoader();
    // stadium-night.glb ships meshopt-compressed + quantized (scripts/optimize_assets.mjs)
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);
    this.cameraController = new StadiumCameraController(width / Math.max(height, 1));
    // Stadium + crowd hide the overhead/upper-stand geometry on the same side the match cameras sit on
    this.stadium = new NightStadium({ cutawaySide: this.cameraController.side });
    this.playerFactory = new PlayerMeshFactory(maxAniso);
    this.ballVisual = new BallVisual();
    this.ballVisual.setRichTrail(!LOW_END); // strong devices: the longer shader streak with embers (ballMesh.js)
    // Ball <-> body contact (presentation only): dribble touches, first touches, shielding, bumps
    this.ballContact = new BallContactDirector(this.ballVisual);
    this.bodyLanguage = new BodyLanguage(); // calls for the ball, appeals, applause, glances (visual only)
    this._visualById = (id) => this.playerById.get(id);
    if (this.ballContact.log) this.ballContact.world = this; // ?debug=1 test hook (window.__ballContact.world)

    // Bloom, lens flares, camera motion blur, DOF & cinematic grading (world.postfx.* drives it)
    this.postfx = new PostFX(this.renderer);
    this.ultra = false;
    this.postfx.attachCamera(this.cameraController);
    this.postfx.setFlareSources(() => this.dayLight?.flareSources() ?? this.stadium.floodlightSprites);
    this.postfx.onQualityChange = (quality, prev, meta) => this._onPostfxQualityChange(quality, prev, meta);
    // a level remembered from the last visit (postfx.js): its scene settings from the first frame
    this._startLevel = getPerfOverride() === 'high' ? null : this.postfx.startLevel;
    // Rain / snow / floodlight mist (world.setWeather); attached once the stadium has loaded
    this.weather = new WeatherFx(this);
    // Night (floodlights) or a late-afternoon sun (world.setDaytime); attached with the weather
    this.dayLight = new DayLight(this);
    // CO2 cannons on Wisła goals, intro fireworks off the roof crown, kickoff smoke flares (pyroFx.js)
    this.pyro = new StadiumPyro({ getQuality: () => this.postfx?.quality });
    this.scene.add(this.pyro.group);
    // Strong devices: moving-head beams and a floodlight strobe on goals, camera flashes in the stands
    this.lightShow = LOW_END
      ? null
      : new LightShow({
          farSide: -this.cameraController.side,
          getSeats: () => this.stadium?.crowd?.mainSeats || null,
          getViewHeight: () => this.postfx?.targets?.h || this.renderer.domElement.height,
          getStadium: () => this.stadium,
        });
    if (this.lightShow) this.scene.add(this.lightShow.group);
    // ŻYWE LOŻE (skyboxes.js): the VIP boxes' clock, the last Wisła / rival goal on it (_syncSuites)
    this._vip = { clock: 0, goalAt: -1e9, rivalAt: -1e9, excite: 0, low: LOW_END };
    this._kickoffSmoke = 'idle'; // 'idle' -> 'armed' (1st-half kickoff) -> 'done' (first kick of the match)

    this.matchGroup = new THREE.Group();
    this.matchGroup.name = 'MatchEntities';
    this.matchGroup.visible = false;
    this.scene.add(this.matchGroup);
    this.matchGroup.add(this.ballVisual.group);
    // Flying LEGO bricks on slide tackles, won balls & interceptions (+ HUD pop over the canvas)
    this.brickFx = new BrickBurst({ container: containerEl, getQuality: () => this.postfx?.quality });
    this.matchGroup.add(this.brickFx.group);
    // KĘPKI MURAWY: the tufts slide tackles tear out (divotFx.js; the rules: game/divots.js)
    this.divotFx = new DivotFx();
    this.matchGroup.add(this.divotFx.group);
    // rain: droplets and rings under the running boots, a splash when someone slips (strong devices only)
    this.footSplash = LOW_END ? null : new FootSplash(this.matchGroup);
    // KLOCKOWA PIANKA SĘDZIEGO: the referee's foam at a direct free kick (refSpray.js); onRefSpray (main.js): the hiss
    this.onRefSpray = null;
    this.refSpray = new RefSpray(this.matchGroup, { lowEnd: LOW_END, onSpray: (part) => this.onRefSpray?.(part) });
    // frost (snow): little white clouds of breath out of every mouth (strong devices only)
    this.breathVapor = LOW_END ? null : new BreathVapor(this.matchGroup);
    this._mouth = new THREE.Vector3();
    this._mouthDir = new THREE.Vector3();

    this.playersGroup = new THREE.Group();
    this.playersGroup.name = 'PlayersGroup';
    this.matchGroup.add(this.playersGroup);
    // KLEPKA / OD TYŁU! badges over players (playCues.js)
    this.playCues = new PlayCues(this.matchGroup);
    // ZŁOTY WOLEJ ring under a dropping ball's volley spot (ballContact.js VolleyRing); main.js sets the
    // lead online (interpolation delay + half the ping) so the gold window matches the server's
    this.volleyRing = new VolleyRing(this.matchGroup);
    this.volleyRingLead = 0;
    this.volleyRingTeam = null; // online: this device's side only

    // BRUDNE STROJE: mud / grass / snow each man picks up (game/kitDirt.js; scene/kitDirtFx.js draws it)
    this.kitDirt = new KitDirt();

    // Maps for fast 1-to-1 sync regardless of exact player id format
    this.playerVisuals = [];
    this.playerById = new Map();
    this.playerBySlotKey = new Map();

    this._lastGoalKey = null;
    this._findVisualBound = (pState) => this._findVisualForState(pState);
  }

  async init(manifest) {
    let resolvedManifest = manifest;
    if (!resolvedManifest) {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}assets/manifest.json`);
        if (res.ok) resolvedManifest = await res.json();
      } catch {
        resolvedManifest = {};
      }
    }

    // Load optional Pink GK kit manifest cleanly
    let gkManifest = null;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}assets/gk/gk-manifest.json`);
      if (res.ok) gkManifest = await res.json();
    } catch {
      gkManifest = null;
    }

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);

    await Promise.all([
      this.stadium.init(this.scene, this.gltfLoader, resolvedManifest, maxAniso),
      this.playerFactory.init(this.gltfLoader, resolvedManifest, gkManifest),
      this.ballVisual.init(this.gltfLoader, resolvedManifest),
    ]);

    // PEŁNE TRYBUNY: on the low crowd density the thinned-out seats get flat fans (flatFans.js)
    try {
      this.stadium.crowd?.bakeFlatFans?.(this.renderer);
    } catch (err) {
      console.warn('[world] flat fans', err);
    }
    this.setDraftMode(true);
    this.resize();
    this.cameraController.update(null, 0.016);
    this.weather.attach();
    // what the match leaves on the pitch (pitchMarks.js: slide streaks, wear, tracks in the snow);
    // not on the weakest devices
    if (!LOW_END) {
      const size = this.weather.pitchU.uWxSize.value;
      this.pitchMarks = new PitchMarks(this.renderer, { width: size.x, height: size.y });
      this.weather.setPitchMarks(this.pitchMarks.texture);
      // the wet pitch mirrors the boards, the lamps, the ball and (top level) the players: pitchReflection.js
      this.pitchReflection = new PitchReflection(this.renderer, { halfFloat: Boolean(this.postfx?.supported) });
    }
    // KAMERA KIBICA: the hung scoreboard shows a fan in the stands at the half-time whistle (fanCam.js)
    this.fanCam = new FanCam({ renderer: this.renderer, scene: this.scene, stadium: this.stadium, cameraController: this.cameraController });
    this.dayLight.attach();
    // Install the renderer-local uniforms before any figure shader can be cached.
    if (this.postfx.canUltra2) this._attachProbe();
    this._syncUltra();
    this.weather.prewarm(this.renderer, this.cameraController.camera);
    this._render(0.016);
  }

  setDraftMode(enabled) {
    this.draftMode = Boolean(enabled);
    this.cameraController.setDraftMode(this.draftMode);
    this.stadium.setMatchCutaway(!this.draftMode);
    this.matchGroup.visible = !this.draftMode;
    this.ballVisual.setVisible(!this.draftMode);
    if (this.draftMode) this.refSpray?.clear(); // back to the menu: a clean pitch
  }

  /** Dispose a minifig now, or once the shader warm-up running now is done (see _prewarmPrograms). */
  _disposeVisual(pv) {
    if (this._compiling > 0) (this._toDispose ||= []).push(pv);
    else pv.dispose();
  }

  _flushDisposals() {
    const list = this._toDispose || [];
    this._toDispose = [];
    for (const pv of list) pv.dispose();
  }

  _clearPlayers() {
    this._lastUltraState = null;
    for (const pv of this.playerVisuals) {
      this.playersGroup.remove(pv.root);
      this._disposeVisual(pv);
    }
    this.playerVisuals.length = 0;
    this.playerById.clear();
    this.bodyLanguage?.reset();
    this.playerBySlotKey.clear();
  }

  spawnMatchTeams(redSquad = [], blueSquad = []) {
    this._reflTagged = false;
    this._clearPlayers();
    // a new match: every kit clean
    this.kitDirt.reset([
      ...redSquad.map((data, slot) => ({ id: `red_${slot}`, data })),
      ...blueSquad.map((data, slot) => ({ id: `blue_${slot}`, data })),
    ]);
    this._lastGoalKey = null;
    this.ballContact.reset();
    this.ultraMatch?.reset();
    this.pyro.reset();
    this.lightShow?.reset();
    this._vip.goalAt = -1e9;
    this._vip.rivalAt = -1e9;
    this.refSpray?.clear();
    this._kickoffSmoke = 'idle';

    const spawnSide = (squad, team) => {
      squad.forEach((playerData, slot) => {
        const isGK = slot === 0;
        const id = `${team}_${slot}`;
        const visual = this.playerFactory.createPlayerVisual({
          id,
          team,
          slot,
          isGK,
          playerData,
        });

        // Default kickoff stance until first syncState arrives
        const xDir = team === 'red' ? -1 : 1;
        visual.root.position.set(xDir * (isGK ? 27.5 : 8 + slot * 3), 0, (slot - 2.5) * 4.5);
        this.playersGroup.add(visual.root);

        this.playerVisuals.push(visual);
        this.playerById.set(id, visual);
        this.playerBySlotKey.set(`${team}:${slot}`, visual);
        if (playerData?.idx != null) {
          this.playerBySlotKey.set(`${team}:idx:${playerData.idx}`, visual);
        }
      });
    };

    spawnSide(redSquad, 'red');
    spawnSide(blueSquad, 'blue');

    this.setDraftMode(false);
    // The spawn wrappers still replace the referee, assistants and benches synchronously.
    // Let them finish before Three starts polling those materials for shader readiness.
    queueMicrotask(() => this._prewarmPrograms());
  }

  /** BRUDNE STROJE: every kit clean again (a rematch on the same minifigs; spawnMatchTeams does it itself). */
  resetKitDirt() {
    this.kitDirt.reset(this.playerVisuals.map((v) => ({ id: v.id, data: v.playerData ?? null })));
    for (const v of this.playerVisuals) v.setKitDirt?.(this.kitDirt.levels(v.id));
  }

  /**
   * ZMIANY W PRZERWIE (game/halftimeSubs.js): the man in slot `slot` of `team` changed. His minifig is
   * rebuilt (the kit carries his name and number) where the old one stood; the next syncState moves it.
   */
  replacePlayer(team, slot, playerData) {
    this._reflTagged = false;
    const id = `${team}_${slot}`;
    const old = this.playerById.get(id);
    const visual = this.playerFactory.createPlayerVisual({ id, team, slot, isGK: slot === 0, playerData });
    // BRUDNE STROJE: a man off the bench comes on in a clean kit (two men who swapped keep their own dirt)
    this.kitDirt.replace(id, playerData);
    visual.setKitDirt?.(this.kitDirt.levels(id));
    if (old) {
      visual.root.position.copy(old.root.position);
      visual.root.rotation.copy(old.root.rotation);
      this.playersGroup.remove(old.root);
      this._disposeVisual(old);
      const at = this.playerVisuals.indexOf(old);
      if (at >= 0) this.playerVisuals[at] = visual;
      else this.playerVisuals.push(visual);
      for (const [key, v] of this.playerBySlotKey) if (v === old) this.playerBySlotKey.delete(key);
    } else {
      this.playerVisuals.push(visual);
    }
    this.playersGroup.add(visual.root);
    this.playerById.set(id, visual);
    this.playerBySlotKey.set(`${team}:${slot}`, visual);
    if (playerData?.idx != null) this.playerBySlotKey.set(`${team}:idx:${playerData.idx}`, visual);
    this.bodyLanguage?.reset?.();
    return visual;
  }

  /**
   * Compile the shader of every material now in the scene, hidden ones too (brick bursts, ball
   * sparks, rings, slow-mo FX), in the background (KHR_parallel_shader_compile). Without it each
   * one compiles the first time it shows up mid-match: a 15-180 ms freeze on a desktop GPU and
   * several times that on a phone. Compiled for the post FX scene target (linear, no tone
   * mapping), the same program variant the frame renders with.
   */
  _prewarmPrograms() {
    const renderer = this.renderer;
    if (this.disposed || typeof renderer.compileAsync !== 'function') return;
    const prev = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.postfx?.sceneTarget?.() ?? null);
      // a minifig thrown away while this runs (a half-time change, a rematch) waits for it: three.js polls
      // every material it collected and fails on one disposed meanwhile
      this._compiling = (this._compiling || 0) + 1;
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        this._compiling -= 1;
        if (this._compiling <= 0) this._flushDisposals();
      };
      renderer.compileAsync(this.scene, this.cameraController.camera).catch(() => {}).finally(settle);
      // three.js's poll throws (and its promise never settles) on a program swapped meanwhile: the held-back
      // disposals must not wait on it for good (a screen that runs all evening: STREFA's TV)
      setTimeout(settle, 15000);
    } catch {
      /* a warm-up only: the frame compiles whatever is missing */
    } finally {
      renderer.setRenderTarget(prev);
    }
    try {
      this.postfx?.prewarm?.();
    } catch {
      /* same: compiled on first use instead */
    }
  }

  _findVisualForState(pState) {
    if (pState.id != null && this.playerById.has(pState.id)) {
      return this.playerById.get(pState.id);
    }
    const slotKey = `${pState.team}:${pState.slot}`;
    if (this.playerBySlotKey.has(slotKey)) {
      return this.playerBySlotKey.get(slotKey);
    }
    if (pState.data?.idx != null) {
      const idxKey = `${pState.team}:idx:${pState.data.idx}`;
      if (this.playerBySlotKey.has(idxKey)) {
        return this.playerBySlotKey.get(idxKey);
      }
    }
    return null;
  }

  /**
   * @param {number} dt the scene's step (a 1932 replay: the time since its last film frame, main.js)
   * @param {number|null} perfDt the real frame time, when it is not dt: the post FX speed watch measures the device
   *   with it (a film frame's 60 ms step is no slow frame: it once stepped the auto quality down for good)
   */
  syncState(matchState, dt = 0.016, perfDt = null) {
    if (this.disposed) return;
    this._lastUltraState = this.draftMode || this.hideMatch ? null : matchState;
    this.postfx.perfDt = Number.isFinite(perfDt) ? perfDt : null;
    const realStep = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    // Pause (main.js sets world.frozen): nothing in the 3D scene advances (players, ball, crowd,
    // FX, camera drift, weather, film grain); the frame is just re-rendered under the pause menu
    const frozen = Boolean(this.frozen) && Boolean(matchState) && !this.draftMode;
    this.postfx.frozen = frozen;
    if (frozen) {
      // A still picture: drawn for the first frames of the pause, after a resize, and four times a second
      // after that (the canvas keeps showing the last frame; nothing in it moves). main.js sets frozenLive
      // while something copies the canvas every frame (a replay being recorded).
      this._frozenFrames = (this._frozenFrames || 0) + 1;
      this._frozenWait = (this._frozenWait || 0) + realStep;
      const live = this.frozenLive;
      this.frozenLive = false; // (set again by main.js every frame it holds)
      if (this._frozenFrames <= 3 || live || this._frozenDirty || this._frozenWait >= 0.25) {
        this._frozenWait = 0;
        this._frozenDirty = false;
        this._render(realStep);
      }
      return;
    }
    this._frozenFrames = 0;
    // Slow motion (super shot): minifigs, ball, crowd & stadium run at timeScale; camera + post FX stay real time
    const ts = Number.isFinite(this.timeScale) ? Math.min(Math.max(this.timeScale, 0), 1) : 1;
    const step = Math.max(realStep * ts, 0.0001);
    this.elapsed += step;

    this.stadium.update(step);
    // the lively fans (crowd.js LIVELY, strong cards) follow the ball in play
    if (this.stadium.crowd?.lively) {
      this.stadium.crowd.watch = matchState && !this.draftMode && !this.hideMatch ? matchState.ball?.pos || null : null;
    }

    if (matchState && !this.draftMode) {
      this.matchGroup.visible = !this.hideMatch; // (hideMatch: a film with its own figures, game/parkFilm1932.js)
      this.ballVisual.setVisible(true);

      const ballPos = matchState.ball?.pos || null;
      const shotCharge = matchState.shotCharge || 0;

      // Sync all 12 articulated LEGO players
      const players = matchState.players || [];
      // Name tags: only the human-controlled player, plus a teammate a pass is travelling to
      const humanTeam = players.find((p) => p.isControlled)?.team ?? null;
      const passTargetId = matchState.ball?.passTargetId ?? null;
      // klepka runner badge + slide-from-behind warning (its result colours the control ring below)
      this.playCues.update(matchState, humanTeam, this.elapsed, (ps) => this._findVisualForState(ps), Boolean(this.hideDecor));
      const foulRiskId = this.playCues.risk?.defenderId ?? null;
      // first touches on a received ball + shielding / shoulder-to-shoulder / bumps (before the poses are built)
      this.ballContact.preUpdate(matchState, step, this._findVisualBound);
      // body language cues (a replay / paused match starts none)
      this.bodyLanguage.update(matchState, matchState.paused ? 0 : step, this._visualById, Boolean(this.hideDecor) || Boolean(matchState.paused));
      for (let i = 0; i < players.length; i++) {
        const pState = players[i];
        const visual = this._findVisualForState(pState);
        // sent off (fouls.js) and gone down the tunnel: hidden until the next match
        if (visual && pState.hidden) {
          visual.root.visible = false;
          visual._offPitch = true;
          continue;
        }
        if (visual?._offPitch) {
          visual.root.visible = true;
          visual._offPitch = false;
        }
        if (visual) {
          visual.sync(pState, step, {
            // each team's own charge (MECZ WE DWÓCH / WE CZWORO: blue's human charges too)
            shotCharge: pState.isControlled ? matchState.shotCharges?.[pState.team] ?? shotCharge : 0,
            shotSweet: pState.isControlled ? matchState.shotSweets?.[pState.team] ?? matchState.shotSweet ?? null : null,
            foulRisk: foulRiskId != null && pState.id === foulRiskId,
            incomingPass:
              passTargetId != null && pState.id === passTargetId && pState.team === humanTeam,
            superReady: Boolean(this.superShotReady && pState.isControlled && pState.hasBall),
            superTackleReady: Boolean(this.superTackleReady && pState.isControlled && !pState.hasBall),
            ballPos,
            elapsed: this.elapsed,
            yawConvention: this.yawConvention,
            match: matchState,
          });
          // BRUDNE STROJE: his kit's dirt (a no-op until his quantized levels change)
          if (visual.kitDirt) visual.setKitDirt(this.kitDirt.levels(pState.id));
          // a boot dug in (hard cut, sudden stop, first step): turf flies the way he was going
          const plant = visual.plantFx;
          // rain: a running boot that lands flicks up droplets and a ring on the water (footSplash.js)
          const ff = visual.footfall;
          if (this.ultraMatch && !matchState.paused) this.ultraMatch.boot(pState, ff);
          if (ff && this.footSplash && !matchState.paused) {
            const wet = this.weather.pitchU.uWxWet.value;
            if (wet > 0.3) {
              const sp = Math.hypot(pState.vel?.x || 0, pState.vel?.z || 0);
              const fx = sp > 0.5 ? pState.vel.x / sp : Math.sin(pState.yaw || 0);
              const fz = sp > 0.5 ? pState.vel.z / sp : Math.cos(pState.yaw || 0);
              const lat = 0.11 * ff.side; // the boot's side: body-frame +x is his left
              this.footSplash.step(pState.pos.x + fx * 0.12 + fz * lat, pState.pos.z + fz * 0.12 - fx * lat, fx, fz, ff.k, wet);
            }
          }
          // frost: a puff of breath out of his mouth every breath, quicker when he runs (breathVapor.js)
          if (this.breathVapor && !matchState.paused && this.weather.kind === 'snow' && !this.hideDecor) {
            const sp = Math.hypot(pState.vel?.x || 0, pState.vel?.z || 0);
            const k = Math.min(1, sp / 8);
            const head = visual.figure?.head;
            if (head && visual.root?.visible !== false && this.breathVapor.due(pState.id, k)) {
              head.updateWorldMatrix(true, false);
              const d = visual.figure.dims;
              head.localToWorld(this._mouth.set(0, (d?.headH || 0.64) * 0.3, (d?.headD || 0.68) * 0.5 + 0.03));
              head.getWorldDirection(this._mouthDir);
              this.matchGroup.worldToLocal(this._mouth);
              this.breathVapor.breathe(this._mouth.x, this._mouth.y, this._mouth.z, this._mouthDir.x, this._mouthDir.y, this._mouthDir.z, pState.vel?.x || 0, pState.vel?.z || 0, k);
            }
          }
          if (plant && !matchState.paused) {
            const sp = Math.hypot(pState.vel?.x || 0, pState.vel?.z || 0);
            const back = plant.push ? -1 : 1; // pushing off: it flies out behind him
            const ux = sp > 0.5 ? (pState.vel.x / sp) * back : -Math.sin(pState.yaw || 0);
            const uz = sp > 0.5 ? (pState.vel.z / sp) * back : -Math.cos(pState.yaw || 0);
            this.brickFx.footPlant(pState.pos.x, pState.pos.z, ux, uz, plant.k);
            if (this.pitchMarks && !this.hideDecor && matchState.phase === 'playing') {
              this.pitchMarks.plant(pState.pos.x, pState.pos.z, ux, uz, plant.k, this.weather.snowCover > 0.03);
            }
          }
          if (this.hideDecor || Number.isFinite(matchState.fullTimeT)) {
            // goal replay (replay.js) / full-time ceremony: clean TV picture, no rings / name tags
            visual.controlRingGroup.visible = false;
            if (visual.superAuraMesh) visual.superAuraMesh.visible = false;
            if (visual.superPulseMesh) visual.superPulseMesh.visible = false;
            visual.passRingMesh.visible = false;
            if (visual.hintRingMesh) visual.hintRingMesh.visible = false;
            visual.teamRingMesh.visible = false;
            visual.nametagSprite.visible = false;
          } else if (this.cameraController.pitchActive || this.cameraController.cinematic?.steer) {
            // low 'pitch' camera / behind our throw-in or corner taker: the tag over his head would sit in the
            // middle of the picture (the HUD names him)
            visual.nametagSprite.visible = false;
          }
        }
      }

      // the controlled man the camera does not show: his badge on the screen edge (controlMarker.js);
      // hidden with the rings (replays, film cameras, the full-time ceremony)
      this.controlMarker?.update(
        players,
        this._findVisualBound,
        this.cameraController.camera,
        !this.hideDecor && !Number.isFinite(matchState.fullTimeT) && !this.cameraController.cinematic
      );
      // ZŁOTY WOLEJ ring (live play only, hidden with the control rings)
      this.volleyRing.update(
        matchState,
        realStep,
        this.volleyRingLead || 0,
        !this.hideDecor && !Number.isFinite(matchState.fullTimeT) && !this.cameraController.cinematic,
        this.volleyRingTeam
      );
      // Sync soccer ball, shadow, shot streak & goal particles
      this.ballVisual.update(matchState.ball, step, this.cameraController.camera, {
        cinematic: Boolean(this.cameraController.cinematic),
        // drawn ball vs physics ball: touches locked to the carrier's stride, first-touch path
        renderOffset: this.ballContact.ballOffset(matchState, step),
      });
      // the bricks off the ground in the pitch's colour (white on snow, rime on the frozen pitch)
      const snow = this.weather?.snowCover || 0;
      const turf = FROST_SURFACE.on ? 'frost' : snow > 0.45 ? 'snow' : snow > 0.03 ? 'snowy' : 'grass';
      if (this.brickFx.turf !== turf) this.brickFx.setTurf(turf);
      this.brickFx.update(matchState, matchState.paused ? 0 : step, this.cameraController.camera, realStep);
      this.footSplash?.update(matchState.paused ? 0 : step, this.renderer.domElement.height);
      this.breathVapor?.update(matchState.paused ? 0 : step, this.renderer.domElement.height);
      // KLOCKOWA PIANKA SĘDZIEGO: painted as the referee goes (by itself with no referee), gone ~20 s after the kick;
      // nothing in a replay or on the full-time films (clean TV picture)
      this.refSpray.update(matchState, step, {
        refereeOn: Boolean(matchState.referee) && Boolean(this.refereeVisual) && !this.noReferee && !this.hideReferee,
        hidden: Boolean(this.hideDecor) || Number.isFinite(matchState.fullTimeT),
        snow: (this.weather?.snowCover || 0) > 0.03,
      });
      this.divotFx?.update(step);
      // slide streaks, wear and snow tracks (the live match only: a replay leaves nothing new)
      if (this.pitchMarks && !matchState.paused && !this.hideDecor && matchState.phase === 'playing') {
        this.pitchMarks.update(matchState, step, this.weather.pitchEnv());
      }
      // BRUDNE STROJE: slides, dives, falls, running in the rain / snow (live play only: a replay adds nothing;
      // offline and online alike, from the snapshot). Read by the figures from the next frame. Strong devices only.
      if (richFxOn() && !matchState.paused && !this.hideDecor && !matchState.replay && LIVE_DIRT_PHASES.has(matchState.phase)) {
        this.kitDirt.update(matchState, step, this.weather.pitchEnv());
      }
      // (a dry pitch closes its scuffs up again, through stoppages too)
      if (this.pitchMarks && !matchState.paused) this.pitchMarks.settle(step, this.weather.pitchEnv());
      // the nets give where the ball really meets them (stadium.js NET_TOUCH)
      // (only a ball in play: one carried back for a goal kick passes through the netting)
      const netBall = matchState.phase === 'playing' || matchState.phase === 'goal' ? ballPos : null;
      this.stadium.trackBallForNets(netBall, matchState.ball?.radius || 0.44, matchState.paused ? 0 : step);
      // object motion blur (postfx.js OBJECT_BLUR_TUNING): the drawn ball and every figure on the pitch
      if (this.postfx?.trackMotion) {
        const OB = OBJECT_BLUR_TUNING;
        this.postfx.objTimeScale = ts;
        const bp = this.ballVisual.ballPivot;
        if (bp.visible && this.ballVisual.group.visible) {
          this.postfx.trackMotion('ball', bp.position.x, bp.position.y, bp.position.z, 0, OB.BALL_RADIUS);
        }
        for (const v of this.playerVisuals) {
          const rp = v.root.position;
          if (v.root.visible) {
            this.postfx.trackMotion(v.id, rp.x, rp.y + OB.FIGURE_FROM, rp.z, OB.FIGURE_TOP - OB.FIGURE_FROM, OB.FIGURE_RADIUS, OB.FIGURE_FROM);
          }
        }
      }

      // Update live night stadium LED scoreboard
      const flashTeam = matchState.phase === 'goal' ? matchState.lastGoal?.team || null : null;
      this.stadium.updateScoreboard(
        matchState.score,
        matchState.displayClockSec ?? matchState.clockSec,
        matchState.half || 1,
        flashTeam,
        matchState.stoppageSec || 0
      );
    } else {
      // Keep celebratory particles decaying smoothly even if matchState is null
      this.playCues.update(null, null, this.elapsed, () => null, true);
      this.volleyRing.update(null, realStep, 0, false);
      this.ballVisual.update(null, step, this.cameraController.camera);
      this.brickFx.update(null, step, this.cameraController.camera, realStep);
      this.footSplash?.update(step, this.renderer.domElement.height);
      this.breathVapor?.update(step, this.renderer.domElement.height);
      this.stadium.trackBallForNets(null, 0, step);
    }
    // corner flags: the weather's wind (a light breeze on a clear night), knocked by the ball and players
    this.stadium.cornerFlags?.update(step, this.weather?.look?.wind || null, this.draftMode ? null : matchState);

    this._updateFullTimeCam(this.draftMode ? null : matchState, realStep);
    this.fanCam?.update(this.draftMode ? null : matchState, realStep, { hidden: Boolean(this.hideDecor) });
    this.cameraController.update(this.draftMode ? null : matchState, realStep);
    if (this._kickoffSmoke === 'armed' && this.elapsed - this._kickoffSmokeAt > 10) this._lightKickoffSmoke(); // no kick event came
    this.pyro.update(step, this.cameraController.camera);
    this.lightShow?.update(step, this.cameraController.camera, {
      phase: this.draftMode ? null : matchState?.phase,
      night: this.dayLight?.day ? this.dayLight.lampK : 1,
    });
    this._syncSuites(step);
    this._applyBlackout(); // (after the light show: it sets the beams every frame)
    this.dayLight?.syncRim();
    this._applyFollowSpot(); // (after the blackout: it takes one of the spots the blackout dims)
    this._hidePitchOccluders(this.draftMode ? null : matchState);
    this.weather?.update(realStep, step, this.cameraController.camera);
    this.ultraMatch?.update(this._lastUltraState, step);
    this.filmLight?.(); // ŚWIĄTECZNA SCENA (scene/xmas/xmasFilm.js): its own light on the stadium's lamps
    this._render(realStep);
  }

  /**
   * Figure shadow proxies (klocuchFigure.js) only ever draw into the shadow map. Inside every
   * render() the render list is built before the shadow pass, so the proxy material is off for the
   * whole call and on only while the shadow map renders: 13+ fewer (empty) skinned draws a frame.
   */
  _shadowProxiesInShadowPassOnly() {
    const renderer = this.renderer;
    const shadowMap = renderer.shadowMap;
    const render = renderer.render.bind(renderer);
    const renderShadows = shadowMap.render.bind(shadowMap);
    renderer.render = (scene, camera) => {
      setKlocuchShadowProxyVisible(false);
      try {
        render(scene, camera);
      } finally {
        setKlocuchShadowProxyVisible(true);
      }
    };
    shadowMap.render = (lights, scene, camera) => {
      setKlocuchShadowProxyVisible(true);
      try {
        renderShadows(lights, scene, camera);
      } finally {
        setKlocuchShadowProxyVisible(false);
      }
    };
  }

  /** Final per-frame view work (camera already placed), then the post-processed render. */
  _render(dt) {
    holdKlocuchPoses(true); // (the mirror and the view: one pose, one upload)
    try {
      this._renderFrame(dt);
    } finally {
      holdKlocuchPoses(false);
    }
  }

  _renderFrame(dt) {
    const camera = this.cameraController.camera;
    if (this._startLevel && this.stadium?.keyLight) {
      const { quality, stage } = this._startLevel;
      this._startLevel = null;
      if (quality === 'low' || quality === 'lite' || quality === 'off') this._applyRuntimeLowEnd(quality, stage, true);
    }
    // ~once a second: FX and players are created during play
    this._singlePassFrame = ((this._singlePassFrame || 0) + 1) % 60;
    if (this._singlePassFrame === 1) this._singlePassTransparent();
    camera.updateMatrixWorld();
    this._syncCutaway(camera);
    if (this.ultra && !this.draftMode) this.stadiumProbe?.update(this);
    this._syncFigureLod(camera);
    // KAMERA KIBICA: its own small picture first (it re-classifies the crowd for its camera)
    if (this.fanCam?.frameDue) this.fanCam.renderFrame();
    // crowd: view culling + near/far LOD against this frame's camera
    this.stadium?.crowd?.prepareRender(camera, this.renderer.domElement.height);
    this.pitchMarks?.flush();
    this.controlMarker?.endFrame();
    this._renderPitchReflection(camera);
    const ultra = this.ultraMatch; // (postfx.render may step the quality down, which drops this.ultraMatch mid-frame)
    if (ultra?.lightFlare()) {
      try { this.postfx.render(this.scene, camera, dt); }
      finally { ultra.restoreLight(); }
    } else this.postfx.render(this.scene, camera, dt);
  }

  /**
   * A dry pitch's faint sheen is redrawn at most 45 times a second, on a frame that does not also move the stands
   * (at 60 fps the two take turns). A wet pitch, a camera cut or a zoom: redrawn at once.
   */
  _mirrorHolds(refl, camera, wet) {
    const now = performance.now();
    const age = now - (this._mirrorAt ?? -1e9);
    const eye = camera.matrixWorld.elements;
    const was = (this._mirrorEye ??= new Float64Array(17));
    let same = refl.drawn && wet < PITCH_REFLECTION.MIN_WET && age < 30;
    if (same) {
      const dx = eye[12] - was[12];
      const dy = eye[13] - was[13];
      const dz = eye[14] - was[14];
      const turn = Math.min(eye[0] * was[0] + eye[1] * was[1] + eye[2] * was[2], eye[8] * was[8] + eye[9] * was[9] + eye[10] * was[10]);
      const zoom = Math.abs(camera.projectionMatrix.elements[5] / was[16] - 1);
      same = dx * dx + dy * dy + dz * dz < 0.0625 && turn > 0.99966 && zoom < 0.01;
    }
    if (same && (age < 1000 / 45 || this.stadium?.crowd?.moved)) return true;
    this._mirrorAt = now;
    was.set(eye);
    was[16] = camera.projectionMatrix.elements[5];
    return false;
  }

  /** The mirrored view of the pitch. Ultra keeps a soft sheen even between showers. */
  _renderPitchReflection(camera) {
    const refl = this.pitchReflection;
    if (!refl) return;
    const P = PITCH_REFLECTION;
    const wet = this.weather.pitchU.uWxWet.value;
    this.weather.pitchU.uWxLampPower.value = this.stadium.venue === 'training' || isParkVenue(this.stadium.venue) ? 0
      : this.dayLight.lampK * (1 + this.stadium.lampSurge) * (1 - (this._blackout?.k || 0));
    const q = this.postfx.enabled && this.postfx.supported ? this.postfx.quality : 'off';
    refl.setQuality(q === 'ultra' && this.draftMode ? 'high' : q);
    if (!refl.wanted(wet)) {
      if (refl.active) {
        refl.active = false;
        this.weather.setPitchReflection(null, null, 0);
      }
      return;
    }
    // what the mirror shows (figures and FX are created during play: re-tagged about once a second)
    if (this._singlePassFrame === 2 || !this._reflTagged) {
      this._reflTagged = true;
      const st = this.stadium;
      const roots = (this._reflRoots = []);
      const tag = (o, layer, skip) => {
        if (!o) return;
        tagReflected(o, layer, skip);
        roots.push(o);
      };
      tag(st?.ledBoards?.group, P.LAYER_GLOW);
      for (const fs of st?.floodlightSprites || []) tag(fs.sprite, P.LAYER_GLOW);
      tag(this.ballVisual?.ballPivot, P.LAYER_GLOW);
      for (const g of st?.goals || []) tag(g.group, P.LAYER_SOLID);
      tag(st?.cornerFlags?.group, P.LAYER_SOLID);
      for (const v of this.playerVisuals || []) {
        tag(v.root, P.LAYER_SOLID, [v.controlRingGroup, v.superAuraMesh, v.superPulseMesh, v.passRingMesh, v.hintRingMesh, v.teamRingMesh, v.nametagSprite]);
      }
      // every light reaches the mirrored view too (same lighting, same shader programs as the main view)
      this.scene.traverse((o) => {
        if (!o.isLight) return;
        o.layers.enable(P.LAYER_GLOW);
        roots.push(o);
      });
    }
    const only = (this._reflOnly ??= []);
    only.length = 0;
    for (const o of this._reflRoots) if (shownInScene(o, this.scene)) only.push(o);
    if (this._mirrorHolds(refl, camera, wet) || refl.render(this.scene, camera, wet, only)) {
      const rain = THREE.MathUtils.smoothstep(wet, P.MIN_WET, 0.6);
      const k = refl.quality === 'ultra'
        ? THREE.MathUtils.lerp(0.31, P.STRENGTH, rain)
        : P.STRENGTH * Math.min(1, (wet - P.MIN_WET) / (0.6 - P.MIN_WET));
      this.weather.setPitchReflection(refl.texture, refl.matrix, k);
    } else {
      this.weather.setPitchReflection(null, null, 0);
    }
  }

  /**
   * three draws a transparent DoubleSide material in two passes (back faces, then front faces) and
   * flags it needsUpdate before each one: two draw calls and two shader-program lookups per object,
   * every frame. Here those are thin shells (goal nets, rings, trails, light cones, glass) that look
   * the same drawn in one pass.
   */
  _singlePassTransparent() {
    const props = this.renderer.properties;
    this.scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      for (const x of Array.isArray(m) ? m : [m]) {
        if (x.transparent && x.side === THREE.DoubleSide && !x.forceSinglePass) x.forceSinglePass = true;
        x._drawGroup = props.get(x).currentProgram?.id ?? 0; // (sortByProgram)
      }
    });
  }

  /**
   * The camera-side upper tier, roof and lamps are cut away only while they could block the view:
   * on the match camera, or on a cinematic camera standing in / behind that stand. Every other
   * cinematic shot (replays, special shots, set pieces) sees the whole main stand.
   */
  _syncCutaway(camera) {
    const stadium = this.stadium;
    if (!stadium) return;
    // (the low 'pitch' camera on the grass looks along the pitch: the whole main stand is in its picture;
    // the 'top' camera looks down from over the pitch: both stands are only at the edges, none in the way)
    const blocked = this.cameraController.cinematic
      ? camera.position.z * stadium.cutawaySide > CUTAWAY_CAMERA_Z
      : !this.cameraController.pitchActive && !this.cameraController.topActive;
    const want = !this.draftMode && blocked;
    if (want !== stadium.matchCutawayActive) stadium.setMatchCutaway(want);
    // the brick city around the stadium: not drawn while the camera cannot see past the plaza
    const city = stadium.surroundings;
    if (city) city.setInView(this.draftMode || !city.outOfView(camera, stadium.cutawaySide));
  }

  // Convenience alias for draft-mode loops that call world.render(dt)
  render(dt = 0.016) {
    this.syncState(null, dt);
  }

  triggerGoalFx(team, goalPos) {
    const pos = goalPos || { x: Math.sign(oppGoalX(team)) * 30.5, y: 1.5, z: 0 };
    const side = pos.x >= 0 ? 'right' : 'left';

    // the net takes the pace of the ball: a tap-in stirs it (0.75), a thunderbolt punches a deep pocket (1.9);
    // under a film camera (super / hyper shots ripple the net themselves) it stays the plain 1
    const netGain = this.cameraController.cinematic
      ? 1
      : THREE.MathUtils.clamp(0.75 + ((this.ballVisual.speed || 0) - 20) / 22, 0.75, 1.9);
    // (in open play the net waits for the ball itself; a film camera's shot ripples it at once)
    this.stadium.triggerNetRipple(side, pos, netGain, { onContact: !this.cameraController.cinematic });
    this.stadium.triggerGoalBanner(team);
    // Twierdza Reymonta: a goal for the visitors gets no stud confetti and no flash
    const silent = isRivalGoalSilence(team);
    if (!silent) this.ballVisual.triggerGoalBurst(team, pos);
    // a Wisła goal (every goal in the friendly, only ours in Twierdza): CO2 cannons behind that goal
    // (not at 1979's old Reymonta: no cannons, no smoke behind the goals then)
    if (!silent && !isParkVenue(this.stadium?.venue) && this.stadium?.venue !== 'reymonta1979' && !reymontaYear(this.stadium?.venue)) this.pyro.co2Jets(pos.x);
    this.cameraController.triggerGoalFocus(pos);
    // ŻYWE LOŻE: the VIP boxes go up with a Wisła goal, sink with the rivals' (_syncSuites)
    if (silent) this._vip.rivalAt = this._vip.clock;
    else this._vip.goalAt = this._vip.clock; // (with the light show on, its own clock is used: the burst after the dip)
    if (silent) return;
    // the light show (strong devices): at night the floodlights sag for a split second first, and the lens
    // flash lands with the burst (lightShow.js PRZYGASZENIE); elsewhere the flash comes at once
    const flash = () => this.postfx?.pulse('goal');
    // (1979's old Reymonta: no coloured beams or strobe from the stands, only the lens flash)
    if (this.lightShow && this.stadium?.venue !== 'reymonta1979' && !isParkVenue(this.stadium?.venue) && !reymontaYear(this.stadium?.venue)) this.lightShow.goal(team, { night: this.dayLight?.day ? this.dayLight.lampK ?? 0 : 1, onBurst: flash });
    else flash();
  }

  /**
   * ŻYWE LOŻE (skyboxes.js): the VIP boxes' uniforms, every frame (vipBoxMood.js). uGoalPulse follows the
   * light show's goal envelope (its own clock where there is no light show), uTension is the stands'
   * excitement, or minus the slump of the silence after a rival goal (rivalGoalSilence.js).
   * LOW_END (perfTier.js) and after the automatic step down: uVipDetail 0 (no sway, flicker or sparks).
   */
  _syncSuites(step) {
    const u = this.stadium?.suites?.glass?.uniforms;
    if (!u?.uGoalPulse) return;
    const v = this._vip;
    v.clock += step;
    u.uTime.value = v.clock;
    const ls = this.lightShow?.enabled ? this.lightShow : null;
    const crowd = this.stadium.crowd;
    const excite = crowd?.excitementTimer > 0 ? Math.min(1, crowd.excitementTimer / 0.6) : 0;
    v.excite += (excite - v.excite) * (1 - Math.exp(-4 * step));
    const mood = vipBoxMood({ goalT: ls ? ls.goalTime() : v.clock - v.goalAt, rivalT: v.clock - v.rivalAt, excite: v.excite });
    u.uGoalPulse.value = mood.pulse;
    u.uTension.value = mood.tension;
    u.uVipDetail.value = v.low ? 0 : 1;
  }

  /**
   * STRZELEC NA BANDACH: the goal just triggered also scrolls its scorer round the LED ring (ledBoards.js).
   * @param {{ team: string, num?: string|number, name?: string, minute?: number|null, own?: boolean }} info
   */
  showGoalScorer(info) {
    return Boolean(this.stadium?.ledBoards?.setScorer?.(info));
  }

  triggerPostFx(pos) {
    this.ultraMatch?.woodwork(pos);
    this.ballVisual.triggerPostSpark(pos);
    this.cameraController.addShake(0.3);
    this.postfx?.pulse('hit', 0.6);
    this.stadium.triggerCrowdExcitement(0.95);
  }

  /**
   * PRAWIE GOL (game/nearMiss.js): a hard shot on the woodwork / a ball booted off the line — white chips
   * fly off where it happened, the camera jolts (toward the goal it nearly went into) and shakes.
   * nm = nearMissOf(evt); n = the post event's normal.
   */
  triggerNearMissFx(nm, n = null) {
    if (!nm?.pos) return;
    this.ultraMatch?.nearMiss(nm.pos);
    this.brickFx?.nearMissChips(nm.kind, nm.pos, { k: nm.k, n });
    const gx = nm.pos.x >= 0 ? 1 : -1; // the goal it was (nearly) in
    this.cameraController.jolt(gx, 0, nm.kind === 'line' ? 0.5 : 0.55 + 0.35 * nm.k);
    this.cameraController.addShake(nm.kind === 'line' ? 0.34 : 0.36 + 0.2 * nm.k);
    this.postfx?.pulse('hit', 0.7);
  }

  triggerSaveFx(pos, team = 'red', spectacular = false) {
    if (spectacular) this.ultraMatch?.nearMiss(pos);
    this.ballVisual.triggerSaveSpark(pos, team, spectacular);
    if (spectacular) {
      this.cameraController.addShake(0.34);
      this.postfx?.pulse('hit', 0.55);
    }
  }

  /**
   * ZŁOTY WOLEJ (game/goldenVolley.js): a volley struck in the gold moment ('shot' with volleyPerfect) gets
   * gold sparks at the boot, a ~35 ms camera punch along the strike and a small flash. Feedback only.
   */
  triggerGoldenVolleyFx(evt) {
    const c = evt?.contact || evt?.pos;
    if (!c) return;
    const dx = evt.dir?.x ?? 0;
    const dz = evt.dir?.z ?? 0;
    this.brickFx?.volleySparks(c, dx, dz);
    this.cameraController.impulse(dx, dz, 0.24, 0.035);
    this.postfx?.pulse('hit', 0.45);
  }

  /** Briefly trigger a facial expression on a pitch player (e.g. 'joy' on a big save or steal). */
  triggerPlayerExpression(playerId, expr, sec = 1.0) {
    if (!playerId) return;
    const visual = this.playerById.get(playerId);
    visual?.triggerExpression?.(expr, sec);
  }

  /** Engine events -> brick debris; won balls also get a small shake + 'hit' pulse. */
  handleBrickFxEvent(evt) {
    this.bodyLanguage?.handleEvent(evt); // (offline and online events both come through here)
    this.divotFx?.handleEvent(evt);
    // KLOCKOWA PIANKA: a match (re)starts / the 2nd half: a clean pitch
    if (evt?.type === 'kickoff' || evt?.type === 'second_half') this.refSpray?.clear();
    this._pyroEvent(evt);
    if (evt?.type === 'kick' && evt.block && evt.playerId) {
      const v = this.playerById.get(evt.playerId);
      v?.triggerBlockBrace?.(Math.random() < 0.5 ? 1 : -1);
    }
    // PUŚĆ! (letItRun.js): the badge over him, a surprised marker, a murmur from the stands
    if (evt?.type === 'dummy') {
      this.playCues?.flashDummy(evt.playerId);
      if (evt.beatId) this.triggerPlayerExpression(evt.beatId, 'shock', 0.8);
      this.stadium.triggerCrowdExcitement(evt.beatId ? 0.55 : 0.35);
    }
    // PRZYJĘCIE KIERUNKOWE (firstTouch.js): past his marker with the first touch
    if (evt?.type === 'first_touch' && evt.beatId) {
      this.playCues?.flashTouch(evt.playerId);
      this.triggerPlayerExpression(evt.beatId, 'shock', 0.8);
      this.stadium.triggerCrowdExcitement(0.5);
    }
    if (evt?.type === 'heavy_touch' && evt.first) this.triggerPlayerExpression(evt.playerId, 'shock', 0.7);
    // ZAMACH-ZMYŁKA (skillMoves.js 'fakeshot'): whoever bought it (his stun / the keeper's freeze is in the state)
    if (evt?.type === 'skill_move' && evt.kind === 'fakeshot') {
      if (evt.beatId) this.triggerPlayerExpression(evt.beatId, 'shock', 0.9);
      this.stadium.triggerCrowdExcitement(evt.beatId ? 0.6 : 0.4);
    }
    if (evt?.type === 'shot' && evt.volleyPerfect) this.triggerGoldenVolleyFx(evt);
    if (evt?.type === 'gk_land' && evt.pos && this.pitchMarks && !this.hideDecor) {
      this.ultraMatch?.impact(evt.pos, 0, Math.sign(evt.dir || 1), true);
      this.pitchMarks.dive(evt.pos.x, evt.pos.z, Math.sign(evt.dir || 1), this.weather.snowCover > 0.03);
    }
    // ZIMOWA MURAWA (game/winterPitch.js): where the ball dug in, the snow is ploughed up down to the turf
    if (evt?.type === 'ball_snow' && evt.pos && this.pitchMarks && !this.hideDecor) {
      this.pitchMarks.plant(evt.pos.x, evt.pos.z, evt.dir?.x || 0, evt.dir?.z || 0, 0.6, true);
    }
    // POŚLIZG (game/slips.js): a sheet of water (rain) or a spray of snow, a skid in the turf, a wince
    if (evt?.type === 'slip' && evt.pos) {
      const fx = evt.dir?.x || 0;
      const fz = evt.dir?.z || 0;
      const k = Math.min(1, (evt.speed || 7) / 9);
      if (evt.surface === 'rain') this.footSplash?.burst(evt.pos.x, evt.pos.z, fx, fz, k);
      if (this.pitchMarks && !this.hideDecor) this.pitchMarks.plant(evt.pos.x, evt.pos.z, fx, fz, 1, this.weather.snowCover > 0.03);
      this.triggerPlayerExpression(evt.playerId, 'wince', 1.2);
      this.stadium.triggerCrowdExcitement(0.3);
    }
    const k = this.brickFx?.handleEvent(evt) || 0;
    if (k >= 0.5) {
      this.cameraController.addShake(0.1 + 0.12 * k);
      this.postfx?.pulse('hit', 0.18 + 0.22 * k);
    } else if (k > 0) {
      this.cameraController.addShake(0.06);
    }
  }

  /**
   * Full-time ceremony (whistleWindDown.js): once the pairs set off, a film camera from the match
   * cameras' side drifts in on the players (their centre and spread), handed back when the summary opens.
   */
  _updateFullTimeCam(matchState, dt) {
    const cc = this.cameraController;
    const t = matchState?.fullTimeT;
    const on = Number.isFinite(t) && t >= 1.2 && !matchState.paused;
    if (!on) {
      if (this._ftCam) {
        if (cc.cinematic === this._ftCam.pose) cc.setCinematic(null, { glide: true });
        this._ftCam = null;
      }
      return;
    }
    if (!this._ftCam) {
      if (cc.cinematic) return; // somebody else's film camera (a replay...)
      const cam = cc.camera;
      const dir = cam.getWorldDirection(new THREE.Vector3());
      this._ftCam = {
        pose: { position: cam.position.clone(), lookAt: cam.position.clone().addScaledVector(dir, 20), fov: cam.fov, roll: 0, shot: 'fulltime' },
        t0: t,
      };
      cc.setCinematic(this._ftCam.pose);
    }
    if (cc.cinematic !== this._ftCam.pose) return;
    let n = 0;
    let cx = 0;
    let cz = 0;
    for (const p of matchState.players || []) {
      if (p.isGK || p.sentOff) continue;
      cx += p.pos.x;
      cz += p.pos.z;
      n++;
    }
    if (!n) return;
    cx /= n;
    cz /= n;
    let spread = 0;
    for (const p of matchState.players || []) {
      if (p.isGK || p.sentOff) continue;
      spread = Math.max(spread, Math.hypot(p.pos.x - cx, p.pos.z - cz));
    }
    const side = cc.side;
    const k = t - this._ftCam.t0;
    // a slow sideways drift and push-in over the whole ceremony
    const dist = THREE.MathUtils.clamp(13 + spread * 1.15, 16, 34) - Math.min(k, 8) * 0.3;
    const drift = Math.sin(k * 0.16) * 5 - 2;
    const want = this._ftWant || (this._ftWant = new THREE.Vector3());
    const look = this._ftLook || (this._ftLook = new THREE.Vector3());
    want.set(cx + drift, 4.6 + dist * 0.26, cz + side * dist);
    look.set(cx + drift * 0.3, 1.25, cz);
    const a = 1 - Math.exp(-1.7 * dt);
    const pose = this._ftCam.pose;
    pose.position.lerp(want, a);
    pose.lookAt.lerp(look, a);
    pose.fov += (36 - pose.fov) * a;
  }

  /** Smoke flares along the far long stand: armed by the 1st-half kickoff, lit by the first kick. */
  _pyroEvent(evt) {
    const type = evt?.type;
    if (type === 'kickoff' && (evt.half ?? 1) === 1 && this._kickoffSmoke === 'idle') {
      this._kickoffSmoke = 'armed';
      this._kickoffSmokeAt = this.elapsed;
    } else if (this._kickoffSmoke === 'armed' && (type === 'pass' || type === 'kick' || type === 'shot')) {
      this._lightKickoffSmoke();
    }
  }

  _lightKickoffSmoke() {
    this._kickoffSmoke = 'done';
    if (this.stadium?.venue && this.stadium.venue !== 'stadium') return; // (no stand, no fans at the training ground; no flares in 1979)
    // the stand opposite the match cameras (cameras on side s -> flares at z = -s)
    this.pyro.smokeFlares(-this.cameraController.side);
  }

  triggerCrowdExcitement(level = 0.85) {
    this.stadium.triggerCrowdExcitement(level);
  }

  /** STADION, KTÓRY REAGUJE NA GRĘ (game/crowdPlay.js): the stands' moods this frame. */
  setCrowdPlay(play) {
    this.stadium.setCrowdPlay(play);
  }

  /** 'clear' | 'rain' | 'snow' | 'mist' (visuals only; gameplay: game/weatherRules.js) */
  setWeather(kind) {
    return this.weather?.set(kind) || 'clear';
  }

  /**
   * GASNĄ ŚWIATŁA (ROZWAŁKA's intro, scene/mayhemIntro.js): k 0..1 = how far the floodlights are off (the key
   * light, the pitch spots, the fill, the beams, the lamp glass, the rain they light; the sky light and the warm
   * lights under the roofs keep a little); lamps (optional) = each floodlight head's own 0..1, so the banks can go
   * out one by one. The stands' own lamps and the LED boards stay on. 0 puts everything back as it was. Applied every frame (after the light show).
   */
  setBlackout(k, lamps = null) {
    const v = Math.max(0, Math.min(1, Number(k) || 0));
    if (v <= 0 && !this._blackout) return;
    this._blackout ||= { k: 0, lamps: null, base: null };
    this._blackout.k = v;
    this._blackout.lamps = lamps;
  }

  /**
   * SNOP NA PIŁKĘ (ROZWAŁKA's finale, scene/mayhemFx.js): k 0..1 = one of the pitch's floodlight spots (on the
   * stand opposite the cameras) leaves the wash and follows (x, z) as a narrow, strong beam. No new light: the
   * spot is borrowed, so no shader is rebuilt. look: { intensity, angle, penumbra } at k = 1. 0 puts the spot
   * back as it was. Applied every frame, after the blackout.
   */
  setFollowSpot(k, x = 0, z = 0, look = null) {
    const v = Math.max(0, Math.min(1, Number(k) || 0));
    if (v <= 0 && !this._followSpot) return;
    this._followSpot ||= { k: 0, x: 0, z: 0, look: null, base: null };
    Object.assign(this._followSpot, { k: v, x, z, look: look || this._followSpot.look });
  }

  /** The follow spot's lamp (its place under the roof), or null while none is lit. */
  get followSpotLamp() {
    const f = this._followSpot;
    return f?.base ? this.stadium?.pitchSpots?.[f.base.idx]?.position || null : null;
  }

  _applyFollowSpot() {
    const f = this._followSpot;
    if (!f) return;
    const spots = this.stadium?.pitchSpots || [];
    if (!spots.length) {
      this._followSpot = null;
      return;
    }
    if (!f.base) {
      // a lamp on the far stand, the one nearest to the ball along the pitch
      const far = -Math.sign(this.cameraController?.side || 1);
      let idx = 0;
      let best = Infinity;
      spots.forEach((l, i) => {
        const d = (Math.sign(l.position.z) === far ? 0 : 1000) + Math.abs(l.position.x - f.x);
        if (d < best) {
          best = d;
          idx = i;
        }
      });
      const l = spots[idx];
      f.base = { idx, own: this._blackout?.base?.spots?.[idx] ?? l.intensity, angle: l.angle, penumbra: l.penumbra, target: l.target.position.clone() };
    }
    const B = f.base;
    const l = spots[B.idx];
    const k = f.k;
    const L = f.look || {};
    const mix = (a, b) => a + (b - a) * k;
    const washed = B.own * (1 - (this._blackout?.k || 0)); // what the blackout leaves of it
    l.intensity = mix(washed, L.intensity ?? B.own);
    l.angle = mix(B.angle, L.angle ?? B.angle);
    l.penumbra = mix(B.penumbra, L.penumbra ?? B.penumbra);
    l.target.position.set(mix(B.target.x, f.x), B.target.y, mix(B.target.z, f.z));
    if (k <= 0) this._followSpot = null; // (the spot is back in the wash)
  }

  _applyBlackout() {
    const b = this._blackout;
    const st = this.stadium;
    if (!b || !st) return;
    const sprites = st.floodlightSprites || [];
    const leds = this.dayLight?.floodLeds || [];
    const cone = st.coneMat?.uniforms?.uOpacity;
    if (!b.base) {
      b.base = {
        key: st.keyLight?.intensity ?? 0,
        fill: st.fillLight?.intensity ?? 0,
        hemi: st.hemiLight?.intensity ?? 0,
        spots: (st.pitchSpots || []).map((l) => l.intensity),
        accents: (st.accentLights || []).map((l) => l.intensity),
        masts: (this.weather?.layers || []).map((l) => l.mat.uniforms.uMastCount.value),
        cone: cone?.value ?? 0,
        sprites: sprites.map((fs) => ({ opacity: fs.sprite.material.opacity, flareK: fs.flareK })),
        leds: leds.map((e) => e.m.emissiveIntensity),
      };
    }
    const B = b.base;
    const k = b.k;
    const on = 1 - k;
    if (st.keyLight) st.keyLight.intensity = B.key * on;
    if (st.fillLight) st.fillLight.intensity = B.fill * (1 - 0.8 * k);
    if (st.hemiLight) st.hemiLight.intensity = B.hemi * (1 - 0.7 * k);
    (st.accentLights || []).forEach((l, i) => {
      if (B.accents[i] != null) l.intensity = B.accents[i] * (1 - 0.7 * k);
    });
    // the rain shows only where a floodlight beam catches it
    (this.weather?.layers || []).forEach((l, i) => {
      if (B.masts[i] != null) l.mat.uniforms.uMastCount.value = k > 0.5 ? 0 : B.masts[i];
    });
    (st.pitchSpots || []).forEach((l, i) => {
      if (B.spots[i] != null) l.intensity = B.spots[i] * on;
    });
    if (cone) cone.value = B.cone * on;
    sprites.forEach((fs, i) => {
      const s = B.sprites[i];
      if (!s) return;
      const lon = 1 - (b.lamps?.[i] ?? k);
      fs.sprite.material.opacity = s.opacity * lon;
      fs.flareK = (s.flareK ?? 1) * lon;
    });
    leds.forEach((e, i) => {
      if (B.leds[i] != null) e.m.emissiveIntensity = B.leds[i] * (1 - 0.92 * k);
    });
    if (k <= 0) this._blackout = null; // (all of it is back at its own values)
  }

  /** 'night' | 'day' (a late-afternoon sun instead of the floodlights) | 'sunset' (visuals only: dayLight.js) */
  setDaytime(kind) {
    return this.dayLight?.set(kind) || 'night';
  }

  /**
   * 'stadium' | 'training' (OŚRODEK TRENINGOWY for the Trening mode: stadium.setVenue, trainingGround.js) |
   * 'reymonta1979' (the old stadium of Powroty na Reymonta: oldReymonta.js) |
   * 'park1932' (the timber ground of the club's park, Powroty 1932: park1932.js) |
   * 'reymonta1998' .. 'reymonta2004' (Reymonta of the 1999-2004 matches: reymonta1998.js)
   */
  setVenue(kind) {
    const venue = this.stadium?.setVenue?.(kind) || 'stadium';
    this.ballVisual?.setLeather?.(isParkVenue(venue));
    // the old ground's crowd: its flat fans are baked the first time it is shown (as the main crowd's in init)
    const crowd = venue === 'reymonta1979' ? this.stadium?.oldCrowd : reymontaYear(venue) ? this.stadium?.r98Crowd : null;
    if (crowd?.flatFans && !crowd._flatBaked) {
      crowd._flatBaked = true;
      try {
        crowd.bakeFlatFans(this.renderer);
      } catch (err) {
        console.warn('[world] old stadium flat fans', err);
      }
    }
    if ((this.stadium?.trainingGround || this.stadium?.oldGround || this.stadium?.parkGround || this.stadium?.r98Ground) && this.dayLight?._attached) this.dayLight.refresh?.();
    return venue;
  }

  cycleCamera() {
    return this.cameraController.cycleMode();
  }

  getCameraMode() {
    return this.cameraController.mode;
  }

  /** World XZ directions of screen-right / screen-down for the match cameras (for input mapping). */
  getScreenBasis() {
    return this.cameraController.getScreenBasis();
  }

  /** The minimap's orientation: the side cameras' basis, or the top-down camera's (the pitch stood up). */
  getMapBasis() {
    return this.cameraController.getMapBasis();
  }

  /**
   * Low 'pitch' camera: a minifig right at the lens, or standing between it and the man it follows, would
   * fill the screen. Hidden while that lasts (replay.js does the same for its angles).
   */
  _hidePitchOccluders(matchState) {
    const hidden = (this._pitchHidden ||= []);
    const was = (this._pitchHiddenIds ||= new Set());
    was.clear();
    for (const v of hidden) {
      if (v.root && !v._offPitch) v.root.visible = true;
      if (v._pitchHideId != null) was.add(v._pitchHideId);
    }
    hidden.length = 0;
    const cam = this.cameraController;
    if (!matchState || !cam.pitchActive || cam.cinematic) return;
    const from = cam.camera.position;
    const to = cam.pitchFocus; // the ball
    const vx = to.x - from.x;
    const vz = to.z - from.z;
    const vv = vx * vx + vz * vz || 1;
    const followId = matchState.localVersus ? null : (matchState.players || []).find((p) => p.isControlled || p.id === matchState.controlledId)?.id;
    for (const p of matchState.players || []) {
      if (p.id === followId || p.hidden || !p.pos) continue;
      const t = ((p.pos.x - from.x) * vx + (p.pos.z - from.z) * vz) / vv;
      const d = Math.hypot(from.x + vx * t - p.pos.x, from.z + vz * t - p.pos.z);
      // a little more room to come back into view than to vanish: no flicker on the edge
      const k = was.has(p.id) ? 1.25 : 1;
      const near = Math.hypot(p.pos.x - from.x, p.pos.z - from.z) < 2.4 * k;
      if (!near && (t < 0 || t > 0.6 * k || d > 0.75 * k)) continue;
      const v = this._findVisualForState(p);
      if (v?.root?.visible) {
        v.root.visible = false;
        v._pitchHideId = p.id;
        hidden.push(v);
      }
    }
  }

  _attachProbe() {
    if (!this.stadiumProbe) {
      this.stadiumProbe = new StadiumProbe(this.renderer);
      this.stadiumProbe.attachBall(this.ballVisual.ballModel);
      const glass = this.stadium.suites?.glass;
      if (glass) {
        glass.uniforms.uStadium = this.stadiumProbe.uniforms.uStadium;
        glass.uniforms.uStadiumGain = this.stadiumProbe.uniforms.uStadiumGain;
        glass.uniforms.uAbsLight = this.stadiumProbe.uniforms.uAbsLight;
        glass.uniforms.uBoardColor = this.stadiumProbe.uniforms.uBoardColor;
      }
    }
  }

  _syncUltra() {
    const active = this.postfx.quality === 'ultra' && !LOW_END;
    if (active) this._attachProbe();
    const full = active && this.postfx.ultra2;
    if (active && !this.ultraMatch) {
      if (this._runtimeLow) this._restoreDesktop();
      this.ultraMatch = new UltraMatch(this, full);
      this.ultraMatch.update(this._lastUltraState, 0);
    } else if (!active && this.ultraMatch) {
      this.ultraMatch.dispose();
      this.ultraMatch = null;
    } else if (this.ultraMatch && this.ultraMatch.full !== full) {
      this.ultraMatch.setFull(full);
      this.ultraMatch.update(this._lastUltraState, 0);
    }
    this._frozenDirty = true;
    this.weather.pitchU.uWxUltra.value = this.ultraMatch ? 2 : active ? 1 : 0;
    if (active === this.ultra) return;
    this.ultra = active;
    if (!active) this.stadiumProbe?.dispose();
    this.stadium.setShadowSize(active ? 4096 : 2048);
    this.dayLight.refresh();
  }

  /**
   * When PostFX auto-quality steps down to 'low', 'lite' or 'off', also step down heavy scene
   * settings (2048 PCFSoft shadows -> 1024 PCF, hide the 6 decorative PointLights, cap canvas DPR)
   * unless ?perf=high explicitly locked desktop high settings.
   */
  _onPostfxQualityChange(quality, _prev, meta) {
    this._syncUltra();
    if (!meta?.auto || getPerfOverride() === 'high') return;
    if (quality !== 'low' && quality !== 'lite' && quality !== 'off') return;
    this._applyRuntimeLowEnd(quality, meta.stage || 0);
  }

  // An Ultra adapter may have inherited the watchdog's low level from an earlier session on the iGPU.
  _restoreDesktop() {
    this._runtimeLow = false;
    this.ballVisual.setRichTrail(true);
    this._vip.low = false;
    this.lightShow?.setEnabled(true);
    setRichFxRuntimeOff(false);
    for (const v of this.playerVisuals) v.kitDirt?.enable();
    setKlocuchDetail(1);
    this.stadium.setShadowsEnabled(true);
    setBlobShadowStrong(false);
    this.stadium.setLowEndLighting(false);
    if (this.stadium.crowd) {
      this.stadium.crowd.throttle = false;
      this.stadium.crowd.throttleHz = 45;
    }
    this._setShadowFilter(THREE.PCFSoftShadowMap);
    this._pixelRatioCap = MAX_PIXEL_RATIO;
    this.resize();
  }

  _applyRuntimeLowEnd(quality, stage = 0, remembered = false) {
    this._runtimeLow = true;
    const notes = [];
    this.ballVisual?.setRichTrail(false); // (a strong device's extra: the plain streak from here on)
    this._vip.low = true; // ŻYWE LOŻE: the boxes' guests sit still, no flicker or sparks
    if (this.lightShow?.enabled) {
      this.lightShow.setEnabled(false); // (a strong device's extra)
      notes.push('light show off');
    }
    if (richFxOn()) {
      // BRUDNE STROJE and the radar's ribbon (richFx.js): strong-device extras, off from here on
      setRichFxRuntimeOff();
      for (const v of this.playerVisuals || []) v.kitDirt?.disable();
      notes.push('kit dirt / shot ribbon off');
    }
    setKlocuchDetail(0.5); // figures built from now on (the next match)
    if (!getKlocuchKitAtlas()) {
      // the figures on the pitch right now are re-skinned onto kit atlases: ~6 fewer draw calls each
      setKlocuchKitAtlas(this._kitAtlasScale());
      for (const v of this.playerVisuals || []) refreshKlocuchSkin(v.modelAlign || v.root);
      notes.push('figure kit atlases');
    }
    let targetCap = quality === 'lite' || quality === 'off' ? 1 : 1.25;
    if (stage >= 1) {
      // post FX off and still slow: a lower canvas resolution (the HUD is DOM and stays sharp), but never
      // under ~480 / ~400 / ~340 lines, which a phone held sideways is close to at 1x
      const cssH = Math.max(1, this.containerEl?.clientHeight || window.innerHeight || 720);
      const scale = stage >= 3 ? 0.5 : stage >= 2 ? 0.66 : 0.8;
      const minLines = stage >= 3 ? 340 : stage >= 2 ? 400 : 480;
      targetCap = Math.min(1, Math.max(scale, minLines / cssH));
    }
    if (stage >= 2 && this.stadium?.setShadowsEnabled?.(false)) {
      setBlobShadowStrong(true); // the figures keep a (darker) blob shadow on the turf
      notes.push('real-time shadows off');
    }
    if (targetCap < this._pixelRatioCap) {
      this._pixelRatioCap = targetCap;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this._pixelRatioCap));
      this.resize();
      notes.push(`DPR <= ${targetCap}`);
    }

    const crowd = this.stadium?.crowd;
    if (crowd && !crowd.throttle) {
      crowd.throttle = true;
      notes.push('crowd animation <= 45 Hz');
    }
    if (crowd && stage >= 3 && crowd.throttleHz > 16) {
      crowd.throttleHz = 16; // the last step: the stands move on every second frame of a paced 30
      notes.push('crowd animation <= 16 Hz');
    }

    const lightRes = this.stadium?.setLowEndLighting?.(true);
    this.dayLight?.refresh(); // (the stadium has just set the night's sky light)
    if (lightRes?.lightsChanged) notes.push('accent point lights off');
    if (lightRes?.shadowResized) notes.push('shadow map 1024');

    if (this._setShadowFilter(THREE.PCFShadowMap)) notes.push('PCF shadows');

    if (notes.length > 0) {
      console.info(`[perf] ${remembered ? 'remembered level' : 'low FPS'} (${quality}${stage ? ' +' + stage : ''}) -> ${notes.join(', ')}`);
    }
  }

  _setShadowFilter(type) {
    if (this.renderer.shadowMap.type !== type) {
      this.renderer.shadowMap.type = type;
      // Recompile lit materials when switching between PCF and PCFSoft.
      const seen = new Set();
      this.scene.traverse((o) => {
        if (!o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m || seen.has(m)) continue;
          seen.add(m);
          if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial) {
            m.needsUpdate = true;
          }
        }
      });
      return true;
    }
    return false;
  }

  /** 0 | 30: the main loop draws at most this many frames a second (PostFX._pace; main.js obeys). */
  get frameCap() {
    return this.postfx?.frameCap || 0;
  }

  /** Kit atlas scale against the 512 px prints: half on phones (small screens), three quarters on weak computers, full size elsewhere. */
  _kitAtlasScale() {
    return this.perfTier?.mobile ? 0.5 : LOW_END ? 0.75 : 1;
  }

  /**
   * Match figures that are small in the picture are drawn from their lighter copy (klocuchFigure.js
   * setKlocuchLod: half the edge segments, a third of the triangles). A figure taller than ~260 canvas
   * pixels (replays, celebrations, the intro, the low camera) gets its full one; back under ~220.
   */
  _syncFigureLod(camera) {
    const vs = this.playerVisuals;
    if (!vs?.length) return;
    const e = camera.matrixWorld.elements;
    const k = this.renderer.domElement.height * 0.5 * camera.projectionMatrix.elements[5] * FIGURE_LOD.HEIGHT;
    for (const v of vs) {
      const root = v.modelAlign || v.root;
      if (!root) continue;
      const m = root.matrixWorld.elements;
      const px = k / Math.max(0.5, Math.hypot(m[12] - e[12], m[13] + FIGURE_LOD.HEIGHT / 2 - e[13], m[14] - e[14]));
      const low = px < (v._lodLow ? FIGURE_LOD.FULL_PX : FIGURE_LOD.LOW_PX) * (this.ultra ? 0.58 : 1);
      if (low !== v._lodLow) {
        v._lodLow = low;
        setKlocuchLod(root, low);
      }
    }
  }

  /** Render one native UHD frame, including post-processing, without the DOM or player markers. */
  saveUltraPhoto() {
    if (!this.postfx.ultra2 || !this.ultraMatch || this.draftMode || this.disposed || this._savingPhoto) return;
    const r = this.renderer;
    const size = r.getSize(new THREE.Vector2());
    const ratio = r.getPixelRatio();
    const camera = this.cameraController.camera;
    const aspect = camera.aspect;
    const frozen = this.postfx.frozen;
    const hidden = [];
    for (const v of this.playerById.values()) {
      for (const o of [v.controlRingGroup, v.passRingMesh, v.hintRingMesh, v.teamRingMesh, v.nametagSprite]) {
        if (o?.visible) { o.visible = false; hidden.push(o); }
      }
    }
    this._savingPhoto = true;
    try {
      r.setDrawingBufferSize(3840, 2160, 1);
      this.postfx.frozen = true;
      this.cameraController.setAspect(16 / 9);
      this._render(0);
      r.domElement.toBlob((blob) => {
        this._savingPhoto = false;
        if (!blob) return;
        const link = document.createElement('a');
        link.download = `Wisla-4K-${Date.now()}.png`;
        link.href = URL.createObjectURL(blob);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }, 'image/png');
    } catch (error) {
      this._savingPhoto = false;
      console.warn('[Ultra 2.0] 4K', error);
    } finally {
      for (const o of hidden) o.visible = true;
      this.cameraController.setAspect(aspect);
      this.postfx.frozen = frozen;
      r.setDrawingBufferSize(size.x, size.y, ratio);
      this._frozenDirty = true;
      this._render(0);
    }
  }

  resize() {
    if (this.disposed || !this.containerEl) return;
    const width = Math.max(1, this.containerEl.clientWidth || window.innerWidth || 1280);
    const height = Math.max(1, this.containerEl.clientHeight || window.innerHeight || 720);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this._pixelRatioCap));
    this.renderer.setSize(width, height, false);
    this.cameraController.setAspect(width / height);
    this.postfx?.setSize();
    this._frozenDirty = true; // (a resize clears the canvas: the paused picture is drawn again)
  }

  /** After the WebGL context came back: the stadium reflection and the flat fans' atlas (GPU-only pictures). */
  _repaintAfterContextLoss() {
    if (this.disposed) return;
    if (this.stadiumProbe) this.stadiumProbe.key = null; // (captured again on the next update)
    try {
      this.stadium?.crowd?.flatFans?.rebake(this.renderer);
    } catch (err) {
      console.warn('[world] flat fans after the context loss', err);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.domElement.removeEventListener('webglcontextrestored', this._onGlRestored);
    this.ultraMatch?.dispose();
    this._clearPlayers();
    this.ballVisual.dispose();
    this.brickFx.dispose();
    this.footSplash?.dispose();
    this.breathVapor?.dispose();
    this.refSpray?.dispose();
    this.playCues?.dispose();
    this.volleyRing?.dispose();
    this.playerFactory.dispose();
    this.stadium.dispose(this.scene);
    this.weather?.dispose();
    this.pitchMarks?.dispose();
    this.controlMarker?.dispose();
    this.pitchReflection?.dispose();
    this.stadiumProbe?.dispose();
    this.fanCam?.dispose();
    this.dayLight?.dispose();
    this.pyro?.dispose();
    this.lightShow?.dispose();
    this.postfx?.dispose();
    this.renderer.dispose();
    const dom = this.renderer.domElement;
    if (dom?.parentNode) dom.parentNode.removeChild(dom);
  }
}
