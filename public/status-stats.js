// The status page's long view (status.html): ./ws-health?stats=1 (server/statsBook.js) once a minute,
// drawn for the chosen period (today, 7 days, 30 days, everything kept). Plain DOM / SVG, no bundle:
// this file sits next to status.html and the service worker leaves it alone.
(() => {
  const HEALTH = 'ws-health';
  const POLL_MS = 60_000;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const root = document.getElementById('stats');
  if (!root) return;

  // categorical slots (validated for the dark surface #0a1f44: dataviz validate_palette, 5 slots pass;
  // the sixth, ROZWAŁKA's violet, was added by eye)
  const KINDS = [
    ['cpu', 'Z komputerem', '#338ced'],
    ['online', 'Online', '#e76624'],
    ['fortress', 'Twierdza', '#00a888'],
    ['2p', 'We dwóch', '#d28e05'],
    ['mayhem', 'Rozwałka', '#9a7cf2'],
    ['training', 'Trening', '#e24d8b'],
  ];
  const SCREENS = {
    menu: 'Menu',
    intro: 'Intro meczu',
    draft: 'Wybór składu',
    side_select: 'Wybór stron',
    match: 'Mecz z komputerem / we dwóch / Rozwałka',
    fortress: 'Twierdza (plansza)',
    training: 'Trening',
    online_lobby: 'Lobby online',
    online_match: 'Mecz online',
  };
  const DEVICES = { phone: 'Telefon', tablet: 'Tablet', desktop: 'Komputer' };
  const SYSTEMS = { android: 'Android', ios: 'iOS / iPadOS', windows: 'Windows', mac: 'macOS', linux: 'Linux', chromeos: 'ChromeOS', other: 'Inny' };
  const BROWSERS = { chrome: 'Chrome', safari: 'Safari', firefox: 'Firefox', edge: 'Edge', opera: 'Opera', samsung: 'Samsung Internet', other: 'Inna' };
  const CTLS = { kb: 'Klawiatura', pad: 'Pad', touch: 'Dotyk', padlink: 'Telefon jako pad' };
  const DIFFS = { easy: 'Łatwy', normal: 'Normalny', hard: 'Trudny' };
  const DRILLS = { freekick: 'Rzuty wolne', volley: 'Złoty wolej', feint: 'Zwody 1 na 1', crossbar: 'Król poprzeczki', slalom: 'Slalom na Ośrodku' };
  const SESSION_BUCKETS = ['< 1 min', '1–5 min', '5–15 min', '15–30 min', '30–60 min', '> 1 h'];
  const WEEKDAYS = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb', 'Nd'];
  const BLUE_RAMP = ['#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#9dc8f7'];

  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const fmt = (v, digits = 0) => num(v).toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const pct = (a, b, digits = 0) => (b > 0 ? `${fmt((a / b) * 100, digits)}%` : '–');
  const regionName = (() => {
    try {
      const dn = new Intl.DisplayNames(['pl'], { type: 'region' });
      return (cc) => (cc === '??' ? 'Nieznany' : dn.of(cc) || cc);
    } catch {
      return (cc) => cc;
    }
  })();

  function dur(sec) {
    sec = Math.max(0, Math.round(num(sec)));
    if (sec < 60) return `${sec} s`;
    if (sec < 3600) return `${Math.floor(sec / 60)} min ${sec % 60 ? `${sec % 60} s` : ''}`.trim();
    if (sec < 86400) return `${Math.floor(sec / 3600)} h ${Math.floor((sec % 3600) / 60)} min`;
    return `${fmt(Math.floor(sec / 86400))} d ${Math.floor((sec % 86400) / 3600)} h`;
  }
  const hours = (sec) => (num(sec) >= 3600 ? `${fmt(num(sec) / 3600, num(sec) >= 36000 ? 0 : 1)} h` : dur(sec));
  function bytes(b) {
    b = num(b);
    if (b < 1024) return `${fmt(b)} B`;
    if (b < 1024 ** 2) return `${fmt(b / 1024, 1)} KB`;
    if (b < 1024 ** 3) return `${fmt(b / 1024 ** 2, 1)} MB`;
    return `${fmt(b / 1024 ** 3, 2)} GB`;
  }
  const dayLabel = (iso, long = false) => {
    const [y, m, d] = String(iso).split('-').map(Number);
    if (!y) return iso;
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('pl-PL', long ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'numeric' });
  };
  const weekdayOf = (iso) => {
    const [y, m, d] = String(iso).split('-').map(Number);
    return (new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay() + 6) % 7; // Monday first
  };
  const when = (ms) =>
    Number.isFinite(ms) ? new Date(ms).toLocaleString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

  // ---- DOM helpers ----
  function h(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
    return e;
  }
  function s(tag, attrs = {}, parent = null) {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  const card = (title, ...kids) => h('article', { class: 'card' }, title ? h('h2', { text: title }) : null, ...kids);
  const note = (text) => h('p', { class: 'note', text });
  const facts = (items) =>
    h(
      'dl',
      { class: 'facts' },
      items.map(([dt, dd, title]) => h('div', { title: title || null }, h('dt', { text: dt }), h('dd', { text: dd })))
    );
  /** A section head: marker, title, rule; `when` names the period the numbers cover. */
  const secHead = (id, title, when = '', sub = true) =>
    h('header', { class: sub ? 'sec-head sub' : 'sec-head', id }, h('h2', { text: title }), when ? h('span', { class: 'when', text: when }) : null);
  /** n gold stars out of five, the rest dimmed. */
  const starsNode = (n) =>
    h('span', { class: 'st-stars', 'aria-label': `${n} na 5 gwiazdek` }, '★'.repeat(n), h('span', { class: 'off', 'aria-hidden': 'true', text: '★'.repeat(5 - n) }));
  /** Facts in titled groups: [[title, items]]. */
  const factGroups = (groups) => h('div', { class: 'fgroups' }, groups.map(([title, items]) => h('div', { class: 'fgroup' }, h('h3', { text: title }), facts(items))));
  function kpi(label, value, sub) {
    return h('article', { class: 'card' }, h('p', { class: 'label', text: label }), h('p', { class: 'value', text: value }), h('p', { class: 'sub', text: sub || ' ' }));
  }

  /** Ranked bars: [[name, value, shown?]] largest first. */
  function ranked(list, { show = (v) => fmt(v), limit = 12, empty = 'Brak danych z tego okresu.', sort = true } = {}) {
    const rows = list.filter((r) => num(r[1]) > 0);
    if (sort) rows.sort((a, b) => b[1] - a[1]);
    if (!rows.length) return h('p', { class: 'empty', text: empty });
    const total = rows.reduce((a, r) => a + r[1], 0);
    const shown = rows.slice(0, limit);
    const rest = rows.slice(limit).reduce((a, r) => a + r[1], 0);
    if (rest > 0) shown.push([`Pozostałe (${rows.length - limit})`, rest]);
    const top = Math.max(...shown.map((r) => r[1]));
    return h(
      'ul',
      { class: 'rows' },
      shown.map(([name, v]) =>
        h(
          'li',
          { class: 'row', title: `${name instanceof Node ? name.getAttribute('aria-label') || name.textContent : name}: ${show(v)} (${pct(v, total, 1)})` },
          h('span', { class: 'name' }, name),
          h('span', { class: 'bar' }, Object.assign(h('i'), { style: `width:${Math.max(1, (v / top) * 100)}%` })),
          h('span', { class: 'num', text: show(v) }),
          h('span', { class: 'pct', text: pct(v, total) })
        )
      )
    );
  }

  // ---- the tooltip shared by the charts ----
  const tip = h('div', { class: 'st-tip', role: 'status', hidden: true });
  document.body.appendChild(tip);
  function showTip(ev, lines) {
    tip.replaceChildren(...lines.map((l) => (typeof l === 'string' ? h('div', { text: l }) : l)));
    tip.hidden = false;
    const pad = 14;
    const w = tip.offsetWidth;
    const hh = tip.offsetHeight;
    let x = ev.clientX + pad;
    let y = ev.clientY + pad;
    if (x + w > window.innerWidth - 8) x = ev.clientX - w - pad;
    if (y + hh > window.innerHeight - 8) y = ev.clientY - hh - pad;
    tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  }
  const hideTip = () => (tip.hidden = true);
  const swatch = (color) => h('i', { class: 'st-sw', style: `background:${color}` });

  // ---- aggregation over the chosen days ----
  const MAX_KEYS = new Set(['pk', 'po', 'pm', 'waitMax', 'best']);
  function add(into, from, key = '') {
    for (const [k, v] of Object.entries(from || {})) {
      if (k === 'day') continue;
      if (typeof v === 'number') into[k] = MAX_KEYS.has(k) ? Math.max(num(into[k]), v) : num(into[k]) + v;
      else if (Array.isArray(v)) {
        if (key === 'city') {
          // [n, lat, lon, region]
          const e = (into[k] ||= [0, v[1], v[2], v[3]]);
          e[0] += num(v[0]);
        } else {
          const a = (into[k] ||= Array(v.length).fill(0));
          v.forEach((x, i) => (a[i] = num(a[i]) + num(x)));
        }
      } else if (v && typeof v === 'object') add((into[k] ||= {}), v, k);
    }
    return into;
  }

  let data = null;
  let period = 7;
  let map = null; // status-pl-map.json

  function pickDays() {
    const days = data?.days || [];
    return period > 0 ? days.slice(-period) : days.slice();
  }

  // ---- charts ----
  const CW = 620;
  const CH = 230;
  const CM = { l: 36, r: 8, t: 10, b: 26 };
  function niceTop(v) {
    v = Math.max(v, 4);
    for (let p = 1; ; p *= 10) for (const m of [1, 2, 5]) if (Math.ceil(v / (m * p)) <= 5) return { step: m * p, n: Math.max(2, Math.ceil(v / (m * p))) };
  }

  /** Bars over time; series = [[key, name, color]] stacked bottom-up; cols = [{ label, tip, values: {key: n} }]. */
  function stackedBars(cols, series, { ariaLabel, labelEvery = 1 }) {
    const svg = s('svg', { viewBox: `0 0 ${CW} ${CH}`, role: 'img', 'aria-label': ariaLabel, class: 'st-chart st-bars' });
    const totals = cols.map((c) => series.reduce((a, [k]) => a + num(c.values[k]), 0));
    const ax = niceTop(Math.max(0, ...totals));
    const top = ax.step * ax.n;
    const y = (v) => CH - CM.b - (v / top) * (CH - CM.t - CM.b);
    for (let i = 0; i <= ax.n; i++) {
      const v = ax.step * i;
      s('line', { class: i ? 'gridl' : 'base', x1: CM.l, x2: CW - CM.r, y1: y(v), y2: y(v) }, svg);
      s('text', { x: CM.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, svg).textContent = fmt(v);
    }
    const slot = (CW - CM.l - CM.r) / Math.max(1, cols.length);
    const bw = Math.max(2, Math.min(28, slot * 0.72));
    cols.forEach((c, i) => {
      const x = CM.l + slot * i + (slot - bw) / 2;
      let acc = 0;
      const g = s('g', {}, svg);
      const segs = series.filter(([k]) => num(c.values[k]) > 0);
      segs.forEach(([k, , color], j) => {
        const v = num(c.values[k]);
        const y0 = y(acc);
        const y1 = y(acc + v);
        acc += v;
        const gap = j > 0 ? 2 : 0; // a 2px surface gap between segments
        const hgt = Math.max(0, y0 - y1 - gap);
        if (j === segs.length - 1 && hgt > 4) {
          const r = Math.min(4, bw / 2);
          s('path', { d: `M${x} ${y0 - gap} V${y1 + r} Q${x} ${y1} ${x + r} ${y1} H${x + bw - r} Q${x + bw} ${y1} ${x + bw} ${y1 + r} V${y0 - gap} Z`, fill: color }, g);
        } else s('rect', { x, y: y1, width: bw, height: hgt, fill: color }, g);
      });
      // every labelEvery-th column and the last one; a regular label too close to the last one gives way
      const lastI = cols.length - 1;
      const regular = i % labelEvery === 0 && (i === lastI || lastI - i >= Math.max(1, labelEvery * 0.75));
      if (regular || i === lastI) {
        s('text', { x: x + bw / 2, y: CH - 8, 'text-anchor': 'middle' }, svg).textContent = c.label;
      }
      // hit target: the whole column
      const hit = s('rect', { x: CM.l + slot * i, y: CM.t, width: slot, height: CH - CM.t - CM.b, fill: 'transparent' }, svg);
      const lines = () => [
        h('b', { text: c.tip }),
        ...series.filter(([k]) => num(c.values[k]) > 0).map(([k, name, color]) => h('div', {}, swatch(color), `${name}: ${fmt(c.values[k])}`)),
        series.length > 1 ? `Razem: ${fmt(totals[i])}` : null,
      ].filter(Boolean);
      hit.addEventListener('pointermove', (ev) => {
        g.classList.add('is-hover');
        showTip(ev, lines());
      });
      hit.addEventListener('pointerleave', () => {
        g.classList.remove('is-hover');
        hideTip();
      });
    });
    return h('div', { class: 'st-scroll' }, svg);
  }

  function legend(series) {
    return h(
      'ul',
      { class: 'st-legend' },
      series.map(([, name, color]) => h('li', {}, swatch(color), name))
    );
  }

  function dataTable(head, rows) {
    return h(
      'details',
      {},
      h('summary', { text: 'Tabela' }),
      h(
        'div',
        { class: 'tablewrap' },
        h('table', {}, h('thead', {}, h('tr', {}, head.map((t) => h('th', { text: t })))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', { text: c }))))))
      )
    );
  }

  /** Weekday × hour heatmap of matches begun. */
  function heatmap(days) {
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    const seen = Array(7).fill(0);
    for (const d of days) {
      const wd = weekdayOf(d.day);
      seen[wd]++;
      (d.mh || []).forEach((v, hr) => (grid[wd][hr] += num(v)));
    }
    const max = Math.max(1, ...grid.flat());
    const W = 1180;
    const cw = (W - 34) / 24;
    const chh = 24;
    const svg = s('svg', { viewBox: `0 0 ${W} ${7 * (chh + 2) + 22}`, role: 'img', 'aria-label': 'Mecze według dnia tygodnia i godziny', class: 'st-chart st-heat' });
    for (let wd = 0; wd < 7; wd++) {
      s('text', { x: 0, y: wd * (chh + 2) + chh / 2 + 4 }, svg).textContent = WEEKDAYS[wd];
      for (let hr = 0; hr < 24; hr++) {
        const v = grid[wd][hr];
        const i = v > 0 ? Math.min(BLUE_RAMP.length - 1, Math.floor((v / max) * (BLUE_RAMP.length - 1) + 0.5)) : -1;
        const r = s('rect', { x: 34 + hr * cw, y: wd * (chh + 2), width: cw - 2, height: chh, rx: 2, fill: i < 0 ? 'rgba(255,255,255,0.04)' : BLUE_RAMP[i] }, svg);
        r.addEventListener('pointermove', (ev) => showTip(ev, [h('b', { text: `${WEEKDAYS[wd]}, ${hr}:00–${hr + 1}:00` }), `Mecze: ${fmt(v)}`, seen[wd] > 1 ? `Dni w okresie: ${seen[wd]}` : '']));
        r.addEventListener('pointerleave', hideTip);
      }
    }
    for (let hr = 0; hr < 24; hr += 2) s('text', { x: 34 + hr * cw, y: 7 * (chh + 2) + 16 }, svg).textContent = `${hr}:00`;
    return h('div', {}, h('div', { class: 'st-scroll' }, svg), h('div', { class: 'st-ramp' }, h('span', { text: 'mniej' }), ...BLUE_RAMP.map((c) => h('i', { style: `background:${c}` })), h('span', { text: 'więcej' })));
  }

  /** Poland: voivodeships shaded by first visits, towns as dots (status-pl-map.json). */
  function polandMap(geo) {
    if (!map) return h('p', { class: 'empty', text: 'Mapa się wczytuje…' });
    const regions = geo.r || {};
    const max = Math.max(1, ...Object.values(regions).map(num));
    const svg = s('svg', { viewBox: map.viewBox, role: 'img', 'aria-label': 'Mapa Polski: skąd grają', class: 'st-map' });
    for (const [name, d] of Object.entries(map.regions || {})) {
      const v = num(regions[name]);
      const i = v > 0 ? Math.min(BLUE_RAMP.length - 1, Math.floor((v / max) * (BLUE_RAMP.length - 1) + 0.5)) : -1;
      const p = s('path', { d, class: 'st-reg', fill: i < 0 ? 'rgba(255,255,255,0.06)' : BLUE_RAMP[i] }, svg);
      p.addEventListener('pointermove', (ev) => showTip(ev, [h('b', { text: `woj. ${name}` }), `Odwiedzający: ${fmt(v)}`]));
      p.addEventListener('pointerleave', hideTip);
    }
    const cities = Object.entries(geo.city || {})
      .filter(([, e]) => Number.isFinite(e[1]) && Number.isFinite(e[2]))
      .sort((a, b) => b[1][0] - a[1][0]);
    const top = Math.max(1, ...cities.map(([, e]) => e[0]));
    const [, , vw] = map.viewBox.split(/\s+/).map(Number);
    for (const [name, [n, lat, lon]] of cities.slice(0, 150).reverse()) {
      const [x, y] = project(lat, lon);
      const r = Math.max(vw * 0.006, Math.sqrt(n / top) * vw * 0.035);
      const c = s('circle', { cx: x, cy: y, r, class: 'st-city' }, svg);
      c.addEventListener('pointermove', (ev) => showTip(ev, [h('b', { text: name }), `Odwiedzający: ${fmt(n)}`]));
      c.addEventListener('pointerleave', hideTip);
    }
    return svg;
  }
  function project(lat, lon) {
    const p = map.projection || {};
    return [(lon - p.lon0) * p.kx + (p.x0 || 0), (p.lat0 - lat) * p.ky + (p.y0 || 0)];
  }

  // ---- the period's view ----
  function render() {
    if (!data) return;
    const days = pickDays();
    const A = days.reduce((a, d) => add(a, d), {});
    const m = A.m || {};
    const on = A.on || {};
    const t = A.t || {};
    const totalTime = Object.values(t).reduce((a, v) => a + num(v), 0);
    const matchTime = num(t.match) + num(t.online_match);
    const matchesAll = num(m.cpu) + num(m['2p']) + num(m.fortress) + num(m.mayhem) + num(m.online) + num(m.training); // treningi też
    const endedSessions = (A.sh || []).reduce((a, v) => a + num(v), 0);
    const pLabel = period === 1 ? 'dziś' : period > 0 ? `w ${period} dni` : `od ${dayLabel(data.days[0]?.day, true)}`;
    const out = [];

    // --- traffic: headline numbers, matches and visitors over time, when they play ---
    out.push(secHead('st-ruch', 'Ruch', pLabel));
    out.push(
      h(
        'section',
        { class: 'grid kpis' },
        kpi('Odwiedzający', fmt(A.v), `${pLabel} · nowi: ${fmt(A.nv)} (${pct(A.nv, A.v)})`),
        kpi('Sesje', fmt(A.s), `średnio ${endedSessions ? dur(num(A.sd) / endedSessions) : '–'} · urządzenia słabsze: ${pct(A.low, A.s)}`),
        kpi('Czas w grze', hours(totalTime), `w meczach: ${hours(matchTime)} (${pct(matchTime, totalTime)})`),
        kpi('Mecze', fmt(matchesAll), `w tym online: ${fmt(m.online)} · treningi: ${fmt(m.training)}`),
        kpi('Najwięcej naraz', fmt(A.pk), `graczy online naraz: ${fmt(A.po)} · meczów online: ${fmt(A.pm)}`)
      )
    );

    // --- matches over time ---
    const kindsUsed = KINDS.filter(([k]) => days.some((d) => num(d.m?.[k]) > 0));
    let chartBox;
    if (period === 1) {
      const d = days[days.length - 1] || {};
      const cols = (d.mh || Array(24).fill(0)).map((v, hr) => ({ label: `${hr}`, tip: `${hr}:00–${hr + 1}:00`, values: { all: v } }));
      chartBox = card(
        'Mecze dziś, godzina po godzinie',
        stackedBars(cols, [['all', 'Mecze', KINDS[0][2]]], { ariaLabel: 'Mecze dziś według godziny', labelEvery: 3 }),
        note('Wszystkie rodzaje meczów razem, także treningi (czas polski).'),
        dataTable(['Godzina', 'Mecze'], cols.map((c) => [c.tip, fmt(c.values.all)]))
      );
    } else {
      const cols = days.map((d) => ({ label: dayLabel(d.day), tip: dayLabel(d.day, true), values: d.m || {} }));
      chartBox = card(
        'Mecze dzień po dniu',
        legend(kindsUsed),
        stackedBars(cols, kindsUsed, { ariaLabel: `Mecze dzień po dniu, ${pLabel}`, labelEvery: Math.ceil(cols.length / 8) }),
        dataTable(['Dzień', ...kindsUsed.map((k) => k[1]), 'Razem'], cols.map((c) => [c.tip, ...kindsUsed.map(([k]) => fmt(c.values[k])), fmt(kindsUsed.reduce((a, [k]) => a + num(c.values[k]), 0))]))
      );
    }
    const visitCols =
      period === 1
        ? ((days[days.length - 1] || {}).vh || Array(24).fill(0)).map((v, hr) => ({ label: `${hr}`, tip: `${hr}:00–${hr + 1}:00`, values: { v } }))
        : days.map((d) => ({ label: dayLabel(d.day), tip: dayLabel(d.day, true), values: { v: d.v } }));
    const visitBox = card(
      period === 1 ? 'Wejścia do gry dziś, godzina po godzinie' : 'Odwiedzający dzień po dniu',
      stackedBars(visitCols, [['v', period === 1 ? 'Sesje' : 'Odwiedzający', KINDS[0][2]]], {
        ariaLabel: period === 1 ? 'Sesje dziś według godziny' : 'Odwiedzający dzień po dniu',
        labelEvery: period === 1 ? 3 : Math.ceil(visitCols.length / 8),
      }),
      note(period === 1 ? 'Rozpoczęte sesje (otwarcia gry), czas polski.' : 'Pierwsze wejście danego dnia z danej przeglądarki.'),
      dataTable([period === 1 ? 'Godzina' : 'Dzień', period === 1 ? 'Sesje' : 'Odwiedzający'], visitCols.map((c) => [c.tip, fmt(c.values.v)]))
    );
    out.push(h('section', { class: 'grid two' }, chartBox, visitBox));

    // --- when ---
    out.push(h('section', { class: 'grid one' }, card('Kiedy grają', heatmap(days), note('Rozpoczęte mecze (wszystkie rodzaje) według dnia tygodnia i godziny, czas polski.'))));
    out.push(secHead('st-skad', 'Skąd grają', pLabel));

    // --- where ---
    const geo = A.geo || {};
    const cityList = Object.entries(geo.city || {}).map(([name, e]) => [name, num(e[0])]);
    const regionList = Object.entries(geo.r || {}).map(([name, v]) => [name, v]);
    const countryList = Object.entries(geo.c || {}).map(([cc, v]) => [regionName(cc), v]);
    out.push(
      h(
        'section',
        { class: 'grid two' },
        card('Mapa', polandMap(geo), note('Odwiedzający według miejsca, które wskazuje adres IP (lokalna baza, adres nie jest zapisywany). Dokładność dla sieci komórkowych bywa niska: operator często „wychodzi” w innym mieście.')),
        card('Miasta', ranked(cityList, { limit: 14 }))
      ),
      h('section', { class: 'grid three' }, card('Województwa', ranked(regionList, { limit: 12 })), card('Kraje', ranked(countryList, { limit: 12 })), card('Język przeglądarki', ranked(Object.entries(A.lg || {}).map(([k, v]) => [k.toUpperCase(), v]))))
    );

    // --- on what ---
    out.push(secHead('st-sprzet', 'Na czym grają', pLabel));
    out.push(
      h(
        'section',
        { class: 'grid three' },
        h(
          'div',
          { class: 'stack' },
          card('Urządzenia', ranked(Object.entries(A.dv || {}).map(([k, v]) => [DEVICES[k] || k, v]))),
          card('Kontrolery (czas gry)', ranked(Object.entries(A.ct || {}).map(([k, v]) => [CTLS[k] || k, v]), { show: hours }), note('Ostatnio użyte urządzenie sterujące.'))
        ),
        card('Systemy', ranked(Object.entries(A.os || {}).map(([k, v]) => [SYSTEMS[k] || k, v]))),
        card('Przeglądarki', ranked(Object.entries(A.br || {}).map(([k, v]) => [BROWSERS[k] || k, v])))
      )
    );

    // --- how they play: time, sessions, matches with the computer, online ---
    out.push(secHead('st-gra', 'Jak grają', pLabel));
    out.push(
      h(
        'section',
        { class: 'grid two' },
        card('Gdzie spędzają czas', ranked(Object.entries(t).map(([k, v]) => [SCREENS[k] || k, v]), { show: hours })),
        card(
          'Długość sesji',
          ranked(SESSION_BUCKETS.map((b, i) => [b, num((A.sh || [])[i])]).filter((r) => r[1] > 0), { limit: 6, sort: false }),
          facts([
            ['Średnio', endedSessions ? dur(num(A.sd) / endedSessions) : '–'],
            ['Sesje zakończone', fmt(endedSessions)],
            ['Trwają teraz', fmt(data.openSessions)],
          ]),
          note('Liczy się czas z widoczną kartą gry. Sesja kończy się po 30 min bez sygnału.')
        )
      )
    );

    // --- vs the computer ---
    const drillRows = Object.entries(DRILLS).map(([k, name]) => {
      const e = (A.tr || {})[k] || {};
      const rec = data.records?.[`drill_${k}`];
      return [name, fmt(e.n), e.n ? fmt(num(e.sum) / e.n) : '–', e.n ? fmt(e.best) : '–', rec ? fmt(rec.v) : '–'];
    });
    const cpu = A.cpu || {};
    const cpuN = num(cpu.w) + num(cpu.d) + num(cpu.l);
    const diffRows = Object.entries(cpu.diff || {}).map(([k, r]) => {
      const n = num(r.w) + num(r.d) + num(r.l);
      return [DIFFS[k] || k, fmt(n), fmt(r.w), fmt(r.d), fmt(r.l), pct(r.w, n)];
    });
    const hdList = Object.entries(A.hd || {})
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([k, v]) => [`${Math.round(Number(k) / 60) || 1} min połowa`, v]);
    out.push(
      h(
        'section',
        { class: 'grid two' },
        card(
          'Z komputerem i w Twierdzy',
          facts([
            ['Mecze dokończone', fmt(cpuN)],
            ['Wygrane', pct(cpu.w, cpuN)],
            ['Remisy', pct(cpu.d, cpuN)],
            ['Porażki', pct(cpu.l, cpuN)],
            ['Gole na mecz', cpuN ? fmt((num(cpu.gf) + num(cpu.ga)) / cpuN, 1) : '–'],
            ['Strzelone : stracone', `${fmt(cpu.gf)} : ${fmt(cpu.ga)}`],
          ]),
          diffRows.length ? h('div', { class: 'tablewrap st-gap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Poziom', 'Mecze', 'W', 'R', 'P', 'Wygrane'].map((x) => h('th', { text: x })))), h('tbody', {}, diffRows.map((r) => h('tr', {}, r.map((c) => h('td', { text: c }))))))) : null,
          note('Wynik po regulaminowym czasie (z dogrywką), z perspektywy gracza.')
        ),
        h(
          'div',
          { class: 'stack' },
          card('Długość meczu', ranked(hdList, { sort: false }), note('Wybrana długość połowy w meczach z komputerem, we dwóch i w Twierdzy.')),
          card(
            'Trening',
            h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Ćwiczenie', 'Podejścia', 'Średnio', 'Najlepszy', 'Rekord'].map((x) => h('th', { text: x })))), h('tbody', {}, drillRows.map((r) => h('tr', {}, r.map((c) => h('td', { text: c }))))))),
            note('Punkty. Rekord: najlepszy wynik od początku liczenia.')
          )
        )
      )
    );

    // --- online ---
    out.push(
      h(
        'section',
        { class: 'grid one' },
        card(
          'Online',
          factGroups([
            [
              'Mecze',
              [
                ['Mecze', fmt(on.n)],
                ['W tym Rozwałka', on.n > 0 ? `${fmt(on.mayhem)} (${pct(num(on.mayhem), on.n)})` : fmt(on.mayhem)],
                ['Dokończone', fmt(on.done)],
                ['Rankingowe', fmt(on.rated)],
                ['Rewanże', pct(on.rm, on.n)],
                ['Wyjścia z meczu', pct(on.quit, on.done)],
                ['Gole na mecz', on.done - on.quit > 0 ? fmt(num(on.goals) / (on.done - on.quit), 1) : '–'],
                ['Remisy', fmt(on.draw)],
                ['Złota bramka', fmt(on.gg)],
                ['Rzuty karne', fmt(on.so)],
              ],
            ],
            [
              'Szybki mecz',
              [
                ['Pary', fmt(on.pairs)],
                ['W tym do Rozwałki', fmt(on.mayhemPairs)],
                ['Ten sam kontroler', pct(on.same, on.pairs)],
                ['Średnie czekanie', on.waitN ? dur(num(on.wait) / on.waitN) : '–'],
                ['Najdłuższe czekanie', on.waitN ? dur(on.waitMax) : '–'],
              ],
            ],
            [
              'Połączenie',
              [
                ['Średni ping', on.pingN ? `${fmt(num(on.ping) / on.pingN)} ms` : '–'],
                ['Zerwane połączenia', fmt(num(on.drop) + num(on.back))],
                ['Powroty do meczu', pct(on.back, num(on.drop) + num(on.back))],
              ],
            ],
          ])
        )
      )
    );

    // --- ranking + training ---
    const rk = data.ranking || {};
    const stars = rk.stars || [];
    out.push(secHead('st-ranking', 'Ranking online', 'teraz'));
    out.push(
      h(
        'section',
        { class: 'grid rank' },
        card(
          'Najlepsza dziesiątka',
          (rk.top || []).length
            ? h(
                'div',
                { class: 'tablewrap' },
                h(
                  'table',
                  { class: 'st-rank' },
                  h('thead', {}, h('tr', {}, ['#', 'Gracz', 'Ranking', 'Gwiazdki', 'Mecze'].map((x) => h('th', { text: x })))),
                  h(
                    'tbody',
                    {},
                    rk.top.map((e, i) =>
                      h(
                        'tr',
                        {},
                        h('td', {}, h('span', { class: 'st-pos', 'data-p': String(i + 1), text: String(i + 1) })),
                        h('td', { text: e.name }),
                        h('td', { text: fmt(e.elo) }),
                        h('td', {}, starsNode(starsOf(e.elo))),
                        h('td', { text: fmt(e.games) })
                      )
                    )
                  )
                )
              )
            : h('p', { class: 'empty', text: 'Nikt jeszcze nie rozegrał 5 meczów rankingowych.' }),
          note('Nick z ostatniego meczu online. Na liście gracze po co najmniej 5 meczach rankingowych.')
        ),
        card(
          'Gwiazdki',
          ranked([5, 4, 3, 2, 1].map((n) => [starsNode(n), num(stars[n - 1])]), { limit: 5, empty: 'Brak meczów rankingowych.', sort: false }),
          facts([
            ['Gracze z rankingiem', fmt(rk.rated)],
            [`Mecze rankingowe ${pLabel}`, fmt(on.rated)],
            ['Najwyższy ranking', data.records?.highestElo ? fmt(data.records.highestElo.v) : '–'],
          ]),
          note('Ranking za mecze rankingowe online (szybki mecz). Gwiazdki: 1 do 849 pkt, 2 od 850, 3 od 950, 4 od 1100, 5 od 1250.')
        )
      )
    );

    // --- records, in three groups (RECORDS order kept inside each) ---
    const recCards = recordCards();
    const REC_GROUPS = [
      ['Frekwencja', (k) => ['pages', 'onlinePlayers', 'onlineMatches', 'visitorsDay', 'matchesDay', 'matchesHour', 'longestSession'].includes(k)],
      ['Online', (k) => ['highestElo', 'winStreak', 'biggestWin', 'mostGoals', 'fastestGoal'].includes(k)],
      ['Z komputerem i trening', (k) => k === 'cpuWin_hard' || k.startsWith('drill_')],
    ];
    out.push(secHead('rekordy', 'Rekordy', 'od początku liczenia', false));
    for (const [title, test] of REC_GROUPS) {
      const cards = RECORDS.map(([key], i) => (test(key) ? recCards[i] : null)).filter(Boolean);
      if (cards.length) out.push(h('h3', { class: 'rec-group', text: title }), h('section', { class: 'grid records' }, cards));
    }

    // --- server ---
    const net = data.net || {};
    const nA = A.net || {};
    out.push(
      secHead('serwer', 'Serwer', '', false),
      h(
        'section',
        { class: 'grid two' },
        card(
          'Sieć',
          facts([
            ['Wysłane teraz', `${bytes(num(net.out) / num(net.sec, 60))}/s`],
            ['Odebrane teraz', `${bytes(num(net.in) / num(net.sec, 60))}/s`],
            ['Wiadomości teraz', `${fmt(num(net.msgs) / num(net.sec, 60), 1)}/s`],
            ['Otwarte połączenia', fmt(net.sockets)],
            [`Wysłane ${pLabel}`, bytes(nA.out)],
            [`Odebrane ${pLabel}`, bytes(nA.in)],
            ['Nowe połączenia', fmt(nA.conns)],
            ['Wysłane od początku', bytes(data.totals?.net?.out)],
          ]),
          note('Mecze online (po kompresji). Strona i pliki gry idą osobno, przez serwer WWW.')
        ),
        card(
          'Starty serwera',
          h(
            'ul',
            { class: 'st-versions' },
            (data.versions || [])
              .slice(-10)
              .reverse()
              .map((v) => h('li', {}, h('b', { text: v.v || '–' }), ` ${when(v.at)}`))
          ),
          note('Każde wdrożenie zmian w serwerze to restart (po zakończeniu meczów online).')
        )
      )
    );

    root.replaceChildren(...out);
    const src = data.geo;
    const attr = document.getElementById('st-geo-attr');
    if (attr) {
      attr.replaceChildren();
      if (src?.name) attr.append(' · Lokalizacja: ', h('a', { href: 'https://db-ip.com', rel: 'noopener', text: `IP Geolocation by DB-IP` }), ` (${src.month || ''}, CC BY 4.0)`);
    }
    const since = document.getElementById('st-since');
    if (since) since.textContent = data.days?.length ? `Liczone od ${dayLabel(data.days[0].day, true)} · dane co minutę` : '';
  }

  function starsOf(elo) {
    const from = [0, 850, 950, 1100, 1250];
    let n = 1;
    for (let i = 0; i < from.length; i++) if (elo >= from[i]) n = i + 1;
    return n;
  }
  const starsText = (elo) => '★'.repeat(starsOf(elo)) + '☆'.repeat(5 - starsOf(elo));

  const RECORDS = [
    ['pages', 'Najwięcej grających naraz', (r) => fmt(r.v)],
    ['onlinePlayers', 'Najwięcej graczy online naraz', (r) => fmt(r.v)],
    ['onlineMatches', 'Najwięcej meczów online naraz', (r) => fmt(r.v)],
    ['visitorsDay', 'Najwięcej odwiedzających w dzień', (r) => fmt(r.v), (r) => dayLabel(r.x, true)],
    ['matchesDay', 'Najwięcej meczów w dzień', (r) => fmt(r.v), (r) => dayLabel(r.x, true)],
    ['matchesHour', 'Najwięcej meczów w godzinę', (r) => fmt(r.v), (r) => `${dayLabel(String(r.x).slice(0, 10), true)}, ${String(r.x).slice(11)}`],
    ['longestSession', 'Najdłuższa sesja', (r) => dur(r.v)],
    ['highestElo', 'Najwyższy ranking', (r) => `${fmt(r.v)} ${starsText(r.v)}`],
    ['winStreak', 'Najdłuższa seria wygranych online', (r) => `${fmt(r.v)} z rzędu`],
    ['biggestWin', 'Najwyższa wygrana online', (r) => r.x || fmt(r.v)],
    ['mostGoals', 'Najwięcej goli w meczu online', (r) => `${fmt(r.v)} (${r.x})`],
    ['fastestGoal', 'Najszybszy gol online', (r) => `${fmt(Math.max(1, r.v))}. minuta`],
    ['cpuWin_hard', 'Najwyższa wygrana z komputerem (trudny)', (r) => r.x || fmt(r.v)],
    ['drill_freekick', 'Trening: rzuty wolne', (r) => `${fmt(r.v)} pkt`],
    ['drill_volley', 'Trening: złoty wolej', (r) => `${fmt(r.v)} pkt`],
    ['drill_feint', 'Trening: zwody 1 na 1', (r) => `${fmt(r.v)} pkt`],
    ['drill_crossbar', 'Trening: król poprzeczki', (r) => `${fmt(r.v)} pkt`],
    ['drill_slalom', 'Trening: slalom na Ośrodku', (r) => `${fmt(r.v)} pkt`],
  ];
  function recordCards() {
    const rec = data.records || {};
    return RECORDS.map(([key, label, val, extra]) => {
      const r = rec[key];
      return h(
        'article',
        { class: 'card st-rec' },
        h('p', { class: 'label', text: label }),
        h('p', { class: 'st-rec-v', text: r ? val(r) : '–' }),
        h('p', { class: 'sub', text: r ? [r.who, extra ? extra(r) : when(r.at)].filter(Boolean).join(' · ') : 'Jeszcze nie ustanowiony' })
      );
    });
  }

  // ---- period buttons ----
  for (const btn of document.querySelectorAll('#st-ranges button')) {
    btn.addEventListener('click', () => {
      period = Number(btn.dataset.d) || 0;
      for (const b of document.querySelectorAll('#st-ranges button')) b.setAttribute('aria-pressed', String(b === btn));
      try {
        localStorage.setItem('hwg-status-period', String(period));
      } catch {
        /* per-viewer convenience only */
      }
      hideTip();
      render();
    });
  }
  try {
    const saved = localStorage.getItem('hwg-status-period');
    if (saved != null && ['0', '1', '7', '30'].includes(saved)) {
      period = Number(saved);
      for (const b of document.querySelectorAll('#st-ranges button')) b.setAttribute('aria-pressed', String(Number(b.dataset.d) === period));
    }
  } catch {
    /* default period */
  }

  async function poll() {
    try {
      const res = await fetch(`${HEALTH}?stats=1`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const j = await res.json();
      if (!Array.isArray(j?.days)) throw new Error('old server');
      data = j;
      render();
    } catch {
      if (!data) root.replaceChildren(h('p', { class: 'empty', text: 'Serwer jeszcze nie zbiera tych statystyk (wymaga nowej wersji serwera).' }));
    }
  }
  fetch('status-pl-map.json', { cache: 'force-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (j?.viewBox && j.regions) {
        map = j;
        render();
      }
    })
    .catch(() => {});
  window.addEventListener('scroll', hideTip, { passive: true });
  poll();
  setInterval(poll, POLL_MS);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && poll());
})();
