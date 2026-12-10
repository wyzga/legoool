// ZASADY (start menu): "Jak grać" as a panel in the menu's style, five tabs instead of one long list:
//   Mecz        big facts (6x6, 90', who kicks off, a draw) + four tips + four tricks (zwód, zamach-zmyłka, puść, złoty wolej)
//   Przepisy    rule cards with a visual each (no offside, a foul, the yellow and the red card, a penalty, a scuffle)
//   Super Moce  one row per power: its HUD meter, what fills it (+1 chips), what it does
//   Twierdza    the 17-match ladder and three rules
//   Online      1v1 and four rules
// Facts from src/game (matchEngine, fouls, varCore, scuffleCore, superShot, superFreeKick, hyperShot,
// superTackle, rivalSuperShot, momentum, fortress/fortressRun, server/room).
import './rulesPanel.css';
import { icon, keyCap, padGlyph } from './playerHelpers.js';
import { t } from '../i18n.js';

export const RULE_TABS = [
  { id: 'match', label: t('Mecz'), icon: 'ball' },
  { id: 'laws', label: t('Przepisy'), icon: 'warn' },
  { id: 'powers', label: t('Super Moce'), icon: 'bolt' },
  { id: 'fortress', label: t('Twierdza'), icon: 'tower' },
  { id: 'online', label: t('Online'), icon: 'globe' },
];

const STAR = '<svg viewBox="-100 -100 200 200" aria-hidden="true"><path d="M0 -90 L20.2 -27.8 L85.6 -27.8 L32.7 10.6 L52.9 72.8 L0 34.4 L-52.9 72.8 L-32.7 10.6 L-85.6 -27.8 L-20.2 -27.8 Z"/></svg>';
const SHIELD = '<svg viewBox="0 0 20 22" aria-hidden="true"><path d="M10 1.5 L18 4.5 V10.5 C18 15.5 14.5 19 10 20.5 C5.5 19 2 15.5 2 10.5 V4.5 Z"/></svg>';

const meter = (kind, n = 3) => {
  if (kind === 'bar') return '<span class="jg-meter is-bar" aria-hidden="true"><i></i></span>';
  const glyph = kind === 'shield' ? SHIELD : STAR;
  return `<span class="jg-meter is-${kind}" aria-hidden="true">${glyph.repeat(n)}</span>`;
};

const chips = (list) => `<div class="jg-chips">${list.map((c) => `<span class="jg-chip">${c}</span>`).join('')}</div>`;

function matchTab() {
  const fact = (big, label, text, cls = '') => `
    <div class="jg-fact${cls}">
      <div class="jg-fact-big">${big}</div>
      <div class="jg-fact-label">${label}</div>
      <p>${text}</p>
    </div>`;
  const tip = (title, text) => `<div class="jg-tip"><b>${title}</b><span>${text}</span></div>`;
  return `
    <div class="jg-facts">
      ${fact('6<small>×</small>6', t('Składy'), t('Bramkarz i pięciu w polu. Sterujesz tym, kto ma piłkę albo jest najbliżej niej.'))}
      ${fact('90<small>′</small>', t('Czas gry'), t('Dwie połowy po 1, 2 albo 3 minuty. Zegar na ekranie liczy do 90.'))}
      ${fact(`<span class="jg-dot is-red"></span>${t('START')}`, t('Rozpoczęcie'), t('Zaczynają Czerwoni. Po golu wznawia ten, kto stracił bramkę.'), ' is-word')}
      ${fact('1<small>:</small>1', t('Remis'), t('W towarzyskim karne, chyba że je wyłączysz. W Twierdzy i online najpierw złota bramka, potem karne.'))}
    </div>
    <h3 class="jg-sub">${t('Na boisku')}</h3>
    <div class="jg-tips">
      ${tip(t('Strzał'), t('Trzymaj i puść w zielonym polu: IDEALNIE! Za długo i piłka leci nad bramką.'))}
      ${tip(t('Z pierwszej piłki'), t('Wciśnij strzał, zanim piłka do Ciebie doleci. Uderzysz bez przyjęcia, także z woleja.'))}
      ${tip(t('Klepka i sprint'), t('Przytrzymaj Podanie albo podaj w biegu. Sprint zjada kondycję.'))}
      ${tip(t('Pogoda'), t('W deszczu piłka ucieka i bramkarze gorzej łapią. Na śniegu piłka zwalnia. Poza grą online ostry zwrot w pełnym biegu bywa poślizgiem.'))}
    </div>
    <h3 class="jg-sub">${t('Triki')}</h3>
    <div class="jg-tips">
      ${tip(t('Zwód'), t('Z piłką: w bok przerzutka, w przód ruleta, w tył cofnięcie. W sprincie elastico i tęcza.'))}
      ${tip(t('Zamach-zmyłka'), t('Zacznij ładować strzał i od razu wciśnij Podanie. Obrońca albo bramkarz daje się nabrać, a Ty uciekasz w bok.'))}
      ${tip(t('Puść!'), t('Podanie po ziemi leci do Ciebie, a za Tobą jest wolny partner? Wciśnij Zwód tuż przed piłką i przepuść ją między nogami.'))}
      ${tip(t('Złoty wolej'), t('Pod spadającą piłką pojawia się pierścień. Wciśnij Strzał, gdy zrobi się złoty: iskry i huk, a siła strzału bez zmian.'))}
    </div>`;
}

function lawsTab() {
  const card = (visual, title, text) => `
    <div class="jg-law">
      <div class="jg-law-visual" aria-hidden="true">${visual}</div>
      <div><h4>${title}</h4><p>${text}</p></div>
    </div>`;
  return `
    <div class="jg-laws">
      ${card(`<span class="jg-strike">${t('SPALONY')}</span>`, t('Bez spalonego'), t('Możesz czekać za plecami obrońców. Są auty, rożne, od bramki i rzuty wolne.'))}
      ${card(`<span class="jg-warn-chip">${t('OD TYŁU!')}</span>`, t('Faul'), t('Wejście w nogi przed piłką, najczęściej od tyłu. Wślizg ryzykuje więcej niż zwykły odbiór.'))}
      ${card('<span class="jg-card is-yellow"></span>', t('Żółta kartka'), t('Brutalny wślizg od tyłu albo kolejny faul tego samego zawodnika.'))}
      ${card('<span class="jg-card is-yellow is-back"></span><span class="jg-card is-red"></span>', t('Czerwona kartka'), t('Druga żółta albo bardzo spóźnione wejście. Zawodnik schodzi do tunelu, drużyna gra w osłabieniu.'))}
      ${card('<span class="jg-spot">11<small>m</small></span>', t('Karny i VAR'), t('Faul we własnym polu karnym. Klockowy VAR sprawdza część karnych i potrafi wyłapać symulkę. Przy karnym A (pad B) to panenka: lekka podcinka środkiem.'))}
      ${card(`<span class="jg-warn-chip is-red">${t('ZWARCIE')}</span>`, t('Zwarcie'), t('Po ostrym faulu. Trzymaj Podanie, żeby uspokoić, albo klikaj w rytm, żeby odepchnąć: żółta, ale +1 tarcza.'))}
    </div>`;
}

function powersTab() {
  const row = (m, name, fill, use, cls = '') => `
    <div class="jg-power${cls}">
      <div class="jg-power-meter">${m}</div>
      <div class="jg-power-main">
        <h4>${name}</h4>
        ${chips(fill)}
      </div>
      <p class="jg-power-use">${use}</p>
    </div>`;
  return `
    <div class="jg-powers">
      ${row(meter('star'), t('Super strzał'), [t('+1 odbiór'), t('+1 przechwyt'), t('+1 wślizg')], t('Z piłką do 30 m od bramki: Strzał do pełna, celujesz, potwierdzasz. Trzeci w meczu budzi LEGENDĘ.'))}
      ${row(meter('star'), t('Super rzut wolny'), [t('3 gwiazdki'), t('rzut wolny z murem')], t('Strzał do pełna: rozbieg, mur w drzazgi, siatka przebita. Prawie zawsze gol. Rywal też to umie.'), ' is-hot')}
      ${row(meter('star'), t('Hiper strzał'), [t('3 gwiazdki'), t('online bez gwiazdek')], t('Górna piłka spada pod bramką: trafiasz Strzałem w pierścień. Przewrotka, nożyce, wolej albo główka.'))}
      ${row(meter('shield'), t('Super odbiór'), [t('+1 trzy podania do przodu'), t('+1 sześć podań rywala z rzędu'), t('+1 udany zwód'), t('+1 mocny strzał')], t('Przy rywalu z piłką: czysty odbiór bez faulu, zryw do kontry i gwiazdka na dokładkę. Podania z bramkarzem się nie liczą, po użyciu tarcze nie ładują się przez 15 s, a w przerwie zerują się obu drużynom.'))}
      ${row(meter('glove'), t('Super obrona'), [t('+1 każda obrona')], t('Rywal odpala super strzał? Z kompletem trafiasz w pierścień. Bez gwiazdek bramkarz prawie nie ma szans.'))}
      ${row('<span class="jg-meter is-lead" aria-hidden="true">6:0</span>', t('Smoczyca'), [t('po golu na 6:0'), t('tylko offline')], t('Rywal wznawia, a Ty odbierasz piłkę: AKTYWUJ SMOCZYCĘ. Rywale uciekają przed ogniem, a Twój bramkarz strzela głową do pustej bramki.'), ' is-hot')}
      ${row(meter('bar'), t('Doping'), [t('zwody'), t('odbiory'), t('obrony'), t('klepki'), t('gole')], t('Pełny pasek: przez 7 sekund cała drużyna biega szybciej. Pasek opada, a gol rywala go zbija.'))}
    </div>`;
}

function fortressTab() {
  const segs = Array.from({ length: 17 }, (_, i) => `<i style="--i:${i}"></i>`).join('');
  const rule = (n, text) => `<li><span class="jg-n">${n}</span><span>${text}</span></li>`;
  return `
    <div class="jg-split">
      <div class="jg-hero">
        <div class="jg-hero-big">17</div>
        <div class="jg-hero-label">${t('meczów u siebie')}</div>
        <div class="jg-ladder" aria-hidden="true">${segs}</div>
      </div>
      <ol class="jg-rules">
        ${rule(1, t('Siedemnaście klubów, kolejność losowa, każdy mecz przy Reymonta.'))}
        ${rule(2, t('Jedna porażka i seria przepada. Zaczynasz od nowa.'))}
        ${rule(3, t('Remisu nie ma: złota bramka, potem karne. Wyjście z meczu liczy się jak porażka.'))}
        ${rule(4, t('Zapisujemy serię, rekord i każdy komplet 17/17.'))}
      </ol>
    </div>`;
}

function onlineTab() {
  const rule = (n, text) => `<li><span class="jg-n">${n}</span><span>${text}</span></li>`;
  return `
    <div class="jg-split">
      <div class="jg-hero">
        <div class="jg-hero-big">1<small>v</small>1</div>
        <div class="jg-hero-label">${t('przez internet')}</div>
      </div>
      <ol class="jg-rules">
        ${rule(1, t('Pokój na link dla kolegi albo szybki mecz z kimkolwiek.'))}
        ${rule(2, t('Gospodarz ustawia długość połowy, pogodę, złotą bramkę i karne.'))}
        ${rule(3, t('Super Moce działają tak samo po obu stronach.'))}
        ${rule(4, t('40 sekund bez połączenia to walkower.'))}
        ${rule(5, t('Szybkie mecze liczą się do rankingu (1–5 gwiazdek). Rywala szukamy najpierw na tym samym kontrolerze i o podobnym poziomie.'))}
      </ol>
    </div>`;
}

const TAB_HTML = { match: matchTab, laws: lawsTab, powers: powersTab, fortress: fortressTab, online: onlineTab };

/** The whole panel (a dialog over the menu). */
export function renderRulesPanel(tabIndex, { padConnected = false, isPlayStation = false } = {}) {
  const i = Math.max(0, Math.min(RULE_TABS.length - 1, tabIndex | 0));
  const tab = RULE_TABS[i];
  const tabs = RULE_TABS.map(
    (tb, k) => `
      <button type="button" role="tab" class="jg-tab${k === i ? ' is-active' : ''}" data-action="rules-tab" data-tab="${k}"
        aria-selected="${k === i}">${icon(tb.icon)}<span>${tb.label}</span></button>`
  ).join('');
  const prev = padConnected ? padGlyph('lb', isPlayStation) : keyCap('left');
  const next = padConnected ? padGlyph('rb', isPlayStation) : keyCap('right');
  return `
    <div class="sm-controls-backdrop jg-backdrop" role="dialog" aria-modal="true" aria-labelledby="jg-title">
      <div class="jg-panel">
        <header class="jg-head">
          <div class="jg-title-wrap">
            <span class="jg-kicker">${t('Zasady')}</span>
            <h2 class="jg-title" id="jg-title">${t('Jak grać')}</h2>
          </div>
          <button type="button" class="sm-controls-close" data-action="close-rules">
            <span>${t('Zamknij')}</span>
            ${padConnected ? padGlyph('b', isPlayStation) : keyCap('Esc')}
          </button>
        </header>
        <nav class="jg-tabs" role="tablist">
          <span class="jg-tabs-key">${prev}</span>
          ${tabs}
          <span class="jg-tabs-key">${next}</span>
        </nav>
        <div class="jg-body" role="tabpanel" tabindex="0" data-tab-id="${tab.id}">${TAB_HTML[tab.id]()}</div>
      </div>
    </div>`;
}
