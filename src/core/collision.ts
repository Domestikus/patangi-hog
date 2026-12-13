import { PHYSICS } from './constants';
import { sampleSlingPolyline } from './rig';
import type { GameOverCause, RigState, RivalKite, ThunderCloud, Vec2 } from './types';

const MANJA_HALF_WIDTH = PHYSICS.manjaThickness * 0.5;
const EPSILON = 1e-9;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): Vec2 {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= EPSILON) {
    return { x: ax, y: ay };
  }
  const t = clamp01(((px - ax) * abx + (py - ay) * aby) / abLenSq);
  return { x: ax + abx * t, y: ay + aby * t };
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
  const d1x = a1.x - a0.x;
  const d1y = a1.y - a0.y;
  const d2x = b1.x - b0.x;
  const d2y = b1.y - b0.y;
  const rx = a0.x - b0.x;
  const ry = a0.y - b0.y;

  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;

  let s = 0;
  let t = 0;

  if (a <= EPSILON && e <= EPSILON) {
    return { pA: a0, pB: b0, distSq: distSq(a0.x, a0.y, b0.x, b0.y) };
  }

  if (a <= EPSILON) {
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= EPSILON) {
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y;
      const denom = a * e - b * b;
      s = denom > EPSILON ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;

      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }

  const pA: Vec2 = { x: a0.x + d1x * s, y: a0.y + d1y * s };
  const pB: Vec2 = { x: b0.x + d2x * t, y: b0.y + d2y * t };
  return { pA, pB, distSq: distSq(pA.x, pA.y, pB.x, pB.y) };
}

function weightedContactPoint(ax: number, ay: number, rA: number, bx: number, by: number, rB: number): Vec2 {
  const sum = rA + rB;
  if (sum <= EPSILON) {
    return { x: ax, y: ay };
  }
  const weight = rA / sum;
  return {
    x: ax + (bx - ax) * weight,
    y: ay + (by - ay) * weight,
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
  const slices: Array<{ kiteId: number; snapPoint: Vec2 }> = [];

  for (const kite of rivalKites) {
    if (kite.kind !== 'TARGET' || !isRivalKiteCollidable(kite)) {
      continue;
    }
    const snapPoint = closestPointOnSegment(
      rig.kiteX,
      rig.kiteY,
      kite.headX,
      kite.headY,
      kite.anchorX,
      PHYSICS.rooftopsY,
    );
    if (distSq(rig.kiteX, rig.kiteY, snapPoint.x, snapPoint.y) <= maxDistSq) {
      slices.push({ kiteId: kite.id, snapPoint });
    }
  }

  return slices;
}

function checkThunderCloudCircleHit(
  rig: RigState,
  thunderClouds: readonly ThunderCloud[],
): Vec2 | null {
  const rigCircles: ReadonlyArray<{ x: number; y: number; r: number }> = [
    { x: rig.kiteX, y: rig.kiteY, r: PHYSICS.kiteHitboxRadius },
    { x: rig.hogX, y: rig.hogY, r: PHYSICS.hogHitboxRadius },
  ];

  for (const cloud of thunderClouds) {
    const ax = cloud.x - cloud.halfLength;
    const bx = cloud.x + cloud.halfLength;
    for (const part of rigCircles) {
      const closest = closestPointOnSegment(part.x, part.y, ax, cloud.y, bx, cloud.y);
      const hitRadius = part.r + cloud.radius;
      if (distSq(part.x, part.y, closest.x, closest.y) <= hitRadius * hitRadius) {
        return weightedContactPoint(part.x, part.y, part.r, closest.x, closest.y, cloud.radius);
      }
    }
  }
  return null;
}

function checkRivalKiteCircleHit(
  rig: RigState,
  collidableKites: readonly RivalKite[],
): Vec2 | null {
  const rigCircles: ReadonlyArray<{ x: number; y: number; r: number }> = [
    { x: rig.kiteX, y: rig.kiteY, r: PHYSICS.kiteHitboxRadius },
    { x: rig.hogX, y: rig.hogY, r: PHYSICS.hogHitboxRadius },
  ];

  for (const kite of collidableKites) {
    for (const part of rigCircles) {
      // Both Hazard Kite and intact Target Kite bodies are lethal
      const bodyRadius = part.r + PHYSICS.rivalHitboxRadius;
      if (distSq(part.x, part.y, kite.headX, kite.headY) <= bodyRadius * bodyRadius) {
        return weightedContactPoint(
          part.x,
          part.y,
          part.r,
          kite.headX,
          kite.headY,
          PHYSICS.rivalHitboxRadius,
        );
      }

      // Only Hazard Manja is lethal to Kite / Hog; Target Manja is safe or sliced in Phase A
      if (kite.kind === 'HAZARD') {
        const closest = closestPointOnSegment(
          part.x,
          part.y,
          kite.headX,
          kite.headY,
          kite.anchorX,
          PHYSICS.rooftopsY,
        );
        const manjaRadius = part.r + MANJA_HALF_WIDTH;
        if (distSq(part.x, part.y, closest.x, closest.y) <= manjaRadius * manjaRadius) {
          return weightedContactPoint(
            part.x,
            part.y,
            part.r,
            closest.x,
            closest.y,
            MANJA_HALF_WIDTH,
          );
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
      const closestOnSling = closestPointOnSegment(kite.headX, kite.headY, s0.x, s0.y, s1.x, s1.y);
      if (distSq(kite.headX, kite.headY, closestOnSling.x, closestOnSling.y) <= bodyHitSq) {
        return closestOnSling;
      }

      if (kite.kind === 'HAZARD') {
        const manjaStart: Vec2 = { x: kite.headX, y: kite.headY };
        const manjaEnd: Vec2 = { x: kite.anchorX, y: PHYSICS.rooftopsY };
        const res = segmentToSegmentClosestPoints(s0, s1, manjaStart, manjaEnd);
        if (res.distSq <= manjaHitSq) {
          return res.pA;
        }
      }
    }

    for (const cloud of thunderClouds) {
      const c0: Vec2 = { x: cloud.x - cloud.halfLength, y: cloud.y };
      const c1: Vec2 = { x: cloud.x + cloud.halfLength, y: cloud.y };
      const res = segmentToSegmentClosestPoints(s0, s1, c0, c1);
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

  // 2. Thunder Cloud (Player Kite / Pygmy Hog)
  const cloudPoint = checkThunderCloudCircleHit(rig, thunderClouds);
  if (cloudPoint) {
    return { cause: 'thunder_cloud', point: cloudPoint };
  }

  // 3. Rival Kite body or Hazard Manja (Player Kite / Pygmy Hog)
  const collidableKites = rivalKites.filter(isRivalKiteCollidable);
  const kitePoint = checkRivalKiteCircleHit(rig, collidableKites);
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
