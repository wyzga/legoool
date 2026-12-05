// Haptics for match moments: the phone vibrates while playing with the touch controls, the pad rumbles
// (engine.rumble, offline main.js already rumbles these itself, so it passes no `rumble`).
// The goal buzz stays in touchControls.js.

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

/** ev = a match event, myTeam = the side this device plays ('red' | 'blue'). */
export function hapticsForEvent(ev, myTeam, { rumble = null } = {}) {
  if (!ev?.type || !myTeam) return;
  const mine = ev.team === myTeam;
  switch (ev.type) {
    case 'shot': {
      if (!mine) return;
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
      if (ev.victimTeam !== myTeam) return;
      buzz([20, 40, 35]);
      rumble?.({ duration: 160, strong: 0.5, weak: 0.5 });
      return;
    case 'post':
    case 'crossbar':
      buzz(45);
      rumble?.({ duration: 210, strong: 0.65, weak: 0.85 });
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
