import { describe, expect, it } from 'vitest';
import { createRunState } from '../../src/core/simulation';
import { createParticlePool, MAX_PARTICLES } from '../../src/render/particles';
import { createGameRenderer } from '../../src/render/renderer';

describe('ParticlePool', () => {
  it('enforces MAX_PARTICLES = 80 cap across 200 bursts without unbounded growth', () => {
    expect(MAX_PARTICLES).toBe(80);
    const pool = createParticlePool();

    for (let i = 0; i < 200; i++) {
      pool.spawnSliceBurst(320 + (i % 40), 210, (i % 5) + 1);
      expect(pool.getActiveParticleCount()).toBeLessThanOrEqual(MAX_PARTICLES);
    }

    expect(pool.getActiveParticleCount()).toBe(MAX_PARTICLES);

    pool.spawnMultiSliceBurst(400, 180, 3);
    pool.spawnTapPuff(240, 225);
    pool.spawnGameOverBurst(240, 480, 'rooftops');
    expect(pool.getActiveParticleCount()).toBeLessThanOrEqual(MAX_PARTICLES);
  });

  it('expires particles and KAI PO CHE! / MULTI-SLICE! callouts cleanly after lifetime', () => {
    const pool = createParticlePool();

    pool.spawnSliceBurst(300, 200, 2);
    pool.spawnMultiSliceBurst(300, 200, 3);
    pool.spawnTapPuff(240, 225);

    expect(pool.getActiveParticleCount()).toBeGreaterThan(0);
    const initialCallouts = pool.getActiveCallouts().map((c) => c.text);
    expect(initialCallouts).toContain('KAI PO CHE!');
    expect(initialCallouts).toContain('3× MULTI-SLICE!');

    // Step past maximum particle/callout lifetime (in small steps to simulate frames)
    for (let step = 0; step < 180; step++) {
      pool.step(1 / 60);
    }

    expect(pool.getActiveParticleCount()).toBe(0);
    expect(pool.getActiveCallouts()).toHaveLength(0);
  });

  it('clears all active particles and callouts on reset()', () => {
    const pool = createParticlePool();
    pool.spawnSliceBurst(300, 200, 1);
    pool.spawnMultiSliceBurst(300, 200, 2);
    pool.spawnGameOverBurst(240, 225, 'thunder_cloud');

    expect(pool.getActiveParticleCount()).toBeGreaterThan(0);
    expect(pool.getActiveCallouts().length).toBeGreaterThan(0);

    pool.reset();

    expect(pool.getActiveParticleCount()).toBe(0);
    expect(pool.getActiveCallouts()).toHaveLength(0);
  });
});

describe('GameRenderer DPR & Hitbox overlay seam', () => {
  function createMockCanvas() {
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
    };
    return { canvas: canvas as unknown as HTMLCanvasElement, ops };
  }

  it('clamps backing store DPR to at most 2 on resize(960, 540, 3)', () => {
    const { canvas } = createMockCanvas();
    const renderer = createGameRenderer(canvas);
    renderer.resize(960, 540, 3);
    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
  });

  it('renders HITBOX (H) badge and HUD during PLAYING when showHitboxes is enabled', () => {
    const { canvas, ops } = createMockCanvas();
    const renderer = createGameRenderer(canvas);
    renderer.resize(960, 540, 1);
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
  });
});
