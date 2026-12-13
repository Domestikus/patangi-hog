import { describe, expect, it } from 'vitest';
import { PHYSICS, PLAYFIELD } from '../../src/core/constants';
import { createInitialRig } from '../../src/core/rig';
import { createInitialScore } from '../../src/core/scoring';
import {
  createInitialSpawner,
  getScrollSpeed,
  getSkyPhase,
  stepSpawner,
} from '../../src/core/spawner';
import { createRunState, stepRun } from '../../src/core/simulation';
import type { ArchetypeId, RivalKite, RunState, SkyPhase } from '../../src/core/types';

const DT = PLAYFIELD.fixedDt;

function assertPassabilityInvariantsForKite(kite: RivalKite): void {
  if (kite.kind === 'HAZARD') {
    expect(kite.baseY).toBeGreaterThanOrEqual(210);
    expect(kite.baseY).toBeLessThanOrEqual(370);
  } else {
    expect(kite.baseY).toBeGreaterThanOrEqual(120);
    expect(kite.baseY).toBeLessThanOrEqual(275);
  }
}

describe('Sky Phase escalation and scroll speed curve', () => {
  it('maps runTimeSec to the exact SkyPhase thresholds', () => {
    const cases: Array<[number, SkyPhase]> = [
      [0, 'MORNING'],
      [10, 'MORNING'],
      [19.99, 'MORNING'],
      [20, 'AFTERNOON'],
      [44.99, 'AFTERNOON'],
      [45, 'GOLDEN_SUNSET'],
      [69.99, 'GOLDEN_SUNSET'],
      [70, 'NEON_NIGHT'],
      [130, 'NEON_NIGHT'],
      [200, 'NEON_NIGHT'],
    ];

    for (const [t, expected] of cases) {
      expect(getSkyPhase(t)).toBe(expected);
    }
  });

  it('ramps scrollSpeed linearly across phases and caps at 430 for t >= 130 s', () => {
    expect(getScrollSpeed(0)).toBeCloseTo(260, 8);
    expect(getScrollSpeed(10)).toBeCloseTo(275, 8);
    expect(getScrollSpeed(20)).toBeCloseTo(290, 8);
    expect(getScrollSpeed(45)).toBeCloseTo(335, 8);
    expect(getScrollSpeed(70)).toBeCloseTo(385, 8);
    expect(getScrollSpeed(130)).toBeCloseTo(430, 8);
    expect(getScrollSpeed(200)).toBeCloseTo(430, 8);
  });
});

describe('Opening beat and Morning phase rules', () => {
  it('keeps 0.0-1.1 s clear, emits one welcoming Target Kite at t >= 1.1 s, and starts archetypes 1.5 s later', () => {
    let state = createRunState(101);

    // 0.0 to < 1.1 s (65 ticks = 1.0833 s): zero obstacles
    for (let tick = 0; tick < 65; tick++) {
      const res = stepRun(state, { flapPressed: tick % 25 === 0 }, DT);
      state = res.state;
      expect(state.rivalKites).toHaveLength(0);
      expect(state.thunderClouds).toHaveLength(0);
    }

    // Tick 66 (1.10 s): welcoming aloft Target Kite spawns
    const openingStep = stepRun(state, { flapPressed: false }, DT);
    state = openingStep.state;
    expect(state.runTimeSec).toBeGreaterThanOrEqual(1.1);
    expect(state.rivalKites).toHaveLength(1);
    const welcome = state.rivalKites[0]!;
    expect(welcome.kind).toBe('TARGET');
    expect(welcome.lifecycle).toBe('ALOFT');
    expect(welcome.headX).toBeCloseTo(PLAYFIELD.width + 24, 6);
    expect(welcome.baseY).toBeGreaterThanOrEqual(165);
    expect(welcome.baseY).toBeLessThanOrEqual(225);
    expect(state.spawner.openingSpawned).toBe(true);
    expect(state.spawner.nextFormationTimer).toBeCloseTo(1.5, 6);

    // Next 89 ticks (~1.483 s): no second formation yet
    for (let tick = 0; tick < 89; tick++) {
      const res = stepRun(state, { flapPressed: tick % 22 === 0 }, DT);
      state = res.state;
      expect(state.rivalKites.length).toBeLessThanOrEqual(1);
    }

    // One more tick crosses 1.5 s after opening -> first archetype formation spawns
    const firstArchetypeStep = stepRun(state, { flapPressed: false }, DT);
    state = firstArchetypeStep.state;
    expect(state.rivalKites.length).toBeGreaterThanOrEqual(2);
  });

  it('spawns zero telegraphed rooftop launches and zero Thunder Clouds during Morning (0-20 s)', () => {
    for (const seed of [11, 22, 33, 44]) {
      let state = createRunState(seed);
      for (let tick = 0; tick < 19 * 60; tick++) {
        // Keep Rig alive safely in mid-lane
        const shouldFlap = state.rig.kiteY > 240 && state.rig.kiteVy > 0;
        const res = stepRun(state, { flapPressed: shouldFlap }, DT);
        state = res.state;

        expect(state.thunderClouds).toHaveLength(0);
        for (const kite of state.rivalKites) {
          expect(kite.lifecycle).not.toBe('TELEGRAPH');
        }
        for (const ev of res.events) {
          expect(ev.type).not.toBe('LAUNCH_TELEGRAPH');
        }

        // Prevent game over from spoiling full 19s spawner check
        if (state.isGameOver) {
          state = {
            ...state,
            isGameOver: false,
            gameOverCause: null,
            gameOverPoint: null,
            rig: createInitialRig(),
          };
        }
      }
    }
  });
});

describe('Spawner 4 hard passability invariants & anti-repetition', () => {
  it('enforces all 4 Passability Invariants and zero back-to-back archetype repeats across 500+ formations', () => {
    let totalFormations = 0;

    for (const seed of [101, 202, 303, 777]) {
      let state = createRunState(seed);
      // Advance directly into seeded progression across all 4 Sky Phases
      let formationsThisSeed = 0;
      let prevRecent0: ArchetypeId | null = null;
      let prevCorridorY = state.spawner.lastCorridorCenterY;
      let prevFormationX = state.spawner.lastFormationX;

      while (formationsThisSeed < 140) {
        const nextRunTimeSec = state.runTimeSec + DT;
        const nextSkyPhase = getSkyPhase(nextRunTimeSec);
        const nextScrollSpeed = getScrollSpeed(nextRunTimeSec);

        // Scroll existing entities left at nextScrollSpeed so spawner checks realistic screen positions
        const movedKites = state.rivalKites
          .map((k) => ({
            ...k,
            anchorX: k.anchorX - nextScrollSpeed * DT,
            headX: k.headX - nextScrollSpeed * DT,
          }))
          .filter((k) => k.headX >= -120);
        const movedClouds = state.thunderClouds
          .map((c) => ({
            ...c,
            x: c.x - nextScrollSpeed * DT,
          }))
          .filter((c) => c.x >= -120);

        const preStep: RunState = {
          ...state,
          runTimeSec: nextRunTimeSec,
          skyPhase: nextSkyPhase,
          scrollSpeed: nextScrollSpeed,
          rivalKites: movedKites,
          thunderClouds: movedClouds,
        };

        const beforeIds = new Set(movedKites.map((k) => k.id));
        const res = stepSpawner(preStep, DT);

        const newlySpawnedKites = res.rivalKites.filter((k) => !beforeIds.has(k.id));

        // Detect new archetype formation (excluding the opening welcoming kite)
        const archetypeChanged =
          res.spawner.recentArchetypes[0] !== null &&
          res.spawner.recentArchetypes[0] !== prevRecent0;
        if (newlySpawnedKites.length > 0 && res.spawner.recentArchetypes[0] !== null) {
          formationsThisSeed++;
          totalFormations++;

          // 2-step anti-repetition: never repeats back-to-back
          expect(archetypeChanged).toBe(true);
          expect(res.spawner.recentArchetypes[0]).not.toBe(prevRecent0);
          prevRecent0 = res.spawner.recentArchetypes[0];

          // Invariant #3: vertical transition cap on corridor center delta
          const spawnX = Math.min(...newlySpawnedKites.map((k) => k.headX));
          const dtTransition = Math.max(
            0.25,
            (spawnX - (prevFormationX - nextScrollSpeed * DT)) / nextScrollSpeed,
          );
          const maxUpDelta = 0.7 * (200 * dtTransition);
          const maxDownDelta =
            0.7 *
            Math.min(
              0.5 * PHYSICS.gravity * dtTransition * dtTransition,
              PHYSICS.maxFallSpeed * dtTransition,
            );

          const entryKite = newlySpawnedKites[0]!;
          const entryCorridorY =
            entryKite.baseY + (entryKite.kind === 'HAZARD' ? -75 : 50);
          const deltaY = entryCorridorY - prevCorridorY;
          if (deltaY < 0) {
            expect(-deltaY).toBeLessThanOrEqual(maxUpDelta + 1e-6);
          } else {
            expect(deltaY).toBeLessThanOrEqual(maxDownDelta + 1e-6);
          }
        }

        // Invariants #1 and #2 on every spawned kite
        for (const kite of newlySpawnedKites) {
          assertPassabilityInvariantsForKite(kite);
        }

        // Invariant #4 on every active kite & active cloud pair
        for (const cloud of res.thunderClouds) {
          expect(cloud.y).toBeGreaterThanOrEqual(66);
          expect(cloud.y).toBeLessThanOrEqual(92);

          for (const kite of res.rivalKites) {
            if (kite.lifecycle === 'SEVERED') {
              continue;
            }
            const aloftHeadX = kite.anchorX + kite.anchorOffsetX;
            const overlapsCloud =
              Math.abs(kite.headX - cloud.x) <= 140 || Math.abs(aloftHeadX - cloud.x) <= 140;
            if (overlapsCloud) {
              if (kite.kind === 'HAZARD') {
                expect(kite.baseY).toBeGreaterThanOrEqual(305);
              } else {
                expect(kite.baseY).toBeGreaterThanOrEqual(175);
                expect(kite.baseY).toBeLessThanOrEqual(260);
              }
            }
          }
        }

        prevCorridorY = res.spawner.lastCorridorCenterY;
        prevFormationX = res.spawner.lastFormationX;

        state = {
          ...preStep,
          rivalKites: res.rivalKites,
          thunderClouds: res.thunderClouds,
          spawner: res.spawner,
          rngState: res.rngState,
        };
      }
    }

    expect(totalFormations).toBeGreaterThanOrEqual(500);
  });

  it('defers Thunder Cloud spawning by 0.35 s when an active Rival Kite within +/-140 px would violate Invariant #4', () => {
    const conflictingHazard: RivalKite = {
      id: 99,
      kind: 'HAZARD',
      lifecycle: 'ALOFT',
      headX: 980,
      headY: 240,
      baseY: 240, // < 305 -> violates Invariant #4 near x = 1012
      anchorX: 900,
      anchorOffsetX: 80,
      manjaAngleRad: (18 * Math.PI) / 180,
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
    };

    const state: RunState = {
      seed: 101,
      rngState: 123456,
      runTimeSec: 25,
      distancePx: 6500,
      scrollSpeed: getScrollSpeed(25),
      skyPhase: 'AFTERNOON',
      rig: createInitialRig(),
      rivalKites: [conflictingHazard],
      thunderClouds: [],
      score: createInitialScore(),
      spawner: {
        ...createInitialSpawner(),
        openingSpawned: true,
        nextFormationTimer: 5.0,
        nextCloudTimer: 0,
        nextEntityId: 100,
      },
      isGameOver: false,
      gameOverCause: null,
      gameOverPoint: null,
    };

    const res = stepSpawner(state, DT);
    expect(res.thunderClouds).toHaveLength(0);
    expect(res.spawner.nextCloudTimer).toBeCloseTo(0.35, 6);
  });
});
