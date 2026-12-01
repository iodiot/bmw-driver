// Two touches of the camera that cost nothing to draw.

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// The eye adapting, as the exposure: out of daylight into the tunnel the
// picture is dark at first and brightens as the eye gets used to it; back
// out, daylight dazzles for a moment and settles. (At night the lit tunnel
// is the bright place, and the other way round.) The open road keeps the
// base exposure.
export class EyeAdaptation {
  constructor(base = 0.9) {
    this.base = base;
    this.adapted = 1;
  }
  reset() {
    this.adapted = 1;
  }
  // How bright the scene is about the eye, with `cover` (0–1) of the
  // tunnel over it and `daylight` (0–1) outside.
  static light(cover, daylight) {
    const inside = 1.4 + (0.32 - 1.4) * daylight;
    return 1 + (inside - 1) * cover;
  }
  // Advances by dt; returns the exposure.
  step(dt, cover, daylight) {
    const light = EyeAdaptation.light(cover, daylight);
    // Used to the dark more slowly than to the light.
    const tau = light < this.adapted ? 1.3 : 0.55;
    this.adapted += (light - this.adapted) * (1 - Math.exp(-Math.max(0, dt) / tau));
    return this.base * clamp(Math.pow(this.adapted, -0.45), 0.6, 1.8);
  }
}

// How much wider the view opens (degrees) at `speed` (m/s): nothing below
// about 50 km/h, some 2° at 130 and 6° by 250.
export const speedFov = (speed) => 6 * smoothstep(14, 70, Math.abs(speed));
