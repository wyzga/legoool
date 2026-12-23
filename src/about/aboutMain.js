// O GRZE (about.html, served as gol.wislakrakow.com/about): the game's story page.
//
// This file is the page itself: entrances, the scroll-linked drift of the backdrop, the match clock in the top
// bar, the trailer, the squad strip. The figures are drawn by src/about/stage.js (loaded after the first paint:
// it brings three.js and the game's figure code); without WebGL the page stays complete, with portraits
// (html.no-3d).
import './about.css';

const BASE = import.meta.env.BASE_URL;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => reducedMQ.matches;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

document.documentElement.classList.add('js');
const verEl = $('#ver');
if (verEl) verEl.textContent = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

// The download dock (.stores): the badge for the visitor's own device stands out (about.css: .is-yours).
// A Steam Deck's browser says nothing about the Deck, so every desktop Linux counts (the file runs there too).
{
  const ua = navigator.userAgent || '';
  const mine = /Android/i.test(ua)
    ? 'android'
    : /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
      ? 'ios'
      : /Linux|X11/i.test(ua)
        ? 'deck'
        : '';
  if (mine) $(`.store[data-store="${mine}"]`)?.classList.add('is-yours');
}

// The Steam Deck badge opens the how-to (#deck-dialog) instead of starting the download: on the Deck the file
// needs four steps. Without this script the badge stays a plain link to the file.
{
  const dlg = $('#deck-dialog');
  const badge = $('.store[data-store="deck"]');
  const art = $('#deck-art'); // the library artwork: this build's own copy (public/steamdeck/)
  if (art) art.href = `${BASE}steamdeck/HejWislaGol-grafiki-Steam.zip`;
  if (dlg && badge && typeof dlg.showModal === 'function') {
    badge.setAttribute('aria-haspopup', 'dialog');
    badge.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // "open in a new tab" and the like: the link itself
      e.preventDefault();
      if (dlg.open) return;
      dlg.showModal();
      dlg.scrollTop = 0; // (a low screen: the focus on "Pobierz plik" scrolled the dialog down to it)
    });
    // A click beside the dialog closes it: closedby="any" where the browser knows it, this where it does not
    // (Safari). The pointer's place, not event.target (the dialog is the target for its own padding too); pressed
    // and released outside, so a text selection that ends on the backdrop does not close it.
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dlg.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      dlg.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) dlg.close();
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Entrances: .reveal / .reveal-group get .in once they come on screen
// ---------------------------------------------------------------------------------------------
{
  const io = new IntersectionObserver(
    (records) => {
      for (const rec of records) {
        if (!rec.isIntersecting) continue;
        rec.target.classList.add('in');
        io.unobserve(rec.target);
      }
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.08 }
  );
  for (const el of $$('.reveal, .reveal-group')) io.observe(el);
  for (const group of $$('.reveal-group')) [...group.children].forEach((child, i) => child.style.setProperty('--n', i));
}

// ---------------------------------------------------------------------------------------------
// Scroll: the bar, the match clock, the drift fallback, the squad strip, the fan of cards
// ---------------------------------------------------------------------------------------------
const bar = $('#bar');
const clockEl = $('#bb-clock');
const scoreEl = $('#bb-score');
const marquee = $('#marquee');
const mqRows = $$('.mq-row');
const fan = $('#fan');
// Browsers without scroll-driven animations get the same drift from here (about.css: [style*='--par'])
const nativeDrift = CSS.supports('(animation-timeline: view()) and (animation-range: entry)');
const driftEls = nativeDrift
  ? []
  : $$('[style*="--par"]').map((el) => ({
      el,
      par: Number(el.style.getPropertyValue('--par')) || 0,
      parx: Number(el.style.getPropertyValue('--parx')) || 0, // a ball also drifts sideways...
      spin: Number(el.style.getPropertyValue('--spin')) || 0, // ...and turns
      ball: el.classList.contains('fb') ? el.firstElementChild : null,
    }));
let goals = 0;
let scrollQueued = false;

function onScroll() {
  scrollQueued = false;
  const y = window.scrollY;
  const H = window.innerHeight;
  const max = Math.max(1, document.documentElement.scrollHeight - H);
  bar.classList.toggle('is-stuck', y > 40);

  // the match clock: the page is one match, 0' at the top, added time at the last call to play
  const p = clamp01(y / max);
  const minute = Math.round(p * 93);
  clockEl.textContent = minute > 90 ? `90+${minute - 90}'` : `${minute}'`;

  if (!reduced()) {
    for (const d of driftEls) {
      const r = d.el.getBoundingClientRect();
      // 0 when the element enters at the bottom, 1 when it has left at the top (its own drift taken out)
      const cur = parseFloat(d.el.style.translate?.split(' ')[1]) || 0;
      const prog = clamp01((H - (r.top - cur)) / (H + r.height));
      d.el.style.translate = `${((1 - 2 * prog) * d.parx).toFixed(1)}px ${((1 - 2 * prog) * d.par).toFixed(1)}px`;
      if (d.ball) d.ball.style.rotate = `${((2 * prog - 1) * d.spin).toFixed(1)}deg`;
    }
    if (marquee) {
      const r = marquee.getBoundingClientRect();
      if (r.bottom > -100 && r.top < H + 100) {
        const prog = (H - r.top) / (H + r.height);
        for (const row of mqRows) {
          const dir = Number(row.dataset.dir) || 1;
          const span = Math.max(0, row.scrollWidth - window.innerWidth);
          row.style.transform = `translate3d(${(-(dir < 0 ? prog : 1 - prog) * span).toFixed(1)}px,0,0)`;
        }
      }
    }
    if (fan) {
      const r = fan.getBoundingClientRect();
      if (r.bottom > 0 && r.top < H) fan.style.setProperty('--open', (0.2 + 1.0 * clamp01((H - r.top) / (H * 0.75))).toFixed(3));
    }
  }
}
function queueScroll() {
  if (scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(onScroll);
}
window.addEventListener('scroll', queueScroll, { passive: true });
window.addEventListener('resize', queueScroll);
onScroll();

function addGoal() {
  goals += 1;
  scoreEl.textContent = `${goals}:0`;
  scoreEl.classList.remove('pop');
  void scoreEl.offsetWidth;
  scoreEl.classList.add('pop');
}

// ---------------------------------------------------------------------------------------------
// The air: with a mouse the balls and stars also lean away from the pointer, the near ones the most
// ---------------------------------------------------------------------------------------------
if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const reach = (el) => (el.classList.contains('fb-near') ? 34 : el.classList.contains('fb-mid') ? 16 : el.classList.contains('fb') ? 6 : 10);
  const airEls = $$('.air .fb, .air .fs').map((el) => ({ el, reach: reach(el) }));
  let tx = 0; // where the pointer is, -1..1 from the middle of the screen
  let ty = 0;
  let cx = 0; // ...and where the air has got to
  let cy = 0;
  let raf = 0;
  const lean = () => {
    cx += (tx - cx) * 0.085;
    cy += (ty - cy) * 0.085;
    for (const a of airEls) a.el.style.transform = `translate3d(${(-cx * a.reach).toFixed(1)}px,${(-cy * a.reach).toFixed(1)}px,0)`;
    raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.002 ? requestAnimationFrame(lean) : 0;
  };
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' || reduced()) return;
      tx = (e.clientX / window.innerWidth) * 2 - 1;
      ty = (e.clientY / window.innerHeight) * 2 - 1;
      if (!raf) raf = requestAnimationFrame(lean);
    },
    { passive: true }
  );
}

// ---------------------------------------------------------------------------------------------
// The landing on the empty stadium: the 3D stadium is fetched when the page comes near the section
// ---------------------------------------------------------------------------------------------
{
  const section = $('#stadion');
  const pin = $('#land-pin');
  const altEl = $('#land-alt');
  const poster = $('#land-poster');
  if (section && pin) {
    const flat = () => {
      // no 3D: the picture from the centre circle instead of the flight
      section.classList.add('is-flat');
      if (poster) {
        poster.src = `${BASE}about-media/r22-pitch.webp`;
        poster.alt = 'Pusty stadion Wisły nocą, widok z koła środkowego';
      }
    };
    const start = async () => {
      const canvas = document.createElement('canvas');
      canvas.className = 'land-canvas';
      canvas.tabIndex = 0;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Pusty stadion Wisły nocą w 3D. Po wylądowaniu rozejrzysz się myszką, palcem albo strzałkami.');
      poster ? poster.after(canvas) : pin.prepend(canvas);
      let ok = false;
      try {
        const { createGround } = await import('./ground.js');
        ok = await createGround({
          section,
          pin,
          canvas,
          onState({ metres, landed }) {
            if (altEl) altEl.textContent = `${metres} m`;
            section.classList.toggle('is-landed', landed);
          },
        });
      } catch (err) {
        console.info('[about] stadium off:', err?.message || err);
      }
      if (ok) section.classList.add('is-live');
      else {
        canvas.remove();
        flat();
      }
    };
    const io = new IntersectionObserver(
      (records) => {
        if (!records.some((rec) => rec.isIntersecting)) return;
        io.disconnect();
        start();
      },
      { rootMargin: '150% 0px' }
    );
    io.observe(section);
  }
}

// ---------------------------------------------------------------------------------------------
// The films (the trailer, Bricket): nothing is downloaded before the click (the video has preload="none")
// ---------------------------------------------------------------------------------------------
{
  const videos = $$('.player video');
  for (const video of videos) {
    const player = video.closest('.player');
    const play = $('.play', player);
    if (!play) continue;
    video.controls = false;
    play.addEventListener('click', () => {
      video.controls = true;
      player.classList.add('is-playing');
      video.play().catch(() => {});
      video.focus({ preventScroll: true });
    });
    // (one film at a time)
    video.addEventListener('play', () => videos.forEach((v) => v !== video && v.pause()));
    video.addEventListener('ended', () => {
      player.classList.remove('is-playing');
      video.controls = false;
      video.load(); // back to the poster
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Kronika: the stills of 1932 and 1979 (.reel). The track scrolls by itself (swipe, wheel, the arrow keys);
// this gives the two step buttons their work, builds one numbered button per still and says "Kadr 2 z 4"
// to a screen reader once the track has come to rest. The scroll position is the only state: the buttons
// start a scroll, what is lit and what is said follows where the track really is.
// ---------------------------------------------------------------------------------------------
for (const reel of $$('.reel')) {
  const track = $('.reel-track', reel);
  const slides = $$('.reel-slide', reel);
  const nums = $('.reel-nums', reel);
  const status = $('.reel-status', reel);
  const prev = $('[data-step="-1"]', reel);
  const next = $('[data-step="1"]', reel);
  if (!track || !nums || !prev || !next || slides.length < 2) continue;
  const last = slides.length - 1;
  let lit = -1; // the numbered button lit now
  let rested = 0; // the still the track last came to rest on
  let pending = -1; // where a button is taking it (-1: nowhere)
  let pendingAt = 0;
  let snowT = 0;

  const leftOf = (i) => slides[i].offsetLeft - slides[0].offsetLeft;
  const nearest = () => {
    let best = 0;
    let gap = Infinity;
    for (let i = 0; i <= last; i++) {
      const d = Math.abs(leftOf(i) - track.scrollLeft);
      if (d < gap) {
        gap = d;
        best = i;
      }
    }
    return best;
  };
  const light = (i) => {
    if (i === lit) return;
    lit = i;
    numBtns.forEach((b, k) => (k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
  };
  const ends = (i) => {
    // (a button that is about to go dead hands the focus to the other one)
    if (i === 0 && document.activeElement === prev) next.focus({ preventScroll: true });
    if (i === last && document.activeElement === next) prev.focus({ preventScroll: true });
    prev.disabled = i === 0;
    next.disabled = i === last;
  };
  const go = (i) => {
    const to = Math.max(0, Math.min(last, i));
    if (to === (pending >= 0 ? pending : nearest())) return;
    pending = to;
    pendingAt = performance.now();
    light(to); // the number changes with the click, not after the picture has moved
    if (reel.classList.contains('reel-tv') && !reduced()) {
      // a new channel: a short burst of snow (about.css: .is-tuning)
      reel.classList.remove('is-tuning');
      void reel.offsetWidth;
      reel.classList.add('is-tuning');
      clearTimeout(snowT);
      snowT = setTimeout(() => reel.classList.remove('is-tuning'), 360);
    }
    track.scrollTo({ left: leftOf(to) }); // (smooth where about.css allows it)
  };
  const numBtns = slides.map((slide, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'reel-num';
    b.textContent = String(i + 1);
    b.setAttribute('aria-label', `Kadr ${i + 1}: ${slide.dataset.name || ''}`);
    b.addEventListener('click', () => go(i));
    nums.appendChild(b);
    return b;
  });
  prev.addEventListener('click', () => go((pending >= 0 ? pending : nearest()) - 1));
  next.addEventListener('click', () => go((pending >= 0 ? pending : nearest()) + 1));

  // the visitor's own hand on the track: no button is leading it any more
  const letGo = () => (pending = -1);
  track.addEventListener('pointerdown', letGo, { passive: true });
  track.addEventListener('wheel', letGo, { passive: true });
  track.addEventListener('keydown', letGo);

  let queued = false;
  const onTrackScroll = () => {
    queued = false;
    if (pending < 0) light(nearest());
  };
  const rest = () => {
    // (the end of an earlier scroll while a button's own is still on its way: not yet)
    if (pending >= 0 && Math.abs(track.scrollLeft - leftOf(pending)) > 2 && performance.now() - pendingAt < 1500) return;
    pending = -1;
    const i = nearest();
    light(i);
    ends(i);
    if (i !== rested) {
      rested = i;
      if (status) status.textContent = `Kadr ${i + 1} z ${slides.length}: ${slides[i].dataset.name || ''}`;
    }
  };
  let restT = 0;
  const hasScrollEnd = 'onscrollend' in window;
  track.addEventListener(
    'scroll',
    () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(onTrackScroll);
      }
      if (!hasScrollEnd) {
        clearTimeout(restT);
        restT = setTimeout(rest, 140);
      }
    },
    { passive: true }
  );
  if (hasScrollEnd) track.addEventListener('scrollend', rest);
  light(0);
  ends(0);
}

// ---------------------------------------------------------------------------------------------
// Sounds: only after the visitor has clicked something, and only as an answer to a click
// ---------------------------------------------------------------------------------------------
const sounds = new Map();
function playSound(name, volume = 0.6) {
  try {
    let a = sounds.get(name);
    if (!a) {
      a = new Audio(`${BASE}assets/audio/${name}.mp3`);
      sounds.set(name, a);
    }
    a.currentTime = 0;
    a.volume = volume;
    a.play().catch(() => {});
  } catch {
    /* no sound */
  }
}

// ---------------------------------------------------------------------------------------------
// Blind futbol: the button pulls the blindfold over the picture and takes it off again. Under it the ball rattles
// (drawn here: beads in a shell, as in game/blindAudio.js), a rival calls "voy!", the guide calls the shot; quiet.
// ---------------------------------------------------------------------------------------------
{
  const fold = $('#fold');
  const btn = $('#fold-btn');
  const say = $('#fold-say');
  let ctx = null;
  let rattle = null;
  let timers = [];
  const RATTLE_S = 2.4; // s, the loop
  const startRattle = () => {
    try {
      ctx ||= new AudioContext();
      ctx.resume?.();
      const rate = ctx.sampleRate;
      const buf = ctx.createBuffer(1, Math.round(rate * RATTLE_S), rate);
      const d = buf.getChannelData(0);
      for (let t = 0; t < RATTLE_S - 0.03; t += 0.018 + Math.random() * 0.05) {
        const at = Math.round(t * rate);
        const loud = 0.3 + Math.random() * 0.7;
        for (let i = 0; i < rate * 0.02; i++) d[at + i] += (Math.random() * 2 - 1) * loud * Math.exp(-i / (rate * 0.003));
      }
      const src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true });
      const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 3600, Q: 1.1 });
      const gain = new GainNode(ctx, { gain: 0.12 });
      src.connect(band).connect(gain).connect(ctx.destination);
      src.start();
      rattle = { src, gain };
    } catch {
      /* no sound */
    }
  };
  const hush = () => {
    timers.forEach(clearTimeout);
    timers = [];
    if (!rattle) return;
    rattle.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    rattle.src.stop(ctx.currentTime + 0.8);
    rattle = null;
  };
  const wear = (on) => {
    if (on === fold.classList.contains('is-on')) return;
    fold.classList.toggle('is-on', on);
    btn.textContent = on ? 'Zdejmij opaskę' : 'Załóż opaskę';
    say.textContent = on ? 'Białe kręgi to grzechotka w piłce. Niebieskie: rywal woła „voy!”. Żółte: przewodnik stuka w słupek.' : '';
    hush();
    if (!on) return;
    startRattle();
    timers = [setTimeout(() => playSound('blind_voy_0', 0.16), 1100), setTimeout(() => playSound('blind_guide_strzelaj', 0.26), 2600), setTimeout(hush, 6500)];
  };
  if (fold && btn && say) {
    btn.addEventListener('click', () => wear(!fold.classList.contains('is-on')));
    // off the screen or in another tab: silence, the picture stays as it is
    new IntersectionObserver((r) => !r[r.length - 1].isIntersecting && hush()).observe(fold);
    document.addEventListener('visibilitychange', () => document.hidden && hush());
  }
}

// ---------------------------------------------------------------------------------------------
// The squad: a strip of all 28 and five figures to click
// ---------------------------------------------------------------------------------------------
const LINEUP = [
  { slug: 'letkiewicz', team: 'red', gk: true },
  { slug: 'uryga', team: 'red' },
  { slug: 'duda', team: 'blue' },
  { slug: 'duarte', team: 'red' },
  { slug: 'youan', team: 'blue' },
];
const POS_SHORT = { Bramkarze: 'BR', Obrońcy: 'OBR', Pomocnicy: 'POM', Napastnicy: 'NAP' };
const asset = (path) => `${BASE}${String(path || '').replace(/^\.?\//, '')}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function buildSquad(roster) {
  const lineup = $('#lineup');
  const picks = [];
  if (lineup) {
    lineup.innerHTML = LINEUP.map((pick) => {
      const p = roster.find((r) => r.slug === pick.slug);
      if (!p) return '';
      const kit = pick.gk ? 'pink' : pick.team;
      const src = asset(pick.gk ? p.portraitGk || p.portraitRed : pick.team === 'blue' ? p.portraitBlue : p.portraitRed);
      picks.push({ ...pick, player: p });
      return `<div class="lu" data-slug="${esc(p.slug)}">
        <div class="kv-card kv-${kit}"><div class="face"></div></div>
        <img class="lu-fig" src="${esc(src)}" alt="${esc(p.display)}" width="240" height="300" loading="lazy" />
        <div class="tag tag-${kit}"><span class="n">${esc(p.num)}</span><span class="nm">${esc(p.surname)}</span></div>
      </div>`;
    }).join('');
  }
  const chip = (p) =>
    `<span class="mq"><img src="${esc(asset(p.portraitRed))}" alt="" width="44" height="55" loading="lazy" />${esc(p.surname)} <small>${esc(POS_SHORT[p.pos] || '')}</small> <em>${esc(p.ovr ?? '')}</em></span>`;
  const half = Math.ceil(roster.length / 2);
  if (mqRows[0]) mqRows[0].innerHTML = roster.slice(0, half).map(chip).join('');
  if (mqRows[1]) mqRows[1].innerHTML = roster.slice(half).map(chip).join('');
  queueScroll();
  return picks;
}

// ---------------------------------------------------------------------------------------------
// The figures
// ---------------------------------------------------------------------------------------------
const meterFill = $('#meter-fill');
const stars = $$('.stars i');
const goal = $('#goal');
const dragonSection = $('#smoczyca');
let interacted = false;
window.addEventListener('pointerdown', () => (interacted = true), { once: true, capture: true });
window.addEventListener('keydown', () => (interacted = true), { once: true, capture: true });

// ---- the white star in the hero: glows and leans toward the pointer, spins when clicked or when Rodado celebrates
const star = $('#kv-star');
function popStar() {
  if (!star) return;
  star.classList.remove('pop');
  void star.offsetWidth;
  star.classList.add('pop');
}
if (star) {
  let raf = 0;
  let lx = 0;
  let ly = 0;
  const react = () => {
    raf = 0;
    const r = star.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    const dx = lx - (r.left + r.width / 2);
    const dy = ly - (r.top + r.height / 2);
    const near = clamp01(1 - Math.hypot(dx, dy) / (r.width * 2.8));
    const pull = (v) => Math.max(-14, Math.min(14, v * 0.14)) * near;
    star.style.setProperty('--near', near.toFixed(3));
    star.style.setProperty('--mx', pull(dx).toFixed(1));
    star.style.setProperty('--my', pull(dy).toFixed(1));
    star.style.setProperty('--tilt', (pull(dx) * 1.2).toFixed(1));
  };
  window.addEventListener(
    'pointermove',
    (e) => {
      lx = e.clientX;
      ly = e.clientY;
      if (!raf) raf = requestAnimationFrame(react);
    },
    { passive: true }
  );
  star.addEventListener('click', popStar);
}

const hooks = {
  onCelebrate() {
    popStar();
  },
  onCharge(c) {
    if (meterFill) meterFill.style.scale = `${c.toFixed(3)} 1`;
    stars.forEach((s, i) => s.classList.toggle('on', c >= (i + 1) / 3 - 0.02));
  },
  onKick(byClick) {
    if (byClick && interacted) playSound('kick1', 0.7);
  },
  onGoal(byClick) {
    addGoal();
    if (goal) {
      goal.classList.remove('hit');
      void goal.offsetWidth;
      goal.classList.add('hit');
    }
    if (byClick && interacted) playSound('cheer', 0.35);
  },
  onFire(on) {
    dragonSection?.classList.toggle('is-fire', on);
  },
};

async function startFigures() {
  const canvas = document.createElement('canvas');
  canvas.id = 'stage';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  let stage = null;
  let squad = null;
  try {
    const { createStage } = await import('./stage.js');
    stage = await createStage({ canvas, hooks });
  } catch (err) {
    console.info('[about] figures off:', err?.message || err);
  }
  if (!stage) {
    canvas.remove();
    document.documentElement.classList.add('no-3d');
    try {
      const res = await fetch(`${BASE}assets/roster.json`);
      if (res.ok) buildSquad(await res.json());
    } catch {
      /* the strip stays empty */
    }
    return;
  }

  if (import.meta.env.DEV) window.__stage = stage; // (development: stage.peek(1) from the console)

  // a click on a figure's box
  for (const slot of $$('.fig-slot')) {
    $('.fig-hit', slot)?.addEventListener('click', () => stage.poke(slot.dataset.slot));
  }
  star?.addEventListener('click', () => stage.poke('hero')); // the star spins, Rodado answers with a celebration
  $('#dragon-hit')?.addEventListener('click', () => {
    if (stage.roar() && !reduced()) playSound('dragon_roar', 0.8);
  });
  $('#amp-hit')?.addEventListener('click', () => stage.amp());
  window.addEventListener('pointermove', (e) => stage.pointer(e.clientX, e.clientY), { passive: true });
  // "Pobierz na twoje urządzenie" flies down the whole page: the dragon's head stays out of the way of the badges
  $('.btn-get')?.addEventListener('click', () => stage.quiet(3000));

  // the five in the squad section: the menu's live figures (click = a celebration), portraits where they are off
  squad = buildSquad(stage.roster);
  try {
    const { initLiveMinifigs, mountLiveMinifig } = await import('../ui/liveMinifig.js');
    if (initLiveMinifigs({ factory: stage.factory, ballModel: stage.ballModel })) {
      for (const pick of squad) {
        const img = $(`.lu[data-slug="${pick.slug}"] img.lu-fig`);
        if (!img) continue;
        mountLiveMinifig(img, {
          player: pick.player,
          team: pick.team,
          isGK: Boolean(pick.gk),
          framing: 'full',
          clickable: true,
          label: `${pick.player.display}. Kliknij, żeby pokazał cieszynkę.`,
        });
      }
    }
  } catch (err) {
    console.info('[about] squad figures off:', err?.message || err);
  }
}

// after the first paint: the text and the layout never wait for three.js
if (document.readyState === 'complete') startFigures();
else window.addEventListener('load', startFigures, { once: true });
