import { PHYSICS } from './constants';
import type { RivalKite, RunState } from './types';

export const ATTRACT_SEEDS = [101, 202, 303, 404, 505] as const;
export const ATTRACT_TAP_COOLDOWN = 0.14;
export const ATTRACT_MAX_DURATION = 45;
export const ATTRACT_FADE_DURATION = 0.3;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Pure deterministic kiosk attract-mode autopilot policy (SPEC.md §6).
 */
export function computeAttractTap(state: RunState, cooldownRemaining: number): boolean {
  if (cooldownRemaining > 0 || state.isGameOver) {
    return false;
  }

  const { kiteX, kiteY, kiteVy, hogY } = state.rig;
  const minWindowX = kiteX - 30;
  const maxWindowX = kiteX + 340;

  let closestKite: RivalKite | null = null;
  for (const kite of state.rivalKites) {
    if (kite.lifecycle === 'SEVERED' || kite.lifecycle === 'TELEGRAPH') {
      continue;
    }
    if (kite.headX < minWindowX || kite.headX > maxWindowX) {
      continue;
    }
    if (!closestKite || kite.headX < closestKite.headX) {
      closestKite = kite;
    }
  }

  let desiredY = 235;
  if (closestKite) {
    if (closestKite.kind === 'HAZARD') {
      desiredY = clamp(closestKite.headY - 82, PHYSICS.windCeilingY + 28, 220);
    } else {
      desiredY = clamp(closestKite.headY + 58, 175, PHYSICS.rooftopsY - 120);
    }
  }

  for (const cloud of state.thunderClouds) {
    if (cloud.x >= kiteX - 40 && cloud.x <= kiteX + 240) {
      desiredY = Math.max(desiredY, 155);
      break;
    }
  }

  return (kiteY > desiredY + 14 && kiteVy > -40) || (hogY > PHYSICS.rooftopsY - 58 && kiteVy > 0);
}
