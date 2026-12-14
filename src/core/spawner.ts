import { OVERDRIVE, PHYSICS, PLAYFIELD, SKY_PHASE_THRESHOLDS } from './constants';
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
  isRooftopLaunch?: boolean;
}

interface RivalKindBounds {
  minY: number;
  maxY: number;
  cloudMinY: number;
  cloudMaxY: number;
  corridorOffset: number;
}

const ARCHETYPE_ORDER: readonly ArchetypeId[] = [
  'single-hazard',
  'single-target',
  'double-target-swoop',
  'hazard-target-weave',
  'split-altitude-pair',
  'hazard-staircase',
  'rooftop-ambush',
  'target-sandwich',
  'triple-slice-cascade',
  'twin-rooftop-stagger',
];

const PHASE_TUNING: Readonly<Record<SkyPhase, PhaseTuning>> = {
  MORNING: {
    interFormationGap: [1.3, 1.65],
    telegraphDuration: 0,
    ascentDuration: 0,
    cloudCadence: null,
    weights: {
      'single-hazard': 20,
      'single-target': 20,
      'double-target-swoop': 16,
      'hazard-target-weave': 18,
      'split-altitude-pair': 16,
      'hazard-staircase': 10,
      'rooftop-ambush': 0,
      'target-sandwich': 0,
      'triple-slice-cascade': 0,
      'twin-rooftop-stagger': 0,
    },
  },
  AFTERNOON: {
    interFormationGap: [1.1, 1.42],
    telegraphDuration: 0.68,
    ascentDuration: 0.52,
    cloudCadence: [9.0, 13.0],
    weights: {
      'single-hazard': 14,
      'single-target': 14,
      'double-target-swoop': 14,
      'hazard-target-weave': 16,
      'split-altitude-pair': 14,
      'hazard-staircase': 14,
      'rooftop-ambush': 14,
      'target-sandwich': 0,
      'triple-slice-cascade': 0,
      'twin-rooftop-stagger': 0,
    },
  },
  GOLDEN_SUNSET: {
    interFormationGap: [0.9, 1.2],
    telegraphDuration: 0.58,
    ascentDuration: 0.48,
    cloudCadence: [6.5, 9.5],
    weights: {
      'single-hazard': 9,
      'single-target': 7,
      'double-target-swoop': 11,
      'hazard-target-weave': 13,
      'split-altitude-pair': 12,
      'hazard-staircase': 14,
      'rooftop-ambush': 10,
      'target-sandwich': 12,
      'triple-slice-cascade': 6,
      'twin-rooftop-stagger': 6,
    },
  },
  NEON_NIGHT: {
    interFormationGap: [0.78, 1.04],
    telegraphDuration: 0.5,
    ascentDuration: 0.44,
    cloudCadence: [5.2, 8.0],
    weights: {
      'single-hazard': 7,
      'single-target': 5,
      'double-target-swoop': 9,
      'hazard-target-weave': 12,
      'split-altitude-pair': 11,
      'hazard-staircase': 15,
      'rooftop-ambush': 11,
      'target-sandwich': 14,
      'triple-slice-cascade': 8,
      'twin-rooftop-stagger': 8,
    },
  },
};

const RIVAL_KIND_BOUNDS: Readonly<Record<RivalKiteKind, RivalKindBounds>> = {
  HAZARD: {
    minY: 210,
    maxY: 370,
    cloudMinY: 305,
    cloudMaxY: 370,
    corridorOffset: -75,
  },
  TARGET: {
    minY: 120,
    maxY: 275,
    cloudMinY: 175,
    cloudMaxY: 260,
    corridorOffset: 50,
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
const TIMER_EPSILON = 1e-9;

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function getOverdriveProgress(runTimeSec: number): number {
  if (runTimeSec < OVERDRIVE.startSec) {
    return 0;
  }
  return 1 - Math.exp(-(runTimeSec - OVERDRIVE.startSec) / OVERDRIVE.timeConstantSec);
}

function getEffectivePhaseTuning(phase: SkyPhase, runTimeSec: number): PhaseTuning {
  const base = PHASE_TUNING[phase];
  if (phase !== 'NEON_NIGHT' || runTimeSec < OVERDRIVE.startSec) {
    return base;
  }
  const overdrive = getOverdriveProgress(runTimeSec);
  const baseCloud = base.cloudCadence ?? [5.2, 8.0];
  return {
    interFormationGap: [
      lerp(base.interFormationGap[0], OVERDRIVE.minGap[0], overdrive),
      lerp(base.interFormationGap[1], OVERDRIVE.minGap[1], overdrive),
    ],
    telegraphDuration: lerp(base.telegraphDuration, OVERDRIVE.minTelegraphSec, overdrive),
    ascentDuration: lerp(base.ascentDuration, OVERDRIVE.minAscentSec, overdrive),
    cloudCadence: [
      lerp(baseCloud[0], OVERDRIVE.minCloudCadence[0], overdrive),
      lerp(baseCloud[1], OVERDRIVE.minCloudCadence[1], overdrive),
    ],
    weights: base.weights,
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function computeManjaOffsetX(y: number, manjaAngleRad: number): number {
  return (PHYSICS.rooftopsY - y) * Math.tan(manjaAngleRad);
}

export function computeAloftBobY(baseY: number, runTimeSec: number, bobPhase: number): number {
  return (
    baseY + Math.sin(2 * Math.PI * BOB_FREQUENCY_HZ * runTimeSec + bobPhase) * BOB_AMPLITUDE_PX
  );
}

function getCorridorCenterY(kind: RivalKiteKind, baseY: number): number {
  return baseY + RIVAL_KIND_BOUNDS[kind].corridorOffset;
}

function kiteOverlapsCloudZone(headX: number, aloftHeadX: number, cloudX: number): boolean {
  return (
    Math.abs(headX - cloudX) <= CLOUD_CONFLICT_HALF_SPAN_X ||
    Math.abs(aloftHeadX - cloudX) <= CLOUD_CONFLICT_HALF_SPAN_X
  );
}

function getCloudAdjustedBounds(
  kind: RivalKiteKind,
  headX: number,
  aloftHeadX: number,
  thunderClouds: readonly ThunderCloud[],
): { minY: number; maxY: number } {
  const limits = RIVAL_KIND_BOUNDS[kind];
  for (const cloud of thunderClouds) {
    if (kiteOverlapsCloudZone(headX, aloftHeadX, cloud.x)) {
      return { minY: limits.cloudMinY, maxY: limits.cloudMaxY };
    }
  }
  return { minY: limits.minY, maxY: limits.maxY };
}

function hasCloudConflict(cloudX: number, rivalKites: readonly RivalKite[]): boolean {
  for (const kite of rivalKites) {
    if (kite.lifecycle === 'SEVERED') {
      continue;
    }
    const aloftHeadX = kite.anchorX + kite.anchorOffsetX;
    if (!kiteOverlapsCloudZone(kite.headX, aloftHeadX, cloudX)) {
      continue;
    }
    const limits = RIVAL_KIND_BOUNDS[kite.kind];
    if (kite.baseY < limits.cloudMinY || kite.baseY > limits.cloudMaxY) {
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
    let weight = weights[id];
    if (weight <= 0) {
      continue;
    }
    if (recentArchetypes[0] === id) {
      weight = 0;
    } else if (recentArchetypes[1] === id) {
      weight *= 0.35;
    }
    if (weight > 0) {
      effectiveWeights.push({ id, weight });
      totalWeight += weight;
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

function createRngSampler(initialState: number): {
  sample: (min: number, max: number) => number;
  getState: () => number;
} {
  let rng = initialState;
  return {
    sample(min: number, max: number): number {
      const res = randomRange(rng, min, max);
      rng = res.nextState;
      return res.value;
    },
    getState(): number {
      return rng;
    },
  };
}

function buildOrderedPair(
  firstIsA: boolean,
  a: Omit<KiteBlueprint, 'offsetX'>,
  b: Omit<KiteBlueprint, 'offsetX'>,
  spacing: number,
): KiteBlueprint[] {
  const first = firstIsA ? a : b;
  const second = firstIsA ? b : a;
  return [
    { ...first, offsetX: 0 },
    { ...second, offsetX: spacing },
  ];
}

function generateArchetypeBlueprints(
  rngState: number,
  archetype: ArchetypeId,
  phase: SkyPhase,
  scrollSpeed: number,
): { blueprints: KiteBlueprint[]; nextState: number } {
  const { sample, getState } = createRngSampler(rngState);

  switch (archetype) {
    case 'single-hazard': {
      return {
        blueprints: [{ kind: 'HAZARD', offsetX: 0, baseY: sample(210, 370) }],
        nextState: getState(),
      };
    }
    case 'single-target': {
      return {
        blueprints: [{ kind: 'TARGET', offsetX: 0, baseY: sample(120, 275) }],
        nextState: getState(),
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
        nextState: getState(),
      };
    }
    case 'hazard-target-weave': {
      const spacing = scrollSpeed * sample(0.68, 0.82);
      const hazardY = sample(285, 355);
      const targetY = sample(130, 220);
      const hazardFirst = sample(0, 1) < 0.5;
      return {
        blueprints: buildOrderedPair(
          hazardFirst,
          { kind: 'HAZARD', baseY: hazardY },
          { kind: 'TARGET', baseY: targetY },
          spacing,
        ),
        nextState: getState(),
      };
    }
    case 'split-altitude-pair': {
      const spacing = scrollSpeed * sample(0.22, 0.34);
      const targetY = sample(125, 185);
      const hazardY = sample(295, 365);
      const targetFirst = sample(0, 1) < 0.5;
      return {
        blueprints: buildOrderedPair(
          targetFirst,
          { kind: 'TARGET', baseY: targetY },
          { kind: 'HAZARD', baseY: hazardY },
          spacing,
        ),
        nextState: getState(),
      };
    }
    case 'hazard-staircase': {
      const spacing = scrollSpeed * sample(0.72, 0.86);
      const stepUp = sample(0, 1) < 0.5;
      const baseY1 = stepUp ? sample(275, 370) : sample(210, 305);
      const deltaY = stepUp ? -sample(55, 80) : sample(55, 95);
      const baseY2 = clamp(baseY1 + deltaY, 210, 370);
      return {
        blueprints: [
          { kind: 'HAZARD', offsetX: 0, baseY: baseY1 },
          { kind: 'HAZARD', offsetX: spacing, baseY: baseY2 },
        ],
        nextState: getState(),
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
              isRooftopLaunch: true,
            },
          ],
          nextState: getState(),
        };
      }
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: -24, baseY: sample(145, 220) },
          {
            kind: 'HAZARD',
            offsetX: 0,
            baseY: sample(250, 330),
            isRooftopLaunch: true,
          },
        ],
        nextState: getState(),
      };
    }
    case 'target-sandwich': {
      const leg1 = scrollSpeed * sample(0.64, 0.8);
      const leg2 = scrollSpeed * sample(0.64, 0.8);
      return {
        blueprints: [
          { kind: 'HAZARD', offsetX: 0, baseY: sample(265, 330) },
          { kind: 'TARGET', offsetX: leg1, baseY: sample(195, 250) },
          { kind: 'HAZARD', offsetX: leg1 + leg2, baseY: sample(265, 330) },
        ],
        nextState: getState(),
      };
    }
    case 'triple-slice-cascade': {
      const stepX1 = sample(120, 135);
      const stepX2 = sample(120, 135);
      const shapeRoll = sample(0, 3);
      let baseY1: number;
      let baseY2: number;
      let baseY3: number;
      if (shapeRoll < 1) {
        // Descending cascade
        baseY1 = sample(120, 175);
        baseY2 = clamp(baseY1 + sample(35, 50), 120, 275);
        baseY3 = clamp(baseY2 + sample(35, 50), 120, 275);
      } else if (shapeRoll < 2) {
        // Ascending cascade
        baseY1 = sample(220, 275);
        baseY2 = clamp(baseY1 - sample(35, 50), 120, 275);
        baseY3 = clamp(baseY2 - sample(35, 50), 120, 275);
      } else {
        // Shallow V-arch
        baseY1 = sample(140, 215);
        baseY2 = clamp(baseY1 + sample(35, 48), 120, 275);
        baseY3 = clamp(baseY2 - sample(35, 48), 120, 275);
      }
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: 0, baseY: baseY1 },
          { kind: 'TARGET', offsetX: stepX1, baseY: baseY2 },
          { kind: 'TARGET', offsetX: stepX1 + stepX2, baseY: baseY3 },
        ],
        nextState: getState(),
      };
    }
    case 'twin-rooftop-stagger': {
      const spacing = scrollSpeed * sample(0.55, 0.7);
      const hazardY = sample(230, 325);
      const targetY = sample(180, 260);
      const hazardFirst = sample(0, 1) < 0.5;
      return {
        blueprints: buildOrderedPair(
          hazardFirst,
          { kind: 'HAZARD', baseY: hazardY, isRooftopLaunch: true },
          { kind: 'TARGET', baseY: targetY, isRooftopLaunch: true },
          spacing,
        ),
        nextState: getState(),
      };
    }
  }
}

function generateOpeningBlueprints(
  rngState: number,
  scrollSpeed: number,
): { blueprints: KiteBlueprint[]; nextState: number } {
  const { sample, getState } = createRngSampler(rngState);
  const patternIndex = Math.min(3, Math.floor(sample(0, 4)));

  switch (patternIndex) {
    case 0:
      return {
        blueprints: [{ kind: 'TARGET', offsetX: 0, baseY: sample(150, 235) }],
        nextState: getState(),
      };
    case 1: {
      const spacing = scrollSpeed * sample(0.3, 0.45);
      const baseY1 = sample(145, 225);
      const ascending = sample(0, 1) < 0.5;
      const delta = ascending ? -sample(25, 45) : sample(25, 45);
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: 0, baseY: baseY1 },
          { kind: 'TARGET', offsetX: spacing, baseY: clamp(baseY1 + delta, 130, 250) },
        ],
        nextState: getState(),
      };
    }
    default: {
      const spacing = scrollSpeed * sample(0.68, 0.82);
      return {
        blueprints: buildOrderedPair(
          patternIndex === 2,
          { kind: 'HAZARD', baseY: sample(295, 355) },
          { kind: 'TARGET', baseY: sample(145, 215) },
          spacing,
        ),
        nextState: getState(),
      };
    }
  }
}

function getBlueprintHeadAndAloftX(
  blueprint: KiteBlueprint,
  anchorOffsetX: number,
): { headX: number; aloftHeadX: number } {
  if (blueprint.isRooftopLaunch) {
    const anchorX = PLAYFIELD.width + blueprint.offsetX;
    return { headX: anchorX, aloftHeadX: anchorX + anchorOffsetX };
  }
  const headX = SPAWN_X + blueprint.offsetX;
  return { headX, aloftHeadX: headX };
}

function buildRivalKite(params: {
  id: number;
  blueprint: KiteBlueprint;
  baseY: number;
  manjaAngleRad: number;
  bobPhase: number;
  runTimeSec: number;
  scrollSpeed: number;
  phase: SkyPhase;
}): { kite: RivalKite; telegraphEvent?: RunEvent } {
  const { id, blueprint, baseY, manjaAngleRad, bobPhase, runTimeSec, scrollSpeed, phase } = params;
  const anchorOffsetX = computeManjaOffsetX(baseY, manjaAngleRad);

  if (blueprint.isRooftopLaunch) {
    const tuning = getEffectivePhaseTuning(phase, runTimeSec);
    const anchorX = PLAYFIELD.width + blueprint.offsetX;
    const telegraphRemaining =
      tuning.telegraphDuration + blueprint.offsetX / Math.max(1, scrollSpeed);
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
        telegraphRemaining,
        telegraphDuration: tuning.telegraphDuration,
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
  const headY = computeAloftBobY(baseY, runTimeSec, bobPhase);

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
 * Computes the piecewise-linear horizontal scroll speed (px/s) across Sky Phases,
 * transitioning into smooth exponential overdrive toward 520 px/s for t >= 100 s.
 */
export function getScrollSpeed(runTimeSec: number): number {
  if (runTimeSec <= 0) {
    return 260;
  }
  if (runTimeSec < SKY_PHASE_THRESHOLDS.AFTERNOON) {
    return 260 + (295 - 260) * (runTimeSec / SKY_PHASE_THRESHOLDS.AFTERNOON);
  }
  if (runTimeSec < SKY_PHASE_THRESHOLDS.GOLDEN_SUNSET) {
    return (
      295 +
      (345 - 295) *
        ((runTimeSec - SKY_PHASE_THRESHOLDS.AFTERNOON) /
          (SKY_PHASE_THRESHOLDS.GOLDEN_SUNSET - SKY_PHASE_THRESHOLDS.AFTERNOON))
    );
  }
  if (runTimeSec < SKY_PHASE_THRESHOLDS.NEON_NIGHT) {
    return (
      345 +
      (400 - 345) *
        ((runTimeSec - SKY_PHASE_THRESHOLDS.GOLDEN_SUNSET) /
          (SKY_PHASE_THRESHOLDS.NEON_NIGHT - SKY_PHASE_THRESHOLDS.GOLDEN_SUNSET))
    );
  }
  if (runTimeSec < OVERDRIVE.startSec) {
    return (
      400 +
      (OVERDRIVE.baseSpeed - 400) *
        ((runTimeSec - SKY_PHASE_THRESHOLDS.NEON_NIGHT) /
          (OVERDRIVE.startSec - SKY_PHASE_THRESHOLDS.NEON_NIGHT))
    );
  }
  const overdrive = getOverdriveProgress(runTimeSec);
  return OVERDRIVE.baseSpeed + (OVERDRIVE.maxSpeed - OVERDRIVE.baseSpeed) * overdrive;
}

/**
 * Returns the initial SpawnerState at Run start (t = 0).
 */
export function createInitialSpawner(): SpawnerState {
  return {
    openingSpawned: false,
    openingDelaySec: null,
    nextFormationTimer: 0,
    nextCloudTimer: 0,
    lastCorridorCenterY: PLAYFIELD.initialKiteY,
    lastFormationX: PLAYFIELD.width,
    recentArchetypes: [null, null],
    nextEntityId: 1,
  };
}

function emitFormationFromBlueprints(params: {
  blueprints: readonly KiteBlueprint[];
  rngState: number;
  rivalKites: RivalKite[];
  thunderClouds: readonly ThunderCloud[];
  events: RunEvent[];
  lastCorridorCenterY: number;
  lastFormationX: number;
  nextEntityId: number;
  runTimeSec: number;
  scrollSpeed: number;
  phase: SkyPhase;
}): {
  rngState: number;
  lastCorridorCenterY: number;
  lastFormationX: number;
  nextEntityId: number;
  formationSpanSec: number;
} {
  let { rngState, lastCorridorCenterY, lastFormationX, nextEntityId } = params;
  const { blueprints, rivalKites, thunderClouds, events, runTimeSec, scrollSpeed, phase } = params;
  const firstBlueprint = blueprints[0];
  if (!firstBlueprint) {
    return { rngState, lastCorridorCenterY, lastFormationX, nextEntityId, formationSpanSec: 0 };
  }

  const entrySpawnX = firstBlueprint.isRooftopLaunch
    ? PLAYFIELD.width + firstBlueprint.offsetX
    : SPAWN_X + firstBlueprint.offsetX;
  const dtTransition = Math.max(
    0.25,
    (entrySpawnX - lastFormationX) / Math.max(1, scrollSpeed),
  );
  const maxUpDelta = 0.7 * (200 * dtTransition);
  const maxDownDelta =
    0.7 *
    Math.min(
      0.5 * PHYSICS.gravity * dtTransition * dtTransition,
      PHYSICS.maxFallSpeed * dtTransition,
    );
  const minCorridorY = lastCorridorCenterY - maxUpDelta;
  const maxCorridorY = lastCorridorCenterY + maxDownDelta;

  const rawEntryCorridorY = getCorridorCenterY(firstBlueprint.kind, firstBlueprint.baseY);
  const clampedEntryCorridorY = clamp(rawEntryCorridorY, minCorridorY, maxCorridorY);
  const shiftY = clampedEntryCorridorY - rawEntryCorridorY;

  const spawnedFormationKites: RivalKite[] = [];
  for (let index = 0; index < blueprints.length; index++) {
    const bp = blueprints[index];
    if (!bp) {
      continue;
    }
    const angleRes = randomRange(rngState, 15, 24);
    rngState = angleRes.nextState;
    const bobRes = randomRange(rngState, 0, Math.PI * 2);
    rngState = bobRes.nextState;

    const manjaAngleRad = degToRad(angleRes.value);
    const limits = RIVAL_KIND_BOUNDS[bp.kind];
    let finalBaseY = clamp(bp.baseY + shiftY, limits.minY, limits.maxY);

    // Enforce Invariant #4 (Thunder Cloud non-trap rule) prior to emission
    const provisionalOffsetX = computeManjaOffsetX(finalBaseY, manjaAngleRad);
    const { headX, aloftHeadX } = getBlueprintHeadAndAloftX(bp, provisionalOffsetX);
    const cloudBounds = getCloudAdjustedBounds(bp.kind, headX, aloftHeadX, thunderClouds);
    finalBaseY = clamp(finalBaseY, cloudBounds.minY, cloudBounds.maxY);

    // Re-verify Invariant #3 on the entry kite within the active bounds intersection
    if (index === 0) {
      const corridorOffset = limits.corridorOffset;
      const transitionMinBaseY = minCorridorY - corridorOffset;
      const transitionMaxBaseY = maxCorridorY - corridorOffset;
      const safeMin = Math.max(cloudBounds.minY, transitionMinBaseY);
      const safeMax = Math.min(cloudBounds.maxY, transitionMaxBaseY);
      if (safeMin <= safeMax) {
        finalBaseY = clamp(finalBaseY, safeMin, safeMax);
      }
    }

    const built = buildRivalKite({
      id: nextEntityId++,
      blueprint: bp,
      baseY: finalBaseY,
      manjaAngleRad,
      bobPhase: bobRes.value,
      runTimeSec,
      scrollSpeed,
      phase,
    });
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
  const formationSpanSec = Math.max(0, (maxSpawnX - minSpawnX) / Math.max(1, scrollSpeed));
  lastFormationX = maxSpawnX;

  return {
    rngState,
    lastCorridorCenterY,
    lastFormationX,
    nextEntityId,
    formationSpanSec,
  };
}

/**
 * Advances spawner timers and emits opening beat, 10-archetype formations,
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
  let openingDelaySec = state.spawner.openingDelaySec;
  let nextFormationTimer = state.spawner.nextFormationTimer;
  let nextCloudTimer = state.spawner.nextCloudTimer;
  let lastCorridorCenterY = state.spawner.lastCorridorCenterY;
  let lastFormationX = state.spawner.lastFormationX - state.scrollSpeed * dt;
  let recentArchetypes: [ArchetypeId | null, ArchetypeId | null] = [
    ...state.spawner.recentArchetypes,
  ];
  let nextEntityId = state.spawner.nextEntityId;

  // 1. Seeded Opening Beat (0.85-1.25 s clear runway -> 4-option fair opening pattern)
  if (!openingSpawned) {
    if (openingDelaySec === null) {
      const delayRes = randomRange(rngState, 0.85, 1.25);
      rngState = delayRes.nextState;
      openingDelaySec = delayRes.value;
    }

    if (state.runTimeSec >= openingDelaySec) {
      const generated = generateOpeningBlueprints(rngState, state.scrollSpeed);
      rngState = generated.nextState;

      const emitted = emitFormationFromBlueprints({
        blueprints: generated.blueprints,
        rngState,
        rivalKites,
        thunderClouds,
        events,
        lastCorridorCenterY,
        lastFormationX,
        nextEntityId,
        runTimeSec: state.runTimeSec,
        scrollSpeed: state.scrollSpeed,
        phase: state.skyPhase,
      });
      rngState = emitted.rngState;
      lastCorridorCenterY = emitted.lastCorridorCenterY;
      lastFormationX = emitted.lastFormationX;
      nextEntityId = emitted.nextEntityId;

      const gapRes = randomRange(rngState, 1.25, 1.55);
      rngState = gapRes.nextState;
      nextFormationTimer = emitted.formationSpanSec + gapRes.value;
      openingSpawned = true;
    }
  } else {
    // 2. Seeded 10-archetype formation loop
    nextFormationTimer -= dt;
    if (nextFormationTimer <= TIMER_EPSILON) {
      const picked = pickArchetype(rngState, state.skyPhase, recentArchetypes);
      rngState = picked.nextState;

      const generated = generateArchetypeBlueprints(
        rngState,
        picked.archetype,
        state.skyPhase,
        state.scrollSpeed,
      );
      rngState = generated.nextState;

      const emitted = emitFormationFromBlueprints({
        blueprints: generated.blueprints,
        rngState,
        rivalKites,
        thunderClouds,
        events,
        lastCorridorCenterY,
        lastFormationX,
        nextEntityId,
        runTimeSec: state.runTimeSec,
        scrollSpeed: state.scrollSpeed,
        phase: state.skyPhase,
      });
      rngState = emitted.rngState;
      lastCorridorCenterY = emitted.lastCorridorCenterY;
      lastFormationX = emitted.lastFormationX;
      nextEntityId = emitted.nextEntityId;

      const [minGap, maxGap] = getEffectivePhaseTuning(
        state.skyPhase,
        state.runTimeSec,
      ).interFormationGap;
      const gapRes = randomRange(rngState, minGap, maxGap);
      rngState = gapRes.nextState;
      nextFormationTimer = emitted.formationSpanSec + gapRes.value;

      recentArchetypes = [picked.archetype, recentArchetypes[0]];
    }
  }

  // 3. Independent Thunder Cloud layer (Afternoon+)
  const cloudCadence = getEffectivePhaseTuning(state.skyPhase, state.runTimeSec).cloudCadence;
  if (cloudCadence !== null) {
    nextCloudTimer -= dt;
    if (nextCloudTimer <= TIMER_EPSILON) {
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
      openingDelaySec,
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
