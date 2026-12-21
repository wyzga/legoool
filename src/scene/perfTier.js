// Device & GPU tier for the heavy 3D settings.
//
// Phones and weak / integrated / software desktop GPUs (LOW_END) get a lower canvas DPR cap,
// a 1024 PCF shadow map instead of 2048 soft, no decorative point lights, thinner crowd density,
// and post FX starting at 'low' (or 'off' on software renderers).
//
// URL ?perf=low | high overrides all automatic detection (testing either tier on any machine).
// LegoNightWorld calls initPerfTier(renderer.getContext()) right after creating the WebGLRenderer
// so GPU detection inspects the exact context (including powerPreference) with zero extra contexts.

const SOFTWARE_GPU_RE =
  /SwiftShader|llvmpipe|softpipe|Basic Render Driver|Mesa OffScreen|\bWARP\b|Software Rasterizer/i;

const DISCRETE_GPU_RE =
  /\b(?:RTX|GTX|Quadro|Tesla|TITAN)\b|\bRadeon(?:\(TM\))?\s+(?:RX|PRO|VII|R9|Vega\s*(?:56|64|FE))\b|\bArc(?:\(TM\))?\s+[AB]\d{3}\b|\bApple\s+M\d/i;

const INTEGRATED_OR_WEAK_GPU_RE =
  /\bIntel\b|\bRadeon(?:\(TM\))?\s+(?:Graphics\b|Vega\b|R[2-7]\b|HD\s+[2-7]\d{3}\b|\d{3}M\b)|\bAMD\s+Radeon\s+\d{3}M\b|\bGeForce\s+(?:MX\d+|GT\s*\d+|GTS\s*\d+|[6-9]\d0M)\b|VMware|SVGA3D|VirtualBox|Parallels|\bMali-|\bAdreno\b|\bPowerVR\b/i;

// Flagship-class phone GPUs (Snapdragon 8 Gen 1 and later, Dimensity 9000+, Tensor G2+, Exynos 2200+):
// these take the full tier with its light effects. The automatic ladder (postfx.js) is the safety net: a
// phone that cannot hold the frame rate steps down within seconds and remembers where it settled.
const STRONG_MOBILE_GPU_RE =
  /\bAdreno\s*\(TM\)\s*(?:7[3-9]\d|8\d\d)\b|\bImmortalis\b|\bMali-G(?:71[05]|720|725|925)\b|\bXclipse\s*9\d\d\b/i;

/**
 * A phone strong enough for the full tier. iPhones hide their GPU ("Apple GPU"), so they go by the screen:
 * 390 x 844 pt and larger is an iPhone 12 or later (A14+); the 375 / 414 pt wide ones (up to the 11, and the
 * minis) stay low.
 */
export function isStrongMobile(rendererStr, env = null) {
  const renderer = typeof rendererStr === 'string' ? rendererStr : '';
  if (STRONG_MOBILE_GPU_RE.test(renderer)) return true;
  try {
    const ua = env?.userAgent ?? navigator.userAgent ?? '';
    const sw = env?.screenWidth ?? screen.width;
    const sh = env?.screenHeight ?? screen.height;
    if (/iPhone/.test(ua) && /Apple/i.test(renderer)) {
      const short = Math.min(sw, sh);
      return short >= 390 && short !== 414 && Math.max(sw, sh) >= 844;
    }
  } catch {
    /* no navigator */
  }
  return false;
}

export function isMobileDevice() {
  try {
    if (navigator.userAgentData?.mobile) return true;
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) return true;
    return Boolean(window.matchMedia?.('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820);
  } catch {
    return false;
  }
}

/** URL ?perf=low | high override, or null when automatic detection is active. */
export function getPerfOverride() {
  try {
    const p = new URLSearchParams(window.location.search).get('perf');
    if (p === 'low' || p === 'high') return p;
  } catch {
    /* no location */
  }
  return null;
}

/**
 * Classify a WebGL RENDERER / UNMASKED_RENDERER_WEBGL string.
 * Pure helper so tests and runtime share the exact same rules.
 */
export function classifyGpuRenderer(rendererStr) {
  const renderer = typeof rendererStr === 'string' ? rendererStr.trim() : '';
  if (!renderer) {
    return { tier: 'unknown', weak: false, software: false, renderer: '' };
  }
  if (SOFTWARE_GPU_RE.test(renderer)) {
    return { tier: 'software', weak: true, software: true, renderer };
  }
  if (DISCRETE_GPU_RE.test(renderer)) {
    return { tier: 'discrete', weak: false, software: false, renderer };
  }
  if (INTEGRATED_OR_WEAK_GPU_RE.test(renderer)) {
    return { tier: 'integrated', weak: true, software: false, renderer };
  }
  return { tier: 'unknown', weak: false, software: false, renderer };
}

/** Read the best available GPU renderer string from an existing WebGL context. */
export function readWebGLRenderer(gl) {
  if (!gl) return '';
  try {
    const dbg = gl.getExtension?.('WEBGL_debug_renderer_info');
    if (dbg) {
      const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim()) return unmasked.trim();
    }
    const masked = gl.getParameter?.(gl.RENDERER);
    return typeof masked === 'string' ? masked.trim() : '';
  } catch {
    return '';
  }
}

const initialOverride = getPerfOverride();
const initialMobile = isMobileDevice();

// Live ES module bindings updated once initPerfTier(gl) inspects the real WebGL context.
export let GPU_INFO = { tier: 'unknown', weak: false, software: false, renderer: '' };
export let LOW_END = initialOverride === 'low' ? true : initialOverride === 'high' ? false : initialMobile;
export let SOFTWARE_GPU = false;
// Keep automatic Ultra conservative. Unknown/masked renderers and phones keep their old defaults.
export let ULTRA_GPU = false;

// Strong AMD cards, about an RTX 2060 and up: RX 5700, RX 6600 to 6950, RX 7600 to 7900, RX 9060 and later
// (laptop M / S ones too), Radeon VII, Radeon PRO W6600 / W7600 and up. Not the RX 5500 / 5600, 6400 / 6500,
// 7400 / 7500, the Radeon Pro 5000 series in Macs, nor any integrated Radeon (those are "... Graphics").
const ULTRA2_RADEON_RE =
  /\bRadeon(?:\(TM\))?\s+(?:(?:RX\s*(?:57\d\d|6[6-9]\d\d|7[6-9]\d\d|9\d[6-9]\d)|PRO\s+W(?:6[6-9]\d\d|7[6-9]\d\d))(?!\d)|VII\b)/i;

/** 'RTX' | 'Radeon' for a card that gets Ultra 2.0, else ''. */
export function ultra2Brand(name) {
  if (typeof name !== 'string' || SOFTWARE_GPU_RE.test(name) || /virtualbox|vmware|parallels/i.test(name)) return '';
  if (/\bNVIDIA\b/i.test(name) && /\bRTX\b/i.test(name)) return 'RTX';
  if (/\b(?:AMD|ATI)\b/i.test(name) && ULTRA2_RADEON_RE.test(name)) return 'Radeon';
  return '';
}

// Only the adapter backing this canvas counts (in particular on hybrid laptops).
export function supportsUltra2(name) {
  return ultra2Brand(name) !== '';
}

export function supportsUltra(renderer, mobile = false) {
  if (mobile || classifyGpuRenderer(renderer).tier !== 'discrete') return false;
  return /\bRTX\s*(?:20[678]\d|[3-5]0[5-9]\d)\b/i.test(renderer)
    || /\bRX\s*(?:6[6-9]\d\d|7[6-9]\d\d|90[6-9]\d)\b/i.test(renderer)
    || /\bArc(?:\(TM\))?\s+(?:A7\d\d|B5\d\d)\b/i.test(renderer)
    || /\bApple M[2-9] (?:Pro|Max|Ultra)\b/i.test(renderer);
}

/** A phone with a flagship-class GPU (isStrongMobile): the full tier, full stands. */
export let STRONG_MOBILE = false;
/** Highest canvas device-pixel ratio: the post FX scene target of the 'low' tier is 1.25 anyway. */
export let MAX_PIXEL_RATIO = LOW_END ? 1.25 : 2;

/**
 * Finalise the performance tier from the game's real WebGL context.
 * Must be called before NightStadium / PostFX / WeatherFx read LOW_END.
 */
export function initPerfTier(gl) {
  const override = getPerfOverride();
  const mobile = isMobileDevice();
  const rendererStr = readWebGLRenderer(gl);
  const info = classifyGpuRenderer(rendererStr);

  GPU_INFO = info;
  ULTRA_GPU = !override && supportsUltra(rendererStr, mobile);
  SOFTWARE_GPU = override === 'high' ? false : info.software;
  const strongMobile = mobile && !info.software && isStrongMobile(rendererStr);
  STRONG_MOBILE = strongMobile && override !== 'low';
  LOW_END = override === 'low' ? true : override === 'high' ? false : strongMobile ? false : mobile || info.weak;
  // (a phone's screen is small and dense: 1.5 is the post FX scene cap of the top level anyway)
  MAX_PIXEL_RATIO = SOFTWARE_GPU ? 1 : LOW_END ? 1.25 : strongMobile ? 1.5 : 2;
  if (!override && strongMobile) console.info(`[perf] strong phone GPU (${info.renderer}) -> full tier`);

  if (!override && !mobile && info.weak) {
    console.info(
      `[perf] ${info.tier} GPU detected (${info.renderer}) -> ${SOFTWARE_GPU ? 'software' : 'low'} tier`
    );
  }
  return {
    lowEnd: LOW_END,
    ultra: ULTRA_GPU,
    software: SOFTWARE_GPU,
    maxPixelRatio: MAX_PIXEL_RATIO,
    override,
    mobile,
    strongMobile,
    gpu: GPU_INFO,
  };
}

export function isLowEnd() {
  return LOW_END;
}

export function isSoftwareGpu() {
  return SOFTWARE_GPU;
}

export function getMaxPixelRatio() {
  return MAX_PIXEL_RATIO;
}

export function getGpuInfo() {
  return GPU_INFO;
}
