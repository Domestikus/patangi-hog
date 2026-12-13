import { describe, expect, it } from 'vitest';
import { nextRandom, randomInt, randomRange } from '../../src/core/rng';

describe('deterministic PRNG (mulberry32)', () => {
  it('produces identical sequences from identical seeds', () => {
    const seqA: number[] = [];
    const seqB: number[] = [];

    let stateA = 101;
    let stateB = 101;
    for (let i = 0; i < 32; i++) {
      const resA = nextRandom(stateA);
      const resB = nextRandom(stateB);
      seqA.push(resA.value);
      seqB.push(resB.value);
      stateA = resA.nextState;
      stateB = resB.nextState;
    }

    expect(seqA).toEqual(seqB);
  });

  it('always yields values strictly in [0, 1)', () => {
    let state = 0;
    for (let i = 0; i < 1000; i++) {
      const res = nextRandom(state);
      expect(res.value).toBeGreaterThanOrEqual(0);
      expect(res.value).toBeLessThan(1);
      state = res.nextState;
    }
  });

  it('diverges for distinct seeds', () => {
    const seqA: number[] = [];
    const seqB: number[] = [];

    let stateA = 101;
    let stateB = 202;
    for (let i = 0; i < 8; i++) {
      const resA = nextRandom(stateA);
      const resB = nextRandom(stateB);
      seqA.push(resA.value);
      seqB.push(resB.value);
      stateA = resA.nextState;
      stateB = resB.nextState;
    }

    expect(seqA).not.toEqual(seqB);
  });

  it('maps randomRange into [min, max) deterministically', () => {
    let state = 303;
    for (let i = 0; i < 200; i++) {
      const res = randomRange(state, 165, 225);
      expect(res.value).toBeGreaterThanOrEqual(165);
      expect(res.value).toBeLessThan(225);
      state = res.nextState;
    }
  });

  it('maps randomInt inclusively across [minInclusive, maxInclusive]', () => {
    let state = 404;
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const res = randomInt(state, 1, 4);
      expect(Number.isInteger(res.value)).toBe(true);
      expect(res.value).toBeGreaterThanOrEqual(1);
      expect(res.value).toBeLessThanOrEqual(4);
      seen.add(res.value);
      state = res.nextState;
    }
    expect(seen).toEqual(new Set([1, 2, 3, 4]));
  });
});
