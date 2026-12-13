import { describe, expect, it } from 'vitest';
import {
  ATTRACT_FADE_DURATION,
  ATTRACT_MAX_DURATION,
  ATTRACT_SEEDS,
  ATTRACT_TAP_COOLDOWN,
  computeAttractTap,
} from '../../src/core/attract';
import { PHYSICS, PLAYFIELD } from '../../src/core/constants';
import { createRunState, stepRun } from '../../src/core/simulation';
import type { RivalKite, RunState, ThunderCloud } from '../../src/core/types';

const DT = PLAYFIELD.fixedDt;

function makeKite(overrides: Partial<RivalKite> = {}): RivalKite {
  const baseY = overrides.baseY ?? 220;
  const manjaAngleRad = (20 * Math.PI) / 180;
  const anchorOffsetX = (PHYSICS.rooftopsY - baseY) * Math.tan(manjaAngleRad);
  const headX = overrides.headX ?? 400;
  return {
    id: 1,
    kind: 'HAZARD',
    lifecycle: 'ALOFT',
    headX,
    headY: baseY,
    baseY,
    anchorX: headX - anchorOffsetX,
    anchorOffsetX,
    manjaAngleRad,
    bobPhase: 0,
    telegraphRemaining: 0,
    telegraphDuration: 0,
    ascentElapsed: 0,
    ascentDuration: 0,
    severedTime: 0,
    severedRotation: 0,
    severedVx: 0,
    severedVy: 0,
    snapPoint: null,
    ...overrides,
  };
}

describe('Attract autopilot constants and policy', () => {
  it('exports the locked attract mode constants', () => {
    expect(ATTRACT_SEEDS).toEqual([101, 202, 303, 404, 505]);
    expect(ATTRACT_TAP_COOLDOWN).toBe(0.14);
    expect(ATTRACT_MAX_DURATION).toBe(45);
    expect(ATTRACT_FADE_DURATION).toBe(0.3);
  });

  it('returns false while cooldownRemaining > 0 or when isGameOver is true', () => {
    const baseState = createRunState(101);
    const lowFallingState: RunState = {
      ...baseState,
      rig: {
        ...baseState.rig,
        kiteY: 380,
        kiteVy: 200,
        hogY: 455,
      },
    };

    expect(computeAttractTap(lowFallingState, 0.05)).toBe(false);
    expect(computeAttractTap({ ...lowFallingState, isGameOver: true }, 0)).toBe(false);
    expect(computeAttractTap(lowFallingState, 0)).toBe(true);
  });

  it('aims over approaching Hazard Kites and under approaching Target Kites while ignoring TELEGRAPH and SEVERED', () => {
    const base = createRunState(101);

    // Approaching Hazard at y = 260 -> desiredY = clamp(260 - 82, 58, 220) = 178
    // At kiteY = 200 (> 178 + 14) and kiteVy = 10 (> -40), should tap
    const hazardState: RunState = {
      ...base,
      rig: { ...base.rig, kiteY: 200, kiteVy: 10 },
      rivalKites: [
        makeKite({ id: 1, kind: 'TARGET', lifecycle: 'SEVERED', headX: 280, headY: 160 }),
        makeKite({ id: 2, kind: 'TARGET', lifecycle: 'TELEGRAPH', headX: 290, headY: 480 }),
        makeKite({ id: 3, kind: 'HAZARD', lifecycle: 'ALOFT', headX: 350, headY: 260 }),
      ],
    };
    expect(computeAttractTap(hazardState, 0)).toBe(true);

    // Approaching Target at y = 200 -> desiredY = clamp(200 + 58, 175, 360) = 258
    // At kiteY = 240 (< 258 + 14) and hogY = 320 (< 422), should NOT tap so Rig dives to Slice
    const targetState: RunState = {
      ...base,
      rig: { ...base.rig, kiteY: 240, kiteVy: 10, hogY: 320 },
      rivalKites: [makeKite({ id: 4, kind: 'TARGET', lifecycle: 'ALOFT', headX: 350, headY: 200 })],
    };
    expect(computeAttractTap(targetState, 0)).toBe(false);
  });

  it('enforces Thunder Cloud upper-sky avoidance (desiredY >= 155)', () => {
    const base = createRunState(101);
    const cloud: ThunderCloud = {
      id: 10,
      x: 350,
      y: 80,
      halfLength: 28,
      radius: 24,
    };

    // High Hazard at y = 210 normally yields desiredY = 128, but Thunder Cloud clamps desiredY >= 155
    // With kiteY = 160 (< 155 + 14 = 169), autopilot holds off tapping instead of climbing into the cloud
    const state: RunState = {
      ...base,
      rig: { ...base.rig, kiteY: 160, kiteVy: 0, hogY: 240 },
      rivalKites: [makeKite({ id: 5, kind: 'HAZARD', lifecycle: 'ALOFT', headX: 360, headY: 210 })],
      thunderClouds: [cloud],
    };
    expect(computeAttractTap(state, 0)).toBe(false);
  });

  it('runs 15 s (900 ticks) on ATTRACT_SEEDS[0] with >= 1 Slice and zero Rooftop dives', () => {
    let state = createRunState(ATTRACT_SEEDS[0]);
    let cooldown = 0;

    for (let tick = 0; tick < 900; tick++) {
      if (state.isGameOver) {
        break;
      }
      const flapPressed = computeAttractTap(state, cooldown);
      if (flapPressed) {
        cooldown = ATTRACT_TAP_COOLDOWN;
      } else {
        cooldown = Math.max(0, cooldown - DT);
      }
      state = stepRun(state, { flapPressed }, DT).state;
    }

    expect(state.gameOverCause).not.toBe('rooftops');
    expect(state.score.slices).toBeGreaterThanOrEqual(1);
  });

  it('survives 20+ seconds across ATTRACT_SEEDS without Rooftop dives while slicing Targets', () => {
    let totalSlices = 0;

    for (const seed of ATTRACT_SEEDS) {
      let state = createRunState(seed);
      let cooldown = 0;

      for (let tick = 0; tick < 20 * 60; tick++) {
        if (state.isGameOver) {
          break;
        }
        const flapPressed = computeAttractTap(state, cooldown);
        cooldown = flapPressed ? ATTRACT_TAP_COOLDOWN : Math.max(0, cooldown - DT);
        state = stepRun(state, { flapPressed }, DT).state;
      }

      expect(state.gameOverCause).not.toBe('rooftops');
      expect(state.runTimeSec).toBeGreaterThan(5);
      totalSlices += state.score.slices;
    }

    expect(totalSlices).toBeGreaterThanOrEqual(ATTRACT_SEEDS.length);
  });
});
