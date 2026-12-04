// i18n — PL (source language) / EN.
//
// Every user-visible string in the code is written in Polish and wrapped in t():
//   t('Wróć do gry')                       -> 'Resume' in English
//   t('Seria {n}/17', { n: streak })       -> 'Streak 3/17'
// The Polish text is the key: src/i18n/en.js maps it to English. A missing entry falls back to
// the Polish text (and warns once in dev). `node scripts/check_i18n.mjs` lists missing keys.
//
// The language is fixed for the page's lifetime (module-level constants call t() at import), so
// switching it saves the choice and reloads the page (setLang).
import EN from './i18n/en.js';

const STORAGE_KEY = 'hwg-lang';
export const LANGS = ['pl', 'en'];

function detectLang() {
  // the online server imports some game modules (labels it builds stay Polish; clients translate by id)
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'pl';
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'pl' || q === 'en') return q;
  } catch (e) {
    /* no URL */
  }
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'pl' || v === 'en') return v;
  } catch (e) {
    /* storage blocked */
  }
  const nav = (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || 'pl';
  return String(nav).toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export const LANG = detectLang();
export const isEn = LANG === 'en';

try {
  document.documentElement.lang = LANG;
} catch (e) {
  /* no DOM */
}

const warned = new Set();

function fill(str, vars) {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
}

/** Translate a Polish source string (optionally with {placeholders}). */
export function t(pl, vars) {
  if (pl == null) return '';
  let s = pl;
  if (LANG === 'en') {
    const en = EN[pl];
    if (typeof en === 'string') s = en;
    else if (import.meta.env?.DEV && !warned.has(pl)) {
      warned.add(pl);
      console.warn('[i18n] missing EN:', pl);
    }
  }
  return fill(s, vars);
}

/** Pick by language: tl({ pl: ..., en: ... }) — for plurals and other cases a plain key can't express. */
export function tl(variants) {
  return variants?.[LANG] ?? variants?.pl;
}

/** Saves the language and reloads (the splash cards are skipped on that reload). */
export function setLang(lang) {
  if (!LANGS.includes(lang) || lang === LANG) return;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch (e) {
    /* storage blocked: the URL param below still switches */
  }
  try {
    sessionStorage.setItem('hwg-skip-splash', '1');
  } catch (e) {
    /* plays the splash again */
  }
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) url.searchParams.set('lang', lang);
  location.replace(url.toString());
}
