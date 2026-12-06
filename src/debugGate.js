// Debug URL flags (?debug=1: window.__* test hooks incl. the online client; ?supershot=fill: endless
// super shots) work in dev, on localhost and on the test site (/hejwislagoool-test/) only. On the real
// site they are dropped from the address before any module reads it. Imported first by main.js.
const DEBUG_PARAMS = ['debug', 'supershot'];

function debugAllowed() {
  if (import.meta.env.DEV) return true;
  const { hostname, pathname } = window.location;
  return hostname === 'localhost' || hostname === '127.0.0.1' || pathname.startsWith('/hejwislagoool-test/');
}

if (typeof window !== 'undefined' && !debugAllowed()) {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const p of DEBUG_PARAMS) {
      if (url.searchParams.has(p)) {
        url.searchParams.delete(p);
        changed = true;
      }
    }
    if (changed) window.history.replaceState(window.history.state, '', url);
  } catch {
    /* leave the address as it is */
  }
}
