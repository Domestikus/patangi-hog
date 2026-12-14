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
  it('maps runTimeSec to the exact SkyPhase thresholds (0 / 15 / 35 / 60 s)', () => {
    const cases: Array<[number, SkyPhase]> = [
      [0, 'MORNING'],
      [14.9, 'MORNING'],
      [15, 'AFTERNOON'],
      [34.99, 'AFTERNOON'],
      [35, 'GOLDEN_SUNSET'],
      [59.99, 'GOLDEN_SUNSET'],
      [60, 'NEON_NIGHT'],
      [100, 'NEON_NIGHT'],
      [200, 'NEON_NIGHT'],
    ];

    for (const [t, expected] of cases) {
      expect(getSkyPhase(t)).toBe(expected);
    }
  });

  it('ramps scrollSpeed linearly across phases and approaches 520 px/s asymptotically in post-100s overdrive', () => {
    expect(getScrollSpeed(0)).toBeCloseTo(260, 8);
    expect(getScrollSpeed(15)).toBeCloseTo(295, 8);
    expect(getScrollSpeed(35)).toBeCloseTo(345, 8);
    expect(getScrollSpeed(60)).toBeCloseTo(400, 8);
    expect(getScrollSpeed(100)).toBeCloseTo(450, 8);
    expect(getScrollSpeed(190)).toBeCloseTo(450 + 70 * (1 - Math.exp(-1)), 8);
    expect(getScrollSpeed(600)).toBeCloseTo(450 + 70 * (1 - Math.exp(-500 / 90)), 8);

    // Strictly monotonic past 100 s and strictly bounded < 520 px/s
    let prev = getScrollSpeed(100);
    for (const t of [110, 150, 190, 300, 600]) {
      const speed = getScrollSpeed(t);
      expect(speed).toBeGreaterThan(prev);
      expect(speed).toBeLessThan(520);
      prev = speed;
    }
  });
});

describe('Opening beat and Morning phase rules', () => {
  it('rolls openingDelaySec in [0.85, 1.25] s, keeps runway clear, spawns a fair opening pattern, and varies across 50 seeds', () => {
    const signatures = new Set<string>();
    const delays: number[] = [];

    for (let seed = 1; seed <= 50; seed++) {
      let state = createRunState(seed * 17 + 3);
      expect(state.spawner.openingDelaySec).toBeNull();

      // Tick 1 establishes seeded openingDelaySec
      state = stepRun(state, { flapPressed: true }, DT).state;
      const delay = state.spawner.openingDelaySec;
      expect(delay).not.toBeNull();
      expect(delay!).toBeGreaterThanOrEqual(0.85);
      expect(delay!).toBeLessThanOrEqual(1.25);
      delays.push(delay!);

      // Clear until runTimeSec reaches openingDelaySec
      while (!state.spawner.openingSpawned && state.runTimeSec + DT < delay!) {
        state = stepRun(state, { flapPressed: state.rig.kiteY > 235 && state.rig.kiteVy > 0 }, DT).state;
        expect(state.rivalKites).toHaveLength(0);
        expect(state.thunderClouds).toHaveLength(0);
      }

      // Advance until opening beat spawns
      while (!state.spawner.openingSpawned) {
        state = stepRun(state, { flapPressed: state.rig.kiteY > 235 && state.rig.kiteVy > 0 }, DT).state;
      }

      expect(state.runTimeSec).toBeGreaterThanOrEqual(delay!);
      expect(state.thunderClouds).toHaveLength(0);
      expect(state.rivalKites.length).toBeGreaterThanOrEqual(1);
      expect(state.rivalKites.length).toBeLessThanOrEqual(2);

      for (const kite of state.rivalKites) {
        expect(kite.lifecycle).toBe('ALOFT');
        assertPassabilityInvariantsForKite(kite);
      }

      const minSpawnX = Math.min(...state.rivalKites.map((k) => k.headX));
      const maxSpawnX = Math.max(
        ...state.rivalKites.map((k) => Math.max(k.headX, k.anchorX + k.anchorOffsetX)),
      );
      const formationSpanSec = Math.max(0, (maxSpawnX - minSpawnX) / state.scrollSpeed);
      expect(state.spawner.nextFormationTimer).toBeGreaterThanOrEqual(formationSpanSec + 1.25 - 1e-6);
      expect(state.spawner.nextFormationTimer).toBeLessThanOrEqual(formationSpanSec + 1.55 + 1e-6);

      const sig = state.rivalKites
        .map((k) => `${k.kind}:${k.baseY < 245 ? 'HIGH' : 'LOW'}`)
        .join('->');
      signatures.add(sig);
    }

    // Multiple distinct opening delays and opening pattern shapes occur across 50 seeds
    expect(new Set(delays.map((d) => d.toFixed(3))).size).toBeGreaterThan(10);
    expect(signatures.size).toBeGreaterThanOrEqual(3);
  });

  it('spawns zero telegraphed rooftop launches and zero Thunder Clouds during Morning (0-15 s)', () => {
    for (const seed of [11, 22, 33, 44]) {
      let state = createRunState(seed);
      for (let tick = 0; tick < 14 * 60; tick++) {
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

        // Prevent game over from spoiling full Morning spawner check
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

describe('Spawner 4 hard passability invariants, 10 archetypes & overdrive', () => {
  it('enforces all 4 Passability Invariants, zero back-to-back repeats, and exercises all 10 archetypes including 100-300 s overdrive across 600+ formations', () => {
    let totalFormations = 0;
    const seenArchetypes = new Set<ArchetypeId>();
    const tripleShapes = new Set<'DESC' | 'ASC' | 'V'>();
    let sawStaggeredLauncher = false;

    for (const seed of [101, 202, 303, 777]) {
      let state = createRunState(seed);
      let formationsThisSeed = 0;
      let prevRecent0: ArchetypeId | null = null;
      let prevCorridorY = state.spawner.lastCorridorCenterY;
      let prevFormationX = state.spawner.lastFormationX;

      while (formationsThisSeed < 170 || state.runTimeSec < 160) {
        // Jump into 100-300 s overdrive once we reach 120 formations on a seed
        let nextRunTimeSec = state.runTimeSec + DT;
        if (formationsThisSeed === 120 && nextRunTimeSec < 100) {
          nextRunTimeSec = 100;
        }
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

        // Detect new archetype formation (excluding the opening beat)
        const currentArchetype = res.spawner.recentArchetypes[0];
        const archetypeChanged =
          currentArchetype !== null && currentArchetype !== prevRecent0;
        if (newlySpawnedKites.length > 0 && currentArchetype !== null) {
          formationsThisSeed++;
          totalFormations++;
          seenArchetypes.add(currentArchetype);

          if (currentArchetype === 'triple-slice-cascade' && newlySpawnedKites.length === 3) {
            const [k1, k2, k3] = newlySpawnedKites;
            const d1 = k2!.baseY - k1!.baseY;
            const d2 = k3!.baseY - k2!.baseY;
            if (d1 > 0 && d2 > 0) {
              tripleShapes.add('DESC');
            } else if (d1 < 0 && d2 < 0) {
              tripleShapes.add('ASC');
            } else if (d1 > 0 && d2 < 0) {
              tripleShapes.add('V');
            }
          }

          if (currentArchetype === 'twin-rooftop-stagger' && newlySpawnedKites.length === 2) {
            const [k1, k2] = newlySpawnedKites;
            expect(k1!.lifecycle).toBe('TELEGRAPH');
            expect(k2!.lifecycle).toBe('TELEGRAPH');
            expect(k1!.anchorX).toBeCloseTo(PLAYFIELD.width, 6);
            expect(k2!.anchorX).toBeGreaterThan(PLAYFIELD.width);
            const offsetX = k2!.anchorX - PLAYFIELD.width;
            expect(k2!.telegraphRemaining).toBeCloseTo(
              k2!.telegraphDuration + offsetX / Math.max(1, nextScrollSpeed),
              6,
            );
            sawStaggeredLauncher = true;
          }

          // 2-step anti-repetition: never repeats back-to-back
          expect(archetypeChanged).toBe(true);
          expect(currentArchetype).not.toBe(prevRecent0);
          prevRecent0 = currentArchetype;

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

    expect(totalFormations).toBeGreaterThanOrEqual(600);
    expect(seenArchetypes.size).toBe(10);
    expect(tripleShapes.size).toBe(3);
    expect(sawStaggeredLauncher).toBe(true);
  });

  it('smoothly compresses overdrive gap, telegraph, ascent, and Thunder Cloud cadence past 100 s', () => {
    const runTimeSec = 400; // o = 1 - exp(-300 / 90) ≈ 0.9643
    const overdrive = 1 - Math.exp(-(runTimeSec - 100) / 90);
    const expectedTelegraph = 0.5 + (0.45 - 0.5) * overdrive;
    const expectedAscent = 0.44 + (0.4 - 0.44) * overdrive;
    const minExpectedGap = 0.78 + (0.64 - 0.78) * overdrive;
    const maxExpectedGap = 1.04 + (0.88 - 1.04) * overdrive;
    const minExpectedCloud = 5.2 + (4.2 - 5.2) * overdrive;
    const maxExpectedCloud = 8.0 + (6.4 - 8.0) * overdrive;

    let sawOverdriveLauncher = false;
    let sawOverdriveCloud = false;
    const scrollSpeed = getScrollSpeed(runTimeSec);

    for (let seed = 1; seed <= 40; seed++) {
      const state: RunState = {
        ...createRunState(seed),
        runTimeSec,
        scrollSpeed,
        skyPhase: 'NEON_NIGHT',
        spawner: {
          ...createInitialSpawner(),
          openingSpawned: true,
          nextFormationTimer: 0,
          nextCloudTimer: 0,
        },
      };

      const res = stepSpawner(state, DT);
      const minSpawnX = Math.min(...res.rivalKites.map((k) => k.headX));
      const maxSpawnX = Math.max(
        ...res.rivalKites.map((k) => Math.max(k.headX, k.anchorX + k.anchorOffsetX)),
      );
      const formationSpanSec = Math.max(0, (maxSpawnX - minSpawnX) / scrollSpeed);
      const gap = res.spawner.nextFormationTimer - formationSpanSec;

      expect(gap).toBeGreaterThanOrEqual(minExpectedGap - 1e-6);
      expect(gap).toBeLessThanOrEqual(maxExpectedGap + 1e-6);

      for (const kite of res.rivalKites) {
        if (kite.lifecycle === 'TELEGRAPH') {
          expect(kite.telegraphDuration).toBeCloseTo(expectedTelegraph, 6);
          expect(kite.ascentDuration).toBeCloseTo(expectedAscent, 6);
          sawOverdriveLauncher = true;
        }
      }

      if (res.thunderClouds.length > 0) {
        expect(res.spawner.nextCloudTimer).toBeGreaterThanOrEqual(minExpectedCloud - 1e-6);
        expect(res.spawner.nextCloudTimer).toBeLessThanOrEqual(maxExpectedCloud + 1e-6);
        sawOverdriveCloud = true;
      }
    }

    expect(sawOverdriveLauncher).toBe(true);
    expect(sawOverdriveCloud).toBe(true);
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
