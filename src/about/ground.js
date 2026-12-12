// O GRZE, "Lądujesz na Reymonta 22": the game's own night stadium (scene/stadium.js NightStadium: the brick
// model, the neighbourhood, floodlights, LED boards, the starry sky) with nobody in it, on a canvas of its own
// inside the pinned .land-pin box.
//
//   the landing   the section is taller than the screen and its box sticks to it: how far the page has scrolled
//                 through the section (0..1) is where the camera is on its way down, from high above the roofs in
//                 a turn round the stadium to the centre spot, eyes at a figure's height.
//   looking round once down, the mouse turns the head (left / right edge of the screen = far left / right, up =
//                 the roofs and the stars); a finger or the pen drags the view sideways; the arrow keys turn it
//                 when the canvas has the focus.
//
// Nothing is drawn while the section is off screen. With reduced motion there is no flight: the camera stands on
// the centre spot from the start (the section is one screen tall then, about.css).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { NightStadium } from '../scene/stadium.js';

const BASE = import.meta.env.BASE_URL;
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
const EYE_Y = 2.05; // eyes above the grass (a figure is 2.35 tall)
const SKY_Y = 128; // where the flight starts
const SKY_R = 74; // ...and how far out from the landing spot
const LAND_X = -7.5; // the landing spot: a few steps short of the centre spot, where the ball waits
const TURN = 2.5; // rad of the turn round the stadium on the way down
const LAND_AT = 0.72; // share of the section's scroll at which the feet touch the grass
const UNIT_M = 1.75; // metres in a game unit (the pitch is 60 units long)
const LOOK_YAW = 1.95; // rad the mouse turns the head either way
const LOOK_UP = 0.72; // rad up at the top edge of the screen
const LOOK_DOWN = 0.2; // ...and down at the bottom edge
const NAVY = 0x070d26; // the night here is the page's navy, not the game's near-black
const FOG = 0x0b1538;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const reducedMQ = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const reduced = () => Boolean(reducedMQ?.matches);

/** The stands stay empty: nothing of the crowd is loaded or built (NightStadium only asks for these). */
const NO_CROWD = {
  kit: null,
  empty: true,
  async init() {},
  update() {},
  setMatchCutaway() {},
  setEmpty() {},
  dispose() {},
};

/** The match ball on the centre spot (as scene/ballMesh.js: centred, scaled to the game's radius). */
async function centreBall(loader) {
  try {
    const gltf = await loader.loadAsync(`${BASE}assets/ball.glb`);
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    model.position.sub(box.getCenter(new THREE.Vector3()));
    const ball = new THREE.Group();
    ball.add(model);
    ball.scale.setScalar(0.44 / (Math.max(size.x, size.y, size.z) * 0.5 || 1));
    ball.position.set(0, 0.44, 0); // on the centre spot
    ball.rotation.set(0.5, 0.9, 0.2);
    return ball;
  } catch {
    return null;
  }
}

/**
 * @param {object} o
 * @param {HTMLElement} o.section the tall .landing section
 * @param {HTMLElement} o.pin its sticky box
 * @param {HTMLCanvasElement} o.canvas
 * @param {(state: { metres: number, landed: boolean }) => void} [o.onState] the height above the grass and
 *   whether the camera stands on it, whenever one of them changes
 * @returns {Promise<boolean>} false: no WebGL or the stadium did not load (the caller shows the picture)
 */
export async function createGround({ section, pin, canvas, onState }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch {
    return false;
  }
  const PX_CAP = IS_MOBILE ? 1.25 : 1.5;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9; // (the game: 0.98; a shade darker for the empty night)
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 900);
  camera.rotation.order = 'YXZ';
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const stadium = new NightStadium({ cutawaySide: 1 });
  stadium.crowd = NO_CROWD;
  try {
    await stadium.init(scene, loader, null, Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4));
  } catch (err) {
    console.info('[about] stadium off:', err?.message || err);
    renderer.dispose();
    return false;
  }
  if (!stadium.stadiumModel) {
    renderer.dispose();
    return false;
  }
  stadium.setMatchCutaway(false); // every stand whole: we stand in the middle of them
  scene.background = new THREE.Color(NAVY);
  if (scene.fog) scene.fog.color.setHex(FOG);
  const ball = await centreBall(loader);
  if (ball) scene.add(ball);

  // ---- the size of the box
  let W = 0;
  let H = 0;
  const resize = () => {
    const w = pin.clientWidth;
    const h = pin.clientHeight;
    const pr = Math.min(window.devicePixelRatio || 1, PX_CAP);
    if (w === W && h === H && pr === renderer.getPixelRatio()) return;
    W = w;
    H = h;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    camera.aspect = W / Math.max(1, H);
    // (a tall phone: a wider angle, so there is still a stadium left and right)
    camera.fov = camera.aspect < 0.8 ? 74 : camera.aspect < 1.2 ? 64 : 55;
    camera.updateProjectionMatrix();
  };

  // ---- looking round
  const look = { yaw: 0, pitch: 0.1, toYaw: 0, toPitch: 0.1, drag: 0, keys: 0, keyPitch: 0 };
  let landed = false;
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = pin.getBoundingClientRect();
      if (e.clientY < r.top || e.clientY > r.bottom) return;
      const nx = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
      const ny = ((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1;
      look.toYaw = -nx * LOOK_YAW;
      look.toPitch = ny < 0 ? -ny * LOOK_UP : -ny * LOOK_DOWN;
    },
    { passive: true }
  );
  // a finger / the pen: drag sideways (up and down stays the page's scroll, about.css touch-action: pan-y)
  let dragId = null;
  let dragX = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || !landed) return;
    dragId = e.pointerId;
    dragX = e.clientX;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragId) return;
    look.drag += ((e.clientX - dragX) / Math.max(1, W)) * 2.6;
    dragX = e.clientX;
  });
  const endDrag = (e) => {
    if (e.pointerId === dragId) dragId = null;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('keydown', (e) => {
    if (!landed) return;
    if (e.key === 'ArrowLeft') look.keys += 0.35;
    else if (e.key === 'ArrowRight') look.keys -= 0.35;
    else if (e.key === 'ArrowUp') look.keyPitch = Math.min(LOOK_UP, look.keyPitch + 0.14);
    else if (e.key === 'ArrowDown') look.keyPitch = Math.max(-LOOK_DOWN, look.keyPitch - 0.14);
    else return;
    e.preventDefault();
  });

  // ---- one frame
  const dir = new THREE.Vector3();
  const fwd = new THREE.Vector3(1, 0, 0); // on landing: toward the east goal and the Młyn behind it
  let seen = false;
  let last = 0;
  let raf = 0;
  let shownMetres = -1;
  let shownLanded = null;

  const frame = (now) => {
    raf = seen ? requestAnimationFrame(frame) : 0;
    const dt = last ? Math.min(Math.max((now - last) / 1000, 0.001), 0.05) : 1 / 60;
    last = now;
    resize();
    if (W < 2 || H < 2) return;

    // how far down: 0 = up in the sky, 1 = on the grass
    const r = section.getBoundingClientRect();
    const span = Math.max(1, r.height - H);
    const p = reduced() || span < H * 0.25 ? 1 : clamp01(-r.top / span);
    const q = clamp01(p / LAND_AT);
    const fall = (1 - q) ** 1.85; // quick out of the sky, slow onto the grass
    const y = EYE_Y + (SKY_Y - EYE_Y) * fall;
    const ang = Math.PI + TURN * (1 - q) ** 1.2; // comes in from behind where it will look
    const rad = SKY_R * (1 - q) ** 2.3; // well inside the opening of the roof before it is down at roof height
    camera.position.set(LAND_X + Math.cos(ang) * rad, y, Math.sin(ang) * rad);

    // eyes: on the centre circle from above, level and ahead on the way down
    const level = smoothstep(0.42, 0.98, q);
    dir.set(-camera.position.x, 0.44 - camera.position.y, -camera.position.z).normalize();
    dir.lerp(fwd, level).normalize();
    const w = smoothstep(0.86, 1, q); // how much the visitor has the head
    const ease = 1 - Math.exp(-dt * 5.5);
    look.yaw += (look.toYaw + look.drag + look.keys - look.yaw) * ease;
    look.pitch += (Math.max(-LOOK_DOWN, Math.min(LOOK_UP, look.toPitch + look.keyPitch)) - look.pitch) * ease;
    const sway = Math.sin(now * 0.00045) * 0.012;
    camera.rotation.set(Math.asin(Math.max(-1, Math.min(1, dir.y))) + (look.pitch + sway) * w, Math.atan2(-dir.x, -dir.z) + look.yaw * w, 0);

    const isLanded = q >= 0.995;
    const metres = Math.round(((y - EYE_Y) * UNIT_M) / (y > 30 ? 5 : 1)) * (y > 30 ? 5 : 1);
    if (metres !== shownMetres || isLanded !== shownLanded) {
      shownMetres = metres;
      shownLanded = isLanded;
      landed = isLanded;
      onState?.({ metres, landed: isLanded });
    }

    stadium.update(dt);
    renderer.render(scene, camera);
  };

  // drawn only while the section is on the screen
  new IntersectionObserver(
    (records) => {
      seen = records.some((rec) => rec.isIntersecting);
      if (seen && !raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    },
    { rootMargin: '10% 0px' }
  ).observe(section);

  try {
    resize();
    await renderer.compileAsync?.(scene, camera);
  } catch {
    /* compiled on first use instead */
  }
  if (!raf) frame(performance.now()); // the first picture (the observer may already have started the loop)
  if (import.meta.env.DEV) {
    // (development: the still pictures in public/about-media/r22-*.webp are taken with this)
    window.__ground = {
      shot() {
        renderer.render(scene, camera);
        return canvas.toDataURL('image/webp', 0.84);
      },
    };
  }
  return true;
}
