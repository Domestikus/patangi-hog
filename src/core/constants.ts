/**
 * Locked playfield, ADR-0003 Rig physics, Sky Phase, and scoring constants.
 */

export const PLAYFIELD = {
  width: 960,
  height: 540,
  fixedDt: 1 / 60,
  maxFrameDt: 0.05,
  maxStepsPerFrame: 3,
  kiteX: 240,
  initialKiteY: 225,
  initialThetaDeg: 17.1,
} as const;

export const PHYSICS = {
  tapVelocity: 355,
  gravity: 1120,
  maxFallSpeed: 540,
  scrollSpeed: 260,
  slingLength: 84,
  pendulumGravity: 1150,
  angularDamping: 6.2,
  windDragTorque: 4.2,
  tapSwingKick: 5.6,
  climbTrailFactor: 6.5,
  maxTrailAngleDeg: 85,
  kiteHitboxRadius: 13,
  kiteSliceRadius: 21,
  hogHitboxRadius: 13,
  rivalHitboxRadius: 16,
  slingForgivenessRatio: 0.2,
  manjaThickness: 3,
  windCeilingY: 30,
  rooftopsY: 480,
  slackTensionEnabled: true,
  slingStiffness: 420,
  slingRadialDamping: 26,
  maxSlingStretch: 8,
  minSlackRatio: 0.6,
  yankTransfer: 0.28,
  diveSlackCoupling: 0.55,
  slackAirDrag: 4,
  maxRadialVel: 650,
  tensionNormDivisor: 4500,
  highTensionThreshold: 0.62,
  slackEpsilon: 0.5,
  snapFlashDecayRate: 5,
  slingSegments: 4,
} as const;

export const SKY_PHASE_THRESHOLDS = {
  MORNING: 0,
  AFTERNOON: 15,
  GOLDEN_SUNSET: 35,
  NEON_NIGHT: 60,
} as const;

export const OVERDRIVE = {
  startSec: 100,
  timeConstantSec: 90,
  baseSpeed: 450,
  maxSpeed: 520,
  minGap: [0.64, 0.88] as const,
  minTelegraphSec: 0.45,
  minAscentSec: 0.4,
  minCloudCadence: [4.2, 6.4] as const,
} as const;

export const SCORING = {
  distanceDivisor: 26,
  sliceBasePoints: 100,
  maxStreakMultiplier: 5,
  streakWindowSec: 6.0,
  multiSliceWindowSec: 0.65,
  multiSliceStepBonus: 150,
} as const;
