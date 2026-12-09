// Quick-match pairing: who plays whom from the queue (index.js pairQuickQueue).
//
// Equal chances first, and nobody waits forever (few players online). The longer either of two players has
// waited, the looser the rule:
//   under SAME_CTL_MS    the same controller and a close rating (RANKING, reputation.js)
//   under CLOSE_MS       the same controller (any rating), or a close rating on a comparable controller
//                        (keyboard and pad are; touch is only touch)
//   under ANY_MS         anybody of the same reliability tier (walk-outs with walk-outs)
//   after                anybody
// Among the allowed rivals the closest (rating gap + a controller penalty) is taken; the longest-waiting
// player is served first.
//
// Queue entry: { joinedAt, tier: 'ok' | 'low', elo, ctl: 'kb' | 'pad' | 'touch' | null }.

export const MATCHMAKING = Object.freeze({
  SAME_CTL_MS: 8_000,
  CLOSE_MS: 15_000,
  ANY_MS: 20_000,
  CLOSE_ELO: 150, // "a close rating" at first...
  CLOSE_ELO_LATER: 250, // ...and once he has waited SAME_CTL_MS
  CTL_PENALTY: { same: 0, near: 120, far: 400 }, // added to the rating gap when choosing the closest
});

const M = MATCHMAKING;

export const CONTROLLERS = new Set(['kb', 'pad', 'touch']);

/** 'same' | 'near' (keyboard vs pad, or one unknown) | 'far' (touch against keys / a pad). */
export function ctlGap(a, b) {
  if (!a || !b) return 'near';
  if (a === b) return 'same';
  return a === 'touch' || b === 'touch' ? 'far' : 'near';
}

/** May a and b be paired now? */
export function allowed(a, b, now) {
  const waited = Math.max(now - a.joinedAt, now - b.joinedAt);
  if (waited >= M.ANY_MS) return true;
  if (a.tier !== b.tier) return false;
  const gap = ctlGap(a.ctl, b.ctl);
  const de = Math.abs((a.elo ?? 1000) - (b.elo ?? 1000));
  if (waited >= M.CLOSE_MS) return true; // same tier is enough now
  if (waited >= M.SAME_CTL_MS) return gap === 'same' || (gap === 'near' && de <= M.CLOSE_ELO_LATER);
  return gap === 'same' && de <= M.CLOSE_ELO;
}

/** How far apart (lower = a better match). */
export function distance(a, b) {
  return Math.abs((a.elo ?? 1000) - (b.elo ?? 1000)) + M.CTL_PENALTY[ctlGap(a.ctl, b.ctl)];
}

/** The next two to pair: [i, j] indexes into `queue` (i < j), or null. queue is oldest first. */
export function pickPair(queue, now) {
  for (let i = 0; i < queue.length; i++) {
    let best = -1;
    let bestD = Infinity;
    for (let j = 0; j < queue.length; j++) {
      if (j === i || !allowed(queue[i], queue[j], now)) continue;
      const d = distance(queue[i], queue[j]);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    if (best >= 0) return i < best ? [i, best] : [best, i];
  }
  return null;
}
