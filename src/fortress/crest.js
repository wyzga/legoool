// Procedural crests of the fictional Twierdza Reymonta clubs: a shield in the club colours with one
// simple motif (bison, goat, anchor, hammer, gnome, star...). Pure SVG strings, drawn once per club
// and used as <img src="data:..."> in the UI and as an Image on the canvas kit prints.
//
// spec: { shape, field, colors: [c1, c2, c3?], motif, motifColor, rim, stars? }
//   shape: heater | french | swiss | round | pentagon | oval
//   field: plain | perpale (vertical halves) | fess (horizontal band) | bend (diagonal) | stripes | chief | hoops

const VB_W = 100;
const VB_H = 120;

const SHAPES = {
  heater: 'M8,8 H92 V54 C92,84 72,102 50,114 C28,102 8,84 8,54 Z',
  french: 'M8,8 H92 V80 Q92,93 79,97 L50,114 L21,97 Q8,93 8,80 Z',
  swiss: 'M6,16 Q50,0 94,16 V58 C94,88 72,104 50,115 C28,104 6,88 6,58 Z',
  pentagon: 'M50,5 L94,20 V70 L50,115 L6,70 V20 Z',
  round: 'M50,10 A50,50 0 1,1 49.99,10 Z',
  oval: 'M50,4 C80,4 94,30 94,60 C94,92 76,116 50,116 C24,116 6,92 6,60 C6,30 20,4 50,4 Z',
};

// round badge is drawn as a circle centred in the box
function shapePath(shape) {
  if (shape === 'round') return 'M50,12 A48,48 0 1,1 49.99,12 Z';
  return SHAPES[shape] || SHAPES.heater;
}

function fieldSvg(field, c1, c2) {
  switch (field) {
    case 'perpale':
      return `<rect x="0" y="0" width="${VB_W}" height="${VB_H}" fill="${c1}"/><rect x="50" y="0" width="50" height="${VB_H}" fill="${c2}"/>`;
    case 'fess':
      return `<rect x="0" y="0" width="${VB_W}" height="${VB_H}" fill="${c1}"/><rect x="0" y="44" width="${VB_W}" height="32" fill="${c2}"/>`;
    case 'bend':
      return `<rect x="0" y="0" width="${VB_W}" height="${VB_H}" fill="${c1}"/><polygon points="0,30 0,0 22,0 100,92 100,120 80,120" fill="${c2}"/>`;
    case 'stripes': {
      let s = `<rect x="0" y="0" width="${VB_W}" height="${VB_H}" fill="${c1}"/>`;
      for (let x = 12.5; x < VB_W; x += 25) s += `<rect x="${x}" y="0" width="12.5" height="${VB_H}" fill="${c2}"/>`;
      return s;
    }
    case 'hoops': {
      let s = `<rect x="0" y="0" width="${VB_W}" height="${VB_H}" fill="${c1}"/>`;
      for (let y = 16; y < VB_H; y += 26) s += `<rect x="0" y="${y}" width="${VB_W}" height="13" fill="${c2}"/>`;
      return s;
    }
    case 'chief':
      return `<rect x="0" y="0" width="${VB_W}" height="${VB_H}" fill="${c1}"/><rect x="0" y="0" width="${VB_W}" height="34" fill="${c2}"/>`;
    default:
      return `<rect x="0" y="0" width="${VB_W}" height="${VB_H}" fill="${c1}"/>`;
  }
}

function starPts(cx, cy, r, inner = 0.42) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * inner : r;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(2)},${(cy + Math.sin(a) * rr).toFixed(2)}`);
  }
  return pts.join(' ');
}

// Motifs: drawn in a 100 x 100 box, centred on (50, 50); `c` = motif colour, `k` = detail (shield) colour
const MOTIFS = {
  swords: (c, k) => `
    <g stroke="${k}" stroke-width="2.2" stroke-linejoin="round">
      <g transform="rotate(-38 50 50)"><polygon points="47,12 53,12 53,64 50,70 47,64" fill="${c}"/><rect x="38" y="63" width="24" height="6" rx="2" fill="${c}"/><rect x="47" y="69" width="6" height="14" fill="${c}"/><circle cx="50" cy="86" r="4.5" fill="${c}"/></g>
      <g transform="rotate(38 50 50)"><polygon points="47,12 53,12 53,64 50,70 47,64" fill="${c}"/><rect x="38" y="63" width="24" height="6" rx="2" fill="${c}"/><rect x="47" y="69" width="6" height="14" fill="${c}"/><circle cx="50" cy="86" r="4.5" fill="${c}"/></g>
    </g>`,
  wingedWheel: (c, k) => {
    let spokes = '';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      spokes += `<line x1="50" y1="56" x2="${(50 + Math.cos(a) * 15).toFixed(1)}" y2="${(56 + Math.sin(a) * 15).toFixed(1)}"/>`;
    }
    const wing = (s) =>
      `<path transform="translate(50 0) scale(${s} 1) translate(-50 0)" d="M66,50 C76,40 88,36 97,38 C92,42 90,44 89,47 C93,46 96,47 98,49 C92,52 88,53 86,55 C89,56 91,58 92,60 C84,62 76,62 68,60 Z" fill="${c}" stroke="${k}" stroke-width="1.6" stroke-linejoin="round"/>`;
    return `${wing(1)}${wing(-1)}
      <circle cx="50" cy="56" r="20" fill="none" stroke="${c}" stroke-width="7"/>
      <g stroke="${c}" stroke-width="3.2" stroke-linecap="round">${spokes}</g>
      <circle cx="50" cy="56" r="5.5" fill="${c}"/>`;
  },
  crown: (c, k) => `
    <path d="M18,70 L14,32 L32,50 L50,22 L68,50 L86,32 L82,70 Z" fill="${c}" stroke="${k}" stroke-width="2.4" stroke-linejoin="round"/>
    <rect x="17" y="70" width="66" height="11" rx="2" fill="${c}" stroke="${k}" stroke-width="2.4"/>
    <circle cx="14" cy="30" r="5" fill="${c}"/><circle cx="50" cy="19" r="5.5" fill="${c}"/><circle cx="86" cy="30" r="5" fill="${c}"/>
    <circle cx="50" cy="58" r="5" fill="${k}"/>`,
  infinity: (c, k) => `
    <path d="M50,56 C40,40 18,38 18,56 C18,74 40,72 50,56 C60,40 82,38 82,56 C82,74 60,72 50,56 Z" fill="none" stroke="${k}" stroke-width="13" stroke-linejoin="round"/>
    <path d="M50,56 C40,40 18,38 18,56 C18,74 40,72 50,56 C60,40 82,38 82,56 C82,74 60,72 50,56 Z" fill="none" stroke="${c}" stroke-width="8" stroke-linejoin="round"/>
    <polygon points="${starPts(50, 24, 9)}" fill="${c}"/>`,
  drop: (c, k) => `
    <path d="M50,12 C62,32 78,48 78,64 C78,80 66,90 50,90 C34,90 22,80 22,64 C22,48 38,32 50,12 Z" fill="${c}" stroke="${k}" stroke-width="2.5"/>
    <path d="M38,62 C38,72 44,79 52,80" fill="none" stroke="${k}" stroke-width="5" stroke-linecap="round" opacity="0.55"/>`,
  anchor: (c, k) => `
    <g fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="50" cy="20" r="7"/>
      <line x1="50" y1="27" x2="50" y2="86"/>
      <line x1="34" y1="38" x2="66" y2="38"/>
      <path d="M20,62 C22,78 36,88 50,88 C64,88 78,78 80,62"/>
    </g>
    <polygon points="14,66 22,54 28,68" fill="${c}"/><polygon points="86,66 78,54 72,68" fill="${c}"/>`,
  lamp: (c, k) => `
    <path d="M42,14 Q50,6 58,14" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="round"/>
    <rect x="40" y="16" width="20" height="10" rx="2" fill="${c}"/>
    <path d="M36,26 H64 L70,44 H30 Z" fill="${c}" stroke="${k}" stroke-width="2"/>
    <rect x="30" y="44" width="40" height="30" rx="4" fill="${k}" stroke="${c}" stroke-width="4"/>
    <path d="M50,48 C56,56 58,62 50,70 C42,62 44,56 50,48 Z" fill="${c}"/>
    <path d="M28,74 H72 L66,88 H34 Z" fill="${c}" stroke="${k}" stroke-width="2"/>`,
  tower: (c, k) => `
    <path d="M26,88 V34 H32 V24 H40 V34 H46 V24 H54 V34 H60 V24 H68 V34 H74 V88 Z" fill="${c}" stroke="${k}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M42,88 V70 A8,8 0 0,1 58,70 V88 Z" fill="${k}"/>
    <rect x="46" y="44" width="8" height="12" rx="4" fill="${k}"/>`,
  hammer: (c, k) => `
    <path d="M22,82 H78 V74 C70,72 66,66 66,60 H34 C34,66 30,72 22,74 Z" fill="${c}" stroke="${k}" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="18" y="52" width="64" height="9" rx="2" fill="${c}" stroke="${k}" stroke-width="2.2"/>
    <g transform="rotate(-30 50 36)"><rect x="47" y="14" width="7" height="44" rx="2" fill="${c}" stroke="${k}" stroke-width="2"/><rect x="34" y="8" width="34" height="14" rx="3" fill="${c}" stroke="${k}" stroke-width="2.2"/></g>`,
  crystal: (c, k) => `
    <polygon points="50,10 76,30 70,78 50,92 30,78 24,30" fill="${c}" stroke="${k}" stroke-width="2.4" stroke-linejoin="round"/>
    <g fill="none" stroke="${k}" stroke-width="2" opacity="0.7" stroke-linejoin="round">
      <polyline points="24,30 50,40 76,30"/><line x1="50" y1="40" x2="50" y2="92"/><polyline points="30,78 50,40 70,78"/>
    </g>`,
  gnome: (c, k) => `
    <path d="M50,8 C58,22 68,36 74,52 H26 C32,36 42,22 50,8 Z" fill="${c}" stroke="${k}" stroke-width="2.4" stroke-linejoin="round"/>
    <rect x="22" y="50" width="56" height="9" rx="4" fill="${c}" stroke="${k}" stroke-width="2"/>
    <circle cx="50" cy="66" r="12" fill="${k}"/>
    <path d="M30,64 C32,84 42,94 50,96 C58,94 68,84 70,64 C64,72 58,76 50,76 C42,76 36,72 30,64 Z" fill="${c}" stroke="${k}" stroke-width="2"/>
    <circle cx="45" cy="64" r="2.2" fill="${c}"/><circle cx="55" cy="64" r="2.2" fill="${c}"/>
    <ellipse cx="50" cy="71" rx="4" ry="3.2" fill="${c}"/>`,
  spool: (c, k) => {
    let lines = '';
    for (let y = 33; y <= 67; y += 6) lines += `<line x1="34" y1="${y}" x2="66" y2="${y + 2}"/>`;
    return `<rect x="26" y="18" width="48" height="10" rx="3" fill="${c}" stroke="${k}" stroke-width="2"/>
      <rect x="26" y="72" width="48" height="10" rx="3" fill="${c}" stroke="${k}" stroke-width="2"/>
      <rect x="32" y="28" width="36" height="44" fill="${c}"/>
      <g stroke="${k}" stroke-width="2.2" opacity="0.75">${lines}</g>
      <path d="M68,46 C80,48 86,60 82,86" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="76" y1="72" x2="90" y2="96" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`;
  },
  bison: (c, k) => `
    <path d="M28,34 C18,32 12,24 14,14 C20,22 26,24 34,26 Z" fill="${c}" stroke="${k}" stroke-width="2"/>
    <path d="M72,34 C82,32 88,24 86,14 C80,22 74,24 66,26 Z" fill="${c}" stroke="${k}" stroke-width="2"/>
    <path d="M22,40 C22,26 34,20 50,20 C66,20 78,26 78,40 C84,44 84,52 76,54 C74,66 66,74 64,84 C60,92 56,96 50,96 C44,96 40,92 36,84 C34,74 26,66 24,54 C16,52 16,44 22,40 Z" fill="${c}" stroke="${k}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M30,30 C36,24 44,22 50,26 C56,22 64,24 70,30 C64,34 58,36 50,34 C42,36 36,34 30,30 Z" fill="${k}" opacity="0.35"/>
    <circle cx="38" cy="50" r="3.4" fill="${k}"/><circle cx="62" cy="50" r="3.4" fill="${k}"/>
    <ellipse cx="44" cy="76" rx="3" ry="2.2" fill="${k}"/><ellipse cx="56" cy="76" rx="3" ry="2.2" fill="${k}"/>
    <path d="M40,88 C44,98 56,98 60,88" fill="none" stroke="${k}" stroke-width="2.2" opacity="0.6"/>`,
  medal: (c, k) => `
    <polygon points="34,8 46,8 54,38 42,38" fill="${c}" stroke="${k}" stroke-width="2"/>
    <polygon points="66,8 54,8 46,38 58,38" fill="${c}" stroke="${k}" stroke-width="2"/>
    <circle cx="50" cy="62" r="27" fill="${c}" stroke="${k}" stroke-width="2.4"/>
    <circle cx="50" cy="62" r="20" fill="none" stroke="${k}" stroke-width="2.4"/>
    <polygon points="${starPts(50, 62, 14)}" fill="${k}"/>`,
  knife: (c, k) => `
    <g transform="rotate(-35 50 54)">
      <path d="M30,46 H82 C88,46 90,50 90,54 C90,58 88,62 82,62 H30 Z" fill="${c}" stroke="${k}" stroke-width="2.4"/>
      <circle cx="36" cy="54" r="3" fill="${k}"/><circle cx="80" cy="54" r="3" fill="${k}"/>
      <path d="M33,46 L10,40 C8,44 9,46 12,47 L30,52 Z" fill="${c}" stroke="${k}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M50,52 H72" stroke="${k}" stroke-width="2" opacity="0.5"/>
    </g>
    <path d="M44,74 h12 M50,68 v12" stroke="${c}" stroke-width="4" stroke-linecap="round" transform="translate(4 8)"/>`,
  leaf: (c, k) => `
    <path d="M50,10 C72,24 80,46 74,66 C70,80 60,88 50,90 C40,88 30,80 26,66 C20,46 28,24 50,10 Z" fill="${c}" stroke="${k}" stroke-width="2.4"/>
    <g fill="none" stroke="${k}" stroke-width="2.4" stroke-linecap="round" opacity="0.75">
      <path d="M50,20 V98"/><path d="M50,42 L36,32"/><path d="M50,42 L64,32"/><path d="M50,58 L33,48"/><path d="M50,58 L67,48"/><path d="M50,74 L37,66"/><path d="M50,74 L63,66"/>
    </g>`,
  goat: (c, k) => `
    <path d="M38,30 C30,22 26,12 30,6 C34,12 40,16 44,24 Z" fill="${c}" stroke="${k}" stroke-width="2"/>
    <path d="M62,30 C70,22 74,12 70,6 C66,12 60,16 56,24 Z" fill="${c}" stroke="${k}" stroke-width="2"/>
    <path d="M26,36 L36,30 C40,26 60,26 64,30 L74,36 C70,42 66,42 64,42 C64,56 60,70 56,76 C54,80 46,80 44,76 C40,70 36,56 36,42 C34,42 30,42 26,36 Z" fill="${c}" stroke="${k}" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="43" cy="46" r="3" fill="${k}"/><circle cx="57" cy="46" r="3" fill="${k}"/>
    <path d="M44,76 C44,86 48,94 50,98 C52,94 56,86 56,76 Z" fill="${c}" stroke="${k}" stroke-width="2"/>
    <ellipse cx="50" cy="70" rx="5" ry="3" fill="${k}" opacity="0.6"/>`,
  star: (c, k) => `<polygon points="${starPts(50, 52, 36)}" fill="${c}" stroke="${k}" stroke-width="2.4" stroke-linejoin="round"/>`,
  // an eagle with its wings spread (Biancocelesti Rzym, 2003)
  eagle: (c, k) => `
    <path d="M50,30 C44,30 41,36 43,42 C34,36 22,26 8,24 C14,32 18,36 26,40 C18,40 14,42 10,46 C20,48 28,48 36,50 C30,54 28,58 26,62 C34,60 40,58 44,56 L42,74 L36,86 L46,80 L50,88 L54,80 L64,86 L58,74 L56,56 C60,58 66,60 74,62 C72,58 70,54 64,50 C72,48 80,48 90,46 C86,42 82,40 74,40 C82,36 86,32 92,24 C78,26 66,36 57,42 C59,36 56,30 50,30 Z" fill="${c}" stroke="${k}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M50,30 C54,24 60,24 62,28 L55,32 Z" fill="${c}" stroke="${k}" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="52" cy="33" r="1.8" fill="${k}"/>`,
};

// Blues Londyn, 1936. The lettering and buckle belong to the rim itself.
// Keep the portrait's strong silhouette even at scorebug size.
function pensionerBadge(id, ink, paper) {
  const medals = [98, 110, 122, 134].map((x, i) => `
    <g transform="translate(${x} ${133 - (i > 1 ? i - 1 : 0)})">
      <path d="M-5 0H5L3 10H-3Z" fill="${i % 2 ? paper : ink}"/>
      <path d="M0 0V9" stroke="${i % 2 ? ink : paper}"/>
      <circle cy="14" r="4.6" fill="${paper}"/>
    </g>`).join('');
  return `<g transform="translate(0 10) scale(.5)" stroke="${ink}" stroke-linejoin="round" stroke-linecap="round">
    <defs>
      <path id="${id}-belt" d="M100 180A80 80 0 1 1 100.01 180"/>
      <clipPath id="${id}-bust"><circle cx="100" cy="100" r="74"/></clipPath>
    </defs>
    <circle cx="100" cy="100" r="97" fill="${paper}" stroke-width="4"/>
    <circle cx="100" cy="100" r="74" fill="none" stroke-width="3"/>
    <text fill="${ink}" stroke="none" font-family="Arial, sans-serif" font-weight="800" font-size="16" letter-spacing="2.1" text-anchor="middle">
      <textPath href="#${id}-belt" startOffset="50%">BLUES LONDYN FOOTBALL CLUB</textPath>
    </text>
    <g clip-path="url(#${id}-bust)" stroke-width="3.3" fill="${paper}">
      <path d="M27 169Q34 131 53 124L83 116L91 94L119 87L126 112L150 121Q171 127 182 158V185H27Z"/>
      <path d="M78 117L84 108L122 99L127 114Q105 126 78 117Z" fill="${ink}"/>
      <path d="M80 118Q71 135 63 169M52 125L49 136M142 119L158 129L153 132L133 122" fill="none"/>
      <polygon points="${starPts(107, 112, 6)}" stroke="none"/>
      <g fill="${ink}" stroke="none"><circle cx="84" cy="130" r="2.8"/><circle cx="79" cy="145" r="2.8"/><circle cx="75" cy="160" r="2.8"/></g>
      <g stroke-width="1.85">${medals}</g>
      <path d="M80 54Q69 61 68 70L60 79Q59 82 68 83L68 89Q65 92 70 95L69 103Q70 110 81 108L94 106L103 111L123 102L127 81L108 61Z"/>
      <path d="M80 58L93 65L90 78L98 72Q109 68 108 80Q107 89 99 89L104 99L119 103L127 81L109 60Z" fill="${ink}"/>
      <path d="M102 91Q106 98 116 96M110 82L116 85M116 88L122 90" fill="none" stroke="${paper}" stroke-width="2"/>
      <path d="M69 68Q78 61 86 69L76 68L71 71Z" fill="${ink}" stroke-width="1.8"/>
      <circle cx="75" cy="72" r="2.3" fill="${ink}" stroke="none"/>
      <path d="M98 81Q99 75 103 78L100 84M80 75L85 74M73 80L77 79M71 96L78 95M87 98L94 94" stroke-width="2" fill="none"/>
      <path d="M68 84Q75 79 82 84Q86 88 93 86Q88 95 76 90L65 92Z" fill="${ink}" stroke-width="1.8"/>
      <path d="M76 58L83 34Q111 35 142 51L125 80Q103 59 76 58Z"/>
      <path d="M76 56L78 49Q102 50 129 72L125 80Q101 62 76 60L55 70Q53 64 76 56Z" fill="${ink}"/>
      <path d="M88 37L85 46M94 38L92 46M100 40L98 47M106 42L104 49" stroke-width="1.7" fill="none"/>
      <circle cx="114" cy="66" r="3" fill="${paper}" stroke="none"/>
    </g>
    <g fill="${ink}" stroke="none">${[-38, -26, -14, 14, 26, 38].map(a => `<circle transform="rotate(${a} 100 100)" cx="100" cy="185" r="2.6"/>`).join('')}</g>
    <path d="M94 176H107V196H94ZM89 186H101" stroke-width="3.5" fill="none"/>
  </g>`;
}

/** SVG markup of a crest (viewBox 0 0 100 120). */
export function crestSvg(spec, { size = null } = {}) {
  const [c1, c2 = c1] = spec.colors || ['#ffffff', '#000000'];
  const motifColor = spec.motifColor || '#ffffff';
  const detail = spec.detail || c1;
  const rim = spec.rim || '#ffffff';
  const path = shapePath(spec.shape);
  const id = `cr${Math.random().toString(36).slice(2, 8)}`;
  const wh = size ? ` width="${size}" height="${Math.round(size * 1.2)}"` : '';
  if (spec.motif === 'pensioner') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VB_W} ${VB_H}"${wh}>${pensionerBadge(id, motifColor, c1)}</svg>`;
  }
  const motif = (MOTIFS[spec.motif] || MOTIFS.star)(motifColor, detail);
  // motif box sits in the shield's upper-centre (the heater narrows at the bottom)
  const my = spec.shape === 'round' ? 10 : spec.field === 'chief' ? 20 : 12;
  const ms = spec.shape === 'round' ? 0.82 : spec.field === 'chief' ? 0.78 : 0.84;
  const stars = (spec.stars || 0) > 0 ? chiefStars(spec.stars, spec.starColor || motifColor) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VB_W} ${VB_H}"${wh}>
<defs><clipPath id="${id}"><path d="${path}"/></clipPath></defs>
<path d="${path}" fill="${rim}" transform="translate(50 60) scale(1.0) translate(-50 -60)"/>
<g clip-path="url(#${id})" transform="translate(50 60) scale(0.9) translate(-50 -60)">${fieldSvg(spec.field, c1, c2)}</g>
<path d="${path}" fill="none" stroke="${spec.rimLine || 'rgba(0,0,0,0.35)'}" stroke-width="1.6" transform="translate(50 60) scale(0.9) translate(-50 -60)"/>
${stars}
<g transform="translate(${50 - 50 * ms} ${my + (100 - 100 * ms) / 2}) scale(${ms})">${motif}</g>
</svg>`;
}

function chiefStars(n, color) {
  let s = '';
  const gap = 12;
  const x0 = 50 - ((n - 1) * gap) / 2;
  for (let i = 0; i < n; i++) s += `<polygon points="${starPts(x0 + i * gap, 16, 4.2)}" fill="${color}"/>`;
  return s;
}

export function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** data: URL of the crest (cached per spec object). */
const urlCache = new WeakMap();
export function crestDataUrl(spec) {
  if (urlCache.has(spec)) return urlCache.get(spec);
  const url = svgDataUrl(crestSvg(spec));
  urlCache.set(spec, url);
  return url;
}

/**
 * Crests are generated SVG data URLs or the game's own files. Online, a kit comes from the other
 * player: never let it make this browser fetch some other site (it would learn the player's IP).
 */
function isOwnImageUrl(url) {
  if (typeof url !== 'string') return false;
  if (url.startsWith('data:image/')) return true;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** Decoded crest image for canvas drawing (null until it has loaded). */
const imgCache = new Map();
export function crestImage(url) {
  if (!url || typeof Image === 'undefined' || !isOwnImageUrl(url)) return Promise.resolve(null);
  if (imgCache.has(url)) return imgCache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imgCache.set(url, p);
  return p;
}
