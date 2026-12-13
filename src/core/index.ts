/**
 * Public headless simulation barrel for Patang — Pygmy Hog Sky Runner.
 * All modules under src/core/ must remain pure and environment-agnostic.
 */
export * from './constants';
export * from './types';
export * from './rng';
export * from './rig';
export * from './collision';
export * from './scoring';
export {
  createInitialSpawner,
  getScrollSpeed,
  getSkyPhase,
  stepSpawner,
} from './spawner';
export * from './simulation';
export * from './attract';
