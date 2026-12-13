import { SCORING } from './constants';
import type { RunEvent, ScoreState } from './types';

function computeTotalScore(
  distancePoints: number,
  slicePoints: number,
  multiSliceBonusPoints: number,
): number {
  return Math.floor(distancePoints) + slicePoints + multiSliceBonusPoints;
}

function decayComboWindow(
  timer: number,
  count: number,
  dt: number,
): { timer: number; count: number } {
  if (timer <= 0) {
    return { timer: 0, count: 0 };
  }
  const nextTimer = Math.max(0, timer - dt);
  return {
    timer: nextTimer,
    count: nextTimer <= 0 ? 0 : count,
  };
}

/**
 * Returns a fresh zeroed ScoreState at Run start.
 */
export function createInitialScore(): ScoreState {
  return {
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
  };
}

/**
 * Advances distance points and decays Slice Streak / Multi-Slice windows for one tick.
 */
export function advanceScoreTimers(score: ScoreState, scrollSpeed: number, dt: number): ScoreState {
  const distancePoints = score.distancePoints + (scrollSpeed * dt) / SCORING.distanceDivisor;
  const streak = decayComboWindow(score.streakTimer, score.streakCount, dt);
  const swoop = decayComboWindow(score.swoopTimer, score.swoopCount, dt);

  return {
    ...score,
    distancePoints,
    streakCount: streak.count,
    streakTimer: streak.timer,
    swoopCount: swoop.count,
    swoopTimer: swoop.timer,
    totalScore: computeTotalScore(distancePoints, score.slicePoints, score.multiSliceBonusPoints),
  };
}

/**
 * Records a Target Manja Slice, updating Slice Streak (1x-5x) and Multi-Slice bonuses.
 */
export function recordSlice(
  score: ScoreState,
  kiteId: number,
  x: number,
  y: number,
): { score: ScoreState; events: RunEvent[] } {
  const slices = score.slices + 1;
  const streakCount = score.streakCount + 1;
  const bestStreak = Math.max(score.bestStreak, streakCount);
  const multiplier = Math.min(SCORING.maxStreakMultiplier, streakCount);
  const pointsAwarded = SCORING.sliceBasePoints * multiplier;
  const slicePoints = score.slicePoints + pointsAwarded;
  const streakTimer = SCORING.streakWindowSec;

  const events: RunEvent[] = [
    {
      type: 'SLICE',
      kiteId,
      x,
      y,
      streakCount,
      multiplier,
      pointsAwarded,
    },
  ];

  const swoopCount = score.swoopTimer > 0 ? score.swoopCount + 1 : 1;
  const swoopTimer = SCORING.multiSliceWindowSec;
  let multiSliceBonusPoints = score.multiSliceBonusPoints;

  if (swoopCount >= 2) {
    const bonusPoints = SCORING.multiSliceStepBonus * (swoopCount - 1);
    multiSliceBonusPoints += bonusPoints;
    events.push({
      type: 'MULTI_SLICE',
      swoopCount,
      bonusPoints,
      x,
      y,
    });
  }

  return {
    score: {
      ...score,
      slicePoints,
      multiSliceBonusPoints,
      totalScore: computeTotalScore(score.distancePoints, slicePoints, multiSliceBonusPoints),
      slices,
      streakCount,
      bestStreak,
      streakTimer,
      swoopCount,
      swoopTimer,
    },
    events,
  };
}
