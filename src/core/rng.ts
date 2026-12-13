/**
 * Pure functional Mulberry32 deterministic PRNG utilities.
 * Zero Math.random() calls; callers thread the updated 32-bit state explicitly.
 */

/**
 * Advances the Mulberry32 PRNG state by one step and returns a float in [0, 1).
 */
export function nextRandom(state: number): { value: number; nextState: number } {
  const nextState = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

/**
 * Returns a deterministic floating-point sample in [min, max).
 */
export function randomRange(
  state: number,
  min: number,
  max: number,
): { value: number; nextState: number } {
  const { value, nextState } = nextRandom(state);
  return { value: min + value * (max - min), nextState };
}

/**
 * Returns a deterministic integer sample in [minInclusive, maxInclusive].
 */
export function randomInt(
  state: number,
  minInclusive: number,
  maxInclusive: number,
): { value: number; nextState: number } {
  const { value, nextState } = nextRandom(state);
  const span = maxInclusive - minInclusive + 1;
  return { value: minInclusive + Math.floor(value * span), nextState };
}
