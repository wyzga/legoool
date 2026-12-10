// WISŁA CARDS: copied unchanged from the wislacards repo (app/src/gestures.js); keep the two in step.
// One finger drags, two fingers pinch and pan, and a press without movement is a tap. A mouse wheel zooms.
export class Gestures {
  constructor(element, handlers) {
    this.pointers = new Map();
    this.handlers = handlers;
    this.travel = 0;
    this.wasPinch = false;

    element.addEventListener('pointerdown', (event) => this.down(event));
    element.addEventListener('pointermove', (event) => this.move(event));
    element.addEventListener('pointerup', (event) => this.up(event, true));
    element.addEventListener('pointercancel', (event) => this.up(event, false));
    element.addEventListener('lostpointercapture', (event) => this.pointers.delete(event.pointerId));
    element.addEventListener('wheel', (event) => {
      event.preventDefault();
      handlers.pinch?.(Math.exp(-event.deltaY * .0016), event.clientX, event.clientY, 0, 0);
    }, { passive: false });
    element.addEventListener('contextmenu', (event) => event.preventDefault());
    element.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse' && !this.pointers.size) handlers.hover?.(event.clientX, event.clientY);
    });
  }

  down(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Keeps the gesture alive when a finger slides off the canvas. It works without this too.
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 1) {
      this.travel = 0;
      this.wasPinch = false;
      this.downAt = performance.now();
      this.lastMove = this.downAt;
      this.vx = this.vy = 0;
      this.handlers.start?.();
    } else {
      this.wasPinch = true;
      this.pinch = this.pinchState();
    }
  }

  pinchState() {
    const [a, b] = [...this.pointers.values()];
    return { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  move(event) {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;

    if (this.pointers.size >= 2) {
      const now = this.pinchState();
      this.handlers.pinch?.(now.distance / this.pinch.distance, now.x, now.y, now.x - this.pinch.x, now.y - this.pinch.y);
      this.pinch = now;
      return;
    }
    if (this.wasPinch) return;

    this.travel += Math.hypot(dx, dy);
    if (this.travel < 8) return;
    const time = performance.now();
    const span = Math.max(1, time - this.lastMove) / 1000;
    this.lastMove = time;
    // Pixels per second, smoothed: this is what the object keeps spinning with after release.
    this.vx = this.vx * .7 + (dx / span) * .3;
    this.vy = this.vy * .7 + (dy / span) * .3;
    this.handlers.drag?.(dx, dy);
  }

  up(event, finished) {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.pointers.size === 1) { this.wasPinch = true; return; }
    if (this.pointers.size) { this.pinch = this.pinchState(); return; }
    const quick = performance.now() - this.downAt < 420;
    if (finished && !this.wasPinch && this.travel < 10 && quick) this.handlers.tap?.(event.clientX, event.clientY);
    else {
      // A finger that stopped before lifting should not throw the object.
      const still = performance.now() - this.lastMove > 90;
      this.handlers.release?.(still ? 0 : this.vx, still ? 0 : this.vy);
    }
  }
}
