// ?diag=1: a small read-only panel for checking a device that shows the game differently (a phone's GPU
// / browser): the version, the GPU and the graphics tier, whether the stadium's neighbourhood was built and
// is drawn, the renderer's numbers, and the warnings / errors / shader errors logged since the page loaded.
// Nothing leaves the device; a tap on the panel folds it. Works on the real site too (it only reads).
import { GPU_INFO, LOW_END, STRONG_MOBILE, SOFTWARE_GPU } from '../scene/perfTier.js';

const ON = (() => {
  try {
    return new URLSearchParams(window.location.search).get('diag') === '1';
  } catch {
    return false;
  }
})();

const logs = [];
const note = (kind, args) => {
  const text = args
    .map((a) => (a instanceof Error ? `${a.message}` : typeof a === 'object' ? (() => { try { return JSON.stringify(a).slice(0, 200); } catch { return String(a); } })() : String(a)))
    .join(' ')
    .slice(0, 400);
  logs.push(`${kind}: ${text}`);
  if (logs.length > 40) logs.shift();
};

if (ON) {
  for (const kind of ['warn', 'error']) {
    const orig = console[kind].bind(console);
    console[kind] = (...args) => {
      note(kind.toUpperCase(), args);
      orig(...args);
    };
  }
  window.addEventListener('error', (e) => note('EXC', [e.error || e.message]));
  window.addEventListener('unhandledrejection', (e) => note('REJ', [e.reason]));
}

/** main.js: once the world exists. */
export function attachDiag(world) {
  if (!ON || !world) return;
  const el = document.createElement('pre');
  el.style.cssText =
    'position:fixed;left:4px;top:4px;z-index:99999;max-width:min(560px,calc(100vw - 8px));max-height:calc(100vh - 8px);overflow:auto;margin:0;padding:6px 8px;background:rgba(0,0,0,0.82);color:#bfffbf;font:11px/1.3 monospace;white-space:pre-wrap;pointer-events:auto';
  let folded = false;
  el.addEventListener('click', () => {
    folded = !folded;
    render();
  });
  document.body.appendChild(el);
  const canvas = world.renderer?.domElement;
  canvas?.addEventListener('webglcontextlost', () => note('GL', ['context lost']));
  canvas?.addEventListener('webglcontextrestored', () => note('GL', ['context restored']));
  const render = () => {
    if (folded) {
      el.textContent = 'diag (tap)';
      return;
    }
    const st = world.stadium;
    const sur = st?.surroundings;
    let meshes = 0;
    let visible = 0;

    sur?.group?.traverse((o) => {
      if (!o.isMesh) return;
      meshes++;
      if (o.visible) visible++;
    });
    const r = world.renderer;
    const info = r?.info;
    const gl = r?.getContext?.();
    let glErr = 0;
    try {
      glErr = gl?.getError?.() || 0;
    } catch {
      /* lost */
    }
    const progErr = (info?.programs || []).filter((p) => p?.diagnostics && !p.diagnostics.runnable).length;
    const cam = world.cameraController?.camera || world.camera;
    el.textContent = [
      `v${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '?'}  dpr ${devicePixelRatio}  ${innerWidth}x${innerHeight}`,
      `GPU ${GPU_INFO.renderer || '?'} (${GPU_INFO.tier})`,
      `LOW_END ${LOW_END}  STRONG_MOBILE ${STRONG_MOBILE}  SOFTWARE ${SOFTWARE_GPU}  gl2 ${r?.capabilities?.isWebGL2}`,
      `surroundings: ${sur ? 'built' : 'NONE'}${sur ? ` low=${sur.low} meshes ${meshes} visible ${visible} inScene ${Boolean(sur.group?.parent)} groupVisible ${sur.group?.visible}` : ''}`,
      st?.surroundingsError ? `  error: ${st.surroundingsError.slice(0, 300)}` : '',
      sur?.errors?.length ? `  parts failed: ${sur.errors.join(' | ')}` : '',
      `tableFloor ${Boolean(st?.tableFloor?.parent)}  cam far ${cam?.far} near ${cam?.near}  fog ${world.scene?.fog?.density ?? world.scene?.fog?.far ?? '-'}`,
      `render calls ${info?.render?.calls} tris ${info?.render?.triangles}  programs ${info?.programs?.length} bad ${progErr}  glError ${glErr}`,
      `maxTex ${r?.capabilities?.maxTextures} maxVertexAttribs ${r?.capabilities?.maxAttributes} maxVertexUniforms ${r?.capabilities?.maxVertexUniforms} precision ${r?.capabilities?.precision}`,
      '--- log',
      ...logs.slice(-14),
    ]
      .filter(Boolean)
      .join('\n');
  };
  render();
  setInterval(render, 1500);
}
