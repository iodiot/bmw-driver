// Keep Retina framebuffers bounded, then adapt to sustained rendering load.
// This changes only canvas resolution; weather density and physics stay intact.
// The road's shading costs most per pixel and its cost grows faster than the
// pixel count (measured: 1.8 Mpx about 5 ms, 3.1 Mpx about 15 ms), so a full
// Retina screen starts at 3 Mpx rather than 4.
export class RenderQuality {
  // `minPixels`: never lower than this many pixels (on a phone, slow frames
  // often come from the CPU, which lower resolution does not help).
  constructor(devicePixelRatio = 1, maxPixels = 3_000_000, { minPixels = 0 } = {}) {
    this.devicePixelRatio = Math.min(devicePixelRatio, 2);
    this.maxPixels = maxPixels;
    this.minPixels = minPixels;
    this.ratio = this.limit = this.devicePixelRatio;
    this.recoveryDelay = 0;
    this.reset();
  }

  reset() {
    this.warmup = 1.5;
    this.elapsed = 0;
    this.samples = [];
  }

  // A new pixel budget (and floor); `adaptive` false holds the resolution
  // at its limit whatever the frame rate.
  setBudget(maxPixels, { minPixels = 0, adaptive = true } = {}) {
    this.maxPixels = maxPixels;
    this.minPixels = minPixels;
    this.adaptive = adaptive;
  }

  resize(width, height) {
    this.limit = Math.min(this.devicePixelRatio, Math.sqrt(this.maxPixels / (width * height)));
    this.floor = Math.min(this.limit, Math.max(0.75, Math.sqrt(this.minPixels / (width * height))));
    this.ratio = this.limit;
    this.recoveryDelay = 0;
    this.reset();
    return this.ratio;
  }

  update(dt) {
    // Tab switching, debugger pauses and initial shader compilation are not
    // representative of steady frame cost.
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.25) {
      this.reset();
      return this.ratio;
    }
    if (this.adaptive === false) return this.ratio;
    this.recoveryDelay = Math.max(0, this.recoveryDelay - dt);
    if (this.warmup > 0) {
      this.warmup -= dt;
      return this.ratio;
    }
    this.elapsed += dt;
    this.samples.push(dt);
    if (this.elapsed < 1) return this.ratio;
    this.samples.sort((a, b) => a - b);
    const frame = this.samples[Math.floor(this.samples.length * 0.75)];
    if (frame > 1 / 54 && this.ratio > this.floor) {
      this.ratio = Math.max(this.floor, this.ratio * 0.85);
      this.recoveryDelay = 12;
      this.warmup = 0.5;
    } else if (frame < 1 / 57 && this.recoveryDelay === 0 && this.ratio < this.limit) {
      this.ratio = Math.min(this.limit, this.ratio + 0.075);
      this.recoveryDelay = 6;
      this.warmup = 0.5;
    }
    this.elapsed = 0;
    this.samples.length = 0;
    return this.ratio;
  }
}

// Frame pacing: draws no more than `cap` frames a second (0: every refresh),
// whatever the screen's rate: on a 120 Hz screen every other refresh, an even
// pace for half the work. Refreshes come a little early or late, so within
// `slack` ms is on time; after a stall it carries on from then rather than
// catching up in a burst.
export class FramePacer {
  constructor(cap = 60, slack = 2) {
    this.cap = cap;
    this.slack = slack;
    this.next = -Infinity;
  }
  // Whether to draw at this refresh (`time` in ms, as requestAnimationFrame
  // gives it).
  ready(time) {
    if (!(this.cap > 0)) return true;
    if (time < this.next - this.slack) return false;
    const budget = 1000 / this.cap;
    // Each frame's turn a fixed step after the last's, so the rate holds
    // even when the screen's refreshes do not divide it (144 Hz); a whole
    // frame or more behind (a stall), it starts again from now; and never
    // more than a frame ahead of now, or a screen a touch faster than 60 Hz
    // (60.05) would drop a frame every few seconds.
    this.next += budget;
    if (this.next < time) this.next = time + budget - this.slack;
    this.next = Math.min(this.next, time + budget);
    return true;
  }
}
