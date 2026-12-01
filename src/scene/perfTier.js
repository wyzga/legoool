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
  SOFTWARE_GPU = override === 'high' ? false : info.software;
  LOW_END = override === 'low' ? true : override === 'high' ? false : mobile || info.weak;
  MAX_PIXEL_RATIO = SOFTWARE_GPU ? 1 : LOW_END ? 1.25 : 2;

  if (!override && !mobile && info.weak) {
    console.info(
      `[perf] ${info.tier} GPU detected (${info.renderer}) -> ${SOFTWARE_GPU ? 'software' : 'low'} tier`
    );
  }
  return {
    lowEnd: LOW_END,
    software: SOFTWARE_GPU,
    maxPixelRatio: MAX_PIXEL_RATIO,
    override,
    mobile,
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
