import { describe, expect, it } from 'vitest';
import { PHYSICS, PLAYFIELD } from '../../src/core/constants';
import { createInitialRig, sampleSlingPolyline, stepRig } from '../../src/core/rig';

const DT = PLAYFIELD.fixedDt;

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

describe('Rig physics integrator', () => {
  it('initializes with the locked opening pose', () => {
    const rig = createInitialRig();

    expect(rig.kiteX).toBe(240);
    expect(rig.kiteY).toBe(225);
    expect(rig.kiteVy).toBe(0);
    expect(rig.theta).toBeCloseTo(degToRad(17.1), 10);
    expect(rig.r).toBe(84);
    expect(rig.tension).toBe(0);
    expect(rig.slingMode).toBe('TAUT');
    expect(rig.snapFlash).toBe(0);
    expect(rig.hogY).toBeGreaterThan(rig.kiteY);
  });

  it('reaches its single-tap apex in ~0.317 s and emits TAP (converging to ~56.3 px)', () => {
    // Fixed 1/60s semi-implicit Euler discrete apex
    let rig = createInitialRig();
    const startY = rig.kiteY;
    let minY = startY;
    let apexTimeSec = 0;

    const firstStep = stepRig(rig, true, DT);
    rig = firstStep.rig;
    expect(firstStep.events).toEqual([{ type: 'TAP', kiteY: startY }]);

    if (rig.kiteY < minY) {
      minY = rig.kiteY;
      apexTimeSec = DT;
    }

    for (let step = 2; step <= 60; step++) {
      rig = stepRig(rig, false, DT).rig;
      if (rig.kiteY < minY) {
        minY = rig.kiteY;
        apexTimeSec = step * DT;
      }
    }

    const discreteClimbHeight = startY - minY;
    expect(discreteClimbHeight).toBeCloseTo(53.31, 1);
    expect(apexTimeSec).toBeCloseTo(0.317, 1);

    // Analytical continuous apex v0^2 / (2g) = 355^2 / (2 * 1120) ≈ 56.26 px
    let fineRig = createInitialRig();
    const fineDt = 1 / 600;
    let fineMinY = fineRig.kiteY;
    let fineApexTimeSec = 0;
    for (let step = 1; step <= 300; step++) {
      fineRig = stepRig(fineRig, step === 1, fineDt).rig;
      if (fineRig.kiteY < fineMinY) {
        fineMinY = fineRig.kiteY;
        fineApexTimeSec = step * fineDt;
      }
    }
    const fineClimbHeight = startY - fineMinY;
    expect(fineClimbHeight).toBeGreaterThanOrEqual(56.3 - 1.5);
    expect(fineClimbHeight).toBeLessThanOrEqual(56.3 + 1.5);
    expect(fineApexTimeSec).toBeCloseTo(0.317, 2);
  });

  it('clamps non-lethally at the Wind Ceiling (kiteY = 30)', () => {
    let rig = createInitialRig();
    let clampedAtCeiling = false;

    for (let i = 0; i < 60; i++) {
      rig = stepRig(rig, true, DT).rig;
      expect(rig.kiteY).toBeGreaterThanOrEqual(PHYSICS.windCeilingY);
      if (rig.kiteY === PHYSICS.windCeilingY) {
        clampedAtCeiling = true;
        expect(rig.kiteVy).toBe(0);
      }
    }

    expect(clampedAtCeiling).toBe(true);
    expect(rig.kiteY).toBe(PHYSICS.windCeilingY);
    expect(rig.kiteVy).toBeGreaterThanOrEqual(0);
  });

  it('keeps theta clamped within [0, 85°] and hogY strictly below kiteY under rapid tapping', () => {
    let rig = createInitialRig();
    const maxThetaRad = degToRad(85);

    expect(PHYSICS.maxTrailAngleDeg).toBe(85);
    expect(PHYSICS.tapSwingKick).toBe(5.6);
    expect(PHYSICS.climbTrailFactor).toBe(6.5);

    for (let i = 0; i < 180; i++) {
      rig = stepRig(rig, i % 2 === 0, DT).rig;
      expect(rig.theta).toBeGreaterThanOrEqual(0);
      expect(rig.theta).toBeLessThanOrEqual(maxThetaRad + 1e-12);
      expect(rig.hogY).toBeGreaterThan(rig.kiteY);
    }
  });

  it('reaches 85° tuck under brisk 0.50 s tapping while keeping hogY > kiteY on every tick', () => {
    let rig = createInitialRig();
    const targetRad = degToRad(85);
    let maxThetaReached = 0;

    // 4 seconds of brisk tapping every 0.50 s (30 ticks at 60 Hz)
    for (let tick = 0; tick < 240; tick++) {
      rig = stepRig(rig, tick % 30 === 0, DT).rig;
      maxThetaReached = Math.max(maxThetaReached, rig.theta);
      expect(rig.theta).toBeGreaterThanOrEqual(0);
      expect(rig.theta).toBeLessThanOrEqual(targetRad + 1e-12);
      expect(rig.hogY).toBeGreaterThan(rig.kiteY);
    }

    expect(maxThetaReached).toBeCloseTo(targetRad, 4);
  });

  it('triggers SLACK during a dive and emits SLING_SNAP on taut snap after a tap', () => {
    let rig = createInitialRig();
    let sawSlack = false;
    let sawSnap = false;
    let snapFlashOnSnap = 0;

    // Climb to build trail angle, then dive into deep slack well clear of the Wind Ceiling
    for (let i = 0; i < 65; i++) {
      const flap = i % 5 === 0 && i < 45;
      rig = stepRig(rig, flap, DT).rig;
      if (rig.r < PHYSICS.slingLength - PHYSICS.slackEpsilon && rig.slingMode === 'SLACK') {
        sawSlack = true;
        expect(rig.tension).toBe(0);
        // Curved slack control point bows downward from the chord midpoint
        const midY = (rig.kiteY + rig.hogY) * 0.5;
        expect(rig.slingCtrlY).toBeGreaterThan(midY);
      }
    }
    expect(sawSlack).toBe(true);
    expect(rig.slingMode).toBe('SLACK');
    expect(rig.r).toBeLessThan(PHYSICS.slingLength - PHYSICS.slackEpsilon);

    // Tap out of the slack dive to snap the Sling back taut
    for (let i = 0; i < 30; i++) {
      const res = stepRig(rig, i === 0, DT);
      rig = res.rig;
      const snapEvent = res.events.find((e) => e.type === 'SLING_SNAP');
      if (snapEvent) {
        sawSnap = true;
        snapFlashOnSnap = rig.snapFlash;
        expect(snapEvent.tension).toBeGreaterThanOrEqual(0);
        expect(snapEvent.tension).toBeLessThanOrEqual(1);
        expect(rig.r).toBeGreaterThanOrEqual(PHYSICS.slingLength);
        break;
      }
    }

    expect(sawSnap).toBe(true);
    expect(snapFlashOnSnap).toBe(1);

    // Verify snapFlash decays on subsequent non-snap frames
    const afterSnap = stepRig(rig, false, DT).rig;
    expect(afterSnap.snapFlash).toBeLessThan(1);
    expect(afterSnap.slingMode).not.toBe('SLACK');
  });

  it('keeps Sling radial length r strictly inside [50.4, 92.0] across extreme dive/tap cycles', () => {
    let rig = createInitialRig();
    const minR = PHYSICS.slingLength * PHYSICS.minSlackRatio;
    const maxR = PHYSICS.slingLength + PHYSICS.maxSlingStretch;

    for (let cycle = 0; cycle < 10; cycle++) {
      // Dive
      for (let i = 0; i < 28; i++) {
        rig = stepRig(rig, false, DT).rig;
        expect(rig.r).toBeGreaterThanOrEqual(minR);
        expect(rig.r).toBeLessThanOrEqual(maxR);
        expect(rig.tension).toBeGreaterThanOrEqual(0);
        expect(rig.tension).toBeLessThanOrEqual(1);
      }
      // Burst tap
      for (let i = 0; i < 6; i++) {
        rig = stepRig(rig, i % 2 === 0, DT).rig;
        expect(rig.r).toBeGreaterThanOrEqual(minR);
        expect(rig.r).toBeLessThanOrEqual(maxR);
        expect(rig.tension).toBeGreaterThanOrEqual(0);
        expect(rig.tension).toBeLessThanOrEqual(1);
      }
    }
  });

  it('samples 5 inner quadratic Bézier points strictly within t ∈ [0.20, 0.80]', () => {
    // Taut / straight case: points lie at exact 20%, 35%, 50%, 65%, 80% along chord
    const tautRig = createInitialRig();
    const tautPoints = sampleSlingPolyline(tautRig);

    expect(tautPoints).toHaveLength(5);
    const ts = [0.2, 0.35, 0.5, 0.65, 0.8];
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i]!;
      const expectedX = tautRig.kiteX + (tautRig.hogX - tautRig.kiteX) * t;
      const expectedY = tautRig.kiteY + (tautRig.hogY - tautRig.kiteY) * t;
      expect(tautPoints[i]!.x).toBeCloseTo(expectedX, 8);
      expect(tautPoints[i]!.y).toBeCloseTo(expectedY, 8);
    }

    // Slack curved case: midpoint bows toward slingCtrl instead of lying on straight chord
    let slackRig = createInitialRig();
    for (let i = 0; i < 48; i++) {
      slackRig = stepRig(slackRig, i % 5 === 0 && i < 45, DT).rig;
    }
    expect(slackRig.slingMode).toBe('SLACK');
    expect(slackRig.r).toBeLessThan(PHYSICS.slingLength);
    const slackPoints = sampleSlingPolyline(slackRig);
    expect(slackPoints).toHaveLength(5);
    const chordMidY = (slackRig.kiteY + slackRig.hogY) * 0.5;
    expect(slackPoints[2]!.y).toBeGreaterThan(chordMidY);
    // Endpoints correspond to t = 0.20 and t = 0.80 (20% inner margin from Kite & Hog)
    const distFromKite = Math.hypot(
      slackPoints[0]!.x - slackRig.kiteX,
      slackPoints[0]!.y - slackRig.kiteY,
    );
    const distFromHog = Math.hypot(
      slackPoints[4]!.x - slackRig.hogX,
      slackPoints[4]!.y - slackRig.hogY,
    );
    expect(distFromKite).toBeGreaterThan(0);
    expect(distFromHog).toBeGreaterThan(0);
    expect(slackPoints[0]!.x).toBeGreaterThan(slackRig.hogX);
    expect(slackPoints[4]!.x).toBeLessThan(slackRig.kiteX);
  });
});
