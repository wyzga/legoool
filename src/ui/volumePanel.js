// GŁOŚNOŚĆ: a small panel by the sound button (menu, squad picker, Twierdza, match HUD). A click on
// any sound button opens it instead of muting straight away: a slider for the master volume
// (MatchAudio.setVolume, saved in this browser) and a square mute button. The M key still mutes
// directly (main.js) and the panel follows it.
// Keyboard while it is open: left / right (and up / down) change the volume by 5%, M mutes, Esc or
// Enter closes. Pad (main.js routes the menu input here first): left / right, A mutes, B closes.
// Over the menus it owns the keyboard; in a match it only takes the keys it uses and closes itself
// after a few seconds without a touch, so the game goes on under it.
import './volumePanel.css';
import { icon, keyCap } from './playerHelpers.js';
import { t } from '../i18n.js';

const STEP = 5; // % per key / pad press
const MATCH_IDLE_CLOSE_MS = 5000;

let panel = null;
let opts = null;
let returnFocus = null;
let idleTimer = null;

export const isVolumeOpen = () => Boolean(panel);

const percent = () => Math.round((opts?.audio?.volume ?? 1) * 100);
const isMuted = () => Boolean(opts?.audio?.muted);

function touchOnly() {
  try {
    return Boolean(window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);
  } catch {
    return false;
  }
}

function render() {
  if (!panel) return;
  const v = percent();
  const silent = isMuted() || v === 0;
  panel.classList.toggle('is-muted', silent);
  const muteBtn = panel.querySelector('[data-vol="mute"]');
  muteBtn.innerHTML = icon(silent ? 'mute' : 'sound');
  muteBtn.setAttribute('aria-pressed', String(isMuted()));
  const label = isMuted() ? t('Włącz dźwięk') : t('Wycisz');
  muteBtn.setAttribute('aria-label', label);
  muteBtn.title = `${label} (M)`;
  const slider = panel.querySelector('[data-vol="slider"]');
  if (Number(slider.value) !== v) slider.value = String(v);
  slider.style.setProperty('--vol-fill', `${v}%`);
  slider.setAttribute('aria-valuetext', isMuted() ? t('wyciszone') : `${v}%`);
  panel.querySelector('[data-vol="value"]').textContent = isMuted() ? t('Wyciszone') : `${v}%`;
}

function place(anchor) {
  if (!panel) return;
  const r = anchor?.getBoundingClientRect?.();
  const pw = panel.offsetWidth;
  const ph = panel.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const M = 8;
  let left;
  let top;
  if (r && r.width + r.height > 0) {
    // under the button, right edges aligned; above it when there is no room below
    left = r.right - pw;
    top = r.bottom + M;
    if (top + ph > vh - M) top = r.top - ph - M;
  } else {
    left = (vw - pw) / 2;
    top = (vh - ph) / 2;
  }
  panel.style.left = `${Math.round(Math.min(Math.max(M, left), vw - pw - M))}px`;
  panel.style.top = `${Math.round(Math.min(Math.max(M, top), vh - ph - M))}px`;
}

function armIdleClose() {
  clearTimeout(idleTimer);
  idleTimer = opts?.modal ? null : setTimeout(closeVolume, MATCH_IDLE_CLOSE_MS);
}

function setVolume(pct) {
  const a = opts?.audio;
  if (!a) return;
  const v = Math.min(100, Math.max(0, Math.round(pct)));
  a.setVolume?.(v / 100);
  // turning it up while muted means "I want to hear it"
  if (v > 0 && a.muted) opts.onToggleMute?.();
  render();
  armIdleClose();
}

function toggleMute() {
  opts?.onToggleMute?.();
  // unmuting at 0% would still be silent: back to a sensible level
  if (!isMuted() && percent() === 0) opts?.audio?.setVolume?.(0.5);
  render();
  armIdleClose();
}

function onInput(e) {
  if (e.target?.dataset?.vol === 'slider') setVolume(Number(e.target.value));
}

function onClick(e) {
  const b = e.target.closest?.('[data-vol]');
  if (b?.dataset.vol === 'mute') toggleMute();
}

function onPointerDownOutside(e) {
  if (panel && !panel.contains(e.target) && !opts?.anchor?.contains?.(e.target)) closeVolume();
}

function onKeyDown(e) {
  if (!panel) return;
  const code = e.code;
  let used = true;
  if (code === 'Escape' || code === 'Enter' || code === 'NumpadEnter' || code === 'Backspace') {
    e.preventDefault();
    closeVolume();
  } else if (code === 'ArrowLeft' || code === 'ArrowDown') {
    e.preventDefault();
    setVolume(percent() - STEP);
  } else if (code === 'ArrowRight' || code === 'ArrowUp') {
    e.preventDefault();
    setVolume(percent() + STEP);
  } else if (code === 'KeyM' && !e.repeat) {
    e.preventDefault();
    toggleMute();
  } else {
    used = false;
  }
  // over the menus every key stops here (Enter must not start what is focused behind the panel)
  if (used || opts?.modal) e.stopImmediatePropagation();
}

/**
 * Opens the panel by the sound button.
 * @param {HTMLElement} anchor the sound button
 * @param {{ audio: object, onToggleMute: Function, modal?: boolean }} options onToggleMute mutes / unmutes
 *   (main.js: the same as M, keeps every sound button in sync); modal: over a menu (owns the keyboard)
 */
export function openVolume(anchor, options) {
  if (panel) {
    const same = opts?.anchor === anchor;
    closeVolume();
    if (same) return; // the button again: closes it
  }
  opts = { ...options, anchor };
  returnFocus = document.activeElement;
  panel = document.createElement('div');
  panel.className = 'vol-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', t('Głośność'));
  const hints = touchOnly()
    ? ''
    : `<div class="vol-hints">${keyCap('left')}${keyCap('right')}<span>${t('głośność')}</span>${keyCap('M')}<span>${t('wycisz')}</span>${keyCap('Esc')}<span>${t('zamknij')}</span></div>`;
  panel.innerHTML = `
    <div class="vol-head"><span class="vol-title">${t('Głośność')}</span><span class="vol-value" data-vol="value"></span></div>
    <div class="vol-row">
      <button type="button" class="vol-mute" data-vol="mute"></button>
      <input type="range" class="vol-slider" data-vol="slider" min="0" max="100" step="1" aria-label="${t('Głośność')}" />
    </div>
    ${hints}`;
  document.body.appendChild(panel);
  panel.addEventListener('input', onInput);
  panel.addEventListener('click', onClick);
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerdown', onPointerDownOutside, true);
  window.addEventListener('resize', closeVolume);
  render();
  place(anchor);
  armIdleClose();
  try {
    panel.querySelector('[data-vol="slider"]').focus({ preventScroll: true });
  } catch {
    /* no focus on this device */
  }
}

export function closeVolume() {
  if (!panel) return;
  clearTimeout(idleTimer);
  idleTimer = null;
  window.removeEventListener('keydown', onKeyDown, true);
  document.removeEventListener('pointerdown', onPointerDownOutside, true);
  window.removeEventListener('resize', closeVolume);
  panel.remove();
  panel = null;
  opts = null;
  try {
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  } catch {
    /* the element is gone */
  }
  returnFocus = null;
}

/** M pressed somewhere else (main.js toggleMute): the open panel shows the new state. */
export function syncVolumePanel() {
  render();
}

/** The pad's menu input while the panel is open (main.js routes it here first). */
export function volumeHandleNav(nav) {
  if (!panel || !nav) return;
  if (nav.cancel || nav.start) closeVolume();
  else if (nav.dx) setVolume(percent() + Math.sign(nav.dx) * STEP);
  else if (nav.dy) setVolume(percent() - Math.sign(nav.dy) * STEP);
  else if (nav.confirm) toggleMute();
}
