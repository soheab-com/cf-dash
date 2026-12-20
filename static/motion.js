// Motion helpers: springs for anything that moves and can be grabbed, and the iOS rubber band
// for drags pulled past their end. Timed CSS curves stay for fades and entrances (motion.css).

export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export const RUBBER_BAND_COEFFICIENT = 0.55;

/** How far a thing moves when pulled `pull` past its end, given its size `dimension`. */
export function rubberBand(pull, dimension, coefficient = RUBBER_BAND_COEFFICIENT) {
  if (dimension <= 0 || pull === 0) return 0;
  const offset = (1 - 1 / ((coefficient * Math.abs(pull)) / dimension + 1)) * dimension;
  return pull < 0 ? -offset : offset;
}

/** `value` followed 1:1 between `min` and `max`, rubber-banded beyond them. */
export function rubberBanded(value, min, max, dimension) {
  if (value > max) return max + rubberBand(value - max, dimension);
  if (value < min) return min - rubberBand(min - value, dimension);
  return value;
}

/**
 * A value that springs towards its target and can be retargeted mid-flight, keeping its speed.
 * `response` is in seconds; `dampingRatio` 1 means no overshoot. `onRest` runs when it settles.
 */
export function createSpring(initial, onUpdate, { response = 0.35, dampingRatio = 1 } = {}) {
  const stiffness = ((2 * Math.PI) / response) ** 2;
  const damping = (4 * Math.PI * dampingRatio) / response;
  let value = initial, velocity = 0, target = initial, frame = 0, last = 0, onRest = null;

  const settle = () => {
    value = target; velocity = 0; frame = 0;
    onUpdate(value);
    const done = onRest; onRest = null; done?.();
  };
  const step = (now) => {
    const dt = Math.min((now - last) / 1000, 1 / 30); // a stalled tab doesn't fling it
    last = now;
    for (let i = 0; i < 4; i++) {                      // substeps keep stiff springs stable
      const h = dt / 4;
      velocity += (-stiffness * (value - target) - damping * velocity) * h;
      value += velocity * h;
    }
    if (Math.abs(velocity) < 1 && Math.abs(value - target) < 0.1) return settle();
    onUpdate(value);
    frame = requestAnimationFrame(step);
  };

  return {
    /** Spring to `next`. Pass the gesture's release velocity (units per second) after a drag. */
    to(next, releaseVelocity, rest = null) {
      target = next;
      onRest = rest;
      if (releaseVelocity !== undefined) velocity = releaseVelocity;
      if (reducedMotion.matches) { cancelAnimationFrame(frame); return settle(); }
      if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
    },
    /** Jump with no motion: during a drag, and under reduced motion. */
    set(next) {
      cancelAnimationFrame(frame); frame = 0; onRest = null;
      value = target = next; velocity = 0; onUpdate(value);
    },
    stop() { cancelAnimationFrame(frame); frame = 0; onRest = null; },
    get value() { return value; },
    get moving() { return frame !== 0; },
  };
}

/** Release velocity in px per second from recent {y, t} samples (last ~100 ms). */
export function velocityOf(samples) {
  const now = samples.at(-1);
  if (!now) return 0;
  const from = samples.find(s => now.t - s.t <= 100) || now;
  const dt = (now.t - from.t) / 1000;
  return dt > 0 ? (now.y - from.y) / dt : 0;
}
