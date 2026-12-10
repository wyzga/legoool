// WISŁA CARDS: what this device has earned, kept in localStorage.
//   packs   cards earned by a goal and still in their sealed pack (OSIĄGNIĘCIA opens them, oldest first)
//   owned   cards opened into the album
// A card is earned once: a second goal by the same man earns nothing new. Listeners hear every change (the menu
// tile's badge, the screen).
import { CARDS, CARD_BY_ID, cardsForGoal } from './catalog.js';

const KEY = 'hwg-cards-v1';

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const keep = (list) => (Array.isArray(list) ? list.filter((id) => CARD_BY_ID.has(id)) : []);
    const owned = keep(raw.owned);
    return { owned, packs: keep(raw.packs).filter((id) => !owned.includes(id)) };
  } catch (e) {
    return { owned: [], packs: [] };
  }
}

class CardProgress {
  constructor() {
    this.state = read();
    this.listeners = new Set();
  }

  _save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch (e) {
      /* private mode / storage full: lasts until the page closes */
    }
    for (const fn of this.listeners) fn(this);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get total() {
    return CARDS.length;
  }

  get ownedCount() {
    return this.state.owned.length;
  }

  get packCount() {
    return this.state.packs.length;
  }

  isOwned(id) {
    return this.state.owned.includes(id);
  }

  isPacked(id) {
    return this.state.packs.includes(id);
  }

  /** The next sealed pack's card, or null. */
  nextPack() {
    return CARD_BY_ID.get(this.state.packs[0]) || null;
  }

  /** A goal: the cards it earns that this device does not have yet go into sealed packs. Returns them. */
  awardGoal(goal, ctx) {
    const fresh = cardsForGoal(goal, ctx).filter((c) => c && !this.isOwned(c.id) && !this.isPacked(c.id));
    if (!fresh.length) return [];
    this.state.packs.push(...fresh.map((c) => c.id));
    this._save();
    return fresh;
  }

  /** The pack was opened and the card put in the album. */
  collect(id) {
    if (!CARD_BY_ID.has(id)) return;
    this.state.packs = this.state.packs.filter((p) => p !== id);
    if (!this.state.owned.includes(id)) this.state.owned.push(id);
    this._save();
  }

  /** Debug (?debug=1): earn a card without the goal. */
  grant(id) {
    if (!CARD_BY_ID.has(id) || this.isOwned(id) || this.isPacked(id)) return false;
    this.state.packs.push(id);
    this._save();
    return true;
  }

  reset() {
    this.state = { owned: [], packs: [] };
    this._save();
  }
}

export const cardProgress = new CardProgress();
