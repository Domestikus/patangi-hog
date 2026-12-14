import { describe, expect, it } from 'vitest';
import { PLAYFIELD } from '../../src/core/constants';
import { createRunState } from '../../src/core/simulation';
import { createGameRenderer } from '../../src/render/renderer';
import { computeViewportLayout } from '../../src/render/viewport';

describe('computeViewportLayout', () => {
  it('computes exact landscape metrics for 1920x1080, 2560x1080, and 800x800', () => {
    expect(computeViewportLayout(1920, 1080)).toEqual({
      mode: 'landscape',
      canvasCssW: 1920,
      canvasCssH: 1080,
      scale: 2,
      offsetX: 0,
      offsetY: 0,
      topBleedWorld: 0,
      bottomBleedWorld: 0,
    });

    expect(computeViewportLayout(2560, 1080)).toEqual({
      mode: 'landscape',
      canvasCssW: 1920,
      canvasCssH: 1080,
      scale: 2,
      offsetX: 0,
      offsetY: 0,
      topBleedWorld: 0,
      bottomBleedWorld: 0,
    });

    const square = computeViewportLayout(800, 800);
    expect(square.mode).toBe('landscape');
    expect(square.scale).toBeCloseTo(800 / PLAYFIELD.width, 8);
    expect(square.canvasCssW).toBe(800);
    expect(square.canvasCssH).toBe(450);
    expect(square.offsetX).toBe(0);
    expect(square.offsetY).toBe(0);
    expect(square.topBleedWorld).toBe(0);
    expect(square.bottomBleedWorld).toBe(0);
  });

  it('computes exact portrait metrics for 390x844 and 360x640 while preserving 960 px width', () => {
    for (const [vw, vh] of [
      [390, 844],
      [360, 640],
    ] as const) {
      const layout = computeViewportLayout(vw, vh);
      const expectedScale = vw / PLAYFIELD.width;
      const expectedExtraH = vh - PLAYFIELD.height * expectedScale;
      const expectedOffsetY = Math.round(expectedExtraH * 0.35);

      expect(layout.mode).toBe('portrait');
      expect(layout.canvasCssW).toBe(vw);
      expect(layout.canvasCssH).toBe(vh);
      expect(layout.scale).toBe(expectedScale);
      expect(layout.offsetX).toBe(0);
      expect(layout.offsetY).toBe(expectedOffsetY);
      expect(layout.topBleedWorld).toBeCloseTo(expectedOffsetY / expectedScale, 8);
      expect(layout.bottomBleedWorld).toBeCloseTo(
        (vh - (expectedOffsetY + PLAYFIELD.height * expectedScale)) / expectedScale,
        8,
      );
      expect(layout.topBleedWorld).toBeGreaterThan(0);
      expect(layout.bottomBleedWorld).toBeGreaterThan(layout.topBleedWorld);
      expect(layout.canvasCssW / layout.scale).toBe(PLAYFIELD.width);
    }
  });

  it('safely clamps degenerate 0x0 and negative inputs', () => {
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
      expect(Number.isFinite(layout.topBleedWorld)).toBe(true);
      expect(Number.isFinite(layout.bottomBleedWorld)).toBe(true);
      expect(layout.topBleedWorld).toBeGreaterThanOrEqual(0);
      expect(layout.bottomBleedWorld).toBeGreaterThanOrEqual(0);
    }
  });

  it('sizes backing store and renders upper-bleed portrait HUD via GameRenderer', () => {
    const ops: string[] = [];
    const ctx = {
      save: () => ops.push('save'),
      restore: () => ops.push('restore'),
      scale: () => {},
      translate: () => {},
      rotate: () => {},
      clip: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      ellipse: () => {},
      rect: () => {},
      roundRect: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      fill: () => {},
      stroke: () => {},
      fillText: (text: string) => ops.push(`fillText:${text}`),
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

    const renderer = createGameRenderer(canvas);
    const portraitLayout = computeViewportLayout(390, 844);
    renderer.resize(portraitLayout, 2, 47);

    expect(canvas.width).toBe(780);
    expect(canvas.height).toBe(1688);
    expect(canvas.style.width).toBe('390px');
    expect(canvas.style.height).toBe('844px');

    const state = createRunState(42);
    renderer.ingestEvents(state, [
      { type: 'SLICE', kiteId: 1, x: 320, y: 200, streakCount: 2, multiplier: 2, pointsAwarded: 200 },
      { type: 'SKY_PHASE_CHANGE', phase: 'AFTERNOON' },
    ]);
    renderer.render(state, 1 / 60, {
      showHitboxes: true,
      screen: 'PLAYING',
      bestScore: 1500,
      attractFadeAlpha: 0,
    });

    expect(ops).toContain('fillText:HITBOX (H)');
    expect(ops).toContain('fillText:BEST 1500');
    expect(ops).toContain('fillText:AFTERNOON GUSTS');
  });
});
