// Responsive Red-team Classic FIFA PC keyboard + Gamepad controls for the 6v6 football game:
// Keyboard (Classic FIFA PC):
// - Arrow keys: 8-way SCREEN-RELATIVE movement (Right/Left/Up/Down on screen; converted to
//   world XZ through the match camera's screen basis — see setScreenBasis())
// - E: Sprint
// - S: Ground Pass (with possession) / Switch to nearest defender (without possession)
// - D / Space: Hold to charge Shot (with possession) / Standing Tackle (without possession)
//   + hold Shift: finesse curler into the far corner · tap A while D is held: chip (podcinka)
// - A: Cross / Lob Pass (with possession) / Slide Tackle lunge (without possession)
// - R (+ direction): skill move / zwód while dribbling (src/game/skillMoves.js); with E held: elastico / rainbow
// - W: Through-Ball / Na dobieg (with possession) / Switch to nearest defender (without possession)
//   tap = the assisted lead; hold = the pass power bar, release to play it (matchEngine, PASS_TUNING.THROUGH_*)
//   + hold Shift: lofted through ball over the back line (prostopadła górą)
// - Q / Tab: Manual switch to nearest Red outfielder to ball; at a late corner / long free kick one goal down:
//   Bramkarz w pole karne (the keeper goes up, src/game/keeperUp.js)
// - C: Camera cycle callback
// - Escape / P: Pause toggle callback
//
// Standard Gamepad (Xbox / PlayStation DualSense / DualShock / USB):
// - Left Stick (analog 360°) / D-Pad: Movement & Menu navigation
// - RT (7) / R2: Sprint
// - A (0) / Cross: Ground Pass (on pitch) | Confirm (in menus)
// - X (2) / Square: Hold to charge Shot / Tackle (on pitch) | Randomize (in Draft)
//   + hold RB: finesse curler · tap B while X is held: chip (podcinka)
//   at a direct free kick: LB / RB curl the ball left / right
// - B (1) / Circle: Lob / Cross / Slide Tackle (on pitch) | Cancel / Remove / Resume (in menus)
// - Y (3) / Triangle: Through-Ball (on pitch; hold = pass power, like W) | Auto-Squad (in Draft)
//   + hold RB: lofted through ball (prostopadła górą)
// - LB (4) / L1: Switch Player (on pitch; late corner one goal down: keeper up, keeperUp.js) | Switch Team Red/Blue (in Draft)
// - RB (5) / R1: Finesse modifier (on pitch) | Switch Team Blue (in Draft)
// - Right stick pushed any way (axes 2/3): skill move / zwód that way while dribbling (RT held: elastico / rainbow)
// - R3 (11, right stick click): skill move in the left stick's direction
// - L3 (10): the same, from the phone pad's ZWÓD button only (on a real pad the left stick clicks in by
//   accident while sprinting)
// - Back/View (8): Camera toggle (on pitch) | Back/View or R3: Stadium 3D preview (in Draft)
// - Start/Options (9): Pause / Resume (on pitch) | Start Match (in Draft)
//
// Touch (phones / tablets, see touchControls.js): a floating screen-space joystick and on-screen
// buttons feed this same controller through setTouchMove() / setTouchButton(), so the engine sees
// one input state whichever device is used. lastInputSource tells the UI which device was used last.

import { virtualPads, listGamepads } from './virtualPads.js';
import { padButtonMap } from './padLayout.js';
import { KB_SETS, allKbCodes, onBindingsChange } from './inputBindings.js';

// The keys above are the defaults: WŁASNE KLAWISZE (inputBindings.js) can change every one of them, and the
// pad buttons below too (padButtonMap). The Sets are refilled in place when the player changes a key.
const UP_CODES = KB_SETS.up;
const DOWN_CODES = KB_SETS.down;
const LEFT_CODES = KB_SETS.left;
const RIGHT_CODES = KB_SETS.right;
const SPRINT_CODES = KB_SETS.sprint;
// Shift = finesse modifier while shooting (no longer a second sprint key)
const FINESSE_CODES = KB_SETS.finesse;
const SKILL_CODES = KB_SETS.skill;
const PASS_CODES = KB_SETS.pass;
const SHOOT_CODES = KB_SETS.shoot;
const LOB_CODES = KB_SETS.lob;
const THROUGH_CODES = KB_SETS.through;
const SWITCH_CODES = KB_SETS.switch;
const CAMERA_CODES = KB_SETS.camera;
const TACTIC_CODES = KB_SETS.tactic; // in-match tactics (tactics.js): next plan
const PAUSE_CODES = new Set(['Escape', 'KeyP']); // fixed
// ZASTAWIENIE PIŁKI (shielding.js): hold its key with the ball (F by default, WŁASNE KLAWISZE). On a pad it is a
// HOLD of the tactic button (LT by default): a short click still changes the plan (released before
// PAD_SHIELD_HOLD_SEC), a longer hold shields instead.
const SHIELD_CODES = KB_SETS.shield;
const PAD_SHIELD_HOLD_SEC = 0.28;

// the browser's own use of a match key (scrolling, focus, quick find...) is stopped during play
let PREVENT_DEFAULT_CODES = allKbCodes();
onBindingsChange(() => {
  PREVENT_DEFAULT_CODES = allKbCodes();
});

const STICK_DEADZONE = 0.18;
const STICK_MAX = 0.95;
// Right stick = skill move: fires when the stick goes past FLICK_ON, re-armed under FLICK_OFF, and armed
// only once the stick was seen at rest. On a standard-mapping pad axes 2/3 are the right stick and nothing
// else, so any push counts, quick or slow, with or without the sprint trigger. On other pads (clones,
// DirectInput) those axes may be the triggers, so there only a real flick counts: out of the rest zone and
// past FLICK_ON within FLICK_SEC, and not together with the sprint trigger (FLICK_RT_GUARD_SEC).
const FLICK_ON = 0.72;
const FLICK_OFF = 0.35;
const FLICK_SEC = 0.25;
const FLICK_RT_GUARD_SEC = 0.15;
const UI_REPEAT_INITIAL = 0.26;
const UI_REPEAT_RATE = 0.13;

function isEditableElement(target) {
  if (!target || typeof target.tagName !== 'string') return false;
  const tag = target.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

export function detectPlayStation(id = '') {
  if (/xbox/i.test(id)) return false;
  return /dualshock|dualsense|playstation|ps4|ps5|054c|^wireless controller$/i.test(String(id).trim());
}

export function shortenPadName(id = '') {
  if (!id) return 'Gamepad';
  if (/dualsense/i.test(id)) return 'DualSense';
  if (/dualshock/i.test(id)) return 'DualShock';
  if (/xbox/i.test(id)) return 'Xbox Pad';
  if (detectPlayStation(id)) return 'PlayStation Pad';
  const cleaned = id.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  if (!cleaned) return 'Gamepad';
  return cleaned.length > 22 ? `${cleaned.slice(0, 21)}…` : cleaned;
}

function isBtnPressed(btn, threshold = 0.35) {
  if (!btn) return false;
  return Boolean(btn.pressed || (typeof btn.value === 'number' && btn.value > threshold));
}

export class InputController {
  constructor({
    onCameraToggle = null,
    onPauseToggle = null,
    onGamepadChange = null,
    onUiNav = null,
    keyboard = 'all',
  } = {}) {
    this.onCameraToggle = onCameraToggle;
    // Local 2P (MECZ WE DWÓCH): each team's controller listens to one device. boundPad = that pad's index
    // as listGamepads() reports it (a phone pad is 90 / 91); null = any pad (one player). keyboard:
    // 'all' | 'pause' (only Esc / P pause) | 'off'.
    this.boundPad = null;
    this.keyboardMode = keyboard;
    this.onPauseToggle = onPauseToggle;
    this.onGamepadChange = onGamepadChange;
    this.onUiNav = onUiNav;

    this.heldCodes = new Set();
    this.inMatch = false;
    this.paused = false;

    this.pending = {
      shootPressed: false,
      shootReleased: false,
      passPressed: false,
      lobPressed: false,
      throughPressed: false,
      switchPressed: false,
      skillPressed: false,
      skillDir: null, // world XZ from a right-stick flick (null = use the move stick)
      tacticPressed: false, // T / pad LT / HUD chip: cycle the team's plan
    };

    // Gamepad state
    this.gamepadState = {
      connected: false,
      index: null,
      id: '',
      shortName: '',
      isPlayStation: false,
    };
    this.padMove = { x: 0, z: 0, magnitude: 0, active: false };
    this.padSprint = false;
    this.padShootHeld = false;
    this.padPassHeld = false;
    this.padThroughHeld = false;
    this.padLobHeld = false;
    this.padFinesse = false; // RB held
    this.padShield = false; // the tactic button (LT) held past PAD_SHIELD_HOLD_SEC: shield the ball
    this._ltHeldSec = -1; // how long the tactic button has been down (-1 = up)
    this._rsFlickArmed = false; // armed once the right stick is seen at rest
    this._rsOutSec = 0; // how long the right stick has been out of its rest zone
    this._rtPressAge = Infinity; // seconds since RT (sprint) went down
    this._padPrevBtns = new Array(18).fill(false);
    // Touch finesse toggle (TouchControls "PODKRĘĆ")
    this.touchFinesse = false;

    // Touch state (screen-space joystick + held on-screen buttons), fed by TouchControls
    this.touchMove = { x: 0, z: 0, magnitude: 0, active: false };
    this.touchHeld = new Set();
    // 'keyboard' | 'gamepad' | 'touch' | null: the device that produced input last
    this.lastInputSource = null;

    // World XZ direction of screen-right and screen-down for the match camera.
    // Default = camera on the South (+Z) side; the world wires the real basis via setScreenBasis().
    this.screenBasis = { right: { x: 1, z: 0 }, down: { x: 0, z: 1 } };
    this._uiNavDir = { dx: 0, dy: 0 };
    this._uiNavTimer = 0;

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onBlur = this._handleBlur.bind(this);
    this._onGamepadConnected = this._handleGamepadConnected.bind(this);
    this._onGamepadDisconnected = this._handleGamepadDisconnected.bind(this);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
      window.addEventListener('gamepadconnected', this._onGamepadConnected);
      window.addEventListener('gamepaddisconnected', this._onGamepadDisconnected);
    }
  }

  getGamepadInfo() {
    return { ...this.gamepadState };
  }

  _updateGamepadMeta(pad) {
    if (pad && pad.connected) {
      const id = pad.id || 'Standard Gamepad';
      const changed = !this.gamepadState.connected || this.gamepadState.id !== id || this.gamepadState.index !== pad.index;
      if (changed) {
        this.gamepadState = {
          connected: true,
          index: pad.index ?? 0,
          id,
          shortName: shortenPadName(id),
          isPlayStation: detectPlayStation(id),
        };
        if (typeof this.onGamepadChange === 'function') {
          this.onGamepadChange(this.getGamepadInfo());
        }
      }
      return;
    }

    if (this.gamepadState.connected) {
      this.gamepadState = {
        connected: false,
        index: null,
        id: '',
        shortName: '',
        isPlayStation: false,
      };
      this.padMove = { x: 0, z: 0, magnitude: 0, active: false };
      this.padSprint = false;
      this.padFinesse = false;
      const wasShoot = this.padShootHeld;
      this.padShootHeld = false;
    this.padPassHeld = false;
    this.padThroughHeld = false;
    this.padLobHeld = false;
      this._padPrevBtns.fill(false);
      this._uiNavDir = { dx: 0, dy: 0 };
      this._uiNavTimer = 0;
      if (wasShoot && this.inMatch && !this.paused && !this._anyHeld(SHOOT_CODES) && !this.touchHeld.has('shoot')) {
        this.pending.shootReleased = true;
      }
      if (typeof this.onGamepadChange === 'function') {
        this.onGamepadChange(this.getGamepadInfo());
      }
    }
  }

  /** Local 2P: listen to this pad only (index from listGamepads()), keyboard as given. */
  bindDevice(padIndex, { keyboard = 'pause' } = {}) {
    this.boundPad = Number.isInteger(padIndex) ? padIndex : null;
    this.keyboardMode = keyboard;
    this.reset();
    this._padPrevBtns.fill(false);
    this._updateGamepadMeta(this._pickActiveGamepad());
  }

  /** Back to one player: any pad, the whole keyboard. */
  unbindDevice() {
    this.boundPad = null;
    this.keyboardMode = 'all';
    this.reset();
    this._padPrevBtns.fill(false);
    this._updateGamepadMeta(this._pickActiveGamepad());
  }

  _pickActiveGamepad() {
    if (this.boundPad != null) {
      for (const p of listGamepads()) if (p?.connected && p.index === this.boundPad) return p;
      return null;
    }
    // a phone linked as a pad (virtualPads.js) wins: whoever pairs one wants to play with it
    for (const vp of virtualPads) if (vp?.connected) return vp;
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    if (!pads) return null;

    if (this.gamepadState.index != null) {
      const preferred = pads[this.gamepadState.index];
      if (preferred && preferred.connected) return preferred;
    }

    let fallback = null;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected) {
        if (p.mapping === 'standard') return p;
        if (!fallback) fallback = p;
      }
    }
    return fallback;
  }

  _handleGamepadConnected(e) {
    if (e?.gamepad && this.boundPad == null) {
      this._updateGamepadMeta(e.gamepad);
    } else {
      this._updateGamepadMeta(this._pickActiveGamepad());
    }
  }

  _handleGamepadDisconnected() {
    this._updateGamepadMeta(this._pickActiveGamepad());
  }

  /**
   * Poll connected Standard Gamepad every animation frame (both match and menu/draft modes).
   */
  pollGamepad(dt = 0.016) {
    const pad = this._pickActiveGamepad();
    this._updateGamepadMeta(pad);
    if (!pad) return;

    const buttons = pad.buttons || [];
    const axes = pad.axes || [];

    const nowBtns = new Array(18).fill(false);
    const rising = new Array(18).fill(false);
    const falling = new Array(18).fill(false);

    for (let i = 0; i < 18; i++) {
      const thresh = i === 6 || i === 7 ? 0.25 : 0.35;
      const down = isBtnPressed(buttons[i], thresh);
      nowBtns[i] = down;
      rising[i] = down && !this._padPrevBtns[i];
      falling[i] = !down && this._padPrevBtns[i];
      this._padPrevBtns[i] = down;
    }

    // Analog left stick with radial deadzone
    const rawX = Number.isFinite(axes[0]) ? axes[0] : 0;
    const rawY = Number.isFinite(axes[1]) ? axes[1] : 0;
    const stickLen = Math.hypot(rawX, rawY);
    let stickX = 0;
    let stickY = 0;
    let stickMag = 0;
    if (stickLen > STICK_DEADZONE) {
      stickMag = Math.min(1, (stickLen - STICK_DEADZONE) / (STICK_MAX - STICK_DEADZONE));
      stickX = rawX / stickLen;
      stickY = rawY / stickLen;
    }

    if (stickMag > 0 || rising.some(Boolean)) {
      this.lastInputSource = 'gamepad';
    }

    // D-pad movement
    const dpX = (nowBtns[15] ? 1 : 0) - (nowBtns[14] ? 1 : 0);
    const dpY = (nowBtns[13] ? 1 : 0) - (nowBtns[12] ? 1 : 0);
    if (dpX !== 0 || dpY !== 0) {
      const dlen = Math.hypot(dpX, dpY) || 1;
      this.padMove = { x: dpX / dlen, z: dpY / dlen, magnitude: 1, active: true };
    } else if (stickMag > 0) {
      this.padMove = { x: stickX, z: stickY, magnitude: stickMag, active: true };
    } else {
      this.padMove = { x: 0, z: 0, magnitude: 0, active: false };
    }

    // Active match pitch controls
    if (this.inMatch && !this.paused) {
      this._uiNavDir = { dx: 0, dy: 0 };
      this._uiNavTimer = 0;

      if (rising[9]) {
        // Start / Options toggles pause cleanly
        this.padSprint = false;
        this.padFinesse = false;
        this.padShootHeld = false;
        this.padPassHeld = false;
        this.padThroughHeld = false;
        this.padLobHeld = false;
        this.padShield = false;
        this._ltHeldSec = -1;
        if (typeof this.onPauseToggle === 'function') {
          this.onPauseToggle();
        }
        return;
      }

      // Pad map (WŁASNE KLAWISZE + UKŁAD PADA, padLayout.js): by default A(✕) pass · X(□) shoot · B(○) lob /
      // cross · Y(△) through ball · LB switch · RB finesse · LT tactic · RT sprint · Back camera · R3 skill
      const B = padButtonMap(pad);

      if (rising[B.camera] && typeof this.onCameraToggle === 'function') {
        this.onCameraToggle();
      }

      // RT sprints; RB is the finesse-shot modifier
      this.padSprint = Boolean(nowBtns[B.sprint]);
      this.padFinesse = Boolean(nowBtns[B.finesse]);

      // Right-stick flick -> skill move in the flick direction (screen space -> world like the left stick)
      const padDt = Math.min(Math.max(dt || 0.016, 0.001), 0.1);
      this._rtPressAge = rising[B.sprint] ? 0 : this._rtPressAge + padDt;
      const standard = pad.mapping === 'standard';
      const rsX = Number.isFinite(axes[2]) ? axes[2] : 0;
      const rsY = Number.isFinite(axes[3]) ? axes[3] : 0;
      const rsLen = Math.hypot(rsX, rsY);
      if (rsLen <= FLICK_OFF) {
        this._rsFlickArmed = true;
        this._rsOutSec = 0;
      } else {
        this._rsOutSec += padDt;
        if (rsLen >= FLICK_ON && this._rsFlickArmed) {
          this._rsFlickArmed = false;
          if (standard || (this._rsOutSec <= FLICK_SEC && this._rtPressAge >= FLICK_RT_GUARD_SEC)) {
            this.pending.skillPressed = true;
            this.pending.skillDir = this._screenToWorld(rsX / rsLen, rsY / rsLen, 1);
            this.lastInputSource = 'gamepad';
          }
        }
      }

      // the classic (PES) layout swaps shoot and lob (a real pad only, the phone pad keeps its labels)
      const SHOOT_BTN = B.shoot;
      if (rising[B.pass]) this.pending.passPressed = true;
      if (rising[B.lob]) this.pending.lobPressed = true;
      if (rising[B.through]) this.pending.throughPressed = true;
      if (rising[B.switch]) this.pending.switchPressed = true;
      // LT: a click = next tactic (on release), a hold = shield the ball (ZASTAWIENIE PIŁKI)
      if (rising[B.tactic]) this._ltHeldSec = 0;
      else if (nowBtns[B.tactic] && this._ltHeldSec >= 0) this._ltHeldSec += padDt;
      if (falling[B.tactic] || (!nowBtns[B.tactic] && this._ltHeldSec >= 0)) {
        if (this._ltHeldSec >= 0 && this._ltHeldSec < PAD_SHIELD_HOLD_SEC) this.pending.tacticPressed = true;
        this._ltHeldSec = -1;
      }
      this.padShield = this._ltHeldSec >= PAD_SHIELD_HOLD_SEC;
      if ((rising[B.skill] || (rising[10] && virtualPads.has(pad))) && !this.pending.skillPressed) {
        // R3 (right stick click), or the phone pad's ZWÓD button (sent as L3): skill move where the left
        // stick points. Not L3 on a real pad: a left stick pushed hard in a sprint clicks in by itself, and
        // that was a rainbow every time. (A push of the right stick this frame keeps its own direction.)
        this.pending.skillPressed = true;
        this.pending.skillDir = null;
        this.lastInputSource = 'gamepad';
      }

      const otherShootHeld = this._anyHeld(SHOOT_CODES) || this.touchHeld.has('shoot');
      this.padShootHeld = Boolean(nowBtns[SHOOT_BTN]);
      this.padPassHeld = Boolean(nowBtns[B.pass]);
      this.padThroughHeld = Boolean(nowBtns[B.through]);
      this.padLobHeld = Boolean(nowBtns[B.lob]);
      if (rising[SHOOT_BTN]) {
        this.pending.shootPressed = true;
      } else if (falling[SHOOT_BTN] && !otherShootHeld) {
        this.pending.shootReleased = true;
      }
      return;
    }

    // Menu / Draft / Pause / Fulltime navigation
    this.padSprint = false;
    this.padFinesse = false;
    this.padShield = false;
    this._ltHeldSec = -1;
    this.padShootHeld = false;
    this.padPassHeld = false;
    this.padThroughHeld = false;
    this.padLobHeld = false;

    if (this.inMatch && this.paused && rising[9]) {
      if (typeof this.onPauseToggle === 'function') {
        this.onPauseToggle();
      }
      return;
    }

    let navDx = dpX;
    let navDy = dpY;
    if (navDx === 0 && Math.abs(rawX) > 0.55) navDx = Math.sign(rawX);
    if (navDy === 0 && Math.abs(rawY) > 0.55) navDy = Math.sign(rawY);

    let dirPulseX = 0;
    let dirPulseY = 0;
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.1);

    if (navDx !== this._uiNavDir.dx || navDy !== this._uiNavDir.dy) {
      this._uiNavDir = { dx: navDx, dy: navDy };
      if (navDx !== 0 || navDy !== 0) {
        dirPulseX = navDx;
        dirPulseY = navDy;
        this._uiNavTimer = UI_REPEAT_INITIAL;
      } else {
        this._uiNavTimer = 0;
      }
    } else if (navDx !== 0 || navDy !== 0) {
      this._uiNavTimer -= step;
      if (this._uiNavTimer <= 0) {
        dirPulseX = navDx;
        dirPulseY = navDy;
        this._uiNavTimer = UI_REPEAT_RATE;
      }
    }

    const hasBtnAction =
      rising[0] || rising[1] || rising[2] || rising[3] ||
      rising[4] || rising[5] || rising[8] || rising[9];

    if (dirPulseX !== 0 || dirPulseY !== 0 || hasBtnAction) {
      this.onUiNav?.({
        dx: dirPulseX,
        dy: dirPulseY,
        confirm: rising[0],
        cancel: rising[1],
        altX: rising[2],
        altY: rising[3],
        lb: rising[4],
        rb: rising[5],
        select: rising[8],
        start: rising[9],
      });
    }
  }

  rumble({ duration = 140, strong = 0.4, weak = 0.4 } = {}) {
    try {
      const pad = this._pickActiveGamepad();
      const act = pad?.vibrationActuator;
      if (act && typeof act.playEffect === 'function') {
        const res = act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: Math.max(20, Math.min(800, duration)),
          weakMagnitude: Math.max(0, Math.min(1, weak)),
          strongMagnitude: Math.max(0, Math.min(1, strong)),
        });
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
    } catch {
      // Ignore browsers without vibrationActuator support
    }
  }

  setInMatch(active) {
    this.inMatch = Boolean(active);
    if (!this.inMatch) {
      this.reset();
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      this.reset();
    }
  }

  reset() {
    this.heldCodes.clear();
    this.padMove = { x: 0, z: 0, magnitude: 0, active: false };
    this.padSprint = false;
    this.padShootHeld = false;
    this.padPassHeld = false;
    this.padThroughHeld = false;
    this.padLobHeld = false;
    this.padFinesse = false;
    this.padShield = false;
    this._ltHeldSec = -1;
    this.touchMove = { x: 0, z: 0, magnitude: 0, active: false };
    this.touchHeld.clear();
    this._uiNavDir = { dx: 0, dy: 0 };
    this._uiNavTimer = 0;
    this.pending.shootPressed = false;
    this.pending.shootReleased = false;
    this.pending.passPressed = false;
    this.pending.lobPressed = false;
    this.pending.throughPressed = false;
    this.pending.switchPressed = false;
    this.pending.skillPressed = false;
    this.pending.skillDir = null;
  }

  _normalizeCode(e) {
    if (e.code) return e.code;
    const k = String(e.key || '').toLowerCase();
    const fallbackMap = {
      w: 'KeyW',
      a: 'KeyA',
      s: 'KeyS',
      d: 'KeyD',
      e: 'KeyE',
      f: 'KeyF',
      j: 'KeyJ',
      k: 'KeyK',
      l: 'KeyL',
      q: 'KeyQ',
      x: 'KeyX',
      z: 'KeyZ',
      c: 'KeyC',
      p: 'KeyP',
      r: 'KeyR',
      ' ': 'Space',
      tab: 'Tab',
      escape: 'Escape',
      shift: 'ShiftLeft',
      arrowup: 'ArrowUp',
      arrowdown: 'ArrowDown',
      arrowleft: 'ArrowLeft',
      arrowright: 'ArrowRight',
    };
    return fallbackMap[k] || '';
  }

  _handleKeyDown(e) {
    if (isEditableElement(e.target)) return;
    const code = this._normalizeCode(e);
    if (!code) return;
    if (this.keyboardMode === 'all') this.lastInputSource = 'keyboard';

    // Pause toggle works whenever in match (even while paused)
    if (this.keyboardMode === 'off') return;
    if (this.inMatch && PAUSE_CODES.has(code)) {
      if (!e.repeat) {
        e.preventDefault();
        if (typeof this.onPauseToggle === 'function') {
          this.onPauseToggle();
        }
      }
      return;
    }

    if (!this.inMatch || this.paused || this.keyboardMode !== 'all') return;

    if (PREVENT_DEFAULT_CODES.has(code)) {
      e.preventDefault();
    }

    // Camera toggle fires once on non-repeat keydown
    if (CAMERA_CODES.has(code)) {
      if (!e.repeat && typeof this.onCameraToggle === 'function') {
        this.onCameraToggle();
      }
      return;
    }

    const wasHeld = this.heldCodes.has(code);
    this.heldCodes.add(code);

    if (!wasHeld && !e.repeat) {
      if (SHOOT_CODES.has(code)) {
        this.pending.shootPressed = true;
      } else if (PASS_CODES.has(code)) {
        this.pending.passPressed = true;
      } else if (LOB_CODES.has(code)) {
        this.pending.lobPressed = true;
      } else if (THROUGH_CODES.has(code)) {
        this.pending.throughPressed = true;
      } else if (SWITCH_CODES.has(code)) {
        this.pending.switchPressed = true;
      } else if (SKILL_CODES.has(code)) {
        this.pending.skillPressed = true;
        this.pending.skillDir = null;
      } else if (TACTIC_CODES.has(code)) {
        this.pending.tacticPressed = true;
      }
    }
  }

  /** HUD tactic chip (and other UI): ask for the next plan, like T. */
  pressTactic() {
    if (!this.inMatch || this.paused) return;
    this.pending.tacticPressed = true;
  }

  _handleKeyUp(e) {
    const code = this._normalizeCode(e);
    if (!code) return;

    const wasKbShoot = this._anyHeld(SHOOT_CODES);
    this.heldCodes.delete(code);

    if (
      this.inMatch &&
      !this.paused &&
      SHOOT_CODES.has(code) &&
      wasKbShoot &&
      !this._anyHeld(SHOOT_CODES) &&
      !this.padShootHeld &&
      !this.touchHeld.has('shoot')
    ) {
      this.pending.shootReleased = true;
    }
  }

  _handleBlur() {
    this.reset();
  }

  // Programmatic key helper for automated tests or virtual controls
  setVirtualKey(code, pressed) {
    const wasShootHeld = this.isShootHeld();
    if (pressed) {
      const wasHeld = this.heldCodes.has(code);
      this.heldCodes.add(code);
      if (!wasHeld) {
        if (SHOOT_CODES.has(code)) this.pending.shootPressed = true;
        else if (PASS_CODES.has(code)) this.pending.passPressed = true;
        else if (LOB_CODES.has(code)) this.pending.lobPressed = true;
        else if (THROUGH_CODES.has(code)) this.pending.throughPressed = true;
        else if (SWITCH_CODES.has(code)) this.pending.switchPressed = true;
        else if (SKILL_CODES.has(code)) {
          this.pending.skillPressed = true;
          this.pending.skillDir = null;
        } else if (CAMERA_CODES.has(code) && typeof this.onCameraToggle === 'function') this.onCameraToggle();
        else if (PAUSE_CODES.has(code) && typeof this.onPauseToggle === 'function') this.onPauseToggle();
      }
    } else {
      this.heldCodes.delete(code);
      if (SHOOT_CODES.has(code) && wasShootHeld && !this.isShootHeld()) {
        this.pending.shootReleased = true;
      }
    }
  }

  /**
   * Touch joystick in SCREEN space (sx = right, sy = down; any length, it is normalised) with
   * analog magnitude [0..1]. Magnitude 0 (or no args) releases the stick.
   */
  setTouchMove(sx = 0, sy = 0, magnitude = 0) {
    const len = Math.hypot(sx, sy);
    const mag = Math.max(0, Math.min(1, Number(magnitude) || 0));
    if (len < 1e-6 || mag <= 0) {
      this.touchMove = { x: 0, z: 0, magnitude: 0, active: false };
      return;
    }
    this.touchMove = { x: sx / len, z: sy / len, magnitude: mag, active: true };
    this.lastInputSource = 'touch';
  }

  /**
   * On-screen button press / release. name: 'shoot' | 'pass' | 'lob' | 'through' | 'switch' | 'sprint'.
   * Rising edges queue the same one-shot actions as keyboard / pad; 'shoot' and 'sprint' are held.
   */
  setTouchButton(name, pressed) {
    if (pressed) this.lastInputSource = 'touch';
    const wasHeld = this.touchHeld.has(name);
    if (!this.inMatch || this.paused) {
      this.touchHeld.delete(name);
      return;
    }
    if (pressed) {
      if (wasHeld) return;
      this.touchHeld.add(name);
      if (name === 'shoot') this.pending.shootPressed = true;
      else if (name === 'pass') this.pending.passPressed = true;
      else if (name === 'lob') this.pending.lobPressed = true;
      else if (name === 'through') this.pending.throughPressed = true;
      else if (name === 'switch') this.pending.switchPressed = true;
      else if (name === 'skill') {
        this.pending.skillPressed = true;
        this.pending.skillDir = null;
      }
      return;
    }
    if (!wasHeld) return;
    this.touchHeld.delete(name);
    if (name === 'shoot' && !this._anyHeld(SHOOT_CODES) && !this.padShootHeld) {
      this.pending.shootReleased = true;
    }
  }

  /** Touch "PODKRĘĆ" toggle: while on, every shot is a finesse curler. */
  setTouchFinesse(on) {
    this.touchFinesse = Boolean(on);
    if (on) this.lastInputSource = 'touch';
  }

  /** Release every touch input (e.g. the touch layer was hidden mid-gesture). */
  clearTouch() {
    this.touchMove = { x: 0, z: 0, magnitude: 0, active: false };
    if (this.touchHeld.has('shoot')) this.setTouchButton('shoot', false);
    this.touchHeld.clear();
  }

  _anyHeld(codeSet) {
    for (const c of codeSet) {
      if (this.heldCodes.has(c)) return true;
    }
    return false;
  }

  /**
   * Set the world-space XZ directions that screen-right and screen-down map to
   * (usually StadiumCameraController.getScreenBasis()). Keeps arrows / stick / d-pad
   * moving the player in the same direction ON SCREEN whichever side the camera is on.
   */
  setScreenBasis(basis) {
    const r = basis?.right;
    const d = basis?.down;
    if (!r || !d || ![r.x, r.z, d.x, d.z].every(Number.isFinite)) return;
    const cur = this.screenBasis;
    const same =
      cur &&
      Math.abs(cur.right.x - r.x) + Math.abs(cur.right.z - r.z) + Math.abs(cur.down.x - d.x) + Math.abs(cur.down.z - d.z) < 1e-3;
    if (same) {
      this._pendingBasis = null;
      return;
    }
    const next = { right: { x: r.x, z: r.z }, down: { x: d.x, z: d.z } };
    // the view turned (camera mode, a set-piece camera, ends changed) while a direction is held: the held
    // direction keeps its meaning until it is let go, so the player never swerves under the thumb
    if (this._moveHeld && cur) {
      this._pendingBasis = next;
      return;
    }
    this.screenBasis = next;
    this._pendingBasis = null;
  }

  _screenToWorld(sx, sy, magnitude) {
    const { right, down } = this.screenBasis;
    const x = right.x * sx + down.x * sy;
    const z = right.z * sx + down.z * sy;
    const len = Math.hypot(x, z);
    if (len < 1e-6) return { x: 0, z: 0, magnitude: 0, active: false };
    return { x: x / len, z: z / len, magnitude, active: true };
  }

  /**
   * Returns normalized WORLD XZ input vector + analog magnitude [0..1].
   * Input is read screen-relative (Right/Left/Up/Down on screen, stick X right / Y down)
   * and converted to world space through screenBasis, so every consumer (movement,
   * pass/lob/through aim, shot Z bias, tackle lunge) stays consistent with the view.
   */
  getMoveVector() {
    if (!this.inMatch || this.paused) {
      return { x: 0, z: 0, magnitude: 0, active: false };
    }

    let sx = 0;
    let sy = 0;
    if (this._anyHeld(RIGHT_CODES)) sx += 1;
    if (this._anyHeld(LEFT_CODES)) sx -= 1;
    if (this._anyHeld(DOWN_CODES)) sy += 1;
    if (this._anyHeld(UP_CODES)) sy -= 1;

    // a new screen basis waits for the direction to be let go (setScreenBasis)
    this._moveHeld = sx !== 0 || sy !== 0 || this.touchMove.active || this.padMove.active;
    if (!this._moveHeld && this._pendingBasis) {
      this.screenBasis = this._pendingBasis;
      this._pendingBasis = null;
    }

    if (sx !== 0 || sy !== 0) {
      return this._screenToWorld(sx, sy, 1);
    }

    if (this.touchMove.active) {
      // touchMove holds the screen-space joystick (x = right, z = down)
      return this._screenToWorld(this.touchMove.x, this.touchMove.z, this.touchMove.magnitude);
    }

    if (this.padMove.active) {
      // padMove holds screen-space stick / d-pad (x = right, z = down)
      return this._screenToWorld(this.padMove.x, this.padMove.z, this.padMove.magnitude);
    }

    return { x: 0, z: 0, magnitude: 0, active: false };
  }

  isSprinting() {
    return this.inMatch && !this.paused && (this._anyHeld(SPRINT_CODES) || this.padSprint || this.touchHeld.has('sprint'));
  }

  /** Pass button held (S / pad A·✕ / touch PODANIE): when defending = contain the ball carrier. */
  isPassHeld() {
    return this.inMatch && !this.paused && (this._anyHeld(PASS_CODES) || this.padPassHeld || this.touchHeld.has('pass'));
  }

  isShootHeld() {
    return this.inMatch && !this.paused && (this._anyHeld(SHOOT_CODES) || this.padShootHeld || this.touchHeld.has('shoot'));
  }

  /** Through-ball button held (W / pad Y·△ / touch PRZEZ): its pass power charges (matchEngine). */
  isThroughHeld() {
    return this.inMatch && !this.paused && (this._anyHeld(THROUGH_CODES) || this.padThroughHeld || this.touchHeld.has('through'));
  }

  /** Lob button held (A / pad B·○ / touch LOB): PRZERZUT's power charges (matchEngine). */
  isLobHeld() {
    return this.inMatch && !this.paused && (this._anyHeld(LOB_CODES) || this.padLobHeld || this.touchHeld.has('lob'));
  }

  /**
   * ZASTAWIENIE PIŁKI (shielding.js): hold its key (F by default), hold the tactic button on a pad (past the
   * tactic click) or hold the touch ZASTAW button. The engine uses it only on the ball.
   */
  isShieldHeld() {
    if (!this.inMatch || this.paused) return false;
    return this._anyHeld(SHIELD_CODES) || this.padShield || this.touchHeld.has('shield');
  }

  /**
   * Curl RIGHT at a direct free kick (left is the switch press): E (keyboard), RB (pad, the pair of LB) or the
   * touch "Podkręć ▶" button. Not the pad's sprint trigger, and not the touch finesse toggle left on in play.
   */
  isCurlRightHeld() {
    return this.inMatch && !this.paused && (this._anyHeld(SPRINT_CODES) || this.padFinesse || this.touchHeld.has('sprint'));
  }

  /** Finesse modifier: Shift (keyboard), RB (pad) or the touch PODKRĘĆ toggle. */
  isFinesseHeld() {
    return this.inMatch && !this.paused && (this._anyHeld(FINESSE_CODES) || this.padFinesse || this.touchFinesse);
  }

  hasAnyActiveInput() {
    return (
      this.getMoveVector().active ||
      this.pending.shootPressed ||
      this.pending.passPressed ||
      this.pending.lobPressed ||
      this.pending.throughPressed
    );
  }

  consumeActions() {
    const out = {
      shootPressed: this.pending.shootPressed,
      shootReleased: this.pending.shootReleased,
      passPressed: this.pending.passPressed,
      lobPressed: this.pending.lobPressed,
      throughPressed: this.pending.throughPressed,
      switchPressed: this.pending.switchPressed,
      skillPressed: this.pending.skillPressed,
      skillDir: this.pending.skillDir,
      tacticPressed: this.pending.tacticPressed,
    };
    this.pending.tacticPressed = false;
    this.pending.shootPressed = false;
    this.pending.shootReleased = false;
    this.pending.passPressed = false;
    this.pending.lobPressed = false;
    this.pending.throughPressed = false;
    this.pending.switchPressed = false;
    this.pending.skillPressed = false;
    this.pending.skillDir = null;
    return out;
  }

  dispose() {
    this.reset();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      window.removeEventListener('gamepadconnected', this._onGamepadConnected);
      window.removeEventListener('gamepaddisconnected', this._onGamepadDisconnected);
    }
  }
}
