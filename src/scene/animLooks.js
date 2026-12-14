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
