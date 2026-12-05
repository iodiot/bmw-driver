import { knockStrength } from './vehicle-audio.js';

// A gamepad's rumble: a jolt through the pad as a wheel drops into a hole or
// over a bump, a thump into a guardrail or another car (the harder the hit,
// the stronger and longer), and a steady buzz while the car scrapes along
// a rail. Hits are graded as their sounds are (see knockStrength).
export const hapticSettings = Object.freeze({
  // A pulse's length (ms) and the least time before the next one (s).
  crash: Object.freeze({ duration: 280, cooldown: 0.3 }),
  rail: Object.freeze({ duration: 180, cooldown: 0.3 }),
  jolt: Object.freeze({ duration: 90, cooldown: 0.08 }),
  // Sliding along a rail this fast (m/s) buzzes at full strength.
  scrapeFull: 20,
  // The buzz is renewed this often (s), each a little longer.
  buzzEvery: 0.1,
});

// What the pad does now: a `pulse` (strong and weak motors 0–1 and a
// length in ms) for a hit or a jolt, and how hard it `buzz`es (0–1) for a
// scrape. `jolt`: a wheel's sudden load (0–1, see road-jolt.js);
// `contact`: the car's contact with a rail or a car this frame, if any.
export function hapticFor({ jolt = 0, contact = null }) {
  let pulse = null;
  if (contact) {
    const kind = contact.traffic ? 'crash' : 'rail';
    const hit = knockStrength(kind, contact.impact ?? 0);
    if (hit > 0)
      pulse = {
        kind,
        strong: Math.min(1, 0.35 + 0.65 * hit),
        weak: Math.min(1, 0.3 + 0.7 * hit),
        duration: Math.round(hapticSettings[kind].duration * (0.6 + 0.4 * hit)),
      };
  }
  if (!pulse && jolt > 0)
    pulse = {
      kind: 'jolt',
      strong: 0.2 + 0.6 * jolt,
      weak: 0.1 + 0.35 * jolt,
      duration: hapticSettings.jolt.duration,
    };
  const buzz = contact ? Math.min(1, (contact.scrape ?? 0) / hapticSettings.scrapeFull) : 0;
  return { pulse, buzz: buzz > 0.05 ? buzz : 0 };
}

export class Haptics {
  constructor() {
    this.cooldown = 0;
    this.buzzIn = 0;
    this.pulses = 0;
  }
  // Each frame, with the pad (a Gamepad, or nothing) and what happened.
  step(dt, pad, happened) {
    this.cooldown -= dt;
    this.buzzIn -= dt;
    const actuator = pad?.vibrationActuator;
    if (!actuator?.playEffect) return;
    const { pulse, buzz } = hapticFor(happened);
    const play = (strong, weak, duration) =>
      actuator
        .playEffect('dual-rumble', {
          duration,
          strongMagnitude: strong,
          weakMagnitude: weak,
        })
        ?.catch?.(() => {});
    if (pulse && this.cooldown <= 0) {
      play(pulse.strong, pulse.weak, pulse.duration);
      this.cooldown = hapticSettings[pulse.kind].cooldown;
      this.buzzIn = pulse.duration / 1000;
      this.pulses++;
    } else if (buzz > 0 && this.buzzIn <= 0) {
      play(0.12 * buzz, 0.25 + 0.55 * buzz, Math.round(hapticSettings.buzzEvery * 1300));
      this.buzzIn = hapticSettings.buzzEvery;
    }
  }
}
