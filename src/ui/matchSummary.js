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
// MAPA STRZAŁÓW (src/ui/matchTracker.js getAnalysis): only when the page tracked the match
const SHOTS_TAB = { key: 'shots', label: t('Mapa strzałów') };
const SHOT_OUTCOMES = [
  { key: 'goal', label: t('Gol') },
  { key: 'woodwork', label: t('Słupek / poprzeczka') },
  { key: 'save', label: t('Obroniony') },
  { key: 'miss', label: t('Niecelny / zablokowany') },
];
// MAPA GRY (matchTracker.js getMap / getTimeline): the heat map, the thirds and the match's timeline
const GAME_TAB = { key: 'game', label: t('Mapa gry') };
// pitch in the map's units (constants.js PITCH: 60 × 38, goal 7.6 wide, box 10.5 deep × 19 wide)
const MAP = { HL: 30, HW: 19, GW: 3.8, BOX_D: 10.5, BOX_W: 9.5, SIX_D: 3.6, SIX_W: 5.6, R: 5.2 };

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
          ${renderMvpTitle(sum.analysis?.mvpTitle)}
        </div>
      </div>
    </section>`;
}

function renderMvpTitle(title) {
  if (!title?.title) return '';
  return `<div class="ms-motm-title"><span class="ms-motm-title-name">${escapeHtml(title.title)}</span>${
    title.why ? `<span class="ms-motm-title-why">${escapeHtml(title.why)}</span>` : ''
  }</div>`;
}

const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The shot map: the whole pitch, red attacking right, blue left; a dot per shot, coloured by how it ended. */
function renderShotMap(sum) {
  const a = sum.analysis || {};
  const shots = Array.isArray(a.shots) ? a.shots : [];
  const { HL, HW } = MAP;
  const counts = { red: {}, blue: {} };
  const dots = shots
    .map((s, i) => {
      const team = s.team === 'blue' ? 'blue' : 'red';
      const outcome = SHOT_OUTCOMES.some((o) => o.key === s.outcome) ? s.outcome : 'miss';
      counts[team][outcome] = (counts[team][outcome] || 0) + 1;
      // folded so the shooter attacks +X: red drawn as is, blue turned round to attack left
      const k = team === 'red' ? 1 : -1;
      const x = Math.max(-HL - 1, Math.min(HL + 1, fin(s.x) * k));
      const z = Math.max(-HW, Math.min(HW, fin(s.z) * k));
      const r = outcome === 'goal' ? 1.15 : 0.9;
      const ring = s.golden ? `<circle class="msm-golden" cx="${x.toFixed(1)}" cy="${z.toFixed(1)}" r="${(r + 0.6).toFixed(2)}" />` : '';
      return `${ring}<circle class="msm-shot msm-${outcome} msm-team-${team}" cx="${x.toFixed(1)}" cy="${z.toFixed(1)}" r="${r}" style="--i:${i}" />`;
    })
    .join('');
  const legend = SHOT_OUTCOMES.map(
    (o) => `<li><span class="msm-key msm-${o.key}" aria-hidden="true"></span>${o.label}<span class="msm-key-n"><b class="msm-n-red">${int(
      counts.red[o.key]
    )}</b>–<b class="msm-n-blue">${int(counts.blue[o.key])}</b></span></li>`
  ).join('');
  const streak = a.streak || {};
  const map = `
    <svg class="msm-pitch" viewBox="${-HL - 2.4} ${-HW - 1.2} ${HL * 2 + 4.8} ${HW * 2 + 2.4}" role="img"
      aria-label="${escapeHtml(
        t('Mapa strzałów: {red} {r}, {blue} {b}', {
          red: TEAM_NAMES.red.full,
          blue: TEAM_NAMES.blue.full,
          r: shots.filter((s) => s.team !== 'blue').length,
          b: shots.filter((s) => s.team === 'blue').length,
        })
      )}">
      <rect class="msm-grass" x="${-HL}" y="${-HW}" width="${HL * 2}" height="${HW * 2}" />
      ${pitchMarkings()}
      <text class="msm-dir msm-dir-red" x="${HL * 0.5}" y="${HW - 1.6}">${escapeHtml(TEAM_NAMES.red.code || '')} →</text>
      <text class="msm-dir msm-dir-blue" x="${-HL * 0.5}" y="${HW - 1.6}">← ${escapeHtml(TEAM_NAMES.blue.code || '')}</text>
      ${dots}
    </svg>`;
  return `
    <div class="msm-wrap">
      ${shots.length ? map : `<p class="msm-empty">${t('W tym meczu nie padł żaden strzał.')}</p>`}
      <div class="msm-side">
        <ul class="msm-legend">${legend}</ul>
        <div class="msm-streak">
          <span class="msm-streak-label">${t('Najdłuższa Krakoska piłka')}<span class="ms-sub">${t('podania z rzędu')}</span></span>
          <span class="msm-streak-vals"><b class="msm-n-red">${int(streak.red)}</b><b class="msm-n-blue">${int(streak.blue)}</b></span>
        </div>
      </div>
    </div>`;
}

/** The pitch's markings (shared by the shot map and the game map), red's goal on the left. */
function pitchMarkings() {
  const { HL, HW, GW, BOX_D, BOX_W, SIX_D, SIX_W, R } = MAP;
  const goalMouth = (dir) => {
    const gx = dir * HL;
    return `
      <rect class="msm-box" x="${dir > 0 ? gx - BOX_D : gx}" y="${-BOX_W}" width="${BOX_D}" height="${BOX_W * 2}" />
      <rect class="msm-box" x="${dir > 0 ? gx - SIX_D : gx}" y="${-SIX_W}" width="${SIX_D}" height="${SIX_W * 2}" />
      <circle class="msm-spot" cx="${gx - dir * 7.4}" cy="0" r="0.32" />
      <rect class="msm-net msm-net-${dir > 0 ? 'red' : 'blue'}" x="${dir > 0 ? gx : gx - 1.6}" y="${-GW}" width="1.6" height="${GW * 2}" />`;
  };
  return `
      <line class="msm-line" x1="0" y1="${-HW}" x2="0" y2="${HW}" />
      <circle class="msm-line-c" cx="0" cy="0" r="${R}" />
      ${goalMouth(1)}${goalMouth(-1)}`;
}

// --------------------------------------------------------------------------------------------------
// MAPA GRY: the pitch (glow per side + the three action areas), two "who ruled" duels, the match's flow
// with its moments, and the moments listed side by side (red on the left, blue on the right)
// --------------------------------------------------------------------------------------------------
const nameOf = (data) => (data ? getSurname(data) || data.name || '' : '');
const TL_KINDS = new Set(['goal', 'woodwork', 'yellow', 'red', 'combo']);
const TL_TITLES = {
  goal: t('Gol'),
  woodwork: t('Słupek / poprzeczka'),
  yellow: t('Żółta kartka'),
  red: t('Czerwona kartka'),
  combo: t('Krakoska piłka'),
};

/** { name, note } of a moment (escaped). */
function momentText(e) {
  const who = escapeHtml(nameOf(e.player));
  switch (e.kind) {
    case 'goal':
      return { name: who || t('Gol'), note: e.ownGoal ? t('samobój') : '' };
    case 'woodwork':
      return { name: who || (e.bar ? t('Poprzeczka') : t('Słupek')), note: who ? (e.bar ? t('Poprzeczka') : t('Słupek')) : '' };
    case 'yellow':
      return { name: who || t('Żółta kartka'), note: '' };
    case 'red':
      return { name: who || t('Czerwona kartka'), note: e.secondYellow ? t('druga żółta') : '' };
    case 'combo':
      return { name: t('Krakoska piłka'), note: t('podania z rzędu: {n}', { n: int(e.n) }) };
    default:
      return { name: '', note: '' };
  }
}

/** The moment's icon (markup only: CSS draws the ball, the post, the cards, the run's badge). */
function momentIcon(e) {
  if (e.kind === 'combo') return `<span class="mgx-ico mgx-ico-combo" aria-hidden="true">${int(e.n)}</span>`;
  if (e.kind === 'red' && e.secondYellow) return '<span class="mgx-ico mgx-ico-red is-second" aria-hidden="true"></span>';
  return `<span class="mgx-ico mgx-ico-${e.kind}" aria-hidden="true"></span>`;
}

/** One side's glow: a soft dot per cell, brighter where that side had the ball more. */
function glowDots(arr, cols, rows, max, cw, ch) {
  const { HL, HW } = MAP;
  let out = '';
  for (let i = 0; i < cols * rows; i++) {
    const v = Array.isArray(arr) ? fin(arr[i]) : 0;
    if (!(v > 0) || !(max > 0)) continue;
    const k = Math.pow(v / max, 0.6);
    if (k < 0.06) continue;
    const cx = -HL + ((i % cols) + 0.5) * cw;
    const cy = -HW + (Math.floor(i / cols) + 0.5) * ch;
    out += `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(cw * 1.05).toFixed(2)}" opacity="${k.toFixed(2)}" />`;
  }
  return out;
}

/** The pitch: % of the game in each third above it, each side's glow on it, who had the ball per third under it. */
function renderGamePitch(m, red, blue) {
  const { HL, HW } = MAP;
  const cols = Math.max(1, int(m.cols) || 12);
  const rows = Math.max(1, int(m.rows) || 8);
  const cw = (HL * 2) / cols;
  const ch = (HW * 2) / rows;
  let max = 0;
  for (let i = 0; i < cols * rows; i++) max = Math.max(max, fin(m.red?.[i]), fin(m.blue?.[i]));
  const zones = m.zones.map((v) => int(v));
  const top = zones.indexOf(Math.max(...zones));
  const labels = [t('Pod bramką {team}', { team: red }), t('Środek boiska'), t('Pod bramką {team}', { team: blue })];
  const zoneTeams = Array.isArray(m.zoneTeams) ? m.zoneTeams : [];
  const third = HL * (2 / 3);
  const stripes = Array.from({ length: 10 }, (_, i) =>
    i % 2 ? `<rect class="mgp-stripe" x="${(-HL + i * 6).toFixed(1)}" y="${-HW}" width="6" height="${HW * 2}" />` : ''
  ).join('');
  const head = zones
    .map((v, i) => {
      const cx = -third + i * third;
      return `<text class="mgp-pct${i === top ? ' is-top' : ''}" x="${cx}" y="${-HW - 3.6}">${v}%</text>
        <text class="mgp-zone" x="${cx}" y="${-HW - 1.1}">${escapeHtml(labels[i])}</text>`;
    })
    .join('');
  const own = zones
    .map((_, i) => {
      const zt = Array.isArray(zoneTeams[i]) ? zoneTeams[i] : null;
      if (!zt) return '';
      const cx = -third + i * third;
      const w = third - 3;
      const x0 = cx - w / 2;
      const wr = (w * fin(zt[0])) / 100;
      return `<rect class="mgp-own-red" x="${x0.toFixed(2)}" y="${HW + 1.5}" width="${wr.toFixed(2)}" height="1.1" />
        <rect class="mgp-own-blue" x="${(x0 + wr).toFixed(2)}" y="${HW + 1.5}" width="${(w - wr).toFixed(2)}" height="1.1" />
        <text class="mgp-own-n is-red" x="${x0.toFixed(2)}" y="${HW + 5}">${int(zt[0])}%</text>
        <text class="mgp-own-n is-blue" x="${(x0 + w).toFixed(2)}" y="${HW + 5}">${int(zt[1])}%</text>`;
    })
    .join('');
  return `
    <svg class="mgp" viewBox="${-HL - 1.6} ${-HW - 9.4} ${HL * 2 + 3.2} ${HW * 2 + 15.4}" role="img"
      aria-label="${escapeHtml(
        `${t('Mapa gry: gdzie toczyła się gra. Bramka {red} po lewej, {blue} po prawej.', { red, blue })} ${labels.map((l, i) => `${l} ${zones[i]}%`).join(', ')}`
      )}">
      <defs>
        <radialGradient id="mgp-dot-red"><stop offset="0" stop-color="#ff4a64" /><stop offset="0.5" stop-color="#ff4a64" stop-opacity="0.5" /><stop offset="1" stop-color="#ff4a64" stop-opacity="0" /></radialGradient>
        <radialGradient id="mgp-dot-blue"><stop offset="0" stop-color="#4f9bff" /><stop offset="0.5" stop-color="#4f9bff" stop-opacity="0.5" /><stop offset="1" stop-color="#4f9bff" stop-opacity="0" /></radialGradient>
        <filter id="mgp-soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0.9" /></filter>
        <clipPath id="mgp-clip"><rect x="${-HL}" y="${-HW}" width="${HL * 2}" height="${HW * 2}" /></clipPath>
      </defs>
      ${head}
      <rect class="mgp-turf" x="${-HL}" y="${-HW}" width="${HL * 2}" height="${HW * 2}" />
      ${stripes}
      <rect class="mgp-hot" x="${-HL + top * third}" y="${-HW}" width="${third}" height="${HW * 2}" />
      <g clip-path="url(#mgp-clip)">
        <g class="mgp-glow" fill="url(#mgp-dot-blue)" filter="url(#mgp-soft)">${glowDots(m.blue, cols, rows, max, cw, ch)}</g>
        <g class="mgp-glow" fill="url(#mgp-dot-red)" filter="url(#mgp-soft)">${glowDots(m.red, cols, rows, max, cw, ch)}</g>
      </g>
      <g class="mgp-lines">${pitchMarkings()}</g>
      <line class="mgp-third" x1="${-HL / 3}" y1="${-HW}" x2="${-HL / 3}" y2="${HW}" />
      <line class="mgp-third" x1="${HL / 3}" y1="${-HW}" x2="${HL / 3}" y2="${HW}" />
      <rect class="mgp-frame" x="${-HL}" y="${-HW}" width="${HL * 2}" height="${HW * 2}" />
      <text class="mgp-dir" x="${-HL / 2}" y="${HW - 1.5}">← ${blue}</text>
      <text class="mgp-dir" x="${HL / 2}" y="${HW - 1.5}">${red} →</text>
      ${own}
    </svg>`;
}

/** Who ruled, in two duels from the grid: the ball in the rival's half, possession in the final third. */
function renderDuels(m, red, blue) {
  const cols = Math.max(1, int(m.cols) || 12);
  const rows = Math.max(1, int(m.rows) || 8);
  let half = [0, 0];
  let final = [0, 0];
  for (let i = 0; i < cols * rows; i++) {
    const c = i % cols;
    const all = fin(m.red?.[i]) + fin(m.blue?.[i]) + fin(m.none?.[i]);
    if (c >= cols / 2) half[0] += all;
    else half[1] += all;
    if (c >= (cols * 2) / 3) final[0] += fin(m.red?.[i]); // red on the ball under the rival's goal
    if (c < cols / 3) final[1] += fin(m.blue?.[i]); // blue on the ball under red's goal
  }
  const pct = (a) => (a[0] + a[1] > 0 ? [Math.round((a[0] / (a[0] + a[1])) * 100), 100 - Math.round((a[0] / (a[0] + a[1])) * 100)] : [50, 50]);
  const duel = (i, label, sub, [r, b]) => `
    <div class="mgk${r > b ? ' lead-red' : b > r ? ' lead-blue' : ''}" style="--i:${i}">
      <span class="mgk-label">${label}${sub ? `<span class="mgk-sub">${sub}</span>` : ''}</span>
      <span class="mgk-vals">
        <span class="mgk-v is-red"><i>${red}</i>${num(r, { suffix: '%' })}</span>
        <span class="mgk-v is-blue">${num(b, { suffix: '%' })}<i>${blue}</i></span>
      </span>
      <span class="mgk-bar" aria-hidden="true"><span class="is-red" style="width:${r}%"></span><span class="is-blue" style="width:${b}%"></span></span>
    </div>`;
  return `
    <div class="mgk-list">
      ${duel(0, t('Piłka na połowie rywala'), '', pct(half))}
      ${duel(1, t('Przewaga w ataku'), t('posiadanie pod bramką rywala'), pct(final))}
      <p class="mgk-key">
        <span><i class="mgk-glow" aria-hidden="true"></i>${t('poświata: gdzie drużyna była przy piłce')}</span>
        <span><b aria-hidden="true">%</b>${t('nad boiskiem: gdzie toczyła się gra · pod nim: kto miał piłkę w tej strefie')}</span>
      </p>
    </div>`;
}

/** The match's flow as a smooth path (x 0..100, y -1..1 up = red pushing); null: too little play. */
export function flowPaths(flow, end) {
  const pts = (Array.isArray(flow) ? flow : [])
    .filter((p) => Number.isFinite(p?.m) && Number.isFinite(p?.v) && p.m >= 1 && p.m <= end)
    .sort((a, b) => a.m - b.m);
  if (pts.length < 3) return null;
  // smoothed over ±2 minutes (weights 3-2-1), then scaled so the strongest spell reaches near the edge
  const sm = pts.map((p) => {
    let s = 0;
    let w = 0;
    for (const q of pts) {
      const d = Math.abs(q.m - p.m);
      if (d <= 2) {
        s += q.v * (3 - d);
        w += 3 - d;
      }
    }
    return { m: p.m, v: s / w };
  });
  const peak = Math.max(0.25, ...sm.map((p) => Math.abs(p.v)));
  const P = sm.map((p) => [((p.m - 0.5) / end) * 100, -(p.v / peak) * 0.9]);
  const f = (n) => n.toFixed(2);
  // Catmull-Rom through the points, as cubic Béziers
  let curve = '';
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] || P[i];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    curve += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  const first = P[0];
  const last = P[P.length - 1];
  return {
    line: `M${f(first[0])} ${f(first[1])}${curve}`,
    area: `M${f(first[0])} 0 L${f(first[0])} ${f(first[1])}${curve} L${f(last[0])} 0 Z`,
  };
}

/** PRZEBIEG MECZU: who was pushing when (red above the line, blue below) with the moments on it. */
function renderFlow(tl, red, blue) {
  const end = Math.max(90, fin(tl?.end) || 90);
  const events = (Array.isArray(tl?.events) ? tl.events : []).filter((e) => TL_KINDS.has(e?.kind));
  const pos = (m) => Math.max(0.8, Math.min(99.2, ((Math.max(0, fin(m)) - 0.5) / end) * 100));
  const paths = flowPaths(tl?.flow, end);
  // goals keep their spot (on their stem); a moment too close to one already placed steps away from it
  const placed = { red: [], blue: [] };
  const marks = { red: '', blue: '' };
  const order = events.map((e, i) => ({ e, i })).sort((p, q) => (q.e.kind === 'goal') - (p.e.kind === 'goal') || p.i - q.i);
  for (const { e, i } of order) {
    const team = e.team === 'blue' ? 'blue' : 'red';
    const x = pos(e.minute);
    const near = placed[team].find((p) => Math.abs(p.x - x) < 5.5);
    const dx = near ? (x < near.x || (x === near.x && near.dx > 0) ? -1 : 1) * (near.dx ? 2 : 1) : 0;
    placed[team].push({ x, dx });
    const tx = momentText(e);
    const title = `${int(e.minute)}' ${TL_TITLES[e.kind]}: ${tx.name}${tx.note ? ` (${tx.note})` : ''}`;
    marks[team] += `<span class="mgf-ev is-${team} is-${e.kind}" style="left:${x.toFixed(2)}%;--dx:${dx};--i:${i}" title="${title}">${momentIcon(e)}</span>`;
  }
  const stems = events
    .filter((e) => e.kind === 'goal')
    .map((e) => `<span class="mgf-stem is-${e.team === 'blue' ? 'blue' : 'red'}" style="left:${pos(e.minute).toFixed(2)}%"></span>`)
    .join('');
  const extra = end > 90;
  const ticks = [0, 15, 30, 45, 60, 75, 90, ...(extra ? [end] : [])]
    .map((m) => `<span class="mgf-tick${m === 45 || m === 90 ? ' is-key' : ''}" style="left:${((m / end) * 100).toFixed(2)}%">${m}'</span>`)
    .join('');
  const x45 = ((45 / end) * 100).toFixed(2);
  const x90 = ((90 / end) * 100).toFixed(2);
  return `
    <section class="mgf" aria-label="${t('Przebieg meczu')}">
      <header class="mgx-head">
        <span class="mgx-title">${t('Przebieg meczu')}</span>
        <span class="mgf-key"><i class="is-red"></i>${t('{team} naciska', { team: red })}<i class="is-blue"></i>${t('{team} naciska', { team: blue })}</span>
      </header>
      <div class="mgf-chart" role="img" aria-label="${escapeHtml(t('Oś meczu, zdarzenia: {n}', { n: events.length }))}">
        <div class="mgf-lane is-red">${marks.red}</div>
        <div class="mgf-plot">
          <svg viewBox="0 -1 100 2" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="mgf-red" x1="0" y1="-1" x2="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff4a64" stop-opacity="0.95" /><stop offset="1" stop-color="#ff4a64" stop-opacity="0.12" /></linearGradient>
              <linearGradient id="mgf-blue" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#4f9bff" stop-opacity="0.12" /><stop offset="1" stop-color="#4f9bff" stop-opacity="0.95" /></linearGradient>
              <clipPath id="mgf-top"><rect x="0" y="-1" width="100" height="1" /></clipPath>
              <clipPath id="mgf-bottom"><rect x="0" y="0" width="100" height="1" /></clipPath>
              <pattern id="mgf-hatch" width="1.2" height="0.3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.5" height="0.3" fill="rgba(245,184,51,0.28)" /></pattern>
            </defs>
            <rect class="mgf-half-bg" x="0" y="-1" width="${x45}" height="2" />
            ${extra ? `<rect x="${x90}" y="-1" width="${(100 - Number(x90)).toFixed(2)}" height="2" fill="url(#mgf-hatch)" />` : ''}
            ${
              paths
                ? `<path d="${paths.area}" fill="url(#mgf-red)" clip-path="url(#mgf-top)" />
            <path d="${paths.area}" fill="url(#mgf-blue)" clip-path="url(#mgf-bottom)" />
            <path class="mgf-line" d="${paths.line}" vector-effect="non-scaling-stroke" />`
                : ''
            }
            <line class="mgf-axis" x1="0" y1="0" x2="100" y2="0" vector-effect="non-scaling-stroke" />
            <line class="mgf-ht" x1="${x45}" y1="-1" x2="${x45}" y2="1" vector-effect="non-scaling-stroke" />
            ${extra ? `<line class="mgf-ht is-et" x1="${x90}" y1="-1" x2="${x90}" y2="1" vector-effect="non-scaling-stroke" />` : ''}
          </svg>
          ${stems}
        </div>
        <div class="mgf-lane is-blue">${marks.blue}</div>
        <div class="mgf-scale" aria-hidden="true">${ticks}</div>
      </div>
    </section>`;
}

/** The moments, minute in the middle: red's on the left, blue's on the right (as a match report). */
function renderMoments(tl) {
  const events = (Array.isArray(tl?.events) ? tl.events : []).filter((e) => TL_KINDS.has(e?.kind));
  const rows = events
    .map((e, i) => {
      const team = e.team === 'blue' ? 'blue' : 'red';
      const tx = momentText(e);
      const side = `<span class="mge-who"><span class="mge-name">${tx.name}</span>${tx.note ? `<span class="mge-note">${tx.note}</span>` : ''}</span>${momentIcon(e)}`;
      return `<li class="mge-row is-${team} is-${e.kind}" style="--i:${i}">
          <span class="mge-side is-red">${team === 'red' ? side : ''}</span>
          <span class="mge-min">${int(e.minute)}'</span>
          <span class="mge-side is-blue">${team === 'blue' ? side : ''}</span>
        </li>`;
    })
    .join('');
  return `
    <section class="mge" aria-label="${t('Najważniejsze chwile')}">
      <header class="mgx-head"><span class="mgx-title">${t('Najważniejsze chwile')}</span></header>
      ${
        rows
          ? `<ol class="mge-list">${rows}</ol>`
          : `<p class="mge-none">${t('Bez goli, słupków, kartek i serii Krakoskiej piłki.')}</p>`
      }
      ${tl?.shootout ? `<p class="mge-none">${t('Po meczu: rzuty karne.')}</p>` : ''}
    </section>`;
}

/** MAPA GRY: the pitch with the action areas, who ruled, the match's flow and its moments. */
function renderGameMap(sum) {
  const a = sum.analysis || {};
  const m = a.map || {};
  const has = fin(m.samples) > 0 && Array.isArray(m.zones);
  const red = escapeHtml(TEAM_NAMES.red.code || TEAM_NAMES.red.full || '');
  const blue = escapeHtml(TEAM_NAMES.blue.code || TEAM_NAMES.blue.full || '');
  return `
    <div class="mgx">
      ${
        has
          ? `<div class="mgx-pitch">
        <header class="mgx-head"><span class="mgx-title">${t('Strefy akcji')}</span></header>
        ${renderGamePitch(m, red, blue)}
      </div>
      <div class="mgx-side">${renderDuels(m, red, blue)}</div>`
          : `<p class="msm-empty mgx-empty">${t('Za krótki mecz, żeby narysować mapę gry.')}</p>`
      }
      ${renderFlow(a.timeline, red, blue)}
      ${renderMoments(a.timeline)}
    </div>`;
}

/** HTML for the full-time card body (between the scorers and the buttons). */
export function renderMatchSummary(sum) {
  if (!sum) return '';
  const motmId = sum.motm?.id;
  const tabList = sum.analysis ? [...TABS, SHOTS_TAB, ...(sum.analysis.map || sum.analysis.timeline ? [GAME_TAB] : [])] : TABS;
  const tabs = tabList.map(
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
        ${
          sum.analysis
            ? `<div class="ms-panel" role="tabpanel" id="ms-panel-shots" aria-labelledby="ms-tab-shots" hidden>${renderShotMap(sum)}</div>`
            : ''
        }
        ${
          sum.analysis && (sum.analysis.map || sum.analysis.timeline)
            ? `<div class="ms-panel" role="tabpanel" id="ms-panel-game" aria-labelledby="ms-tab-game" hidden>${renderGameMap(sum)}</div>`
            : ''
        }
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
