// Haptics for match moments: the phone vibrates while playing with the touch controls, the pad rumbles
// (engine.rumble, offline main.js already rumbles these itself, so it passes no `rumble`).
// The goal buzz stays in touchControls.js.
import { nearMissOf } from './nearMiss.js';

// PRAWIE GOL (nearMiss.js: a hard post / bar hit, a ball booted off the line): two pulses — the hit, a
// short gap, the ring-out. Phone: vibrate pattern; pad: two rumbles (a second playEffect would cut the first
// one short, so it starts after it).
// ZŁOTY WOLEJ (goldenVolley.js): one short, hard hit instead of the shot's longer kick (feedback only).
export const GOLDEN_VOLLEY_HAPTICS = Object.freeze({
  buzz: 38,
  rumble: Object.freeze({ duration: 70, strong: 1.0, weak: 0.7 }),
});

export const NEAR_MISS_HAPTICS = Object.freeze({
  buzz: Object.freeze([42, 70, 64]),
  first: Object.freeze({ duration: 95, strong: 0.85, weak: 0.95 }),
  gapMs: 165,
  second: Object.freeze({ duration: 150, strong: 0.45, weak: 0.7 }),
});

function touchPlay() {
  try {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      typeof document !== 'undefined' &&
      Boolean(document.body?.classList.contains('is-touch'))
    );
  } catch {
    return false;
  }
}

function buzz(pattern) {
  if (!touchPlay()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* vibration is a nice-to-have */
  }
}

// KOŃCÓWKA NA STYKU (closingTension.js): a light double tick with every heartbeat of a close finish; a touch
// stronger with the ball in a penalty area (box 0..1). Feedback only.
export const TENSION_HAPTICS = Object.freeze({
  buzz: Object.freeze([24, 150, 16]),
  buzzBox: Object.freeze([34, 130, 24]),
  rumble: Object.freeze({ duration: 75, strong: 0.22, weak: 0.4 }),
  rumbleBox: Object.freeze({ duration: 95, strong: 0.38, weak: 0.6 }),
  gapMs: 210, // the "dub" after the "lub"
});

/** One heartbeat pulse: phone (touch play) and pad (rumble = engine.rumble-like function). */
export function tensionPulse(box = 0, rumble = null) {
  const H = TENSION_HAPTICS;
  const inBox = box >= 0.5;
  buzz((inBox ? H.buzzBox : H.buzz).slice());
  if (typeof rumble === 'function') {
    const r = inBox ? H.rumbleBox : H.rumble;
    rumble({ ...r });
    setTimeout(() => rumble({ duration: Math.round(r.duration * 0.7), strong: r.strong * 0.6, weak: r.weak * 0.6 }), H.gapMs);
  }
}

/** The near-miss double pulse on the pad (rumble = engine.rumble-like function). */
export function rumbleNearMiss(rumble) {
  if (typeof rumble !== 'function') return;
  const H = NEAR_MISS_HAPTICS;
  rumble({ ...H.first });
  setTimeout(() => rumble({ ...H.second }), H.gapMs);
}

/** ev = a match event, myTeam = the side this device plays ('red' | 'blue'). */
export function hapticsForEvent(ev, myTeam, { rumble = null } = {}) {
  if (!ev?.type || !myTeam) return;
  const mine = ev.team === myTeam;
  if (nearMissOf(ev)) {
    // hard woodwork / off the line: the same two pulses for both sides (everybody feels that one)
    buzz(NEAR_MISS_HAPTICS.buzz.slice());
    rumbleNearMiss(rumble);
    return;
  }
  switch (ev.type) {
    case 'shot': {
      if (!mine) return;
      if (ev.volleyPerfect) {
        buzz(GOLDEN_VOLLEY_HAPTICS.buzz);
        rumble?.({ ...GOLDEN_VOLLEY_HAPTICS.rumble });
        return;
      }
      const k = Math.min(1, Math.max(0, ((ev.power ?? 0.55) - 0.55) / 0.4));
      buzz(Math.round(14 + 22 * k));
      rumble?.({ duration: 80 + 110 * k, strong: 0.28 + 0.52 * k, weak: 0.26 + 0.34 * k });
      return;
    }
    case 'tackle':
      if (!ev.success) return;
      if (mine) {
        buzz(ev.slide ? 30 : 20);
        rumble?.(ev.slide ? { duration: 155, strong: 0.55, weak: 0.65 } : { duration: 105, strong: 0.32, weak: 0.42 });
      } else {
        // we lost it
        buzz([22, 30, 22]);
        rumble?.({ duration: 120, strong: 0.45, weak: 0.3 });
      }
      return;
    case 'interception':
      if (!mine) return;
      buzz(16);
      rumble?.({ duration: 85, strong: 0.28, weak: 0.36 });
      return;
    case 'foul':
    case 'advantage':
      // PRZYWILEJ KORZYŚCI: felt once, when the foul happens (the called-back whistle does not buzz again)
      if (ev.victimTeam !== myTeam || ev.advantageBack) return;
      buzz([20, 40, 35]);
      rumble?.({ duration: 160, strong: 0.5, weak: 0.5 });
      return;
    case 'shield_bump':
      // ZASTAWIENIE PIŁKI: the defender leans into the shielding carrier's back: one short thud
      if (!mine) return;
      buzz(Math.round(10 + 14 * Math.min(1, ev.k ?? 0.6)));
      rumble?.({ duration: 70, strong: 0.38 * Math.min(1, ev.k ?? 0.6) + 0.12, weak: 0.18 });
      return;
    case 'post':
    case 'crossbar':
      buzz(45);
      rumble?.({ duration: 210, strong: 0.65, weak: 0.85 });
      return;
    case 'skill_move':
      // ZAMACH-ZMYŁKA: a light tick when it fooled somebody
      if (mine && ev.kind === 'fakeshot' && ev.beatId) {
        buzz(12);
        rumble?.({ duration: 60, strong: 0.15, weak: 0.4 });
      }
      return;
    case 'dummy':
      // PUŚĆ!: a light tick
      if (!mine) return;
      buzz(10);
      rumble?.({ duration: 50, strong: 0.1, weak: 0.35 });
      return;
    case 'first_touch':
      // PRZYJĘCIE KIERUNKOWE: a light tick, a clearer one when it beat the marker
      if (!mine) return;
      buzz(ev.beatId ? 16 : 8);
      rumble?.({ duration: ev.beatId ? 80 : 40, strong: ev.beatId ? 0.2 : 0.05, weak: ev.beatId ? 0.5 : 0.25 });
      return;
    case 'keeper_up':
      if (!mine || ev.again) return;
      buzz([18, 40, 18]);
      rumble?.({ duration: 140, strong: 0.3, weak: 0.5 });
      return;
    case 'save':
      if (!mine) return;
      buzz(ev.spectacular ? 34 : 24);
      rumble?.(ev.spectacular ? { duration: 190, strong: 0.58, weak: 0.78 } : { duration: 130, strong: 0.35, weak: 0.5 });
      return;
    default:
      return;
  }
}
