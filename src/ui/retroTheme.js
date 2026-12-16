// MECZE Z KRONIKI: the whole game interface in the look of the day, built from the game's own CSS.
// retroHud.css / replay.css hand-tune the main pieces (the scorebug, the goal banner, the replay cuts); everything
// else (the buttons, the player strip, the set-piece menus, the super shot captions, the pause, the half-time and
// full-time boards...) is covered here: once per era, every style rule of the page is read and its colours, its
// typeface and its italics are rewritten for that era into one generated sheet, scoped under the era's body class
// (body.film-on: 1932, body.crt-on: 1979). Nothing in the layout changes (sizes, positions, motion stay).
//   1932: an old film's tones - sepia from the black of an intertitle to the cream of its letters, the sides' red
//         and blue only as a hint; a classic serif.
//   1979: a 1970s colour TV - the navy panels turned to a near-neutral dark, the colours a quarter paler and
//         a touch warmer; upright type.
// The pure parts (colours, selectors, the sheet) run in node (scripts/test_retro_theme.mjs).

export const RETRO_THEME = Object.freeze({
  STYLE_ID: 'retro-theme',
  // 1932: the sepia ramp (luminance 0 / 0.5 / 1) and how much of a colour's own hue stays
  SEPIA: Object.freeze([
    [21, 14, 8],
    [128, 97, 62],
    [242, 232, 206],
  ]),
  SEPIA_HUE: 0.35,
  SEPIA_DARK_HUE: 0.08, // (the navy panels: warm black, no blue left)
  // a dark colour: its brightest channel under DARK (the navy panels; Wisła's red is not one)
  DARK: 0.45,
  // 1979: dark colours lose most of their hue; the rest a quarter of it, a touch warmer
  TV_DARK_HUE: 0.22,
  TV_HUE: 0.75,
  TV_WARM: [1.03, 1, 0.94],
  FONT: Object.freeze({
    1932: "Georgia, 'Times New Roman', 'Noto Serif', 'DejaVu Serif', serif",
    1979: null, // (the game's own grotesque, upright)
  }),
});

const ERA_CLASS = Object.freeze({ 1932: 'film-on', 1979: 'crt-on' });

export function eraClass(era) {
  return ERA_CLASS[era] || null;
}

// ---------------------------------------------------------------------------------------------------------
// colours
// ---------------------------------------------------------------------------------------------------------
const NAMED = Object.freeze({
  white: [255, 255, 255, 1],
  black: [0, 0, 0, 1],
  red: [255, 0, 0, 1],
  gold: [255, 215, 0, 1],
});

/** '#fff', '#c8102e', '#0a1f44cc', 'rgb(1, 2, 3)', 'rgba(1,2,3,.5)', 'rgb(1 2 3 / 50%)', 'white' -> {r,g,b,a} | null */
export function parseColor(str) {
  const s = String(str || '').trim().toLowerCase();
  if (NAMED[s]) {
    const [r, g, b, a] = NAMED[s];
    return { r, g, b, a };
  }
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    const h = m[1];
    if (h.length === 3 || h.length === 4) {
      const v = [...h].map((c) => parseInt(c + c, 16));
      return { r: v[0], g: v[1], b: v[2], a: h.length === 4 ? v[3] / 255 : 1 };
    }
    if (h.length === 6 || h.length === 8) {
      const v = [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2), 16));
      return { r: v[0], g: v[1], b: v[2], a: h.length === 8 ? v[3] / 255 : 1 };
    }
    return null;
  }
  m = /^rgba?\(\s*([^)]*)\)$/.exec(s);
  if (!m) return null;
  const parts = m[1].split(/\s*[,/]\s*|\s+/).filter(Boolean);
  if (parts.length < 3) return null;
  const ch = (p) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p));
  const r = ch(parts[0]);
  const g = ch(parts[1]);
  const b = ch(parts[2]);
  let a = parts.length > 3 ? (parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1;
  if (![r, g, b, a].every(Number.isFinite)) return null;
  a = Math.min(1, Math.max(0, a));
  return { r, g, b, a };
}

const clamp255 = (v) => Math.min(255, Math.max(0, Math.round(v)));

export function formatColor({ r, g, b, a = 1 }) {
  const rr = clamp255(r);
  const gg = clamp255(g);
  const bb = clamp255(b);
  if (a >= 0.999) return `rgb(${rr}, ${gg}, ${bb})`;
  return `rgba(${rr}, ${gg}, ${bb}, ${Math.round(a * 1000) / 1000})`;
}

const luminance = ({ r, g, b }) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

function sepiaAt(l) {
  const [d, m, p] = RETRO_THEME.SEPIA;
  const t = Math.min(1, Math.max(0, l));
  const [a, b, k] = t < 0.5 ? [d, m, t / 0.5] : [m, p, (t - 0.5) / 0.5];
  return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
}

/** One colour in the era's tones (alpha kept). */
export function eraColor(era, c) {
  if (!c) return c;
  const l = luminance(c);
  const grey = l * 255;
  const dark = Math.max(c.r, c.g, c.b) / 255 < RETRO_THEME.DARK;
  if (era === 1932) {
    const s = sepiaAt(l);
    const k = dark ? RETRO_THEME.SEPIA_DARK_HUE : RETRO_THEME.SEPIA_HUE;
    return { r: s[0] + (c.r - grey) * k, g: s[1] + (c.g - grey) * k, b: s[2] + (c.b - grey) * k, a: c.a };
  }
  if (era === 1979) {
    const k = dark ? RETRO_THEME.TV_DARK_HUE : RETRO_THEME.TV_HUE;
    const w = RETRO_THEME.TV_WARM;
    return {
      r: (grey + (c.r - grey) * k) * w[0],
      g: (grey + (c.g - grey) * k) * w[1],
      b: (grey + (c.b - grey) * k) * w[2],
      a: c.a,
    };
  }
  return c;
}

// a colour inside a value: hex, rgb()/rgba(), or one of the few names the game's CSS uses; url(...) is left alone
const TOKEN_RE = /url\([^)]*\)|#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|\b(?:white|black)\b/g;

/** Every colour in a CSS value in the era's tones ('0 0 0 1px #fff, inset 0 2px rgba(0,0,0,.4)'). */
export function remapColors(era, value) {
  return String(value).replace(TOKEN_RE, (tok) => {
    if (tok.startsWith('url(')) return tok;
    const c = parseColor(tok);
    return c ? formatColor(eraColor(era, c)) : tok;
  });
}

// ---------------------------------------------------------------------------------------------------------
// selectors
// ---------------------------------------------------------------------------------------------------------
/** 'a, b:is(c, d)' -> ['a', 'b:is(c, d)'] (commas inside brackets kept) */
export function splitSelectors(text) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of String(text)) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** One selector scoped under the era: '.a .b' -> 'body.film-on .a .b'; 'body.x .a' -> 'body.film-on.x .a'; ':root' -> 'body.film-on' */
export function scopeSelector(sel, cls) {
  const s = String(sel).trim();
  if (!s) return null;
  if (/^(:root|html)\s*$/i.test(s)) return `body.${cls}`;
  if (/^(:root|html)\b/i.test(s)) {
    // 'html.is-touch .a' -> 'html.is-touch body.film-on .a' (body itself named: joined)
    const m = /^((?::root|html)[^\s>+~]*)\s*([>+~]?\s*)(.*)$/i.exec(s);
    if (!m) return null;
    const rest = m[3];
    if (/^body\b/i.test(rest)) return `${m[1]} ${scopeSelector(rest, cls)}`;
    return `${m[1]} body.${cls} ${rest}`.trim();
  }
  if (/^body\b/i.test(s)) return `body.${cls}${s.slice(4)}`;
  if (/^[*]/.test(s) || /^[a-z]/i.test(s) || /^[.#[:]/.test(s)) return `body.${cls} ${s}`;
  return null;
}

/** The classes of a selector's subject (its last compound): '.a > .b.c:hover::after' -> ['b', 'c'] */
export function subjectClasses(sel) {
  const parts = String(sel).trim().split(/\s*[>+~]\s*|\s+/);
  const last = parts[parts.length - 1] || '';
  const bare = last.replace(/::?[a-z-]+(\([^)]*\))?/gi, ' ');
  return [...bare.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
}

// ---------------------------------------------------------------------------------------------------------
// the sheet
// ---------------------------------------------------------------------------------------------------------
const COLOR_PROP = /(?:^|-)color$|^background-image$|shadow$|^fill$|^stroke$|^caret-color$|^accent-color$/;

/** The era's version of one declaration, or null (nothing to change). */
export function eraDeclaration(era, prop, value) {
  const v = String(value).trim();
  if (!v) return null;
  if (prop.startsWith('--')) {
    if (prop === '--font' && RETRO_THEME.FONT[era]) return RETRO_THEME.FONT[era];
    const out = remapColors(era, v);
    return out !== v ? out : null;
  }
  if (COLOR_PROP.test(prop)) {
    const out = remapColors(era, v);
    return out !== v ? out : null;
  }
  if (prop === 'font-style') return /italic|oblique/i.test(v) ? 'normal' : null;
  if (prop === 'font-family') {
    const font = RETRO_THEME.FONT[era];
    return font && /archivo/i.test(v) ? font : null;
  }
  return null;
}

/**
 * The era sheet from a list of rules (CSSOM-like: {type:'style', selectorText, decls:[[prop, value, important]]}
 * or {type:'group', prelude:'@media ...', rules:[...]}). Rules already scoped to an era (the hand-tuned ones) are
 * not rewritten, and a property they set on a class is left out of every generated rule for that class: the
 * hand-tuned look wins (a hand-made frame on a button keeps the button's generated background).
 */
export function buildEraCss(era, rules) {
  const cls = eraClass(era);
  if (!cls) return '';
  const tuned = new Map(); // class -> the properties the hand-tuned rules set on it
  const collect = (list) => {
    for (const r of list) {
      if (r.type === 'group') collect(r.rules);
      else if (r.type === 'style' && r.selectorText.includes(`.${cls}`)) {
        for (const sel of splitSelectors(r.selectorText)) {
          if (!sel.includes(`.${cls}`)) continue;
          for (const c of subjectClasses(sel)) {
            if (c === cls) continue;
            if (!tuned.has(c)) tuned.set(c, new Set());
            for (const [prop] of r.decls) tuned.get(c).add(prop);
          }
        }
      }
    }
  };
  collect(rules);
  const emit = (list) => {
    let out = '';
    for (const r of list) {
      if (r.type === 'group') {
        const inner = emit(r.rules);
        if (inner) out += `${r.prelude}{${inner}}`;
        continue;
      }
      if (r.type !== 'style') continue;
      if (/.(film-on|crt-on)/.test(r.selectorText)) continue; // (the hand-tuned ones, of either era)
      const decls = [];
      for (const [prop, value, important] of r.decls) {
        const v = eraDeclaration(era, prop, value);
        if (v != null) decls.push([prop, `${prop}:${v}${important ? ' !important' : ''};`]);
      }
      if (!decls.length) continue;
      // per selector: without the properties hand-tuned on its subject; the same body shares one rule
      const buckets = new Map();
      for (const sel of splitSelectors(r.selectorText)) {
        const scoped = scopeSelector(sel, cls);
        if (!scoped) continue;
        const skip = subjectClasses(sel).map((c) => tuned.get(c)).filter(Boolean);
        const body = decls.filter(([prop]) => !skip.some((set) => set.has(prop))).map(([, d]) => d).join('');
        if (!body) continue;
        if (!buckets.has(body)) buckets.set(body, []);
        buckets.get(body).push(scoped);
      }
      for (const [body, sels] of buckets) out += `${sels.join(',')}{${body}}`;
    }
    return out;
  };
  return emit(rules);
}

// ---------------------------------------------------------------------------------------------------------
// the page
// ---------------------------------------------------------------------------------------------------------
function readRules(list) {
  const out = [];
  for (const r of list || []) {
    try {
      if (r.selectorText != null && r.style) {
        const decls = [];
        for (let i = 0; i < r.style.length; i++) {
          const p = r.style[i];
          decls.push([p, r.style.getPropertyValue(p), r.style.getPropertyPriority(p) === 'important']);
        }
        out.push({ type: 'style', selectorText: r.selectorText, decls });
        if (r.cssRules?.length) {
          // (CSS nesting: the nested rules carry their resolved selector in modern browsers)
          out.push(...readRules(r.cssRules));
        }
      } else if (r.cssRules && /^@(media|supports|container|layer)\b/i.test(r.cssText || '')) {
        // (@media / @supports / @container / @layer: the same head; @keyframes and the rest: not ours)
        const prelude = r.cssText.slice(0, r.cssText.indexOf('{')).trim();
        out.push({ type: 'group', prelude, rules: readRules(r.cssRules) });
      }
    } catch {
      /* an odd rule: skipped */
    }
  }
  return out;
}

function pageRules(doc) {
  const out = [];
  for (const sheet of doc.styleSheets || []) {
    if (sheet.ownerNode?.id === RETRO_THEME.STYLE_ID) continue;
    let list = null;
    try {
      list = sheet.cssRules;
    } catch {
      list = null; // (another origin's sheet: not ours)
    }
    if (list) out.push(...readRules(list));
  }
  return out;
}

/**
 * Follows the era classes on <body>: when one comes on, the era sheet is built (again when stylesheets were added
 * since: a lazily loaded panel brings its own) and put first in <head>, so the hand-tuned era rules, later in the
 * page, win a tie. Returns a stop function.
 */
export function installRetroTheme(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc?.body || typeof MutationObserver === 'undefined') return () => {};
  const cache = new Map(); // era -> { sheets, css }
  let style = null;
  let shown = null;
  const apply = () => {
    const era = doc.body.classList.contains('film-on') ? 1932 : doc.body.classList.contains('crt-on') ? 1979 : null;
    const sheets = doc.styleSheets.length;
    if (era === shown && (!era || cache.get(era)?.sheets === sheets)) return;
    shown = era;
    if (!era) {
      if (style) style.textContent = '';
      return;
    }
    let entry = cache.get(era);
    if (!entry || entry.sheets !== sheets) {
      entry = { sheets, css: buildEraCss(era, pageRules(doc)) };
      cache.set(era, entry);
    }
    if (!style) {
      style = doc.createElement('style');
      style.id = RETRO_THEME.STYLE_ID;
    }
    if (style.parentNode !== doc.head) doc.head.insertBefore(style, doc.head.firstChild);
    style.textContent = entry.css;
  };
  const bodyObs = new MutationObserver(apply);
  bodyObs.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
  // a stylesheet arriving while an era is on (a panel's CSS loaded on demand): rebuilt on the next frame
  let queued = false;
  const headObs = new MutationObserver((muts) => {
    if (!shown || queued) return;
    if (!muts.some((m) => [...m.addedNodes].some((n) => n !== style && (n.nodeName === 'STYLE' || n.nodeName === 'LINK')))) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      shown = null;
      apply();
    });
  });
  headObs.observe(doc.head, { childList: true });
  apply();
  return () => {
    bodyObs.disconnect();
    headObs.disconnect();
    style?.remove();
  };
}
