// Zmienna pogoda: runs a variable-weather plan (game/weatherRules.js rollWeatherPlan) during a match.
//
//   const shift = new WeatherShift({ onBlend, onChange });
//   shift.start(plan);                 // kickoff (plan.start is already applied)
//   shift.update(state, dt);           // every frame: state = { clockSec, half, phase }, dt = seconds of play
//
// A change starts when the match clock reaches change.at (or at the half-time whistle for ht
// changes), so offline and both online clients (same server plan, same server clock) start it at
// the same moment of match time. It then blends over change.dur seconds of play (dt is 0 while
// paused) and calls onBlend(from, to, p) with p 0..1; the caller moves the gameplay rules, the
// scene and the audio. A client that joins late (reconnect) catches up: a change that started more
// than its duration ago lands at once.
export class WeatherShift {
  constructor({ onBlend = null, onChange = null } = {}) {
    this.onBlend = onBlend;
    this.onChange = onChange;
    this.plan = null;
    this.current = 'clear'; // the weather the last change ended in (or the plan's start)
    this.next = 0; // index of the next change in plan.changes
    this.active = null; // the change being blended
    this.p = 0;
  }

  /** Arm a plan (no changes: nothing happens). */
  start(plan) {
    this.plan = plan?.changes?.length ? plan : null;
    this.current = plan?.start || 'clear';
    this.next = 0;
    this.active = null;
    this.p = 0;
  }

  stop() {
    this.plan = null;
    this.active = null;
  }

  _due(c, state) {
    const clock = Number(state.clockSec) || 0;
    if (!c.ht) return clock >= c.at;
    // the whistle ending the 1st half (clock pinned at its end), or already into the 2nd half
    return (state.half === 1 && state.phase === 'halftime') || (state.half || 1) >= 2 || clock > c.at + 0.5;
  }

  /** Start a change now (the plan / debug hook); one still blending is finished first. */
  trigger(change, { lateSec = 0 } = {}) {
    if (this.active) {
      this.onBlend?.(this.active.from, this.active.to, 1);
      this.active = null;
    }
    // always from what is on screen (a debug change may have moved the weather off the plan)
    const c = change.from === this.current ? change : { ...change, from: this.current };
    if (c.from === c.to) return;
    this.current = c.to;
    this.active = c;
    this.p = c.dur > 0 ? Math.min(1, Math.max(0, lateSec / c.dur)) : 1;
    // a late join (more than the whole blend has passed): it lands at once, without the caption
    if (lateSec <= c.dur) this.onChange?.(c);
    this.onBlend?.(c.from, c.to, this.p);
    if (this.p >= 1) this.active = null;
  }

  update(state, dt) {
    const plan = this.plan;
    if (plan && state && this.next < plan.changes.length) {
      const c = plan.changes[this.next];
      if (this._due(c, state)) {
        this.next += 1;
        this.trigger(c, { lateSec: Math.max(0, (Number(state.clockSec) || 0) - c.at - 2) });
      }
    }
    const a = this.active;
    if (!a || !(dt > 0)) return;
    this.p = Math.min(1, this.p + dt / Math.max(0.1, a.dur));
    this.onBlend?.(a.from, a.to, this.p);
    if (this.p >= 1) this.active = null;
  }

  getStatus() {
    return {
      plan: this.plan,
      current: this.current,
      next: this.next,
      active: this.active ? { from: this.active.from, to: this.active.to, p: +this.p.toFixed(3) } : null,
    };
  }
}
