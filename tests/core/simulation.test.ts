import { describe, expect, it } from 'vitest';
import { PHYSICS, PLAYFIELD } from '../../src/core/constants';
import { createInitialRig } from '../../src/core/rig';
import { createInitialScore } from '../../src/core/scoring';
import { createRunState, stepRun } from '../../src/core/simulation';
import { createInitialSpawner, getScrollSpeed } from '../../src/core/spawner';
import type { RivalKite, RunEvent, RunState, ThunderCloud } from '../../src/core/types';

const DT = PLAYFIELD.fixedDt;

function makeAloftKite(overrides: Partial<RivalKite> = {}): RivalKite {
  const baseY = overrides.baseY ?? 200;
  const manjaAngleRad = overrides.manjaAngleRad ?? (20 * Math.PI) / 180;
  const anchorOffsetX = (PHYSICS.rooftopsY - baseY) * Math.tan(manjaAngleRad);
  const headX = overrides.headX ?? 400;
  return {
    id: 1,
    kind: 'TARGET',
    lifecycle: 'ALOFT',
    headX,
    headY: baseY,
    baseY,
    anchorX: headX - anchorOffsetX,
    anchorOffsetX,
    manjaAngleRad,
    bobPhase: 0,
    bobAmplitude: 12,
    bobFrequency: 0.55,
    driftSpeedFactor: 1.0,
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

describe('stepRun simulation loop', () => {
  it('produces bit-for-bit identical RunState after 600 ticks for identical seed and inputs', () => {
    let stateA = createRunState(404);
    let stateB = createRunState(404);
    const eventsA: RunEvent[] = [];
    const eventsB: RunEvent[] = [];

    for (let tick = 0; tick < 600; tick++) {
      const flap = tick === 0 || tick % 19 === 0;
      const resA = stepRun(stateA, { flapPressed: flap }, DT);
      const resB = stepRun(stateB, { flapPressed: flap }, DT);
      stateA = resA.state;
      stateB = resB.state;
      eventsA.push(...resA.events);
      eventsB.push(...resB.events);
    }

    expect(stateA).toEqual(stateB);
    expect(eventsA).toEqual(eventsB);
  });

  it('emits SKY_PHASE_CHANGE exactly once when crossing 15 s, 35 s, and 60 s thresholds', () => {
    const thresholds = [
      { startTime: 14.95, expectedPhase: 'AFTERNOON' },
      { startTime: 34.95, expectedPhase: 'GOLDEN_SUNSET' },
      { startTime: 59.95, expectedPhase: 'NEON_NIGHT' },
    ] as const;

    for (const { startTime, expectedPhase } of thresholds) {
      let state: RunState = {
        ...createRunState(101),
        runTimeSec: startTime,
        scrollSpeed: getScrollSpeed(startTime),
        skyPhase:
          expectedPhase === 'AFTERNOON'
            ? 'MORNING'
            : expectedPhase === 'GOLDEN_SUNSET'
              ? 'AFTERNOON'
              : 'GOLDEN_SUNSET',
        spawner: {
          ...createInitialSpawner(),
          openingSpawned: true,
          nextFormationTimer: 10,
          nextCloudTimer: 10,
        },
      };

      const phaseEvents: RunEvent[] = [];
      for (let i = 0; i < 10; i++) {
        const res = stepRun(state, { flapPressed: i % 4 === 0 }, DT);
        state = res.state;
        phaseEvents.push(...res.events.filter((e) => e.type === 'SKY_PHASE_CHANGE'));
      }

      expect(phaseEvents).toEqual([{ type: 'SKY_PHASE_CHANGE', phase: expectedPhase }]);
      expect(state.skyPhase).toBe(expectedPhase);
    }
  });

  it('runs rooftop-ambush lifecycle from non-collidable TELEGRAPH through easeOutCubic ASCENDING into seamless ALOFT bob', () => {
    const baseY = 280;
    const angleRad = (20 * Math.PI) / 180;
    const anchorOffsetX = (PHYSICS.rooftopsY - baseY) * Math.tan(angleRad);
    const telegraphDuration = 0.7;
    const ascentDuration = 0.55;

    let state: RunState = {
      ...createRunState(202),
      runTimeSec: 25,
      scrollSpeed: getScrollSpeed(25),
      skyPhase: 'AFTERNOON',
      rig: {
        ...createInitialRig(),
        kiteX: 718,
        kiteY: 380,
        theta: 0,
        hogX: 718,
        hogY: 464, // hog clears rooftops (464 + 13 = 477 < 480) while overlapping TELEGRAPH kite at (720, 480)
      },
      rivalKites: [
        {
          id: 7,
          kind: 'HAZARD',
          lifecycle: 'TELEGRAPH',
          headX: PLAYFIELD.width,
          headY: PHYSICS.rooftopsY,
          baseY,
          anchorX: PLAYFIELD.width,
          anchorOffsetX,
          manjaAngleRad: angleRad,
          bobPhase: 0,
          bobAmplitude: 18,
          bobFrequency: 0.8,
          driftSpeedFactor: 1.0,
          telegraphRemaining: telegraphDuration,
          telegraphDuration,
          ascentElapsed: 0,
          ascentDuration,
          severedTime: 0,
          severedRotation: 0,
          severedVx: 0,
          severedVy: 0,
          snapPoint: null,
        },
      ],
      spawner: {
        ...createInitialSpawner(),
        openingSpawned: true,
        nextFormationTimer: 20,
        nextCloudTimer: 20,
      },
    };

    // During TELEGRAPH, kite stays at rooftopsY and does not collide with Rig
    const telegraphStep = stepRun(state, { flapPressed: true }, DT);
    state = telegraphStep.state;
    expect(state.isGameOver).toBe(false);
    expect(state.rivalKites[0]?.lifecycle).toBe('TELEGRAPH');
    expect(state.rivalKites[0]?.headY).toBe(PHYSICS.rooftopsY);

    // Move Rig safely out of the way and advance through remaining TELEGRAPH
    state = { ...state, rig: createInitialRig() };
    for (let i = 0; i < 41; i++) {
      state = stepRun(state, { flapPressed: i % 15 === 0 }, DT).state;
    }
    expect(state.rivalKites[0]?.lifecycle).toBe('ASCENDING');

    // Step midway through ASCENDING and check easeOutCubic + manja angle alignment
    for (let i = 0; i < 16; i++) {
      state = stepRun(state, { flapPressed: i % 15 === 0 }, DT).state;
    }
    const midKite = state.rivalKites[0]!;
    expect(midKite.lifecycle).toBe('ASCENDING');
    const pMid = Math.min(1, midKite.ascentElapsed / midKite.ascentDuration);
    const expectedY =
      PHYSICS.rooftopsY + (baseY - PHYSICS.rooftopsY) * (1 - Math.pow(1 - pMid, 3));
    expect(midKite.headY).toBeCloseTo(expectedY, 6);
    expect(midKite.headX).toBeCloseTo(
      midKite.anchorX + (PHYSICS.rooftopsY - midKite.headY) * Math.tan(angleRad),
      6,
    );

    // Finish ASCENDING -> ALOFT with continuous zero-jump transition
    let lastAscentY = midKite.headY;
    while (state.rivalKites[0]?.lifecycle === 'ASCENDING') {
      lastAscentY = state.rivalKites[0].headY;
      state = stepRun(state, { flapPressed: true }, DT).state;
    }
    const firstAloft = state.rivalKites[0]!;
    expect(firstAloft.lifecycle).toBe('ALOFT');
    expect(firstAloft.headY).toBeCloseTo(baseY, 3);
    expect(Math.abs(firstAloft.headY - lastAscentY)).toBeLessThan(6);
  });

  it('converts a sliced Target Kite to SEVERED in Phase A so Phase B skips its body collision on the same tick', () => {
    // Player Kite at (165, 225) after 1 non-flap step moves slightly down; place Target Kite head
    // ~24 px above Player Kite (< 29 px body hitbox) while Target Manja passes within 22.5 px slice radius
    const target = makeAloftKite({
      id: 42,
      kind: 'TARGET',
      headX: PLAYFIELD.kiteX + 4,
      baseY: PLAYFIELD.initialKiteY - 23,
      headY: PLAYFIELD.initialKiteY - 23,
      manjaAngleRad: (20 * Math.PI) / 180,
    });

    const state: RunState = {
      ...createRunState(101),
      rivalKites: [target],
      spawner: {
        ...createInitialSpawner(),
        openingSpawned: true,
        nextFormationTimer: 10,
      },
    };

    const res = stepRun(state, { flapPressed: false }, DT);
    expect(res.state.isGameOver).toBe(false);
    expect(res.state.rivalKites[0]?.lifecycle).toBe('SEVERED');
    expect(res.state.score.slices).toBe(1);
    expect(res.events.some((e) => e.type === 'SLICE')).toBe(true);
    expect(res.events.some((e) => e.type === 'GAME_OVER')).toBe(false);
  });

  it('treats stepRun as a pure no-op returning empty events once isGameOver is true', () => {
    const gameOverState: RunState = {
      ...createRunState(101),
      runTimeSec: 12.5,
      distancePx: 3250,
      score: {
        ...createInitialScore(),
        distancePoints: 125,
        totalScore: 125,
      },
      isGameOver: true,
      gameOverCause: 'rooftops',
      gameOverPoint: { x: 165, y: PHYSICS.rooftopsY },
    };

    const res = stepRun(gameOverState, { flapPressed: true }, DT);
    expect(res.state).toEqual(gameOverState);
    expect(res.events).toEqual([]);
  });

  it('culls off-screen Rival Kites, off-screen Thunder Clouds, and expired Severed Kites', () => {
    const offscreenKite = makeAloftKite({ id: 1, headX: -125 });
    const expiredSevered = makeAloftKite({
      id: 2,
      lifecycle: 'SEVERED',
      headX: 300,
      headY: 200,
      severedTime: 2.5,
    });
    const highSevered = makeAloftKite({
      id: 3,
      lifecycle: 'SEVERED',
      headX: 300,
      headY: -125,
      severedTime: 0.5,
    });
    const activeKite = makeAloftKite({ id: 4, headX: 500 });

    const offscreenCloud: ThunderCloud = {
      id: 5,
      x: -125,
      y: 80,
      halfLength: 28,
      radius: 24,
    };
    const activeCloud: ThunderCloud = {
      id: 6,
      x: 600,
      y: 80,
      halfLength: 28,
      radius: 24,
    };

    const state: RunState = {
      ...createRunState(101),
      rivalKites: [offscreenKite, expiredSevered, highSevered, activeKite],
      thunderClouds: [offscreenCloud, activeCloud],
      spawner: {
        ...createInitialSpawner(),
        openingSpawned: true,
        nextFormationTimer: 10,
      },
    };

    const res = stepRun(state, { flapPressed: true }, DT);
    expect(res.state.rivalKites.map((k) => k.id)).toEqual([4]);
    expect(res.state.thunderClouds.map((c) => c.id)).toEqual([6]);
  });

  it('advances non-SEVERED Rival Kites by scrollSpeed * driftSpeedFactor * dt and bobs using per-kite bobAmplitude and bobFrequency', () => {
    const fastKite = makeAloftKite({
      id: 10,
      headX: 500,
      baseY: 220,
      bobPhase: 0,
      bobAmplitude: 20,
      bobFrequency: 0.85,
      driftSpeedFactor: 1.08,
    });
    const slowKite = makeAloftKite({
      id: 11,
      headX: 400,
      baseY: 220,
      bobPhase: 0,
      bobAmplitude: 7,
      bobFrequency: 0.45,
      driftSpeedFactor: 0.93,
    });

    const state: RunState = {
      ...createRunState(101),
      runTimeSec: 1.0,
      scrollSpeed: getScrollSpeed(1.0),
      rivalKites: [fastKite, slowKite],
      spawner: {
        ...createInitialSpawner(),
        openingSpawned: true,
        nextFormationTimer: 10,
      },
    };

    const res = stepRun(state, { flapPressed: false }, DT);
    const nextRunTimeSec = 1.0 + DT;
    const expectedScroll = getScrollSpeed(nextRunTimeSec);
    const fastOut = res.state.rivalKites.find((k) => k.id === 10)!;
    const slowOut = res.state.rivalKites.find((k) => k.id === 11)!;

    expect(fastOut.headX).toBeCloseTo(500 - expectedScroll * 1.08 * DT, 6);
    expect(slowOut.headX).toBeCloseTo(400 - expectedScroll * 0.93 * DT, 6);
    expect(fastOut.headY).toBeCloseTo(
      220 + Math.sin(2 * Math.PI * 0.85 * nextRunTimeSec) * 20,
      6,
    );
    expect(slowOut.headY).toBeCloseTo(
      220 + Math.sin(2 * Math.PI * 0.45 * nextRunTimeSec) * 7,
      6,
    );
  });
});
