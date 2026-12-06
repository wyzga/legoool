// TELEFON JAKO PAD, the nudge (start menu): on a computer with a mouse and no pad, a card in the middle
// of the screen (the menu behind it a little blurred and darker) a moment after the menu shows. It comes
// back at most a few times (days apart) and never again once the panel was opened from it or a phone was paired.
import { icon } from './playerHelpers.js';
import { t } from '../i18n.js';

const KEY = 'hwg-phone-tip';
const MAX_SHOWS = 3;
const SNOOZE_MS = 3 * 24 * 3600 * 1000;

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      n: Number.isFinite(v?.n) ? v.n : 0,
      until: Number.isFinite(v?.until) ? v.until : 0,
      done: v?.done === true,
    };
  } catch {
    return { n: 0, until: 0, done: false };
  }
}

function save(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage blocked: the tip just shows once per page load */
  }
}

let shownThisLoad = false;

/** A desktop browser: a fine pointer that hovers, not the touch layout. */
export function isDesktop() {
  try {
    if (document.body?.classList.contains('is-touch')) return false;
    return Boolean(window.matchMedia?.('(pointer: fine) and (hover: hover)')?.matches);
  } catch {
    return false;
  }
}

export function shouldShowPhoneTip(now = Date.now()) {
  if (shownThisLoad || !isDesktop()) return false;
  const s = load();
  return !s.done && s.n < MAX_SHOWS && now >= s.until;
}

export function notePhoneTipShown() {
  shownThisLoad = true;
  const s = load();
  save({ ...s, n: s.n + 1 });
}

/** "Nie teraz" / X / Esc: back in a few days (until the last of its few showings). */
export function notePhoneTipSnoozed(now = Date.now()) {
  const s = load();
  save({ ...s, until: now + SNOOZE_MS, done: s.done || s.n >= MAX_SHOWS });
}

/** The panel was opened or a phone paired: the tip has done its job. */
export function notePhoneTipDone() {
  const s = load();
  if (!s.done) save({ ...s, done: true });
}

export function renderPhoneTip() {
  return `
    <div class="sm-tip-backdrop" data-tip-backdrop>
      <aside class="sm-phone-tip" role="dialog" aria-modal="true" aria-labelledby="sm-phone-tip-title">
        <button type="button" class="sm-phone-tip-x" data-action="phone-tip-close" aria-label="${t('Zamknij')}">${icon('close')}</button>
        <div class="sm-phone-tip-ico" aria-hidden="true">${icon('phone')}</div>
        <div class="sm-phone-tip-body">
          <span class="sm-phone-tip-kicker">${t('Grasz na komputerze?')}</span>
          <h2 class="sm-phone-tip-title" id="sm-phone-tip-title">${t('Spróbuj sterowania telefonem w trybie pada!')}</h2>
          <p class="sm-phone-tip-lead">${t('Zeskanuj kod QR i graj telefonem jak padem: gałka pod kciukiem, podanie, strzał i sprint. Bez aplikacji i kabli.')}</p>
          <div class="sm-phone-tip-actions">
            <button type="button" class="pp-btn is-primary" data-action="phone-tip-go">${icon('phone')}<span>${t('Pokaż kod QR')}</span></button>
            <button type="button" class="pp-btn" data-action="phone-tip-close"><span>${t('Nie teraz')}</span></button>
          </div>
        </div>
      </aside>
    </div>`;
}
