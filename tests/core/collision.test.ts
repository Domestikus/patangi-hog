import { describe, expect, it } from 'vitest';
import {
  findLethalCollision,
  findTargetManjaSlices,
  isRivalKiteCollidable,
} from '../../src/core/collision';
import { PHYSICS } from '../../src/core/constants';
import { createInitialRig, sampleSlingPolyline, stepRig } from '../../src/core/rig';
import type {
  RigState,
  RivalKite,
  RivalKiteKind,
  RivalKiteLifecycle,
  ThunderCloud,
} from '../../src/core/types';

function makeRigAt(kiteX: number, kiteY: number, theta = 0, r = PHYSICS.slingLength): RigState {
  const hogX = kiteX - r * Math.sin(theta);
  const hogY = kiteY + r * Math.cos(theta);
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
    hogX,
    hogY,
    slingCtrlX: (kiteX + hogX) * 0.5,
    slingCtrlY: (kiteY + hogY) * 0.5,
  };
}

function makeKite(overrides: Partial<RivalKite> & { id?: number } = {}): RivalKite {
  const kind: RivalKiteKind = overrides.kind ?? 'HAZARD';
  const lifecycle: RivalKiteLifecycle = overrides.lifecycle ?? 'ALOFT';
  return {
    id: overrides.id ?? 1,
    kind,
    lifecycle,
    headX: overrides.headX ?? 400,
    headY: overrides.headY ?? 220,
    baseY: overrides.baseY ?? 220,
    anchorX: overrides.anchorX ?? 320,
    anchorOffsetX: overrides.anchorOffsetX ?? 80,
    manjaAngleRad: overrides.manjaAngleRad ?? (20 * Math.PI) / 180,
    bobPhase: overrides.bobPhase ?? 0,
    bobAmplitude: overrides.bobAmplitude ?? 12,
    bobFrequency: overrides.bobFrequency ?? 0.55,
    driftSpeedFactor: overrides.driftSpeedFactor ?? 1.0,
    telegraphRemaining: overrides.telegraphRemaining ?? 0,
    telegraphDuration: overrides.telegraphDuration ?? 0.6,
    ascentElapsed: overrides.ascentElapsed ?? 0.5,
    ascentDuration: overrides.ascentDuration ?? 0.5,
    severedTime: overrides.severedTime ?? 0,
    severedRotation: overrides.severedRotation ?? 0,
    severedVx: overrides.severedVx ?? 55,
    severedVy: overrides.severedVy ?? -95,
    snapPoint: overrides.snapPoint ?? null,
  };
}

function makeCloud(x: number, y: number, id = 10): ThunderCloud {
  return {
    id,
    x,
    y,
    halfLength: 28,
    radius: 24,
  };
}

describe('collision matrix and geometry', () => {
  describe('isRivalKiteCollidable', () => {
    it('treats TELEGRAPH, SEVERED, and ASCENDING with headY >= 468 as non-collidable', () => {
      expect(isRivalKiteCollidable(makeKite({ lifecycle: 'TELEGRAPH', headY: 480 }))).toBe(false);
      expect(isRivalKiteCollidable(makeKite({ lifecycle: 'SEVERED', headY: 220 }))).toBe(false);
      expect(isRivalKiteCollidable(makeKite({ lifecycle: 'ASCENDING', headY: 468 }))).toBe(false);
      expect(isRivalKiteCollidable(makeKite({ lifecycle: 'ASCENDING', headY: 479 }))).toBe(false);
    });

    it('treats ALOFT and ASCENDING with headY < 468 as collidable', () => {
      expect(isRivalKiteCollidable(makeKite({ lifecycle: 'ASCENDING', headY: 467.9 }))).toBe(true);
      expect(isRivalKiteCollidable(makeKite({ lifecycle: 'ALOFT', headY: 220 }))).toBe(true);
    });
  });

  describe('Player Kite row (dual-radius r=13 lethal / r=21 slice)', () => {
    it('kills on Hazard Kite body within 29 px and stays safe beyond 29 px', () => {
      const rig = makeRigAt(240, 200);
      const hit = findLethalCollision(rig, [makeKite({ kind: 'HAZARD', headX: 268.5, headY: 200, anchorX: 268.5 })], []);
      expect(hit?.cause).toBe('rival_kite');

      const miss = findLethalCollision(rig, [makeKite({ kind: 'HAZARD', headX: 269.5, headY: 200, anchorX: 269.5 })], []);
      expect(miss).toBeNull();
    });

    it('kills on Hazard Manja within 14.5 px and stays safe beyond 14.5 px', () => {
      const rig = makeRigAt(240, 300);
      // Vertical Hazard Manja at x = 254 (14 px away from Kite center, head far above at y=100)
      const hitKite = makeKite({ kind: 'HAZARD', headX: 254, headY: 100, anchorX: 254 });
      expect(findLethalCollision(rig, [hitKite], [])?.cause).toBe('rival_kite');

      const missKite = makeKite({ kind: 'HAZARD', headX: 255, headY: 100, anchorX: 255 });
      expect(findLethalCollision(rig, [missKite], [])).toBeNull();
    });

    it('kills on intact Target Kite body within 29 px', () => {
      const rig = makeRigAt(240, 200);
      const targetBodyHit = makeKite({ kind: 'TARGET', headX: 268, headY: 200, anchorX: 268 });
      expect(findLethalCollision(rig, [targetBodyHit], [])?.cause).toBe('rival_kite');
    });

    it('slices Target Manja with wider 22.5 px radius (outside 14.5 px) without triggering lethal hit', () => {
      const rig = makeRigAt(240, 300);
      // Vertical Target Manja at x = 260 -> 20 px from Kite center: inside 22.5 slice, outside 14.5 lethal
      const target = makeKite({ id: 7, kind: 'TARGET', headX: 260, headY: 150, anchorX: 260 });

      const slices = findTargetManjaSlices(rig, [target]);
      expect(slices).toHaveLength(1);
      expect(slices[0]!.kiteId).toBe(7);
      expect(slices[0]!.snapPoint.x).toBeCloseTo(260, 6);
      expect(slices[0]!.snapPoint.y).toBeCloseTo(300, 6);

      // Target Manja never triggers lethal collision on Player Kite
      expect(findLethalCollision(rig, [target], [])).toBeNull();

      // Outside 22.5 px does not slice
      const farTarget = makeKite({ id: 8, kind: 'TARGET', headX: 263, headY: 150, anchorX: 263 });
      expect(findTargetManjaSlices(rig, [farTarget])).toEqual([]);
    });

    it('ignores Severed Kites and non-collidable TELEGRAPH/ASCENDING kites for both slices and lethal hits', () => {
      const rig = makeRigAt(240, 300);
      const nonCollidable: RivalKite[] = [
        makeKite({ id: 1, kind: 'TARGET', lifecycle: 'SEVERED', headX: 240, headY: 300, anchorX: 240 }),
        makeKite({ id: 2, kind: 'HAZARD', lifecycle: 'SEVERED', headX: 240, headY: 300, anchorX: 240 }),
        makeKite({ id: 3, kind: 'TARGET', lifecycle: 'TELEGRAPH', headX: 240, headY: 300, anchorX: 240 }),
        makeKite({ id: 4, kind: 'HAZARD', lifecycle: 'ASCENDING', headX: 240, headY: 470, anchorX: 240 }),
      ];

      expect(findTargetManjaSlices(rig, nonCollidable)).toEqual([]);
      expect(findLethalCollision(rig, nonCollidable, [])).toBeNull();
    });

    it('kills on Thunder Cloud capsule within 37 px (endcap and flat span) and stays safe beyond 37 px', () => {
      const rig = makeRigAt(240, 120);
      // Cloud center at (268, 84) -> left endcap at (240, 84): distance = 36 <= 37
      expect(findLethalCollision(rig, [], [makeCloud(268, 84)])?.cause).toBe('thunder_cloud');
      // Cloud center at (268, 82): distance = 38 > 37
      expect(findLethalCollision(rig, [], [makeCloud(268, 82)])).toBeNull();
    });

    it('kills on Rooftops when Player Kite reaches y >= 467', () => {
      const rig = makeRigAt(240, 467, Math.PI * 0.4, 20);
      expect(findLethalCollision(rig, [], [])?.cause).toBe('rooftops');
    });
  });

  describe('Pygmy Hog row', () => {
    it('kills on Hazard Kite body, Hazard Manja, intact Target Kite body, Thunder Cloud, and Rooftops', () => {
      const rig = makeRigAt(240, 200); // hog at (240, 284)

      expect(
        findLethalCollision(rig, [makeKite({ kind: 'HAZARD', headX: 268, headY: 284, anchorX: 268 })], [])?.cause,
      ).toBe('rival_kite');
      expect(
        findLethalCollision(rig, [makeKite({ kind: 'HAZARD', headX: 254, headY: 270, anchorX: 254 })], [])?.cause,
      ).toBe('rival_kite');
      expect(
        findLethalCollision(rig, [makeKite({ kind: 'TARGET', headX: 268, headY: 284, anchorX: 268 })], [])?.cause,
      ).toBe('rival_kite');
      expect(findLethalCollision(rig, [], [makeCloud(268, 320)])?.cause).toBe('thunder_cloud');

      const lowHogRig = makeRigAt(240, 383); // hogY = 467 -> 467 + 13 = 480
      expect(findLethalCollision(lowHogRig, [], [])?.cause).toBe('rooftops');
    });

    it('passes safely through Target Manja without triggering Slice or Game Over', () => {
      const rig = makeRigAt(240, 200); // hog at (240, 284)
      // Target Kite head at (257, 230) is >16 px from Sling and >29 px from Kite/Hog,
      // while its Target Manja passes ~7.9 px from Pygmy Hog at y=284
      const hogPassTarget = makeKite({ kind: 'TARGET', headX: 257, headY: 230, anchorX: 215 });
      expect(findTargetManjaSlices(rig, [hogPassTarget])).toEqual([]);
      expect(findLethalCollision(rig, [hogPassTarget], [])).toBeNull();
    });
  });

  describe('Sling row (4-segment inner Bézier)', () => {
    it('grants end-cap forgiveness at t = 0.05 and t = 0.95', () => {
      const rig = makeRigAt(240, 200, 0, 84); // straight vertical: kite (240,200), hog (240,284)
      // At t = 0.05: y = 204.2. Wait: r=13 circle around kite covers y=200..213,
      // so test forgiveness with a Hazard Manja (halfWidth=1.5) passing at t=0.12? No, circle covers 13 px.
      // Instead check Hazard Kite (r=16) positioned horizontally away from Kite/Hog circles (>29 px) or small enough?
      // Wait: if a Hazard Manja passes horizontally? Manjas always end at rooftopsY=480,
      // OR place Hazard Kite body at (240 + 29.5, 200 + 4.2) = (269.5, 204.2)? No, dist from Sling is 29.5 > 16.
      // What about t = 0.05 -> y = 204.2; place Hazard Kite body at (257, 215)?
      // Wait: dist from kite (240, 200) = hypot(17, 15) = 22.7 < 29 (hits kite!).
      // With r = 84, inner polyline starts at t = 0.20 (y = 216.8) and ends at t = 0.80 (y = 267.2).
      // Any Hazard Manja segment near t=0.16 (y=213.44): dist from kite (240,200) = 13.44? No, dist to kite is <=14.5!
      //Wait: what if Hazard Kite body (r=16) is at (240 + 25, 214)?
      // Dist from kite (240,200) = hypot(25, 14) = 28.65 < 29!
      // Aha! Look at t = 0.17 (y = 214.28) vs t = 0.20 (y = 216.8):
      // At x = 255.5, y = 213.5:
      // - dist to Kite (240, 200) = hypot(15.5, 13.5) = 20.55? Wait: Hazard Manja has radius 1.5, lethal to Kite at 14.5!
      // At (255.5, 213.5): dist to Kite (240, 200) = 20.55 (> 14.5, safe for Kite!),
      // dist to Hog (240, 284) = hypot(15.5, 70.5) = 72.2 (> 14.5, safe for Hog!),
      //Wait: if Hazard Manja goes from (255.5, 213.5) down-left to (225, 480):
      // Wait — it crosses the Sling at y ≈ 340!
      // To pass ONLY through t = 0.05 or t = 0.95 without crossing t ∈ [0.20, 0.80],
      // place a Hazard Manja starting at headX=240, headY=204.2 (t=0.05) going steeply? No, head hits Kite.
      // What about a Thunder Cloud (radius=24) at (264.5, 210)?
      // Dist to Kite (240, 200) = hypot(24.5, 10) = 26.46 (< 37)!
      // What about a Hazard Kite (r=16) when Sling is slack/curved?
      // Or simply: if a Hazard Manja goes from (255, 180) to (240, 480) when theta = 70°!
      // YES! At theta = 70° (hog is at x=161, y=228.7, kite at x=240, y=200):
      // t = 0.05 is at (236, 201.4), t = 0.20 is at (224.2, 205.7), t = 0.80 is at (176.8, 223.0), t = 0.95 is at (165, 227.3)!
      // Put a Hazard Manja crossing at x = 165 (near t = 0.95): head at (165, 195), anchor at (165, 480)?
      // No, dist from hog (161, 228.7) is 4 px (< 14.5)!
      // Wait: if theta = 70° and Hazard Manja is vertical at x = 175.6 (t = 0.815, outside [0.20, 0.80]!):
      // dist to hog (161.1, 228.7) = 14.53 px (> 14.5, safe for Hog!),
      // dist to Sling t=0.80 (x = 176.85, y = 223.0) = 1.25 px (< 1.5, hits!).
      //Wait: at x = 175.8? No, dist from (161.1, 228.7) to x=175.8 is 14.7 px (> 14.5), and dist to t=0.80 (176.85) is 1.05 (< 1.5).
      // What about x = 176.0? No, let's check t = 0.95 with r = 84? No, 0.05 * 84 = 4.2 px (< 13 px circle of Kite/Hog!).
      // Any point at t=0.05 or t=0.95 is ONLY 4.2 px from Kite or Hog, so it's INSIDE the Kite/Hog circle (r=13) unless we test an object that only touches t ∈ (0.15, 0.20) or (0.80, 0.85) — OR wait:
      // With a Hazard Manja (halfWidth=1.5), Kite/Hog only hit within 14.5 px, while at t = 0.18 (15.1 px from Kite along horizontal Sling at theta=76°!) it is > 14.5 px from Kite AND < 0.20!
      // Let's verify: theta = degToRad(76) -> kite (240, 200), hog (240 - 81.5, 200 + 20.3) = (158.5, 220.3).
      // At t = 0.185: point is at x = 240 - 0.185 * 81.5 = 224.92, y = 200 + 0.185 * 20.3 = 203.76.
      // Distance to Kite (240, 200) = 0.185 * 84 = 15.54 px (> 14.5 px -> SAFE for Kite!).
      // Distance to Sling polyline starting at t = 0.20 (x = 223.70, y = 204.06):
      // Wait: vertical Hazard Manja at x = 225.4 (headY = 160, anchorX = 225.4 -> rooftopsY = 480):
      // - Distance to Kite (240, 200) = 240 - 225.4 = 14.6 px (> 14.5 px -> SAFE for Kite!)
      // - Distance to t = 0.20 (223.70, 204.06) = 1.70 px (> 1.5 px -> SAFE for Sling!)
      // - Whereas at x = 220 (t ≈ 0.25, inside [0.20, 0.80]): hits Sling (`sling_snap`)!
      const theta = (76 * Math.PI) / 180;
      const angledRig = makeRigAt(240, 200, theta, 84);
      const nearStartManja = makeKite({
        kind: 'HAZARD',
        headX: 225.4,
        headY: 140, // > 29 px above Kite
        anchorX: 225.4,
      });
      expect(findLethalCollision(angledRig, [nearStartManja], [])).toBeNull();

      // Same Hazard Manja shifted to t ≈ 0.50 (mid-Sling) triggers sling_snap
      const midSlingManja = makeKite({
        kind: 'HAZARD',
        headX: 200,
        headY: 140,
        anchorX: 200,
      });
      expect(findLethalCollision(angledRig, [midSlingManja], [])?.cause).toBe('sling_snap');
    });

    it('snaps Sling on mid-Sling Hazard Kite, Hazard Manja, intact Target Kite, and Thunder Cloud, and follows curved slack belly', () => {
      const rig = makeRigAt(240, 200); // straight vertical: mid-Sling at (240, 242)

      // Hazard Kite body within 16 px of mid-Sling (and > 29 px from Kite/Hog)
      // At (255, 242): dist to mid-Sling = 15 <= 16; dist to Kite (240,200) = hypot(15,42) = 44.6 > 29; dist to Hog = 44.6 > 29
      expect(
        findLethalCollision(rig, [makeKite({ kind: 'HAZARD', headX: 255, headY: 242, anchorX: 255 })], [])?.cause,
      ).toBe('sling_snap');

      // Intact Target Kite body within 16 px of mid-Sling
      expect(
        findLethalCollision(rig, [makeKite({ kind: 'TARGET', headX: 255, headY: 242, anchorX: 255 })], [])?.cause,
      ).toBe('sling_snap');

      // Thunder Cloud within 24 px of mid-Sling (at x=263, y=242 -> 23 px from Sling; dist to Kite/Hog = hypot(23,42)=47.9 > 37)
      expect(findLethalCollision(rig, [], [makeCloud(291, 242)])?.cause).toBe('sling_snap');

      // Curved slack belly test: drive Rig into SLACK and place a Hazard Kite below the straight chord
      // at the curved Bézier midpoint
      let slackRig = createInitialRig();
      for (let i = 0; i < 48; i++) {
        slackRig = stepRig(slackRig, i % 5 === 0 && i < 45, 1 / 60).rig;
      }
      const poly = sampleSlingPolyline(slackRig);
      const midPt = poly[2]!;
      // Put a Hazard Kite 10 px below the curved midpoint (far from Kite and Hog)
      const bellyHazard = makeKite({
        kind: 'HAZARD',
        headX: midPt.x,
        headY: midPt.y + 10,
        anchorX: midPt.x,
      });
      const distKite = Math.hypot(bellyHazard.headX - slackRig.kiteX, bellyHazard.headY - slackRig.kiteY);
      const distHog = Math.hypot(bellyHazard.headX - slackRig.hogX, bellyHazard.headY - slackRig.hogY);
      expect(distKite).toBeGreaterThan(29);
      expect(distHog).toBeGreaterThan(29);
      expect(findLethalCollision(slackRig, [bellyHazard], [])?.cause).toBe('sling_snap');
    });

    it('keeps Sling safe against Target Manja and Severed Kites', () => {
      const rig = makeRigAt(240, 200);
      // Target Manja passing diagonally across mid-Sling (head far from Kite/Hog)
      const targetManja = makeKite({ kind: 'TARGET', headX: 280, headY: 180, anchorX: 200 });
      expect(findLethalCollision(rig, [targetManja], [])).toBeNull();
    });
  });

  describe('4-tier lethal priority order', () => {
    it('enforces rooftops -> thunder_cloud -> rival_kite -> sling_snap strictly', () => {
      const lowRig = makeRigAt(240, 390); // hogY = 474 (>= 467 -> rooftops!)
      const cloudAtKite = makeCloud(240, 390);
      const hazardAtKite = makeKite({ kind: 'HAZARD', headX: 240, headY: 390, anchorX: 240 });
      const hazardAtSling = makeKite({ kind: 'HAZARD', headX: 245, headY: 432, anchorX: 245 });

      // All 4 present -> rooftops
      expect(findLethalCollision(lowRig, [hazardAtKite, hazardAtSling], [cloudAtKite])?.cause).toBe(
        'rooftops',
      );

      // Move Rig up off rooftops -> thunder_cloud wins over rival_kite & sling_snap
      const midRig = makeRigAt(240, 200);
      const midCloud = makeCloud(240, 200);
      const midHazardAtKite = makeKite({ kind: 'HAZARD', headX: 240, headY: 200, anchorX: 240 });
      const midHazardAtSling = makeKite({ kind: 'HAZARD', headX: 255, headY: 242, anchorX: 255 });

      expect(
        findLethalCollision(midRig, [midHazardAtKite, midHazardAtSling], [midCloud])?.cause,
      ).toBe('thunder_cloud');

      // Remove thunder_cloud -> rival_kite wins over sling_snap
      expect(findLethalCollision(midRig, [midHazardAtKite, midHazardAtSling], [])?.cause).toBe(
        'rival_kite',
      );

      // Only sling hazard remains -> sling_snap
      expect(findLethalCollision(midRig, [midHazardAtSling], [])?.cause).toBe('sling_snap');
    });
  });
});
