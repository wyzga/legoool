import './player.css';
import { t } from '../../i18n.js';
import { icon } from '../../ui/playerHelpers.js';
import { createRynek } from './scene.js';
import { hallYaw } from './clothHall.js';

const root = document.querySelector('#rynek');
const audio = document.querySelector('audio');
const base = import.meta.env.BASE_URL;
root.innerHTML = `
  <header>
    <a class="button" href="${base}">${icon('back')}${t('Menu gry')}</a>
    <button id="auto" aria-pressed="true" title="${t('Automatyczny ruch kamery')} (R)">${icon('camera')} Auto</button>
  </header>
  <div id="status" role="status">${t('Budowanie Rynku…')}</div>
  <footer hidden>
    <section>
      <div class="location">${t('Kraków · Rynek Główny')}</div>
      <h1>Zawsze tam gdzie Ty!</h1>
      <p>${t('Przeciągnij, żeby obrócić kamerę. Użyj kółka lub dwóch palców, żeby zmienić zbliżenie.')}</p>
      <small>${t('Nagranie')} · ewciakrk</small>
    </section>
    <div class="controls">
      <button id="play"></button>
      <time>0:00</time>
      <input type="range" min="0" max="67.814" step="0.01" value="0" aria-label="${t('Pozycja nagrania')}" />
      <span id="duration">1:08</span>
      <button id="mute"></button>
      <button id="full" aria-label="${t('Pełny ekran')}" title="${t('Pełny ekran')}">${icon('fullscreen')}</button>
    </div>
  </footer>`;

const auto = root.querySelector('#auto');
const play = root.querySelector('#play');
const mute = root.querySelector('#mute');
const full = root.querySelector('#full');
const slider = root.querySelector('input');
const elapsed = root.querySelector('time');
const status = root.querySelector('#status');
const footer = root.querySelector('footer');
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

function label(button, glyph, name) {
  button.innerHTML = icon(glyph);
  button.title = name;
  button.setAttribute('aria-label', name);
}

async function start() {
  const { canvas, camera, draw, resize } = await createRynek(innerWidth, innerHeight, undefined, true, true);
  let manual = false;
  let frame = 0;
  let lastTime = 0;
  let hideTimer;
  const keys = new Set();
  const pointers = new Map();
  const rad = Math.PI / 180;
  const normalFov = () => clamp(43 / Math.min(1, innerWidth / innerHeight), 43, 62);

  function showControls() {
    clearTimeout(hideTimer);
    root.classList.remove('idle');
    if (!audio.paused) hideTimer = setTimeout(() => root.classList.add('idle'), 3200);
  }

  function invalidate() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function zoom(fov) {
    camera.fov = clamp(fov, 19, 68);
    camera.updateProjectionMatrix();
    invalidate();
  }

  function setManual(value) {
    manual = value;
    root.classList.toggle('manual', manual);
    auto.setAttribute('aria-pressed', String(!manual));
    if (manual) camera.rotation.z = 0;
    else zoom(normalFov());
    invalidate();
  }

  function rotate(dx, dy) {
    if (!manual) setManual(true);
    if (camera.userData.street) {
      camera.rotation.y = clamp(camera.rotation.y + dx, hallYaw - 117 * rad, hallYaw + 69 * rad);
      camera.rotation.x = clamp(camera.rotation.x + dy, -15 * rad, 72 * rad);
    } else {
      camera.rotation.y = clamp(camera.rotation.y + dx, -100 * rad, 32 * rad);
      camera.rotation.x = clamp(camera.rotation.x + dy, -52 * rad, 23 * rad);
    }
    invalidate();
  }

  function render(now) {
    frame = 0;
    if (keys.size) {
      const step = Math.min(50, now - lastTime) * 0.001 * camera.fov * rad;
      rotate((keys.has('ArrowLeft') - keys.has('ArrowRight')) * step, (keys.has('ArrowUp') - keys.has('ArrowDown')) * step);
    }
    lastTime = now;
    draw(audio.currentTime, manual);
    slider.value = audio.currentTime;
    slider.style.setProperty('--played', (100 * audio.currentTime) / slider.max + '%');
    elapsed.textContent = clock(audio.currentTime);
    if (!audio.paused) invalidate();
  }

  function distance() {
    const [a, b] = pointers.values();
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointers.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    showControls();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (!dx && !dy) return;
    const old = pointers.size === 2 ? distance() : 0;
    p.x = e.clientX;
    p.y = e.clientY;
    if (old) {
      setManual(true);
      zoom((camera.fov * old) / distance());
    } else {
      const speed = (rad * camera.fov) / canvas.clientHeight;
      rotate(dx * speed, dy * speed);
    }
  });
  canvas.addEventListener('lostpointercapture', (e) => pointers.delete(e.pointerId));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      setManual(true);
      zoom(camera.fov * Math.exp(clamp(e.deltaY * (e.deltaMode ? 0.035 : 0.0015), -0.35, 0.35)));
      showControls();
    },
    { passive: false },
  );

  function updateButtons() {
    label(play, audio.paused ? 'play' : 'pause', audio.paused ? t('Odtwórz') : t('Pauza'));
    label(mute, audio.muted ? 'mute' : 'sound', audio.muted ? t('Włącz dźwięk') : t('Wycisz'));
    root.classList.toggle('playing', !audio.paused);
    showControls();
    invalidate();
  }
  function toggle() {
    if (!audio.paused) return audio.pause();
    audio.play().catch((err) => {
      if (err.name !== 'AbortError') status.textContent = t('Nie udało się odtworzyć nagrania.');
    });
  }
  function duration() {
    if (!Number.isFinite(audio.duration)) return;
    slider.max = audio.duration;
    root.querySelector('#duration').textContent = clock(Math.round(audio.duration));
  }
  audio.addEventListener('loadedmetadata', duration);
  audio.addEventListener('play', updateButtons);
  audio.addEventListener('pause', updateButtons);
  audio.addEventListener('volumechange', updateButtons);
  audio.addEventListener('seeked', invalidate);
  audio.addEventListener('playing', () => {
    status.textContent = '';
  });
  slider.oninput = () => {
    audio.currentTime = +slider.value;
    invalidate();
  };
  play.onclick = toggle;
  mute.onclick = () => {
    audio.muted = !audio.muted;
  };
  auto.onclick = () => setManual(!manual);
  full.hidden = !document.fullscreenEnabled;
  full.onclick = () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.startsWith('Arrow')) {
      if (e.target === slider) return;
      if (!e.repeat)
        rotate(
          (Number(e.key === 'ArrowLeft') - Number(e.key === 'ArrowRight')) * rad,
          (Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')) * rad,
        );
      keys.add(e.key);
      invalidate();
    } else if (e.repeat) return;
    else if (e.code === 'KeyR') setManual(false);
    else if (e.code === 'KeyM') mute.click();
    else if (e.code === 'Space' && !e.target.closest('button,a')) toggle();
    else return;
    e.preventDefault();
    showControls();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key));
  window.addEventListener('blur', () => keys.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.pause();
  });
  window.addEventListener('resize', () => {
    resize(innerWidth, innerHeight);
    if (!manual) zoom(normalFov());
    invalidate();
  });
  root.addEventListener('pointermove', showControls);
  root.addEventListener('pointerdown', showControls);
  root.addEventListener('focusin', showControls);
  root.prepend(canvas);
  camera.fov = normalFov();
  camera.updateProjectionMatrix();
  draw(0);
  duration();
  updateButtons();
  status.textContent = '';
  footer.hidden = false;
  auto.hidden = false;
}

auto.hidden = true;
start().catch((err) => {
  console.error(err);
  status.textContent = t('Nie udało się uruchomić sceny 3D. Sprawdź obsługę WebGL i odśwież stronę.');
});
