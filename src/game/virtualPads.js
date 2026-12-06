// Pads that are not USB / Bluetooth devices but look like one to the game: the phone used as a pad
// (net/phonePad.js) is a Gamepad-API-shaped object registered here. Everything that reads pads goes
// through listGamepads(), so menus, the match, the intro and the versus card all see it.
export const virtualPads = new Set();

/** Connected virtual pads first, then the browser's own (navigator.getGamepads()). */
export function listGamepads() {
  const out = [];
  for (const p of virtualPads) if (p?.connected) out.push(p);
  try {
    const real = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null;
    for (const p of real || []) if (p) out.push(p);
  } catch {
    /* no Gamepad API */
  }
  return out;
}
