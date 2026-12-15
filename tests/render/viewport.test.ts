import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLAYFIELD } from '../../src/core/constants';
import { createRunState } from '../../src/core/simulation';
import type { RivalKite, ThunderCloud } from '../../src/core/types';
import { getBlendedPalette } from '../../src/render/palette';
import { createGameRenderer } from '../../src/render/renderer';
import {
  computeWideEdgeFade,
  drawManjasAndTelegraphsLayer,
  drawRivalKitesAndCloudsLayer,
  drawSeveredKitesLayer,
  drawWideWingHazeLayer,
  drawWindCeilingLayer,
} from '../../src/render/sprites';
import { computeViewportLayout } from '../../src/render/viewport';

function createMockCanvas() {
  const ops: string[] = [];
  const clips: Array<{ x: number; y: number; w: number; h: number }> = [];
  const fillTexts: Array<{ text: string; x: number; y: number }> = [];
  const fillRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const moveTos: Array<{ x: number; y: number }> = [];
  const drawAlphas: number[] = [];
  const gradients: Array<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    stops: Array<{ offset: number; color: string }>;
  }> = [];
  const alphaStack: number[] = [];
  let lastRect: { x: number; y: number; w: number; h: number } | null = null;

  const ctx = {
    save: () => {
      ops.push('save');
      alphaStack.push(ctx.globalAlpha);
    },
    restore: () => {
      ops.push('restore');
      const prev = alphaStack.pop();
      if (prev !== undefined) {
        ctx.globalAlpha = prev;
      }
    },
    scale: () => {},
    translate: () => {},
    rotate: () => {},
    clip: () => {
      ops.push('clip');
      if (lastRect) {
        clips.push(lastRect);
      }
    },
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number, y: number) => {
      moveTos.push({ x, y });
    },
    lineTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arc: () => {},
    ellipse: () => {},
    rect: (x: number, y: number, w: number, h: number) => {
      lastRect = { x, y, w, h };
    },
    roundRect: () => {},
    fillRect: (x: number, y: number, w: number, h: number) => {
      fillRects.push({ x, y, w, h });
      drawAlphas.push(ctx.globalAlpha);
    },
    strokeRect: () => {
      drawAlphas.push(ctx.globalAlpha);
    },
    fill: () => {
      drawAlphas.push(ctx.globalAlpha);
    },
    stroke: () => {
      drawAlphas.push(ctx.globalAlpha);
    },
    fillText: (text: string, x: number, y: number) => {
      ops.push(`fillText:${text}`);
      fillTexts.push({ text, x, y });
    },
    strokeText: (text: string) => ops.push(`strokeText:${text}`),
    setLineDash: () => {},
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      const stops: Array<{ offset: number; color: string }> = [];
      gradients.push({ x0, y0, x1, y1, stops });
      return {
        addColorStop: (offset: number, color: string) => {
          stops.push({ offset, color });
        },
      };
    },
    createPattern: () => null,
    drawImage: () => {},
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
  const canvas = {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
    getContext: (type: string) => (type === '2d' ? ctx : null),
  } as unknown as HTMLCanvasElement;

  return {
    canvas,
    ctx: ctx as unknown as CanvasRenderingContext2D,
    ops,
    clips,
    fillTexts,
    fillRects,
    moveTos,
    drawAlphas,
    gradients,
  };
}

describe('computeViewportLayout', () => {
  it('computes wide full-bleed 4:3 metrics for 2560x1080, 1920x1080, and 1280x720', () => {
    for (const [vw, vh] of [
      [2560, 1080],
      [1920, 1080],
      [1280, 720],
    ] as const) {
      const layout = computeViewportLayout(vw, vh);
      const expectedScale = Math.min(vw / PLAYFIELD.width, vh / PLAYFIELD.height);
      const expectedPlayW = PLAYFIELD.width * expectedScale;
      const expectedOffsetX = Math.round((vw - expectedPlayW) * 0.5);

      expect(layout.mode).toBe('wide');
      expect(layout.canvasCssW).toBe(vw);
      expect(layout.canvasCssH).toBe(vh);
      expect(layout.scale).toBeCloseTo(expectedScale, 8);
      expect(layout.playCssW).toBeCloseTo(expectedPlayW, 8);
      expect(layout.playCssH).toBeCloseTo(PLAYFIELD.height * expectedScale, 8);
      expect(layout.offsetX).toBe(expectedOffsetX);
      expect(layout.offsetY).toBe(0);
      expect(layout.leftBleedWorld).toBeGreaterThan(0);
      expect(layout.rightBleedWorld).toBeGreaterThan(0);
      expect(layout.topBleedWorld).toBe(0);
      expect(layout.bottomBleedWorld).toBe(0);
      expect(layout.playCssW / layout.scale).toBeCloseTo(720, 8);
      expect(layout.sideWingCssPx).toBeCloseTo(
        Math.min(expectedOffsetX, vw - (expectedOffsetX + expectedPlayW)),
        8,
      );
      expect(layout.topBleedCssPx).toBe(0);
      expect(layout.bottomBleedCssPx).toBeCloseTo(0, 8);
    }

    expect(computeViewportLayout(1920, 1080).sideWingCssPx).toBe(240);
    expect(computeViewportLayout(2560, 1080).sideWingCssPx).toBe(560);
    expect(computeViewportLayout(1280, 720).sideWingCssPx).toBe(160);
  });

  it('computes exact 4:3 metrics for 1024x768', () => {
    const layout = computeViewportLayout(1024, 768);
    expect(layout.mode).toBe('exact');
    expect(layout.canvasCssW).toBe(1024);
    expect(layout.canvasCssH).toBe(768);
    expect(layout.scale).toBeCloseTo(1024 / 720, 8);
    expect(layout.offsetX).toBe(0);
    expect(layout.offsetY).toBe(0);
    expect(layout.playCssW).toBeCloseTo(1024, 8);
    expect(layout.playCssH).toBeCloseTo(768, 8);
    expect(layout.leftBleedWorld).toBe(0);
    expect(layout.rightBleedWorld).toBeCloseTo(0, 8);
    expect(layout.topBleedWorld).toBe(0);
    expect(layout.bottomBleedWorld).toBeCloseTo(0, 8);
    expect(layout.sideWingCssPx).toBe(0);
    expect(layout.topBleedCssPx).toBe(0);
    expect(layout.bottomBleedCssPx).toBeCloseTo(0, 8);
  });

  it('computes tall full-bleed 4:3 metrics for 800x800, 480x600, 360x640, and 390x844', () => {
    for (const [vw, vh] of [
      [800, 800],
      [480, 600],
      [360, 640],
      [390, 844],
    ] as const) {
      const layout = computeViewportLayout(vw, vh);
      const expectedScale = vw / PLAYFIELD.width;
      const expectedPlayH = PLAYFIELD.height * expectedScale;
      const expectedExtraH = vh - expectedPlayH;
      const expectedOffsetY = Math.round(expectedExtraH * 0.3);

      expect(layout.mode).toBe('tall');
      expect(layout.canvasCssW).toBe(vw);
      expect(layout.canvasCssH).toBe(vh);
      expect(layout.scale).toBeCloseTo(expectedScale, 8);
      expect(layout.offsetX).toBe(0);
      expect(layout.offsetY).toBe(expectedOffsetY);
      expect(layout.playCssW).toBe(vw);
      expect(layout.playCssW / layout.scale).toBeCloseTo(720, 8);
      expect(layout.leftBleedWorld).toBe(0);
      expect(layout.rightBleedWorld).toBeCloseTo(0, 8);
      expect(layout.topBleedWorld).toBeCloseTo(expectedOffsetY / expectedScale, 8);
      expect(layout.bottomBleedWorld).toBeCloseTo(
        (vh - (expectedOffsetY + expectedPlayH)) / expectedScale,
        8,
      );
      expect(layout.topBleedWorld).toBeGreaterThan(0);
      expect(layout.bottomBleedWorld).toBeGreaterThan(layout.topBleedWorld);
      expect(layout.topBleedCssPx).toBe(expectedOffsetY);
      expect(layout.bottomBleedCssPx).toBeCloseTo(vh - (expectedOffsetY + expectedPlayH), 8);
    }
  });

  it('safely clamps degenerate 0x0 and negative/NaN inputs', () => {
    for (const [vw, vh] of [
      [0, 0],
      [-100, -200],
      [Number.NaN, Number.POSITIVE_INFINITY],
    ] as const) {
      const layout = computeViewportLayout(vw, vh);
      expect(layout.canvasCssW).toBeGreaterThanOrEqual(1);
      expect(layout.canvasCssH).toBeGreaterThanOrEqual(1);
      expect(layout.scale).toBeGreaterThan(0);
      expect(Number.isFinite(layout.scale)).toBe(true);
      expect(Number.isFinite(layout.leftBleedWorld)).toBe(true);
      expect(Number.isFinite(layout.rightBleedWorld)).toBe(true);
      expect(Number.isFinite(layout.topBleedWorld)).toBe(true);
      expect(Number.isFinite(layout.bottomBleedWorld)).toBe(true);
      expect(layout.leftBleedWorld).toBeGreaterThanOrEqual(0);
      expect(layout.rightBleedWorld).toBeGreaterThanOrEqual(0);
      expect(layout.topBleedWorld).toBeGreaterThanOrEqual(0);
      expect(layout.bottomBleedWorld).toBeGreaterThanOrEqual(0);
      expect(layout.sideWingCssPx).toBeGreaterThanOrEqual(0);
      expect(layout.topBleedCssPx).toBeGreaterThanOrEqual(0);
      expect(layout.bottomBleedCssPx).toBeGreaterThanOrEqual(0);
    }
  });

  function renderScenario(vw: number, vh: number, dpr: number, safeTopPx: number, bestScore: number) {
    const { canvas, ops, clips, fillTexts, fillRects, moveTos, gradients } = createMockCanvas();
    const renderer = createGameRenderer(canvas);
    const layout = computeViewportLayout(vw, vh);
    renderer.resize(layout, dpr, safeTopPx);

    const state = createRunState(42);
    renderer.ingestEvents(state, [
      { type: 'SLICE', kiteId: 1, x: 320, y: 200, streakCount: 2, multiplier: 2, pointsAwarded: 200 },
      { type: 'SKY_PHASE_CHANGE', phase: 'AFTERNOON' },
    ]);
    renderer.render(state, 1 / 60, {
      showHitboxes: true,
      screen: 'PLAYING',
      bestScore,
      attractFadeAlpha: 0,
    });

    return { canvas, layout, ops, clips, fillTexts, fillRects, moveTos, gradients };
  }

  it('renders seamlessly in wide (1920x1080) with horizontal wing haze gradients and zero [0, 720] clips or vertical rails, while exact and tall stay haze-free', () => {
    const wide = renderScenario(1920, 1080, 2, 0, 1500);
    expect(wide.canvas.width).toBe(3840);
    expect(wide.canvas.height).toBe(2160);
    expect(wide.canvas.style.width).toBe('1920px');
    expect(wide.canvas.style.height).toBe('1080px');
    expect(wide.clips.some((c) => c.x === 0 && c.w === 720)).toBe(false);
    expect(wide.fillRects.some((r) => (r.x === -1 || r.x === PLAYFIELD.width - 1) && r.w === 2)).toBe(false);
    const wideHorizontalGrads = wide.gradients.filter((g) => g.x0 !== g.x1);
    expect(wideHorizontalGrads).toHaveLength(2);
    expect(wideHorizontalGrads[0]!.x0).toBeLessThan(-0.5);
    expect(wideHorizontalGrads[0]!.x1).toBe(40);
    expect(wideHorizontalGrads[1]!.x0).toBe(PLAYFIELD.width - 40);
    expect(wideHorizontalGrads[1]!.x1).toBeGreaterThan(PLAYFIELD.width + 0.5);
    expect(wide.moveTos.some((p) => p.x < 0)).toBe(true);
    expect(wide.moveTos.some((p) => p.x > PLAYFIELD.width)).toBe(true);
    expect(wide.ops).toContain('fillText:HITBOX (H)');
    expect(wide.ops).toContain('fillText:BEST 1500');
    expect(wide.ops).toContain('fillText:AFTERNOON GUSTS');

    const exact = renderScenario(1024, 768, 2, 0, 900);
    expect(exact.canvas.width).toBe(2048);
    expect(exact.canvas.height).toBe(1536);
    expect(exact.clips.some((c) => c.x === 0 && c.w === 720)).toBe(false);
    expect(exact.gradients.filter((g) => g.x0 !== g.x1)).toHaveLength(0);
    expect(exact.ops).toContain('fillText:HITBOX (H)');
    expect(exact.ops).toContain('fillText:BEST 900');

    const tallDeep = renderScenario(390, 844, 2, 47, 1500);
    expect(tallDeep.canvas.width).toBe(780);
    expect(tallDeep.canvas.height).toBe(1688);
    expect(tallDeep.canvas.style.width).toBe('390px');
    expect(tallDeep.canvas.style.height).toBe('844px');
    expect(tallDeep.gradients.filter((g) => g.x0 !== g.x1)).toHaveLength(0);
    expect(tallDeep.ops).toContain('fillText:HITBOX (H)');
    expect(tallDeep.ops).toContain('fillText:BEST 1500');
    const deepBanner = tallDeep.fillTexts.find((t) => t.text === 'AFTERNOON GUSTS');
    expect(deepBanner).toBeDefined();
    expect(deepBanner!.y).toBeLessThan(tallDeep.layout.offsetY);

    const tallShallow = renderScenario(480, 600, 1, 0, 1500);
    expect(tallShallow.layout.topBleedCssPx).toBeLessThan(96);
    expect(tallShallow.gradients.filter((g) => g.x0 !== g.x1)).toHaveLength(0);
    expect(tallShallow.ops).toContain('fillText:HITBOX (H)');
    expect(tallShallow.ops).toContain('fillText:BEST 1500');
    const shallowBanner = tallShallow.fillTexts.find((t) => t.text === 'AFTERNOON GUSTS');
    expect(shallowBanner).toBeDefined();
    expect(shallowBanner!.y).toBeGreaterThan(tallShallow.layout.offsetY);
  });
});

describe('computeWideEdgeFade', () => {
  it('fades aloft Rival Kites from 0 at spawn (744) to 1 inside playfield (708..0) and 0 past left exit (-72)', () => {
    expect(computeWideEdgeFade(744, 24)).toBe(0);
    expect(computeWideEdgeFade(760, 24)).toBe(0);
    expect(computeWideEdgeFade(726, 24)).toBeCloseTo(0.5, 6);
    expect(computeWideEdgeFade(708, 24)).toBe(1);
    expect(computeWideEdgeFade(360, 24)).toBe(1);
    expect(computeWideEdgeFade(0, 24)).toBe(1);
    expect(computeWideEdgeFade(-40, 24)).toBeCloseTo(0.5, 6);
    expect(computeWideEdgeFade(-72, 24)).toBe(0);
    expect(computeWideEdgeFade(-100, 24)).toBe(0);
  });

  it('fades Thunder Clouds from 0 at spawn (772) to 1 by x = 724', () => {
    expect(computeWideEdgeFade(772, 52, 48, 64)).toBe(0);
    expect(computeWideEdgeFade(748, 52, 48, 64)).toBeCloseTo(0.5, 6);
    expect(computeWideEdgeFade(724, 52, 48, 64)).toBe(1);
    expect(computeWideEdgeFade(-100, 52, 48, 64)).toBe(0);
  });

  it('fades Launch Telegraphs from 0 at anchorX >= 720 to 1 by x = 696', () => {
    expect(computeWideEdgeFade(732, 0, 24, 64)).toBe(0);
    expect(computeWideEdgeFade(720, 0, 24, 64)).toBe(0);
    expect(computeWideEdgeFade(708, 0, 24, 64)).toBeCloseTo(0.5, 6);
    expect(computeWideEdgeFade(696, 0, 24, 64)).toBe(1);
  });
});

describe('wide wind ceiling & entity edge fade layers', () => {
  function makeRivalKite(overrides: Partial<RivalKite>): RivalKite {
    return {
      id: 1,
      kind: 'TARGET',
      lifecycle: 'ALOFT',
      headX: 400,
      headY: 200,
      baseY: 200,
      anchorX: 480,
      anchorOffsetX: 80,
      manjaAngleRad: 0.3,
      bobPhase: 0,
      bobAmplitude: 12,
      bobFrequency: 0.55,
      driftSpeedFactor: 1.0,
      telegraphRemaining: 0,
      telegraphDuration: 0.5,
      ascentElapsed: 0.5,
      ascentDuration: 0.5,
      severedTime: 0,
      severedRotation: 0,
      severedVx: 0,
      severedVy: 0,
      snapPoint: null,
      ...overrides,
    };
  }

  it('tiles Wind Ceiling streaks across wide [leftX, rightX] bounds', () => {
    const { ctx, moveTos } = createMockCanvas();
    const state = createRunState(1);
    const palette = getBlendedPalette(0);

    drawWindCeilingLayer(ctx, state.rig, palette, 120, -132, 852);
    expect(moveTos.some((p) => p.x < 0)).toBe(true);
    expect(moveTos.some((p) => p.x > PLAYFIELD.width)).toBe(true);
  });

  it('skips spawn-edge entities and attenuates all strokes/fills during wide fade without resetting globalAlpha to 1', () => {
    const palette = getBlendedPalette(0);
    const cloudAtSpawn: ThunderCloud = { id: 1, x: 772, y: 80, halfLength: 28, radius: 24 };
    const cloudMidFade: ThunderCloud = { id: 2, x: 748, y: 80, halfLength: 28, radius: 24 };

    // Spawn edge: skipped completely when wideEdgeFade is true
    const spawnCtx = createMockCanvas();
    drawSeveredKitesLayer(
      spawnCtx.ctx,
      [makeRivalKite({ lifecycle: 'SEVERED', headX: 744, snapPoint: { x: 744, y: 260 }, severedTime: 0.1 })],
      palette.nightAmount,
      true,
    );
    drawManjasAndTelegraphsLayer(
      spawnCtx.ctx,
      [
        makeRivalKite({ lifecycle: 'TELEGRAPH', anchorX: 720 }),
        makeRivalKite({ lifecycle: 'ALOFT', headX: 744, anchorX: 824 }),
      ],
      0.5,
      true,
    );
    drawRivalKitesAndCloudsLayer(
      spawnCtx.ctx,
      [makeRivalKite({ lifecycle: 'ALOFT', headX: 744, anchorX: 824 })],
      [cloudAtSpawn],
      0.5,
      palette.nightAmount,
      true,
    );
    expect(spawnCtx.drawAlphas.length).toBe(0);

    // Mid fade: every draw call is attenuated below 0.55 (never reset to 1)
    const midCtx = createMockCanvas();
    drawSeveredKitesLayer(
      midCtx.ctx,
      [makeRivalKite({ lifecycle: 'SEVERED', headX: -40, snapPoint: { x: -40, y: 260 }, severedTime: 0.1 })],
      palette.nightAmount,
      true,
    );
    drawManjasAndTelegraphsLayer(
      midCtx.ctx,
      [
        makeRivalKite({ lifecycle: 'TELEGRAPH', anchorX: 708 }),
        makeRivalKite({ lifecycle: 'ALOFT', headX: 726, anchorX: 806 }),
      ],
      0.5,
      true,
    );
    drawRivalKitesAndCloudsLayer(
      midCtx.ctx,
      [makeRivalKite({ lifecycle: 'ALOFT', headX: 726, anchorX: 806 })],
      [cloudMidFade],
      0.5,
      palette.nightAmount,
      true,
    );
    expect(midCtx.drawAlphas.length).toBeGreaterThan(0);
    expect(Math.max(...midCtx.drawAlphas)).toBeLessThanOrEqual(0.55);

    // Non-wide mode keeps alpha = 1 for Launch Telegraph peeking nose & Thunder Cloud body
    const nonWideCtx = createMockCanvas();
    drawManjasAndTelegraphsLayer(
      nonWideCtx.ctx,
      [makeRivalKite({ lifecycle: 'TELEGRAPH', anchorX: 708 })],
      0.5,
      false,
    );
    drawRivalKitesAndCloudsLayer(nonWideCtx.ctx, [], [cloudMidFade], 0.5, palette.nightAmount, false);
    expect(Math.max(...nonWideCtx.drawAlphas)).toBe(1);
  });

  it('draws phase-matched atmospheric wing haze gradients only past [-0.5, 720.5]', () => {
    const dayMock = createMockCanvas();
    // Daytime MORNING (skyMid #BDE8F5 = rgb(189, 232, 245), edgeAlpha = 0.36)
    drawWideWingHazeLayer(dayMock.ctx, getBlendedPalette(0), -132, 852, -12, 552);
    expect(dayMock.gradients).toHaveLength(2);
    expect(dayMock.gradients[0]!.stops).toEqual([
      { offset: 0, color: 'rgba(189, 232, 245, 0.36)' },
      { offset: 0.65, color: 'rgba(189, 232, 245, 0.108)' },
      { offset: 1, color: 'rgba(189, 232, 245, 0)' },
    ]);
    expect(dayMock.gradients[1]!.stops).toEqual([
      { offset: 0, color: 'rgba(189, 232, 245, 0)' },
      { offset: 0.35, color: 'rgba(189, 232, 245, 0.108)' },
      { offset: 1, color: 'rgba(189, 232, 245, 0.36)' },
    ]);

    // NEON_NIGHT (blended to #0B1026 = rgb(11, 16, 38), edgeAlpha = 0.5)
    const nightMock = createMockCanvas();
    drawWideWingHazeLayer(nightMock.ctx, getBlendedPalette(100), -132, 852, -12, 552);
    expect(nightMock.gradients).toHaveLength(2);
    expect(nightMock.gradients[0]!.stops[0]).toEqual({ offset: 0, color: 'rgba(11, 16, 38, 0.5)' });
    expect(nightMock.gradients[1]!.stops[2]).toEqual({ offset: 1, color: 'rgba(11, 16, 38, 0.5)' });
  });
});

describe('styles.css visibility & responsive contract', () => {
  const stylesPath = resolve(import.meta.dirname, '../../src/styles.css');
  const css = readFileSync(stylesPath, 'utf8');

  it('enforces display: none !important on .kiosk-screen[hidden] and scopes every data-screen rule with :not([hidden])', () => {
    const hiddenRuleMatch = css.match(/\.kiosk-screen\[hidden\]\s*\{([^}]*)\}/);
    expect(hiddenRuleMatch).not.toBeNull();
    expect(hiddenRuleMatch![1]).toMatch(/display:\s*none\s*!important\s*;/);

    const screenSelectors = css.match(/[^{}]*\.kiosk-screen\[data-screen=[^\]]+\][^{}]*/g) ?? [];
    expect(screenSelectors.length).toBeGreaterThan(0);
    for (const selector of screenSelectors) {
      expect(selector).toContain(':not([hidden])');
    }

    expect(css).not.toContain("data-layout='portrait'");
    expect(css).not.toContain('data-layout="portrait"');
  });
});
