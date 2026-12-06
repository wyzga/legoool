// VersusCard: the stare-down before every match (friendly and Twierdza), in the start menu's style.
// For ~3 s our best player (the highest-rated in the red squad) and the opponents' best stand face to face
// as big live 3D minifigs (src/ui/liveMinifig.js, 'hero' framing, turned towards each other). Between
// them a slanted split and a big VS slams in; both lean in with a stern look, flex with gritted teeth
// and roar ('flex' celebration). Then the match intro takes over.
//
// Click / tap / any key / a pad button skips. No live minifigs (weak device): their photos, or for the
// Twierdza clubs (no photos) just the big shirt number. prefers-reduced-motion: no slams or shakes.
//
// API: playVersusCard({ config, audio }) -> Promise (resolves when the card starts leaving; the
// caller starts the intro then, the card fades out over it and removes itself).
import './versusCard.css';
import { mountLiveMinifig } from './liveMinifig.js';
import { WISLA_CREST_URL, escapeHtml, getSurname, isGoalkeeperPlayer } from './playerHelpers.js';
import { isSantaSeason } from '../scene/santaHat.js';
import { t } from '../i18n.js';
import { listGamepads } from '../game/virtualPads.js';

const HOLD_MS = 3000;
const OUT_MS = 450;
const FACE_YAW = 0.62; // turn towards each other (rad, on top of the minifig's own 3/4 view)

const REDUCED = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
const COARSE = () => Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

/** The squad's star: the best rating, an outfield player when it is a tie with the keeper. */
export function bestPlayer(squad) {
  let best = null;
  for (const p of squad || []) {
    if (!p) continue;
    const r = Number(p.ovr) || 0;
    const b = Number(best?.ovr) || 0;
    if (!best || r > b || (r === b && isGoalkeeperPlayer(best) && !isGoalkeeperPlayer(p))) best = p;
  }
  return best;
}

function photoOf(p, team) {
  if (!p) return '';
  const raw = isGoalkeeperPlayer(p) ? p.portraitGk || p.portraitRed : team === 'blue' ? p.portraitBlue : p.portraitRed;
  if (!raw || String(raw).startsWith('data:')) return ''; // the Twierdza clubs' "photos" are just crests
  return `${import.meta.env.BASE_URL}${String(raw).replace(/^\.\//, '')}`;
}

function sideHtml(side, p, team, crest, teamName) {
  const name = escapeHtml(getSurname(p) || p?.surname || p?.display || '');
  const num = escapeHtml(String(p?.num ?? ''));
  const ovr = Number(p?.ovr) || 0;
  const photo = photoOf(p, team);
  return `
    <div class="vs-side vs-${side}">
      <div class="vs-num" aria-hidden="true">${num}</div>
      <div class="vs-fig" data-side="${side}">
        ${photo ? `<img class="vs-photo" src="${photo}" alt="" decoding="async" />` : ''}
      </div>
      <div class="vs-plate">
        <div class="vs-team">
          ${crest ? `<img class="vs-crest" src="${crest}" alt="" decoding="async" />` : ''}
          <span>${escapeHtml(teamName)}</span>
        </div>
        <div class="vs-name"><b>${num}</b><span>${name}</span></div>
        ${ovr ? `<div class="vs-ovr"><b>${ovr}</b><span>${t('OCENA')}</span></div>` : ''}
      </div>
    </div>`;
}

/**
 * Show the card for a match config ({ redSquad, blueSquad, mode, fortress }).
 * @returns {Promise<void>} resolves when the card starts leaving (start the intro then)
 */
export function playVersusCard({ config, audio = null } = {}) {
  const red = bestPlayer(config?.redSquad);
  const blue = bestPlayer(config?.blueSquad);
  if (!red || !blue) return Promise.resolve();

  const club = config?.mode === 'fortress' ? config.fortress?.club : null;
  const reduced = REDUCED();
  const hat = isSantaSeason() ? 'santa' : '';

  const el = document.createElement('div');
  el.className = `vs-card${reduced ? ' is-reduced' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('{a} kontra {b}', { a: getSurname(red), b: getSurname(blue) }));
  if (club?.ui?.color) el.style.setProperty('--vs-b', club.ui.color);
  el.innerHTML = `
    <div class="vs-bg vs-bg-a"></div>
    <div class="vs-bg vs-bg-b"></div>
    <div class="vs-rays" aria-hidden="true"></div>
    ${sideHtml('a', red, 'red', WISLA_CREST_URL, club ? 'Wisła Kraków' : t('Czerwoni'))}
    ${sideHtml('b', blue, 'blue', club?.crestUrl || (club ? '' : WISLA_CREST_URL), club ? club.name : t('Niebiescy'))}
    <div class="vs-split" aria-hidden="true"></div>
    <div class="vs-mark" aria-hidden="true"><span>V</span><span>S</span></div>
    <div class="vs-kicker">${escapeHtml(club ? t('Twierdza Reymonta · mecz {n}/17', { n: config.fortress.matchNo }) : t('Mecz towarzyski'))}</div>
    <div class="vs-flash" aria-hidden="true"></div>`;
  document.body.appendChild(el);

  // the two stars, turned towards each other
  const maxTile = COARSE() ? 720 : 1100;
  const mounts = [];
  for (const [side, p, team, yaw] of [
    ['a', red, 'red', FACE_YAW],
    ['b', blue, 'blue', -FACE_YAW],
  ]) {
    const host = el.querySelector(`.vs-fig[data-side="${side}"]`);
    const m = mountLiveMinifig(host, {
      player: p,
      team,
      isGK: isGoalkeeperPlayer(p),
      framing: 'hero',
      fps: 0,
      sound: false,
      maxTile,
      yaw,
      hat,
    });
    if (m) {
      mounts.push(m);
      host.classList.add('has-mount');
      if (!reduced) setTimeout(() => m.celebrate('flex', { sound: false }), side === 'a' ? 80 : 220);
    }
  }

  // the VS slam: a crunch of bricks
  const slamTimer = setTimeout(() => {
    try {
      audio?.playBrickCrunch?.(0.5);
    } catch {
      /* cosmetic */
    }
  }, 430);

  return new Promise((resolve) => {
    let done = false;
    const t0 = performance.now();
    let raf = 0;
    const padBase = new Set();
    const pads = () => {
      try {
        return listGamepads();
      } catch {
        return [];
      }
    };
    for (const gp of pads()) gp.buttons.forEach((b, i) => b.pressed && padBase.add(`${gp.index}:${i}`));

    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(slamTimer);
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey, true);
      el.removeEventListener('pointerdown', onPointer);
      el.classList.add('is-out');
      resolve();
      setTimeout(() => {
        for (const m of mounts) m.destroy();
        el.remove();
      }, OUT_MS + 60);
    };
    // the key / click that started the match must not skip it: give it a moment
    const armed = () => performance.now() - t0 > 350;
    const onKey = (e) => {
      if (e.repeat || !armed()) return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    const onPointer = () => armed() && finish();
    const pollPad = () => {
      if (done) return;
      for (const gp of pads()) {
        gp.buttons.forEach((b, i) => {
          const k = `${gp.index}:${i}`;
          if (!b.pressed) padBase.delete(k);
          else if (!padBase.has(k) && armed()) finish();
        });
      }
      raf = requestAnimationFrame(pollPad);
    };
    window.addEventListener('keydown', onKey, true);
    el.addEventListener('pointerdown', onPointer);
    raf = requestAnimationFrame(pollPad);
    const timer = setTimeout(finish, HOLD_MS);
  });
}
