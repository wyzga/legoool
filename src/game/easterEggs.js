// Easter eggs switched on only by a parameter in the link (nothing in the menus points at them).
//   ?lysy  the Młyn's capo on his nest is bald ("Łysy po krakosku"): scene/capo.js shaves him, and the
//          pre-match intro cuts away to him with a camera move round the nest and a caption
//          (scene/introShots.js CAPO_SHOT, scene/introCinematic.js).

/** The nickname on the intro caption: a name, the same in every language. */
export const LYSY_NICK = 'Łysy po krakosku';

/** ?lysy in the page's link (any value, also a bare ?lysy). */
export function isLysyEgg() {
  try {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('lysy');
  } catch {
    return false;
  }
}
