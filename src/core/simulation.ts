import { findLethalCollision, findTargetManjaSlices } from './collision';
import { PHYSICS, PLAYFIELD } from './constants';
import { createInitialRig, stepRig } from './rig';
import { advanceScoreTimers, createInitialScore, recordSlice } from './scoring';
import {
  clamp,
  computeAloftBobY,
  computeManjaOffsetX,
  createInitialSpawner,
  getScrollSpeed,
  getSkyPhase,
  stepSpawner,
} from './spawner';
import type { InputFrame, RivalKite, RunEvent, RunState, StepResult, ThunderCloud } from './types';

const OFFSCREEN_LEFT_CULL_X = -120;
const SEVERED_MAX_TIME_SEC = 2.5;
const SEVERED_VX = 55;
const SEVERED_VY = -95;
const SEVERED_ROTATION_SPEED = Math.PI;
const SEVERED_TOP_CULL_Y = -120;
const SEVERED_RIGHT_CULL_X = PLAYFIELD.width + 160;
const TIMER_EPSILON = 1e-9;

function advanceRivalKite(
  kite: RivalKite,
  runTimeSec: number,
  scrollSpeed: number,
  dt: number,
): RivalKite | null {
  if (kite.lifecycle === 'SEVERED') {
    const severedTime = kite.severedTime + dt;
    const headX = kite.headX + kite.severedVx * dt;
    const headY = kite.headY + kite.severedVy * dt;
    const severedRotation = kite.severedRotation + SEVERED_ROTATION_SPEED * dt;
    const anchorX = kite.anchorX - scrollSpeed * kite.driftSpeedFactor * dt;

    if (
      headY < SEVERED_TOP_CULL_Y ||
      headX > SEVERED_RIGHT_CULL_X ||
      severedTime > SEVERED_MAX_TIME_SEC
    ) {
      return null;
    }

    return {
      ...kite,
      headX,
      headY,
      anchorX,
      severedTime,
      severedRotation,
    };
  }

  const anchorX = kite.anchorX - scrollSpeed * kite.driftSpeedFactor * dt;

  if (kite.lifecycle === 'TELEGRAPH') {
    const telegraphRemaining = kite.telegraphRemaining - dt;
    const headX = anchorX;
    if (headX < OFFSCREEN_LEFT_CULL_X) {
      return null;
    }
    if (telegraphRemaining <= TIMER_EPSILON) {
      return {
        ...kite,
        lifecycle: 'ASCENDING',
        anchorX,
        headX,
        headY: PHYSICS.rooftopsY,
        telegraphRemaining: 0,
        ascentElapsed: 0,
      };
    }
    return {
      ...kite,
      anchorX,
      headX,
      headY: PHYSICS.rooftopsY,
      telegraphRemaining,
    };
  }

  if (kite.lifecycle === 'ASCENDING') {
    const ascentElapsed = kite.ascentElapsed + dt;
    const ascentProgress =
      kite.ascentDuration > 0 ? clamp(ascentElapsed / kite.ascentDuration, 0, 1) : 1;
    const eased = 1 - Math.pow(1 - ascentProgress, 3);
    const headY = PHYSICS.rooftopsY + (kite.baseY - PHYSICS.rooftopsY) * eased;
    const headX = anchorX + (PHYSICS.rooftopsY - headY) * Math.tan(kite.manjaAngleRad);

    if (headX < OFFSCREEN_LEFT_CULL_X) {
      return null;
    }

    if (ascentProgress >= 1) {
      return {
        ...kite,
        lifecycle: 'ALOFT',
        anchorX,
        headX: anchorX + kite.anchorOffsetX,
        headY: kite.baseY,
        ascentElapsed,
        bobPhase: -2 * Math.PI * kite.bobFrequency * runTimeSec,
      };
    }

    return {
      ...kite,
      anchorX,
      headX,
      headY,
      ascentElapsed,
    };
  }

  // ALOFT
  const headX = anchorX + (kite.anchorOffsetX || computeManjaOffsetX(kite.baseY, kite.manjaAngleRad));
  if (headX < OFFSCREEN_LEFT_CULL_X) {
    return null;
  }
  const headY = computeAloftBobY(
    kite.baseY,
    runTimeSec,
    kite.bobPhase,
    kite.bobAmplitude,
    kite.bobFrequency,
  );

  return {
    ...kite,
    anchorX,
    headX,
    headY,
  };
}

function advanceThunderCloud(
  cloud: ThunderCloud,
  scrollSpeed: number,
  dt: number,
): ThunderCloud | null {
  const x = cloud.x - scrollSpeed * dt;
  if (x < OFFSCREEN_LEFT_CULL_X) {
    return null;
  }
  return {
    ...cloud,
    x,
  };
}

/**
 * Creates a fresh deterministic RunState for the given 32-bit seed.
 */
export function createRunState(seed: number): RunState {
  return {
    seed,
    rngState: seed | 0,
    runTimeSec: 0,
    distancePx: 0,
    scrollSpeed: getScrollSpeed(0),
    skyPhase: getSkyPhase(0),
    rig: createInitialRig(),
    rivalKites: [],
    thunderClouds: [],
    score: createInitialScore(),
    spawner: createInitialSpawner(),
    isGameOver: false,
    gameOverCause: null,
    gameOverPoint: null,
  };
}

/**
 * Advances the simulation by one fixed-timestep tick in the locked 7-step order:
 * Rig -> SkyPhase/Speed -> Entity kinematics/culling -> Spawner -> Score timers ->
 * Phase A Target Manja Slices -> Phase B Lethal Checks.
 */
export function stepRun(
  state: RunState,
  input: InputFrame,
  dt: number = PLAYFIELD.fixedDt,
): StepResult {
  if (state.isGameOver) {
    return { state, events: [] };
  }

  const events: RunEvent[] = [];

  // 1. Rig
  const rigResult = stepRig(state.rig, input.flapPressed, dt);
  events.push(...rigResult.events);

  // 2. SkyPhase / Speed
  const runTimeSec = state.runTimeSec + dt;
  const skyPhase = getSkyPhase(runTimeSec);
  const scrollSpeed = getScrollSpeed(runTimeSec);
  const distancePx = state.distancePx + scrollSpeed * dt;

  if (skyPhase !== state.skyPhase) {
    events.push({ type: 'SKY_PHASE_CHANGE', phase: skyPhase });
  }

  // 3. Entity kinematics / culling
  const movedKites: RivalKite[] = [];
  for (const kite of state.rivalKites) {
    const advanced = advanceRivalKite(kite, runTimeSec, scrollSpeed, dt);
    if (advanced !== null) {
      movedKites.push(advanced);
    }
  }

  const movedClouds: ThunderCloud[] = [];
  for (const cloud of state.thunderClouds) {
    const advanced = advanceThunderCloud(cloud, scrollSpeed, dt);
    if (advanced !== null) {
      movedClouds.push(advanced);
    }
  }

  // 4. Spawner
  const preSpawnState: RunState = {
    ...state,
    runTimeSec,
    distancePx,
    scrollSpeed,
    skyPhase,
    rig: rigResult.rig,
    rivalKites: movedKites,
    thunderClouds: movedClouds,
  };
  const spawned = stepSpawner(preSpawnState, dt);
  events.push(...spawned.events);

  // 5. Score timers
  let score = advanceScoreTimers(state.score, scrollSpeed, dt);

  // 6. Phase A Target Manja Slices
  let rivalKites = spawned.rivalKites;
  const slices = findTargetManjaSlices(rigResult.rig, rivalKites);
  if (slices.length > 0) {
    const sliceByKiteId = new Map(slices.map((s) => [s.kiteId, s.snapPoint]));
    rivalKites = rivalKites.map((kite) => {
      const snapPoint = sliceByKiteId.get(kite.id);
      if (!snapPoint) {
        return kite;
      }
      const sliceRes = recordSlice(score, kite.id, snapPoint.x, snapPoint.y);
      score = sliceRes.score;
      events.push(...sliceRes.events);
      return {
        ...kite,
        lifecycle: 'SEVERED',
        severedTime: 0,
        severedRotation: 0,
        severedVx: SEVERED_VX,
        severedVy: SEVERED_VY,
        snapPoint,
      };
    });
  }

  // 7. Phase B Lethal Checks
  const lethalHit = findLethalCollision(rigResult.rig, rivalKites, spawned.thunderClouds);
  const isGameOver = lethalHit !== null;
  const gameOverCause = lethalHit ? lethalHit.cause : null;
  const gameOverPoint = lethalHit ? lethalHit.point : null;

  if (lethalHit) {
    events.push({
      type: 'GAME_OVER',
      cause: lethalHit.cause,
      x: lethalHit.point.x,
      y: lethalHit.point.y,
      finalScore: score.totalScore,
    });
  }

  return {
    state: {
      seed: state.seed,
      rngState: spawned.rngState,
      runTimeSec,
      distancePx,
      scrollSpeed,
      skyPhase,
      rig: rigResult.rig,
      rivalKites,
      thunderClouds: spawned.thunderClouds,
      score,
      spawner: spawned.spawner,
      isGameOver,
      gameOverCause,
      gameOverPoint,
    },
    events,
  };
}
