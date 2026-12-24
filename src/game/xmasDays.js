// ŚWIĄTECZNA SCENA (scene/xmas/xmasFilm.js): when it is shown. Once for every player (this browser), the first
// time the game is opened between 24 and 26 December, the player's own date. ?swieta=1 plays it on any day (and
// does not count as seen), ?swieta=0 never.
export const XMAS_FILM_DAYS = Object.freeze({ month: 12, from: 24, to: 26 });
export const XMAS_SEEN_KEY = 'hwg-xmas-film';

/** The year whose Christmas it is on `date` (local time), or 0 outside 24-26 December. Pure. */
export function xmasFilmYear(date = new Date()) {
  const D = XMAS_FILM_DAYS;
  const d = date.getDate();
  return date.getMonth() + 1 === D.month && d >= D.from && d <= D.to ? date.getFullYear() : 0;
}

/** Does it play now? seen: the year stored when it was last watched; param: the link's ?swieta. Pure. */
export function xmasFilmDue({ date = new Date(), seen = null, param = null } = {}) {
  if (param === '1') return true;
  if (param === '0') return false;
  const year = xmasFilmYear(date);
  return year > 0 && Number(seen) !== year;
}

const read = () => {
  try {
    return localStorage.getItem(XMAS_SEEN_KEY);
  } catch {
    return null;
  }
};
const param = () => {
  try {
    return new URLSearchParams(window.location.search).get('swieta');
  } catch {
    return null;
  }
};

export const xmasFilmWaits = () => xmasFilmDue({ seen: read(), param: param() });

/** Watched (or skipped): not again this Christmas. */
export function markXmasFilmSeen(date = new Date()) {
  const year = xmasFilmYear(date);
  if (!year) return;
  try {
    localStorage.setItem(XMAS_SEEN_KEY, String(year));
  } catch {
    /* no storage: it will play again */
  }
}
