// STREFA (server/venue.js): the venue's hidden lobby inside the online screen (onlineScreen.js renders it in place of
// the hub when the page was opened with ?s=TOKEN). Pure HTML builders; the actions (data-action="v-…") are handled
// by OnlineScreen: v-queue, v-cancel, v-challenge (val: member id), v-uncall, v-accept / v-decline (val: member id),
// v-side (val: 'table' | 'cup'), v-normal (the Strefa is closed: the ordinary online hub).
// TURNIEJ ZNAJOMYCH (server/friendsTournament.js, v.kind === 'friends'): the same lobby for a group of friends, with its
// own words and a card of its own: the code and its link (v-tcopy), the cup's countdown, the owner's cup time (v-tmin,
// val: minutes), "the cup now" (v-tcup), "end it" (v-tend), "leave" (v-leave); a friend's match is watched (v-watch,
// val: the room's code). No prize code, no phone-only rule, no big screen.
import './venue.css';
import { escapeHtml, icon } from './playerHelpers.js';
import { t } from '../i18n.js';
import { venueBlockTitle, venueBlockText } from '../net/venueDevice.js';

/** Only a phone, never with a controller (net/venueDevice.js): why the buttons are locked. kind: 'pad' | 'device'. */
export function venueBlockHtml(kind) {
  if (!kind) return '';
  return `<article class="vz-card vz-block is-${kind}" role="alert">
      <span class="vz-closed-ico">${icon(kind === 'pad' ? 'warn' : 'play')}</span>
      <div>
        <h2 class="vz-card-title">${venueBlockTitle(kind)}</h2>
        <p class="vz-card-sub">${venueBlockText(kind)}</p>
      </div>
    </article>`;
}

export const TIE_LABELS = () => ({ sf1: t('Półfinał 1'), sf2: t('Półfinał 2'), third: t('Mecz o 3. miejsce'), final: t('Finał') });

const mmss = (sec) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** "R22 · Meet, Watch, Eat & Play!" -> { h1: "Strefa R22", kicker: "Meet, Watch, Eat & Play!" }. */
export function venueTitle(name) {
  const [first, ...rest] = String(name || 'R22').split(' · ');
  return { h1: t('Strefa {name}', { name: first }), kicker: rest.join(' · ') || t('Strefa kibica') };
}

/** Seconds left on a called cup match, counted down on the page between the server's messages. */
export function tieLeft(v, receivedAt, now = Date.now()) {
  const left = v?.myTie?.leftSec;
  if (left == null) return null;
  return Math.max(0, left - (now - receivedAt) / 1000);
}

/** The words that differ between the Strefa and a friends' tournament. */
const words = (f) =>
  f
    ? {
        place: t('Turniej'),
        champ: t('Mistrz turnieju'),
        cup: t('Puchar turnieju'),
        here: t('Rywal jest w turnieju. Za chwilę zaczynacie.'),
        seeking: t('Szukam rywala w turnieju…'),
        league: t('Losujemy rywala spośród graczy turnieju. 2 × 2 min, obaj gracie Wisłą, remis rozstrzygają karne.'),
        nextCup: t('Mecze pucharowe gramy po kolei. Twój jest następny: nie zamykaj tej strony, wezwiemy Cię tutaj. Bieżący mecz obejrzysz w zakładce Puchar.'),
        people: t('W turnieju'),
        table: t('Tabela turnieju'),
        rules: t('Zasady turnieju'),
      }
    : {
        place: t('Strefa'),
        champ: t('Mistrz Strefy'),
        cup: t('Puchar Strefy'),
        here: t('Rywal jest w Strefie. Za chwilę zaczynacie.'),
        seeking: t('Szukam rywala w Strefie…'),
        league: t('Losujemy rywala spośród gości w Strefie. 2 × 2 min, obaj gracie Wisłą, remis rozstrzygają karne.'),
        nextCup: t('Mecze pucharowe gramy po kolei. Twój jest następny: oglądaj bieżący mecz na dużym ekranie i nie zamykaj tej strony, wezwiemy Cię tutaj.'),
        people: t('W Strefie'),
        table: t('Tabela wieczoru'),
        rules: t('Zasady wieczoru'),
      };

/**
 * @param {object} v  the server's venue message
 * @param {object} c  { nick, nickBad, connected, errorHtml, note, side, drawing, receivedAt, block, friends, copied }
 *   block: 'pad' | 'device' | null (net/venueDevice.js): playing is locked on this device
 *   friends: a friends' tournament (also before its first message), copied: its link was just copied
 */
export function renderVenue(v, c) {
  if (!v) {
    return `<div class="ol-body vz-body is-loading"><section class="vz-main"><div class="vz-card vz-loading" role="status">
      <span class="ol-queue-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${c.friends ? t('Wchodzę do turnieju…') : t('Wchodzę do Strefy…')}</span></div>${c.errorHtml || ''}</section></div>`;
  }
  c = { ...c, friends: c.friends || v.kind === 'friends' };
  c.w = words(c.friends);
  if (!v.open) {
    // opening later today (the organiser's plan): the hour, and the screen changes by itself
    const soon = /^\d{2}:\d{2}$/.test(v.opensAt || '') ? v.opensAt : '';
    return `<div class="ol-body vz-body is-closed"><section class="vz-main">
      ${c.errorHtml || ''}
      <article class="vz-card vz-closed">
        <span class="vz-closed-ico">${icon('clock')}</span>
        <div>
          <h2 class="vz-card-title">${soon ? escapeHtml(t('Strefa otworzy się o {time}', { time: soon })) : t('Strefa jest teraz zamknięta')}</h2>
          <p class="vz-card-sub">${
            soon
              ? escapeHtml(t('Nie zamykaj tej strony: o {time} ekran sam się zmieni i będzie można grać.', { time: soon }))
              : t('Zajrzyj podczas najbliższego wieczoru z grą w R22. Do tego czasu możesz grać zwykłe mecze online.')
          }</p>
        </div>
        ${soon ? '' : `<button type="button" class="fx-btn fx-btn-primary" data-action="v-normal">${icon('globe')}<span>${t('Graj online')}</span></button>`}
      </article>
    </section></div>`;
  }
  const side = v.cup && c.side !== 'table' ? 'cup' : 'table';
  return `
    <div class="ol-body vz-body">
      <section class="vz-main" aria-label="${c.w.place}">
        ${nickRow(v, c)}
        ${venueBlockHtml(c.block)}
        ${c.errorHtml || ''}
        ${c.note ? `<div class="vz-note" role="status">${icon('warn')}<span>${escapeHtml(c.note)}</span></div>` : ''}
        ${championHtml(v, c)}
        ${myTieHtml(v, c)}
        ${(v.incoming || []).map((ch) => incomingHtml(ch, c)).join('')}
        ${playCardHtml(v, c)}
        ${c.friends ? tourCardHtml(v, c) : ''}
        ${c.juggleHtml || ''}
        ${peopleHtml(v, c)}
      </section>
      <aside class="vz-side" aria-label="${t('Tabela i puchar')}">
        ${
          v.cup
            ? `<div class="ol-tabs vz-tabs" role="tablist">
                <button type="button" class="ol-tab${side === 'cup' ? ' is-on' : ''}" role="tab" aria-selected="${side === 'cup'}" data-action="v-side" data-val="cup">${icon('trophy')}<span>${t('Puchar')}</span></button>
                <button type="button" class="ol-tab${side === 'table' ? ' is-on' : ''}" role="tab" aria-selected="${side === 'table'}" data-action="v-side" data-val="table">${icon('book')}<span>${t('Tabela')}</span></button>
              </div>`
            : ''
        }
        ${side === 'cup' ? bracketHtml(v, c) : tableHtml(v, c)}
        ${rulesHtml(v, c)}
      </aside>
    </div>`;
}

function nickRow(v, c) {
  return `
    <div class="vz-me">
      <label class="vz-nick">
        <span>${t('Twój nick')}</span>
        <input id="ol-nick-inp" class="ol-text-input${c.nickBad ? ' is-bad' : ''}" data-field="nick" maxlength="18" value="${escapeHtml(c.nick)}"
          placeholder="${t('Kibic R22')}" autocomplete="nickname" spellcheck="false"${c.nickBad ? ' aria-invalid="true"' : ''} />
      </label>
      ${
        c.friends
          ? `<div class="vz-code is-tour" title="${t('Podaj ten kod znajomym albo wyślij im link')}">
        <span>${t('Kod turnieju')}</span><b>${escapeHtml(v.tour?.code || '-----')}</b>
      </div>`
          : `<div class="vz-code" title="${t('Pokaż ten kod obsłudze przy odbiorze nagrody')}">
        <span>${t('Twój kod')}</span><b>${escapeHtml(v.code || '----')}</b>
      </div>`
      }
    </div>
    <span class="ol-field-bad" data-ol-nick-bad${c.nickBad ? '' : ' hidden'}>${t('Ten nick jest obraźliwy. Rywal i ranking zobaczą:')} <b>„${t('Kibic R22')}”</b></span>`;
}

/** TURNIEJ ZNAJOMYCH: the code and its link, when the cup starts, the owner's controls, the way out. */
function tourCardHtml(v, c) {
  const tr = v.tour || {};
  const owner = Boolean(tr.owner);
  const league = v.phase === 'league';
  let when;
  if (!league) when = v.phase === 'cup' ? t('Tabela zamknięta, trwa puchar.') : t('Puchar rozstrzygnięty. Gratulacje dla mistrza!');
  else if (tr.cupShort) when = t('Czas na puchar! Wylosujemy go, gdy dwie osoby rozegrają po {min} mecze do tabeli.', { min: v.rules?.min || 3 });
  else if (tr.cupWait) when = t('Za chwilę losowanie pucharu: czekamy, aż skończą się trwające mecze do tabeli.');
  else when = `${t('Puchar za')} <b class="vz-tour-left" data-vz-cup>${mmss(tr.cupLeftSec || 0)}</b>`;
  const mins = (tr.cupMinutes || [30, 45, 60, 90, 120])
    .map(
      (m) =>
        `<button type="button" class="pill-btn${tr.cupMin === m ? ' is-active' : ''}" data-action="v-tmin" data-val="${m}" aria-pressed="${tr.cupMin === m}">${m} ${t('min')}</button>`
    )
    .join('');
  return `
    <article class="vz-card vz-tour">
      <span class="vz-play-ico">${icon('trophy')}</span>
      <div class="vz-tour-copy">
        <p class="vz-tour-when">${when}</p>
        ${
          !league
            ? ''
            : `<p class="vz-card-sub">${
          owner
            ? t('Ty organizujesz: ustaw, po ilu minutach od startu zaczyna się puchar, albo zacznij go wcześniej. Grasz razem ze wszystkimi.')
            : t('Kiedy zaczyna się puchar, ustala {name}. Do pucharu wchodzi czwórka najlepszych z tabeli.', { name: `<b>${escapeHtml(tr.ownerName || t('Kibic R22'))}</b>` })
        }</p>`
        }
        ${
          owner && league
            ? `<div class="vz-tour-set">
                <span class="setting-label">${t('Puchar po')}</span>
                <div class="pill-group">${mins}</div>
              </div>`
            : ''
        }
      </div>
      <div class="vz-tour-act">
        <button type="button" class="fx-btn${c.copied ? ' is-done' : ''}" data-action="v-tcopy">${icon(c.copied ? 'check' : 'globe')}<span>${c.copied ? t('Skopiowano') : t('Kopiuj link')}</span></button>
        ${owner && league && !tr.cupWait && !tr.cupShort ? `<button type="button" class="fx-btn ol-btn-strong" data-action="v-tcup">${icon('trophy')}<span>${t('Zacznij puchar')}</span></button>` : ''}
        ${owner ? `<button type="button" class="fx-btn" data-action="v-tend">${icon('close')}<span>${t('Zakończ turniej')}</span></button>` : ''}
        <button type="button" class="fx-btn" data-action="v-leave">${icon('back')}<span>${t('Wyjdź z turnieju')}</span></button>
      </div>
    </article>`;
}

function championHtml(v, c) {
  const cup = v.cup;
  if (!cup?.champion) return '';
  return `
    <article class="vz-card vz-champ${cup.meChampion ? ' is-me' : ''}">
      <span class="vz-champ-cup">${icon('trophy')}</span>
      <div class="vz-champ-copy">
        <span class="vz-kicker">${c.w.champ}</span>
        <h2 class="vz-champ-name">${escapeHtml(cup.champion)}</h2>
        <p class="vz-champ-podium">
          ${cup.second ? `<span><i>2.</i>${escapeHtml(cup.second)}</span>` : ''}
          ${cup.third ? `<span><i>3.</i>${escapeHtml(cup.third)}</span>` : ''}
        </p>
        ${cup.meChampion && !c.friends ? `<p class="vz-champ-claim">${t('Gratulacje! Pokaż obsłudze ten ekran i kod {code}.', { code: `<b>${escapeHtml(v.code)}</b>` })}</p>` : ''}
      </div>
    </article>`;
}

function myTieHtml(v, c) {
  const tie = v.myTie;
  if (!tie) return '';
  const label = TIE_LABELS()[tie.id] || tie.id;
  let status;
  if (tie.status === 'play') status = `${icon('play')}<span>${t('Wchodzicie do meczu. Powodzenia!')}</span>`;
  else if (tie.here) status = `${icon('check')}<span>${c.w.here}</span>`;
  else {
    const left = tieLeft(v, c.receivedAt);
    status = `${icon('clock')}<span>${t('Czekam na rywala. Walkower za')} <b data-vz-left>${mmss(left ?? 0)}</b></span>`;
  }
  return `
    <article class="vz-card vz-tie is-${tie.id}">
      <span class="vz-kicker">${c.w.cup} · ${escapeHtml(label)}</span>
      <h2 class="vz-tie-vs"><span>${t('Ty')}</span><i>vs</i><span>${escapeHtml(tie.vs || t('Rywal'))}</span></h2>
      <p class="vz-tie-status">${status}</p>
      <p class="vz-card-sub">${t('Mecz pucharowy: 2 × 2 min, obaj gracie Wisłą, remis rozstrzygają karne. Bez rewanżu.')}</p>
    </article>`;
}

function incomingHtml(ch, c) {
  return `
    <article class="vz-card vz-challenge" role="alert">
      <span class="vz-ch-ico">${icon('bolt')}</span>
      <p class="vz-ch-text">${t('{name} wyzywa Cię na mecz towarzyski', { name: `<b>${escapeHtml(ch.name)}</b>` })}</p>
      <div class="vz-ch-act">
        <button type="button" class="fx-btn fx-btn-primary" data-action="v-accept" data-val="${escapeHtml(ch.id)}"${c.block ? ' disabled' : ''}>${icon('check')}<span>${t('Przyjmij')}</span></button>
        <button type="button" class="fx-btn" data-action="v-decline" data-val="${escapeHtml(ch.id)}">${icon('close')}<span>${t('Odrzuć')}</span></button>
      </div>
    </article>`;
}

function playCardHtml(v, c) {
  const me = v.me || {};
  const off = c.connected && !c.block ? '' : 'disabled';
  const league = v.phase === 'league' && !v.cupSoon; // the draw waits for the last table games: new ones are friendlies
  if (me.inCup && !v.myTie) {
    // the cup is played one match at a time: who is next knows it (and watches the match on the big screen)
    const next = v.myNext;
    const label = next ? TIE_LABELS()[next.id] || next.id : '';
    return `<article class="vz-card vz-play is-cup">
      <span class="vz-play-ico">${icon('trophy')}</span>
      <div><h2 class="vz-card-title">${next?.vs ? t('{tie}: Ty vs {name}', { tie: escapeHtml(label), name: escapeHtml(next.vs) }) : t('Jesteś w pucharze!')}</h2>
      <p class="vz-card-sub">${
        next
          ? c.w.nextCup
          : t('Czekaj na swój mecz. Gdy przyjdzie pora, wezwiemy Cię tutaj, nie zamykaj tej strony.')
      }</p></div>
    </article>`;
  }
  if (v.myTie) return '';
  let act;
  if (me.queued) {
    // every pitch taken (the server's player limit): the place in the line, the match starts when one ends
    const wait = v.full && me.waitPos ? t('Wszystkie boiska zajęte. Jesteś {n}. w kolejce, zagrasz, gdy skończy się jakiś mecz.', { n: me.waitPos }) : '';
    act = `<div class="ol-queue${wait ? ' is-full' : ''}">
      <span class="ol-queue-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="ol-queue-txt">${wait ? escapeHtml(wait) : c.w.seeking}</span>
      <button type="button" class="fx-btn" data-action="v-cancel">${icon('close')}<span>${t('Anuluj')}</span></button>
    </div>`;
  } else if (me.out) {
    act = `<div class="ol-queue">
      <span class="ol-queue-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="ol-queue-txt">${t('Wyzwanie wysłane: {name}', { name: escapeHtml(me.out.name) })}</span>
      <button type="button" class="fx-btn" data-action="v-uncall">${icon('close')}<span>${t('Anuluj')}</span></button>
    </div>`;
  } else {
    act = `<button type="button" class="fx-btn fx-btn-primary vz-go" data-action="v-queue" ${off}>${icon('play')}<span>${t('Szukam rywala')}</span></button>`;
  }
  let standing = '';
  if (league) {
    const min = v.rules?.min || 3;
    standing = me.pos
      ? t('Jesteś {pos}. w tabeli. Czwórka najlepszych zagra w pucharze.', { pos: me.pos })
      : me.games
        ? t('Mecze do tabeli: {n}/{min}. Jeszcze {left} i jesteś w grze o puchar.', { n: me.games, min, left: Math.max(0, min - me.games) })
        : t('Rozegraj {min} mecze do tabeli, żeby walczyć o puchar.', { min });
  }
  return `
    <article class="vz-card vz-play">
      <span class="vz-play-ico">${icon('bolt')}</span>
      <div class="vz-play-copy">
        <h2 class="vz-card-title">${league ? t('Mecz do tabeli') : v.cupSoon ? t('Za chwilę losowanie pucharu') : t('Mecz towarzyski')}</h2>
        <p class="vz-card-sub">${
          league
            ? c.w.league
            : v.cupSoon
              ? t('Kończą się ostatnie mecze do tabeli, potem losujemy pary pucharu. Nowe mecze są już towarzyskie.')
              : v.phase === 'cup'
              ? t('Tabela jest zamknięta, trwa puchar. Możesz grać towarzysko.')
              : t('Puchar rozstrzygnięty. Możesz grać towarzysko.')
        }</p>
        ${standing ? `<p class="vz-standing">${standing}</p>` : ''}
      </div>
      <div class="vz-play-act">${act}</div>
    </article>`;
}

function peopleHtml(v, c) {
  const people = v.people || [];
  const me = v.me || {};
  const canCall = c.connected && !c.block && !me.queued && !me.out && !me.inRoom && !me.inCup;
  const rows = people
    .slice()
    .sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0) || a.name.localeCompare(b.name))
    .map((p) => {
      let st;
      if (p.st === 'play') st = `<span class="vz-st is-play">${p.sc ? `${escapeHtml(p.sc)} · ` : ''}${t('gra z {name}', { name: escapeHtml(p.vs || t('Rywal')) })}</span>`;
      else if (p.st === 'lobby') st = `<span class="vz-st is-lobby">${t('w szatni')}</span>`;
      else if (p.st === 'queue') st = `<span class="vz-st is-queue">${t('szuka rywala')}</span>`;
      else st = `<span class="vz-st is-free">${p.cup ? t('w pucharze') : t('wolny')}</span>`;
      const call =
        p.room && !me.inRoom // TURNIEJ ZNAJOMYCH: a friend's match is watched with its room's code
          ? `<button type="button" class="fx-btn vz-call vz-watch" data-action="v-watch" data-val="${escapeHtml(p.room)}" ${c.connected ? '' : 'disabled'}>${icon('eye')}<span>${t('Oglądaj')}</span></button>`
          : !p.me && p.st !== 'play' && p.st !== 'lobby' && !p.cup
            ? `<button type="button" class="fx-btn vz-call" data-action="v-challenge" data-val="${escapeHtml(p.id)}" ${canCall ? '' : 'disabled'}>${icon('bolt')}<span>${t('Wyzwij')}</span></button>`
            : '';
      return `<li class="vz-person${p.me ? ' is-me' : ''}">
        <span class="vz-person-name">${escapeHtml(p.name)}${p.me ? ` <i>${t('(Ty)')}</i>` : ''}${p.cup ? ` <span class="vz-cup-ico" title="${t('Gra w pucharze')}">${icon('trophy')}</span>` : ''}</span>
        ${st}${call}
      </li>`;
    })
    .join('');
  return `
    <section class="vz-card vz-people">
      <header class="vz-head"><h3>${c.w.people}</h3><b>${people.length}</b></header>
      <ul class="vz-people-list">${rows}</ul>
      <p class="vz-foot">${t('„Wyzwij” to mecz towarzyski: nie liczy się do tabeli.')}</p>
    </section>`;
}

function tableHtml(v, c) {
  const rows = v.table || [];
  const cupSize = v.rules?.cup || 4;
  const min = v.rules?.min || 3;
  if (!rows.length) {
    return `<section class="vz-card vz-table is-empty"><header class="vz-head"><h3>${c.w.table}</h3></header>
      <p class="vz-foot">${t('Pierwszy mecz do tabeli jeszcze przed Wami. Kliknij „Szukam rywala”!')}</p></section>`;
  }
  let body = '';
  let cut = false;
  for (const r of rows) {
    if (!cut && v.phase === 'league' && r.pos === cupSize + 1) {
      body += `<li class="vz-cut" aria-hidden="true"><span>${t('strefa pucharowa')}</span></li>`;
      cut = true;
    }
    if (!cut && v.phase === 'league' && !r.pos && rows.some((x) => x.pos)) {
      body += `<li class="vz-cut is-min" aria-hidden="true"><span>${t('mniej niż {min} mecze', { min })}</span></li>`;
      cut = true;
    }
    body += `<li class="vz-trow${r.me ? ' is-me' : ''}${r.q ? ' is-q' : ''}${r.pos ? '' : ' is-out'}">
      <b class="vz-tpos">${r.pos ? r.pos : '–'}</b>
      <span class="vz-tname">${escapeHtml(r.name)}${r.q ? ` <span class="vz-cup-ico">${icon('trophy')}</span>` : ''}</span>
      <span class="vz-tform">${(r.form || []).map((x) => `<i class="ol-form-chip is-${x}">${x === 'w' ? t('W') : x === 'd' ? t('R') : t('P')}</i>`).join('')}</span>
      <span class="vz-tn">${r.pos ? r.n : `${r.n}/${min}`}</span>
      <span class="vz-tgd">${r.gf}:${r.ga}</span>
      <b class="vz-tpts">${r.pts}</b>
    </li>`;
  }
  return `
    <section class="vz-card vz-table">
      <header class="vz-head"><h3>${v.phase === 'league' ? c.w.table : t('Tabela (zamknięta)')}</h3></header>
      <div class="vz-trow is-head" aria-hidden="true"><span>#</span><span>${t('Gracz')}</span><span>${t('Forma')}</span><span>${t('M')}</span><span>${t('Bramki')}</span><span>${t('Pkt')}</span></div>
      <ol class="vz-tlist">${body}</ol>
    </section>`;
}

function bracketHtml(v, c) {
  const cup = v.cup;
  const labels = TIE_LABELS();
  const byId = Object.fromEntries((cup.ties || []).map((x) => [x.id, x]));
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
      return `<div class="vz-bside${won ? ' is-won' : ''}${lost ? ' is-lost' : ''}${s?.me ? ' is-me' : ''}">
        <span class="vz-bname">${s ? escapeHtml(s.name) : `<i>${t('czeka')}</i>`}</span><b>${score}</b>
      </div>`;
    };
    const st =
      tie.status === 'play'
        ? `<span class="vz-bst is-live">${tie.live ? t('na żywo') : t('w szatni')}</span>`
        : tie.status === 'called'
          ? `<span class="vz-bst is-called">${t('wezwani')}</span>`
          : tie.status === 'done'
            ? `<span class="vz-bst">${tie.wo ? t('walkower') : tie.so ? t('po karnych') : t('koniec')}</span>`
            : `<span class="vz-bst">${t('czeka')}</span>`;
    // TURNIEJ ZNAJOMYCH: the cup match being played is watched from here (not by its own players)
    const mine = tie.a?.me || tie.b?.me;
    const watch = tie.room && !mine ? `<button type="button" class="fx-btn vz-bwatch" data-action="v-watch" data-val="${escapeHtml(tie.room)}">${icon('eye')}<span>${t('Oglądaj')}</span></button>` : '';
    return `<article class="vz-bcard is-${tie.id} is-${tie.status}">
      <header><span>${escapeHtml(labels[tie.id] || tie.id)}</span>${st}</header>
      ${side(tie.a, 'a')}${side(tie.b, 'b')}${watch}
    </article>`;
  };
  const semis = byId.sf1 || byId.sf2;
  return `
    <section class="vz-card vz-bracket${c.drawing ? ' is-drawing' : ''}">
      <header class="vz-head"><h3>${c.w.cup}</h3>${c.drawing ? `<b class="vz-draw-tag">${t('Losowanie!')}</b>` : ''}</header>
      <div class="vz-bgrid${semis ? '' : ' is-final-only'}">
        ${semis ? `<div class="vz-bcol"><span class="vz-bcol-h">${t('Półfinały')}</span>${card(byId.sf1)}${card(byId.sf2)}</div>` : ''}
        <div class="vz-bcol"><span class="vz-bcol-h">${t('Finał')}</span>${card(byId.final)}${byId.third ? card(byId.third) : ''}</div>
      </div>
    </section>`;
}

function rulesHtml(v, c) {
  const r = v.rules || { best: 6, min: 3, pair: 2, cup: 4 };
  return `
    <details class="vz-rules">
      <summary>${icon('book')}<span>${c.w.rules}</span></summary>
      <ul>
        <li>${t('Wygrana 3 pkt, wygrana po karnych 2 pkt, przegrana po karnych 1 pkt, porażka 0.')}</li>
        <li>${t('Liczy się {best} najlepszych wyników. Do pucharu trzeba rozegrać co najmniej {min} mecze.', { best: r.best, min: r.min })}</li>
        <li>${t('Z tym samym rywalem do tabeli liczą się najwyżej {n} mecze.', { n: r.pair })}</li>
        <li>${t('Walkower: kto wyszedł, ma porażkę, a zwycięzca nie dostaje punktów.')}</li>
        <li>${t('Przy równej liczbie punktów decydują: mecz bezpośredni, różnica bramek, więcej goli, kto pierwszy zdobył punkty.')}</li>
        <li>${t('Puchar: czwórka najlepszych, pary półfinałów losowane, potem mecz o 3. miejsce i finał, jeden mecz po drugim. Kto nie stawi się w 3 minuty, przegrywa walkowerem.')}</li>
        ${
          c.friends
            ? `<li>${t('Puchar zaczyna się o czasie ustawionym przez organizatora. Trwające mecze do tabeli są jeszcze dokończone.')}</li>`
            : `<li>${t('Gramy tylko na telefonie, dotykiem. Z podłączonym kontrolerem nie można grać.')}</li>
        <li>${t('Nagrodę odbiera się osobiście: pokaż obsłudze nick i swój kod.')}</li>`
        }
      </ul>
    </details>`;
}
