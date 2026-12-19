// POWROTY NA REYMONTA: a solo offline challenge — the last action of two 2026/27 home matches of Wisła at
// Reymonta 22, both level at 1:1 deep in added time, both won 2:1 from one free kick. The player gets exactly
// that free kick (Julius Ertlthaler takes it) and the one action that comes out of it:
//
//   'rakow'  Medaliki Częstochowa (the fictional Raków of clubs.js), 24.10.2026, 90+10'. The free kick by the
//            touchline FURTHER from the match camera (the top of the screen), halfway into the rival half;
//            Kacper Duda waits at the edge of the box for the second ball.
//   'slask'  Wojskowi Wrocław (the fictional Śląsk of clubs.js), 18.09.2026, 90+3'. The free kick by the
//            touchline NEARER the camera (the bottom of the screen), halfway into the rival half; Alan Uryga
//            attacks the cross in the box.
//
//   'wieczni' Wieczni Kraków (the fictional Wieczysta of clubs.js), 29.08.2026, 79', Wisła 1:0 up. Open play,
//            no free kick (kind 'lob'): Mikulec back-heels it to Jérémy Guillemenot running in, and Jeremy bends
//            a driven shot from 30 m past their keeper. The heel pass plays in slow motion and the shot is a
//            quick QTE (_lobInput): a direction (the stick / arrows) and the power (hold shoot, let go in the
//            green band). Only the shooter's LEFT with the ideal power beats the keeper (he stands nearer his
//            right-hand post): the centre he pushes out, the right he holds, too weak he holds, too strong it
//            curls on to the bar (left) or over. Everybody is scripted until the shot is settled; after the
//            strike a pitch-level camera follows the bend (comebackShotCam.js).
//   'koziolki' Koziołki Lublin (the fictional Motor of clubs.js), 28.11.2026, 79' (the clock 78:09), 0:0. Open
//            play, the same QTE (kind 'lob', shot 'volley'): Frederico Duarte crosses from the right by the
//            byline, the ball drops to Élie Youan in the box, side-on to the goal, and he volleys it first time
//            on the half-turn, hard and straight under the bar. The cross flies in slow motion; the green field
//            sits high on the meter (a very hard hit). Only the centre with that power scores: their keeper
//            stands at his near post (Youan's right: he saves it there), to the left the volley flies past the
//            far post, harder still it clips the bar, then over.
//   'malmo'  Di Blåe Malmö (a fictional Malmö of clubs.js HISTORIC_DATA), 7.03.1979, European Cup quarter-final,
//            85', 1:1. The old Reymonta of 1979 (scene/oldReymonta.js: world.setVenue('reymonta1979')), a winter
//            dusk with the floodlights on (weather 'dusk', daytime 'day'), the 1979 kits (clubs.js wislaRetroKit:
//            red / red / white, the number and the white star, no names). Open play (kind 'lob', shot 'volley'),
//            all of it down the LEFT: two passes and a dribble, each a timing QTE (lob.chain: the pass key while
//            the meter's marker is in the green window) - Nawałka out to Kapka on the left wing, Kapka on to
//            Motyka's run into the corner of their box, their keeper rushes out at him and Motyka takes it round
//            him (the feint: the same key) and crosses from the left - then Kazimierz Kmiecik's volley: their goal
//            is empty but for a defender back on the line in the middle, so only low into the bottom LEFT corner
//            with the ideal power scores, 2:1. A pass too early runs to one of theirs, too late and their man takes
//            it off him; the feint too early and the keeper gathers it, too late and he smothers it: full time.
//
// All (but 'malmo'): a clear night under the floodlights, Wisła attacking the goal on the RIGHT of the match camera
// (the 2nd half's ends: red attacks −X while MATCH_CAMERA_SIDE = −1, scene/camera.js).
//
// The verdict (the referee's whistle) after the free kick is taken:
//   goal for Wisła (any: header, volley, rebound, scramble, even an own goal) -> 2:1, done ('success');
//   the ball out of play (no corners / throw-ins / goal kicks any more)          -> full time ('out');
//   cleared out of the area around their box, or let run out of it              -> full time ('cleared');
//   their keeper holds it                                                        -> full time ('keeper');
//   they keep the ball                                                           -> full time ('lost');
//   a Wisła foul                                                                 -> full time ('foul');
//   nothing decided within ACTION_MAX_SEC                                        -> full time ('time').
// The free kick is taken OUTSIDE that area (halfway into the rival half), so the zone rule is only ARMED once
// the ball has been in the area (or a rival has touched it): the flight of the free kick itself never ends it.
// Before that only a ball played back towards our own half (BACK_DEPTH_EXTRA beyond the free kick) or
// a ball that never gets there (PRE_ARM_MAX_SEC) ends it. A foul by THEM goes on (a penalty / free kick for
// Wisła is still the same action).
//
// How it drives the engine (like trainingMode.js): main.js starts a real match (startMatch: the Wisła six with
// both heroes, the club's six), then _stage() sets the 2nd half's ends, the clock at 90:00 in added time
// (the engine's own whistle is held: an instance override of _whistleDue), 1:1, everybody on the free kick's
// spots, and hands the engine a 'free_kick_quick' with Ertlthaler as the named taker. The free kick plays as
// any quick free kick (aim with the stick, pass / lob / through keys); its lob is a cross into the box
// (sp.crossIn: the corner's in-swinger and the header-duel QTE, setPieces.js). The final whistle is the
// engine's own (_endHalf -> wind-down ceremony -> 'fulltime'); main.js keeps the HUD's full-time card away
// and shows this mode's result card instead. Offline only: nothing here crosses the network.
import { PITCH, BALL_RADIUS, MATCH_TIMINGS, MATE_DIFFICULTY } from './constants.js';
import { attackDir, oppGoalX, setSidesSwapped } from './sides.js';
import { computeKeeperSetPosition, resetGoalkeeperState, yawFromDir, settleGoalkeeperFall } from './ai.js';
import { resetBallAt, launchBall, predictBallCrossing, setBallTouch, GROUND_FRICTION, AIR_DRAG, GRAVITY } from './physics.js';
import { resetAerial } from './aerials.js';
import { clearLiveSetPiece } from './setPieces.js';
import { armFirstTimeShot } from './setPieceQte.js';

export const COMEBACK_TUNING = Object.freeze({
  HALF_SEC: 45 * 60, // a real half: the clock reads 90:00 at the end of the 2nd
  // the screen: scene/camera.js MATCH_CAMERA_SIDE (−1) -> screen-right = world −X, the near touchline = world −Z
  CAMERA_SIDE: -1,
  FK_DEPTH: PITCH.HALF_LENGTH / 2, // halfway between the halfway line and the goal line (15 m out)
  FK_TOUCH_INSET: 1.5, // in from the touchline (setPieces clamps a restart to 1.2)
  ZONE_DEPTH: PITCH.PENALTY_DEPTH + 5, // "the area around their box": 15.5 m out...
  ZONE_HALF_W: PITCH.PENALTY_HALF_WIDTH + 4.5, // ...and 14 m either side of the goal's axis
  ZONE_OUT_SEC: 0.25, // out of that area this long (not on its way back in) -> cleared
  ZONE_LOW_Y: 2.2, // a ball of ours still higher than this may yet drop back in
  HEADING_IN: 2.0, // m/s towards the box centre: still coming in
  BACK_DEPTH_EXTRA: 6, // played back this far beyond the free kick (towards our half): over
  PRE_ARM_MAX_SEC: 8, // the ball never got near the box within this: over
  ACTION_MAX_SEC: 14, // the whole action after the kick
  KEEPER_HOLD_SEC: 0.35, // their keeper holds it this long: over
  LOST_HOLD_SEC: 1.1, // an outfielder of theirs on the ball this long: over
  // the scenario card before the first go stays until START (its button, Enter / Space, the pad's A / Start)
  RETRY_SEC: 0.9, // "Jeszcze raz" before a retry
  RESULT_DELAY_FAIL: 1.6, // the whistle -> the result card
  RESULT_DELAY_WIN: 0.9,
  STORAGE_KEY: 'hwg-comebacks',
});

/** The passes of a 'lob' scenario's chain (Malmö 1979): a timing QTE each. */
export const CHAIN_TUNING = Object.freeze({
  QTE_SEC: 1.15, // real s: the meter's marker from one end to the other (then it is too late)
  WIN_A: 0.58, // the green window (share of the meter)...
  WIN_B: 0.82, // ...to here
  SLOW: 0.55, // game speed while the carrier waits for the press
  CARRY_SPEED: 4.6, // the carrier's run with the ball
  FAIL_SEC: 1.1, // game s from a bad pass to the whistle
  // the dribble step (kind 'dribble': Malmö's Motyka against their keeper rushing out)
  KEEPER_RUSH: 7, // their keeper off his line as the ball is played out to the corner of his box
  GAP_FAR: 4.2, // ...then closing the carrier down: this far off him when the meter opens...
  GAP_NEAR: 0.9, // ...this close at 0.9 of it (the green window: he is right on him)
  ROUND_SLOW: 0.75, // game speed while the carrier goes round the keeper
  ROUND_SPEED: 6.8,
  ROUND_MAX_SEC: 2.2, // game s: round him by then (the cross goes anyway)
  // the hurdle: the keeper lunges into his path and he leaps over him (comebackChainCam.js orbits it)
  LEAP_LUNGE: 1.4, // m ahead of him along his way round: where the keeper goes down
  LEAP_AT: 0.04, // game s into the way round: the take-off
  LEAP_SEC: 0.5, // game s in the air
  LEAP_H: 1.25, // m at the top
  LEAP_SLOW: 0.24, // game speed in the air
});
const CT = CHAIN_TUNING;

/** The 'lob' scenario (Wieczni): the heel pass, the slow motion, the QTE and the scripted keeper. */
export const LOB_TUNING = Object.freeze({
  M_PER_UNIT: 11 / (PITCH.HALF_LENGTH - PITCH.PENALTY_SPOT_X), // the radar's metres: the penalty spot = 11 m
  SETUP_SEC: 0.45, // game s: Mikulec carries it, Jeremy sprints in (the QTE is already open)
  PASS_SEC: 0.62, // game s: the heel pass rolls to Jeremy's foot
  SLOW: 0.4, // game speed while the heel pass rolls (the QTE)
  WAIT_SLOW: 0.15, // the ball at his foot and no shot yet: time slows right down...
  WAIT_MAX: 0.45, // ...for this long (real s), then he is too late
  CLEARED_SEC: 1.0, // s after the man on the line has cleared it (Malmö): the whistle
  // (the shot goes only once the ball is at his foot, TERAZ!: let go during the heel pass = too early, a scuff)
  EASE: 14, // 1/s: how fast the game speed follows its target
  FLIGHT_SLOW: 0.5, // the strike: slow for FLIGHT_SLOW_SEC real s, then full speed
  FLIGHT_SLOW_SEC: 0.3,
  CHARGE_SEC: 0.55, // real s from nothing to full power
  OVERHOLD_SEC: 0.22, // held at full power this long: it goes anyway
  // power bands (upper edges): short < weak < IDEAL < strong < over
  SHORT: 0.35,
  WEAK: 0.64, // the green field: 0.64..0.80 of the bar (held ~0.35..0.44 s)
  IDEAL: 0.8,
  STRONG: 0.94,
  KEEPER_PLANE: 6.8, // their keeper holds this line (game units out) while the shot flies
  DIR_DEAD: 0.35, // the stick's left / right past this: a side, else the centre
  RESOLVE_MAX: 3.6, // game s of flight: the shot is settled whatever happens
  LATE_HOLD: 0.7, // game s after "too late" before the whistle
});
const LT = LOB_TUNING;

const T = COMEBACK_TUNING;

/**
 * A driven, bending shot from `from` (the striker) that crosses x = planeX at (z, y): horizontal pace h,
 * side-spin `curve` and dip `topSpin` as launchBall takes them. Aimed by probing physics' own flight model.
 */
function solveCurl(ball, from, planeX, z, y, h, curve, topSpin) {
  const y0 = Math.max(BALL_RADIUS, ball.pos.y);
  const dist = Math.hypot(planeX - from.x, z - from.z) || 1;
  const T0 = dist / h;
  let aimZ = z;
  let vy = (y - y0) / T0 - 0.5 * GRAVITY * T0;
  let best = null;
  for (let i = 0; i < 40; i++) {
    const ang = Math.atan2(aimZ - from.z, planeX - from.x);
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const probe = {
      pos: { x: from.x + dx * 0.85, y: y0, z: from.z + dz * 0.85 },
      vel: { x: dx * h, y: vy, z: dz * h },
      curve,
      topSpin,
    };
    best = { vx: dx * h, vy, vz: dz * h };
    const c = predictBallCrossing(probe, planeX, 5);
    if (!c) {
      vy += 1;
      continue;
    }
    const ez = z - c.z;
    const ey = y - c.y;
    if (Math.abs(ez) < 0.01 && Math.abs(ey) < 0.01) break;
    aimZ += ez * 0.9;
    vy += (ey / Math.max(0.3, c.t)) * 0.9;
  }
  return best;
}

/**
 * solveCurl towards any point on the ground plan: the same flight model in a frame turned so `from` -> `to`
 * runs along +x (the drag and the side-spin do not care which way the pitch lies). A cross that flies across
 * the pitch (along the goal line) is badly aimed through an x-plane: a hair of difference in where the crosser
 * stands (the frame rate) swung it from a bounce short of the volley to a ball 40 m up.
 * Returns the world velocity and, from the probe, the flight time to `to`.
 */
function solveCurlTo(ball, from, to, y, h, curve, topSpin) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dz) || 1;
  const ux = dx / dist;
  const uz = dz / dist;
  // the turned frame: from at the origin, to at (dist, 0)
  const local = { pos: { x: 0, y: ball.pos.y, z: 0 } };
  const v = solveCurl(local, { x: 0, z: 0 }, dist, 0, y, h, curve, topSpin);
  const probe = { pos: { x: 0.85 * Math.sign(v.vx || 1) * (Math.abs(v.vx) / (Math.hypot(v.vx, v.vz) || 1)), y: Math.max(BALL_RADIUS, ball.pos.y), z: 0.85 * (v.vz / (Math.hypot(v.vx, v.vz) || 1)) }, vel: { ...v, x: v.vx, y: v.vy, z: v.vz }, curve, topSpin };
  const c = predictBallCrossing(probe, dist, 5);
  return { vx: ux * v.vx - uz * v.vz, vy: v.vy, vz: uz * v.vx + ux * v.vz, t: c ? c.t : null };
}
const HL = PITCH.HALF_LENGTH;
const HW = PITCH.HALF_WIDTH;

// The Wisła six (engine slot order GK, DEF, DEF, MID, MID, FWD; roster.json slugs). Both heroes play in both.
const WISLA_SIX = ['lubik', 'uryga', 'krzyzanowski', 'duda', 'ertlthaler', 'rodado'];

// Wisła 1979 (Malmö): built here, not from roster.json. The men of that night by their own names (RSSSF, Wisła
// in European competition: the 2:1 first leg of the European Cup quarter-final, 7 March 1979), six of the eleven in
// the engine's slots: Gonet in goal, Maculewicz and Motyka at the back, Nawałka (who scored the 1:1) and Kapka in
// midfield, Kmiecik (the 2:1) up front. main.js gives them the 1979 kit (clubs.js wislaRetroKit) and a crest for a
// portrait.
const P79 = (slug, pos, num, first, last, look, stats) =>
  Object.freeze({
    idx: 960 + Number(num),
    pos,
    num: String(num),
    display: `${first[0]}. ${last}`,
    firstName: first,
    surname: last.toUpperCase(),
    slug,
    texKey: `w79_${slug}`,
    skin: 'light_nougat',
    skinHex: '#F2C89E',
    browStyle: 'straight',
    expr: 'confident_neutral',
    beard: 'none',
    ...look,
    isGK: pos === 'Bramkarze',
    stats: Object.freeze(stats),
    ovr: Math.round((stats.pac + stats.sho + stats.pas + stats.def) / 4),
    era: 1979,
  });
const WISLA_1979 = Object.freeze([
  P79('w79-gonet', 'Bramkarze', 1, 'Stanisław', 'Gonet', { hairStyle: 'parted_wavy', hairHex: '#4B3524', browHex: '#3a2819' }, { pac: 60, sho: 50, pas: 64, def: 60, gk: 80 }),
  P79('w79-maculewicz', 'Obrońcy', 4, 'Henryk', 'Maculewicz', { hairStyle: 'short_side_slick', hairHex: '#362216', browHex: '#2a190f', beard: 'mustache_thin', beardHex: '#2e1c11' }, { pac: 72, sho: 58, pas: 70, def: 82, gk: 60 }),
  P79('w79-motyka', 'Obrońcy', 2, 'Marek', 'Motyka', { hairStyle: 'seventies_long', hairHex: '#6A4E35', browHex: '#56402b' }, { pac: 82, sho: 62, pas: 76, def: 78, gk: 60 }),
  P79('w79-nawalka', 'Pomocnicy', 6, 'Adam', 'Nawałka', { hairStyle: 'parted_wavy', hairHex: '#241710', browHex: '#1b110b' }, { pac: 78, sho: 74, pas: 84, def: 70, gk: 60 }),
  P79('w79-kapka', 'Pomocnicy', 8, 'Zdzisław', 'Kapka', { hairStyle: 'slicked_back_long', hairHex: '#4B3524', browHex: '#3a2819', beard: 'mustache_thin', beardHex: '#3f2c1d' }, { pac: 80, sho: 72, pas: 82, def: 66, gk: 60 }),
  // Kazimierz Kmiecik as the LEGENDA has him (scene/legendLook.js LEGEND_LOOK, game/legendPaths.js LEGEND: 10)
  P79('kmiecik', 'Napastnicy', 10, 'Kazimierz', 'Kmiecik', { hairStyle: 'seventies_long', hairHex: '#5b3a21', browHex: '#4a2e19' }, { pac: 84, sho: 90, pas: 74, def: 50, gk: 60 }),
]);

// Wisła 1979 on the snow (Pasy, 14 January 1979, the Herbowa Tarcza Krakowa, 5:0 - historiawisly.pl): six of that
// day's eleven in the engine's slots - Gonet in goal, Maculewicz (the 4:0) and Budka at the back, Lipka (the 1:0
// from 20 m) and Kapka (the 2:0 from the spot, his 500th match for Wisła) in midfield, Kmiecik (the 3:0 and the
// 5:0) up front. The four who also played Malmö are the same men (WISLA_1979); main.js gives them the kit of the
// day (clubs.js wislaRetroKit(gk, 1979, crest, 'winter'): the red shirt over white shorts).
export const WISLA_1979_WINTER = Object.freeze([
  WISLA_1979[0], // Gonet
  WISLA_1979[1], // Maculewicz
  P79('w79-budka', 'Obrońcy', 3, 'Krzysztof', 'Budka', { hairStyle: 'parted_wavy', hairHex: '#5a3f2a', browHex: '#46311f', beard: 'mustache_thin', beardHex: '#4a3322' }, { pac: 74, sho: 56, pas: 68, def: 80, gk: 60 }),
  P79('w79-lipka', 'Pomocnicy', 7, 'Leszek', 'Lipka', { hairStyle: 'seventies_long', hairHex: '#2e1d12', browHex: '#24170e' }, { pac: 80, sho: 80, pas: 78, def: 64, gk: 60 }),
  WISLA_1979[4], // Kapka
  WISLA_1979[5], // Kmiecik
]);

// Wisła 1932 (Pasy, 12 June 1932): the men of that afternoon by their own names (the club's history pages: the
// I liga's 7th round, 2:2 at the Stadion Wisły), six of the eleven in the engine's slots: Koźmin in goal,
// Szczepanik and Oleksik at the back, Kotlarczyk and Balcer (who scored that day), Reyman the captain up front.
// main.js gives them the 1932 kit (clubs.js wislaRetroKit(gk, 1932): no numbers on the shirts yet).
const prewarPlayer = (base, prefix) => (slug, pos, num, first, last, look, stats, extra = {}) =>
  Object.freeze({
    idx: base + Number(num),
    pos,
    num: String(num),
    display: `${first[0]}. ${last}`,
    firstName: first,
    surname: last.toUpperCase(),
    slug,
    texKey: `${prefix}_${slug}`,
    skin: 'light_nougat',
    skinHex: '#F2C89E',
    browStyle: 'straight',
    expr: 'confident_neutral',
    beard: 'none',
    ...look,
    isGK: pos === 'Bramkarze',
    stats: Object.freeze(stats),
    ovr: Math.round((stats.pac + stats.sho + stats.pas + stats.def) / 4),
    era: 1932,
    ...extra,
  });
const P32 = prewarPlayer(930, 'w32');
export const WISLA_1932 = Object.freeze([
  P32('w32-kozmin', 'Bramkarze', 1, 'Maksymilian', 'Koźmin', { hairStyle: 'short_side_slick', hairHex: '#362216', browHex: '#2a190f' }, { pac: 58, sho: 48, pas: 60, def: 58, gk: 78 }),
  P32('w32-szczepanik', 'Obrońcy', 2, 'Stanisław', 'Szczepanik', { hairStyle: 'high_part_swept', hairHex: '#4B3524', browHex: '#3a2819' }, { pac: 70, sho: 56, pas: 66, def: 80, gk: 60 }),
  P32('w32-oleksik', 'Obrońcy', 3, 'Eugeniusz', 'Oleksik', { hairStyle: 'parted_wavy', hairHex: '#241710', browHex: '#1b110b', beard: 'mustache_thin', beardHex: '#1f140d' }, { pac: 68, sho: 54, pas: 64, def: 81, gk: 60 }),
  P32('w32-kotlarczyk', 'Pomocnicy', 5, 'Józef', 'Kotlarczyk', { hairStyle: 'side_part_swept', hairHex: '#362216', browHex: '#2a190f' }, { pac: 74, sho: 68, pas: 82, def: 74, gk: 60 }),
  P32('w32-balcer', 'Pomocnicy', 11, 'Mieczysław', 'Balcer', { hairStyle: 'short_side_slick', hairHex: '#664B34', browHex: '#4f3a28' }, { pac: 80, sho: 76, pas: 76, def: 62, gk: 60 }),
  P32('w32-reyman', 'Napastnicy', 9, 'Henryk', 'Reyman', { hairStyle: 'side_part_swept', hairHex: '#241710', browHex: '#1b110b' }, { pac: 99, sho: 99, pas: 99, def: 99, gk: 60 }, { legendary: true }), // LEGENDA: the best at everything (traits.js LEGEND_TUNING)
]);

// 24 May 1936, 30th anniversary. Starting XI in 2–3–5 order, before the substitutions.
// https://www.tswisla.pl/z-kart-historii-wisla-lepsza-od-chelsea/
// https://www.historiawisly.pl/wiki/index.php?title=1936.05.24_Wis%C5%82a_Krak%C3%B3w_-_Chelsea_Londyn_1:0
export const WISLA_1936_XI = Object.freeze([
  'Edward Madejski',
  'Władysław Szumilas', 'Alojzy Sitko',
  'Józef Kotlarczyk', 'Jan Kotlarczyk', 'Mieczysław Jezierski',
  'Bolesław Habowski', 'Henryk Kopeć', 'Władysław Szewczyk', 'Artur Woźniak', 'Antoni Łyko',
]);
const player36 = prewarPlayer(945, 'w36');
const P36 = (n, slug, pos, hairStyle, hairHex, stats) => {
  const [first, last] = WISLA_1936_XI[n - 1].split(' ');
  return player36(`w36-${slug}`, pos, n, first, last, { hairStyle, hairHex, browHex: hairHex }, stats);
};
export const WISLA_1936 = Object.freeze([
  P36(1, 'madejski', 'Bramkarze', 'short_side_slick', '#422818', { pac: 63, sho: 48, pas: 71, def: 66, gk: 92 }),
  P36(3, 'sitko', 'Obrońcy', 'high_part_swept', '#251b16', { pac: 79, sho: 58, pas: 73, def: 89, gk: 60 }),
  P36(2, 'szumilas', 'Obrońcy', 'parted_wavy', '#352119', { pac: 74, sho: 55, pas: 69, def: 82, gk: 60 }),
  // The left winger takes MID_L in the game's 2–2–1.
  P36(11, 'lyko', 'Pomocnicy', 'short_side_slick', '#523b28', { pac: 94, sho: 88, pas: 86, def: 61, gk: 60 }),
  P36(5, 'kotlarczyk', 'Pomocnicy', 'side_part_swept', '#362216', { pac: 78, sho: 72, pas: 89, def: 85, gk: 60 }),
  P36(10, 'wozniak', 'Napastnicy', 'parted_wavy', '#2b1d17', { pac: 84, sho: 91, pas: 79, def: 52, gk: 60 }),
]);

// Wisła 2000 (Real Saragossa, UEFA Cup 1st round, 2nd leg, 28 September 2000, 4:1 a.e.t., 4:3 on penalties):
// the men of that afternoon by their own names (historiawisly.pl), six of them in the engine's slots - four who
// took the penalties that day (Zając, Głowacki, Baszczyński, Frankowski), Kazimierz Moskal (the 3:1 in the 61st
// minute; in for Maciej Żurawski at the player's request, he takes Żurawski's first penalty) and Sarnat in goal, who
// saved Juanele's. Frankowski scored the 4:1 in the 88th minute. main.js gives them the kit of 2000 (clubs.js
// wislaRetroKit(gk, 2000): red with the white collar, white shorts and socks, FONIKA across the chest).
const P00 = (slug, pos, num, first, last, look, stats) =>
  Object.freeze({
    idx: 1000 + Number(num),
    pos,
    num: String(num),
    display: `${first[0]}. ${last}`,
    firstName: first,
    surname: last.toUpperCase(),
    slug: `w00-${slug}`,
    texKey: `w00_${slug}`,
    skin: 'light_nougat',
    skinHex: '#F2C89E',
    browStyle: 'straight',
    expr: 'confident_neutral',
    beard: 'none',
    ...look,
    isGK: pos === 'Bramkarze',
    stats: Object.freeze(stats),
    ovr: Math.round((stats.pac + stats.sho + stats.pas + stats.def) / 4),
    era: 2000,
  });
export const WISLA_2000 = Object.freeze([
  P00('sarnat', 'Bramkarze', 1, 'Artur', 'Sarnat', { hairStyle: 'short_crop', hairHex: '#3a2618', browHex: '#2e1d12' }, { pac: 62, sho: 50, pas: 66, def: 62, gk: 84 }),
  P00('baszczynski', 'Obrońcy', 4, 'Marcin', 'Baszczyński', { hairStyle: 'short_side_slick', hairHex: '#2a1b12', browHex: '#21150e' }, { pac: 80, sho: 66, pas: 76, def: 82, gk: 60 }),
  P00('glowacki', 'Obrońcy', 6, 'Arkadiusz', 'Głowacki', { hairStyle: 'short_textured_crop', hairHex: '#4b3524', browHex: '#3a2819' }, { pac: 74, sho: 62, pas: 70, def: 86, gk: 60 }),
  P00('zajac', 'Pomocnicy', 15, 'Marek', 'Zając', { hairStyle: 'short_quiff', hairHex: '#362216', browHex: '#2a190f' }, { pac: 78, sho: 74, pas: 82, def: 72, gk: 60 }),
  P00('moskal', 'Pomocnicy', 7, 'Kazimierz', 'Moskal', { hairStyle: 'short_side_slick', hairHex: '#3a2618', browHex: '#2e1d12' }, { pac: 74, sho: 78, pas: 82, def: 78, gk: 60 }),
  P00('frankowski', 'Napastnicy', 21, 'Tomasz', 'Frankowski', { hairStyle: 'receding_short_buzz', hairHex: '#2c1b12', browHex: '#21150e' }, { pac: 84, sho: 92, pas: 74, def: 48, gk: 60 }),
]);

// ...and the one of that afternoon's scorers who is not among the six (historiawisly.pl: Kelechi Iheanacho the 1:1
// in the 51st minute): only the opening film shows him (saragossaFilm2000.js)
export const WISLA_2000_SCORERS = Object.freeze([
  P00('iheanacho', 'Napastnicy', 19, 'Kelechi', 'Iheanacho', { skin: 'deep_brown', skinHex: '#6A3F28', hairStyle: 'short_crop', hairHex: '#1a1410', browHex: '#140f0c' }, { pac: 86, sho: 80, pas: 70, def: 48, gk: 60 }),
]);

// Wisła 2003 (Biancocelesti Rzym = Lazio, UEFA Cup 4th round, 2nd leg, 5 March 2003, 18:00, 1:2; 3:3 in Rome): the
// men of that frozen night by their own names (the same eleven as in Rome, laziostories.com), six of them in the
// engine's slots: Angelo Hugues in goal, Baszczyński and Głowacki at the back, Kamil Kosowski on the left, Maciej
// Żurawski and Marcin Kuźba up front (Kuźba's 1:0 in the 4th minute, through from Kalu Uche). The shirt numbers are
// the game's own (not from a protocol). main.js gives them the kit of 2000 (clubs.js wislaRetroKit(gk, 2000)).
const P03 = (slug, pos, num, first, last, look, stats) =>
  Object.freeze({ ...P00(slug, pos, num, first, last, look, stats), idx: 3000 + Number(num), slug: `w03-${slug}`, texKey: `w03_${slug}` });
export const WISLA_2003 = Object.freeze([
  P03('hugues', 'Bramkarze', 1, 'Angelo', 'Hugues', { hairStyle: 'receding_short_buzz', hairHex: '#2a1d15', browHex: '#22170f' }, { pac: 60, sho: 48, pas: 64, def: 62, gk: 85 }),
  P03('baszczynski', 'Obrońcy', 4, 'Marcin', 'Baszczyński', { hairStyle: 'short_side_slick', hairHex: '#2a1b12', browHex: '#21150e' }, { pac: 80, sho: 66, pas: 76, def: 83, gk: 60 }),
  P03('glowacki', 'Obrońcy', 6, 'Arkadiusz', 'Głowacki', { hairStyle: 'short_textured_crop', hairHex: '#4b3524', browHex: '#3a2819' }, { pac: 75, sho: 62, pas: 70, def: 87, gk: 60 }),
  P03('kosowski', 'Pomocnicy', 10, 'Kamil', 'Kosowski', { hairStyle: 'short_crop', hairHex: '#b08a55', browHex: '#8a6a40' }, { pac: 88, sho: 76, pas: 85, def: 58, gk: 60 }),
  P03('zurawski', 'Napastnicy', 9, 'Maciej', 'Żurawski', { hairStyle: 'short_crop', hairHex: '#241710', browHex: '#1b110b' }, { pac: 89, sho: 88, pas: 79, def: 52, gk: 60 }),
  P03('kuzba', 'Napastnicy', 11, 'Marcin', 'Kuźba', { hairStyle: 'short_quiff', hairHex: '#2c1b12', browHex: '#21150e' }, { pac: 83, sho: 89, pas: 72, def: 50, gk: 60 }),
]);

/**
 * fkSide: +1 = the touchline further from the camera (top of the screen), −1 = nearer (bottom). Box spots
 * are given as depth d (metres out from their goal line) and n (metres across, + = the free kick's side).
 */
const SCENARIOS = [
  Object.freeze({
    id: 'rakow',
    clubId: 'medaliki', // Raków Częstochowa in the game's fictional league (clubs.js)
    date: '2026-10-24',
    dateLabel: '24.10.2026',
    season: '2026/2027',
    minute: '90+10',
    added: 10,
    fkSide: 1,
    taker: 'ertlthaler',
    hero: 'duda',
    heroRole: 'edge',
    aimAt: 'uryga',
    // Uryga wins the header and nods it down; it drops to Duda's foot on the penalty spot
    knockDownTo: 'duda',
    squad: WISLA_SIX,
    // the computer's level: on Normal their edge man smothers Duda before the knock-down drops (sim_comebacks.mjs)
    difficulty: 'easy',
    // + their defenders' and keeper's numbers: a timed header and shot score ~15% (was ~28%; sim_comebacks.mjs)
    rivalBoost: Object.freeze({ def: 13, gk: 13 }),
    weather: 'clear',
    daytime: 'night',
    // Wisła: who stands where (the taker is at the ball)
    attack: Object.freeze({
      uryga: { d: 5.4, n: 0.3 }, // between the posts, short of the penalty spot: the cross
      krzyzanowski: { d: 2.8, n: 5.6 }, // wide of the near post (out of the header's lane)
      rodado: { d: 2.6, n: -5.4 }, // wide of the far post: anything that runs across the six-yard box
      duda: { d: 11.0, n: -1.0 }, // the penalty spot, 11 m out: Uryga's knock-down drops to him
    }),
  }),
  Object.freeze({
    id: 'slask',
    clubId: 'krasnale', // Śląsk Wrocław = "Wojskowi Wrocław" in the game's fictional league (clubs.js)
    date: '2026-09-18',
    dateLabel: '18.09.2026',
    season: '2026/2027',
    minute: '90+3',
    added: 3,
    fkSide: -1,
    taker: 'ertlthaler',
    hero: 'uryga',
    heroRole: 'box',
    aimAt: 'uryga',
    squad: WISLA_SIX,
    difficulty: 'normal',
    rivalBoost: Object.freeze({ def: 7, gk: 7 }), // ~12% for a timed header (was ~23%)
    weather: 'clear',
    daytime: 'night',
    attack: Object.freeze({
      uryga: { d: 5.4, n: -0.3 }, // in the box, between the posts: the header
      krzyzanowski: { d: 9.2, n: -4.2 }, // the far side of the box: the knock-down
      rodado: { d: 2.6, n: -5.4 }, // wide of the far post: anything that runs across the six-yard box
      duda: { d: 12.6, n: 0.6 }, // the edge
    }),
  }),
  Object.freeze({
    id: 'wieczni',
    kind: 'lob', // open play: the heel pass and the lob QTE, no free kick
    clubId: 'wieczni', // Wieczysta Kraków = "Wieczni Kraków" in the game's fictional league (clubs.js)
    date: '2026-08-29',
    dateLabel: '29.08.2026',
    season: '2026/2027',
    minute: '79',
    added: 0,
    score: Object.freeze({ red: 1, blue: 0 }),
    passer: 'mikulec',
    hero: 'guillemenot',
    heroRole: 'lob',
    squad: Object.freeze(['lubik', 'mikulec', 'uryga', 'duda', 'ertlthaler', 'guillemenot']),
    difficulty: 'normal',
    weather: 'clear',
    daytime: 'night',
    // depth d (game units out from their goal line), n (across, + = Jeremy's LEFT as he shoots)
    lob: Object.freeze({
      red: Object.freeze({
        mikulec: [17.0, -1.4], // with the ball at the edge of the D, his back half to Jeremy
        guillemenot: [27.6, 2.6], // 30 m+ out, sprinting on to the heel pass
        uryga: [34, -3.6],
        duda: [24.5, -7.2],
        ertlthaler: [14.4, 6.8], // the wide run on the left
      }),
      carry: [15.6, -1.8], // Mikulec's last touch: the heel from here...
      meet: [20.6, -0.4], // ...to Jeremy's foot, 30 m out (20.6 game units)
      // theirs, outfield in slot order: on Mikulec's back, two in the box, one tracking Jeremy, one wide
      blue: Object.freeze([[14.9, -1.9], [11.2, 3.4], [10.6, -5.0], [21.8, 5.8], [24.8, -6.0]]),
      keeper: [7.0, -1.3], // high in his box, nearer his RIGHT-hand post (Jeremy's right)
    }),
  }),
  Object.freeze({
    id: 'koziolki',
    kind: 'lob', // open play: Duarte's cross and the volley QTE (the lob's machinery), no free kick
    shot: 'volley',
    clubId: 'koziolki', // Motor Lublin = "Koziołki Lublin" in the game's fictional league (clubs.js)
    date: '2026-11-28',
    dateLabel: '28.11.2026',
    season: '2026/2027',
    minute: '79',
    clockStartSec: 78 * 60 + 9, // the TV clock at the volley: 78:09
    added: 0,
    score: Object.freeze({ red: 0, blue: 0 }),
    passer: 'duarte',
    hero: 'youan',
    heroRole: 'volley',
    squad: Object.freeze(['lubik', 'uryga', 'duda', 'duarte', 'rodado', 'youan']),
    difficulty: 'normal',
    weather: 'clear',
    daytime: 'night', // a Saturday evening under the floodlights
    lob: Object.freeze({
      cross: Object.freeze({ y: 1.05, curve: -2.5 }), // in the air to Youan's volley height, curling away from goal
      setupSec: 0.5,
      carrySpeed: 5.5, // Duarte's run at the byline (Mikulec only walks it)
      passSec: 0.85, // game s: the cross's flight (a whipped cross: apex ~4 m)
      slow: 0.5,
      keeperPlane: 1.1, // their keeper on his line
      // the meter: a very hard hit (green 0.75..0.90 of the bar)
      bands: Object.freeze({ short: 0.4, weak: 0.75, ideal: 0.9, strong: 0.97 }),
      red: Object.freeze({
        duarte: [6.6, -10.8], // on the right wing, running at the byline
        youan: [12.6, 3.4], // just outside the box, left of the D: running in for the cross
        rodado: [5.4, -2.2], // the near-post run
        uryga: [17.5, -5.5],
        duda: [21, 4.5],
      }),
      runs: Object.freeze({ rodado: Object.freeze([3.0, -2.6, 5.5]) }), // in towards the near post
      trackerAt: Object.freeze([1.6, 2.0]), // Youan's marker at his back, a step short (off the volley's lanes)
      trackerAfter: Object.freeze([10.6, 6.4]), // ...turning away from the volley
      carry: [3.6, -11.6], // Duarte's last touch: the cross from here, by the byline...
      meet: [8.4, 1.4], // ...to Youan's volley in the box, ~12.5 m out, on the half-turn
      turnFrom: [9.4, -10], // side-on before the strike: facing the right touchline (the cross), back half to goal
      // theirs: on Duarte, two in the box, one tracking Youan (a step short), one on the near post
      blue: Object.freeze([[5.0, -9.6], [5.2, 6.4], [4.4, -3.6], [12.4, 5.4], [8.8, -5.0]]),
      keeper: [1.1, -1.4], // on his line at the near post (Youan's right)
    }),
  }),
  Object.freeze({
    id: 'malmo',
    kind: 'lob', // open play down the left: two QTE passes and the feint past the keeper (lob.chain), the cross, the volley
    shot: 'volley',
    clubId: 'malmo79', // Malmö FF = "Di Blåe Malmö" (clubs.js HISTORIC_DATA: not a league club)
    date: '1979-03-07',
    dateLabel: '07.03.1979',
    season: '1978/1979',
    competition: 'cup', // the European Cup's quarter-final, first leg
    minute: '85',
    clockStartSec: 84 * 60 + 26,
    added: 0,
    score: Object.freeze({ red: 1, blue: 1 }),
    passer: 'w79-motyka', // the cross
    hero: 'kmiecik',
    heroRole: 'volley',
    squad: Object.freeze(WISLA_1979.map((p) => p.slug)),
    redSquad: WISLA_1979, // (no roster.json players in 1979)
    era: 1979,
    venue: 'reymonta1979', // the old stadium (scene/oldReymonta.js)
    difficulty: 'normal',
    weather: 'dusk', // a March dusk under a low deck, the floodlights on
    film: true, // the opening film first (comebackFilm.js COMEBACK_FILMS.malmo): the bowl, the clock, the crowd, Kmiecik
    daytime: 'day',
    lob: Object.freeze({
      // down the left: by -> to (the receiver's spot 'at', his run's pace), the carrier's run; the last step is
      // Motyka's feint past their keeper (kind 'dribble': rushTo = the keeper off his line, round = the way
      // round him on the outside), then the cross (lob.cross) to Kmiecik
      chain: Object.freeze([
        Object.freeze({ by: 'w79-nawalka', carry: [26.8, 4.0], to: 'w79-kapka', at: [21.8, 13.6], run: 5.5, roll: 0.85 }),
        Object.freeze({ by: 'w79-kapka', carry: [19.6, 14.4], to: 'w79-motyka', at: [11.6, 10.2], run: 8.4, roll: 0.95 }),
        Object.freeze({ by: 'w79-motyka', kind: 'dribble', carry: [9.4, 8.6], rushTo: [6.0, 5.6], round: Object.freeze([[9.0, 10.9], [6.4, 10.6]]), to: 'kmiecik' }),
      ]),
      preRun: [14.8, 0.6], // Kmiecik drifts here while the passes go...
      heroRound: [12.0, 0.4], // ...and in towards the penalty spot as Motyka goes round the keeper
      cross: Object.freeze({ y: 1.05, curve: 2.5 }), // in the air to Kmiecik's volley height, curling away from goal
      keeperOut: true, // their keeper is down at the corner of his box: the goal is empty but for lob.liner
      // the volley's contact in deep slow motion (comebackChainCam.js: the close-up, then the cut to the goal)
      flightSlow: 0.2,
      flightSlowSec: 0.5,
      liner: Object.freeze([0.6, -1.0]), // their centre-back back on the goal line, in the middle (the right half of it)
      setupSec: 0,
      passSec: 0.85, // game s: the cross's flight
      slow: 0.5,
      keeperPlane: 1.1,
      // the meter: a firm volley (green 0.62..0.80 of the bar)
      bands: Object.freeze({ short: 0.36, weak: 0.62, ideal: 0.8, strong: 0.92 }),
      red: Object.freeze({
        'w79-nawalka': [28.6, 2.4], // on the ball past the halfway line
        'w79-kapka': [24.6, 11.0], // the left wing
        'w79-motyka': [27.5, 7.5], // about to go on the run into the box
        kmiecik: [18.6, -1.6], // the edge of the D, just right of centre
        'w79-maculewicz': [41, 3],
      }),
      // where the men who have passed go next (the chain is done with them)
      support: Object.freeze({ 'w79-nawalka': [19.5, 5.5], 'w79-kapka': [13.5, 13.0], 'w79-motyka': [6.6, 11.2] }),
      carry: [6.4, 10.6], // Motyka's cross from here (round the keeper)...
      meet: [8.6, -0.4], // ...to Kmiecik's volley, just short of the penalty spot
      turnFrom: [8.8, 11.5], // side-on before the strike: facing the cross from the left
      // theirs, outfield in slot order: on the ball, the centre-back who drops on to the line, the other one
      // (staying wide of the lanes), one on Kmiecik, the full-back on Kapka
      blue: Object.freeze([[26.0, 4.2], [6.6, -1.2], [5.6, -5.8], [13.0, -3.4], [21.5, 11.0]]),
      blueRoles: Object.freeze(['marker', 'liner', 'hold', 'tracker', 'wide']),
      trackerAt: Object.freeze([2.4, -2.4]), // Kmiecik's marker a step behind him, on his right
      trackerAfter: Object.freeze([12, -5.5]),
      keeper: [1.2, 1.6], // on his line: he comes out once the ball goes to the corner of his box
    }),
  }),
  // 1979, ZIMOWA MURAWA: no action to win, only the match itself - the winter derby for the Herbowa Tarcza Krakowa
  // (the 6th "Mecz Wyzwolenia") of 14 January 1979, 12:00, on the old Reymonta (oldReymonta.js) under snow: the
  // whole pitch white, the lines and the ball orange, patches of ice where the ball runs on and the snow where it
  // digs in and stops (game/winterPitch.js; main.js sets it up from `winter`). Pasy with names made up. That day
  // 5:0 (3:0 at half time): Lipka 8', Kapka 14' pen., Kmiecik 25', Maculewicz 63', Kmiecik 75'. Open from the start.
  Object.freeze({
    id: 'tarcza79',
    kind: 'match',
    clubId: 'pasy79', // "Pasy" (clubs.js HISTORIC_DATA: the names made up)
    date: '1979-01-14',
    dateLabel: '14.01.1979',
    season: '1978/1979',
    competition: 'friendly', // the Herbowa Tarcza Krakowa (a winter cup of the city's clubs)
    kickoff: '12:00',
    result: Object.freeze({ red: 5, blue: 0 }), // how it ended that day (3:0 at half time)
    minute: '0',
    score: Object.freeze({ red: 0, blue: 0 }),
    hero: 'kmiecik',
    squad: Object.freeze(WISLA_1979_WINTER.map((p) => p.slug)),
    redSquad: WISLA_1979_WINTER,
    kit: 'winter', // (clubs.js wislaRetroKit variant: white shorts)
    winter: true, // ZIMOWA MURAWA (winterPitch.js)
    era: 1979,
    venue: 'reymonta1979',
    difficulty: 'normal',
    weather: 'snow', // a grey January noon, a few flakes in the air
    daytime: 'day',
  }),
  // 1932: no action to win, only the match itself - the derby of 12 June 1932 (I liga, 7th round, 17:30;
  // that day 2:2), from the first minute on the timber ground of the club's park (scene/park1932.js). Open
  // from the start (main.js startComebackMatch), not counted among the comebacks won.
  Object.freeze({
    id: 'pasy32',
    kind: 'match',
    clubId: 'pasy32', // "Pasy" (clubs.js HISTORIC_DATA: the names made up)
    date: '1932-06-12',
    dateLabel: '12.06.1932',
    season: '1932',
    competition: 'league',
    round: 7,
    kickoff: '17:30',
    result: Object.freeze({ red: 2, blue: 2 }), // how it ended that day
    minute: '0',
    score: Object.freeze({ red: 0, blue: 0 }),
    hero: 'w32-reyman',
    captain: 'w32-reyman', // the armband (main.js startComebackMatch: captains)
    squad: Object.freeze(WISLA_1932.map((p) => p.slug)),
    redSquad: WISLA_1932,
    era: 1932,
    venue: 'park1932',
    difficulty: 'normal',
    weather: 'clear',
    daytime: 'day', // a June afternoon
  }),
  Object.freeze({
    id: 'blues36',
    kind: 'match',
    clubId: 'blues36',
    date: '1936-05-24',
    dateLabel: '24.05.1936',
    season: '1936',
    competition: 'friendly',
    kickoff: '17:30',
    result: Object.freeze({ red: 1, blue: 0 }),
    minute: '0',
    score: Object.freeze({ red: 0, blue: 0 }),
    hero: 'w36-lyko',
    captain: 'w36-kotlarczyk',
    // KARNY ŁYKI: the match's action (game/penaltyStart.js): 45:00, 0:0, Łyko's penalty (Woźniak brought down in
    // the box); scored, the match goes on to full time and only a win ticks the row. The whole match stays open.
    penaltyStart: Object.freeze({ taker: 'w36-lyko', victim: 'w36-wozniak' }),
    squad: Object.freeze(WISLA_1936.map((p) => p.slug)),
    redSquad: WISLA_1936,
    era: 1932, // the pre-war rules, kit and newsreel preset (retroEra.js)
    venue: 'park1936',
    difficulty: 'normal',
    weather: 'clear',
    daytime: 'day',
  }),
  // 2000: Wisła – Real Saragossa ("Królewscy Saragossa", the names made up), UEFA Cup 1st round, 2nd leg, 15:00
  // on the Reymonta of 2000 (reymonta1998.js: no floodlights yet, the stands far from full). 1:4 in Zaragoza; that
  // day 4:1 (Frankowski's 4:1 in the 88th minute), nothing in extra time, 4:3 on penalties.
  // OSTATNIA SZANSA: the match's action (game/lateStart.js): 88:00, 3:1, the ball in Sarnat's hands - a goal
  // (anybody's) before the whistle levels the tie at 5:5, extra time goes by without a goal and the penalties
  // decide (Wisła first, the takers of that day). Won, the whole match opens (locked until then).
  Object.freeze({
    id: 'saragossa',
    kind: 'match',
    clubId: 'saragossa00',
    date: '2000-09-28',
    dateLabel: '28.09.2000',
    season: '2000/2001',
    competition: 'uefa',
    kickoff: '15:00',
    result: Object.freeze({ red: 4, blue: 1 }), // a.e.t.; 4:3 on penalties
    pens: Object.freeze({ red: 4, blue: 3 }),
    firstLeg: Object.freeze({ red: 1, blue: 4 }), // (Wisła's score first: 1:4 in Zaragoza)
    minute: '0',
    score: Object.freeze({ red: 0, blue: 0 }),
    hero: 'w00-frankowski',
    lateStart: Object.freeze({
      minute: 88,
      score: Object.freeze({ red: 3, blue: 1 }),
      keeper: 'w00-sarnat',
      // the takers of that day, in their order (Wisła first; Głowacki 3:2, Sarnat saved Juanele's, ...); Moskal in
      // Żurawski's place
      takers: Object.freeze(['w00-moskal', 'w00-zajac', 'w00-glowacki', 'w00-baszczynski', 'w00-frankowski']),
    }),
    squad: Object.freeze(WISLA_2000.map((p) => p.slug)),
    redSquad: WISLA_2000,
    era: 2000, // the rules of the day (no VAR, no vanishing spray, no legends); today's broadcast picture
    venue: 'reymonta2000',
    difficulty: 'normal',
    weather: 'clear',
    daytime: 'day', // a sunny September afternoon
  }),
  // 2003, MROŹNA MURAWA: no action to win, only the match itself - Wisła – Lazio ("Biancocelesti Rzym", the names made
  // up), UEFA Cup 4th round (the last 16), 2nd leg, Wednesday 5 March 2003, 18:00, under the floodlights of the
  // Reymonta of 2003 (reymonta1998.js) on a pitch frozen hard (the tie had been put off from 27 February for it:
  // game/winterPitch.js FROST_SURFACE, weather.js setFrozenPitch). 3:3 in Rome, so any draw but 3:3 and up was
  // enough (away goals); that night 1:2 (Kuźba 4', then 1:1 at half time, 1:2 in the 55th minute) and Wisła went
  // out. The whole match counts both legs (main.js: shootout + firstLeg). Open from the start. The film before it
  // (lazioFilm2003.js): the frozen pitch, the giant WISŁA flag over the whole east stand, the walkout.
  Object.freeze({
    id: 'lazio03',
    kind: 'match',
    clubId: 'lazio03', // "Biancocelesti Rzym" (clubs.js HISTORIC_DATA: the names made up)
    date: '2003-03-05',
    dateLabel: '05.03.2003',
    season: '2002/2003',
    competition: 'uefa',
    kickoff: '18:00',
    result: Object.freeze({ red: 1, blue: 2 }), // how it ended that night (1:1 at half time)
    firstLeg: Object.freeze({ red: 3, blue: 3 }), // (Wisła's score first: 3:3 in Rome)
    minute: '0',
    score: Object.freeze({ red: 0, blue: 0 }),
    hero: 'w03-kuzba',
    squad: Object.freeze(WISLA_2003.map((p) => p.slug)),
    redSquad: WISLA_2003,
    frozen: true, // MROŹNA MURAWA (winterPitch.js FROST_SURFACE; main.js sets it up from `frozen`)
    era: 2000, // the rules of the day and Wisła's kit of the time (clubs.js wislaRetroKit), today's broadcast picture
    venue: 'reymonta2003', // (the floodlights stand from 2001)
    difficulty: 'normal',
    weather: 'clear', // a freezing clear night
    daytime: 'night',
  }),
  // 8 May 2026, promotion clinched at Reymonta. Both scorers are in our 2–2–1.
  Object.freeze({
    id: 'awans26',
    kind: 'match',
    clubId: 'boleslaw',
    date: '2026-05-08',
    dateLabel: '08.05.2026',
    season: '2025/2026',
    competition: 'league',
    kickoff: '21:00',
    result: Object.freeze({ red: 2, blue: 0 }),
    minute: '0',
    score: Object.freeze({ red: 0, blue: 0 }),
    squad: Object.freeze(['letkiewicz', 'giger', 'lelieveld', 'duda', 'bozic', 'duarte']),
    victoryFilm: 'awans26', // after a win: the scene after the promotion, drawn by the game (scene/awansFilm2026.js)
    shirt: 'liga1', // Wisła's 1. liga shirt of 2025/26 (Kappa, TEXOM, Socios Wisła; fortress/kitTextures.js), in every 1. liga match
    weather: 'clear',
    daytime: 'night',
  }),
];

/** The comebacks in the picker's order: from the oldest in the club's history to the newest. */
export const COMEBACK_SCENARIOS = Object.freeze([...SCENARIOS].sort((a, b) => a.date.localeCompare(b.date)));

/** POWROTY's two tabs (comebackHud.js): HISTORYCZNE (the club's history) and WSPÓŁCZESNE (this season's actions). */
export const COMEBACK_SEASON = '2026/2027';
export const COMEBACK_TABS = Object.freeze(['history', 'now']);
export function comebackTab(sc) {
  return sc?.season === COMEBACK_SEASON ? 'now' : 'history';
}

/** A whole match only (no action to win). */
export function isMatchOnly(sc) {
  return sc?.kind === 'match';
}

/** The comebacks with an action to win (the picker's count, "another comeback"). */
export const COMEBACK_ACTION_IDS = Object.freeze(COMEBACK_SCENARIOS.filter((s) => !isMatchOnly(s)).map((s) => s.id));

/** KARNY ŁYKI (1936): a whole match with an action of its own - the match from the penalty (game/penaltyStart.js). */
export function hasPenaltyStart(sc) {
  return Boolean(sc?.penaltyStart);
}

/** OSTATNIA SZANSA (2000): a whole match with an action of its own - its last minutes (game/lateStart.js); the whole
 * match opens once that is won. */
export function hasLateStart(sc) {
  return Boolean(sc?.lateStart);
}

/** A whole match that opens with an action of its own (1936: the penalty, 2000: the last minutes). */
export function hasLiveStart(sc) {
  return hasPenaltyStart(sc) || hasLateStart(sc);
}

/** Everything there is to win: the actions and the matches' own actions (the picker's and the menu's count). */
export const COMEBACK_WIN_IDS = Object.freeze(COMEBACK_SCENARIOS.filter((s) => !isMatchOnly(s) || hasLiveStart(s)).map((s) => s.id));

/** The whole match can be played: 1932 and 1936 always, the others once their action is won. */
export function wholeMatchOpen(sc, progress = {}) {
  if (!sc) return false;
  if (isMatchOnly(sc) && !hasLateStart(sc)) return true;
  return Boolean(progress?.[sc.id]?.done);
}

/** The score a scenario starts from (the free kicks: 1:1). */
export function comebackStartScore(sc) {
  return { red: sc?.score?.red ?? 1, blue: sc?.score?.blue ?? 1 };
}

export const COMEBACK_IDS = Object.freeze(COMEBACK_SCENARIOS.map((s) => s.id));

export function getComebackScenario(id) {
  return COMEBACK_SCENARIOS.find((s) => s.id === id) || null;
}

/** The next scenario (the result card's "next" button): round the list. */
export function otherComebackScenario(id) {
  const list = COMEBACK_SCENARIOS.filter((s) => !isMatchOnly(s));
  const i = list.findIndex((s) => s.id === id);
  return list[(i + 1) % list.length] || list[0];
}

/** The Wisła six of a scenario from roster.json (slot order); null when a player is missing. */
export function comebackRedSquad(roster, scenario) {
  if (scenario?.redSquad) return scenario.redSquad.map((p) => ({ ...p })); // (1979: built here)
  if (!Array.isArray(roster) || !scenario) return null;
  const bySlug = new Map(roster.map((p) => [String(p.slug || '').toLowerCase(), p]));
  const six = scenario.squad.map((slug) => bySlug.get(slug) || null);
  if (!six.every(Boolean)) return null;
  return scenario.shirt ? six.map((p) => ({ ...p, shirt: scenario.shirt })) : six;
}

/**
 * Their six for a scenario: the club's squad, its defenders' and keeper's numbers raised by the scenario's
 * rivalBoost (one notch harder than the computer's level alone; the other modes keep the club as it is).
 */
export function comebackRivalSquad(scenario, blueSquad) {
  const def = scenario?.rivalBoost?.def || 0;
  const gk = scenario?.rivalBoost?.gk || 0;
  if (!def && !gk) return blueSquad;
  return (blueSquad || []).map((p) =>
    p?.stats ? { ...p, stats: { ...p.stats, def: Math.min(99, (p.stats.def ?? 60) + def), gk: Math.min(99, (p.stats.gk ?? 60) + gk) } } : p
  );
}

/**
 * The rival of a comeback: the scenario's level as it was up to 0.141 (MATE_DIFFICULTY). The comebacks are set
 * puzzles balanced by their sims (sim_comebacks.mjs ...); the stronger 0.142 computer is for whole matches.
 */
export function comebackTuning(key) {
  return MATE_DIFFICULTY[key] || MATE_DIFFICULTY.normal;
}

/** engine.startMatch options of a scenario (main.js and the sim): the squads come from comebackRedSquad / clubs.js. */
export function comebackMatchOptions(scenario, redSquad, blueSquad) {
  return { redSquad, blueSquad: comebackRivalSquad(scenario, blueSquad), difficulty: comebackTuning(scenario?.difficulty), halfDurationSec: T.HALF_SEC, retro: scenario?.era ?? null };
}

/** Ends for the comeback: red attacks the goal on the right of the match camera. */
export function comebackSidesSwapped() {
  // unswapped, red attacks +X; screen-right is world x = CAMERA_SIDE
  return Math.sign(T.CAMERA_SIDE) !== 1;
}

/** World position of a scenario's free kick (for the current ends: call after the sides are set). */
export function comebackFreeKickSpot(scenario) {
  const a = attackDir('red');
  const gx = oppGoalX('red');
  // the camera stands at z = CAMERA_SIDE · ∞: the far touchline is at z = −CAMERA_SIDE · HW
  const farSign = -Math.sign(T.CAMERA_SIDE);
  return { x: gx - a * T.FK_DEPTH, z: scenario.fkSide * farSign * (HW - T.FK_TOUCH_INSET) };
}

/** Depth of a point from the goal red attacks (0 on the goal line, + into the pitch). */
export function depthFromGoal(x) {
  return (oppGoalX('red') - x) * attackDir('red');
}

/** In "the area around their box" (2D): ZONE_DEPTH out, ZONE_HALF_W across. */
export function inComebackZone(x, z) {
  const d = depthFromGoal(x);
  return d >= -0.5 && d <= T.ZONE_DEPTH && Math.abs(z) <= T.ZONE_HALF_W;
}

// ---------------------------------------------------------------------------------------------------------
// Local record: which comebacks are done (the cards' tick), how many tries, a hero's goal
// ---------------------------------------------------------------------------------------------------------
export function readComebackProgress() {
  const out = {};
  let raw = {};
  try {
    raw = JSON.parse(localStorage.getItem(T.STORAGE_KEY) || '{}') || {};
  } catch {
    raw = {};
  }
  for (const id of COMEBACK_IDS) {
    const r = raw?.[id] || {};
    out[id] = {
      done: Boolean(r.done),
      tries: Math.max(0, Math.floor(Number(r.tries) || 0)),
      wins: Math.max(0, Math.floor(Number(r.wins) || 0)),
      hero: Boolean(r.hero),
    };
  }
  return out;
}

function writeComebackProgress(progress) {
  try {
    localStorage.setItem(T.STORAGE_KEY, JSON.stringify(progress));
  } catch {
    /* private mode: the tick lives for this visit */
  }
}

/** One more go at a scenario played outside ComebackMode (KARNY ŁYKI). */
export function recordComebackTry(id) {
  const progress = readComebackProgress();
  if (!progress[id]) return progress;
  progress[id].tries += 1;
  writeComebackProgress(progress);
  return progress;
}

/** A scenario won outside ComebackMode (KARNY ŁYKI: the match won after the penalty); hero: the hero scored. */
export function recordComebackWin(id, { hero = false } = {}) {
  const progress = readComebackProgress();
  const p = progress[id];
  if (!p) return progress;
  p.done = true;
  p.wins += 1;
  if (hero) p.hero = true;
  writeComebackProgress(progress);
  return progress;
}

// POZIOM CAŁEGO MECZU: the picker's own level for the whole matches (1932, 1979, CAŁY MECZ after a won comeback),
// kept between visits; the actions themselves keep their fixed level (each scenario's own)
export const MATCH_LEVELS = Object.freeze(['easy', 'normal', 'hard']);
export const MATCH_LEVEL_KEY = 'hwg-comeback-level';

export function normMatchLevel(level) {
  return MATCH_LEVELS.includes(level) ? level : 'normal';
}

let memMatchLevel = null; // (private mode: storage refuses, the choice still holds for this visit)

export function readMatchLevel() {
  let stored = null;
  try {
    stored = localStorage.getItem(MATCH_LEVEL_KEY);
  } catch {
    stored = null;
  }
  return MATCH_LEVELS.includes(stored) ? stored : normMatchLevel(memMatchLevel);
}

export function writeMatchLevel(level) {
  const v = normMatchLevel(level);
  memMatchLevel = v;
  try {
    localStorage.setItem(MATCH_LEVEL_KEY, v);
  } catch {
    /* private mode: the level lives for this visit */
  }
  return v;
}

const HOOKS = ['onFullCharge', 'onSuperFreeKick', 'onAiSuperFreeKick', 'onSuperTackle'];

export class ComebackMode {
  /**
   * @param {object} opts
   * @param {import('./matchEngine.js').MatchEngine} opts.engine
   * @param {object} [opts.world] the scene (nets)
   * @param {object} [opts.hud] ui/comebackHud.js
   * @param {(res: object) => void} [opts.onResult] the whistle has gone and the card is due
   */
  constructor({ engine, world = null, hud = null, onResult = null } = {}) {
    this.engine = engine;
    this.world = world;
    this.hud = hud;
    this.onResult = onResult;
    this.progress = readComebackProgress();
    this.scenario = getComebackScenario(COMEBACK_ACTION_IDS[0]);
    this.active = false;
    this.state = 'off'; // 'intro' | 'play' | 'whistle' | 'done' | 'off'
    this.rep = null;
    this.lob = null; // the 'lob' scenario's sequence (_stageLob)
    this.result = null;
    this._hooks = null;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')) window.__comeback = this;
  }

  /** Engine started by main.js (startMatch with the scenario's squads + spawnMatchTeams). */
  start(scenarioId, { retry = false } = {}) {
    this.scenario = getComebackScenario(scenarioId) || getComebackScenario(COMEBACK_ACTION_IDS[0]);
    const e = this.engine;
    this.active = true;
    this.progress = readComebackProgress(); // (KARNY ŁYKI writes the record too: never put back an old copy)
    this.result = null;
    if (!this._hooks) {
      this._hooks = {};
      for (const k of HOOKS) {
        this._hooks[k] = e[k] ?? null;
        e[k] = null;
      }
    }
    // the referee's own end-of-half whistle waits for this mode's verdict (an instance override)
    e._whistleDue = () => false;
    // PRZYWILEJ KORZYŚCI: a foul here is a verdict ('foul' ends the go), so the referee always blows at once
    e.advantageEnabled = false;
    // the kickoff formalities first (as trainingMode / the sims do), then the scene is set
    for (let i = 0; i < 300 && e.phase !== 'playing'; i++) e.update(1 / 60);
    this._stage();
    this.state = 'intro';
    this.introT = 0;
    // while the card is up the pad's buttons work it (main.js handleUiNav), not the free kick
    e.input?.setInMatch?.(false);
    this.introSec = retry ? T.RETRY_SEC : Infinity;
    this.progress[this.scenario.id].tries += 1;
    writeComebackProgress(this.progress);
    // Malmö 1979: first the opening film (comebackFilm.js runs its camera on film.t and calls endFilm), then the card
    this.film = this.scenario.film && !retry ? { t: 0 } : null;
    if (this.film) this.hud?.showFilm?.(this.scenario);
    else this.hud?.showIntro?.(this.scenario, { retry, sec: this.introSec });
  }

  /** "Spróbuj jeszcze raz": a fresh match object, the same free kick. */
  restart(scenarioId = this.scenario.id) {
    const e = this.engine;
    const sc = getComebackScenario(scenarioId) || this.scenario;
    e.startMatch({ redSquad: e.redSquadData, blueSquad: e.blueSquadData, difficulty: comebackTuning(sc.difficulty), halfDurationSec: T.HALF_SEC });
    this.start(scenarioId, { retry: scenarioId === this.scenario.id });
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.state = 'off';
    this.film = null;
    const e = this.engine;
    if (this._hooks) {
      for (const k of HOOKS) if (e[k] == null) e[k] = this._hooks[k];
      this._hooks = null;
    }
    delete e._whistleDue; // the prototype's again
    e.advantageEnabled = true;
    for (const p of e.players || []) {
      p.scripted = false;
      p.knockHold = false;
    }
    if (this.lob && e.userControlLocks) e.userControlLocks.red = false;
    this.lob = null;
    this.hud?.hide?.();
  }

  /** Skip the scenario card (any key / tap / pad button); during the opening film: skip the film, to the card. */
  skipIntro() {
    if (this.state !== 'intro') return;
    if (this.film) this.endFilm();
    else this.introT = this.introSec;
  }

  /** The opening film is over (comebackFilm.js) or skipped: the scenario card, waiting for START. */
  endFilm() {
    if (!this.film) return;
    this.film = null;
    this.introT = 0;
    this.hud?.showIntro?.(this.scenario, { retry: false, sec: this.introSec });
  }

  /** The engine waits (0) while the scenario card is up and after the result card has opened. */
  get simScale() {
    if (!this.active) return 1;
    if (this.state === 'intro' || this.state === 'done') return 0;
    if (this.lob && this.state === 'play') return this.lob.scale;
    return 1;
  }

  /** The minifigs' time scale (main.js world.timeScale): the lob's slow motion. */
  get viewScale() {
    return this.active && this.lob && this.state === 'play' ? this.lob.scale : 1;
  }

  /** The lob's scripted part (until the shot is settled): the engine's controls are off. */
  get lobScripted() {
    return Boolean(this.active && this.lob && !this.lob.resolved);
  }

  /** The QTE is up (main.js: the touch buttons' labels). */
  get qteOn() {
    const ph = this.lob?.phase;
    return Boolean(this.active && this.lob && this.state === 'play' && (ph === 'chain' || ph === 'setup' || ph === 'pass' || ph === 'wait'));
  }

  /** The clock the stadium's boards show (the 'lob' scenario's 79th minute), or null for the engine's own. */
  get viewClockSec() {
    if (!this.active || this.scenario?.kind !== 'lob') return null;
    const m = parseInt(this.scenario.minute, 10) || 0;
    const s0 = this.scenario.clockStartSec ?? m * 60;
    return s0 + Math.min(59, Math.floor(this.lob?.clock || 0));
  }

  // ----------------------------------------------------------------------------------------------
  // Staging
  // ----------------------------------------------------------------------------------------------
  _bySlug(slug) {
    return this.engine.players.find((p) => String(p.data?.slug || '').toLowerCase() === slug) || null;
  }

  _place(p, x, z, faceX, faceZ) {
    if (!p) return;
    p.pos.x = x;
    p.pos.z = z;
    p.pos.y = 0;
    p.vel.x = 0;
    p.vel.z = 0;
    p.vel.y = 0;
    p.speed = 0;
    p.stamina = 0.82; // the 100th minute
    p.sprintExhausted = false;
    p.animState = 'idle';
    p.hasBall = false;
    p.isPassTarget = false;
    p.kickTimer = 0;
    p.kickWind = null;
    p.tackleTimer = 0;
    p.tackleCooldown = 0;
    p.stunTimer = 0;
    p.slipT = 0;
    p.diveTimer = 0;
    p.diveDir = 0;
    p.gkHoldTimer = 0;
    p.gkSaveCooldown = 0;
    p.passTurn = null;
    p.oneTwo = null;
    p.skillMove = null;
    p.ftAct = null;
    p.ftT = 0;
    p.scripted = false;
    resetAerial(p);
    if (p.isGK) resetGoalkeeperState(p);
    p.yaw = Math.atan2(faceX - x, faceZ - z);
  }

  /**
   * Everybody's spot for the free kick: Map id -> { x, z, label }, plus the ball spot, the taker's spot and
   * the aim (towards the scenario's target man). Pure geometry on the current ends.
   */
  layout() {
    const e = this.engine;
    const sc = this.scenario;
    const a = attackDir('red');
    const gx = oppGoalX('red');
    const ball = comebackFreeKickSpot(sc);
    const s = Math.sign(ball.z) || 1; // the free kick's side of the pitch (world z sign)
    const at = (d, n) => ({ x: gx - a * d, z: s * n });
    const spots = new Map();
    const reds = e.players.filter((p) => p.team === 'red');
    const blues = e.players.filter((p) => p.team === 'blue');
    // Wisła: the named men on their spots; anyone else (a squad change) holds the edge
    const attackers = [];
    for (const p of reds) {
      if (p.isGK) {
        const k = computeKeeperSetPosition(p, ball.x, ball.z);
        spots.set(p.id, { x: k.x, z: k.z, label: 'gk' });
        continue;
      }
      const slug = String(p.data?.slug || '').toLowerCase();
      if (slug === sc.taker) continue;
      const def = sc.attack[slug] || { d: 13.5, n: -3 + attackers.length * 2 };
      const role = slug === sc.aimAt ? 'target' : slug === sc.hero ? 'hero' : 'attack';
      const spot = { ...at(def.d, def.n), label: role, edge: def.d > PITCH.PENALTY_DEPTH };
      spots.set(p.id, spot);
      attackers.push(spot);
    }
    // theirs: the cross's target man marked goal-side (his header duel), the post runners marked from the ball's
    // side (shoulder to shoulder, not a wall in front of the goal), the edge man only half-watched (room for the
    // second ball), the fifth man on the near post, the keeper on his line
    const goal = { x: gx, z: 0 };
    const goalSide = (sp, gap) => {
      const dx = goal.x - sp.x;
      const dz = goal.z - sp.z;
      const l = Math.hypot(dx, dz) || 1;
      return { x: sp.x + (dx / l) * gap, z: sp.z + (dz / l) * gap * 0.6 + s * 0.35 };
    };
    // the box men are marked from the side the cross comes from: the marker goes for the ball (the header
    // duel's opponent), so nobody of theirs stands between the header and the goal but the keeper
    const ballSide = (sp, gap) => {
      const dx = ball.x - sp.x;
      const dz = ball.z - sp.z;
      const l = Math.hypot(dx, dz) || 1;
      return { x: sp.x + (dx / l) * gap, z: sp.z + (dz / l) * gap };
    };
    const want = [];
    for (const sp of attackers) {
      if (sp.edge) want.push({ ...goalSide(sp, 2.6), z: sp.z + s * 2.2 });
      else want.push(ballSide(sp, sp.label === 'target' ? 1.1 : 1.0));
    }
    // the fifth man guards the near post (as at a corner): out of the header's lane to the goal
    want.push(at(0.9, PITCH.GOAL_HALF_WIDTH - 0.35));
    const outfield = blues.filter((p) => !p.isGK);
    outfield.forEach((p, i) => {
      const w = want[i] || at(9 + i, -2 + i);
      spots.set(p.id, { x: w.x, z: w.z, label: 'mark' });
    });
    const gk = blues.find((p) => p.isGK);
    if (gk) {
      const k = computeKeeperSetPosition(gk, ball.x, ball.z);
      spots.set(gk.id, { x: k.x, z: k.z, label: 'gk' });
    }
    // the cross is aimed at the target man by default (a plain press of the lob key puts it in the box)
    const target = this._bySlug(sc.aimAt);
    const tSpot = target ? spots.get(target.id) : at(7, 0);
    const ax = tSpot.x - ball.x;
    const az = tSpot.z - ball.z;
    const al = Math.hypot(ax, az) || 1;
    const aim = { x: ax / al, z: az / al };
    const takerSpot = { x: ball.x - aim.x * 0.9, z: ball.z - aim.z * 0.9 };
    return { ball, aim, takerSpot, spots, side: s };
  }

  /** The 2nd half's ends, 90:00 in added time at 1:1, the free kick set up and settled. */
  _stage() {
    const e = this.engine;
    const sc = this.scenario;
    clearLiveSetPiece(e);
    this.world?.stadium?.repairNets?.();
    e.half = 2;
    e.sidesSwapped = comebackSidesSwapped();
    setSidesSwapped(e.sidesSwapped);
    e.clockSec = e._halfEndSec();
    e.stoppageSec = 0;
    e.score = comebackStartScore(sc);
    e.scorers = [];
    e.lastGoal = null;
    e.phase = 'playing';
    e.phaseTimer = 0;
    e.setPiece = null;
    e.setPieceLive = null;
    e.windDown = null;
    e.hitStopTimer = 0;
    e.paused = false;
    e.input?.setInMatch?.(true);
    e._resetShotCharge?.('red');
    e._resetShotCharge?.('blue');
    this.lob = null;
    if (e.userControlLocks) e.userControlLocks.red = false;
    if (sc.kind === 'lob') {
      this._stageLob();
      return;
    }

    const L = this.layout();
    const taker = this._bySlug(sc.taker);
    for (const p of e.players) {
      const sp = p === taker ? L.takerSpot : L.spots.get(p.id);
      if (sp) this._place(p, sp.x, sp.z, L.ball.x, L.ball.z);
    }
    if (taker) taker.yaw = Math.atan2(L.aim.x, L.aim.z);
    const b = e.ball;
    resetBallAt(b, L.ball.x, L.ball.z, BALL_RADIUS);
    b.ownerId = null;
    b.shotInFlight = false;
    b.shotTeam = null;
    b.lastShotTeam = null;
    b.lastShotPlayer = null;
    b.passTargetId = null;
    b.superShot = null;
    b.hyperShot = null;
    b.aerialShot = null;
    b.lastTouchTeam = 'red';

    // the foul that gave it: on the man nearest the spot, by theirs nearest him
    const near = (team, x, z) =>
      e.players.filter((p) => p.team === team && !p.isGK && p !== taker).sort((p, q) => Math.hypot(p.pos.x - x, p.pos.z - z) - Math.hypot(q.pos.x - x, q.pos.z - z))[0];
    const victim = near('red', L.ball.x, L.ball.z);
    const fouler = victim ? near('blue', victim.pos.x, victim.pos.z) : null;
    e._setupSetPiece({
      type: 'free_kick_quick',
      team: 'red',
      pos: { x: L.ball.x, z: L.ball.z },
      takerId: taker?.id || null,
      foul: { foulerId: fouler?.id || null, victimId: victim?.id || null },
    });
    const sp = e.setPiece;
    if (sp) {
      sp.crossIn = true; // its lob is a cross into the box (setPieces.js takeSetPiece)
      sp.spots = new Map(L.spots);
      sp.takerSpot = { ...L.takerSpot };
      sp.aim = { ...L.aim };
      sp.stage = 'placed';
      sp.elapsed = Math.max(sp.elapsed || 0, sp.outRoll || 0);
      if (sp.react?.clear) sp.react.clear();
      e.ball.pos.x = sp.restPos.x;
      e.ball.pos.z = sp.restPos.z;
      e.ball.pos.y = BALL_RADIUS;
      e.ball.vel.x = 0;
      e.ball.vel.y = 0;
      e.ball.vel.z = 0;
      if (taker) e._setControlled?.(taker.id, 'red');
    }
    this.layoutView = L;
    this.rep = {
      kicked: false,
      t: 0, // since the kick
      armed: false,
      outT: 0,
      keeperT: 0,
      lostT: 0,
      lastTouchTeam: 'red',
      redRestart: false, // a foul of theirs: our set piece, the same action
      pending: null, // a verdict met inside the engine step: whistled after it
      whistleT: 0,
      fkDepth: depthFromGoal(L.ball.x),
      // Raków: Duda waits on the penalty spot for Uryga's knock-down (_holdKnockMan)
      knockId: null,
      knockSpot: null,
      knocked: false,
    };
    const knock = sc.knockDownTo ? this._bySlug(sc.knockDownTo) : null;
    if (knock) {
      this.rep.knockId = knock.id;
      this.rep.knockSpot = { x: knock.pos.x, z: knock.pos.z };
    }
  }

  /**
   * Raków: from the kick until the header duel is decided Duda holds the penalty spot (the AI would drift him
   * out to the edge), so Uryga's knock-down drops to his foot 11 m out.
   */
  _holdKnockMan() {
    const rep = this.rep;
    if (!rep?.knockId) return;
    const e = this.engine;
    const p = e.players.find((q) => q.id === rep.knockId);
    if (!p) return;
    const q = e.spQte;
    const duelOn = q?.kind === 'header' && !q.done;
    const hold = this.state === 'play' && rep.kicked && !rep.knocked && (duelOn || (!q && rep.t < 2.5 && rep.lastTouchTeam === 'red'));
    if (!hold) {
      if (p.scripted && p.knockHold) {
        p.scripted = false;
        p.knockHold = false;
      }
      if (q?.kind === 'header' && q.done) rep.knocked = true;
      return;
    }
    p.scripted = true;
    p.knockHold = true;
    p.pos.x = rep.knockSpot.x;
    p.pos.z = rep.knockSpot.z;
    p.vel.x = 0;
    p.vel.z = 0;
    const b = e.ball;
    p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
  }

  // ----------------------------------------------------------------------------------------------
  // Per frame
  // ----------------------------------------------------------------------------------------------
  /** Before engine.update (dt = real seconds, 0 while paused). */
  preUpdate(dt) {
    if (!this.active) return;
    if (this.state === 'intro' && this.film) this.film.t += dt;
    else if (this.state === 'intro') {
      this.introT += dt;
      if (this.introT >= this.introSec) {
        this.state = 'play';
        this.engine.input?.setInMatch?.(true); // the free kick is the player's
        this.hud?.showPlay?.(this.scenario);
      }
    }
    if (this.lob && this.state === 'play') this._lobInput(dt);
  }

  /** After engine.update: the verdict, the whistle, the result card. */
  update(state, dt) {
    if (!this.active) return;
    const e = this.engine;
    // (the engine's stoppageSec keeps running: kickWind.js times every wind-up against clockSec + stoppageSec,
    // so a frozen clock would never release a shot. The whistle is ours (_whistleDue is off) and main.js
    // shows the scenario's "90+10'" instead of the engine's added seconds.)
    if (this.lob && this.state === 'play') this._stepLob(dt * this.lob.scale, dt);
    if (this.state === 'play') this._judge(state, dt);
    this._holdKnockMan();
    if (this.state === 'whistle') {
      this.rep.whistleT += dt;
      const wait = this.result?.success ? T.RESULT_DELAY_WIN : T.RESULT_DELAY_FAIL;
      if (this.rep.whistleT >= wait) {
        this.state = 'done';
        e.input?.setInMatch?.(false); // the pad's buttons work the card (main.js handleUiNav)
        this.onResult?.(this.result);
      }
    }
  }

  _judge(state, dt) {
    const e = this.engine;
    const rep = this.rep;
    if (!rep) return;
    if (rep.pending) {
      this._whistle(rep.pending);
      return;
    }
    if (e.phase === 'goal' || e.phase === 'fulltime' || e.phase === 'halftime') return;
    const b = e.ball;
    // the lob: nothing to judge until Jeremy has hit it (the sequence is scripted); too late: _stepLob whistles
    if (this.lob && !this.lob.struck) return;
    if (!rep.kicked) {
      if (e.phase === 'playing' && !e.setPiece) {
        rep.kicked = true;
        rep.t = 0;
      } else return;
    }
    // our own restart after a foul of theirs: the same action, wait for it to be taken
    if (e.phase === 'set_piece') {
      if (e.setPiece?.team === 'red' && rep.redRestart) return;
      this._whistle('out');
      return;
    }
    rep.t += dt;
    // Malmö: booted off the line - that was the chance (no scramble after it)
    if (this.lob?.cleared) {
      this.lob.clearT = (this.lob.clearT || 0) + dt;
      if (this.lob.clearT >= LT.CLEARED_SEC) return this._whistle('cleared');
    }
    const owner = b.ownerId ? e.players.find((p) => p.id === b.ownerId) : null;
    if (owner) rep.lastTouchTeam = owner.team;
    else if (b.lastTouchTeam) rep.lastTouchTeam = b.lastTouchTeam;
    const inZone = inComebackZone(b.pos.x, b.pos.z);
    if (inZone || rep.lastTouchTeam === 'blue') rep.armed = true;

    // their keeper has it
    if (owner && owner.team === 'blue' && owner.isGK) {
      rep.keeperT += dt;
      if (rep.keeperT >= T.KEEPER_HOLD_SEC) return this._whistle('keeper');
    } else rep.keeperT = 0;
    // one of theirs keeps it
    if (owner && owner.team === 'blue' && !owner.isGK) {
      rep.lostT += dt;
      if (rep.lostT >= T.LOST_HOLD_SEC) return this._whistle(this.lob?.cleared ? 'cleared' : 'lost');
    } else rep.lostT = 0;

    const depth = depthFromGoal(b.pos.x);
    if (!rep.armed) {
      // still on its way (the free kick is taken outside the area): only a ball played back, or one that
      // never gets there, ends it
      if (depth > rep.fkDepth + T.BACK_DEPTH_EXTRA) return this._whistle('cleared');
      if (rep.t >= T.PRE_ARM_MAX_SEC) return this._whistle('time');
    } else {
      const gx = oppGoalX('red');
      const tz = 0;
      const tx = gx - attackDir('red') * 8;
      const dx = tx - b.pos.x;
      const dz = tz - b.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      const towards = (b.vel.x * dx + b.vel.z * dz) / l;
      const ours = rep.lastTouchTeam === 'red';
      const mayDrop = ours && b.pos.y > T.ZONE_LOW_Y; // a cross of ours still up there may come back down in it
      // one of ours on the ball just outside it (a wide man, a lay-off to the edge): still the action
      const kept = owner?.team === 'red' && depth <= rep.fkDepth + T.BACK_DEPTH_EXTRA;
      if (!inZone && towards < T.HEADING_IN && !mayDrop && !kept) {
        rep.outT += dt;
        if (rep.outT >= T.ZONE_OUT_SEC) return this._whistle('cleared');
      } else rep.outT = 0;
    }
    if (rep.t >= T.ACTION_MAX_SEC) this._whistle('time');
  }

  /** Engine events (main.js passes every one while this mode runs). */
  handleEvent(evt) {
    if (!this.active || !evt) return;
    const rep = this.rep;
    switch (evt.type) {
      case 'set_piece_taken':
        if (rep && evt.team === 'red' && !rep.kicked) {
          rep.kicked = true;
          rep.t = 0;
        }
        if (rep) rep.redRestart = false;
        break;
      case 'header_duel_start': {
        // Raków: Uryga does not go for goal, he nods it down to Duda on the penalty spot (setPieceQte.js q.knockTo)
        const sc = this.scenario;
        const mate = sc?.knockDownTo ? this._bySlug(sc.knockDownTo) : null;
        if (mate && evt.attTeam === 'red' && this.engine.spQte?.kind === 'header') this.engine.spQte.knockTo = mate.id;
        break;
      }
      case 'header_duel': {
        // won it: the ball drops to Duda, who hits it first time (or volleys it, with the shoot key)
        const sc = this.scenario;
        const mate = sc?.knockDownTo ? this._bySlug(sc.knockDownTo) : null;
        if (this.rep) this.rep.knocked = true;
        if (mate?.knockHold) {
          mate.scripted = false;
          mate.knockHold = false;
        }
        if (mate && evt.winnerTeam === 'red' && evt.attTeam === 'red' && this.state === 'play') {
          if (!this.engine.isControlledId?.(mate.id)) this.engine._setControlled?.(mate.id, 'red');
          armFirstTimeShot(this.engine, mate, { human: true });
        }
        break;
      }
      case 'foul':
        if (this.state !== 'play' || !rep) break;
        if (evt.team === 'red') rep.pending = rep.pending || 'foul';
        else rep.redRestart = true; // their foul: a penalty / free kick for Wisła, the action goes on
        break;
      case 'corner':
      case 'goal_kick':
      case 'throw_in':
        if (this.state === 'play' && rep?.kicked) {
          // the shot: over the bar / pushed out by the keeper say so on the card
          const lk = this.lob?.plan?.kind;
          const lobWhy = this.lob?.cleared ? 'cleared' : (lk === 'over' || lk === 'wide') && !this.lob.hitBar ? lk : this.lob?.parried ? 'parried' : 'out';
          rep.pending = rep.pending || (this.lob ? lobWhy : 'out');
        }
        break;
      case 'post':
      case 'crossbar':
        if (this.lob?.struck && !this.lob.hitBar) {
          this.lob.hitBar = true;
          this.lob.resolveAt = Math.min(this.lob.resolveAt ?? 99, this.lob.flightT + 0.15);
        }
        break;
      case 'fulltime':
        if (this.state === 'play' || this.state === 'whistle') {
          if (!this.result) this.result = this._makeResult(rep?.pending || 'time');
          this.state = 'whistle';
          if (rep) rep.whistleT = 0;
        }
        break;
      default:
        break;
    }
  }

  /** The engine's goal (main.js handleGoal while this mode runs). */
  onGoal(goal) {
    if (!this.active || this.state !== 'play' || !this.rep) return;
    if (this.lob) this._lobResolve();
    if (goal?.team !== 'red') {
      this.rep.pending = null;
      this.result = this._makeResult('conceded');
      return; // the engine's goal phase ends in its own full-time whistle
    }
    this.result = this._makeResult('success', goal);
    const p = this.progress[this.scenario.id];
    p.done = true;
    p.wins += 1;
    if (this.result.heroGoal) p.hero = true;
    writeComebackProgress(this.progress);
  }

  /** The referee ends it: the engine's own final whistle (wind-down ceremony, 'fulltime' event). */
  _whistle(reason) {
    const e = this.engine;
    if (this.state !== 'play') return;
    this.result = this._makeResult(reason);
    if (this.rep) this.rep.pending = null;
    if (e.phase !== 'fulltime') {
      e.clockSec = e._halfEndSec();
      e._endHalf(); // level, no golden goal / shootout: full time
    }
    this.state = 'whistle';
    if (this.rep) this.rep.whistleT = 0;
  }

  _makeResult(reason, goal = null) {
    const sc = this.scenario;
    const success = reason === 'success';
    const scorer = goal?.player || null;
    const slug = String(scorer?.slug || '').toLowerCase();
    const own = Boolean(goal?.isOwnGoal);
    const s0 = comebackStartScore(sc);
    const lob = this.lob;
    return {
      scenario: sc.id,
      success,
      reason,
      score: { red: s0.red + (success ? 1 : 0), blue: s0.blue + (reason === 'conceded' ? 1 : 0) },
      // the lob: how it was hit (the card's hint) and the bar it hit on the way
      lob: lob?.plan ? { band: lob.plan.band, zone: lob.plan.zone, kind: lob.plan.kind, bar: Boolean(lob.hitBar), power: lob.plan.power } : null,
      scorer: success
        ? { name: scorer?.display || scorer?.surname || '', surname: scorer?.surname || '', num: scorer?.num ?? '', own, style: goal?.style || null }
        : null,
      heroGoal: success && !own && slug === sc.hero,
      hero: sc.hero,
      firstWin: success && (this.progress[sc.id]?.wins || 0) === 0,
      progress: this.progress,
    };
  }

  // ----------------------------------------------------------------------------------------------
  // The 'lob' scenario (Wieczni): Mikulec's heel in slow motion, the QTE, Jeremy's lob, the keeper
  // ----------------------------------------------------------------------------------------------
  /** World point of (d, n): d out from their goal line, n across (+ = Jeremy's LEFT as he shoots at it). */
  _lobAt(d, n) {
    const a = attackDir('red');
    // facing +X the left hand is at −Z: facing a·X it is at −a·Z
    return { x: oppGoalX('red') - a * d, z: -a * n };
  }

  _lobPlayer(id) {
    return id ? this.engine.players.find((p) => p.id === id) || null : null;
  }

  _stageLob() {
    const e = this.engine;
    const sc = this.scenario;
    const L = sc.lob;
    const gx = oppGoalX('red');
    const passer = this._bySlug(sc.passer);
    const hero = this._bySlug(sc.hero);
    // Malmö: the chain's first carrier starts on the ball; everybody in the chain moves on the chain's script
    const starter = L.chain ? this._bySlug(L.chain[0].by) || passer : passer;
    const chainSlugs = new Set((L.chain || []).flatMap((s) => [s.by, s.to]).filter((s) => s !== sc.hero));
    const roles = {};
    const home = {};
    let spare = 0;
    for (const p of e.players.filter((q) => q.team === 'red')) {
      if (p.isGK) {
        const s = this._lobAt(2 * PITCH.HALF_LENGTH - 1.4, 0);
        this._place(p, s.x, s.z, gx, 0);
        continue;
      }
      const slug = String(p.data?.slug || '').toLowerCase();
      let def = L.red[slug];
      if (!def) def = [24 + spare * 3, -3 + spare++ * 3];
      const s = this._lobAt(def[0], def[1]);
      this._place(p, s.x, s.z, gx, 0);
      home[p.id] = def;
      roles[p.id] = chainSlugs.has(slug) ? 'chain' : p === passer ? 'passer' : p === hero ? 'hero' : L.runs?.[slug] ? 'run' : slug === 'ertlthaler' ? 'runner' : 'jog';
    }
    const mik = starter ? { x: starter.pos.x, z: starter.pos.z } : { x: gx, z: 0 };
    const BLUE_ROLES = L.blueRoles || ['marker', 'box', 'box', 'tracker', 'wide'];
    e.players
      .filter((q) => q.team === 'blue' && !q.isGK)
      .forEach((p, i) => {
        const def = L.blue[i] || [12 + i, -4 + i * 2];
        const s = this._lobAt(def[0], def[1]);
        this._place(p, s.x, s.z, mik.x, mik.z);
        home[p.id] = def;
        roles[p.id] = BLUE_ROLES[i] || 'box';
      });
    const gk = e.players.find((q) => q.team === 'blue' && q.isGK);
    if (gk) {
      const s = this._lobAt(L.keeper[0], L.keeper[1]);
      this._place(gk, s.x, s.z, mik.x, mik.z);
      gk.gkPose = 'set';
    }
    // Mikulec on the ball, facing their goal (the heel goes back to Jeremy); Duarte running at the byline
    const b = e.ball;
    const a = attackDir('red');
    resetBallAt(b, mik.x + a * 0.7, mik.z, BALL_RADIUS);
    if (passer && L.cross) passer.yaw = yawFromDir(gx - passer.pos.x, 0, passer.yaw);
    b.ownerId = null;
    b.shotInFlight = false;
    b.shotTeam = null;
    b.lastShotTeam = null;
    b.lastShotPlayer = null;
    b.passTargetId = null;
    b.superShot = null;
    b.hyperShot = null;
    b.aerialShot = null;
    if (starter) {
      e._giveBallTo(starter);
      starter.stealImmuneTimer = 99;
    }
    for (const p of e.players) p.scripted = true;
    if (e.userControlLocks) e.userControlLocks.red = true; // the QTE reads the input itself
    if (hero) e._setControlled?.(hero.id, 'red');

    const M = this._lobAt(L.meet[0], L.meet[1]);
    const j0 = hero ? { x: hero.pos.x, z: hero.pos.z } : M;
    const rl = Math.hypot(M.x - j0.x, M.z - j0.z) || 1;
    const runDir = { x: (M.x - j0.x) / rl, z: (M.z - j0.z) / rl };
    this.lob = {
      // 'chain' (Malmö: the QTE passes) | 'setup' | 'pass' (the QTE, slow) | 'wait' (at his foot) | 'flight' | 'late'
      phase: L.chain ? 'chain' : 'setup',
      t: 0,
      clock: 0,
      scale: 1,
      // the man on the ball (the chain: whoever has it now; their marker follows him)
      passerId: (starter || passer)?.id || null,
      chain: L.chain ? { i: 0, sub: 'carry', t: 0, pm: 0, armed: false, prev: false, shown: false, grade: null, fail: null, failT: 0, thiefId: null, rollSec: 0, done: 0, leg: 0 } : null,
      // Malmö: their keeper out at the corner of his box (the dribble), a defender on the line (_lobLiner)
      keeperOut: Boolean(L.keeperOut),
      keeperBeaten: false, // gone down at Motyka's feet: he stays down until the shot is settled
      linerId: e.players.find((p) => roles[p.id] === 'liner')?.id || null,
      cleared: false, // the man on the line cleared it
      heroId: hero?.id || null,
      gkId: gk?.id || null,
      roles,
      home,
      carry: this._lobAt(L.carry[0], L.carry[1]),
      meet: M,
      foot: { x: M.x - runDir.x * 0.7, z: M.z - runDir.z * 0.7 },
      runDir,
      // the scenario's pace and meter (Wieczni: LOB_TUNING's)
      setupSec: L.setupSec ?? LT.SETUP_SEC,
      passSec: L.passSec ?? LT.PASS_SEC,
      slow: L.slow ?? LT.SLOW,
      bands: L.bands ? { ...L.bands } : { short: LT.SHORT, weak: LT.WEAK, ideal: LT.IDEAL, strong: LT.STRONG },
      keeperPlane: L.keeperPlane ?? LT.KEEPER_PLANE,
      volley: sc.shot === 'volley',
      // Koziołki: side-on to the goal until the strike (the half-turn volley), then turned to the shot
      turnFrom: L.turnFrom ? this._lobAt(L.turnFrom[0], L.turnFrom[1]) : null,
      turnYaw: null,
      hang: null, // the volley: the ball held at his volley height through the TERAZ! window
      // the QTE
      armed: false, // the shoot key let go once since the QTE opened
      holding: false,
      power: 0,
      overT: 0,
      locked: false,
      lockPower: 0,
      dir: 0, // −1 Jeremy's right .. +1 his left
      waitT: 0,
      // the shot
      struck: false,
      plan: null,
      flightT: 0,
      flightReal: 0,
      dived: false,
      hitBar: false,
      parried: false,
      qteShown: false,
      resolved: false,
      resolveAt: null,
      keeperHold: false,
      lateT: 0,
    };
    this.layoutView = null;
    this.rep = {
      kicked: false,
      t: 0,
      armed: false,
      outT: 0,
      keeperT: 0,
      lostT: 0,
      lastTouchTeam: 'red',
      redRestart: false,
      pending: null,
      whistleT: 0,
      fkDepth: L.meet[0],
      knockId: null,
      knockSpot: null,
      knocked: false,
    };
  }

  /** The QTE's input (real dt, before the engine step): the power (hold shoot, let go) and the direction. */
  _lobInput(dt) {
    const q = this.lob;
    // the game speed: slow while the heel pass rolls, all but still at his foot, a slow strike, then full
    let target = 1;
    if (q.phase === 'chain') {
      const c = q.chain;
      const air = c.sub === 'round' && c.leapK != null && c.leapK < 1;
      target = c.fail ? 1 : c.sub === 'carry' ? CT.SLOW : air ? CT.LEAP_SLOW : c.sub === 'round' ? CT.ROUND_SLOW : 1;
    }
    else if (q.phase === 'pass') target = q.slow;
    else if (q.phase === 'wait') target = LT.WAIT_SLOW;
    else if (q.phase === 'flight' && q.flightReal < (this.scenario.lob.flightSlowSec ?? LT.FLIGHT_SLOW_SEC)) target = this.scenario.lob.flightSlow ?? LT.FLIGHT_SLOW;
    if (!(dt > 0)) return; // paused: nothing moves, nothing is read (Esc would let go of the shoot key)
    q.scale += (target - q.scale) * Math.min(1, dt * LT.EASE);
    if (Math.abs(q.scale - target) < 0.004) q.scale = target;
    if (q.phase === 'flight') q.flightReal += dt;
    if (q.phase === 'chain') {
      this._chainInput(dt);
      return;
    }
    if (q.phase !== 'setup' && q.phase !== 'pass' && q.phase !== 'wait') return;
    if (!q.qteShown) {
      q.qteShown = true; // the panel opens with the play: the heel pass comes quickly
      this.hud?.showQte?.(this.qteView());
    }
    const inp = this.engine.input;
    const held = Boolean(inp?.isShootHeld?.());
    if (!q.armed) {
      if (!held) q.armed = true; // a key still down from the card: let go first
    } else if (!q.locked) {
      if (held) {
        if (!q.holding) {
          q.holding = true;
          q.power = 0;
          q.overT = 0;
        }
        q.power = Math.min(1, q.power + dt / LT.CHARGE_SEC);
        if (q.power >= 1) {
          q.overT += dt;
          if (q.overT >= LT.OVERHOLD_SEC) this._lobLock(1);
        }
      } else if (q.holding) this._lobLock(q.power);
    }
    const m = inp?.getMoveVector?.();
    if (m?.active && (m.magnitude ?? 1) > 0.3 && !q.struck) q.dir = this._lobIntent(m, inp);
    if (q.phase === 'wait') q.waitT += dt;
    this.hud?.updateQte?.(this.qteView());
  }

  /**
   * The stick / arrows as Jeremy's left (+1) .. right (−1): across the pitch as he faces the goal (on the TV
   * camera: up = left); along it (← / → on the TV camera) the screen's left / right count, so either works.
   */
  _lobIntent(m, inp) {
    const a = attackDir('red');
    const across = -a * m.z;
    if (Math.abs(across) >= 0.3) return Math.max(-1, Math.min(1, across / 0.7));
    const r = inp?.screenBasis?.right;
    if (r) return Math.max(-1, Math.min(1, -(m.x * r.x + m.z * r.z) / 0.7));
    return 0;
  }

  _lobLock(power) {
    const q = this.lob;
    q.locked = true;
    q.holding = false;
    q.lockPower = power;
    if (q.phase !== 'wait') q.early = true; // let go before the ball got to him: he snatches at it
    if (q.phase === 'wait') this._lobStrike();
  }

  /** What the HUD's QTE panel shows. */
  qteView() {
    const q = this.lob;
    if (!q) return null;
    const zone = q.dir > LT.DIR_DEAD ? 'left' : q.dir < -LT.DIR_DEAD ? 'right' : 'centre';
    return {
      phase: q.phase,
      power: q.locked ? q.lockPower : q.holding ? q.power : 0,
      holding: q.holding,
      locked: q.locked,
      armed: q.armed,
      dir: q.dir,
      zone,
      now: q.phase === 'wait',
      bands: { ...q.bands },
    };
  }

  /** After the engine step (game dt / real dt): the scripted men, the heel, the strike, the keeper. */
  _stepLob(simDt, realDt) {
    const q = this.lob;
    const e = this.engine;
    q.clock += simDt;
    // too late: the whistle comes whatever the engine does meanwhile (a tackle on him, a restart)
    if (q.phase === 'late') {
      q.lateT += simDt;
      if (q.lateT >= LT.LATE_HOLD) this._whistle('late');
      return;
    }
    if (e.phase !== 'playing') {
      if (q.struck && !q.resolved) this._lobResolve();
      return;
    }
    const passer = this._lobPlayer(q.passerId);
    const hero = this._lobPlayer(q.heroId);
    const gk = this._lobPlayer(q.gkId);
    const ball = e.ball;
    const goal = { x: oppGoalX('red'), z: 0 };
    q.t += simDt;
    if (!q.resolved) this._lobCast(simDt);
    if (q.keeperOut && gk && !q.resolved && q.phase !== 'chain') this._keeperDown(gk, simDt);
    if (q.phase === 'chain') {
      this._stepChain(simDt);
      return;
    }
    if (q.phase === 'setup') {
      if (passer) {
        passer.stealImmuneTimer = 99;
        this._moveTo(passer, q.carry.x, q.carry.z, this.scenario.lob.carrySpeed ?? 1.5, simDt, { face: q.volley ? null : { x: goal.x - passer.pos.x, z: goal.z - passer.pos.z } });
      }
      this._lobRun(hero, simDt, q.t);
      if (q.t >= q.setupSec) this._lobHeel(passer, hero);
    } else if (q.phase === 'pass') {
      this._lobRun(hero, simDt, q.setupSec + q.t);
      if (passer) this._moveTo(passer, passer.pos.x, passer.pos.z, 0, simDt, { face: { x: ball.pos.x - passer.pos.x, z: ball.pos.z - passer.pos.z } });
      if (q.t >= q.passSec) {
        // (a low frame rate steps past the drop: back along the flight by the overshoot, at any fps the same spot)
        const over = Math.min(simDt, q.t - q.passSec);
        q.phase = 'wait';
        q.t = 0;
        if (q.volley && over > 0) {
          ball.pos.x -= ball.vel.x * over;
          ball.pos.y -= ball.vel.y * over;
          ball.pos.z -= ball.vel.z * over;
        }
        // the volley: the cross comes down steeply (gravity), so it would touch the grass within the TERAZ!
        // window; it hangs at his volley height while time all but stops (let go on: it drops, _lobLate)
        if (q.volley) q.hang = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z, vx: ball.vel.x, vy: ball.vel.y, vz: ball.vel.z };
        if (q.locked) this._lobStrike();
      }
    } else if (q.phase === 'wait') {
      if (q.hang) {
        const H = q.hang;
        ball.pos.x = H.x;
        ball.pos.y = H.y;
        ball.pos.z = H.z;
        ball.vel.x = H.vx;
        ball.vel.y = H.vy;
        ball.vel.z = H.vz;
      }
      // right behind the ball, on his run
      if (hero) {
        hero.pos.x = ball.pos.x - q.runDir.x * 0.72;
        hero.pos.z = ball.pos.z - q.runDir.z * 0.72;
        hero.vel.x = q.runDir.x * 5;
        hero.vel.z = q.runDir.z * 5;
        hero.speed = 5;
        const f = q.turnFrom || goal;
        hero.yaw = yawFromDir(f.x - hero.pos.x, f.z - hero.pos.z, hero.yaw);
        if (!(hero.kickTimer > 0)) hero.animState = 'run';
      }
      if (q.waitT >= LT.WAIT_MAX && !q.holding && !q.locked) this._lobLate();
    } else if (q.phase === 'flight') {
      q.flightT += simDt;
      if (hero && q.turnYaw != null) {
        // the half-turn: round to the shot through the strike (~0.12 game s)
        const dy = Math.atan2(Math.sin(q.turnYaw - hero.yaw), Math.cos(q.turnYaw - hero.yaw));
        const st = 14 * simDt;
        if (Math.abs(dy) <= st) {
          hero.yaw = q.turnYaw;
          q.turnYaw = null;
        } else hero.yaw += Math.sign(dy) * st;
      }
      if (hero && !q.resolved) {
        if (hero.kickTimer > 0) hero.kickTimer = Math.max(0, hero.kickTimer - simDt);
        else this._moveTo(hero, hero.pos.x + attackDir('red') * 3, hero.pos.z, 3, simDt);
      }
      if (q.keeperOut) {
        const liner = this._lobPlayer(q.linerId);
        if (liner && !q.resolved) this._lobLiner(liner, simDt);
      } else if (gk && !q.resolved) this._lobKeeper(gk, simDt);
      else if (gk && q.keeperHold) {
        if (gk.diveTimer > 0 || gk.gkDownTimer > 0) settleGoalkeeperFall(gk, simDt);
        if (q.flightT >= (q.resolveAt ?? q.flightT) + 1.2) {
          gk.scripted = false;
          q.keeperHold = false;
        }
      }
      if (!q.resolved) {
        const behind = (ball.pos.x - goal.x) * attackDir('red');
        if (behind > 0.3 || q.flightT >= LT.RESOLVE_MAX || (q.resolveAt != null && q.flightT >= q.resolveAt)) this._lobResolve();
      }
    }
  }

  // ---- the chain (Malmö): the passes before the cut-back, a timing QTE each --------------------------
  /** What the HUD's pass meter shows. */
  passView() {
    const q = this.lob;
    const c = q?.chain;
    if (!c) return null;
    const steps = this.scenario.lob.chain;
    const s = steps[Math.min(c.i, steps.length - 1)];
    const name = (slug) => {
      const p = this._bySlug(slug);
      return p?.data?.surname || p?.data?.display || '';
    };
    const passes = steps.filter((x) => !x.kind && x.to !== this.scenario.hero).length;
    return { i: c.i, total: steps.length, passes, kind: s.kind || 'pass', pm: c.pm, winA: CT.WIN_A, winB: CT.WIN_B, armed: c.armed, from: name(s.by), to: name(s.to), last: c.i === steps.length - 1 };
  }

  /** Real dt: the meter runs while the carrier waits; the pass key's press grades it. */
  _chainInput(dt) {
    const q = this.lob;
    const c = q.chain;
    if (c.sub !== 'carry' || c.fail) return;
    const held = Boolean(this.engine.input?.isPassHeld?.());
    if (!c.shown) {
      c.shown = true;
      this.hud?.showPass?.(this.passView());
    }
    if (!c.armed) {
      if (!held) c.armed = true; // a key still down from before: let go first
      c.prev = held;
    }
    c.pm = Math.min(1, c.pm + dt / CT.QTE_SEC);
    const press = c.armed && held && !c.prev;
    c.prev = held;
    if (press) this._chainPass(c.pm < CT.WIN_A ? 'early' : c.pm <= CT.WIN_B ? 'good' : 'late');
    else if (c.pm >= 1) this._chainPass('late');
    this.hud?.updatePass?.(this.passView());
  }

  /** The nearest of their outfielders to (x, z). */
  _nearestBlue(x, z) {
    let best = null;
    let bd = Infinity;
    for (const p of this.engine.players) {
      if (p.team !== 'blue' || p.isGK) continue;
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** The press (or none in time): a good pass rolls to the next man; early it runs to theirs; late he loses it. */
  _chainPass(grade) {
    const e = this.engine;
    const q = this.lob;
    const c = q.chain;
    const L = this.scenario.lob;
    const step = L.chain[c.i];
    const by = this._bySlug(step.by);
    const hero = this._lobPlayer(q.heroId);
    const last = c.i === L.chain.length - 1;
    c.grade = grade;
    this.hud?.passResult?.({ grade, last, kind: step.kind || 'pass' });
    const ball = e.ball;
    if (!by) return;
    if (step.kind === 'dribble') return this._chainDribble(grade, step, by);
    if (grade === 'late') {
      // their man was on him: he takes it
      const thief = this._nearestBlue(by.pos.x, by.pos.z);
      c.fail = 'pass_late';
      c.failT = 0;
      if (thief) {
        const a = attackDir('red');
        thief.pos.x = by.pos.x + a * 0.85;
        thief.pos.z = by.pos.z;
        thief.yaw = yawFromDir(-a, 0, thief.yaw);
        by.hasBall = false;
        by.stealImmuneTimer = 0;
        e._giveBallTo(thief);
        thief.stealImmuneTimer = 99;
        thief.animState = 'tackle';
        c.thiefId = thief.id;
        e._emitEvent?.({ type: 'tackle', team: 'blue', playerId: thief.id, won: true, pos: { ...thief.pos } });
      }
      return;
    }
    // where the pass goes: the receiver's spot (the cut-back: Kmiecik's)
    const tgt = step.to === this.scenario.hero ? q.meet : this._lobAt(step.at[0], step.at[1]);
    if (grade === 'early') {
      // struck before he was set: it runs short, into the nearest of theirs
      const thief = this._nearestBlue((by.pos.x + tgt.x) / 2, (by.pos.z + tgt.z) / 2) || this._nearestBlue(tgt.x, tgt.z);
      c.fail = 'pass_early';
      c.failT = 0;
      c.thiefId = thief?.id || null;
      const to = thief ? { x: thief.pos.x, z: thief.pos.z } : tgt;
      this._chainKick(by, to, 0.75, thief?.id || null);
      return;
    }
    if (last) return this._chainFinal(by, hero);
    const rec = this._bySlug(step.to);
    this._chainKick(by, tgt, step.roll ?? 0.85, rec?.id || null);
    c.sub = 'roll';
    c.t = 0;
    c.rollSec = step.roll ?? 0.85;
    void ball;
  }

  /** The chain's last ball, to the hero (the cut-back / the cross): he attacks it from where he is now. */
  _chainFinal(by, hero) {
    const q = this.lob;
    if (hero) {
      const M = q.meet;
      const rl = Math.hypot(M.x - hero.pos.x, M.z - hero.pos.z) || 1;
      q.runDir = { x: (M.x - hero.pos.x) / rl, z: (M.z - hero.pos.z) / rl };
      q.foot = { x: M.x - q.runDir.x * 0.7, z: M.z - q.runDir.z * 0.7 };
    }
    q.chain.done = 1;
    if (by) by.pos.y = 0; // (landed)
    this.hud?.hidePass?.(true);
    this._lobHeel(by, hero);
  }

  /**
   * Malmö, the feint (the dribble step): their keeper has rushed out at Motyka. In time: he goes down at his
   * feet and Motyka takes it round him on the outside (sub 'round', then the cross); too early: the ball is
   * pushed on too far and the keeper gathers it; too late: the keeper smothers it at his feet.
   */
  _chainDribble(grade, step, by) {
    const e = this.engine;
    const q = this.lob;
    const c = q.chain;
    const gk = this._lobPlayer(q.gkId);
    const ball = e.ball;
    if (grade === 'good') {
      c.sub = 'round';
      c.t = 0;
      c.leg = 0;
      c.leapK = 0;
      if (gk) {
        // he goes down into Motyka's path round him: the hurdle goes over him
        const r0 = this._lobAt(step.round[0][0], step.round[0][1]);
        const dx = r0.x - by.pos.x;
        const dz = r0.z - by.pos.z;
        const l = Math.hypot(dx, dz) || 1;
        this._keeperSmother(gk, { x: by.pos.x + (dx / l) * CT.LEAP_LUNGE, z: by.pos.z + (dz / l) * CT.LEAP_LUNGE }, 7);
        q.keeperBeaten = true;
      }
      return;
    }
    c.thiefId = gk?.id || null;
    c.failT = 0;
    if (grade === 'early') {
      // pushed on too far, into the keeper's path: he gathers it
      c.fail = 'dribble_early';
      const r0 = this._lobAt(step.round[0][0], step.round[0][1]);
      const to = gk ? { x: (gk.pos.x + r0.x) / 2, z: (gk.pos.z + r0.z) / 2 } : r0;
      this._chainKick(by, to, 0.55, gk?.id || null);
      return;
    }
    // too late: he is on him, down at his feet, and has it
    c.fail = 'dribble_late';
    if (!gk) return;
    by.hasBall = false;
    by.stealImmuneTimer = 0;
    by.animState = 'idle';
    e._giveBallTo(gk, { isGKCatch: true });
    this._keeperSmother(gk, { x: by.pos.x, z: by.pos.z }, 4);
    if (e.stats?.saves) e.stats.saves.blue += 1;
    e._emitEvent?.({ type: 'save', team: 'blue', playerId: gk.id, pos: { ...ball.pos }, caught: true, kind: 'smother', spectacular: true });
  }

  /** The keeper dives at a man's feet (ai.js's smother): low, head first, towards `at`. */
  _keeperSmother(gk, at, speed) {
    const dx = at.x - gk.pos.x;
    const dz = at.z - gk.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    gk.diveDir = Math.sign(dz) || 1;
    gk.diveTimer = 0.42;
    gk.gkDiveDuration = 0.42;
    gk.gkDiveElapsed = 0;
    gk.gkDiveKind = 'smother';
    gk.gkPose = 'smother';
    gk.gkDiveTheta = 1.4;
    gk.gkDiveLift = 0;
    gk.gkSmotherRolled = true; // (the engine's own smother roll: not this one)
    gk.animState = 'dive';
    gk.vel.x = (dx / l) * speed;
    gk.vel.z = (dz / l) * speed;
    gk.yaw = yawFromDir(dx, dz, gk.yaw);
    this.engine._emitEvent?.({ type: 'gk_dive', team: 'blue', playerId: gk.id, pos: { ...gk.pos } });
  }

  /** Malmö: their keeper comes off his line as the ball goes out to the corner of his box, then at the carrier. */
  _chainKeeper(dt) {
    const q = this.lob;
    const c = q.chain;
    const gk = this._lobPlayer(q.gkId);
    if (!gk) return;
    if (gk.diveTimer > 0 || gk.gkDownTimer > 0 || q.keeperBeaten) {
      this._keeperDown(gk, dt);
      return;
    }
    const L = this.scenario.lob;
    const di = L.chain.findIndex((s) => s.kind === 'dribble');
    if (di < 0) return;
    const step = L.chain[di];
    const ball = this.engine.ball;
    gk.gkSaveCooldown = Math.max(gk.gkSaveCooldown || 0, 0.5);
    const face = { x: ball.pos.x - gk.pos.x, z: ball.pos.z - gk.pos.z };
    if (c.i === di - 1 && c.sub === 'roll' && step.rushTo) {
      const at = this._lobAt(step.rushTo[0], step.rushTo[1]);
      this._moveTo(gk, at.x, at.z, CT.KEEPER_RUSH, dt, { face });
    } else if (c.i === di && c.sub === 'carry' && !c.fail) {
      const by = this._bySlug(step.by);
      if (!by) return;
      // closing him down from the goal's side: the gap shrinks with the meter
      const gx = oppGoalX('red');
      const l = Math.hypot(gx - by.pos.x, by.pos.z) || 1;
      const gap = CT.GAP_FAR + (CT.GAP_NEAR - CT.GAP_FAR) * Math.min(1, c.pm / 0.9);
      this._moveTo(gk, by.pos.x + ((gx - by.pos.x) / l) * gap, by.pos.z + (-by.pos.z / l) * gap, 11, dt, { face });
    }
  }

  /** A keeper who has gone down (the feint, the smother): the dive plays out and, beaten, he stays down. */
  _keeperDown(gk, dt) {
    const q = this.lob;
    gk.gkSaveCooldown = Math.max(gk.gkSaveCooldown || 0, 0.5);
    if (gk.diveTimer > 0 || gk.gkDownTimer > 0) settleGoalkeeperFall(gk, dt);
    if (q.keeperBeaten && !(gk.diveTimer > 0)) {
      gk.gkDownTimer = Math.max(gk.gkDownTimer || 0, 0.4);
      gk.animState = 'dive';
    }
  }

  /** A pass along the ground from `by` to (x, z) in `sec` game s (the ground's rolling drag). */
  _chainKick(by, to, sec, targetId) {
    const e = this.engine;
    const ball = e.ball;
    let dx = to.x - by.pos.x;
    let dz = to.z - by.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const dist = Math.max(0.5, l - 0.5);
    const k = GROUND_FRICTION + AIR_DRAG; // a rolling ball: the grass and the air both slow it
    const v0 = (dist * k) / Math.max(0.05, 1 - Math.exp(-k * sec));
    by.hasBall = false;
    by.stealImmuneTimer = 0;
    by.yaw = yawFromDir(dx, dz, by.yaw);
    launchBall(ball, by, dx * v0, 0, dz * v0, { isShot: false, passTargetId: targetId, pickupCooldown: 30, startOffset: 0.5 });
    by.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    by.animState = 'kick';
    e._emitEvent?.({ type: 'pass', kind: 'pass', team: 'red', power: 0.45, playerId: by.id, pos: { ...by.pos } });
  }

  /** Game dt: the carrier's run, the receivers' runs, Kmiecik's drift, the ball to the next man, a failure's end. */
  _stepChain(dt) {
    const e = this.engine;
    const q = this.lob;
    const c = q.chain;
    const L = this.scenario.lob;
    const ball = e.ball;
    c.t += dt;
    const hero = this._lobPlayer(q.heroId);
    const goal = { x: oppGoalX('red'), z: 0 };
    if (c.fail) {
      c.failT += dt;
      const thief = this._lobPlayer(c.thiefId);
      if (thief && !thief.hasBall && Math.hypot(ball.pos.x - thief.pos.x, ball.pos.z - thief.pos.z) < 1.3) {
        e._giveBallTo(thief, thief.isGK ? { isGKCatch: true } : undefined);
        thief.stealImmuneTimer = 99;
      }
      if (thief?.isGK) {
        // the keeper: on to the ball (pushed on too far), or down on it
        if (thief.diveTimer > 0 || thief.gkDownTimer > 0) settleGoalkeeperFall(thief, dt);
        else if (!thief.hasBall) this._moveTo(thief, ball.pos.x, ball.pos.z, 7, dt, { face: { x: ball.pos.x - thief.pos.x, z: ball.pos.z - thief.pos.z } });
        else this._moveTo(thief, thief.pos.x, thief.pos.z, 0, dt);
        thief.gkSaveCooldown = Math.max(thief.gkSaveCooldown || 0, 0.5);
      } else if (thief?.hasBall) this._moveTo(thief, thief.pos.x - attackDir('red') * 2, thief.pos.z, 3, dt);
      if (c.failT >= CT.FAIL_SEC) {
        this.hud?.hidePass?.();
        this._whistle(c.fail);
      }
      return;
    }
    const step = L.chain[c.i];
    const by = this._bySlug(step.by);
    this._chainKeeper(dt);
    if (c.sub === 'carry') {
      if (by) {
        by.stealImmuneTimer = 99;
        const to = this._lobAt(step.carry[0], step.carry[1]);
        this._moveTo(by, to.x, to.z, CT.CARRY_SPEED, dt);
      }
    } else if (c.sub === 'round') {
      // round the keeper on the outside (over him: the hurdle), then the cross
      if (by) {
        by.stealImmuneTimer = 99;
        const pts = step.round;
        const at = this._lobAt(pts[c.leg][0], pts[c.leg][1]);
        this._moveTo(by, at.x, at.z, CT.ROUND_SPEED, dt);
        if (c.leapK != null) {
          const k = (c.t - CT.LEAP_AT) / CT.LEAP_SEC;
          c.leapK = Math.max(0, k);
          by.pos.y = k > 0 && k < 1 ? CT.LEAP_H * 4 * k * (1 - k) : 0;
        }
        const there = Math.hypot(at.x - by.pos.x, at.z - by.pos.z) < 0.2;
        if (there && c.leg < pts.length - 1) c.leg += 1;
        else if (there || c.t >= CT.ROUND_MAX_SEC) {
          if (by.hasBall) this._chainFinal(by, hero);
          return;
        }
      }
      if (hero && L.heroRound) {
        const hr = this._lobAt(L.heroRound[0], L.heroRound[1]);
        this._moveTo(hero, hr.x, hr.z, 5, dt, { face: { x: ball.pos.x - hero.pos.x, z: ball.pos.z - hero.pos.z } });
      }
    } else {
      const rec = this._bySlug(step.to);
      if (by) this._moveTo(by, by.pos.x, by.pos.z, 0, dt, { face: { x: ball.pos.x - by.pos.x, z: ball.pos.z - by.pos.z } });
      if (rec && (Math.hypot(ball.pos.x - rec.pos.x, ball.pos.z - rec.pos.z) < 1.1 || c.t >= c.rollSec + 0.3)) {
        e._giveBallTo(rec);
        rec.stealImmuneTimer = 99;
        c.i += 1;
        c.sub = 'carry';
        c.t = 0;
        c.pm = 0;
        c.shown = false;
        c.armed = false;
        q.passerId = rec.id;
      }
    }
    // the runs: every receiver still to come heads for his spot; the men who have passed go on to support
    for (let j = 0; j < L.chain.length; j++) {
      const s = L.chain[j];
      if (s.to === this.scenario.hero) continue;
      const rec = this._bySlug(s.to);
      if (!rec || rec.hasBall) continue;
      if (j < c.i) continue; // (he has had it)
      const at = this._lobAt(s.at[0], s.at[1]);
      this._moveTo(rec, at.x, at.z, s.run ?? 6, dt, { face: Math.hypot(at.x - rec.pos.x, at.z - rec.pos.z) < 0.3 ? { x: ball.pos.x - rec.pos.x, z: ball.pos.z - rec.pos.z } : null });
    }
    for (let j = 0; j < c.i; j++) {
      const p = this._bySlug(L.chain[j].by);
      const sp = L.support?.[L.chain[j].by];
      if (p && sp && !p.hasBall && !(p.kickTimer > 0)) {
        const at = this._lobAt(sp[0], sp[1]);
        this._moveTo(p, at.x, at.z, 5, dt);
      }
    }
    if (c.sub === 'roll' && by && !(by.kickTimer > 0)) {
      const sp = L.support?.[step.by];
      if (sp) {
        const at = this._lobAt(sp[0], sp[1]);
        this._moveTo(by, at.x, at.z, 5, dt);
      }
    }
    if (by?.kickTimer > 0) by.kickTimer = Math.max(0, by.kickTimer - dt);
    // Kmiecik: drifting in, checking his run, facing their goal
    if (hero && L.preRun && c.sub !== 'round') {
      const pr = this._lobAt(L.preRun[0], L.preRun[1]);
      this._moveTo(hero, pr.x, pr.z, 3, dt, { face: { x: goal.x - hero.pos.x, z: goal.z - hero.pos.z } });
    }
  }

  /** Jeremy's run: on his foot spot when the heel pass gets there (game time `at` since the start). */
  _lobRun(hero, dt, at) {
    if (!hero) return;
    const q = this.lob;
    const left = Math.max(0.06, q.setupSec + q.passSec - at);
    const d = Math.hypot(q.foot.x - hero.pos.x, q.foot.z - hero.pos.z);
    const sp = Math.max(2.5, Math.min(8.5, d / left));
    const goal = { x: oppGoalX('red'), z: 0 };
    // Koziołki: the last strides side-on, opening up to the cross (the half-turn comes with the strike)
    const f = q.turnFrom && d < 2.4 ? q.turnFrom : d < 1.2 ? goal : null;
    this._moveTo(hero, q.foot.x, q.foot.z, sp, dt, { face: f ? { x: f.x - hero.pos.x, z: f.z - hero.pos.z } : null });
  }

  /** Mikulec's back-heel: back to Jeremy's run, paced to get there in PASS_SEC (the ground's rolling drag). */
  _lobHeel(passer, hero) {
    const e = this.engine;
    const q = this.lob;
    const ball = e.ball;
    q.phase = 'pass';
    q.t = 0;
    if (!passer) return;
    const M = q.meet;
    let dx = M.x - passer.pos.x;
    let dz = M.z - passer.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (this.scenario.lob.cross) return this._lobCross(passer, hero, dx, dz);
    const from = { x: passer.pos.x + dx * 0.5, z: passer.pos.z + dz * 0.5 };
    const dist = Math.hypot(M.x - from.x, M.z - from.z);
    const ground = Boolean(this.scenario.lob.groundCross);
    // (the 1979 cut-back rolls the whole way: the air drag too; the older back-heels keep their tuning)
    const k = ground ? GROUND_FRICTION + AIR_DRAG : GROUND_FRICTION;
    const v0 = (dist * k) / Math.max(0.05, 1 - Math.exp(-k * q.passSec));
    const yaw = ground ? yawFromDir(dx, dz, passer.yaw) : passer.yaw; // a heel: he keeps facing their goal
    passer.hasBall = false;
    passer.stealImmuneTimer = 0;
    launchBall(ball, passer, dx * v0, 0, dz * v0, { isShot: false, passTargetId: hero?.id || null, pickupCooldown: 30, startOffset: 0.5 });
    if (ground) {
      // the cut-back is Kmiecik's first-time shot: nobody else (a team-mate under the human's stick, a marker)
      // takes it off its line on the way or at his foot (cleared by the strike, or by "too late")
      ball.reservedFor = '__volley';
      ball.reservedAlt = null;
      ball.reservedTimer = q.passSec + 2;
    }
    passer.yaw = yaw;
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    e._emitEvent?.({ type: 'pass', kind: ground ? 'cross' : 'pass', heel: !ground, team: 'red', power: ground ? 0.6 : 0.3, playerId: passer.id, pos: { ...passer.pos } });
  }

  /** Koziołki: Duarte's cross in the air, curling away from goal, timed to drop to Youan in passSec. */
  _lobCross(passer, hero, dx, dz) {
    const e = this.engine;
    const q = this.lob;
    const ball = e.ball;
    const C = this.scenario.lob.cross;
    const M = q.meet;
    const dist = Math.hypot(M.x - passer.pos.x, M.z - passer.pos.z);
    // the ground's pace is set so the flight (with the air's drag) takes about passSec
    const v = solveCurlTo(ball, passer.pos, M, C.y, (dist - 0.85) / q.passSec * 1.06, C.curve, 0);
    passer.hasBall = false;
    passer.stealImmuneTimer = 0;
    passer.yaw = yawFromDir(v.vx, v.vz, passer.yaw);
    launchBall(ball, passer, v.vx, v.vy, v.vz, { isShot: false, passTargetId: hero?.id || null, pickupCooldown: 30, curve: C.curve });
    passer.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    passer.animState = 'kick';
    // the drop at his foot: the flight's real time to the meeting point
    if (v.t) q.passSec = v.t;
    // nobody plucks it out of the air on the way (their marker by Duarte, the box men): it is Youan's volley
    ball.reservedFor = '__volley';
    ball.reservedAlt = null;
    ball.reservedTimer = q.passSec + 2;
    e._emitEvent?.({ type: 'pass', kind: 'cross', team: 'red', power: 0.7, playerId: passer.id, pos: { ...passer.pos } });
  }

  /**
   * The power band and the side -> the shot: n across at the goal line, its height y there, the pace h,
   * the side-spin (+ bends to Jeremy's left) and the dip. Every outcome is checked on the engine
   * (scripts/sim_comeback_lob.mjs).
   */
  _lobPlan(band, zone) {
    const H = PITCH.GOAL_HEIGHT;
    if (this.lob?.keeperOut) return this._openPlan(band, zone);
    if (this.lob?.volley) return this._volleyPlan(band, zone);
    const zn = zone === 'left' ? 2.85 : zone === 'right' ? -2.6 : 0.25;
    let p;
    if (band === 'over') p = { kind: 'over', n: zn * 0.9, y: H + 1.9, h: 25, curve: 6, topSpin: 0, keeper: 'beaten' };
    // strong to the left: it bends on to the bar; anywhere else it flies over
    else if (band === 'strong')
      p = zone === 'left'
        ? { kind: 'bar', n: 2.5, y: H + 0.2, h: 24, curve: 7.5, topSpin: 2, keeper: 'beaten' }
        : { kind: 'over', n: zn, y: H + 1.4, h: 25, curve: 6, topSpin: 0, keeper: 'beaten' };
    // too early (let go before the ball was at his foot): snatched at, a scuff the keeper gathers
    else if (band === 'early') p = { kind: 'catch', n: zn * 0.4 - 0.6, y: 1.1, h: 14, curve: 2, topSpin: 1, keeper: 'catch' };
    // short / weak: too soft, he gets across and holds it
    else if (band === 'short') p = { kind: 'catch', n: zn * 0.35 - 0.7, y: 0.9, h: 12, curve: 2, topSpin: 0, keeper: 'catch' };
    else if (band === 'weak') p = { kind: 'catch', n: zn * 0.5 - 0.6, y: 1.5, h: 16, curve: 4, topSpin: 1, keeper: 'catch' };
    // the ideal power: bent into the top corner on his left / at him (pushed out) / to his side (held)
    else if (zone === 'left') p = { kind: 'goal', n: 2.85, y: 2.3, h: 26, curve: 15, topSpin: 0, keeper: 'beaten' };
    else if (zone === 'right') p = { kind: 'catch', n: -2.6, y: 2.0, h: 21, curve: 4, topSpin: 2, keeper: 'catch' };
    else p = { kind: 'parry', n: 0.2, y: 2.3, h: 22, curve: 4, topSpin: 2, keeper: 'parry' };
    return { band, zone, ...p };
  }

  /**
   * Koziołki: Youan's volley. Only the centre with the high green power scores (straight under the bar, past
   * a keeper at his near post); to his left it flies past the far post, to his right the keeper is there.
   * (scripts/sim_comeback_volley.mjs)
   */
  _volleyPlan(band, zone) {
    const H = PITCH.GOAL_HEIGHT;
    const zn = zone === 'left' ? 2.6 : zone === 'right' ? -2.4 : 0.5;
    let p;
    if (band === 'over') p = { kind: 'over', n: zn, y: H + 2.2, h: 30, curve: 0, topSpin: 0, keeper: 'beaten' };
    // too much: it smashes the bar (centre / left), or flies over
    else if (band === 'strong')
      p = zone === 'right' ? { kind: 'over', n: zn, y: H + 1.2, h: 30, curve: 0, topSpin: 0, keeper: 'beaten' } : { kind: 'bar', n: zone === 'left' ? 2.2 : 0.6, y: H + 0.24, h: 30, curve: 0, topSpin: 0, keeper: 'beaten' };
    // let go before the ball dropped to him: an air shot off his shin, the keeper gathers it
    else if (band === 'early') p = { kind: 'catch', n: zn * 0.3 - 0.5, y: 0.7, h: 12, curve: 0, topSpin: 0, keeper: 'catch' };
    else if (band === 'short') p = { kind: 'catch', n: zn * 0.3 - 0.6, y: 0.9, h: 13, curve: 0, topSpin: 0, keeper: 'catch' };
    // a decent volley but not hard enough: the keeper gets across and holds it
    else if (band === 'weak') p = { kind: 'catch', n: zn * 0.5 - 0.4, y: 1.7, h: 19, curve: 0, topSpin: 0, keeper: 'catch' };
    else if (zone === 'centre') p = { kind: 'goal', n: 0.5, y: H - 0.58, h: 31, curve: 0, topSpin: 0, keeper: 'beaten' };
    else if (zone === 'left') p = { kind: 'wide', n: PITCH.GOAL_HALF_WIDTH + 0.9, y: 2.1, h: 30, curve: 0, topSpin: 0, keeper: 'beaten' };
    else p = { kind: 'parry', n: -2.3, y: 2.4, h: 28, curve: 0, topSpin: 0, keeper: 'parry' };
    return { band, zone, ...p };
  }

  /**
   * Malmö: Kmiecik's volley at a goal without its keeper (down at the corner of his box), a centre-back back on
   * the line in the middle. Only low into the bottom LEFT corner with the ideal power scores; at the man on the
   * line (the centre, or too soft anywhere) he clears it; to the right it flies past the far post; too hard it
   * hits the left post or flies over. (scripts/sim_comeback_malmo.mjs)
   */
  _openPlan(band, zone) {
    const H = PITCH.GOAL_HEIGHT;
    const GW = PITCH.GOAL_HALF_WIDTH;
    const liner = this._lobPlayer(this.lob?.linerId);
    const ln = liner ? -attackDir('red') * liner.pos.z : this.scenario.lob.liner?.[1] ?? 0; // his n on the line
    const zn = zone === 'left' ? GW - 0.6 : zone === 'right' ? -(GW - 0.6) : 0;
    const P = { curve: 0, topSpin: 0, keeper: 'out' };
    let p;
    if (band === 'over') p = { kind: 'over', n: zn, y: H + 2.0, h: 28 };
    else if (band === 'strong') p = zone === 'left' ? { kind: 'post', n: GW + 0.05, y: 0.75, h: 27 } : { kind: 'over', n: zn, y: H + 0.9, h: 28 };
    // let go before the ball dropped to him: sliced off his shin, wide of the right post
    else if (band === 'early') p = { kind: 'wide', n: -(GW + 1.8), y: 0.5, h: 13 };
    // too soft: the man on the line gets to it
    else if (band === 'short') p = { kind: 'block', n: ln + 0.2, y: 0.45, h: 12 };
    else if (band === 'weak') p = { kind: 'block', n: ln + 0.35, y: 0.7, h: 17 };
    else if (zone === 'left') p = { kind: 'goal', n: GW - 0.9, y: 0.5, h: 26 }; // (inside the post, clear of it)
    else if (zone === 'right') p = { kind: 'wide', n: -(GW + 0.8), y: 0.6, h: 27 };
    else p = { kind: 'block', n: ln, y: 0.9, h: 24 };
    return { band, zone, ...P, ...p };
  }

  /** Jeremy hits it: the locked power, the direction held now — a driven, bending shot. */
  _lobStrike() {
    const e = this.engine;
    const q = this.lob;
    if (q.struck) return;
    const hero = this._lobPlayer(q.heroId);
    const ball = e.ball;
    const pw = q.lockPower;
    const B = q.bands;
    const band = q.early ? 'early' : pw < B.short ? 'short' : pw < B.weak ? 'weak' : pw <= B.ideal ? 'ideal' : pw <= B.strong ? 'strong' : 'over';
    const zone = q.dir > LT.DIR_DEAD ? 'left' : q.dir < -LT.DIR_DEAD ? 'right' : 'centre';
    const plan = this._lobPlan(band, zone);
    plan.power = pw;
    q.plan = plan;
    q.struck = true;
    q.phase = 'flight';
    if (ball.reservedFor === '__volley') ball.reservedTimer = 0;
    q.t = 0;
    q.flightT = 0;
    q.flightReal = 0;
    if (!hero) return this._lobResolve();
    hero.pos.x = ball.pos.x - q.runDir.x * 0.72;
    hero.pos.z = ball.pos.z - q.runDir.z * 0.72;
    const a = attackDir('red');
    const v = solveCurl(ball, hero.pos, oppGoalX('red'), -a * plan.n, plan.y, plan.h, plan.curve, plan.topSpin);
    hero.hasBall = false;
    hero.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    hero.animState = 'kick';
    if (q.volley) {
      hero.kickKind = 'volley'; // the volley animation (playerMesh KICKS)
      hero.kickPower = Math.min(1, pw);
    }
    // the half-turn volley: he strikes it side-on and comes round with it (the flight phase); else squared up
    if (q.turnFrom) q.turnYaw = yawFromDir(v.vx, v.vz, hero.yaw);
    else hero.yaw = yawFromDir(v.vx, v.vz, hero.yaw);
    q.strikeAt = { x: hero.pos.x, z: hero.pos.z };
    launchBall(ball, hero, v.vx, v.vy, v.vz, {
      isShot: true,
      passTargetId: null,
      pickupCooldown: q.keeperOut ? 1.0 : 0.35, // (Malmö: the man on the line blocks it, _lobLiner, not the engine)
      shotPower: Math.min(1, pw),
      curve: plan.curve, // + bends to the left of the flight: Jeremy's left
      topSpin: plan.topSpin,
    });
    if (e.stats?.shots) e.stats.shots.red += 1;
    if (plan.kind !== 'over' && plan.kind !== 'wide' && plan.kind !== 'post' && e.stats?.onTarget) e.stats.onTarget.red += 1;
    e._emitEvent?.({
      type: 'shot',
      kind: q.volley ? 'volley' : 'shot',
      style: q.volley ? 'volley' : 'finesse',
      team: 'red',
      power: Math.min(1, pw),
      playerId: hero.id,
      pos: { ...hero.pos },
      perfect: plan.kind === 'goal',
    });
    const rep = this.rep;
    rep.kicked = true;
    rep.armed = true;
    rep.t = 0;
    rep.fkDepth = depthFromGoal(hero.pos.x);
    this.hud?.qteResult?.({ band, zone, power: pw, kind: plan.kind });
  }

  /** No shot by the time the ball has gone past: the ball runs on, the whistle. */
  _lobLate() {
    const e = this.engine;
    const q = this.lob;
    q.phase = 'late';
    q.lateT = 0;
    if (e.ball.reservedFor === '__volley') e.ball.reservedTimer = 0;
    q.plan = { band: null, zone: null, kind: 'late', power: 0 };
    e.ball.pickupCooldown = 0.2;
    this.hud?.qteResult?.({ late: true });
    this._lobResolve();
    // ...but theirs stay put until the whistle (no tackle from behind on him, no penalty after "too late")
    for (const p of e.players) if (p.team === 'blue') p.scripted = true;
  }

  /** The shot is settled (held, pushed out, in, off the bar, out): the engine has everybody again. */
  _lobResolve({ keepKeeper = false } = {}) {
    const q = this.lob;
    if (!q || q.resolved) return;
    q.resolved = true;
    q.resolveAt = q.flightT;
    const e = this.engine;
    for (const p of e.players) {
      if (keepKeeper && p.id === q.gkId) continue;
      p.scripted = false;
      p.stealImmuneTimer = 0;
    }
    q.keeperHold = keepKeeper;
    if (e.userControlLocks) e.userControlLocks.red = false;
  }

  /** Everybody else while the sequence is scripted: the pressing, the runs, the turn towards goal once it is hit. */
  _lobCast(dt) {
    const q = this.lob;
    const e = this.engine;
    const ball = e.ball;
    const passer = this._lobPlayer(q.passerId);
    const hit = q.struck;
    const m = this.scenario.lob.meet;
    for (const p of e.players) {
      const role = q.roles[p.id];
      if (!role || p.isGK) continue;
      const h = q.home[p.id] || [15, 0];
      const face = { x: ball.pos.x - p.pos.x, z: ball.pos.z - p.pos.z };
      let tgt = null;
      let sp = 0;
      if (role === 'passer') {
        if (!hit) continue;
        tgt = this._lobAt(9, -4.2); // in for a rebound, wide of the line of the shot (the shot camera)
        sp = 5.5;
      } else if (role === 'hero') continue;
      else if (role === 'chain') {
        if (q.phase === 'chain') continue; // (_stepChain moves them)
        const at = this.scenario.lob.support?.[String(p.data?.slug || '').toLowerCase()];
        if (!at) continue;
        tgt = this._lobAt(at[0], at[1]);
        sp = 4.5;
      } else if (role === 'run') {
        const r = this.scenario.lob.runs[String(p.data?.slug || '').toLowerCase()];
        tgt = this._lobAt(r[0], r[1]);
        sp = r[2];
      } else if (role === 'runner') {
        tgt = this._lobAt(8, 4.6);
        sp = 6.2;
      } else if (role === 'jog') {
        tgt = this._lobAt(h[0] - 7, h[1] * 0.8);
        sp = 4;
      } else if (role === 'marker') {
        if (hit) {
          tgt = this._lobAt(4, -0.6);
          sp = 5.5;
        } else if (passer) {
          const a = attackDir('red');
          tgt = { x: passer.pos.x + a * 0.9, z: passer.pos.z - 0.3 * Math.sign(passer.pos.z || 1) };
          sp = 3.6;
        }
      } else if (role === 'box') {
        tgt = hit ? this._lobAt(Math.max(1.5, h[0] - 5), h[1] * 0.6) : this._lobAt(h[0] + 1.5, h[1] * 0.8);
        sp = hit ? 5 : 2.4;
      } else if (role === 'tracker') {
        const after = this.scenario.lob.trackerAfter || [9, 1.5]; // (out of the volley's lane)
        const at = this.scenario.lob.trackerAt || [-0.8, 2.4]; // (from the meeting point)
        tgt = hit ? this._lobAt(after[0], after[1]) : this._lobAt(m[0] + at[0], m[1] + at[1]); // closes the hero down, a step short
        sp = hit ? 5 : 5.2;
      } else if (role === 'wide') {
        tgt = hit ? this._lobAt(12, -4) : this._lobAt(h[0] - 2.5, h[1] + 1.5);
        sp = hit ? 5 : 3.2;
      } else if (role === 'liner') {
        if (hit) continue; // (_lobLiner)
        // back on to the line once their keeper has gone out (the ball played out to the corner of the box)
        const L = this.scenario.lob;
        const di = L.chain ? L.chain.findIndex((s) => s.kind === 'dribble') : -1;
        const c = q.chain;
        const back = q.phase !== 'chain' || (c && di >= 0 && (c.i >= di || (c.i === di - 1 && c.sub === 'roll')));
        tgt = back && L.liner ? this._lobAt(L.liner[0], L.liner[1]) : this._lobAt(h[0] - 0.5, h[1]);
        sp = back ? 6.5 : 2.2;
      } else if (role === 'hold') {
        // wide of the cross's and the volley's lanes: a step back, no further
        tgt = this._lobAt(Math.max(2, h[0] - 1), h[1]);
        sp = 2;
      }
      if (tgt) this._moveTo(p, tgt.x, tgt.z, sp, dt, { face });
    }
  }

  /** Their keeper while the shot flies: beaten (a late dive short of it), across to hold it, or pushing it out. */
  _lobKeeper(gk, dt) {
    const e = this.engine;
    const q = this.lob;
    const plan = q.plan;
    const ball = e.ball;
    const a = attackDir('red');
    const gx = oppGoalX('red');
    gk.gkSaveCooldown = Math.max(gk.gkSaveCooldown || 0, 0.3);
    const down = gk.diveTimer > 0 || gk.gkDownTimer > 0;
    if (down) settleGoalkeeperFall(gk, dt);
    const toBall = { x: ball.pos.x - gk.pos.x, z: ball.pos.z - gk.pos.z };
    const planeX = gx - a * q.keeperPlane;
    const c = predictBallCrossing(ball, planeX, 3);
    const half = PITCH.GOAL_HALF_WIDTH + 1;
    const lift = (y) => Math.max(0, Math.min(1, (y - 0.5) / 2.2));
    if (plan.keeper === 'beaten') {
      if (down) return;
      if (!q.dived && c && c.t < 0.3) {
        // goes for it, but the bend takes it away from him
        q.dived = true;
        const side = Math.sign(c.z - gk.pos.z) || 1;
        this._lobLeap(gk, side * Math.min(4.5, Math.abs(c.z - gk.pos.z) * 1.2 + 1), lift(c.y));
        return;
      }
      // set, a shuffle towards it (he reads the start of the flight, not the bend)
      const tz = gk.pos.z + (c ? Math.max(-0.5, Math.min(0.5, (c.z - gk.pos.z) * 0.2)) : 0);
      this._moveTo(gk, planeX, tz, 2.2, dt, { face: toBall });
      return;
    }
    const tz = c ? Math.max(-half, Math.min(half, c.z)) : gk.pos.z;
    if (!down) this._moveTo(gk, planeX, tz, 7.5, dt, { face: toBall });
    if (!q.dived && c && c.t < 0.22 && Math.abs(c.z - gk.pos.z) > 0.6) {
      q.dived = true;
      this._lobLeap(gk, Math.sign(c.z - gk.pos.z) * Math.min(6, Math.abs(c.z - gk.pos.z) * 3), lift(c.y));
    }
    const hy = c ? c.y : 1.6;
    const near = Math.hypot(ball.pos.x - gk.pos.x, (ball.pos.y - hy) * 0.5, ball.pos.z - gk.pos.z) < 1.4;
    const past = (ball.pos.x - planeX) * a > 0.05;
    if (!near && !past) return;
    // never visibly short: his hands are where the ball is
    if (Math.abs(ball.pos.z - gk.pos.z) > 0.7) gk.pos.z += Math.max(-1.4, Math.min(1.4, ball.pos.z - gk.pos.z - Math.sign(ball.pos.z - gk.pos.z) * 0.45));
    if (plan.keeper === 'parry') this._lobParry(gk);
    else this._lobCatch(gk);
  }

  /**
   * Malmö: the centre-back on the line while the volley flies. At him (the plan 'block'): across to it and
   * cleared, high and wide; anywhere else he can only shuffle after it.
   */
  _lobLiner(liner, dt) {
    const e = this.engine;
    const q = this.lob;
    const ball = e.ball;
    const a = attackDir('red');
    const planeX = liner.pos.x;
    const c = predictBallCrossing(ball, planeX, 3);
    const face = { x: ball.pos.x - liner.pos.x, z: ball.pos.z - liner.pos.z };
    if (q.plan.kind !== 'block') {
      const tz = c ? liner.pos.z + Math.max(-0.9, Math.min(0.9, c.z - liner.pos.z)) : liner.pos.z;
      this._moveTo(liner, planeX, tz, 3.5, dt, { face });
      return;
    }
    if (c) this._moveTo(liner, planeX, c.z, 7.5, dt, { face });
    const near = Math.hypot(ball.pos.x - liner.pos.x, ball.pos.z - liner.pos.z) < 1.3 && ball.pos.y < 2.2;
    const past = (ball.pos.x - planeX) * a > -0.15;
    if (!near && !past) return;
    // on the line: booted away, high and out towards the right touchline
    ball.pos.x = liner.pos.x - a * 0.45;
    ball.pos.z = liner.pos.z;
    ball.pos.y = Math.max(BALL_RADIUS, Math.min(1.1, ball.pos.y));
    const vx = -a * 6.5;
    const vz = a * 7; // (n < 0: Kmiecik's right)
    launchBall(ball, liner, vx, 8, vz, { isShot: false, pickupCooldown: 0.6 });
    setBallTouch(ball, liner);
    ball.lastShotTeam = null;
    ball.lastShotPlayer = null;
    liner.yaw = yawFromDir(vx, vz, liner.yaw);
    liner.kickTimer = MATCH_TIMINGS.KICK_ANIM_SEC;
    liner.animState = 'kick';
    e._emitEvent?.({ type: 'kick', team: 'blue', power: 0.85, playerId: liner.id, pos: { ...liner.pos } });
    q.cleared = true;
    this._lobResolve();
  }

  /** A keeper's leap (oneOnOneCore's dive): vz across, lift 0..1 (1 = the top corner). */
  _lobLeap(gk, vz, lift) {
    const a = attackDir('red');
    gk.diveDir = Math.sign(vz) || 1;
    gk.diveTimer = 0.64;
    gk.gkDiveDuration = 0.64;
    gk.gkDiveElapsed = 0;
    gk.gkDiveTheta = 1.15;
    gk.gkDiveLift = lift;
    gk.gkDiveKind = 'dive';
    gk.gkSaveKind = lift > 0.55 ? 'top' : lift < 0.12 ? 'low' : 'side';
    gk.gkSaveReach = 0;
    gk.gkPose = 'dive';
    gk.animState = 'dive';
    gk.vel.x = a * 0.4;
    gk.vel.z = vz;
    gk.yaw = yawFromDir(-a, 0, gk.yaw);
  }

  _lobCatch(gk) {
    const e = this.engine;
    e._giveBallTo(gk, { isGKCatch: true });
    gk.gkSaveCooldown = 0.6;
    if (e.stats?.saves) e.stats.saves.blue += 1;
    e._emitEvent?.({ type: 'save', team: 'blue', playerId: gk.id, pos: { ...e.ball.pos }, caught: true, kind: 'catch', spectacular: false });
    this._lobResolve();
  }

  /** Right at him and hard: he can only push it out, wide of the post (a corner). */
  _lobParry(gk) {
    const e = this.engine;
    const q = this.lob;
    const ball = e.ball;
    const a = attackDir('red');
    const side = Math.sign(ball.pos.z - gk.pos.z) || Math.sign(gk.pos.z) || -1;
    // on his line (the volley): tipped up over the bar; high in his box (the curler): pushed out wide of the post
    if (q.volley) launchBall(ball, null, a * 5.5, 9, side * 0.6, { isShot: false, pickupCooldown: 0.8 });
    else launchBall(ball, null, a * 8.5, 4.2, side * 7.5, { isShot: false, pickupCooldown: 0.8 });
    setBallTouch(ball, gk);
    ball.lastShotTeam = null;
    ball.lastShotPlayer = null;
    gk.gkSaveCooldown = 1.2;
    if (e.stats?.saves) e.stats.saves.blue += 1;
    e._emitEvent?.({ type: 'save', team: 'blue', playerId: gk.id, pos: { ...ball.pos }, caught: false, kind: 'parry', spectacular: true });
    q.parried = true;
    this._lobResolve({ keepKeeper: true });
  }

  /** Move a scripted man towards (x, z) at `speed` this step (oneOnOneCore's). */
  _moveTo(p, x, z, speed, dt, { face = null, anim = true } = {}) {
    if (!p) return;
    const dx = x - p.pos.x;
    const dz = z - p.pos.z;
    const d = Math.hypot(dx, dz);
    const st = Math.min(d, speed * dt);
    if (d > 1e-3 && st > 0) {
      p.pos.x += (dx / d) * st;
      p.pos.z += (dz / d) * st;
    }
    const v = d > 0.05 ? speed : 0;
    p.vel.x = d > 1e-3 ? (dx / d) * v : 0;
    p.vel.z = d > 1e-3 ? (dz / d) * v : 0;
    p.speed = v;
    if (face && (face.x || face.z)) p.yaw = yawFromDir(face.x, face.z, p.yaw);
    else if (v > 0.3) p.yaw = yawFromDir(dx, dz, p.yaw);
    if (anim && !(p.kickTimer > 0) && !(p.diveTimer > 0)) p.animState = v > 6.5 ? 'sprint' : v > 0.4 ? 'run' : 'idle';
  }

  dispose() {
    this.stop();
    if (typeof window !== 'undefined' && window.__comeback === this) delete window.__comeback;
  }
}
