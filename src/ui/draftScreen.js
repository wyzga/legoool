import {
  WISLA_CREST_IMG,
  SLOT_ROLES,
  POSITION_FILTERS,
  BF_POSITION_FILTERS,
  TEAM_NAMES,
  escapeHtml,
  getPlayerKey,
  isGoalkeeperPlayer,
  getPositionMeta,
  getOverallRating,
  getShirtNumber,
  getSurname,
  getPlayerPortraitUrl,
  getTeamPortraitUrl,
  normalizeSquadPair,
  pickRandomBalancedSquads,
  icon,
  padGlyph,
} from './playerHelpers.js';
import { WEATHER_CHOICES, DAYTIME_CHOICES, normalizeDaytime } from '../game/weatherRules.js';
import { TRAITS, traitOf } from '../game/traits.js';
import { getLiveMinifigs, mountLiveMinifig } from './liveMinifig.js';
import { t, tl, isEn } from '../i18n.js';
import { captainSlot } from '../game/captain.js';
import { MAYHEM } from '../game/mayhem.js';
import { BLIND } from '../game/blindFootball.js';
import { BF_PLAYERS, pickBfSquads } from '../game/bfSquad.js';

// ROZWAŁKA plays 4 na 4: only these slots of the six take the field (game/mayhem.js; the rest sit it out)
const MAYHEM_SLOTS = MAYHEM.SLOTS;
const MAYHEM_ROLES = SLOT_ROLES.filter((r) => MAYHEM_SLOTS.includes(r.index));
// BLIND FUTBOL plays 5 na 5 (game/blindFootball.js)
const BF_SLOTS = BLIND.SLOTS;
const BF_ROLES = SLOT_ROLES.filter((r) => BF_SLOTS.includes(r.index));

const DIFFICULTIES = [
  { key: 'easy', label: t('Łatwy') },
  { key: 'normal', label: t('Normalny') },
  { key: 'hard', label: t('Trudny') },
];

const HALF_DURATIONS = [
  { sec: 60, label: '1 min' },
  { sec: 120, label: '2 min' },
  { sec: 180, label: '3 min' },
];

// Pogoda: icon segments, the active one also shows its name (keeps the top bar narrow)
const WEATHER_ICONS = {
  clear: '<circle cx="10" cy="10" r="3.4"/><path d="M10 2.75v1.8M10 15.45v1.8M2.75 10h1.8M15.45 10h1.8M4.9 4.9l1.25 1.25M13.85 13.85l1.25 1.25M4.9 15.1l1.25-1.25M13.85 6.15l1.25-1.25"/>',
  rain: '<path d="M6 12.25h7.5a3.25 3.25 0 0 0 .4-6.48A4.5 4.5 0 0 0 5.4 6.9 2.7 2.7 0 0 0 6 12.25z"/><path d="M7.25 14.5l-.75 2M10.5 14.5l-.75 2M13.75 14.5l-.75 2"/>',
  snow: '<path d="M10 2.75v14.5M3.72 6.38l12.56 7.24M3.72 13.62l12.56-7.24"/><path d="M8.25 3.9L10 5.4l1.75-1.5M8.25 16.1L10 14.6l1.75 1.5"/>',
  mist: '<path d="M3 6.5h10.5M5.5 10h11.5M3 13.5h9M14.5 13.5h2.5"/>',
  // Zmienna: the sun going behind a cloud
  variable: '<path d="M6.17 10.02A3 3 0 1 1 10.1 6.42"/><path d="M7.2 1.4v1.2M1.4 7.2h1.2M3.1 3.1l.85.85M11.3 3.1l-.85.85M3.1 11.3l.85-.85"/><path d="M8.2 16.75h7.5a3.25 3.25 0 0 0 .4-6.48A4.5 4.5 0 0 0 7.6 11.4 2.7 2.7 0 0 0 8.2 16.75z"/>',
  random: '<rect x="3.25" y="3.25" width="13.5" height="13.5" rx="2.5"/><path d="M7 7h.01M13 7h.01M10 10h.01M7 13h.01M13 13h.01" stroke-width="2.4"/>',
};
const WEATHER_OPTIONS = WEATHER_CHOICES;
// Pora: night under the floodlights, or a late afternoon (a low sun over the horizon)
const DAYTIME_ICONS = {
  night: '<path d="M15.6 12.3A6.4 6.4 0 0 1 7.7 4.4a6.4 6.4 0 1 0 7.9 7.9z"/>',
  day: '<path d="M5.6 13.25a4.4 4.4 0 0 1 8.8 0"/><path d="M2.5 13.25h15M5.5 16.25h9M10 4v1.9M4.3 7.6l1.3 1.3M15.7 7.6l-1.3 1.3"/>',
  sunset: '<path d="M6.4 11.5a3.6 3.6 0 0 1 7.2 0"/><path d="M2.5 11.5h15M4.5 14.2h11M7 16.9h6M10 2.6v3.2M8.3 4.4l1.7 1.7 1.7-1.7"/>',
};

const TEAM_ROLE = {
  red: t('Ty'),
  blue: t('Komputer'),
};

/** 1 -> 2 -> 4 -> 1 players (Wiślacki mecz). */
const nextPlayers = (n) => (n === 1 ? 2 : n === 2 ? 4 : 1);
/** ROZWAŁKA: 1 (against the computer) or 2 (ROZWAŁKA WE DWÓCH: pad na pad, phone na phone). */
const MAYHEM_MAX_PLAYERS = 2;

export class DraftScreen {
  constructor(containerEl, { roster = [], gkManifest = null, pickAutoSquads, onStartMatch, onToggleMute, onOpenFortress = null, onFortressBack = null, onBackToMenu = null, muted = false }) {
    this.containerEl = containerEl;
    // 'friendly' (Czerwoni vs Niebiescy, both squads editable) or 'fortress' (Twierdza Reymonta: only
    // Wisła is picked, the right bench shows the visiting club; see setFortressMode)
    this.mode = 'friendly';
    this.fortress = null; // { club, matchNo, total }
    // ROZWAŁKA (setMayhemMode): the friendly squads, but only the keeper and three outfield players a side
    // are picked; its rules fix the halves, the weather, the time of day and a draw (golden goal)
    this.mayhem = false;
    // BLIND FUTBOL (setBlindMode): its own squad (game/bfSquad.js), 5 na 5, keepers only in goal
    this.blind = false;
    this._wisla = null; // what the other modes had picked, while BLIND FUTBOL borrows the screen
    this._bfSquads = null;
    this.onOpenFortress = onOpenFortress;
    this.onFortressBack = onFortressBack;
    this.onBackToMenu = onBackToMenu;
    this._friendlySquads = null;
    this._fortressRed = null;
    this.roster = Array.isArray(roster) ? roster : [];
    this.gkManifest = gkManifest;
    this.pickAutoSquadsFn = pickAutoSquads;
    this.onStartMatch = onStartMatch;
    this.onToggleMute = onToggleMute;
    this.muted = Boolean(muted);

    // One-shot motion cues consumed by the next render()
    this._anim = { enter: false, roster: false, filled: null, picked: null };
    this._prevAvg = { red: null, blue: null };
    this._wasReady = null;
    this._enterTimer = null;

    this.activeTeam = 'red';
    this.positionFilter = 'Wszyscy';
    this.difficulty = 'normal';
    this.halfDurationSec = 120;
    this.weatherChoice = 'random'; // Pogoda: clear | rain | snow | mist | variable | random (resolved at kickoff)
    this.daytime = 'night'; // Pora: night | day (a late afternoon) | sunset
    this.players = 1; // Wiślacki mecz: 1 = against the computer | 2 = MECZ WE DWÓCH | 4 = MECZ WE CZWORO (2 na 2)
    this.captainKey = { red: null, blue: null }; // OPASKA KAPITANA: the C on a card (player key; null: Uryga / the best-rated)
    this.drawRule = 'pens'; // Remis (friendly): 'draw' stays a draw | 'pens' penalty shootout (shootout.js)
    this.noticeText = '';
    this.noticeTone = '';
    this._noticeTimer = null;

    this.gamepadInfo = { connected: false, isPlayStation: false, shortName: '' };
    this.padFocusIndex = 0;

    this.squads = {
      red: Array(6).fill(null),
      blue: Array(6).fill(null),
    };

    // Pre-populate a balanced 6v6 squad immediately so user can customize or jump straight in
    this.applyAutoSquads(false);

    this.rootEl = null;
    this._handleClick = this._handleClick.bind(this);
    this._mount();
    this.render();
    this._watchPreloader();
  }

  // Entrance plays as the preloader fades, not hidden underneath it
  _watchPreloader() {
    const overlay = document.getElementById('loading-overlay');
    if (!overlay || overlay.classList.contains('is-hidden')) {
      this.playEntrance();
      return;
    }
    const obs = new MutationObserver(() => {
      if (overlay.classList.contains('is-hidden')) {
        obs.disconnect();
        this.playEntrance();
      }
    });
    obs.observe(overlay, { attributes: true, attributeFilter: ['class'] });
    this._preloaderObs = obs;
  }

  playEntrance() {
    if (!this.rootEl || this.containerEl?.classList.contains('hidden')) return;
    this._anim.enter = true;
    this._anim.roster = true;
    this.render();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    const btn = this.rootEl?.querySelector('[data-action="toggle-mute"]');
    if (!btn) return;
    btn.classList.toggle('is-muted', this.muted);
    btn.setAttribute('aria-pressed', String(this.muted));
    const ico = btn.querySelector('.draft-sound-ico');
    if (ico) ico.innerHTML = icon(this.muted ? 'mute' : 'sound');
  }

  _mount() {
    this.containerEl.innerHTML = '';
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'draft-shell';
    this.rootEl.dataset.activeTeam = this.activeTeam;
    this.rootEl.addEventListener('click', this._handleClick);
    this.containerEl.appendChild(this.rootEl);
  }

  /**
   * Twierdza Reymonta: pick only Wisła's six; the right bench shows the visitors (club.squad).
   * The friendly squads are kept aside and come back with setFriendlyMode().
   */
  setFortressMode({ club, matchNo = 1, total = 17 } = {}) {
    if (!club) return;
    this.leaveBlindMode();
    if (this.mode !== 'fortress') {
      this._friendlySquads = { red: this.squads.red.slice(), blue: this.squads.blue.slice() };
    }
    this.mode = 'fortress';
    this.mayhem = false;
    this.fortress = { club, matchNo, total };
    const red = this._fortressRed && this._fortressRed.filter(Boolean).length ? this._fortressRed : this._strongestSix();
    this.squads = { red: red.slice(0, 6), blue: club.squad.slice(0, 6) };
    while (this.squads.red.length < 6) this.squads.red.push(null);
    this.activeTeam = 'red';
    this.noticeText = '';
    this.noticeTone = '';
  }

  /** BLIND FUTBOL: the same screen with the blind football squad; the other modes' picks wait aside. */
  setBlindMode() {
    this.setFriendlyMode();
    this._wisla = {
      roster: this.roster,
      squads: this.squads,
      players: this.players,
      weatherChoice: this.weatherChoice,
      daytime: this.daytime,
    };
    this.blind = true;
    this.roster = BF_PLAYERS.slice();
    this.squads = this._bfSquads || pickBfSquads(BF_SLOTS);
    this.players = 1;
    this.weatherChoice = 'clear';
    this.daytime = 'day';
    this.positionFilter = 'Wszyscy';
    this.activeTeam = 'red';
    this.noticeText = '';
    this.noticeTone = '';
  }

  leaveBlindMode() {
    if (!this.blind) return;
    this.blind = false;
    this._bfSquads = this.squads;
    Object.assign(this, this._wisla);
    this._wisla = null;
    this.positionFilter = 'Wszyscy';
    this.activeTeam = 'red';
  }

  setFriendlyMode() {
    this.leaveBlindMode();
    if (this.mayhem) this._restoreBenched();
    this.mayhem = false;
    if (this.mode !== 'fortress') return;
    this._fortressRed = this.squads.red.slice();
    this.mode = 'friendly';
    this.fortress = null;
    if (this._friendlySquads) this.squads = this._friendlySquads;
    this._friendlySquads = null;
    this.activeTeam = 'red';
    this.noticeText = '';
    this.noticeTone = '';
  }

  get isFortress() {
    return this.mode === 'fortress';
  }

  /** ROZWAŁKA: the friendly squads (both sides), four a side (MAYHEM_SLOTS). */
  setMayhemMode() {
    this.setFriendlyMode();
    this.mayhem = true;
    this._dropBenched(true);
  }

  /** ROZWAŁKA: the slots that sit out stay empty while picking (no player looks taken who isn't shown);
   *  remember = keep the friendly six's two to give back on leaving (setFriendlyMode). */
  _dropBenched(remember = false) {
    if (!this.mayhem) return;
    if (remember) this._benchedFriendly = { red: this.squads.red.slice(), blue: this.squads.blue.slice() };
    for (const team of ['red', 'blue']) for (let i = 0; i < 6; i++) if (!MAYHEM_SLOTS.includes(i)) this.squads[team][i] = null;
  }

  _restoreBenched() {
    const saved = this._benchedFriendly;
    this._benchedFriendly = null;
    for (const team of ['red', 'blue']) {
      for (let i = 0; i < 6; i++) {
        if (MAYHEM_SLOTS.includes(i)) continue;
        const p = saved?.[team]?.[i];
        this.squads[team][i] = p && !this._findAssignedInfo(getPlayerKey(p)) ? p : null;
      }
    }
    this._fillBenched(); // (one picked meanwhile for the four: a free outfielder from the roster instead)
  }

  /** The slots that take the field: all six, or ROZWAŁKA's four. */
  get _slots() {
    return this.blind ? BF_SLOTS : this.mayhem ? MAYHEM_SLOTS : [0, 1, 2, 3, 4, 5];
  }

  get _need() {
    return this._slots.length;
  }

  /** ROZWAŁKA: the two slots that sit out filled too (the engine lines up six; they stay off the pitch). */
  _fillBenched() {
    const used = new Set();
    for (const team of ['red', 'blue']) for (const p of this.squads[team]) if (p) used.add(getPlayerKey(p));
    const pool = this.roster.filter((p) => !used.has(getPlayerKey(p)) && !isGoalkeeperPlayer(p));
    for (const team of ['red', 'blue']) {
      for (let i = 1; i < 6; i++) {
        if (this.squads[team][i] || MAYHEM_SLOTS.includes(i)) continue;
        const p = pool.shift();
        if (p) this.squads[team][i] = p;
      }
    }
  }

  /** Strongest Wisła six by position: best keeper, 2 defenders, 2 midfielders, 1 forward. */
  _strongestSix() {
    const byOvr = this.roster.slice().sort((a, b) => getOverallRating(b) - getOverallRating(a));
    const used = new Set();
    const take = (pred) => {
      const p = byOvr.find((x) => !used.has(getPlayerKey(x)) && pred(x));
      if (p) used.add(getPlayerKey(p));
      return p || null;
    };
    const gk = take((p) => isGoalkeeperPlayer(p));
    const plan = ['Obrońcy', 'Obrońcy', 'Pomocnicy', 'Pomocnicy', 'Napastnicy'];
    const out = plan.map((pos) => take((p) => p.pos === pos) || take((p) => !isGoalkeeperPlayer(p)));
    return [gk, ...out];
  }

  applyAutoSquads(showNotice = true) {
    if (this.isFortress) {
      this.squads.red = this._strongestSix();
      if (showNotice) this._setNotice(t('Auto-skład: najmocniejsza szóstka Wisły.'), 'ready');
      return;
    }
    if (this.blind) {
      this.squads = pickBfSquads(BF_SLOTS);
      if (showNotice) this._setNotice(t('Auto-skład: po bramkarzu i czterech z pola.'), 'ready');
      return;
    }
    let pair = null;
    if (typeof this.pickAutoSquadsFn === 'function' && this.roster.length > 0) {
      try {
        pair = normalizeSquadPair(this.pickAutoSquadsFn(this.roster));
      } catch (err) {
        console.warn('[DraftScreen] pickAutoSquads failed, using balanced fallback:', err);
      }
    }
    if (!pair || pair.red.filter(Boolean).length < 6 || pair.blue.filter(Boolean).length < 6) {
      pair = pickRandomBalancedSquads(this.roster);
    }
    this.squads = pair;
    this._dropBenched();
    if (showNotice) {
      this._setNotice(t('Auto-skład: oba zespoły zbalansowane pod względem pozycji.'), 'ready');
    }
  }

  applyRandomSquads() {
    if (this.isFortress) {
      this.squads.red = pickRandomBalancedSquads(this.roster).red;
      this._setNotice(t('Wylosowano nowy skład Wisły.'), 'ready');
      return;
    }
    this.squads = this.blind ? pickBfSquads(BF_SLOTS, true) : pickRandomBalancedSquads(this.roster);
    this._dropBenched();
    this._setNotice(t('Wylosowano nowe składy.'), 'ready');
  }

  clearSquads() {
    if (this.isFortress) {
      this.squads.red = Array(6).fill(null);
      this._setNotice(t('Skład wyczyszczony. Dobierz sześciu zawodników Wisły.'), 'warn');
      return;
    }
    this.squads = {
      red: Array(6).fill(null),
      blue: Array(6).fill(null),
    };
    this._setNotice(
      this.blind
        ? t('Składy wyczyszczone. Dobierz po pięciu zawodników.')
        : this.mayhem ? t('Składy wyczyszczone. Dobierz po czterech zawodników.') : t('Składy wyczyszczone. Dobierz po sześciu zawodników.'),
      'warn'
    );
  }

  _setNotice(text, tone = '') {
    this.noticeText = text;
    this.noticeTone = tone;
    if (this._noticeTimer) {
      clearTimeout(this._noticeTimer);
      this._noticeTimer = null;
    }
    if (text) {
      this._noticeTimer = setTimeout(() => {
        this.noticeText = '';
        this.noticeTone = '';
        this._updateFooterStatus();
      }, 3600);
    }
  }

  _findAssignedInfo(playerKey) {
    for (const team of ['red', 'blue']) {
      const idx = this.squads[team].findIndex((p) => p && getPlayerKey(p) === playerKey);
      if (idx !== -1) {
        return { team, slotIndex: idx };
      }
    }
    return null;
  }

  _assignPlayer(player) {
    const key = getPlayerKey(player);
    const existing = this._findAssignedInfo(key);
    if (existing) {
      const teamLabel = existing.team === 'red' ? tl({ pl: 'Czerwonych', en: 'the Reds' }) : tl({ pl: 'Niebieskich', en: 'the Blues' });
      this._setNotice(
        t('{name} gra już u {team}. Kliknij go w składzie, żeby go zdjąć.', { name: player.display, team: teamLabel }),
        'warn'
      );
      this._updateFooterStatus();
      this._flashSlot(existing.team, existing.slotIndex);
      return;
    }

    const list = this.squads[this.activeTeam];
    let targetSlot = -1;

    if (this.blind) {
      // a keeper only in goal, everyone else only outfield
      targetSlot = this._slots.find((i) => (i === 0) === isGoalkeeperPlayer(player) && list[i] === null) ?? -1;
      if (targetSlot === -1 && isGoalkeeperPlayer(player)) {
        this._setNotice(t('Bramkarz już jest. Zdejmij go ze składu, żeby wstawić drugiego.'), 'warn');
        this._updateFooterStatus();
        return;
      }
    } else if (isGoalkeeperPlayer(player)) {
      if (list[0] === null) {
        targetSlot = 0;
      } else {
        targetSlot = this._slots.find((i) => list[i] === null) ?? -1;
      }
    } else {
      for (const i of this._slots) {
        if (i >= 1 && list[i] === null) {
          targetSlot = i;
          break;
        }
      }
      if (targetSlot === -1 && list[0] === null) {
        targetSlot = 0;
      }
    }

    if (targetSlot === -1) {
      const teamLabel = this.activeTeam === 'red' ? tl({ pl: 'Czerwoni mają', en: 'The Reds are' }) : tl({ pl: 'Niebiescy mają', en: 'The Blues are' });
      this._setNotice(
        this.isFortress
          ? t('Wisła ma komplet. Zdejmij kogoś ze składu.')
          : t('{team} komplet. Zdejmij kogoś ze składu albo przełącz drużynę.', { team: teamLabel }),
        'warn'
      );
      this._updateFooterStatus();
      return;
    }

    list[targetSlot] = player;
    this._anim.filled = { team: this.activeTeam, slot: targetSlot };
    this._anim.picked = key;
    this.noticeText = '';
    this.noticeTone = '';
    this.render();
  }

  _getFilteredRoster() {
    return this.positionFilter === 'Wszyscy'
      ? this.roster
      : this.roster.filter((p) => p.pos === this.positionFilter);
  }

  setGamepadStatus(info) {
    this.gamepadInfo = info
      ? {
          connected: Boolean(info.connected),
          isPlayStation: Boolean(info.isPlayStation),
          shortName: info.shortName || 'Gamepad',
        }
      : { connected: false, isPlayStation: false, shortName: '' };
    // Glyphs inside buttons depend on the pad family, so re-render
    this.render();
  }

  _syncGamepadUi(scrollIntoView = false) {
    if (!this.rootEl) return;
    const connected = this.gamepadInfo.connected;
    this.rootEl.classList.toggle('has-pad', connected);

    const pill = this.rootEl.querySelector('[data-role="draft-pad-pill"]');
    if (pill) {
      pill.classList.toggle('hidden', !connected);
      const nameEl = pill.querySelector('[data-role="draft-pad-name"]');
      if (nameEl) nameEl.textContent = this.gamepadInfo.shortName || 'Pad';
    }

    const hintEl = this.rootEl.querySelector('[data-role="draft-pad-hint"]');
    if (hintEl) {
      hintEl.classList.toggle('hidden', !connected);
    }

    const cards = Array.from(this.rootEl.querySelectorAll('.roster-grid .player-card'));
    cards.forEach((c) => c.classList.remove('is-pad-focus'));
    if (connected && cards.length > 0) {
      this.padFocusIndex = Math.max(0, Math.min(cards.length - 1, this.padFocusIndex));
      const focused = cards[this.padFocusIndex];
      if (focused) {
        focused.classList.add('is-pad-focus');
        if (scrollIntoView) {
          focused.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
    }
  }

  _fillRemainingAndStart() {
    let { isReady } = this._getCounts();
    if (!isReady && this.blind) {
      this.applyAutoSquads(false);
      ({ isReady } = this._getCounts());
      this.render();
    } else if (!isReady && this.roster.length >= 12) {
      const usedKeys = new Set();
      for (const team of ['red', 'blue']) {
        for (const p of this.squads[team]) {
          if (p) usedKeys.add(getPlayerKey(p));
        }
      }
      const pool = this.roster.filter((p) => !usedKeys.has(getPlayerKey(p)));
      for (const team of ['red', 'blue']) {
        // Fill GK slot 0 first with GK if available
        if (!this.squads[team][0]) {
          const gkIdx = pool.findIndex((p) => isGoalkeeperPlayer(p));
          const pickIdx = gkIdx !== -1 ? gkIdx : 0;
          if (pool[pickIdx]) {
            this.squads[team][0] = pool.splice(pickIdx, 1)[0];
          }
        }
        // Fill outfield slots with outfielders if available
        for (let s = 1; s < 6; s++) {
          if (!this.squads[team][s]) {
            const outIdx = pool.findIndex((p) => !isGoalkeeperPlayer(p));
            const pickIdx = outIdx !== -1 ? outIdx : 0;
            if (pool[pickIdx]) {
              this.squads[team][s] = pool.splice(pickIdx, 1)[0];
            }
          }
        }
      }
      ({ isReady } = this._getCounts());
      if (!isReady) {
        this.applyAutoSquads(false);
        ({ isReady } = this._getCounts());
      }
      this.render();
    }

    if (isReady) this._emitStart();
  }

  _emitStart() {
    if (this.mayhem) this._fillBenched();
    const squads = { red: this.squads.red.slice(0, 6), blue: this.squads.blue.slice(0, 6) };
    if (this.blind) {
      // the engine lines up six and benches this one: the man left over stands in for both sides
      const taken = new Set([...squads.red, ...squads.blue].filter(Boolean).map(getPlayerKey));
      const spare = this.roster.find((p) => !isGoalkeeperPlayer(p) && !taken.has(getPlayerKey(p)));
      for (const six of [squads.red, squads.blue]) for (let i = 0; i < 6; i++) if (!BF_SLOTS.includes(i)) six[i] = spare;
    }
    this.onStartMatch?.({
      mode: this.blind ? 'blind' : this.mayhem ? 'mayhem' : this.mode,
      redSquad: squads.red,
      blueSquad: squads.blue,
      difficulty: this.difficulty,
      halfDurationSec: this.halfDurationSec,
      weatherChoice: this.weatherChoice,
      daytime: this.daytime,
      shootout: !this.blind && this.drawRule === 'pens',
      players: this._playersNow(),
      captains: this.getCaptains(),
    });
  }

  /** The humans for this screen: Twierdza 1, Rozwałka 1 or 2, Wiślacki mecz 1, 2 or 4 (one choice kept for both). */
  _playersNow() {
    if (this.isFortress || this.blind) return 1;
    return this.mayhem ? Math.min(MAYHEM_MAX_PLAYERS, this.players) : this.players;
  }

  /** The players button / Back: the next count (Rozwałka: 1 <-> 2). */
  _cyclePlayers() {
    if (this.blind) return; // (BLIND FUTBOL: one player against the computer)
    this.players = this.mayhem ? (this._playersNow() > 1 ? 1 : 2) : nextPlayers(this.players);
  }

  /** OPASKA KAPITANA: the slot (1..5) with the armband in a team's six (captain.js picks when none is chosen). */
  _captainSlot(team) {
    // (ROZWAŁKA: only the four on the pitch can wear it)
    const list = (this.squads[team] || []).map((p, i) => (this._slots.includes(i) ? p : null));
    const key = this.captainKey?.[team];
    const chosen = key ? list.findIndex((p) => p && getPlayerKey(p) === key) : -1;
    return captainSlot(list, chosen);
  }

  /** The captains' slots of both sides, for startMatch({ captains }). */
  getCaptains() {
    const slot = (team) => {
      const s = this._captainSlot(team);
      return s >= 1 ? s : null;
    };
    return { red: slot('red'), blue: slot('blue') };
  }

  /** Current menu settings (Twierdza hub shows them). */
  getSettings() {
    return {
      difficulty: this.difficulty,
      halfDurationSec: this.halfDurationSec,
      weatherChoice: this.weatherChoice,
      daytime: this.daytime,
      shootout: this.drawRule === 'pens',
      captains: this.getCaptains(),
      halfLabel: HALF_DURATIONS.find((h) => h.sec === this.halfDurationSec)?.label || '',
      levelLabel: DIFFICULTIES.find((d) => d.key === this.difficulty)?.label || '',
    };
  }

  _getGridColumns() {
    const cards = this.rootEl?.querySelectorAll('.roster-grid .player-card') || [];
    if (cards.length === 0) return 1;
    const firstTop = cards[0].offsetTop;
    let cols = 0;
    for (const card of cards) {
      if (Math.abs(card.offsetTop - firstTop) > 4) break;
      cols++;
    }
    return Math.max(1, cols);
  }

  handleGamepadNav(nav) {
    if (!nav || !this.rootEl) return;
    if (!this.gamepadInfo.connected) {
      this.gamepadInfo.connected = true;
      this._syncGamepadUi(false);
    }

    if (nav.start) {
      this._fillRemainingAndStart();
      return;
    }

    if (this.isFortress && (nav.lb || nav.rb)) return;

    if (nav.select && !this.isFortress) {
      this._cyclePlayers(); // Back / Share: 1, 2 or 4 players (Rozwałka: 1 or 2)
      this.render();
      return;
    }

    if (nav.lb) {
      if (this.activeTeam !== 'red') {
        this.activeTeam = 'red';
        this.render();
      }
      return;
    }

    if (nav.rb) {
      if (this.activeTeam !== 'blue') {
        this.activeTeam = 'blue';
        this.render();
      }
      return;
    }

    if (nav.altY) {
      this.applyAutoSquads(true);
      this.render();
      return;
    }

    if (nav.altX) {
      this.applyRandomSquads();
      this.render();
      return;
    }

    if (nav.cancel) {
      const list = this.squads[this.activeTeam];
      for (let i = 5; i >= 0; i--) {
        if (list[i] && this._slots.includes(i)) {
          this._removeFromSlot(this.activeTeam, i);
          return;
        }
      }
      return;
    }

    const filtered = this._getFilteredRoster();
    if (filtered.length === 0) return;

    if (nav.dx || nav.dy) {
      const cols = this._getGridColumns();
      const delta = (nav.dx || 0) + (nav.dy || 0) * cols;
      this.padFocusIndex = Math.max(0, Math.min(filtered.length - 1, this.padFocusIndex + delta));
      this._syncGamepadUi(true);
      return;
    }

    if (nav.confirm) {
      const idx = Math.max(0, Math.min(filtered.length - 1, this.padFocusIndex));
      const player = filtered[idx];
      if (player) {
        this._assignPlayer(player);
      }
    }
  }

  _removeFromSlot(team, slotIndex) {
    if (!this.squads[team] || !this.squads[team][slotIndex]) return;
    this.squads[team][slotIndex] = null;
    this.activeTeam = team;
    this.noticeText = '';
    this.noticeTone = '';
    this.render();
  }

  _flashSlot(team, slotIndex) {
    const el = this.rootEl?.querySelector(
      `.bench-slot[data-team="${team}"][data-slot="${slotIndex}"]`
    );
    if (!el) return;
    el.classList.remove('is-flash');
    void el.offsetWidth;
    el.classList.add('is-flash');
  }

  _getCounts() {
    const n = (team) => this._slots.filter((i) => this.squads[team][i]).length;
    const redCount = n('red');
    const blueCount = n('blue');
    const need = this._need;
    return { redCount, blueCount, isReady: redCount === need && blueCount === need };
  }

  _handleClick(event) {
    const target = event.target.closest('[data-action], .team-bench');
    if (!target) return;

    const action = target.dataset.action;

    if (action === 'set-difficulty') {
      this.difficulty = target.dataset.value || 'normal';
      this.render();
      return;
    }

    if (action === 'captain') {
      // OPASKA KAPITANA: the C on an outfielder's card (the slot button around it does nothing then)
      event.stopPropagation();
      const team = target.dataset.team;
      const p = this.squads[team]?.[Number(target.dataset.slot)];
      if (p && !isGoalkeeperPlayer(p) && !(this.isFortress && team === 'blue')) {
        this.captainKey[team] = getPlayerKey(p);
        this.render();
      }
      return;
    }

    if (action === 'set-players') {
      this._cyclePlayers();
      this.render();
      return;
    }

    if (action === 'set-draw') {
      this.drawRule = target.dataset.value === 'draw' ? 'draw' : 'pens';
      this.render();
      return;
    }

    if (action === 'set-half') {
      this.halfDurationSec = Number(target.dataset.value) || 120;
      this.render();
      return;
    }

    if (action === 'set-weather') {
      let key = target.dataset.value;
      // Collapsed control (short landscape screens show only the active segment): tap cycles
      const collapsed = target.parentElement?.querySelector('.pill-btn-weather:not(.is-active)')?.offsetParent === null;
      if (collapsed && key === this.weatherChoice) {
        const i = WEATHER_OPTIONS.findIndex((w) => w.key === key);
        key = WEATHER_OPTIONS[(i + 1) % WEATHER_OPTIONS.length].key;
      }
      this.weatherChoice = WEATHER_OPTIONS.some((w) => w.key === key) ? key : 'random';
      this.render();
      return;
    }

    if (action === 'set-daytime') {
      let key = target.dataset.value;
      // (collapsed like Pogoda: only the active segment shows, tapping it switches)
      const collapsed = target.parentElement?.querySelector('.pill-btn-weather:not(.is-active)')?.offsetParent === null;
      if (collapsed && key === this.daytime) key = DAYTIME_CHOICES[(DAYTIME_CHOICES.findIndex((d) => d.key === key) + 1) % DAYTIME_CHOICES.length].key;
      this.daytime = normalizeDaytime(key);
      this.render();
      return;
    }

    if (action === 'open-fortress') {
      this.onOpenFortress?.();
      return;
    }

    if (action === 'fortress-back') {
      this.onFortressBack?.();
      return;
    }

    if (action === 'back-to-menu') {
      this.onBackToMenu?.();
      return;
    }

    if (action === 'select-team') {
      if (this.isFortress) return;
      const nextTeam = target.dataset.team === 'blue' ? 'blue' : 'red';
      if (this.activeTeam !== nextTeam) {
        this.activeTeam = nextTeam;
        this.render();
      }
      return;
    }

    if (action === 'toggle-mute') {
      this.onToggleMute?.(target);
      return;
    }

    if (action === 'set-filter') {
      const nextFilter = target.dataset.filter || 'Wszyscy';
      if (nextFilter !== this.positionFilter) this._anim.roster = true;
      this.positionFilter = nextFilter;
      this.padFocusIndex = 0;
      this.render();
      return;
    }

    if (action === 'auto-squad') {
      this.applyAutoSquads(true);
      this.render();
      return;
    }

    if (action === 'random-squad') {
      this.applyRandomSquads();
      this.render();
      return;
    }

    if (action === 'clear-squad') {
      this.clearSquads();
      this.render();
      return;
    }

    if (action === 'slot-click') {
      const team = target.dataset.team === 'blue' ? 'blue' : 'red';
      if (this.isFortress && team === 'blue') return;
      const slotIndex = Number(target.dataset.slot);
      if (this.squads[team][slotIndex]) {
        this._removeFromSlot(team, slotIndex);
      } else {
        this.activeTeam = team;
        this.render();
      }
      return;
    }

    if (action === 'pick-player') {
      const playerKey = target.dataset.playerKey;
      const player = this.roster.find((p) => getPlayerKey(p) === playerKey);
      if (player) {
        this._assignPlayer(player);
      }
      return;
    }

    if (action === 'start-match') {
      const { isReady } = this._getCounts();
      if (!isReady) {
        this._setNotice(
          this.isFortress
            ? t('Wisła potrzebuje sześciu zawodników.')
            : this.mayhem
              ? t('Każda drużyna potrzebuje czterech zawodników.')
              : t('Każda drużyna potrzebuje sześciu zawodników.'),
          'warn'
        );
        this._updateFooterStatus();
        return;
      }
      this._emitStart();
      return;
    }

    if (target.classList.contains('team-bench')) {
      if (this.isFortress) return;
      const nextTeam = target.dataset.team === 'blue' ? 'blue' : 'red';
      if (this.activeTeam !== nextTeam) {
        this.activeTeam = nextTeam;
        this.render();
      }
    }
  }

  _updateFooterStatus() {
    const statusEl = this.rootEl?.querySelector('[data-role="draft-status"]');
    if (!statusEl) return;
    const { redCount, blueCount, isReady } = this._getCounts();

    statusEl.classList.remove('is-warn', 'is-ready');
    let tone = '';
    let text = '';
    if (this.noticeText) {
      text = this.noticeText;
      tone = this.noticeTone;
    } else if (this.isFortress && isReady) {
      const f = this.fortress;
      text = t('Mecz {n}/{total}: Wisła podejmuje {club}. Kliknij zawodnika w składzie, żeby go zdjąć.', { n: f.matchNo, total: f.total, club: f.club.name });
      tone = 'ready';
    } else if (this.isFortress) {
      text = t('Brakuje: Wiśle {n}. Dobierz z kadry albo użyj Auto-składu.', { n: 6 - redCount });
      tone = 'warn';
    } else if (isReady && this.blind) {
      text = t('Blind futbol: 5 na 5, bramkarz i czterech w opaskach. Kliknij zawodnika w składzie, żeby go zdjąć.');
      tone = 'ready';
    } else if (isReady && this.mayhem) {
      text = t('Rozwałka: 4 na 4, bramkarz i trzech w polu. Kliknij zawodnika w składzie, żeby go zdjąć.');
      tone = 'ready';
    } else if (isReady) {
      text = t('Składy gotowe. Kliknij zawodnika w składzie, żeby go zdjąć.');
      tone = 'ready';
    } else {
      const parts = [];
      const need = this._need;
      if (redCount < need) parts.push(t('Czerwonym {n}', { n: need - redCount }));
      if (blueCount < need) parts.push(t('Niebieskim {n}', { n: need - blueCount }));
      text = t('Brakuje: {list}. Dobierz z kadry albo użyj Auto-składu.', { list: parts.join(', ') });
      tone = 'warn';
    }
    if (tone === 'warn') statusEl.classList.add('is-warn');
    if (tone === 'ready') statusEl.classList.add('is-ready');
    statusEl.innerHTML = `${icon(tone === 'warn' ? 'warn' : 'check')}<span>${escapeHtml(text)}</span>`;
  }

  _pad(btn) {
    return padGlyph(btn, this.gamepadInfo.isPlayStation);
  }

  _renderBench(team) {
    const isRed = team === 'red';
    const isActive = this.activeTeam === team;
    const list = this.squads[team];
    const filled = this._slots.map((i) => list[i]).filter(Boolean);
    const count = filled.length;
    const avgOvr = count
      ? Math.round(filled.reduce((sum, p) => sum + getOverallRating(p), 0) / count)
      : null;
    const teamName = this.isFortress ? TEAM_NAMES[team].short || TEAM_NAMES[team].full : TEAM_NAMES[team].full;
    const visitors = this.isFortress && team === 'blue';
    const roleLabel = this.isFortress ? (visitors ? t('Goście') : t('Ty')) : this._playersNow() > 1 ? (this._playersNow() > 2 ? t('Gracze') : t('Gracz')) : TEAM_ROLE[team];

    const capSlot = this._captainSlot(team);
    const slotsHtml = (this.blind ? BF_ROLES : this.mayhem ? MAYHEM_ROLES : SLOT_ROLES).map((role) => {
      const player = list[role.index];
      // OPASKA KAPITANA: a C on each outfielder (lit: the captain); the visitors' captain only shows it
      const canCap = Boolean(player) && role.index >= 1 && !isGoalkeeperPlayer(player);
      const isCap = canCap && role.index === capSlot;
      const capHtml = !canCap || (visitors && !isCap)
        ? ''
        : visitors
        ? `<span class="slot-cap is-on is-static" title="${escapeHtml(t('Kapitan'))}">C</span>`
        : `<span class="slot-cap${isCap ? ' is-on' : ''}" data-action="captain" data-team="${team}" data-slot="${role.index}" role="button" aria-pressed="${isCap}" title="${escapeHtml(isCap ? t('{name}: kapitan', { name: player.display }) : t('{name}: daj opaskę kapitana', { name: player.display }))}">C</span>`;
      const slotClasses = [
        'bench-slot',
        role.isGK ? 'is-gk-slot' : '',
        player ? 'is-filled' : '',
        player && isGoalkeeperPlayer(player) ? 'is-gk-filled' : '',
        player && this._anim.filled?.team === team && this._anim.filled?.slot === role.index ? 'is-just-filled' : '',
      ]
        .filter(Boolean)
        .join(' ');

      if (!player) {
        return `
          <li>
            <button
              type="button"
              class="${slotClasses}"
              data-action="slot-click"
              data-team="${team}"
              data-slot="${role.index}"
              title="${t('Wolne miejsce: {role}', { role: role.label })}"
            >
              <span class="slot-role-tag">${role.code}</span>
              <span class="slot-portrait slot-portrait-empty" aria-hidden="true"></span>
              <span class="slot-empty-label">${role.isGK ? t('Bramkarz') : t('Wolne')}</span>
            </button>
          </li>
        `;
      }

      const portraitUrl = getPlayerPortraitUrl(player, team, this.gkManifest);
      const fallbackUrl = getTeamPortraitUrl(player, team);

      return `
        <li>
          <button
            type="button"
            class="${slotClasses}${visitors ? ' is-visitor' : ''}${capHtml ? ' has-cap' : ''}"
            ${visitors ? '' : 'data-action="slot-click"'}
            data-team="${team}"
            data-slot="${role.index}"
            title="${escapeHtml(visitors ? `${player.display}, ${isEn ? getPositionMeta(player.pos).label : player.pos}` : t('{name}: kliknij, żeby zdjąć ze składu', { name: player.display }))}"
          >
            <span class="slot-role-tag">${role.code}</span>
            <img
              class="slot-portrait"
              src="${escapeHtml(portraitUrl)}"
              alt=""
              loading="eager"
              data-fallback="${escapeHtml(fallbackUrl)}"
            />
            <span class="slot-num-tag">${escapeHtml(getShirtNumber(player))}</span>
            <span class="slot-name">${escapeHtml(getSurname(player))}</span>
            ${this.blind ? '' : `<span class="slot-ovr">${getOverallRating(player)}</span>`}
            ${visitors ? '' : `<span class="slot-remove-x" aria-hidden="true">${icon('close')}</span>`}
            ${capHtml}
          </button>
        </li>
      `;
    }).join('');

    return `
      <section
        class="team-bench ${isRed ? 'team-bench-red' : 'team-bench-blue'} ${isActive ? 'is-active-team' : ''}${visitors ? ' is-visitors' : ''}"
        data-team="${team}"
        aria-label="${escapeHtml(`${teamName}: ${roleLabel}`)}"
      >
        <header class="bench-header">
          <div class="bench-plate">
            ${visitors ? `<img class="bench-club-crest" src="${this.fortress.club.crestUrl}" alt="" width="100" height="120" />` : ''}
            <span class="bench-title">${escapeHtml(teamName)}</span>
            <span class="bench-role">${escapeHtml(roleLabel)}</span>
            ${this.isFortress ? '' : `<span class="pad-only">${this._pad(isRed ? 'lb' : 'rb')}</span>`}
          </div>
          <div class="bench-meta">
            <span class="bench-count ${count === this._need ? 'is-full' : ''}"><b>${count}</b>/${this._need}</span>
            ${avgOvr != null && !this.blind ? `<span class="bench-ovr">${t('śr.')} <b data-avg-team="${team}" data-avg="${avgOvr}">${avgOvr}</b></span>` : ''}
          </div>
        </header>
        <ol class="bench-slots">${slotsHtml}</ol>
        <div class="bench-foot">
          ${
            visitors
              ? `<span class="bench-inactive-hint">${escapeHtml(this.fortress.club.sponsor)} · ${t('śr.')} ${this.fortress.club.avgOvr}</span>`
              : isActive
              ? `<span class="bench-active-pill">${t('Dobierasz do tej drużyny')}</span>`
              : `<span class="bench-inactive-hint">${t('Kliknij, żeby dobierać tutaj')}</span>`
          }
        </div>
      </section>
    `;
  }

  _renderPlayerCard(player, index = 0) {
    const key = getPlayerKey(player);
    const assigned = this._findAssignedInfo(key);
    const isGK = isGoalkeeperPlayer(player);
    const posMeta = getPositionMeta(player.pos);
    const ovr = getOverallRating(player);

    // Show assigned team kit if picked; otherwise active team's kit (GK portraits keep the keeper kit)
    const displayTeam = assigned ? assigned.team : this.activeTeam;
    const portraitUrl = getPlayerPortraitUrl(player, displayTeam, this.gkManifest);
    const fallbackUrl = getTeamPortraitUrl(player, displayTeam);

    const s = player.stats || {};
    const stats = isGK
      ? [
          [t('BR'), s.gk ?? ovr],
          [t('POD'), s.pas ?? 70],
          [t('SZB'), s.pac ?? 65],
        ]
      : [
          [t('SZB'), s.pac ?? 72],
          [t('STR'), s.sho ?? 70],
          [t('POD'), s.pas ?? 72],
        ];
    const statHtml = stats
      .map(([label, value]) => `<span class="pc-stat"><i>${label}</i><b>${escapeHtml(value)}</b></span>`)
      .join('');

    const cardClasses = [
      'player-card',
      isGK ? 'is-gk-card' : '',
      assigned ? 'is-picked' : '',
      assigned?.team === 'red' ? 'is-picked-red' : '',
      assigned?.team === 'blue' ? 'is-picked-blue' : '',
      assigned && this._anim.picked === key ? 'is-just-picked' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const pickedLabel = assigned ? t(', w składzie: {team}', { team: TEAM_NAMES[assigned.team].full }) : '';
    // cechy gwiazd (traits.js): a gold chip under the rating
    const trait = TRAITS[traitOf(player)] || null;
    const traitHtml = trait
      ? `<span class="pc-trait is-${trait.key}" title="${escapeHtml(`${trait.label}: ${trait.desc}`)}">${escapeHtml(trait.label)}</span>`
      : '';

    return `
      <button
        type="button"
        class="${cardClasses}"
        data-action="pick-player"
        data-player-key="${escapeHtml(key)}"
        style="--i:${Math.min(index, 14)}"
        aria-label="${escapeHtml(`${player.display}, ${posMeta.label}${this.blind ? '' : `, ${t('ocena {n}', { n: ovr })}`}${trait ? `, ${trait.label}: ${trait.desc}` : ''}${pickedLabel}`)}"
      >
        <span class="pc-photo">
          <img
            class="player-card-img"
            src="${escapeHtml(portraitUrl)}"
            alt=""
            loading="lazy"
            data-fallback="${escapeHtml(fallbackUrl)}"
          />
          <span class="pc-rating">${this.blind ? '' : `<b>${ovr}</b>`}<i>${posMeta.code}</i></span>
          <span class="pc-num">${escapeHtml(getShirtNumber(player))}</span>
          ${traitHtml}
          ${
            assigned
              ? `<span class="card-picked-ribbon ${assigned.team === 'red' ? 'is-red' : 'is-blue'}">${
                  TEAM_NAMES[assigned.team].full
                }</span>`
              : ''
          }
        </span>
        <span class="pc-body">
          <span class="pc-first">${escapeHtml(String(player.display || '').split(' ')[0] || '')}</span>
          <span class="pc-name">${escapeHtml(getSurname(player))}</span>
          ${this.blind ? '' : `<span class="pc-stats">${statHtml}</span>`}
        </span>
      </button>
    `;
  }

  render() {
    if (!this.rootEl) return;

    const prevChip = this.rootEl.querySelector('.filter-chip.is-active');
    const prevChipRect = prevChip ? prevChip.getBoundingClientRect() : null;
    const prevFilter = prevChip?.dataset.filter ?? null;
    const animRoster = this._anim.roster;
    if (this._anim.enter) {
      this.rootEl.classList.add('is-entering');
      clearTimeout(this._enterTimer);
      this._enterTimer = setTimeout(() => this.rootEl?.classList.remove('is-entering'), 1100);
    } else {
      this.rootEl.classList.remove('is-entering');
    }
    const prevScrollTop = this.rootEl.querySelector('.roster-grid')?.scrollTop ?? 0;
    const prevBodyScrollTop = this.rootEl.querySelector('.draft-body')?.scrollTop ?? 0;
    this.rootEl.dataset.activeTeam = this.activeTeam;
    this.rootEl.classList.toggle('is-blind-draft', this.blind);

    const { isReady } = this._getCounts();
    const filteredRoster = this._getFilteredRoster();

    const filterButtonsHtml = (this.blind ? BF_POSITION_FILTERS : POSITION_FILTERS).map((f) => {
      const count =
        f.key === 'Wszyscy'
          ? this.roster.length
          : this.roster.filter((p) => p.pos === f.key).length;
      const active = this.positionFilter === f.key;
      return `
        <button
          type="button"
          class="filter-chip ${active ? 'is-active' : ''}"
          data-action="set-filter"
          data-filter="${escapeHtml(f.key)}"
          aria-pressed="${active}"
        >${escapeHtml(f.label)}<span class="filter-chip-count">${count}</span></button>
      `;
    }).join('');

    const segButtons = (items, action, isActive, valueOf) =>
      items
        .map(
          (item) => `
        <button
          type="button"
          class="pill-btn ${isActive(item) ? 'is-active' : ''}"
          data-action="${action}"
          data-value="${valueOf(item)}"
          aria-pressed="${isActive(item)}"
        >${item.label}</button>`
        )
        .join('');

    const difficultyHtml = segButtons(DIFFICULTIES, 'set-difficulty', (d) => this.difficulty === d.key, (d) => d.key);
    const halfHtml = segButtons(HALF_DURATIONS, 'set-half', (h) => this.halfDurationSec === h.sec, (h) => h.sec);
    // a level friendly: penalty shootout or a draw (one toggle in the footer, beside the start button)
    const pensOn = this.drawRule === 'pens';
    const two = this._playersNow() > 1;
    const four = two && this._playersNow() > 2;
    const playersTitle = this.mayhem
      ? two
        ? t('Rozwałka we dwóch: pad na pad albo telefon na telefon (kliknij: gra z komputerem)')
        : t('Gra z komputerem (kliknij: rozwałka we dwóch)')
      : four
        ? t('Mecz we czworo: 2 na 2, dwóch graczy w każdej drużynie (kliknij: gra z komputerem)')
        : two
          ? t('Mecz we dwóch: pad na pad albo telefon na telefon (kliknij: mecz we czworo)')
          : t('Gra z komputerem (kliknij: mecz we dwóch)');
    const playersHtml = this.isFortress || this.blind
      ? ''
      : `<button type="button" class="fortress-entry-btn draft-players-btn ${two ? 'is-two' : ''}" data-action="set-players" aria-pressed="${two}" title="${playersTitle}">${icon('pad')}<span>${four ? t('4 graczy') : two ? t('2 graczy') : t('1 gracz')}</span><span class="pad-only">${this._pad('back')}</span></button>`;
    const drawHtml = this.isFortress || this.mayhem || this.blind
      ? ''
      : `<button type="button" class="fortress-entry-btn draft-pens-btn ${pensOn ? 'is-on' : ''}" data-action="set-draw" data-value="${pensOn ? 'draw' : 'pens'}" aria-pressed="${pensOn}" title="${pensOn ? t('Remis rozstrzygną rzuty karne (kliknij: remis zostaje)') : t('Remis zostaje remisem (kliknij: rzuty karne)')}"><svg class="ico" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pensOn ? '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>' : '<path d="M5 10h10"/>'}</svg><span>${pensOn ? t('Remis: karne') : t('Remis: bez karnych')}</span></button>`;
    const weatherHtml = WEATHER_OPTIONS.map((w) => {
      const on = this.weatherChoice === w.key;
      return `
        <button
          type="button"
          class="pill-btn pill-btn-weather ${on ? 'is-active' : ''}"
          data-action="set-weather"
          data-value="${w.key}"
          aria-pressed="${on}"
          aria-label="${w.label}"
          title="${w.label}"
        ><svg class="ico" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WEATHER_ICONS[w.key]}</svg>${on ? `<span class="pill-weather-name">${w.label}</span>` : ''}</button>`;
    }).join('');

    const daytimeHtml = DAYTIME_CHOICES.map((d) => {
      const on = this.daytime === d.key;
      return `
        <button
          type="button"
          class="pill-btn pill-btn-weather ${on ? 'is-active' : ''}"
          data-action="set-daytime"
          data-value="${d.key}"
          aria-pressed="${on}"
          aria-label="${d.label}"
          title="${d.label}"
        ><svg class="ico" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DAYTIME_ICONS[d.key]}</svg>${on ? `<span class="pill-weather-name">${d.label}</span>` : ''}</button>`;
    }).join('');

    const pg = (btn) => `<span class="pad-only">${this._pad(btn)}</span>`;

    this.rootEl.innerHTML = `
      <header class="draft-topbar">
        ${
          !this.isFortress && this.onBackToMenu
            ? `<button type="button" class="draft-menu-back-btn" data-action="back-to-menu" title="${t('Wróć do menu głównego')}">${icon('back')}<span>Menu</span></button>`
            : ''
        }
        <div class="wordmark" aria-label="Hej Wisła GOOOL!">
          <span class="wordmark-crest">${WISLA_CREST_IMG}</span>
        </div>
        <h1 class="draft-heading">${this.isFortress ? t('Twierdza · mecz {n}/{total}', { n: this.fortress.matchNo, total: this.fortress.total }) : this.blind ? t('Blind futbol') : this.mayhem ? t('Rozwałka') : t('Wiślacki mecz')}</h1>

        <div class="draft-settings">
          ${
            this.isFortress || two
              ? '' // Twierdza: the series level is picked in its hub before match 1; two players: one level for both
              : `<div class="setting-group">
            <span class="setting-label" id="draft-lbl-level">${t('Poziom')}</span>
            <div class="pill-group" role="group" aria-labelledby="draft-lbl-level">${difficultyHtml}</div>
          </div>`
          }
          ${
            this.mayhem
              ? '' // ROZWAŁKA: 2 × 2 min, golden goal, always a drizzly night (main.js startMayhem)
              : `<div class="setting-group">
            <span class="setting-label" id="draft-lbl-half">${t('Połowa')}</span>
            <div class="pill-group" role="group" aria-labelledby="draft-lbl-half">${halfHtml}</div>
          </div>
          <div class="setting-group">
            <span class="setting-label" id="draft-lbl-weather">${t('Pogoda')}</span>
            <div class="pill-group" role="group" aria-labelledby="draft-lbl-weather">${weatherHtml}</div>
          </div>
          <div class="setting-group">
            <span class="setting-label" id="draft-lbl-daytime">${t('Pora')}</span>
            <div class="pill-group" role="group" aria-labelledby="draft-lbl-daytime">${daytimeHtml}</div>
          </div>`
          }
          <button
            type="button"
            class="draft-sound-btn ${this.muted ? 'is-muted' : ''}"
            data-action="toggle-mute"
            aria-pressed="${this.muted}"
            aria-label="${t('Dźwięk')}"
            title="${t('Głośność (M wycisza)')}"
          ><span class="draft-sound-ico">${icon(this.muted ? 'mute' : 'sound')}</span><kbd class="kc draft-sound-key">M</kbd></button>
          <span class="gamepad-pill hidden" data-role="draft-pad-pill" title="${t('Pad podłączony')}">
            ${icon('pad')}<span data-role="draft-pad-name">${escapeHtml(this.gamepadInfo.shortName || 'Pad')}</span>
          </span>
        </div>
      </header>

      <div class="draft-body">
        ${this._renderBench('red')}

        <section class="draft-roster-panel" aria-label="${this.blind ? t('Kadra blind futbolu') : t('Kadra Wisły Kraków')}">
          <div class="roster-toolbar">
            ${this.isFortress ? `<div class="team-switcher is-fortress"><span class="team-tab-btn is-active" data-team="red">${t('Skład Wisły')}</span></div>` : ''}
            <div class="team-switcher${this.isFortress ? ' hidden' : ''}" role="group" aria-label="${t('Dobierasz do drużyny')}">
              ${pg('lb')}
              <button
                type="button"
                class="team-tab-btn ${this.activeTeam === 'red' ? 'is-active' : ''}"
                data-action="select-team"
                data-team="red"
                aria-pressed="${this.activeTeam === 'red'}"
              >${t('Czerwoni')}</button>
              <button
                type="button"
                class="team-tab-btn ${this.activeTeam === 'blue' ? 'is-active' : ''}"
                data-action="select-team"
                data-team="blue"
                aria-pressed="${this.activeTeam === 'blue'}"
              >${t('Niebiescy')}</button>
              ${pg('rb')}
            </div>

            <div class="filter-chips" role="group" aria-label="${t('Pozycja')}">${filterButtonsHtml}</div>

            <div class="toolbar-actions">
              <button type="button" class="action-btn action-btn-auto" data-action="auto-squad" title="${t('Zbalansowane składy z podziałem na pozycje')}">
                ${icon('bolt')}<span>${t('Auto-skład')}</span>${pg('y')}
              </button>
              <button type="button" class="action-btn" data-action="random-squad">
                ${icon('shuffle')}<span>${t('Losuj')}</span>${pg('x')}
              </button>
              <button type="button" class="action-btn action-btn-clear" data-action="clear-squad">
                ${icon('clear')}<span>${t('Wyczyść')}</span>
              </button>
            </div>
          </div>

          <div class="roster-grid ${animRoster ? 'is-entering' : ''}">
            ${filteredRoster.map((p, i) => this._renderPlayerCard(p, i)).join('')}
          </div>
        </section>

        ${this._renderBench('blue')}
      </div>

      <footer class="draft-footer">
        <div class="draft-status-msg" data-role="draft-status" role="status" aria-live="polite"></div>
        <div class="draft-pad-hint hidden" data-role="draft-pad-hint">
          <span class="hint-item">${this._pad('dpad')}<span>${t('Wybór')}</span></span>
          <span class="hint-item">${this._pad('a')}<span>${t('Dodaj')}</span></span>
          <span class="hint-item">${this._pad('b')}<span>${t('Zdejmij ostatniego')}</span></span>
        </div>
        ${playersHtml}
        ${drawHtml}
        ${
          // (Twierdza Reymonta opens from the start menu only: no shortcut in Wiślacki mecz)
          this.isFortress
            ? `<button type="button" class="fortress-entry-btn" data-action="fortress-back">${icon('back')}<span>${t('Drabinka')}</span></button>`
            : ''
        }
        <button
          type="button"
          class="start-match-cta ${isReady ? 'is-ready' : ''} ${isReady && this._wasReady === false ? 'is-ready-pop' : ''}"
          data-action="start-match"
          ${isReady ? '' : 'disabled'}
        >
          <span>${this.isFortress ? t('Graj mecz') : this.mayhem ? t('Rozpocznij rozwałkę') : t('Rozpocznij mecz')}</span>${pg('start')}
        </button>
      </footer>
    `;

    // Attach graceful image fallback if a GK portrait fails to load
    this.rootEl.querySelectorAll('img[data-fallback]').forEach((img) => {
      img.addEventListener(
        'error',
        () => {
          const fb = img.dataset.fallback;
          if (fb && img.src !== new URL(fb, window.location.origin).href) {
            img.src = fb;
          }
        },
        { once: true }
      );
    });

    const newGrid = this.rootEl.querySelector('.roster-grid');
    if (newGrid) {
      newGrid.scrollTop = prevScrollTop;
    }
    const newBody = this.rootEl.querySelector('.draft-body');
    if (newBody) {
      newBody.scrollTop = prevBodyScrollTop;
    }

    this._updateFooterStatus();
    this._syncGamepadUi(false);
    this._mountLiveMinifigs();
    this._runRenderMotion(prevFilter, prevChipRect);
    this._wasReady = isReady;
    this._anim = { enter: false, roster: false, filled: null, picked: null };
  }

  _runRenderMotion(prevFilter, prevChipRect) {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // Filter underline slides from the previous chip to the new one
    const chip = this.rootEl.querySelector('.filter-chip.is-active');
    if (!reduce && chip && prevChipRect && prevFilter && prevFilter !== chip.dataset.filter) {
      const r = chip.getBoundingClientRect();
      const dx = prevChipRect.left - r.left;
      const sx = Math.max(0.2, (prevChipRect.width - 20) / Math.max(1, r.width - 20));
      try {
        chip.animate([{ transform: `translateX(${dx}px) scaleX(${sx})` }, { transform: 'none' }], {
          duration: 320,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          pseudoElement: '::after',
        });
      } catch {
        /* pseudo-element animation unsupported: the underline simply jumps */
      }
    }

    // Team average ticks to its new value
    this.rootEl.querySelectorAll('[data-avg-team]').forEach((el) => {
      const team = el.dataset.avgTeam;
      const to = Number(el.dataset.avg);
      const from = this._prevAvg[team];
      this._prevAvg[team] = to;
      if (reduce || from == null || from === to) return;
      const start = performance.now();
      const dur = 450;
      el.classList.add('is-ticking');
      const step = (now) => {
        if (!el.isConnected) return;
        const t = Math.min(1, (now - start) / dur);
        const e = 1 - Math.pow(1 - t, 3);
        el.textContent = String(Math.round(from + (to - from) * e));
        if (t < 1) requestAnimationFrame(step);
        else el.classList.remove('is-ticking');
      };
      requestAnimationFrame(step);
    });
    for (const team of ['red', 'blue']) {
      if (!this.rootEl.querySelector(`[data-avg-team="${team}"]`)) this._prevAvg[team] = null;
    }
  }

  // Live minifigs over the card photos and bench slots (src/ui/liveMinifig.js); a just-picked
  // player celebrates in his card and in his new slot. No WebGL / low-end: the photos stay.
  _clearLiveMinifigs() {
    if (this._liveMounts?.length) {
      for (const h of this._liveMounts) h?.destroy?.();
      this._liveMounts.length = 0;
    }
    getLiveMinifigs()?.purgeUnused?.();
  }

  _mountLiveMinifigs() {
    if (!getLiveMinifigs() || this.containerEl.classList.contains('hidden')) return;
    const mounts = [];
    const byKey = new Map(this.roster.map((p) => [getPlayerKey(p), p]));
    const picked = this._anim.picked;
    // Twierdza: against the club met in the black third kit, Wisła is already dressed in it here
    const redKit = (this.mode === 'fortress' && this.fortress?.club?.wislaKit) || '';
    const variantOf = (team) => (team === 'red' ? redKit : '');
    this.rootEl.querySelectorAll('.roster-grid .player-card').forEach((card) => {
      const player = byKey.get(card.dataset.playerKey);
      const img = card.querySelector('.player-card-img');
      if (!player || !img) return;
      const team = this._findAssignedInfo(card.dataset.playerKey)?.team || this.activeTeam;
      const lm = mountLiveMinifig(img, { player, team, isGK: isGoalkeeperPlayer(player), framing: 'full', kitVariant: variantOf(team) });
      if (lm) mounts.push(lm);
      if (picked && card.dataset.playerKey === picked) lm?.celebrate();
    });
    this.rootEl.querySelectorAll('.bench-slot.is-filled').forEach((slot) => {
      const team = slot.dataset.team === 'blue' ? 'blue' : 'red';
      const player = this.squads[team]?.[Number(slot.dataset.slot)];
      const img = slot.querySelector('img.slot-portrait');
      if (!player || !img) return;
      const lm = mountLiveMinifig(img, { player, team, isGK: isGoalkeeperPlayer(player), framing: 'bust', kitVariant: variantOf(team) });
      if (lm) mounts.push(lm);
      if (picked && getPlayerKey(player) === picked) lm?.celebrate();
    });
    this._liveMounts = mounts;
  }

  show() {
    this.containerEl.classList.remove('hidden');
    this._anim.enter = true;
    this._anim.roster = true;
    this.render();
  }

  hide() {
    this.containerEl.classList.add('hidden');
    this._clearLiveMinifigs();
  }

  dispose() {
    this._clearLiveMinifigs();
    if (this._noticeTimer) clearTimeout(this._noticeTimer);
    clearTimeout(this._enterTimer);
    this._preloaderObs?.disconnect();
    if (this.rootEl) {
      this.rootEl.removeEventListener('click', this._handleClick);
    }
    this.containerEl.innerHTML = '';
  }
}
