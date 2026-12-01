// Device tier for the heavy 3D settings. Phones (LOW_END) get a canvas at the post-FX scene
// resolution instead of the full screen DPR, a 1024 PCF shadow map instead of 2048 soft, no
// decorative point lights, and post FX starting at 'low' (it can still step down to 'lite').
// URL ?perf=low | high overrides the detection (testing a phone setup on a desktop and back).

export function isMobileDevice() {
  try {
    if (navigator.userAgentData?.mobile) return true;
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) return true;
    return Boolean(window.matchMedia?.('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820);
  } catch {
    return false;
  }
}

export const LOW_END = (() => {
  try {
    const p = new URLSearchParams(window.location.search).get('perf');
    if (p === 'low') return true;
    if (p === 'high') return false;
  } catch {
    /* no location */
  }
  return isMobileDevice();
})();

/** Highest canvas device-pixel ratio: the post FX scene target of the 'low' tier is 1.25 anyway. */
export const MAX_PIXEL_RATIO = LOW_END ? 1.25 : 2;
