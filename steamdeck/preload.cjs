// Runs before the game's own scripts. A Steam Deck is usually set to English, and the game would follow
// the system's language: the club's game starts in Polish instead, until the player picks a language in the
// menu (PL / EN, saved under the same key the game reads: index.html, src/i18n.js).
'use strict';

try {
  if (/^https?:$/.test(location.protocol) && !localStorage.getItem('hwg-lang')) localStorage.setItem('hwg-lang', 'pl');
} catch {
  /* no storage: the game picks the language itself */
}
