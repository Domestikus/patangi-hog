import { PHYSICS, PLAYFIELD } from './constants';
import type { RigState, RunEvent, SlingMode, Vec2 } from './types';

const SLING_SAMPLE_SPAN = 1 - 2 * PHYSICS.slingForgivenessRatio;
const SLING_SAMPLE_T = Array.from(
  { length: PHYSICS.slingSegments + 1 },
  (_, index) =>
    PHYSICS.slingForgivenessRatio + (SLING_SAMPLE_SPAN * index) / PHYSICS.slingSegments,
);

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeHogAndSlingGeometry(
  kiteX: number,
  kiteY: number,
  theta: number,
  r: number,
): { hogX: number; hogY: number; slingCtrlX: number; slingCtrlY: number } {
  const hogX = kiteX - r * Math.sin(theta);
  const hogY = kiteY + r * Math.cos(theta);
  const mx = (kiteX + hogX) * 0.5;
  const my = (kiteY + hogY) * 0.5;

  if (PHYSICS.slackTensionEnabled && r < PHYSICS.slingLength) {
    const sag = Math.sqrt(Math.max(0, PHYSICS.slingLength * PHYSICS.slingLength - r * r)) * 0.52;
    return {
      hogX,
      hogY,
      slingCtrlX: mx - sag * 0.35,
      slingCtrlY: my + sag * 0.94,
    };
  }

  return {
    hogX,
    hogY,
    slingCtrlX: mx,
    slingCtrlY: my,
  };
}

/**
 * Returns the locked t = 0 opening Rig pose defined in SPEC.md §1.
 */
export function createInitialRig(): RigState {
  const kiteX = PLAYFIELD.kiteX;
  const kiteY = PLAYFIELD.initialKiteY;
  const theta = degToRad(PLAYFIELD.initialThetaDeg);
  const r = PHYSICS.slingLength;
  const geom = computeHogAndSlingGeometry(kiteX, kiteY, theta, r);

  return {
    kiteX,
    kiteY,
    kiteVy: 0,
    kiteAy: 0,
    theta,
    thetaVel: 0,
    r,
    rVel: 0,
    tension: 0,
    slingMode: 'TAUT',
    snapFlash: 0,
    ...geom,
  };
}

/**
 * Advances the Rig by one fixed-timestep tick using the 5-stage ADR-0003 integrator.
 */
export function stepRig(
  rig: RigState,
  flapPressed: boolean,
  dt: number,
): { rig: RigState; events: RunEvent[] } {
  const events: RunEvent[] = [];

  const kiteX = rig.kiteX;
  let kiteY = rig.kiteY;
  let kiteVy = rig.kiteVy;
  let theta = rig.theta;
  let thetaVel = rig.thetaVel;
  let r = rig.r;
  let rVel = rig.rVel;

  // 1. Discrete Tap Impulse
  if (flapPressed) {
    const prevKiteVy = kiteVy;
    kiteVy = -PHYSICS.tapVelocity;
    thetaVel += PHYSICS.tapSwingKick;
    const tapDeltaVy = kiteVy - prevKiteVy;
    if (PHYSICS.slackTensionEnabled) {
      rVel = clamp(
        rVel + -tapDeltaVy * Math.cos(theta) * PHYSICS.yankTransfer,
        -PHYSICS.maxRadialVel,
        PHYSICS.maxRadialVel,
      );
    }
    events.push({ type: 'TAP', kiteY: rig.kiteY });
  }

  // 2. Player Kite Vertical Integration (semi-implicit Euler + soft Wind Ceiling)
  const vyBeforeStep = kiteVy;
  kiteVy = Math.min(kiteVy + PHYSICS.gravity * dt, PHYSICS.maxFallSpeed);
  kiteY += kiteVy * dt;
  if (kiteY < PHYSICS.windCeilingY) {
    kiteY = PHYSICS.windCeilingY;
    kiteVy = Math.max(0, kiteVy);
  }
  const kiteAy = dt > 0 ? (kiteVy - vyBeforeStep) / dt : 0;

  // 3. Pygmy Hog Angular Pendulum (theta in [0, degToRad(85)])
  const climbRatio = kiteVy < 0 ? -kiteVy / PHYSICS.tapVelocity : 0;
  const effL = Math.max(20, PHYSICS.slackTensionEnabled ? r : PHYSICS.slingLength);
  const slackTorqueScale =
    PHYSICS.slackTensionEnabled && r < PHYSICS.slingLength - PHYSICS.slackEpsilon ? 0.55 : 1.0;
  const alpha =
    -slackTorqueScale * (PHYSICS.pendulumGravity / effL) * Math.sin(theta) +
    (PHYSICS.windDragTorque + PHYSICS.climbTrailFactor * climbRatio) * Math.cos(theta) -
    PHYSICS.angularDamping * thetaVel;
  thetaVel += alpha * dt;
  theta += thetaVel * dt;

  const maxTrailAngleRad = degToRad(PHYSICS.maxTrailAngleDeg);
  if (theta <= 0) {
    theta = 0;
    if (thetaVel < 0) {
      thetaVel = 0;
    }
  } else if (theta >= maxTrailAngleRad) {
    theta = maxTrailAngleRad;
    if (thetaVel > 0) {
      thetaVel = 0;
    }
  }

  // 4. Unilateral Sling Slack & Elastic Tension
  const wasSlack = r < PHYSICS.slingLength - PHYSICS.slackEpsilon;
  const gEff = PHYSICS.pendulumGravity - kiteAy * PHYSICS.diveSlackCoupling;
  const centrifugal = r * thetaVel * thetaVel;
  let rAcc = gEff * Math.cos(theta) + centrifugal;
  let tension = 0;
  let slingMode: SlingMode = 'SLACK';

  if (r >= PHYSICS.slingLength) {
    const stretch = r - PHYSICS.slingLength;
    const springDamperAcc = -PHYSICS.slingStiffness * stretch - PHYSICS.slingRadialDamping * rVel;
    // Unilateral Sling: pulls inward only, never pushes outward
    const tensionAcc = Math.min(0, springDamperAcc);
    rAcc += tensionAcc;
    tension = clamp(-tensionAcc / PHYSICS.tensionNormDivisor, 0, 1);
    slingMode = tension > PHYSICS.highTensionThreshold ? 'HIGH_TENSION' : 'TAUT';
  } else {
    rAcc += -PHYSICS.slackAirDrag * rVel;
  }

  rVel += rAcc * dt;
  r += rVel * dt;

  const minR = PHYSICS.slingLength * PHYSICS.minSlackRatio;
  const maxR = PHYSICS.slingLength + PHYSICS.maxSlingStretch;
  if (r <= minR) {
    r = minR;
    if (rVel < 0) {
      rVel = 0;
    }
  } else if (r >= maxR) {
    r = maxR;
    if (rVel > 0) {
      rVel = 0;
    }
    tension = 1;
    slingMode = 'HIGH_TENSION';
  }

  const snappedNow = wasSlack && r >= PHYSICS.slingLength;
  const snapFlash = snappedNow
    ? 1.0
    : Math.max(0, rig.snapFlash - dt * PHYSICS.snapFlashDecayRate);
  if (snappedNow) {
    events.push({ type: 'SLING_SNAP', tension });
  }

  // 5. Derived Pygmy Hog Position & Curved Sling Bézier Geometry
  const geom = computeHogAndSlingGeometry(kiteX, kiteY, theta, r);

  return {
    rig: {
      kiteX,
      kiteY,
      kiteVy,
      kiteAy,
      theta,
      thetaVel,
      r,
      rVel,
      tension,
      slingMode,
      snapFlash,
      ...geom,
    },
    events,
  };
}

/**
 * Samples 5 points along the quadratic Bézier Sling at t in [0.20, 0.35, 0.50, 0.65, 0.80],
 * producing 4 inner collision segments with 20% junction forgiveness at each end.
 */
export function sampleSlingPolyline(rig: RigState): Vec2[] {
  return SLING_SAMPLE_T.map((t) => {
    const oneMinusT = 1 - t;
    const a = oneMinusT * oneMinusT;
    const b = 2 * oneMinusT * t;
    const c = t * t;
    return {
      x: a * rig.kiteX + b * rig.slingCtrlX + c * rig.hogX,
      y: a * rig.kiteY + b * rig.slingCtrlY + c * rig.hogY,
    };
  });
}
