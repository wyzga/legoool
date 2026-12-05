import { keyCap, arrowKeys, padGlyph } from './playerHelpers.js';
import { t } from '../i18n.js';

// Shared control reference used by both the Start Screen ("STEROWANIE") and the in-match Pause menu.
// kb: keyboard keys, pad: logical (Xbox-layout) pad buttons; 'a+b' = combo (hold first, press second).
export const CONTROL_GROUPS = [
  {
    title: t('Ruch'),
    rows: [
      { label: t('Bieg'), kb: ['@arrows'], pad: ['ls', 'dpad'] },
      { label: 'Sprint', kb: ['E'], pad: ['rt'] },
    ],
  },
  {
    title: t('Z piłką'),
    rows: [
      { label: t('Podanie (również z pierwszej piłki)'), kb: ['S'], pad: ['a'] },
      {
        label: t('Klepka: przytrzymaj podanie chwilę dłużej (lub podaj w sprincie), podający wybiega; partner oddaje mu jednym podaniem'),
        kb: ['S', 'E+S'],
        pad: ['a', 'rt+a'],
      },
      { label: t('Strzał (przytrzymaj, puść w zielonym polu paska = idealnie · wolej przed odbiorem)'), kb: ['D', t('Spacja')], pad: ['x'] },
      { label: t('Strzał podkręcony (w dalszy róg)'), kb: ['Shift+D'], pad: ['rb+x'] },
      { label: t('Podcinka (strzał, potem lob)'), kb: ['D+A'], pad: ['x+b'] },
      { label: t('Lob / wrzutka'), kb: ['A'], pad: ['b'] },
      { label: t('Podanie na dobieg'), kb: ['W'], pad: ['y'] },
      { label: t('Prostopadła górą (nad linią obrony)'), kb: ['Shift+W'], pad: ['rb+y'] },
      { label: t('Zwód: w bok przerzutka, przód ruleta, tył cofnięcie'), kb: ['R'], pad: ['rs'] },
      { label: t('Zwód w sprincie: w bok elastico, przód tęcza piętą nad rywalem'), kb: ['E+R'], pad: ['rt+rs'] },
    ],
  },
  {
    title: t('Bez piłki'),
    rows: [
      { label: t('Odbiór stojący (szybki wypad)'), kb: ['D', t('Spacja')], pad: ['x'] },
      { label: t('Wślizg (dłuższy zasięg; od tyłu w nogi = faul i kartka)'), kb: ['A'], pad: ['b'] },
      { label: t('Górna piłka: strzał głową, szczupak lub wolej'), kb: ['D', t('Spacja')], pad: ['x'] },
      { label: t('Górna piłka: zgranie głową do partnera'), kb: ['A'], pad: ['b'] },
      { label: t('Krycie / doskok (przytrzymaj)'), kb: ['S'], pad: ['a'] },
      { label: t('Zmiana zawodnika'), kb: ['Q', 'Tab'], pad: ['lb'] },
    ],
  },
  {
    title: t('Mecz'),
    rows: [
      { label: t('Taktyka: normalnie, pressing, kontra, autobus'), kb: ['T'], pad: ['lt'] },
      { label: t('Kamera'), kb: ['C'], pad: ['back', 'r3'] },
      { label: t('Dźwięk wycisz / włącz'), kb: ['M'], pad: [] },
      { label: t('Pauza'), kb: ['Esc', 'P'], pad: ['start'] },
    ],
  },
];

function renderKbToken(key) {
  const k = String(key);
  if (k === '@arrows') return arrowKeys();
  if (k.length > 1 && k.includes('+')) {
    return k
      .split('+')
      .map((part) => keyCap(part))
      .join('<span class="or">+</span>');
  }
  return keyCap(k);
}

function renderPadToken(btn, isPlayStation) {
  const b = String(btn);
  if (b.includes('+')) {
    return b
      .split('+')
      .map((part) => padGlyph(part, isPlayStation))
      .join('<span class="or">+</span>');
  }
  return padGlyph(b, isPlayStation);
}

export function renderControlsTableHtml({ padActive = false, isPlayStation = false } = {}) {
  const kbCell = (keys) => (keys.length ? keys.map(renderKbToken).join('<span class="or">/</span>') : '<span class="ctl-dash">—</span>');
  const padCell = (btns) =>
    btns.length ? btns.map((b) => renderPadToken(b, isPlayStation)).join('<span class="or">/</span>') : '<span class="ctl-dash">—</span>';

  const groups = CONTROL_GROUPS.map(
    (group) => `
      <tbody>
        <tr class="ctl-group"><th colspan="3" scope="rowgroup">${group.title}</th></tr>
        ${group.rows
          .map(
            (row) => `
          <tr>
            <th scope="row">${row.label}</th>
            <td class="ctl-kb">${kbCell(row.kb)}</td>
            <td class="ctl-pad">${padCell(row.pad)}</td>
          </tr>`
          )
          .join('')}
      </tbody>`
  ).join('');

  return `
    <table class="ctl-table ${padActive ? 'is-pad-active' : 'is-kb-active'}">
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">${t('Akcja')}</span></th>
          <th scope="col" class="ctl-kb">${t('Klawiatura')}</th>
          <th scope="col" class="ctl-pad">${padActive && isPlayStation ? 'PlayStation' : 'Pad'}</th>
        </tr>
      </thead>
      ${groups}
    </table>
  `;
}
