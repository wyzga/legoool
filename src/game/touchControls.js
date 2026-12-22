// Touch controls for phones / tablets: a floating analog joystick on the left and a thumb arc of
// action buttons on the right. Feeds the SAME InputController as keyboard / gamepad through
// setTouchMove() / setTouchButton(), so the match engine never knows which device was used.
//
// - Shown only in touch mode ((pointer: coarse) or the first real touch), during live play.
//   Hidden in draft / pause / full time and as soon as a keyboard or gamepad is used again.
// - <body> gets `is-touch` while touch mode is on (CSS hides the keyboard hint bar) and
//   `tc-playing` while the layer is visible (blocks page scroll / zoom / long-press).
// - Button labels follow the same attack / defence context as the HUD hints
//   (controlled player has the ball or not).
// - Two layouts (game/touchLayout.js, data-layout on the root): 'full' (the arc above) or 'simple', the four
//   main actions as a pad's face-button diamond plus SPRINT, without ZWÓD / PODKRĘĆ. Same buttons, CSS places them.

import '../ui/touchControls.css';
import { t } from '../i18n.js';
import { currentEra } from './retroEra.js';
import { getTouchLayout, onTouchLayoutChange } from './touchLayout.js';

const STICK_RADIUS = 60; // px, max knob travel
// ZOOM NA iPHONIE: iOS Safari ignores touch-action / user-scalable for its pinch and double-tap zoom, and once the
// page was zoomed in during play (touch-action: none) it could not be pinched back. While the layer is up the
// gestures are stopped by hand, and a zoom that got in anyway is snapped back to 1 (ZOOM_RESET_MS apart at most).
const DOUBLE_TAP_MS = 350;
const ZOOM_RESET_MS = 600;
const STICK_DEADZONE = 0.14; // fraction of the radius
// Full speed from this fraction of the radius outwards: a thumb rarely sits exactly on the rim, and
// anything short of it would run slower than a held arrow key
const STICK_FULL = 0.75;
const STICK_EDGE = 72; // keep the floating base this far from the screen edges
const STICK_ZONE_WIDTH = 0.45; // left share of the screen that spawns the joystick
const TOP_RESERVED = 72; // keep the HUD scorebug / top buttons tappable

// skill (ZWÓD: feint in the joystick direction), finesse (PODKRĘĆ: toggle, every shot curls into the
// far corner while on) and shield (ZASTAW: hold, shielding.js) only show in attack; hold STRZAŁ and tap LOB for a chip
const LABELS = {
  attack: { shoot: t('Strzał'), pass: t('Podanie'), through: t('Przez'), lob: 'Lob', sprint: 'Sprint', skill: t('Zwód'), finesse: t('Podkręć'), shield: t('Zastaw') },
  defend: { shoot: t('Odbiór'), pass: t('Krycie'), through: t('Zmiana'), lob: t('Wślizg'), sprint: 'Sprint', skill: '', finesse: '', shield: t('Pomoc') },
  // AMP FUTBOL: no slide tackles, the second button is a standing steal too
  'amp-defend': { shoot: t('Odbiór'), pass: t('Krycie'), through: t('Zmiana'), lob: t('Odbiór'), sprint: 'Sprint', skill: '', finesse: '', shield: t('Pomoc') },
  // red set pieces (setPieces.js): shoot / lob cross or kick long, pass plays it short
  'sp-corner': { shoot: t('Dośrodkuj'), pass: t('Krótko'), through: t('Przez'), lob: t('Dośrodkuj'), sprint: 'Sprint', skill: '', finesse: '', shield: '' },
  'sp-throw_in': { shoot: t('Daleko'), pass: t('Wrzut'), through: t('Przez'), lob: t('Daleko'), sprint: 'Sprint', skill: '', finesse: '', shield: '' },
  'sp-goal_kick': { shoot: t('Daleko'), pass: t('Krótko'), through: t('Przez'), lob: t('Daleko'), sprint: 'Sprint', skill: '', finesse: '', shield: '' },
  // fouls: penalty / direct free kick = joystick aims, hold STRZAŁ for power; free kick curl ◀ / ▶ steps (◀ goes
  // as the switch press: the through press, W / pad Y, is PŁASKI STRZAŁ POD MUREM, the HUD's 'Po ziemi' button)
  'sp-penalty': { shoot: t('Strzał'), pass: '', through: '', lob: '', sprint: '', skill: '', finesse: '', shield: '' },
  'sp-free_kick': { shoot: t('Strzał'), pass: t('Krótko'), through: t('◀ Podkręć'), lob: t('Wrzutka'), sprint: t('Podkręć ▶'), skill: '', finesse: '', shield: '' },
  // KROKODYL ZA MUREM: the rival's direct free kick at our wall: SKOK (the wall jump, the pass press) and
  // KROKODYL (the lob press: lay a man down behind the wall / call him back)
  'sp-free_kick_def': { shoot: '', pass: t('Skok'), through: t('Zmiana'), lob: t('Krokodyl'), sprint: 'Sprint', skill: '', finesse: '', shield: '' },
  'sp-free_kick_quick': { shoot: t('Daleko'), pass: t('Krótko'), through: t('Przez'), lob: t('Daleko'), sprint: 'Sprint', skill: '', finesse: '', shield: '' },
  // goal sequence (celebrations.js / replay.js): the human side picks a cieszynka with the same buttons
  // as the keyboard (S = pass, D = shoot, A = lob); once it plays (and in the replay / VAR review) the
  // buttons hide: those layers have their own POMIŃ button and take the tap
  'seq-pick': { shoot: t('Samolot'), pass: t('Ślizg'), through: '', lob: t('Całus'), sprint: '', skill: '', finesse: '', shield: '' },
  // MECZE Z KRONIKI (retroEra.js RETRO_CELEBRATIONS): the celebrations of the day on the same buttons
  'seq-pick-retro': { shoot: t('Skok'), pass: t('Ręka'), through: '', lob: t('Ukłon'), sprint: '', skill: '', finesse: '', shield: '' },
  'seq-wait': { shoot: '', pass: '', through: '', lob: '', sprint: '', skill: '', finesse: '', shield: '' },
  // post-foul scuffle (scuffle.js, RYTMICZNA PRZEPYCHANKA): HOLD PODANIE to calm it down, tap STRZAŁ on
  // the beat to shove a rival (a card)
  'seq-scuffle': { shoot: t('Odepchnij'), pass: t('Uspokój'), through: '', lob: '', sprint: '', skill: '', finesse: '', shield: '' },
  // SAM NA SAM (oneOnOneCore.js): the attacker's finish / the keeper's answer (S / A / W); RATUNEK NA LINII
  // (lineClearCore.js): either tackle button clears it
  'seq-duel': { shoot: '', pass: t('Płasko'), through: t('Minięcie'), lob: 'Lob', sprint: '', skill: '', finesse: '', shield: '' },
  'seq-duelgk': { shoot: '', pass: t('Wyjście'), through: t('Rzut'), lob: t('Czekaj'), sprint: '', skill: '', finesse: '', shield: '' },
  'seq-clear': { shoot: t('Wybij'), pass: '', through: '', lob: t('Wślizg'), sprint: '', skill: '', finesse: '', shield: '' },
  // POWROTY NA REYMONTA (comebackMode.js): Jeremy's lob — hold STRZAŁ, let go in the green, the stick aims
  'seq-lob': { shoot: t('Strzał'), pass: '', through: '', lob: '', sprint: '', skill: '', finesse: '', shield: '' },
  // ...and Malmö 1979's passes before it (comebackMode.js _chainInput: the pass press, also the feint at the keeper)
  'seq-chain': { shoot: '', pass: t('Podanie'), through: '', lob: '', sprint: '', skill: '', finesse: '', shield: '' },
};

const ACTION_BUTTONS = [
  // name, size class
  ['shoot', 'tc-btn-xl'],
  ['pass', 'tc-btn-lg'],
  ['through', 'tc-btn-md'],
  ['lob', 'tc-btn-md'],
  ['sprint', 'tc-btn-md'],
  ['skill', 'tc-btn-sm'],
  ['finesse', 'tc-btn-sm'],
  ['shield', 'tc-btn-sm'], // ZASTAW (shielding.js): held on the ball; without it POMOC: calls a team-mate in
];

const ICONS = {
  pause:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  camera:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h10A1.5 1.5 0 0 1 16 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 16.5z"/><path d="M17 10.2 21 8v8l-4-2.2z"/></svg>',
};

function vibrate(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // vibration is a nice-to-have
  }
}

export class TouchControls {
  /**
   * @param {object} opts
   * @param {import('./controls.js').InputController} opts.input  shared input controller (engine.input)
   * @param {() => void} [opts.onPause]   opens the existing pause menu
   * @param {() => void} [opts.onCamera]  cycles the match camera
   * @param {() => (string | null)} [opts.getSequence]  goal celebration / replay / duel state ('pick', 'wait', ...)
   * @param {HTMLElement} [opts.parent]
   */
  constructor({ input, onPause = null, onCamera = null, getSequence = null, parent = document.body } = {}) {
    this.input = input;
    this.getSequence = getSequence;
    this.onPause = onPause;
    this.onCamera = onCamera;

    this.touchMode = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    this.visible = false;
    this.inMatch = false;
    this._lastState = null;
    this.context = 'defend';
    this._lastSource = input?.lastInputSource ?? null;
    this._lastRedScore = null;
    this._chargeShown = -1;

    this.stick = { pointerId: null, baseX: 0, baseY: 0 };
    this.buttonPointers = new Map(); // pointerId -> button name
    this._btnActs = new Map(); // pointerId -> the input it pressed (defence: PRZEZ presses the switch)

    this._build(parent);

    this._onWindowPointerDown = this._handleWindowPointerDown.bind(this);
    this._onStickDown = this._handleStickDown.bind(this);
    this._onStickMove = this._handleStickMove.bind(this);
    this._onStickUp = this._handleStickUp.bind(this);
    this._onBtnDown = this._handleBtnDown.bind(this);
    this._onBtnUp = this._handleBtnUp.bind(this);
    this._onContextMenu = (e) => e.preventDefault();
    this._onTopClick = this._handleTopClick.bind(this);
    // ZOOM NA iPHONIE (only while the layer is up: menus keep the browser's own zoom)
    this._lastTouchEnd = 0;
    this._zoomCheckAt = 0;
    this._onGesture = (e) => {
      if (this.visible) e.preventDefault();
    };
    this._onTouchMoveZoom = (e) => {
      if (this.visible && e.touches && e.touches.length > 1) e.preventDefault(); // a pinch
    };
    this._onTouchEndZoom = (e) => {
      if (!this.visible) return;
      const now = e.timeStamp || performance.now();
      // a double tap on the pitch / the pad's buttons (pointer events): no zoom. Real buttons and links keep their
      // click (pause, camera, a sequence's buttons: touch-action manipulation already keeps them from zooming)
      const tappable =
        !e.target?.closest?.('[data-btn]') && e.target?.closest?.('button, a, input, select, textarea, [role="button"], [data-top]');
      if (!tappable && now - this._lastTouchEnd < DOUBLE_TAP_MS && e.cancelable) e.preventDefault();
      this._lastTouchEnd = now;
    };
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, this._onGesture, { passive: false });
    document.addEventListener('touchmove', this._onTouchMoveZoom, { passive: false });
    document.addEventListener('touchend', this._onTouchEndZoom, { passive: false });

    window.addEventListener('pointerdown', this._onWindowPointerDown, { capture: true, passive: true });
    this.zoneEl.addEventListener('pointerdown', this._onStickDown);
    this.zoneEl.addEventListener('pointermove', this._onStickMove);
    this.zoneEl.addEventListener('pointerup', this._onStickUp);
    this.zoneEl.addEventListener('pointercancel', this._onStickUp);
    this.zoneEl.addEventListener('lostpointercapture', this._onStickUp);
    for (const btn of Object.values(this.btnEls)) {
      btn.addEventListener('pointerdown', this._onBtnDown);
      btn.addEventListener('pointerup', this._onBtnUp);
      btn.addEventListener('pointercancel', this._onBtnUp);
      btn.addEventListener('lostpointercapture', this._onBtnUp);
    }
    this.topEl.addEventListener('click', this._onTopClick);
    this.rootEl.addEventListener('contextmenu', this._onContextMenu);

    this._applyLayout(getTouchLayout());
    this._offLayout = onTouchLayoutChange((v) => this._applyLayout(v));

    this._applyTouchMode();
  }

  /** STEROWANIE DOTYKIEM (touchLayout.js): 'full' arc or 'simple' diamond; CSS moves the buttons. */
  _applyLayout(layout) {
    this.layout = layout === 'simple' ? 'simple' : 'full';
    this.rootEl.dataset.layout = this.layout;
    // the simple layout has no PODKRĘĆ button: a curl left switched on must not stay on unseen
    if (this.layout === 'simple' && this.input?.touchFinesse) {
      this.input.setTouchFinesse(false);
      this.btnEls.finesse?.classList.remove('is-on');
      this.btnEls.finesse?.setAttribute('aria-pressed', 'false');
    }
    this._releaseAll();
  }

  _build(parent) {
    const root = document.createElement('div');
    root.className = 'tc-root';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="tc-zone" data-tc="zone">
        <div class="tc-stick-ghost" data-tc="ghost"><span>Ruch</span></div>
        <div class="tc-stick" data-tc="stick"><div class="tc-stick-knob" data-tc="knob"></div></div>
      </div>
      <div class="tc-actions" data-tc="actions">
        ${ACTION_BUTTONS.map(
          ([name, size]) => `
          <button type="button" tabindex="-1" class="tc-btn ${size} tc-btn-${name}" data-btn="${name}">
            ${
              name === 'shoot'
                ? '<svg class="tc-charge" viewBox="0 0 100 100" aria-hidden="true"><circle class="tc-charge-track" cx="50" cy="50" r="46"/><circle class="tc-charge-fill" data-tc="charge" cx="50" cy="50" r="46" pathLength="100"/></svg>'
                : ''
            }
            <span class="tc-btn-label" data-label="${name}">${LABELS.attack[name]}</span>
          </button>`
        ).join('')}
      </div>
      <div class="tc-top" data-tc="top">
        <button type="button" tabindex="-1" class="tc-top-btn" data-top="camera" aria-label="${t('Kamera')}">${ICONS.camera}</button>
        <button type="button" tabindex="-1" class="tc-top-btn" data-top="pause" aria-label="${t('Pauza')}">${ICONS.pause}</button>
      </div>`;

    parent.appendChild(root);

    this.rootEl = root;
    this.zoneEl = root.querySelector('[data-tc="zone"]');
    this.stickEl = root.querySelector('[data-tc="stick"]');
    this.knobEl = root.querySelector('[data-tc="knob"]');
    this.ghostEl = root.querySelector('[data-tc="ghost"]');
    this.actionsEl = root.querySelector('[data-tc="actions"]');
    this.topEl = root.querySelector('[data-tc="top"]');
    this.chargeEl = root.querySelector('[data-tc="charge"]');
    this.btnEls = {};
    root.querySelectorAll('[data-btn]').forEach((el) => {
      this.btnEls[el.dataset.btn] = el;
    });
    this.labelEls = {};
    root.querySelectorAll('[data-label]').forEach((el) => {
      this.labelEls[el.dataset.label] = el;
    });
  }

  // ---------------------------------------------------------------------------
  // Mode / visibility
  // ---------------------------------------------------------------------------

  _handleWindowPointerDown(e) {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      // Mark touch as the latest device so a later key / pad press is seen as a switch
      if (this.input) this.input.lastInputSource = 'touch';
      this._lastSource = 'touch';
      if (!this.touchMode) {
        this.touchMode = true;
        this._applyTouchMode();
      }
    } else if (e.pointerType === 'mouse' && this.touchMode) {
      this.touchMode = false;
      this._applyTouchMode();
    }
  }

  _applyTouchMode() {
    this._syncBodyClass();
    this._refreshVisibility();
  }

  // `is-touch` reshapes the menus (the pause menu drops its keyboard / pad table and shrinks to a card).
  // While paused, a device switch must not move the layout under the finger: the first touch on the
  // table (to scroll it) would otherwise collapse it and the lifted finger would land on WZNÓW GRĘ.
  // The switch is applied once the game runs again.
  _syncBodyClass() {
    if (this._lastState?.paused) return;
    document.body.classList.toggle('is-touch', this.touchMode);
  }

  _setVisible(visible) {
    if (visible === this.visible) return;
    this.visible = visible;
    this.rootEl.classList.toggle('is-visible', visible);
    document.body.classList.toggle('tc-playing', visible);
    if (visible) this._resetPageZoom();
    if (!visible) {
      this._releaseAll();
    } else {
      // Only add our own pause / camera buttons when the HUD does not show tappable ones
      this.topEl.classList.toggle('is-hidden', this._hudHasTopButtons());
    }
  }

  _refreshVisibility(state = this._lastState) {
    const phase = state?.phase;
    const live = Boolean(state) && !state.paused && phase !== 'fulltime' && phase !== 'idle';
    this._setVisible(this.touchMode && live);
  }

  _hudHasTopButtons() {
    const hud = document.getElementById('hud-layer');
    if (!hud) return false;
    const pause = hud.querySelector('[data-action="toggle-pause"]');
    const cam = hud.querySelector('[data-action="cycle-camera"]');
    const tappable = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 32 && r.height >= 32 && getComputedStyle(el).visibility !== 'hidden';
    };
    return tappable(pause) && tappable(cam);
  }

  /**
   * Call every frame. `state` = engine.getState() during a match, or null in the draft.
   */
  update(state) {
    this.inMatch = Boolean(state);
    this._lastState = state;

    // Keyboard / gamepad used -> leave touch mode; touch used again -> back
    const src = this.input?.lastInputSource ?? null;
    if (src !== this._lastSource) {
      this._lastSource = src;
      const wantTouch = src === 'touch';
      if ((src === 'keyboard' || src === 'gamepad' || wantTouch) && wantTouch !== this.touchMode) {
        this.touchMode = wantTouch;
      }
    }
    this._syncBodyClass();

    this._refreshVisibility(state);
    if (this.visible) {
      const now = performance.now();
      if (now >= this._zoomCheckAt) {
        // (a zoom that does not give way after a few tries: only now and then, not a viewport swap every 0.6 s)
        this._zoomCheckAt = now + ((this._zoomTries || 0) >= 3 ? 10000 : ZOOM_RESET_MS);
        this._resetPageZoom();
      }
    }

    if (!state) {
      this._lastRedScore = null;
      return;
    }

    // Goal haptics for the user's team
    const red = state.score?.red ?? 0;
    if (this._lastRedScore != null && red > this._lastRedScore && this.touchMode) {
      vibrate([70, 50, 110]);
    }
    this._lastRedScore = red;

    if (!this.visible) return;

    // Attack / defence context (same rule as the HUD hints)
    const players = Array.isArray(state.players) ? state.players : [];
    const active = players.find((p) => p.id === state.controlledId) || players.find((p) => p.isControlled);
    const me = state.myTeam || 'red';
    const sp = state.phase === 'set_piece' && state.setPiece?.team === me ? state.setPiece : null;
    // the rival's direct free kick at our wall (a krokodyl to lay: setPieces.js shot.cr)
    const spDef = state.phase === 'set_piece' && state.setPiece?.type === 'free_kick' && state.setPiece.team !== me && state.setPiece.shot?.cr;
    // (a pass on its way to him counts as having it: the buttons queue his first-time action, and the labels
    // no longer flip to the defensive set for the half second every pass takes)
    const onBall = Boolean(active?.hasBall || (active && state.ball?.passTargetId != null && state.ball.passTargetId === active.id));
    // a rival outfielder on the ball: ZMIANA goes as the through button (tap: the switch, hold: WYJŚCIE BRAMKARZA)
    this._rivalOnBall = Boolean(active && players.some((p) => p.hasBall && !p.isGK && p.team !== active.team));
    let seq = this.getSequence?.() || null;
    if (seq === 'pick' && currentEra()) seq = 'pick-retro';
    const ctx = seq && LABELS[`seq-${seq}`]
      ? `seq-${seq}`
      : sp && LABELS[`sp-${sp.type}`] ? `sp-${sp.type}` : spDef ? 'sp-free_kick_def' : onBall ? 'attack' : state.amp ? 'amp-defend' : 'defend';
    if (ctx !== this.context) {
      this.context = ctx;
      // CSS knows attack / defend / seq (goal sequence: only the labelled buttons stay)
      this.rootEl.dataset.context = seq ? 'seq' : sp ? 'attack' : spDef || ctx === 'amp-defend' ? 'defend' : ctx;
      this.rootEl.classList.toggle('tc-sp', Boolean(sp) && !seq); // set piece: no ZWÓD / PODKRĘĆ
      for (const [name, el] of Object.entries(this.labelEls)) {
        el.textContent = LABELS[ctx][name];
        this.btnEls[name]?.classList.toggle('is-blank', !LABELS[ctx][name]);
        // a long label (◀ PODKRĘĆ, DOŚRODKUJ) gets a smaller size and may wrap, so it stays inside the circle
        this.btnEls[name]?.classList.toggle('is-long', (LABELS[ctx][name] || '').length > 7);
      }
    }

    // Shot charge ring
    const holdingShot = this.input?.touchHeld?.has('shoot');
    const charge = holdingShot && ctx === 'attack' ? Math.max(0, Math.min(1, Number(state.shotCharge) || 0)) : 0;
    const q = Math.round(charge * 100);
    if (q !== this._chargeShown) {
      this._chargeShown = q;
      this.chargeEl.style.strokeDashoffset = String(100 - q);
      this.btnEls.shoot.classList.toggle('is-charging', q > 0);
      this.btnEls.shoot.classList.toggle('is-full', q >= 95);
    }
  }

  // ---------------------------------------------------------------------------
  // Joystick
  // ---------------------------------------------------------------------------

  _handleStickDown(e) {
    if (!this.visible || this.stick.pointerId != null) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (e.clientX > w * STICK_ZONE_WIDTH || e.clientY < TOP_RESERVED) return;
    e.preventDefault();
    this.stick.pointerId = e.pointerId;
    try {
      this.zoneEl.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events may not be capturable
    }
    // Keep the whole ring on screen
    this.stick.baseX = Math.max(STICK_EDGE, Math.min(w - STICK_EDGE, e.clientX));
    this.stick.baseY = Math.max(STICK_EDGE, Math.min(h - STICK_EDGE, e.clientY));
    this.stickEl.style.transform = `translate3d(${this.stick.baseX}px, ${this.stick.baseY}px, 0)`;
    this.stickEl.classList.add('is-active');
    this.rootEl.classList.add('has-used-stick');
    this._moveStick(e.clientX, e.clientY);
  }

  _handleStickMove(e) {
    if (e.pointerId !== this.stick.pointerId) return;
    e.preventDefault();
    this._moveStick(e.clientX, e.clientY);
  }

  _handleStickUp(e) {
    if (e.pointerId !== this.stick.pointerId) return;
    this._releaseStick();
  }

  _moveStick(x, y) {
    let dx = x - this.stick.baseX;
    let dy = y - this.stick.baseY;
    let dist = Math.hypot(dx, dy);
    if (dist > STICK_RADIUS) {
      // The base follows a thumb that slides past the rim, so the thumb is never more than one radius
      // from the centre: turning back takes the same short move wherever the thumb has drifted to
      // (with a fixed base it first had to travel all the way back across the overshoot).
      const pull = (dist - STICK_RADIUS) / dist;
      const bx = Math.max(STICK_EDGE, Math.min(window.innerWidth - STICK_EDGE, this.stick.baseX + dx * pull));
      const by = Math.max(STICK_EDGE, Math.min(window.innerHeight - STICK_EDGE, this.stick.baseY + dy * pull));
      if (bx !== this.stick.baseX || by !== this.stick.baseY) {
        this.stick.baseX = bx;
        this.stick.baseY = by;
        this.stickEl.style.transform = `translate3d(${bx}px, ${by}px, 0)`;
        dx = x - bx;
        dy = y - by;
        dist = Math.hypot(dx, dy);
      }
      // (base held by the screen edge: the knob still stops at the rim)
      if (dist > STICK_RADIUS) {
        dx = (dx / dist) * STICK_RADIUS;
        dy = (dy / dist) * STICK_RADIUS;
      }
    }
    this.knobEl.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    const norm = Math.min(dist, STICK_RADIUS) / STICK_RADIUS;
    const magnitude =
      norm <= STICK_DEADZONE ? 0 : Math.min(1, (norm - STICK_DEADZONE) / (STICK_FULL - STICK_DEADZONE));
    this.input?.setTouchMove(dx, dy, magnitude);
  }

  _releaseStick() {
    if (this.stick.pointerId != null) {
      try {
        if (this.zoneEl.hasPointerCapture(this.stick.pointerId)) {
          this.zoneEl.releasePointerCapture(this.stick.pointerId);
        }
      } catch {
        // ignore
      }
    }
    this.stick.pointerId = null;
    this.stickEl.classList.remove('is-active');
    this.knobEl.style.transform = 'translate3d(0, 0, 0)';
    this.input?.setTouchMove(0, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // Buttons
  // ---------------------------------------------------------------------------

  _handleBtnDown(e) {
    if (!this.visible) return;
    const btn = e.currentTarget;
    const name = btn.dataset.btn;
    e.preventDefault();
    if (name === 'finesse') {
      // toggle, not a held button
      const on = !this.input?.touchFinesse;
      this.input?.setTouchFinesse(on);
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', String(on));
      vibrate(8);
      return;
    }
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    this.buttonPointers.set(e.pointerId, name);
    btn.classList.add('is-pressed');
    // in defence PRZEZ is ZMIANA: a switch to the next man (switchPlayer cycles), sent as the switch itself so
    // a pass arriving at that moment never turns it into a through ball; with a rival on the ball it goes as the
    // through button, which the engine reads as tap = the switch, hold = WYJŚCIE BRAMKARZA (matchEngine._stepKeeperCall)
    // (a direct free kick: ◀ PODKRĘĆ is the switch press, the through press being the low drive's toggle)
    const act =
      name === 'through' && (((this.context === 'defend' || this.context === 'amp-defend') && !this._rivalOnBall) || this.context === 'sp-free_kick' || this.context === 'sp-free_kick_def')
        ? 'switch'
        : name;
    this._btnActs.set(e.pointerId, act);
    this.input?.setTouchButton(act, true);
    vibrate(name === 'shoot' ? 14 : 8);
  }

  _handleBtnUp(e) {
    const name = this.buttonPointers.get(e.pointerId);
    if (!name) return;
    this.buttonPointers.delete(e.pointerId);
    const act = this._btnActs.get(e.pointerId) || name;
    this._btnActs.delete(e.pointerId);
    // Same button may still be held by another finger
    if ([...this.buttonPointers.values()].includes(name)) return;
    this.btnEls[name]?.classList.remove('is-pressed');
    if (name === 'shoot' && this.context === 'attack' && this._chargeShown > 0) {
      vibrate(Math.round(18 + this._chargeShown * 0.4));
    }
    this.input?.setTouchButton(act, false);
  }

  _handleTopClick(e) {
    const btn = e.target.closest('[data-top]');
    if (!btn || !this.visible) return;
    if (btn.dataset.top === 'pause') this.onPause?.();
    else if (btn.dataset.top === 'camera') this.onCamera?.();
  }

  _releaseAll() {
    this._releaseStick();
    this.buttonPointers.clear();
    this._btnActs.clear();
    for (const el of Object.values(this.btnEls)) el.classList.remove('is-pressed', 'is-charging', 'is-full');
    this._chargeShown = -1;
    this.input?.clearTouch();
  }

  /**
   * ZOOM NA iPHONIE: the page zoomed in (visualViewport.scale > 1) -> back to 1. iOS has no API for it; a viewport
   * with maximum-scale=1 clamps the zoom at once, and the original tag comes back a moment later (menus can zoom).
   */
  _resetPageZoom() {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (vv && !(vv.scale > 1.01)) this._zoomTries = 0;
    if (!vv || !(vv.scale > 1.01) || this._zoomResetting) return;
    this._zoomTries = (this._zoomTries || 0) + 1;
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    const orig = meta.getAttribute('content') || '';
    this._zoomResetting = true;
    meta.setAttribute('content', `${orig.replace(/,? *maximum-scale=[^,]*/g, '')}, maximum-scale=1.0`);
    setTimeout(() => {
      meta.setAttribute('content', orig);
      this._zoomResetting = false;
    }, 400);
  }

  dispose() {
    this._offLayout?.();
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.removeEventListener(g, this._onGesture);
    document.removeEventListener('touchmove', this._onTouchMoveZoom);
    document.removeEventListener('touchend', this._onTouchEndZoom);
    this._releaseAll();
    window.removeEventListener('pointerdown', this._onWindowPointerDown, { capture: true });
    this.rootEl.remove();
    document.body.classList.remove('is-touch', 'tc-playing');
  }
}
