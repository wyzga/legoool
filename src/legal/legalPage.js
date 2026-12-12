// PRYWATNOŚĆ, REGULAMIN, LICENCJE as a public page (privacy.html, served as gol.wislakrakow.com/prywatnosc):
// the privacy-policy link of the Google Play listing, readable without starting the game. The texts are
// the game's own (src/ui/legalText.js), so the page and the in-game panel never differ.
//   ?doc=privacy (default) | terms | licenses     which document
//   ?lang=pl | en                                 the language (i18n.js: else the saved choice, else the browser's)
import '../ui/legalPanel.css';
import './legalPage.css';
import { LEGAL_TABS, legalLang, legalTabHtml } from '../ui/legalText.js';

const lang = legalLang();
const params = new URLSearchParams(location.search);
const doc = LEGAL_TABS.some((tab) => tab.id === params.get('doc')) ? params.get('doc') : 'privacy';
const current = LEGAL_TABS.find((tab) => tab.id === doc);

/** This page's URL with one parameter changed (the other one kept). */
function link(key, value) {
  const q = new URLSearchParams(location.search);
  q.set(key, value);
  if (key === 'doc' && value === 'privacy') q.delete('doc');
  const s = q.toString();
  return `${location.pathname}${s ? `?${s}` : ''}`;
}

const T = {
  pl: { game: 'Zagraj w grę', other: 'English' },
  en: { game: 'Play the game', other: 'Polski' },
}[lang];

document.documentElement.lang = lang;
document.title = `${current.title[lang]} · HEJ WISŁA GOOOL!`;

const tabs = LEGAL_TABS.map(
  (tab) => `<a class="lp-tab${tab.id === doc ? ' is-active' : ''}" href="${link('doc', tab.id)}"${tab.id === doc ? ' aria-current="page"' : ''}>${tab.label[lang]}</a>`
).join('');

document.getElementById('legal-root').innerHTML = `
  <header class="lp-head">
    <a class="lp-brand" href="/" title="${T.game}">
      <img src="/assets/brand/wisla-crest.svg" alt="" width="36" height="36" />
      <span>HEJ WISŁA GOOOL!</span>
    </a>
    <a class="lp-lang" href="${link('lang', lang === 'en' ? 'pl' : 'en')}" hreflang="${lang === 'en' ? 'pl' : 'en'}">${T.other}</a>
  </header>
  <main class="lp-main">
    <nav class="lp-tabs" aria-label="${lang === 'en' ? 'Documents' : 'Dokumenty'}">${tabs}</nav>
    <h1 class="lp-title">${current.title[lang]}</h1>
    <article class="lg-doc">${legalTabHtml(doc)}</article>
    <footer class="lp-foot">
      <span>HEJ WISŁA GOOOL! · Wisła Kraków</span>
      <a href="/">${T.game}</a>
    </footer>
  </main>
`;
