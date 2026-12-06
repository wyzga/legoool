// Twierdza Reymonta screens: the series ladder (17 tiles in the drawn order, current match, results,
// record) with the next opponent, the "fortress fell" state and the 17/17 triumph (fireworks + confetti).
import './fortress.css';
import { WISLA_CREST_IMG, escapeHtml, icon, padGlyph } from '../ui/playerHelpers.js';
import { getLiveMinifigs, mountLiveMinifig } from '../ui/liveMinifig.js';
import { CLUBS, getClub, strengthLabel } from './clubs.js';
import { FORTRESS_LENGTH } from './fortressRun.js';
import { t, isEn } from '../i18n.js';

// series difficulty, picked in the hub before match 1 and kept to the end of the series
const LEVELS = [
  { key: 'easy', label: () => t('Łatwy'), note: () => t('Rywale wolniej reagują i rzadziej strzelają. Na spokojny start.') },
  { key: 'normal', label: () => t('Normalny'), note: () => t('Słabsze kluby grają łagodniej, a z każdym meczem rywale są groźniejsi.') },
  { key: 'hard', label: () => t('Trudny'), note: () => t('Od pierwszego meczu rywale grają ostro, a pod koniec serii bez litości.') },
];
const levelOf = (key) => LEVELS.find((l) => l.key === key) || LEVELS[1];

function clubStar(club) {
  if (!club?.squad?.length) return null;
  const outfield = club.squad.slice(1);
  if (!outfield.length) return club.squad[0];
  return outfield.reduce((a, p) => (p.ovr > a.ovr ? p : a), outfield[0]);
}

const crestImg = (club, cls = '') =>
  `<img class="fx-crest ${cls}" src="${club.crestUrl}" alt="" width="100" height="120" decoding="async" />`;

const strengthDots = (s) =>
  `<span class="fx-dots" aria-label="${t('Siła {s} z 5', { s })}">${[1, 2, 3, 4, 5]
    .map((i) => `<i class="${i <= s ? 'is-on' : ''}"></i>`)
    .join('')}</span>`;

const resultText = (r) => `${r.red}:${r.blue}`;

/** Kit swatch (shirt silhouette in the match kit) for the next-opponent card. */
function kitSwatch(kit) {
  const id = `ks${kit.id.replace(/[^a-z0-9]/gi, '')}`;
  const p2 = kit.pattern2;
  let pattern = '';
  switch (kit.pattern) {
    case 'stripes':
      pattern = [12, 28, 44].map((x) => `<rect x="${x}" y="0" width="8" height="64" fill="${p2}"/>`).join('');
      break;
    case 'pinstripes':
      pattern = [10, 18, 26, 34, 42, 50].map((x) => `<rect x="${x}" y="0" width="1.6" height="64" fill="${p2}"/>`).join('');
      break;
    case 'hoops':
      pattern = [14, 30, 46].map((y) => `<rect x="0" y="${y}" width="64" height="8" fill="${p2}"/>`).join('');
      break;
    case 'halves':
      pattern = `<rect x="32" y="0" width="32" height="64" fill="${p2}"/>`;
      break;
    case 'sash':
      pattern = `<polygon points="44,0 56,0 20,64 8,64" fill="${p2}"/>`;
      break;
    case 'band':
      pattern = `<rect x="0" y="22" width="64" height="8" fill="${p2}"/>${kit.pattern3 ? `<rect x="0" y="20" width="64" height="2" fill="${kit.pattern3}"/><rect x="0" y="30" width="64" height="2" fill="${kit.pattern3}"/>` : ''}`;
      break;
    case 'vstripe':
      pattern = `<rect x="27" y="0" width="10" height="64" fill="${p2}"/>`;
      break;
    default:
      break;
  }
  const sleeve = kit.sleeve || kit.jersey;
  return `<svg class="fx-kit" viewBox="0 0 64 64" aria-hidden="true">
    <defs><clipPath id="${id}"><path d="M20 6 L26 4 Q32 9 38 4 L44 6 L58 14 L54 26 L48 23 L48 60 L16 60 L16 23 L10 26 L6 14 Z"/></clipPath></defs>
    <g clip-path="url(#${id})"><rect width="64" height="64" fill="${kit.jersey}"/>${pattern}
      <path d="M6 14 L20 6 L16 23 L10 26 Z" fill="${sleeve}"/><path d="M58 14 L44 6 L48 23 L54 26 Z" fill="${sleeve}"/>
    </g>
    <path d="M20 6 L26 4 Q32 9 38 4 L44 6 L58 14 L54 26 L48 23 L48 60 L16 60 L16 23 L10 26 L6 14 Z" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="1.2"/>
    <path d="M26 4 Q32 9 38 4" fill="none" stroke="${kit.trim}" stroke-width="2.4"/>
  </svg>`;
}

export class FortressScreen {
  /**
   * @param {HTMLElement} parent  element to mount into (#ui-root)
   * @param {object} o
   * @param {import('./fortressRun.js').FortressRun} o.run
   */
  constructor(parent, { run, onPlay, onEditSquad, onExit, onRetry, onAbandon, onToggleMute, muted = false, getSettings = null }) {
    this.run = run;
    this.onPlay = onPlay;
    this.onEditSquad = onEditSquad;
    this.onExit = onExit;
    this.onRetry = onRetry;
    this.onAbandon = onAbandon;
    this.onToggleMute = onToggleMute;
    this.getSettings = getSettings;
    this.muted = Boolean(muted);
    this.view = 'hub';
    this.visible = false;
    this.confirmAbandon = false;
    this.padIndex = 0;
    this.isPlayStation = false;
    this.highlight = null; // { index, kind: 'win' | 'loss' } for the tile animation after a match

    this.el = document.createElement('div');
    this.el.id = 'fortress-layer';
    this.el.className = 'fx-layer hidden';
    this.el.addEventListener('click', (e) => this._onClick(e));
    parent.appendChild(this.el);

    this.fw = null; // triumph fireworks
    this._starMounts = [];
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    const ico = this.el.querySelector('.fx-sound-ico');
    if (ico) ico.innerHTML = icon(this.muted ? 'mute' : 'sound');
  }

  setGamepadStatus(info) {
    this.isPlayStation = Boolean(info?.isPlayStation);
    this.el.classList.toggle('has-pad', Boolean(info?.connected));
    if (this.visible) this.render();
  }

  show(view = 'hub', opts = {}) {
    this.view = view;
    this.visible = true;
    this.confirmAbandon = false;
    this.highlight = opts.highlight || null;
    this.padIndex = 0;
    this.el.classList.remove('hidden');
    this.render();
  }

  hide() {
    this.visible = false;
    this.el.classList.add('hidden');
    this._clearTileStars();
    this._stopFireworks();
  }

  _clearTileStars() {
    for (const h of this._starMounts) h?.destroy?.();
    this._starMounts.length = 0;
    getLiveMinifigs()?.purgeUnused?.();
  }

  _mountTileStars() {
    this._clearTileStars();
    if (!getLiveMinifigs()) return;
    const isMobile =
      typeof navigator !== 'undefined' &&
      (navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));
    this.el.querySelectorAll('.fx-tile-stage[data-club-id]').forEach((stageEl) => {
      const club = getClub(stageEl.dataset.clubId);
      const star = clubStar(club);
      if (!star) return;
      const handle = mountLiveMinifig(stageEl, {
        player: star,
        team: 'blue',
        isGK: false,
        framing: 'full',
        idleFps: isMobile ? 3 : 8,
        fps: isMobile ? 14 : 24,
        clickable: true,
        label: `${star.display} (${club.name})`,
      });
      if (handle) this._starMounts.push(handle);
    });
  }

  _onClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    btn.blur?.();
    const a = btn.dataset.action;
    if (a === 'play') this.onPlay?.();
    else if (a === 'level') this._pickLevel(btn.dataset.value);
    else if (a === 'squad') this.onEditSquad?.();
    else if (a === 'exit') this.onExit?.();
    else if (a === 'retry') this.onRetry?.();
    else if (a === 'mute') this.onToggleMute?.();
    else if (a === 'triumph') this.show('triumph');
    else if (a === 'hub') this.show('hub');
    else if (a === 'abandon') {
      if (!this.confirmAbandon) {
        this.confirmAbandon = true;
        this.render();
        return;
      }
      this.confirmAbandon = false;
      this.onAbandon?.();
    } else if (a === 'abandon-cancel') {
      this.confirmAbandon = false;
      this.render();
    }
  }

  /** Level button: only before match 1. Updated in place (re-rendering would remount the ladder's minifigs). */
  _pickLevel(key) {
    if (!this.run.setLevel(key)) return;
    const lvl = levelOf(this.run.level);
    this.el.querySelectorAll('.fx-level [data-action="level"]').forEach((b) => {
      const on = b.dataset.value === lvl.key;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const note = this.el.querySelector('.fx-level-note');
    if (note) note.textContent = lvl.note();
    const lv = this.el.querySelector('.fx-rules-level');
    if (lv) lv.textContent = lvl.label();
  }

  // Pad: left / right / up / down walk the buttons (Graj mecz first, the level buttons after the rest), A clicks, B goes back
  handleGamepadNav(nav) {
    if (!nav || !this.visible) return;
    const btns = Array.from(this.el.querySelectorAll('.fx-actions [data-action], .fx-tri-actions [data-action]')).concat(
      Array.from(this.el.querySelectorAll('.fx-level [data-action]'))
    );
    if (!btns.length) return;
    if (nav.dx || nav.dy) {
      const step = Math.sign(nav.dx || nav.dy);
      this.padIndex = (this.padIndex + step + btns.length) % btns.length;
    } else if (nav.confirm || nav.start) {
      (btns[this.padIndex] || btns[0]).click();
      return;
    } else if (nav.cancel) {
      if (this.confirmAbandon) {
        this.confirmAbandon = false;
        this.render();
      } else if (this.view === 'triumph') this.show('hub');
      else this.onExit?.();
      return;
    }
    btns.forEach((b, i) => b.classList.toggle('is-pad-focus', i === this.padIndex));
  }

  render() {
    if (!this.visible) return;
    if (this.view === 'triumph') this._renderTriumph();
    else this._renderHub();
  }

  // -------------------------------------------------------------------------------------------
  // Hub: ladder + next opponent
  // -------------------------------------------------------------------------------------------
  _renderHub() {
    this._stopFireworks();
    const run = this.run.ensureRun();
    const results = run.results;
    const idx = results.length;
    const status = run.status;
    const club = this.run.currentClub();
    const lastClub = results.length ? getClub(results[results.length - 1].clubId) : null;
    const lost = status === 'lost';
    const won = status === 'won';
    const pad = (b) => `<span class="fx-pad">${padGlyph(b, this.isPlayStation)}</span>`;
    const settings = this.getSettings?.() || {};

    const tiles = run.order
      .map((id, i) => {
        const c = getClub(id);
        const r = results[i];
        const star = clubStar(c);
        let cls = 'is-upcoming';
        let st = strengthDots(c.strength);
        if (r) {
          cls = r.win ? 'is-won' : 'is-lost';
          st = `<span class="fx-tile-score">${resultText(r)}</span>${r.forfeit ? `<span class="fx-tile-et fx-tile-wo" title="${t('Mecz przerwany: liczy się jako porażka')}">${r.walkover ? t('wo.') : t('przerw.')}</span>` : r.pens ? `<span class="fx-tile-et" title="${t('Rzuty karne {score}', { score: `${r.pens.red}:${r.pens.blue}` })}">${t('k. {score}', { score: `${r.pens.red}:${r.pens.blue}` })}</span>` : r.extraTime ? `<span class="fx-tile-et" title="${t('Złota bramka w dogrywce')}">${t('dogr.')}</span>` : ''}`;
        } else if (i === idx && !lost && !won) {
          cls = 'is-current';
          st = `<span class="fx-tile-now">${t('Teraz')}</span>`;
        }
        if (lost && !r) cls += ' is-void';
        const hl = this.highlight && this.highlight.index === i ? ` is-just-${this.highlight.kind}` : '';
        return `<li class="fx-tile ${cls}${hl}" style="--i:${i};--club:${c.ui.color}">
          <span class="fx-tile-no">${String(i + 1).padStart(2, '0')}</span>
          ${crestImg(c, 'fx-tile-crest')}
          <div class="fx-tile-stage" data-club-id="${c.id}" title="${escapeHtml(star ? t('{name} · ocena {ovr}', { name: star.display, ovr: star.ovr }) : c.name)}">
            <span class="fx-tile-fallback" aria-hidden="true">${kitSwatch(c.matchKit)}</span>
          </div>
          <span class="fx-tile-name"><b>${escapeHtml(c.short)}</b><i>${escapeHtml(c.city)}</i></span>
          <span class="fx-tile-status">${st}</span>
        </li>`;
      })
      .join('');

    const wins = this.run.wins;
    const best = this.run.best;
    const chips = `
      <span class="fx-chip"><i>${t('Mecz')}</i><b>${Math.min(FORTRESS_LENGTH, won ? FORTRESS_LENGTH : lost ? idx : idx + 1)}</b><em>/ ${FORTRESS_LENGTH}</em></span>
      <span class="fx-chip"><i>${t('Seria')}</i><b>${wins}</b></span>
      <span class="fx-chip fx-chip-best"><i>${t('Rekord')}</i><b>${best}</b></span>`;

    let side = '';
    if (lost) {
      const r = results[results.length - 1];
      // an abandoned match (pause menu / page refreshed or closed mid-match) explains itself
      const forfeitNote = r.forfeit
        ? `<p class="fx-forfeit-note">${icon('warn')}<span>${
            r.forfeit === 'reload'
              ? t('Strona została odświeżona lub zamknięta w trakcie meczu.')
              : t('Mecz przerwano z menu pauzy.')
          } ${t('Przerwany mecz liczy się jak porażka:')} ${r.walkover ? t('walkower 0:3') : t('wynik z chwili przerwania ({score})', { score: `${r.red}:${r.blue}` })}.</span></p>`
        : '';
      side = `
        <aside class="fx-next fx-next-lost">
          <span class="fx-next-kicker">${r.forfeit ? t('Mecz przerwany') : t('Koniec podejścia')}</span>
          <h2 class="fx-fell">${t('Twierdza padła')}</h2>
          <p class="fx-fell-sub">${t('w meczu {n}/{total} z {club}', { n: results.length, total: FORTRESS_LENGTH, club: escapeHtml(lastClub?.name || '') })}</p>
          <div class="fx-fell-score">${lastClub ? crestImg(lastClub, 'fx-fell-crest') : ''}<span>Wisła ${r.red}:${r.blue} ${escapeHtml(lastClub?.short || '')}${r.walkover ? ` (${t('wo.')})` : ''}</span></div>
          ${forfeitNote}
          <p class="fx-fell-meta">${t('Seria zwycięstw:')} <b>${wins}</b> · ${t('Rekord:')} <b>${best}</b></p>
          <div class="fx-actions">
            <button type="button" class="fx-btn fx-btn-primary" data-action="retry">${icon('rematch')}<span>${t('Spróbuj ponownie')}</span>${pad('a')}</button>
            <button type="button" class="fx-btn" data-action="exit">${icon('back')}<span>${t('Menu')}</span></button>
          </div>
        </aside>`;
    } else if (won) {
      side = `
        <aside class="fx-next fx-next-won">
          <span class="fx-next-kicker">${FORTRESS_LENGTH} / ${FORTRESS_LENGTH}</span>
          <h2 class="fx-fell">${t('Niezdobyta!')}</h2>
          <p class="fx-fell-sub">${t('Wszystkie mecze przy Reymonta wygrane.')}</p>
          <div class="fx-actions">
            <button type="button" class="fx-btn fx-btn-primary" data-action="triumph">${icon('trophy')}<span>${t('Triumf')}</span>${pad('a')}</button>
            <button type="button" class="fx-btn" data-action="retry">${icon('rematch')}<span>${t('Nowa seria')}</span></button>
            <button type="button" class="fx-btn" data-action="exit">${icon('back')}<span>${t('Menu')}</span></button>
          </div>
        </aside>`;
    } else if (club) {
      const kit = club.matchKit;
      const star = club.squad.slice(1).reduce((a, p) => (p.ovr > a.ovr ? p : a), club.squad[1]);
      const lvl = levelOf(this.run.level);
      const levelPicker = this.run.levelOpen
        ? `<div class="fx-level" role="group" aria-labelledby="fx-level-lbl">
            <span class="fx-level-lbl" id="fx-level-lbl">${t('Poziom trudności serii')}<em>${t('wybierasz przed pierwszym meczem')}</em></span>
            <div class="fx-level-btns">${LEVELS.map(
              (l) =>
                `<button type="button" class="fx-btn fx-level-btn fx-level-${l.key}${l.key === lvl.key ? ' is-active' : ''}" data-action="level" data-value="${l.key}" aria-pressed="${l.key === lvl.key}">${l.label()}</button>`
            ).join('')}</div>
            <p class="fx-level-note">${lvl.note()}</p>
          </div>`
        : '';
      const abandon = this.confirmAbandon
        ? `<div class="fx-confirm" role="alert"><span>${t('Porzucić serię? Wyniki tego podejścia przepadną.')}</span>
             <button type="button" class="fx-btn fx-btn-danger" data-action="abandon">${t('Porzuć')}</button>
             <button type="button" class="fx-btn" data-action="abandon-cancel">${t('Anuluj')}</button></div>`
        : '';
      side = `
        <aside class="fx-next" style="--club:${club.ui.color};--club-ink:${club.ui.ink}">
          <span class="fx-next-kicker">${t('Mecz {n} / {total} · ul. Reymonta 22', { n: idx + 1, total: FORTRESS_LENGTH })}</span>
          <div class="fx-next-head">
            ${crestImg(club, 'fx-next-crest')}
            <div class="fx-next-names">
              <span class="fx-next-vs">${t('Wisła Kraków podejmuje')}</span>
              <h2 class="fx-next-name">${escapeHtml(club.name)}</h2>
              <span class="fx-next-strength">${strengthDots(club.strength)}<em>${escapeHtml(strengthLabel(club.strength))}</em></span>
            </div>
          </div>
          <dl class="fx-next-facts">
            <div><dt>${t('Strój')}</dt><dd>${kitSwatch(kit)}<span>${club.homeClashes ? t('wyjazdowy') : t('domowy')}</span></dd></div>
            <div><dt>${t('Średnia')}</dt><dd><b>${club.avgOvr}</b></dd></div>
            <div class="fx-fact-star"><dt>${t('Gwiazda · {ovr}', { ovr: star.ovr })}</dt><dd><b>${escapeHtml(star.surname)}</b></dd></div>
          </dl>
          ${levelPicker}
          <p class="fx-rules">${t('Remis po 90 minutach: dogrywka ze złotą bramką (15 min), a jeśli dalej remis, rzuty karne.')} ${t('Połowa: {half} · Poziom: {level}', { half: escapeHtml(settings.halfLabel || ''), level: `<b class="fx-rules-level">${escapeHtml(lvl.label())}</b>` })}</p>
          ${abandon}
          <div class="fx-actions">
            <button type="button" class="fx-btn fx-btn-primary fx-btn-play" data-action="play">${icon('play')}<span>${t('Graj mecz')}</span>${pad('a')}</button>
            <button type="button" class="fx-btn" data-action="squad">${icon('shirt')}<span>${t('Skład Wisły')}</span></button>
            ${this.confirmAbandon ? '' : `<button type="button" class="fx-btn fx-btn-quiet" data-action="abandon">${icon('clear')}<span>${t('Porzuć serię')}</span></button>`}
          </div>
        </aside>`;
    }

    this.el.innerHTML = `
      <div class="fx-shell fx-hub ${lost ? 'is-lost' : ''} ${won ? 'is-won' : ''}">
        <header class="fx-top">
          <span class="fx-top-crest">${WISLA_CREST_IMG}</span>
          <div class="fx-title">
            <span class="fx-kicker">${t('Wyzwanie · 17 meczów u siebie')}</span>
            <h1 class="fx-h1">${t('Twierdza Reymonta')}</h1>
          </div>
          <div class="fx-chips">${chips}</div>
          <button type="button" class="fx-icon-btn" data-action="mute" aria-label="${t('Dźwięk')}" title="${t('Wycisz / włącz dźwięk (M)')}"><span class="fx-sound-ico">${icon(this.muted ? 'mute' : 'sound')}</span></button>
          <button type="button" class="fx-btn fx-btn-exit" data-action="exit">${icon('back')}<span>${t('Menu główne')}</span></button>
        </header>
        <div class="fx-body">
          <section class="fx-ladder" aria-label="${t('Kolejność meczów')}">
            <ol class="fx-tiles">${tiles}</ol>
            <p class="fx-legend">${t('Kolejność wylosowana dla tego podejścia. Jedna porażka kończy serię.')}</p>
          </section>
          ${side}
        </div>
      </div>`;
    this._mountTileStars();
    this.handleGamepadNav({});
  }

  // -------------------------------------------------------------------------------------------
  // Triumph: 17 / 17
  // -------------------------------------------------------------------------------------------
  _renderTriumph() {
    this._clearTileStars();
    const tot = this.run.totals();
    const top = tot.top;
    const pad = (b) => `<span class="fx-pad">${padGlyph(b, this.isPlayStation)}</span>`;
    const crestRow = (this.run.run?.order || CLUBS.map((c) => c.id))
      .map((id, i) => {
        const c = getClub(id);
        return `<span class="fx-tri-crest" style="--i:${i}" title="${escapeHtml(c.name)}">${crestImg(c)}</span>`;
      })
      .join('');
    this.el.innerHTML = `
      <div class="fx-shell fx-triumph">
        <canvas class="fx-fireworks" aria-hidden="true"></canvas>
        <div class="fx-tri-card" role="dialog" aria-label="${t('Twierdza Reymonta niezdobyta')}">
          <span class="fx-tri-crest-main">${WISLA_CREST_IMG}</span>
          <span class="fx-kicker">${t('{wins} / {total} zwycięstw przy Reymonta', { wins: tot.wins, total: FORTRESS_LENGTH })}</span>
          <h1 class="fx-tri-title">${t('Twierdza Reymonta')}<br /><em>${t('niezdobyta!')}</em></h1>
          <div class="fx-tri-crests">${crestRow}</div>
          <dl class="fx-tri-stats">
            <div><dt>${t('Bramki')}</dt><dd>${tot.gf}<span>:</span>${tot.ga}</dd></div>
            <div><dt>${t('xG łącznie')}</dt><dd>${tot.xgFor.toFixed(1)}<span>:</span>${tot.xgAgainst.toFixed(1)}</dd></div>
            <div><dt>${t('Po dogrywce')}</dt><dd>${tot.extraTime}</dd></div>
            <div class="fx-tri-top"><dt>${t('Najlepszy strzelec')}</dt><dd>${top ? `${escapeHtml(top.name)}<span class="fx-tri-goals">${top.goals} ${isEn ? (top.goals === 1 ? 'goal' : 'goals') : top.goals === 1 ? 'gol' : top.goals < 5 ? 'gole' : 'goli'}</span>` : '—'}</dd></div>
          </dl>
          <div class="fx-tri-actions">
            <button type="button" class="fx-btn fx-btn-primary" data-action="retry">${icon('rematch')}<span>${t('Nowa seria')}</span>${pad('a')}</button>
            <button type="button" class="fx-btn" data-action="exit">${icon('back')}<span>${t('Menu')}</span></button>
          </div>
        </div>
      </div>`;
    this._startFireworks(this.el.querySelector('.fx-fireworks'));
    this.handleGamepadNav({});
  }

  // Fireworks + confetti on a 2D canvas (stops when hidden; reduced motion: confetti only, no bursts)
  _startFireworks(canvas) {
    this._stopFireworks();
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const COLORS = ['#c8102e', '#ffffff', '#0b48b8', '#f5b833', '#ff6b7e', '#8fb4ff'];
    const parts = [];
    const confetti = [];
    let w = 0;
    let h = 0;
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    for (let i = 0; i < (reduce ? 60 : 160); i++) {
      confetti.push({
        x: Math.random() * w,
        y: -Math.random() * h,
        vy: 40 + Math.random() * 70,
        vx: -20 + Math.random() * 40,
        r: Math.random() * Math.PI,
        vr: -4 + Math.random() * 8,
        s: 5 + Math.random() * 6,
        c: COLORS[i % COLORS.length],
      });
    }
    const burst = () => {
      const x = w * (0.12 + Math.random() * 0.76);
      const y = h * (0.1 + Math.random() * 0.35);
      const c = COLORS[Math.floor(Math.random() * COLORS.length)];
      const n = 70;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const sp = 90 + Math.random() * 150;
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1.3 + Math.random() * 0.6, age: 0, c });
      }
    };
    let last = performance.now();
    let nextBurst = 0;
    let elapsed = 0;
    const tick = (now) => {
      if (!this.fw) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;
      if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize();
      ctx.clearRect(0, 0, w, h);
      if (!reduce && elapsed >= nextBurst) {
        burst();
        nextBurst = elapsed + 0.45 + Math.random() * 0.7;
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.age += dt;
        if (p.age >= p.life) {
          parts.splice(i, 1);
          continue;
        }
        p.vx *= 1 - 1.6 * dt;
        p.vy = p.vy * (1 - 1.6 * dt) + 70 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const a = 1 - p.age / p.life;
        ctx.globalAlpha = a;
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.4 * (0.5 + a), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      for (const c of confetti) {
        c.y += c.vy * dt;
        c.x += (c.vx + Math.sin(elapsed * 2 + c.r) * 30) * dt;
        c.r += c.vr * dt;
        if (c.y > h + 20) {
          c.y = -20;
          c.x = Math.random() * w;
        }
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.r);
        ctx.fillStyle = c.c;
        ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2);
        ctx.restore();
      }
      this.fw = requestAnimationFrame(tick);
    };
    this.fw = requestAnimationFrame(tick);
  }

  _stopFireworks() {
    if (this.fw) cancelAnimationFrame(this.fw);
    this.fw = null;
  }

  dispose() {
    this._stopFireworks();
    this.el.remove();
  }
}
