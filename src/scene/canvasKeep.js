// Leaving the app in the middle of a match (a phone switching apps, the screen going dark): the system
// may take the GPU away from the page. WebGL comes back by itself (three.js uploads every texture again),
// but a GPU-backed 2D canvas comes back EMPTY (Chrome fires 'contextlost' / 'contextrestored' on it).
// The game paints most of its textures on 2D canvases once (kit prints, the kit atlases, faces, flags,
// boards, the fans' looks), so after the return those uploads read transparent black: black figures,
// black stands.
//
// A canvas the page keeps off screen (every texture canvas) therefore asks for a CPU-backed 2D context
// (willReadFrequently), which nothing outside the page can wipe. Painting them on the CPU is cheap: they
// are small and repainted seldom. A caller that names willReadFrequently itself keeps its choice (the goal
// clips copy the 3D picture every frame, that stays on the GPU), and so does every canvas already in the
// page when it asks (what the player looks at).
const KEY = '__hwgCanvasKeep';

export function installCanvasKeep(proto = globalThis.HTMLCanvasElement?.prototype) {
  if (!proto || proto[KEY]) return false;
  const getContext = proto.getContext;
  proto.getContext = function (type, options) {
    if (type === '2d' && !this.isConnected && !(options && 'willReadFrequently' in options)) {
      options = { ...(options || {}), willReadFrequently: true };
    }
    return getContext.call(this, type, options);
  };
  Object.defineProperty(proto, KEY, { value: true });
  return true;
}

installCanvasKeep();
