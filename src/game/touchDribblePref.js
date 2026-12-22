// PIŁKA ODKLEJONA OD NOGI (dribbleTouch.js): the player's choice in Ustawienia, "Prowadzenie piłki".
// On by default in the matches this page runs itself; an online match never has it (the server decides there).
// URL ?dotyk=0 | 1 overrides the saved choice for this visit (tests, comparing the two).
const KEY = 'hwg-touch-dribble';

function read() {
  try {
    const q = new URLSearchParams(window.location.search).get('dotyk');
    if (q === '0' || q === '1') return q === '1';
  } catch {
    /* no page: tests */
  }
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

let on = read();

export function isTouchDribble() {
  return on;
}

export function toggleTouchDribble() {
  on = !on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* private mode: this visit only */
  }
  return on;
}
