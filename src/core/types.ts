/**
 * Canonical domain types for Patang — Pygmy Hog Sky Runner simulation core.
 * Vocabulary aligns strictly with GLOSSARY.md and SPEC.md §2.
 */

export type SkyPhase = 'MORNING' | 'AFTERNOON' | 'GOLDEN_SUNSET' | 'NEON_NIGHT';
export type SlingMode = 'SLACK' | 'TAUT' | 'HIGH_TENSION';
export type RivalKiteKind = 'HAZARD' | 'TARGET';
export type RivalKiteLifecycle = 'TELEGRAPH' | 'ASCENDING' | 'ALOFT' | 'SEVERED';
export type GameOverCause = 'rooftops' | 'thunder_cloud' | 'rival_kite' | 'sling_snap';

export type ArchetypeId =
  | 'single-hazard'
  | 'single-target'
  | 'double-target-swoop'
  | 'hazard-target-weave'
  | 'split-altitude-pair'
  | 'high-low-gate'
  | 'hazard-staircase'
  | 'rooftop-ambush'
  | 'target-feint-weave'
  | 'cloud-dive-swoop'
  | 'target-sandwich'
  | 'triple-slice-cascade'
  | 'twin-rooftop-stagger';

export type ArchetypeFamily = 'SOLO' | 'PAIR_WEAVE' | 'ROOFTOP' | 'MULTI_CHAIN';

export interface Vec2 {
  x: number;
  y: number;
}

export interface InputFrame {
  flapPressed: boolean;
}

export interface RigState {
  kiteX: number;
  kiteY: number;
  kiteVy: number;
  kiteAy: number;
  theta: number;          // radians; 0 = straight down, positive = trailing left/up
  thetaVel: number;
  r: number;              // current Sling length [50.4, 92.0]
  rVel: number;
  tension: number;        // normalized [0, 1]
  slingMode: SlingMode;
  snapFlash: number;      // [0, 1] visual flash on SLACK -> TAUT snap
  hogX: number;
  hogY: number;
  slingCtrlX: number;
  slingCtrlY: number;
}

export interface RivalKite {
  id: number;
  kind: RivalKiteKind;
  lifecycle: RivalKiteLifecycle;
  headX: number;
  headY: number;
  baseY: number;          // target aloft Y (used for fixed anchorOffsetX & bobbing center)
  anchorX: number;        // rooftop anchor X (scrolls left at scrollSpeed * driftSpeedFactor)
  anchorOffsetX: number;  // (rooftopsY - baseY) * tan(manjaAngleRad)
  manjaAngleRad: number;  // [11°, 27°] in radians
  bobPhase: number;       // [0, 2π)
  bobAmplitude: number;   // [6, 22] px
  bobFrequency: number;   // [0.42, 0.92] Hz
  driftSpeedFactor: number; // [0.92, 1.10] (1.0 on rooftop launchers)
  telegraphRemaining: number;
  telegraphDuration: number;
  ascentElapsed: number;
  ascentDuration: number;
  severedTime: number;
  severedRotation: number;
  severedVx: number;
  severedVy: number;
  snapPoint: Vec2 | null; // point where Target Manja was sliced (for lower-string fade)
}

export interface ThunderCloud {
  id: number;
  x: number;              // capsule center X
  y: number;              // capsule center Y ∈ [66, 92]
  halfLength: number;     // 28
  radius: number;         // 24 (total 104 × 48 px)
}

export interface ScoreState {
  distancePoints: number;
  slicePoints: number;
  multiSliceBonusPoints: number;
  totalScore: number;     // Math.floor(distancePoints) + slicePoints + multiSliceBonusPoints
  slices: number;
  streakCount: number;
  bestStreak: number;
  streakTimer: number;    // 0..6.0 s
  swoopCount: number;
  swoopTimer: number;     // 0..0.65 s
}

export interface SpawnerState {
  openingSpawned: boolean;
  openingDelaySec: number | null;
  nextFormationTimer: number;
  nextCloudTimer: number;
  lastCorridorCenterY: number;
  lastFormationX: number;
  recentArchetypes: [ArchetypeId | null, ArchetypeId | null];
  lastFamily: ArchetypeFamily | null;
  flurryRemaining: number;
  nextEntityId: number;
}

export type RunEvent =
  | { type: 'TAP'; kiteY: number }
  | { type: 'SLING_SNAP'; tension: number }
  | {
      type: 'SLICE';
      kiteId: number;
      x: number;
      y: number;
      streakCount: number;
      multiplier: number;
      pointsAwarded: number;
    }
  | { type: 'MULTI_SLICE'; swoopCount: number; bonusPoints: number; x: number; y: number }
  | { type: 'LAUNCH_TELEGRAPH'; kiteId: number; kind: RivalKiteKind; anchorX: number }
  | { type: 'SKY_PHASE_CHANGE'; phase: SkyPhase }
  | { type: 'GAME_OVER'; cause: GameOverCause; x: number; y: number; finalScore: number };

export interface RunState {
  seed: number;
  rngState: number;
  runTimeSec: number;
  distancePx: number;
  scrollSpeed: number;
  skyPhase: SkyPhase;
  rig: RigState;
  rivalKites: RivalKite[];
  thunderClouds: ThunderCloud[];
  score: ScoreState;
  spawner: SpawnerState;
  isGameOver: boolean;
  gameOverCause: GameOverCause | null;
  gameOverPoint: Vec2 | null;
}

export interface StepResult {
  state: RunState;
  events: RunEvent[];
}
