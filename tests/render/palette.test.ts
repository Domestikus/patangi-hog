import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBlendedPalette, lerpHexColor, SKY_PHASE_PALETTES } from '../../src/render/palette';

const REPO_ROOT = resolve(import.meta.dirname, '../..');
const RENDER_DIR = resolve(REPO_ROOT, 'src/render');

function collectTsFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('lerpHexColor', () => {
  it('clamps t to [0, 1] and performs linear RGB interpolation', () => {
    expect(lerpHexColor('#000000', '#FFFFFF', -0.5)).toBe('#000000');
    expect(lerpHexColor('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(lerpHexColor('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(lerpHexColor('#000000', '#FFFFFF', 2.5)).toBe('#FFFFFF');

    // Exact 50% blend of MORNING -> AFTERNOON skyTop (#6CC4E8 -> #2489C9)
    expect(lerpHexColor('#6CC4E8', '#2489C9', 0.5)).toBe('#48A7D9');
  });
});

describe('getBlendedPalette', () => {
  it('returns exact boundary colors at 0, 19.9, 20, 21.5, 23, 45, 70, and 100 s', () => {
    const morning = SKY_PHASE_PALETTES.MORNING;
    const afternoon = SKY_PHASE_PALETTES.AFTERNOON;
    const sunset = SKY_PHASE_PALETTES.GOLDEN_SUNSET;
    const night = SKY_PHASE_PALETTES.NEON_NIGHT;

    // 0 s and 19.9 s: pure MORNING
    expect(getBlendedPalette(0)).toMatchObject({ ...morning, phase: 'MORNING', nightAmount: 0 });
    expect(getBlendedPalette(19.9)).toMatchObject({ ...morning, phase: 'MORNING', nightAmount: 0 });

    // 20 s: start of 3.0 s cross-fade (t = 0 -> still MORNING colors)
    expect(getBlendedPalette(20)).toMatchObject({
      skyTop: morning.skyTop,
      skyMid: morning.skyMid,
      skyHorizon: morning.skyHorizon,
      farRooftops: morning.farRooftops,
      midRooftops: morning.midRooftops,
      lethalRooftops: morning.lethalRooftops,
      lethalRooftopsCap: morning.lethalRooftopsCap,
    });

    // 21.5 s: exact 50% linear RGB blend between MORNING and AFTERNOON
    const mid21 = getBlendedPalette(21.5);
    expect(mid21.skyTop).toBe(lerpHexColor(morning.skyTop, afternoon.skyTop, 0.5));
    expect(mid21.skyMid).toBe(lerpHexColor(morning.skyMid, afternoon.skyMid, 0.5));
    expect(mid21.skyHorizon).toBe(lerpHexColor(morning.skyHorizon, afternoon.skyHorizon, 0.5));
    expect(mid21.celestial).toBe(lerpHexColor(morning.celestial, afternoon.celestial, 0.5));
    expect(mid21.skyAccent).toBe(lerpHexColor(morning.skyAccent, afternoon.skyAccent, 0.5));
    expect(mid21.farRooftops).toBe(lerpHexColor(morning.farRooftops, afternoon.farRooftops, 0.5));
    expect(mid21.midRooftops).toBe(lerpHexColor(morning.midRooftops, afternoon.midRooftops, 0.5));
    expect(mid21.lethalRooftops).toBe(lerpHexColor(morning.lethalRooftops, afternoon.lethalRooftops, 0.5));
    expect(mid21.lethalRooftopsCap).toBe(
      lerpHexColor(morning.lethalRooftopsCap, afternoon.lethalRooftopsCap, 0.5),
    );
    expect(mid21.nightAmount).toBe(0);

    // 23 s: pure AFTERNOON
    expect(getBlendedPalette(23)).toMatchObject({ ...afternoon, phase: 'AFTERNOON', nightAmount: 0 });

    // 45 s: start of AFTERNOON -> GOLDEN_SUNSET cross-fade (t = 0 -> AFTERNOON colors)
    expect(getBlendedPalette(45)).toMatchObject({
      skyTop: afternoon.skyTop,
      skyMid: afternoon.skyMid,
      skyHorizon: afternoon.skyHorizon,
      lethalRooftops: afternoon.lethalRooftops,
    });
    expect(getBlendedPalette(46.5).skyTop).toBe(lerpHexColor(afternoon.skyTop, sunset.skyTop, 0.5));
    expect(getBlendedPalette(48)).toMatchObject({ ...sunset, phase: 'GOLDEN_SUNSET', nightAmount: 0 });

    // 70 s: start of GOLDEN_SUNSET -> NEON_NIGHT cross-fade (t = 0 -> GOLDEN_SUNSET colors)
    expect(getBlendedPalette(70)).toMatchObject({
      skyTop: sunset.skyTop,
      skyMid: sunset.skyMid,
      skyHorizon: sunset.skyHorizon,
      lethalRooftopsCap: sunset.lethalRooftopsCap,
    });
    expect(getBlendedPalette(71.5).skyTop).toBe(lerpHexColor(sunset.skyTop, night.skyTop, 0.5));
    expect(getBlendedPalette(71.5).nightAmount).toBeCloseTo(0.5, 6);

    // 100 s: pure NEON_NIGHT
    expect(getBlendedPalette(100)).toMatchObject({ ...night, phase: 'NEON_NIGHT', nightAmount: 1 });
  });
});

describe('src/render static craft guardrails', () => {
  it('forbids any occurrence of shadowBlur across all files in src/render/', () => {
    const renderFiles = collectTsFiles(RENDER_DIR);
    expect(renderFiles.length).toBe(4);

    for (const filePath of renderFiles) {
      const content = readFileSync(filePath, 'utf8');
      expect(
        content.includes('shadowBlur'),
        `${relative(REPO_ROOT, filePath)} must not reference shadowBlur`,
      ).toBe(false);
    }
  });
});
