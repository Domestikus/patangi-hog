import { PHYSICS } from './constants';
import { sampleSlingPolyline } from './rig';
import type { GameOverCause, RigState, RivalKite, ThunderCloud, Vec2 } from './types';

const MANJA_HALF_WIDTH = PHYSICS.manjaThickness * 0.5;
const EPSILON = 1e-9;

interface RigCircle {
  center: Vec2;
  radius: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function distSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function getRigCircles(rig: RigState): readonly [RigCircle, RigCircle] {
  return [
    { center: { x: rig.kiteX, y: rig.kiteY }, radius: PHYSICS.kiteHitboxRadius },
    { center: { x: rig.hogX, y: rig.hogY }, radius: PHYSICS.hogHitboxRadius },
  ];
}

function getManjaSegment(kite: RivalKite): readonly [Vec2, Vec2] {
  return [
    { x: kite.headX, y: kite.headY },
    { x: kite.anchorX, y: PHYSICS.rooftopsY },
  ];
}

function getCloudSegment(cloud: ThunderCloud): readonly [Vec2, Vec2] {
  return [
    { x: cloud.x - cloud.halfLength, y: cloud.y },
    { x: cloud.x + cloud.halfLength, y: cloud.y },
  ];
}

function closestPointOnSegment(point: Vec2, segStart: Vec2, segEnd: Vec2): Vec2 {
  const segDx = segEnd.x - segStart.x;
  const segDy = segEnd.y - segStart.y;
  const segLenSq = segDx * segDx + segDy * segDy;
  if (segLenSq <= EPSILON) {
    return segStart;
  }
  const t = clamp01(((point.x - segStart.x) * segDx + (point.y - segStart.y) * segDy) / segLenSq);
  return { x: segStart.x + segDx * t, y: segStart.y + segDy * t };
}

/**
 * Exact closest-points pair between two finite segments [a0, a1] and [b0, b1]
 * (Ericson, Real-Time Collision Detection §5.1.9). Handles crossing, parallel,
 * and degenerate zero-length segments uniformly.
 */
function segmentToSegmentClosestPoints(
  a0: Vec2,
  a1: Vec2,
  b0: Vec2,
  b1: Vec2,
): { pA: Vec2; pB: Vec2; distSq: number } {
  const dirAx = a1.x - a0.x;
  const dirAy = a1.y - a0.y;
  const dirBx = b1.x - b0.x;
  const dirBy = b1.y - b0.y;
  const offsetX = a0.x - b0.x;
  const offsetY = a0.y - b0.y;

  const segALenSq = dirAx * dirAx + dirAy * dirAy;
  const segBLenSq = dirBx * dirBx + dirBy * dirBy;
  const segBDotOffset = dirBx * offsetX + dirBy * offsetY;

  let paramA = 0;
  let paramB = 0;

  if (segALenSq <= EPSILON && segBLenSq <= EPSILON) {
    return { pA: a0, pB: b0, distSq: distSq(a0, b0) };
  }

  if (segALenSq <= EPSILON) {
    paramB = clamp01(segBDotOffset / segBLenSq);
  } else {
    const segADotOffset = dirAx * offsetX + dirAy * offsetY;
    if (segBLenSq <= EPSILON) {
      paramA = clamp01(-segADotOffset / segALenSq);
    } else {
      const segADotSegB = dirAx * dirBx + dirAy * dirBy;
      const denom = segALenSq * segBLenSq - segADotSegB * segADotSegB;
      paramA =
        denom > EPSILON
          ? clamp01((segADotSegB * segBDotOffset - segADotOffset * segBLenSq) / denom)
          : 0;
      paramB = (segADotSegB * paramA + segBDotOffset) / segBLenSq;

      if (paramB < 0) {
        paramB = 0;
        paramA = clamp01(-segADotOffset / segALenSq);
      } else if (paramB > 1) {
        paramB = 1;
        paramA = clamp01((segADotSegB - segADotOffset) / segALenSq);
      }
    }
  }

  const pA: Vec2 = { x: a0.x + dirAx * paramA, y: a0.y + dirAy * paramA };
  const pB: Vec2 = { x: b0.x + dirBx * paramB, y: b0.y + dirBy * paramB };
  return { pA, pB, distSq: distSq(pA, pB) };
}

function weightedContactPoint(a: Vec2, rA: number, b: Vec2, rB: number): Vec2 {
  const sum = rA + rB;
  if (sum <= EPSILON) {
    return a;
  }
  const weight = rA / sum;
  return {
    x: a.x + (b.x - a.x) * weight,
    y: a.y + (b.y - a.y) * weight,
  };
}

/**
 * Returns true iff the Rival Kite is physically active in the flight lane
 * (ALOFT, or ASCENDING once its head clears the rooftops telegraph threshold).
 */
export function isRivalKiteCollidable(kite: RivalKite): boolean {
  return (
    kite.lifecycle === 'ALOFT' ||
    (kite.lifecycle === 'ASCENDING' && kite.headY < PHYSICS.rooftopsY - 12)
  );
}

/**
 * Phase A: Evaluates Target Manja Slices exclusively using the Player Kite's
 * wider cutting radius (kiteSliceRadius + manjaHalfWidth = 22.5 px).
 */
export function findTargetManjaSlices(
  rig: RigState,
  rivalKites: readonly RivalKite[],
): Array<{ kiteId: number; snapPoint: Vec2 }> {
  const maxDistSq = (PHYSICS.kiteSliceRadius + MANJA_HALF_WIDTH) ** 2;
  const kiteCenter: Vec2 = { x: rig.kiteX, y: rig.kiteY };
  const slices: Array<{ kiteId: number; snapPoint: Vec2 }> = [];

  for (const kite of rivalKites) {
    if (kite.kind !== 'TARGET' || !isRivalKiteCollidable(kite)) {
      continue;
    }
    const [manjaStart, manjaEnd] = getManjaSegment(kite);
    const snapPoint = closestPointOnSegment(kiteCenter, manjaStart, manjaEnd);
    if (distSq(kiteCenter, snapPoint) <= maxDistSq) {
      slices.push({ kiteId: kite.id, snapPoint });
    }
  }

  return slices;
}

function checkThunderCloudCircleHit(
  rigCircles: readonly [RigCircle, RigCircle],
  thunderClouds: readonly ThunderCloud[],
): Vec2 | null {
  for (const cloud of thunderClouds) {
    const [cloudStart, cloudEnd] = getCloudSegment(cloud);
    for (const part of rigCircles) {
      const closest = closestPointOnSegment(part.center, cloudStart, cloudEnd);
      const hitRadius = part.radius + cloud.radius;
      if (distSq(part.center, closest) <= hitRadius * hitRadius) {
        return weightedContactPoint(part.center, part.radius, closest, cloud.radius);
      }
    }
  }
  return null;
}

function checkRivalKiteCircleHit(
  rigCircles: readonly [RigCircle, RigCircle],
  collidableKites: readonly RivalKite[],
): Vec2 | null {
  for (const kite of collidableKites) {
    const kiteHead: Vec2 = { x: kite.headX, y: kite.headY };
    const [manjaStart, manjaEnd] = getManjaSegment(kite);

    for (const part of rigCircles) {
      // Both Hazard Kite and intact Target Kite bodies are lethal
      const bodyRadius = part.radius + PHYSICS.rivalHitboxRadius;
      if (distSq(part.center, kiteHead) <= bodyRadius * bodyRadius) {
        return weightedContactPoint(
          part.center,
          part.radius,
          kiteHead,
          PHYSICS.rivalHitboxRadius,
        );
      }

      // Only Hazard Manja is lethal to Kite / Hog; Target Manja is safe or sliced in Phase A
      if (kite.kind === 'HAZARD') {
        const closest = closestPointOnSegment(part.center, manjaStart, manjaEnd);
        const manjaRadius = part.radius + MANJA_HALF_WIDTH;
        if (distSq(part.center, closest) <= manjaRadius * manjaRadius) {
          return weightedContactPoint(part.center, part.radius, closest, MANJA_HALF_WIDTH);
        }
      }
    }
  }
  return null;
}

function checkSlingSnapHit(
  rig: RigState,
  collidableKites: readonly RivalKite[],
  thunderClouds: readonly ThunderCloud[],
): Vec2 | null {
  const slingPoints = sampleSlingPolyline(rig);
  const bodyHitSq = PHYSICS.rivalHitboxRadius * PHYSICS.rivalHitboxRadius;
  const manjaHitSq = MANJA_HALF_WIDTH * MANJA_HALF_WIDTH;

  for (let i = 0; i < slingPoints.length - 1; i++) {
    const s0 = slingPoints[i];
    const s1 = slingPoints[i + 1];
    if (!s0 || !s1) {
      continue;
    }

    for (const kite of collidableKites) {
      const kiteHead: Vec2 = { x: kite.headX, y: kite.headY };
      const closestOnSling = closestPointOnSegment(kiteHead, s0, s1);
      if (distSq(kiteHead, closestOnSling) <= bodyHitSq) {
        return closestOnSling;
      }

      if (kite.kind === 'HAZARD') {
        const [manjaStart, manjaEnd] = getManjaSegment(kite);
        const res = segmentToSegmentClosestPoints(s0, s1, manjaStart, manjaEnd);
        if (res.distSq <= manjaHitSq) {
          return res.pA;
        }
      }
    }

    for (const cloud of thunderClouds) {
      const [cloudStart, cloudEnd] = getCloudSegment(cloud);
      const res = segmentToSegmentClosestPoints(s0, s1, cloudStart, cloudEnd);
      if (res.distSq <= cloud.radius * cloud.radius) {
        return res.pA;
      }
    }
  }

  return null;
}

/**
 * Phase B: Evaluates lethal hazards in strict priority order:
 * 1. 'rooftops' -> 2. 'thunder_cloud' -> 3. 'rival_kite' -> 4. 'sling_snap'.
 */
export function findLethalCollision(
  rig: RigState,
  rivalKites: readonly RivalKite[],
  thunderClouds: readonly ThunderCloud[],
): { cause: GameOverCause; point: Vec2 } | null {
  // 1. Rooftops
  if (rig.kiteY + PHYSICS.kiteHitboxRadius >= PHYSICS.rooftopsY) {
    return { cause: 'rooftops', point: { x: rig.kiteX, y: PHYSICS.rooftopsY } };
  }
  if (rig.hogY + PHYSICS.hogHitboxRadius >= PHYSICS.rooftopsY) {
    return { cause: 'rooftops', point: { x: rig.hogX, y: PHYSICS.rooftopsY } };
  }

  const rigCircles = getRigCircles(rig);

  // 2. Thunder Cloud (Player Kite / Pygmy Hog)
  const cloudPoint = checkThunderCloudCircleHit(rigCircles, thunderClouds);
  if (cloudPoint) {
    return { cause: 'thunder_cloud', point: cloudPoint };
  }

  // 3. Rival Kite body or Hazard Manja (Player Kite / Pygmy Hog)
  const collidableKites = rivalKites.filter(isRivalKiteCollidable);
  const kitePoint = checkRivalKiteCircleHit(rigCircles, collidableKites);
  if (kitePoint) {
    return { cause: 'rival_kite', point: kitePoint };
  }

  // 4. Sling Snap (4-segment inner Bézier vs Rival Kite body, Hazard Manja, or Thunder Cloud)
  const slingPoint = checkSlingSnapHit(rig, collidableKites, thunderClouds);
  if (slingPoint) {
    return { cause: 'sling_snap', point: slingPoint };
  }

  return null;
}
