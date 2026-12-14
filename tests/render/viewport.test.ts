import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLAYFIELD } from '../../src/core/constants';
import { createRunState } from '../../src/core/simulation';
import { createGameRenderer } from '../../src/render/renderer';
import { computeViewportLayout } from '../../src/render/viewport';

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

  function createMockCanvas() {
    const ops: string[] = [];
    const clips: Array<{ x: number; y: number; w: number; h: number }> = [];
    const fillTexts: Array<{ text: string; x: number; y: number }> = [];
    let lastRect: { x: number; y: number; w: number; h: number } | null = null;

    const ctx = {
      save: () => ops.push('save'),
      restore: () => ops.push('restore'),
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
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      ellipse: () => {},
      rect: (x: number, y: number, w: number, h: number) => {
        lastRect = { x, y, w, h };
      },
      roundRect: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      fill: () => {},
      stroke: () => {},
      fillText: (text: string, x: number, y: number) => {
        ops.push(`fillText:${text}`);
        fillTexts.push({ text, x, y });
      },
      strokeText: (text: string) => ops.push(`strokeText:${text}`),
      setLineDash: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} }),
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

    return { canvas, ops, clips, fillTexts };
  }

  function renderScenario(vw: number, vh: number, dpr: number, safeTopPx: number, bestScore: number) {
    const { canvas, ops, clips, fillTexts } = createMockCanvas();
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

    return { canvas, layout, ops, clips, fillTexts };
  }

  it('renders cleanly in wide (1920x1080), exact (1024x768), and tall deep/shallow upper-bleed modes with [0, 720] gameplay clip', () => {
    const wide = renderScenario(1920, 1080, 2, 0, 1500);
    expect(wide.canvas.width).toBe(3840);
    expect(wide.canvas.height).toBe(2160);
    expect(wide.canvas.style.width).toBe('1920px');
    expect(wide.canvas.style.height).toBe('1080px');
    expect(wide.clips.some((c) => c.x === 0 && c.w === 720)).toBe(true);
    expect(wide.ops).toContain('fillText:HITBOX (H)');
    expect(wide.ops).toContain('fillText:BEST 1500');
    expect(wide.ops).toContain('fillText:AFTERNOON GUSTS');

    const exact = renderScenario(1024, 768, 2, 0, 900);
    expect(exact.canvas.width).toBe(2048);
    expect(exact.canvas.height).toBe(1536);
    expect(exact.clips.some((c) => c.x === 0 && c.w === 720)).toBe(true);
    expect(exact.ops).toContain('fillText:HITBOX (H)');
    expect(exact.ops).toContain('fillText:BEST 900');

    const tallDeep = renderScenario(390, 844, 2, 47, 1500);
    expect(tallDeep.canvas.width).toBe(780);
    expect(tallDeep.canvas.height).toBe(1688);
    expect(tallDeep.canvas.style.width).toBe('390px');
    expect(tallDeep.canvas.style.height).toBe('844px');
    expect(tallDeep.ops).toContain('fillText:HITBOX (H)');
    expect(tallDeep.ops).toContain('fillText:BEST 1500');
    const deepBanner = tallDeep.fillTexts.find((t) => t.text === 'AFTERNOON GUSTS');
    expect(deepBanner).toBeDefined();
    expect(deepBanner!.y).toBeLessThan(tallDeep.layout.offsetY);

    const tallShallow = renderScenario(480, 600, 1, 0, 1500);
    expect(tallShallow.layout.topBleedCssPx).toBeLessThan(96);
    expect(tallShallow.ops).toContain('fillText:HITBOX (H)');
    expect(tallShallow.ops).toContain('fillText:BEST 1500');
    const shallowBanner = tallShallow.fillTexts.find((t) => t.text === 'AFTERNOON GUSTS');
    expect(shallowBanner).toBeDefined();
    expect(shallowBanner!.y).toBeGreaterThan(tallShallow.layout.offsetY);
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
