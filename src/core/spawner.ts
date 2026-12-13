import { PHYSICS, PLAYFIELD, SKY_PHASE_THRESHOLDS } from './constants';
import { nextRandom, randomRange } from './rng';
import type {
  ArchetypeId,
  RivalKite,
  RivalKiteKind,
  RunEvent,
  RunState,
  SkyPhase,
  SpawnerState,
  ThunderCloud,
} from './types';

interface PhaseTuning {
  interFormationGap: readonly [number, number];
  telegraphDuration: number;
  ascentDuration: number;
  cloudCadence: readonly [number, number] | null;
  weights: Readonly<Record<ArchetypeId, number>>;
}

interface KiteBlueprint {
  kind: RivalKiteKind;
  offsetX: number;
  baseY: number;
  isRooftopLauncher?: boolean;
  anchorX?: number;
  telegraphDelaySec?: number;
}

const ARCHETYPE_ORDER: readonly ArchetypeId[] = [
  'single-hazard',
  'single-target',
  'double-target-swoop',
  'hazard-target-weave',
  'hazard-staircase',
  'rooftop-ambush',
  'target-sandwich',
  'triple-slice-cascade',
];

const PHASE_TUNING: Readonly<Record<SkyPhase, PhaseTuning>> = {
  MORNING: {
    interFormationGap: [1.45, 1.85],
    telegraphDuration: 0,
    ascentDuration: 0,
    cloudCadence: null,
    weights: {
      'single-hazard': 35,
      'single-target': 30,
      'double-target-swoop': 15,
      'hazard-target-weave': 20,
      'hazard-staircase': 0,
      'rooftop-ambush': 0,
      'target-sandwich': 0,
      'triple-slice-cascade': 0,
    },
  },
  AFTERNOON: {
    interFormationGap: [1.2, 1.55],
    telegraphDuration: 0.7,
    ascentDuration: 0.55,
    cloudCadence: [10.0, 14.0],
    weights: {
      'single-hazard': 18,
      'single-target': 18,
      'double-target-swoop': 15,
      'hazard-target-weave': 20,
      'hazard-staircase': 15,
      'rooftop-ambush': 14,
      'target-sandwich': 0,
      'triple-slice-cascade': 0,
    },
  },
  GOLDEN_SUNSET: {
    interFormationGap: [0.95, 1.3],
    telegraphDuration: 0.6,
    ascentDuration: 0.5,
    cloudCadence: [7.0, 10.0],
    weights: {
      'single-hazard': 12,
      'single-target': 8,
      'double-target-swoop': 12,
      'hazard-target-weave': 16,
      'hazard-staircase': 18,
      'rooftop-ambush': 14,
      'target-sandwich': 14,
      'triple-slice-cascade': 6,
    },
  },
  NEON_NIGHT: {
    interFormationGap: [0.8, 1.1],
    telegraphDuration: 0.5,
    ascentDuration: 0.45,
    cloudCadence: [5.5, 8.5],
    weights: {
      'single-hazard': 10,
      'single-target': 6,
      'double-target-swoop': 10,
      'hazard-target-weave': 14,
      'hazard-staircase': 20,
      'rooftop-ambush': 16,
      'target-sandwich': 16,
      'triple-slice-cascade': 8,
    },
  },
};

const BOB_FREQUENCY_HZ = 0.55;
const BOB_AMPLITUDE_PX = 12;
const SPAWN_X = PLAYFIELD.width + 24;
const CLOUD_SPAWN_X = PLAYFIELD.width + 52;
const CLOUD_HALF_LENGTH = 28;
const CLOUD_RADIUS = 24;
const CLOUD_CONFLICT_HALF_SPAN_X = 140;
const CLOUD_CONFLICT_DEFER_SEC = 0.35;

const HAZARD_MIN_Y = 210;
const HAZARD_MAX_Y = 370;
const HAZARD_CLOUD_MIN_Y = 305;

const TARGET_MIN_Y = 120;
const TARGET_MAX_Y = 275;
const TARGET_CLOUD_MIN_Y = 175;
const TARGET_CLOUD_MAX_Y = 260;

const HAZARD_CORRIDOR_OFFSET = -75;
const TARGET_CORRIDOR_OFFSET = 50;

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getCorridorCenterY(kind: RivalKiteKind, baseY: number): number {
  return baseY + (kind === 'HAZARD' ? HAZARD_CORRIDOR_OFFSET : TARGET_CORRIDOR_OFFSET);
}

function clampBaseYToPhaseInvariants(kind: RivalKiteKind, baseY: number): number {
  return kind === 'HAZARD'
    ? clamp(baseY, HAZARD_MIN_Y, HAZARD_MAX_Y)
    : clamp(baseY, TARGET_MIN_Y, TARGET_MAX_Y);
}

function kiteOverlapsCloudZone(
  headX: number,
  aloftHeadX: number,
  cloudX: number,
): boolean {
  return (
    Math.abs(headX - cloudX) <= CLOUD_CONFLICT_HALF_SPAN_X ||
    Math.abs(aloftHeadX - cloudX) <= CLOUD_CONFLICT_HALF_SPAN_X
  );
}

function enforceCloudNonTrapForKite(
  kind: RivalKiteKind,
  baseY: number,
  headX: number,
  aloftHeadX: number,
  thunderClouds: readonly ThunderCloud[],
): number {
  for (const cloud of thunderClouds) {
    if (kiteOverlapsCloudZone(headX, aloftHeadX, cloud.x)) {
      if (kind === 'HAZARD') {
        return clamp(baseY, HAZARD_CLOUD_MIN_Y, HAZARD_MAX_Y);
      }
      return clamp(baseY, TARGET_CLOUD_MIN_Y, TARGET_CLOUD_MAX_Y);
    }
  }
  return baseY;
}

function hasCloudConflict(
  cloudX: number,
  rivalKites: readonly RivalKite[],
): boolean {
  for (const kite of rivalKites) {
    if (kite.lifecycle === 'SEVERED') {
      continue;
    }
    const aloftHeadX = kite.anchorX + kite.anchorOffsetX;
    if (!kiteOverlapsCloudZone(kite.headX, aloftHeadX, cloudX)) {
      continue;
    }
    if (kite.kind === 'HAZARD' && kite.baseY < HAZARD_CLOUD_MIN_Y) {
      return true;
    }
    if (
      kite.kind === 'TARGET' &&
      (kite.baseY < TARGET_CLOUD_MIN_Y || kite.baseY > TARGET_CLOUD_MAX_Y)
    ) {
      return true;
    }
  }
  return false;
}

function pickArchetype(
  rngState: number,
  phase: SkyPhase,
  recentArchetypes: readonly [ArchetypeId | null, ArchetypeId | null],
): { archetype: ArchetypeId; nextState: number } {
  const weights = PHASE_TUNING[phase].weights;
  let totalWeight = 0;
  const effectiveWeights: Array<{ id: ArchetypeId; weight: number }> = [];

  for (const id of ARCHETYPE_ORDER) {
    let w = weights[id];
    if (w <= 0) {
      continue;
    }
    if (recentArchetypes[0] === id) {
      w = 0;
    } else if (recentArchetypes[1] === id) {
      w *= 0.35;
    }
    if (w > 0) {
      effectiveWeights.push({ id, weight: w });
      totalWeight += w;
    }
  }

  if (totalWeight <= 0 || effectiveWeights.length === 0) {
    return { archetype: 'single-target', nextState: rngState };
  }

  const { value, nextState } = nextRandom(rngState);
  let threshold = value * totalWeight;
  for (const entry of effectiveWeights) {
    threshold -= entry.weight;
    if (threshold <= 0) {
      return { archetype: entry.id, nextState };
    }
  }

  const lastEntry = effectiveWeights[effectiveWeights.length - 1];
  return { archetype: lastEntry ? lastEntry.id : 'single-target', nextState };
}

function generateArchetypeBlueprints(
  rngState: number,
  archetype: ArchetypeId,
  phase: SkyPhase,
  scrollSpeed: number,
): { blueprints: KiteBlueprint[]; nextState: number } {
  let rng = rngState;
  const sample = (min: number, max: number): number => {
    const res = randomRange(rng, min, max);
    rng = res.nextState;
    return res.value;
  };

  switch (archetype) {
    case 'single-hazard': {
      return {
        blueprints: [{ kind: 'HAZARD', offsetX: 0, baseY: sample(HAZARD_MIN_Y, HAZARD_MAX_Y) }],
        nextState: rng,
      };
    }
    case 'single-target': {
      return {
        blueprints: [{ kind: 'TARGET', offsetX: 0, baseY: sample(TARGET_MIN_Y, TARGET_MAX_Y) }],
        nextState: rng,
      };
    }
    case 'double-target-swoop': {
      const spacing = scrollSpeed * sample(0.3, 0.45);
      const baseY1 = sample(130, 250);
      const modeRoll = sample(0, 1);
      let delta = 0;
      if (modeRoll < 0.35) {
        delta = -sample(25, 45);
      } else if (modeRoll > 0.65) {
        delta = sample(25, 45);
      }
      const baseY2 = clamp(baseY1 + delta, 130, 250);
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: 0, baseY: baseY1 },
          { kind: 'TARGET', offsetX: spacing, baseY: baseY2 },
        ],
        nextState: rng,
      };
    }
    case 'hazard-target-weave': {
      const spacing = scrollSpeed * sample(0.68, 0.82);
      const hazardY = sample(285, 355);
      const targetY = sample(130, 220);
      const hazardFirst = sample(0, 1) < 0.5;
      return {
        blueprints: hazardFirst
          ? [
              { kind: 'HAZARD', offsetX: 0, baseY: hazardY },
              { kind: 'TARGET', offsetX: spacing, baseY: targetY },
            ]
          : [
              { kind: 'TARGET', offsetX: 0, baseY: targetY },
              { kind: 'HAZARD', offsetX: spacing, baseY: hazardY },
            ],
        nextState: rng,
      };
    }
    case 'hazard-staircase': {
      const spacing = scrollSpeed * sample(0.72, 0.86);
      const stepUp = sample(0, 1) < 0.5;
      const baseY1 = stepUp ? sample(275, 370) : sample(210, 305);
      const deltaY = stepUp ? -sample(55, 80) : sample(55, 95);
      const baseY2 = clamp(baseY1 + deltaY, HAZARD_MIN_Y, HAZARD_MAX_Y);
      return {
        blueprints: [
          { kind: 'HAZARD', offsetX: 0, baseY: baseY1 },
          { kind: 'HAZARD', offsetX: spacing, baseY: baseY2 },
        ],
        nextState: rng,
      };
    }
    case 'rooftop-ambush': {
      const pairedAllowed = phase === 'GOLDEN_SUNSET' || phase === 'NEON_NIGHT';
      const isPaired = pairedAllowed && sample(0, 1) >= 0.5;
      if (!isPaired) {
        const kind: RivalKiteKind = sample(0, 1) < 0.6 ? 'HAZARD' : 'TARGET';
        return {
          blueprints: [
            {
              kind,
              offsetX: 0,
              baseY: sample(230, 330),
              isRooftopLauncher: true,
              anchorX: PLAYFIELD.width,
              telegraphDelaySec: 0,
            },
          ],
          nextState: rng,
        };
      }
      const delaySec = 0.55;
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: 0, baseY: sample(145, 220) },
          {
            kind: 'HAZARD',
            offsetX: scrollSpeed * delaySec,
            baseY: sample(250, 330),
            isRooftopLauncher: true,
            anchorX: PLAYFIELD.width + scrollSpeed * delaySec,
            telegraphDelaySec: delaySec,
          },
        ],
        nextState: rng,
      };
    }
    case 'target-sandwich': {
      const leg1 = scrollSpeed * sample(0.68, 0.78);
      const leg2 = scrollSpeed * sample(0.68, 0.78);
      return {
        blueprints: [
          { kind: 'HAZARD', offsetX: 0, baseY: sample(265, 330) },
          { kind: 'TARGET', offsetX: leg1, baseY: sample(210, 240) },
          { kind: 'HAZARD', offsetX: leg1 + leg2, baseY: sample(265, 330) },
        ],
        nextState: rng,
      };
    }
    case 'triple-slice-cascade': {
      const step1 = sample(120, 135);
      const step2 = sample(120, 135);
      const baseY1 = sample(125, 155);
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: 0, baseY: baseY1 },
          { kind: 'TARGET', offsetX: step1, baseY: baseY1 + 45 },
          { kind: 'TARGET', offsetX: step1 + step2, baseY: baseY1 + 90 },
        ],
        nextState: rng,
      };
    }
  }
}

function buildRivalKite(
  id: number,
  blueprint: KiteBlueprint,
  baseY: number,
  manjaAngleRad: number,
  bobPhase: number,
  runTimeSec: number,
  phase: SkyPhase,
): { kite: RivalKite; telegraphEvent?: RunEvent } {
  const anchorOffsetX = (PHYSICS.rooftopsY - baseY) * Math.tan(manjaAngleRad);

  if (blueprint.isRooftopLauncher) {
    const tuning = PHASE_TUNING[phase];
    const delay = blueprint.telegraphDelaySec ?? 0;
    const telegraphDuration = tuning.telegraphDuration + delay;
    const anchorX = blueprint.anchorX ?? PLAYFIELD.width;
    return {
      kite: {
        id,
        kind: blueprint.kind,
        lifecycle: 'TELEGRAPH',
        headX: anchorX,
        headY: PHYSICS.rooftopsY,
        baseY,
        anchorX,
        anchorOffsetX,
        manjaAngleRad,
        bobPhase,
        telegraphRemaining: telegraphDuration,
        telegraphDuration,
        ascentElapsed: 0,
        ascentDuration: tuning.ascentDuration,
        severedTime: 0,
        severedRotation: 0,
        severedVx: 0,
        severedVy: 0,
        snapPoint: null,
      },
      telegraphEvent: {
        type: 'LAUNCH_TELEGRAPH',
        kiteId: id,
        kind: blueprint.kind,
        anchorX,
      },
    };
  }

  const headX = SPAWN_X + blueprint.offsetX;
  const anchorX = headX - anchorOffsetX;
  const headY =
    baseY + Math.sin(2 * Math.PI * BOB_FREQUENCY_HZ * runTimeSec + bobPhase) * BOB_AMPLITUDE_PX;

  return {
    kite: {
      id,
      kind: blueprint.kind,
      lifecycle: 'ALOFT',
      headX,
      headY,
      baseY,
      anchorX,
      anchorOffsetX,
      manjaAngleRad,
      bobPhase,
      telegraphRemaining: 0,
      telegraphDuration: 0,
      ascentElapsed: 0,
      ascentDuration: 0,
      severedTime: 0,
      severedRotation: 0,
      severedVx: 0,
      severedVy: 0,
      snapPoint: null,
    },
  };
}

/**
 * Maps elapsed run time in seconds to the active Sky Phase.
 */
export function getSkyPhase(runTimeSec: number): SkyPhase {
  if (runTimeSec >= SKY_PHASE_THRESHOLDS.NEON_NIGHT) {
    return 'NEON_NIGHT';
  }
  if (runTimeSec >= SKY_PHASE_THRESHOLDS.GOLDEN_SUNSET) {
    return 'GOLDEN_SUNSET';
  }
  if (runTimeSec >= SKY_PHASE_THRESHOLDS.AFTERNOON) {
    return 'AFTERNOON';
  }
  return 'MORNING';
}

/**
 * Computes the linear-ramped horizontal scroll speed (px/s) for the given run time,
 * capping at 430 px/s for t >= 130 s.
 */
export function getScrollSpeed(runTimeSec: number): number {
  if (runTimeSec <= 0) {
    return 260;
  }
  if (runTimeSec < 20) {
    return 260 + (290 - 260) * (runTimeSec / 20);
  }
  if (runTimeSec < 45) {
    return 290 + (335 - 290) * ((runTimeSec - 20) / 25);
  }
  if (runTimeSec < 70) {
    return 335 + (385 - 335) * ((runTimeSec - 45) / 25);
  }
  if (runTimeSec < 130) {
    return 385 + (430 - 385) * ((runTimeSec - 70) / 60);
  }
  return 430;
}

/**
 * Returns the initial SpawnerState at Run start (t = 0).
 */
export function createInitialSpawner(): SpawnerState {
  return {
    openingSpawned: false,
    nextFormationTimer: 0,
    nextCloudTimer: 0,
    lastCorridorCenterY: PLAYFIELD.initialKiteY,
    lastFormationX: PLAYFIELD.width,
    recentArchetypes: [null, null],
    nextEntityId: 1,
  };
}

/**
 * Advances spawner timers and emits opening beat, 8-archetype formations,
 * and independent Thunder Clouds while enforcing all 4 Hard Passability Invariants.
 */
export function stepSpawner(
  state: RunState,
  dt: number,
): {
  rivalKites: RivalKite[];
  thunderClouds: ThunderCloud[];
  spawner: SpawnerState;
  rngState: number;
  events: RunEvent[];
} {
  let rngState = state.rngState;
  const rivalKites = [...state.rivalKites];
  const thunderClouds = [...state.thunderClouds];
  const events: RunEvent[] = [];

  let openingSpawned = state.spawner.openingSpawned;
  let nextFormationTimer = state.spawner.nextFormationTimer;
  let nextCloudTimer = state.spawner.nextCloudTimer;
  let lastCorridorCenterY = state.spawner.lastCorridorCenterY;
  let lastFormationX = state.spawner.lastFormationX - state.scrollSpeed * dt;
  let recentArchetypes: [ArchetypeId | null, ArchetypeId | null] = [
    ...state.spawner.recentArchetypes,
  ];
  let nextEntityId = state.spawner.nextEntityId;

  // 1. Opening beat (0.0-1.1 s clear runway -> welcoming aloft Target Kite -> 1.5 s delay)
  if (!openingSpawned) {
    if (state.runTimeSec >= 1.1) {
      const baseYRes = randomRange(rngState, 165, 225);
      rngState = baseYRes.nextState;
      const angleRes = randomRange(rngState, 15, 24);
      rngState = angleRes.nextState;
      const bobRes = randomRange(rngState, 0, Math.PI * 2);
      rngState = bobRes.nextState;

      const { kite } = buildRivalKite(
        nextEntityId++,
        { kind: 'TARGET', offsetX: 0, baseY: baseYRes.value },
        baseYRes.value,
        degToRad(angleRes.value),
        bobRes.value,
        state.runTimeSec,
        state.skyPhase,
      );
      rivalKites.push(kite);

      openingSpawned = true;
      nextFormationTimer = 1.5;
      lastCorridorCenterY = getCorridorCenterY(kite.kind, kite.baseY);
      lastFormationX = kite.headX;
    }
  } else {
    // 2. Seeded 8-archetype formation loop
    nextFormationTimer -= dt;
    if (nextFormationTimer <= 1e-9) {
      const picked = pickArchetype(rngState, state.skyPhase, recentArchetypes);
      rngState = picked.nextState;

      const generated = generateArchetypeBlueprints(
        rngState,
        picked.archetype,
        state.skyPhase,
        state.scrollSpeed,
      );
      rngState = generated.nextState;
      const blueprints = generated.blueprints;

      // Invariant #3: vertical transition cap relative to previous formation corridor
      const firstBlueprint = blueprints[0];
      if (firstBlueprint) {
        const entrySpawnX = firstBlueprint.isRooftopLauncher
          ? (firstBlueprint.anchorX ?? PLAYFIELD.width)
          : SPAWN_X + firstBlueprint.offsetX;
        const dtTransition = Math.max(
          0.25,
          (entrySpawnX - lastFormationX) / Math.max(1, state.scrollSpeed),
        );
        const maxUpDelta = 0.7 * (200 * dtTransition);
        const maxDownDelta =
          0.7 *
          Math.min(
            0.5 * PHYSICS.gravity * dtTransition * dtTransition,
            PHYSICS.maxFallSpeed * dtTransition,
          );

        const rawEntryCorridorY = getCorridorCenterY(firstBlueprint.kind, firstBlueprint.baseY);
        const clampedEntryCorridorY = clamp(
          rawEntryCorridorY,
          lastCorridorCenterY - maxUpDelta,
          lastCorridorCenterY + maxDownDelta,
        );
        const shiftY = clampedEntryCorridorY - rawEntryCorridorY;

        const spawnedFormationKites: RivalKite[] = [];
        for (const bp of blueprints) {
          const angleRes = randomRange(rngState, 15, 24);
          rngState = angleRes.nextState;
          const bobRes = randomRange(rngState, 0, Math.PI * 2);
          rngState = bobRes.nextState;

          const manjaAngleRad = degToRad(angleRes.value);
          // Enforce Invariants #1 and #2
          let finalBaseY = clampBaseYToPhaseInvariants(bp.kind, bp.baseY + shiftY);

          // Enforce Invariant #4 (Thunder Cloud non-trap rule) prior to emission
          const provisionalOffsetX = (PHYSICS.rooftopsY - finalBaseY) * Math.tan(manjaAngleRad);
          const headX = bp.isRooftopLauncher
            ? (bp.anchorX ?? PLAYFIELD.width)
            : SPAWN_X + bp.offsetX;
          const aloftHeadX = bp.isRooftopLauncher ? headX + provisionalOffsetX : headX;
          finalBaseY = enforceCloudNonTrapForKite(
            bp.kind,
            finalBaseY,
            headX,
            aloftHeadX,
            thunderClouds,
          );

          const built = buildRivalKite(
            nextEntityId++,
            bp,
            finalBaseY,
            manjaAngleRad,
            bobRes.value,
            state.runTimeSec,
            state.skyPhase,
          );
          rivalKites.push(built.kite);
          spawnedFormationKites.push(built.kite);
          if (built.telegraphEvent) {
            events.push(built.telegraphEvent);
          }
        }

        const lastKite = spawnedFormationKites[spawnedFormationKites.length - 1];
        if (lastKite) {
          lastCorridorCenterY = getCorridorCenterY(lastKite.kind, lastKite.baseY);
        }

        const minSpawnX = Math.min(...spawnedFormationKites.map((k) => k.headX));
        const maxSpawnX = Math.max(
          ...spawnedFormationKites.map((k) => Math.max(k.headX, k.anchorX + k.anchorOffsetX)),
        );
        const formationSpanSec = Math.max(0, (maxSpawnX - minSpawnX) / state.scrollSpeed);
        lastFormationX = maxSpawnX;

        const [minGap, maxGap] = PHASE_TUNING[state.skyPhase].interFormationGap;
        const gapRes = randomRange(rngState, minGap, maxGap);
        rngState = gapRes.nextState;
        nextFormationTimer = formationSpanSec + gapRes.value;
      }

      recentArchetypes = [picked.archetype, recentArchetypes[0]];
    }
  }

  // 3. Independent Thunder Cloud layer (Afternoon+)
  const cloudCadence = PHASE_TUNING[state.skyPhase].cloudCadence;
  if (cloudCadence !== null) {
    nextCloudTimer -= dt;
    if (nextCloudTimer <= 1e-9) {
      if (hasCloudConflict(CLOUD_SPAWN_X, rivalKites)) {
        nextCloudTimer = CLOUD_CONFLICT_DEFER_SEC;
      } else {
        const yRes = randomRange(rngState, 66, 92);
        rngState = yRes.nextState;
        thunderClouds.push({
          id: nextEntityId++,
          x: CLOUD_SPAWN_X,
          y: yRes.value,
          halfLength: CLOUD_HALF_LENGTH,
          radius: CLOUD_RADIUS,
        });

        const cadenceRes = randomRange(rngState, cloudCadence[0], cloudCadence[1]);
        rngState = cadenceRes.nextState;
        nextCloudTimer = cadenceRes.value;
      }
    }
  }

  return {
    rivalKites,
    thunderClouds,
    spawner: {
      openingSpawned,
      nextFormationTimer,
      nextCloudTimer,
      lastCorridorCenterY,
      lastFormationX,
      recentArchetypes,
      nextEntityId,
    },
    rngState,
    events,
  };
}
