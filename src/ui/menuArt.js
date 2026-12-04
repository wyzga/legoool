// Seasonal key art behind the loading screen and the start menu (public/assets/keyart):
//   keyart-xmas  during the Christmas season (santaHat.js SANTA_SEASON, 3-26 December; ?xmas=1/0 forces it)
//   keyart-rain  the rest of the year
// Each comes as <name>.jpg / .webp (1920x1080) and <name>-mobile.webp (1080x1350, portrait).
// index.html picks the same file in an inline script (window.__hwgKeyart) before the bundle loads.
import { isSantaSeason } from '../scene/santaHat.js';

export function menuArtName(date = new Date()) {
  return isSantaSeason(date) ? 'keyart-xmas' : 'keyart-rain';
}
