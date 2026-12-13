import { describe, expect, it } from 'vitest';
import { advanceScoreTimers, createInitialScore, recordSlice } from '../../src/core/scoring';

describe('scoring, Slice Streak, and Multi-Slice', () => {
  it('initializes with zeroed counters and timers', () => {
    const score = createInitialScore();
    expect(score).toEqual({
      distancePoints: 0,
      slicePoints: 0,
      multiSliceBonusPoints: 0,
      totalScore: 0,
      slices: 0,
      streakCount: 0,
      bestStreak: 0,
      streakTimer: 0,
      swoopCount: 0,
      swoopTimer: 0,
    });
  });

  it('accumulates distance at (scrollSpeed * dt) / 26 and floors only for totalScore', () => {
    let score = createInitialScore();
    // 260 px/s * 0.05 s = 13 px -> 0.5 distancePoints -> totalScore still 0
    score = advanceScoreTimers(score, 260, 0.05);
    expect(score.distancePoints).toBeCloseTo(0.5, 10);
    expect(score.totalScore).toBe(0);

    // Another 0.05 s -> 1.0 distancePoints -> totalScore = 1
    score = advanceScoreTimers(score, 260, 0.05);
    expect(score.distancePoints).toBeCloseTo(1.0, 10);
    expect(score.totalScore).toBe(1);

    // Higher speed: 390 px/s * 1.0 s / 26 = +15 distancePoints
    score = advanceScoreTimers(score, 390, 1.0);
    expect(score.distancePoints).toBeCloseTo(16.0, 10);
    expect(score.totalScore).toBe(16);
  });

  it('scales Slice Streak multiplier 1x -> 5x and caps multiplier at 5x while tracking bestStreak', () => {
    let score = createInitialScore();
    const expectedPoints = [100, 200, 300, 400, 500, 500, 500];

    for (let i = 0; i < expectedPoints.length; i++) {
      // Advance 1.0 s (> 0.65 s swoop window, < 6.0 s streak window) between slices
      score = advanceScoreTimers(score, 0, 1.0);
      const res = recordSlice(score, i + 1, 240, 200);
      score = res.score;

      expect(res.events).toEqual([
        {
          type: 'SLICE',
          kiteId: i + 1,
          x: 240,
          y: 200,
          streakCount: i + 1,
          multiplier: Math.min(5, i + 1),
          pointsAwarded: expectedPoints[i],
        },
      ]);
    }

    expect(score.slices).toBe(7);
    expect(score.streakCount).toBe(7);
    expect(score.bestStreak).toBe(7);
    expect(score.slicePoints).toBe(100 + 200 + 300 + 400 + 500 + 500 + 500);
    expect(score.multiSliceBonusPoints).toBe(0);
    expect(score.totalScore).toBe(2500);
  });

  it('awards Multi-Slice bonuses within 0.65 s and resets streak after 6.0 s while preserving bestStreak', () => {
    let score = createInitialScore();

    // Slice 1
    const s1 = recordSlice(score, 1, 240, 180);
    score = s1.score;
    expect(s1.events).toHaveLength(1);
    expect(s1.events[0]?.type).toBe('SLICE');

    // +0.20 s -> Slice 2 (swoopCount = 2 -> +150)
    score = advanceScoreTimers(score, 260, 0.2);
    const s2 = recordSlice(score, 2, 240, 200);
    score = s2.score;
    expect(s2.events).toEqual([
      {
        type: 'SLICE',
        kiteId: 2,
        x: 240,
        y: 200,
        streakCount: 2,
        multiplier: 2,
        pointsAwarded: 200,
      },
      {
        type: 'MULTI_SLICE',
        swoopCount: 2,
        bonusPoints: 150,
        x: 240,
        y: 200,
      },
    ]);

    // +0.20 s -> Slice 3 (swoopCount = 3 -> +300)
    score = advanceScoreTimers(score, 260, 0.2);
    const s3 = recordSlice(score, 3, 240, 220);
    score = s3.score;
    expect(s3.events).toEqual([
      {
        type: 'SLICE',
        kiteId: 3,
        x: 240,
        y: 220,
        streakCount: 3,
        multiplier: 3,
        pointsAwarded: 300,
      },
      {
        type: 'MULTI_SLICE',
        swoopCount: 3,
        bonusPoints: 300,
        x: 240,
        y: 220,
      },
    ]);

    expect(score.slicePoints).toBe(600);
    expect(score.multiSliceBonusPoints).toBe(450);
    expect(score.streakCount).toBe(3);
    expect(score.bestStreak).toBe(3);

    // +0.65 s -> swoopTimer expires, streakTimer still active (5.35 s)
    score = advanceScoreTimers(score, 0, 0.65);
    expect(score.swoopTimer).toBe(0);
    expect(score.swoopCount).toBe(0);
    expect(score.streakCount).toBe(3);

    // Remaining 5.45 s idle (total 6.1 s since Slice 3) -> streak expires, bestStreak preserved
    score = advanceScoreTimers(score, 0, 5.45);
    expect(score.streakTimer).toBe(0);
    expect(score.streakCount).toBe(0);
    expect(score.bestStreak).toBe(3);

    // totalScore = Math.floor(distancePoints) + slicePoints + multiSliceBonusPoints
    // distance = (260 * 0.4) / 26 = 4
    expect(score.totalScore).toBe(4 + 600 + 450);
  });
});
