// STREFA NA TELEWIZORZE (?tv=TOKEN): the board on the venue's big screen (a computer by the TV, Chrome in full
// screen). Between matches: who is playing and the evening's table; when the cup is drawn: the draw, then the
// bracket with the match being played and the next one; at the end: the champion. The cup matches themselves are
// shown live by main.js (the online match in spectator mode); this board steps aside for them.
import './venueTv.css';
import { escapeHtml, icon, WISLA_CREST_IMG } from './playerHelpers.js';
import { t } from '../i18n.js';
import { TIE_LABELS, venueTitle } from './venueView.js';

const ORDER = ['sf1', 'sf2', 'third', 'final'];
const DRAW_MS = 7200; // the draw on screen: names shuffle, then the pairs settle one by one
const mmss = (sec) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class VenueTv {
  /** @param {HTMLElement} parent */
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'vt-root hidden';
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', t('Strefa na telewizorze'));
    parent.appendChild(this.el);
    this.msg = null; // the server's last venue_tv message
    this.at = 0; // when it came (the call's countdown runs on between messages)
    this.bad = false; // the link's token was refused
    this.connected = true;
    this.drawUntil = 0;
    this._hadCup = null; // null: first message not seen yet
    this._lastKey = '';
    this._wakeLock = null;
    this._timer = null;
    this._idle = null;
    this.el.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="vt-fs"]')) this._fullscreen();
    });
    this._onMove = () => {
      this.el.classList.remove('is-idle');
      clearTimeout(this._idle);
      this._idle = setTimeout(() => this.el.classList.add('is-idle'), 3500);
    };
    this._onVisible = () => {
      if (document.visibilityState === 'visible' && this.visible) this._lockWake();
    };
  }

  get visible() {
    return !this.el.classList.contains('hidden');
  }

  show() {
    this.el.classList.remove('hidden');
    this._lastKey = '';
    this.render();
    clearInterval(this._timer);
    this._timer = setInterval(() => this._tick(), 1000);
    window.addEventListener('pointermove', this._onMove);
    document.addEventListener('visibilitychange', this._onVisible);
    this._onMove();
    this._lockWake();
  }

  hide() {
    this.el.classList.add('hidden');
    clearInterval(this._timer);
    this._timer = null;
    window.removeEventListener('pointermove', this._onMove);
    // (the wake lock stays: the match is on the same screen)
  }

  setConnection(ok) {
    if (this.connected === ok) return;
    this.connected = ok;
    if (this.visible) this.render();
  }

  /** The server's venue_tv message. */
  set(msg) {
    if (!msg) return;
    if (msg.ok === false) {
      this.bad = true;
      this.msg = null;
    } else {
      this.bad = false;
      const hasCup = Boolean(msg.open && msg.cup?.ties?.some((x) => x.id === 'sf1' || x.id === 'final'));
      // the cup was just drawn while this screen was on: show the draw
      if (this._hadCup === false && hasCup) this.drawUntil = Date.now() + DRAW_MS;
      this._hadCup = hasCup;
      this.msg = msg;
      this.at = Date.now();
    }
    if (this.visible) this.render();
  }

  _tick() {
    const left = this.el.querySelector('[data-vt-left]');
    if (left && this.msg?.current?.leftSec != null) left.textContent = mmss(this.msg.current.leftSec - (Date.now() - this.at) / 1000);
    const lines = this.el.querySelectorAll('.vt-foot-lines span');
    const on = this._tickerAt(lines.length);
    lines.forEach((x, i) => x.classList.toggle('is-on', i === on));
    const clock = this.el.querySelector('[data-vt-clock]');
    if (clock) clock.textContent = this._clock();
    if (this.drawUntil && Date.now() > this.drawUntil) {
      this.drawUntil = 0;
      this.render();
    }
  }

  _clock() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async _lockWake() {
    try {
      if (this._wakeLock && !this._wakeLock.released) return;
      this._wakeLock = await navigator.wakeLock?.request?.('screen');
    } catch {
      /* not allowed here: the TV's own settings keep it on */
    }
  }

  _fullscreen() {
    try {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    } catch {
      /* no full screen */
    }
  }

  render() {
    const m = this.msg;
    let view;
    let body;
    if (this.bad) {
      view = 'bad';
      body = this._message(icon('warn'), t('Ten link telewizora jest nieaktualny'), t('Poproś organizatora Strefy o nowy link.'));
    } else if (!m) {
      view = 'loading';
      body = this._message(`<span class="ol-queue-dots" aria-hidden="true"><i></i><i></i><i></i></span>`, t('Łączę ze Strefą…'), '');
    } else if (!m.open) {
      view = 'closed';
      body = this._message(icon('clock'), t('Strefa jest teraz zamknięta'), t('Zapraszamy na kolejny wieczór z grą!'));
    } else if (this.drawUntil > Date.now()) {
      view = 'draw';
      body = this._draw(m);
    } else if (m.cup?.champion && m.phase === 'done') {
      view = 'champ';
      body = this._champion(m);
    } else if (m.cup) {
      view = 'cup';
      body = this._cup(m);
    } else {
      view = 'league';
      body = this._league(m);
    }
    if (view === 'draw' && this._lastKey === 'draw') return; // the draw plays out undisturbed
    const title = venueTitle(m?.name);
    const steady = view === this._lastKey;
    this._lastKey = view;
    this.el.className = `vt-root is-${view}${steady ? ' is-steady' : ''}${this.el.classList.contains('is-idle') ? ' is-idle' : ''}`;
    this.el.innerHTML = `
      <div class="vt-bg" aria-hidden="true"></div>
      <header class="vt-top">
        <div class="vt-brand">
          <span class="vt-crest">${WISLA_CREST_IMG}</span>
          <div><h1>${escapeHtml(title.h1)}</h1><p>${escapeHtml(title.kicker)}</p></div>
        </div>
        <div class="vt-top-r">
          ${m?.open ? `<span class="vt-chip">${icon('eye')}<span>${t('W Strefie: {n}', { n: m.present || 0 })}</span></span>` : ''}
          ${this.connected ? '' : `<span class="vt-chip is-warn">${icon('warn')}<span>${t('Łączę ponownie…')}</span></span>`}
          <b class="vt-clock" data-vt-clock>${this._clock()}</b>
        </div>
      </header>
      <main class="vt-main">${body}</main>
      ${m?.open ? this._foot(m) : ''}
      <button type="button" class="vt-fs" data-action="vt-fs">${icon('fullscreen')}<span>${t('Pełny ekran')}</span></button>`;
    if (view === 'draw') this._shuffle();
  }

  /** The draw: every slot flicks through the four names, then lands on its own, one after another. */
  _shuffle() {
    clearInterval(this._shuffleTimer);
    const slots = Array.from(this.el.querySelectorAll('[data-vt-slot]'));
    if (!slots.length) return;
    const pool = slots.map((x) => x.dataset.name);
    const start = this.drawUntil - DRAW_MS;
    const step = () => {
      const now = Date.now();
      let left = 0;
      for (const sl of slots) {
        if (sl.classList.contains('is-landed')) continue;
        const b = sl.querySelector('b');
        if (now >= start + 1800 + Number(sl.dataset.vtSlot) * 900) {
          b.textContent = sl.dataset.name;
          sl.classList.add('is-landed');
        } else {
          b.textContent = pool[Math.floor(Math.random() * pool.length)];
          left++;
        }
      }
      if (!left || !this.el.isConnected) clearInterval(this._shuffleTimer);
    };
    step();
    this._shuffleTimer = setInterval(step, 90);
  }

  _message(ico, title, sub) {
    return `<section class="vt-msg"><span class="vt-msg-ico">${ico}</span><h2>${escapeHtml(title)}</h2>${sub ? `<p>${escapeHtml(sub)}</p>` : ''}</section>`;
  }

  _foot(m) {
    const r = m.rules || { best: 6, min: 3, cup: 4 };
    const lines =
      m.phase === 'league'
        ? [
            t('Zeskanuj kod QR na stoliku, wpisz nick i kliknij „Szukam rywala”'),
            t('Wygrana 3 pkt · po karnych 2 pkt · porażka po karnych 1 pkt'),
            t('Liczy się {best} najlepszych wyników, do pucharu min. {min} mecze', { best: r.best, min: r.min }),
            t('Czwórka najlepszych zagra o Puchar Strefy'),
          ]
        : m.phase === 'cup'
          ? [t('Puchar Strefy: półfinały, mecz o 3. miejsce i finał, jeden mecz po drugim'), t('Zeskanuj kod QR na stoliku i graj towarzysko')]
          : [t('Zeskanuj kod QR na stoliku i graj towarzysko')];
    return `<footer class="vt-foot"><span class="vt-foot-tag">${icon('bolt')}<span>${t('Strefa')}</span></span>
      <div class="vt-foot-lines">${lines.map((x, i) => `<span${i === this._tickerAt(lines.length) ? ' class="is-on"' : ''}>${escapeHtml(x)}</span>`).join('')}</div></footer>`;
  }

  /** The footer shows one line at a time, a new one every 7 s. */
  _tickerAt(n) {
    return n ? Math.floor(Date.now() / 7000) % n : 0;
  }

  // ---------------------------------------------------------------- the evening (league)
  _league(m) {
    const live = m.live || [];
    const liveHtml = live.length
      ? live
          .map(
            (x) => `<li class="vt-live${x.st === 'play' ? ' is-play' : ''}">
              <span class="vt-live-kind">${x.kind === 'league' ? t('Do tabeli') : x.kind === 'cup' ? t('Puchar') : t('Towarzyski')}</span>
              <span class="vt-live-a">${escapeHtml(x.a)}</span>
              <b class="vt-live-sc">${x.sc ? escapeHtml(x.sc) : `<i>${t('szatnia')}</i>`}</b>
              <span class="vt-live-b">${escapeHtml(x.b)}</span>
            </li>`
          )
          .join('')
      : `<li class="vt-live is-empty">${t('Za chwilę pierwsze mecze. Dołącz!')}</li>`;
    return `
      <section class="vt-col vt-now">
        <h2 class="vt-h">${icon('play')}<span>${t('Teraz grają')}</span></h2>
        <ol class="vt-lives">${liveHtml}</ol>
        <article class="vt-join">
          <span class="vt-join-ico">${icon('phone')}</span>
          <div>
            <h3>${t('Zagraj z nami!')}</h3>
            <p>${t('Zeskanuj kod QR na stoliku. Losujemy rywala spośród gości, mecz 2 × 2 min, obaj gracie Wisłą.')}</p>
          </div>
        </article>
      </section>
      <section class="vt-col vt-tablecol">${this._table(m)}</section>`;
  }

  _table(m) {
    const rows = m.table || [];
    const cupSize = m.rules?.cup || 4;
    const min = m.rules?.min || 3;
    if (!rows.length) {
      return `<h2 class="vt-h">${icon('book')}<span>${t('Tabela wieczoru')}</span></h2>
        <p class="vt-empty">${t('Tabela czeka na pierwszy wynik.')}</p>`;
    }
    let body = '';
    let cut = false;
    for (const r of rows) {
      if (!cut && m.phase === 'league' && r.pos === cupSize + 1) {
        body += `<li class="vt-cut"><span>${t('strefa pucharowa')}</span></li>`;
        cut = true;
      }
      if (!cut && m.phase === 'league' && !r.pos && rows.some((x) => x.pos)) {
        body += `<li class="vt-cut is-min"><span>${t('mniej niż {min} mecze', { min })}</span></li>`;
        cut = true;
      }
      const top = m.phase === 'league' && r.pos && r.pos <= cupSize;
      body += `<li class="vt-row${r.pos ? '' : ' is-out'}${top || r.q ? ' is-top' : ''}">
        <b class="vt-pos">${r.pos || '–'}</b>
        <span class="vt-name">${escapeHtml(r.name)}${r.q ? ` <span class="vt-q">${icon('trophy')}</span>` : ''}</span>
        <span class="vt-form">${(r.form || []).map((x) => `<i class="ol-form-chip is-${x}">${x === 'w' ? t('W') : x === 'd' ? t('R') : t('P')}</i>`).join('')}</span>
        <span class="vt-n">${r.pos ? r.n : `${r.n}/${min}`}</span>
        <span class="vt-gd">${r.gf}:${r.ga}</span>
        <b class="vt-pts">${r.pts}</b>
      </li>`;
    }
    return `
      <h2 class="vt-h">${icon('book')}<span>${m.phase === 'league' ? t('Tabela wieczoru') : t('Tabela (zamknięta)')}</span></h2>
      <div class="vt-row is-head" aria-hidden="true"><span>#</span><span>${t('Gracz')}</span><span>${t('Forma')}</span><span>${t('M')}</span><span>${t('Bramki')}</span><span>${t('Pkt')}</span></div>
      <ol class="vt-rows">${body}</ol>`;
  }

  // ---------------------------------------------------------------- the cup
  _draw(m) {
    const byId = Object.fromEntries((m.cup?.ties || []).map((x) => [x.id, x]));
    const semis = byId.sf1 && byId.sf2;
    const slot = (s, i) => `<span class="vt-dslot" data-vt-slot="${i}" data-name="${escapeHtml(s?.name || '—')}"><b>${escapeHtml(s?.name || '—')}</b></span>`;
    const pair = (tie, label, i0) =>
      tie ? `<div class="vt-dpair" style="--p:${i0 / 2}"><span class="vt-dlabel">${escapeHtml(label)}</span>${slot(tie.a, i0)}<i>vs</i>${slot(tie.b, i0 + 1)}</div>` : '';
    const L = TIE_LABELS();
    return `<section class="vt-draw">
      <span class="vt-draw-cup">${icon('trophy')}</span>
      <h2>${semis ? t('Losowanie par półfinałowych') : t('Losowanie finału')}</h2>
      <div class="vt-dpairs">${semis ? pair(byId.sf1, L.sf1, 0) + pair(byId.sf2, L.sf2, 2) : pair(byId.final, L.final, 0)}</div>
    </section>`;
  }

  _cup(m) {
    const cup = m.cup;
    const L = TIE_LABELS();
    const byId = Object.fromEntries((cup.ties || []).map((x) => [x.id, x]));
    const cur = m.current;
    const card = (tie) => {
      if (!tie) return '';
      const side = (s, key) => {
        const won = tie.winner === key;
        const lost = tie.winner && !won;
        let score = '';
        if (tie.status === 'done') {
          if (tie.wo) score = tie.wo === key ? t('wo') : '✓';
          else if (tie.score) score = tie.score.split(':')[key === 'a' ? 0 : 1];
        } else if (tie.live) score = tie.live.split(':')[key === 'a' ? 0 : 1];
        return `<div class="vt-bside${won ? ' is-won' : ''}${lost ? ' is-lost' : ''}">
          <span>${s ? escapeHtml(s.name) : `<i>${t('czeka')}</i>`}</span><b>${score}</b></div>`;
      };
      const st =
        tie.status === 'play'
          ? `<em class="is-live">${tie.live ? t('na żywo') : t('w szatni')}</em>`
          : tie.status === 'called'
            ? `<em class="is-called">${t('wezwani')}</em>`
            : tie.status === 'done'
              ? `<em>${tie.wo ? t('walkower') : tie.so ? t('po karnych') : t('koniec')}</em>`
              : `<em>${t('czeka')}</em>`;
      const isCur = cur?.id === tie.id;
      return `<article class="vt-bcard is-${tie.id} is-${tie.status}${isCur ? ' is-cur' : ''}">
        <header><span>${escapeHtml(L[tie.id] || tie.id)}</span>${st}</header>${side(tie.a, 'a')}${side(tie.b, 'b')}</article>`;
    };
    const semis = byId.sf1 || byId.sf2;
    const bracket = `<section class="vt-col vt-bracket">
      <h2 class="vt-h">${icon('trophy')}<span>${t('Puchar Strefy')}</span></h2>
      <div class="vt-bgrid${semis ? '' : ' is-final-only'}">
        ${semis ? `<div class="vt-bcol">${card(byId.sf1)}${card(byId.sf2)}</div>` : ''}
        <div class="vt-bcol is-fin">${card(byId.final)}${card(byId.third)}</div>
      </div>
    </section>`;
    // the match on now and the one after it
    const nextTie = ORDER.map((id) => byId[id]).find((x) => x && x.status === 'wait' && x.id !== cur?.id);
    let now = '';
    if (cur) {
      const stage =
        cur.stage === 'called'
          ? `${icon('clock')}<span>${t('Wezwani do meczu. Kto nie przyjdzie, przegrywa walkowerem za')} <b data-vt-left>${mmss((cur.leftSec ?? 0) - (Date.now() - this.at) / 1000)}</b></span>`
          : cur.stage === 'lobby'
            ? `${icon('shirt')}<span>${t('Zawodnicy wybierają składy…')}</span>`
            : cur.stage === 'countdown'
              ? `${icon('ball')}<span>${t('Za chwilę pierwszy gwizdek!')}</span>`
              : `<i class="vt-dot"></i><span>${t('Na żywo na tym ekranie')}</span>`;
      const sc = cur.live ? cur.live.split(':') : null;
      // long nicks (up to 18 letters) get a smaller line instead of being cut
      const longest = Math.max(String(cur.a || '').length, String(cur.b || '').length);
      const size = longest > 13 ? ' is-xlong' : longest > 9 ? ' is-long' : '';
      now = `<article class="vt-now-card is-${cur.id}${size}">
        <span class="vt-kicker">${cur.stage === 'play' || cur.stage === 'countdown' ? t('Teraz') : t('Za chwilę')} · ${escapeHtml(L[cur.id] || cur.id)}</span>
        <div class="vt-vs">
          <span class="vt-vs-a">${escapeHtml(cur.a || '—')}</span>
          ${sc ? `<b class="vt-vs-sc">${escapeHtml(sc[0])}<i>:</i>${escapeHtml(sc[1])}</b>` : '<i class="vt-vs-x">vs</i>'}
          <span class="vt-vs-b">${escapeHtml(cur.b || '—')}</span>
        </div>
        <p class="vt-stage">${stage}</p>
      </article>`;
    } else {
      now = `<article class="vt-now-card is-idle"><span class="vt-kicker">${t('Puchar Strefy')}</span><p class="vt-stage">${icon('clock')}<span>${t('Czekamy na kolejny mecz…')}</span></p></article>`;
    }
    const next = nextTie
      ? `<article class="vt-next"><span class="vt-kicker">${t('Następnie')} · ${escapeHtml(L[nextTie.id] || nextTie.id)}</span>
          <p>${nextTie.a && nextTie.b ? `<b>${escapeHtml(nextTie.a.name)}</b> <i>vs</i> <b>${escapeHtml(nextTie.b.name)}</b>` : t('Pary poznamy po półfinałach')}</p></article>`
      : '';
    return `${bracket}<section class="vt-col vt-oncol">${now}${next}</section>`;
  }

  _champion(m) {
    const cup = m.cup;
    const fin = (cup.ties || []).find((x) => x.id === 'final');
    const finLine = fin
      ? fin.wo
        ? t('Finał: walkower')
        : `${t('Finał')}: ${escapeHtml(fin.a?.name || '')} ${escapeHtml(fin.score || '')} ${escapeHtml(fin.b?.name || '')}${fin.so ? ` (${t('po karnych')})` : ''}`
      : '';
    return `<section class="vt-champ">
      <div class="vt-rays" aria-hidden="true"></div>
      <span class="vt-champ-cup">${icon('trophy')}</span>
      <span class="vt-kicker">${t('Mistrz Strefy')}</span>
      <h2 class="vt-champ-name${cup.champion.length > 14 ? ' is-xlong' : cup.champion.length > 9 ? ' is-long' : ''}">${escapeHtml(cup.champion)}</h2>
      ${finLine ? `<p class="vt-champ-fin">${finLine}</p>` : ''}
      <div class="vt-podium">
        ${cup.second ? `<span class="is-2"><i>2.</i>${escapeHtml(cup.second)}</span>` : ''}
        ${cup.third ? `<span class="is-3"><i>3.</i>${escapeHtml(cup.third)}</span>` : ''}
      </div>
      <p class="vt-champ-thx">${t('Dziękujemy za wspólny wieczór!')}</p>
    </section>`;
  }
}
