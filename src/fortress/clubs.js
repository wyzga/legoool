// Twierdza Reymonta: the 17 fictional Ekstraklasa opponents (no real names, crests, sponsors or players).
//
// Each club: name, strength 1..5 (AI level + player ratings), home / away / goalkeeper kits for the
// procedural kit prints (kitTextures.js), a procedural crest (crest.js) and a 6-man squad in the
// engine's slot order [GK, DEF, DEF, MID, MID, FWD]. Player looks (hair, skin, beard...) use the same
// fields as the Wisła roster, so the Klocuch figure and the live minifigs build them unchanged.
// At Reymonta the visitors change into their away kit when the home kit clashes with Wisła's red.
import { crestDataUrl } from './crest.js';
import { contrastInk, hexToRgb, luminance, shade } from './kitTextures.js';
import { t } from '../i18n.js';

const POS = { GK: 'Bramkarze', DEF: 'Obrońcy', MID: 'Pomocnicy', FWD: 'Napastnicy' };
const SLOT_POS = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD'];
const SKIN = { f: 'fair_nougat', l: 'light_nougat', w: 'warm_tan', d: 'deep_brown', v: 'very_deep_brown' };
const SKIN_HEX = {
  fair_nougat: '#F6D0AE',
  light_nougat: '#F2C89E',
  warm_tan: '#E7B78C',
  deep_brown: '#6A3F28',
  very_deep_brown: '#52301E',
};

// prettier-ignore
const CLUB_DATA = [
  {
    id: 'wojskowi', name: 'Wojskowi Warszawa', code: 'WOJ', board: 'WOJSKOWI', strength: 5,
    ui: { color: '#13874a', ink: '#7fe0a8' },
    crest: { shape: 'heater', field: 'chief', colors: ['#FFFFFF', '#0E7A3E'], motif: 'swords', motifColor: '#0E7A3E', detail: '#FFFFFF', rim: '#C8102E', stars: 3, starColor: '#FFFFFF' },
    home: { jersey: '#F3F5F2', pattern: 'band', pattern2: '#0E7A3E', pattern3: '#C8102E', trim: '#0E7A3E', ink: '#0E5A30', shorts: '#0E7A3E', socks: '#F3F5F2', sockStripe: '#0E7A3E', sockStripe2: '#C8102E', boot: '#151821', bootAccent: '#0E7A3E', collar: 'polo', sponsor: 'TurboBet', sponsorItalic: true },
    away: { jersey: '#0E7A3E', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#FFFFFF', socks: '#0E7A3E', sockStripe: '#FFFFFF', collar: 'polo', sponsor: 'TurboBet', sponsorItalic: true },
    gk: { jersey: '#FF8A1F', trim: '#1A1C22', glove: '#1A1C22' },
    squad: [
      ['Kacper', 'Wydmuch', 'l', 1], ['Jarosław', 'Pietrzykowiak', 'f', 4], ['Ibrahima', 'Ndiolé', 'v', 23],
      ['Tymon', 'Grabczyk', 'l', 8], ['Rafael', 'Montenegro', 'w', 10], ['Viktor', 'Brennøy', 'f', 9],
    ],
  },
  {
    id: 'kolejarze', name: 'Kolejarze Poznań', code: 'KOL', board: 'KOLEJARZE', strength: 5,
    ui: { color: '#2457cc', ink: '#9db8ff' },
    crest: { shape: 'round', field: 'plain', colors: ['#1F4FBF'], motif: 'wingedWheel', motifColor: '#FFFFFF', detail: '#1F4FBF', rim: '#FFFFFF' },
    home: { jersey: '#1F4FBF', sleeve: '#FFFFFF', sleeveInk: '#1F4FBF', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#FFFFFF', shortsInk: '#1F4FBF', socks: '#1F4FBF', sockStripe: '#FFFFFF', boot: '#F2F3F5', bootAccent: '#1F4FBF', collar: 'crew', sponsor: 'Rogal Express' },
    away: { jersey: '#F2F4F7', trim: '#1F4FBF', ink: '#1F4FBF', shorts: '#1F4FBF', socks: '#F2F4F7', sockStripe: '#1F4FBF', collar: 'crew', sponsor: 'Rogal Express' },
    gk: { jersey: '#A4E03A', trim: '#1A1C22', glove: '#1A1C22' },
    squad: [
      ['Szymon', 'Kolbuszewski', 'l', 33], ['Erik', 'Vasstrand', 'f', 5], ['Adrian', 'Rzepecki', 'l', 15],
      ['Luan', 'Batistela', 'w', 6], ['Igor', 'Śliwak', 'f', 11], ['Kofi', 'Adjeteye', 'd', 19],
    ],
  },
  {
    id: 'pasiaki', name: 'Pasiaki Kraków', code: 'PAS', board: 'PASIAKI', strength: 3,
    wislaKit: 'black', // the derby: Wisła wears its black third kit, so the visitors keep their stripes
    ui: { color: '#3557a8', ink: '#a9bff0' },
    crest: { shape: 'french', field: 'stripes', colors: ['#FFFFFF', '#C8102E'], motif: 'crown', motifColor: '#F2C230', detail: '#13224A', rim: '#13224A' },
    home: { jersey: '#FFFFFF', pattern: 'stripes', pattern2: '#C8102E', trim: '#C8102E', ink: '#13224A', inkStroke: '#FFFFFF', shorts: '#FFFFFF', shortsInk: '#C8102E', socks: '#FFFFFF', sockStripe: '#C8102E', boot: '#F2F3F5', bootAccent: '#C8102E', collar: 'crew', sponsor: 'Obwarzanek' },
    away: { jersey: '#16295C', pattern: 'band', pattern2: '#FFFFFF', pattern3: '#C8102E', trim: '#C8102E', ink: '#FFFFFF', shorts: '#16295C', socks: '#16295C', sockStripe: '#FFFFFF', sockStripe2: '#C8102E', boot: '#F2F3F5', bootAccent: '#16295C', collar: 'crew', sponsor: 'Obwarzanek' },
    gk: { jersey: '#8BC34A', trim: '#16295C', glove: '#16295C' },
    squad: [
      ['Bartosz', 'Ćwikliński', 'l', 12], ['Luka', 'Vrdoljan', 'f', 3], ['Mateusz', 'Krzemieniak', 'l', 26],
      ['Henrik', 'Saltvik', 'f', 14], ['Filip', 'Wawrzonek', 'l', 7], ['Sékou', 'Tandiara', 'v', 17],
    ],
  },
  {
    id: 'wieczni', name: 'Wieczni Kraków', code: 'WIE', board: 'WIECZNI', strength: 1,
    ui: { color: '#a88800', ink: '#ffd84d' },
    crest: { shape: 'oval', field: 'plain', colors: ['#15171C'], motif: 'infinity', motifColor: '#F5C400', detail: '#15171C', rim: '#F5C400' },
    home: { jersey: '#F5C400', pattern: 'stripes', pattern2: '#15171C', trim: '#15171C', ink: '#FFFFFF', inkStroke: '#15171C', shorts: '#15171C', shortsInk: '#F5C400', socks: '#F5C400', sockStripe: '#15171C', boot: '#15171C', bootAccent: '#F5C400', collar: 'crew', sponsor: 'Złoty Kłos' },
    away: { jersey: '#FFFFFF', trim: '#F5C400', ink: '#15171C', shorts: '#FFFFFF', socks: '#FFFFFF', sockStripe: '#F5C400', collar: 'crew', sponsor: 'Złoty Kłos' },
    gk: { jersey: '#3FBF5F', trim: '#15171C', glove: '#15171C' },
    squad: [
      ['Zenon', 'Pyzik', 'f', 1], ['Waldemar', 'Gąsiorek', 'l', 2], ['Oskar', 'Brzeźny', 'l', 16],
      ['Damian', 'Kołodziejak', 'f', 8], ['Hugo', 'Lemarchal', 'f', 21], ['Mirosław', 'Obarek', 'w', 9],
    ],
  },
  {
    id: 'nafciarze', name: 'Nafciarze Płock', code: 'NAF', board: 'NAFCIARZE', strength: 2,
    ui: { color: '#2a7bd1', ink: '#9fd0ff' },
    crest: { shape: 'pentagon', field: 'perpale', colors: ['#2F86E0', '#FFFFFF'], motif: 'drop', motifColor: '#15171C', detail: '#FFFFFF', rim: '#0E2F6B' },
    home: { jersey: '#2F86E0', pattern: 'vstripe', pattern2: '#FFFFFF', trim: '#FFFFFF', ink: '#FFFFFF', inkStroke: '#0E2F6B', shorts: '#FFFFFF', shortsInk: '#2F86E0', socks: '#2F86E0', sockStripe: '#FFFFFF', boot: '#F2F3F5', bootAccent: '#2F86E0', collar: 'crew', sponsor: 'Kopalnia Chleba' },
    away: { jersey: '#0E2F6B', trim: '#2F86E0', ink: '#FFFFFF', shorts: '#0E2F6B', socks: '#0E2F6B', sockStripe: '#2F86E0', collar: 'crew', sponsor: 'Kopalnia Chleba' },
    gk: { jersey: '#E8E23A', trim: '#15171C', glove: '#15171C' },
    squad: [
      ['Hubert', 'Mączka', 'l', 30], ['Arkadiusz', 'Smolnik', 'f', 4], ['Dario', 'Pellizzon', 'w', 25],
      ['Krystian', 'Jabłonowicz', 'l', 18], ['Tomás', 'Villaroel', 'w', 10], ['Emeka', 'Nwachi', 'd', 99],
    ],
  },
  {
    id: 'portowcy', name: 'Portowcy Szczecin', code: 'POR', board: 'PORTOWCY', strength: 4,
    ui: { color: '#3a57a6', ink: '#a9bdf5' },
    crest: { shape: 'swiss', field: 'perpale', colors: ['#1A2A57', '#7A1631'], motif: 'anchor', motifColor: '#E2B13C', detail: '#1A2A57', rim: '#E2B13C' },
    home: { jersey: '#1A2A57', pattern: 'stripes', pattern2: '#7A1631', trim: '#E2B13C', ink: '#FFFFFF', shorts: '#1A2A57', socks: '#7A1631', sockStripe: '#1A2A57', sockStripe2: '#E2B13C', boot: '#15171C', bootAccent: '#E2B13C', collar: 'polo', sponsor: 'Mewa Cargo' },
    away: { jersey: '#F2F4F7', trim: '#1A2A57', ink: '#1A2A57', shorts: '#1A2A57', socks: '#F2F4F7', sockStripe: '#7A1631', collar: 'polo', sponsor: 'Mewa Cargo' },
    gk: { jersey: '#F2D21B', trim: '#1A2A57', glove: '#1A2A57' },
    squad: [
      ['Mats', 'Ødegrind', 'f', 1], ['Patryk', 'Szkwał', 'l', 13], ['Jonas', 'Thorvik', 'f', 44],
      ['Maciej', 'Kotwicki', 'l', 20], ['Bruno', 'Salgadinho', 'w', 77], ['Kevin', 'Amoakwa', 'v', 11],
    ],
  },
  {
    id: 'sztygarzy', name: 'Sztygarzy Zabrze', code: 'SZT', board: 'SZTYGARZY', strength: 4,
    ui: { color: '#2a5bc4', ink: '#a3bfff' },
    crest: { shape: 'heater', field: 'bend', colors: ['#FFFFFF', '#2A5BC4'], motif: 'lamp', motifColor: '#1B1E26', detail: '#F2C230', rim: '#C8102E' },
    home: { jersey: '#F4F5F7', sleeve: '#2A5BC4', sleeveInk: '#FFFFFF', trim: '#C8102E', ink: '#2A5BC4', shorts: '#2A5BC4', shortsTrim: '#FFFFFF', socks: '#F4F5F7', sockStripe: '#2A5BC4', sockStripe2: '#C8102E', boot: '#15171C', bootAccent: '#2A5BC4', collar: 'vneck', sponsor: 'Węglobud' },
    away: { jersey: '#2A5BC4', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#FFFFFF', socks: '#2A5BC4', sockStripe: '#FFFFFF', collar: 'vneck', sponsor: 'Węglobud' },
    gk: { jersey: '#1FB5C9', trim: '#1A1C22', glove: '#1A1C22' },
    squad: [
      ['Grzegorz', 'Hałdas', 'l', 1], ['Szymon', 'Węglarczyk', 'f', 5], ['Tomáš', 'Hrubeš', 'f', 22],
      ['Paweł', 'Kopalski', 'l', 6], ['Lukas', 'Brandtner', 'f', 10], ['Yannick', 'Mbassi', 'd', 27],
    ],
  },
  {
    id: 'kasztelanie', name: 'Kasztelanie Gliwice', code: 'KAS', board: 'KASZTELANIE', strength: 3,
    ui: { color: '#4a6fb3', ink: '#b3c7f0' },
    crest: { shape: 'french', field: 'perpale', colors: ['#1F4FA8', '#C8102E'], motif: 'tower', motifColor: '#F2F2F2', detail: '#1B2A4E', rim: '#F2C230' },
    home: { jersey: '#1F4FA8', pattern: 'halves', pattern2: '#C8102E', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#FFFFFF', socks: '#1F4FA8', sockStripe: '#C8102E', collar: 'crew', sponsor: 'Kasztan Media' },
    away: { jersey: '#D5DAE2', pattern: 'band', pattern2: '#1F4FA8', pattern3: '#C8102E', trim: '#1F4FA8', ink: '#1F4FA8', shorts: '#1F4FA8', socks: '#D5DAE2', sockStripe: '#1F4FA8', sockStripe2: '#C8102E', boot: '#F2F3F5', bootAccent: '#1F4FA8', collar: 'crew', sponsor: 'Kasztan Media' },
    gk: { jersey: '#E3D21F', trim: '#1B2A4E', glove: '#1B2A4E' },
    squad: [
      ['Dominik', 'Rajchel', 'l', 31], ['Mikkel', 'Lyngsø', 'f', 3], ['Kamil', 'Basztowiak', 'l', 24],
      ['Ivan', 'Šantek', 'f', 8], ['Norbert', 'Zamkowski', 'l', 17], ['Ricardo', 'Almagro', 'w', 9],
    ],
  },
  {
    id: 'hutnicy', name: 'Żółci Katowice', code: 'ZOL', board: 'ŻÓŁCI', strength: 3,
    ui: { color: '#d9b70f', ink: '#ffe873' },
    crest: { shape: 'pentagon', field: 'chief', colors: ['#F2CF1D', '#178A3E'], motif: 'hammer', motifColor: '#15171C', detail: '#F2CF1D', rim: '#15171C' },
    home: { jersey: '#F2CF1D', sleeve: '#178A3E', sleeveInk: '#FFFFFF', trim: '#15171C', ink: '#15171C', shorts: '#15171C', shortsInk: '#F2CF1D', socks: '#F2CF1D', sockStripe: '#178A3E', sockStripe2: '#15171C', boot: '#15171C', bootAccent: '#F2CF1D', collar: 'crew', sponsor: 'Stal & Kawa' },
    away: { jersey: '#178A3E', trim: '#F2CF1D', ink: '#FFFFFF', shorts: '#15171C', socks: '#178A3E', sockStripe: '#F2CF1D', collar: 'crew', sponsor: 'Stal & Kawa' },
    gk: { jersey: '#8E44D6', trim: '#F2CF1D', glove: '#15171C' },
    squad: [
      ['Robert', 'Kowadło', 'l', 1], ['Sebastian', 'Żarski', 'f', 2], ['Andrej', 'Kolárik', 'f', 28],
      ['Daniel', 'Stalewski', 'l', 6], ['Wiktor', 'Piecuch', 'l', 14], ['Moses', 'Ekwueme', 'v', 90],
    ],
  },
  {
    id: 'miedziowi', name: 'Miedziowi Lubin', code: 'MIE', board: 'MIEDZIOWI', strength: 2,
    ui: { color: '#138246', ink: '#8af0b5' },
    crest: { shape: 'round', field: 'plain', colors: ['#0F6B3B'], motif: 'crystal', motifColor: '#F5821F', detail: '#FFFFFF', rim: '#F5821F' },
    home: { jersey: '#0F7A3F', pattern: 'halves', pattern2: '#F5821F', sleeve: '#0F7A3F', sleeveInk: '#FFFFFF', trim: '#0F7A3F', ink: '#FFFFFF', inkStroke: '#094B26', shorts: '#0F7A3F', shortsInk: '#F5821F', shortsTrim: '#F5821F', socks: '#0F7A3F', sockStripe: '#F5821F', sockStripe2: '#FFFFFF', boot: '#151821', bootAccent: '#F5821F', collar: 'polo', sponsor: 'Miedziak Bank' },
    away: { jersey: '#F3F5F2', pattern: 'band', pattern2: '#0F7A3F', pattern3: '#F5821F', trim: '#0F7A3F', ink: '#0F6B3B', shorts: '#0F7A3F', shortsInk: '#F5821F', socks: '#F3F5F2', sockStripe: '#0F7A3F', sockStripe2: '#F5821F', collar: 'polo', sponsor: 'Miedziak Bank' },
    gk: { jersey: '#2D7DD2', trim: '#F2F4F7', glove: '#15171C' },
    squad: [
      ['Łukasz', 'Kruszec', 'l', 12], ['Alan', 'Miedźwiecki', 'f', 4], ['Pedro', 'Cobreiro', 'w', 15],
      ['Jan', 'Hutniak', 'l', 8], ['Oliwer', 'Grudzień', 'f', 23], ['Samuel', 'Ofori-Kumah', 'd', 7],
    ],
  },
  {
    id: 'krasnale', name: 'Wojskowi Wrocław', code: 'WKS', board: 'WOJSKOWI', strength: 3,
    ui: { color: '#16944f', ink: '#8ff0b5' },
    crest: { shape: 'heater', field: 'hoops', colors: ['#0F7A3F', '#FFFFFF'], motif: 'swords', motifColor: '#C8102E', detail: '#F6D0AE', rim: '#0F7A3F' },
    home: { jersey: '#FFFFFF', pattern: 'hoops', pattern2: '#0F7A3F', trim: '#C8102E', ink: '#FFFFFF', inkStroke: '#0B4D28', shorts: '#FFFFFF', shortsInk: '#0F7A3F', socks: '#0F7A3F', sockStripe: '#FFFFFF', sockStripe2: '#C8102E', boot: '#F2F3F5', bootAccent: '#0F7A3F', collar: 'crew', sponsor: 'Mostek Energia' },
    away: { jersey: '#0F7A3F', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#0F7A3F', socks: '#0F7A3F', sockStripe: '#FFFFFF', collar: 'crew', sponsor: 'Mostek Energia' },
    gk: { jersey: '#F5A623', trim: '#15171C', glove: '#15171C' },
    squad: [
      ['Marek', 'Mostowiak', 'l', 1], ['Fabian', 'Odrzański', 'l', 5], ['Niels', 'Hagedoorn', 'f', 19],
      ['Kuba', 'Szpilka', 'f', 10], ['Adrián', 'Valcárcel', 'w', 16], ['Igor', 'Ratuszniak', 'l', 9],
    ],
  },
  {
    id: 'wlokniarze', name: 'Włókniarze Łódź', code: 'WŁÓ', board: 'WŁÓKNIARZE', strength: 3,
    ui: { color: '#5c6b80', ink: '#c7d2e3' },
    crest: { shape: 'swiss', field: 'fess', colors: ['#C8102E', '#FFFFFF'], motif: 'spool', motifColor: '#FFFFFF', detail: '#C8102E', rim: '#FFFFFF', rimLine: 'rgba(0,0,0,0.5)' },
    home: { jersey: '#C8102E', pattern: 'band', pattern2: '#FFFFFF', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#FFFFFF', socks: '#C8102E', sockStripe: '#FFFFFF', collar: 'crew', sponsor: 'Nitka Moda' },
    away: { jersey: '#F6F7F9', pattern: 'band', pattern2: '#C8102E', trim: '#C8102E', ink: '#C8102E', shorts: '#F6F7F9', shortsInk: '#C8102E', shortsTrim: '#C8102E', socks: '#F6F7F9', sockStripe: '#C8102E', boot: '#15171C', bootAccent: '#C8102E', collar: 'crew', sponsor: 'Nitka Moda' },
    gk: { jersey: '#2F3A8F', trim: '#F2F4F7', glove: '#F2F4F7' },
    squad: [
      ['Michał', 'Przędza', 'l', 1], ['Konrad', 'Tkaczewski', 'f', 3], ['Elias', 'Fjellvang', 'f', 32],
      ['Bartłomiej', 'Szpulak', 'l', 8], ['Marko', 'Vukadinac', 'f', 22], ['Abdoulaye', 'Ténin', 'v', 9],
    ],
  },
  {
    id: 'zubry', name: 'Żubry Białystok', code: 'ŻUB', board: 'ŻUBRY', strength: 4,
    ui: { color: '#c49a10', ink: '#ffe07a' },
    crest: { shape: 'heater', field: 'perpale', colors: ['#F7C81E', '#C8102E'], motif: 'bison', motifColor: '#5A3A22', detail: '#F7E7B0', rim: '#15171C' },
    home: { jersey: '#F7C81E', pattern: 'sash', pattern2: '#C8102E', trim: '#C8102E', ink: '#15171C', shorts: '#C8102E', shortsInk: '#F7C81E', socks: '#F7C81E', sockStripe: '#C8102E', boot: '#F2F3F5', bootAccent: '#C8102E', collar: 'crew', sponsor: 'Puszcza Mobile' },
    away: { jersey: '#F4F5F7', trim: '#F7C81E', ink: '#15171C', shorts: '#F4F5F7', socks: '#F4F5F7', sockStripe: '#F7C81E', collar: 'crew', sponsor: 'Puszcza Mobile' },
    gk: { jersey: '#2BB3A3', trim: '#15171C', glove: '#15171C' },
    squad: [
      ['Rafał', 'Puszczyk', 'l', 50], ['Jakub', 'Borsuczak', 'l', 4], ['Diogo', 'Mirandela', 'w', 13],
      ['Witold', 'Podlaski', 'f', 6], ['Eryk', 'Białowąs', 'f', 18], ['Ángel', 'Castrillo', 'w', 10],
    ],
  },
  {
    id: 'medaliki', name: 'Medaliki Częstochowa', code: 'MED', board: 'MEDALIKI', strength: 5,
    ui: { color: '#2a4fb0', ink: '#a3b8ff' },
    crest: { shape: 'round', field: 'perpale', colors: ['#C8102E', '#1C3F94'], motif: 'medal', motifColor: '#F2C230', detail: '#1C3F94', rim: '#F2C230' },
    home: { jersey: '#C8102E', pattern: 'halves', pattern2: '#1C3F94', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#1C3F94', socks: '#C8102E', sockStripe: '#1C3F94', collar: 'crew', sponsor: 'Żurek Max' },
    away: { jersey: '#FFFFFF', pattern: 'sash', pattern2: '#1C3F94', pattern3: '#C8102E', trim: '#1C3F94', ink: '#1C3F94', inkStroke: '#FFFFFF', shorts: '#1C3F94', socks: '#FFFFFF', sockStripe: '#1C3F94', sockStripe2: '#C8102E', boot: '#15171C', bootAccent: '#1C3F94', collar: 'crew', sponsor: 'Żurek Max' },
    gk: { jersey: '#3FBF5F', trim: '#15171C', glove: '#15171C' },
    squad: [
      ['Krzysztof', 'Złotek', 'l', 1], ['Sven', 'Magnusvik', 'f', 24], ['Adam', 'Hutorowicz', 'l', 2],
      ['Nemanja', 'Ristovac', 'f', 8], ['Iker', 'Larrañeta', 'w', 20], ['Chidi', 'Okorafor', 'd', 9],
    ],
  },
  {
    id: 'scyzory', name: 'Scyzory Kielce', code: 'SCY', board: 'SCYZORY', strength: 2,
    ui: { color: '#bf7a12', ink: '#ffc875' },
    crest: { shape: 'pentagon', field: 'perpale', colors: ['#F6C700', '#C8102E'], motif: 'knife', motifColor: '#FFFFFF', detail: '#15171C', rim: '#15171C' },
    home: { jersey: '#F6C700', sleeve: '#C8102E', sleeveInk: '#FFFFFF', trim: '#C8102E', ink: '#C8102E', shorts: '#F6C700', shortsInk: '#C8102E', shortsTrim: '#C8102E', socks: '#C8102E', sockStripe: '#F6C700', boot: '#15171C', bootAccent: '#F6C700', collar: 'polo', sponsor: 'Kamieniołom Bud' },
    away: { jersey: '#FFFFFF', trim: '#F6C700', ink: '#C8102E', shorts: '#FFFFFF', socks: '#FFFFFF', sockStripe: '#F6C700', collar: 'polo', sponsor: 'Kamieniołom Bud' },
    gk: { jersey: '#4A4FD8', trim: '#F6C700', glove: '#15171C' },
    squad: [
      ['Bogdan', 'Ostrzyca', 'l', 1], ['Remigiusz', 'Kozik', 'f', 5], ['Matías', 'Echeverrán', 'w', 21],
      ['Leszek', 'Klingowski', 'l', 7], ['Oleh', 'Kryvonis', 'f', 14], ['Jakub', 'Świętokrzyski', 'l', 11],
    ],
  },
  {
    id: 'zieloni', name: 'Zieloni Radom', code: 'ZIE', board: 'ZIELONI', strength: 2,
    ui: { color: '#18794a', ink: '#8be0b0' },
    crest: { shape: 'oval', field: 'plain', colors: ['#FFFFFF'], motif: 'leaf', motifColor: '#0E5E36', detail: '#FFFFFF', rim: '#0E5E36' },
    home: { jersey: '#0E5E36', pattern: 'pinstripes', pattern2: '#FFFFFF', trim: '#FFFFFF', ink: '#FFFFFF', inkStroke: '#0E5E36', shorts: '#FFFFFF', shortsInk: '#0E5E36', socks: '#0E5E36', sockStripe: '#FFFFFF', boot: '#F2F3F5', bootAccent: '#0E5E36', collar: 'vneck', sponsor: 'Zielony Groszek' },
    away: { jersey: '#FFFFFF', trim: '#0E5E36', ink: '#0E5E36', shorts: '#0E5E36', socks: '#FFFFFF', sockStripe: '#0E5E36', collar: 'vneck', sponsor: 'Zielony Groszek' },
    gk: { jersey: '#F28C28', trim: '#15171C', glove: '#15171C' },
    squad: [
      ['Mariusz', 'Trawka', 'l', 1], ['Gabriel', 'Zielonka', 'f', 3], ['Thiago', 'Verdasco', 'w', 29],
      ['Piotr', 'Liściak', 'l', 6], ['Jean-Marc', 'Lumbala', 'v', 10], ['Daniel', 'Groszek', 'f', 19],
    ],
  },
  {
    id: 'koziolki', name: 'Koziołki Lublin', code: 'KOZ', board: 'KOZIOŁKI', strength: 2,
    ui: { color: '#2f5fc4', ink: '#a8c0ff' },
    crest: { shape: 'swiss', field: 'chief', colors: ['#1E4FB5', '#F7D117'], motif: 'goat', motifColor: '#FFFFFF', detail: '#1E4FB5', rim: '#F7D117' },
    home: { jersey: '#F7D117', pattern: 'hoops', pattern2: '#1E4FB5', trim: '#1E4FB5', ink: '#FFFFFF', inkStroke: '#1E4FB5', shorts: '#1E4FB5', socks: '#F7D117', sockStripe: '#1E4FB5', sockStripe2: '#FFFFFF', boot: '#F2F3F5', bootAccent: '#1E4FB5', collar: 'crew', sponsor: 'Kozie Mleko' },
    away: { jersey: '#1E4FB5', trim: '#F7D117', ink: '#F7D117', shorts: '#1E4FB5', socks: '#1E4FB5', sockStripe: '#F7D117', collar: 'crew', sponsor: 'Kozie Mleko' },
    gk: { jersey: '#3FBF9F', trim: '#15171C', glove: '#15171C' },
    squad: [
      ['Antoni', 'Rogal', 'l', 1], ['Seweryn', 'Koźlak', 'l', 4], ['Henrik', 'Bråtveit', 'f', 15],
      ['Dawid', 'Lubelczyk', 'f', 8], ['Nicolás', 'Querejeta', 'w', 23], ['Ibrahim', 'Tchakoura', 'd', 9],
    ],
  },
];

// POWROTY NA REYMONTA 1979 (game/comebackMode.js 'malmo'): the visitors of a European Cup night, a fictional
// club of their own (the names a touch changed), never in the league (not in CLUBS / CLUB_IDS: getClub only).
// prettier-ignore
const HISTORIC_DATA = [
  {
    id: 'malmo79', name: 'Di Blåe Malmö', code: 'MAL', board: 'DI BLÅE', bulb: 'MALMÖ', short: 'Malmö', strength: 4,
    ui: { color: '#3f86c6', ink: '#cfe6ff' },
    crest: { shape: 'round', field: 'plain', colors: ['#6FAEE0'], motif: 'crown', motifColor: '#FFFFFF', detail: '#2D5F8E', rim: '#FFFFFF' },
    home: { jersey: '#8CC4EC', trim: '#FFFFFF', ink: '#FFFFFF', inkStroke: '#4A7FAE', shorts: '#FFFFFF', shortsInk: '#4A7FAE', socks: '#8CC4EC', sockStripe: '#FFFFFF', boot: '#17181B', bootAccent: '#FFFFFF', collar: 'crew', sponsor: '', retro: true },
    away: { jersey: '#FFFFFF', trim: '#8CC4EC', ink: '#4A7FAE', shorts: '#8CC4EC', socks: '#FFFFFF', sockStripe: '#8CC4EC', boot: '#17181B', collar: 'crew', sponsor: '', retro: true },
    gk: { jersey: '#2A2C31', trim: '#8CC4EC', glove: '#E6E0D2', boot: '#17181B', retro: true },
    squad: [
      ['Jan', 'Möllner', 'f', 1], ['Roland', 'Andersen', 'f', 2], ['Ingemar', 'Erlandsen', 'f', 4],
      ['Staffan', 'Tappér', 'f', 8], ['Bo', 'Larsen', 'l', 6], ['Tommy', 'Hansen', 'f', 9],
    ],
  },
  // POWROTY NA REYMONTA 1932 (game/comebackMode.js 'pasy32'): the derby of 12 June 1932 on the timber ground
  // of the club's park; the visitors as "Pasy", in their stripes (keepKit: Wisła's red with the star beside
  // them, as in the photographs), the names made up. No shirt numbers yet (bare).
  {
    id: 'pasy32', name: 'Pasy', code: 'PAS', board: 'PASY', bulb: 'PASY', short: 'Pasy', strength: 3, keepKit: true, era: 1932,
    ui: { color: '#b3263a', ink: '#ffd9de' },
    crest: { shape: 'heater', field: 'stripes', colors: ['#FFFFFF', '#C8102E'], motif: 'tower', motifColor: '#2B2B2B', detail: '#2B2B2B', rim: '#2B2B2B' },
    home: { jersey: '#F4F1E8', pattern: 'stripes', pattern2: '#C8102E', trim: '#F4F1E8', ink: '#2B2B2B', shorts: '#F4F1E8', shortsInk: '#2B2B2B', socks: '#2B2B2B', sockStripe: '#C8102E', boot: '#2A1E16', bootAccent: '#2A1E16', collar: 'crew', sponsor: '', retro: true, bare: true },
    away: { jersey: '#F4F1E8', trim: '#C8102E', ink: '#2B2B2B', shorts: '#2B2B2B', socks: '#2B2B2B', sockStripe: '#F4F1E8', boot: '#2A1E16', collar: 'crew', sponsor: '', retro: true, bare: true },
    gk: { jersey: '#97662D', trim: '#5A3A1A', ink: '#F4F1E8', shorts: '#2B2B2B', socks: '#2B2B2B', sockStripe: '#97662D', glove: '#E6E0D2', boot: '#2A1E16', retro: true, bare: true },
    squad: [
      ['Zenon', 'Wierzbicki', 'l', 1], ['Tadeusz', 'Gromek', 'l', 2], ['Władysław', 'Kunc', 'l', 3],
      ['Edmund', 'Sitarz', 'l', 5], ['Bolesław', 'Marchewka', 'l', 8], ['Feliks', 'Zając', 'l', 9],
    ],
  },
  // POWROTY NA REYMONTA 1979 (game/comebackMode.js 'tarcza79'): the winter derby for the Herbowa Tarcza Krakowa of
  // 14 January 1979 on the snow at Reymonta; the visitors as "Pasy" in their red and white stripes, white shorts
  // and dark socks (the photograph of the day), the names made up. keepKit: the stripes beside Wisła's red.
  {
    id: 'pasy79', name: 'Pasy', code: 'PAS', board: 'PASY', bulb: 'PASY', short: 'Pasy', strength: 3, keepKit: true, era: 1979,
    ui: { color: '#b3263a', ink: '#ffd9de' },
    crest: { shape: 'heater', field: 'stripes', colors: ['#FFFFFF', '#C8102E'], motif: 'tower', motifColor: '#2B2B2B', detail: '#2B2B2B', rim: '#2B2B2B' },
    home: { jersey: '#F4F3EE', pattern: 'stripes', pattern2: '#C8102E', trim: '#C8102E', ink: '#1E1F24', shorts: '#F4F3EE', shortsInk: '#C8102E', socks: '#1E1F24', sockStripe: '#F4F3EE', boot: '#17181B', bootAccent: '#F4F3EE', collar: 'crew', sponsor: '', retro: true },
    away: { jersey: '#C8102E', trim: '#F4F3EE', ink: '#F4F3EE', shorts: '#F4F3EE', socks: '#C8102E', sockStripe: '#F4F3EE', boot: '#17181B', collar: 'crew', sponsor: '', retro: true },
    gk: { jersey: '#2E3A2C', trim: '#F4F3EE', ink: '#F4F3EE', shorts: '#1E1F24', socks: '#1E1F24', sockStripe: '#2E3A2C', glove: '#E6E0D2', boot: '#17181B', retro: true },
    squad: [
      ['Ryszard', 'Bednarczyk', 'l', 1], ['Jerzy', 'Kłosowicz', 'l', 2], ['Andrzej', 'Wilczek', 'l', 5],
      ['Marian', 'Sobala', 'l', 6], ['Janusz', 'Pietrusa', 'l', 8], ['Zbigniew', 'Gołąbek', 'l', 9],
    ],
  },
  // The visiting London side at the 1936 jubilee. Fictional surnames and badge. The keeper all in black
  // (no star), as in the photographs of the walkout.
  {
    id: 'blues36', name: 'Blues Londyn', code: 'BLU', board: 'BLUES', bulb: 'BLUES', short: 'Blues Londyn', strength: 5, keepKit: true, era: 1932,
    ui: { color: '#1748a2', ink: '#dceaff' },
    crest: { shape: 'round', field: 'plain', colors: ['#fffdf4'], motif: 'pensioner', motifColor: '#15171c', rim: '#15171c' },
    home: { jersey: '#1749A6', trim: '#F6F1DF', shorts: '#F4F1E8', socks: '#202338', sockStripe: '#F4F1E8', boot: '#2A1E16', bootAccent: '#2A1E16', collar: 'crew', sponsor: '', retro: true, bare: true },
    away: { jersey: '#F4F1E8', trim: '#1749A6', shorts: '#1749A6', socks: '#202338', sockStripe: '#F4F1E8', boot: '#2A1E16', collar: 'crew', sponsor: '', retro: true, bare: true },
    gk: { jersey: '#1D1C21', trim: '#2C2A30', shorts: '#242327', socks: '#202338', sockStripe: '#F4F1E8', glove: '#E6E0D2', boot: '#2A1E16', retro: true, bare: true },
    squad: [
      ['Victor', 'Woodford', 'f', 1], ['John', 'Oakes', 'l', 2], ['George', 'Barker', 'l', 3],
      ['Allan', 'Crawley', 'f', 5], ['Harry', 'Burton', 'l', 10], ['George', 'Milton', 'f', 9],
    ],
  },
  // POWROTY NA REYMONTA 2000 (game/comebackMode.js 'saragossa'): the UEFA Cup visitors of 28 September 2000 as
  // "Królewscy Saragossa", the names made up; in their yellow with black sides and black shorts (the photographs
  // of the day), an invented sponsor in red. keepKit: yellow beside Wisła's red.
  {
    id: 'saragossa00', name: 'Królewscy Saragossa', code: 'KRS', board: 'KRÓLEWSCY', bulb: 'SARAGOSSA', short: 'Królewscy', strength: 5, keepKit: true,
    ui: { color: '#c99a00', ink: '#fff3c4' },
    crest: { shape: 'heater', field: 'stripes', colors: ['#F5C400', '#C8102E'], motif: 'crown', motifColor: '#F5C400', detail: '#15171C', rim: '#15171C' },
    home: { jersey: '#F5C400', pattern: 'panels', pattern2: '#15171C', trim: '#15171C', ink: '#15171C', shorts: '#15171C', shortsInk: '#F5C400', socks: '#F5C400', sockStripe: '#15171C', boot: '#15171C', bootAccent: '#F5C400', collar: 'vneck', sponsor: 'CIERZO', sponsorInk: '#C8102E' },
    away: { jersey: '#FFFFFF', trim: '#1F3F8F', ink: '#1F3F8F', shorts: '#1F3F8F', socks: '#FFFFFF', sockStripe: '#1F3F8F', collar: 'vneck', sponsor: 'CIERZO', sponsorInk: '#C8102E' },
    gk: { jersey: '#17181C', trim: '#5A5E66', ink: '#F2F3F0', shorts: '#17181C', socks: '#17181C', sockStripe: '#5A5E66', glove: '#E8E6DF', boot: '#15171C', collar: 'polo', sponsorInk: '#C8102E' },
    squad: [
      ['Iñaki', 'Larrea', 'l', 1], ['Sergio', 'Bellido', 'l', 2], ['Rubén', 'Escartín', 'l', 5],
      ['Álvaro', 'Monreal', 'l', 8], ['Diego', 'Ferrández', 'w', 10], ['Raúl', 'Cardiel', 'l', 9],
    ],
  },
  // POWROTY NA REYMONTA 2003 (game/comebackMode.js 'lazio03'): the UEFA Cup visitors of the frozen night of 5 March
  // 2003 as "Biancocelesti Rzym", the names made up; in the dark navy they wore that night (the TV pictures: navy
  // shirts, shorts and socks), sky blue trim, an invented sponsor. keepKit: navy beside Wisła's red.
  {
    id: 'lazio03', name: 'Biancocelesti Rzym', code: 'BIA', board: 'BIANCOCELESTI', bulb: 'RZYM', short: 'Biancocelesti', strength: 5, keepKit: true,
    ui: { color: '#5aa7dc', ink: '#e3f3ff' },
    crest: { shape: 'heater', field: 'plain', colors: ['#8FC6EC'], motif: 'eagle', motifColor: '#FFFFFF', detail: '#1B2645', rim: '#1B2645' },
    home: { jersey: '#1B2440', trim: '#8FC6EC', ink: '#FFFFFF', shorts: '#1B2440', shortsInk: '#8FC6EC', socks: '#1B2440', sockStripe: '#8FC6EC', boot: '#15171C', bootAccent: '#8FC6EC', collar: 'vneck', sponsor: 'TEVERE', sponsorInk: '#FFFFFF' },
    away: { jersey: '#8FC6EC', trim: '#FFFFFF', ink: '#1B2440', shorts: '#FFFFFF', socks: '#FFFFFF', sockStripe: '#8FC6EC', collar: 'vneck', sponsor: 'TEVERE', sponsorInk: '#1B2440' },
    gk: { jersey: '#E2A21E', trim: '#15171C', ink: '#15171C', shorts: '#15171C', socks: '#15171C', sockStripe: '#E2A21E', glove: '#E8E6DF', boot: '#15171C', collar: 'polo', sponsorInk: '#15171C' },
    squad: [
      ['Marco', 'Morandi', 'l', 1], ['Paolo', 'Castellani', 'l', 3], ['Rui', 'Valadares', 'l', 5],
      ['Diego', 'Echeverri', 'l', 14], ['Stefano', 'Ferrucci', 'l', 10], ['Fabio', 'Ricciardi', 'l', 9],
    ],
  },
  {
    id: 'boleslaw', name: 'Bolesław Głogów', short: 'Bolesław Głogów', code: 'BOL', board: 'GŁOGÓW', strength: 3,
    ui: { color: '#E87415', ink: '#191B22' },
    crest: { shape: 'heater', field: 'plain', colors: ['#191B22'], motif: 'crown', motifColor: '#FF9025', detail: '#FFFFFF', rim: '#FF9025' },
    home: { jersey: '#191B22', trim: '#FF9025', ink: '#FFFFFF', shorts: '#191B22', socks: '#FF9025', sockStripe: '#191B22', collar: 'vneck', sponsor: 'ODRA', sponsorInk: '#FF9025' },
    away: { jersey: '#FFFFFF', trim: '#E87415', ink: '#191B22', shorts: '#191B22', socks: '#FFFFFF', sockStripe: '#E87415', collar: 'crew', sponsorInk: '#191B22' },
    gk: { jersey: '#33B985', trim: '#12273B', ink: '#12273B', shorts: '#12273B', glove: '#E8E6DF', collar: 'crew', sponsorInk: '#12273B' },
    squad: [
      ['Igor', 'Radecki', 'l', 1], ['Jan', 'Łużycki', 'l', 4], ['Adam', 'Borek', 'w', 5],
      ['Oskar', 'Kowal', 'l', 8], ['Filip', 'Zamkowy', 'l', 10], ['Leon', 'Górny', 'w', 9],
    ],
  },
];

/**
 * Wisła's own kit of 1979 (comebackMode.js 'malmo'): red shirt, red shorts, white socks, no sponsor, no names,
 * only the number on the back and the white star on the chest (kitTextures.js retro: no crest -> the star).
 */
export function wislaRetroKit(gk = false, era = 1979, crestUrl = null, variant = null) {
  // 2000 (comebackMode.js 'saragossa'): red with the white polo collar and cuffs, white shorts and socks, FONIKA
  // across the chest in white, only the white star on the chest (no crest: the player's wish), names and numbers on
  // the back (a kit of its day, no maker's name); the keeper in dark grey
  if (era === 2000) {
    if (gk) {
      return normalizeKit({ jersey: '#3B4049', trim: '#F2F3F0', ink: '#F2F3F0', shorts: '#2A2D33', socks: '#2A2D33', sockStripe: '#F2F3F0', boot: '#17181B', bootAccent: '#F2F3F0', glove: '#E8E6DF', collar: 'polo', sponsor: 'FONIKA' }, 'wisla2000-gk', null);
    }
    return normalizeKit({ jersey: '#D0142C', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#F6F6F3', shortsInk: '#D0142C', shortsTrim: '#D0142C', socks: '#F6F6F3', sockStripe: '#E4E4DF', boot: '#17181B', bootAccent: '#F6F6F3', collar: 'polo', sponsor: 'FONIKA' }, 'wisla2000-home', null);
  }
  // 1932 (comebackMode.js 'pasy32'): the red shirt with the white star, white shorts, dark socks with a red
  // turn-over, no numbers yet; the keeper in a navy sweater with the white star (as the makieta's)
  if (era === 1932) {
    if (gk) {
      return normalizeKit({ jersey: '#1F2D4D', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#2B2B2B', socks: '#2B2B2B', sockStripe: '#1F2D4D', boot: '#2A1E16', glove: '#E6E0D2', collar: 'crew', sponsor: '', retro: true, bare: true }, 'wisla1932-gk', null);
    }
    return normalizeKit({ jersey: '#B5172D', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#F4F1E8', shortsInk: '#B5172D', socks: '#2B2B2B', sockStripe: '#B5172D', boot: '#2A1E16', bootAccent: '#2A1E16', collar: 'crew', sponsor: '', retro: true, bare: true }, 'wisla1932-home', null);
  }
  if (gk) {
    return normalizeKit({ jersey: '#2A2C31', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#2A2C31', socks: '#2A2C31', sockStripe: '#FFFFFF', boot: '#17181B', glove: '#E6E0D2', collar: 'crew', sponsor: '', retro: true }, 'wisla1979-gk', null);
  }
  // the winter derby of January 1979 ('tarcza79'): the red shirt over white shorts and red socks (the photograph)
  if (variant === 'winter') {
    return normalizeKit({ jersey: '#C8102E', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#F3F3F0', shortsInk: '#C8102E', socks: '#C8102E', sockStripe: '#F3F3F0', boot: '#17181B', bootAccent: '#FFFFFF', collar: 'crew', sponsor: '', retro: true }, 'wisla1979-winter', null);
  }
  return normalizeKit({ jersey: '#C8102E', trim: '#FFFFFF', ink: '#FFFFFF', shorts: '#C8102E', shortsInk: '#FFFFFF', socks: '#F3F3F0', sockStripe: '#C8102E', boot: '#17181B', bootAccent: '#FFFFFF', collar: 'crew', sponsor: '', retro: true }, 'wisla1979-home', null);
}

// ---------------------------------------------------------------------------------------------
// Kits
// ---------------------------------------------------------------------------------------------
function normalizeKit(raw, id, crestUrl, sponsorFallback) {
  const jersey = raw.jersey;
  const k = {
    id,
    jersey,
    pattern: raw.pattern || 'solid',
    pattern2: raw.pattern2 || shade(jersey, -0.25),
    pattern3: raw.pattern3 || null,
    sleeve: raw.sleeve || null,
    sleeveInk: raw.sleeveInk || null,
    trim: raw.trim || contrastInk(jersey),
    ink: raw.ink || contrastInk(jersey),
    inkStroke: raw.inkStroke || null,
    collar: raw.collar || 'crew',
    shorts: raw.shorts || jersey,
    shortsInk: raw.shortsInk || contrastInk(raw.shorts || jersey),
    shortsTrim: raw.shortsTrim || raw.trim || contrastInk(raw.shorts || jersey),
    socks: raw.socks || jersey,
    sockStripe: raw.sockStripe || raw.trim || contrastInk(raw.socks || jersey),
    sockStripe2: raw.sockStripe2 || null,
    boot: raw.boot || '#F2F3F5',
    bootAccent: raw.bootAccent || raw.trim || jersey,
    sponsor: raw.sponsor || sponsorFallback || '',
    sponsorItalic: Boolean(raw.sponsorItalic),
    sponsorInk: raw.sponsorInk || null, // (kitTextures.js: the sponsor in its own colour; else the ink)
    retro: Boolean(raw.retro), // kitTextures.js: a 1970s shirt (no maker marks, no names)
    bare: Boolean(raw.bare), // kitTextures.js: a 1930s shirt (no number either)
    glove: raw.glove || '#1B2028',
    crestUrl,
  };
  k.trimDark = shade(k.trim, -0.35);
  k.cuffStripe = shade(k.trim === '#FFFFFF' ? jersey : k.trim, -0.25);
  return k;
}

function rgbToHsv({ r, g, b }) {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rr) h = ((gg - bb) / d) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** Wisła-red-like colour (hue near red, saturated, not too dark: claret / maroon do not count). */
export function isWislaRedLike(hex) {
  const { h, s, v } = rgbToHsv(hexToRgb(hex));
  return (h >= 340 || h <= 18) && s > 0.55 && v > 0.5;
}

const PATTERN_SHARE = { solid: 0, stripes: 3 / 7, pinstripes: 0.13, hoops: 0.45, halves: 0.5, sash: 0.3, band: 0.12, vstripe: 0.26 };

/** Share (0..1) of a kit's shirt that reads as Wisła red from the match camera (body 75 %, sleeves 25 %). */
export function redShare(kit) {
  const body =
    (isWislaRedLike(kit.jersey) ? 1 - (PATTERN_SHARE[kit.pattern] || 0) : 0) +
    (isWislaRedLike(kit.pattern2) ? PATTERN_SHARE[kit.pattern] || 0 : 0) +
    (kit.pattern3 && isWislaRedLike(kit.pattern3) ? 0.08 : 0);
  const sleeveCol = kit.sleeve || kit.jersey;
  const sleeveRed = kit.sleeve ? (isWislaRedLike(sleeveCol) ? 1 : 0) : body;
  return 0.75 * body + 0.25 * sleeveRed;
}

/** The home kit clashes with Wisła's red at Reymonta: the visitors wear the away kit. */
export function kitClashes(kit) {
  return redShare(kit) >= 0.35;
}

// ---------------------------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------------------------
function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    s ^= s >>> 13;
    return (s >>> 0) / 4294967296;
  };
}

const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

const HAIR_LIGHT = ['messy_fluffy_top', 'short_side_slick', 'short_fauxhawk', 'short_crop', 'parted_wavy', 'slicked_back_long', 'side_part_swept', 'short_quiff', 'wavy_quiff', 'fringe_straight', 'high_part_swept', 'short_textured_crop', 'spiky_fringe', 'receding_short_buzz', 'curly_top_fade', 'fringe_messy_blond'];
const HAIR_DARK = ['tight_afro_buzz', 'high_top_afro', 'short_crop', 'curly_top_fade', 'receding_short_buzz', 'short_textured_crop', 'curly_afro_blond'];
const HAIR_HEX = {
  fair_nougat: ['#B6894D', '#C49D5E', '#9A7850', '#6A4E35', '#4B3524', '#2C1B12', '#846442'],
  light_nougat: ['#4B3524', '#362216', '#664B34', '#241710', '#7D5E3F', '#141212', '#B38547'],
  warm_tan: ['#241710', '#1B1412', '#312016', '#141212', '#362418'],
  deep_brown: ['#141212', '#121111', '#1B1310', '#181413'],
  very_deep_brown: ['#141212', '#121111', '#1B1310'],
};
const HAIR_1932 = ['short_side_slick', 'parted_wavy', 'side_part_swept', 'high_part_swept', 'short_crop'];
const BEARDS_1932 = ['none', 'none', 'none', 'mustache_thin'];
// 1979 (pasy79): long hair and the odd moustache of the late seventies
const HAIR_1979 = ['seventies_long', 'seventies_long', 'slicked_back_long', 'parted_wavy', 'messy_fluffy_top', 'short_side_slick'];
const BEARDS_1979 = ['none', 'none', 'mustache_thin', 'mustache_stubble'];
const BEARDS = ['none', 'none', 'none', 'none', 'stubble_very_light', 'stubble_light', 'mustache_stubble', 'short_beard', 'full_beard', 'goatee_mustache', 'thin_mustache_goatee', 'full_beard_thick', 'mustache_thin'];
const EXPRS = ['confident_neutral', 'slight_smile', 'big_smile', 'warm_smirk', 'confident_neutral'];
const BROWS = ['straight', 'thick', 'arched', 'normal', 'stern'];

function computeOvr(pos, s) {
  if (pos === POS.GK) return Math.round(s.gk * 0.72 + s.pas * 0.16 + s.pac * 0.12);
  if (pos === POS.DEF) return Math.round(s.def * 0.48 + s.pac * 0.24 + s.pas * 0.2 + s.sho * 0.08);
  if (pos === POS.MID) return Math.round(s.pas * 0.36 + s.pac * 0.24 + s.sho * 0.2 + s.def * 0.2);
  return Math.round(s.sho * 0.44 + s.pac * 0.34 + s.pas * 0.18 + s.def * 0.04);
}

const clampStat = (v) => Math.max(45, Math.min(95, Math.round(v)));

// Strength 1..5 -> squad level ~73..86 (Wisła's XI averages ~82): stars of the strong clubs above it
function makeStats(role, level, r) {
  const j = () => (r() - 0.5) * 6;
  const L = level + j();
  switch (role) {
    case 'GK':
      return { pac: clampStat(L - 18 + j()), sho: clampStat(L - 24), pas: clampStat(L - 10 + j()), def: clampStat(L - 18), gk: clampStat(L + 3 + j()) };
    case 'DEF':
      return { pac: clampStat(L - 3 + j()), sho: clampStat(L - 14 + j()), pas: clampStat(L - 4 + j()), def: clampStat(L + 4 + j()), gk: 60 };
    case 'MID':
      return { pac: clampStat(L + j()), sho: clampStat(L - 4 + j()), pas: clampStat(L + 4 + j()), def: clampStat(L - 6 + j()), gk: 60 };
    default:
      return { pac: clampStat(L + 2 + j()), sho: clampStat(L + 5 + j()), pas: clampStat(L - 5 + j()), def: clampStat(L - 20), gk: 60 };
  }
}

function slugify(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/ø/g, 'o')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

function buildPlayer(club, clubIndex, row, slot, kit, gkKit) {
  const [first, last, skinCode, num] = row;
  const role = SLOT_POS[slot];
  const skin = SKIN[skinCode] || 'light_nougat';
  const r = rng(hash32(`${club.id}|${last}|${first}`));
  const dark = skin === 'deep_brown' || skin === 'very_deep_brown';
  const hairHex = pick(r, HAIR_HEX[skin]);
  let hairStyle = pick(r, dark ? HAIR_DARK : HAIR_LIGHT);
  if (hairStyle === 'curly_afro_blond' && !dark) hairStyle = 'curly_top_fade';
  if (hairStyle === 'fringe_messy_blond' && !/^#[9ABC]/.test(hairHex)) hairStyle = 'fringe_straight';
  // 1932 (pasy32): the cuts and the moustaches of the day
  const old = club.era === 1932;
  if (old) hairStyle = pick(r, HAIR_1932);
  const seventies = club.era === 1979;
  if (seventies) hairStyle = pick(r, HAIR_1979);
  const level = 70 + club.strength * 3.2 + (slot === 5 && club.strength >= 4 ? 2 : 0);
  const stats = makeStats(role, level, r);
  const pos = POS[role];
  const slug = `${club.id}-${slugify(last)}`;
  return {
    idx: 100 + clubIndex * 10 + slot,
    pos,
    num: String(num),
    display: `${first[0]}. ${last}`,
    firstName: first,
    surname: last.toUpperCase(),
    slug,
    texKey: `fx_${club.id}_${slot}`,
    skin,
    skinHex: SKIN_HEX[skin],
    hairStyle,
    hairHex,
    browHex: shade(hairHex, -0.18),
    beard: pick(r, old ? BEARDS_1932 : seventies ? BEARDS_1979 : BEARDS),
    beardHex: shade(hairHex, -0.06),
    expr: pick(r, EXPRS),
    browStyle: pick(r, BROWS),
    isGK: role === 'GK',
    stats,
    ovr: computeOvr(pos, stats),
    // fictional players have no portrait photos: the crest stands in (live minifigs cover it)
    portraitRed: club.crestUrl,
    portraitBlue: club.crestUrl,
    portraitGk: club.crestUrl,
    clubId: club.id,
    kit: role === 'GK' ? gkKit : kit,
  };
}

// ---------------------------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------------------------
function buildClub(d, i) {
  const crestUrl = crestDataUrl(d.crest);
  const home = normalizeKit(d.home, `${d.id}-home`, crestUrl);
  const away = normalizeKit(d.away, `${d.id}-away`, crestUrl, d.home.sponsor);
  const gkRaw = { shorts: d.gk.jersey, socks: d.gk.jersey, sockStripe: d.gk.trim, ink: contrastInk(d.gk.jersey), collar: 'crew', sponsor: d.home.sponsor, ...d.gk };
  const gk = normalizeKit(gkRaw, `${d.id}-gk`, crestUrl, d.home.sponsor);
  for (const k of [home, away, gk]) k.accent = shade(d.ui.color, 0.18);
  // wislaKit: Wisła changes its own kit for this match (public/assets/tex/<kit>), so nothing clashes with red
  const wislaKit = d.wislaKit || null;
  const clash = !wislaKit && !d.keepKit && kitClashes(home);
  const matchKit = clash ? away : home;
  const uiColor = d.ui.color;
  const club = {
    id: d.id,
    index: i,
    name: d.name,
    short: d.short || d.name.split(' ')[0],
    city: d.name.split(' ').slice(1).join(' '),
    code: d.code,
    board: d.board,
    bulb: d.bulb || null, // the 1979 bulb clock's name (oldReymonta.js), else the board's
    boardLong: d.name.toUpperCase(),
    strength: d.strength,
    crest: d.crest,
    crestUrl,
    sponsor: d.home.sponsor,
    kits: { home, away, gk },
    homeClashes: clash,
    matchKit,
    wislaKit,
    era: d.era || null,
    ui: {
      color: uiColor,
      hover: shade(uiColor, 0.12),
      ink: d.ui.ink,
      flash: parseInt(shade(uiColor, 0.15).slice(1), 16),
    },
    // "GOOOL!" cell of the LED boards: the kit the visitors wear tonight
    led: {
      bg: luminance(matchKit.jersey) > 0.4 ? uiColor : matchKit.jersey,
      fg: '#FFFFFF',
      band: luminance(matchKit.trim) > 0.4 ? shade(uiColor, -0.45) : matchKit.trim,
    },
  };
  club.squad = d.squad.map((row, slot) => buildPlayer(club, i, row, slot, matchKit, gk));
  club.avgOvr = Math.round(club.squad.reduce((a, p) => a + p.ovr, 0) / club.squad.length);
  return club;
}

export const CLUBS = Object.freeze(CLUB_DATA.map(buildClub));
const HISTORIC = Object.freeze(HISTORIC_DATA.map((d, i) => buildClub(d, CLUB_DATA.length + i)));
const BY_ID = new Map([...CLUBS, ...HISTORIC].map((c) => [c.id, c]));

export function getClub(id) {
  return BY_ID.get(id) || null;
}

export const CLUB_IDS = Object.freeze(CLUBS.map((c) => c.id));

/** Human label of the strength (1..5). */
export function strengthLabel(s) {
  return ['', t('Beniaminek'), t('Dolna połowa'), t('Środek tabeli'), t('Czołówka'), t('Faworyt')][s] || '';
}
