// HTML / CSS layouts that put the logo, crest and copy over the in-engine plates.
// layouts(platesDir, brandDir) -> { name: { w, h, html() } }
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function layouts(platesDir, brandDir) {
  const PL = (n) => pathToFileURL(path.join(platesDir, n)).href;
  const LOGO = pathToFileURL(path.join(brandDir, 'logo-hej-wisla-gooool.png')).href;
  const CREST = pathToFileURL(path.join(brandDir, 'wisla-crest.svg')).href;
  const base = (w, h, body, extraCss = '') => `<!doctype html><html lang="pl"><head><meta charset="utf-8">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:ital,wdth,wght@0,62..125,400..900;1,62..125,700..900&display=swap">
  <style>
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:${w}px;height:${h}px;overflow:hidden;background:#040c1d}
  body{position:relative;font-family:'Archivo','Arial Narrow',sans-serif;color:#fff}
  .plate{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .layer{position:absolute;inset:0}
  /* cinematic grade: teal shadows / warm highlights + vignette */
  .grade{background:linear-gradient(180deg,rgba(10,30,70,.28),rgba(0,0,0,0) 45%,rgba(255,120,60,.10));mix-blend-mode:soft-light}
  .vig{background:radial-gradient(120% 95% at 60% 45%,rgba(0,0,0,0) 55%,rgba(2,6,16,.62) 100%)}
  .logo{position:absolute;filter:drop-shadow(0 14px 30px rgba(0,0,0,.6)) drop-shadow(0 0 2px rgba(0,0,0,.4))}
  .crest{position:absolute;filter:drop-shadow(0 6px 14px rgba(0,0,0,.55))}
  .kicker{font-stretch:62%;font-weight:900;font-style:italic;text-transform:uppercase;letter-spacing:.01em;line-height:.9;text-shadow:0 3px 0 rgba(0,0,0,.35),0 6px 26px rgba(0,0,0,.85)}
  .kicker em{font-style:inherit;color:#ff2a40}
  .sub{font-stretch:85%;font-weight:600;letter-spacing:.02em;text-shadow:0 2px 10px rgba(0,0,0,.7);color:rgba(255,255,255,.92)}
  .cta{display:inline-flex;align-items:center;gap:.6em;font-stretch:75%;font-weight:800;font-style:italic;text-transform:uppercase;letter-spacing:.03em;
    background:#c8102e;color:#fff;padding:.42em .9em .46em;border-radius:6px;box-shadow:0 8px 24px rgba(200,16,46,.45),inset 0 -3px 0 rgba(0,0,0,.25)}
  .url{font-stretch:80%;font-weight:700;letter-spacing:.04em;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,.8)}
  .rule{height:3px;background:linear-gradient(90deg,#c8102e 0 33%,#fff 33% 66%,#2a63d9 66%);border-radius:2px}
  ${extraCss}
  </style></head><body>${body}</body></html>`;

  const plate = (n) => `<img class="plate" src="${PL(n)}">`;
  const GRADE = '<div class="layer grade"></div><div class="layer vig"></div>';

  const LAYOUTS = {
    'keyart-wide': { w: 1920, h: 1080, html: () => base(1920, 1080, `${plate('keyart_wide.png')}${GRADE}`) },
    'keyart-wide-mobile': { w: 1080, h: 1350, html: () => base(1080, 1350, `${plate('keyart_mobile.png')}${GRADE}`) },
    // ---------- loading-screen key art (same files as before) ----------
    'keyart-presentation': {
      w: 1920, h: 1080,
      html: () => base(1920, 1080, `${plate('keyart_wide.png')}${GRADE}
        <div class="layer" style="background:radial-gradient(60% 70% at 12% 92%,rgba(4,12,29,.72),rgba(4,12,29,0) 70%)"></div>
        <img class="logo" src="${LOGO}" style="left:56px;bottom:40px;width:740px">
        <img class="crest" src="${CREST}" style="right:56px;bottom:46px;height:150px">`),
    },
    'keyart-cover': {
      w: 1080, h: 1080,
      html: () => base(1080, 1080, `${plate('keyart_square.png')}${GRADE}
        <div class="layer" style="background:linear-gradient(180deg,rgba(4,12,29,.55),rgba(4,12,29,0) 42%)"></div>
        <img class="logo" src="${LOGO}" style="left:50%;top:44px;width:780px;transform:translateX(-50%)">
        <img class="crest" src="${CREST}" style="right:40px;bottom:40px;height:122px">`),
    },
    // ---------- promo key visual ----------
    'keyvisual-1920x1080': {
      w: 1920, h: 1080,
      html: () => base(1920, 1080, `${plate('poster_1920.png')}${GRADE}
        <div class="layer" style="background:linear-gradient(90deg,rgba(4,12,29,.82) 0%,rgba(4,12,29,.55) 30%,rgba(4,12,29,0) 52%),linear-gradient(0deg,rgba(4,12,29,.7) 0%,rgba(4,12,29,0) 30%)"></div>
        <img class="logo" src="${LOGO}" style="left:86px;top:70px;width:860px">
        <div style="position:absolute;left:100px;top:600px;width:760px">
          <div class="kicker" style="font-size:78px">Nocny mecz <em>6 na 6</em></div>
          <div class="rule" style="width:300px;margin:22px 0 20px"></div>
          <div class="sub" style="font-size:30px">Stadion przy Reymonta 22 · Kraków</div>
        </div>
        <div style="position:absolute;left:100px;bottom:70px;display:flex;align-items:center;gap:28px">
          <img src="${CREST}" style="height:96px;filter:drop-shadow(0 6px 14px rgba(0,0,0,.55))">
          <div>
            <div class="cta" style="font-size:30px">Graj w przeglądarce ▸</div>
            <div class="url" style="font-size:24px;margin-top:12px">web.wyzga.com/hejwislagoool</div>
          </div>
        </div>`),
    },
    'og-image': {
      w: 1200, h: 630,
      html: () => base(1200, 630, `${plate('poster_og.png')}${GRADE}
        <div class="layer" style="background:linear-gradient(90deg,rgba(4,12,29,.85) 0%,rgba(4,12,29,.55) 32%,rgba(4,12,29,0) 56%),linear-gradient(0deg,rgba(4,12,29,.65) 0%,rgba(4,12,29,0) 32%)"></div>
        <img class="logo" src="${LOGO}" style="left:44px;top:40px;width:590px">
        <div style="position:absolute;left:56px;bottom:46px">
          <div class="kicker" style="font-size:50px">Nocny mecz <em>6 na 6</em></div>
          <div class="sub" style="font-size:21px;margin-top:12px">Stadion przy Reymonta 22 · graj w przeglądarce</div>
        </div>`),
    },
    'keyvisual-1080x1350': {
      w: 1080, h: 1350,
      html: () => base(1080, 1350, `${plate('poster_1080x1350.png')}${GRADE}
        <div class="layer" style="background:linear-gradient(180deg,rgba(4,12,29,.7) 0%,rgba(4,12,29,.35) 24%,rgba(4,12,29,0) 40%),linear-gradient(0deg,rgba(4,12,29,.96) 0%,rgba(4,12,29,.82) 14%,rgba(4,12,29,.4) 24%,rgba(4,12,29,0) 34%)"></div>
        <img class="logo" src="${LOGO}" style="left:50%;top:40px;width:780px;transform:translateX(-50%)">
        <div style="position:absolute;left:0;right:0;bottom:56px;text-align:center">
          <div class="kicker" style="font-size:62px">Nocny mecz <em>6 na 6</em></div>
          <div class="rule" style="width:240px;margin:16px auto 14px"></div>
          <div class="sub" style="font-size:28px">Stadion przy Reymonta 22 · Kraków</div>
          <div style="display:flex;align-items:center;justify-content:center;gap:24px;margin-top:30px">
            <img src="${CREST}" style="height:84px;filter:drop-shadow(0 6px 14px rgba(0,0,0,.55))">
            <div style="text-align:left">
              <div class="cta" style="font-size:28px">Graj w przeglądarce ▸</div>
              <div class="url" style="font-size:22px;margin-top:10px">web.wyzga.com/hejwislagoool</div>
            </div>
          </div>
        </div>`),
    },
  };


  return LAYOUTS;
}
