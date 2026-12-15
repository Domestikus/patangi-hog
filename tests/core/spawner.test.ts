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
  const extraBob = Math.max(0, kite.bobAmplitude - 12);
  if (kite.kind === 'HAZARD') {
    expect(kite.baseY).toBeGreaterThanOrEqual(210 + extraBob - 1e-6);
    expect(kite.baseY).toBeLessThanOrEqual(370 - extraBob + 1e-6);
  } else {
    expect(kite.baseY).toBeGreaterThanOrEqual(120 + extraBob - 1e-6);
    expect(kite.baseY).toBeLessThanOrEqual(275 - extraBob + 1e-6);
  }
}

function checkCloudInvariantForPair(kite: RivalKite, cloudX: number): string | null {
  if (kite.lifecycle === 'SEVERED') {
    return null;
  }
  const aloftHeadX = kite.anchorX + kite.anchorOffsetX;
  const overlapsCloud =
    Math.abs(kite.headX - cloudX) <= 140 || Math.abs(aloftHeadX - cloudX) <= 140;
  if (!overlapsCloud) {
    return null;
  }
  const extraBob = Math.max(0, kite.bobAmplitude - 12);
  if (kite.kind === 'HAZARD') {
    if (kite.baseY < 305 + extraBob - 1e-6 || kite.baseY > 370 - extraBob + 1e-6) {
      return `Cloud-Hazard invariant violated: baseY=${kite.baseY}, extraBob=${extraBob}`;
    }
  } else if (kite.baseY < 175 + extraBob - 1e-6 || kite.baseY > 260 - extraBob + 1e-6) {
    return `Cloud-Target invariant violated: baseY=${kite.baseY}, extraBob=${extraBob}`;
  }
  return null;
}

function checkVerticalTransitionInvariant(
  newlySpawned: readonly RivalKite[],
  prevCorridorY: number,
  prevFormationX: number,
  nextScrollSpeed: number,
): string | null {
  if (newlySpawned.length === 0) {
    return null;
  }
  const spawnX = Math.min(...newlySpawned.map((k) => k.headX));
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
  const entryKite = newlySpawned[0]!;
  const entryCorridorY = entryKite.baseY + (entryKite.kind === 'HAZARD' ? -75 : 50);
  const deltaY = entryCorridorY - prevCorridorY;
  if (deltaY < 0 && -deltaY > maxUpDelta + 1e-6) {
    return `Upward transition cap violated: ${-deltaY} > ${maxUpDelta}`;
  }
  if (deltaY >= 0 && deltaY > maxDownDelta + 1e-6) {
    return `Downward transition cap violated: ${deltaY} > ${maxDownDelta}`;
  }
  return null;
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

  it('spawns zero rooftop launches before 8 s, unlocks gentle 0.78 s Launch Telegraphs at >= 8 s, and spawns zero Thunder Clouds across all of Morning (0-15 s)', () => {
    let sawLateMorningTelegraph = false;

    for (let seed = 1; seed <= 25; seed++) {
      let state = createRunState(seed * 13 + 5);
      for (let tick = 0; tick < 14 * 60 + 50; tick++) {
        // Keep Rig alive safely in mid-lane
        const shouldFlap = state.rig.kiteY > 240 && state.rig.kiteVy > 0;
        const res = stepRun(state, { flapPressed: shouldFlap }, DT);
        state = res.state;

        if (state.skyPhase !== 'MORNING') {
          break;
        }

        expect(state.thunderClouds).toHaveLength(0);
        if (state.runTimeSec < 8) {
          for (const kite of state.rivalKites) {
            expect(kite.lifecycle).not.toBe('TELEGRAPH');
          }
          for (const ev of res.events) {
            expect(ev.type).not.toBe('LAUNCH_TELEGRAPH');
          }
        } else {
          for (const kite of state.rivalKites) {
            if (kite.lifecycle === 'TELEGRAPH') {
              expect(kite.telegraphDuration).toBeCloseTo(0.78, 6);
              expect(kite.ascentDuration).toBeCloseTo(0.56, 6);
              expect(kite.driftSpeedFactor).toBe(1.0);
              sawLateMorningTelegraph = true;
            }
          }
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

    expect(sawLateMorningTelegraph).toBe(true);
  });
});

describe('Spawner 4 hard passability invariants, 13 archetypes & overdrive', () => {
  it('enforces all 4 dynamic Passability Invariants, zero back-to-back repeats, and exercises all 13 archetypes including 100-300 s overdrive across 600+ formations', () => {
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
          const transitionErr = checkVerticalTransitionInvariant(
            newlySpawnedKites,
            prevCorridorY,
            prevFormationX,
            nextScrollSpeed,
          );
          expect(transitionErr).toBeNull();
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
            expect(checkCloudInvariantForPair(kite, cloud.x)).toBeNull();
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
    expect(seenArchetypes.size).toBe(13);
    expect(tripleShapes.size).toBe(3);
    expect(sawStaggeredLauncher).toBe(true);
  });

  it('smoothly compresses overdrive gap, telegraph, ascent, and Thunder Cloud cadence past 100 s', () => {
    const runTimeSec = 400; // o = 1 - exp(-300 / 90) ≈ 0.9643
    const overdrive = 1 - Math.exp(-(runTimeSec - 100) / 90);
    const expectedTelegraph = 0.5 + (0.45 - 0.5) * overdrive;
    const expectedAscent = 0.44 + (0.4 - 0.44) * overdrive;
    const minExpectedGap = (0.74 + (0.64 - 0.74) * overdrive) * 0.78;
    const maxExpectedGap = (0.98 + (0.88 - 0.98) * overdrive) * 1.25;
    const minExpectedCloud = 5.0 + (4.2 - 5.0) * overdrive;
    const maxExpectedCloud = 7.6 + (6.4 - 7.6) * overdrive;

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
      headX: 740,
      headY: 240,
      baseY: 240, // < 305 -> violates Invariant #4 near x = 772
      anchorX: 660,
      anchorOffsetX: 80,
      manjaAngleRad: (18 * Math.PI) / 180,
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

  it('clamps incoming driftSpeedFactor so faster kites never close within 120 px of slower kites before x = 0', () => {
    const slowLead: RivalKite = {
      id: 50,
      kind: 'HAZARD',
      lifecycle: 'ALOFT',
      headX: 540,
      headY: 280,
      baseY: 280,
      anchorX: 460,
      anchorOffsetX: 80,
      manjaAngleRad: (20 * Math.PI) / 180,
      bobPhase: 0,
      bobAmplitude: 12,
      bobFrequency: 0.55,
      driftSpeedFactor: 0.92,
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

    const scrollSpeed = getScrollSpeed(20);
    for (let seed = 1; seed <= 30; seed++) {
      const state: RunState = {
        ...createRunState(seed),
        runTimeSec: 20,
        scrollSpeed,
        skyPhase: 'AFTERNOON',
        rivalKites: [slowLead],
        spawner: {
          ...createInitialSpawner(),
          openingSpawned: true,
          nextFormationTimer: 0,
          nextCloudTimer: 10,
          lastFormationX: 540,
          nextEntityId: 51,
        },
      };

      const res = stepSpawner(state, DT);
      const spawned = res.rivalKites.filter((k) => k.id >= 51);
      expect(spawned.length).toBeGreaterThanOrEqual(1);

      const entryKite = spawned[0]!;
      expect(entryKite.driftSpeedFactor).toBeGreaterThanOrEqual(0.92);
      if (entryKite.lifecycle === 'ALOFT') {
        const timeToZero = slowLead.headX / (scrollSpeed * slowLead.driftSpeedFactor);
        const entryAtZero = entryKite.headX - scrollSpeed * entryKite.driftSpeedFactor * timeToZero;
        expect(entryAtZero).toBeGreaterThanOrEqual(120 - 1e-5);
      }
    }
  });
});

describe('100-Seed Anti-Repetitiveness & Passability Audit', () => {
  it('passes 100-seed statistical diversity, kinetic variety, zero-overtake, and passability invariants across 0-180 s', () => {
    const ALL_ARCHETYPES: readonly ArchetypeId[] = [
      'single-hazard',
      'single-target',
      'double-target-swoop',
      'hazard-target-weave',
      'split-altitude-pair',
      'high-low-gate',
      'hazard-staircase',
      'rooftop-ambush',
      'target-feint-weave',
      'cloud-dive-swoop',
      'target-sandwich',
      'triple-slice-cascade',
      'twin-rooftop-stagger',
    ];
    const PHASE_ACTIVE_COUNTS: Record<SkyPhase, number> = {
      MORNING: 8,
      AFTERNOON: 10,
      GOLDEN_SUNSET: 13,
      NEON_NIGHT: 13,
    };
    const isSolo = (id: ArchetypeId): boolean =>
      id === 'single-hazard' || id === 'single-target';

    const overallSeen = new Set<ArchetypeId>();
    const phaseCounts: Record<SkyPhase, Map<ArchetypeId, number>> = {
      MORNING: new Map(),
      AFTERNOON: new Map(),
      GOLDEN_SUNSET: new Map(),
      NEON_NIGHT: new Map(),
    };
    const phaseTotals: Record<SkyPhase, number> = {
      MORNING: 0,
      AFTERNOON: 0,
      GOLDEN_SUNSET: 0,
      NEON_NIGHT: 0,
    };

    let totalSpawns = 0;
    let backToBackRepeats = 0;
    let soloToSoloTransitions = 0;

    let minBobAmp = Infinity;
    let maxBobAmp = -Infinity;
    let minBobFreq = Infinity;
    let maxBobFreq = -Infinity;
    let minAngleDeg = Infinity;
    let maxAngleDeg = -Infinity;
    let minDrift = Infinity;
    let maxDrift = -Infinity;

    for (let seed = 1; seed <= 100; seed++) {
      let state = createRunState(seed * 97 + 13);
      let prevArchetype: ArchetypeId | null = null;
      let prevSolo = false;
      let prevCorridorY = state.spawner.lastCorridorCenterY;
      let prevFormationX = state.spawner.lastFormationX;

      // Advance 0..180 s in 1/60 s ticks through spawner + horizontal drift
      for (let tick = 0; tick < 180 * 60; tick++) {
        const nextRunTimeSec = state.runTimeSec + DT;
        const nextSkyPhase = getSkyPhase(nextRunTimeSec);
        const nextScrollSpeed = getScrollSpeed(nextRunTimeSec);

        // Advance active rival kites and thunder clouds accurately
        const movedKites: RivalKite[] = [];
        for (const k of state.rivalKites) {
          const anchorX = k.anchorX - nextScrollSpeed * k.driftSpeedFactor * DT;
          if (k.lifecycle === 'TELEGRAPH') {
            const telegraphRemaining = k.telegraphRemaining - DT;
            const headX = anchorX;
            if (headX < -120) continue;
            if (telegraphRemaining <= 1e-9) {
              movedKites.push({
                ...k,
                lifecycle: 'ASCENDING',
                anchorX,
                headX,
                headY: PHYSICS.rooftopsY,
                telegraphRemaining: 0,
                ascentElapsed: 0,
              });
            } else {
              movedKites.push({ ...k, anchorX, headX, telegraphRemaining });
            }
          } else if (k.lifecycle === 'ASCENDING') {
            const ascentElapsed = k.ascentElapsed + DT;
            const p = k.ascentDuration > 0 ? Math.min(1, ascentElapsed / k.ascentDuration) : 1;
            const eased = 1 - Math.pow(1 - p, 3);
            const headY = PHYSICS.rooftopsY + (k.baseY - PHYSICS.rooftopsY) * eased;
            const headX = anchorX + (PHYSICS.rooftopsY - headY) * Math.tan(k.manjaAngleRad);
            if (headX < -120) continue;
            if (p >= 1) {
              movedKites.push({
                ...k,
                lifecycle: 'ALOFT',
                anchorX,
                headX: anchorX + k.anchorOffsetX,
                headY: k.baseY,
                ascentElapsed,
                bobPhase: -2 * Math.PI * k.bobFrequency * nextRunTimeSec,
              });
            } else {
              movedKites.push({ ...k, anchorX, headX, headY, ascentElapsed });
            }
          } else {
            const headX = anchorX + k.anchorOffsetX;
            if (headX < -120) continue;
            movedKites.push({ ...k, anchorX, headX });
          }
        }

        // Assert zero mid-sky kite overtakes among ALOFT kites ordered by spawn id
        let prevHeadX = -Infinity;
        let prevId = -1;
        for (let i = 0; i < movedKites.length; i++) {
          const k = movedKites[i]!;
          if (k.lifecycle === 'ALOFT' && k.headX > 0) {
            if (k.id > prevId) {
              if (k.headX < prevHeadX - 1e-6) {
                throw new Error(
                  `Overtake on seed=${seed} t=${nextRunTimeSec.toFixed(2)}: kite ${k.id} (${k.headX}) passed ${prevId} (${prevHeadX})`,
                );
              }
              prevHeadX = k.headX;
              prevId = k.id;
            }
          }
        }

        const movedClouds = state.thunderClouds
          .map((c) => ({ ...c, x: c.x - nextScrollSpeed * DT }))
          .filter((c) => c.x >= -120);

        const preStep: RunState = {
          ...state,
          runTimeSec: nextRunTimeSec,
          skyPhase: nextSkyPhase,
          scrollSpeed: nextScrollSpeed,
          rivalKites: movedKites,
          thunderClouds: movedClouds,
        };

        const prevLen = movedKites.length;
        const res = stepSpawner(preStep, DT);
        const newlySpawned = res.rivalKites.slice(prevLen);

        if (newlySpawned.length > 0) {
          const transitionErr = checkVerticalTransitionInvariant(
            newlySpawned,
            prevCorridorY,
            prevFormationX,
            nextScrollSpeed,
          );
          if (transitionErr !== null) {
            throw new Error(`seed=${seed} t=${nextRunTimeSec.toFixed(2)}: ${transitionErr}`);
          }
        }

        if (nextRunTimeSec < 8) {
          for (const k of newlySpawned) {
            expect(k.lifecycle).not.toBe('TELEGRAPH');
          }
        }

        for (const k of newlySpawned) {
          assertPassabilityInvariantsForKite(k);
          minBobAmp = Math.min(minBobAmp, k.bobAmplitude);
          maxBobAmp = Math.max(maxBobAmp, k.bobAmplitude);
          minBobFreq = Math.min(minBobFreq, k.bobFrequency);
          maxBobFreq = Math.max(maxBobFreq, k.bobFrequency);
          const angleDeg = (k.manjaAngleRad * 180) / Math.PI;
          minAngleDeg = Math.min(minAngleDeg, angleDeg);
          maxAngleDeg = Math.max(maxAngleDeg, angleDeg);
          minDrift = Math.min(minDrift, k.driftSpeedFactor);
          maxDrift = Math.max(maxDrift, k.driftSpeedFactor);
        }

        for (let ci = 0; ci < res.thunderClouds.length; ci++) {
          const cloud = res.thunderClouds[ci]!;
          for (let ki = 0; ki < res.rivalKites.length; ki++) {
            const err = checkCloudInvariantForPair(res.rivalKites[ki]!, cloud.x);
            if (err !== null) {
              throw new Error(err);
            }
          }
        }

        prevCorridorY = res.spawner.lastCorridorCenterY;
        prevFormationX = res.spawner.lastFormationX;

        const currentArchetype = res.spawner.recentArchetypes[0];
        if (newlySpawned.length > 0 && currentArchetype !== null && currentArchetype !== prevArchetype) {
          // Track formation archetype stats
          overallSeen.add(currentArchetype);
          phaseTotals[nextSkyPhase] += 1;
          const map = phaseCounts[nextSkyPhase];
          map.set(currentArchetype, (map.get(currentArchetype) ?? 0) + 1);

          totalSpawns += 1;
          if (prevArchetype !== null && currentArchetype === prevArchetype) {
            backToBackRepeats += 1;
          }
          const currSolo = isSolo(currentArchetype);
          if (prevArchetype !== null && prevSolo && currSolo) {
            soloToSoloTransitions += 1;
          }
          prevArchetype = currentArchetype;
          prevSolo = currSolo;
        } else if (newlySpawned.length > 0 && currentArchetype !== null && currentArchetype === prevArchetype) {
          // Catch any back-to-back repeat
          backToBackRepeats += 1;
        }

        state = {
          ...preStep,
          rivalKites: res.rivalKites,
          thunderClouds: res.thunderClouds,
          spawner: res.spawner,
          rngState: res.rngState,
        };
      }
    }

    // All 13 archetypes spawn
    expect(overallSeen.size).toBe(ALL_ARCHETYPES.length);
    for (const id of ALL_ARCHETYPES) {
      expect(overallSeen.has(id)).toBe(true);
    }

    // Normalized Shannon entropy >= 0.85 in every Sky Phase
    for (const phase of ['MORNING', 'AFTERNOON', 'GOLDEN_SUNSET', 'NEON_NIGHT'] as const) {
      const total = phaseTotals[phase];
      expect(total).toBeGreaterThan(0);
      let entropy = 0;
      for (const count of phaseCounts[phase].values()) {
        const p = count / total;
        if (p > 0) {
          entropy -= p * Math.log2(p);
        }
      }
      const normEntropy = entropy / Math.log2(PHASE_ACTIVE_COUNTS[phase]);
      expect(normEntropy).toBeGreaterThanOrEqual(0.85);
    }

    // Solo shares
    const soloShare = (phase: SkyPhase): number => {
      const map = phaseCounts[phase];
      const solo = (map.get('single-hazard') ?? 0) + (map.get('single-target') ?? 0);
      return solo / phaseTotals[phase];
    };
    expect(soloShare('MORNING')).toBeLessThanOrEqual(0.28);
    expect(soloShare('GOLDEN_SUNSET')).toBeLessThanOrEqual(0.16);
    expect(soloShare('NEON_NIGHT')).toBeLessThanOrEqual(0.16);

    // Zero back-to-back repeats & <= 15% SOLO -> SOLO transitions
    expect(backToBackRepeats).toBe(0);
    expect(soloToSoloTransitions / totalSpawns).toBeLessThanOrEqual(0.15);

    // Kinetic variety spans
    expect(minBobAmp).toBeLessThanOrEqual(7);
    expect(maxBobAmp).toBeGreaterThanOrEqual(21);
    expect(minBobFreq).toBeLessThanOrEqual(0.45);
    expect(maxBobFreq).toBeGreaterThanOrEqual(0.88);
    expect(minAngleDeg).toBeLessThanOrEqual(12);
    expect(maxAngleDeg).toBeGreaterThanOrEqual(26);
    expect(minDrift).toBeLessThan(0.96);
    expect(maxDrift).toBeGreaterThan(1.04);
  });
});
