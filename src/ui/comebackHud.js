// POWROTY NA REYMONTA (game/comebackMode.js): the overlay of the mode — the scenario picker (a row each:
// the crests, the score and the minute, the match and its date, the action in a line and the hero, the status,
// and AKCJA / CAŁY MECZ - the whole match is locked until the action is won; ↑↓ rows, ←→ the button, M / Y the
// whole match), the
// scenario card before the action (any key / tap / pad button skips it), a small chip while the action
// runs, the lob's QTE panel (Wieczni / Koziołki: the goal seen from behind the shooter with the aim, the
// power meter with its green band) and the result card: UDAŁO SIĘ with the scorer, or NIE UDAŁO SIĘ with why, and its
// buttons — again (Enter / A), the next scenario (N / → / X) and the main menu (Esc / B).
// Keys are taken in the capture phase while a card is up (as trainingHud.js), so the match's own keys
// never see them; the pad comes in through handleNav (main.js handleUiNav).
import './comeback.css';
import { escapeHtml, keyCap, actionKeyCap, padGlyph, actionPadGlyph, icon, WISLA_CREST_URL } from './playerHelpers.js';
import { t } from '../i18n.js';
import { COMEBACK_SCENARIOS, COMEBACK_TABS, COMEBACK_SEASON, comebackTab, COMEBACK_WIN_IDS, getComebackScenario, hasLateStart, hasPenaltyStart, isMatchOnly, wholeMatchOpen, otherComebackScenario, comebackStartScore, LOB_TUNING, MATCH_LEVELS, readMatchLevel, writeMatchLevel } from '../game/comebackMode.js';
import { getClub } from '../fortress/clubs.js';

/** The texts of a scenario (this client's language). */
export function comebackInfo(id) {
  const sc = getComebackScenario(id) || COMEBACK_SCENARIOS[0];
  const club = getClub(sc.clubId);
  const s0 = comebackStartScore(sc);
  const base = {
    sc,
    club,
    clubName: club?.name || '',
    minute: `${sc.minute}'`,
    score: `${s0.red}:${s0.blue}`,
    title: t('Jeden rzut wolny, jedna akcja'),
    tag: t('Ostatnia akcja'),
  };
  if (sc.id === 'wieczni') {
    return {
      ...base,
      side: t('Piętka Mikulca, Jeremy z 30 metrów'),
      desc: t('Mikulec cofa piętą do nabiegającego Jérémy’ego Guillemenot, a bramkarz Wiecznych stoi wysoko, bliżej prawego słupka. Uderz mocno i z podkrętką.'),
      heroName: 'Jérémy Guillemenot',
      heroGen: t('Jeremy’ego'), // (who the ball ran past: the genitive)
      heroRole: t('podkręcony strzał z 30 metrów'),
      title: t('Jedna piętka, jeden strzał'),
      tag: t('Akcja meczu'),
    };
  }
  if (sc.id === 'saragossa') {
    return {
      ...base,
      minute: "88'", // (the action: 88:00 at 3:1; the whole match from the kickoff)
      score: `${sc.lateStart.score.red}:${sc.lateStart.score.blue}`,
      side: t('Gol na 4:1, potem rzuty karne'),
      desc: t('Puchar UEFA, 1. runda, rewanż. W Saragossie Wisła przegrała 1:4, a w 88. minucie prowadzi 3:1. Piłkę ma Artur Sarnat. Strzel gola na 4:1, obojętnie kim, zanim sędzia skończy mecz. W dogrywce nie pada bramka i o awansie decydują rzuty karne.'),
      heroName: t('88′ · gol na 4:1 i karne'),
      title: t('Ostatnia szansa'),
      tag: t('Puchar UEFA 2000'),
      place: t('Reymonta, dzień'),
      result: `${sc.result.red}:${sc.result.blue}`,
    };
  }
  if (sc.id === 'blues36') {
    return {
      ...base,
      minute: "45'", // (the action: the penalty at 45:00; the whole match from the kickoff)
      side: t('Karny Łyki, potem wygraj mecz'),
      heroName: t('45′ · Antoni Łyko z karnego'),
      tag: t('Jubileusz 1936'),
      place: t('Stadion Wisły, dzień'),
      result: `${sc.result.red}:${sc.result.blue}`,
    };
  }
  if (sc.id === 'awans26') {
    return {
      ...base,
      minute: sc.kickoff,
      side: t('Mecz o awans do Ekstraklasy'),
      heroName: 'Lelieveld, Božić',
      title: t('Mecz o awans do Ekstraklasy'),
      result: `${sc.result.red}:${sc.result.blue}`,
    };
  }
  if (sc.id === 'lazio03') {
    // 2003 on the frozen pitch: no action - the fixture itself (the kick-off time where the others have the minute)
    return {
      ...base,
      minute: sc.kickoff,
      side: t('Cały mecz na zamarzniętym boisku'),
      desc: t('Puchar UEFA, 1/8 finału, rewanż. W Rzymie było 3:3, więc Wiśle wystarczy remis 0:0, 1:1 albo 2:2. Mecz przełożono o tydzień, bo murawa zamarzła, i dalej jest twarda jak beton: piłka skacze wyżej, dalej się toczy i potrafi odbić się w bok od zmarzliny, a piłkarze łatwiej się poślizgują. Przed meczem kibice rozwijają sektorówkę na całą trybunę.'),
      heroName: t('Kuźba, Żurawski, Kosowski'),
      title: t('Mróz i Biancocelesti'),
      tag: t('Puchar UEFA 2003'),
      place: t('Reymonta, noc, mróz'),
      result: `${sc.result.red}:${sc.result.blue}`,
    };
  }
  if (sc.id === 'tarcza79') {
    // 1979 on the snow: no action - the fixture itself (the kick-off time where the others have the minute)
    return {
      ...base,
      minute: sc.kickoff,
      side: t('Cały mecz na śniegu i lodzie'),
      desc: t('Herbowa Tarcza Krakowa. Wisła podejmuje Pasy na starym stadionie przy Reymonta. Całe boisko jest pod śniegiem, linie i piłka są pomarańczowe. W śniegu piłka potrafi stanąć w miejscu, a na zamarzniętych płatach ślizga się daleko. Dla Zdzisława Kapki to 500. mecz w Wiśle.'),
      heroName: t('Kmiecik, Kapka, Lipka i Maculewicz'),
      title: t('Derby na śniegu'),
      tag: t('Herbowa Tarcza 1979'),
      place: t('stara Reymonta, zima'),
      result: `${sc.result.red}:${sc.result.blue}`,
    };
  }
  if (sc.id === 'pasy32') {
    // 1932: no action - the fixture itself (the kick-off time where the others have the minute)
    return {
      ...base,
      minute: sc.kickoff,
      side: t('Cały mecz I ligi, od pierwszej minuty'),
      desc: t('I liga, 7. kolejka. Wisła podejmuje Pasy na drewnianym stadionie w swoim parku. Kapitanem jest Henryk Reyman.'),
      heroName: t('Kapitan: Henryk Reyman'),
      title: t('Mecz ligowy z 1932 roku'),
      tag: t('I liga 1932'),
      place: t('Stadion Wisły, dzień'),
      result: `${sc.result.red}:${sc.result.blue}`,
    };
  }
  if (sc.id === 'malmo') {
    return {
      ...base,
      side: t('Lewą flanką do woleja Kmiecika'),
      desc: t('Puchar Europy, ćwierćfinał. Nawałka podaje na lewe skrzydło do Kapki, a Kapka do Motyki, który wbiega w narożnik pola karnego. Wybiega do niego bramkarz: Motyka mija go zwodem i dośrodkowuje z lewej strony. Kazimierz Kmiecik uderza z powietrza. Środek bramki pilnuje obrońca na linii, więc trzeba w lewy dolny róg.'),
      heroName: 'Kazimierz Kmiecik',
      heroGen: t('Kmiecika'),
      heroRole: t('wolej z powietrza'),
      title: t('Dwa podania, zwód i wolej'),
      tag: t('Puchar Europy 1979'),
      place: t('stara Reymonta, zmierzch'),
    };
  }
  if (sc.id === 'koziolki') {
    return {
      ...base,
      side: t('Dośrodkowanie Duarte, wolej Youana'),
      desc: t('Frederico Duarte dośrodkowuje z prawej strony spod linii końcowej, a piłka spada do Élie Youana w polu karnym. Youan stoi bokiem do bramki, bramkarz Koziołków przy bliższym słupku. Uderz z woleja, z półobrotu, bardzo mocno i prosto pod poprzeczkę.'),
      heroName: 'Élie Youan',
      heroGen: t('Youana'),
      heroRole: t('wolej z półobrotu'),
      title: t('Jedno dośrodkowanie, jeden wolej'),
      tag: t('Akcja meczu'),
    };
  }
  if (sc.id === 'rakow') {
    return {
      ...base,
      side: t('Rzut wolny przy dalszej linii bocznej'),
      desc: t('Ertlthaler dośrodkowuje na Urygę, Uryga zgrywa głową na 11. metr, a tam czeka Kacper Duda.'),
      heroName: 'Kacper Duda',
      heroRole: t('dobitka z 11 metrów'),
    };
  }
  return {
    ...base,
    side: t('Rzut wolny przy bliższej linii bocznej'),
    desc: t('Ertlthaler dośrodkowuje w pole karne, a Alan Uryga idzie do główki.'),
    heroName: 'Alan Uryga',
    heroRole: t('główka w polu karnym'),
  };
}

const REASONS = {
  // the passes before the shot (Malmö 1979)
  pass_early: () => t('Podanie za wcześnie: piłkę przejęli rywale.'),
  pass_late: () => t('Podanie za późno: rywal odebrał piłkę.'),
  // the feint past the keeper (Malmö 1979)
  dribble_early: () => t('Zwód za wcześnie: bramkarz przejął wypuszczoną piłkę.'),
  dribble_late: () => t('Zwód za późno: bramkarz rzucił się pod nogi i złapał piłkę.'),
  out: () => t('Piłka wyszła poza boisko i sędzia zakończył mecz.'),
  cleared: () => t('Rywale wybili piłkę spod bramki.'),
  keeper: () => t('Bramkarz złapał piłkę.'),
  lost: () => t('Rywale przejęli piłkę.'),
  foul: () => t('Faul w ataku: koniec akcji.'),
  time: () => t('Akcja wygasła i sędzia odgwizdał koniec.'),
  conceded: () => t('Rywale strzelili gola w ostatniej akcji.'),
  // the lob / the volley (79': no final whistle in it)
  over: () => t('Strzał przeleciał nad poprzeczką.'),
  wide: () => t('Wolej minął słupek.'),
  parried: () => t('Bramkarz odbił piłkę.'),
};
// the open-play verdicts (79': no full time); s = the score the goal would have made
const LOB_REASONS = {
  out: (s) => t('Piłka wyszła poza boisko: szansa na {score} przepadła.', { score: s }),
  time: (s) => t('Akcja wygasła: szansa na {score} przepadła.', { score: s }),
  conceded: (s, lead) => (lead ? t('Rywale wyrównali w tej akcji.') : t('Rywale strzelili gola w tej akcji.')),
  late: (s, lead, gen) => t('Za późno: piłka minęła {name} bez strzału.', { name: gen }),
};

/** The lob's hint on the card: what to change (the power band, the side). */
function lobHint(lob, volley = false, open = false) {
  if (!lob || lob.kind === 'goal' || lob.kind === 'late') return '';
  const pre = lob.bar ? `${open ? t('Słupek!') : t('Poprzeczka!')} ` : '';
  if (open) {
    // Malmö 1979: the keeper is out, a defender on the line in the middle
    if (lob.band === 'early') return t('Za wcześnie: puść strzał dopiero, gdy piłka spadnie do nogi i miga TERAZ!');
    if (lob.band === 'short' || lob.band === 'weak') return t('Za słabo: obrońca na linii zdążył do piłki. Puść strzał w zielonym polu.');
    if (lob.band === 'strong' || lob.band === 'over') return `${pre}${t('Za dużo siły: puść strzał wcześniej, w zielonym polu.')}`;
    if (lob.zone === 'centre') return t('Środek pilnował obrońca na linii: uderz w lewy dolny róg.');
    if (lob.zone === 'right') return t('Za bardzo w prawo: uderz w lewy dolny róg.');
    return pre.trim();
  }
  if (volley) {
    if (lob.band === 'early') return t('Za wcześnie: puść strzał dopiero, gdy piłka spadnie do nogi i miga TERAZ!');
    if (lob.band === 'short' || lob.band === 'weak') return t('Za słabo: wolej musi być bardzo mocny, puść strzał w zielonym polu.');
    if (lob.band === 'strong' || lob.band === 'over') return `${pre}${t('Za dużo siły: puść strzał wcześniej, w zielonym polu.')}`;
    if (lob.zone === 'right') return t('Tam stał bramkarz: uderz prosto, pod poprzeczkę.');
    if (lob.zone === 'left') return t('Za bardzo w bok: uderz prosto, pod poprzeczkę.');
    return pre.trim();
  }
  if (lob.band === 'early') return t('Za wcześnie: puść strzał dopiero, gdy piłka dojdzie do nogi i miga TERAZ!');
  if (lob.band === 'short' || lob.band === 'weak') return `${pre}${t('Za mało siły: puść strzał w zielonym polu.')}`;
  if (lob.band === 'strong' || lob.band === 'over') return `${pre}${t('Za dużo siły: puść strzał wcześniej, w zielonym polu.')}`;
  if (lob.zone === 'right') return t('Bramkarz stał bliżej tego słupka: spróbuj w drugi róg.');
  if (lob.zone === 'centre') return t('Środkiem bramkarz zdążył odbić: wybierz róg.');
  return pre.trim();
}

const crestImg = (url, cls = '') => (url ? `<img class="cb-crest ${cls}" src="${url}" alt="" decoding="async" />` : '');

const hasPad = () => document.body.classList.contains('has-pad') || Boolean(navigator.getGamepads?.()?.some?.((g) => g));
const LEVEL_LABEL = { easy: () => t('Łatwy'), normal: () => t('Normalny'), hard: () => t('Trudny') };
const isTouch = () => document.body.classList.contains('is-touch') || Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

export class ComebackHud {
  /**
   * @param {HTMLElement} parent
   * @param {{ onPick(id: string): void, onPickFull(id: string): void, onBack(): void, onAgain(): void, onOther(): void, onMenu(): void, onSkipIntro(): void, onFullMatch(): void }} callbacks
   */
  constructor(parent, { onPick = null, onPickFull = null, onBack = null, onAgain = null, onOther = null, onMenu = null, onSkipIntro = null, onFullMatch = null } = {}) {
    this.onFullMatch = onFullMatch;
    this.onPickFull = onPickFull; // the picker's CAŁY MECZ (a won comeback's whole match)
    this._pickCol = 0; // the focused row's button: 0 the action, 1 the whole match
    this._pickProgress = {};
    this._fullTimer = 0;
    this.onPick = onPick;
    this.onBack = onBack;
    this.onAgain = onAgain;
    this.onOther = onOther;
    this.onMenu = onMenu;
    this.onSkipIntro = onSkipIntro;
    this.isPlayStation = false;
    this._pickFocus = 0;
    this._tab = 'history'; // the picker's tab: 'history' (HISTORYCZNE) | 'now' (WSPÓŁCZESNE, this season)
    this._tabFocus = {}; // the row last chosen in each tab
    this._scenario = COMEBACK_SCENARIOS[0].id;
    this.matchLevel = readMatchLevel(); // POZIOM MECZU: the whole matches' level (main.js startComebackMatch)

    this.root = document.createElement('div');
    this.root.className = 'cb-layer';
    this.root.hidden = true;
    this.root.innerHTML = `
      <section class="cb-pick" data-cb="pick" role="dialog" aria-modal="true" aria-labelledby="cb-pick-title" hidden>
        <div class="cb-pick-bg" aria-hidden="true"></div>
        <div class="cb-pick-inner">
          <header class="cb-pick-head">
            <button type="button" class="cb-back" data-cb-act="back" aria-label="${t('Wróć do menu')}">${icon('back')}<span>${t('Menu')}</span><span class="cb-keys" data-cb="key-back"></span></button>
            <div class="cb-pick-titles">
              <p class="cb-kicker">${t('Wyzwanie solo')}</p>
              <h1 class="cb-pick-title" id="cb-pick-title">${t('POWROTY NA REYMONTA')}</h1>
              <p class="cb-pick-lead">${t('Zagraj przedwojenny mecz lub odtwórz słynną akcję Wisły i odblokuj całe spotkanie.')}</p>
            </div>
            <p class="cb-pick-count" data-cb="pick-count"></p>
            <div class="cb-level" data-cb="level" role="group" aria-labelledby="cb-level-lbl" title="${escapeHtml(t('Poziom dotyczy całych meczów. Same akcje mają stały poziom.'))}">
              <span class="cb-level-lbl" id="cb-level-lbl">${t('Poziom meczu')}</span>
              <span class="cb-level-pills">${MATCH_LEVELS.map((k) => `<button type="button" class="cb-level-btn" data-cb-level="${k}" aria-pressed="false">${LEVEL_LABEL[k]()}</button>`).join('')}</span>
              <span class="cb-keys" data-cb="key-level"></span>
            </div>
          </header>
          <div class="cb-tabs" data-cb="tabs" role="tablist" aria-label="${escapeHtml(t('Powroty'))}"></div>
          <div class="cb-rows" data-cb="cards" role="list"></div>
          <p class="cb-pick-foot" data-cb="pick-foot"></p>
        </div>
      </section>
      <div class="cb-film" data-cb="film" hidden>
        <i class="cb-film-bar is-top" aria-hidden="true"></i>
        <i class="cb-film-bar is-bot" aria-hidden="true"></i>
        <div class="cb-film-cap" data-cb="film-cap" aria-live="polite">
          <img class="cb-film-badge" data-cb="film-badge" alt="" hidden />
          <p class="cb-film-kicker" data-cb="film-kicker"></p>
          <h2 class="cb-film-title" data-cb="film-title"></h2>
        </div>
        <p class="cb-film-skip" data-cb="film-skip"></p>
      </div>
      <div class="cb-intro" data-cb="intro" role="dialog" aria-modal="true" aria-labelledby="cb-intro-title" hidden>
        <div class="cb-intro-card">
          <p class="cb-intro-kicker"><span>${t('POWROTY NA REYMONTA')}</span><span data-cb="intro-date"></span></p>
          <div class="cb-intro-score">
            <span class="cb-intro-team">${crestImg(WISLA_CREST_URL, 'is-wisla')}<b>Wisła</b></span>
            <span class="cb-intro-mid"><b class="cb-intro-res" data-cb="intro-res">1:1</b><span class="cb-minute" data-cb="intro-minute"></span></span>
            <span class="cb-intro-team is-away"><span data-cb="intro-crest"></span><b data-cb="intro-club"></b></span>
          </div>
          <h2 class="cb-intro-title" id="cb-intro-title" data-cb="intro-title">${t('Jeden rzut wolny, jedna akcja')}</h2>
          <p class="cb-intro-desc" data-cb="intro-desc"></p>
          <p class="cb-intro-how" data-cb="intro-how"></p>
          <p class="cb-intro-skip" data-cb="intro-skip"></p>
          <div class="cb-intro-go"><button type="button" class="modal-btn modal-btn-primary cb-intro-start" data-cb-act="start">${icon('play')}<span>START</span><span class="cb-keys" data-cb="key-start"></span></button></div>
          <i class="cb-intro-bar" data-cb="intro-bar" aria-hidden="true"></i>
        </div>
      </div>
      <div class="cb-chip" data-cb="chip" aria-hidden="true" hidden>
        <span class="cb-chip-tag" data-cb="chip-tag">${t('Ostatnia akcja')}</span><span data-cb="chip-text"></span>
      </div>
      <div class="cb-qte" data-cb="qte" aria-live="polite" hidden>
        <p class="cb-qte-head"><span class="cb-qte-tag">${t('STRZAŁ')}</span><b class="cb-qte-call" data-cb="qte-call"></b></p>
        <div class="cb-qte-goal" aria-hidden="true">
          <i class="cb-qte-zone" data-z="left"><span>${t('Lewo')}</span></i><i class="cb-qte-zone" data-z="centre"><span>${t('Środek')}</span></i><i class="cb-qte-zone" data-z="right"><span>${t('Prawo')}</span></i>
          <i class="cb-qte-keeper"></i>
          <i class="cb-qte-aim" data-cb="qte-aim"></i>
        </div>
        <div class="cb-qte-meter" data-cb="qte-meter" aria-hidden="true">
          <i class="cb-qte-band is-weak"></i><i class="cb-qte-band is-ideal"></i><i class="cb-qte-band is-strong"></i><i class="cb-qte-band is-over"></i>
          <i class="cb-qte-fill" data-cb="qte-fill"></i>
        </div>
        <p class="cb-qte-grade" data-cb="qte-grade" hidden></p>
        <p class="cb-qte-how" data-cb="qte-how"></p>
      </div>
      <div class="cb-qte cb-pass" data-cb="pass" aria-live="polite" hidden>
        <p class="cb-qte-head"><span class="cb-qte-tag" data-cb="pass-tag">${t('PODANIE')}</span><b class="cb-qte-call" data-cb="pass-call"></b></p>
        <p class="cb-pass-who" data-cb="pass-who"></p>
        <div class="cb-pass-meter" aria-hidden="true"><i class="cb-pass-win"></i><i class="cb-pass-mark"></i></div>
        <p class="cb-qte-grade" data-cb="pass-grade" hidden></p>
        <p class="cb-qte-how" data-cb="pass-how"></p>
      </div>
      <div class="cb-results" data-cb="results" role="dialog" aria-modal="true" aria-labelledby="cb-res-title" hidden>
        <div class="cb-card-res">
          <span class="cb-res-tab" data-cb="res-tab"></span>
          <h2 class="cb-res-title" id="cb-res-title" data-cb="res-title"></h2>
          <div class="cb-res-score">
            <span class="cb-res-team">${crestImg(WISLA_CREST_URL, 'is-wisla')}<b>Wisła</b></span>
            <b class="cb-res-num" data-cb="res-score">1:1</b>
            <span class="cb-res-team is-away"><span data-cb="res-crest"></span><b data-cb="res-club"></b></span>
          </div>
          <p class="cb-res-line" data-cb="res-line"></p>
          <p class="cb-res-hero" data-cb="res-hero" hidden></p>
          <p class="cb-res-progress" data-cb="res-progress"></p>
          <div class="cb-res-actions">
            <button type="button" class="modal-btn modal-btn-primary" data-cb-act="again">${icon('rematch')}<span>${t('Spróbuj jeszcze raz')}</span><span class="cb-keys" data-cb="key-again"></span></button>
            <button type="button" class="modal-btn" data-cb-act="other">${icon('shuffle')}<span data-cb="other-label"></span><span class="cb-keys" data-cb="key-other"></span></button>
            <button type="button" class="modal-btn" data-cb-act="menu">${icon('back')}<span>${t('Menu główne')}</span><span class="cb-keys" data-cb="key-menu"></span></button>
          </div>
        </div>
      </div>
      <div class="cb-full" data-cb="full" role="dialog" aria-modal="true" aria-labelledby="cb-full-title" hidden>
        <div class="cb-card-full">
          <span class="cb-res-tab" data-cb="full-tab"></span>
          <h2 class="cb-full-title" id="cb-full-title">${t('Rozegraj cały mecz')}</h2>
          <p class="cb-full-line" data-cb="full-line"></p>
          <p class="cb-full-no" data-cb="full-no"></p>
          <div class="cb-res-actions">
            <button type="button" class="modal-btn modal-btn-primary" data-cb-act="full">${icon('play')}<span>${t('Zagraj cały mecz')}</span><span class="cb-keys" data-cb="key-full"></span></button>
            <button type="button" class="modal-btn" data-cb-act="full-no">${icon('close')}<span>${t('Nie teraz')}</span><span class="cb-keys" data-cb="key-full-no"></span></button>
          </div>
        </div>
      </div>`;
    parent.appendChild(this.root);
    this.els = {};
    this.root.querySelectorAll('[data-cb]').forEach((n) => (this.els[n.dataset.cb] = n));

    this._onClick = (e) => {
      const lvl = e.target.closest('[data-cb-level]');
      if (lvl) {
        e.preventDefault();
        this.setMatchLevel(lvl.dataset.cbLevel);
        return;
      }
      const tab = e.target.closest('[data-cb-tab]');
      if (tab) {
        e.preventDefault();
        this.setPickTab(tab.dataset.cbTab);
        return;
      }
      const full = e.target.closest('[data-cb-full]');
      if (full) {
        e.preventDefault();
        if (!full.disabled) this.onPickFull?.(full.dataset.cbFull);
        return;
      }
      if (e.target.closest('.cb-row-lock')) return; // (a locked whole match: nothing)
      const card = e.target.closest('[data-cb-pick]');
      if (card) {
        e.preventDefault();
        this.onPick?.(card.dataset.cbPick);
        return;
      }
      const act = e.target.closest('[data-cb-act]')?.dataset.cbAct;
      if (act) {
        e.preventDefault();
        this._act(act);
        return;
      }
      // the opening film: a tap skips it (to the card)
      if (this.filmOpen) {
        e.preventDefault();
        this.onSkipIntro?.();
        return;
      }
      // a retry's short card: a tap anywhere goes on; the first card waits for its START
      if (this.introOpen && this._introRetry) {
        e.preventDefault();
        this.onSkipIntro?.();
      }
    };
    this.root.addEventListener('click', this._onClick);
    this._onKey = (e) => this._key(e);
    window.addEventListener('keydown', this._onKey, true);
  }

  get visible() {
    return !this.root.hidden;
  }

  get pickerOpen() {
    return this.visible && !this.els.pick.hidden;
  }

  get filmOpen() {
    return this.visible && !this.els.film.hidden;
  }

  get introOpen() {
    return this.visible && !this.els.intro.hidden;
  }

  get resultsOpen() {
    return this.visible && !this.els.results.hidden;
  }

  get fullOpen() {
    return this.visible && !this.els.full.hidden;
  }

  setPadInfo(info) {
    this.isPlayStation = Boolean(info?.isPlayStation);
  }

  _act(act) {
    if (act === 'again') this.onAgain?.();
    else if (act === 'other') this.onOther?.();
    else if (act === 'menu') this.onMenu?.();
    else if (act === 'back') this.onBack?.();
    else if (act === 'start') this.onSkipIntro?.();
    else if (act === 'full') {
      this._hideFull();
      this.onFullMatch?.();
    } else if (act === 'full-no') {
      this._hideFull();
      this.root.querySelector('[data-cb-act="again"]')?.focus({ preventScroll: true });
    }
  }

  // ---- CAŁY MECZ: the offer over a won comeback's result card (main.js startComebackMatch) -------
  _showFull() {
    this._fullTimer = 0;
    if (!this.resultsOpen) return;
    const info = this._fullInfo;
    const retro = info?.sc?.era === 1979;
    const club = info?.club?.short || info?.clubName || '';
    this.els['full-tab'].textContent = retro ? t('Puchar Europy 1979') : t('Cały mecz');
    this.els['full-line'].textContent = retro
      ? t('Wisła – Malmö od pierwszej minuty, na starym stadionie przy Reymonta: stroje z 1979 roku, szum trybun i obraz starego telewizora.')
      : t('Wisła – {club} od pierwszej minuty, w tych samych składach i strojach co w tym powrocie.', { club });
    this.els['full-no'].textContent = retro ? t('Bez Smoczycy, Kuby Błaszczykowskiego i specjalnych akcji Kmiecika.') : '';
    this.els['full-no'].hidden = !retro;
    const pad = hasPad();
    const ps = this.isPlayStation;
    this.els['key-full'].innerHTML = pad ? padGlyph('a', ps) : keyCap('Enter');
    this.els['key-full-no'].innerHTML = pad ? padGlyph('b', ps) : keyCap('Esc');
    this.els.full.hidden = false;
    requestAnimationFrame(() => this.root.querySelector('[data-cb-act="full"]')?.focus({ preventScroll: true }));
  }

  _hideFull() {
    clearTimeout(this._fullTimer);
    this._fullTimer = 0;
    this.els.full.hidden = true;
  }

  _key(e) {
    if (!this.visible || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code || '';
    const take = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (this.pickerOpen) {
      if (e.target?.closest?.('input, textarea')) return;
      // a level button with the focus (Tab): its own Enter / Space press, not the row's START
      if (e.target?.closest?.('[data-cb-level]') && (code === 'Enter' || code === 'NumpadEnter' || code === 'Space')) return;
      if (code === 'KeyL') {
        take();
        if (!e.repeat) this.cycleMatchLevel(e.shiftKey ? -1 : 1);
        return;
      }
      if (code === 'KeyQ' || code === 'KeyE') {
        take();
        if (!e.repeat) this._stepPickTab(code === 'KeyE' ? 1 : -1);
        return;
      }
      if (code === 'ArrowUp' || code === 'KeyW') {
        take();
        this._movePick(-1);
      } else if (code === 'ArrowDown' || code === 'KeyS') {
        take();
        this._movePick(1);
      } else if (code === 'ArrowLeft' || code === 'KeyA' || code === 'ArrowRight' || code === 'KeyD') {
        take();
        this._movePickCol(code === 'ArrowLeft' || code === 'KeyA' ? 0 : 1);
      } else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
        take();
        if (!e.repeat) this._pickGo(this._pickCol);
      } else if (code === 'KeyM') {
        take();
        if (!e.repeat) this._pickGo(1);
      } else if (code === 'Escape' || code === 'Backspace') {
        take();
        if (!e.repeat) this.onBack?.();
      } else {
        const digit = /^(Digit|Numpad)([1-9])$/.exec(code);
        const sc = digit ? this._tabList()[Number(digit[2]) - 1] : null; // (the row's number in this tab)
        if (sc) {
          take();
          if (!e.repeat) this.onPick?.(sc.id);
        }
      }
      return;
    }
    if (this.filmOpen) {
      if (/^(Shift|Control|Alt|Meta|CapsLock|Tab)/.test(code) || e.key === 'Shift') return;
      take(); // any key: the film is skipped, the card comes up (its START is a new press)
      if (!e.repeat) this.onSkipIntro?.();
      return;
    }
    if (this.introOpen) {
      if (/^(Shift|Control|Alt|Meta|CapsLock|Tab)/.test(code) || e.key === 'Shift') return;
      take(); // (the game's keys wait: nothing reaches the match while the card is up)
      // the first card: START (Enter / Space); a retry's short card: any key goes on
      const go = this._introRetry || code === 'Enter' || code === 'NumpadEnter' || code === 'Space';
      if (go && !e.repeat) this.onSkipIntro?.();
      return;
    }
    if (this.fullOpen) {
      let fa = null;
      if (code === 'Enter' || code === 'NumpadEnter') fa = 'full';
      else if (code === 'Escape' || code === 'Backspace') fa = 'full-no';
      if (!fa) return; // (Space / Tab: the focused button)
      take();
      if (!e.repeat) this._act(fa);
      return;
    }
    if (!this.resultsOpen) return;
    let act = null;
    if (code === 'Enter' || code === 'NumpadEnter') act = 'again'; // (Space: the focused button's own click)
    else if (code === 'Escape' || code === 'Backspace') act = 'menu';
    else if (code === 'KeyN' || code === 'ArrowRight' || code === 'ArrowLeft') act = 'other';
    if (!act) return;
    take();
    if (!e.repeat) this._act(act);
  }

  /** The pad (main.js handleUiNav): picker, scenario card, result card. Returns true when it took it. */
  handleNav(nav) {
    if (!nav) return false;
    if (this.pickerOpen) {
      if (nav.cancel) this.onBack?.();
      else if (nav.confirm || nav.start) this._pickGo(this._pickCol);
      else if (nav.altY) this._pickGo(1);
      else if (nav.altX) this.cycleMatchLevel(1);
      else if (nav.lb || nav.rb) this._stepPickTab(nav.rb ? 1 : -1);
      else if (nav.dy) this._movePick(Math.sign(nav.dy));
      else if (nav.dx) this._movePickCol(nav.dx < 0 ? 0 : 1);
      return true;
    }
    if (this.filmOpen) {
      if (nav.confirm || nav.start || nav.cancel || nav.altX || nav.altY) this.onSkipIntro?.();
      return true;
    }
    if (this.introOpen) {
      if (nav.confirm || nav.start || (this._introRetry && (nav.cancel || nav.altX || nav.altY))) this.onSkipIntro?.();
      return true;
    }
    if (this.fullOpen) {
      if (nav.confirm || nav.start) this._act('full');
      else if (nav.cancel) this._act('full-no');
      return true;
    }
    if (!this.resultsOpen) return false;
    if (nav.confirm || nav.start) this._act('again');
    else if (nav.cancel) this._act('menu');
    else if (nav.altX || nav.altY || nav.rb || nav.lb || nav.dx) this._act('other');
    return true;
  }

  // ---- the picker: one row a comeback (the action; once won, its whole match too) ---------------
  _pickUnlocked(i = this._pickFocus) {
    const sc = COMEBACK_SCENARIOS[i];
    return Boolean(sc && wholeMatchOpen(sc, this._pickProgress) && this.onPickFull);
  }

  /** The scenarios of the open tab, in the picker's order. */
  _tabList(tab = this._tab) {
    return COMEBACK_SCENARIOS.filter((s) => comebackTab(s) === tab);
  }

  _movePick(step) {
    const list = this._tabList();
    const n = list.length;
    if (!n) return;
    const i = Math.max(0, list.findIndex((s) => s === COMEBACK_SCENARIOS[this._pickFocus]));
    this._pickFocus = COMEBACK_SCENARIOS.indexOf(list[(i + step + n) % n]);
    if (!this._pickUnlocked()) this._pickCol = 0;
    this._syncPick();
  }

  /** HISTORYCZNE / WSPÓŁCZESNE: open a tab (its last chosen row focused, else its first). */
  setPickTab(tab) {
    if (!COMEBACK_TABS.includes(tab)) return;
    const cur = COMEBACK_SCENARIOS[this._pickFocus];
    if (cur) this._tabFocus[comebackTab(cur)] = cur.id;
    const list = this._tabList(tab);
    const id = list.some((s) => s.id === this._tabFocus[tab]) ? this._tabFocus[tab] : list[0]?.id;
    this._tab = tab;
    if (this.pickerOpen) this.showPicker(this._pickProgress, id);
  }

  _stepPickTab(step) {
    const n = COMEBACK_TABS.length;
    const i = COMEBACK_TABS.indexOf(this._tab);
    this.setPickTab(COMEBACK_TABS[(((i < 0 ? 0 : i) + step) % n + n) % n]);
  }

  _movePickCol(col) {
    this._pickCol = col && this._pickUnlocked() ? 1 : 0;
    this._syncPick();
  }

  /** POZIOM MECZU: easy / normal / hard for the whole matches; kept between visits (comebackMode.writeMatchLevel). */
  setMatchLevel(level) {
    this.matchLevel = writeMatchLevel(level);
    this._syncLevel();
    return this.matchLevel;
  }

  cycleMatchLevel(step = 1) {
    const i = MATCH_LEVELS.indexOf(this.matchLevel);
    const n = MATCH_LEVELS.length;
    return this.setMatchLevel(MATCH_LEVELS[(((i < 0 ? 1 : i) + step) % n + n) % n]);
  }

  _syncLevel() {
    this.els.level?.querySelectorAll('[data-cb-level]').forEach((b) => {
      const on = b.dataset.cbLevel === this.matchLevel;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /** col 0: the action; 1: the whole match (a won comeback only). */
  _pickGo(col) {
    const sc = COMEBACK_SCENARIOS[this._pickFocus];
    if (!sc) return;
    if (isMatchOnly(sc)) {
      // 1932: the match is the only button; 1936: KARNY (the match from Łyko's penalty) and the whole match
      if ((hasPenaltyStart(sc) || hasLateStart(sc)) && col === 0) this.onPick?.(sc.id);
      else if (this._pickUnlocked()) this.onPickFull?.(sc.id);
      return;
    }
    if (col === 1) {
      if (this._pickUnlocked()) this.onPickFull?.(sc.id);
      return;
    }
    this.onPick?.(sc.id);
  }

  _syncPick() {
    const rows = [...this.els.cards.querySelectorAll('[data-cb-row]')];
    const focusId = COMEBACK_SCENARIOS[this._pickFocus]?.id;
    rows.forEach((r) => {
      const on = r.dataset.cbRow === focusId;
      r.classList.toggle('is-focused', on);
      const btn = r.querySelector(on && this._pickCol === 1 ? '[data-cb-full]' : '.cb-row-play') || r.querySelector('[data-cb-full]');
      r.querySelectorAll('.cb-row-btn').forEach((x) => x.classList.toggle('is-focused', on && x === btn));
      if (on && btn && document.activeElement !== btn && this.pickerOpen) btn.focus({ preventScroll: true });
      if (on && this.pickerOpen) r.scrollIntoView?.({ block: 'nearest' });
    });
  }

  /** The scenario picker (the start menu's POWROTY NA REYMONTA tile). progress: comebackMode.readComebackProgress(). */
  showPicker(progress = {}, focusId = null) {
    this.root.hidden = false;
    this.els.intro.hidden = true;
    this.els.results.hidden = true;
    this.els.full.hidden = true;
    this.els.chip.hidden = true;
    this.root.classList.remove('is-playing');
    document.body.classList.remove('comeback-on');
    this._pickProgress = progress || {};
    const idx = COMEBACK_SCENARIOS.findIndex((s) => s.id === focusId);
    if (idx >= 0) {
      this._pickFocus = idx;
      this._tab = comebackTab(COMEBACK_SCENARIOS[idx]); // (the tab the row is in)
    }
    // the focus stays in the open tab
    const tabList = this._tabList();
    if (!tabList.includes(COMEBACK_SCENARIOS[this._pickFocus]) && tabList.length) this._pickFocus = COMEBACK_SCENARIOS.indexOf(tabList[0]);
    this._pickCol = 0;
    const pad = hasPad();
    const ps = this.isPlayStation;
    const keys = !isTouch() || pad;
    let won = 0;
    for (const s of COMEBACK_SCENARIOS) {
      if ((!isMatchOnly(s) || hasPenaltyStart(s) || hasLateStart(s)) && this._pickProgress[s.id]?.done) won++;
    }
    // HISTORYCZNE / WSPÓŁCZESNE (the keys round them: Q / E, LB / RB)
    const TAB_LABEL = { history: [t('Historyczne'), t('Mecze z historii Wisły')], now: [t('Współczesne'), t('Sezon {season}', { season: COMEBACK_SEASON })] };
    const tabKeys = (side) => (keys ? `<span class="cb-keys cb-tab-key">${pad ? padGlyph(side < 0 ? 'lb' : 'rb', ps) : keyCap(side < 0 ? 'Q' : 'E')}</span>` : '');
    this.els.tabs.innerHTML =
      tabKeys(-1) +
      COMEBACK_TABS.map((k) => {
        const on = k === this._tab;
        const [label, sub] = TAB_LABEL[k];
        return `<button type="button" class="cb-tab${on ? ' is-on' : ''}" data-cb-tab="${k}" role="tab" aria-selected="${on}"><b>${escapeHtml(label)}</b><small>${escapeHtml(sub)} · ${this._tabList(k).length}</small></button>`;
      }).join('') +
      tabKeys(1);
    this.els.cards.innerHTML = tabList.map((s, i) => {
      const info = comebackInfo(s.id);
      const p = this._pickProgress[s.id] || {};
      const pen = hasPenaltyStart(s); // 1936: the match from Łyko's penalty to win, the whole match open too
      const late = hasLateStart(s); // 2000: the last minutes to win, the whole match locked until then
      const only = isMatchOnly(s) && !pen && !late; // 1932: the match, nothing to win first
      const done = !only && Boolean(p.done);
      const retro = Boolean(s.era);
      const status = only
        ? `<span class="cb-tries">${t('Wtedy {score}', { score: info.result })}</span>`
        : done
        ? `<span class="cb-done">${icon('check')}<span>${p.hero ? t('Wygrany, z golem bohatera') : t('Wygrany')}</span></span>`
        : p.tries
          ? `<span class="cb-tries">${t('Próby: {n}', { n: p.tries })}</span>`
          : `<span class="cb-tries is-new">${t('Nowe wyzwanie')}</span>`;
      const place = info.place || (s.daytime === 'day' ? t('Reymonta, dzień') : t('Reymonta, noc'));
      const full = only
        ? `<button type="button" class="cb-row-btn cb-row-full cb-row-match" data-cb-full="${s.id}">${icon('play')}<span>${t('Mecz')}</span></button>`
        : pen
        ? `<button type="button" class="cb-row-btn cb-row-full" data-cb-full="${s.id}">${icon('ball')}<span>${t('Cały mecz')}</span>${keys ? `<span class="cb-keys">${pad ? padGlyph('y', ps) : keyCap('M')}</span>` : ''}</button>`
        : done && this.onPickFull
        ? `<button type="button" class="cb-row-btn cb-row-full" data-cb-full="${s.id}">${icon('ball')}<span>${t('Cały mecz')}</span>${keys ? `<span class="cb-keys">${pad ? padGlyph('y', ps) : keyCap('M')}</span>` : ''}</button>`
        : `<span class="cb-row-btn cb-row-lock" title="${escapeHtml(t('Wygraj akcję, żeby odblokować cały mecz'))}">${icon('lock')}<span>${t('Cały mecz')}</span><small>${t('po wygranej')}</small></span>`;
      return `
        <div class="cb-row${done ? ' is-done' : ''}${retro ? ' is-retro' : ''}${only ? ' is-match' : ''}" data-cb-row="${s.id}" data-cb-pick="${s.id}" role="listitem" style="--club:${info.club?.ui?.color || '#2a4fb0'}">
          <span class="cb-row-key" aria-hidden="true">${i + 1}</span>
          <span class="cb-row-score">
            ${crestImg(WISLA_CREST_URL, 'is-wisla')}<b>${escapeHtml(info.score)}</b>${crestImg(info.club?.crestUrl, 'is-away')}
            <span class="cb-minute">${escapeHtml(info.minute)}</span>
          </span>
          <span class="cb-row-main">
            <span class="cb-row-vs" title="Wisła – ${escapeHtml(info.clubName)}">Wisła – ${escapeHtml(info.club?.short || info.clubName)}</span>
            <span class="cb-row-date">${retro ? `<em class="cb-row-tag">${escapeHtml(info.tag)}</em>` : ''}${escapeHtml(s.dateLabel)} · ${escapeHtml(place)}</span>
          </span>
          <span class="cb-row-task">
            <span class="cb-row-side">${escapeHtml(info.side)}</span>
            <span class="cb-hero">${icon('trophy')}<span>${escapeHtml(info.heroName)}</span></span>
          </span>
          <span class="cb-row-status">${status}</span>
          <span class="cb-row-acts">
            ${only ? '' : `<button type="button" class="cb-row-btn cb-row-play">${icon('play')}<span>${pen ? t('Karny') : late ? t('88. minuta') : t('Akcja')}</span></button>`}
            ${full}
          </span>
        </div>`;
    }).join('');
    this.els['pick-count'].innerHTML = `<b>${won}/${COMEBACK_WIN_IDS.length}</b><span>${escapeHtml(t('wygranych'))}</span>`;
    this.els['key-back'].innerHTML = pad ? padGlyph('b', ps) : keyCap('Esc');
    this.matchLevel = readMatchLevel(); // (another tab may have changed it)
    this._syncLevel();
    this.els['key-level'].innerHTML = keys ? (pad ? padGlyph('x', ps) : keyCap('L')) : '';
    const sep = ' <i class="cb-foot-sep"></i> ';
    this.els['pick-foot'].innerHTML = isTouch() && !pad
      ? escapeHtml(t('Wygraj akcję, a odblokujesz cały mecz'))
      : pad
        ? [
            `${padGlyph('lb', ps)}${padGlyph('rb', ps)} ${escapeHtml(t('zakładki'))}`,
            `${padGlyph('dpad', ps)} ${escapeHtml(t('wybór'))}`,
            `${padGlyph('a', ps)} ${escapeHtml(t('graj'))}`,
            `${padGlyph('y', ps)} ${escapeHtml(t('cały mecz'))}`,
            `${padGlyph('x', ps)} ${escapeHtml(t('poziom meczu'))}`,
            `${padGlyph('b', ps)} ${escapeHtml(t('wróć'))}`,
          ].join(sep)
        : [
            `${keyCap('Q')}${keyCap('E')} ${escapeHtml(t('zakładki'))}`,
            `${keyCap('↑')}${keyCap('↓')} ${escapeHtml(t('wybór'))}`,
            `${keyCap('Enter')} ${escapeHtml(t('graj'))}`,
            `${keyCap('M')} ${escapeHtml(t('cały mecz'))}`,
            `${keyCap('L')} ${escapeHtml(t('poziom meczu'))}`,
            `${keyCap('Esc')} ${escapeHtml(t('wróć'))}`,
          ].join(sep);
    this.els.pick.hidden = false;
    requestAnimationFrame(() => this._syncPick());
  }

  hidePicker() {
    this.els.pick.hidden = true;
  }

  // ---- the scenario card -----------------------------------------------------------------------
  /** comebackMode.js start(): the card before the free kick (sec: how long it stays up on its own). */
  showIntro(sc, { retry = false, sec = 3 } = {}) {
    const info = comebackInfo(sc?.id);
    this._scenario = info.sc.id;
    this.root.hidden = false;
    this.els.pick.hidden = true;
    this.els.results.hidden = true;
    this.els.full.hidden = true;
    this.root.classList.add('is-playing');
    document.body.classList.add('comeback-on');
    this.els.film.hidden = true;
    this.els['intro-date'].textContent = `${info.sc.dateLabel} · ${info.place || (info.sc.daytime === 'day' ? t('Reymonta, dzień') : t('Reymonta, noc'))}`;
    this.els['intro-minute'].textContent = info.minute;
    this.els['intro-res'].textContent = info.score;
    this.els['intro-title'].textContent = info.title;
    this.els['intro-crest'].innerHTML = crestImg(info.club?.crestUrl, 'is-away');
    this.els['intro-club'].textContent = info.club?.short || info.clubName;
    this.els['intro-desc'].textContent = `${info.side}. ${info.desc}`;
    const pad = hasPad();
    const ps = this.isPlayStation;
    let how;
    if (info.sc.kind === 'lob') {
      how = this._lobHow(pad, ps, true);
      if (info.sc.lob?.chain) how = `${this._passHow(pad, ps)} <span class="cb-how-more">${escapeHtml(t('Potem strzał:'))} ${how}</span>`;
    } else if (pad) {
      how = t('{lob} dośrodkowanie lobem, a gdy piłka leci do Urygi: {head} w dobrym momencie', {
        lob: actionPadGlyph('b', ps),
        head: actionPadGlyph('x', ps),
      });
    } else if (isTouch()) {
      how = escapeHtml(t('LOB: dośrodkowanie, a gdy piłka leci do Urygi: GŁÓWKA w dobrym momencie'));
    } else {
      how = t('{lob} dośrodkowanie lobem, a gdy piłka leci do Urygi: {head} w dobrym momencie', { lob: actionKeyCap('A'), head: actionKeyCap('D') });
    }
    if (info.sc.knockDownTo) how += ` <span class="cb-how-more">${escapeHtml(t('Duda uderza z pierwszej piłki (strzał = dobitka)'))}</span>`;
    this.els['intro-how'].innerHTML = how;
    this._introRetry = Boolean(retry);
    // the first card stays until START; a retry's short card runs out by itself (its bar)
    this.els['intro-skip'].textContent = pad
      ? t('Dowolny przycisk: zaczynamy')
      : isTouch()
        ? t('Dotknij ekranu: zaczynamy')
        : t('Dowolny klawisz: zaczynamy');
    this.els['intro-skip'].hidden = !retry;
    this.els['key-start'].innerHTML = pad ? padGlyph('a', ps) : isTouch() ? '' : keyCap('Enter');
    this.els.intro.querySelector('.cb-intro-go').hidden = Boolean(retry);
    this.els.intro.classList.toggle('is-retry', Boolean(retry));
    this.els['intro-bar'].hidden = !retry || !Number.isFinite(sec);
    this.els['intro-bar'].style.setProperty('--dur', `${Number.isFinite(sec) ? Math.max(0.3, sec) : 1}s`);
    this.els.intro.hidden = false;
    // the bar restarts with the card
    this.els['intro-bar'].classList.remove('is-on');
    void this.els['intro-bar'].offsetWidth;
    this.els['intro-bar'].classList.add('is-on');
    this.els['chip-text'].textContent = `${info.minute} · Wisła ${info.score} ${info.club?.short || ''}`;
    this.els['chip-tag'].textContent = info.tag;
    this.els.chip.hidden = true;
    this.hideQte();
  }

  /** The lob's controls (the scenario card / the QTE panel). */
  _lobHow(pad, ps, long = false) {
    if (pad) {
      return t('{dir} kierunek · przytrzymaj {shoot}, puść na TERAZ! w zielonym polu', { dir: padGlyph('ls', ps), shoot: actionPadGlyph('x', ps) });
    }
    if (isTouch()) return escapeHtml(t('Gałka: kierunek · przytrzymaj STRZAŁ, puść na TERAZ! w zielonym polu'));
    const dir = long ? `${actionKeyCap('up')}${actionKeyCap('down')} ${escapeHtml(t('lub'))} ${actionKeyCap('left')}${actionKeyCap('right')}` : `${actionKeyCap('up')}${actionKeyCap('left')}${actionKeyCap('down')}${actionKeyCap('right')}`;
    return t('{dir} kierunek · przytrzymaj {shoot}, puść na TERAZ! w zielonym polu', { dir, shoot: actionKeyCap('D') });
  }

  /** The passes' controls (Malmö): the pass key while the marker is in the green window. */
  _passHow(pad, ps, dribble = false) {
    if (dribble) {
      if (pad) return t('{pass} zwód, gdy znacznik jest w zielonym polu', { pass: actionPadGlyph('a', ps) });
      if (isTouch()) return escapeHtml(t('PODANIE (zwód), gdy znacznik jest w zielonym polu'));
      return t('{pass} zwód, gdy znacznik jest w zielonym polu', { pass: actionKeyCap('S') });
    }
    if (pad) return t('{pass} podanie, gdy znacznik jest w zielonym polu', { pass: actionPadGlyph('a', ps) });
    if (isTouch()) return escapeHtml(t('PODANIE, gdy znacznik jest w zielonym polu'));
    return t('{pass} podanie, gdy znacznik jest w zielonym polu', { pass: actionKeyCap('S') });
  }

  // ---- the passes' QTE (Malmö 1979) ----------------------------------------------------------
  /** A pass of the chain is due (comebackMode passView()). */
  showPass(v) {
    const el = this.els.pass;
    if (!el || !v) return;
    clearTimeout(this._passTimer);
    el.style.setProperty('--win-a', `${v.winA * 100}%`);
    el.style.setProperty('--win-b', `${v.winB * 100}%`);
    const dribble = v.kind === 'dribble';
    this.els['pass-tag'].textContent = dribble ? t('ZWÓD') : v.last ? t('WYCOFANIE') : t('PODANIE {i}/{n}', { i: v.i + 1, n: v.passes ?? v.total - 1 });
    this.els['pass-who'].textContent = dribble ? t('{name} mija bramkarza', { name: v.from }) : `${v.from} → ${v.to}`;
    this.els['pass-grade'].hidden = true;
    this.els['pass-grade'].className = 'cb-qte-grade';
    this.els['pass-how'].innerHTML = this._passHow(hasPad(), this.isPlayStation, dribble);
    el.classList.remove('is-done', 'is-now');
    el.hidden = false;
    this.els.chip?.classList.add('is-qte');
    this.updatePass(v);
  }

  updatePass(v) {
    const el = this.els.pass;
    if (!el || !v || el.hidden || el.classList.contains('is-done')) return;
    el.style.setProperty('--pm', String(Math.max(0, Math.min(1, v.pm || 0))));
    const now = v.pm >= v.winA && v.pm <= v.winB;
    el.classList.toggle('is-now', now);
    const call = !v.armed ? t('Puść podanie') : now ? t('TERAZ!') : t('Czekaj na zielone pole');
    if (this.els['pass-call'].textContent !== call) this.els['pass-call'].textContent = call;
  }

  /** The press graded: the word, then the panel waits for the next pass (or goes). */
  passResult(r) {
    const el = this.els.pass;
    if (!el || el.hidden) return;
    const g = this.els['pass-grade'];
    const good = r?.grade === 'good';
    g.textContent = good ? (r?.kind === 'dribble' ? t('MINĄŁ!') : t('CELNIE')) : r?.grade === 'early' ? t('ZA WCZEŚNIE') : t('ZA PÓŹNO');
    g.className = `cb-qte-grade ${good ? 'is-good' : 'is-bad'}`;
    g.hidden = false;
    el.classList.add('is-done');
    el.classList.remove('is-now');
    clearTimeout(this._passTimer);
    this._passTimer = setTimeout(() => this.hidePass(), good ? 520 : 1100);
  }

  hidePass(soon = false) {
    clearTimeout(this._passTimer);
    if (soon) {
      this._passTimer = setTimeout(() => this.hidePass(), 420);
      return;
    }
    if (this.els.pass) this.els.pass.hidden = true;
    if (this.els.qte?.hidden !== false) this.els.chip?.classList.remove('is-qte');
  }

  // ---- the lob's QTE ---------------------------------------------------------------------------
  /** The heel pass is on its way: the panel (comebackMode qteView()). */
  showQte(v) {
    const el = this.els.qte;
    // the meter's bands (as fractions of full power; the volley's green field sits higher)
    const B = v?.bands || { short: LOB_TUNING.SHORT, weak: LOB_TUNING.WEAK, ideal: LOB_TUNING.IDEAL, strong: LOB_TUNING.STRONG };
    el.style.setProperty('--qte-weak', `${B.short * 100}%`);
    el.style.setProperty('--qte-ideal', `${B.weak * 100}%`);
    el.style.setProperty('--qte-strong', `${B.ideal * 100}%`);
    el.style.setProperty('--qte-over', `${B.strong * 100}%`);
    // the keeper in the goal (seen from behind the shooter): n of the scenario's keeper over the goal's width
    const kn = getComebackScenario(this._scenario)?.lob?.keeper?.[1] ?? 0;
    el.style.setProperty('--qte-keeper', `${50 - (kn / 7.6) * 100}%`);
    this.els['qte-grade'].hidden = true;
    this.els['qte-grade'].className = 'cb-qte-grade';
    this.els['qte-how'].innerHTML = this._lobHow(hasPad(), this.isPlayStation);
    el.classList.remove('is-done', 'is-now');
    clearTimeout(this._qteTimer);
    el.hidden = false;
    this.els.chip?.classList.add('is-qte'); // a phone sideways: the strip takes the chip's place
    this.updateQte(v);
  }

  updateQte(v) {
    if (!v || this.els.qte.hidden) return;
    const el = this.els.qte;
    el.style.setProperty('--qte-power', String(Math.max(0, Math.min(1, v.power || 0))));
    el.style.setProperty('--qte-aim', `${50 - Math.max(-1, Math.min(1, v.dir || 0)) * 33}%`);
    el.dataset.zone = v.zone || 'centre';
    el.classList.toggle('is-holding', Boolean(v.holding));
    el.classList.toggle('is-locked', Boolean(v.locked));
    el.classList.toggle('is-now', Boolean(v.now) && !v.locked);
    const call = !v.armed
      ? t('Puść strzał')
      : v.holding
        ? v.now
          ? t('Puść w zielonym polu!')
          : t('Trzymaj… puść na TERAZ!')
        : v.locked
          ? t('Strzał puszczony')
          : v.now
            ? t('TERAZ!')
            : t('Przytrzymaj strzał');
    if (this.els['qte-call'].textContent !== call) this.els['qte-call'].textContent = call;
  }

  /** Jeremy has hit it (or let it go by): the grade, then the panel goes. */
  qteResult(r) {
    const el = this.els.qte;
    if (el.hidden) return;
    const g = this.els['qte-grade'];
    let txt;
    let cls;
    if (r?.late) {
      txt = t('ZA PÓŹNO');
      cls = 'is-bad';
    } else if (r?.band === 'early') {
      txt = t('ZA WCZEŚNIE');
      cls = 'is-bad';
    } else if (r?.band === 'ideal') {
      txt = t('IDEALNA SIŁA');
      cls = 'is-good';
    } else if (r?.band === 'short' || r?.band === 'weak') {
      txt = t('ZA SŁABO');
      cls = 'is-bad';
    } else {
      txt = t('ZA MOCNO');
      cls = 'is-bad';
    }
    g.textContent = txt;
    g.className = `cb-qte-grade ${cls}`;
    g.hidden = false;
    el.classList.add('is-done');
    el.classList.remove('is-now', 'is-holding');
    clearTimeout(this._qteTimer);
    this._qteTimer = setTimeout(() => this.hideQte(), 900); // out of the way of the shot camera
  }

  hideQte() {
    clearTimeout(this._qteTimer);
    if (this.els.qte) this.els.qte.hidden = true;
    if (this.els.pass && !this.els.pass.hidden && this.els.pass.classList.contains('is-done')) this.hidePass();
    this.els.chip?.classList.remove('is-qte');
  }

  // ---- the opening film (Malmö 1979: game/comebackFilm.js runs the camera and the captions) ------------
  showFilm(sc) {
    const info = comebackInfo(sc?.id);
    this._scenario = info.sc.id;
    this.root.hidden = false;
    this.els.pick.hidden = true;
    this.els.results.hidden = true;
    this.els.full.hidden = true;
    this.els.intro.hidden = true;
    this.els.chip.hidden = true;
    this.hideQte();
    this.root.classList.add('is-playing');
    document.body.classList.add('comeback-on', 'comeback-film');
    this.els['film-kicker'].textContent = '';
    this.els['film-title'].textContent = '';
    this.els['film-cap'].classList.remove('is-on');
    this.els['film-skip'].textContent = hasPad() ? t('Dowolny przycisk: pomiń') : isTouch() ? t('Dotknij ekranu: pomiń') : t('Dowolny klawisz: pomiń');
    this.els.film.hidden = false;
  }

  /** A new shot: its caption slides in. */
  setFilmCaption(kicker, title, shot) {
    const cap = this.els['film-cap'];
    cap.hidden = !kicker && !title;
    cap.classList.toggle('is-lineup', shot === 'lineup');
    const badge = this.els['film-badge'];
    badge.hidden = this._scenario !== 'blues36' || shot !== 'park';
    if (!badge.hidden) badge.src = getClub(this._scenario).crestUrl;
    this.els['film-kicker'].textContent = kicker || '';
    this.els['film-title'].textContent = title || '';
    cap.classList.remove('is-on');
    void cap.offsetWidth;
    cap.classList.add('is-on');
  }

  hideFilm() {
    this.els.film.hidden = true;
    document.body.classList.remove('comeback-film');
  }

  /** The card is gone: the free kick is live. */
  showPlay() {
    this.els.intro.hidden = true;
    this.els.chip.hidden = false;
  }

  // ---- the result ------------------------------------------------------------------------------
  /** comebackMode.js onResult: { scenario, success, reason, score, scorer, heroGoal, hero, firstWin, progress }. */
  showResult(res) {
    if (!res) return;
    const info = comebackInfo(res.scenario);
    const other = comebackInfo(otherComebackScenario(res.scenario).id);
    const lobKind = info.sc.kind === 'lob';
    this.hideQte();
    this._scenario = info.sc.id;
    this.root.hidden = false;
    this.els.intro.hidden = true;
    this.els.chip.hidden = true;
    const ok = Boolean(res.success);
    this.els.results.classList.toggle('is-win', ok);
    this.els.results.classList.toggle('is-fail', !ok);
    this.els['res-tab'].textContent = `${info.minute} · ${info.sc.dateLabel}`;
    this.els['res-title'].textContent = ok ? t('UDAŁO SIĘ!') : t('NIE UDAŁO SIĘ');
    this.els['res-score'].textContent = `${res.score?.red ?? 1}:${res.score?.blue ?? 1}`;
    const goalScore = `${res.score?.red ?? 2}:${res.score?.blue ?? 1}`;
    this.els['res-crest'].innerHTML = crestImg(info.club?.crestUrl, 'is-away');
    this.els['res-club'].textContent = info.club?.short || info.clubName;
    if (ok) {
      const s = res.scorer || {};
      const name = s.own ? t('samobój rywala') : s.name || s.surname || '';
      this.els['res-line'].textContent = t('Gol na {score}: {name} ({minute})', { score: goalScore, name, minute: info.minute });
    } else {
      const s0 = comebackStartScore(info.sc);
      const goalAt = `${s0.red + 1}:${s0.blue}`;
      const why = (lobKind && LOB_REASONS[res.reason]?.(goalAt, s0.red > s0.blue, info.heroGen || info.heroName)) || REASONS[res.reason]?.() || REASONS.time();
      const hint = lobKind ? lobHint(res.lob, info.sc.shot === 'volley', Boolean(info.sc.lob?.keeperOut)) : '';
      this.els['res-line'].textContent = hint ? `${why} ${hint}` : why;
    }
    this.els['res-hero'].hidden = !res.heroGoal;
    this.els['res-hero'].innerHTML = res.heroGoal ? `${icon('trophy')}<span>${escapeHtml(t('Bohater tego powrotu: {name}!', { name: info.heroName }))}</span>` : '';
    const wins = Object.values(res.progress || {}).filter((p) => p?.done).length;
    let prog = t('Wygrane powroty: {n}/{total}', { n: wins, total: Object.keys(res.progress || {}).length || 2 });
    if (ok && res.firstWin) prog = `${t('Pierwsza wygrana w tym wyzwaniu!')} · ${prog}`;
    this.els['res-progress'].textContent = prog;
    this.els['other-label'].textContent = t('Następny powrót: {club}', { club: other.club?.short || other.clubName });
    const pad = hasPad();
    const ps = this.isPlayStation;
    this.els['key-again'].innerHTML = pad ? padGlyph('a', ps) : keyCap('Enter');
    this.els['key-other'].innerHTML = pad ? padGlyph('x', ps) : keyCap('N');
    this.els['key-menu'].innerHTML = pad ? padGlyph('b', ps) : keyCap('Esc');
    this.els.results.hidden = false;
    requestAnimationFrame(() => this.root.querySelector('[data-cb-act="again"]')?.focus({ preventScroll: true }));
    // won: the whole match is offered over the card a moment later
    this._hideFull();
    // (every won comeback: its whole match, main.js startComebackMatch)
    this._fullInfo = info;
    if (ok && this.onFullMatch) this._fullTimer = setTimeout(() => this._showFull(), 1300);
  }

  /** Back to play (a restart): the result card and the chip go. */
  clearResult() {
    this._hideFull();
    this.els.results.hidden = true;
  }

  hide() {
    this._hideFull();
    this.hideQte();
    this.hideFilm();
    this.root.hidden = true;
    this.els.pick.hidden = true;
    this.els.intro.hidden = true;
    this.els.results.hidden = true;
    this.els.full.hidden = true;
    this.els.chip.hidden = true;
    this.root.classList.remove('is-playing');
    document.body.classList.remove('comeback-on');
  }

  dispose() {
    this.hide();
    window.removeEventListener('keydown', this._onKey, true);
    this.root.removeEventListener('click', this._onClick);
    this.root.remove();
  }
}
