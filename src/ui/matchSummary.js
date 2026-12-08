// Full-time match summary: player of the match, team stats comparison and both line-ups with ratings.
// Rendered by matchHud.js into the full-time card (data from src/game/matchStats.js getSummary()).
import './matchSummary.css';
import {
  TEAM_NAMES,
  escapeHtml,
  getShirtNumber,
  getSurname,
  getPlayerPortraitUrl,
  getTeamPortraitUrl,
} from './playerHelpers.js';
import { mountLiveMinifig } from './liveMinifig.js';
import { t, isEn } from '../i18n.js';
import { headlineStats } from '../game/matchStats.js';

const DEC = isEn ? '.' : ','; // decimal separator
const BLANK_GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const ROLE_LABELS = { GK: t('Bramkarz'), DEF: t('Obrońca'), MID: t('Pomocnik'), FWD: t('Napastnik') };
const ROLE_CODES = { GK: t('BR'), DEF: t('OBR'), MID: t('POM'), FWD: t('NAP') };
const TABS = [
  { key: 'stats', label: t('Statystyki') },
  { key: 'ratings', label: t('Oceny') },
];

const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export const fmtRating = (r) => Number(r || 0).toFixed(1).replace('.', DEC);

/** Rating band: top ≥ 8.0, good ≥ 7.0, mid ≥ 6.0, low below. */
export function ratingBand(r) {
  if (r >= 8) return 'top';
  if (r >= 7) return 'good';
  if (r >= 6) return 'mid';
  return 'low';
}

const km = (units) => (units / 1000).toFixed(1).replace('.', DEC);

// A number that counts up on reveal (data-count); the text already holds the final value
/** A whole number for the markup, whatever came over the network. */
const int = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);

const num = (raw, { dec = 0, suffix = '' } = {}) => {
  // online the summary comes over the network: only a real number goes into the markup
  const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
  return `<span class="ms-num" data-count="${value}" data-dec="${dec}" data-suffix="${escapeHtml(suffix)}">${
    dec ? value.toFixed(dec).replace('.', DEC) : value
  }${escapeHtml(suffix)}</span>`;
};

function statRow(i, label, r, b, { suffix = '', dec = 0, r2 = null, b2 = null, bar = true, valR = null, valB = null } = {}) {
  const total = r + b;
  const pctR = total > 0 ? (r / total) * 100 : 50;
  const lead = r === b ? '' : r > b ? 'lead-red' : 'lead-blue';
  const second = (v) => (v == null ? '' : `<span class="ms-v2">${escapeHtml(v)}</span>`);
  return `
    <div class="ft-stat-row ms-stat-row ${lead}" style="--i:${i}">
      <span class="ft-stat-val ft-stat-red">${valR ?? num(r, { dec, suffix })}${second(r2)}</span>
      <span class="ft-stat-mid">
        <span class="ft-stat-name">${label}</span>
        ${
          bar
            ? `<span class="ft-stat-bar" aria-hidden="true">
          <span class="ft-bar-red" style="width:${pctR}%"></span>
          <span class="ft-bar-blue" style="width:${100 - pctR}%"></span>
        </span>`
            : ''
        }
      </span>
      <span class="ft-stat-val ft-stat-blue">${valB ?? num(b, { dec, suffix })}${second(b2)}</span>
    </div>`;
}

function cardsValue(tm) {
  const parts = [];
  const yellow = int(tm.yellow);
  const red = int(tm.red);
  if (yellow || !red) parts.push(`<span class="ms-card ms-card-y" aria-hidden="true"></span>${yellow}`);
  if (red) parts.push(`<span class="ms-card ms-card-r" aria-hidden="true"></span>${red}`);
  return `<span class="ms-cards" aria-label="${t('{y} żółtych, {r} czerwonych', { y: yellow, r: red })}">${parts.join(' ')}</span>`;
}

function renderTeamStats(sum) {
  const R = sum.teams.red;
  const B = sum.teams.blue;
  const rows = [];
  let i = 0;
  rows.push(statRow(i++, t('xG <span class="ms-sub">oczekiwane gole</span>'), R.xg || 0, B.xg || 0, { dec: 2 }));
  rows.push(statRow(i++, t('Posiadanie piłki'), R.possession, B.possession, { suffix: '%' }));
  rows.push(statRow(i++, t('Strzały <span class="ms-sub">/ celne</span>'), R.shots, B.shots, { r2: ` / ${R.onTarget}`, b2: ` / ${B.onTarget}` }));
  rows.push(
    statRow(i++, t('Podania <span class="ms-sub">/ celność</span>'), R.passes, B.passes, {
      r2: ` / ${R.passAcc}%`,
      b2: ` / ${B.passAcc}%`,
    })
  );
  rows.push(statRow(i++, t('Odbiory'), R.tacklesWon, B.tacklesWon));
  rows.push(statRow(i++, t('Przechwyty'), R.interceptions, B.interceptions));
  rows.push(statRow(i++, t('Obrony bramkarza'), R.saves, B.saves));
  rows.push(statRow(i++, t('Rzuty rożne'), R.corners, B.corners));
  if (sum.showFouls) rows.push(statRow(i++, t('Faule'), R.fouls, B.fouls));
  if (sum.showCards) {
    rows.push(
      statRow(i++, t('Kartki'), R.yellow + R.red * 2, B.yellow + B.red * 2, {
        bar: false,
        valR: cardsValue(R),
        valB: cardsValue(B),
      })
    );
  }
  if (sum.showSuper) rows.push(statRow(i++, t('Super / hiper strzały'), R.superShots, B.superShots));
  rows.push(
    statRow(i++, t('Dystans <span class="ms-sub">km</span>'), R.distance / 1000, B.distance / 1000, {
      valR: num(Math.round(R.distance / 100) / 10, { dec: 1 }),
      valB: num(Math.round(B.distance / 100) / 10, { dec: 1 }),
    })
  );
  return `<div class="ms-stats">${rows.join('')}</div>`;
}

function ratingBadge(r, cls = '') {
  return `<span class="ms-rating ms-band-${ratingBand(r)} ${cls}">${num(r, { dec: 1 })}</span>`;
}

const SUB_ARROW = '<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2v8M2.75 6.75L6 10l3.25-3.25"/></svg>';

function renderLineup(sum, team, motmId) {
  const list = sum.players.filter((p) => p.team === team);
  const rows = list
    .map((p, i) => {
      const s = p.stats;
      const marks = [];
      if (s.yellow) marks.push(`<span class="ms-card ms-card-y" title="${t('Żółta kartka')}"></span>`);
      if (s.red) marks.push(`<span class="ms-card ms-card-r" title="${t('Czerwona kartka')}"></span>`);
      if (s.ownGoals) marks.push(`<span class="ms-og" title="${t('Samobój')}">${t('sam.')}</span>`);
      // ZMIANY W PRZERWIE: off at half time (down) / on at half time (up)
      if (p.subOff) marks.push(`<span class="ms-sub is-off" title="${t('Zejście w przerwie')}">${SUB_ARROW}</span>`);
      else if (p.subOn) marks.push(`<span class="ms-sub is-on" title="${t('Wejście w przerwie')}">${SUB_ARROW}</span>`);
      const isMotm = p.id === motmId;
      return `
        <tr class="${isMotm ? 'is-motm' : ''}${p.subOff ? ' is-sub-off' : ''}" style="--i:${i}">
          <td class="ms-c-num">${escapeHtml(getShirtNumber(p.data))}</td>
          <th scope="row" class="ms-c-name">
            <span class="ms-name">${escapeHtml(getSurname(p.data) || t('Zawodnik'))}</span>
            ${isMotm ? `<span class="ms-motm-mark" title="${t('Gracz meczu')}">${t('GM')}</span>` : ''}${marks.join('')}
            <abbr class="ms-role" title="${ROLE_LABELS[p.role] || ''}">${ROLE_CODES[p.role] || ''}</abbr>
          </th>
          <td class="ms-c-n${int(s.goals) ? ' has' : ''}">${int(s.goals)}</td>
          <td class="ms-c-n${int(s.assists) ? ' has' : ''}">${int(s.assists)}</td>
          <td class="ms-c-n">${p.role === 'GK' ? `<span title="${t('Obrony')}">${int(s.saves)}</span>` : int(s.tacklesWon) + int(s.interceptions)}</td>
          <td class="ms-c-n ms-c-pass">${p.passAcc == null ? '–' : `${int(p.passAcc)}%`}</td>
          <td class="ms-c-rating">${ratingBadge(p.rating)}</td>
        </tr>`;
    })
    .join('');
  const avg = sum.teams[team].avgRating;
  return `
    <table class="ms-lineup ms-lineup-${team}">
      <caption><span class="ms-lineup-cap"><span class="ms-lineup-team">${TEAM_NAMES[team].full}</span><span class="ms-lineup-avg">${t('średnia {avg}', { avg: fmtRating(avg) })}</span></span></caption>
      <thead>
        <tr>
          <th scope="col" class="ms-c-num"><abbr title="${t('Numer')}">${t('Nr')}</abbr></th>
          <th scope="col" class="ms-c-name">${t('Zawodnik')}</th>
          <th scope="col" class="ms-c-n"><abbr title="${t('Gole')}">G</abbr></th>
          <th scope="col" class="ms-c-n"><abbr title="${t('Asysty')}">A</abbr></th>
          <th scope="col" class="ms-c-n"><abbr title="${t('Odzyskane piłki: odbiory i przechwyty (bramkarz: obrony)')}">${t('Odz')}</abbr></th>
          <th scope="col" class="ms-c-n ms-c-pass"><abbr title="${t('Celność podań')}">${t('Pod')}</abbr></th>
          <th scope="col" class="ms-c-rating">${t('Ocena')}</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderMotm(sum) {
  const m = sum.motm;
  if (!m) return '';
  const team = m.team === 'blue' ? 'blue' : 'red';
  // headline re-made here when the stats came along (online: the server's text is in its language)
  const stats = (m.stats ? headlineStats(m) : m.headline || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('');
  return `
    <section class="ms-motm ms-motm-${team}" aria-label="${t('Gracz meczu')}">
      <span class="ft-tab ms-motm-tab">${t('Gracz meczu')}</span>
      <div class="ms-motm-body">
        <div class="ms-portrait${m.role === 'GK' ? ' is-gk' : ''}" data-live-minifig data-team="${team}" data-player-idx="${
          m.slotIndex
        }" data-player-id="${escapeHtml(m.id)}" data-player-slug="${escapeHtml(m.data?.slug || '')}">
          <img class="ms-portrait-img" src="${BLANK_GIF}" alt="" hidden />
        </div>
        <div class="ms-motm-info">
          <div class="ms-motm-name"><span class="ms-motm-num">${escapeHtml(getShirtNumber(m.data))}</span>${escapeHtml(
            getSurname(m.data) || t('Zawodnik')
          )}</div>
          <div class="ms-motm-team">${TEAM_NAMES[team].full} · ${ROLE_LABELS[m.role] || ''}</div>
          <div class="ms-motm-rating-row">
            ${ratingBadge(m.rating, 'ms-rating-xl')}
            <span class="ms-motm-rating-label">${t('ocena')}</span>
          </div>
          ${stats ? `<ul class="ms-motm-stats">${stats}</ul>` : ''}
        </div>
      </div>
    </section>`;
}

/** HTML for the full-time card body (between the scorers and the buttons). */
export function renderMatchSummary(sum) {
  if (!sum) return '';
  const motmId = sum.motm?.id;
  const tabs = TABS.map(
    (t, i) => `
      <button type="button" class="modal-btn ms-tab" role="tab" id="ms-tab-${t.key}" data-ms-tab="${t.key}"
        aria-selected="${i === 0}" aria-controls="ms-panel-${t.key}" tabindex="${i === 0 ? 0 : -1}">${t.label}</button>`
  ).join('');
  return `
    <div class="ms-body">
      ${renderMotm(sum)}
      <div class="ms-main">
        <div class="ms-tabs" role="tablist" aria-label="${t('Podsumowanie meczu')}">${tabs}</div>
        <div class="ms-panel" role="tabpanel" id="ms-panel-stats" aria-labelledby="ms-tab-stats">${renderTeamStats(sum)}</div>
        <div class="ms-panel" role="tabpanel" id="ms-panel-ratings" aria-labelledby="ms-tab-ratings" hidden>
          <div class="ms-lineups">${renderLineup(sum, 'red', motmId)}${renderLineup(sum, 'blue', motmId)}</div>
        </div>
      </div>
    </div>`;
}

function loadImg(img, url, fallback) {
  if (!img) return;
  img.hidden = true;
  img.onload = () => {
    img.hidden = false;
  };
  img.onerror = () => {
    if (fallback && !img.dataset.triedFallback) {
      img.dataset.triedFallback = '1';
      img.src = fallback;
    } else {
      img.hidden = true;
    }
  };
  if (url) img.src = url;
  else if (fallback) img.src = fallback;
}

function countUp(nodes, startDelayMs) {
  if (reducedMotion()) return () => {};
  const items = Array.from(nodes)
    .map((el) => {
      const target = Number(el.dataset.count);
      if (!Number.isFinite(target) || target === 0) return null;
      const dec = Number(el.dataset.dec) || 0;
      const suffix = el.dataset.suffix || '';
      const row = el.closest('[style*="--i"]');
      const idx = row ? Number(getComputedStyle(row).getPropertyValue('--i')) || 0 : 0;
      return { el, target, dec, suffix, delay: startDelayMs + idx * 60 };
    })
    .filter(Boolean);
  const fmt = (v, dec) => (dec ? v.toFixed(dec).replace('.', DEC) : String(Math.round(v)));
  for (const it of items) it.el.textContent = fmt(0, it.dec) + it.suffix;
  const DUR = 650;
  let raf = 0;
  let t0 = null;
  const step = (now) => {
    if (t0 == null) t0 = now;
    const t = now - t0;
    let running = false;
    for (const it of items) {
      const k = Math.min(1, Math.max(0, (t - it.delay) / DUR));
      const e = 1 - Math.pow(1 - k, 3);
      it.el.textContent = fmt(it.target * e, it.dec) + it.suffix;
      if (k < 1) running = true;
    }
    if (running) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(raf);
    for (const it of items) it.el.textContent = fmt(it.target, it.dec) + it.suffix;
  };
}

/**
 * Wire the rendered summary inside `root` (the full-time card): portrait, tabs, count-ups.
 * Returns { selectTab(key), cycleTab(step), dispose() }.
 */
export function mountMatchSummary(root, sum, { gkManifest = null } = {}) {
  const api = { selectTab() {}, cycleTab() {}, dispose() {} };
  if (!root || !sum) return api;

  // Player of the match: the photo in [data-live-minifig], a live minifig over it when available
  const m = sum.motm;
  const img = root.querySelector('.ms-portrait-img');
  let minifig = null;
  let celebTimer = 0;
  if (m && img) {
    loadImg(img, getPlayerPortraitUrl(m.data, m.team, gkManifest), getTeamPortraitUrl(m.data, m.team));
    // Live 3D minifig over the photo (src/ui/liveMinifig.js; null -> the photo stays). Click = celebration.
    try {
      minifig = mountLiveMinifig(img, {
        player: m.data,
        team: m.team,
        isGK: m.role === 'GK',
        framing: 'full',
        fps: 30,
        clickable: true,
        label: t('Gracz meczu: {name}', { name: getSurname(m.data) || '' }),
      });
    } catch (err) {
      console.info('[matchSummary] live minifig unavailable:', err?.message || err);
    }
    // one celebration once the card has built in
    if (minifig && !reducedMotion()) {
      celebTimer = setTimeout(() => {
        if (minifig?.live) minifig.celebrate('jump', { sound: false });
      }, 1500);
    }
  }

  const tabs = Array.from(root.querySelectorAll('[data-ms-tab]'));
  const stopCounts = [];
  const counted = new Set();
  const runCounts = (panel, delay) => {
    if (!panel || counted.has(panel.id)) return;
    counted.add(panel.id);
    stopCounts.push(countUp(panel.querySelectorAll('.ms-num'), delay));
  };

  const selectTab = (key, focus = false) => {
    for (const t of tabs) {
      const on = t.dataset.msTab === key;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = root.querySelector(`#${t.getAttribute('aria-controls')}`);
      if (panel) {
        panel.hidden = !on;
        if (on) {
          panel.classList.remove('is-revealing');
          void panel.offsetWidth;
          panel.classList.add('is-revealing');
          runCounts(panel, 80);
        }
      }
      if (on && focus) t.focus();
    }
  };
  api.selectTab = selectTab;
  api.cycleTab = (dir = 1) => {
    const cur = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const next = tabs[((cur + dir) % tabs.length + tabs.length) % tabs.length];
    if (next) selectTab(next.dataset.msTab);
  };

  const onClick = (e) => {
    const t = e.target.closest('[data-ms-tab]');
    if (!t || !root.contains(t)) return;
    selectTab(t.dataset.msTab);
  };
  const onKey = (e) => {
    const t = e.target.closest?.('[data-ms-tab]');
    if (!t) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const i = tabs.indexOf(t);
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      selectTab(next.dataset.msTab, true);
    }
  };
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);

  // First reveal: the stats panel counts up once the card has built in; MOTM rating too
  runCounts(root.querySelector('#ms-panel-stats'), 900);
  const motmEl = root.querySelector('.ms-motm');
  if (motmEl) stopCounts.push(countUp(motmEl.querySelectorAll('.ms-num'), 700));

  api.dispose = () => {
    clearTimeout(celebTimer);
    minifig?.destroy();
    minifig = null;
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKey);
    stopCounts.forEach((fn) => fn());
  };
  return api;
}
