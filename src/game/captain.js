// OPASKA KAPITANA: every side plays with a captain, an outfield man with the armband. Engine side only (no
// THREE / DOM), so the server runs it as the offline engine does.
//
//   - who: the draft's C on a card (main.js -> startMatch({ captains: { red: slot, blue: slot } })) or the
//     online lobby's (server/room.js); none chosen: Alan Uryga when he plays, else the best-rated outfielder;
//   - the aura: team-mates within AURA_R of him get their breath back faster (ai.js stamina regen x REGEN);
//   - the scuffle (scuffleCore.js): he is the one who steps in between them, and his composure fills faster
//     (scuffleRhythm.js calm x CALM);
//   - he goes off (ZMIANY W PRZERWIE, halftimeSubs.js) or is sent off: the armband passes to the best-rated
//     outfielder left on the pitch ({ type: 'captain', team, playerId, from } event, a toast on our side).
// The players carry it as p.captain (and p.captainAura): getState / the online snapshot send captain, the
// renderer puts the armband on his left arm (playerMesh.js).

export const CAPTAIN_TUNING = Object.freeze({
  AURA_R: 8, // m: team-mates this close to him...
  REGEN: 1.3, // ...recover stamina this much faster
  CALM: 1.4, // his composure meter fills this much faster in a scuffle
  HOT: 0.15, // an AI captain is this much less likely to shove (ScuffleRhythmAi temperament)
  DEFAULT_SLUG: 'uryga',
});
const C = CAPTAIN_TUNING;

/** A squad entry's rating (ovr / rating / the stats' average), for picking a captain. */
export function captainRating(d) {
  if (!d) return 0;
  if (Number.isFinite(d.ovr)) return d.ovr;
  if (Number.isFinite(d.rating)) return d.rating;
  const s = d.stats || {};
  const v = [s.pac, s.sho, s.pas, s.def].filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 70;
}

const isKeeperData = (d) => Boolean(d?.isGK) || d?.pos === 'Bramkarze' || d?.pos === 'GK';

/**
 * Slot (1..5) of the captain of a six (slot order, 0 = the keeper): `chosen` when it names an outfield slot,
 * else Uryga's slot, else the best-rated outfielder's.
 */
export function captainSlot(squad = [], chosen = null) {
  const six = Array.isArray(squad) ? squad.slice(0, 6) : [];
  const c = Number(chosen);
  if (Number.isInteger(c) && c >= 1 && c < six.length && six[c] && !isKeeperData(six[c])) return c;
  const ury = six.findIndex((d, i) => i > 0 && d?.slug === C.DEFAULT_SLUG);
  if (ury > 0) return ury;
  let best = -1;
  for (let i = 1; i < six.length; i++) {
    if (!six[i] || isKeeperData(six[i])) continue;
    if (best < 0 || captainRating(six[i]) > captainRating(six[best])) best = i;
  }
  return best > 0 ? best : six.length > 1 ? 1 : -1;
}

/** startMatch: the captains of both sides (the people: data objects), from the chosen slots. */
export function initCaptains(engine, chosen = null) {
  engine.captainData = { red: null, blue: null };
  for (const team of ['red', 'blue']) {
    const squad = team === 'red' ? engine.redSquadData : engine.blueSquadData;
    const slot = captainSlot(squad, chosen?.[team]);
    engine.captainData[team] = slot >= 0 ? squad[slot] || null : null;
  }
  stepCaptains(engine);
}

/** The man on the pitch with the armband of `team` (null: none). */
export function captainOf(engine, team) {
  return (engine.players || []).find((p) => p.team === team && p.captain) || null;
}

/** Per engine step: hand the armband on when he is gone, mark the captain and who feels him near. */
export function stepCaptains(engine) {
  const cd = (engine.captainData ||= { red: null, blue: null });
  for (const team of ['red', 'blue']) {
    const men = (engine.players || []).filter((p) => p.team === team);
    let cap = cd[team] ? men.find((p) => p.data === cd[team] && !p.sentOff && !p.offPitch) : null;
    if (!cap && men.length) {
      // off at half time or sent off (or nobody named): the best-rated outfielder left takes it
      const pool = men.filter((p) => !p.isGK && !p.sentOff && !p.offPitch);
      pool.sort((a, b) => captainRating(b.data) - captainRating(a.data) || a.slotIndex - b.slotIndex);
      cap = pool[0] || null;
      const had = cd[team];
      cd[team] = cap?.data || null;
      if (cap && had) engine._emitEvent?.({ type: 'captain', team, playerId: cap.id, name: cap.data?.display || '' });
    }
    for (const p of men) {
      p.captain = p === cap;
      p.captainAura = Boolean(cap) && p !== cap && !p.sentOff && Math.hypot(p.pos.x - cap.pos.x, p.pos.z - cap.pos.z) <= C.AURA_R;
    }
  }
}
