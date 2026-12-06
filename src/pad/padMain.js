// TELEFON JAKO PAD, the phone's side (pad.html): a pad on the screen, landscape. Its state (17 buttons
// in the Standard Gamepad order as bits, left stick in axes 0/1) goes to the game server, which hands
// it to the game in the computer's browser it is paired with (server/padLink.js, net/phonePad.js).
// The game reads it as an Xbox-layout pad, so the letters on these buttons are the game's glyphs.
//
// Buttons: A 0 pass · B 1 lob / slide · X 2 shoot / tackle · Y 3 through ball · LB 4 switch · RB 5 curl
// · LT 6 tactics · RT 7 sprint · Back 8 camera · Start 9 pause · L3 10 skill move.
//
// The pad is always fullscreen and landscape: Połącz (and any tap after leaving fullscreen) asks for
// fullscreen and locks the screen sideways. Where that is not possible (iPhone Safari, rotation lock),
// a portrait screen gets the pad turned 90° by CSS (pad.css), held the same way as on Android.
import './pad.css';
import { resolveOnlineWsUrl } from '../net/onlineClient.js';
import { t } from '../i18n.js';

const STICK_R = 58; // px of knob travel = full stick
const RETRY_MS = [600, 1200, 2500, 5000];
const CODE_RE = /^[A-Z0-9]{4,8}$/;

const root = document.getElementById('pad-root');
const params = new URLSearchParams(location.search);

const BASE = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
const CREST = `${BASE}assets/brand/wisla-crest.svg`;

const ICONS = {
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  camera:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h10A1.5 1.5 0 0 1 16 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 16.5z"/><path d="M17 10.2 21 8v8l-4-2.2z"/></svg>',
};

// ---------------------------------------------------------------- state
const state = { buttons: 0, ax: [0, 0, 0, 0], dirty: false };
const app = {
  phase: 'connect', // 'connect' (enter a code) | 'linking' | 'linked'
  code: '',
  hostHere: true,
  message: '',
  ws: null,
  wanted: false,
  retry: 0,
  retryTimer: 0,
  wakeLock: null,
  wasLinked: false, // linked before: a lost link is tried again (the game may be back on its way)
  lostTries: 0,
};

function vibrate(ms) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* a nice-to-have */
  }
}

function setButton(i, down) {
  const bit = 1 << i;
  const next = down ? state.buttons | bit : state.buttons & ~bit;
  if (next === state.buttons) return;
  state.buttons = next;
  state.dirty = true;
}

function setStick(x, y) {
  const r = (v) => Math.round(v * 1000) / 1000;
  if (state.ax[0] === r(x) && state.ax[1] === r(y)) return;
  state.ax[0] = r(x);
  state.ax[1] = r(y);
  state.dirty = true;
}

function releaseAll() {
  state.buttons = 0;
  state.ax = [0, 0, 0, 0];
  state.dirty = true;
  for (const el of root.querySelectorAll('.pd-btn.is-down')) el.classList.remove('is-down');
  stick.pointerId = null;
  stick.el?.classList.remove('is-active');
}

// ---------------------------------------------------------------- network
function send(payload) {
  const ws = app.ws;
  if (!ws || ws.readyState !== 1) return false;
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function connect() {
  clearTimeout(app.retryTimer);
  let ws;
  try {
    ws = new WebSocket(resolveOnlineWsUrl());
  } catch {
    scheduleRetry();
    return;
  }
  app.ws = ws;
  ws.addEventListener('open', () => {
    app.retry = 0;
    ws.send(JSON.stringify({ type: 'pad_join', code: app.code }));
  });
  ws.addEventListener('message', (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    onMessage(msg);
  });
  ws.addEventListener('close', () => {
    if (app.ws !== ws) return;
    app.ws = null;
    if (app.wanted) {
      if (app.phase === 'linked') {
        app.message = t('Połączenie przerwane, łączę ponownie…');
        render();
      }
      scheduleRetry();
    }
  });
  ws.addEventListener('error', () => {
    /* 'close' follows */
  });
}

function scheduleRetry() {
  if (!app.wanted) return;
  const ms = RETRY_MS[Math.min(app.retry, RETRY_MS.length - 1)];
  app.retry++;
  if (app.retry > 8 && app.phase !== 'linked') {
    stop(t('Nie udało się połączyć z serwerem gry.'));
    return;
  }
  app.retryTimer = setTimeout(connect, ms);
}

function start(code) {
  if (code !== app.code) app.wasLinked = false;
  app.code = code;
  app.wanted = true;
  app.retry = 0;
  app.phase = 'linking';
  app.message = '';
  try {
    sessionStorage.setItem('hwg-pad-code', code);
  } catch {
    /* storage blocked */
  }
  render();
  connect();
}

function stop(message = '') {
  app.wanted = false;
  clearTimeout(app.retryTimer);
  const ws = app.ws;
  app.ws = null;
  try {
    ws?.close(1000, 'pad off');
  } catch {
    /* closed */
  }
  releaseAll();
  releaseWakeLock();
  leaveFullscreen();
  app.phase = 'connect';
  app.message = message;
  render();
}

function onMessage(msg) {
  switch (msg?.type) {
    case 'pad_linked':
      app.phase = 'linked';
      app.wasLinked = true;
      app.lostTries = 0;
      app.hostHere = msg.host !== false;
      app.message = '';
      state.dirty = true; // the current state at once
      vibrate([20, 40, 20]);
      requestWakeLock();
      render();
      return;
    case 'pad_status':
      if (typeof msg.host === 'boolean') {
        app.hostHere = msg.host;
        render();
      }
      return;
    case 'pad_rumble':
      if (Number(msg.s) > 0.12) vibrate(Math.max(10, Math.min(400, Number(msg.ms) || 40)));
      return;
    case 'pad_closed':
      stop(msg.reason === 'replaced' ? t('Inny telefon przejął sterowanie.') : t('Gra na komputerze zakończyła parowanie.'));
      return;
    case 'error':
      // the server restarted and the computer's game is not back with its code yet: wait for it
      if (msg.code === 'PAD_NOT_FOUND' && app.wasLinked && app.lostTries++ < 6) {
        app.retry = 2; // ~2.5 s apart: 6 misses stay under the server's 8 wrong codes a minute
        app.message = t('Połączenie przerwane, łączę ponownie…');
        render();
        try {
          app.ws?.close(1000, 'retry');
        } catch {
          /* closed */
        }
        return;
      }
      if (msg.code === 'PAD_NOT_FOUND') stop(t('Nie ma gry z kodem {code}. Sprawdź kod na ekranie komputera.', { code: app.code }));
      else if (msg.code === 'TOO_MANY_ATTEMPTS') stop(t('Za dużo prób. Odczekaj minutę.'));
      else if (app.phase !== 'linked') stop(t('Błąd połączenia z serwerem gry.'));
      return;
  }
}

// the state goes out at most once a frame, only when it changed
function pump() {
  if (state.dirty && app.phase === 'linked' && send({ type: 'pad_state', b: state.buttons, ax: state.ax })) state.dirty = false;
  requestAnimationFrame(pump);
}
requestAnimationFrame(pump);

// ---------------------------------------------------------------- screen on, fullscreen
async function requestWakeLock() {
  try {
    if (!app.wakeLock && navigator.wakeLock?.request && document.visibilityState === 'visible') {
      app.wakeLock = await navigator.wakeLock.request('screen');
      app.wakeLock.addEventListener?.('release', () => {
        app.wakeLock = null;
      });
    }
  } catch {
    app.wakeLock = null;
  }
}

function releaseWakeLock() {
  try {
    app.wakeLock?.release();
  } catch {
    /* gone */
  }
  app.wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    // the phone was locked / switched away: nothing stays held in the game
    releaseAll();
    if (app.phase === 'linked') send({ type: 'pad_state', b: 0, ax: [0, 0, 0, 0] });
  } else if (app.phase === 'linked') {
    requestWakeLock();
    if (app.wanted && !app.ws) connect();
  }
});
window.addEventListener('blur', releaseAll);

// fullscreen + landscape, forced: browsers allow it only inside a tap, so it is asked for on Połącz and
// again on the next tap whenever the phone has left fullscreen (swipe, back gesture, app switch)
const canFullscreen = () => Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen);
let fsBusy = false;
let locked = false;

async function forceLandscape() {
  if (fsBusy || !canFullscreen()) return;
  fsBusy = true;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (document.fullscreenElement && !locked) {
      await screen.orientation?.lock?.('landscape');
      locked = true;
    }
  } catch {
    /* refused: the CSS turn (portrait) still gives a sideways pad */
  } finally {
    fsBusy = false;
  }
}

function leaveFullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  } catch {
    /* not in fullscreen */
  }
}

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) locked = false;
});
// pointerup / click count as a tap for the browser (pointerdown on a touch screen does not)
for (const type of ['pointerup', 'click']) {
  document.addEventListener(
    type,
    () => {
      if (app.wanted && canFullscreen() && (!document.fullscreenElement || !locked)) forceLandscape();
    },
    true,
  );
}

// the pad turned by CSS (portrait screen): a touch on screen -> the pad's own coordinates
const portrait = window.matchMedia('(orientation: portrait)');
function toPad(e) {
  if (!portrait.matches || app.phase !== 'linked') return { x: e.clientX, y: e.clientY };
  // .pd-pad sits at left: 100vw, turned 90° clockwise about its top-left corner (pad.css)
  return { x: e.clientY, y: window.innerWidth - e.clientX };
}
portrait.addEventListener?.('change', () => releaseAll());

// ---------------------------------------------------------------- the pad
const stick = { pointerId: null, baseX: 0, baseY: 0, el: null, knob: null };

const button = (i, cls, letter, label, sub = '') =>
  `<button type="button" class="pd-btn ${cls}" data-btn="${i}" aria-label="${label}">
    <span class="pd-letter">${letter}</span><span class="pd-label">${label}</span>${sub ? `<span class="pd-sub">${sub}</span>` : ''}
  </button>`;

function padHtml() {
  const status = !app.hostHere
    ? `<span class="pd-dot is-wait"></span>${t('Czekam na grę na komputerze…')}`
    : app.message
      ? `<span class="pd-dot is-wait"></span>${app.message}`
      : `<span class="pd-dot is-on"></span>${t('Połączono · kod {code}', { code: app.code })}`;
  return `
    <div class="pd-pad">
      <header class="pd-top">
        <div class="pd-status"><img src="${CREST}" alt="" width="14" height="20" />${status}</div>
        <div class="pd-menu">
          ${button(8, 'pd-small', ICONS.camera, t('Kamera'))}
          ${button(9, 'pd-small', ICONS.pause, t('Pauza'))}
          <button type="button" class="pd-tool pd-off" data-action="off">${t('Rozłącz')}</button>
        </div>
      </header>
      <div class="pd-stick-zone" data-stick>
        <div class="pd-stick"><div class="pd-knob"></div></div>
        <p class="pd-stick-hint">${t('Ruch: przesuń kciukiem')}</p>
      </div>
      <div class="pd-right">
        <div class="pd-shoulders">
          ${button(6, 'pd-sh', 'LT', t('Taktyka'))}
          ${button(4, 'pd-sh', 'LB', t('Zmiana'))}
          ${button(5, 'pd-sh', 'RB', t('Podkręć'))}
        </div>
        <div class="pd-cluster">
          ${button(7, 'pd-sprint', 'RT', 'Sprint')}
          ${button(10, 'pd-skill', 'L3', t('Zwód'))}
          <div class="pd-face">
            ${button(3, 'pd-f pd-y', 'Y', t('Przez'), t('na dobieg'))}
            ${button(2, 'pd-f pd-x', 'X', t('Strzał'), t('odbiór'))}
            ${button(1, 'pd-f pd-b', 'B', 'Lob', t('wślizg'))}
            ${button(0, 'pd-f pd-a', 'A', t('Podanie'), t('krycie'))}
          </div>
        </div>
      </div>
    </div>`;
}

function connectHtml() {
  const busy = app.phase === 'linking';
  const saved = app.code || params.get('c') || '';
  return `
    <div class="pd-connect">
      <div class="pd-card">
        <span class="pd-kicker">${t('Telefon jako pad')}</span>
        <h1 class="pd-title">${t('Połącz z grą')}</h1>
        <p class="pd-lead">${t('Na komputerze otwórz grę, w menu wybierz „Telefon jako pad” i wpisz kod z ekranu. Albo zeskanuj kod QR aparatem.')}</p>
        <form class="pd-form" data-form>
          <input class="pd-code" name="code" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false"
            maxlength="8" placeholder="${t('KOD')}" value="${saved.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}" aria-label="${t('Kod z ekranu komputera')}" ${busy ? 'disabled' : ''} />
          <button type="submit" class="pd-go" ${busy ? 'disabled' : ''}>${busy ? t('Łączę…') : t('Połącz')}</button>
        </form>
        ${app.message ? `<p class="pd-msg">${app.message}</p>` : ''}
      </div>
    </div>`;
}

function render() {
  releaseAll();
  root.innerHTML = app.phase === 'linked' ? padHtml() : connectHtml();
  document.body.classList.toggle('is-linked', app.phase === 'linked');
  if (app.phase === 'linked') bindPad();
  else bindConnect();
}

function bindConnect() {
  const form = root.querySelector('[data-form]');
  const input = form?.querySelector('input');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    forceLandscape(); // still inside the tap on Połącz
    const code = String(input?.value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!CODE_RE.test(code)) {
      app.message = t('Kod ma 5 znaków, jest na ekranie komputera.');
      render();
      return;
    }
    start(code);
  });
  input?.addEventListener('input', () => {
    const v = input.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (v !== input.value) input.value = v;
  });
}

function bindPad() {
  const zone = root.querySelector('[data-stick]');
  stick.el = zone.querySelector('.pd-stick');
  stick.knob = zone.querySelector('.pd-knob');

  zone.addEventListener('pointerdown', (e) => {
    if (stick.pointerId != null) return;
    stick.pointerId = e.pointerId;
    zone.setPointerCapture?.(e.pointerId);
    // the zone in the pad's own coordinates (layout offsets, the same whether or not the pad is turned)
    const left = zone.offsetLeft;
    const top = zone.offsetTop;
    const p = toPad(e);
    // the stick's base appears under the thumb (kept off the edges)
    const m = STICK_R + 10;
    stick.baseX = Math.min(left + zone.offsetWidth - m, Math.max(left + m, p.x));
    stick.baseY = Math.min(top + zone.offsetHeight - m, Math.max(top + m, p.y));
    stick.el.style.left = `${stick.baseX - left}px`;
    stick.el.style.top = `${stick.baseY - top}px`;
    stick.el.classList.add('is-active');
    moveStick(e);
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.pointerId) moveStick(e);
  });
  const endStick = (e) => {
    if (e.pointerId !== stick.pointerId) return;
    stick.pointerId = null;
    stick.el.classList.remove('is-active');
    stick.knob.style.transform = '';
    setStick(0, 0);
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);
  zone.addEventListener('lostpointercapture', endStick);

  for (const el of root.querySelectorAll('.pd-btn')) {
    const i = Number(el.dataset.btn);
    const pointers = new Set();
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      pointers.add(e.pointerId);
      el.classList.add('is-down');
      setButton(i, true);
      vibrate(8);
    });
    const up = (e) => {
      if (!pointers.delete(e.pointerId) || pointers.size) return;
      el.classList.remove('is-down');
      setButton(i, false);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  root.querySelector('[data-action="off"]')?.addEventListener('click', () => stop(t('Rozłączono. Możesz połączyć się ponownie tym samym kodem.')));
}

function moveStick(e) {
  const p = toPad(e);
  let dx = (p.x - stick.baseX) / STICK_R;
  let dy = (p.y - stick.baseY) / STICK_R;
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    dx /= len;
    dy /= len;
  }
  stick.knob.style.transform = `translate(${dx * STICK_R}px, ${dy * STICK_R}px)`;
  setStick(dx, dy);
}

// no zoom, no long-press menu, no page scroll while playing
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------------------------------------------------------------- go
let initial = String(params.get('c') || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
if (!initial) {
  try {
    initial = sessionStorage.getItem('hwg-pad-code') || '';
  } catch {
    initial = '';
  }
  // a code remembered from before a reload is only filled in, not used on its own
  app.code = initial;
  render();
} else if (CODE_RE.test(initial)) {
  start(initial);
} else {
  render();
}
