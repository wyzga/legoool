import './debugGate.js'; // first: drops ?debug / ?supershot on the real site before anything reads them
import './scene/canvasKeep.js'; // before any texture canvas: off-screen 2D canvases survive the GPU going away
import { attachDiag } from './ui/diagOverlay.js'; // ?diag=1: GPU, tier, the neighbourhood, logged errors (read-only)
import { keepScreenOn } from './ui/screenWake.js';
import './ui/styles.css';
import { LegoNightWorld } from './scene/world.js';
import { MatchEngine } from './game/matchEngine.js';
import { MatchAudio } from './game/audio.js';
import { MenuMusic, TRAINING_MUSIC_VOLUME, MAYHEM_MUSIC } from './game/menuMusic.js';
import { announceGoal } from './game/announcer.js';
import { pickAutoSquads, VERSUS_DIFFICULTY } from './game/constants.js';
import { SideSelect } from './ui/sideSelect.js';
import { DraftScreen } from './ui/draftScreen.js';
import { StartScreen } from './ui/startScreen.js';
import { CardsScreen } from './cards/cardsScreen.js';
import { cardProgress } from './cards/cardProgress.js';
import { showCardToast, clearCardToast } from './cards/cardToast.js';
import { MatchHud } from './ui/matchHud.js';
import { getLiveMinifigs, initLiveMinifigs } from './ui/liveMinifig.js';
import { TouchControls } from './game/touchControls.js';
import { GoalCelebrations } from './scene/celebrations.js';
import { IntroCinematic } from './scene/introCinematic.js';
import { OldFilm } from './ui/oldFilm.js';
import { currentEra } from './game/retroEra.js';
import { installRetroTheme } from './ui/retroTheme.js';
import { playVersusCard } from './ui/versusCard.js';
import { attachCapo } from './scene/capo.js';
import { attachReferee } from './scene/refereeVisual.js';
import { attachCoach } from './scene/coach.js';
import { attachAssistantReferees } from './scene/assistantReferees.js';
import { attachPitchMedic } from './scene/pitchMedic.js';
import { attachStoppageBoard } from './scene/stoppageBoard.js';
import { ClosingTension } from './game/closingTension.js';
import { CrowdPlay } from './game/crowdPlay.js';
import { MatchTracker } from './ui/matchTracker.js';
import { isLowEnd } from './scene/perfTier.js';
import { getFpsCap, RefreshMeter, skipRefresh } from './game/frameLimit.js';
import { isTouchDribble } from './game/touchDribblePref.js'; // PIŁKA ODKLEJONA OD NOGI (offline, Ustawienia)
import { SuperShot } from './game/superShot.js';
import { Smoczyca } from './game/smoczyca.js';
import { MayhemIntro } from './scene/mayhemIntro.js';
import { legendDataFor } from './scene/legendLook.js';
import { HyperShot } from './game/hyperShot.js';
import { RivalSuperShot } from './game/rivalSuperShot.js';
import { SuperTackle } from './game/superTackle.js';
import { RainbowCam } from './game/rainbowCam.js';
import { FoulCam } from './game/foulCam.js';
import { Scuffle } from './game/scuffle.js';
import { VarReview } from './game/varReview.js';
import { PassCombo } from './game/passCombo.js';
import { FieldCalls } from './game/fieldCalls.js';
import { PlayCuesHud } from './ui/playCuesHud.js';
import { ChargePredictor } from './net/chargePredictor.js';
import { startPresence, presenceEvent } from './net/presence.js';
import { OnlineClient } from './net/onlineClient.js';
import { hapticsForEvent, rumbleNearMiss, GOLDEN_VOLLEY_HAPTICS, tensionPulse } from './game/haptics.js';
import { nearMissOf, nearMissHitStopSec, MicroHitStop, goalLineAllowed } from './game/nearMiss.js';
import { GoalLineHud } from './ui/goalLineHud.js';
import { StateInterpolator, INTERP_DELAY_MS } from './net/stateInterpolator.js';
import { OnlineSuperFx } from './net/onlineSuperFx.js';
import { OnlineCinematics } from './net/onlineCinematics.js';
import { OnlineScuffle } from './net/onlineScuffle.js';
import { Duels } from './game/duels.js';
import { trackSequences } from './game/sequenceGap.js';
import { OnlineDuels } from './net/onlineDuels.js';
import { OnlineScreen } from './ui/onlineScreen.js';
import { OnlineEmotes } from './ui/onlineEmotes.js';
import './ui/onlineEmotes.css';
import { VenueTv } from './ui/venueTv.js';
import { TIE_LABELS } from './ui/venueView.js';
import { packInputFrame } from './game/remoteInput.js';
import { venuePadConnected, savedStrefa } from './net/venueDevice.js';
import { MatchStats } from './game/matchStats.js';
import { GoalReplay } from './game/replay.js';
import { SetPieceHud } from './ui/setPieceHud.js';
import { installMobileFullscreen, onPhonePortrait, syncMenuViewport } from './game/mobileFullscreen.js';
import {
  WEATHER_RULES,
  WEATHER_CAPTIONS,
  WEATHER_CAPTIONS_DAY,
  WEATHER_CAPTIONS_SUNSET,
  normalizeDaytime,
  WEATHER_CHANGE_CAPTIONS,
  resolveWeatherPlan,
  normalizeWeather,
  normalizeWeatherPlan,
  rollWeatherChange,
  setWeatherRules,
  blendWeatherRules,
} from './game/weatherRules.js';
import { WeatherAmbience } from './game/weatherAudio.js';
import { WeatherShift } from './game/weatherShift.js';
import { setOpponentClub, clearOpponentClub, getTeamIdentity, setGuestSides } from './game/teamIdentity.js';
import { getSurname, getPlayerKey, getShirtNumber, TEAM_NAMES } from './ui/playerHelpers.js';
import { HalftimeBoard } from './ui/halftimeBoard.js';
import { GoalClips, clipSharesFile } from './game/goalClips.js';
import { HighlightReel } from './game/highlightReel.js';
import { TrainingMode } from './game/trainingMode.js';
import { MayhemFx } from './scene/mayhemFx.js';
import { pickAmpSquads } from './game/ampSquad.js';
import { BlindFootballFx } from './scene/blindFootballFx.js';
import { BlindAudio } from './game/blindAudio.js';
import { BlindIntro } from './scene/blindIntro.js';
import { markXmasFilmSeen, xmasFilmWaits } from './game/xmasDays.js';
import { BlindCommentary } from './game/blindCommentary.js';
import { BlindView, showBlindStart, isBlindStartOpen, blindStartHandleNav } from './ui/blindView.js';
import { MayhemHud } from './ui/mayhemHud.js';
import { TrainingHud } from './ui/trainingHud.js';
import { TrainingTargets } from './scene/trainingTargets.js';
import { ComebackMode, comebackMatchOptions, comebackRedSquad, getComebackScenario, hasLateStart, hasPenaltyStart, isMatchOnly, wholeMatchOpen, otherComebackScenario, readComebackProgress, readMatchLevel, COMEBACK_WIN_IDS } from './game/comebackMode.js';
import { PenaltyStart } from './game/penaltyStart.js';
import { LateStart } from './game/lateStart.js';
import { setWinterSurface, winterLayout, setFrozenSurface } from './game/winterPitch.js';
import { ComebackHud } from './ui/comebackHud.js';
import { ComebackVictoryFilm } from './ui/comebackVictoryFilm.js';
import { ComebackShotCam } from './game/comebackShotCam.js';
import { ComebackChainCam } from './game/comebackChainCam.js';
import { ComebackFilm, ComebackMatchFilm } from './game/comebackFilm.js';
import { CLUBS, getClub, wislaRetroKit } from './fortress/clubs.js';
import { FortressRun, FORTRESS_LENGTH, fortressDifficulty, forfeitScore } from './fortress/fortressRun.js';
import { FortressScreen } from './fortress/fortressScreen.js';
import { FortressFinale } from './fortress/fortressFinale.js';
import { releaseKitTextures } from './fortress/kitTextures.js';
import { downloadOfflinePackNow, initPwa, offlinePackPending } from './pwa/pwa.js';
import { TACTIC_META } from './game/tactics.js';
import { t } from './i18n.js';
import { isLegalOpen, legalHandleNav } from './ui/legalPanel.js';
import { isVolumeOpen, openVolume, closeVolume, syncVolumePanel, volumeHandleNav } from './ui/volumePanel.js';

// EKRAN NIE GAŚNIE: modes that play on their own (screenWake.js)
const SCREEN_ON_MODES = new Set(['intro', 'match', 'online_match', 'training', 'comeback', 'fortress_finale']);

initPwa(); // before the loading screen: the browser's install prompt can come at any moment
installMobileFullscreen();

// engine events of a restart: a net a super shot tore is whole again (stadium.repairNets)
const NET_REPAIR_EVENTS = new Set(['whistle', 'kickoff', 'second_half', 'shootout_start']);

const CAMERA_TOASTS = {
  broadcast: t('Kamera: transmisja'),
  live: t('Kamera: na żywo'),
  action: t('Kamera: akcja'),
  tactical: t('Kamera: taktyczna'),
  pitch: t('Kamera: murawa'),
  top: t('Kamera: z góry'),
};

// Loading screen: "BUDOWANIE STADIONU" over a tray of LEGO bricks (index.html). Progress drops the bricks
// in one after another (never all at once), so it reads as building; `text` is only for the error message.
const loadingBricks = { shown: 0, target: 0, timer: 0 };
function setLoadingProgress(pct, text) {
  const bricks = document.querySelectorAll('#loading-bricks i');
  const status = document.getElementById('loading-status');
  loadingBricks.target = Math.round((bricks.length * Math.max(0, Math.min(100, pct))) / 100);
  if (status && text) status.textContent = text;
  if (loadingBricks.timer) return;
  loadingBricks.timer = setInterval(() => {
    if (loadingBricks.shown >= loadingBricks.target) {
      clearInterval(loadingBricks.timer);
      loadingBricks.timer = 0;
      return;
    }
    bricks[loadingBricks.shown++]?.classList.add('on');
  }, 75);
}

/**
 * The installed app's first start (Android / iOS app, home-screen PWA): the loading screen downloads the whole
 * game (the offline pack, ~46 MB) before the menu, so it never loads under a match, where it made the first
 * matches stutter. "Pomiń" goes to the menu at once; the rest then loads while the start menu is up.
 */
async function downloadGameFirst() {
  const overlay = document.getElementById('loading-overlay');
  const status = document.getElementById('loading-status');
  const progress = overlay?.querySelector('.loading-progress');
  if (!overlay || !status || !progress) return;
  clearInterval(loadingBricks.timer);
  loadingBricks.timer = 0;
  loadingBricks.shown = 0;
  loadingBricks.target = 0;
  for (const b of document.querySelectorAll('#loading-bricks i')) b.classList.remove('on');
  status.textContent = t('Pobieranie gry');
  const note = document.createElement('p');
  note.className = 'loading-note';
  note.textContent = t('Proszę czekać, to tylko za pierwszym razem');
  const skipBtn = document.createElement('button');
  skipBtn.type = 'button';
  skipBtn.className = 'loading-skip';
  skipBtn.textContent = t('Pomiń');
  progress.append(note, skipBtn);
  const mb = (bytes) => (bytes / 1048576).toFixed(0);
  const run = downloadOfflinePackNow((done, total) => {
    if (!total) return;
    setLoadingProgress((100 * done) / total);
    note.textContent = t('Proszę czekać, to tylko za pierwszym razem · {done} z {total} MB', { done: mb(done), total: mb(total) });
  });
  let skipped = false;
  const skip = new Promise((resolve) => {
    skipBtn.addEventListener(
      'click',
      () => {
        skipped = true;
        run.skip();
        resolve(false);
      },
      { once: true }
    );
  });
  try {
    await Promise.race([run.done.catch(() => false), skip]);
  } finally {
    note.remove();
    skipBtn.remove();
    if (!skipped) setLoadingProgress(100);
  }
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
  let menuMusic = null; // squad-selection music (start menu + draft + stadium peek), fades out for the intro
  let mayhemMusic = null; // ROZWAŁKA's match music (mayhem_music.mp3), from the kick-off to the final whistle
  let mayhemMusicLevel = 0; // what it was last told: 0 off, else its volume
  let onlineMayhem = false; // the online match on screen is ROZWAŁKA (the server's settings.mayhem)
  let startScreen = null;
  let draftScreen = null;
  let matchHud = null;
  let touchControls = null;
  let celebrations = null;
  let intro = null; // pre-match cinematic (plays before every kickoff, skippable)
  let superShot = null; // SUPER STRZAŁ: stars meter, slow-mo aim, cinematic unstoppable shot
  let hyperShot = null; // HIPER STRZAŁ: QTE on a high ball into the box, acrobatic cinematic finish
  let rivalShot = null; // blue's SUPER STRZAŁ at our goal + our keeper's SUPER OBRONA (QTE)
  let superTackle = null; // SUPER ODBIÓR: attack-charged cyan shields, clean slow-mo steal + counter boost
  let rainbowCam = null; // TĘCZA that beats a defender: slow motion in a side-on film camera
  let foulCam = null; // Spectacular foul slow-mo close-up + popped-off LEGO limb FX
  let scuffle = null; // ZWARCIE: both teams square up after a hard foul (USPOKÓJ / ODEPCHNIJ)
  let varReview = null; // KLOCKOWY VAR: about one penalty in three gets a (comic) video review
  let onlineVar = null; // PvP: the same review, run by the server
  let duels = null; // SAM NA SAM (through on goal: finish vs the keeper) + RATUNEK NA LINII (line clearance ring)
  let passCombo = null; // KRAKOSKA PIŁKA: 7 passes in a row
  let fieldCalls = null; // GŁOS Z BOISKA: PLECY! / CZAS! / MOJA!
  let smoczyca = null; // SMOCZYCA (offline): 5 goals up, their kickoff, our ball -> AKTYWUJ SMOCZYCĘ, the dragon's film and goal
  let playCuesHud = null; // KLEPKA hint, OD TYŁU! slide warning, IDEALNIE! flash (ui/playCuesHud.js)
  let goalLine = null; // KLOCKOWE OKO JASTRZĘBIA: the goal-line verdict in cm (ui/goalLineHud.js; match + online)
  const chargePredictor = new ChargePredictor(); // online: our power bar from the local button (net/chargePredictor.js)
  let replay = null; // POWTÓRKA: goal replay after the celebration (records the last seconds of play)
  let matchStats = null; // post-match stats, ratings, player of the match (from engine events + snapshots)
  let goalClips = null; // KLIP GOLA: each offline goal replay recorded as a video to share (game/goalClips.js)
  let highlightReel = null; // SKRÓT MECZU: every taped goal of the match in one clip, at full time (game/highlightReel.js)
  let training = null; // TRENING: 60 s solo drills on the match engine (game/trainingMode.js), appMode 'training'
  let trainingHud = null;
  // ROZWAŁKA (game/mayhem.js): a match without rules, a variant of the normal match (config.mayhem)
  let mayhemIntro = null; // ROZWAŁKA's own intro film: SMOCZYCA and the faces (scene/mayhemIntro.js)
  let mayhemFx = null; // the glass, the walls in the goals, crates, scorched turf, the dragon (scene/mayhemFx.js)
  // BLIND FUTBOL (GRA OFFLINE, or ?blind=1): the boards, blindfolds and guides; the rattle, VOY!, the
  // silent stands; the rings of sound and TRYB OPASKI (game/blindFootball.js and the three below)
  let blindFx = null;
  let blindAudio = null;
  let blindComm = null; // BLIND FUTBOL's commentator (game/blindCommentary.js)
  let blindIntro = null; // BLIND FUTBOL's walk out and the faces (scene/blindIntro.js)
  let xmasFilm = null; // ŚWIĄTECZNA SCENA: once a player, 24-26 December, before the start menu (scene/xmas/xmasFilm.js)
  let blindView = null;
  let mayhemHud = null; // walls and super-shot meters (ui/mayhemHud.js)
  // POWROTY NA REYMONTA: one free kick at 1:1 in added time (game/comebackMode.js); appModes 'comeback_menu' / 'comeback'
  let comeback = null;
  let comebackHud = null;
  let comebackShotCam = null; // Wieczni: the pitch-level camera on Jeremy's curler
  let comebackChainCam = null; // Malmö 1979: the film camera on the whole action (passes, the hurdle, the volley)
  let comebackFilm = null; // Malmö 1979: the opening film before the card
  let comebackMatchFilm = null; // MECZ Z 1979: the same film before the whole match's kickoff
  let comebackPendingResult = null; // the result card waits for the goal celebration
  let comebackResultWait = 0;
  let halftimeBoard = null; // ZMIANY W PRZERWIE: the line-up board between the halves (ui/halftimeBoard.js)
  let halftimeChanged = false; // a six changed at half time: a rematch rebuilds the starting six's minifigs
  let setPieceHud = null; // fouls, cards, penalties, direct free kicks: camera framing, aim / power / curl overlay
  let referee = null; // the referee on the pitch (game/referee.js + scene/refereeVisual.js), visual only
  let capoFan = null; // the capo with the megaphone up on his nest (scene/capo.js)
  let matchTracker = null; // MAPA STRZAŁÓW + the player of the match's title (ui/matchTracker.js), client only
  let crowdPlay = null; // STADION, KTÓRY REAGUJE NA GRĘ: the stands live with the play (game/crowdPlay.js), presentation only
  let closingTension = null; // KOŃCÓWKA NA STYKU: vignette, heartbeat, zoom, haptics (game/closingTension.js), presentation only
  let retroMatch = false; // MECZ Z 1979 (startComebackMatch): the whole Wisła - Malmö match on the old Reymonta
  let comebackMatch = null; // CAŁY MECZ after a won comeback (startComebackMatch): its scenario id
  let penaltyStart = null; // KARNY ŁYKI (1936): the match from Łyko's penalty at 45:00 (game/penaltyStart.js)
  let lateStart = null; // OSTATNIA SZANSA (2000): the match from 88:00 at 3:1, then the shootout (game/lateStart.js)
  let syncTensionToggle = () => {};
  let rafId = 0;
  let appMode = 'menu'; // 'menu' (plansza startowa) | 'draft' | 'fortress' (Twierdza ladder / triumph) | 'intro' | 'match'
  let lastMatchConfig = null;
  // the controller he plays with (quick-match pairing, what the rival sees, the status page): the last one used
  const currentController = () => {
    const src = engine?.input?.lastInputSource;
    if (src === 'gamepad') return 'pad';
    if (src === 'touch') return 'touch';
    if (src === 'keyboard') return 'kb';
    if (engine?.getGamepadInfo?.()?.connected) return 'pad';
    return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'kb';
  };
  // the status page's counters (net/presence.js): which match, and how it ended (red = the human side)
  const matchKind = (config) => (config?.blind ? 'blind' : config?.mayhem ? 'mayhem' : config?.mode === 'fortress' ? 'fortress' : config?.versus ? '2p' : 'cpu');
  const reportMatchEnd = () => {
    const sc = engine?.score;
    if (!sc || !lastMatchConfig) return;
    presenceEvent('me', { k: matchKind(lastMatchConfig), df: lastMatchConfig.difficulty?.id, gf: sc.red, ga: sc.blue });
  };
  let fortressRun = null; // Twierdza Reymonta progress (localStorage)
  let fortressScreen = null;
  let fortressFinale = null;
  let cardsScreen = null; // OSIĄGNIĘCIA: Wisła Cards (src/cards/cardsScreen.js)
  let fortressRecorded = false; // the current fortress match result is stored (once, at full time)
  let onlineClient = null;
  let onlineScreen = null;
  let onlineEmotes = null; // SZYBKIE REAKCJE Z BOISKA (ui/onlineEmotes.js)
  let onlineSuperFx = null;
  let onlineCine = null; // PvP super / hyper shot camera + FX (both players see the film)
  let onlineScuffle = null; // PvP ZWARCIE: panel, camera and poses of the server-run scuffle
  let onlineDuels = null; // PvP SAM NA SAM / RATUNEK NA LINII: panel, ring and slow motion of the server-run duels
  const onlineInterp = new StateInterpolator();
  // PRAWIE GOL (game/nearMiss.js): the client's 45-60 ms freeze on a hard post / bar hit or a line clearance
  // (presentation only: offline the engine is never slowed by it, online the interpolation time is held back)
  const microHitStop = new MicroHitStop();
  let onlineMatchActive = false;
  let onlineMyTeam = 'red';
  let onlineSummary = null;
  let onlineMenuOpen = false;
  // STREFA NA TELEWIZORZE (?tv=…): this screen only watches the cup matches (no input, no pause, back to the board)
  let onlineSpectating = false;
  // OGLĄDANIE: watching a room's match with the code a player gave (also onlineSpectating; a menu to leave by)
  let onlineWatching = false;
  let venueTv = null;
  let tvReturnTimer = 0;
  let tvStartTimer = 0;
  let onlineLastInputMs = 0;
  let venuePadToastAt = 0; // STREFA: the last "unplug the controller" toast in a tournament match
  let pingBadgeEl = null;
  let dcBannerEl = null;
  // AFK (server/room.js): "Jesteś tam?" for this player, "Rywal nie gra" for the other, with a countdown
  let afkEl = null;
  let afkTimer = null;
  const hideAfk = () => {
    clearInterval(afkTimer);
    afkTimer = null;
    afkEl?.classList.remove('is-on', 'is-self', 'is-peer');
  };
  const showAfk = (self, sec, name = '') => {
    if (!afkEl) return;
    const end = performance.now() + (Number(sec) || 15) * 1000;
    afkEl.classList.add('is-on');
    afkEl.classList.toggle('is-self', self);
    afkEl.classList.toggle('is-peer', !self);
    const [head, line, count] = afkEl.children;
    const paint = () => {
      const left = Math.max(0, Math.ceil((end - performance.now()) / 1000));
      head.textContent = self ? t('Jesteś tam?') : t('{name} nie gra', { name: name || t('Rywal') });
      line.textContent = self ? t('Rusz się albo przegrasz walkowerem') : t('Jeśli nie wróci, wygrasz walkowerem za {sec} s', { sec: left });
      count.textContent = self ? String(left) : '';
    };
    paint();
    clearInterval(afkTimer);
    afkTimer = setInterval(paint, 250);
  };
  let disposed = false;

  try {
    setLoadingProgress(18);

    const [manifest, roster, gkManifest] = await Promise.all([
      fetchJson(`${import.meta.env.BASE_URL}assets/manifest.json`),
      fetchJson(`${import.meta.env.BASE_URL}assets/roster.json`),
      fetchJson(`${import.meta.env.BASE_URL}assets/gk/gk-manifest.json`, true),
    ]);

    setLoadingProgress(48);

    // The crest on the start card draws itself for ~2.7 s, then the WHITE STAR ENGINE card plays; the WebGL
    // start below (stadium, textures, shader compiles) keeps a phone's GPU busy and the animations stutter.
    // Download the big models meanwhile (the loader then reads them from the cache) and build the 3D world
    // once the engine logo animation has ended (index.html resolves __splashCrestDone).
    const crestDrawn = window.__splashCrestDone;
    const gateOpen = window.__splashGateOpen; // the white-star gate card: nothing is built before the player comes in
    if (crestDrawn) {
      // the same addresses the loaders use (stadium.js / ballMesh.js: page-relative)
      for (const p of [manifest?.paths?.stadium || manifest?.stadium?.path, manifest?.paths?.ball || manifest?.ball?.path]) {
        if (typeof p === 'string') fetch(new URL(p, location.href)).catch(() => {});
      }
      if (gateOpen) await gateOpen;
      await Promise.race([crestDrawn, new Promise((r) => setTimeout(r, 12500))]);
    }

    world = new LegoNightWorld(canvasContainer);
    attachDiag(world);
    // running into someone (ballContact.js): the pad feels it
    world.ballContact.onBump = (k) => engine?.rumble?.({ duration: 60 + 90 * k, strong: 0.18 + 0.42 * k, weak: 0.14 + 0.3 * k });
    await world.init(manifest);
    world.setDraftMode(true);

    setLoadingProgress(82);

    // Match sounds (doping loop etc.) are only needed once a match starts: load them in the
    // background instead of holding the loading screen (MatchAudio starts the crowd loop as soon
    // as it is decoded if the match already asked for it).
    audio = new MatchAudio();
    const victoryFilm = new ComebackVictoryFilm(audio);
    audio.init?.()?.catch?.(() => {});

    const cycleCamera = () => {
      // a goal replay on screen: the button / Back picks the replay's angle (replay.js), not the match camera
      if (replay?.cycleCamera?.()) return;
      if (!world || typeof world.cycleCamera !== 'function') return;
      const mode = world.cycleCamera();
      try {
        if (mode) localStorage.setItem('hwg-camera', mode); // the camera picked with C stays picked
      } catch { /* no storage */ }
      if (matchHud && mode) {
        matchHud.setCameraMode(mode);
        matchHud.showToast(CAMERA_TOASTS[mode] || t('Kamera: {mode}', { mode }), 1300);
      }
    };

    const togglePause = () => {
      if (appMode === 'online_match') {
        if (onlineSpectating && !onlineWatching) return; // the TV: nobody to pause for (a watcher gets its menu)
        onlineMenuOpen = !onlineMenuOpen;
        return;
      }
      if ((appMode !== 'match' && appMode !== 'training' && appMode !== 'comeback') || !engine) return;
      if (appMode === 'training' && training?.state === 'finished') return; // the end card is up
      if (appMode === 'comeback' && (comeback?.state === 'done' || comeback?.state === 'intro')) return; // its cards
      engine.togglePause();
    };
    // Esc / P / Start: skip a running goal celebration, otherwise pause
    const pauseOrSkip = () => {
      if (halftimeBoard?.isOpen) return; // ZMIANY W PRZERWIE: the board has the keys and the pads
      if (appMode === 'match' && replay?.handlePauseRequest()) return; // goal replay: skip it
      if (appMode === 'match' && varReview?.handlePauseRequest()) return; // VAR review: skip it
      if (appMode === 'match' && world?.fanCam?.skip()) return; // KAMERA KIBICA at half time: skip it
      if ((appMode === 'match' || appMode === 'comeback') && celebrations?.handlePauseRequest()) return;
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
      startScreen?.setMuted(Boolean(muted));
      draftScreen?.setMuted(Boolean(muted));
      fortressScreen?.setMuted(Boolean(muted));
      syncVolumePanel();
    };

    // A click on a sound button (menu, squad picker, Twierdza, match HUD) opens the volume panel by it;
    // M (and a call without the button) still just mutes / unmutes.
    const onSoundButton = (btn) => {
      if (audio && btn?.nodeType === 1 && typeof audio.setVolume === 'function') {
        openVolume(btn, { audio, onToggleMute: toggleMute, modal: appMode !== 'match' && appMode !== 'online_match' && appMode !== 'training' && appMode !== 'comeback' });
      } else {
        toggleMute();
      }
    };

    // the LED boards run the scorer's number, name and minute after the GOOOL takeover (ledBoards.js)
    const showScorerOnBoards = (g) => {
      if (!g?.player || g.shootout) return;
      world?.showGoalScorer?.({
        team: g.team,
        num: getShirtNumber(g.player),
        name: getSurname(g.player),
        minute: g.minute,
        own: Boolean(g.isOwnGoal),
      });
    };

    // WISŁA CARDS (src/cards): the cards a goal earns go into sealed packs; the gold note says so in the match
    // (the rival club, when there is one, decides the Golden cards: Duda / Medaliki, Carbó / Pasiaki, Uryga / Wojskowi)
    const awardCards = (goal, { teams, smoczyca = false }) => {
      try {
        const clubId = getTeamIdentity('blue')?.club?.id || null;
        const fresh = cardProgress.awardGoal(goal, { teams, clubId, smoczyca });
        if (fresh.length) showCardToast(fresh);
      } catch (e) {
        console.warn('[cards] award failed', e);
      }
    };

    const handleGoal = (goalInfo) => {
      // TRENING: points and bricks, no banner / celebration / replay
      if (appMode === 'training') {
        training?.onGoal(goalInfo);
        return;
      }
      if (appMode === 'comeback') {
        handleComebackGoal(goalInfo);
        return;
      }
      const state = engine?.getState?.();
      const enriched = {
        ...goalInfo,
        player: legendDataFor(world, goalInfo?.player),
        score: goalInfo?.score || state?.score,
      };
      world?.triggerGoalFx?.(enriched.team, enriched.goalPos || enriched.pos || state?.ball?.pos);
      showScorerOnBoards(enriched);
      matchHud?.showGoalBanner(enriched);
      engine?.rumble?.({ duration: 420, strong: 0.85, weak: 0.65 });
      if (!retroMatch) announceGoal(enriched, { audio, engine }); // PA "GOOOL DLA WISŁY KRAKÓW!" ~2.5 s later (1979: only the roar)
      // WISŁA CARDS: our goal by a man (or the LEGENDA, or a keeper's SMOCZYCA header) earns his card
      awardCards(enriched, { teams: engine?.localVersus ? ['red', 'blue'] : ['red'], smoczyca: Boolean(smoczyca?.active) });
      // Twierdza: the stored "match in progress" keeps the score (a refresh while losing keeps it)
      if (lastMatchConfig?.mode === 'fortress' && !fortressRecorded) fortressRun?.updatePending(enriched.score);
      // scorer close-up + celebration pick (S / D / A); after a super shot once its camera hands back
      // the celebration finds its scorer by the engine's roster entry: the original one, not the LEGENDA's data
      // the HUD shows (else no player matched it and the team's forward celebrated while Kmiecik ran in beside him)
      const startCelebration = () => celebrations?.start({ ...enriched, player: goalInfo?.player });
      if (
        !smoczyca?.deferCelebration(startCelebration) &&
        !superShot?.deferCelebration(startCelebration) &&
        !hyperShot?.deferCelebration(startCelebration) &&
        !rivalShot?.deferCelebration(startCelebration)
      )
        startCelebration();
    };

    // Penalty shootout (shootout.js): toasts + crowd for the start, every kick and the result
    const shootoutFeedback = (ev, myTeam) => {
      if (ev.type === 'shootout_start') {
        matchHud?.showToast(t('Rzuty karne!'), 2200);
      } else if (ev.type === 'shootout_kick') {
        if (ev.scored) {
          world?.triggerCrowdExcitement?.(ev.team === myTeam ? 1.0 : 0.5);
          engine?.rumble?.({ duration: 220, strong: 0.5, weak: 0.5 });
        } else {
          world?.triggerCrowdExcitement?.(ev.team === myTeam ? 0.4 : 0.95);
        }
        matchHud?.showToast(ev.scored ? t('Gol!') : ev.saved ? t('Obronił!') : t('Pudło!'), 1500);
      } else if (ev.type === 'shootout_end') {
        world?.triggerCrowdExcitement?.(ev.winner === myTeam ? 1.2 : 0.6);
        // (the TV and a watcher have no side: neither won nor lost)
        matchHud?.showToast(myTeam === 'tv' ? t('Koniec rzutów karnych') : ev.winner === myTeam ? t('Wygrana w rzutach karnych!') : t('Przegrana w rzutach karnych'), 2800);
      }
    };

    // Doping (momentum.js): the meter is full, the stands carry a team for a few seconds
    const dopingFeedback = (ev, myTeam) => {
      const mine = ev.team === myTeam;
      world?.triggerCrowdExcitement?.(mine ? 0.95 : 0.5);
      matchHud?.showToast(myTeam === 'tv' ? t('Doping! Trybuny niosą drużynę') : mine ? t('Doping! Trybuny niosą twoją drużynę') : t('Doping dla rywali'), 1800);
      if (mine) engine?.rumble?.({ duration: 160, strong: 0.25, weak: 0.4 });
    };

    // Tactics (tactics.js): ours on every change, the rival's when it switches to something
    const tacticFeedback = (ev, myTeam) => {
      const label = TACTIC_META[ev.tactic]?.label || ev.label; // this client's language, not the server's
      if (myTeam === 'tv') return; // (no "rivals" for the TV or a watcher)
      if (ev.team === myTeam) matchHud?.showToast(t('Taktyka: {tactic}', { tactic: label }), 1500);
      else if (ev.tactic !== 'balanced') matchHud?.showToast(t('Rywale: {tactic}', { tactic: label }), 1800);
    };

    // OPASKA KAPITANA (captain.js): ours went off / was sent off, the armband passed on
    const captainFeedback = (ev, myTeam) => {
      if (ev.team === myTeam && ev.name) matchHud?.showToast(t('Opaska kapitana: {name}', { name: ev.name }), 1800);
    };

    // Headers / diving headers / volleys at goal in open play (aerials.js): a short call for our side
    const AERIAL_CALLS = { header: t('Główka!'), dive: t('Szczupak!'), volley: t('Wolej!') };
    const aerialFeedback = (ev, myTeam) => {
      if (ev.action !== 'goal' || ev.team !== myTeam) return;
      // ZŁOTY WOLEJ (goldenVolley.js): struck from a press in the gold moment (feedback only)
      const call = ev.volleyPerfect ? t('Złoty wolej!') : AERIAL_CALLS[ev.kind];
      if (call) matchHud?.showToast(call, 1100);
    };

    // TRENING: the engine's events feed the drill and the pitch's own feedback (bricks, woodwork, saves,
    // the strike); the match's extras (super powers, VAR, scuffles, stats, restart toasts) stay out of it
    const handleTrainingEvent = (ev) => {
      training?.handleEvent(ev);
      world?.handleBrickFxEvent?.(ev);
      hapticsForEvent(ev, 'red');
      setPieceHud?.handleEvent(ev);
      const nearMiss = nearMissOf(ev);
      if (nearMiss) {
        rumbleNearMiss((o) => engine?.rumble?.(o));
        microHitStop.trigger(nearMissHitStopSec(nearMiss));
        world?.triggerNearMissFx?.(nearMiss, ev.n);
      }
      if (ev.type === 'post' || ev.type === 'crossbar') {
        world?.triggerPostFx?.(ev.pos || engine?.getState?.()?.ball?.pos);
        if (!nearMiss) engine?.rumble?.({ duration: 210, strong: 0.65, weak: 0.85 });
      } else if (ev.type === 'save') {
        world?.triggerSaveFx?.(ev.pos, ev.team, Boolean(ev.spectacular));
      } else if (ev.type === 'shot' && ev.team === 'red') {
        if (ev.perfect) perfectShotFeedback();
        if ((ev.power ?? 0) >= 0.72) world?.ballVisual?.triggerKickSpark?.(ev.pos, ev.power, ev.team);
        if (ev.volleyPerfect) engine?.rumble?.({ ...GOLDEN_VOLLEY_HAPTICS.rumble }, ev.team);
      } else if (ev.type === 'aerial') {
        aerialFeedback(ev, 'red');
      }
    };

    // POWROTY NA REYMONTA: the engine's events feed the mode's verdict and the pitch's feedback (bricks,
    // woodwork, saves, the referee's whistle, the header calls); the match's extras stay out of it
    const handleComebackEvent = (ev) => {
      comeback?.handleEvent(ev);
      world?.handleBrickFxEvent?.(ev);
      hapticsForEvent(ev, 'red');
      setPieceHud?.handleEvent(ev);
      referee?.handleEvent(ev);
      if (NET_REPAIR_EVENTS.has(ev.type)) world?.stadium?.repairNets?.();
      const nearMiss = nearMissOf(ev);
      if (nearMiss) {
        rumbleNearMiss((o) => engine?.rumble?.(o));
        microHitStop.trigger(nearMissHitStopSec(nearMiss));
        world?.triggerNearMissFx?.(nearMiss, ev.n);
      }
      if (ev.type === 'post' || ev.type === 'crossbar') {
        world?.triggerPostFx?.(ev.pos || engine?.getState?.()?.ball?.pos);
        if (!nearMiss) engine?.rumble?.({ duration: 210, strong: 0.65, weak: 0.85 });
        matchHud?.showToast(ev.type === 'crossbar' || ev.bar ? t('Poprzeczka!') : t('Słupek!'), 1300);
      } else if (ev.type === 'save') {
        world?.triggerSaveFx?.(ev.pos, ev.team, Boolean(ev.spectacular));
      } else if (ev.type === 'shot' && ev.team === 'red') {
        if (ev.perfect) perfectShotFeedback();
        if ((ev.power ?? 0) >= 0.72) world?.ballVisual?.triggerKickSpark?.(ev.pos, ev.power, ev.team);
        if (ev.volleyPerfect) engine?.rumble?.({ ...GOLDEN_VOLLEY_HAPTICS.rumble }, ev.team);
      } else if (ev.type === 'aerial') {
        aerialFeedback(ev, 'red');
      } else if (ev.type === 'fulltime') {
        world?.triggerCrowdExcitement?.(comeback?.result?.success ? 1.2 : 0.35);
      }
    };

    // POWROTY NA REYMONTA: Wisła's 2:1 (or, very rarely, theirs) — the goal's show, then the mode's verdict
    const handleComebackGoal = (goalInfo) => {
      const sc = comeback?.scenario;
      const state = engine?.getState?.();
      const enriched = {
        ...goalInfo,
        player: legendDataFor(world, goalInfo?.player),
        score: goalInfo?.score || state?.score,
        minute: sc ? sc.minute : goalInfo?.minute, // "90+10'" on the banner and the LED boards
      };
      world?.triggerGoalFx?.(enriched.team, enriched.goalPos || enriched.pos || state?.ball?.pos);
      showScorerOnBoards(enriched);
      matchHud?.showGoalBanner(enriched);
      engine?.rumble?.({ duration: 420, strong: 0.85, weak: 0.65 });
      if (!sc?.era) announceGoal(enriched, { audio, engine }); // (1979: no PA "GOOOL DLA WISŁY", only the stands' roar)
      if (enriched.team === 'red') celebrations?.start({ ...enriched, player: goalInfo?.player });
      awardCards(enriched, { teams: ['red'] }); // WISŁA CARDS: Duda against Medaliki, Uryga against Wojskowi...
      comeback?.onGoal(goalInfo);
    };

    const handleMatchEvent = (evt) => {
      const eventObj = typeof evt === 'string' ? { type: evt } : evt;
      const type = eventObj?.type;
      if (!type) return;

      // Single authoritative audio dispatch for all match events (kickoff, kick, pass, shot, post, save, goal, halftime, fulltime)
      if (typeof audio?.handleMatchEvent === 'function') {
        audio.handleMatchEvent(eventObj);
      }
      if (appMode === 'training') {
        handleTrainingEvent(eventObj);
        return;
      }
      if (appMode === 'comeback') {
        handleComebackEvent(eventObj);
        return;
      }
      // MECZ WE DWÓCH: the super powers, the rival's shots and the scuffle are one player's extras (off)
      const versus = Boolean(engine?.localVersus);
      // ROZWAŁKA: its own powers instead of the match's (no films, no scuffle)
      const mayhemOn = Boolean(engine?.mayhem);
      goalLine?.handleEvent(eventObj); // OKO JASTRZĘBIA: goals / line clearances / saves / woodwork (off in ROZWAŁKA)
      penaltyStart?.handleEvent(eventObj); // KARNY ŁYKI: the penalty in, the 2nd half, full time
      lateStart?.handleEvent(eventObj); // OSTATNIA SZANSA: the goal, the shootout, full time
      if (mayhemOn) handleMayhemEvent(eventObj);
      if (engine?.blind) {
        blindFx?.handleEvent(eventObj);
        blindAudio?.handleEvent(eventObj);
        blindComm?.handleEvent(eventObj, engine.players);
        blindView?.handleEvent(eventObj);
      }
      // whose feedback: one player = red; two players = the team of the event (each has a pad)
      const mineTeam = (team) => (versus ? (team === 'blue' ? 'blue' : 'red') : 'red');
      const isMine = (team) => team === 'red' || (versus && team === 'blue');
      const ampOn = Boolean(engine?.amp);
      if (ampOn && eventObj?.type === 'amp_crutch') {
        matchHud?.showToast(eventObj.penalty ? t('Zagranie kulą w polu karnym: rzut karny') : t('Zagranie kulą: rzut wolny'), 2600);
      }
      if (!versus && !mayhemOn) superTackle?.handleEvent(eventObj); // SUPER ODBIÓR: cyan shields for attacking play (skills, shots)
      if (!versus && !mayhemOn) {
        superShot?.handleEvent(eventObj); // SUPER stars for ball wins
        hyperShot?.handleEvent(eventObj); // HIPER: new ball flights, woodwork during its cinematic
        rivalShot?.handleEvent(eventObj); // blue SUPER stars (ball wins), keeper stars (our saves)
      }
      // (AMP FUTBOL: no close-ups with popped-off LEGO limbs, no scuffles, no flying bricks)
      if (!ampOn) rainbowCam?.handleEvent(eventObj); // a tęcza that wrong-foots the defender -> film camera slow motion
      if (eventObj?.type === 'foul') rainbowCam?.cancel?.();
      if (!ampOn) foulCam?.handleEvent(eventObj); // slow-mo close-up + popped-off LEGO limb on fouls
      // a penalty foul may go to the VAR (then no scuffle: the restart is held for the review)
      const varTook = varReview?.handleEvent(eventObj);
      if (!varTook && !versus && !mayhemOn && !ampOn) scuffle?.handleEvent(eventObj); // a hard foul: the scuffle once the close-up is over
      matchStats?.handleEvent(eventObj); // per-player stats for the full-time summary
      matchTracker?.handleEvent(eventObj); // shot map, pass runs, the player of the match's title
      if (!ampOn || eventObj?.superTackle) world?.handleBrickFxEvent?.(eventObj); // flying LEGO bricks: slides, tackles, interceptions
      if (eventObj?.type === 'divot_hit') matchHud?.showToast(t('Rykoszet!'), 900); // KĘPKI MURAWY (game/divots.js)
      hapticsForEvent(eventObj, 'red'); // the phone buzzes (the pad rumbles in the switch below)
      if (type === 'pad_lost') {
        matchHud?.showToast(
          eventObj.team === 'blue' ? t('Niebiescy: pad rozłączony. Podłącz go i wznów mecz.') : t('Czerwoni: pad rozłączony. Podłącz go i wznów mecz.'),
          3600
        );
      }
      // PRAWIE GOL: hard woodwork / off the line -> micro hit-stop, white chips, camera jolt, two pulses
      // (not inside a super / hiper shot's film: it has its own)
      const nearMiss = nearMissOf(eventObj);
      if (nearMiss) {
        rumbleNearMiss((o) => engine?.rumble?.(o));
        if (!(superShot?.active || hyperShot?.active || rivalShot?.active)) {
          microHitStop.trigger(nearMissHitStopSec(nearMiss));
          world?.triggerNearMissFx?.(nearMiss, eventObj.n);
        }
      }
      setPieceHud?.handleEvent(eventObj); // whistle + toast on a foul, card pop, penalty / free-kick camera release
      referee?.handleEvent(eventObj); // whistle gesture, runs to fouls, cards, points to the spot / centre
      if (NET_REPAIR_EVENTS.has(type)) world?.stadium?.repairNets?.(); // a torn net is whole for the restart
      switch (type) {
        case 'halftime_board':
          openHalftimeBoard();
          break;
        case 'kickoff':
          matchHud?.showToast(t('Pierwszy gwizdek'), 1400);
          break;
        case 'halftime':
          // Twierdza Reymonta: a level score after 90 min (or an extra-time period) -> golden goal
          if (eventObj.lateStart) break; // (OSTATNIA SZANSA: its own cue)
          if (eventObj.shootout) matchHud?.showToast(t('Remis! Rzuty karne'), 2600);
          else if (eventObj.extraTime) matchHud?.showToast(t('Remis! Dogrywka: złota bramka'), 2600);
          else matchHud?.showToast(t('Przerwa'), 2000);
          break;
        case 'second_half': {
          const half = engine?.half || 2;
          if (half >= 3) matchHud?.showToast(half > 3 ? t('Dogrywka {n}: złota bramka', { n: half - 2 }) : t('Dogrywka: kto pierwszy, ten lepszy'), 2200);
          else matchHud?.showToast(t('Druga połowa — zmiana stron'), 2200);
          break;
        }
        case 'fulltime':
          if (appMode === 'match' && comebackMatch) victoryFilm.prepare(getComebackScenario(comebackMatch), eventObj.score, world, engine);
          recordFortressResult(eventObj);
          if (appMode === 'match') reportMatchEnd(); // the status page's counters (net/presence.js)
          // the handshake ceremony runs before the summary (whistleWindDown.js); it can be skipped
          matchHud?.showToast(t('Koniec meczu · Enter / A: pomiń'), 3200);
          break;
        case 'stoppage':
          matchHud?.showToast(t('Doliczony czas gry'), 1600);
          break;
        case 'post':
        case 'crossbar':
          world?.triggerPostFx?.(eventObj?.pos || engine?.getState?.()?.ball?.pos);
          if (!nearMiss) engine?.rumble?.({ duration: 210, strong: 0.65, weak: 0.85 }); // (a hard one: two pulses above)
          matchHud?.showToast(eventObj?.type === 'crossbar' || eventObj?.bar ? t('Poprzeczka!') : t('Słupek!'), 1300);
          break;
        case 'one_two':
          world?.triggerCrowdExcitement?.(0.55);
          matchHud?.showToast(t('Klepka!'), 1200);
          break;
        case 'doping':
          dopingFeedback(eventObj, mineTeam(eventObj.team));
          break;
        case 'tactic':
          tacticFeedback(eventObj, mineTeam(eventObj.team));
          break;
        case 'captain':
          captainFeedback(eventObj, mineTeam(eventObj.team));
          break;
        case 'aerial':
          aerialFeedback(eventObj, mineTeam(eventObj.team));
          break;
        case 'shootout_start':
        case 'shootout_kick':
        case 'shootout_end':
          shootoutFeedback(eventObj, 'red');
          break;
        case 'near_miss':
          world?.triggerCrowdExcitement?.(0.8);
          matchHud?.showToast(t('Minimalnie obok'), 1300);
          break;
        case 'save':
          world?.triggerCrowdExcitement?.(eventObj?.spectacular ? 1.1 : 0.95);
          world?.triggerSaveFx?.(eventObj?.pos, eventObj?.team, Boolean(eventObj?.spectacular));
          world?.triggerPlayerExpression?.(eventObj?.playerId, 'joy', eventObj?.spectacular ? 1.5 : 1.05);
          engine?.rumble?.(
            eventObj?.spectacular
              ? { duration: 190, strong: 0.58, weak: 0.78 }
              : { duration: 130, strong: 0.35, weak: 0.5 }
          );
          matchHud?.showToast(eventObj?.spectacular ? t('Co za parada bramkarza!') : t('Parada bramkarza'), 1450);
          break;
        case 'shot':
          if (eventObj?.perfect && isMine(eventObj.team)) perfectShotFeedback();
          if ((eventObj?.power ?? 0) >= 0.72) {
            world?.ballVisual?.triggerKickSpark?.(eventObj?.pos, eventObj.power, eventObj.team);
          }
          if (isMine(eventObj?.team) && eventObj.volleyPerfect) {
            engine?.rumble?.({ ...GOLDEN_VOLLEY_HAPTICS.rumble }, eventObj.team); // ZŁOTY WOLEJ: one short hard hit
          } else if (isMine(eventObj?.team) && (eventObj?.power ?? 0) >= 0.45) {
            // the pad kicks with the strike: a placed shot taps, a thunderbolt thumps (the event's power
            // starts at 0.55; super / hyper shots keep their own rumble)
            const k =
              eventObj.kind === 'super' || eventObj.kind === 'hyper' ? 0.27 : Math.min(1, Math.max(0, (eventObj.power - 0.55) / 0.4));
            engine?.rumble?.({ duration: 80 + 110 * k, strong: 0.28 + 0.52 * k, weak: 0.26 + 0.34 * k }, eventObj.team);
          }
          break;
        case 'tackle':
          if (eventObj?.success) {
            world?.triggerPlayerExpression?.(eventObj?.playerId, 'joy', eventObj?.slide ? 0.95 : 0.65);
            if (eventObj?.fromId) world?.triggerPlayerExpression?.(eventObj.fromId, 'wince', 0.75);
            if (isMine(eventObj?.team)) {
              engine?.rumble?.(
                eventObj?.slide
                  ? { duration: 155, strong: 0.55, weak: 0.65 }
                  : { duration: 105, strong: 0.32, weak: 0.42 },
                eventObj.team
              );
            }
          }
          break;
        case 'shot_block':
          // OFIARNY BLOK: the stands rise for a clean one; a glancing one is a ricochet still on its way
          if (eventObj?.clean) {
            world?.triggerCrowdExcitement?.(0.9);
            world?.triggerPlayerExpression?.(eventObj?.playerId, 'joy', 1.1);
            audio?.playOoh?.({ delay: 0.05, volume: 0.6 });
            matchHud?.showToast(t('Ofiarny blok!'), 1300);
          } else {
            world?.triggerCrowdExcitement?.(0.7);
            matchHud?.showToast(t('Rykoszet!'), 1100);
          }
          if (isMine(eventObj?.team)) engine?.rumble?.({ duration: 150, strong: 0.6, weak: 0.5 }, eventObj.team);
          break;
        case 'interception':
          world?.triggerPlayerExpression?.(eventObj?.playerId, 'joy', 0.7);
          if (isMine(eventObj?.team)) {
            engine?.rumble?.(
              eventObj?.sliding
                ? { duration: 135, strong: 0.46, weak: 0.56 }
                : { duration: 85, strong: 0.28, weak: 0.36 },
              eventObj.team
            );
          }
          break;
        case 'throw_in':
          matchHud?.showToast(t('Aut'), 900);
          break;
        case 'corner':
          matchHud?.showToast(t('Rzut rożny'), 1000);
          break;
        case 'goal_kick':
          matchHud?.showToast(t('Rzut od bramki'), 1000);
          break;
        default:
          break;
      }
    };

    const handleGamepadChange = (info) => {
      startScreen?.setGamepadStatus?.(info);
      draftScreen?.setGamepadStatus?.(info);
      fortressScreen?.setGamepadStatus?.(info);
      cardsScreen?.setPadInfo?.(info);
      matchHud?.setGamepadStatus?.(info);
      if (info?.connected) {
        const label = info.shortName || 'Gamepad';
        matchHud?.showToast(t('Pad podłączony: {name}', { name: label }), 1800);
      } else {
        matchHud?.showToast(t('Pad odłączony'), 1500);
      }
    };

    const handleUiNav = (nav) => {
      audio?.unlock?.();
      if (fortressFinale) {
        if (nav.confirm || nav.start || nav.cancel) fortressFinale.skip();
        return;
      }
      if (isVolumeOpen()) {
        volumeHandleNav(nav); // the volume panel by a sound button
        return;
      }
      if (isLegalOpen()) {
        legalHandleNav(nav); // Prywatność, zasady i licencje: over the menu or the online hub
        return;
      }
      if (isBlindStartOpen()) {
        blindStartHandleNav(nav);
      } else if (appMode === 'menu') {
        startScreen?.handleGamepadNav?.(nav);
      } else if (appMode === 'draft') {
        draftScreen?.handleGamepadNav?.(nav);
      } else if (appMode === 'fortress') {
        fortressScreen?.handleGamepadNav?.(nav);
      } else if (appMode === 'achievements') {
        cardsScreen?.handleGamepadNav?.(nav);
      } else if (appMode === 'training') {
        if (trainingHud?.handleNav(nav)) return; // the end card: again / next drill / menu
        matchHud?.handleGamepadNav?.(nav, engine?.getState?.()); // the pause menu
      } else if (appMode === 'comeback_menu') {
        comebackHud?.handleNav(nav); // the scenario picker
      } else if (appMode === 'comeback') {
        if (comebackHud?.handleNav(nav)) return; // the scenario card / the result card
        matchHud?.handleGamepadNav?.(nav, engine?.getState?.()); // the pause menu
      } else if (appMode === 'match') {
        if (halftimeBoard?.isOpen) return; // the line-up board reads every pad itself
        if (victoryFilm.active) {
          if (nav.confirm || nav.start || nav.cancel) victoryFilm.finish();
          return;
        }
        if ((nav.confirm || nav.start) && engine?.phase === 'fulltime' && engine.skipFullTimeCeremony?.()) return;
        if ((nav.confirm || nav.start) && world?.fanCam?.skip()) return; // KAMERA KIBICA at half time
        matchHud?.handleGamepadNav?.(nav, engine?.getState?.());
      } else if (appMode === 'online_lobby') {
        onlineScreen?.handleGamepadNav?.(nav);
      } else if (appMode === 'online_match') {
        // in-match menu / full-time card (matchHud acts only while one of its modals is open)
        matchHud?.handleGamepadNav?.(nav);
      }
    };

    // Phone turned upright (the rotate card covers the screen): an offline match waits on the pause menu
    onPhonePortrait((upright) => {
      if (!upright || (appMode !== 'match' && appMode !== 'training' && appMode !== 'comeback') || !engine) return;
      if (appMode === 'training' && training?.state === 'finished') return;
      if (appMode === 'comeback' && comeback?.state !== 'play') return;
      const st = engine.getState?.();
      if (st && !st.paused && st.phase !== 'fulltime' && st.phase !== 'idle') engine.togglePause();
    });

    engine = new MatchEngine({
      onGoal: handleGoal,
      onEvent: handleMatchEvent,
      onStateChange: () => {},
      onCameraToggle: cycleCamera,
      onPauseToggle: pauseOrSkip,
      onGamepadChange: handleGamepadChange,
      onUiNav: handleUiNav,
    });
    try {
      const cam = localStorage.getItem('hwg-camera');
      if (cam) world.cameraController?.setMode?.(cam);
    } catch { /* no storage */ }
    // Arrows / stick stay screen-relative whichever pitch side the match camera is on
    engine.setScreenBasis?.(world.getScreenBasis?.());
    matchStats = new MatchStats({ engine });
    // Weather multipliers (wet pitch = faster ball, snow = slower...) read by physics / AI / engine
    engine.weather = WEATHER_RULES;
    // POŚLIZG (game/slips.js): rain / snow trip players up in the matches this page runs itself; the online
    // server builds its own engine and never turns it on
    engine.slipsEnabled = true;
    // The newer rules of play, in the matches this page runs itself (the online server never turns them on;
    // Rozwałka, blind and AMP futbol ignore them in matchEngine.js). ?rytm=0 = the old computer (comparing)
    const playQ = new URLSearchParams(window.location.search);
    const setOfflinePlay = (on) => {
      engine.touchDribble = on && isTouchDribble(); // PIŁKA ODKLEJONA OD NOGI (Ustawienia)
      engine.firstTouch = on && playQ.get('przyjecie') !== '0'; // PRZYJĘCIE KIERUNKOWE (game/firstTouch.js)
      engine.duel = on && playQ.get('pojedynek') !== '0'; // OBRONA JAKO POJEDYNEK (game/duel.js)
      engine.rhythm = on && playQ.get('rytm') !== '0'; // RYTM MECZU (game/rhythm.js)
    };
    const weatherAmbience = new WeatherAmbience({ audio });
    const WEATHER_TOASTS = {
      rain: t('Deszcz: mokra murawa, piłka szybciej się toczy, łatwo o poślizg'),
      snow: t('Śnieg: piłka zwalnia, trudniej przyspieszyć, łatwo o poślizg'),
      mist: t('Mgła nad Reymonta: słabsza widoczność'),
      variable: t('Zmienna pogoda: aura zmieni się w trakcie meczu'),
    };
    // Zmienna pogoda: the plan's changes blend the gameplay rules, the scene and the ambience mid-match
    const weatherShift = new WeatherShift({
      onBlend: (from, to, p) => {
        blendWeatherRules(from, to, p * p * (3 - 2 * p)); // the rules follow the fog / clouds (smoothstep)
        world.weather?.blend(from, to, p);
      },
      onChange: (c) => {
        weatherAmbience.crossfade(c.to, c.dur);
        matchHud?.showWeatherCaption(WEATHER_CHANGE_CAPTIONS[`${c.from}>${c.to}`] || t('Zmienia się pogoda'));
      },
    });
    // 'Losowa' / 'Zmienna' are rolled once per config, so a rematch keeps the same evening (and its changes)
    const applyWeather = (config) => {
      if (!config.weatherPlan) {
        config.weatherPlan = config.weather
          ? { start: normalizeWeather(config.weather), changes: [], variable: false }
          : resolveWeatherPlan(config.weatherChoice, config.halfDurationSec);
      }
      config.weather = config.weatherPlan.start;
      config.daytime = normalizeDaytime(config.daytime); // Pora: 'night' | 'day' | 'sunset' (the look only)
      const captions = config.daytime === 'day' ? WEATHER_CAPTIONS_DAY : config.daytime === 'sunset' ? WEATHER_CAPTIONS_SUNSET : WEATHER_CAPTIONS;
      config.weatherCaption = captions[config.weatherPlan.variable ? 'variable' : config.weather];
      setWeatherRules(config.weather);
      world.setDaytime?.(config.daytime);
      world.setWeather?.(config.weather);
      weatherAmbience.start(config.weather);
      weatherShift.start(config.weatherPlan);
    };
    const clearWeather = () => {
      weatherShift.stop();
      setWeatherRules('clear');
      world.setDaytime?.('night');
      world.setWeather?.('clear');
      weatherAmbience.stop();
    };

    // Every match start runs the intro first; the real kickoff happens at its final black frame
    const startMatchWithConfig = (rawConfig) => {
      const config = rawConfig?.mode === 'fortress' ? fortressConfig(rawConfig) : { ...rawConfig, mode: 'friendly' };
      if (!config) return;
      endRetroMatch();
      // MECZ WE DWÓCH: { red, blue } devices from WYBÓR STRON; one level for both sides
      if (config.mode !== 'friendly' || !config.versus) config.versus = null;
      else config.difficulty = VERSUS_DIFFICULTY;
      lastMatchConfig = config;
      fortressRecorded = false;
      if (config.mode === 'fortress') {
        setOpponentClub(config.fortress.club);
        getLiveMinifigs()?.purgeUnused?.();
        releaseKitTextures([`${config.fortress.club.id}-`]); // earlier opponents' kits
        matchHud.setMatchContext({ fortress: config.fortress });
      } else {
        clearOpponentClub();
        getLiveMinifigs()?.purgeUnused?.();
        releaseKitTextures([]); // free any Twierdza club textures before friendly match
        matchHud.setMatchContext(null);
      }
      audio?.unlock?.();
      applyWeather(config);
      menuMusic?.stop();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      appMode = 'intro';
      // the stare-down: our best player v theirs for ~3 s, then the intro (or straight into the match)
      playVersusCard({ config, audio }).then(() => {
        if (lastMatchConfig !== config) return;
        if (!intro) {
          startScreen?.hide();
          draftScreen.hide();
          fortressScreen?.hide();
          beginMatch(config);
          return;
        }
        intro.play(config, {
          onStart: () => {
            startScreen?.hide();
            draftScreen.hide();
            fortressScreen?.hide();
          },
          onCut: () => beginMatch(config),
        });
      });
    };

    // Twierdza Reymonta match config: Wisła (the draft's fortress squad) v the next club of the run,
    // difficulty from the menu level + club strength + progress, golden goal on a draw
    const fortressConfig = (raw) => {
      const run = fortressRun.ensureRun();
      const club = fortressRun.currentClub();
      if (!club || run.status !== 'active') return null;
      const matchIndex = fortressRun.index;
      // one club is met in Wisła's black third kit (clubs.js wislaKit): the figures, the intro, the HUD
      // minifigs and the summary read it from the player data
      const redSquad = club.wislaKit
        ? (raw.redSquad || []).map((p) => (p ? { ...p, kitVariant: club.wislaKit } : p))
        : (raw.redSquad || []).map((p) => (p?.kitVariant ? { ...p, kitVariant: undefined } : p));
      return {
        ...raw,
        mode: 'fortress',
        redSquad,
        blueSquad: club.squad.slice(0, 6),
        difficulty: fortressDifficulty(fortressRun.level, club.strength, matchIndex), // picked in the hub before match 1
        goldenGoal: true,
        shootout: true, // still level after one extra-time period: penalties
        fortress: { club, clubId: club.id, matchIndex, matchNo: matchIndex + 1, total: FORTRESS_LENGTH, runId: run.id },
      };
    };

    const fortressScorers = (list) =>
      (list || []).map((s) => ({
        team: s.team,
        own: Boolean(s.isOwnGoal),
        name: s.player ? String(s.player.display || getSurname(s.player)) : '',
        num: s.player?.num ?? '',
      }));

    // Twierdza: the match was abandoned (pause menu "Przerwij i przegraj"): a defeat, the current score
    // if Wisła is behind, otherwise a 0:3 walkover; then the ladder shows "Twierdza padła"
    const forfeitFortressMatch = () => {
      const cfg = lastMatchConfig;
      if (cfg?.mode === 'fortress' && !fortressRecorded && fortressRun.run?.id === cfg.fortress.runId && fortressRun.index === cfg.fortress.matchIndex) {
        fortressRecorded = true;
        const s = forfeitScore(engine.score);
        fortressRun.recordResult({
          red: s.red,
          blue: s.blue,
          forfeit: 'quit',
          walkover: s.walkover,
          extraTime: engine.inExtraTime,
          scorers: s.walkover ? [] : fortressScorers(engine.scorers),
        });
      }
      leaveMatch();
      menuMusic?.start();
      showFortress('hub', { highlight: { index: cfg?.fortress?.matchIndex ?? fortressRun.index - 1, kind: 'loss' } });
    };

    const recordFortressResult = (evt) => {
      const cfg = lastMatchConfig;
      if (cfg?.mode !== 'fortress' || fortressRecorded) return;
      if (fortressRun.run?.id !== cfg.fortress.runId || fortressRun.index !== cfg.fortress.matchIndex) return;
      fortressRecorded = true;
      const state = engine.getState();
      let xg = { red: 0, blue: 0 };
      try {
        const summary = matchStats?.getSummary(state);
        xg = { red: summary?.teams?.red?.xg || 0, blue: summary?.teams?.blue?.xg || 0 };
      } catch {
        // no summary: xG stays 0
      }
      const scorers = fortressScorers(evt?.scorers || engine.scorers);
      const score = evt?.score || state.score;
      const pens = state.shootout?.done ? state.shootout : null;
      const outcome = fortressRun.recordResult({
        red: score.red,
        blue: score.blue,
        pens: pens ? { red: pens.red, blue: pens.blue, winner: pens.winner } : null,
        extraTime: (state.extraTime || 0) > 0,
        xg,
        scorers,
      });
      matchHud.setFortressOutcome(outcome);
    };

    const beginMatch = (config) => {
      matchHud?.setMyTeam?.('red');
      audio?.unlock?.();
      audio?.startAmbient?.();

      startScreen?.hide();
      draftScreen.hide();
      fortressScreen?.hide();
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
      smoczyca?.resetMatch();
      hyperShot?.resetMatch();
      rivalShot?.resetMatch();
      superTackle?.resetMatch();
      rainbowCam?.cancel();
      foulCam?.cancel();
      scuffle?.cancel();
      varReview?.resetMatch();
      duels?.resetMatch();
      onlineVar?.cancel();
      passCombo?.hide();
      playCuesHud?.hide();
      goalLine?.reset();
      matchStats?.reset();
      matchTracker?.reset();
      closingTension?.reset();
      crowdPlay?.reset();
      setPieceHud?.reset();
      // MECZ WE DWÓCH: each team's controller on its own pad / phone (null = one player v the computer)
      engine.setLocalVersus(config.versus || null);
      document.body.classList.toggle('local-versus', Boolean(config.versus));
      setMayhem(Boolean(config.mayhem));
      setBlind(Boolean(config.blind), config);
      document.body.classList.toggle('is-amp', Boolean(config.amp));
      setOfflinePlay(true);
      engine.startMatch({
        redSquad: config.redSquad,
        blueSquad: config.blueSquad,
        difficulty: config.difficulty,
        halfDurationSec: config.halfDurationSec,
        goldenGoal: Boolean(config.goldenGoal),
        shootout: Boolean(config.shootout),
        firstLeg: config.firstLeg || null, // a second leg (Powroty: Saragossa 2000, Biancocelesti 2003): both legs decide
        retro: config.retro,
        halftimeSubs: !config.mayhem && !config.retro && !config.blind && !config.amp, // ZMIANY W PRZERWIE: the line-up board before the 2nd half (1979: no bench)
        captains: config.captains || null, // OPASKA KAPITANA: the draft's C (captain.js)
        mayhem: Boolean(config.mayhem), // ROZWAŁKA (game/mayhem.js)
        blind: Boolean(config.blind), // BLIND FUTBOL (game/blindFootball.js)
        amp: Boolean(config.amp), // AMP FUTBOL (game/ampRules.js)
      });
      presenceEvent('ms', { k: matchKind(config), df: config.difficulty?.id, hd: config.halfDurationSec });
      highlightReel?.reset();
      goalClips?.reset();
      replay?.clearTapes?.(); // (the last match's goals)
      matchHud?.clearSavedClips?.();
      halftimeChanged = false;
      // Twierdza: from the kickoff on, leaving the match (pause menu, refresh, closing the page) is a defeat
      if (config.mode === 'fortress') fortressRun.markInProgress();

      appMode = 'match';
      const wxToast = WEATHER_TOASTS[config.weatherPlan?.variable ? 'variable' : config.weather];
      if (wxToast) {
        setTimeout(() => appMode === 'match' && matchHud?.showToast(wxToast, 2600), 1800);
      }
    };

    const handleRematch = () => {
      // TRENING: the pause menu's "Zacznij od nowa" = the same drill from 0
      if (appMode === 'training') {
        restartTraining();
        return;
      }
      if (appMode === 'comeback') {
        restartComeback(); // the pause menu's "Zacznij od nowa": the same free kick again
        return;
      }
      if (onlineMatchActive && onlineClient) {
        onlineClient.voteRematch();
        matchHud?.showToast(t('Propozycja rewanżu wysłana — czekam na rywala…'), 2400);
        return;
      }
      if (!lastMatchConfig) return;
      audio?.unlock?.();
      // Zmienna: the rematch starts in the evening's first weather again, with the same changes
      if (lastMatchConfig.weatherPlan?.changes?.length) applyWeather(lastMatchConfig);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      // (ROZWAŁKA starts without the film)
      if (!intro || lastMatchConfig.mayhem || lastMatchConfig.retro || lastMatchConfig.blind) {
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
      victoryFilm.finish(false);
      audio?.unlock?.();
      audio?.startAmbient?.();
      halftimeBoard?.hide();
      highlightReel?.reset();
      goalClips?.reset();
      replay?.clearTapes?.(); // (the last match's goals)
      matchHud?.clearSavedClips?.();
      // ZMIANY W PRZERWIE: the rematch kicks off with the starting six, so the changed men are rebuilt
      if (halftimeChanged && lastMatchConfig) world.spawnMatchTeams(lastMatchConfig.redSquad, lastMatchConfig.blueSquad);
      else world.resetKitDirt?.(); // BRUDNE STROJE: the rematch starts in clean kits
      halftimeChanged = false;
      matchHud.resetMatchUi();
      matchHud.setCameraMode(world.getCameraMode?.() || 'broadcast');

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      replay?.cancel();
      celebrations?.cancel();
      superShot?.resetMatch();
      smoczyca?.resetMatch();
      hyperShot?.resetMatch();
      rivalShot?.resetMatch();
      superTackle?.resetMatch();
      rainbowCam?.cancel();
      foulCam?.cancel();
      scuffle?.cancel();
      varReview?.resetMatch();
      duels?.resetMatch();
      onlineVar?.cancel();
      passCombo?.hide();
      playCuesHud?.hide();
      goalLine?.reset();
      matchStats?.reset();
      matchTracker?.reset();
      closingTension?.reset();
      crowdPlay?.reset();
      setPieceHud?.reset();
      setMayhem(Boolean(lastMatchConfig?.mayhem));
      setBlind(Boolean(lastMatchConfig?.blind), lastMatchConfig);
      document.body.classList.toggle('is-amp', Boolean(lastMatchConfig?.amp));
      setOfflinePlay(true);
      if (typeof engine.rematch === 'function') {
        engine.rematch();
      } else {
        engine.startMatch(lastMatchConfig);
      }
      world.setDraftMode(false);
      appMode = 'match';
      // KARNY ŁYKI: the rematch starts from the penalty again
      if (penaltyStart && lastMatchConfig?.penaltyStart) {
        penaltyStart.begin();
        return;
      }
      // OSTATNIA SZANSA: from 88:00 again
      if (lateStart && lastMatchConfig?.lateStart) {
        lateStart.begin();
        return;
      }
      matchHud.showToast(t('Rewanż'), 1500);
    };

    // ---------------------------------------------------------------------------------------------
    // ROZWAŁKA: a match without rules (game/mayhem.js). Straight from the menu, no draft and no film:
    // the automatic squads (a keeper and three outfield players a side are used), the draft's last level,
    // 2 × 2 minutes, golden goal on a draw, always at night in a drizzle.
    // ---------------------------------------------------------------------------------------------
    const setMayhem = (on) => {
      mayhemFx?.setActive(on);
      if (on) mayhemHud?.show();
      else mayhemHud?.hide();
      if (world) world.noReferee = on; // no referee, linesmen or medic (they read world.noReferee)
      // a light drizzle: part of the way to the rain's look (the rules are the rain's: a slick pitch, slips.js)
      if (on) world?.weather?.blend?.('clear', 'rain', 0.55);
      audio?.setStorm?.(on); // distant thunder in the background all match long (storm1 / storm2.mp3; the rain is weatherAmbience's)
      if (on) mayhemMusic?.load(); // (it starts with the match: syncMayhemMusic in the loop)
      else syncMayhemMusic(null);
      audio?.setDuck?.('crowd', on ? MAYHEM_MUSIC.crowdDuck : 1); // the stands a step back, so the music is heard
      document.body.classList.toggle('is-mayhem', on);
    };

    // BLIND FUTBOL on / off with the match (beginMatch, the rematch, leaving)
    const setBlind = (on, config = null) => {
      blindFx?.setActive(on, { roster, redSquad: config?.redSquad || [], blueSquad: config?.blueSquad || [] });
      blindAudio?.setActive(on);
      blindComm?.setActive(on);
      blindView?.setActive(on);
      document.body.classList.toggle('is-blind', Boolean(on));
    };

    // BLIND FUTBOL: Wisła's blind football squad (game/bfSquad.js, 5 na 5) on the R22 stadium, offline
    // only: the rules card, the squad pick (openBlindDraft), then its own short intro (no versus card)
    const startBlind = (picked) => {
      const config = {
        mode: 'friendly',
        blind: true,
        redSquad: picked.redSquad,
        blueSquad: picked.blueSquad,
        captains: picked.captains || null,
        difficulty: picked.difficulty || 'normal',
        halfDurationSec: picked.halfDurationSec || 120,
        goldenGoal: false,
        shootout: false,
        weatherChoice: picked.weatherChoice || 'clear',
        daytime: picked.daytime || 'day',
        versus: null,
      };
      lastMatchConfig = config;
      fortressRecorded = false;
      endRetroMatch();
      clearOpponentClub();
      getLiveMinifigs()?.purgeUnused?.();
      releaseKitTextures([]);
      matchHud.setMatchContext(null);
      world.setVenue?.('stadium'); // the new R22
      audio?.unlock?.();
      applyWeather(config);
      menuMusic?.stop();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      startScreen?.hide();
      draftScreen?.hide();
      fortressScreen?.hide();
      onlineScreen?.hide();
      beginMatch(config);
      const hint = () => appMode === 'match' && engine?.blind && matchHud?.showToast(t('Blind futbol: słuchaj grzechotki w piłce. B: tryb opaski'), 4200);
      if (blindIntro?.play({ redSquad: config.redSquad, blueSquad: config.blueSquad, onEnd: () => setTimeout(hint, 300) })) return;
      setTimeout(hint, 900);
    };

    // AMP FUTBOL (game/ampRules.js): the example match, straight from the menu: Wisła's seven against Calcio Amp
    // Football (invented) on the R22 stadium, no draft: the walkout with the anthem, then the kickoff
    const startAmp = () => {
      const squads = pickAmpSquads();
      const config = {
        mode: 'friendly',
        amp: true,
        redSquad: squads.red,
        blueSquad: squads.blue,
        captains: null,
        difficulty: 'normal',
        halfDurationSec: 150,
        goldenGoal: false,
        shootout: false,
        weatherChoice: 'clear',
        daytime: 'day',
        versus: null,
      };
      lastMatchConfig = config;
      fortressRecorded = false;
      endRetroMatch();
      setGuestSides(); // "Wisła" against "Calcio"
      getLiveMinifigs()?.purgeUnused?.();
      releaseKitTextures([]);
      matchHud.setMatchContext(null);
      world.setVenue?.('stadium');
      audio?.unlock?.();
      applyWeather(config);
      menuMusic?.stop();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const kickOff = () => {
        beginMatch(config);
        setTimeout(() => appMode === 'match' && engine?.amp && matchHud?.showToast(t('Amp futbol 7 na 7: wolniejsza gra, wrzut z autu nogą, bez wślizgów i spalonych'), 4200), 900);
      };
      const hide = () => {
        startScreen?.hide();
        draftScreen?.hide();
        fortressScreen?.hide();
        onlineScreen?.hide();
      };
      if (!intro) {
        hide();
        kickOff();
        return;
      }
      appMode = 'intro';
      intro.play(config, { onStart: hide, onCut: kickOff });
    };

    // ROZWAŁKA's music follows the match: off during its intro film and after the final whistle (the whistle and
    // the stands have the end to themselves), quiet while paused and in the break, else at its level.
    const syncMayhemMusic = (state) => {
      const playing = Boolean(state?.mayhem) && state.phase !== 'fulltime' && state.phase !== 'idle' && !mayhemIntro?.active;
      const level = !playing ? 0 : state.paused || state.phase === 'halftime' ? MAYHEM_MUSIC.quiet : MAYHEM_MUSIC.volume;
      if (level === mayhemMusicLevel) return;
      mayhemMusicLevel = level;
      if (level) mayhemMusic?.start({ volume: level });
      else mayhemMusic?.stop(state?.phase === 'fulltime' ? 2.5 : 1.2);
    };

    // picked = the Rozwałka draft's config (its four a side + level, DraftScreen.setMayhemMode); none = auto squads.
    // picked.versus (WYBÓR STRON's { red, blue } pads): ROZWAŁKA WE DWÓCH, both sides human, the level symmetric
    const startMayhem = (picked = null) => {
      const squads = picked?.redSquad && picked?.blueSquad ? { red: picked.redSquad, blue: picked.blueSquad } : pickAutoSquads(roster);
      const settings = draftScreen?.getSettings?.() || {};
      const config = {
        mode: 'friendly',
        mayhem: true,
        redSquad: squads.red,
        blueSquad: squads.blue,
        captains: picked?.captains || null,
        difficulty: picked?.versus ? VERSUS_DIFFICULTY : picked?.difficulty || settings.difficulty || 'normal',
        halfDurationSec: 120,
        goldenGoal: true,
        shootout: false,
        weather: 'rain', // always a drizzly night under dimmed floodlights (setMayhem, scene/mayhemFx.js)
        daytime: 'night',
        versus: picked?.versus || null,
      };
      lastMatchConfig = config;
      fortressRecorded = false;
      clearOpponentClub();
      getLiveMinifigs()?.purgeUnused?.();
      releaseKitTextures([]);
      matchHud.setMatchContext(null);
      audio?.unlock?.();
      applyWeather(config);
      menuMusic?.stop();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      startScreen?.hide();
      draftScreen?.hide();
      beginMatch(config);
      const hint = () => appMode === 'match' && engine?.mayhem && matchHud?.showToast(t('Rozwałka: bez zasad, bez sędziego. Rozbij mur w bramce!'), 3200);
      // its own film first (SMOCZYCA, the faces); the hint once it is over
      if (mayhemIntro?.play({ onEnd: () => setTimeout(hint, 300) })) return;
      setTimeout(hint, 600);
    };

    // the mode's events: sounds, toasts for the human side's crates, the pad
    const MAYHEM_TOASTS = {
      bomb: t('Skrzynka: super strzał gotowy!'),
      turbo: t('Skrzynka: turbo! Biegasz szybciej'),
      frost: t('Skrzynka: mróz! Rywale stoją w lodzie'),
      hammer: t('Skrzynka: młot! Klocki z muru rywali'),
      mason: t('Skrzynka: murarz! Twój mur naprawiony'),
      mushroom: t('Grzybek! Olbrzym: wjedź z piłką do bramki'),
      shield: t('Skrzynka: tarcza! Bramkarz zamyka bramkę'),
      magnet: t('Skrzynka: magnes! Piłka trzyma się nogi'),
      multiball: t('Skrzynka: dwie piłki! Druga spada z dachu'),
      swap: t('Skrzynka: zamiana murów! Bronisz teraz ich muru'),
      rubber: t('Skrzynka: kauczuk! Piłka skacze jak szalona'),
      ticking: t('Tykająca piłka! Wybuchnie za 5 sekund, pozbądź się jej'),
      clone: t('Skrzynka: klon! Gracie w pięciu'),
      moon: t('Księżycowa klatka! Piłka unosi się przez 12 sekund'),
      mystery: t('Skrzynka „?”: losowanie...'),
    };
    const MAYHEM_TOASTS_RIVAL = {
      bomb: t('Rywale mają super strzał!'),
      turbo: t('Rywale mają turbo!'),
      frost: t('Mróz! Stoisz w lodzie'),
      hammer: t('Młot rywali wali w twój mur!'),
      mason: t('Rywale naprawili swój mur'),
      mushroom: t('Rywale mają olbrzyma!'),
      shield: t('Bramkarz rywali ma tarczę!'),
      magnet: t('Rywale mają magnes!'),
      multiball: t('Dwie piłki! Druga spada z dachu'),
      swap: t('Rywale zamienili mury!'),
      rubber: t('Kauczuk! Piłka skacze jak szalona'),
      ticking: t('Tykająca piłka! Wybuchnie za 5 sekund, pozbądź się jej'),
      clone: t('Rywale mają klona! Grają w pięciu'),
      moon: t('Księżycowa klatka! Piłka unosi się przez 12 sekund'),
      mystery: t('Rywale otwierają skrzynkę „?”'),
    };
    // SKRZYNKA „?”: what came out of it, for the side that took it and for the other one
    const MYSTERY_TOASTS = {
      turbo: t('Skrzynka „?”: turbo! Biegasz szybciej'),
      bomb: t('Skrzynka „?”: super strzał gotowy!'),
      keeper: t('Skrzynka „?”: wielki bramkarz! Zasłania całą bramkę'),
      hammer: t('Skrzynka „?”: młot! Klocki z muru rywali'),
      slug: t('Skrzynka „?”: ślimak! Biegasz wolniej'),
      boom: t('Skrzynka „?”: bum! Wybuchła w rękach'),
      mini: t('Skrzynka „?”: mikrus! Jesteś malutki, uciekaj rywalom'),
      reverse: t('Skrzynka „?”: na odwrót! Sterowanie działa odwrotnie'),
      sabotage: t('Skrzynka „?”: sabotaż! Klocki z twojego muru'),
      cube: t('Klocek! Piłka jest kostką i skacze, gdzie chce'),
      blackout: t('Awaria prądu! Gasną światła'),
    };
    const MYSTERY_TOASTS_RIVAL = {
      turbo: t('Rywale mają turbo!'),
      bomb: t('Rywale mają super strzał!'),
      keeper: t('Rywale mają wielkiego bramkarza!'),
      hammer: t('Młot rywali wali w twój mur!'),
      slug: t('Rywale wylosowali ślimaka!'),
      boom: t('Bum! Skrzynka wybuchła rywalom'),
      mini: t('Rywale mają mikrusa: dopadnij go!'),
      reverse: t('Rywale mają sterowanie na odwrót!'),
      sabotage: t('Sabotaż! Rywale rozbili swój mur'),
      cube: t('Klocek! Piłka jest kostką i skacze, gdzie chce'),
      blackout: t('Awaria prądu! Gasną światła'),
    };
    // mine: the side whose toasts are "yours" (offline red; online the seat's; a watcher's: red). ROZWAŁKA WE DWÓCH
    // (offline, both sides human): each side's own news told as theirs, named (Czerwoni / Niebiescy), its own pad
    const handleMayhemEvent = (evt, mine = 'red') => {
      mayhemFx?.handleEvent(evt);
      mayhemHud?.handleEvent(evt);
      const both = Boolean(engine?.localVersus); // (online: never - the room plays its own sides)
      const who = (team) => (team === 'blue' ? t('Niebiescy') : t('Czerwoni'));
      if (both && (evt.team === 'red' || evt.team === 'blue')) mine = evt.team;
      const named = (text) => (both && text && (evt.team === 'red' || evt.team === 'blue') ? `${who(evt.team)}: ${text}` : text);
      switch (evt.type) {
        case 'mayhem_pickup':
          matchHud?.showToast(named((evt.team === mine ? MAYHEM_TOASTS : MAYHEM_TOASTS_RIVAL)[evt.kind] || ''), 2200);
          if (evt.team === mine) engine?.rumble?.({ duration: 140, strong: 0.4, weak: 0.5 }, both ? evt.team : undefined);
          break;
        case 'mayhem_mystery': {
          const text = (evt.team === mine ? MYSTERY_TOASTS : MYSTERY_TOASTS_RIVAL)[evt.kind] || '';
          matchHud?.showToast(evt.tone === 'both' ? text : named(text), 2400);
          if (evt.team === mine && evt.tone === 'bad') engine?.rumble?.({ duration: 260, strong: 0.7, weak: 0.3 }, both ? evt.team : undefined);
          break;
        }
        case 'mayhem_crate':
          if (evt.kind === 'mushroom') matchHud?.showToast(t('Grzybek na boisku! Biegnij po niego'), 2400);
          break;
        case 'mayhem_giant':
          engine?.rumble?.({ duration: 300, strong: 0.8, weak: 0.6 });
          break;
        case 'mayhem_dragon_land':
          matchHud?.showToast(t('Smoczyca!'), 1600);
          engine?.rumble?.({ duration: 320, strong: 0.9, weak: 0.6 });
          break;
        case 'mayhem_wall':
          if (evt.bricks?.length) engine?.rumble?.({ duration: evt.super ? 260 : 90, strong: evt.super ? 0.9 : 0.35, weak: 0.3 });
          break;
        case 'mayhem_bolt':
          matchHud?.showToast(t('Piorun!'), 1500);
          engine?.rumble?.({ duration: 380, strong: 1, weak: 0.8 });
          break;
        case 'mayhem_super':
          matchHud?.showToast(named(evt.team === mine ? t('Super strzał!') : t('Super strzał rywali!')), 1400);
          break;
        case 'mayhem_shield':
          if (evt.broken) matchHud?.showToast(named(evt.team === mine ? t('Tarcza obroniła i pękła') : t('Tarcza rywali pękła!')), 1500);
          break;
        case 'mayhem_quake':
          matchHud?.showToast(t('Trzęsienie ziemi!'), 1600);
          engine?.rumble?.({ duration: 900, strong: 0.8, weak: 0.9 });
          break;
        case 'mayhem_tornado':
          matchHud?.showToast(t('Trąba powietrzna!'), 1600);
          break;
        case 'mayhem_finale':
          matchHud?.showToast(t('Ostatnie 30 sekund: światła gasną, mury się kruszą!'), 2600);
          engine?.rumble?.({ duration: 400, strong: 0.6, weak: 0.6 });
          break;
        case 'mayhem_swap':
          engine?.rumble?.({ duration: 320, strong: 0.7, weak: 0.6 });
          break;
        case 'mayhem_blast':
          matchHud?.showToast(named(evt.team === mine ? t('Bum! Piłka wybuchła ci przy nodze') : evt.team ? t('Bum! Piłka wybuchła rywalowi przy nodze') : t('Bum! Piłka wybuchła')), 1700);
          engine?.rumble?.({ duration: 420, strong: 1, weak: 0.8 });
          break;
        case 'mayhem_clone_end':
          if (evt.team === mine) matchHud?.showToast(named(t('Klon zniknął')), 1400);
          break;
        case 'mayhem_rebuild':
          if (evt.all) matchHud?.showToast(named(evt.team === mine ? t('Twój mur stoi od nowa') : t('Mur rywali stoi od nowa')), 1800);
          break;
        default:
      }
    };

    // Leave a running / finished match for a menu screen (no result is stored here)
    const leaveMatch = () => {
      setMayhem(false);
      setBlind(false);
      closingTension?.reset();
      crowdPlay?.reset();
      highlightReel?.cancel();
      replay?.cancel();
      celebrations?.cancel();
      superShot?.cancel();
      smoczyca?.cancel();
      mayhemIntro?.cancel();
      blindIntro?.cancel();
      hyperShot?.cancel();
      rivalShot?.cancel();
      superTackle?.cancel();
      rainbowCam?.cancel();
      foulCam?.cancel();
      scuffle?.cancel();
      varReview?.resetMatch();
      duels?.resetMatch();
      onlineVar?.cancel();
      passCombo?.hide();
      playCuesHud?.hide();
      goalLine?.reset();
      setPieceHud?.reset();
      halftimeBoard?.hide();
      highlightReel?.reset();
      goalClips?.reset();
      replay?.clearTapes?.(); // (the last match's goals)
      matchHud?.clearSavedClips?.();
      engine?.returnToDraft?.();
      audio?.stopAmbient?.();
      clearWeather();
      endRetroMatch();
      matchHud.resetMatchUi();
      matchHud.hide();
      world.setDraftMode(true);
    };

    // ---------------------------------------------------------------------------------------------
    // Twierdza Reymonta: ladder / triumph screen, Wisła squad in the draft, back to the friendly
    // ---------------------------------------------------------------------------------------------
    const fortressBadge = () => {
      const run = fortressRun?.run;
      return run && run.status === 'active' && run.results.length ? `${run.results.length}/${FORTRESS_LENGTH}` : '';
    };

    const showStartMenu = ({ animate = true } = {}) => {
      draftScreen?.hide();
      draftScreen?.leaveBlindMode(); // (the other modes get their own squads and settings back)
      fortressScreen?.hide();
      onlineScreen?.hide();
      cardsScreen?.hide();
      clearCardToast();
      clearOpponentClub();
      startScreen?.setFortressMeta({
        badge: fortressBadge(),
        record: fortressRun?.best || 0,
      });
      comebackHud?.hide();
      syncComebackMeta();
      startScreen?.setMuted(Boolean(audio?.muted));
      startScreen?.show({ animate });
      appMode = 'menu';
    };

    // OSIĄGNIĘCIA: the gold tile -> Wisła Cards (sealed packs first, then the album)
    const openAchievements = () => {
      if (!cardsScreen) return;
      audio?.unlock?.();
      startScreen?.hide();
      cardsScreen.setPadInfo(engine?.getGamepadInfo?.());
      cardsScreen.show();
      appMode = 'achievements';
    };

    const openOnlineHub = (opts = {}) => {
      startScreen?.hide();
      draftScreen?.hide();
      fortressScreen?.hide();
      clearOpponentClub();
      onlineScreen?.show(opts);
      appMode = 'online_lobby';
    };

    // STREFA NA TELEWIZORZE (?tv=TOKEN): the venue's big screen shows the board and the cup matches live
    const openVenueTv = (token) => {
      startScreen?.hide();
      draftScreen?.hide();
      fortressScreen?.hide();
      onlineScreen?.hide();
      clearOpponentClub();
      if (!venueTv) venueTv = new VenueTv(document.getElementById('ui-root') || document.body);
      venueTv.show();
      appMode = 'venue_tv';
      onlineClient?.setKeepAlive?.(true);
      onlineClient?.venueTv(token).catch(() => {});
    };

    const leaveOnlineMatch = ({ toHub = true, toTv = false } = {}) => {
      clearTimeout(tvReturnTimer);
      tvReturnTimer = 0;
      const wasTv = onlineSpectating;
      const wasWatching = onlineWatching;
      onlineSpectating = false;
      onlineWatching = false;
      closingTension?.reset();
      crowdPlay?.reset();
      setMayhem(false); // (ROZWAŁKA online: the cage, the HUD, the music)
      onlineMatchActive = false;
      onlineMenuOpen = false;
      onlineSummary = null;
      onlineSuperFx?.stop();
      onlineCine?.stop();
      onlineScuffle?.stop();
      onlineDuels?.stop();
      onlineVar?.cancel();
      pingBadgeEl?.classList.remove('is-on');
      dcBannerEl?.classList.remove('is-on');
      hideAfk();
      if (wasWatching) onlineClient?.stopWatching();
      else if (!wasTv) onlineClient?.leaveRoom();
      engine?.input?.setInMatch?.(false);
      engine?.input?.setPaused?.(false);
      setPieceHud?.reset();
      audio?.stopAmbient?.();
      clearWeather();
      clearOpponentClub();
      matchHud.resetMatchUi();
      matchHud.hide();
      world.setDraftMode(true);
      if (toTv) {
        appMode = 'venue_tv';
        venueTv?.show();
        return;
      }
      menuMusic?.start();
      if (toHub) {
        onlineScreen?.setLobby(null);
        onlineScreen?.setWatch?.(null);
        onlineScreen?.show();
        appMode = 'online_lobby';
      } else {
        showStartMenu({ animate: false });
      }
    };

    // ---------------------------------------------------------------------------------------------
    // TRENING: 60 s of one drill on the match engine (game/trainingMode.js); the start menu's tile
    // ---------------------------------------------------------------------------------------------
    // the training ground: OŚRODEK TRENINGOWY instead of the stadium (scene/trainingGround.js), so no fans,
    // no capo, no doping or cheers, and no referee
    const setEmptyStadium = (on) => {
      world?.setVenue?.(on ? 'training' : 'stadium');
      world?.stadium?.crowd?.setEmpty?.(on);
      if (capoFan?.group) capoFan.group.visible = !on;
      if (world) world.noReferee = on;
      audio?.setEmptyStadium?.(on);
    };

    const startTraining = (drill = training?.drill) => {
      if (!training) return;
      audio?.unlock?.();
      setEmptyStadium(true);
      menuMusic?.start({ volume: TRAINING_MUSIC_VOLUME }); // quiet music over the empty stadium
      startScreen?.hide();
      draftScreen?.hide();
      fortressScreen?.hide();
      onlineScreen?.hide();
      clearOpponentClub();
      clearWeather(); // clear (no slips: weatherRules)...
      world.setDaytime?.('day'); // ...on a sunny late afternoon at the training ground
      const squads = pickAutoSquads(roster);
      matchHud?.setMyTeam?.('red');
      // (no Twierdza / online context left over from the last match: "Wyjdź z treningu" warned that the
      // fortress would fall, then dropped the player in the Twierdza hub with the empty stadium still on)
      matchHud.setMatchContext?.(null);
      matchHud.resetMatchUi();
      matchHud.setCameraMode(world.getCameraMode?.() || 'broadcast');
      matchHud.setGamepadStatus?.(engine?.getGamepadInfo?.());
      matchHud.setTraining?.(true);
      matchHud.show();
      world.setDraftMode(false);
      world.spawnMatchTeams(squads.red, squads.blue);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      replay?.cancel();
      celebrations?.cancel();
      superShot?.resetMatch();
      smoczyca?.resetMatch();
      hyperShot?.resetMatch();
      rivalShot?.resetMatch();
      superTackle?.resetMatch();
      rainbowCam?.cancel();
      foulCam?.cancel();
      scuffle?.cancel();
      varReview?.resetMatch();
      duels?.resetMatch();
      passCombo?.hide();
      playCuesHud?.hide();
      goalLine?.reset();
      matchStats?.reset();
      matchTracker?.reset();
      closingTension?.reset();
      crowdPlay?.reset();
      setPieceHud?.reset();
      highlightReel?.reset();
      goalClips?.reset();
      replay?.clearTapes?.();
      engine.setLocalVersus(null);
      document.body.classList.remove('local-versus');
      setOfflinePlay(false); // (the drills are measured on the plain game)
      engine.startMatch({ redSquad: squads.red, blueSquad: squads.blue, difficulty: 'normal', halfDurationSec: 900 });
      appMode = 'training';
      training.start(drill);
    };

    const restartTraining = (drill = training?.drill) => {
      if (!training || appMode !== 'training') return;
      if (engine?.paused) engine.togglePause(false);
      setPieceHud?.reset();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      training.restart(drill);
    };

    const exitTraining = () => {
      if (appMode !== 'training') return;
      training?.stop();
      if (engine?.paused) engine.togglePause(false);
      setPieceHud?.reset();
      playCuesHud?.hide();
      goalLine?.reset();
      passCombo?.hide();
      engine?.returnToDraft?.();
      audio?.stopAmbient?.();
      setEmptyStadium(false);
      world.setDaytime?.('night'); // (the menu's stadium by night again)
      matchHud.setTraining?.(false);
      matchHud.resetMatchUi();
      matchHud.hide();
      world.setDraftMode(true);
      menuMusic?.start();
      showStartMenu();
    };

    // ---------------------------------------------------------------------------------------------
    // POWROTY NA REYMONTA: the start menu's tile -> two scenario cards -> one free kick at 1:1 in added time
    // (game/comebackMode.js, ui/comebackHud.js). A full night at Reymonta: fans, referee, floodlights.
    // ---------------------------------------------------------------------------------------------
    const syncComebackMeta = () => {
      const progress = readComebackProgress();
      startScreen?.setComebackMeta?.({ done: COMEBACK_WIN_IDS.filter((id) => progress[id]?.done).length, total: COMEBACK_WIN_IDS.length });
    };

    // KARNY ŁYKI: what the match from the penalty says (game/penaltyStart.js onCue)
    const penaltyStartCue = (kind) => {
      const later = (text, ms, delay) => setTimeout(() => appMode === 'match' && penaltyStart && matchHud?.showToast(text, ms), delay);
      if (kind === 'start') {
        matchHud?.showToast(t('45′ · Rzut karny dla Wisły! Strzela Antoni Łyko'), 3200);
        later(t('Strzel karnego, a potem wygraj mecz'), 3000, 3300);
      } else if (kind === 'miss') {
        matchHud?.showToast(t('Nie ma gola! Łyko musi trafić: karny jeszcze raz'), 2400);
      } else if (kind === 'second_half') {
        later(t('Druga połowa: utrzymaj prowadzenie do końca'), 2600, 2400);
      } else if (kind === 'won') {
        world?.triggerCrowdExcitement?.(1.2);
        later(t('Wygrana jak 24 maja 1936! Akcja zaliczona'), 3600, 1800);
      } else if (kind === 'not_won') {
        later(t('Tym razem bez wygranej. 24 maja 1936 Wisła wygrała 1:0'), 3600, 1800);
      }
    };

    // OSTATNIA SZANSA: what the match's last minutes say (game/lateStart.js onCue)
    let lateStartFilm = false; // OSTATNIA SZANSA's opening film runs: the start cue waits for its end
    const lateStartCue = (kind) => {
      const later = (text, ms, delay) => setTimeout(() => appMode === 'match' && lateStart && matchHud?.showToast(text, ms), delay);
      if (kind === 'start' && lateStartFilm) return;
      if (kind === 'start') {
        matchHud?.showToast(t('88′ · 3:1, w Saragossie było 1:4. Piłka u Sarnata'), 3000);
        later(t('Strzel gola na 4:1, zanim sędzia skończy mecz!'), 3000, 3100);
      } else if (kind === 'scored') {
        world?.triggerCrowdExcitement?.(1.2);
        later(t('4:1! W dwumeczu 5:5: dogrywka'), 2600, 600);
      } else if (kind === 'extra_time') {
        world.stadium?.setBulbMinute?.(120);
        matchHud?.setClockText?.("120'");
        // the card: extra time went by without a goal, the penalties decide it (saragossaFilm2000.js SARAGOSSA_ET_2000;
        // the break before the shootout waits for it), the toast only without it
        const sc = getComebackScenario('saragossa');
        if (sc && comebackMatchFilm?.play(sc, lastMatchConfig, 'saragossa:et')) {
          // (the card said it: the shootout's own card right after it, no empty beat)
          comebackMatchFilm.onEnd = () => {
            if (engine?.phase === 'halftime' && engine._pendingShootout) engine.phaseTimer = Math.min(engine.phaseTimer, 0.4);
          };
        } else matchHud?.showToast(t('Dogrywka bez bramek. Rzuty karne!'), 3400);
      } else if (kind === 'won') {
        world?.triggerCrowdExcitement?.(1.2);
        later(t('Wisła w 2. rundzie, jak 28 września 2000! Akcja zaliczona'), 3800, 1800);
      } else if (kind === 'lost_pens') {
        later(t('Karne dla Królewskich. 28 września 2000 Wisła wygrała 4:3'), 3800, 1800);
      } else if (kind === 'out') {
        later(t('Koniec meczu przy 3:1. Wisła odpada, spróbuj jeszcze raz'), 3600, 1800);
      }
    };

    const openComebackPicker = (focusId = null) => {
      if (!comebackHud) return;
      audio?.unlock?.();
      startScreen?.hide();
      draftScreen?.hide();
      fortressScreen?.hide();
      onlineScreen?.hide();
      comebackHud.setPadInfo(engine?.getGamepadInfo?.());
      comebackHud.showPicker(readComebackProgress(), focusId);
      appMode = 'comeback_menu';
    };

    // the comeback's look: the rival club's kit / crest / name, a clear night, a full stadium
    const stageComebackNight = (sc) => {
      const club = getClub(sc.clubId);
      if (club) setOpponentClub(club);
      else clearOpponentClub();
      getLiveMinifigs()?.purgeUnused?.();
      releaseKitTextures(club ? [`${club.id}-`, 'wisla1979-', 'wisla1932-', 'wisla2000-'] : ['wisla1979-', 'wisla1932-', 'wisla2000-']);
      weatherShift.stop();
      setWeatherRules(sc.weather || 'clear');
      world.setDaytime?.(sc.daytime || 'night');
      world.setWeather?.(sc.weather || 'clear');
      weatherAmbience.start(sc.weather || 'clear');
      setEmptyStadium(false);
      // 1979: the old Reymonta (scene/oldReymonta.js), 1932: the park's timber ground (park1932.js) instead of today's stadium
      if (sc.venue) world.setVenue?.(sc.venue);
      world.stadium?.setBulbMinute?.(sc.venue === 'reymonta1979' ? Number.parseInt(sc.minute, 10) : null);
      setWinterPitch(sc.winter ? winterLayout((Math.random() * 0x7fffffff) | 0) : null); // ZIMOWA MURAWA (1979 on the snow)
      setFrozenPitch(Boolean(sc.frozen)); // MROŹNA MURAWA (2003, Biancocelesti)
      return club;
    };

    // ZIMOWA MURAWA (game/winterPitch.js): the snow and the ice, the ball's physics and the pitch's look together
    const setWinterPitch = (layout) => {
      setWinterSurface(layout);
      world.weather?.setWinterPitch?.(layout);
      world.stadium?.oldGround?.setWinter?.(Boolean(layout)); // (the old Reymonta: the grass inside the track too)
    };
    // MROŹNA MURAWA (game/winterPitch.js FROST_SURFACE): the frozen pitch's ball and boots, its look with it
    const setFrozenPitch = (on) => {
      setFrozenSurface(on);
      world.weather?.setFrozenPitch?.(on);
      world.stadium?.r98Ground?.setFrozen?.(on); // (the Reymonta of ~2000: the grass round the pitch too)
    };

    const resetComebackFx = () => {
      comebackShotCam?.reset();
      comebackChainCam?.reset();
      comebackFilm?.cancel();
      replay?.cancel();
      celebrations?.cancel();
      superShot?.resetMatch();
      smoczyca?.resetMatch();
      hyperShot?.resetMatch();
      rivalShot?.resetMatch();
      superTackle?.resetMatch();
      rainbowCam?.cancel();
      foulCam?.cancel();
      scuffle?.cancel();
      varReview?.resetMatch();
      duels?.resetMatch();
      passCombo?.hide();
      playCuesHud?.hide();
      goalLine?.reset();
      matchStats?.reset();
      matchTracker?.reset();
      closingTension?.reset();
      crowdPlay?.reset();
      setPieceHud?.reset();
      highlightReel?.reset();
      goalClips?.reset();
      replay?.clearTapes?.();
      matchHud?.hideGoalBanner?.();
      world?.stadium?.repairNets?.();
      comebackPendingResult = null;
      comebackResultWait = 0;
    };

    // MECZE Z KRONIKI: the whole interface in the look of the day while body.film-on / body.crt-on is set
    // (ui/retroTheme.js: the game's own CSS rewritten for the era; retroHud.css: the hand-tuned pieces)
    installRetroTheme();

    // 1979: a delicate old-TV look over the 3D view only (scanlines, the tube's dark edge, a faint flicker
    // and a slow rolling band; comeback.css .crt-1979), under the HUD; off again when the comeback ends
    const setRetroCrt = (on) => {
      let el = canvasContainer?.querySelector('.crt-1979');
      if (on && !el && canvasContainer) {
        el = document.createElement('div');
        el.className = 'crt-1979';
        el.setAttribute('aria-hidden', 'true');
        el.innerHTML = '<i class="crt-roll"></i>';
        canvasContainer.appendChild(el);
      }
      if (!on) el?.remove();
      document.body.classList.toggle('crt-on', Boolean(on));
      audio?.setEra?.(currentEra()); // (the sound of the day: retroEra.js, audio.js setEra)
    };

    // 1932: the picture as an old film reel (grain, flicker, scratches, dust, burns, the projector's crackle:
    // ui/oldFilm.js), the film before the match included; off with the old-TV look
    let oldFilm = null;
    const setOldFilm = (on) => {
      if (on && !oldFilm) oldFilm = new OldFilm({ container: canvasContainer, audio });
      oldFilm?.setOn(on);
      audio?.setEra?.(currentEra());
    };

    // 1979: Wisła in the kit of the day (red / red / white, the number and the white star), the crest as a portrait
    const retroRedSquad = (sc) => {
      const crest = `${import.meta.env.BASE_URL}assets/brand/wisla-crest.svg`;
      return (comebackRedSquad(roster, sc) || []).map((p) => ({ ...p, kit: wislaRetroKit(p.isGK, sc.era, crest, sc.kit || null), portraitRed: p.portraitRed || crest, portraitBlue: p.portraitBlue || crest, portraitGk: p.portraitGk || crest }));
    };

    // CAŁY MECZ: a won comeback's result card offers the whole match (comebackHud onFullMatch): Wisła (the
    // comeback's six) v its club from the first minute, in the comeback's kits, weather and light, at the
    // menu's level and half length, no pre-match intro (Malmö: the comeback's opening film with the kickoff's
    // captions, comebackFilm.js ComebackMatchFilm). Won once, the picker offers it too. MECZ Z 1979 (Malmö): on the old Reymonta at dusk in the
    // kits of the day, the murmur of the stands and the old-TV picture, the bulbs following the match clock;
    // no PA, no tension frame, no half-time board (no bench), and none of SMOCZYCA, Kuba's legend or
    // Kmiecik's own LEGENDA (superShot.noLegends, smoczyca.disabled), no VAR (varCore.disabled) and no
    // referee's foam at free kicks (setPieces.js reads the match era); the super shots stay.
    // endRetroMatch() puts today's stadium and the friendly's rival back (leaveMatch and every other start).
    const setRetroRules = (on) => {
      retroMatch = Boolean(on);
      if (superShot) superShot.noLegends = retroMatch;
      if (smoczyca) smoczyca.disabled = retroMatch;
      if (varReview?.core) varReview.core.disabled = retroMatch;
    };
    const endRetroMatch = () => {
      comebackMatchFilm?.cancel();
      penaltyStart?.dispose();
      penaltyStart = null;
      lateStart?.dispose();
      lateStart = null;
      matchHud?.setClockText?.(null);
      setWinterPitch(null);
      setFrozenPitch(false);
      if (!retroMatch && !comebackMatch) return;
      comebackMatch = null;
      victoryFilm.finish(false); // (the scene after the promotion: only after a comeback match)
      if (retroMatch) {
        setRetroRules(false);
        setRetroCrt(false);
        setOldFilm(false);
        audio?.setCrowdMode?.('doping');
        world.setVenue?.('stadium');
        world.stadium?.setBulbMinute?.(null);
      }
      clearOpponentClub();
    };
    // id: from the picker (a won comeback's CAŁY MECZ); none: the comeback just won (its result card's offer)
    // KARNY ŁYKI (penalty: the 1936 match's action): no walkout film, the match set to 45:00 and Łyko's penalty
    const startComebackMatch = (id = comeback?.scenario?.id, { penalty = false, late = false } = {}) => {
      const sc = id ? getComebackScenario(id) : null;
      if (!sc || (appMode !== 'comeback' && appMode !== 'comeback_menu')) return;
      const action = (penalty && hasPenaltyStart(sc)) || (late && hasLateStart(sc)); // (a match's own action: always open)
      if (appMode === 'comeback_menu' && !action && !wholeMatchOpen(sc, readComebackProgress())) return; // (locked until won; 1932, 1936: open)
      const retro = Boolean(sc.era); // 1979 (Malmö) or 1932 (Pasy)
      audio?.unlock?.();
      comebackHud?.hidePicker();
      menuMusic?.stop();
      // out of the comeback without the menu in between
      comeback?.stop();
      if (engine?.paused) engine.togglePause(false);
      resetComebackFx();
      comebackHud?.hide();
      matchHud.setComeback?.(null);
      matchHud.setClockText?.(null);
      engine?.returnToDraft?.();
      audio?.stopAmbient?.();
      const club = stageComebackNight(sc); // the rival's kits and crest, the comeback's weather and light (1979: the old ground)
      comebackMatch = sc.id;
      if (retro) {
        world.stadium?.setBulbMinute?.(null); // the bulbs follow the match clock
        setRetroRules(true);
        setRetroCrt(sc.era === 1979); // (the old-TV picture: 1979 only - nobody televised 1932)
        setOldFilm(sc.era === 1932); // (1932: an old film reel instead)
        audio?.setCrowdMode?.(sc.era === 2000 ? 'doping' : 'murmur'); // (2000: the stands' own songs)
      }
      const menu = draftScreen?.getSettings?.() || {};
      const redSquad = retro ? retroRedSquad(sc) : comebackRedSquad(roster, sc) || [];
      // OPASKA KAPITANA: the captain of the day (1932: Henryk Reyman), else the usual pick (captain.js)
      const capSlot = sc.captain ? redSquad.findIndex((p) => p?.slug === sc.captain) : -1;
      const config = {
        mode: 'friendly',
        retro: retro ? sc.era : null,
        comebackMatch: sc.id,
        versus: null,
        redSquad,
        blueSquad: (club?.squad || []).slice(0, 6),
        difficulty: comebackHud?.matchLevel || readMatchLevel(), // POZIOM MECZU: the picker's own, kept between visits
        halfDurationSec: menu.halfDurationSec || 120,
        // a second leg (2000, the whole match): both legs and the away goals decide, level -> penalties
        shootout: Boolean(sc.firstLeg && !late),
        firstLeg: sc.firstLeg && !late ? { ...sc.firstLeg } : null,
        captains: capSlot > 0 ? { red: capSlot, blue: null } : null,
        weather: sc.weather || 'clear',
        daytime: sc.daytime || 'night',
        penaltyStart: Boolean(penalty && hasPenaltyStart(sc)),
        lateStart: Boolean(late && hasLateStart(sc)),
      };
      lastMatchConfig = config;
      fortressRecorded = false;
      matchHud.setMatchContext(null);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      beginMatch(config);
      if (retro) world._kickoffSmoke = 'done'; // (no smoke flares along today's stand)
      if (config.penaltyStart) {
        penaltyStart = new PenaltyStart({ engine, scenario: sc, onCue: penaltyStartCue });
        penaltyStart.begin();
        return;
      }
      if (config.lateStart) {
        lateStart = new LateStart({ engine, scenario: sc, onCue: lateStartCue });
        // the story of that afternoon over the staged 88th minute first (saragossaFilm2000.js), then the cue
        lateStartFilm = true;
        lateStart.begin();
        world.stadium?.setBulbMinute?.(sc.lateStart?.minute || 88); // (the board on the colonnade and the HUD: 88')
        matchHud.setClockText?.(`${sc.lateStart?.minute || 88}'`);
        const film = Boolean(comebackMatchFilm?.play(sc, config, 'saragossa:late'));
        lateStartFilm = false;
        if (film) {
          comebackMatchFilm.onEnd = () => {
            if (appMode === 'match' && lateStart) lateStartCue('start');
          };
        } else lateStartCue('start');
        return;
      }
      // Malmö: the comeback's opening film first, with the kickoff's captions; 1932: the park's own film (the queue,
      // the trees, the fence, the walkout, Wisła's faces: parkFilm1932.js) (comebackFilm.js MATCH_FILMS)
      if (comebackMatchFilm?.play(sc, config)) return;
      const name = club?.short || club?.name || '';
      const toast = sc.id === 'awans26'
        ? t('8 maja 2026 · Wygraj z Bolesławem Głogów i wróć do Ekstraklasy!')
        : sc.id === 'lazio03'
        ? t('5 marca 2003, Puchar UEFA: Wisła – Biancocelesti na zamarzniętym boisku. W Rzymie 3:3, wtedy 1:2')
        : sc.id === 'tarcza79'
        ? t('14 stycznia 1979, Herbowa Tarcza Krakowa: Wisła – Pasy na śniegu. Wtedy było 5:0')
        : sc.id === 'saragossa'
        ? t('Puchar UEFA 2000 · W Saragossie 1:4 · Wtedy 4:1 i karne 4:3')
        : sc.id === 'blues36'
        ? t('24 maja 1936 · Wisła – Blues Londyn · Wtedy było 1:0')
        : sc.id === 'pasy32'
          ? t('12 czerwca 1932, I liga: Wisła – Pasy. Wtedy było 2:2')
          : retro
            ? t('Puchar Europy 1979: Wisła – Malmö, cały mecz')
            : t('Wisła – {club}, cały mecz', { club: name });
      matchHud?.showToast(toast, 3200);
    };

    const startComeback = (id) => {
      const sc = getComebackScenario(id);
      if (!comeback || !sc) return;
      if (hasPenaltyStart(sc)) return startComebackMatch(sc.id, { penalty: true }); // 1936: the match from the penalty
      if (hasLateStart(sc)) return startComebackMatch(sc.id, { late: true }); // 2000: the match from 88:00
      if (isMatchOnly(sc)) return startComebackMatch(sc.id); // 1932: no action, the match itself
      endRetroMatch();
      audio?.unlock?.();
      if (engine?.paused) engine.togglePause(false);
      comeback.stop();
      startScreen?.hide();
      draftScreen?.hide();
      fortressScreen?.hide();
      onlineScreen?.hide();
      comebackHud?.hidePicker();
      menuMusic?.stop();
      // 1979: no doping, no chants - the murmur of the old stands, and a roar on the goal (audio.js 'murmur')
      audio?.setCrowdMode?.(sc.era === 1979 ? 'murmur' : 'doping');
      audio?.startAmbient?.();
      setRetroCrt(sc.era === 1979);
      setOldFilm(false);
      stageComebackNight(sc);
      const redSquad = sc.era === 1979 ? retroRedSquad(sc) : comebackRedSquad(roster, sc);
      const opts = comebackMatchOptions(sc, redSquad, getClub(sc.clubId)?.squad || []);
      matchHud?.setMyTeam?.('red');
      matchHud.setMatchContext?.(null);
      matchHud.resetMatchUi();
      matchHud.setCameraMode(world.getCameraMode?.() || 'broadcast');
      matchHud.setGamepadStatus?.(engine?.getGamepadInfo?.());
      matchHud.setTraining?.(false);
      matchHud.setComeback?.({ minute: `${sc.minute}'` });
      matchHud.show();
      world.setDraftMode(false);
      world.spawnMatchTeams(opts.redSquad, opts.blueSquad);
      // no kickoff smoke flares along the stand: this is the 90th minute, not the start of the match
      // (world.js lights them on the first kick after a 1st-half kickoff; 'done' = already lit)
      world._kickoffSmoke = 'done';
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      resetComebackFx();
      engine.setLocalVersus(null);
      document.body.classList.remove('local-versus');
      setOfflinePlay(false); // (the comebacks were balanced on the plain game)
      engine.startMatch(opts);
      appMode = 'comeback';
      comebackHud?.setPadInfo(engine?.getGamepadInfo?.());
      comeback.start(sc.id);
    };

    // "Spróbuj jeszcze raz" (or the pause menu's restart): the same free kick, at once; the other
    // scenario: a new club in the kits, so the full start
    const restartComeback = (id = comeback?.scenario?.id) => {
      if (!comeback || appMode !== 'comeback') return;
      if (id !== comeback.scenario?.id) {
        startComeback(id);
        return;
      }
      if (engine?.paused) engine.togglePause(false);
      resetComebackFx();
      comebackHud?.clearResult();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      comeback.restart(id);
    };

    const exitComeback = ({ toPicker = false } = {}) => {
      if (appMode !== 'comeback') return;
      const lastId = comeback?.scenario?.id || null;
      comeback?.stop();
      if (engine?.paused) engine.togglePause(false);
      resetComebackFx();
      engine?.returnToDraft?.();
      audio?.stopAmbient?.();
      audio?.setCrowdMode?.('doping');
      setRetroCrt(false);
      setOldFilm(false);
      clearWeather();
      world.setVenue?.('stadium'); // (1979's old Reymonta)
      world.stadium?.setBulbMinute?.(null);
      clearOpponentClub();
      matchHud.setComeback?.(null);
      matchHud.resetMatchUi();
      matchHud.hide();
      world.setDraftMode(true);
      menuMusic?.start();
      if (toPicker) {
        appMode = 'comeback_menu';
        openComebackPicker(lastId);
      } else {
        showStartMenu();
      }
    };

    const openFriendlyDraft = () => {
      startScreen?.hide();
      fortressScreen?.hide();
      draftScreen.setFriendlyMode();
      clearOpponentClub();
      draftScreen.fortressBadge = fortressBadge();
      draftScreen.show();
      appMode = 'draft';
    };

    // ROZWAŁKA: its own squad pick first (four a side), then startMayhem (requestMatchStart, mode 'mayhem')
    const openMayhemDraft = () => {
      startScreen?.hide();
      fortressScreen?.hide();
      draftScreen.setMayhemMode();
      clearOpponentClub();
      draftScreen.fortressBadge = fortressBadge();
      draftScreen.show();
      appMode = 'draft';
    };

    // BLIND FUTBOL: the rules card (from the menu or the ?blind=1 link), its own squad pick, then startBlind
    const openBlindCard = () => {
      startScreen?.hide();
      appMode = 'menu';
      const pad = engine?.getGamepadInfo?.();
      showBlindStart(openBlindDraft, () => showStartMenu({ animate: true }), { pad: Boolean(pad?.connected), playStation: Boolean(pad?.isPlayStation) });
    };
    const openBlindDraft = () => {
      blindComm?.preload(); // (the speech is a long file: fetched while the sides are picked)
      startScreen?.hide();
      fortressScreen?.hide();
      draftScreen.setBlindMode();
      clearOpponentClub();
      draftScreen.show();
      appMode = 'draft';
    };

    const showFortress = (view = 'hub', opts = {}) => {
      fortressRun.ensureRun();
      const club = fortressRun.currentClub();
      if (club) setOpponentClub(club);
      startScreen?.hide();
      draftScreen.hide();
      fortressScreen.setMuted(Boolean(audio?.muted));
      fortressScreen.show(view, opts);
      appMode = 'fortress';
    };

    const exitFortressToFriendly = () => {
      showStartMenu({ animate: true });
    };

    const fortressDraftMode = () => {
      const club = fortressRun.currentClub();
      if (!club) return null;
      draftScreen.setFortressMode({ club, matchNo: fortressRun.index + 1, total: FORTRESS_LENGTH });
      setOpponentClub(club);
      return club;
    };

    const playFortressMatch = () => {
      if (!fortressDraftMode()) return;
      const { red } = draftScreen.squads;
      if (red.filter(Boolean).length < 6) {
        editFortressSquad();
        return;
      }
      startMatchWithConfig({ ...draftScreen.getSettings(), mode: 'fortress', redSquad: red.slice(0, 6) });
    };

    const editFortressSquad = () => {
      if (!fortressDraftMode()) return;
      fortressScreen.hide();
      draftScreen.show();
      appMode = 'draft';
    };

    const handleFortressAction = (action) => {
      if (fortressFinale) return;
      const cfg = lastMatchConfig;
      if (action === 'next') {
        if (fortressRun.run?.status === 'won') {
          appMode = 'fortress_finale';
          fortressFinale = new FortressFinale(audio, leaveMatch, () => {
            showFortress('triumph');
            menuMusic?.start();
          });
          return;
        }
        leaveMatch();
        menuMusic?.start();
        showFortress('hub', { highlight: { index: (cfg?.fortress?.matchIndex ?? fortressRun.index - 1), kind: 'win' } });
      } else if (action === 'retry') {
        leaveMatch();
        menuMusic?.start();
        fortressRun.newRun();
        showFortress('hub');
      } else if (action === 'forfeit') {
        if (onlineMatchActive) leaveOnlineMatch({ toHub: true }); // online: the walkover (the pause menu asked)
        else forfeitFortressMatch();
      } else if (action === 'menu') {
        leaveMatch();
        menuMusic?.start();
        exitFortressToFriendly();
      }
    };

    const handleReturnToDraft = () => {
      if (appMode === 'training') {
        exitTraining();
        return;
      }
      if (appMode === 'comeback') {
        exitComeback({ toPicker: true }); // the pause menu's "Wyjdź z wyzwania": back to the two cards
        return;
      }
      if (onlineMatchActive) {
        leaveOnlineMatch({ toHub: true });
        return;
      }
      if (retroMatch || comebackMatch || lastMatchConfig?.amp) {
        // (a comeback's whole match and AMP FUTBOL have no draft behind them: the start menu)
        leaveMatch();
        menuMusic?.start();
        showStartMenu({ animate: true });
        return;
      }
      // Twierdza: leaving a match in progress is a defeat (the HUD asks first); after full time -> ladder
      if (lastMatchConfig?.mode === 'fortress' && appMode === 'match') {
        const finished = fortressRecorded;
        if (!finished) {
          forfeitFortressMatch();
          return;
        }
        leaveMatch();
        menuMusic?.start();
        if (finished && fortressRun.run?.status === 'won') showFortress('triumph');
        else showFortress('hub');
        return;
      }
      replay?.cancel();
      celebrations?.cancel();
      superShot?.cancel();
      smoczyca?.cancel();
      mayhemIntro?.cancel();
      blindIntro?.cancel();
      hyperShot?.cancel();
      rivalShot?.cancel();
      superTackle?.cancel();
      rainbowCam?.cancel();
      foulCam?.cancel();
      scuffle?.cancel();
      varReview?.resetMatch();
      duels?.resetMatch();
      onlineVar?.cancel();
      passCombo?.hide();
      playCuesHud?.hide();
      goalLine?.reset();
      setPieceHud?.reset();
      halftimeBoard?.hide();
      highlightReel?.reset();
      goalClips?.reset();
      replay?.clearTapes?.(); // (the last match's goals)
      matchHud?.clearSavedClips?.();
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

    // Wiślacki mecz: pause menu / full time -> straight to the main menu (Twierdza, online and training
    // keep their own exits, handleReturnToDraft)
    const handleReturnToMenu = () => {
      if (appMode === 'comeback') {
        exitComeback();
        return;
      }
      if (appMode === 'training' || onlineMatchActive || lastMatchConfig?.mode === 'fortress') {
        handleReturnToDraft();
        return;
      }
      leaveMatch();
      menuMusic?.start();
      showStartMenu({ animate: true });
    };

    // ZMIANY W PRZERWIE: the engine holds the 2nd half (game/halftimeSubs.js) while each human team
    // changes its six on the board (ui/halftimeBoard.js); the bench is the whole Wisła roster
    halftimeBoard = new HalftimeBoard({
      onDone: (lineups) => {
        if (!engine) return;
        for (const team of ['red', 'blue']) {
          if (!lineups[team]) continue;
          const slots = engine.applyLineup(team, lineups[team]);
          for (const slot of slots) {
            const man = engine.players.find((p) => p.id === `${team}_${slot}`);
            if (man) world.replacePlayer(team, slot, man.data);
          }
          if (slots.length) halftimeChanged = true;
        }
        matchHud?.resetPlayerCard?.();
        engine.finishHalftimeBoard();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      },
    });
    const openHalftimeBoard = () => {
      const cfg = lastMatchConfig;
      // (BLIND FUTBOL: the squad is picked before the match; no changes at the break)
      if (!engine || !cfg || cfg.blind || appMode !== 'match' || halftimeBoard.isOpen) {
        engine?.finishHalftimeBoard?.();
        return;
      }
      const versus = cfg.versus && cfg.versus.red?.length && cfg.versus.blue?.length ? cfg.versus : null;
      const lineups = { red: [], blue: [] };
      const locked = { red: [], blue: [] };
      for (const p of engine.players) {
        lineups[p.team][p.slotIndex] = p.data;
        locked[p.team][p.slotIndex] = Boolean(p.sentOff);
      }
      // the men on the pitch keep their own data objects (the board and the engine compare by reference);
      // Twierdza: a man from the bench wears the kit the six wear in this match (kitVariant)
      const onPitch = new Map(engine.players.map((p) => [getPlayerKey(p.data), p.data]));
      const kit = cfg.mode === 'fortress' ? cfg.fortress?.club?.wislaKit : null;
      const pool = roster.map((p) => onPitch.get(getPlayerKey(p)) || (kit ? { ...p, kitVariant: kit } : p));
      const teams = versus
        ? [
            { team: 'red', name: TEAM_NAMES.red.full, devices: versus.red },
            { team: 'blue', name: TEAM_NAMES.blue.full, devices: versus.blue },
          ]
        : [{ team: 'red', name: TEAM_NAMES.red.full, devices: null, keyboard: true }];
      halftimeBoard.show({
        teams,
        lineups,
        locked,
        pool,
        names: { red: TEAM_NAMES.red.full, blue: TEAM_NAMES.blue.full },
        score: { ...engine.score },
        info: (team, man) => matchStats?.lineFor?.(man, team) || null,
        gkManifest,
      });
    };

    // MECZ WE DWÓCH: before a two-player friendly each pad / phone picks its side (WYBÓR STRON)
    const sideSelect = new SideSelect({
      onDone: (devices) => {
        appMode = 'draft';
        const cfg = pendingVersusConfig;
        pendingVersusConfig = null;
        if (cfg?.mode === 'mayhem') startMayhem({ ...cfg, versus: devices }); // ROZWAŁKA WE DWÓCH
        else if (cfg) startMatchWithConfig({ ...cfg, versus: devices });
      },
      onCancel: () => {
        appMode = 'draft';
        pendingVersusConfig = null;
      },
    });
    let pendingVersusConfig = null;
    function requestMatchStart(config) {
      if (config?.mode === 'blind') {
        startBlind(config);
        return;
      }
      if (config?.mode === 'mayhem' && !(config.players > 1)) {
        startMayhem(config);
        return;
      }
      // (two players, Rozwałka too: each pad / phone picks its side first)
      if (config?.players > 1 && config.mode !== 'fortress') {
        pendingVersusConfig = config;
        appMode = 'side_select'; // the overlay reads every pad itself; the menus stay quiet meanwhile
        sideSelect.show({ players: config.players, mayhem: config.mode === 'mayhem' });
        return;
      }
      startMatchWithConfig(config);
    }

    // Live 3D minifigs instead of the portrait photos (draft, HUD, goal pop-up); null = photos stay
    initLiveMinifigs({ factory: world.playerFactory, audio, ballModel: world.ballVisual?.ballModel });

    draftScreen = new DraftScreen(draftLayer, {
      roster,
      gkManifest,
      pickAutoSquads,
      onStartMatch: requestMatchStart,
      onToggleMute: onSoundButton,
      onOpenFortress: () => showFortress('hub'),
      onFortressBack: () => showFortress('hub'),
      onBackToMenu: () => showStartMenu({ animate: true }),
      muted: Boolean(audio?.muted),
    });
    draftScreen.hide();

    fortressRun = new FortressRun();
    draftScreen.fortressBadge = fortressBadge();
    if (draftScreen.fortressBadge) draftScreen.render();

    let syncUltra;
    const toggleUltra = () => {
      const on = world.postfx.setUltra2(!world.postfx.ultra2);
      syncUltra?.(on);
      return on;
    };
    startScreen = new StartScreen(document.getElementById('ui-root') || document.body, {
      ultra2: world.postfx.canUltra2
        ? { enabled: () => world.postfx.ultra2, toggle: toggleUltra, brand: world.postfx.ultra2Brand }
        : null,
      onFriendly: openFriendlyDraft,
      onFortress: () => showFortress('hub'),
      onTraining: () => startTraining(),
      onMayhem: () => openMayhemDraft(),
      onBlind: () => openBlindCard(),
      onAmp: () => startAmp(),
      onComeback: () => openComebackPicker(),
      // STREFA: a phone that was in the Strefa this evening goes back there (net/venueDevice.js savedStrefa)
      onOnline: () => {
        const strefa = savedStrefa();
        openOnlineHub(strefa ? { venueToken: strefa } : {});
      },
      onAchievements: () => openAchievements(),
      onToggleMute: onSoundButton,
      muted: Boolean(audio?.muted),
      fortressBadge: fortressBadge(),
      fortressRecord: fortressRun.best || 0,
      // the menu's big live minifig: Ángel Rodado in the red kit
      heroPlayer: roster.find((p) => p.slug === 'rodado') || roster.find((p) => String(p.num) === '9') || null,
    });
    cardsScreen = new CardsScreen(document.getElementById('ui-root') || document.body, {
      onBack: () => showStartMenu({ animate: true }),
    });
    fortressScreen = new FortressScreen(document.getElementById('ui-root') || document.body, {
      run: fortressRun,
      onPlay: playFortressMatch,
      onEditSquad: editFortressSquad,
      onExit: exitFortressToFriendly,
      onRetry: () => {
        fortressRun.newRun();
        showFortress('hub');
      },
      onAbandon: () => {
        fortressRun.abandon();
        exitFortressToFriendly();
      },
      onToggleMute: onSoundButton,
      muted: Boolean(audio?.muted),
      getSettings: () => draftScreen.getSettings(),
    });

    matchHud = new MatchHud(hudLayer, {
      gkManifest,
      getScreenBasis: () => world?.getMapBasis?.(), // minimap: the pitch as the stands see it
      onToggleMute: onSoundButton,
      onCycleCamera: cycleCamera,
      onTactic: () => engine?.input?.pressTactic?.(),
      onTogglePause: togglePause,
      onResume: () => {
        if (onlineMatchActive) {
          onlineMenuOpen = false;
          return;
        }
        if (engine?.getState?.()?.paused) {
          engine.togglePause();
        }
      },
      onRematch: handleRematch,
      onReturnToDraft: handleReturnToDraft,
      onReturnToMenu: handleReturnToMenu,
      // KLIP GOLA: the minute of a goal with a clip shares it (offline only); a goal whose replay was skipped
      // or never shown plays it again from its tape first (recorded), then the clip is saved / ready to share
      hasGoalClip: (index) =>
        !onlineMatchActive && Boolean(goalClips?.clipFor(index) || (goalClips?.supported && replay?.hasTape(index))),
      onShareGoalClip: (index) => {
        const told = (how) => {
          if (how === 'downloaded') matchHud?.markClipSaved(index); // the tick + "zapisany w folderze Pobrane" on the card
          else if (how === 'none') matchHud?.showToast(t('Ten klip nie jest dostępny'), 2000);
        };
        if (goalClips?.clipFor(index) || !replay?.hasTape(index)) {
          goalClips?.share(index).then(told);
          return;
        }
        matchHud?.setClipStudio(true);
        const started = replay.playTape(index, (completed) => {
          matchHud?.setClipStudio(false);
          const clip = completed ? goalClips?.clipFor(index) : null;
          if (!clip) {
            if (completed) matchHud?.showToast(t('Ten klip nie jest dostępny'), 2000);
            return;
          }
          clip.ready.then((blob) => {
            if (!blob) matchHud?.showToast(t('Ten klip nie jest dostępny'), 2000);
            // a phone's share sheet needs a fresh tap: the minute shares it now
            else if (clipSharesFile()) matchHud?.showToast(t('Klip gotowy: dotknij minuty, żeby go udostępnić'), 2600);
            else goalClips.share(index).then(told);
          });
        });
        if (!started) {
          matchHud?.setClipStudio(false);
          matchHud?.showToast(t('Ten klip nie jest dostępny'), 2000);
        }
      },
      getHighlightReel: () => {
        if (onlineMatchActive || !highlightReel) return null;
        if (highlightReel.active) return { busy: true };
        if (highlightReel.blob) return { ready: true };
        return highlightReel.available() ? { ready: false } : null;
      },
      onHighlightReel: () => {
        if (!highlightReel || onlineMatchActive || highlightReel.active) return;
        if (highlightReel.blob) {
          highlightReel.share().then((how) => {
            if (how === 'downloaded') matchHud?.showSavedNote(t('Skrót meczu zapisany w folderze Pobrane'));
            else if (how === 'none') matchHud?.showToast(t('Skrót meczu nie jest dostępny'), 2000);
          });
          return;
        }
        matchHud?.setClipStudio(true);
        const started = highlightReel.start((blob, { aborted }) => {
          matchHud?.setClipStudio(false);
          matchHud?.refreshHighlightReel?.();
          if (aborted) {
            matchHud?.showToast(t('Skrót meczu przerwany'), 1800);
            return;
          }
          if (!blob) {
            matchHud?.showToast(t('Skrót meczu nie jest dostępny'), 2000);
            return;
          }
          // a phone's share sheet needs a fresh tap: the button shares it now
          if (clipSharesFile()) matchHud?.showToast(t('Skrót gotowy: dotknij przycisku, żeby go udostępnić'), 2600);
          else
            highlightReel.share().then((how) => {
              if (how === 'downloaded') matchHud?.showSavedNote(t('Skrót meczu zapisany w folderze Pobrane'));
            });
        });
        if (!started) {
          matchHud?.setClipStudio(false);
          matchHud?.showToast(t('Skrót meczu nie jest dostępny'), 2000);
        }
      },
      getMatchSummary: (state) => {
        const sum = onlineMatchActive ? onlineSummary : matchStats?.getSummary(state) ?? null;
        // + the shot map / pass runs / the player of the match's title (a copy: the server's summary stays as sent)
        return sum && matchTracker ? { ...sum, analysis: matchTracker.getAnalysis(sum) } : sum;
      },
      onFortressAction: (action) => handleFortressAction(action),
    });
    matchHud.resolvePlayerData = (data) => legendDataFor(world, data);

    // MAPA STRZAŁÓW + KOŃCÓWKA NA STYKU (client only: they read the match, never write to it)
    matchTracker = new MatchTracker();
    closingTension = new ClosingTension({
      audio,
      hud: matchHud,
      getCamera: () => world?.cameraController,
      onBeat: (box) => tensionPulse(box, (o) => engine?.rumble?.(o)),
      lowEnd: isLowEnd(),
    });
    crowdPlay = new CrowdPlay({
      audio,
      onPlay: (play) => world?.setCrowdPlay?.(play),
      enabled: new URLSearchParams(location.search).get('trybuny') !== '0',
    });
    syncTensionToggle = matchHud.addPauseToggle({
      action: 'toggle-tension',
      iconName: 'clock',
      label: t('Końcówka na styku'),
      onToggle: () => syncTensionToggle(closingTension.setEnabled(!closingTension.enabled)),
    });
    syncTensionToggle(closingTension.enabled);
    const onPhotoKey = (event) => {
      if (event.code !== 'F8' || event.repeat || !world?.postfx.ultra2) return;
      if (!['match', 'online_match', 'training', 'comeback'].includes(appMode)) return;
      event.preventDefault();
      world.saveUltraPhoto();
    };
    if (world.postfx.canUltra2) {
      syncUltra = matchHud.addPauseToggle({
        action: 'toggle-ultra2',
        iconName: 'camera',
        label: `Ultra 2.0 · ${world.postfx.ultra2Brand}`,
        onToggle: toggleUltra,
      });
      syncUltra(world.postfx.ultra2);
      window.addEventListener('keydown', onPhotoKey);
    }

    // Phone / tablet: floating joystick + action buttons feeding the same InputController
    touchControls = new TouchControls({
      input: engine.input,
      onPause: togglePause,
      onCamera: cycleCamera,
      // goal sequence: cieszynka pick (S / D / A on the touch buttons). The cieszynka, the replay and the VAR
      // review carry their own POMIŃ button (the cieszynka and the replay also skip on a tap anywhere, above
      // the touch layer), so the touch buttons step aside instead of showing a second POMIŃ under it
      getSequence: () => {
        // replay: no buttons while it plays and under the closing wipe; the 'reveal' tail is live play
        const duelSeq = duels?.touchSequence || onlineDuels?.touchSequence; // SAM NA SAM picks / RATUNEK NA LINII
        if (duelSeq) return duelSeq;
        // POWROTY: Malmö's chain of passes (PODANIE: each pass, the feint at the keeper); the shot QTEs: Jeremy's
        // lob, the cut-back's volley (STRZAŁ + the stick)
        if (appMode === 'comeback' && comeback?.qteOn) return comeback.lob?.phase === 'chain' ? 'chain' : 'lob';
        if (scuffle?.choosing || onlineScuffle?.choosing) return 'scuffle'; // ZWARCIE: PODANIE = USPOKÓJ, STRZAŁ = ODEPCHNIJ
        if (varReview?.skippable || onlineVar?.skippable) return 'wait'; // VAR review: its own POMIŃ
        if (world?.fanCam?.active) return 'wait'; // KAMERA KIBICA (half-time shot of the scoreboard)
        const rp = replay?.phase;
        if (rp === 'in' || rp === 'play' || rp === 'out') return 'wait';
        const c = celebrations?.getStatus?.();
        if (!c?.active) return null;
        return c.choosing ? 'pick' : 'wait';
      },
    });

    // Goal celebrations: scorer close-up, S / D / A (pad A / B / X, touch prompt) picks, skippable
    celebrations = new GoalCelebrations({ world, engine, onSkip: () => matchHud?.hideGoalBanner?.() });

    // KAMERA KIBICA: offline the half-time pause waits for its long version (fanCam.js); online the
    // server keeps its 2.5 s and the board shot stays short
    if (world?.fanCam) {
      world.fanCam.hooks = {
        extended: () => appMode === 'match' && engine.phase === 'halftime' && engine.half === 1,
        hold: (sec) => engine.holdHalftime(sec),
        release: (sec) => engine.releaseHalftime(sec),
        input: engine.input,
      };
    }

    intro = new IntroCinematic({ world, audio, roster });
    // A LINK FROM BRICKET (miejsca.html, ?kibic=...): the fan put together there waves from its seat in the intro
    const fanLink = new URLSearchParams(window.location.search).get('kibic');
    if (fanLink) {
      import('./scene/introGuest.js')
        .then(({ IntroGuest }) => IntroGuest.load(fanLink))
        .then((guest) => {
          intro.guest = guest;
        })
        .catch((err) => console.warn('[Intro] fan from the link unavailable:', err));
    }
    // Capo with a megaphone on the Młyn nest (rides on the stadium clock + goal banner)
    capoFan = attachCapo(world, { engine });
    referee = attachReferee({ world, roster });
    // KLOCKOWA PIANKA SĘDZIEGO (scene/refSpray.js): the can's hiss on the Efekty slider
    world.onRefSpray = (part) => audio?.playSpray?.(part);
    // the coaches in the technical areas (bald Mariusz Jop for Wisła; reactions to the match events)
    attachCoach({ world, roster });
    // the assistant referees with their chequered flags on both touchlines (visual only)
    attachAssistantReferees({ world, roster });
    // KLOCKOWY MEDYK (scene/pitchMedic.js): the physio with the freeze spray after a card foul / a popped limb;
    // his spray: the frosty hiss (Efekty slider) and the limb back in its socket (foulCam.snapBack)
    attachPitchMedic({ world, roster });
    world.onMedicSpray = (victimId, reason) => {
      if (reason !== 'clear') audio?.playMedicSpray?.();
      foulCam?.snapBack?.(victimId);
    };
    // the fourth official's board with the added minutes, raised when stoppage time starts (visual only)
    attachStoppageBoard({ world });

    superShot = new SuperShot({ engine, world, audio, onToast: (text, ms) => matchHud?.showToast(text, ms) });
    // KUBA (game/kubaRun.js): his film waits while another one (or the replay / the celebration) is on
    superShot.kubaBusy = () =>
      Boolean(hyperShot?.active || rivalShot?.active || superTackle?.active || foulCam?.active || smoczyca?.active || replay?.active || celebrations?.getStatus?.()?.active || duels?.active || scuffle?.active || varReview?.active);
    hyperShot = new HyperShot({
      engine,
      world,
      audio,
      isBusy: () => Boolean(superShot?.active || rivalShot?.active || superTackle?.active || foulCam?.active),
      // the hiper strzał needs (and spends) the super shot's stars: one charge, two ways to use it
      hasCharge: () => Boolean(superShot?.hasCharge?.()),
      spendCharge: () => superShot?.spendCharge?.(),
    });
    // Goal replay after the celebration (hiper shot and super free kick goals — ours and the rival's — get their
    // own re-posed replays; other super shot goals none: their cinematic is the replay)
    goalClips = new GoalClips({ canvas: world.renderer.domElement, audio, engine });
    replay = new GoalReplay({
      world,
      engine,
      celebrations,
      hudRoot: hudLayer,
      hyperShot,
      superShot,
      fkShots: () => [superShot, rivalShot],
      isBusy: () => Boolean(smoczyca?.active || superShot?.active || hyperShot?.active || rivalShot?.active || superTackle?.active),
      onStart: () => matchHud?.hideGoalBanner?.(),
    });
    highlightReel = new HighlightReel({ clips: goalClips, replay, engine });
    // TRENING: the drill, its brick targets in the goal mouth and its overlay
    trainingHud = new TrainingHud(document.body, {
      onDrill: (d) => restartTraining(d),
      onAgain: () => restartTraining(),
      onMenu: () => exitTraining(),
    });
    // POWROTY NA REYMONTA: the scenario picker / cards and the mode on the match engine
    comebackHud = new ComebackHud(document.body, {
      onPick: (id) => startComeback(id),
      onPickFull: (id) => startComebackMatch(id),
      onBack: () => {
        comebackHud?.hide();
        showStartMenu();
      },
      onAgain: () => restartComeback(),
      onOther: () => restartComeback(otherComebackScenario(comeback?.scenario?.id).id),
      onMenu: () => exitComeback(),
      onSkipIntro: () => (comebackMatchFilm?.active ? comebackMatchFilm.skip() : comeback?.skipIntro()),
      onFullMatch: () => startComebackMatch(),
    });
    comeback = new ComebackMode({
      engine,
      world,
      hud: comebackHud,
      onResult: (res) => {
        comebackPendingResult = res;
        comebackResultWait = 0;
        syncComebackMeta();
      },
    });
    syncComebackMeta();
    comebackShotCam = new ComebackShotCam({ world, isBusy: () => Boolean(celebrations?.getStatus?.()?.active || replay?.active) });
    comebackChainCam = new ComebackChainCam({ world, isBusy: () => Boolean(celebrations?.getStatus?.()?.active || replay?.active) });
    comebackFilm = new ComebackFilm({ world, hud: comebackHud });
    comebackMatchFilm = new ComebackMatchFilm({ engine, world, hud: comebackHud, roster });
    mayhemHud = new MayhemHud();
    blindFx = new BlindFootballFx(world);
    blindAudio = new BlindAudio(audio, world);
    blindComm = new BlindCommentary(audio);
    blindView = new BlindView({ world, onToggle: (mode) => matchHud?.showToast(mode === 'blind' ? t('Tryb opaski: słyszysz, nie widzisz') : t('Opaska zdjęta'), 1600) });
    mayhemFx = new MayhemFx(world, { getSfx: () => smoczyca?.sfx || superShot?.sfx || null });
    // the mode's sounds: the match's own samples (game/audio.js), pitched to the event
    mayhemFx.onSound = (kind, k = 0.6, big = false) => {
      if (kind === 'glass') audio?.playShieldThud?.(Math.min(1, 0.35 + k / 40));
      else if (kind === 'wall') {
        audio?.playBrickCrunch?.(0.6 + 0.4 * k);
        if (big) audio?.playShotImpact?.(1);
      } else if (kind === 'wall_thud') audio?.playShieldThud?.(0.5);
      else if (kind === 'rebuild') audio?.playGateChime?.(2);
      else if (kind === 'pickup') {
        if (k === 'moon') audio?.playMoonChime?.(); // KSIĘŻYCOWA KLATKA: a soft, spacey shimmer
        else audio?.playPerfectChime?.();
      } else if (kind === 'moon_end') audio?.playMoonChime?.(true);
      else if (kind === 'crate_land') audio?.playConeKnock?.(true);
      else if (kind === 'land') audio?.playShotImpact?.(1);
      else if (kind === 'knock') audio?.playBrickCrunch?.(0.7);
      else if (kind === 'mystery_bad') audio?.playBoing?.(0.9); // SKRZYNKA „?”: a bad one
      else if (kind === 'lights_out') audio?.playFloodlightClunk?.(false, 1);
      else if (kind === 'super') audio?.playShotImpact?.(1);
      else if (kind === 'fire') {
        audio?.playScorch?.(); // the turf burns (scorch.mp3)
        audio?.playOoh?.({ delay: 0.15, volume: 0.6 });
      }
      else if (kind === 'rumble') audio?.playThunder?.(false);
      else if (kind === 'shield') audio?.playForceField?.(big);
      else if (kind === 'magnet') audio?.playMagnetClack?.();
      else if (kind === 'crack') audio?.playGlassCrack?.(k); // the cage's glass cracks
      else if (kind === 'xball_drop') audio?.playDiveWhoosh?.(); // DWIE PIŁKI: the second ball falls from the roof...
      else if (kind === 'xball_land') audio?.playShotImpact?.(0.55);
      else if (kind === 'xball_kick') audio?.playKick?.(Math.min(1, k)); // ...is struck...
      else if (kind === 'xball_gone') audio?.playBrickCrunch?.(0.45); // ...and burns out
      else if (kind === 'swap') {
        audio?.playGateChime?.(2); // ZAMIANA MURÓW
        audio?.playBrickCrunch?.(0.8);
      } else if (kind === 'rubble') audio?.playBrickCrunch?.(0.4); // GRUZ: a heap lands...
      else if (kind === 'rubble_hit') audio?.playConeKnock?.(k > 0.6); // ...the ball kicks up off it
      else if (kind === 'boing') audio?.playBoing?.(k); // KAUCZUK
      else if (kind === 'tick') audio?.playBombTick?.(k); // TYKAJĄCA PIŁKA...
      else if (kind === 'blast') {
        audio?.playBlast?.(); // ...goes off
        audio?.playBrickCrunch?.(1);
        audio?.playOoh?.({ delay: 0.2, volume: 0.7 });
      } else if (kind === 'clone') audio?.playForceField?.(false); // KLON
      else if (kind === 'clone_end') audio?.playForceField?.(true);
      else if (kind === 'quake') audio?.playQuake?.(k);
      else if (kind === 'jolt') audio?.playShotImpact?.(0.8);
      else if (kind === 'tornado') return audio?.playWhirlwind?.(k) || null;
      else if (kind === 'fling') audio?.playDiveWhoosh?.();
      else if (kind === 'finale') {
        audio?.playFloodlightClunk?.(false, 0.9); // the floodlights go out
        audio?.playThunder?.(false);
        audio?.playOoh?.({ delay: 0.2, volume: 0.6 });
      } else if (kind === 'thunder') {
        audio?.playThunderStrike?.(); // (thunder.mp3; the synth's crack until it is in)
        audio?.playOoh?.({ delay: 0.25, volume: 0.7 });
      }
    };
    training = new TrainingMode({
      engine,
      world,
      targets: new TrainingTargets(world.matchGroup || world.scene),
      hud: trainingHud,
      audio, // Król Poprzeczki: the gong of a crossbar hit
      onFinish: (res) => presenceEvent('tr', { dr: res?.drill, pt: res?.points }), // status page
    });
    // Blue's super shot (shares the red one's fx / audio / title HUD): never during a red super / hiper
    // shot, a replay or a celebration (set pieces are checked on the engine)
    rivalShot = new RivalSuperShot({
      engine,
      world,
      audio,
      superShot,
      isBusy: () => Boolean(superShot?.active || hyperShot?.active || superTackle?.active || foulCam?.active || replay?.active || celebrations?.active),
      onToast: (text, ms) => matchHud?.showToast(text, ms),
    });
    // Red's SUPER ODBIÓR (attack charges defense: 3 shields -> clean slow-mo steal + counter boost)
    superTackle = new SuperTackle({
      engine,
      world,
      audio,
      isBusy: () => Boolean(superShot?.active || hyperShot?.active || rivalShot?.active || foulCam?.active || replay?.active || celebrations?.active),
      onToast: (text, ms) => matchHud?.showToast(text, ms),
    });
    rainbowCam = new RainbowCam({
      engine,
      world,
      isBusy: () => Boolean(superShot?.active || hyperShot?.active || rivalShot?.active || superTackle?.active || foulCam?.active || replay?.active || celebrations?.active),
      onToast: (text, ms) => matchHud?.showToast(text, ms),
    });
    foulCam = new FoulCam({
      engine,
      world,
      audio,
      isBusy: () => Boolean(superShot?.active || hyperShot?.active || rivalShot?.active || superTackle?.active || replay?.active || celebrations?.active),
    });
    // KLOCKOWY MEDYK: a popped limb waits on the turf for the physio when he comes (scene/pitchMedic.js)
    foulCam.onLimbsOff = (info) => Boolean(world?.pitchMedic?.summon?.(info));
    // ZWARCIE after a hard foul: waits for the close-up, holds the restart; ODEPCHNIJ pays a SUPER ODBIÓR shield
    scuffle = new Scuffle({
      engine,
      world,
      audio,
      isBusy: () => Boolean(foulCam?.active || superShot?.active || hyperShot?.active || rivalShot?.active || superTackle?.active || replay?.active),
      onShield: () => superTackle?.awardShield?.('scuffle'),
      onToast: (text, ms) => matchHud?.showToast(text, ms),
    });
    // KLOCKOWY VAR: holds the penalty, the referee goes to the monitor, the call (after the foul close-up)
    varReview = new VarReview({
      world,
      engine,
      audio,
      isBusy: () => Boolean(foulCam?.active || superShot?.active || hyperShot?.active || rivalShot?.active || superTackle?.active || replay?.active),
    });
    passCombo = new PassCombo({ audio });
    fieldCalls = new FieldCalls({ audio, bubble: (text, id, team) => world.brickFx?.call?.(text, id, team) });
    playCuesHud = new PlayCuesHud();
    goalLine = new GoalLineHud({ audio, getStadium: () => world?.stadium || null });
    playCuesHud.getCameraMode = () => world?.getCameraMode?.() || null; // the RETRO wink (top-down camera)
    playCuesHud.getCameraController = () => world?.cameraController || null; // arrows to team-mates out of frame
    // SAM NA SAM + RATUNEK NA LINII: never during another sequence (the engine side checks set pieces / locks)
    duels = new Duels({
      engine,
      world,
      audio,
      isBusy: () =>
        Boolean(
          superShot?.active || hyperShot?.active || rivalShot?.active || superTackle?.active || foulCam?.active ||
            replay?.active || celebrations?.active || scuffle?.active || varReview?.active || rainbowCam?.active
        ),
      onToast: (text, ms) => matchHud?.showToast(text, ms),
    });
    // SMOCZYCA (offline only: ticked in the offline branch of the loop): once a match, never during another sequence
    smoczyca = new Smoczyca({
      engine,
      world,
      audio,
      superShot,
      container: hudLayer,
      getReferee: () => referee?.referee || null,
      isBusy: () =>
        Boolean(
          superShot?.active || hyperShot?.active || rivalShot?.active || superTackle?.active || foulCam?.active ||
            replay?.active || celebrations?.active || scuffle?.active || varReview?.active || rainbowCam?.active ||
            duels?.active || setPieceHud?.active
        ),
    });
    blindIntro = new BlindIntro({ engine, world, fx: blindFx, audio, voice: blindComm, roster, container: hudLayer });
    mayhemIntro = new MayhemIntro({
      engine,
      world,
      audio,
      getSfx: () => smoczyca?.sfx || superShot?.sfx || null,
      container: hudLayer,
    });

    // Fouls / cards / penalties / direct free kicks (rules in game/fouls.js + game/setPieces.js)
    setPieceHud = new SetPieceHud({
      engine,
      world,
      audio,
      hud: matchHud,
      container: hudLayer,
      isBusy: () => Boolean(foulCam?.active || varReview?.active || onlineVar?.active),
    });

    // ---------------------------------------------------------------------------------------------
    // Online 1v1 Multiplayer (WebSocket client, Lobby UI, PvP Super FX, Ping & Disconnect badges)
    // ---------------------------------------------------------------------------------------------
    pingBadgeEl = document.createElement('div');
    pingBadgeEl.className = 'ol-ping-badge';
    pingBadgeEl.textContent = 'ONLINE · -- ms';
    document.body.appendChild(pingBadgeEl);
    // OGLĄDANIE: the badge also tells that this screen only watches, and how many watch the match
    let lastWatchers = 0;
    const syncPingBadge = (ms = onlineClient?.pingMs) => {
      if (!pingBadgeEl) return;
      const n = onlineClient?.watchers || 0;
      const parts = [`ONLINE · ${ms > 0 ? ms : '--'} ms`];
      if (onlineWatching) parts.push(t('oglądasz'));
      if (n > (onlineWatching ? 1 : 0)) parts.push(t('oglądają: {n}', { n })); // (a lone watcher: only "oglądasz")
      pingBadgeEl.textContent = parts.join(' · ');
    };

    dcBannerEl = document.createElement('div');
    dcBannerEl.className = 'ol-dc-banner';
    dcBannerEl.innerHTML = `<strong>${t('Rywal stracił połączenie')}</strong><span>${t('Oczekiwanie na powrót…')}</span>`;
    document.body.appendChild(dcBannerEl);

    afkEl = document.createElement('div');
    afkEl.className = 'ol-afk';
    afkEl.setAttribute('role', 'alert');
    afkEl.innerHTML = '<strong></strong><span></span><b></b>';
    document.body.appendChild(afkEl);
    // a hidden tab / a phone screen gone dark mid-match: the server warns at once (AFK)
    document.addEventListener('visibilitychange', () => {
      if (onlineMatchActive && !onlineSpectating) onlineClient?.send({ type: 'away', on: document.visibilityState === 'hidden' });
    });

    onlineSuperFx = new OnlineSuperFx({
      world,
      audio,
      superShot,
      superTackle,
      rivalShot,
      onToast: (text, ms) => matchHud?.showToast(text, ms),
    });
    onlineCine = new OnlineCinematics({
      world,
      superShot,
      hyperShot,
      sfx: onlineSuperFx.sfx,
      audio,
      getInput: () => engine?.input,
      getPadInfo: () => engine?.getGamepadInfo?.(),
    });
    onlineVar = new VarReview({ world, audio, online: true, getInput: () => engine?.input });
    onlineDuels = new OnlineDuels({
      world,
      audio,
      getInput: () => engine?.input,
      getPadInfo: () => engine?.getGamepadInfo?.(),
    });
    onlineScuffle = new OnlineScuffle({
      world,
      audio,
      input: () => engine?.input,
      onToast: (text, ms) => matchHud?.showToast(text, ms),
      getPing: () => onlineClient?.pingMs ?? null,
    });

    // IDEALNY MOMENT STRZAŁU: our shot released in the sweet spot (game/shotSweetSpot.js)
    const perfectShotFeedback = () => {
      playCuesHud?.flashPerfect();
      matchHud?.flashPerfectShot?.();
      audio?.playPerfectChime?.();
    };

    const handleOnlineServerEvents = (events) => {
      if (!Array.isArray(events)) return;
      for (const ev of events) {
        if (!ev || !ev.type) continue;
        if (NET_REPAIR_EVENTS.has(ev.type)) world?.stadium?.repairNets?.();
        matchTracker?.handleEvent(ev);
        // OKO JASTRZĘBIA: measured on the ball this screen draws, which runs INTERP_DELAY_MS behind the events
        goalLine?.handleEvent(ev, { delaySec: INTERP_DELAY_MS / 1000 });
        if (ev.type === 'goal_scored') {
          const cur = onlineInterp.sample(performance.now());
          const enriched = { ...ev, player: legendDataFor(world, ev.player), score: ev.score || cur?.score };
          world?.triggerGoalFx?.(enriched.team, enriched.goalPos || enriched.pos || cur?.ball?.pos);
          showScorerOnBoards(enriched);
          matchHud?.showGoalBanner(enriched);
          engine?.rumble?.({ duration: 420, strong: 0.85, weak: 0.65 });
          announceGoal(enriched, { audio, engine });
          if (!onlineSpectating) awardCards(enriched, { teams: [onlineMyTeam] }); // WISŁA CARDS: our goals only
          continue;
        }
        if (ev.type === 'match_complete') {
          onlineSummary = ev.summary || null;
          hideAfk();
          tvBackToBoard(TV_FULLTIME_MS);
          continue;
        }
        audio?.handleMatchEvent?.(ev);
        // ROZWAŁKA online: the mode's own events (the walls, crates, SMOCZYCA...), from our side
        if (onlineMayhem && ev.type.startsWith('mayhem_')) handleMayhemEvent(ev, onlineMyTeam === 'blue' ? 'blue' : 'red');
        world?.handleBrickFxEvent?.(ev);
        if (ev.type === 'divot_hit') matchHud?.showToast(t('Rykoszet!'), 900); // KĘPKI MURAWY (game/divots.js)
        hapticsForEvent(ev, onlineMyTeam, { rumble: (o) => engine?.rumble?.(o) }); // phone + pad, from our side
        // PRAWIE GOL: the freeze lands when the interpolated picture reaches the hit (INTERP_DELAY_MS later)
        const nearMiss = nearMissOf(ev);
        if (nearMiss && !(onlineSuperFx?.active || onlineCine?.active)) {
          microHitStop.trigger(nearMissHitStopSec(nearMiss), INTERP_DELAY_MS / 1000);
          world?.triggerNearMissFx?.(nearMiss, ev.n);
        }
        foulCam?.handleEvent?.(ev, { camera: false, slowMo: false });
        referee?.handleEvent?.(ev);
        setPieceHud?.handleEvent?.(ev);
        onlineSuperFx?.handleServerEvent(ev);
        onlineCine?.handleEvent(ev);
        onlineScuffle?.handleEvent(ev);
        onlineDuels?.handleEvent(ev);
        onlineVar?.handleEvent(ev);
        if (ev.type === 'post' || ev.type === 'crossbar') {
          world?.triggerPostFx?.(ev.pos);
          matchHud?.showToast(ev.type === 'crossbar' || ev.bar ? t('Poprzeczka!') : t('Słupek!'), 1300);
        } else if (ev.type === 'save') {
          world?.triggerCrowdExcitement?.(ev.spectacular ? 1.1 : 0.95);
          world?.triggerSaveFx?.(ev.pos, ev.team, Boolean(ev.spectacular));
        } else if (ev.type === 'shootout_start' || ev.type === 'shootout_kick' || ev.type === 'shootout_end') {
          shootoutFeedback(ev, onlineMyTeam);
        } else if (ev.type === 'shot') {
          if (ev.perfect && ev.team === onlineMyTeam) perfectShotFeedback();
        } else if (ev.type === 'one_two') {
          world?.triggerCrowdExcitement?.(0.55);
          matchHud?.showToast(t('Klepka!'), 1200);
        } else if (ev.type === 'shot_block') {
          // OFIARNY BLOK: the stands and the toast (as offline; the pad for the side that blocked)
          world?.triggerCrowdExcitement?.(ev.clean ? 0.9 : 0.6);
          matchHud?.showToast(ev.outcome === 'glance' ? t('Rykoszet!') : t('Ofiarny blok!'), 1300);
          if (ev.team === onlineMyTeam) engine?.rumble?.({ duration: 160, strong: 0.6, weak: 0.4 });
        } else if (ev.type === 'doping') {
          dopingFeedback(ev, onlineMyTeam);
        } else if (ev.type === 'tactic') {
          tacticFeedback(ev, onlineMyTeam);
        } else if (ev.type === 'captain') {
          captainFeedback(ev, onlineMyTeam);
        } else if (ev.type === 'aerial') {
          aerialFeedback(ev, onlineMyTeam);
        } else if (ev.type === 'halftime') {
          matchHud?.showToast(ev.shootout ? t('Remis! Rzuty karne') : ev.extraTime ? t('Remis! Dogrywka: złota bramka') : t('Przerwa'), 2000);
        } else if (ev.type === 'second_half') {
          matchHud?.showToast(t('Druga połowa — zmiana stron'), 2000);
        }
      }
    };

    const startOnlineMatch = (msg) => {
      audio?.unlock?.();
      audio?.startAmbient?.();
      menuMusic?.stop();

      startScreen?.hide();
      draftScreen?.hide();
      fortressScreen?.hide();
      onlineScreen?.hide();
      dcBannerEl?.classList.remove('is-on');
      hideAfk();

      const blueClub = msg.settings?.blueClubId ? getClub(msg.settings.blueClubId) : null;
      if (blueClub) {
        setOpponentClub(blueClub);
        releaseKitTextures([`${blueClub.id}-`]);
      } else {
        clearOpponentClub();
        releaseKitTextures([]);
      }
      getLiveMinifigs()?.purgeUnused?.();

      // Zmienna: the server rolled the plan, so both players' weather turns at the same match clock
      const wxPlan = normalizeWeatherPlan(msg.weatherPlan);
      const daytime = msg.settings?.daytime; // the host's choice: both players see the same time of day
      // ROZWAŁKA online (server/room.js MAYHEM_ONLINE): always the drizzly night, as offline
      onlineMayhem = Boolean(msg.settings?.mayhem);
      if (onlineMayhem) applyWeather({ weather: 'rain', daytime: 'night' });
      else if (wxPlan?.changes.length) applyWeather({ weatherPlan: { ...wxPlan, variable: true }, daytime });
      else applyWeather({ weather: normalizeWeather(msg.settings?.weather), daytime });

      // the server's squads carry no slug / idx / number / print key / look (room.js sanitizeSquad): without
      // them the minifigs asked for torso_back_01_player.png (no such file: a black back, no name, no number)
      // and all wore the same face and hair. The local roster (the Wisła squad and the Twierdza clubs, matched
      // by name as the lobby bench does) gives them back; the server's own fields (stats, rating, kit) win.
      const withRoster = (p) => {
        const l = p && onlineScreen?._lookupPlayer?.(p);
        return l ? { ...l, ...p } : p;
      };
      const redSquad = (msg.players?.red?.squad || []).map(withRoster);
      const blueSquad = (msg.players?.blue?.squad || []).map(withRoster);
      world.setDraftMode(false);
      world.spawnMatchTeams(redSquad, blueSquad);
      setMayhem(onlineMayhem); // the cage, the walls, the HUD, the music (off again for a normal match)

      // the TV watches: no side of its own ('tv' is nobody's: no ring, no power bar, no QTE to press)
      // (OGLĄDANIE: a watcher with a room's code is a spectator too, but not the TV: its own way out, no board)
      onlineWatching = Boolean(onlineClient.watchCode) && !onlineClient.team;
      onlineSpectating = onlineWatching || (Boolean(onlineClient.tvToken) && !onlineClient.team);
      const onTv = onlineSpectating && !onlineWatching;
      clearTimeout(tvReturnTimer);
      tvReturnTimer = 0;
      if (onTv) venueTv?.hide();
      onlineMyTeam = onlineSpectating ? 'tv' : onlineClient.team || 'red';
      matchHud?.setMyTeam?.(onlineMyTeam);
      onlineMatchActive = true;
      onlineMenuOpen = false;
      onlineSummary = null;
      matchTracker?.reset();
      closingTension?.reset();
      crowdPlay?.reset();
      // (the same players for the HUD card, the goal banner and the summary: portraits, numbers)
      onlineInterp.reset({ myTeam: onlineMyTeam, redSquad, blueSquad });
      microHitStop.reset();
      chargePredictor.reset();
      if (msg.state) onlineInterp.push(msg.state, performance.now());

      superShot?.cancel();
      smoczyca?.cancel();
      mayhemIntro?.cancel();
      blindIntro?.cancel();
      hyperShot?.cancel();
      rivalShot?.cancel();
      superTackle?.cancel();
      rainbowCam?.cancel();
      foulCam?.cancel();
      scuffle?.cancel();
      varReview?.resetMatch();
      duels?.resetMatch();
      onlineVar?.cancel();
      passCombo?.hide();
      playCuesHud?.hide();
      goalLine?.reset();
      setPieceHud?.reset();
      onlineSuperFx.startMatch(onlineMyTeam);
      onlineCine?.startMatch(onlineMyTeam);
      onlineScuffle?.startMatch(onlineMyTeam);
      onlineDuels?.startMatch(onlineMyTeam);

      matchHud.setMatchContext({
        online: {
          quick: Boolean(onlineScreen?.lobby?.isQuickMatch),
          cup: onTv || onlineScreen?.lobby?.venue?.kind === 'cup', // STREFA's cup: played once, no rematch
          venue: onTv || Boolean(onlineScreen?.lobby?.venue), // STREFA: the way out is back to the venue's lobby
          tour: !onTv && Boolean(onlineScreen?.lobby?.venue?.tour), // TURNIEJ ZNAJOMYCH: back to the friends' tournament
          tv: onTv, // the big screen: no buttons, back to the board by itself
          watch: onlineWatching, // OGLĄDANIE: no side, no tactic; the menu and the summary only let him leave
          nicks: { red: msg.players?.red?.name || '', blue: msg.players?.blue?.name || '' },
        },
      });
      matchHud.resetMatchUi();
      matchHud.setCameraMode(world.getCameraMode?.() || 'broadcast');
      matchHud.setGamepadStatus?.(engine?.getGamepadInfo?.());
      matchHud.show();
      // in the HUD's top-right row (before the sound button): it never covers a button, whatever the tactic's label
      const hudTools = document.querySelector('.hud-icon-controls');
      if (pingBadgeEl && hudTools && pingBadgeEl.parentNode !== hudTools) hudTools.prepend(pingBadgeEl);
      pingBadgeEl?.classList.add('is-on');

      engine.setLocalVersus(null);
      document.body.classList.remove('local-versus');
      engine.input.setInMatch(!onlineSpectating);
      engine.input.setPaused(false);
      engine.input.reset();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

      appMode = 'online_match';
      lastWatchers = onlineClient?.watchers || 0;
      syncPingBadge();
      if (onlineWatching) {
        matchHud.showToast(t('Oglądasz mecz: {red} – {blue}', { red: msg.players?.red?.name || '', blue: msg.players?.blue?.name || '' }), 3600);
        return;
      }
      if (onlineSpectating) {
        const tie = TIE_LABELS()[venueTv?.msg?.current?.id] || t('Puchar Strefy');
        matchHud.showToast(t('{tie} na żywo: {red} – {blue}', { tie, red: msg.players?.red?.name || '', blue: msg.players?.blue?.name || '' }), 4200);
        return;
      }
      const sideLabel = onlineMyTeam === 'red' ? t('Czerwoni (Gospodarz)') : t('Niebiescy (Gość)');
      if (onlineMayhem) matchHud.showToast(t('Rozwałka online! Grasz: {side}. Rozbij mur w bramce rywala!', { side: sideLabel }), 3600);
      else matchHud.showToast(t('Mecz Online! Grasz: {side}', { side: sideLabel }), 2400);
    };

    // the TV after the final whistle: the summary for a while, then the board again
    const TV_FULLTIME_MS = 16000;
    const tvBackToBoard = (ms) => {
      if (!onlineSpectating || onlineWatching) return; // (a watcher stays on the summary: a rematch may follow)
      clearTimeout(tvReturnTimer);
      tvReturnTimer = setTimeout(() => {
        tvReturnTimer = 0;
        if (onlineSpectating && appMode === 'online_match') leaveOnlineMatch({ toTv: true });
      }, ms);
    };

    onlineClient = new OnlineClient({
      onConnectionChange: (ok, wasConnected = true) => {
        onlineScreen?.setConnection(ok);
        venueTv?.setConnection(ok);
        if (!ok && wasConnected && onlineMatchActive) {
          matchHud?.showToast(t('Utracono połączenie — próbuję połączyć ponownie…'), 2600);
        }
      },
      onWelcome: (m) => onlineScreen?.setMeta({ onlinePlayers: m.onlinePlayers || 1 }),
      onPing: (ms, online) => {
        onlineScreen?.setMeta({ pingMs: ms, onlinePlayers: online, waiting: onlineClient?.waitingCount || 0 });
        syncPingBadge(ms);
      },
      onQueueStatus: (m) => onlineScreen?.setQueueStatus(m),
      onWaitLine: (w) => onlineScreen?.setWaitLine(w),
      onRecord: (rec, notice) => {
        onlineScreen?.setRecord(rec, notice);
        // RANKING: a quick match just counted (server reputation.js): what it did to his rating
        if (rec?.delta && rec.elo != null) {
          const stars = '★'.repeat(rec.stars || 0) + '☆'.repeat(5 - (rec.stars || 0));
          matchHud?.showToast(t('Ranking: {elo} ({d}) {stars}', { elo: rec.elo, d: (rec.delta > 0 ? '+' : '') + rec.delta, stars }), 3600);
        }
      },
      // the controller he plays with (quick-match pairing + what the rival sees): the last one he used
      getController: currentController,
      onRoomJoined: (m) => {
        // TURNIEJ ZNAJOMYCH: called to a cup match while watching a friends' match: out of the stands first
        // (the client dropped the watch code already, so nothing is sent for it)
        if (onlineWatching && onlineMatchActive) leaveOnlineMatch({ toHub: true });
        onlineScreen?.setLobby(m.lobby);
      },
      onTourCreated: (m) => onlineScreen?.setTour?.(m.code),
      // OGLĄDANIE: in the stands of a room (its lobby first, or straight into the match under way)
      onWatchJoined: (m) => onlineScreen?.setWatch?.({ code: m.code, lobby: m.lobby }),
      onWatchers: (n) => {
        syncPingBadge();
        onlineScreen?.setWatchers?.(n);
        // the players hear when somebody starts watching their match
        if (onlineMatchActive && !onlineSpectating && n > (lastWatchers || 0)) {
          matchHud?.showToast(t('Ten mecz oglądają: {n}', { n }), 2200);
        }
        lastWatchers = n;
      },
      // STREFA (server/venue.js)
      onVenue: (m) => onlineScreen?.setVenue(m),
      onVenueNote: (m) => onlineScreen?.setVenueNote(m),
      onOnlineOff: (off) => onlineScreen?.setOnlineOff(off), // ONLY THE STREFA: ordinary online play off for a tournament
      onVenueTv: (m) => {
        venueTv?.set(m);
        // the TV back after a dropped line: the match it was showing is over (no spectate_end came to this socket)
        const cur = m?.current;
        if (onlineSpectating && appMode === 'online_match' && !tvReturnTimer && (!cur || cur.stage === 'called' || cur.stage === 'lobby')) {
          const st = onlineInterp.sample(performance.now());
          if (st?.phase !== 'fulltime') leaveOnlineMatch({ toTv: true });
        }
      },
      // the cup room closed under the TV: after the whistle the summary stays a while, otherwise back now
      onSpectateEnd: () => {
        clearTimeout(tvStartTimer); // a match held back for the draw that ended before it started
        // OGLĄDANIE: the players left the room: after the whistle the summary stays (its button leads out)
        if (onlineWatching && appMode === 'online_match') {
          const st = onlineInterp.sample(performance.now());
          if (st?.phase === 'fulltime') matchHud?.showToast(t('Gracze opuścili pokój.'), 2600);
          else {
            leaveOnlineMatch({ toHub: true });
            onlineScreen?.setError(t('Pokój został zamknięty.'));
          }
          return;
        }
        if (onlineScreen?.watch && !onlineMatchActive) {
          onlineScreen.setWatch(null);
          onlineScreen.setError(t('Pokój został zamknięty.'));
          return;
        }
        if (!onlineSpectating || appMode !== 'online_match') return;
        const st = onlineInterp.sample(performance.now());
        if (st?.phase === 'fulltime') {
          if (!tvReturnTimer) tvBackToBoard(8000);
        } else {
          leaveOnlineMatch({ toTv: true });
        }
      },
      onRoomClosed: (m) => {
        const reason = m?.reason;
        if (onlineMatchActive) {
          if (reason === 'settled') matchHud?.showToast(onlineScreen?.venue?.kind === 'friends' ? t('Ten mecz został rozstrzygnięty.') : t('Organizator Strefy rozstrzygnął ten mecz.'), 3200);
          // closed mid-match (the organiser's walkover): nothing more will come, back to the Strefa
          const st = onlineInterp.sample(performance.now());
          if (st?.phase !== 'fulltime') {
            setTimeout(() => {
              if (onlineMatchActive && !onlineClient?.code) leaveOnlineMatch({ toHub: true });
            }, 3000);
          }
          return;
        }
        onlineScreen?.setLobby(null);
        if (reason === 'settled') onlineScreen?.setError(onlineScreen?.venue?.kind === 'friends' ? t('Ten mecz został rozstrzygnięty walkowerem.') : t('Organizator Strefy rozstrzygnął albo przełożył ten mecz.'));
        else if (reason === 'alone') onlineScreen?.setVenueNote({ key: 'alone' });
        else if (reason === 'idle') onlineScreen?.setVenueNote({ key: 'idle' }); // the pitch went to those waiting
      },
      onReconnected: (m) => {
        dcBannerEl?.classList.remove('is-on');
        if (m.resumed) {
          // a reloaded page back in its seat: the match itself comes with match_start (server/index.js hello)
          matchHud?.showToast(t('Wracasz do meczu!'), 2000);
          return;
        }
        if (m.status === 'playing') {
          matchHud?.showToast(t('Połączono ponownie z meczem!'), 1800);
        } else {
          onlineScreen?.setLobby(m.lobby);
        }
      },
      onTeamAssigned: () => onlineScreen?.render(),
      // (OGLĄDANIE: a watcher's lobby is the stands' card, not the players' lobby)
      onLobby: (lobby) => (onlineClient?.watchCode && !onlineClient.team ? onlineScreen?.setWatch?.({ lobby }) : onlineScreen?.setLobby(lobby)),
      onCountdown: (sec) => (onlineClient?.watchCode && !onlineClient.team ? onlineScreen?.setWatch?.({ countdown: sec }) : onlineScreen?.setCountdown(sec)),
      onMatchStart: (msg) => {
        // the TV: the cup draw plays out first (a quick pair can be ready before the names have landed)
        clearTimeout(tvStartTimer);
        const wait = onlineClient?.tvToken && !onlineClient.team ? (venueTv?.drawUntil || 0) - Date.now() : 0;
        if (wait > 0) tvStartTimer = setTimeout(() => startOnlineMatch(msg), wait);
        else startOnlineMatch(msg);
      },
      onState: (state, events) => {
        if (onlineClient?.tvToken && !onlineClient.team && !onlineMatchActive) return; // the TV, still on its board
        onlineInterp.push(state, performance.now());
        onlineScuffle?.onSnapshot(state, performance.now()); // the duel's beat clock
        if (events) handleOnlineServerEvents(events);
      },
      onPeerDisconnected: (m) => {
        if (dcBannerEl) {
          dcBannerEl.querySelector('span').textContent = t('{name} rozłączony — czekam {sec} s na powrót…', {
            name: m.name || t('Rywal'),
            sec: m.graceSec || 15,
          });
          dcBannerEl.classList.add('is-on');
        }
      },
      onPeerReconnected: () => {
        dcBannerEl?.classList.remove('is-on');
        matchHud?.showToast(t('Rywal wrócił do meczu!'), 1800);
      },
      onMatchForfeit: (m) => {
        dcBannerEl?.classList.remove('is-on');
        hideAfk();
        onlineSummary = m.summary || null;
        const won = m.winner === onlineMyTeam;
        const afk = m.reason === 'afk';
        tvBackToBoard(TV_FULLTIME_MS);
        matchHud?.showToast(
          onlineSpectating
            ? t('Mecz zakończony walkowerem.')
            : won
            ? afk
              ? t('Rywal nie grał — wygrana walkowerem!')
              : t('Rywal opuścił mecz — wygrana walkowerem!')
            : afk
              ? t('Brak ruchu — przegrana walkowerem.')
              : t('Mecz zakończony walkowerem.'),
          3200
        );
        const cur = onlineInterp.sample(performance.now());
        if (cur) {
          // a cinematic cut off by the forfeit (the super free kick's run-up, a super shot) ends with it: no seq
          // left in the frozen state, so OnlineCinematics hands the players back
          onlineInterp.push({ ...cur, phase: 'fulltime', whistleWindDown: 0, score: m.score || cur.score, super: cur.super ? { ...cur.super, seq: null, timeScale: 1 } : cur.super }, performance.now());
        }
      },
      onAfkWarn: (m) => {
        showAfk(true, m.sec);
        audio?.playWhistle?.('short');
        engine?.rumble?.({ duration: 500, strong: 0.8, weak: 0.6 });
        try {
          navigator.vibrate?.([200, 120, 200]);
        } catch {
          /* no vibration */
        }
      },
      onAfkClear: () => hideAfk(),
      onPeerAfk: (m) => showAfk(false, m.sec, m.name),
      onPeerAfkClear: () => {
        hideAfk();
        matchHud?.showToast(t('Rywal wrócił do gry!'), 1800);
      },
      onRematchStatus: (votes) => {
        if (onlineWatching) {
          const n = (votes?.red ? 1 : 0) + (votes?.blue ? 1 : 0);
          if (n) matchHud?.showToast(t('Rewanż? Chętni: {n}/2', { n }), 2200);
          return;
        }
        const opp = onlineMyTeam === 'red' ? 'blue' : 'red';
        if (votes?.[opp] && !votes?.[onlineMyTeam]) {
          matchHud?.showToast(t('Rywal chce rewanżu! Kliknij Rewanż.'), 2800);
        }
      },
      // SZYBKIE REAKCJE: a reaction from the room (the rival's, or one's own echo: dropped there)
      onEmote: (m) => onlineEmotes?.receive(m),
      onError: (message) => {
        if (onlineMatchActive) matchHud?.showToast(message, 2600);
        else onlineScreen?.setError(message);
      },
    });

    onlineScreen = new OnlineScreen(document.getElementById('ui-root') || document.body, {
      roster,
      client: onlineClient,
      onBack: () => showStartMenu({ animate: true }),
      getAudio: () => audio, // KLOCKOWA ŻONGLERKA's kick (the game's mute applies)
      onBackdrop: (on) => startScreen?.setBackdrop(on),
      getPad: () => engine?.getGamepadInfo?.(),
    });

    // SZYBKIE REAKCJE Z BOISKA: the room's lobby, the match (live and its replays) and the full-time card of a
    // player with a seat (never a watcher or the Strefa's TV); 1-4 / the bubble button / L3 off the pitch
    onlineEmotes = new OnlineEmotes({
      getContext: () => {
        const team = onlineClient?.team;
        if ((team !== 'red' && team !== 'blue') || onlineSpectating) return null;
        const name = onlineClient?.name || '';
        if (appMode === 'online_lobby' && onlineScreen?.visible && onlineScreen.view === 'lobby' && onlineScreen.lobby) {
          return { kind: 'lobby', team, name, slot: onlineScreen.emoteSlot?.() || null, anchor: (tm) => onlineScreen?.emoteAnchor?.(tm) || null };
        }
        if (appMode === 'online_match' && onlineMatchActive && (onlineMyTeam === 'red' || onlineMyTeam === 'blue')) {
          const ft = Boolean(matchHud?.isFullTimeOpen?.());
          return { kind: ft ? 'summary' : 'match', team: onlineMyTeam, name, replay: Boolean(world?.hideDecor), slot: matchHud?.emoteSlot?.(ft) || null, anchor: () => matchHud?.emoteAnchor?.(ft) || null };
        }
        return null;
      },
      onSend: (id) => onlineClient?.sendEmote?.(id),
      getAudio: () => audio,
    });

    // a reload of this tab in the middle of an online match (the phone dropped the page in the background, a
    // back gesture): straight back into the seat and the match under way (onlineClient.resumeSeat)
    onlineClient.resumeSeat();

    // "playing now" count on the server's /health, and the status page's counters (net/presence.js)
    startPresence(() => appMode, { getController: currentController, getPing: () => onlineClient?.pingMs ?? null, lowEnd: isLowEnd() });

    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__online = {
        client: onlineClient,
        screen: onlineScreen,
        open: (opts) => openOnlineHub(opts),
        get active() {
          return onlineMatchActive;
        },
        get team() {
          return onlineMyTeam;
        },
        get tv() {
          return venueTv;
        },
        sample: () => onlineInterp.sample(performance.now()),
      };
    }

    // Debug (?debug=1): window.__weather — Zmienna pogoda tests (start a change now, read the blend)
    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      Object.defineProperty(window, '__celebrations', { get: () => celebrations, configurable: true });
      window.__weather = {
        /** Start a weather change right now: to 'clear' | 'rain' | 'snow' | 'mist' (default: a likely one). */
        change(to = null, dur = null) {
          const c = rollWeatherChange(weatherShift.current, Math.random, to);
          if (Number(dur) > 0) c.dur = Number(dur);
          weatherShift.trigger(c);
          return c;
        },
        /** Re-arm the running match with a plan ({ start, changes: [{ at, ht, to, dur }] }), from the current weather. */
        setPlan(plan) {
          const p = normalizeWeatherPlan({ ...plan, start: weatherShift.current });
          if (p) weatherShift.start({ ...p, variable: true });
          return weatherShift.getStatus();
        },
        /** Jump to the end of the change being blended. */
        finish() {
          const a = weatherShift.active;
          if (a) weatherShift.update(null, a.dur);
          return weatherShift.getStatus();
        },
        get plan() {
          return weatherShift.plan;
        },
        status: () => ({ shift: weatherShift.getStatus(), fx: world.weather?.getStatus?.(), rules: { ...WEATHER_RULES }, audio: weatherAmbience.kind }),
      };
    }

    // Draft music: scheduled now, audible once the first gesture unlocks the AudioContext
    menuMusic = new MenuMusic({ audio });
    mayhemMusic = new MenuMusic({ audio, ...MAYHEM_MUSIC });
    if (!xmasFilmWaits()) menuMusic.start(); // (ŚWIĄTECZNA SCENA has its own music: the menu's starts after it)

    // Debug (?debug=1): window.__goalLine — KLOCKOWE OKO JASTRZĘBIA from tests (show a verdict, read its state)
    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__goalLine = {
        hud: goalLine,
        show: (v) => goalLine?.show({ verdict: 'goal', cm: 3, margin: 0.12, y: 0.44, side: 1, cause: 'goal', ...v }),
        status: () => ({
          active: Boolean(goalLine?.active),
          t: goalLine?.cur?.t ?? null,
          on: Boolean(goalLine?.el?.classList.contains('is-on')),
          board: Boolean(world?.stadium?.goalLineBoard),
          hasMainScoreboard: Boolean(world?.stadium?.hasMainScoreboard),
          pending: goalLine?.watch?.pending?.length ?? 0,
          rect: goalLine?.el?.getBoundingClientRect?.()?.toJSON?.() || null,
        }),
      };
    }

    // Debug (?debug=1): window.__mayhem — start ROZWAŁKA and reach its state from tests
    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__mayhem = { start: () => startMayhem(), engine, world, fx: mayhemFx, hud: mayhemHud, audio, music: mayhemMusic, get matchFilm() { return comebackMatchFilm; }, get victoryFilm() { return victoryFilm; }, get oldFilm() { return oldFilm; }, get penaltyStart() { return penaltyStart; }, get lateStart() { return lateStart; }, get blind() { return { fx: blindFx, audio: blindAudio, view: blindView, comm: blindComm, intro: blindIntro }; } }; // (matchFilm: the comebacks' match films; oldFilm: 1932's reel)
    }

    // Debug (?debug=1): window.__fortress — drive Twierdza Reymonta from tests
    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__fortress = {
        run: fortressRun,
        clubs: CLUBS,
        getClub,
        world,
        engine,
        get audio() {
          return audio;
        },
        startQuickMatch: () => beginMatch({ ...draftScreen.getSettings(), redSquad: draftScreen.squads.red.slice(0, 6), blueSquad: draftScreen.squads.blue.slice(0, 6) }),
        // the full start (VS card + intro), friendly or the next Twierdza match
        startMatch: (mode = 'friendly') =>
          startMatchWithConfig({ ...draftScreen.getSettings(), mode, redSquad: draftScreen.squads.red.slice(0, 6), blueSquad: draftScreen.squads.blue.slice(0, 6) }),
        get appMode() {
          return appMode;
        },
        menu: () => showStartMenu({ animate: false }),
        /** Trening at the training ground: 'freekick' | 'volley' | 'feint' | 'crossbar' | 'slalom' (tests, screenshots). */
        training: (drill) => startTraining(drill),
        exitTraining: () => exitTraining(),
        openFriendly: () => openFriendlyDraft(),
        openControls: () => {
          showStartMenu({ animate: false });
          startScreen?.openControls();
        },
        open: () => showFortress('hub'),
        /** Canvases of the stadium scoreboard and the LED board atlas (checks of the printed names). */
        scoreboardPng: () => world.stadium?.sbCanvas?.toDataURL?.() || null,
        ledAtlasPng: () => world.stadium?.ledBoards?.atlas?.image?.toDataURL?.() || null,
        /** Silence after a rival goal: doping gain, crowd / capo state (tests). */
        silence: () => ({
          crowdLevel: audio?.getCrowdLevel?.() ?? null,
          crowdFull: audio?.ambientVolume ?? null,
          audioState: audio?.ctx?.state || null,
          murmur: Boolean(audio?.murmur),
          gloom: world.stadium?.crowd?.gloomTimer ?? null,
          celebration: world.stadium?.crowd?.celebrationTimer ?? null,
          capo: world.stadium?.capo?.mode || window.__capo?.mode || null,
          flash: world.stadium?.goalFlashTeam || null,
        }),
        /** Put a club next in the current run (tests). */
        setNext(id) {
          const run = fortressRun.ensureRun();
          const i = run.order.indexOf(id);
          const k = run.results.length;
          if (i < k || run.status !== 'active') return false;
          [run.order[i], run.order[k]] = [run.order[k], run.order[i]];
          fortressRun.save();
          if (appMode === 'fortress') showFortress('hub');
          return true;
        },
        /** Fortress draft against any club (club sheet / screenshots). */
        draftFor(id) {
          const club = getClub(id);
          if (!club) return false;
          draftScreen.setFortressMode({ club, matchNo: 1, total: FORTRESS_LENGTH });
          setOpponentClub(club);
          fortressScreen.hide();
          draftScreen.show();
          appMode = 'draft';
          return true;
        },
        play: () => playFortressMatch(),
        /** Store a result for the current match without playing it (then refresh the ladder). */
        force(red, blue, extraTime = false) {
          const out = fortressRun.recordResult({ red, blue, extraTime, xg: { red: red * 0.8, blue: blue * 0.7 }, scorers: Array.from({ length: red }, (_, i) => ({ team: 'red', name: ['M. Kuziemka', 'A. Duarte'][i % 2], num: 9 })) });
          if (appMode === 'fortress') showFortress(fortressRun.run?.status === 'won' ? 'triumph' : 'hub');
          return out;
        },
        /** Win every remaining match and show the triumph screen. */
        triumph() {
          while (fortressRun.run?.status === 'active') this.force(2 + (fortressRun.index % 3), fortressRun.index % 2);
          showFortress('triumph');
        },
        /** During a match: jump to a few tenths of a second before the end of the current period. */
        skip(sec = 0.3) {
          if (appMode !== 'match' || engine.phase !== 'playing') return false;
          engine.clockSec = Math.max(engine.clockSec, engine._halfEndSec() - sec);
          return true;
        },
        /** During a match: score for a team (as if the ball went in). */
        goal(team = 'red') {
          if (appMode !== 'match' || engine.phase !== 'playing') return false;
          engine._handleGoalScored(team);
          return true;
        },
        state: () => {
          const s = engine.getState();
          return { phase: s.phase, half: s.half, clock: s.clockSec, extraTime: s.extraTime, score: s.score, windDown: s.whistleWindDown };
        },
      };
    }

    // ŚWIĄTECZNA SCENA (scene/xmas/xmasFilm.js), 24-26 December, the first time the game is opened: the club's
    // Christmas Eve at Reymonta, played by the engine, then the start menu. False: not today, seen, or not built.
    const playXmasFilm = async () => {
      if (!xmasFilmWaits()) return false;
      try {
        const { XmasFilm } = await import('./scene/xmas/xmasFilm.js');
        xmasFilm = new XmasFilm({ world, audio, roster });
        if (!(await xmasFilm.prepare())) throw new Error('the stadium is not ready');
        appMode = 'intro'; // (a film before the menu: the phone's screen stays on, no menu layout)
        xmasFilm.play({
          onEnd: () => {
            xmasFilm = null;
            markXmasFilmSeen();
            showStartMenu({ animate: true });
            menuMusic.start();
          },
        });
        hideLoadingOverlay();
        if (new URLSearchParams(window.location.search).get('debug') === '1') window.__xmas = xmasFilm;
        return true;
      } catch (err) {
        console.warn('[Święta] the scene could not be played:', err);
        xmasFilm?.dispose();
        xmasFilm = null;
        return false;
      }
    };

    setLoadingProgress(100);
    if (offlinePackPending()) await downloadGameFirst();
    // Twierdza: the page went away during a fortress match -> it was lost; show the ladder with the reason
    const inviteRoomCode = new URLSearchParams(window.location.search).get('room');
    // STREFA: the QR code on a venue's tables (?s=TOKEN) opens its hidden lobby straight away
    const venueToken = new URLSearchParams(window.location.search).get('s');
    // STREFA NA TELEWIZORZE: the venue's big screen (?tv=TOKEN) shows the board and the cup live
    const tvToken = new URLSearchParams(window.location.search).get('tv');
    // TURNIEJ ZNAJOMYCH: a friend's link (?t=CODE) opens the tournament
    const tourCode = (new URLSearchParams(window.location.search).get('t') || '').toUpperCase();
    const strefaBack = venueToken || inviteRoomCode || tourCode ? null : savedStrefa(); // the page closed during the evening: back in
    // BLIND FUTBOL: the mode's own link (?blind=1), straight to its card
    const blindLink = new URLSearchParams(window.location.search).get('blind') === '1';
    // AMP FUTBOL: ?amp=1 opens the offline menu on its tile (one click starts it: the sound needs that)
    if (new URLSearchParams(window.location.search).get('amp') === '1') {
      showStartMenu({ animate: false });
      startScreen?.openOffline('amp');
    } else if (blindLink) {
      showStartMenu({ animate: false });
      startScreen?.openOffline('blind'); // (its "Wstecz" lands on the tile)
      openBlindCard();
    } else if (tvToken && /^[A-Za-z0-9]{6,40}$/.test(tvToken)) {
      openVenueTv(tvToken);
    } else if (venueToken && /^[A-Za-z0-9]{6,40}$/.test(venueToken)) {
      openOnlineHub({ venueToken });
    } else if (/^[A-Z2-9]{5}$/.test(tourCode)) {
      openOnlineHub({ venueToken: tourCode });
    } else if (strefaBack) {
      openOnlineHub({ venueToken: strefaBack });
    } else if (inviteRoomCode) {
      openOnlineHub({ autoJoinCode: inviteRoomCode });
    } else if (fortressRun.resolvedForfeit) {
      const lost = fortressRun.resolvedForfeit;
      showFortress('hub', { highlight: { index: (lost.matchNo || 1) - 1, kind: 'loss' } });
    } else if (!(await playXmasFilm())) {
      showStartMenu({ animate: false });
    }
    if (!xmasFilm) menuMusic.start(); // (another link was opened instead of the film: the music as always)
    setTimeout(() => {
      hideLoadingOverlay();
      if (appMode === 'menu') {
        startScreen?.el?.classList.add('is-entering');
        setTimeout(() => startScreen?.el?.classList.remove('is-entering'), 900);
      }
    }, 220);

    const onResize = () => {
      world?.resize?.();
      fortressFinale?.resize();
    };
    window.addEventListener('resize', onResize);

    // Web Audio unlocks itself on the first real gesture (MatchAudio._bindUnlockListeners)

    // M: sound on/off in the draft and in the match (keeps both buttons in sync)
    const onMuteKey = (e) => {
      if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      toggleMute();
    };
    window.addEventListener('keydown', onMuteKey);

    // Full-time ceremony (handshakes before the summary): Enter / Space / Esc or a tap skips it; the same
    // keys skip KAMERA KIBICA at half time (its tap layer is its own: fanCam.js)
    const skipCeremony = () =>
      (appMode === 'match' && engine?.phase === 'fulltime' && engine.skipFullTimeCeremony?.()) || (appMode === 'match' && world?.fanCam?.skip());
    window.addEventListener('keydown', (e) => {
      if (e.repeat || !['Enter', 'Space', 'Escape', 'NumpadEnter'].includes(e.code)) return;
      if (fortressFinale) {
        e.preventDefault();
        fortressFinale.skip();
      } else if (skipCeremony()) e.preventDefault();
    });
    window.addEventListener('pointerdown', (e) => {
      if (e.target?.closest?.('button, a, input, .hud-modal-backdrop')) return;
      skipCeremony();
    });

    let lastTime = performance.now();
    const refresh = new RefreshMeter();
    const tick = (now) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const refreshMs = refresh.note(now);

      // Frame pacing: a device that cannot hold ~45 fps draws a steady 30 instead (PostFX._pace decides).
      // Display refreshes that come too early are skipped whole (60 Hz: every other one; 90 / 120 Hz: two of
      // three, three of four), so the frames stay evenly spaced on the screen's own clock.
      const cap = world.frameCap;
      if (cap && now - lastTime < 1000 / cap - 7) return;
      // The player's frame limit (frameLimit.js, 60 by default): a faster screen is drawn every 2nd / 3rd / 4th refresh
      if (!cap && skipRefresh(now - lastTime, getFpsCap(), refreshMs)) return;

      const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
      lastTime = now;

      engine?.pollInput?.(dt);
      intro?.update(dt);
      xmasFilm?.update(dt);
      // EKRAN NIE GAŚNIE (screenWake.js): the intro, a match, training, a comeback keep the phone's screen on
      keepScreenOn(SCREEN_ON_MODES.has(appMode), now / 1000);
      if (fortressFinale) {
        if (fortressFinale.update(now / 1000)) fortressFinale = null;
        return;
      }
      // phone held sideways: menus lay out as a taller window, scaled to the screen (mobileFullscreen.js)
      syncMenuViewport(appMode !== 'match' && appMode !== 'online_match' && appMode !== 'intro' && appMode !== 'training' && appMode !== 'comeback');

      if (appMode === 'online_match') {
        const basis = world.getScreenBasis?.();
        if (basis) engine.setScreenBasis?.(basis);
        let pkt = packInputFrame(engine.input);
        // STREFA: the tournament is played by touch only; with a controller connected the player stands still
        if (!onlineSpectating && onlineScreen?.lobby?.venue && onlineScreen?.venue?.phoneOnly !== false && venuePadConnected()) {
          pkt = { mx: 0, mz: 0, mag: 0, hold: 0, edge: 0 };
          if (now - venuePadToastAt > 4000) {
            venuePadToastAt = now;
            matchHud?.showToast(t('Odłącz kontroler: w turnieju gramy tylko dotykiem.'), 3800);
          }
        }
        onlineScuffle?.decoratePacket(pkt); // ZWARCIE duel: our latency + the panel's USPOKÓJ hold
        onlineDuels?.notePacket(pkt);
        const hasEdge = (pkt.edge | 0) !== 0;
        if (!onlineSpectating && (hasEdge || now - onlineLastInputMs >= 25)) {
          onlineLastInputMs = now;
          onlineClient?.sendInput(pkt, engine.input?.screenBasis || basis); // the basis in use (a turn waits for the stick to be let go)
        }
        microHitStop.update(dt);
        // (a near-miss freeze holds the interpolation time back, then makes it up: never the server's clock)
        const state = onlineInterp.sample(now - microHitStop.lagMs);
        // ZŁOTY WOLEJ ring: the picture runs INTERP_DELAY_MS behind the newest snapshot (itself half a ping
        // old) and a press reaches the server half a ping later, so the gold window opens a round trip +
        // the delay earlier on this screen
        world.volleyRingLead = Math.min(0.45, (INTERP_DELAY_MS + (onlineClient?.pingMs ?? 0)) / 1000);
        world.volleyRingTeam = onlineMyTeam || null;
        if (state) {
          if (!onlineSpectating) chargePredictor.apply(state, engine.input, now); // our power bar from our own button timing
          referee?.update(state, dt * (onlineSuperFx?.timeScale ?? 1));
          onlineVar?.record(state, state.paused ? 0 : dt * (onlineSuperFx?.timeScale ?? 1));
          const gInfo = engine.getGamepadInfo?.();
          onlineSuperFx?.sync(state, engine.input?.lastInputSource || 'keyboard', Boolean(gInfo?.isPlayStation));
          onlineCine?.update(state, dt, onlineSuperFx?.timeScale ?? 1);
          onlineScuffle?.update(state, state.paused ? 0 : dt);
          onlineDuels?.update(state, state.paused ? 0 : dt);
          foulCam?.preUpdate(state.paused ? 0 : dt);
          foulCam?.update(state, state.paused ? 0 : dt);
          audio?.updateMatch?.(state, onlineMyTeam || 'red'); // "Che sera sera" late in 2nd half when leading online too
          // ROZWAŁKA online: the mode's picture from the server's snapshot (its events: handleOnlineServerEvents)
          if (state.mayhem) {
            mayhemFx?.update(state, state.paused ? 0 : dt);
            mayhemHud?.update(state, onlineMyTeam === 'blue' ? 'blue' : 'red');
            syncMayhemMusic(state);
          }
          weatherShift.update(state, state.paused ? 0 : dt); // Zmienna: the server's plan on the server's clock
          // (× the SAM NA SAM / line-clearance slow motion and the set-piece QTE's: header duel / wall jump)
          world.timeScale = (onlineSuperFx?.timeScale ?? 1) * (onlineDuels?.timeScale ?? 1) * (state.spQte?.slow ?? 1);
          world.frozen = Boolean(state.paused);
          onlineVar?.update(state, state.paused ? 0 : dt);
          world.timeScale *= microHitStop.scale; // PRAWIE GOL freeze (nearMiss.js)
          const varView = onlineVar?.view(state.paused ? 0 : dt); // VAR feed: the foul again
          if (varView) world.timeScale = onlineVar.timeScale;
          world.syncState(varView || state, dt);
          if (!varView) setPieceHud?.update(state, dt);
          passCombo?.update(state, onlineMyTeam || 'red');
          if (!varView) fieldCalls?.update(state, state.paused ? 0 : dt);
          matchTracker?.update(state, state.paused ? 0 : dt);
          crowdPlay?.update(state, dt, {
            hold: Boolean(varView || onlineSuperFx?.active || onlineCine?.active || onlineScuffle?.active),
            neutral: true,
          });
          closingTension?.update(state, dt, {
            hold: Boolean(varView || onlineMenuOpen || onlineSuperFx?.active || onlineCine?.active || onlineScuffle?.active),
          });
          matchHud.update(onlineMenuOpen ? { ...state, paused: true } : state);
          // OKO JASTRZĘBIA: hidden (and forgotten) under the menu, the pause, the VAR feed and the films
          goalLine?.update(state, state.paused ? 0 : dt, {
            allowed: goalLineAllowed({ mode: 'online', mayhem: Boolean(state.mayhem) }),
            hold: Boolean(state.paused || onlineMenuOpen || varView || onlineSuperFx?.active || onlineCine?.active),
            simDt: state.paused ? 0 : dt * world.timeScale, // (the server's slow motion is in the snapshots: play time)
          });
          playCuesHud?.update(varView || onlineSpectating ? null : state, onlineMyTeam || 'red', engine.input?.lastInputSource, Boolean(gInfo?.isPlayStation));
          touchControls?.update(onlineSpectating ? null : state);
        }
      } else if (appMode === 'training') {
        // TRENING: the engine plays the drill's go; no replays, celebrations, super powers or stats
        engine.setScreenBasis?.(world.getScreenBasis?.());
        const paused = Boolean(engine.paused);
        const fxDt = paused ? 0 : dt;
        microHitStop.update(fxDt);
        training.preUpdate(fxDt);
        const simDt = fxDt * training.simScale;
        engine.update(simDt);
        const state = engine.getState();
        training.update(state, fxDt); // (no referee on the training ground: world.noReferee)
        world.timeScale = (state.spQte?.slow ?? 1) * microHitStop.scale;
        world.frozen = paused;
        world.volleyRingLead = 0;
        world.volleyRingTeam = null;
        world.syncState(state, dt);
        setPieceHud?.update(state, fxDt);
        matchHud.update(state);
        const live = !paused && training.state === 'running';
        goalLine?.update(null, 0, { allowed: goalLineAllowed({ mode: 'training' }) }); // (never on the training ground)
        playCuesHud?.update(live ? state : null, 'red', engine.input?.lastInputSource, Boolean(engine.getGamepadInfo?.()?.isPlayStation));
        touchControls?.update(training.state === 'finished' ? null : state);
      } else if (appMode === 'comeback') {
        // POWROTY NA REYMONTA: one free kick; no replays, super powers or stats. KOŃCÓWKA NA STYKU (vignette,
        // heartbeat, zoom with the ball in the box) runs through the whole action: 1:1 in added time
        engine.setScreenBasis?.(world.getScreenBasis?.());
        const paused = Boolean(engine.paused);
        const fxDt = paused ? 0 : dt;
        microHitStop.update(fxDt);
        comeback.preUpdate(fxDt);
        const simDt = fxDt * comeback.simScale;
        engine.update(simDt);
        const state = engine.getState();
        comeback.update(state, fxDt);
        referee?.update(state, simDt);
        celebrations?.update(state, fxDt);
        // the result card waits for the celebration's close-up (at most ~6 s)
        if (comebackPendingResult) {
          comebackResultWait += fxDt;
          if (!celebrations?.getStatus?.()?.active || comebackResultWait > 6) {
            const res = comebackPendingResult;
            comebackPendingResult = null;
            celebrations?.cancel?.();
            matchHud?.hideGoalBanner?.();
            comebackHud?.setPadInfo(engine?.getGamepadInfo?.());
            comebackHud?.showResult(res);
          }
        }
        // (the lob's heel pass and strike run in slow motion: the minifigs with them)
        world.timeScale = (state.spQte?.slow ?? 1) * microHitStop.scale * comeback.viewScale;
        comebackShotCam?.update(comeback, engine.ball, fxDt); // Wieczni: the curler from a pitch-level camera
        comebackChainCam?.update(comeback, engine, fxDt); // Malmö 1979: the action on a film camera
        comebackFilm?.update(comeback, engine); // Malmö 1979: the opening film (the card after it)
        world.frozen = paused;
        world.volleyRingLead = 0;
        world.volleyRingTeam = null;
        // (the engine's added seconds keep running under the hood: the boards show the scenario's minute;
        // the lob at 79' shows its own clock)
        const viewClock = comeback.viewClockSec;
        const view = state.stoppageSec || viewClock != null ? { ...state, stoppageSec: 0, ...(viewClock != null ? { clockSec: viewClock } : {}) } : state;
        world.syncState(view, dt);
        setPieceHud?.update(state, fxDt);
        crowdPlay?.update(state, dt, {
          hold: Boolean(comeback.state !== 'play' || comeback.lobScripted || comebackPendingResult || celebrations?.getStatus?.()?.active),
          paused,
        });
        // (1979: no red pulsing tension frame, heartbeat or zoom over the old-TV picture)
        closingTension?.update(state, dt, {
          hold: Boolean(paused || comeback.state !== 'play' || comebackPendingResult || celebrations?.getStatus?.()?.active || comeback.scenario?.era === 1979),
        });
        matchHud.update(state);
        goalLine?.update(null, 0, { allowed: goalLineAllowed({ mode: 'comeback' }) }); // (scripted scenes: none)
        // (the lob's scripted heel pass and QTE: no play cues, the QTE panel says it all)
        const live = !paused && comeback.state === 'play' && !comeback.lobScripted;
        playCuesHud?.update(live ? state : null, 'red', engine.input?.lastInputSource, Boolean(engine.getGamepadInfo?.()?.isPlayStation));
        touchControls?.update(comeback.state === 'done' || comeback.state === 'intro' ? null : state);
      } else if (appMode === 'match') {
        // arrows / stick follow the camera ('pitch' looks down the pitch; it turns round at half time)
        engine.setScreenBasis?.(world.getScreenBasis?.());
        // super / hiper shot, super tackle & foul slow motion: the engine and the minifigs run at their time scale
        const paused = Boolean(engine.paused);
        const fxDt = paused ? 0 : dt;
        // MECZ WE DWÓCH: super / hiper / the rival's shots, SUPER ODBIÓR, SMOCZYCA, the duels and the
        // scuffle are built for one player against the computer: off (the engine skips its hooks too)
        // (ROZWAŁKA: the same, its own powers run in the engine without films)
        const supers = !engine.localVersus && !engine.mayhem; // the super strikes and SUPER ODBIÓR
        const solo = supers && !engine.amp; // (AMP FUTBOL: those, but no duels, SMOCZYCA or scuffles)
        const ssScale = superShot && supers ? superShot.preUpdate(dt) : 1;
        const hsScale = hyperShot && supers ? hyperShot.preUpdate(dt) : 1;
        const rsScale = rivalShot && supers ? rivalShot.preUpdate(dt) : 1;
        const fcScale = foulCam ? foulCam.preUpdate(fxDt) : 1;
        const stScale = (superTackle && supers ? superTackle.preUpdate(dt) : 1) * (rainbowCam ? rainbowCam.preUpdate(dt) : 1) * fcScale;
        const duScale = duels && solo ? duels.preUpdate(fxDt) : 1; // SAM NA SAM / RATUNEK NA LINII slow motion
        // SMOCZYCA: the engine stands still (0) while its window is open and its film places everybody
        const smScale = smoczyca && solo ? smoczyca.preUpdate(dt) : 1;
        const miScale = mayhemIntro ? mayhemIntro.preUpdate(dt) : 1; // ROZWAŁKA's intro: the clock waits for its film
        const biScale = blindIntro ? blindIntro.preUpdate(dt) : 1; // BLIND FUTBOL's: the same
        const cmScale = comebackMatchFilm ? comebackMatchFilm.preUpdate(dt) : 1; // MECZ Z 1979: its opening film
        // pause: a full freeze; every scene-side clock gets 0 (the pause menu UI animates on its own)
        const simDt = paused ? 0 : dt * ssScale * hsScale * rsScale * stScale * duScale * smScale * miScale * biScale * cmScale;
        microHitStop.update(fxDt);
        if (solo) scuffle?.preUpdate(fxDt); // places the players in the scuffle before the engine step
        varReview?.preUpdate(fxDt); // the VAR review's clock (its events reach handleMatchEvent)
        // goal replay: holds the engine (clock, inputs) at the end of the goal phase while it plays
        if (!replay?.preUpdate(simDt, dt)) engine.update(simDt);
        penaltyStart?.update(simDt); // KARNY ŁYKI: in, or the penalty again
        lateStart?.update(simDt); // OSTATNIA SZANSA
        const state = engine.getState();
        referee?.update(state, simDt); // -> state.referee (recorded by the replay like the players)
        replay?.record(state, simDt);
        varReview?.record(state, simDt);
        matchStats?.update(state, simDt);
        if (state.mayhem) {
          mayhemFx?.update(state, fxDt);
          mayhemHud?.update(state, state.localVersus ? null : 'red'); // (two players: either side's ready line, named)
          syncMayhemMusic(state);
        }
        if (state.blind) {
          // (films, replays and the like: the pitch seen as ever, the ball not heard over them)
          const plain = Boolean(replay?.active || world.cameraController?.cinematic || superShot?.active || hyperShot?.active || rivalShot?.active || smoczyca?.active || scuffle?.active || varReview?.active || duels?.active);
          const controlledId = engine.controlledIds?.red ?? null;
          blindFx?.update(state, fxDt);
          blindComm?.update(state, fxDt, { paused, cinematic: plain, intro: Boolean(blindIntro?.active) });
          blindAudio?.update(state, fxDt, { controlledId, paused, cinematic: plain, show: Boolean(blindIntro?.active), talking: Boolean(blindComm?.speaking) });
          blindView?.update(state, fxDt, { controlledId, myTeam: 'red', plain, paused });
        }
        if (supers) {
          superShot?.update(state, fxDt);
          hyperShot?.update(state, fxDt);
          rivalShot?.update(state, fxDt);
        }
        // (SMOCZYCA's film: its scripted passes earn no shields / KRAKOSKA PIŁKA)
        if (supers && !smoczyca?.active) superTackle?.update(state, fxDt);
        rainbowCam?.update(state, fxDt);
        if (solo) {
          duels?.update(state, fxDt, simDt);
          smoczyca?.update(state, fxDt);
        }
        // the gap between slow-motion sequences (sequenceGap.js): the play clock of the last one running
        trackSequences(
          engine,
          Boolean(superShot?.active || hyperShot?.active || rivalShot?.active || duels?.active || scuffle?.active || varReview?.active)
        );
        foulCam?.update(state, fxDt);
        // KRAKOSKA PIŁKA: one player = red's passes; two players = the side on the ball (the chain resets when it changes)
        if (!smoczyca?.active) passCombo?.update(state, solo ? 'red' : passCombo._prevTeam || 'red');
        if (!smoczyca?.active && !replay?.active) fieldCalls?.update(state, fxDt);
        celebrations?.update(state, fxDt);
        // "Che sera sera" late in the second half when we lead - never in the historic matches and challenges (POWROTY:
        // today's song, nobody sang it in 1932, 1979 or 2000)
        if (!comebackMatch && appMode !== 'comeback') audio?.updateMatch?.(state, 'red');
        weatherShift.update(state, fxDt); // Zmienna pogoda: changes start on the match clock, blend over seconds of play
        world.timeScale =
          (superShot ? superShot.timeScale : 1) *
          (hyperShot ? hyperShot.timeScale : 1) *
          (rivalShot ? rivalShot.timeScale : 1) *
          (superTackle ? superTackle.timeScale : 1) *
          (rainbowCam ? rainbowCam.preUpdate() : 1) *
          (foulCam ? foulCam.timeScale : 1) *
          (duels ? duels.timeScale : 1) *
          (smoczyca ? smoczyca.worldScale : 1) *
          (state.spQte?.slow ?? 1) * // set-piece QTE slow motion (the engine runs slowed itself)
          microHitStop.scale; // PRAWIE GOL: the client's micro freeze (nearMiss.js; the engine is not touched)
        varReview?.update(state, fxDt);
        const replayView = replay?.view(fxDt);
        if (replayView) world.timeScale = replay.timeScale;
        const varView = replayView ? null : varReview?.view(fxDt); // VAR feed: the foul again
        if (varView) world.timeScale = varReview.timeScale;
        // MECZ Z 1932 (retroEra.js): the replay runs at a hand-cranked camera's frame rate - between its frames the
        // scene holds still (as in the pause), and each new frame moves it on by the time since the last one
        const filmHold = Boolean(replayView && replay.filmHold);
        world.frozen = paused || filmHold;
        // (a replay / clip / reel being recorded copies the canvas every frame: the pause keeps drawing then)
        world.frozenLive = Boolean(replayView || goalClips?.rec || highlightReel?.run);
        world.volleyRingLead = 0; // (offline: the picture is the engine)
        world.volleyRingTeam = null;
        // POWROTY NA REYMONTA, Głogów 2026: after a win the scene after the promotion (ui/comebackVictoryFilm.js) places
        // its camera and figures before the world draws; the summary waits for its end
        const victoryOn = victoryFilm.update(state, dt);
        // (the film frame's step drives the scene; the post FX speed watch keeps the real frame time)
        const filmStep = Boolean(replayView && replay.filmStepDt > 0);
        world.syncState(replayView || varView || state, filmStep ? replay.filmStepDt : dt, filmStep ? dt : null);
        // the goal replay just rendered: into its clip; a cutscene (SMOCZYCA, a super shot, LEGENDA) is recorded
        // as it plays and becomes the clip of the goal it brings
        goalClips?.frame(replay, { cine: Boolean(smoczyca?.active || superShot?.active || rivalShot?.active), paused });
        highlightReel?.frame(dt); // SKRÓT MECZU: the card / the replay just rendered, into the reel
        // MECZ WE DWÓCH: the set piece is framed for its taker's side (each side has its player)
        const spState = solo ? state : { ...state, myTeam: state.setPiece?.team || state.spQte?.att || state.spQte?.team || 'red' };
        if (!replayView && !varView) setPieceHud?.update(spState, fxDt);
        matchTracker?.update(state, simDt);
        crowdPlay?.update(state, dt, {
          hold: Boolean(
            replayView || varView || victoryOn || engine.mayhem || engine.blindOn ||
              superShot?.active || hyperShot?.active || rivalShot?.active || smoczyca?.active || scuffle?.active ||
              celebrations?.getStatus?.()?.active
          ),
          paused,
          neutral: Boolean(engine.localVersus),
        });
        closingTension?.update(state, dt, {
          hold: Boolean(
            paused ||
              replayView ||
              varView ||
              superShot?.active ||
              hyperShot?.active ||
              rivalShot?.active ||
              smoczyca?.active ||
              scuffle?.active ||
              duels?.active ||
              celebrations?.getStatus?.()?.active ||
              retroMatch // (1979: no red tension frame over the old-TV picture)
          ),
        });
        if (!victoryOn) matchHud.update(state);
        // OKO JASTRZĘBIA: not in ROZWAŁKA (walled goals) nor the 1979 match; hidden and forgotten under the
        // pause, a replay, the VAR feed and the super / hiper / rival shot and SMOCZYCA films
        goalLine?.update(state, fxDt, {
          allowed: goalLineAllowed({ mode: 'match', mayhem: Boolean(engine.mayhem), retro: retroMatch }),
          hold: Boolean(paused || replayView || varView || superShot?.active || hyperShot?.active || rivalShot?.active || smoczyca?.active),
          simDt,
        });
        playCuesHud?.update(
          replayView || varView || paused ? null : state,
          'red',
          engine.input?.lastInputSource,
          Boolean(engine.getGamepadInfo?.()?.isPlayStation)
        );
        touchControls?.update(state);
      } else {
        world.timeScale = 1;
        world.frozen = false;
        // Skip hidden 3D stadium rendering behind opaque full-screen menus (prevents mobile GPU heat/throttling)
        const opaqueMenu =
          (appMode === 'menu' && startScreen?.visible && !startScreen.stadiumPeek) ||
          (appMode === 'online_lobby' && onlineScreen?.visible) ||
          appMode === 'draft' || appMode === 'side_select' || // the draft and Twierdza have their own static backdrop
          appMode === 'fortress' ||
          appMode === 'achievements' || // OSIĄGNIĘCIA: Wisła Cards draws its own stage
          appMode === 'venue_tv' || // STREFA on the TV: the board covers the screen
          appMode === 'comeback_menu'; // POWROTY NA REYMONTA's picker: its own backdrop
        if (!opaqueMenu) world.syncState(null, dt);
        touchControls?.update(null);
        goalLine?.update(null, 0, { allowed: false }); // menus: nothing on screen

      }
    };
    rafId = requestAnimationFrame(tick);

    window.addEventListener('beforeunload', () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onMuteKey);
      window.removeEventListener('keydown', onPhotoKey);
      fortressFinale?.dispose();
      engine?.dispose?.();
      menuMusic?.dispose?.();
      mayhemMusic?.dispose?.();
      audio?.dispose?.();
      world?.dispose?.();
      draftScreen?.dispose?.();
      matchHud?.dispose?.();
      touchControls?.dispose?.();
      celebrations?.dispose?.();
      onlineCine?.dispose?.();
      onlineScuffle?.dispose?.();
      onlineDuels?.dispose?.();
      duels?.dispose?.();
      superShot?.dispose?.();
      hyperShot?.dispose?.();
      rivalShot?.dispose?.();
      superTackle?.dispose?.();
      foulCam?.dispose?.();
      scuffle?.dispose?.();
      varReview?.dispose?.();
      onlineVar?.dispose?.();
      passCombo?.dispose?.();
      playCuesHud?.dispose?.();
      goalLine?.dispose?.();
      // a match under way: the seat is kept (the server waits for a reconnect; a reload gets back in)
      onlineClient?.disconnect?.({ keepSeat: onlineMatchActive && !onlineSpectating });
      onlineScreen?.dispose?.();
      onlineSuperFx?.dispose?.();
      pingBadgeEl?.remove();
      dcBannerEl?.remove();
      setPieceHud?.dispose?.();
      replay?.dispose?.();
      intro?.dispose?.();
      weatherAmbience.dispose();
    });
  } catch (err) {
    console.error('[HEJ WISŁA GOOOL!] Błąd uruchamiania gry:', err);
    document.getElementById('loading-overlay')?.classList.add('is-error');
    setLoadingProgress(100, t('Nie udało się uruchomić gry: {error}', { error: err?.message || err }));
  }
}

bootstrap();
