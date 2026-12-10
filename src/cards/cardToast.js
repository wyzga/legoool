// ZDOBYŁEŚ KARTĘ! — the in-match note that a goal earned a Wisła Cards card (cardProgress.awardGoal).
// A gold strip at the top centre (clear of the scorebug top-left and the goal banner at the bottom), a moment
// after the goal so the GOOOL comes first: the sealed pack, the line, "Odkryj w menu OSIĄGNIĘĆ". The card stays
// a surprise until the pack is opened (only a Golden / Silver tag gives the rarity away). Two cards from one
// goal (Duda's base card and his Golden) come one after the other.
import './cardToast.css';
import { CROWN_SVG } from './cardsScreen.js';
import { t } from '../i18n.js';

const DELAY_MS = 2600; // after the goal: the banner and the PA call first
const SHOW_MS = 5200;
const GAP_MS = 450;

const asset = (path) => `${import.meta.env.BASE_URL}assets/wislacards/${path}`;

let root = null;
let queue = [];
let busy = false;
let timer = 0;

function ensureRoot() {
  if (root) return root;
  root = document.createElement('div');
  root.className = 'ct-root';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  (document.getElementById('hud-layer') || document.body).appendChild(root);
  return root;
}

function next() {
  const card = queue.shift();
  if (!card) {
    busy = false;
    return;
  }
  busy = true;
  const el = ensureRoot();
  const tag = card.rarity === 'golden' ? t('Golden') : card.rarity === 'silver' ? t('Silver · Legenda') : '';
  el.className = `ct-root is-${card.rarity}`;
  el.innerHTML = `
    <div class="ct-card">
      <span class="ct-pack" style="background-image:url('${asset('pack/front.webp')}')"></span>
      <span class="ct-body">
        <span class="ct-kicker"><span class="ct-crown">${CROWN_SVG}</span>${t('Osiągnięcie')}${tag ? `<b class="ct-tag">${tag}</b>` : ''}</span>
        <span class="ct-title">${t('Zdobyłeś kartę!')}</span>
        <span class="ct-sub">${t('Odkryj w menu OSIĄGNIĘĆ')}</span>
      </span>
    </div>`;
  void el.offsetWidth;
  el.classList.add('is-visible');
  timer = setTimeout(() => {
    el.classList.remove('is-visible');
    timer = setTimeout(next, GAP_MS + 350);
  }, SHOW_MS);
}

/** The cards a goal just earned: one note each, after the goal's own show. */
export function showCardToast(cards, { delayMs = DELAY_MS } = {}) {
  if (!cards?.length || typeof document === 'undefined') return;
  queue.push(...cards);
  if (busy) return;
  busy = true;
  timer = setTimeout(next, delayMs);
}

/** Leaving the match: nothing left hanging over the menu. */
export function clearCardToast() {
  clearTimeout(timer);
  queue = [];
  busy = false;
  root?.classList.remove('is-visible');
}
