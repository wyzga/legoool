// MIEJSCA (miejsca.html, served as gol.wislakrakow.com/bricket), the demo of the Bricket (brick + ticket: your own seat at Reymonta for a season): the page with the rules, and over it the stadium with
// four screens. The address (#...) is the only state of where the visitor is, so Back and a reload just work:
//
//   #stadion       choose a seat         #ludek-<seat>  the fan maker
//   #siedze-<seat> sitting on it         #moje          the visitor's fan on the bought seat
//
// Nothing leaves the browser by itself: the seat and the look are in localStorage, and in the link to the game that the
// visitor may send on (fanLink.js).
import './seats.css';
import { DEFAULT_LOOK, HAIR_FOR, OPTIONS, cleanLook, cleanName, cleanNum, randomLook } from './fanFigure.js';
import { FAN_PARAM, writeFanLink } from './fanLink.js';
import { isOffensiveName } from '../net/nameFilter.js';
import { STANDS, seatPrice, standName } from './seatMap.js';

const $ = (id) => document.getElementById(id);
const BASE = import.meta.env.BASE_URL;
const KEY = 'hwg-miejsce-demo';
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

const page = $('page');
const app = $('app');

// ---- what is remembered -----------------------------------------------------------------------

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && typeof raw.seat === 'string' ? { seat: raw.seat, look: cleanLook(raw.look) } : null;
  } catch {
    return null;
  }
}
let saved = read();
function save(seat, look) {
  saved = { seat, look: { ...look } };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* private window: it lasts until the page is closed */
  }
  heroSecond();
}
function heroSecond() {
  if (!saved) return;
  $('hero-second').href = '#moje';
  $('hero-second').textContent = 'Twój ludek';
}
heroSecond();

// ---- the Bricket --------------------------------------------------------------------------------

/** The ticket: a brick with studs, the seat on it and a stub to tear off. stub: [small, big] */
function bricket(el, { stand: where, row, no, stub }) {
  const make = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  const body = make('div', 'bk-body');
  const main = make('div', 'bk-main');
  main.append(make('p', 'bk-name', 'Bricket'), make('p', 'bk-stand', where));
  const dl = make('dl', 'bk-seat');
  for (const [k, v] of [['Rząd', row], ['Miejsce', no]]) {
    const d = document.createElement('div');
    d.append(make('dt', '', k), make('dd', '', v));
    dl.append(d);
  }
  main.append(dl);
  const tear = make('div', 'bk-stub');
  tear.append(make('span', '', stub[0]), make('b', '', stub[1]), ...(stub[2] ? [make('span', '', stub[2])] : []));
  body.append(main, tear);
  el.replaceChildren(body);
}

// ---- the turning fan (hero and maker share one canvas) ------------------------------------------

const fanCanvas = document.createElement('canvas');
let studio = null;
let studioFailed = false;
async function getStudio() {
  if (studio || studioFailed) return studio;
  try {
    const { Studio } = await import('./studio.js');
    studio ||= new Studio(fanCanvas);
  } catch {
    studioFailed = true;
  }
  return studio;
}

const HERO_SEATS = [
  [{ stand: 'Trybuna E, dół', row: 3, no: 14 }, { outfit: 'red', hair: 'short_quiff', beard: 'full_beard', glasses: 'round', scarf: 'neck' }],
  [{ stand: 'Trybuna C (Młyn)', row: 5, no: 7 }, { sex: 'f', outfit: 'blue', hair: 'pony_high', hairHex: '#B4491F', scarf: 'up', expr: 'shout' }],
  [{ stand: 'Trybuna G', row: 9, no: 21 }, { outfit: 'jacket', hair: 'short_crop', hairHex: '#8D9198', beard: 'mustache_light', head: 'cap', scarf: 'neck' }],
  [{ stand: 'Róg D, góra', row: 2, no: 3 }, { size: 'kid', outfit: 'white', hair: 'curly_top_fade', expr: 'cheer', scarf: 'neck' }],
  [{ stand: 'Trybuna E, góra', row: 6, no: 30 }, { sex: 'f', outfit: 'hoodie', hair: 'braids', hairHex: '#DDB464', glasses: 'round', scarf: 'none' }],
];
bricket($('hero-bricket'), { ...HERO_SEATS[0][0], stub: ['Sezon', '26/27'] });
let heroAt = 0;
let heroTimer = 0;
async function heroFan() {
  const s = await getStudio();
  if (!s || !app.hidden) return;
  $('hero-fan').append(fanCanvas);
  s.turnable = false;
  s.toZoom = 0;
  s.toYaw = -0.3;
  const show = (pop) => {
    const own = saved && heroAt === 0;
    const [where, dress] = HERO_SEATS[heroAt % HERO_SEATS.length];
    s.setLook({ ...DEFAULT_LOOK, ...(own ? saved.look : dress) }, { pop });
    const mine = own && /^([A-G])([DG]?)-(\d+)-(\d+)$/.exec(saved.seat);
    bricket($('hero-bricket'), {
      ...(mine ? { stand: standName({ stand: mine[1], tier: { D: 'dół', G: 'góra' }[mine[2]] || '' }), row: mine[3], no: mine[4] } : where),
      stub: ['Sezon', '26/27'],
    });
    heroAt++;
  };
  show(false);
  s.start();
  clearInterval(heroTimer);
  if (!calm.matches) heroTimer = setInterval(() => document.visibilityState === 'visible' && show(true), 4200);
}
new IntersectionObserver(([e]) => {
  if (!studio || !app.hidden) return;
  if (e.isIntersecting) studio.start();
  else studio.stop();
}).observe($('hero-fan'));

// ---- the stadium --------------------------------------------------------------------------------

let arena = null;
let arenaReady = null;
function getArena() {
  arenaReady ||= (async () => {
    const { Arena } = await import('./arena.js');
    const a = new Arena($('arena'), { onHover: hover, onPick: pick, onStand: facing });
    if (!(await a.load())) return null;
    arena = a;
    buildPlan();
    if (saved) {
      const seat = a.map.byId.get(saved.seat);
      if (seat && !seat.sold) await a.setMine(seat, saved.look);
      else saved = null;
    }
    return a;
  })().catch((err) => {
    console.info('[miejsca]', err?.message || err);
    return null;
  });
  return arenaReady;
}

const count = (n, one, few, many) => {
  const d = n % 10;
  const h = n % 100;
  return `${n} ${n === 1 ? one : d > 1 && d < 5 && (h < 12 || h > 14) ? few : many}`;
};
const free = (id) => arena.map.seats.filter((s) => s.stand === id && !s.sold && s !== arena.mine?.seat);

/** The plan of the ground: a 3 x 3 grid of buttons, the pitch in the middle. */
function buildPlan() {
  const cell = { A: [2, 1], B: [3, 1], C: [3, 2], D: [3, 3], E: [2, 3], F: [1, 3], G: [1, 2] };
  for (const s of STANDS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.stand = s.id;
    b.style.gridArea = `${cell[s.id][1]} / ${cell[s.id][0]}`;
    b.textContent = s.id;
    b.setAttribute('aria-label', `${s.name}${s.sub ? `, ${s.sub}` : ''}`);
    b.title = `${s.name}${s.sub ? ` (${s.sub})` : ''}`;
    b.addEventListener('click', () => {
      arena.toZoom = 0;
      arena.faceStand(s.id);
    });
    $('plan').append(b);
  }
  const pitch = document.createElement('i');
  $('plan').append(pitch);
}

let stand = 'E';
function facing(id) {
  stand = id;
  const s = STANDS.find((x) => x.id === id);
  $('h-choose').textContent = s.sub ? `${s.name}, ${s.sub}` : s.name;
  $('stand-free').textContent = count(free(id).length, 'wolne miejsce', 'wolne miejsca', 'wolnych miejsc');
  for (const b of $('plan').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.stand === id));
}

function hover(seat, x, y) {
  const el = $('hover');
  el.hidden = !seat || screen !== 'choose';
  if (el.hidden) return;
  const mine = seat === arena.mine?.seat;
  if (el.dataset.seat !== seat.id) {
    el.dataset.seat = seat.id;
    el.dataset.state = mine ? 'mine' : seat.sold ? 'sold' : 'free';
    el.replaceChildren(
      Object.assign(document.createElement('b'), { textContent: `Rząd ${seat.row}, miejsce ${seat.no}` }),
      Object.assign(document.createElement('span'), { textContent: mine ? 'Tu siedzi Twój ludek' : seat.sold ? 'Zajęte' : `${standName(seat)} · ${seatPrice(seat)} zł` }),
    );
  }
  const w = el.offsetWidth;
  el.style.translate = `${Math.min(innerWidth - w - 10, Math.max(10, x + 18))}px ${Math.max(70, y - el.offsetHeight - 14)}px`;
}

function pick(seat) {
  if (screen !== 'choose') return;
  if (seat === arena.mine?.seat) go('moje');
  else if (seat.sold) toast(`Rząd ${seat.row}, miejsce ${seat.no} jest zajęte. Wybierz puste krzesełko.`);
  else go(`siedze-${seat.id}`);
}

$('lucky').addEventListener('click', () => {
  const list = free(stand);
  const seat = list[Math.floor(Math.random() * list.length)];
  if (seat) go(`siedze-${seat.id}`);
});

let toastTimer = 0;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 3200);
}

// ---- the fan maker ------------------------------------------------------------------------------

const COLORS = {
  skin: ['Bardzo jasna', 'Jasna', 'Beżowa', 'Oliwkowa', 'Śniada', 'Brązowa', 'Ciemna'],
  hairHex: ['Czarny', 'Ciemny brąz', 'Brąz', 'Kasztan', 'Ciemny blond', 'Blond', 'Platyna', 'Rudy', 'Szary', 'Biały', 'Czerwony', 'Niebieski', 'Różowy'],
  headHex: ['Czerwony', 'Niebieski', 'Biały', 'Czarny'],
  legsHex: ['Dżins', 'Jasny dżins', 'Czarny', 'Szary', 'Beżowy', 'Biały'],
};
const TABS = [
  { id: 'glowa', label: 'Głowa', zoom: 0.85, yaw: -0.25, groups: [['sex', 'Płeć'], ['size', 'Wiek'], ['skin', 'Skóra'], ['hair', 'Fryzura'], ['hairHex', 'Kolor włosów'], ['beard', 'Zarost'], ['expr', 'Mina']] },
  { id: 'ubranie', label: 'Ubranie', zoom: 0, yaw: -0.3, groups: [['outfit', 'Góra'], ['scarf', 'Szalik'], ['glasses', 'Okulary'], ['head', 'Czapka'], ['headHex', 'Kolor czapki'], ['legsHex', 'Spodnie']] },
  { id: 'podpis', label: 'Podpis', zoom: 0.25, yaw: Math.PI, groups: [] },
];
const DARK_OK = new Set(['#F1F5F9', '#F1F3F6', '#E9EAEC', '#FBE3CC', '#F0E2BE']);
let look = { ...(saved?.look || DEFAULT_LOOK) };
let tab = 'glowa';

function buildMaker() {
  for (const t of TABS) {
    const b = document.createElement('button');
    Object.assign(b, { type: 'button', id: `tab-${t.id}`, textContent: t.label });
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', `pane-${t.id}`);
    b.addEventListener('click', () => openTab(t.id));
    b.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const next = TABS[(TABS.indexOf(t) + d + TABS.length) % TABS.length];
      openTab(next.id);
      $(`tab-${next.id}`).focus();
    });
    $('mk-tabs').append(b);

    const pane = document.createElement('div');
    pane.id = `pane-${t.id}`;
    pane.className = 'mk-pane';
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', b.id);
    for (const [key, title] of t.groups) pane.append(group(key, title));
    if (t.id === 'podpis') pane.append(signature());
    $('mk-body').append(pane);
  }
}

function group(key, title) {
  const set = document.createElement('fieldset');
  set.className = COLORS[key] ? 'opt opt-color' : 'opt';
  set.dataset.key = key;
  const legend = document.createElement('legend');
  legend.textContent = title;
  const box = document.createElement('div');
  OPTIONS[key].forEach((o, i) => {
    const value = o.id ?? o;
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: key, value });
    const face = document.createElement('span');
    if (COLORS[key]) {
      face.style.setProperty('--c', value);
      if (DARK_OK.has(value)) face.className = 'is-light';
      input.setAttribute('aria-label', COLORS[key][i]);
      label.title = COLORS[key][i];
    } else face.textContent = o.label;
    label.append(input, face);
    box.append(label);
  });
  set.append(legend, box);
  return set;
}

function signature() {
  const box = document.createElement('div');
  box.className = 'sign';
  box.innerHTML = `
    <label for="f-name">Imię lub ksywka</label>
    <input id="f-name" type="text" maxlength="14" autocomplete="off" spellcheck="false" enterkeyhint="done" aria-describedby="f-help" />
    <label for="f-num">Numer</label>
    <input id="f-num" type="text" inputmode="numeric" maxlength="2" autocomplete="off" enterkeyhint="done" />
    <p id="f-help">Do 14 znaków. Podpis i numer pojawią się na plecach. Oba pola możesz zostawić puste.</p>`;
  return box;
}

const STUDIO_ID = { glowa: 0, ubranie: 1, podpis: 2 };
function openTab(id) {
  tab = id;
  const t = TABS[STUDIO_ID[id]];
  for (const x of TABS) {
    const on = x === t;
    $(`tab-${x.id}`).setAttribute('aria-selected', String(on));
    $(`tab-${x.id}`).tabIndex = on ? 0 : -1;
    $(`pane-${x.id}`).hidden = !on;
  }
  $('mk-body').scrollTop = 0;
  frameFan(t);
}
function frameFan(t = TABS[STUDIO_ID[tab]]) {
  if (!studio) return;
  const turns = Math.round((studio.toYaw - t.yaw) / (Math.PI * 2));
  studio.toYaw = t.yaw + turns * Math.PI * 2;
  studio.toZoom = t.zoom;
}

function fillMaker() {
  for (const set of $('mk-body').querySelectorAll('.opt')) {
    const { key } = set.dataset;
    for (const input of set.querySelectorAll('input')) input.checked = input.value === look[key];
  }
  $('f-name').value = look.name;
  $('f-num').value = look.num;
  hints();
}
const other = {}; // the hair and the beard of the other sex, for the way back
function changeSex(sex) {
  if (sex === look.sex) return;
  other[look.sex] = { hair: look.hair, beard: look.beard };
  look = { ...look, sex, ...(other[sex] || { hair: HAIR_FOR[sex][0], beard: 'none' }) };
  fillMaker();
}
/** The hair on offer for this fan, in its order; groups that change nothing on this fan step back. */
function hints() {
  const body = $('mk-body');
  const box = body.querySelector('[data-key="hair"] > div');
  if (box.dataset.sex !== look.sex) {
    box.dataset.sex = look.sex;
    const on = HAIR_FOR[look.sex];
    const labels = [...box.children];
    const of = (id) => labels.find((l) => l.firstChild.value === id);
    for (const l of labels) l.hidden = !on.includes(l.firstChild.value);
    box.append(...on.map(of));
    body.querySelector('[data-key="beard"]').hidden = look.sex === 'f';
    body.querySelector('[name="size"][value="adult"]').nextSibling.textContent = look.sex === 'f' ? 'Dorosła' : 'Dorosły';
  }
  const off = { headHex: look.head === 'none', hairHex: look.hair === 'bald' && look.beard === 'none' };
  for (const [key, v] of Object.entries(off)) $('mk-body').querySelector(`[data-key="${key}"]`).disabled = v;
}

buildMaker();
$('maker').addEventListener('input', (e) => {
  const el = e.target;
  if (el.name === 'sex') changeSex(el.value);
  else if (el.type === 'radio') look = { ...look, [el.name]: el.value };
  else if (el.id === 'f-name') {
    if (e.isComposing) return;
    const v = cleanName(el.value);
    if (v !== el.value) el.value = v;
    look = { ...look, name: v };
  } else if (el.id === 'f-num') {
    el.value = cleanNum(el.value);
    look = { ...look, num: el.value };
  }
  hints();
  studio?.setLook(look);
});
$('f-name').addEventListener('compositionend', (e) => {
  look = { ...look, name: cleanName(e.target.value) };
  studio?.setLook(look);
});
$('dice').addEventListener('click', () => {
  look = cleanLook(randomLook({ sex: look.sex, name: look.name, num: look.num }));
  fillMaker();
  studio?.setLook(look, { pop: true });
});
$('turn').addEventListener('click', () => {
  if (studio) studio.toYaw += Math.PI;
});
$('maker').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (screen !== 'maker' || !arena) return;
  const seat = current;
  look = { ...look, name: look.name.trim() };
  if (isOffensiveName(look.name)) {
    openTab('podpis');
    $('f-name').focus();
    toast('Z takim podpisem nie wpuścimy na stadion. Wpisz inny.');
    return;
  }
  $('seat-me').disabled = true;
  try {
    await arena.setMine(seat, look);
    save(seat.id, look);
    go('moje');
  } finally {
    $('seat-me').disabled = false;
  }
});

// ---- on the seat --------------------------------------------------------------------------------

$('goal').addEventListener('click', () => {
  arena?.goal();
  if (sound.on) {
    sound.cheer ||= new Audio(`${BASE}assets/audio/cheer.mp3`);
    sound.cheer.currentTime = 0;
    sound.cheer.volume = 0.7;
    sound.cheer.play().catch(() => {});
  }
});

/** The game's address: the site's root, or the build's own folder when the page is opened from there. */
function gameLink() {
  const code = saved && writeFanLink(saved.seat, saved.look);
  if (!code) return null;
  const url = new URL(location.pathname.startsWith(BASE) ? BASE : '/', location.origin);
  url.searchParams.set(FAN_PARAM, code);
  return url.href;
}
function linkCard() {
  const name = saved?.look.name;
  $('link').textContent = !name ? 'Dopisz imię do linku' : TOUCH && navigator.share ? 'Wyślij link do gry' : 'Skopiuj link do gry';
  $('link-text').textContent = name
    ? `Kto wejdzie do gry przez ten link, przed meczem zobaczy, jak machasz z trybuny, z podpisem „Jak zwykle jest z nami ${name}”.`
    : 'Z linkiem do gry ludek pomacha z trybuny przed meczem. Potrzebuje tylko imienia do podpisu.';
  $('link-url').hidden = true;
}
$('link').addEventListener('click', async () => {
  const url = gameLink();
  if (!url) {
    tab = 'podpis';
    go(`ludek-${saved.seat}`);
    return;
  }
  if (TOUCH && navigator.share) {
    try {
      await navigator.share({ title: 'HEJ WISŁA GOOOL!', text: `Jak zwykle jest z nami ${saved.look.name}`, url });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link skopiowany. Wejdź przez niego do gry i zacznij mecz.');
  } catch {
    const box = $('link-url');
    box.value = url;
    box.hidden = false;
    box.select();
    toast('Skopiuj link z pola poniżej.');
  }
});

const loadImage = (src) => new Promise((resolve) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = () => resolve(null);
  i.src = src;
});
$('photo').addEventListener('click', async () => {
  const btn = $('photo');
  btn.disabled = true;
  try {
    const W = 1080;
    const H = 1350;
    const shot = arena.photo(W, 1000);
    const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = cv.getContext('2d');
    g.fillStyle = '#0d1838';
    g.fillRect(0, 0, W, H);
    g.drawImage(shot, 0, 0);
    // the red band with the name, cut like the page's skewed tags
    g.fillStyle = '#d8102f';
    g.beginPath();
    g.moveTo(0, 965);
    g.lineTo(W, 905);
    g.lineTo(W, 1165);
    g.lineTo(0, 1165);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, 953);
    g.lineTo(W, 893);
    g.lineTo(W, 905);
    g.lineTo(0, 965);
    g.fill();
    const { seat } = arena.mine;
    const name = (saved.look.name || 'Hej Wisła!').toUpperCase();
    let size = 124;
    const font = (px, w = 900) => `italic ${w} ${px}px Archivo, "Arial Black", sans-serif`;
    do g.font = font(size);
    while (g.measureText(name).width > W - 120 && (size -= 4) > 40);
    g.textBaseline = 'alphabetic';
    g.fillText(name, 56, 1112);
    g.font = font(46, 800);
    g.fillText(`Bricket: ${standName(seat)}`, 56, 1238);
    g.fillStyle = '#c9d4f5';
    g.fillText(`Rząd ${seat.row}, miejsce ${seat.no}`, 56, 1298);
    const logo = await loadImage(`${BASE}assets/brand/logo-hej-wisla-gwiazda.svg`);
    if (logo) g.drawImage(logo, W - 56 - 330, 1192, 330, (330 * 533) / 1458);
    const blob = await new Promise((resolve) => cv.toBlob(resolve, 'image/jpeg', 0.92));
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `bricket-${seat.id}.jpg` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    toast('Zdjęcie zapisane w pobranych plikach.');
  } catch {
    toast('Nie udało się zrobić zdjęcia. Spróbuj jeszcze raz.');
  } finally {
    btn.disabled = false;
  }
});

// ---- sound (off until asked for) ----------------------------------------------------------------

const sound = { on: false, el: null, cheer: null };
function playSound() {
  const want = sound.on && !app.hidden && !document.hidden;
  if (want) {
    sound.el ||= Object.assign(new Audio(`${BASE}assets/audio/doping.mp3`), { loop: true });
    sound.el.volume = screen === 'sit' || screen === 'mine' ? 0.6 : 0.25;
    sound.el.play().catch(() => {});
  } else sound.el?.pause();
}
$('sound').addEventListener('click', () => {
  sound.on = !sound.on;
  $('sound').setAttribute('aria-pressed', String(sound.on));
  playSound();
});
document.addEventListener('visibilitychange', playSound);

// ---- where we are -------------------------------------------------------------------------------

let screen = '';
let current = null; // the seat of this screen
const go = (hash) => {
  location.hash = hash;
};
const STEP = { choose: 0, sit: 1, maker: 2, mine: 3 };

function parse() {
  const h = decodeURIComponent(location.hash.slice(1));
  const m = /^(siedze|ludek)-([A-G][DG]?-\d+-\d+)$/.exec(h);
  if (m) return { to: m[1] === 'siedze' ? 'sit' : 'maker', id: m[2] };
  if (h === 'stadion') return { to: 'choose' };
  return h === 'moje' ? { to: 'mine' } : { to: '' };
}

let scrollAt = 0;
let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  let { to, id } = parse();
  if (!to) {
    leave();
    return;
  }
  if (app.hidden) {
    scrollAt = window.scrollY;
    app.hidden = false;
    page.inert = true;
    document.documentElement.classList.add('in-app');
    studio?.stop();
    clearInterval(heroTimer);
  }
  if (!arena) {
    app.dataset.screen = 'load';
    if (!(await getArena())) {
      if (seq !== routeSeq) return;
      $('load').classList.add('is-off');
      $('load-text').textContent = 'Ta przeglądarka nie pokaże stadionu w 3D. Spróbuj w nowszej albo na innym urządzeniu.';
      $('load-back').hidden = false;
      return;
    }
    if (seq !== routeSeq) return;
  }
  let seat = null;
  if (to === 'sit' || to === 'maker') {
    seat = arena.map.byId.get(id);
    if (!seat || seat.sold) to = 'choose';
  } else if (to === 'mine') {
    seat = arena.mine?.seat;
    if (!seat) to = 'choose';
  }
  if (to === 'choose' && parse().to !== 'choose') history.replaceState(null, '', '#stadion');
  const from = screen;
  screen = to;
  current = seat;
  app.dataset.screen = to;
  $('hover').hidden = true;
  $('toast').classList.remove('is-on');
  [...$('path').children].forEach((li, i) => {
    li.classList.toggle('is-done', i < STEP[to]);
    if (i === STEP[to]) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });

  if (to === 'maker') await enterMaker(seat);
  else {
    if (from === 'maker') studio?.stop();
    arena.start();
    if (to === 'choose') enterChoose(from);
    if (to === 'sit') enterSit(seat);
    if (to === 'mine') enterMine(seat);
  }
  if (seq !== routeSeq) return;
  back(to, seat);
  insets();
  playSound();
  $(`h-${to}`)?.focus({ preventScroll: true });
}

/** The part of the screen that a panel covers, so the stadium centres its picture in the rest. */
function insets() {
  if (!arena) return;
  const W = innerWidth;
  const H = innerHeight;
  const box = screen === 'sit' ? $('sit-ticket') : screen === 'mine' ? document.querySelector('.mine-card') : null;
  const to = { left: 0, right: 0, bottom: 0 };
  if (box) {
    const b = box.getBoundingClientRect();
    if (b.width > W * 0.8) to.bottom = H - b.top;
    else if (screen === 'mine') to.right = W - b.left;
  } else if (screen === 'choose' && H > W) to.bottom = 130;
  arena.inset = to;
}
window.addEventListener('resize', insets);

function back(to, seat) {
  const [href, text] = {
    choose: ['#zasady', 'Zasady'],
    sit: ['#stadion', 'Stadion'],
    maker: [`#siedze-${seat?.id}`, 'Widok'],
    mine: ['#stadion', 'Stadion'],
  }[to];
  $('back').setAttribute('href', href);
  $('back-text').textContent = text;
}

function enterChoose(from) {
  $('choose-tip').textContent = TOUCH ? 'Przeciągnij, żeby obrócić stadion. Dotknij wolnego krzesełka.' : 'Przeciągnij, żeby obrócić stadion. Kółkiem przybliżysz. Kliknij wolne krzesełko.';
  arena.choose(from ? null : 'E');
  facing(arena._facing());
}

function enterSit(seat) {
  arena.sit(seat);
  $('sit-tip').textContent = 'Przeciągnij, żeby się rozejrzeć.';
  $('h-sit').textContent = standName(seat);
  bricket($('sit-bricket'), { stand: standName(seat), row: seat.row, no: seat.no, stub: ['Cały sezon', `${seatPrice(seat)} zł`, 'cena przykładowa'] });
  $('t-note').textContent = seat.hidden
    ? 'W czasie gry ta część trybuny jest ukryta, bo stoi przed kamerą.'
    : seat.standing ? 'W tym rzędzie Młyna dopinguje się na stojąco.' : '';
  const mine = seat === arena.mine?.seat;
  $('buy').textContent = mine ? 'Zmień ludka' : 'Kup Bricket';
  $('buy').setAttribute('href', `#ludek-${seat.id}`);
}

async function enterMaker(seat) {
  $('mk-seat').textContent = `${standName(seat)}, rząd ${seat.row}, miejsce ${seat.no}. W demie nic nie płacisz.`;
  fillMaker();
  arena.stop();
  const s = await getStudio();
  if (!s || screen !== 'maker') return;
  $('maker-fan').append(fanCanvas);
  s.turnable = true;
  await s.setLook(look);
  openTab(tab);
  s.start();
}

function enterMine(seat) {
  arena.show(seat);
  $('h-mine').textContent = saved?.look.name ? `${saved.look.name}, jesteś na trybunie` : 'Jesteś na trybunie';
  bricket($('mine-bricket'), { stand: standName(seat), row: seat.row, no: seat.no, stub: ['Sezon', '26/27'] });
  linkCard();
  $('mine-edit').setAttribute('href', `#ludek-${seat.id}`);
  $('mine-view').setAttribute('href', `#siedze-${seat.id}`);
}

function leave() {
  if (app.hidden) return;
  screen = '';
  app.hidden = true;
  page.inert = false;
  document.documentElement.classList.remove('in-app');
  studio?.stop();
  if (arena) {
    arena.stop();
    arena.tour();
  }
  playSound();
  const target = location.hash.length > 1 && $(location.hash.slice(1));
  if (target) target.scrollIntoView({ behavior: 'instant' });
  else window.scrollTo({ top: scrollAt, behavior: 'instant' });
  heroAt = 0;
  heroFan();
}

window.addEventListener('hashchange', route);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !app.hidden) $('back').click();
});
const stick = () => $('bar').classList.toggle('is-stuck', window.scrollY > (innerWidth > 560 ? 40 : innerHeight * 0.75));
window.addEventListener('scroll', stick, { passive: true });
stick();

route();
heroFan();
if (import.meta.env.DEV) window.__miejsca = { arena: () => arena, studio: () => studio };
