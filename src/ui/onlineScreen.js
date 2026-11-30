// OnlineScreen — Hub & Room Lobby UI for HEJ WISŁA GOOOL! Online (1v1):
//   - Nickname (persisted in localStorage)
//   - Quick Match 1v1 queue (matchmaking)
//   - Private Room by 4-char code + 1-click Copy Invite Link (?room=XXXX)
//   - Squad & Club selection: Wisła vs Wisła (home/away) OR Wisła vs any Twierdza club
//   - Host match settings (1/2/3 min half, weather, golden goal) + Ready countdown
import './online.css';
import { escapeHtml } from './playerHelpers.js';
import { CLUBS, getClub } from '../fortress/clubs.js';
import { pickAutoSquads } from '../game/constants.js';

const NICK_KEY = 'r22_online_nick';
const WEATHERS = [
  { id: 'clear', label: 'Pogodnie' },
  { id: 'rain', label: 'Deszcz' },
  { id: 'snow', label: 'Śnieg' },
  { id: 'mist', label: 'Mgła' },
];

export class OnlineScreen {
  constructor(parent, { roster = [], client, onBack = null } = {}) {
    this.parent = parent;
    this.roster = roster;
    this.client = client;
    this.onBack = onBack;

    this.visible = false;
    this.view = 'hub'; // 'hub' | 'lobby'
    this.queued = false;
    this.errorMsg = '';
    this.copied = false;
    this.countdownSec = 0;
    this.lobby = null;
    this.connected = false;
    this.onlinePlayers = 0;
    this.pingMs = null;

    let savedNick = '';
    try {
      savedNick = localStorage.getItem(NICK_KEY) || '';
    } catch {
      savedNick = '';
    }
    this.nick = savedNick || 'Kibic R22';
    this.joinCodeInput = '';

    this.el = document.createElement('div');
    this.el.id = 'online-layer';
    this.el.className = 'ol-layer hidden';
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', 'Gra Online 1v1');
    this.parent.appendChild(this.el);

    this._onClick = this._onClick.bind(this);
    this._onChange = this._onChange.bind(this);
    this._onInput = this._onInput.bind(this);
    this.el.addEventListener('click', this._onClick);
    this.el.addEventListener('change', this._onChange);
    this.el.addEventListener('input', this._onInput);
  }

  show({ autoJoinCode = null } = {}) {
    this.visible = true;
    this.errorMsg = '';
    this.el.classList.remove('hidden');
    this.render();
    this.client.connect().catch((err) => {
      this.setError(err?.message || 'Brak połączenia z serwerem online.');
    });
    if (autoJoinCode) {
      this.joinCodeInput = String(autoJoinCode).trim().toUpperCase().slice(0, 6);
      this.client.joinRoom(this.joinCodeInput, this.nick).catch((err) => {
        this.setError(err?.message || 'Nie udało się dołączyć do pokoju.');
      });
    }
  }

  hide() {
    this.visible = false;
    this.el.classList.add('hidden');
  }

  setConnection(connected) {
    this.connected = Boolean(connected);
    if (this.visible) this.render();
  }

  setMeta({ pingMs = this.pingMs, onlinePlayers = this.onlinePlayers } = {}) {
    this.pingMs = pingMs;
    this.onlinePlayers = onlinePlayers;
    if (this.visible) {
      const pill = this.el.querySelector('[data-ol-status]');
      if (pill) pill.innerHTML = this._statusHtml();
    }
  }

  setError(msg) {
    this.errorMsg = msg || '';
    if (this.visible) this.render();
  }

  setQueueStatus({ queued }) {
    this.queued = Boolean(queued);
    if (this.visible) this.render();
  }

  setLobby(lobby) {
    this.lobby = lobby;
    this.queued = false;
    this.errorMsg = '';
    this.view = lobby ? 'lobby' : 'hub';
    if (!lobby || lobby.status !== 'countdown') this.countdownSec = 0;
    if (this.visible) this.render();
  }

  setCountdown(sec) {
    this.countdownSec = sec || 0;
    if (this.visible) this.render();
  }

  _saveNick(v) {
    this.nick = String(v || '').slice(0, 18);
    try {
      localStorage.setItem(NICK_KEY, this.nick);
    } catch {
      /* ignore */
    }
  }

  _randomWislaSquad() {
    const picked = pickAutoSquads(this.roster, { randomize: true });
    return picked.red.slice(0, 6);
  }

  _inviteUrl(code) {
    const u = new URL(window.location.href);
    u.searchParams.set('room', code);
    return u.toString();
  }

  _statusHtml() {
    const dot = `<span class="ol-dot ${this.connected ? 'is-ok' : ''}"></span>`;
    if (!this.connected) return `${dot} Łączenie…`;
    const ping = this.pingMs != null ? ` · ${this.pingMs} ms` : '';
    return `${dot} Online: ${Math.max(1, this.onlinePlayers)}${ping}`;
  }

  async _onClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'back') {
      this.client.cancelQueue();
      this.client.leaveRoom();
      this.lobby = null;
      this.view = 'hub';
      this.queued = false;
      this.onBack?.();
      return;
    }

    if (action === 'quick') {
      this.errorMsg = '';
      try {
        await this.client.quickMatch(this.nick || 'Kibic R22');
      } catch (err) {
        this.setError(err?.message || 'Błąd połączenia.');
      }
      return;
    }

    if (action === 'cancel-queue') {
      this.client.cancelQueue();
      this.queued = false;
      this.render();
      return;
    }

    if (action === 'create') {
      this.errorMsg = '';
      try {
        await this.client.createRoom(this.nick || 'Kibic R22');
      } catch (err) {
        this.setError(err?.message || 'Błąd tworzenia pokoju.');
      }
      return;
    }

    if (action === 'join') {
      const code = this.joinCodeInput.trim().toUpperCase();
      if (code.length < 3) {
        this.setError('Wpisz 4-znakowy kod pokoju.');
        return;
      }
      this.errorMsg = '';
      try {
        await this.client.joinRoom(code, this.nick || 'Kibic R22');
      } catch (err) {
        this.setError(err?.message || 'Nie udało się dołączyć.');
      }
      return;
    }

    if (action === 'copy-link' && this.lobby?.code) {
      const link = this._inviteUrl(this.lobby.code);
      try {
        await navigator.clipboard.writeText(link);
        this.copied = true;
        this.render();
        setTimeout(() => {
          this.copied = false;
          if (this.visible) this.render();
        }, 2000);
      } catch {
        this.setError(`Link do pokoju: ${link}`);
      }
      return;
    }

    if (action === 'leave-room') {
      this.client.leaveRoom();
      this.lobby = null;
      this.view = 'hub';
      this.countdownSec = 0;
      this.render();
      return;
    }

    if (action === 'toggle-ready' && this.lobby) {
      const me = this.lobby[this.client.team];
      this.client.updateLobby({ ready: !me?.ready });
      return;
    }

    if (action === 'shuffle-squad' && this.lobby) {
      const squad = this._randomWislaSquad();
      this.client.updateLobby({ squad, ...(this.client.team === 'blue' ? { blueClubId: null } : {}), ready: false });
      return;
    }

    if (action === 'set-half' && this.client.team === 'red') {
      this.client.updateLobby({ halfDurationSec: Number(btn.dataset.val) || 120, ready: false });
      return;
    }

    if (action === 'set-weather' && this.client.team === 'red') {
      this.client.updateLobby({ weather: btn.dataset.val || 'clear', ready: false });
      return;
    }

    if (action === 'toggle-gg' && this.client.team === 'red') {
      this.client.updateLobby({ goldenGoal: !this.lobby?.settings?.goldenGoal, ready: false });
      return;
    }
  }

  _onInput(e) {
    const t = e.target;
    if (t.dataset.field === 'nick') {
      this._saveNick(t.value);
    } else if (t.dataset.field === 'join-code') {
      this.joinCodeInput = t.value.toUpperCase().slice(0, 6);
    }
  }

  _onChange(e) {
    const t = e.target;
    if (t.dataset.field === 'blue-club' && this.client.team === 'blue') {
      const clubId = t.value || null;
      if (!clubId) {
        const squad = this._randomWislaSquad();
        this.client.updateLobby({ blueClubId: null, squad, ready: false });
      } else {
        const club = getClub(clubId);
        if (club) {
          this.client.updateLobby({ blueClubId: club.id, squad: club.squad.slice(0, 6), ready: false });
        }
      }
    }
  }

  render() {
    if (!this.visible) return;
    const errHtml = this.errorMsg ? `<div class="ol-error">${escapeHtml(this.errorMsg)}</div>` : '';

    this.el.innerHTML = `
      <div class="ol-topbar">
        <div class="ol-brand">
          <button type="button" class="ol-btn is-sm" data-action="back">← Menu</button>
          <div class="ol-title">GRA <span>ONLINE</span> 1v1</div>
        </div>
        <div class="ol-top-actions">
          <div class="ol-status-pill" data-ol-status>${this._statusHtml()}</div>
        </div>
      </div>
      <div class="ol-body">
        ${errHtml}
        ${this.view === 'lobby' && this.lobby ? this._renderLobby() : this._renderHub()}
      </div>
    `;
  }

  _renderHub() {
    return `
      <div class="ol-nick-row">
        <label for="ol-nick-inp">Twój nick</label>
        <input id="ol-nick-inp" class="ol-input" data-field="nick" maxlength="18" value="${escapeHtml(this.nick)}" placeholder="Kibic R22" />
      </div>
      <div class="ol-hub-grid">
        <div class="ol-card">
          <h3>Szybki mecz 1v1</h3>
          <p>Dołącz do kolejki — serwer automatycznie połączy Cię z pierwszym wolnym rywalem. Pełne Super Moce PvP włączone!</p>
          ${
            this.queued
              ? `<button type="button" class="ol-btn" data-action="cancel-queue">Szukam rywala… (Anuluj)</button>`
              : `<button type="button" class="ol-btn is-primary" data-action="quick">Szukaj rywala</button>`
          }
        </div>
        <div class="ol-card">
          <h3>Stwórz pokój</h3>
          <p>Załóż prywatny pokój z 4-znakowym kodem i wyślij link znajomemu. Ty wybierasz długość meczu i pogodę.</p>
          <button type="button" class="ol-btn is-cyan" data-action="create">Stwórz pokój</button>
        </div>
        <div class="ol-card">
          <h3>Dołącz kodem</h3>
          <p>Masz kod od znajomego? Wpisz go poniżej i wybierz Wisłę wyjazdową albo dowolny klub z Twierdzy Reymonta.</p>
          <div class="ol-join-row">
            <input class="ol-input is-code" data-field="join-code" maxlength="6" value="${escapeHtml(this.joinCodeInput)}" placeholder="R22K" />
            <button type="button" class="ol-btn is-cyan" data-action="join">Wejdź</button>
          </div>
        </div>
      </div>
    `;
  }

  _renderSquad(squad = []) {
    const slots = ['BR', 'OBR', 'OBR', 'POM', 'POM', 'NAP'];
    return `
      <div class="ol-squad-list">
        ${squad
          .slice(0, 6)
          .map(
            (p, idx) => `
          <div class="ol-squad-item">
            <div><span>${slots[idx] || ''}</span>${escapeHtml(p?.surname || p?.display || 'Zawodnik')}</div>
            <div class="ol-squad-ovr">${p?.rating ?? 80}</div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  _renderLobby() {
    const l = this.lobby;
    const myTeam = this.client.team;
    const me = l[myTeam];
    const isHost = myTeam === 'red';
    const clubId = l.settings?.blueClubId || '';
    const blueClub = clubId ? getClub(clubId) : null;
    const blueLabel = blueClub ? blueClub.name : 'Wisła Niebiescy (wyjazdowe)';

    const clubOptions = [
      `<option value="" ${!clubId ? 'selected' : ''}>Wisła Niebiescy (wyjazdowe)</option>`,
      ...CLUBS.map(
        (c) => `<option value="${escapeHtml(c.id)}" ${clubId === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (Twierdza)</option>`
      ),
    ].join('');

    return `
      <div class="ol-room-header">
        <div class="ol-code-wrap">
          <span style="font-size:12px;font-weight:800;color:#9cb4dc;text-transform:uppercase">Kod pokoju</span>
          <span class="ol-code-badge">${escapeHtml(l.code)}</span>
          <button type="button" class="ol-btn is-sm is-cyan" data-action="copy-link">
            ${this.copied ? 'Skopiowano link!' : 'Kopiuj link'}
          </button>
        </div>
        <button type="button" class="ol-btn is-sm" data-action="leave-room">Opuść pokój</button>
      </div>

      <div class="ol-teams-grid">
        <div class="ol-team-card is-red">
          <div class="ol-team-head">
            <div class="ol-team-name">Czerwoni · ${escapeHtml(l.red?.name || 'Oczekiwanie…')} ${myTeam === 'red' ? '(Ty)' : ''}</div>
            <div class="ol-ready-tag ${l.red?.ready ? 'is-on' : ''}">${l.red?.ready ? 'Gotowy' : 'Wybiera'}</div>
          </div>
          <div style="font-size:12px;color:#a9bee3;font-weight:700">Wisła Kraków (domowe)</div>
          ${l.red ? this._renderSquad(l.red.squad) : '<p style="color:#8da4cc">Czekam na gospodarza…</p>'}
          ${
            myTeam === 'red'
              ? `<div><button type="button" class="ol-btn is-sm" data-action="shuffle-squad">Losuj skład Wisły</button></div>`
              : ''
          }
        </div>

        <div class="ol-team-card is-blue">
          <div class="ol-team-head">
            <div class="ol-team-name">Niebiescy · ${escapeHtml(l.blue?.name || 'Czekam na rywala…')} ${myTeam === 'blue' ? '(Ty)' : ''}</div>
            <div class="ol-ready-tag ${l.blue?.ready ? 'is-on' : ''}">${l.blue ? (l.blue.ready ? 'Gotowy' : 'Wybiera') : 'Wolne'}</div>
          </div>
          ${
            myTeam === 'blue'
              ? `<select class="ol-select" data-field="blue-club">${clubOptions}</select>`
              : `<div style="font-size:12px;color:#a9bee3;font-weight:700">${escapeHtml(blueLabel)}</div>`
          }
          ${l.blue ? this._renderSquad(l.blue.squad) : '<p style="color:#8da4cc">Wyślij kod lub link znajomemu, aby dołączył do meczu.</p>'}
          ${
            myTeam === 'blue' && !clubId
              ? `<div><button type="button" class="ol-btn is-sm" data-action="shuffle-squad">Losuj skład Wisły</button></div>`
              : ''
          }
        </div>
      </div>

      <div class="ol-settings-bar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span style="font-size:11px;font-weight:800;color:#9cb4dc;text-transform:uppercase">Połowa:</span>
          <div class="ol-seg">
            ${[60, 120, 180]
              .map(
                (sec) =>
                  `<button type="button" ${!isHost ? 'disabled' : ''} data-action="set-half" data-val="${sec}" class="${l.settings?.halfDurationSec === sec ? 'is-on' : ''}">${sec / 60} min</button>`
              )
              .join('')}
          </div>
          <span style="font-size:11px;font-weight:800;color:#9cb4dc;text-transform:uppercase;margin-left:8px">Pogoda:</span>
          <div class="ol-seg">
            ${WEATHERS.map(
              (w) =>
                `<button type="button" ${!isHost ? 'disabled' : ''} data-action="set-weather" data-val="${w.id}" class="${l.settings?.weather === w.id ? 'is-on' : ''}">${w.label}</button>`
            ).join('')}
          </div>
        </div>
        <button type="button" ${!isHost ? 'disabled' : ''} class="ol-btn is-sm ${l.settings?.goldenGoal ? 'is-cyan' : ''}" data-action="toggle-gg">
          Złota bramka: ${l.settings?.goldenGoal ? 'TAK' : 'NIE'}
        </button>
      </div>

      <div class="ol-footer-bar">
        <div class="ol-countdown">
          ${this.countdownSec > 0 ? `Mecz startuje za ${this.countdownSec}…` : l.red && l.blue ? 'Obaj gracze w pokoju — kliknij Gotowy!' : 'Oczekiwanie na drugiego gracza…'}
        </div>
        <button type="button" class="ol-btn ${me?.ready ? 'is-ready' : 'is-primary'}" data-action="toggle-ready" ${!(l.red && l.blue) ? 'disabled' : ''}>
          ${me?.ready ? '✓ Gotowy (Anuluj)' : 'Gotowy do gry'}
        </button>
      </div>
    `;
  }

  dispose() {
    this.el.removeEventListener('click', this._onClick);
    this.el.removeEventListener('change', this._onChange);
    this.el.removeEventListener('input', this._onInput);
    this.el.remove();
  }
}
