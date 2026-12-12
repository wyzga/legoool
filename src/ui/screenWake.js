// EKRAN NIE GAŚNIE: while something plays on its own (the pre-match intro, a match, the goal replays and
// celebrations, training, a comeback) nobody touches the phone, so it dimmed and went to sleep mid-intro. The
// Screen Wake Lock keeps it on in those modes while the page is visible; in the menus the screen sleeps as usual.
// (onlineScreen.js keeps its own lock in the Strefa lobby; the browser drops every lock when the page is hidden.)

const RETRY_SEC = 10; // a refused request (no support, battery saver) is asked again this much later

let lock = null;
let asking = false;
let retryAt = 0;

/** Call every frame (cheap): want = the current mode is one that plays on its own. */
export function keepScreenOn(want, nowSec) {
  const api = typeof navigator !== 'undefined' ? navigator.wakeLock : null;
  if (!api?.request) return;
  const on = Boolean(want) && document.visibilityState === 'visible';
  if (on) {
    if ((lock && !lock.released) || asking || nowSec < retryAt) return;
    asking = true;
    Promise.resolve(api.request('screen'))
      .then((l) => {
        lock = l || null;
      })
      .catch(() => {
        lock = null;
        retryAt = nowSec + RETRY_SEC;
      })
      .finally(() => {
        asking = false;
      });
  } else if (lock && !lock.released) {
    lock.release().catch(() => {});
    lock = null;
  }
}
