import { OVERDRIVE, PHYSICS, PLAYFIELD, SKY_PHASE_THRESHOLDS } from './constants';
import { nextRandom, randomRange } from './rng';
import type {
  ArchetypeFamily,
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
  'high-low-gate',
  'hazard-staircase',
  'rooftop-ambush',
  'target-feint-weave',
  'cloud-dive-swoop',
  'target-sandwich',
  'triple-slice-cascade',
  'twin-rooftop-stagger',
];

const ARCHETYPE_FAMILY: Readonly<Record<ArchetypeId, ArchetypeFamily>> = {
  'single-hazard': 'SOLO',
  'single-target': 'SOLO',
  'double-target-swoop': 'PAIR_WEAVE',
  'hazard-target-weave': 'PAIR_WEAVE',
  'split-altitude-pair': 'PAIR_WEAVE',
  'high-low-gate': 'PAIR_WEAVE',
  'hazard-staircase': 'PAIR_WEAVE',
  'cloud-dive-swoop': 'PAIR_WEAVE',
  'rooftop-ambush': 'ROOFTOP',
  'twin-rooftop-stagger': 'ROOFTOP',
  'target-feint-weave': 'MULTI_CHAIN',
  'target-sandwich': 'MULTI_CHAIN',
  'triple-slice-cascade': 'MULTI_CHAIN',
};

const MORNING_ROOFTOP_UNLOCK_SEC = 8;

const PHASE_TUNING: Readonly<Record<SkyPhase, PhaseTuning>> = {
  MORNING: {
    interFormationGap: [1.12, 1.44],
    telegraphDuration: 0.78,
    ascentDuration: 0.56,
    cloudCadence: null,
    weights: {
      'single-hazard': 8,
      'single-target': 8,
      'double-target-swoop': 18,
      'hazard-target-weave': 18,
      'split-altitude-pair': 16,
      'high-low-gate': 14,
      'hazard-staircase': 12,
      'rooftop-ambush': 6,
      'target-feint-weave': 0,
      'cloud-dive-swoop': 0,
      'target-sandwich': 0,
      'triple-slice-cascade': 0,
      'twin-rooftop-stagger': 0,
    },
  },
  AFTERNOON: {
    interFormationGap: [0.98, 1.3],
    telegraphDuration: 0.66,
    ascentDuration: 0.5,
    cloudCadence: [8.5, 12.0],
    weights: {
      'single-hazard': 8,
      'single-target': 8,
      'double-target-swoop': 10,
      'hazard-target-weave': 12,
      'split-altitude-pair': 11,
      'high-low-gate': 11,
      'hazard-staircase': 10,
      'rooftop-ambush': 10,
      'target-feint-weave': 10,
      'cloud-dive-swoop': 10,
      'target-sandwich': 0,
      'triple-slice-cascade': 0,
      'twin-rooftop-stagger': 0,
    },
  },
  GOLDEN_SUNSET: {
    interFormationGap: [0.84, 1.12],
    telegraphDuration: 0.58,
    ascentDuration: 0.46,
    cloudCadence: [6.2, 9.0],
    weights: {
      'single-hazard': 5,
      'single-target': 5,
      'double-target-swoop': 8,
      'hazard-target-weave': 9,
      'split-altitude-pair': 9,
      'high-low-gate': 9,
      'hazard-staircase': 9,
      'rooftop-ambush': 9,
      'target-feint-weave': 9,
      'cloud-dive-swoop': 8,
      'target-sandwich': 8,
      'triple-slice-cascade': 6,
      'twin-rooftop-stagger': 6,
    },
  },
  NEON_NIGHT: {
    interFormationGap: [0.74, 0.98],
    telegraphDuration: 0.5,
    ascentDuration: 0.44,
    cloudCadence: [5.0, 7.6],
    weights: {
      'single-hazard': 4,
      'single-target': 4,
      'double-target-swoop': 7,
      'hazard-target-weave': 9,
      'split-altitude-pair': 9,
      'high-low-gate': 9,
      'hazard-staircase': 10,
      'rooftop-ambush': 9,
      'target-feint-weave': 10,
      'cloud-dive-swoop': 8,
      'target-sandwich': 9,
      'triple-slice-cascade': 6,
      'twin-rooftop-stagger': 6,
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

const BOB_AMPLITUDE_PX = 12;
const SPAWN_X = PLAYFIELD.width + 24;
const CLOUD_SPAWN_X = PLAYFIELD.width + 52;
const CLOUD_HALF_LENGTH = 28;
const CLOUD_RADIUS = 24;
const CLOUD_CONFLICT_HALF_SPAN_X = 140;
const CLOUD_CONFLICT_DEFER_SEC = 0.35;
const OFFSCREEN_LEFT_CULL_X = -120;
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
  if (phase === 'MORNING' && runTimeSec < MORNING_ROOFTOP_UNLOCK_SEC) {
    return {
      ...base,
      telegraphDuration: 0,
      ascentDuration: 0,
    };
  }
  if (phase !== 'NEON_NIGHT' || runTimeSec < OVERDRIVE.startSec) {
    return base;
  }
  const overdrive = getOverdriveProgress(runTimeSec);
  const baseCloud = base.cloudCadence ?? [5.0, 7.6];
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

export function computeAloftBobY(
  baseY: number,
  runTimeSec: number,
  bobPhase: number,
  bobAmplitude: number,
  bobFrequency: number,
): number {
  return baseY + Math.sin(2 * Math.PI * bobFrequency * runTimeSec + bobPhase) * bobAmplitude;
}

function getPaddedKindBounds(kind: RivalKiteKind, bobAmplitude: number): RivalKindBounds {
  const limits = RIVAL_KIND_BOUNDS[kind];
  const extraBob = Math.max(0, bobAmplitude - BOB_AMPLITUDE_PX);
  return {
    minY: limits.minY + extraBob,
    maxY: limits.maxY - extraBob,
    cloudMinY: limits.cloudMinY + extraBob,
    cloudMaxY: limits.cloudMaxY - extraBob,
    corridorOffset: limits.corridorOffset,
  };
}

function getCorridorCenterY(kind: RivalKiteKind, baseY: number): number {
  return baseY + RIVAL_KIND_BOUNDS[kind].corridorOffset;
}

function willPositionsOverlap(
  kiteX: number,
  kiteDriftFactor: number,
  cloudX: number,
  cloudDriftFactor: number,
  halfSpan: number,
): boolean {
  const initialGap = kiteX - cloudX;
  if (Math.abs(initialGap) <= halfSpan) {
    return true;
  }
  // Normalize travel distance by scrollSpeed so speed cancels across linear ramps
  const maxScrollDistance = Math.max(
    0,
    Math.min(
      (kiteX - OFFSCREEN_LEFT_CULL_X) / Math.max(0.01, kiteDriftFactor),
      (cloudX - OFFSCREEN_LEFT_CULL_X) / Math.max(0.01, cloudDriftFactor),
    ),
  );
  const projectedGap = initialGap - maxScrollDistance * (kiteDriftFactor - cloudDriftFactor);
  if (Math.abs(projectedGap) <= halfSpan) {
    return true;
  }
  return (initialGap < 0 && projectedGap > 0) || (initialGap > 0 && projectedGap < 0);
}

function kiteOverlapsCloudZone(
  headX: number,
  aloftHeadX: number,
  driftSpeedFactor: number,
  cloudX: number,
): boolean {
  return (
    willPositionsOverlap(headX, driftSpeedFactor, cloudX, 1.0, CLOUD_CONFLICT_HALF_SPAN_X) ||
    willPositionsOverlap(aloftHeadX, driftSpeedFactor, cloudX, 1.0, CLOUD_CONFLICT_HALF_SPAN_X)
  );
}

function getCloudAdjustedBounds(
  kind: RivalKiteKind,
  headX: number,
  aloftHeadX: number,
  driftSpeedFactor: number,
  thunderClouds: readonly ThunderCloud[],
  bobAmplitude: number,
): { minY: number; maxY: number } {
  const limits = getPaddedKindBounds(kind, bobAmplitude);
  for (const cloud of thunderClouds) {
    if (kiteOverlapsCloudZone(headX, aloftHeadX, driftSpeedFactor, cloud.x)) {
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
    if (!kiteOverlapsCloudZone(kite.headX, aloftHeadX, kite.driftSpeedFactor, cloudX)) {
      continue;
    }
    const limits = getPaddedKindBounds(kite.kind, kite.bobAmplitude);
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
  lastFamily: ArchetypeFamily | null,
  runTimeSec: number,
): { archetype: ArchetypeId; nextState: number } {
  const weights = PHASE_TUNING[phase].weights;
  let totalWeight = 0;
  const effectiveWeights: Array<{ id: ArchetypeId; weight: number }> = [];

  for (const id of ARCHETYPE_ORDER) {
    let weight = weights[id];
    if (phase === 'MORNING' && id === 'rooftop-ambush' && runTimeSec < MORNING_ROOFTOP_UNLOCK_SEC) {
      weight = 0;
    }
    if (weight <= 0) {
      continue;
    }
    if (recentArchetypes[0] === id) {
      weight = 0;
    } else if (recentArchetypes[1] === id) {
      weight *= 0.35;
    }
    if (weight > 0 && ARCHETYPE_FAMILY[id] === lastFamily) {
      weight *= 0.45;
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
    case 'high-low-gate': {
      const spacing = scrollSpeed * sample(0.1, 0.18);
      const targetY = sample(120, 155);
      const hazardY = sample(325, 370);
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
        const hazardProb = phase === 'MORNING' ? 0.4 : 0.6;
        const kind: RivalKiteKind = sample(0, 1) < hazardProb ? 'HAZARD' : 'TARGET';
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
    case 'target-feint-weave': {
      const leg1 = scrollSpeed * sample(0.58, 0.72);
      const leg2 = scrollSpeed * sample(0.58, 0.72);
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: 0, baseY: sample(135, 205) },
          { kind: 'HAZARD', offsetX: leg1, baseY: sample(295, 355) },
          { kind: 'TARGET', offsetX: leg1 + leg2, baseY: sample(135, 210) },
        ],
        nextState: getState(),
      };
    }
    case 'cloud-dive-swoop': {
      const spacing = scrollSpeed * sample(0.32, 0.44);
      const baseY1 = sample(175, 205);
      const baseY2 = clamp(baseY1 + sample(32, 48), 205, 255);
      return {
        blueprints: [
          { kind: 'TARGET', offsetX: 0, baseY: baseY1 },
          { kind: 'TARGET', offsetX: spacing, baseY: baseY2 },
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
  bobAmplitude: number;
  bobFrequency: number;
  driftSpeedFactor: number;
  runTimeSec: number;
  scrollSpeed: number;
  phase: SkyPhase;
}): { kite: RivalKite; telegraphEvent?: RunEvent } {
  const {
    id,
    blueprint,
    baseY,
    manjaAngleRad,
    bobPhase,
    bobAmplitude,
    bobFrequency,
    driftSpeedFactor,
    runTimeSec,
    scrollSpeed,
    phase,
  } = params;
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
        bobAmplitude,
        bobFrequency,
        driftSpeedFactor,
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
  const headY = computeAloftBobY(baseY, runTimeSec, bobPhase, bobAmplitude, bobFrequency);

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
      bobAmplitude,
      bobFrequency,
      driftSpeedFactor,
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
    lastFamily: null,
    flurryRemaining: 0,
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

  const hasRooftopLaunch = blueprints.some((bp) => bp.isRooftopLaunch);
  let driftSpeedFactor = 1.0;
  if (!hasRooftopLaunch) {
    const driftRes = randomRange(rngState, 0.92, 1.1);
    rngState = driftRes.nextState;
    driftSpeedFactor = driftRes.value;

    // Hard Zero-Overtake Clamp against active non-SEVERED Rival Kites ahead of entryX
    for (const k of rivalKites) {
      if (k.lifecycle === 'SEVERED' || k.headX <= 0 || k.headX >= entrySpawnX) {
        continue;
      }
      if (driftSpeedFactor <= k.driftSpeedFactor) {
        continue;
      }
      const timeToZero = k.headX / Math.max(1, scrollSpeed * k.driftSpeedFactor);
      const maxAllowed =
        k.driftSpeedFactor +
        Math.max(0, entrySpawnX - k.headX - 120) / Math.max(1, scrollSpeed * timeToZero);
      driftSpeedFactor = Math.max(0.92, Math.min(driftSpeedFactor, maxAllowed));
    }
  }

  const spawnedFormationKites: RivalKite[] = [];
  for (let index = 0; index < blueprints.length; index++) {
    const bp = blueprints[index];
    if (!bp) {
      continue;
    }
    const angleRes = randomRange(rngState, 11, 27);
    rngState = angleRes.nextState;
    const bobRes = randomRange(rngState, 0, Math.PI * 2);
    rngState = bobRes.nextState;
    const ampRes = randomRange(rngState, 6, 22);
    rngState = ampRes.nextState;
    const freqRes = randomRange(rngState, 0.42, 0.92);
    rngState = freqRes.nextState;

    const manjaAngleRad = degToRad(angleRes.value);
    const bobAmplitude = ampRes.value;
    const bobFrequency = freqRes.value;
    const limits = getPaddedKindBounds(bp.kind, bobAmplitude);
    let finalBaseY = clamp(bp.baseY + shiftY, limits.minY, limits.maxY);

    // Enforce Invariant #4 (Thunder Cloud non-trap rule) prior to emission
    const provisionalOffsetX = computeManjaOffsetX(finalBaseY, manjaAngleRad);
    const { headX, aloftHeadX } = getBlueprintHeadAndAloftX(bp, provisionalOffsetX);
    const cloudBounds = getCloudAdjustedBounds(
      bp.kind,
      headX,
      aloftHeadX,
      driftSpeedFactor,
      thunderClouds,
      bobAmplitude,
    );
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
      bobAmplitude,
      bobFrequency,
      driftSpeedFactor,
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
  let lastFamily = state.spawner.lastFamily;
  let flurryRemaining = state.spawner.flurryRemaining;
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
    // 2. Seeded 13-archetype formation loop
    nextFormationTimer -= dt;
    if (nextFormationTimer <= TIMER_EPSILON) {
      const picked = pickArchetype(
        rngState,
        state.skyPhase,
        recentArchetypes,
        lastFamily,
        state.runTimeSec,
      );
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

      let gapScale = 1.0;
      if (flurryRemaining > 0) {
        gapScale = 0.78;
        flurryRemaining -= 1;
      } else {
        const paceRes = nextRandom(rngState);
        rngState = paceRes.nextState;
        if (paceRes.value < 0.25) {
          flurryRemaining = 1;
          gapScale = 0.78;
        } else if (paceRes.value < 0.5) {
          gapScale = 1.25;
        }
      }
      nextFormationTimer = emitted.formationSpanSec + gapRes.value * gapScale;

      recentArchetypes = [picked.archetype, recentArchetypes[0]];
      lastFamily = ARCHETYPE_FAMILY[picked.archetype];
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
      lastFamily,
      flurryRemaining,
      nextEntityId,
    },
    rngState,
    events,
  };
}
