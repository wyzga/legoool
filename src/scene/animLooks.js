// How a move looks, rolled by the renderer (playerMesh.js) each time the engine starts it. The engine knows one
// slide, one slip and a handful of save techniques (gkSaves.js); the figure picks one of several looks for each,
// so two slides or two dives in a row rarely look the same. Presentation only: nothing here touches the match.
//
//   WŚLIZG (engine tackleKind 'slide'):
//     slide         the classic: on the hip, the leading boot long, the trailing knee tucked
//     slideHook     hak: side-on, the bottom hand planted, the boot swept round in an arc across the ball
//     slideSpin     bączek: down on the backside, both boots out, spun round a full turn by the momentum
//     slideScissor  nożyce: a little take-off, the legs scissor through one after the other, down on the backside
//   POŚLIZG (slips.js, engine slipT):
//     slip          the boots go forward, a moment flat in the air, thump on the backside
//     splits        szpagat: the boots go out sideways into the splits, a wince, hands on the knees, up
//     belly         na brzuch: tripped forward, a belly flop and a slide along the wet grass, a push-up
//     windmill      młynek: a long fight for balance (arms windmilling, feet scrabbling), lost, onto the backside
//     spin          piruet: one boot goes, he spins round on the other like on ice, and sits down
//   KOPNIĘCIE (engine kickKind; the look from the kick's count, kickLook below: the same in a replay / online):
//     pass        pass (inside of the foot, the hips open) | passDrive (laces, firm, the lower leg whips) |
//                 passOutside (the outside of the boot, flicked away from the body) | passStride (in his stride:
//                 a short jab and he runs on)
//     shot        shot (the instep drive) | shotSweep (side-on, leaning away, swept across the body) |
//                 shotSnap (z czuba: almost no backswing, the knee snaps) | shotStep (struck on the run, he
//                 lands on the kicking foot and takes two steps after it)
//     shotPower   shotPower (the skip-through rocket) | shotHammer (a huge wind-up, the swing turns him round)
//     shotPlaced  shotPlaced (side-foot, over the ball) | shotRoll (a relaxed pass into the corner, head up)
//     through     through (driven, toe down) | throughClip (clipped with the inside, the body open)
//     lob         lob (leaning back, arms up) | lobScoop (a scooping dig, the knee high after it)
//     clear       clear (the big hoof) | clearHook (hooked away side-on, falling off it)
//   PARADY (gkSaves.js technique -> look, from the dive's roll this._diveVar 0..1):
//     side   classic | plank | highLeg | bicycle (rowerek: the legs pedal through the flight)
//     top    arch | twist | scorpion (skorpion: heels flicked up over the back, the back arched hard)
//     low    flat | split (the hands stacked, the top leg kicked out wide)
//     tip    side | back (przewrót w tył: pushed over the bar, falls onto his back, kips up)
//     leg    splits | hipSlide (down on the hip, the boot out along the turf, the near hand on the grass)
//     star   wide | brave (odważny blok: face turned away, one knee up, the arms still wide)

/** [look, weight] lists: the weights are relative (they need not add up to 1). */
export const SLIDE_LOOKS = Object.freeze([
  ['slide', 0.4],
  ['slideHook', 0.2],
  ['slideSpin', 0.2],
  ['slideScissor', 0.2],
]);

export const SLIP_LOOKS = Object.freeze([
  ['slip', 0.32],
  ['splits', 0.17],
  ['belly', 0.17],
  ['windmill', 0.17],
  ['spin', 0.17],
]);

// per save technique: [look, share of the 0..1 roll] in order (the shares add up to 1)
export const SAVE_LOOKS = Object.freeze({
  side: Object.freeze([['classic', 0.3], ['plank', 0.22], ['highLeg', 0.22], ['bicycle', 0.26]]),
  top: Object.freeze([['arch', 0.34], ['twist', 0.33], ['scorpion', 0.33]]),
  low: Object.freeze([['flat', 0.5], ['split', 0.5]]),
  tip: Object.freeze([['side', 0.5], ['back', 0.5]]),
  leg: Object.freeze([['splits', 0.5], ['hipSlide', 0.5]]),
  star: Object.freeze([['wide', 0.5], ['brave', 0.5]]),
});

// Kicks: per engine kick kind, [look, weight]. The first of each list is the classic (its name is the kind).
export const KICK_LOOKS = Object.freeze({
  pass: Object.freeze([['pass', 0.3], ['passDrive', 0.22], ['passOutside', 0.18], ['passStride', 0.3]]),
  shot: Object.freeze([['shot', 0.3], ['shotSweep', 0.24], ['shotSnap', 0.22], ['shotStep', 0.24]]),
  shotPower: Object.freeze([['shotPower', 0.55], ['shotHammer', 0.45]]),
  shotPlaced: Object.freeze([['shotPlaced', 0.55], ['shotRoll', 0.45]]),
  through: Object.freeze([['through', 0.55], ['throughClip', 0.45]]),
  lob: Object.freeze([['lob', 0.55], ['lobScoop', 0.45]]),
  clear: Object.freeze([['clear', 0.55], ['clearHook', 0.45]]),
});

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
// How the moment suits a look: a factor on its weight from { speed (m/s), power (0..1) }. On the run he
// strikes in his stride, standing he opens the hips for the side-foot; a firm ball is driven with the laces.
export const KICK_LOOK_FIT = Object.freeze({
  pass: ({ run }) => 1.25 - 0.85 * run,
  passDrive: ({ power }) => 0.6 + 1.2 * power,
  passOutside: ({ run }) => 0.85 + 0.5 * run,
  passStride: ({ run }) => 0.3 + 1.5 * run,
  shotSnap: ({ power, run }) => (1.35 - 0.8 * power) * (1.1 - 0.4 * run),
  shotStep: ({ run }) => 0.2 + 1.7 * run,
  shotSweep: ({ run }) => 1.15 - 0.35 * run,
  shotRoll: ({ run }) => 1.2 - 0.6 * run,
  throughClip: ({ power }) => 1.3 - 0.7 * power,
  clearHook: ({ run }) => 0.7 + 0.6 * run,
});
const GOLDEN = 0.6180339887498949;

/**
 * The roll of a kick: a golden-ratio walk over his kicks (seq: the engine's count of them, kickWind.js kickSeq)
 * from his own start (seed 0..1). Two kicks in a row land 0.618 apart, so they are not the same look unless
 * the moment gives one look more than ~0.38 of the weight; the same seq gives the same roll (a replay).
 */
export function kickRoll(seed, seq) {
  const r = (Number.isFinite(seed) ? seed : 0) + (Math.max(0, Math.floor(Number(seq) || 0)) % 4096) * GOLDEN;
  return r - Math.floor(r);
}

/**
 * The look of a kick of this engine kind for a roll r in [0, 1): ctx = { speed (m/s), power (0..1) } shifts the
 * weights (KICK_LOOK_FIT). A kind without looks (a chip, a volley, the keeper's hands) is its own look.
 */
export function kickLook(kind, r, ctx = {}) {
  const list = KICK_LOOKS[kind];
  if (!list) return kind;
  const fit = { run: sstep(2.2, 6.5, Number(ctx.speed) || 0), power: clamp01(Number(ctx.power) || 0) };
  const weighted = list.map(([look, w]) => [look, w * Math.max(0.02, KICK_LOOK_FIT[look] ? KICK_LOOK_FIT[look](fit) : 1)]);
  return pickLook(weighted, r);
}

/** One look from a [look, weight] list for a roll r in [0, 1). */
export function pickLook(list, r) {
  let total = 0;
  for (const [, w] of list) total += w;
  let u = (Number.isFinite(r) ? Math.min(Math.max(r, 0), 0.999999) : 0) * total;
  for (const [look, w] of list) {
    if (u < w) return look;
    u -= w;
  }
  return list[list.length - 1][0];
}

/** The look of a save (technique from gkSaves.js) for the dive's roll v (0..1); null for one without looks. */
export function saveLook(kind, v) {
  const list = SAVE_LOOKS[kind];
  return list ? pickLook(list, v) : null;
}
