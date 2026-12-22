// PRYWATNOŚĆ, ZASADY I LICENCJE: the privacy policy, the terms of service and the open-source licences
// (texts in src/ui/legalText.js) in the menu panel's style (rulesPanel.css), three tabs.
// A layer of its own on <body>, so both the start menu (the link by the version) and the online hub
// (under the nickname) open the same panel. While it is open it owns the keyboard (Esc / Backspace close,
// left / right switch tabs, up / down scroll) and main.js hands it the pad's menu input.
import './rulesPanel.css';
import './legalPanel.css';
import { icon, keyCap, padGlyph } from './playerHelpers.js';
import { t } from '../i18n.js';
import { LEGAL_TABS, legalLang, legalTabHtml } from './legalText.js';

const REDUCED = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

let layer = null;
let tabIndex = 0;
let returnFocus = null;

/** A pad plugged in (for the key hints): the first connected one, PlayStation or not. */
function padInfo() {
  try {
    const pads = Array.from(navigator.getGamepads?.() || []).filter((p) => p && p.connected);
    if (!pads.length) return { padConnected: false, isPlayStation: false };
    return { padConnected: true, isPlayStation: /playstation|dualsense|dualshock|054c/i.test(pads[0].id || '') };
  } catch {
    return { padConnected: false, isPlayStation: false };
  }
}

export const isLegalOpen = () => Boolean(layer);

function render() {
  if (!layer) return;
  const lang = legalLang();
  const tab = LEGAL_TABS[tabIndex];
  const { padConnected, isPlayStation } = padInfo();
  const tabs = LEGAL_TABS.map(
    (tb, k) => `
      <button type="button" role="tab" class="jg-tab${k === tabIndex ? ' is-active' : ''}" data-legal="tab" data-tab="${k}"
        aria-selected="${k === tabIndex}">${icon(tb.icon)}<span>${tb.label[lang]}</span></button>`
  ).join('');
  const prev = padConnected ? padGlyph('lb', isPlayStation) : keyCap('left');
  const next = padConnected ? padGlyph('rb', isPlayStation) : keyCap('right');
  layer.innerHTML = `
    <div class="sm-controls-backdrop jg-backdrop" data-legal="backdrop" role="dialog" aria-modal="true" aria-labelledby="lg-title">
      <div class="jg-panel lg-panel">
        <header class="jg-head">
          <div class="jg-title-wrap">
            <span class="jg-kicker">${t('Prywatność, zasady i licencje')}</span>
            <h2 class="jg-title" id="lg-title">${tab.title[lang]}</h2>
          </div>
          <button type="button" class="sm-controls-close" data-legal="close">
            <span>${t('Zamknij')}</span>
            ${padConnected ? padGlyph('b', isPlayStation) : keyCap('Esc')}
          </button>
        </header>
        <nav class="jg-tabs" role="tablist">
          <span class="jg-tabs-key">${prev}</span>
          ${tabs}
          <span class="jg-tabs-key">${next}</span>
        </nav>
        <div class="jg-body lg-body" role="tabpanel" tabindex="0" data-tab-id="${tab.id}">
          <div class="lg-doc">${legalTabHtml(tab.id)}</div>
        </div>
      </div>
    </div>`;
  layer.querySelector('.lg-body')?.focus({ preventScroll: true });
}

function setTab(i) {
  tabIndex = (i + LEGAL_TABS.length) % LEGAL_TABS.length;
  render();
}

function scroll(dir) {
  layer?.querySelector('.lg-body')?.scrollBy({ top: dir * 160, behavior: REDUCED ? 'auto' : 'smooth' });
}

function onClick(e) {
  const el = e.target.closest?.('[data-legal]');
  if (!el) return;
  const what = el.dataset.legal;
  if (what === 'close') closeLegal();
  else if (what === 'tab') setTab(Number(el.dataset.tab) || 0);
  else if (what === 'backdrop' && e.target === el) closeLegal();
}

// capture on window: runs before the menus' own key handlers, which must not move behind the panel
function onKeyDown(e) {
  if (!layer || e.ctrlKey || e.metaKey || e.altKey) return;
  const code = e.code;
  if (code === 'Escape' || code === 'Backspace') {
    e.preventDefault();
    closeLegal();
  } else if (code === 'ArrowLeft' || code === 'KeyA' || code === 'ArrowRight' || code === 'KeyD') {
    e.preventDefault();
    setTab(tabIndex + (code === 'ArrowRight' || code === 'KeyD' ? 1 : -1));
  } else if (code === 'ArrowDown' || code === 'KeyS' || code === 'ArrowUp' || code === 'KeyW') {
    e.preventDefault();
    scroll(code === 'ArrowDown' || code === 'KeyS' ? 1 : -1);
  }
  // every key stops here (Enter must not start the mode focused behind the panel); the browser's own
  // actions still run: Page Up / Down and Space scroll, Tab moves focus, Enter follows a link
  e.stopImmediatePropagation();
}

/** Opens the panel on a tab: 'privacy' | 'terms' | 'licenses'. */
export function openLegal(tabId = 'privacy') {
  const i = LEGAL_TABS.findIndex((tb) => tb.id === tabId);
  tabIndex = i >= 0 ? i : 0;
  if (!layer) {
    returnFocus = document.activeElement;
    layer = document.createElement('div');
    layer.className = 'lg-layer';
    layer.addEventListener('click', onClick);
    document.body.appendChild(layer);
    window.addEventListener('keydown', onKeyDown, true);
  }
  render();
}

export function closeLegal() {
  if (!layer) return;
  window.removeEventListener('keydown', onKeyDown, true);
  layer.removeEventListener('click', onClick);
  layer.remove();
  layer = null;
  try {
    returnFocus?.focus?.({ preventScroll: true });
  } catch {
    /* the element is gone */
  }
  returnFocus = null;
}

/** The pad's menu input while the panel is open (main.js routes it here first). */
export function legalHandleNav(nav) {
  if (!layer || !nav) return;
  if (nav.cancel || nav.start) closeLegal();
  else if (nav.lb || nav.rb) setTab(tabIndex + (nav.rb ? 1 : -1));
  else if (nav.dx) setTab(tabIndex + Math.sign(nav.dx));
  else if (nav.dy) scroll(Math.sign(nav.dy));
}
