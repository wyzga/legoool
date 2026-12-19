// MECZE Z KRONIKI, the look and sound of the day: what the 1979 (Wisła – Malmö on the old Reymonta, the old-TV
// picture: main.js setRetroCrt, body.crt-on) and the 1932 matches (Wisła – Pasy in the club's park, the old film
// reel: ui/oldFilm.js, body.film-on) show and play instead of today's broadcast. Pure data and small helpers,
// read by:
//   ui/retroHud.css         the scorebug, the clock and the goal banner as a 1970s TV caption / a 1930s newsreel card
//   game/replay.js          1979: a VCR jump into and out of the replay; 1932: a silent-film title card in, an iris
//                           out, the replay itself stepped at a hand-cranked camera's frame rate
//   scene/coach.js          no technical area (no coach on the touchline) in either
//   scene/stoppageBoard.js  no lit board for added time in either
//   scene/pitchMedic.js     1979: the physio of the day (a white coat, a bucket and a sponge, water instead of a
//                           freeze spray); 1932: nobody runs on to a fouled man
//   scene/refereeVisual.js  1932: a black jacket with a white collar; no cards yet (1970): a wagged finger and the
//                           name in his black notebook, an arm to the touchline for a sending-off (the rules as ever)
//   scene/celebrations.js   the celebrations of the day instead of the knee slide, the plane and the crest kiss
//   game/audio.js           the sound through a period filter (setEra): 1979 a TV set's speaker, 1932 a film's
//                           optical track; 1932 a wooden post, a heavy leather ball and applause from a small crowd
// Nothing here changes the match itself; online and the other modes never see an era.
import { t } from '../i18n.js';

/** The venue a retro match is played at -> its era (scene/stadium.js setVenue). */
export const RETRO_VENUE_ERA = Object.freeze({ reymonta1979: 1979, park1932: 1932, park1936: 1932 });
export const isParkVenue = (venue) => venue === 'park1932' || venue === 'park1936';

/** 1979 | 1932 | null for a venue name. */
export function eraOfVenue(venue) {
  return RETRO_VENUE_ERA[venue] ?? null;
}

/** The era of the scene in a world (its stadium's venue), or null. */
export function eraOfWorld(world) {
  return eraOfVenue(world?.stadium?.venue);
}

/** The era the picture is in now (body.crt-on: 1979, body.film-on: 1932), or null; DOM-free callers get null. */
export function currentEra(doc = typeof document !== 'undefined' ? document : null) {
  const cl = doc?.body?.classList;
  if (!cl) return null;
  if (cl.contains('film-on')) return 1932;
  if (cl.contains('crt-on')) return 1979;
  return null;
}

/** 1979 or 1932 only (anything else: null). */
export function normEra(era) {
  const n = Number(era);
  return n === 1979 || n === 1932 ? n : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Replays
// ---------------------------------------------------------------------------------------------------------------
export const RETRO_REPLAY = Object.freeze({
  // 1932: the title card ("BRAMKA DLA WISŁY!") the replay opens with: the whole cut in, fully on for ~0.7 s of it
  FILM_CARD_SEC: 1.1,
  FILM_CARD_FULL: [0.18, 0.82], // the part of the cut it is fully on (it fades in / out around it)
  FILM_IRIS_SEC: 0.8, // the way out: an iris closing to black and opening on the match again
  FILM_FPS: 16, // the replay itself: a hand-cranked camera's frame rate (every frame held, then the next)
  // 1979: the VCR's jump into and out of the tape (static, a rolling picture): short, like a tape cut
  VCR_SEC: 0.5,
  VCR_BARS: 3, // tracking bars across the static
});

/** The cut's length (s) for the replay wipe: 'in' / 'out' in this era (null: today's brick wipe). */
export function replayWipeSec(era, kind, base) {
  if (era === 1932) return kind === 'in' ? RETRO_REPLAY.FILM_CARD_SEC : RETRO_REPLAY.FILM_IRIS_SEC;
  if (era === 1979) return RETRO_REPLAY.VCR_SEC;
  return base;
}

/** The replay's frame rate (0 = smooth): 1932 only. */
export function replayFilmFps(era) {
  return era === 1932 ? RETRO_REPLAY.FILM_FPS : 0;
}

/** The title card's opacity at wipe position w (0..1; 0.5 = the cut): in, fully on, out. */
export function filmCardOpacity(w) {
  const [a, b] = RETRO_REPLAY.FILM_CARD_FULL;
  if (!(w > 0 && w < 1)) return 0;
  if (w < a) return w / a;
  if (w > b) return (1 - w) / (1 - b);
  return 1;
}

/** The iris' open radius at wipe position w (1 = wide open, 0 = shut at the cut). */
export function irisRadius(w) {
  if (!(w > 0 && w < 1)) return 1;
  const k = Math.abs(w - 0.5) * 2; // 1 at the edges, 0 at the cut
  return k * k * (3 - 2 * k);
}

/** The VCR static's strength at wipe position w (1 = all static, at the cut). */
export function vcrNoise(w) {
  if (!(w > 0 && w < 1)) return 0;
  const k = 1 - Math.abs(w - 0.5) * 2;
  return Math.min(1, k * 1.6);
}

/** A surname as a 1932 caption had it: "H. REYMAN" (first initial, surname), upper case. */
export function captionName(player) {
  if (!player) return '';
  const first = String(player.firstName || player.first || '').trim();
  let surname = String(player.surname || player.lastName || '').trim();
  const full = String(player.display || player.name || '').trim();
  if (!surname && full) {
    const parts = full.split(/\s+/);
    surname = parts.pop() || '';
    if (!first && parts.length) return `${parts[0][0]}. ${surname}`.toUpperCase();
  }
  if (!surname) return '';
  return (first ? `${first[0]}. ${surname}` : surname).toUpperCase();
}

/**
 * The silent film's title card for a goal: { title, name }. Wisła's goal (red): "BRAMKA DLA WISŁY!"; the visitors':
 * "BRAMKA DLA GOŚCI!"; an own goal: "BRAMKA SAMOBÓJCZA!". name: the scorer as the caption had him ("H. REYMAN").
 */
export function filmCardText(goal) {
  if (!goal) return { title: t('POWTÓRKA'), name: '' };
  if (goal.isOwnGoal) return { title: t('BRAMKA SAMOBÓJCZA!'), name: '' };
  const title = goal.team === 'blue' ? t('BRAMKA DLA GOŚCI!') : t('BRAMKA DLA WISŁY!');
  return { title, name: captionName(goal.player) };
}

// ---------------------------------------------------------------------------------------------------------------
// The touchline and the officials
// ---------------------------------------------------------------------------------------------------------------
/** A coach in a technical area (today's, not 1932's or 1979's). */
export const showsCoach = (era) => !normEra(era);
/** The lit board for added time. */
export const showsStoppageBoard = (era) => !normEra(era);
/** Yellow and red cards (1970 on): 1979 yes, 1932 no (the referee notes the name / sends the man off). */
export const showsCards = (era) => normEra(era) !== 1932;
/** A physio running on to a fouled man: not in 1932 (the man gets up by himself). */
export const showsMedic = (era) => normEra(era) !== 1932;
/** The physio's look: 'sponge' (the white coat, the bucket, the sponge) in either retro match, else 'spray'. */
export const medicStyle = (era) => (normEra(era) ? 'sponge' : 'spray');
/** The referee's kit: 'jacket1932' in 1932 (black jacket, white collar), else null (today's). */
export const refereeKitOf = (era) => (normEra(era) === 1932 ? 'jacket1932' : null);

/** A booking's words where the cards are not yet shown (1932): a caution / a sending-off. */
export function bookingWords(era, card, secondYellow = false) {
  if (showsCards(era)) return null;
  if (card === 'red') return secondYellow ? t('Drugie upomnienie — wykluczenie') : t('Wykluczenie z gry');
  return t('Upomnienie');
}

// ---------------------------------------------------------------------------------------------------------------
// Goal celebrations
// ---------------------------------------------------------------------------------------------------------------
// the celebrations of the day (scene/celebrations.js SCRIPTS): the scorer's arm up as he trots back, a leap with a
// fist to the sky, a bow to the stands; the same keys / buttons as today's three
export const RETRO_CELEBRATIONS = Object.freeze([
  Object.freeze({ id: 'armUp', name: t('Ręka w górę'), key: 'S', pad: 'a', action: 'passPressed', duration: 4.2 }),
  Object.freeze({ id: 'leap', name: t('Skok z pięścią'), key: 'D', pad: 'x', action: 'shootPressed', duration: 4.0 }),
  Object.freeze({ id: 'bow', name: t('Ukłon dla trybun'), key: 'A', pad: 'b', action: 'lobPressed', duration: 4.4 }),
]);

// ---------------------------------------------------------------------------------------------------------------
// Sound
// ---------------------------------------------------------------------------------------------------------------
// the period filter on the stands and the pitch (game/audio.js setEra): band (Hz), the mains hum's level (50 Hz,
// Polish mains), a gentle compression, mono; null = today's sound, untouched
export const RETRO_AUDIO = Object.freeze({
  1979: Object.freeze({ lowCut: 180, highCut: 4500, q: 0.6, hum: 0.0045, compress: true, mono: false, crowd: 1 }),
  1932: Object.freeze({ lowCut: 350, highCut: 2800, q: 0.75, hum: 0.0025, compress: true, mono: true, crowd: 0.62 }),
});

/** The audio profile of an era, or null. */
export function retroAudio(era) {
  return RETRO_AUDIO[normEra(era)] || null;
}

/** Applause after a good moment in 1932 (a save, the woodwork, a near miss): its strength 0..1, null = none. */
export function filmApplause(kind) {
  switch (kind) {
    case 'goal':
      return 1;
    case 'save':
      return 0.55;
    case 'post':
    case 'crossbar':
      return 0.45;
    default:
      return null;
  }
}
