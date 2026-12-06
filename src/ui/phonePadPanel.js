// TELEFON JAKO PAD (start menu): the pairing panel, built like the rules panel (rulesPanel.css): the QR
// code of the phone's pad page with the code in it, the code itself for typing, three steps and the
// link's state. The link itself lives in net/phonePad.js and keeps working with the panel closed.
import qrcode from 'qrcode-generator';
import { escapeHtml, keyCap, padGlyph, icon } from './playerHelpers.js';
import { t } from '../i18n.js';

/** The QR code as an SVG (dark modules on white, a 4-module quiet zone). */
function qrSvg(text) {
  if (!text) return '';
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const q = 4;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  }
  const size = n + q * 2;
  return `<svg class="pp-qr-svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${t('Kod QR do strony pada')}"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#06142e"/></svg>`;
}

const STATUS = {
  off: { cls: 'is-wait', text: () => t('Łączę z serwerem…') },
  connecting: { cls: 'is-wait', text: () => t('Łączę z serwerem…') },
  waiting: { cls: 'is-wait', text: () => t('Czekam na telefon…') },
  linked: { cls: 'is-on', text: () => t('Telefon połączony. Możesz grać!') },
  error: { cls: 'is-err', text: (host) => host.error || t('Błąd połączenia z serwerem gry.') },
};

/** host = net/phonePad.js's phonePad. */
export function renderPhonePadPanel(host, { padConnected = false, isPlayStation = false } = {}) {
  const st = STATUS[host.status] || STATUS.connecting;
  const code = host.code || '';
  const linked = host.status === 'linked';
  const rule = (n, text) => `<li><span class="jg-n">${n}</span><span>${text}</span></li>`;
  return `
    <div class="sm-controls-backdrop jg-backdrop" role="dialog" aria-modal="true" aria-labelledby="pp-title">
      <div class="jg-panel pp-panel">
        <header class="jg-head">
          <div class="jg-title-wrap">
            <span class="jg-kicker">${t('Graj na komputerze')}</span>
            <h2 class="jg-title" id="pp-title">${t('Telefon jako pad')}</h2>
          </div>
          <button type="button" class="sm-controls-close" data-action="close-phone">
            <span>${t('Zamknij')}</span>
            ${padConnected ? padGlyph('b', isPlayStation) : keyCap('Esc')}
          </button>
        </header>
        <div class="jg-body pp-body">
          <div class="pp-grid">
            <div class="pp-qr${code ? '' : ' is-empty'}">
              ${code ? qrSvg(host.padUrl) : `<span class="pp-qr-wait">${icon('phone')}</span>`}
              <div class="pp-code" aria-label="${t('Kod')}">${code ? escapeHtml(code) : '·····'}</div>
            </div>
            <div class="pp-info">
              <p class="pp-status"><span class="pp-dot ${st.cls}"></span>${escapeHtml(st.text(host))}</p>
              <ol class="jg-rules pp-steps">
                ${rule(1, t('Zeskanuj kod QR aparatem telefonu. Telefon nie musi być w tej samej sieci co komputer.'))}
                ${rule(2, t('Albo wpisz w telefonie adres {url} i kod {code}.', { url: `<b>${escapeHtml(host.shortUrl)}</b>`, code: `<b>${escapeHtml(code || '…')}</b>` }))}
                ${rule(3, t('Obróć telefon poziomo. Lewy kciuk biega, prawy podaje i strzela, tak jak na padzie.'))}
              </ol>
              <div class="pp-actions">
                ${linked ? `<button type="button" class="pp-btn is-primary" data-action="close-phone">${icon('play')}<span>${t('Graj')}</span></button>` : ''}
                ${host.status !== 'off' ? `<button type="button" class="pp-btn" data-action="phone-off">${icon('close')}<span>${t('Rozłącz telefon')}</span></button>` : ''}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
}
