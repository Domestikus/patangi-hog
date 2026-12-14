import { SKY_PHASE_THRESHOLDS } from '../core/constants';
import type { SkyPhase } from '../core/types';

export const CROSS_FADE_DURATION_SEC = 3.0;

export interface SkyPalette {
  readonly skyTop: string;
  readonly skyMid: string;
  readonly skyHorizon: string;
  readonly celestial: string;
  readonly skyAccent: string;
  readonly farRooftops: string;
  readonly midRooftops: string;
  readonly lethalRooftops: string;
  readonly lethalRooftopsCap: string;
}

export interface ResolvedPalette extends SkyPalette {
  readonly phase: SkyPhase;
  readonly fromPhase: SkyPhase;
  readonly toPhase: SkyPhase;
  readonly blendT: number;
  readonly nightAmount: number;
}

/**
 * Curated 4-Sky-Phase hex palette table from SPEC.md §7.2.
 */
export const SKY_PHASE_PALETTES: Readonly<Record<SkyPhase, SkyPalette>> = {
  MORNING: {
    skyTop: '#6CC4E8',
    skyMid: '#BDE8F5',
    skyHorizon: '#FFF3D6',
    celestial: '#FFF6CC',
    skyAccent: '#FFF6CC',
    farRooftops: '#8FB8CE',
    midRooftops: '#5A7D95',
    lethalRooftops: '#2C364A',
    lethalRooftopsCap: '#E2D9C8',
  },
  AFTERNOON: {
    skyTop: '#2489C9',
    skyMid: '#5BBCE0',
    skyHorizon: '#D6F0F2',
    celestial: '#FFFFFF',
    skyAccent: '#F4FAFC',
    farRooftops: '#4E96B8',
    midRooftops: '#36688A',
    lethalRooftops: '#233044',
    lethalRooftopsCap: '#D9E4EC',
  },
  GOLDEN_SUNSET: {
    skyTop: '#2D1E4F',
    skyMid: '#7C3A6B',
    skyHorizon: '#F49342',
    celestial: '#FFD166',
    skyAccent: '#A95A7A',
    farRooftops: '#462652',
    midRooftops: '#311A3F',
    lethalRooftops: '#1E132B',
    lethalRooftopsCap: '#E89268',
  },
  NEON_NIGHT: {
    skyTop: '#0B1026',
    skyMid: '#162044',
    skyHorizon: '#263563',
    celestial: '#F2F0D8',
    skyAccent: '#CFE8FF',
    farRooftops: '#121936',
    midRooftops: '#19244A',
    lethalRooftops: '#0D1122',
    lethalRooftopsCap: '#38BDF8',
  },
} as const;

const PHASE_TRANSITIONS: readonly { from: SkyPhase; to: SkyPhase; startSec: number }[] = [
  { from: 'MORNING', to: 'AFTERNOON', startSec: SKY_PHASE_THRESHOLDS.AFTERNOON },
  { from: 'AFTERNOON', to: 'GOLDEN_SUNSET', startSec: SKY_PHASE_THRESHOLDS.GOLDEN_SUNSET },
  { from: 'GOLDEN_SUNSET', to: 'NEON_NIGHT', startSec: SKY_PHASE_THRESHOLDS.NEON_NIGHT },
];

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function parseHexRgb(hex: string): readonly [number, number, number] {
  const normalized = hex.startsWith('#') ? hex.slice(1) : hex;
  if (normalized.length !== 6) {
    throw new Error(`Invalid #RRGGBB hex color: "${hex}"`);
  }
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    throw new Error(`Invalid #RRGGBB hex color: "${hex}"`);
  }
  return [r, g, b];
}

function formatByteHex(byte: number): string {
  return Math.max(0, Math.min(255, Math.round(byte)))
    .toString(16)
    .toUpperCase()
    .padStart(2, '0');
}

/**
 * Linearly interpolates two #RRGGBB hex colors in sRGB space with t clamped to [0, 1].
 */
export function lerpHexColor(a: string, b: string, t: number): string {
  const clampedT = clamp01(t);
  const [rA, gA, bA] = parseHexRgb(a);
  const [rB, gB, bB] = parseHexRgb(b);

  const r = rA + (rB - rA) * clampedT;
  const g = gA + (gB - gA) * clampedT;
  const bl = bA + (bB - bA) * clampedT;

  return `#${formatByteHex(r)}${formatByteHex(g)}${formatByteHex(bl)}`;
}

function blendPalettes(from: SkyPalette, to: SkyPalette, t: number): SkyPalette {
  return {
    skyTop: lerpHexColor(from.skyTop, to.skyTop, t),
    skyMid: lerpHexColor(from.skyMid, to.skyMid, t),
    skyHorizon: lerpHexColor(from.skyHorizon, to.skyHorizon, t),
    celestial: lerpHexColor(from.celestial, to.celestial, t),
    skyAccent: lerpHexColor(from.skyAccent, to.skyAccent, t),
    farRooftops: lerpHexColor(from.farRooftops, to.farRooftops, t),
    midRooftops: lerpHexColor(from.midRooftops, to.midRooftops, t),
    lethalRooftops: lerpHexColor(from.lethalRooftops, to.lethalRooftops, t),
    lethalRooftopsCap: lerpHexColor(from.lethalRooftopsCap, to.lethalRooftopsCap, t),
  };
}

/**
 * Resolves the active Sky Phase palette for `runTimeSec`, applying a 3.0 s linear
 * RGB cross-fade at 15 s, 35 s, and 60 s.
 */
export function getBlendedPalette(runTimeSec: number): ResolvedPalette {
  const safeTime = Math.max(0, runTimeSec);

  for (let i = 0; i < PHASE_TRANSITIONS.length; i++) {
    const transition = PHASE_TRANSITIONS[i];
    if (!transition) {
      continue;
    }
    const { from, to, startSec } = transition;
    if (safeTime < startSec) {
      const palette = SKY_PHASE_PALETTES[from];
      return {
        ...palette,
        phase: from,
        fromPhase: from,
        toPhase: from,
        blendT: 0,
        nightAmount: 0,
      };
    }
    if (safeTime < startSec + CROSS_FADE_DURATION_SEC) {
      const blendT = clamp01((safeTime - startSec) / CROSS_FADE_DURATION_SEC);
      const blended = blendPalettes(SKY_PHASE_PALETTES[from], SKY_PHASE_PALETTES[to], blendT);
      return {
        ...blended,
        phase: to,
        fromPhase: from,
        toPhase: to,
        blendT,
        nightAmount: to === 'NEON_NIGHT' ? blendT : 0,
      };
    }
  }

  return {
    ...SKY_PHASE_PALETTES.NEON_NIGHT,
    phase: 'NEON_NIGHT',
    fromPhase: 'NEON_NIGHT',
    toPhase: 'NEON_NIGHT',
    blendT: 1,
    nightAmount: 1,
  };
}
