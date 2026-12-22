import './rulesPanel.css';
import { keyCap, actionKeyCap, actionArrowKeys, actionPadGlyph, padGlyph, icon } from './playerHelpers.js';
import { t } from '../i18n.js';
import { getPadLayout, realPadButtonMap } from '../game/padLayout.js';
import { BIND_ACTIONS, PAD_BTN_NAMES, codeLabel, getKbBinding, isKbDefault, isPadDefault } from '../game/inputBindings.js';
import { getTouchLayout } from '../game/touchLayout.js';

// Shared control reference: the Start Screen's STEROWANIE panel (renderControlsPanel, tabs in the
// "Jak grać" style of rulesPanel.js) and the in-match Pause menu (renderControlsTableHtml, every group).
// kb: keyboard keys, pad: logical (Xbox-layout) pad buttons; 'a+b' = combo (hold first, press second).
export const CONTROL_GROUPS = [
  {
    id: 'move',
    title: t('Ruch'),
    rows: [
      { label: t('Bieg'), kb: ['@arrows'], pad: ['ls', 'dpad'] },
      { label: 'Sprint', kb: ['E'], pad: ['rt'] },
    ],
  },
  {
    id: 'ball',
    title: t('Z piłką'),
    rows: [
      { label: t('Podanie (również z pierwszej piłki)'), kb: ['S'], pad: ['a'] },
      {
        label: t('Klepka: przytrzymaj podanie chwilę dłużej (lub podaj w sprincie), podający wybiega; partner oddaje mu jednym podaniem'),
        kb: ['S', 'E+S'],
        pad: ['a', 'rt+a'],
      },
      { label: t('Przyjęcie kierunkowe (mecze offline): pchnij kierunek tuż przed tym, jak piłka dojdzie, a pierwszy kontakt minie obrońcę. Za późno albo mocne podanie do słabego technika: piłka odskakuje'), kb: ['@arrows'], pad: ['ls'] },
      { label: t('Strzał (przytrzymaj, puść w zielonym polu paska = idealnie · wolej przed odbiorem)'), kb: ['D', t('Spacja')], pad: ['x'] },
      { label: t('Strzał podkręcony (w dalszy róg)'), kb: ['Shift+D'], pad: ['rb+x'] },
      { label: t('Podcinka (strzał, potem lob)'), kb: ['D+A'], pad: ['x+b'] },
      { label: t('Lob / wrzutka'), kb: ['A'], pad: ['b'] },
      { label: t('Przerzut na drugie skrzydło (przytrzymaj lob: długa, płaska i szybka piłka; pasek = jak daleko przed partnera)'), kb: ['A'], pad: ['b'] },
      { label: t('Ostre wstrzelenie wzdłuż bramki (ze skrzydła pod polem karnym: nisko i mocno pod nogi lub na szczupaka)'), kb: ['Shift+A'], pad: ['rb+b'] },
      { label: t('Podanie na dobieg (przytrzymaj = siła, puść w zielonym polu paska = idealnie)'), kb: ['W'], pad: ['y'] },
      { label: t('Prostopadła górą (nad linią obrony)'), kb: ['Shift+W'], pad: ['rb+y'] },
      { label: t('Zwód: w bok przerzutka, przód ruleta, tył cofnięcie'), kb: ['R'], pad: ['rs', 'r3'] },
      { label: t('Zwód w sprincie: w bok elastico, przód tęcza piętą nad rywalem'), kb: ['E+R'], pad: ['rt+rs'] },
      { label: t('Zamach-zmyłka: na początku ładowania strzału wciśnij podanie (zryw w bok, obrońca lub bramkarz daje się nabrać)'), kb: ['D+S'], pad: ['x+a'] },
      { label: t('Puść!: podanie po ziemi do Ciebie, partner wolny za Tobą: zwód tuż przed piłką i przepuszczasz ją między nogami'), kb: ['R'], pad: ['rs'] },
      {
        label: t('Zastaw piłkę ciałem (przytrzymaj): plecami do rywala, trudniej odebrać, zjada kondycję; wejście od tyłu to częsty faul. Na padzie krótkie kliknięcie dalej zmienia taktykę'),
        kb: ['F'],
        pad: ['lt'],
      },
    ],
  },
  {
    id: 'defend',
    title: t('Bez piłki'),
    rows: [
      { label: t('Odbiór stojący (szybki wypad)'), kb: ['D', t('Spacja')], pad: ['x'] },
      { label: t('Wślizg (dłuższy zasięg; od tyłu w nogi = faul i kartka)'), kb: ['A'], pad: ['b'] },
      { label: t('Ofiarny blok: odbiór lub wślizg w chwili strzału rywala, stojąc mu na drodze; piłka odbija się od zawodnika, czasem rykoszetem dalej w stronę bramki'), kb: ['D', 'A'], pad: ['x', 'b'] },
      { label: t('Górna piłka: strzał głową, szczupak lub wolej'), kb: ['D', t('Spacja')], pad: ['x'] },
      { label: t('Złoty wolej: strzał, gdy pierścień pod spadającą piłką zrobi się złoty (efekt i dźwięk, siła strzału bez zmian)'), kb: ['D', t('Spacja')], pad: ['x'] },
      { label: t('Górna piłka: zgranie głową do partnera'), kb: ['A'], pad: ['b'] },
      { label: t('Krycie / doskok (przytrzymaj)'), kb: ['S'], pad: ['a'] },
      { label: t('Pojedynek (mecze offline): przytrzymaj krycie, zawodnik trzyma dystans i idzie bokiem razem z rywalem, kierunek zamyka jedną stronę. Zielony pierścień i „TERAZ!”: piłka uciekła mu od nogi, wtedy odbiór'), kb: ['S', 'S+D'], pad: ['a', 'a+x'] },
      { label: t('Zawołaj kolegę do odbioru (przytrzymaj): najbliższy partner doskakuje do rywala z drugiej strony. Do rywala, który zastawia piłkę na Twojej połowie, dobiega sam'), kb: ['F'], pad: ['lt'] },
      { label: t('Zmiana zawodnika'), kb: ['Q', 'Tab'], pad: ['lb'] },
      { label: t('Wyjście bramkarza, gdy rywal ma piłkę (przytrzymaj; krótko = zmiana zawodnika)'), kb: ['W'], pad: ['y'] },
    ],
  },
  {
    id: 'match',
    title: t('Mecz'),
    rows: [
      { label: t('Taktyka: normalnie, pressing, kontra, autobus'), kb: ['T'], pad: ['lt'] },
      { label: t('Bramkarz w pole karne (rożny lub daleki wolny, ostatnie 30 s, przegrywasz jedną bramką)'), kb: ['Q'], pad: ['lb'] },
      { label: t('Rzut wolny bezpośredni: podkręcenie w lewo / w prawo'), kb: ['Q', 'E'], pad: ['lb', 'rb'] },
      { label: t('Rzut wolny: płaski strzał pod murem (włącz / wyłącz; przejdzie pod skaczącym murem, zatrzyma go stojący mur i krokodyl)'), kb: ['W'], pad: ['y'] },
      { label: t('Rzut wolny rywali: krokodyl za murem (połóż / odwołaj; zatrzyma płaski strzał, kosztuje jednego kryjącego w polu karnym)'), kb: ['A'], pad: ['b'] },
      { label: t('Rzut wolny rywali: skok muru w chwili strzału'), kb: ['S'], pad: ['a'] },
      { label: t('Dźwięk wycisz / włącz'), kb: ['M'], pad: [] },
      { label: t('Pauza'), kb: ['Esc', 'P'], pad: ['start'] },
    ],
  },
];

// STEROWANIE tabs: the basics first (four keys, big), then the full reference in three parts
export const CONTROL_TABS = [
  { id: 'basics', label: t('Podstawy'), icon: 'pad' },
  { id: 'ball', label: t('Z piłką'), icon: 'ball', groups: ['ball'] },
  { id: 'defend', label: t('Bez piłki'), icon: 'shield', groups: ['defend'] },
  { id: 'match', label: t('Ruch i mecz'), icon: 'bolt', groups: ['move', 'match'] },
  { id: 'bind', label: t('Przypisz'), icon: 'shuffle' },
];

/**
 * PRZYPISZ (WŁASNE KLAWISZE, game/inputBindings.js): every match action with its key and its pad button;
 * click one (or pick a row with the pad and press A) and press the new key / button. A key another action
 * had swaps over. bind = { capture: { kind: 'kb' | 'pad', id } | null, sel: row index, msg }.
 */
function bindTab(padConnected, isPlayStation, bind = {}) {
  const cap = bind.capture || null;
  const padMap = realPadButtonMap();
  const rows = BIND_ACTIONS.map((a, i) => {
    const kbWait = cap?.kind === 'kb' && cap.id === a.id;
    const padWait = cap?.kind === 'pad' && cap.id === a.id;
    const kbBtn = `<button type="button" class="cg-bind-btn${kbWait ? ' is-wait' : ''}" data-action="bind-kb" data-bind="${a.id}"
        aria-label="${t('Klawisz: {action}', { action: a.label })}">${kbWait ? `<span class="cg-bind-wait">${t('Wciśnij klawisz')}</span>` : keyCap(codeLabel(getKbBinding(a.id)))}</button>`;
    // ZASTAW: no button of its own on a pad, a hold of the tactic button (shown as set)
    const padBtn = a.padHold
      ? `<span class="cg-bind-fixed" title="${t('Przytrzymaj przycisk taktyki')}">${padGlyph(PAD_BTN_NAMES[padMap[a.padHold]], isPlayStation)}<span class="or">${t('przytrzymaj')}</span></span>`
      : a.pad === false
        ? `<span class="cg-bind-fixed">${padGlyph('ls', isPlayStation)}<span class="or">/</span>${padGlyph('dpad', isPlayStation)}</span>`
        : `<button type="button" class="cg-bind-btn${padWait ? ' is-wait' : ''}" data-action="bind-pad" data-bind="${a.id}"
        aria-label="${t('Przycisk pada: {action}', { action: a.label })}">${padWait ? `<span class="cg-bind-wait">${t('Wciśnij przycisk')}</span>` : padGlyph(PAD_BTN_NAMES[padMap[a.id]], isPlayStation)}</button>`;
    return `
      <tr class="${padConnected && bind.sel === i ? 'is-sel' : ''}" data-bind-row="${i}">
        <th scope="row">${a.label}</th>
        <td class="ctl-kb">${kbBtn}</td>
        <td class="ctl-pad">${padBtn}</td>
      </tr>`;
  }).join('');
  const dirty = !isKbDefault() || !isPadDefault();
  const hint = padConnected
    ? t('{a} zmień przycisk wybranej akcji · {x} przywróć domyślne · {start} anuluj czekanie', {
        a: padGlyph('a', isPlayStation),
        x: padGlyph('x', isPlayStation),
        start: padGlyph('start', isPlayStation),
      })
    : t('Kliknij klawisz albo przycisk pada i wciśnij nowy. Zajęty zamienia się miejscami. {esc} anuluje.', { esc: keyCap('Esc') });
  return `
    <div class="cg-bind">
      <p class="cg-bind-hint">${hint}</p>
      <table class="ctl-table cg-bind-table">
        <thead>
          <tr>
            <th scope="col"><span class="sr-only">${t('Akcja')}</span></th>
            <th scope="col" class="ctl-kb">${t('Klawiatura')}</th>
            <th scope="col" class="ctl-pad">${t('Pad')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="cg-bind-note">${t('Na stałe: pauza {pause}, wyciszenie {mute}, reakcje online {emotes}. W menu pad zawsze: {a} wybór, {b} wstecz.', {
        pause: `${keyCap('Esc')}${keyCap('P')}${padGlyph('start', isPlayStation)}`,
        mute: keyCap('M'),
        emotes: `${keyCap('1')}–${keyCap('4')}`,
        a: padGlyph('a', isPlayStation),
        b: padGlyph('b', isPlayStation),
      })}</p>
      <div class="cg-bind-foot">
        <span class="cg-bind-msg" role="status" aria-live="polite">${bind.msg || ''}</span>
        <button type="button" class="cg-bind-reset" data-action="bind-reset"${dirty ? '' : ' disabled'}>${icon('rematch')}<span>${t('Przywróć domyślne')}</span></button>
      </div>
    </div>`;
}

// keys are named by their defaults and shown as set (WŁASNE KLAWISZE, game/inputBindings.js); '' = a
// second default key that no longer works
function renderKbToken(key) {
  const k = String(key);
  if (k === '@arrows') return actionArrowKeys();
  if (k.length > 1 && k.includes('+')) {
    const parts = k.split('+').map((part) => actionKeyCap(part));
    return parts.some((p) => !p) ? '' : parts.join('<span class="or">+</span>');
  }
  return actionKeyCap(k);
}

/** Tokens joined with '/', the empty ones (keys no longer in use) and repeats left out. */
const joinTokens = (list) => [...new Set(list.filter(Boolean))].join('<span class="or">/</span>');

function renderPadToken(btn, isPlayStation) {
  const b = String(btn);
  if (b.includes('+')) {
    return b
      .split('+')
      .map((part) => actionPadGlyph(part, isPlayStation))
      .join('<span class="or">+</span>');
  }
  return actionPadGlyph(b, isPlayStation);
}

/**
 * The reference as a table, one section per group (all of them, or only `groups` by id).
 * The column of the device in use is lit, the other one dimmed.
 */
export function renderControlsTableHtml({ padActive = false, isPlayStation = false, groups = null } = {}) {
  const kbCell = (keys) => joinTokens(keys.map(renderKbToken)) || '<span class="ctl-dash">—</span>';
  const padCell = (btns) =>
    btns.length ? btns.map((b) => renderPadToken(b, isPlayStation)).join('<span class="or">/</span>') : '<span class="ctl-dash">—</span>';

  const list = groups ? CONTROL_GROUPS.filter((g) => groups.includes(g.id)) : CONTROL_GROUPS;
  const body = list
    .map(
      (group) => `
      <tbody>
        ${list.length > 1 || !groups ? `<tr class="ctl-group"><th colspan="3" scope="rowgroup">${group.title}</th></tr>` : ''}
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
    )
    .join('');

  return `
    <table class="ctl-table ${padActive ? 'is-pad-active' : 'is-kb-active'}">
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">${t('Akcja')}</span></th>
          <th scope="col" class="ctl-kb">${t('Klawiatura')}</th>
          <th scope="col" class="ctl-pad">${padActive && isPlayStation ? 'PlayStation' : t('Pad')}</th>
        </tr>
      </thead>
      ${body}
    </table>
  `;
}

/** Podstawy: the four keys that play the game, big (like the rules panel's facts), and four tips. */
function basicsTab(padActive, isPlayStation) {
  const kb = (k) => renderKbToken(k);
  const pad = (b) => renderPadToken(b, isPlayStation);
  const main = (k, b) => (padActive ? pad(b) : kb(k));
  const other = (k, b) =>
    padActive ? `<span class="cg-alt">${t('Klawiatura')} ${kb(k)}</span>` : `<span class="cg-alt">${t('Pad')} ${pad(b)}</span>`;
  const fact = (k, b, label, text) => `
    <div class="jg-fact cg-key">
      <div class="jg-fact-big cg-big">${main(k, b)}</div>
      <div class="jg-fact-label">${label}</div>
      <p>${text}</p>
      ${other(k, b)}
    </div>`;
  const tip = (title, text) => `<div class="jg-tip"><b>${title}</b><span>${text}</span></div>`;
  const keys = (kbKeys, padBtns) =>
    padActive ? joinTokens(padBtns.map(pad)) : joinTokens(kbKeys.map(kb));
  return `
    <div class="jg-facts">
      ${fact('S', 'a', t('Podanie'), t('Z piłką podajesz do partnera. Bez piłki przytrzymaj, żeby kryć i doskoczyć do rywala.'))}
      ${fact('D', 'x', t('Strzał'), t('Przytrzymaj i puść w zielonym polu. Bez piłki szybki odbiór, w powietrzu główka albo wolej.'))}
      ${fact('A', 'b', t('Lob i wślizg'), t('Z piłką wrzutka górą. Bez piłki wślizg: od tyłu w nogi to faul i kartka.'))}
      ${fact('E', 'rt', 'Sprint', t('Przytrzymaj, żeby biec szybciej. Sprint zjada kondycję.'))}
    </div>
    <h3 class="jg-sub">${t('Warto wiedzieć')}</h3>
    <div class="jg-tips">
      ${tip(t('Z pierwszej piłki'), t('Gdy podanie leci do Ciebie, wciśnij wcześniej Podanie, Strzał albo Lob: zagrasz bez przyjęcia, także z woleja.'))}
      ${tip(t('Zmiana zawodnika'), t('{keys} przełącza zawodnika, którym sterujesz.', { keys: keys(['Q', 'Tab'], ['lb']) }))}
      ${tip(t('Wyjście bramkarza'), t('Rywal ma piłkę: przytrzymaj {keys}, a bramkarz wybiegnie do niego i rzuci się pod nogi. Puść, a wróci na linię. Za wcześnie wyjdzie, to przelobują go albo miną.', { keys: keys(['W'], ['y']) }))}
      ${tip(t('Zwód'), t('{keys}: w bok przerzutka, przód ruleta, tył cofnięcie. W sprincie elastico i tęcza.', { keys: keys(['R'], ['rs']) }))}
      ${tip(t('Zmyłki'), t('Ładujesz strzał i od razu wciskasz Podanie: zamach-zmyłka. Zwód tuż przed podaniem po ziemi, gdy partner jest wolny za Tobą: puszczasz piłkę między nogami.'))}
      ${tip(t('Zastaw piłkę'), t('Przytrzymaj {keys} przy piłce: stajesz plecami do rywala i trudniej Ci ją odebrać, ale tracisz kondycję. Kto wejdzie od tyłu, często fauluje.', { keys: keys(['F'], ['lt']) }))}
      ${tip(t('Rywal zastawia piłkę'), t('Nie wchodź mu w plecy, bo to faul. Kryj go, a kolega dobiegnie z drugiej strony. Przytrzymaj {keys} bez piłki, żeby zawołać go od razu.', { keys: keys(['F'], ['lt']) }))}
      ${tip(t('Taktyka i pauza'), t('{tactic} zmienia taktykę, {pause} zatrzymuje mecz.', { tactic: keys(['T'], ['lt']), pause: keys(['Esc'], ['start']) }))}
    </div>`;
}

/**
 * UKŁAD PADA switch (game/padLayout.js): Alternatywny (X shoot, B lob; the default) or Klasyczny like PES
 * (B shoot, X lob / long pass). Square buttons; the pad's Y toggles it while the panel is open.
 */
function padLayoutSwitch(padConnected, isPlayStation) {
  const cur = getPadLayout();
  const g = (b) => padGlyph(b, isPlayStation);
  const opt = (id, label, shoot, lob) => `
    <button type="button" class="cg-layout-btn${cur === id ? ' is-active' : ''}" data-action="pad-layout" data-layout="${id}"
      role="radio" aria-checked="${cur === id}">
      <span class="cg-layout-name">${label}</span>
      <span class="cg-layout-map">${g(shoot)}<span>${t('strzał')}</span>${g(lob)}<span>${t('lob / długie')}</span></span>
    </button>`;
  return `
    <div class="cg-layout" role="radiogroup" aria-label="${t('Układ pada')}">
      <span class="cg-layout-label">${t('Układ pada')}${padConnected ? `<span class="cg-layout-key">${g('y')}</span>` : ''}</span>
      ${opt('alt', t('Alternatywny'), 'x', 'b')}
      ${opt('classic', t('Klasyczny (jak w PES)'), 'b', 'x')}
    </div>`;
}

// mini maps of the two touch layouts: [cx, cy, r, kind] (shoot red, pass white, the rest outlined)
const TOUCH_MAPS = {
  full: [[43, 25, 7.5, 's'], [29, 30, 6.5, 'p'], [30, 16, 5.5, ''], [44, 10, 5.5, ''], [15, 31, 5.5, ''], [16, 19, 4, ''], [22, 7, 3.5, '']],
  simple: [[34, 7, 6, ''], [22, 19, 6, 's'], [46, 19, 6, ''], [34, 31, 6, 'p'], [10, 31, 4.5, '']],
};

function touchMap(id) {
  const dots = TOUCH_MAPS[id]
    .map(([x, y, r, k]) => `<circle cx="${x}" cy="${y}" r="${r}" class="${k === 's' ? 'is-shoot' : k === 'p' ? 'is-pass' : ''}"/>`)
    .join('');
  return `<svg class="cg-touch-map" viewBox="0 0 54 38" aria-hidden="true">${dots}</svg>`;
}

/**
 * STEROWANIE DOTYKIEM switch (game/touchLayout.js): Pełne (the thumb arc, every button) or Proste (a pad's
 * face-button diamond + sprint). Shared by the STEROWANIE panel and the pause menu on a touch screen
 * (data-action="touch-layout", data-layout="full" | "simple").
 */
export function renderTouchLayoutSwitch() {
  const cur = getTouchLayout();
  const opt = (id, label, desc) => `
    <button type="button" class="cg-layout-btn cg-touch-btn${cur === id ? ' is-active' : ''}" data-action="touch-layout" data-layout="${id}"
      role="radio" aria-checked="${cur === id}">
      ${touchMap(id)}
      <span class="cg-touch-text"><span class="cg-layout-name">${label}</span><span class="cg-touch-desc">${desc}</span></span>
    </button>`;
  return `
    <div class="cg-layout cg-touch" role="radiogroup" aria-label="${t('Sterowanie dotykiem')}">
      <span class="cg-layout-label">${t('Sterowanie dotykiem')}</span>
      ${opt('full', t('Pełne'), t('wszystkie przyciski, także zwód i podkręcenie'))}
      ${opt('simple', t('Proste'), t('cztery przyciski jak w padzie i sprint'))}
    </div>`;
}

/** The whole STEROWANIE panel (a dialog over the menu), built like the rules panel. */
export function renderControlsPanel(tabIndex, { padConnected = false, isPlayStation = false, touch = false, bind = null } = {}) {
  const i = Math.max(0, Math.min(CONTROL_TABS.length - 1, tabIndex | 0));
  const tab = CONTROL_TABS[i];
  const tabs = CONTROL_TABS.map(
    (tb, k) => `
      <button type="button" role="tab" class="jg-tab${k === i ? ' is-active' : ''}" data-action="controls-tab" data-tab="${k}"
        aria-selected="${k === i}">${icon(tb.icon)}<span>${tb.label}</span></button>`
  ).join('');
  const prev = padConnected ? padGlyph('lb', isPlayStation) : keyCap('left');
  const next = padConnected ? padGlyph('rb', isPlayStation) : keyCap('right');
  const body =
    tab.id === 'bind'
      ? bindTab(padConnected, isPlayStation, bind || {})
      : tab.groups
        ? renderControlsTableHtml({ padActive: padConnected, isPlayStation, groups: tab.groups })
        : basicsTab(padConnected, isPlayStation);
  return `
    <div class="sm-controls-backdrop jg-backdrop" role="dialog" aria-modal="true" aria-labelledby="sm-ctl-title">
      <div class="jg-panel cg-panel">
        <header class="jg-head">
          <div class="jg-title-wrap">
            <span class="jg-kicker">${t('Klawiatura i pad')}</span>
            <h2 class="jg-title" id="sm-ctl-title">${t('Sterowanie')}</h2>
          </div>
          <button type="button" class="sm-controls-close" data-action="close-controls">
            <span>${t('Zamknij')}</span>
            ${padConnected ? padGlyph('b', isPlayStation) : keyCap('Esc')}
          </button>
        </header>
        <nav class="jg-tabs" role="tablist">
          <span class="jg-tabs-key">${prev}</span>
          ${tabs}
          <span class="jg-tabs-key">${next}</span>
        </nav>
        <div class="jg-body cg-body" role="tabpanel" tabindex="0" data-tab-id="${tab.id}">${touch ? renderTouchLayoutSwitch() : ''}${padLayoutSwitch(padConnected, isPlayStation)}${body}</div>
      </div>
    </div>`;
}
