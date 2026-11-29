import './ui/styles.css';
import { LegoNightWorld } from './scene/world.js';
import { MatchEngine } from './game/matchEngine.js';
import { MatchAudio } from './game/audio.js';
import { MenuMusic } from './game/menuMusic.js';
import { announceGoal } from './game/announcer.js';
import { pickAutoSquads } from './game/constants.js';
import { DraftScreen } from './ui/draftScreen.js';
import { MatchHud } from './ui/matchHud.js';
import { initLiveMinifigs } from './ui/liveMinifig.js';
import { TouchControls } from './game/touchControls.js';
import { GoalCelebrations } from './scene/celebrations.js';
import { IntroCinematic } from './scene/introCinematic.js';
import { attachCapo } from './scene/capo.js';
import { attachReferee } from './scene/refereeVisual.js';
import { SuperShot } from './game/superShot.js';
import { HyperShot } from './game/hyperShot.js';
import { RivalSuperShot } from './game/rivalSuperShot.js';
import { MatchStats } from './game/matchStats.js';
import { GoalReplay } from './game/replay.js';
import { SetPieceHud } from './ui/setPieceHud.js';
import { installMobileFullscreen } from './game/mobileFullscreen.js';
import { WEATHER_RULES, WEATHER_CAPTIONS, resolveWeather, setWeatherRules } from './game/weatherRules.js';
import { WeatherAmbience } from './game/weatherAudio.js';

installMobileFullscreen();

const CAMERA_TOASTS = {
  broadcast: 'Kamera: transmisja',
  action: 'Kamera: akcja',
  tactical: 'Kamera: taktyczna',
};

function setLoadingProgress(pct, text) {
  const bar = document.getElementById('loading-bar-fill');
  const status = document.getElementById('loading-status');
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (status && text) status.textContent = text;
}

function hideLoadingOverlay() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.classList.add('is-hidden');
  }
}

async function fetchJson(url, optional = false) {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      if (optional) return null;
      throw new Error(`HTTP ${res.status} loading ${url}`);
    }
    return await res.json();
  } catch (err) {
    if (optional) return null;
    throw err;
  }
}

async function bootstrap() {
  const canvasContainer = document.getElementById('canvas-container');
  const draftLayer = document.getElementById('draft-layer');
  const hudLayer = document.getElementById('hud-layer');

  let world = null;
  let engine = null;
  let audio = null;
  let menuMusic = null; // squad-selection music (draft + stadium peek), fades out for the intro
  let draftScreen = null;
  let matchHud = null;
  let touchControls = null;
  let celebrations = null;
  let intro = null; // pre-match cinematic (plays before every kickoff, skippable)
  let superShot = null; // SUPER STRZAŁ: stars meter, slow-mo aim, cinematic unstoppable shot
  let hyperShot = null; // HIPER STRZAŁ: QTE on a high ball into the box, acrobatic cinematic finish
  let rivalShot = null; // blue's SUPER STRZAŁ at our goal + our keeper's SUPER OBRONA (QTE)
  let replay = null; // POWTÓRKA: goal replay after the celebration (records the last seconds of play)
  let matchStats = null; // post-match stats, ratings, player of the match (from engine events + snapshots)
  let setPieceHud = null; // fouls, cards, penalties, direct free kicks: camera framing, aim / power / curl overlay
  let referee = null; // the referee on the pitch (game/referee.js + scene/refereeVisual.js), visual only
  let rafId = 0;
  let appMode = 'draft';
  let lastMatchConfig = null;
  let disposed = false;

  try {
    setLoadingProgress(18, 'Wczytuję kadrę…');

    const [manifest, roster, gkManifest] = await Promise.all([
      fetchJson(`${import.meta.env.BASE_URL}assets/manifest.json`),
      fetchJson(`${import.meta.env.BASE_URL}assets/roster.json`),
      fetchJson(`${import.meta.env.BASE_URL}assets/gk/gk-manifest.json`, true),
    ]);

    setLoadingProgress(48, 'Zapalam jupitery przy Reymonta…');

    world = new LegoNightWorld(canvasContainer);
    await world.init(manifest);
    world.setDraftMode(true);

    setLoadingProgress(82, 'Wpuszczam kibiców na trybuny…');

    // Match sounds (doping loop etc.) are only needed once a match starts: load them in the
    // background instead of holding the loading screen (MatchAudio starts the crowd loop as soon
    // as it is decoded if the match already asked for it).
    audio = new MatchAudio();
    audio.init?.()?.catch?.(() => {});

    const cycleCamera = () => {
      if (!world || typeof world.cycleCamera !== 'function') return;
      const mode = world.cycleCamera();
      if (matchHud && mode) {
        matchHud.setCameraMode(mode);
        matchHud.showToast(CAMERA_TOASTS[mode] || `Kamera: ${mode}`, 1300);
      }
    };

    const togglePause = () => {
      if (appMode !== 'match' || !engine) return;
      engine.togglePause();
    };
    // Esc / P / Start: skip a running goal celebration, otherwise pause
    const pauseOrSkip = () => {
      if (appMode === 'match' && replay?.handlePauseRequest()) return; // goal replay: skip it
      if (appMode === 'match' && celebrations?.handlePauseRequest()) return;
      togglePause();
    };

    const toggleMute = () => {
      if (!audio) return;
      let muted = false;
      if (typeof audio.toggleMute === 'function') {
        muted = audio.toggleMute();
      } else if (typeof audio.setMuted === 'function') {
        muted = !audio.muted;
        audio.setMuted(muted);
      }
      matchHud?.setMuted(Boolean(muted));
      draftScreen?.setMuted(Boolean(muted));
    };

    const handleGoal = (goalInfo) => {
      const state = engine?.getState?.();
      const enriched = {
        ...goalInfo,
        score: goalInfo?.score || state?.score,
      };
      world?.triggerGoalFx?.(enriched.team, enriched.goalPos || enriched.pos || state?.ball?.pos);
      matchHud?.showGoalBanner(enriched);
      engine?.rumble?.({ duration: 420, strong: 0.85, weak: 0.65 });
      announceGoal(enriched, { audio, engine }); // PA "GOOOL DLA WISŁY KRAKÓW!" ~2.5 s later
      // scorer close-up + celebration pick (S / D / A); after a super shot once its camera hands back
      const startCelebration = () => celebrations?.start(enriched);
      if (
        !superShot?.deferCelebration(startCelebration) &&
        !hyperShot?.deferCelebration(startCelebration) &&
        !rivalShot?.deferCelebration(startCelebration)
      )
        startCelebration();
    };

    const handleMatchEvent = (evt) => {
      const eventObj = typeof evt === 'string' ? { type: evt } : evt;
      const type = eventObj?.type;
      if (!type) return;

      // Single authoritative audio dispatch for all match events (kickoff, kick, pass, shot, post, save, goal, halftime, fulltime)
      if (typeof audio?.handleMatchEvent === 'function') {
        audio.handleMatchEvent(eventObj);
      }
      superShot?.handleEvent(eventObj); // SUPER stars for ball wins
      hyperShot?.handleEvent(eventObj); // HIPER: new ball flights, woodwork during its cinematic
      rivalShot?.handleEvent(eventObj); // blue SUPER stars (ball wins), keeper stars (our saves)
      matchStats?.handleEvent(eventObj); // per-player stats for the full-time summary
      world?.handleBrickFxEvent?.(eventObj); // flying LEGO bricks: slides, tackles, interceptions
      setPieceHud?.handleEvent(eventObj); // whistle + toast on a foul, card pop, penalty / free-kick camera release
      referee?.handleEvent(eventObj); // whistle gesture, runs to fouls, cards, points to the spot / centre
      switch (type) {
        case 'kickoff':
          matchHud?.showToast('Pierwszy gwizdek', 1400);
          break;
        case 'halftime':
          matchHud?.showToast('Przerwa', 2000);
          break;
        case 'second_half':
          matchHud?.showToast('Druga połowa — zmiana stron', 2200);
          break;
        case 'stoppage':
          matchHud?.showToast('Doliczony czas gry', 1600);
          break;
        case 'post':
        case 'crossbar':
          world?.triggerPostFx?.(eventObj?.pos || engine?.getState?.()?.ball?.pos);
          engine?.rumble?.({ duration: 210, strong: 0.65, weak: 0.85 });
          matchHud?.showToast(eventObj?.type === 'crossbar' ? 'Poprzeczka!' : 'Słupek!', 1300);
          break;
        case 'near_miss':
          world?.triggerCrowdExcitement?.(0.8);
          matchHud?.showToast('Minimalnie obok', 1300);
          break;
        case 'save':
          world?.triggerCrowdExcitement?.(0.95);
          engine?.rumble?.({ duration: 130, strong: 0.35, weak: 0.5 });
          matchHud?.showToast('Parada bramkarza', 1400);
          break;
        case 'shot':
          if (eventObj?.team === 'red' && (eventObj?.power ?? 0) >= 0.45) {
            engine?.rumble?.({ duration: 110, strong: 0.42, weak: 0.35 });
          }
          break;
        case 'tackle':
          if (eventObj?.success && eventObj?.team === 'red') {
            engine?.rumble?.({ duration: 110, strong: 0.3, weak: 0.4 });
          }
          break;
        case 'throw_in':
          matchHud?.showToast('Aut', 900);
          break;
        case 'corner':
          matchHud?.showToast('Rzut rożny', 1000);
          break;
        case 'goal_kick':
          matchHud?.showToast('Rzut od bramki', 1000);
          break;
        default:
          break;
      }
    };

    const handleGamepadChange = (info) => {
      draftScreen?.setGamepadStatus?.(info);
      matchHud?.setGamepadStatus?.(info);
      if (info?.connected) {
        const label = info.shortName || 'Gamepad';
        matchHud?.showToast(`Pad podłączony: ${label}`, 1800);
      } else {
        matchHud?.showToast('Pad odłączony', 1500);
      }
    };

    const handleUiNav = (nav) => {
      audio?.unlock?.();
      if (appMode === 'draft') {
        draftScreen?.handleGamepadNav?.(nav);
      } else if (appMode === 'match') {
        matchHud?.handleGamepadNav?.(nav, engine?.getState?.());
      }
    };

    engine = new MatchEngine({
      onGoal: handleGoal,
      onEvent: handleMatchEvent,
      onStateChange: () => {},
      onCameraToggle: cycleCamera,
      onPauseToggle: pauseOrSkip,
      onGamepadChange: handleGamepadChange,
      onUiNav: handleUiNav,
    });
    // Arrows / stick stay screen-relative whichever pitch side the match camera is on
    engine.setScreenBasis?.(world.getScreenBasis?.());
    matchStats = new MatchStats({ engine });
    // Weather multipliers (wet pitch = faster ball, snow = slower...) read by physics / AI / engine
    engine.weather = WEATHER_RULES;
    const weatherAmbience = new WeatherAmbience({ audio });
    const WEATHER_TOASTS = {
      rain: 'Deszcz: mokra murawa, piłka szybciej się toczy',
      snow: 'Śnieg: piłka zwalnia, trudniej przyspieszyć',
      mist: 'Mgła nad Reymonta: słabsza widoczność',
    };
    // 'Losowa' is rolled once per config, so a rematch keeps the same evening
    const applyWeather = (config) => {
      if (!config.weather) config.weather = resolveWeather(config.weatherChoice);
      config.weatherCaption = WEATHER_CAPTIONS[config.weather];
      setWeatherRules(config.weather);
      world.setWeather?.(config.weather);
      weatherAmbience.start(config.weather);
    };
    const clearWeather = () => {
      setWeatherRules('clear');
      world.setWeather?.('clear');
      weatherAmbience.stop();
    };

    // Every match start runs the intro first; the real kickoff happens at its final black frame
    const startMatchWithConfig = (config) => {
      lastMatchConfig = config;
      audio?.unlock?.();
      applyWeather(config);
      menuMusic?.stop();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (!intro) {
        beginMatch(config);
        return;
      }
      appMode = 'intro';
      intro.play(config, {
        onStart: () => draftScreen.hide(),
        onCut: () => beginMatch(config),
      });
    };

    const beginMatch = (config) => {
      audio?.unlock?.();
      audio?.startAmbient?.();

      draftScreen.hide();
      matchHud.resetMatchUi();
      matchHud.setCameraMode(world.getCameraMode?.() || 'broadcast');
      matchHud.setGamepadStatus?.(engine?.getGamepadInfo?.());
      matchHud.show();

      world.setDraftMode(false);
      world.spawnMatchTeams(config.redSquad, config.blueSquad);

      // Clear focus from CTA button so Space doesn't re-trigger any button click
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      superShot?.resetMatch();
      hyperShot?.resetMatch();
      rivalShot?.resetMatch();
      matchStats?.reset();
      setPieceHud?.reset();
      engine.startMatch({
        redSquad: config.redSquad,
        blueSquad: config.blueSquad,
        difficulty: config.difficulty,
        halfDurationSec: config.halfDurationSec,
      });

      appMode = 'match';
      if (WEATHER_TOASTS[config.weather]) {
        setTimeout(() => appMode === 'match' && matchHud?.showToast(WEATHER_TOASTS[config.weather], 2600), 1800);
      }
    };

    const handleRematch = () => {
      if (!lastMatchConfig) return;
      audio?.unlock?.();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (!intro) {
        beginRematch();
        return;
      }
      appMode = 'intro';
      intro.play(lastMatchConfig, {
        onStart: () => {
          replay?.cancel();
          celebrations?.cancel();
          audio?.stopAmbient?.();
          matchHud.resetMatchUi();
          matchHud.hide();
        },
        onCut: () => {
          matchHud.show();
          beginRematch();
        },
      });
    };

    const beginRematch = () => {
      audio?.unlock?.();
      audio?.startAmbient?.();
      matchHud.resetMatchUi();
      matchHud.setCameraMode(world.getCameraMode?.() || 'broadcast');

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      replay?.cancel();
      celebrations?.cancel();
      superShot?.resetMatch();
      hyperShot?.resetMatch();
      rivalShot?.resetMatch();
      matchStats?.reset();
      setPieceHud?.reset();
      if (typeof engine.rematch === 'function') {
        engine.rematch();
      } else {
        engine.startMatch(lastMatchConfig);
      }
      world.setDraftMode(false);
      appMode = 'match';
      matchHud.showToast('Rewanż', 1500);
    };

    const handleReturnToDraft = () => {
      replay?.cancel();
      celebrations?.cancel();
      superShot?.cancel();
      hyperShot?.cancel();
      rivalShot?.cancel();
      setPieceHud?.reset();
      engine?.returnToDraft?.();
      audio?.stopAmbient?.();
      clearWeather();
      matchHud.resetMatchUi();
      matchHud.hide();
      world.setDraftMode(true);
      draftScreen.show();
      appMode = 'draft';
      menuMusic?.start();
    };

    // Live 3D minifigs instead of the portrait photos (draft, HUD, goal pop-up); null = photos stay
    initLiveMinifigs({ factory: world.playerFactory, audio, ballModel: world.ballVisual?.ballModel });

    draftScreen = new DraftScreen(draftLayer, {
      roster,
      gkManifest,
      pickAutoSquads,
      onStartMatch: startMatchWithConfig,
      onToggleMute: toggleMute,
      muted: Boolean(audio?.muted),
    });

    matchHud = new MatchHud(hudLayer, {
      gkManifest,
      getScreenBasis: () => world?.getScreenBasis?.(),
      onToggleMute: toggleMute,
      onCycleCamera: cycleCamera,
      onTogglePause: togglePause,
      onResume: () => {
        if (engine?.getState?.()?.paused) {
          engine.togglePause();
        }
      },
      onRematch: handleRematch,
      onReturnToDraft: handleReturnToDraft,
      getMatchSummary: (state) => matchStats?.getSummary(state) ?? null,
    });

    // Phone / tablet: floating joystick + action buttons feeding the same InputController
    touchControls = new TouchControls({ input: engine.input, onPause: togglePause, onCamera: cycleCamera });

    // Goal celebrations: scorer close-up, S / D / A (pad A / B / X, touch prompt) picks, skippable
    celebrations = new GoalCelebrations({ world, engine, onSkip: () => matchHud?.hideGoalBanner?.() });

    intro = new IntroCinematic({ world, audio, roster });
    // Capo with a megaphone on the Młyn nest (rides on the stadium clock + goal banner)
    attachCapo(world, { engine });
    referee = attachReferee({ world, roster });

    superShot = new SuperShot({ engine, world, audio, onToast: (text, ms) => matchHud?.showToast(text, ms) });
    hyperShot = new HyperShot({ engine, world, audio, isBusy: () => Boolean(superShot?.active || rivalShot?.active) });
    // Goal replay after the celebration (hiper shot goals get their own re-posed replay; super shot
    // goals none: their cinematic is the replay)
    replay = new GoalReplay({
      world,
      engine,
      celebrations,
      hudRoot: hudLayer,
      hyperShot,
      superShot,
      isBusy: () => Boolean(superShot?.active || hyperShot?.active || rivalShot?.active),
      onStart: () => matchHud?.hideGoalBanner?.(),
    });
    // Blue's super shot (shares the red one's fx / audio / title HUD): never during a red super / hiper
    // shot, a replay or a celebration (set pieces are checked on the engine)
    rivalShot = new RivalSuperShot({
      engine,
      world,
      audio,
      superShot,
      isBusy: () => Boolean(superShot?.active || hyperShot?.active || replay?.active || celebrations?.active),
      onToast: (text, ms) => matchHud?.showToast(text, ms),
    });
    // Fouls / cards / penalties / direct free kicks (rules in game/fouls.js + game/setPieces.js)
    setPieceHud = new SetPieceHud({ engine, world, audio, hud: matchHud, container: hudLayer });

    // Draft music: scheduled now, audible once the first gesture unlocks the AudioContext
    menuMusic = new MenuMusic({ audio });
    menuMusic.start();

    setLoadingProgress(100, 'Gotowe');
    setTimeout(hideLoadingOverlay, 220);

    const onResize = () => {
      world?.resize?.();
    };
    window.addEventListener('resize', onResize);

    // Unlock Web Audio smoothly on first user interaction
    const unlockOnce = () => {
      audio?.unlock?.();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    // M: sound on/off in the draft and in the match (keeps both buttons in sync)
    const onMuteKey = (e) => {
      if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      toggleMute();
    };
    window.addEventListener('keydown', onMuteKey);

    let lastTime = performance.now();
    const tick = (now) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);

      const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
      lastTime = now;

      engine?.pollInput?.(dt);
      intro?.update(dt);

      if (appMode === 'match') {
        // super / hiper shot slow motion: the engine and the minifigs run at their time scale
        const ssScale = superShot ? superShot.preUpdate(dt) : 1;
        const hsScale = hyperShot ? hyperShot.preUpdate(dt) : 1;
        const rsScale = rivalShot ? rivalShot.preUpdate(dt) : 1;
        // pause: a full freeze; every scene-side clock gets 0 (the pause menu UI animates on its own)
        const paused = Boolean(engine.paused);
        const fxDt = paused ? 0 : dt;
        const simDt = paused ? 0 : dt * ssScale * hsScale * rsScale;
        // goal replay: holds the engine (clock, inputs) at the end of the goal phase while it plays
        if (!replay?.preUpdate(simDt, dt)) engine.update(simDt);
        const state = engine.getState();
        referee?.update(state, simDt); // -> state.referee (recorded by the replay like the players)
        replay?.record(state, simDt);
        matchStats?.update(state, simDt);
        superShot?.update(state, fxDt);
        hyperShot?.update(state, fxDt);
        rivalShot?.update(state, fxDt);
        celebrations?.update(state, fxDt);
        world.timeScale =
          (superShot ? superShot.timeScale : 1) * (hyperShot ? hyperShot.timeScale : 1) * (rivalShot ? rivalShot.timeScale : 1);
        const replayView = replay?.view(fxDt);
        if (replayView) world.timeScale = replay.timeScale;
        world.frozen = paused;
        world.syncState(replayView || state, dt);
        if (!replayView) setPieceHud?.update(state, fxDt);
        matchHud.update(state);
        touchControls?.update(state);
      } else {
        world.timeScale = 1;
        world.frozen = false;
        world.syncState(null, dt);
        touchControls?.update(null);
      }
    };
    rafId = requestAnimationFrame(tick);

    window.addEventListener('beforeunload', () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onMuteKey);
      engine?.dispose?.();
      menuMusic?.dispose?.();
      audio?.dispose?.();
      world?.dispose?.();
      draftScreen?.dispose?.();
      matchHud?.dispose?.();
      touchControls?.dispose?.();
      celebrations?.dispose?.();
      superShot?.dispose?.();
      hyperShot?.dispose?.();
      rivalShot?.dispose?.();
      setPieceHud?.dispose?.();
      replay?.dispose?.();
      intro?.dispose?.();
      weatherAmbience.dispose();
    });
  } catch (err) {
    console.error('[HEJ WISŁA GOOOL!] Błąd uruchamiania gry:', err);
    document.getElementById('loading-overlay')?.classList.add('is-error');
    setLoadingProgress(100, `Nie udało się uruchomić gry: ${err?.message || err}`);
  }
}

bootstrap();
