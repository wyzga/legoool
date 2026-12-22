import {
  WISLA_CREST_IMG,
  TEAM_NAMES,
  escapeHtml,
  isGoalkeeperPlayer,
  getShirtNumber,
  getSurname,
  getPlayerPortraitUrl,
  getTeamPortraitUrl,
  formatClock,
  icon,
  keyCap,
  actionKeyCap,
  actionPadGlyph,
  arrowKeys,
  padGlyph,
} from './playerHelpers.js';
import { renderMatchSummary, mountMatchSummary } from './matchSummary.js';
import { renderControlsTableHtml, renderTouchLayoutSwitch } from './controlsReference.js';
import { setTouchLayout, onTouchLayoutChange } from '../game/touchLayout.js';
import './closingTension.css';
import './advantage.css';
import './retroHud.css';

/** A count shown in HUD markup: only a real number gets in (online state is data from the network). */
const n0 = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);
import { TEAM_IDENTITY, isWislaSide } from '../game/teamIdentity.js';
import { isRivalGoalSilence } from '../game/rivalGoalSilence.js';
import { TACTIC_META } from '../game/tactics.js';
import { SHOT_TUNING, BLIND_PITCH } from '../game/constants.js';
import { tieWinner } from '../game/shootout.js';
import { clipSharesFile } from '../game/goalClips.js';
import { t } from '../i18n.js';
import { currentEra } from '../game/retroEra.js';
import { isFpsLimited, toggleFpsLimit, onFpsCapChange } from '../game/frameLimit.js';

/** Crest of a side: the Wisła crest, or the visiting club's procedural crest (Twierdza Reymonta). */
function teamCrestImg(team) {
  const url = TEAM_IDENTITY[team]?.crestUrl;
  return url ? `<img class="crest" src="${url}" alt="" width="100" height="120" decoding="async" />` : WISLA_CREST_IMG;
}

/** A modal's buttons the pad can reach (AMP FUTBOL hides the draft one, styles.css body.is-amp). */
function shownButtons(modal) {
  const amp = document.body.classList.contains('is-amp');
  return Array.from(modal.querySelectorAll('.modal-btn')).filter((b) => !(amp && b.dataset.action === 'to-draft'));
}

/** "Wygrywają Czerwoni" / "Wygrywa Wisła" / "Wygrywają Żubry". */
function winnerHeadline(team) {
  if (isWislaSide() && team === 'red') return t('Wygrywa Wisła');
  if (TEAM_IDENTITY.blue.guest && team === 'blue') return t('Wygrywa Calcio');
  return t('Wygrywają {team}', { team: TEAM_NAMES[team].short || TEAM_NAMES[team].full });
}
import { mountLiveMinifig } from './liveMinifig.js';

const CAMERA_LABELS = {
  broadcast: t('Transmisja'),
  live: t('Na żywo'),
  action: t('Akcja'),
  tactical: t('Taktyczna'),
  pitch: t('Murawa'),
  top: t('Z góry'),
};

// Portraits start hidden and are revealed only once a real image has decoded,
// so a missing file never flashes a broken-image box.
function loadPortrait(img, url, fallback) {
  if (!img) return;
  img.hidden = true;
  img.onload = () => {
    img.hidden = false;
  };
  img.onerror = () => {
    if (fallback && !img.dataset.triedFallback) {
      img.dataset.triedFallback = '1';
      img.src = fallback;
    } else {
      img.hidden = true;
    }
  };
  delete img.dataset.triedFallback;
  if (url) img.src = url;
  else if (fallback) img.src = fallback;
}

const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const EASE_IN = 'cubic-bezier(0.7, 0, 0.84, 0)';

const MINIMAP_W = 180;
const MINIMAP_H = 114;
// KLIP GOLA: the share mark on a goal minute in the full-time scorers
const CLIP_SAVE_ICON = '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.75v9.5M6.75 9L10 12.25 13.25 9"/><path d="M3.75 13.5v2.75h12.5V13.5"/></svg>';
const CLIP_SAVED_ICON = '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>';
const CLIP_ICON = '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 12.25V2.75M6.75 6L10 2.75 13.25 6"/><path d="M7 8.25H4.75v8.5h10.5v-8.5H13"/></svg>';

// Full control reference lives in src/ui/controlsReference.js (shared with StartScreen).

// Compact, contextual hints for the bottom-right corner
const HINTS = {
  kb: {
    attack: [
      ['D', t('Strzał')],
      ['S', t('Podanie')],
      ['W', t('Na dobieg')],
      ['A', 'Lob'],
      ['R', t('Zwód')],
      ['E', 'Sprint'],
    ],
    defend: [
      ['D', t('Odbiór')],
      ['A', t('Wślizg')],
      ['S', t('Krycie')],
      ['Q', t('Zmiana')],
      ['W', t('Wyjście GK')],
      ['E', 'Sprint'],
    ],
  },
  pad: {
    attack: [
      ['x', t('Strzał')],
      ['a', t('Podanie')],
      ['y', t('Na dobieg')],
      ['b', 'Lob'],
      ['rs', t('Zwód')],
      ['rt', 'Sprint'],
    ],
    defend: [
      ['x', t('Odbiór')],
      ['b', t('Wślizg')],
      ['a', t('Krycie')],
      ['lb', t('Zmiana')],
      ['y', t('Wyjście GK')],
      ['rt', 'Sprint'],
    ],
  },
};

// Red set pieces (setPieces.js): a short title + the keys that play it (A / D cross a corner, S short, ...)
const SET_PIECE_HINTS = {
  corner: {
    title: { kb: t('Rzut rożny — dośrodkuj (A/D)'), pad: t('Rzut rożny — dośrodkuj') },
    kb: [['A', t('Dośrodkowanie')], ['S', t('Krótko')], ['W', t('Na dobieg')]],
    pad: [['b', t('Dośrodkowanie')], ['a', t('Krótko')], ['y', t('Na dobieg')]],
  },
  throw_in: {
    title: { kb: t('Aut — podaj (S/A)'), pad: t('Aut — podaj') },
    kb: [['S', t('Krótko')], ['A', t('Daleko')], ['W', t('Na dobieg')]],
    pad: [['a', t('Krótko')], ['b', t('Daleko')], ['y', t('Na dobieg')]],
  },
  goal_kick: {
    title: { kb: t('Rzut od bramki (S/A)'), pad: t('Rzut od bramki') },
    kb: [['S', t('Krótko')], ['A', t('Daleko')]],
    pad: [['a', t('Krótko')], ['b', t('Daleko')]],
  },
  // fouls (fouls.js + setPieces.js): penalty / direct free kick = aim, hold shoot, release in the green
  penalty: {
    title: { kb: t('Rzut karny — celuj, przytrzymaj D'), pad: t('Rzut karny — celuj, przytrzymaj') },
    kb: [['@arrows', t('Celuj')], ['D', t('Siła (puść w zielonym)')], ['A', t('Panenka')]],
    pad: [['ls', t('Celuj')], ['x', t('Siła (puść w zielonym)')], ['b', t('Panenka')]],
  },
  free_kick: {
    title: { kb: t('Rzut wolny — celuj, podkręć, strzel'), pad: t('Rzut wolny — celuj, podkręć, strzel') },
    kb: [['@arrows', t('Celuj')], ['Q', t('◀ Podkręć')], ['E', t('Podkręć ▶')], ['D', t('Strzał')], ['S', t('Krótko')], ['A', t('Wrzutka')]],
    pad: [['ls', t('Celuj')], ['lb', t('◀ Podkręć')], ['rb', t('Podkręć ▶')], ['x', t('Strzał')], ['a', t('Krótko')], ['b', t('Wrzutka')]],
  },
  free_kick_quick: {
    title: { kb: t('Rzut wolny (S/A)'), pad: t('Rzut wolny') },
    kb: [['S', t('Krótko')], ['A', t('Daleko')], ['W', t('Na dobieg')]],
    pad: [['a', t('Krótko')], ['b', t('Daleko')], ['y', t('Na dobieg')]],
  },
  penalty_keeper: {
    title: { kb: t('Karny dla rywali — wybierz stronę bramkarza'), pad: t('Karny dla rywali — wybierz stronę') },
    kb: [['left', t('Lewo')], ['up', t('Środek')], ['right', t('Prawo')]],
    pad: [['ls', t('Lewo / środek / prawo')]],
  },
};

export class MatchHud {
  constructor(
    containerEl,
    {
      gkManifest = null,
      getScreenBasis = null,
      onToggleMute,
      onCycleCamera,
      onTogglePause,
      onResume,
      onRematch,
      onReturnToDraft,
      onReturnToMenu = null, // Wiślacki mecz: pause / full time -> the main menu
      onTactic = null, // the tactic chip: ask for the next plan (tactics.js)
      getMatchSummary = null, // full-time stats / ratings (src/game/matchStats.js getSummary)
      hasGoalClip = null, // KLIP GOLA (game/goalClips.js): (scorer index) -> a clip of that goal exists
      onShareGoalClip = null, // (scorer index): share / download it
      getHighlightReel = null, // SKRÓT MECZU (game/highlightReel.js): () => null | { ready } (ready = the file is made)
      onHighlightReel = null, // make the reel / share the made one
      onFortressAction = null, // Twierdza Reymonta full-time buttons: ('next' | 'retry' | 'menu')
    }
  ) {
    this.onFortressAction = onFortressAction;
    this._fortress = null; // { matchNo, total, club } during a Twierdza Reymonta match
    this._fortressOutcome = null; // FortressRun.recordResult() of the match that just ended
    this.containerEl = containerEl;
    this.gkManifest = gkManifest;
    this.getMatchSummary = typeof getMatchSummary === 'function' ? getMatchSummary : null;
    this.hasGoalClip = typeof hasGoalClip === 'function' ? hasGoalClip : () => false;
    this._savedClips = new Set(); // goal indexes whose clip went to Downloads (the tick on the minute)
    this._savedNote = ''; // the line under the scorers (markClipSaved / showSavedNote)
    this.onShareGoalClip = onShareGoalClip;
    this.getHighlightReel = typeof getHighlightReel === 'function' ? getHighlightReel : () => null;
    this.onHighlightReel = onHighlightReel;
    this._summaryApi = null;
    this.getScreenBasis = typeof getScreenBasis === 'function' ? getScreenBasis : null;
    this.onToggleMute = onToggleMute;
    this.onCycleCamera = onCycleCamera;
    this.onTogglePause = onTogglePause;
    this.onResume = onResume;
    this.onRematch = onRematch;
    this.onReturnToDraft = onReturnToDraft;
    this.onReturnToMenu = onReturnToMenu;
    this.onTactic = onTactic;
    this._myTeam = 'red'; // whose plan the tactic chip shows (online: setMyTeam)

    this._lastControlledId = null;
    this._lastScoreKey = '';
    this._lastClockText = '';
    this._lastHalfText = '';
    this._lastPaused = false;
    this._lastFulltime = false;
    this._lastHintKey = '';
    this._lastHasBall = null;
    this._goalTimer = null;
    this._toastTimer = null;
    this._cameraMode = 'broadcast';
    this._muted = false;
    this.gamepadInfo = { connected: false, isPlayStation: false, shortName: '' };
    this._modalBtnIndex = 0;

    this._els = {};
    this._handleClick = this._handleClick.bind(this);
    this._mount();
    this.hide();
  }

  _mount() {
    this.containerEl.innerHTML = `
      <div class="hud-root">
        <div class="hud-top">
          <div class="scorebug" role="region" aria-label="${t('Wynik meczu')}">
            <span class="sb-fortress-tag hidden" data-el="fortress-tag"></span>
            <span class="sb-crest">${WISLA_CREST_IMG}</span>
            <span class="sb-team sb-team-red">
              <span class="sb-names">
                <span class="sb-name-full" data-el="name-full-red">${TEAM_NAMES.red.full}</span>
                <span class="sb-name-code" aria-hidden="true" data-el="name-code-red">${TEAM_NAMES.red.code}</span>
                <span class="sb-nick hidden" data-el="nick-red"></span>
              </span>
              <span class="sb-reds" data-el="reds-red"></span>
              <span class="sb-doping" data-el="doping-red" title="${t('Doping: pełny pasek = kibice niosą drużynę')}"><i class="sb-doping-fill" data-el="doping-fill-red"></i></span>
            </span>
            <span class="sb-score">
              <span class="sb-digit" data-el="score-red">0</span>
              <span class="sb-sep" aria-hidden="true"></span>
              <span class="sb-digit" data-el="score-blue">0</span>
            </span>
            <span class="sb-team sb-team-blue">
              <span class="sb-names">
                <span class="sb-name-full" data-el="name-full-blue">${TEAM_NAMES.blue.full}</span>
                <span class="sb-name-code" aria-hidden="true" data-el="name-code-blue">${TEAM_NAMES.blue.code}</span>
                <span class="sb-nick hidden" data-el="nick-blue"></span>
              </span>
              <span class="sb-reds" data-el="reds-blue"></span>
              <span class="sb-doping" data-el="doping-blue" title="${t('Doping: pełny pasek = kibice niosą drużynę')}"><i class="sb-doping-fill" data-el="doping-fill-blue"></i></span>
            </span>
            <span class="sb-crest sb-crest-blue" data-el="crest-blue">${WISLA_CREST_IMG}</span>
            <span class="sb-clock">
              <span class="sb-time" data-el="clock">00:00</span>
              <span class="sb-half" data-el="half">${t('1. połowa')}</span>
            </span>
          </div>
          <div class="sb-shootout hidden" data-el="shootout" role="img" aria-label="${t('Rzuty karne')}"></div>
          <div class="sb-advantage hidden" data-el="advantage" role="status" aria-live="polite"><span class="sba-label" data-el="advantageLabel"></span><span class="sba-bar"><i></i></span><b class="sba-sec" data-el="advantageSec"></b></div>
          <div class="hud-event-toast" data-el="toast" role="status" aria-live="polite"></div>
        </div>

        <div class="hud-icon-controls">
          <span class="oemo-slot" data-el="emote-slot"></span>
          <span class="gamepad-pill hidden" data-el="gamepad-pill" title="${t('Sterowanie padem')}">
            ${icon('pad')}<span data-el="gamepad-name">Pad</span>
          </span>
          <button type="button" class="hud-tool-btn" data-action="toggle-mute" data-el="mute-btn" title="${t('Głośność (M wycisza)')}" aria-label="${t('Dźwięk')}">
            <span class="hud-tool-ico" data-el="mute-icon">${icon('sound')}</span>
          </button>
          <button type="button" class="hud-tool-btn hud-tool-wide hud-tactic-btn" data-action="tactic" data-el="tactic-btn" title="${t('Taktyka drużyny: kliknij, żeby zmienić')}" aria-label="${t('Taktyka')}">
            <span class="hud-tool-ico">${icon('bolt')}</span>
            <span class="hud-tool-label" data-el="tactic-label">${t('Normalnie')}</span>
            <span class="hud-tool-key" data-el="tactic-key">${actionKeyCap('T')}</span>
          </button>
          <button type="button" class="hud-tool-btn hud-tool-wide" data-action="cycle-camera" title="${t('Zmień kamerę')}" aria-label="${t('Kamera')}">
            <span class="hud-tool-ico">${icon('camera')}</span>
            <span class="hud-tool-label" data-el="camera-label">${t('Transmisja')}</span>
            <span class="hud-tool-key" data-el="camera-key">${actionKeyCap('C')}</span>
          </button>
          <button type="button" class="hud-tool-btn hud-tool-wide" data-action="toggle-pause" title="${t('Pauza')}" aria-label="${t('Pauza')}">
            <span class="hud-tool-ico">${icon('pause')}</span>
            <span class="hud-tool-key" data-el="pause-key">${keyCap('Esc')}</span>
          </button>
        </div>

        <div class="hud-player-card" data-el="player-card">
          <div class="hud-player-meta">
            <div class="hud-player-header">
              <span class="hud-player-num" data-el="player-num">9</span>
              <span class="hud-player-name" data-el="player-name">RODADO</span>
              <span class="hud-ball-pill" data-el="ball-pill" title="${t('Przy piłce')}">${icon('ball')}</span>
            </div>
            <div class="hud-meter-row">
              <div class="hud-meter-label">
                <span>${t('Kondycja')}</span>
                <span data-el="stamina-pct">100%</span>
              </div>
              <div class="hud-meter-track">
                <div class="hud-meter-fill hud-stamina-fill" data-el="stamina-fill" style="width: 100%"></div>
              </div>
            </div>
            <div class="hud-meter-row hud-power-row" data-el="power-row">
              <div class="hud-meter-label">
                <span data-el="power-label">${t('Siła strzału')}</span>
                <span class="hud-power-perfect" data-el="power-perfect" aria-live="polite"></span>
                <span data-el="power-pct">0%</span>
              </div>
              <div class="hud-meter-track hud-power-track">
                <div class="hud-meter-fill hud-power-fill" data-el="power-fill" style="width: 0%"></div>
                <div class="hud-power-sweet" data-el="power-sweet" hidden></div>
              </div>
            </div>
          </div>
        </div>

        <div class="hud-minimap-wrap" aria-label="${t('Minimapa boiska')}">
          <canvas class="hud-minimap-canvas" data-el="minimap" width="${MINIMAP_W}" height="${MINIMAP_H}"></canvas>
        </div>

        <div class="hud-controls-hint hidden" data-el="controls-hint" aria-label="${t('Sterowanie')}" hidden></div>

        <div class="goal-banner" data-el="goal-banner" aria-live="assertive">
          <div class="gb-inner">
            <div class="gb-flag"><span class="gb-word">Gooool!</span></div>
            <div class="gb-scorer">
              <span class="gb-portrait"><img data-el="goal-portrait" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" alt="" hidden /></span>
              <span class="gb-scorer-text">
                <span class="gb-name" data-el="goal-scorer-name">RODADO</span>
                <span class="gb-team" data-el="goal-team-kicker">${t('Czerwoni')}</span>
              </span>
              <span class="gb-minute" data-el="goal-minute">34'</span>
            </div>
            <div class="gb-score" data-el="goal-score-sub"></div>
          </div>
        </div>

        <div class="hud-tension" data-el="tension" aria-hidden="true"><i class="hud-tension-beat" data-el="tension-beat"></i></div>

        <div class="hud-modal-backdrop hud-pause hidden" data-el="pause-modal" role="dialog" aria-modal="true" aria-labelledby="hud-pause-title">
          <div class="pause-layout">
            <div class="pause-menu">
              <span class="pause-crest">${WISLA_CREST_IMG}</span>
              <h2 class="pause-title" id="hud-pause-title">${t('Pauza')}</h2>
              <div class="pause-score">
                <span class="ps-team ps-team-red" data-el="pause-name-red">${TEAM_NAMES.red.full}</span>
                <span class="ps-digits" data-el="pause-score">0 – 0</span>
                <span class="ps-team ps-team-blue" data-el="pause-name-blue">${TEAM_NAMES.blue.full}</span>
              </div>
              <div class="pause-meta" data-el="pause-meta">00:00 · ${t('1. połowa')}</div>
              <div class="pause-forfeit hidden" data-el="pause-forfeit" role="alertdialog" aria-labelledby="hud-forfeit-title">
                <h3 class="pause-forfeit-title" id="hud-forfeit-title">${icon('warn')}<span>${t('Przerwanie meczu = porażka')}</span></h3>
                <p class="pause-forfeit-text" data-el="pause-forfeit-text"></p>
                <div class="pause-forfeit-actions">
                  <button type="button" class="modal-btn modal-btn-primary" data-action="forfeit-cancel">
                    ${icon('play')}<span>${t('Wróć do gry')}</span>
                  </button>
                  <button type="button" class="modal-btn modal-btn-danger" data-action="fortress-forfeit">
                    ${icon('close')}<span>${t('Przerwij i przegraj')}</span>
                  </button>
                </div>
              </div>
              <div class="modal-actions modal-actions-stack" data-el="pause-actions">
                <button type="button" class="modal-btn modal-btn-primary" data-action="resume">
                  ${icon('play')}<span data-el="pause-resume-label">${t('Wznów grę')}</span><span class="modal-btn-key" data-el="resume-glyph"></span>
                </button>
                <button type="button" class="modal-btn" data-action="rematch" data-el="pause-rematch">
                  ${icon('rematch')}<span>${t('Zacznij od nowa')}</span>
                </button>
                <button type="button" class="modal-btn" data-action="to-draft">
                  ${icon('shirt')}<span data-el="pause-to-draft-label">${t('Zmień składy')}</span>
                </button>
                <button type="button" class="modal-btn" data-action="to-menu" data-el="pause-to-menu">
                  ${icon('back')}<span>${t('Menu główne')}</span>
                </button>
                <button type="button" class="modal-btn pause-fps" data-action="fps" data-el="pause-fps" aria-pressed="${isFpsLimited()}">
                  ${icon('clock')}<span data-el="pause-fps-label">${isFpsLimited() ? t('Limit klatek: 60 kl./s') : t('Limit klatek: wyłączony')}</span>
                </button>
              </div>
              <div class="pause-touch-layout" data-el="pause-touch-layout"></div>
            </div>
            <div class="pause-controls" data-el="pause-controls"></div>
          </div>
        </div>

        <div class="hud-modal-backdrop hud-fulltime hidden" data-el="fulltime-modal" role="dialog" aria-modal="true" aria-label="${t('Koniec meczu')}">
          <div class="hud-modal-card ft-card" data-el="fulltime-content"></div>
        </div>
      </div>
    `;

    this.containerEl.querySelectorAll('[data-el]').forEach((node) => {
      this._els[node.dataset.el] = node;
    });
    // (the limit can be switched on the start screen too)
    onFpsCapChange(() => {
      this._els['pause-fps']?.setAttribute('aria-pressed', String(isFpsLimited()));
      const label = this._els['pause-fps-label'];
      if (label) label.textContent = isFpsLimited() ? t('Limit klatek: 60 kl./s') : t('Limit klatek: wyłączony');
    });

    this.containerEl.addEventListener('click', this._handleClick);
    this._setupMinimapCanvas();
    this._renderControlsTable();
    // STEROWANIE DOTYKIEM in the pause menu (CSS shows it on a touch screen only)
    const renderTouchLayout = () => {
      const el = this._els['pause-touch-layout'];
      if (el) el.innerHTML = renderTouchLayoutSwitch();
    };
    renderTouchLayout();
    this._offTouchLayout?.();
    this._offTouchLayout = onTouchLayoutChange(renderTouchLayout);
    this._renderHints(false, true);
  }

  _setupMinimapCanvas(vertical = false) {
    const canvas = this._els.minimap;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._minimapDpr = dpr;
    this._minimapVertical = vertical;
    canvas.width = (vertical ? MINIMAP_H : MINIMAP_W) * dpr;
    canvas.height = (vertical ? MINIMAP_W : MINIMAP_H) * dpr;
    canvas.closest('.hud-minimap-wrap')?.classList.toggle('is-vertical', vertical);
    this._minimapCtx = canvas.getContext('2d');
  }

  _handleClick(event) {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    btn.blur();
    const action = btn.dataset.action;
    if (action === 'toggle-mute') this.onToggleMute?.(btn); // opens the volume panel by the button
    else if (action === 'cycle-camera') this.onCycleCamera?.();
    else if (action === 'tactic') this.onTactic?.();
    else if (action === 'toggle-pause') this.onTogglePause?.();
    else if (action === 'resume') this.onResume?.();
    else if (action === 'rematch') this.onRematch?.();
    else if (action === 'fps') toggleFpsLimit(); // (the label follows: onFpsCapChange)
    else if (action === 'share-clip') this.onShareGoalClip?.(Number(btn.dataset.clip));
    else if (action === 'highlight-reel') this.onHighlightReel?.();
    else if (action === 'touch-layout') setTouchLayout(btn.dataset.layout); // the switch re-renders itself
    else if (action === 'to-menu') this.onReturnToMenu?.();
    else if (action === 'to-draft') {
      // Twierdza Reymonta / online: leaving a match in progress is a defeat (online: a walkover), ask first
      // (never in TRENING / POWROTY: leaving those costs nothing)
      // (OGLĄDANIE: a watcher just leaves the stands)
      if ((this._fortress || (this._online && !this._online.watch)) && !this._training && !this._comeback && !this._lastFulltime) this._showForfeitConfirm(true);
      else this.onReturnToDraft?.();
    } else if (action === 'forfeit-cancel') {
      this._showForfeitConfirm(false);
      this.onResume?.();
    } else if (action.startsWith('fortress-')) this.onFortressAction?.(action.slice(9));
  }

  /** Pause menu: "Przerwanie meczu = porażka" warning instead of the regular buttons (Twierdza). */
  _showForfeitConfirm(on) {
    const box = this._els['pause-forfeit'];
    if (!box) return;
    this._forfeitConfirm = Boolean(on);
    if (on && this._online) {
      this._els['pause-forfeit-text'].innerHTML = this._online.quick
        ? t('Wyjście teraz to przegrana walkowerem i ucieczka z meczu. Za kolejne ucieczki w ciągu doby dostajesz przerwę od szybkich meczów. Na pewno?')
        : t('Wyjście teraz to przegrana walkowerem. Na pewno?');
    } else if (on) {
      const f = this._fortress;
      const [red, blue] = (this._lastScoreKey || '0:0').split(':').map(Number);
      const rule = blue > red
        ? t('Zostanie zapisany obecny wynik <b>{score}</b>.', { score: `${red}:${blue}` })
        : t('Zostanie zapisany walkower <b>0:3</b>.');
      this._els['pause-forfeit-text'].innerHTML = t('Twierdza padnie w meczu <b>{no}/{total}</b> z {club}. {rule} Na pewno?', {
        no: f.matchNo,
        total: f.total,
        club: escapeHtml(f.club?.name || ''),
        rule,
      });
    }
    box.classList.toggle('hidden', !on);
    this._els['pause-actions']?.classList.toggle('hidden', Boolean(on));
    // pad focus: "Wróć do gry" first in the warning (the safe choice)
    const btns = this._getActiveModalButtons().btns.filter((b) => !b.closest('.hidden'));
    this._modalBtnIndex = on ? Math.max(0, btns.findIndex((b) => b.dataset.action === 'forfeit-cancel')) : 0;
    this._updateModalFocus();
  }

  /** SZYBKIE REAKCJE (onlineEmotes.js): the full-time card is up. */
  isFullTimeOpen() {
    const m = this._els['fulltime-modal'];
    return Boolean(m && !m.classList.contains('hidden'));
  }

  /** SZYBKIE REAKCJE: where the bubble button docks (the tool row in the match, the buttons at full time). */
  emoteSlot(fullTime = this.isFullTimeOpen()) {
    if (!this._online || this._online.tv || this._online.watch) return null;
    return fullTime ? this._els['fulltime-content']?.querySelector('[data-ft-emote-slot]') || null : this._els['emote-slot'] || null;
  }

  /** SZYBKIE REAKCJE: what a bubble sits next to (the scorebug; at full time the card's scoreline). */
  emoteAnchor(fullTime = this.isFullTimeOpen()) {
    return fullTime ? this._els['fulltime-content']?.querySelector('.ft-board') || null : this.containerEl.querySelector('.scorebug');
  }

  /**
   * Match context: null = friendly; { fortress: { matchNo, total, club } } = Twierdza Reymonta.
   * Refreshes the names / crests from the team identity (src/game/teamIdentity.js).
   */
  setMatchContext(ctx = null) {
    this._fortress = ctx?.fortress || null;
    this._online = ctx?.online || null; // { quick, nicks: { red, blue } }: an online match (leaving = walkover)
    // STREFA NA TELEWIZORZE: the big screen only watches (no pause, tactic or player card; no buttons at full time)
    this.containerEl.querySelector('.hud-root')?.classList.toggle('is-tv', Boolean(this._online?.tv));
    // OGLĄDANIE: somebody watching a room's match with its code: no tactic or player card, a menu to leave by
    this.containerEl.querySelector('.hud-root')?.classList.toggle('is-watch', Boolean(this._online?.watch));
    this._fortressOutcome = null;
    this.applyTeamIdentity();
  }

  /** Result of the Twierdza match that just ended (shown in the full-time card). */
  setFortressOutcome(outcome) {
    this._fortressOutcome = outcome || null;
  }

  applyTeamIdentity() {
    const set = (key, text) => {
      if (this._els[key]) this._els[key].textContent = text;
    };
    set('name-full-red', TEAM_NAMES.red.full);
    set('name-code-red', TEAM_NAMES.red.code);
    set('name-full-blue', TEAM_NAMES.blue.full);
    set('name-code-blue', TEAM_NAMES.blue.code);
    set('pause-name-red', TEAM_NAMES.red.full);
    set('pause-name-blue', TEAM_NAMES.blue.full);
    // online: the players' nicknames under the team names (the server already cleaned them)
    for (const team of ['red', 'blue']) {
      const el = this._els[`nick-${team}`];
      if (!el) continue;
      const nick = String(this._online?.nicks?.[team] || '').trim();
      el.textContent = nick;
      el.title = nick;
      el.classList.toggle('hidden', !nick);
    }
    if (this._els['crest-blue']) this._els['crest-blue'].innerHTML = teamCrestImg('blue');
    const tag = this._els['fortress-tag'];
    if (tag) {
      const f = this._fortress;
      tag.classList.toggle('hidden', !f);
      tag.innerHTML = f ? `${icon('tower')}<span>${t('Twierdza')}</span><b>${f.matchNo}/${f.total}</b>` : '';
    }
    // pause menu: no restart from 0:0 in the fortress; "Zmień składy" leaves to the ladder
    this._els['pause-rematch']?.classList.toggle('hidden', Boolean(this._fortress || this._online));
    // Wiślacki mecz: straight out to the main menu (training, Twierdza and online have their own way out)
    this._els['pause-to-menu']?.classList.toggle('hidden', Boolean(this._training || this._comeback || this._fortress || this._online));
    // TRENING has no replays and no closing tension: their switches would do nothing there
    this._els['pause-actions']?.querySelectorAll('.replay-toggle:not([data-action="toggle-ultra2"])').forEach((b) => b.classList.toggle('hidden', Boolean(this._training)));
    set(
      'pause-to-draft-label',
      this._training
        ? t('Wyjdź z treningu')
        : this._comeback
          ? t('Wyjdź z wyzwania')
          : this._fortress
            ? t('Przerwij mecz')
            : this._online?.watch
              ? t('Przestań oglądać')
              : this._online
                ? t('Opuść mecz')
                : t('Zmień składy')
    );
    set('pause-resume-label', this._online?.watch ? t('Oglądaj dalej') : t('Wznów grę')); // OGLĄDANIE: nothing to resume, only to watch
    if (this._forfeitConfirm) this._showForfeitConfirm(false);
  }

  _pad(btn) {
    // 'rb+x' = combo: hold the first button, press the second
    if (String(btn).includes('+')) {
      return String(btn)
        .split('+')
        .map((b) => padGlyph(b, this.gamepadInfo.isPlayStation))
        .join('<span class="or">+</span>');
    }
    return padGlyph(btn, this.gamepadInfo.isPlayStation);
  }

  /** Keyboard key cap; 'Shift+D' = combo of caps. */
  _kb(key) {
    const k = String(key);
    if (k.length > 1 && k.includes('+')) {
      return k
        .split('+')
        .map((part) => keyCap(part))
        .join('<span class="or">+</span>');
    }
    return keyCap(k);
  }

  _renderControlsTable() {
    const el = this._els['pause-controls'];
    if (!el) return;
    const padActive = this.gamepadInfo.connected;
    el.innerHTML = `
      <span class="jg-kicker">${t('Klawiatura i pad')}</span>
      <h3 class="jg-title">${t('Sterowanie')}</h3>
      ${renderControlsTableHtml({ padActive, isPlayStation: this.gamepadInfo.isPlayStation })}`;

    const resumeGlyph = this._els['resume-glyph'];
    if (resumeGlyph) resumeGlyph.innerHTML = padActive ? this._pad('b') : keyCap('Esc');
  }

  _renderHints(hasBall, force = false) {
    const el = this._els['controls-hint'];
    if (!el) return;
    // Live-play control legend is hidden on screen during matches (full controls stay in the Pause menu)
    el.hidden = true;
    el.classList.add('hidden');
    if (el.innerHTML) el.innerHTML = '';
    return;
  }

  setMuted(muted) {
    this._muted = Boolean(muted);
    if (this._els['mute-icon']) {
      this._els['mute-icon'].innerHTML = icon(this._muted ? 'mute' : 'sound');
    }
    if (this._els['mute-btn']) {
      this._els['mute-btn'].classList.toggle('is-muted', this._muted);
      this._els['mute-btn'].setAttribute('aria-pressed', String(this._muted));
    }
  }

  setCameraMode(mode) {
    this._cameraMode = mode || 'broadcast';
    if (this._els['camera-label']) {
      this._els['camera-label'].textContent = CAMERA_LABELS[this._cameraMode] || this._cameraMode;
    }
  }

  setGamepadStatus(info) {
    this.gamepadInfo = info
      ? {
          connected: Boolean(info.connected),
          isPlayStation: Boolean(info.isPlayStation),
          shortName: info.shortName || 'Gamepad',
        }
      : { connected: false, isPlayStation: false, shortName: '' };

    const connected = this.gamepadInfo.connected;
    const pill = this._els['gamepad-pill'];
    if (pill) {
      pill.classList.toggle('hidden', !connected);
      if (connected && this._els['gamepad-name']) {
        this._els['gamepad-name'].textContent = this.gamepadInfo.shortName || 'Pad';
      }
    }
    this.containerEl.querySelector('.hud-root')?.classList.toggle('has-pad', connected);

    if (this._els['camera-key']) this._els['camera-key'].innerHTML = connected ? actionPadGlyph('back', this.gamepadInfo.isPlayStation) : actionKeyCap('C');
    if (this._els['tactic-key']) this._els['tactic-key'].innerHTML = connected ? actionPadGlyph('lt', this.gamepadInfo.isPlayStation) : actionKeyCap('T');
    if (this._els['pause-key']) this._els['pause-key'].innerHTML = connected ? this._pad('start') : keyCap('Esc');

    this._renderControlsTable();
    this._renderHints(Boolean(this._lastHasBall), true);
    this._updateModalFocus();
  }

  _getActiveModalButtons() {
    const pauseModal = this._els['pause-modal'];
    const fulltimeModal = this._els['fulltime-modal'];
    if (fulltimeModal && !fulltimeModal.classList.contains('hidden')) {
      return { kind: 'fulltime', btns: shownButtons(fulltimeModal) };
    }
    if (pauseModal && !pauseModal.classList.contains('hidden')) {
      return { kind: 'pause', btns: shownButtons(pauseModal) };
    }
    return { kind: null, btns: [] };
  }

  _updateModalFocus() {
    const allBtns = this.containerEl?.querySelectorAll('.modal-btn') || [];
    allBtns.forEach((b) => b.classList.remove('is-pad-focus'));
    if (!this.gamepadInfo.connected) return;
    const btns = this._getActiveModalButtons().btns.filter((b) => !b.closest('.hidden'));
    if (btns.length === 0) return;
    this._modalBtnIndex = ((this._modalBtnIndex % btns.length) + btns.length) % btns.length;
    btns[this._modalBtnIndex].classList.add('is-pad-focus');
    btns[this._modalBtnIndex].scrollIntoView?.({ block: 'nearest' }); // full-time card scrolls on phones
  }

  handleGamepadNav(nav) {
    if (!nav) return;
    if (!this.gamepadInfo.connected) {
      this.gamepadInfo.connected = true;
      this.setGamepadStatus(this.gamepadInfo);
    }

    const { kind, btns: allBtns } = this._getActiveModalButtons();
    const btns = allBtns.filter((b) => !b.closest('.hidden'));
    if (!kind || btns.length === 0) return;

    if (kind === 'pause' && nav.cancel && this._forfeitConfirm) {
      this._showForfeitConfirm(false);
      return;
    }
    if (kind === 'pause' && nav.cancel) {
      this.onResume?.();
      return;
    }

    // Full time: LB / RB flip the summary tabs (Statystyki / Oceny), Start = rematch
    if (kind === 'fulltime' && (nav.lb || nav.rb) && this._summaryApi) {
      this._summaryApi.cycleTab(nav.rb ? 1 : -1);
      return;
    }
    if (kind === 'fulltime' && nav.start) {
      (btns.find((b) => b.classList.contains('modal-btn-primary')) || btns[0])?.click();
      return;
    }

    if (nav.dx || nav.dy) {
      const step = nav.dx ? Math.sign(nav.dx) : Math.sign(nav.dy);
      this._modalBtnIndex = ((this._modalBtnIndex + step) % btns.length + btns.length) % btns.length;
      this._updateModalFocus();
      return;
    }

    if (nav.confirm || (kind === 'fulltime' && nav.start)) {
      const target = btns[this._modalBtnIndex] || btns[0];
      target?.click();
    }
  }

  /**
   * Zmienna pogoda: "Pogoda · Zaczyna padać" on the event toast. Waits while another toast or a
   * super / hiper shot film holds the screen (a weather change is never urgent), then shows it.
   */
  showWeatherCaption(text, durationMs = 3400) {
    clearTimeout(this._wxCaptionTimer);
    let tries = 0;
    const show = () => {
      this._wxCaptionTimer = null;
      const el = this._els.toast;
      if (!el || !text) return;
      const cls = document.body.classList;
      const busy = el.classList.contains('is-visible') || cls.contains('ss-cine') || cls.contains('hs-cine');
      if (busy && tries++ < 24) {
        this._wxCaptionTimer = setTimeout(show, 600);
        return;
      }
      this.showToast(text, durationMs);
      el.innerHTML = `<span class="hud-toast-kicker">${t('Pogoda')}</span>${escapeHtml(text)}`;
    };
    show();
  }

  /** IDEALNY MOMENT STRZAŁU: our shot was released in the sweet spot -> a short green flash on the power row. */
  flashPerfectShot() {
    const row = this._els['power-row'];
    const tag = this._els['power-perfect'];
    if (!row || !tag) return;
    tag.textContent = t('Idealnie!');
    row.classList.remove('is-perfect');
    void row.offsetWidth; // restart the animation
    row.classList.add('is-perfect');
    clearTimeout(this._perfectTimer);
    this._perfectTimer = setTimeout(() => {
      row.classList.remove('is-perfect');
      tag.textContent = '';
    }, 1000);
  }

  showToast(text, durationMs = 1700) {
    const el = this._els.toast;
    if (!el || !text) return;
    el.textContent = text;
    el.classList.remove('is-visible');
    void el.offsetWidth;
    el.classList.add('is-visible');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, durationMs);
  }

  showGoalBanner(goalInfo) {
    const banner = this._els['goal-banner'];
    if (!banner || !goalInfo) return;

    const team = goalInfo.team === 'blue' ? 'blue' : 'red';
    const player = goalInfo.player || goalInfo.scorer || null;
    const minute = goalInfo.minute != null ? `${goalInfo.minute}'` : '';
    const score = goalInfo.score || null;

    banner.classList.toggle('is-blue', team === 'blue');
    // Twierdza Reymonta: a goal for the visitors gets a quiet strip ("Gol", club colour, no party)
    const subdued = isRivalGoalSilence(team);
    banner.classList.toggle('is-subdued', subdued);
    const word = banner.querySelector('.gb-word');
    // MECZE Z KRONIKI (retroHud.css): 1979's caption says GOL!, 1932's newsreel card Bramka!
    const era = currentEra();
    if (word) word.textContent = subdued ? t('Gol') : era === 1932 ? t('Bramka!') : era === 1979 ? t('GOL!') : 'Gooool!';
    this._els['goal-team-kicker'].textContent = TEAM_NAMES[team].full;

    const img = this._els['goal-portrait'];
    if (player) {
      const portrait = getPlayerPortraitUrl(player, team, this.gkManifest);
      const fallback = getTeamPortraitUrl(player, team);
      loadPortrait(img, portrait, fallback);
      // live minifig: the scorer celebrates in the pop-up (an own goal just stands there)
      const kitTeam = goalInfo.isOwnGoal ? (team === 'red' ? 'blue' : 'red') : team;
      this._goalMinifig ??= mountLiveMinifig(img, { framing: 'bust', fps: 0 });
      this._goalMinifig?.setPlayer(player, kitTeam);
      if (!goalInfo.isOwnGoal && !subdued) this._goalMinifig?.celebrate(undefined, { sound: false });
      img.parentElement?.classList.remove('hidden');
      const num = getShirtNumber(player);
      const ogTag = goalInfo.isOwnGoal ? ` ${t('(sam.)')}` : '';
      this._els['goal-scorer-name'].innerHTML = `<span class="gb-num">${escapeHtml(num)}</span>${escapeHtml(
        getSurname(player)
      )}${escapeHtml(ogTag)}`;
    } else {
      img.parentElement?.classList.add('hidden');
      this._els['goal-scorer-name'].textContent = TEAM_NAMES[team].full;
    }

    // how it went in (aerials.js): "57' · głową"
    const how = { header: t('głową'), dive: t('szczupakiem'), volley: t('z woleja'), scissor: t('nożycami'), bicycle: t('przewrotką') }[goalInfo.style] || '';
    this._els['goal-minute'].textContent = how && minute ? `${minute} · ${how}` : minute;
    this._els['goal-minute'].classList.toggle('hidden', !minute);
    if (score) {
      this._els['goal-score-sub'].innerHTML = `
        <span class="gb-code gb-code-red">${TEAM_NAMES.red.code}</span>
        <span class="gb-digits">${n0(score.red)}<span class="gb-dash">–</span>${n0(score.blue)}</span>
        <span class="gb-code gb-code-blue">${TEAM_NAMES.blue.code}</span>`;
    }

    banner.classList.remove('is-visible');
    void banner.offsetWidth;
    banner.classList.add('is-visible');
    if (this._goalTimer) clearTimeout(this._goalTimer);
    this._goalTimer = setTimeout(() => {
      banner.classList.remove('is-visible');
    }, 2600);
  }

  hideGoalBanner() {
    if (this._goalTimer) {
      clearTimeout(this._goalTimer);
      this._goalTimer = null;
    }
    this._els['goal-banner']?.classList.remove('is-visible');
  }

  /**
   * Doping meters along the bottom edge of the team blocks (momentum.js): fills with good moments, a full
   * one turns gold and runs down while the team is carried by the crowd.
   */
  _renderDoping(m) {
    for (const team of ['red', 'blue']) {
      const box = this._els[`doping-${team}`];
      const fill = this._els[`doping-fill-${team}`];
      if (!box || !fill) continue;
      const boost = m?.boost?.[team] || 0;
      const v = boost > 0 ? boost / (m.boostSec || 7) : m ? m[team] || 0 : 0;
      const pct = Math.round(Math.max(0, Math.min(1, v)) * 100);
      const key = `${pct}|${boost > 0}`;
      if (this._lastDoping?.[team] === key) continue;
      (this._lastDoping ||= {})[team] = key;
      fill.style.transform = `scaleX(${pct / 100})`;
      box.classList.toggle('is-boost', boost > 0);
      box.classList.toggle('is-near', boost <= 0 && pct >= 75);
    }
  }

  setMyTeam(team) {
    this._myTeam = team === 'blue' ? 'blue' : 'red';
    this._lastTactic = null;
  }

  /** Tactic chip in the tools row: the plan of the user's team (tactics.js). */
  _renderTactic(tactics) {
    const key = tactics?.[this._myTeam] || 'balanced';
    if (key === this._lastTactic) return;
    this._lastTactic = key;
    const meta = TACTIC_META[key] || TACTIC_META.balanced;
    if (this._els['tactic-label']) this._els['tactic-label'].textContent = meta.short;
    this._els['tactic-btn']?.classList.toggle('is-set', key !== 'balanced');
    this._els['tactic-btn']?.setAttribute('aria-label', t('Taktyka: {label}', { label: meta.label }));
  }

  /** Penalty shootout strip under the scorebug: one row per team, a dot per kick (scored / missed / next). */
  /**
   * PRZYWILEJ KORZYŚCI (game/fouls.js): the amber tag under the scorebug while the referee lets play run on
   * after a foul. adv = { team, left, dur } while the window runs (the bar drains, seconds count down), then
   * { team, ended: 'played' } for ~1 s: "GRAMY DALEJ!". A called-back advantage just clears it (the free-kick
   * whistle and toast take over).
   */
  _renderAdvantage(adv) {
    const el = this._els.advantage;
    if (!el) return;
    const key = adv ? (adv.ended ? `e|${adv.team}` : `r|${adv.team}|${Math.ceil(adv.left * 10)}`) : '';
    if (key === this._lastAdvantageKey) return;
    this._lastAdvantageKey = key;
    if (!adv) {
      el.classList.add('hidden');
      el.classList.remove('is-ended');
      return;
    }
    const running = !adv.ended;
    el.classList.remove('hidden', 'is-red', 'is-blue');
    el.classList.add(adv.team === 'blue' ? 'is-blue' : 'is-red');
    el.classList.toggle('is-ended', !running);
    const label = running ? t('PRZYWILEJ KORZYŚCI') : t('GRAMY DALEJ!');
    if (this._els.advantageLabel.textContent !== label) this._els.advantageLabel.textContent = label;
    const frac = running ? Math.max(0, Math.min(1, adv.left / (adv.dur || 1))) : 0;
    el.style.setProperty('--adv', frac.toFixed(3));
    this._els.advantageSec.textContent = running ? `${Math.max(0, adv.left).toFixed(1)}` : '';
  }

  _renderShootout(so) {
    const el = this._els.shootout;
    if (!el) return;
    const key = so ? `${so.kicks.length}|${so.next}|${so.done}` : '';
    if (key === this._lastShootoutKey) return;
    this._lastShootoutKey = key;
    if (!so) {
      el.classList.add('hidden');
      el.innerHTML = '';
      document.documentElement.style.removeProperty('--hud-so-shift');
      return;
    }
    const taken = (team) => so.kicks.filter((k) => k.team === team);
    const slots = Math.max(so.rounds || 5, taken('red').length + (so.next === 'red' ? 1 : 0), taken('blue').length + (so.next === 'blue' ? 1 : 0));
    const row = (team) => {
      const ks = taken(team);
      let dots = '';
      for (let i = 0; i < slots; i++) {
        const k = ks[i];
        const cls = k ? (k.scored ? 'is-goal' : 'is-miss') : i === ks.length && so.next === team ? 'is-next' : '';
        dots += `<i class="sbs-dot ${cls}"></i>`;
      }
      const code = escapeHtml(TEAM_NAMES[team].code || team);
      return `<span class="sbs-row is-${team}${so.winner === team ? ' is-winner' : ''}"><b class="sbs-code">${code}</b><span class="sbs-dots">${dots}</span><b class="sbs-n">${n0(team === 'red' ? so.red : so.blue)}</b></span>`;
    };
    el.innerHTML = `<span class="sbs-tab">${t('Karne')}</span><span class="sbs-rows">${row('red')}${row('blue')}</span>`;
    el.setAttribute('aria-label', t('Rzuty karne {r}:{b}', { r: n0(so.red), b: n0(so.blue) }));
    el.classList.remove('hidden');
    // phone layouts park the player card / set-piece panel right under the scorebug: they move down by the
    // strip (styles.css, setPiece.css read --hud-so-shift there; elsewhere it is unused)
    const shift = Math.ceil(el.offsetHeight + 4);
    document.documentElement.style.setProperty('--hud-so-shift', `${shift}px`);
  }

  /** ZMIANY W PRZERWIE: the man in a slot changed (same id): the player card is drawn again. */
  resetPlayerCard() {
    this._lastControlledId = null;
  }

  /**
   * KOŃCÓWKA NA STYKU (game/closingTension.js): the breathing vignette at the screen edges. level 0..1 (eased by
   * the caller), box 0..1 = the ball in a penalty area (darker, quicker breath), still = no breathing (LOW_END).
   */
  setTension(level, { box = 0, still = false } = {}) {
    const el = this._els.tension;
    if (!el) return;
    const on = level > 0.01;
    el.classList.toggle('is-on', on);
    el.classList.toggle('is-still', Boolean(still));
    el.style.setProperty('--tension', on ? level.toFixed(2) : '0');
    el.style.setProperty('--tension-box', box.toFixed(2));
  }

  /** One heartbeat: the vignette's edge throbs once (a CSS animation restarted). */
  pulseTension(box = 0) {
    const el = this._els['tension-beat'];
    if (!el || !this._els.tension?.classList.contains('is-on') || this._els.tension.classList.contains('is-still')) return;
    el.classList.remove('is-beat');
    void el.offsetWidth;
    el.style.setProperty('--beat-k', (0.7 + 0.3 * box).toFixed(2));
    el.classList.add('is-beat');
  }

  /**
   * A setting toggle in the pause menu (like "Powtórki"): label + "wł." / "wył.", pad navigation included.
   * Returns sync(on) to show the current state.
   */
  addPauseToggle({ action, iconName = 'sound', label, onToggle }) {
    const actions = this._els['pause-actions'];
    if (!actions) return () => {};
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'modal-btn replay-toggle';
    btn.dataset.action = action;
    btn.innerHTML = `${icon(iconName)}<span class="replay-toggle-label">${escapeHtml(label)}</span><span class="replay-toggle-state"></span>`;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      onToggle?.();
    });
    actions.appendChild(btn);
    const stateEl = btn.querySelector('.replay-toggle-state');
    return (on) => {
      btn.classList.toggle('is-off', !on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      stateEl.textContent = on ? t('wł.') : t('wył.');
      if (action === 'toggle-ultra2' && on) stateEl.textContent += ' · F8 4K';
    };
  }

  /**
   * POWROTY NA REYMONTA (game/comebackMode.js): { minute: "90+10'" } or null. The clock shows the scenario's
   * minute, the pause menu leaves the challenge, and the full-time summary never opens (the mode has its card).
   */
  setComeback(info) {
    this._comeback = info ? { minute: String(info.minute || '') } : null;
    this._lastClockText = null;
    this.applyTeamIdentity();
  }

  /** OSTATNIA SZANSA (game/lateStart.js): the clock reads the day's minute (88', 120' before the penalties); null = the match clock. */
  setClockText(text = null) {
    this._clockText = text ? String(text) : null;
    this._lastClockText = null;
  }

  /** TRENING (game/trainingMode.js): the pause menu leaves the training instead of going to the squads. */
  setTraining(on) {
    this._training = Boolean(on);
    this.applyTeamIdentity();
  }

  /** SKRÓT MECZU button on the full-time card ('' when there is no reel to make: online, no taped goal). */
  /**
   * KLIP GOLA saved on a computer: the minute gets a tick and a line under the scorers says where the file went
   * (the toast sits under the full-time card, nobody saw it).
   */
  markClipSaved(index) {
    this._savedClips.add(index);
    const btn = this._els['fulltime-content']?.querySelector(`.ft-clip[data-clip="${index}"]`);
    const min = btn?.querySelector('span')?.textContent || '';
    if (btn && !btn.classList.contains('is-saved')) {
      btn.classList.add('is-saved');
      const svg = btn.querySelector('svg');
      if (svg) svg.outerHTML = CLIP_SAVED_ICON;
    }
    this.showSavedNote(min ? t('Klip gola z {min} zapisany w folderze Pobrane', { min }) : t('Klip gola zapisany w folderze Pobrane'));
  }

  /** The line under the scorers on the full-time card (a clip / the match reel went to Downloads). */
  showSavedNote(text) {
    this._savedNote = text;
    const el = this._els['fulltime-content']?.querySelector('[data-el-clip-note]');
    if (!el) {
      this.showToast(text, 2200);
      return;
    }
    el.querySelector('span').textContent = text;
    el.hidden = false;
    el.classList.remove('is-new');
    void el.offsetWidth;
    el.classList.add('is-new');
  }

  /** A new match: no clip saved yet. */
  clearSavedClips() {
    this._savedClips.clear();
    this._savedNote = '';
  }

  _reelHtml() {
    let st = null;
    try {
      st = this.getHighlightReel();
    } catch {
      st = null;
    }
    if (!st) return '';
    return `<div class="ft-reel" data-el-reel>${this._reelButton(st)}</div>`;
  }

  _reelButton(st) {
    const label = st.ready ? (clipSharesFile() ? t('Udostępnij skrót meczu') : t('Zapisz skrót meczu')) : t('Skrót meczu');
    const sub = st.ready ? t('gotowy') : st.busy ? t('nagrywam…') : t('wszystkie gole w jednym klipie');
    return `<button type="button" class="modal-btn ft-reel-btn${st.ready ? ' is-ready' : ''}" data-action="highlight-reel"${st.busy ? ' disabled' : ''}>
        ${icon(st.ready ? 'share' : 'camera')}<span class="ft-reel-label">${escapeHtml(label)}</span><span class="ft-reel-sub">${escapeHtml(sub)}</span>
      </button>`;
  }

  /** The reel's button again (made / recording / gone) without rebuilding the card. */
  refreshHighlightReel() {
    const box = this._els['fulltime-content']?.querySelector('[data-el-reel]');
    if (!box) return;
    let st = null;
    try {
      st = this.getHighlightReel();
    } catch {
      st = null;
    }
    if (!st) box.remove();
    else box.innerHTML = this._reelButton(st);
  }

  /** KLIP GOLA: a goal's replay plays again at full time (recorded): the card steps aside, then comes back. */
  setClipStudio(on) {
    const m = this._els['fulltime-modal'];
    if (!m) return;
    if (on) m.classList.add('hidden');
    else if (this._lastFulltime) {
      m.classList.remove('hidden');
      this._updateModalFocus();
    }
  }

  resetMatchUi() {
    if (this._forfeitConfirm) this._showForfeitConfirm(false);
    this._lastShootoutKey = null;
    this._renderShootout(null);
    this._lastAdvantageKey = null;
    this._renderAdvantage(null);
    this._lastDoping = null;
    this._renderDoping(null);
    this._lastTactic = null;
    this._renderTactic(null);
    this._lastControlledId = null;
    this._lastScoreKey = '';
    this._lastClockText = '';
    this._lastHalfText = '';
    this._lastPaused = false;
    this._lastFulltime = false;
    this.hideGoalBanner();
    this._els['pause-modal']?.classList.add('hidden');
    document.body.classList.remove('match-paused');
    this._els['fulltime-modal']?.classList.add('hidden');
    this._els.toast?.classList.remove('is-visible');
    clearTimeout(this._wxCaptionTimer);
    this._wxCaptionTimer = null;
    this._summaryApi?.dispose();
    this._summaryApi = null;
    this.setTension(0);
  }

  update(state) {
    if (!state) return;

    // 1. Scorebug score
    const redScore = state.score?.red ?? 0;
    const blueScore = state.score?.blue ?? 0;
    const scoreKey = `${redScore}:${blueScore}`;
    if (scoreKey !== this._lastScoreKey) {
      const animate = this._lastScoreKey !== '';
      this._lastScoreKey = scoreKey;
      this._setScoreDigit(this._els['score-red'], String(redScore), 'red', animate);
      this._setScoreDigit(this._els['score-blue'], String(blueScore), 'blue', animate);
      this._els['pause-score'].textContent = `${redScore} – ${blueScore}`;
    }

    // 1b. Red cards next to the team names (fouls.js: a sent-off player is gone for the match)
    const redsKey = `${state.sentOffCount?.red ?? 0}:${state.sentOffCount?.blue ?? 0}`;
    if (redsKey !== this._lastRedsKey) {
      this._lastRedsKey = redsKey;
      for (const team of ['red', 'blue']) {
        const n = Math.min(6, Math.max(0, n0(state.sentOffCount?.[team])));
        const el = this._els[`reds-${team}`];
        if (!el) continue;
        el.innerHTML = '<span class="sb-red-card"></span>'.repeat(n);
        el.setAttribute('aria-label', n ? t('Czerwone kartki: {n}', { n }) : '');
      }
    }

    // 2. Clock & Half
    // stoppage time: the clock holds at the end of the half and the added seconds count up, e.g. "02:00 +7"
    const added = Math.floor(state.stoppageSec || 0);
    // extra time (Twierdza Reymonta): the broadcast clock 90:00-105:00, 105:00-120:00... (engine displayClockSec)
    let clockText = formatClock(state.displayClockSec ?? state.clockSec ?? 0) + (state.stoppageSec > 0 ? ` +${added}` : '');
    let halfText = state.half === 2 ? t('2. połowa') : t('1. połowa');
    if (this._comeback) {
      // POWROTY NA REYMONTA: the scenario's minute, never the engine's added seconds
      clockText = this._comeback.minute;
      // (the lob at 79' is no added time, and the referee's whistle there ends the action, not the match)
      const added = this._comeback.minute.includes('+');
      halfText = !added ? t('2. połowa') : state.phase === 'fulltime' ? t('Koniec') : t('Doliczony czas');
    }
    if (this._clockText) clockText = this._clockText;
    if (state.extraTime > 0) halfText = state.extraTime > 1 ? t('Dogrywka {n}', { n: state.extraTime }) : t('Dogrywka');
    if (state.phase === 'halftime') {
      halfText = state.shootoutNext
        ? t('Przed karnymi')
        : state.half >= 3
          ? t('Przed dogrywką {n}', { n: state.half - 1 })
          : state.half === 2
            ? t('Przed dogrywką')
            : t('Przerwa');
    } else if (state.phase === 'fulltime' && !(this._comeback && !this._comeback.minute.includes('+'))) {
      halfText = state.shootout ? t('Koniec · karne') : state.extraTime > 0 ? t('Koniec · dogr.') : t('Koniec');
    } else if (state.shootout) halfText = t('Rzuty karne');
    this._renderShootout(state.shootout || null);
    this._renderAdvantage(state.advantage || null);
    this._renderDoping(state.shootout ? null : state.momentum || null);
    this._renderTactic(state.tactics || null);
    if (clockText !== this._lastClockText || halfText !== this._lastHalfText) {
      const halfChanged = Boolean(this._lastHalfText) && halfText !== this._lastHalfText;
      this._lastClockText = clockText;
      this._lastHalfText = halfText;
      this._els.clock.textContent = clockText;
      this._els.half.textContent = halfText;
      if (halfChanged) this._animateIn(this._els.half, 'translateY(100%)', 360);
      this._els['pause-meta'].textContent = `${clockText} · ${halfText}`;
    }

    // 3. Active Red Player Card
    const players = Array.isArray(state.players) ? state.players : [];
    const active =
      players.find((p) => p.id === state.controlledId) ||
      players.find((p) => p.isControlled) ||
      players.find((p) => p.team === 'red' && !p.isGK) ||
      players[0];

    if (active) {
      // resolvePlayerData (main.js): the LEGENDA's Kmiecik in place of the man he was (scene/legendLook.js)
      const data = (this.resolvePlayerData ? this.resolvePlayerData(active.data) : active.data) || {};
      const cardKey = data.legend ? `${active.id}:legend` : active.id;
      if (cardKey !== this._lastControlledId) {
        const swapped = this._lastControlledId != null;
        this._lastControlledId = cardKey;
        if (swapped) this._animateCardSwap();
        this._els['player-num'].textContent = getShirtNumber(data);
        this._els['player-name'].textContent = getSurname(data) || t('ZAWODNIK');
        // (a compact card: number, name, ball, stamina and the power bar; no portrait)
        this._els['player-card'].classList.toggle('is-gk', Boolean(active.isGK || isGoalkeeperPlayer(data)));
      }

      const hasBall = Boolean(active.hasBall);
      if (hasBall !== this._lastHasBall) {
        this._lastHasBall = hasBall;
        this._els['ball-pill'].classList.toggle('is-active', hasBall);
        this._els['player-card'].classList.toggle('has-ball', hasBall);
      }
      // a pass on its way to him: the buttons already queue his first-time action (matchEngine first-touch
      // buffer), so the hints stay on the attacking set instead of flipping to tackles for half a second
      const onBall = hasBall || (state.ball?.passTargetId != null && state.ball.passTargetId === active.id);
      if (onBall !== this._lastOnBall) {
        this._lastOnBall = onBall;
        this._renderHints(onBall);
      }
      // red set piece: title + keys that play it (dimmed until the set piece is ready)
      // (a blue penalty too: the human picks the red keeper's dive)
      const spAny = state.phase === 'set_piece' ? state.setPiece : null;
      const sp = spAny?.team === 'red' || spAny?.type === 'penalty' ? spAny : null;
      const spType = sp && sp.team !== 'red' ? 'penalty_keeper' : sp?.type;
      // (KLOCKOWA PIANKA: still dimmed while the referee paints the free kick's line, setPiece.sh)
      const spReady = Boolean(sp?.ready && !(sp.sh > 0));
      const spKey = sp ? `${spType}:${spReady ? 1 : 0}` : '';
      if (spKey !== (this._setPieceHintKey || '')) {
        this._setPieceHintKey = spKey;
        this._setPieceHint = sp ? { type: spType, ready: spReady } : null;
        this._renderHints(onBall);
      }

      const stamina = Math.max(0, Math.min(1, Number(active.stamina ?? 1)));
      const staminaPct = Math.round(stamina * 100);
      this._els['stamina-pct'].textContent = `${staminaPct}%`;
      const stEl = this._els['stamina-fill'];
      stEl.style.transform = `scaleX(${stamina})`;
      stEl.classList.toggle('is-low', stamina < 0.28);
      stEl.classList.toggle('is-mid', stamina >= 0.28 && stamina < 0.6);
    }

    // Adaptive AI (adaptiveAi.js): short cue when blue turns up the heat
    const heatSeq = Number(state.aiHeatSeq) || 0;
    if (this._lastAiHeatSeq != null && heatSeq > this._lastAiHeatSeq) this.showToast(t('{team} podkręcają tempo!', { team: TEAM_NAMES.blue.short || TEAM_NAMES.blue.full }), 2200);
    this._lastAiHeatSeq = heatSeq;
    // BRAMKARZ SIĘ UCZY (keeperLearn.js): the computer keeper has read a finish the human keeps scoring with
    const learnSeq = Number(state.gkLearnSeq) || 0;
    if (this._lastGkLearnSeq != null && learnSeq > 0 && learnSeq !== this._lastGkLearnSeq) this.showToast(t('Bramkarz rywali zna już ten strzał!'), 2400);
    this._lastGkLearnSeq = learnSeq;

    // Shot power: the bar's colour says what the shot will be (same zones as the gauge over the player,
    // playerMesh._updateShotArc): placed, then harder but less accurate, then over-hit
    // + IDEALNY MOMENT STRZAŁU: the green sweet window (state.shotSweet, shotSweetSpot.js); the fill turns
    // green while it is inside it
    // ...or, while the through ball is held, its pass power (SIŁA PODANIA): the green window is the lead
    // that suits the runner, past it the ball runs on to the keeper
    const passCharge = Math.max(0, Math.min(1, Number(state.passCharge ?? 0)));
    const isPass = passCharge > 0;
    if (isPass !== this._lastPowerIsPass) {
      this._lastPowerIsPass = isPass;
      this._els['power-label'].textContent = isPass ? t('Siła podania') : t('Siła strzału');
      this._lastChargePct = -1;
    }
    const charge = isPass ? passCharge : Math.max(0, Math.min(1, Number(state.shotCharge ?? 0)));
    const chargePct = Math.round(charge * 100);
    const sweetSrc = isPass ? state.passSweet : state.shotSweet;
    const sweet = chargePct > 0 && sweetSrc ? sweetSrc : null;
    const sweetKey = sweet ? `${sweet.lo}:${sweet.hi}` : '';
    if (sweetKey !== this._lastSweetKey) {
      this._lastSweetKey = sweetKey;
      this._lastChargePct = -1; // re-evaluate the zone
      const sw = this._els['power-sweet'];
      sw.hidden = !sweet;
      if (sweet) {
        sw.style.left = `${(sweet.lo * 100).toFixed(1)}%`;
        sw.style.width = `${((sweet.hi - sweet.lo) * 100).toFixed(1)}%`;
      }
    }
    if (chargePct !== this._lastChargePct) {
      this._lastChargePct = chargePct;
      this._els['power-pct'].textContent = `${chargePct}%`;
      this._els['power-fill'].style.width = `${chargePct}%`;
      const row = this._els['power-row'];
      row.classList.toggle('is-charging', chargePct > 0);
      row.dataset.zone =
        chargePct <= 0
          ? 'idle'
          : sweet && charge >= sweet.lo && charge <= sweet.hi
            ? 'sweet'
            : isPass
              ? sweet && charge > sweet.hi
                ? 'over'
                : 'place'
              : charge >= SHOT_TUNING.OVERCHARGE_FROM
              ? 'over'
              : charge >= SHOT_TUNING.POWER_SAFE
                ? 'power'
                : 'place';
    }

    // 4. Pause & Full-Time Modals
    // the summary waits for the full-time whistle wind-down (ball rolling on, players easing off)
    const isFulltime = state.phase === 'fulltime' && !(state.whistleWindDown > 0) && !this._comeback;
    const isPaused = Boolean(state.paused) && state.phase !== 'fulltime';

    if (isPaused !== this._lastPaused) {
      this._lastPaused = isPaused;
      this._els['pause-modal'].classList.toggle('hidden', !isPaused);
      if (!isPaused && this._forfeitConfirm) this._showForfeitConfirm(false);
      // celebration / replay overlays sit above the HUD: step them aside so the menu is clickable
      document.body.classList.toggle('match-paused', isPaused);
      if (isPaused) {
        this._modalBtnIndex = 0;
        this._updateModalFocus();
      }
    }

    if (isFulltime !== this._lastFulltime) {
      this._lastFulltime = isFulltime;
      if (isFulltime) {
        this._renderFulltimeModal(state);
        this._els['fulltime-modal'].classList.remove('hidden');
        // pad focus starts on Rewanż (summary tabs come earlier in the DOM)
        const ftBtns = this._getActiveModalButtons().btns.filter((b) => !b.closest('.hidden'));
        this._modalBtnIndex = Math.max(0, ftBtns.findIndex((b) => b.classList.contains('modal-btn-primary')));
        this._updateModalFocus();
      } else {
        this._els['fulltime-modal'].classList.add('hidden');
      }
    }

    // 5. 2D Tactical Minimap
    this._drawMinimap(state);
  }

  _renderFulltimeModal(state) {
    const red = n0(state.score?.red);
    const blue = n0(state.score?.blue);
    let headline = t('Remis');
    let winner = '';
    const pens = state.shootout?.done ? state.shootout : null;
    // a second leg (Królewscy Saragossa 2000): both legs and the away goals decide, level -> the penalties
    const leg = state.firstLeg;
    if (leg) {
      const tie = tieWinner({ red, blue }, leg);
      if (tie) {
        winner = tie;
        headline = winnerHeadline(winner);
      } else if (pens?.winner) {
        winner = pens.winner === 'blue' ? 'blue' : 'red';
        headline = t('{winner} po karnych', { winner: winnerHeadline(winner) });
      }
    } else if (red > blue) {
      headline = winnerHeadline('red');
      winner = 'red';
    } else if (blue > red) {
      headline = winnerHeadline('blue');
      winner = 'blue';
    } else if (pens?.winner) {
      winner = pens.winner === 'blue' ? 'blue' : 'red';
      headline = t('{winner} po karnych', { winner: winnerHeadline(winner) });
    }

    // (each with its index in the match's scorers: KLIP GOLA finds the goal's clip by it)
    const scorers = (Array.isArray(state.scorers) ? state.scorers : []).map((s, i) => ({ ...s, i }));
    const redScorers = scorers.filter((s) => s.team === 'red');
    const blueScorers = scorers.filter((s) => s.team === 'blue');

    // One line per scorer, minutes grouped like a broadcast caption: "DUARTE 3', 9', 18'"
    const formatScorerList = (list) => {
      if (!list.length) return `<li class="ft-scorer-none">${t('Bez bramki')}</li>`;
      const groups = new Map();
      for (const s of list) {
        const name = s.player ? getSurname(s.player) : t('Zawodnik');
        const key = `${name}|${s.isOwnGoal ? 1 : 0}`;
        if (!groups.has(key)) groups.set(key, { name, og: Boolean(s.isOwnGoal), minutes: [] });
        if (s.minute != null || this.hasGoalClip(s.i)) groups.get(key).minutes.push({ min: s.minute != null ? `${s.minute}'` : t('gol'), i: s.i });
      }
      // a minute with a clip is a button: share that goal's replay (a phone) or save it (a computer)
      const share = clipSharesFile();
      const minuteHtml = (m) =>
        this.hasGoalClip(m.i)
          ? share
            ? `<button type="button" class="ft-clip" data-action="share-clip" data-clip="${m.i}" title="${escapeHtml(t('Udostępnij klip gola'))}" aria-label="${escapeHtml(t('Udostępnij klip gola z minuty {min}', { min: m.min }))}">${CLIP_ICON}<span>${escapeHtml(m.min)}</span></button>`
            : `<button type="button" class="ft-clip${this._savedClips.has(m.i) ? ' is-saved' : ''}" data-action="share-clip" data-clip="${m.i}" title="${escapeHtml(t('Zapisz klip gola'))}" aria-label="${escapeHtml(t('Zapisz klip gola z minuty {min}', { min: m.min }))}">${this._savedClips.has(m.i) ? CLIP_SAVED_ICON : CLIP_SAVE_ICON}<span>${escapeHtml(m.min)}</span></button>`
          : escapeHtml(m.min);
      return Array.from(groups.values())
        .map(
          (g) => `<li class="ft-scorer-item"><span class="ft-scorer-name">${escapeHtml(g.name)}${
            g.og ? ` <span class="ft-scorer-og">${t('(sam.)')}</span>` : ''
          }</span> <span class="ft-scorer-min">${g.minutes.map(minuteHtml).join(', ')}</span></li>`
        )
        .join('');
    };

    this._summaryApi?.dispose();
    this._summaryApi = null;
    let summary = null;
    try {
      summary = this.getMatchSummary ? this.getMatchSummary(state) : null;
    } catch (err) {
      console.warn('[matchHud] match summary unavailable', err);
    }

    const stats = state.stats || {};
    const shotsR = stats.shots?.red ?? 0;
    const shotsB = stats.shots?.blue ?? 0;
    const onTargetR = stats.onTarget?.red ?? 0;
    const onTargetB = stats.onTarget?.blue ?? 0;
    const savesR = stats.saves?.red ?? 0;
    const savesB = stats.saves?.blue ?? 0;

    const possSecR = Number(stats.possessionSec?.red ?? 0);
    const possSecB = Number(stats.possessionSec?.blue ?? 0);
    const possTotal = possSecR + possSecB;
    const possR = possTotal > 0.01 ? Math.round((possSecR / possTotal) * 100) : 50;
    const possB = 100 - possR;

    const statRow = (label, rawR, rawB, suffix = '') => {
      const valR = n0(rawR); // online these numbers come over the network: only numbers go into the markup
      const valB = n0(rawB);
      const total = valR + valB;
      const pctR = total > 0 ? (valR / total) * 100 : 50;
      const lead = valR === valB ? '' : valR > valB ? 'lead-red' : 'lead-blue';
      return `
        <div class="ft-stat-row ${lead}">
          <span class="ft-stat-val ft-stat-red">${valR}${suffix}</span>
          <span class="ft-stat-mid">
            <span class="ft-stat-name">${label}</span>
            <span class="ft-stat-bar" aria-hidden="true">
              <span class="ft-bar-red" style="width:${pctR}%"></span>
              <span class="ft-bar-blue" style="width:${100 - pctR}%"></span>
            </span>
          </span>
          <span class="ft-stat-val ft-stat-blue">${valB}${suffix}</span>
        </div>
      `;
    };

    // Twierdza Reymonta: the series strip and its own buttons instead of Rewanż / Nowe składy
    const f = this._fortress;
    const o = this._fortressOutcome;
    let fortressStrip = '';
    let actions = `${
      this._online?.cup
        ? ''
        : `
        <button type="button" class="modal-btn modal-btn-primary" data-action="rematch">
          ${icon('rematch')}<span>${t('Rewanż')}</span><span class="pad-only-hud">${this._pad('a')}</span>
        </button>`
    }
        <button type="button" class="modal-btn${this._online?.cup ? ' modal-btn-primary' : ''}" data-action="to-draft">
          ${this._online?.venue ? `${icon('back')}<span>${this._online.tour ? t('Wróć do turnieju') : t('Wróć do Strefy')}</span>` : `${icon('shirt')}<span>${t('Nowe składy')}</span>`}
        </button>${
          this._online || this._training
            ? ''
            : `
        <button type="button" class="modal-btn" data-action="to-menu">
          ${icon('back')}<span>${t('Menu główne')}</span>
        </button>`
        }`;
    if (this._online?.tv) actions = `<p class="ft-tv-note">${icon('clock')}<span>${t('Za chwilę wracamy do tablicy Strefy')}</span></p>`;
    if (this._online?.watch) {
      actions = `<p class="ft-tv-note">${icon('eye')}<span>${t('Jeśli zagrają rewanż, zobaczysz go tutaj')}</span></p>
        <button type="button" class="modal-btn" data-action="to-draft">${icon('back')}<span>${t('Przestań oglądać')}</span></button>`;
    }
    if (f && o) {
      const et = state.extraTime > 0 ? t(' po dogrywce') : '';
      if (o.completed) {
        fortressStrip = `<p class="ft-fortress">${icon('trophy')}<span>${t('<b>{no}/{total}!</b> Twierdza Reymonta niezdobyta{last}.', {
          no: o.matchNo,
          total: f.total,
          last: et ? t(' (ostatni mecz po dogrywce)') : '',
        })}</span></p>`;
      } else if (o.win) {
        fortressStrip = `<p class="ft-fortress">${icon('tower')}<span>${t('<b>Mecz {no}/{total} wygrany{et}.</b> Seria: {streak}{best}', {
          no: o.matchNo,
          total: f.total,
          et,
          streak: o.streak,
          best: o.newBest ? t(' · nowy rekord!') : '',
        })}</span></p>`;
      } else {
        fortressStrip = `<p class="ft-fortress is-lost">${icon('tower')}<span>${t('<b>Twierdza padła</b> w meczu {no}/{total} z {club}.', {
          no: o.matchNo,
          total: f.total,
          club: escapeHtml(f.club?.name || ''),
        })}</span></p>`;
      }
      actions = o.win
        ? `<button type="button" class="modal-btn modal-btn-primary" data-action="fortress-next">
            ${icon(o.completed ? 'trophy' : 'play')}<span>${o.completed ? t('Triumf') : t('Dalej')}</span><span class="pad-only-hud">${this._pad('a')}</span>
          </button>
          <button type="button" class="modal-btn" data-action="fortress-menu">${icon('back')}<span>Menu</span></button>`
        : `<button type="button" class="modal-btn modal-btn-primary" data-action="fortress-retry">
            ${icon('rematch')}<span>${t('Spróbuj ponownie')}</span><span class="pad-only-hud">${this._pad('a')}</span>
          </button>
          <button type="button" class="modal-btn" data-action="fortress-menu">${icon('back')}<span>Menu</span></button>`;
    }

    this._els['fulltime-content'].innerHTML = `
      <h2 class="ft-headline ${winner ? `is-${winner}` : ''}">${headline}</h2>
      ${fortressStrip}
      <div class="ft-board">
        <span class="ft-tab">${t('Koniec meczu')}</span>
        <div class="ft-board-row">
          <span class="ft-crest">${WISLA_CREST_IMG}</span>
          <span class="ft-team ft-team-red">${escapeHtml(TEAM_NAMES.red.full)}</span>
          <span class="ft-score"><span>${red}</span><span class="ft-dash" aria-label="${t('do')}">–</span><span>${blue}</span></span>
          <span class="ft-team ft-team-blue">${escapeHtml(TEAM_NAMES.blue.full)}</span>
          <span class="ft-crest">${teamCrestImg('blue')}</span>
        </div>
        ${pens ? `<span class="ft-pens">${t('Rzuty karne {r}–{b}', { r: n0(pens.red), b: n0(pens.blue) })}</span>` : ''}
      </div>
      <div class="ft-scorers">
        <ul class="ft-scorers-col ft-scorers-red" aria-label="${t('Strzelcy: {team}', { team: escapeHtml(TEAM_NAMES.red.full) })}">${formatScorerList(redScorers)}</ul>
        <ul class="ft-scorers-col ft-scorers-blue" aria-label="${t('Strzelcy: {team}', { team: escapeHtml(TEAM_NAMES.blue.full) })}">${formatScorerList(blueScorers)}</ul>
      </div>
      <p class="ft-clip-note" data-el-clip-note role="status" aria-live="polite"${this._savedNote ? '' : ' hidden'}>${CLIP_SAVE_ICON}<span>${escapeHtml(this._savedNote || '')}</span></p>
      ${this._reelHtml()}
      ${
        summary
          ? renderMatchSummary(summary)
          : `<div class="ft-stats">
        ${statRow(t('Strzały'), shotsR, shotsB)}
        ${statRow(t('Celne'), onTargetR, onTargetB)}
        ${statRow(t('Posiadanie piłki'), possR, possB, '%')}
        ${statRow(t('Obrony bramkarza'), savesR, savesB)}
        ${statRow(t('Faule'), stats.fouls?.red ?? 0, stats.fouls?.blue ?? 0)}
        ${statRow(t('Żółte kartki'), stats.yellowCards?.red ?? 0, stats.yellowCards?.blue ?? 0)}
        ${statRow(t('Czerwone kartki'), stats.redCards?.red ?? 0, stats.redCards?.blue ?? 0)}
      </div>`
      }
      <div class="modal-actions ft-actions">${actions}${this._online && !this._online.tv && !this._online.watch ? '<span class="oemo-slot" data-ft-emote-slot></span>' : ''}
      </div>
    `;
    // Post-match summary (src/ui/matchSummary.js): player of the match, stats / ratings tabs
    const card = this._els['fulltime-content'];
    card.classList.toggle('has-summary', Boolean(summary));
    if (summary) this._summaryApi = mountMatchSummary(card, summary, { gkManifest: this.gkManifest });
  }

  _drawMinimap(state) {
    const ctx = this._minimapCtx;
    if (!ctx) return;

    const W = MINIMAP_W;
    const H = MINIMAP_H;
    const padX = 11;
    const padY = 8;
    const pw = W - padX * 2;
    const ph = H - padY * 2;

    // Match the minimap to what the 3D camera shows: screen-right / screen-down on the pitch. The top-down
    // camera (camera.js 'top') stands the pitch up, our goal at the bottom: the map turns with it (drawn as
    // usual, world +X to the right, then rotated a quarter turn onto a portrait canvas).
    const basis = this.getScreenBasis ? this.getScreenBasis() : null;
    const vertical = Math.abs(basis?.right?.x ?? 1) < 0.5;
    if (vertical !== Boolean(this._minimapVertical)) {
      this._setupMinimapCanvas(vertical);
      if (!this._minimapCtx) return;
    }
    const dpr = this._minimapDpr || 1;
    let sx = Math.sign(basis?.right?.x ?? 1) || 1;
    let sz = Math.sign(basis?.down?.z ?? 1) || 1;
    if (vertical) {
      sx = 1;
      sz = 1;
      // screen-up = world +X * a: a = 1 turns the map anticlockwise ((x, y) -> (y, W - x)), a = -1 clockwise
      const a = Math.sign(-(basis?.down?.x ?? -1)) || 1;
      if (a > 0) ctx.setTransform(0, -dpr, dpr, 0, 0, W * dpr);
      else ctx.setTransform(0, dpr, -dpr, 0, H * dpr, 0);
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const toX = (x) => padX + ((Math.max(-32.5, Math.min(32.5, sx * x)) + 30) / 60) * pw;
    const toY = (z) => padY + ((Math.max(-20, Math.min(20, sz * z)) + 19) / 38) * ph;

    ctx.clearRect(0, 0, W, H);

    // Night pitch
    ctx.fillStyle = 'rgba(10, 44, 30, 0.92)';
    ctx.fillRect(0, 0, W, H);

    const stripes = 8;
    const sw = pw / stripes;
    for (let i = 0; i < stripes; i += 2) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.fillRect(padX + i * sw, padY, sw, ph);
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, padY, pw, ph);

    const midX = padX + pw / 2;
    const midY = padY + ph / 2;
    ctx.beginPath();
    ctx.moveTo(midX, padY);
    ctx.lineTo(midX, padY + ph);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(midX, midY, ph * (state.blind ? BLIND_PITCH.CENTER_R / 38 : 0.16), 0, Math.PI * 2);
    ctx.stroke();

    if (state.blind) {
      // BLIND FUTBOL: the areas round the posts and the dashed thirds
      const ux = pw / 60;
      const uz = ph / 38;
      const rx = BLIND_PITCH.AREA_R * ux;
      const rz = BLIND_PITCH.AREA_R * uz;
      const post = 3.8 * uz;
      for (const [x, s] of [[padX, 1], [padX + pw, -1]]) {
        ctx.beginPath();
        ctx.ellipse(x, midY - post, rx, rz, 0, -Math.PI / 2, s > 0 ? 0 : Math.PI, s < 0);
        ctx.ellipse(x, midY + post, rx, rz, 0, s > 0 ? 0 : Math.PI, Math.PI / 2, s < 0);
        ctx.stroke();
      }
      ctx.setLineDash([3, 3]);
      for (const x of [-BLIND_PITCH.THIRD_X, BLIND_PITCH.THIRD_X]) {
        ctx.beginPath();
        ctx.moveTo(midX + x * ux, padY);
        ctx.lineTo(midX + x * ux, padY + ph);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    } else {
      const boxW = pw * 0.17;
      const boxH = ph * 0.48;
      ctx.strokeRect(padX, midY - boxH / 2, boxW, boxH);
      ctx.strokeRect(padX + pw - boxW, midY - boxH / 2, boxW, boxH);
    }

    // Goal pockets: red defends world −X, blue +X — swapped after the change of ends at half time
    const goalH = (7.6 / 38) * ph;
    const redGoalOnLeft = toX(-30 * (state.attackDir?.red ?? 1)) < midX;
    const blueGoal = isWislaSide() ? TEAM_IDENTITY.blue.ui : '#2F6FE4';
    ctx.fillStyle = redGoalOnLeft ? '#C8102E' : blueGoal;
    ctx.fillRect(padX - 4, midY - goalH / 2, 4, goalH);
    ctx.fillStyle = redGoalOnLeft ? blueGoal : '#C8102E';
    ctx.fillRect(padX + pw, midY - goalH / 2, 4, goalH);

    const blueDot = isWislaSide() ? TEAM_IDENTITY.blue.uiInk : '#3D7BFF';
    const players = Array.isArray(state.players) ? state.players : [];
    for (const p of players) {
      if (!p.pos || p.sentOff || p.hidden) continue; // sent off (fouls.js): walking off / gone
      const x = toX(p.pos.x ?? 0);
      const y = toY(p.pos.z ?? 0);
      const isRed = p.team === 'red';
      const isControlled = Boolean(p.isControlled || p.id === state.controlledId);

      if (p.isPassTarget) {
        ctx.beginPath();
        ctx.arc(x, y, 6.2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      if (isControlled) {
        ctx.beginPath();
        ctx.arc(x, y, 7.2, 0, Math.PI * 2);
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(x, y, isControlled ? 4.2 : 3.6, 0, Math.PI * 2);
      ctx.fillStyle = p.isGK ? '#FF3D9A' : isRed ? '#E0243F' : blueDot;
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
    }

    if (state.ball?.pos) {
      const bx = toX(state.ball.pos.x ?? 0);
      const by = toY(state.ball.pos.z ?? 0);
      const bRad = 2.6 + Math.min(1.5, Math.max(0, (state.ball.pos.y ?? 0) * 0.25));

      ctx.beginPath();
      ctx.arc(bx, by, bRad + 1.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(4, 12, 29, 0.85)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(bx, by, bRad, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
  }

  _setScoreDigit(el, text, team, animate) {
    if (!el) return;
    if (!animate || el.textContent === text) {
      el.textContent = text;
      return;
    }
    const cell = el.closest('.sb-score');
    if (cell) {
      cell.classList.remove('is-flash-red', 'is-flash-blue');
      void cell.offsetWidth;
      cell.classList.add(team === 'blue' ? 'is-flash-blue' : 'is-flash-red');
    }
    if (prefersReducedMotion() || typeof el.animate !== 'function') {
      el.textContent = text;
      return;
    }
    el.getAnimations?.().forEach((a) => a.cancel());
    const out = el.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: 'translateY(-70%)', opacity: 0 },
      ],
      { duration: 150, easing: EASE_IN, fill: 'forwards' }
    );
    out.onfinish = () => {
      el.textContent = text;
      out.cancel();
      el.animate(
        [
          { transform: 'translateY(80%)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 460, easing: EASE_OUT }
      );
    };
  }

  // Slide-in for a swapped label; reduced motion keeps only the fade
  _animateIn(el, fromTransform, duration = 320) {
    if (!el || typeof el.animate !== 'function') return;
    const reduce = prefersReducedMotion();
    el.animate(
      [
        { transform: reduce ? 'none' : fromTransform, opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: reduce ? 160 : duration, easing: EASE_OUT }
    );
  }

  _animateCardSwap() {
    const meta = this.containerEl.querySelector('.hud-player-header');
    const reduce = prefersReducedMotion();
    if (meta?.animate) {
      meta.animate(
        reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { clipPath: 'inset(0 100% 0 0)', transform: 'translateX(-8px)' },
              { clipPath: 'inset(0 0 0 0)', transform: 'none' },
            ],
        { duration: reduce ? 160 : 320, easing: EASE_OUT }
      );
    }
  }

  show() {
    const wasHidden = this.containerEl.classList.contains('hidden');
    this.containerEl.classList.remove('hidden');
    if (!wasHidden) return;
    // Broadcast package builds in: scorebug wipe, tools, player card, minimap
    const root = this.containerEl.querySelector('.hud-root');
    if (!root) return;
    root.classList.remove('is-entering');
    void root.offsetWidth;
    root.classList.add('is-entering');
    clearTimeout(this._enterTimer);
    this._enterTimer = setTimeout(() => root.classList.remove('is-entering'), 1300);
  }

  hide() {
    this.containerEl.classList.add('hidden');
  }

  dispose() {
    if (this._goalTimer) clearTimeout(this._goalTimer);
    clearTimeout(this._enterTimer);
    if (this._toastTimer) clearTimeout(this._toastTimer);
    clearTimeout(this._wxCaptionTimer);
    this.containerEl.removeEventListener('click', this._handleClick);
    this._offTouchLayout?.();
    this._offTouchLayout = null;
    this.containerEl.innerHTML = '';
  }
}
