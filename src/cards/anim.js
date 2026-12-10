// WISŁA CARDS: copied unchanged from the wislacards repo (app/src/anim.js); keep the two in step.
// Small tween runner. Tweens advance with the render loop and can be awaited, so a sequence reads top to bottom.
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inOutCubic: (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outQuart: (t) => 1 - (1 - t) ** 4,
  outExpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  outBack: (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
  inBack: (t) => 2.4 * t * t * t - 1.4 * t * t,
};

export class Animator {
  constructor() { this.items = []; }

  tween(duration, update, { ease: curve = ease.linear, delay = 0 } = {}) {
    return new Promise((done) => this.items.push({ age: -delay, duration, update, curve, done }));
  }

  wait(seconds) { return this.tween(seconds, () => {}); }

  update(dt) {
    const running = this.items;
    this.items = [];
    for (const item of running) {
      item.age += dt;
      if (item.age < 0) { this.items.push(item); continue; }
      const t = item.duration > 0 ? clamp(item.age / item.duration) : 1;
      item.update(item.curve(t), t);
      if (t < 1) this.items.push(item);
      else item.done();
    }
  }
}
