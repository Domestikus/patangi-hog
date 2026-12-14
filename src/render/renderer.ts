import { isRivalKiteCollidable } from '../core/collision';
import { PHYSICS, PLAYFIELD, SCORING } from '../core/constants';
import { sampleSlingPolyline } from '../core/rig';
import type { RunEvent, RunState, SkyPhase } from '../core/types';
import { clamp, getBlendedPalette } from './palette';
import { createParticlePool } from './particles';
import { computeViewportLayout, type ViewportLayout } from './viewport';
import {
  createSpriteCaches,
  drawFarRooftopsLayer,
  drawLethalRooftopsLayer,
  drawManjasAndTelegraphsLayer,
  drawMidRooftopsLayer,
  drawParticlesAndCalloutsLayer,
  drawPlayerRigLayer,
  drawRivalKitesAndCloudsLayer,
  drawSeveredKitesLayer,
  drawSkyLayer,
  drawWindCeilingLayer,
  type SpriteCaches,
} from './sprites';

export interface RenderOptions {
  showHitboxes: boolean;
  screen: 'ATTRACT' | 'PLAYING' | 'GAME_OVER_LOCKOUT' | 'INITIALS_ENTRY' | 'GAME_OVER';
  bestScore: number;
  attractFadeAlpha: number;
}

export interface GameRenderer {
  resize(layout: ViewportLayout, dpr: number, safeTopPx?: number): void;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  ingestEvents(state: RunState, events: readonly RunEvent[]): void;
  resetVisualState(): void;
  render(state: RunState, dt: number, options: RenderOptions): void;
}

const SURROUND_BG = '#0B1026';
const INK_COLOR = '#181425';
const SLICE_NUDGE_SEC = 0.07;
const SLICE_NUDGE_PX = 2;
const GAME_OVER_FREEZE_SEC = 0.12;
const GAME_OVER_SHAKE_SEC = 0.25;
const GAME_OVER_SHAKE_PX = 6;
const PHASE_BANNER_SEC = 2.0;

const PHASE_LABELS: Readonly<Record<SkyPhase, string>> = {
  MORNING: 'MORNING SKIES',
  AFTERNOON: 'AFTERNOON GUSTS',
  GOLDEN_SUNSET: 'GOLDEN SUNSET',
  NEON_NIGHT: 'NEON NIGHT',
};

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

interface PhaseBannerState {
  timer: number;
  label: string;
}

function addOscillatingOffset(
  acc: { x: number; y: number },
  timer: number,
  duration: number,
  maxPx: number,
  freqX: number,
  freqY: number,
): void {
  if (timer <= 0) {
    return;
  }
  const factor = timer / duration;
  acc.x += Math.sin(timer * freqX) * maxPx * factor;
  acc.y += Math.cos(timer * freqY) * maxPx * factor;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.rect(x, y, w, h);
  }
}

interface HudMetrics {
  scoreX: number;
  scoreY: number;
  scoreFontPx: number;
  bestY: number;
  streakCenterX: number;
  streakY: number;
  streakW: number;
  streakH: number;
  bannerCenterX: number;
  bannerY: number;
  hitboxX: number;
  hitboxY: number;
  hitboxW: number;
  hitboxH: number;
}

function resolveHudMetrics(
  state: RunState,
  layout: ViewportLayout,
  safeTopPx: number,
): HudMetrics {
  const hasStreak = state.score.streakCount >= 1 && state.score.streakTimer > 0;
  const playLeft = layout.offsetX;
  const playRight = layout.offsetX + layout.playCssW;
  const playCenterX = playLeft + layout.playCssW * 0.5;
  const hudTop = Math.max(
    safeTopPx + 10,
    layout.mode === 'tall' ? safeTopPx + 10 : layout.offsetY + 12,
  );
  const compactWidth = layout.playCssW <= 420;
  const streakW = compactWidth ? 116 : 144;
  const deepTallUpperBleed = layout.mode === 'tall' && layout.topBleedCssPx - safeTopPx >= 96;

  const streakY = deepTallUpperBleed ? hudTop + 48 : hudTop + 2;
  const bannerY = deepTallUpperBleed
    ? hasStreak
      ? hudTop + 82
      : hudTop + 48
    : Math.max(layout.offsetY + 42 * layout.scale, hudTop + 44);
  const hitboxW = 94;
  const hitboxH = 24;

  return {
    scoreX: playLeft + 14,
    scoreY: hudTop,
    scoreFontPx: compactWidth ? 28 : 32,
    bestY: hudTop + 34,
    streakCenterX: playCenterX,
    streakY,
    streakW,
    streakH: 30,
    bannerCenterX: playCenterX,
    bannerY,
    hitboxX: playRight - hitboxW - 14,
    hitboxY: hudTop + 52,
    hitboxW,
    hitboxH,
  };
}

function drawHudLayer(
  ctx: CanvasRenderingContext2D,
  state: RunState,
  options: RenderOptions,
  phaseBanner: PhaseBannerState | null,
  metrics: HudMetrics,
): void {
  if (options.screen !== 'PLAYING') {
    return;
  }

  const { score } = state;

  // Top-left: Score + BEST <n>
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const scoreText = `${score.totalScore}`;
  ctx.font = `800 ${metrics.scoreFontPx}px "Bricolage Grotesque", system-ui, sans-serif`;
  ctx.fillStyle = INK_COLOR;
  ctx.fillText(scoreText, metrics.scoreX + 2, metrics.scoreY + 2);
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeText(scoreText, metrics.scoreX, metrics.scoreY);
  ctx.fillStyle = '#F9FAFB';
  ctx.fillText(scoreText, metrics.scoreX, metrics.scoreY);

  const bestValue = Math.max(options.bestScore, score.totalScore);
  const bestText = `BEST ${bestValue}`;
  ctx.font = '700 13px "Bricolage Grotesque", system-ui, sans-serif';
  ctx.strokeText(bestText, metrics.scoreX, metrics.bestY);
  ctx.fillStyle = '#FFD22E';
  ctx.fillText(bestText, metrics.scoreX, metrics.bestY);
  ctx.restore();

  // Top-center: 1x-5x Slice Streak pill with depleting 6.0 s bar
  if (score.streakCount >= 1 && score.streakTimer > 0) {
    const multiplier = Math.min(SCORING.maxStreakMultiplier, score.streakCount);
    const ratio = clamp01(score.streakTimer / SCORING.streakWindowSec);
    const pillX = metrics.streakCenterX - metrics.streakW * 0.5;
    const pillY = metrics.streakY;

    ctx.save();
    drawRoundedPill(ctx, pillX, pillY, metrics.streakW, metrics.streakH, 10);
    ctx.fillStyle = 'rgba(24, 20, 37, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#FFD22E';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '800 14px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.fillStyle = '#FFD22E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${multiplier}× STREAK`, metrics.streakCenterX, pillY + 11);

    // Depleting 6.0 s bar
    const barW = metrics.streakW - 20;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(pillX + 10, pillY + 21, barW, 4);
    ctx.fillStyle = multiplier >= 4 ? '#38BDF8' : '#FFD22E';
    ctx.fillRect(pillX + 10, pillY + 21, barW * ratio, 4);
    ctx.restore();
  }

  // Top-center: 2.0 s Sky Phase banner
  if (phaseBanner && phaseBanner.timer > 0) {
    const alpha = phaseBanner.timer < 0.35 ? clamp01(phaseBanner.timer / 0.35) : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '800 18px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = INK_COLOR;
    ctx.fillText(phaseBanner.label, metrics.bannerCenterX + 2, metrics.bannerY + 2);
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 3;
    ctx.strokeText(phaseBanner.label, metrics.bannerCenterX, metrics.bannerY);
    ctx.fillStyle = '#D8F8FF';
    ctx.fillText(phaseBanner.label, metrics.bannerCenterX, metrics.bannerY);
    ctx.restore();
  }

  // Top-right conditional HITBOX (H) badge
  if (options.showHitboxes) {
    ctx.save();
    drawRoundedPill(ctx, metrics.hitboxX, metrics.hitboxY, metrics.hitboxW, metrics.hitboxH, 6);
    ctx.fillStyle = 'rgba(24, 20, 37, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.font = '800 12px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.fillStyle = '#38BDF8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'HITBOX (H)',
      metrics.hitboxX + metrics.hitboxW * 0.5,
      metrics.hitboxY + metrics.hitboxH * 0.5 + 0.5,
    );
    ctx.restore();
  }
}

function drawHitboxOverlay(ctx: CanvasRenderingContext2D, state: RunState): void {
  const { rig } = state;
  ctx.save();
  ctx.lineWidth = 1.6;

  // Player Kite dual-radius circles: lethal (13) + slice (21)
  ctx.strokeStyle = '#38BDF8';
  ctx.beginPath();
  ctx.arc(rig.kiteX, rig.kiteY, PHYSICS.kiteHitboxRadius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#FFD22E';
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(rig.kiteX, rig.kiteY, PHYSICS.kiteSliceRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 4-segment Bézier Sling polyline
  const slingPoints = sampleSlingPolyline(rig);
  if (slingPoints.length >= 2) {
    ctx.strokeStyle = '#F9FAFB';
    ctx.beginPath();
    ctx.moveTo(slingPoints[0]!.x, slingPoints[0]!.y);
    for (let i = 1; i < slingPoints.length; i++) {
      ctx.lineTo(slingPoints[i]!.x, slingPoints[i]!.y);
    }
    ctx.stroke();
  }

  // Pygmy Hog hitbox (r = 13)
  ctx.strokeStyle = '#F2A4A8';
  ctx.beginPath();
  ctx.arc(rig.hogX, rig.hogY, PHYSICS.hogHitboxRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Collidable Rival Kites (r = 16) + Manja segments
  for (const kite of state.rivalKites) {
    if (!isRivalKiteCollidable(kite)) {
      continue;
    }
    ctx.strokeStyle = kite.kind === 'HAZARD' ? '#FF3355' : '#FFE047';
    ctx.beginPath();
    ctx.arc(kite.headX, kite.headY, PHYSICS.rivalHitboxRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(kite.headX, kite.headY);
    ctx.lineTo(kite.anchorX, PHYSICS.rooftopsY);
    ctx.stroke();
  }

  // Thunder Cloud capsules (104 x 48)
  ctx.strokeStyle = '#A855F7';
  for (const cloud of state.thunderClouds) {
    ctx.beginPath();
    ctx.arc(cloud.x - cloud.halfLength, cloud.y, cloud.radius, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(cloud.x + cloud.halfLength, cloud.y, cloud.radius, Math.PI * 1.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}

function withPlayfieldClip(
  ctx: CanvasRenderingContext2D,
  topY: number,
  bottomY: number,
  drawFn: () => void,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, topY, PLAYFIELD.width, bottomY - topY);
  ctx.clip();
  drawFn();
  ctx.restore();
}

/**
 * Creates the 100% procedural HTML5 Canvas 2D Neo-Patang Arcade renderer.
 */
export function createGameRenderer(canvas: HTMLCanvasElement): GameRenderer {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas rendering context is unavailable');
  }
  const renderingCtx = ctx;
  const caches: SpriteCaches = createSpriteCaches(renderingCtx);
  const particlePool = createParticlePool();

  let currentLayout: ViewportLayout = computeViewportLayout(PLAYFIELD.width, PLAYFIELD.height);
  let currentDpr = 1;
  let currentSafeTopPx = 0;
  let visualTimeSec = 0;
  let nudgeTimer = 0;
  let freezeTimer = 0;
  let shakeTimer = 0;
  let phaseBanner: PhaseBannerState | null = null;

  return {
    resize(layoutOrWidth: ViewportLayout | number, dprOrHeight: number, safeTopOrDpr = 0) {
      const layout =
        typeof layoutOrWidth === 'number'
          ? computeViewportLayout(layoutOrWidth, dprOrHeight)
          : layoutOrWidth;
      const dpr = typeof layoutOrWidth === 'number' ? safeTopOrDpr : dprOrHeight;
      const safeTopPx = typeof layoutOrWidth === 'number' ? 0 : safeTopOrDpr;

      const clampedDpr = Math.min(Math.max(dpr || 1, 1), 2);
      const safeW = Math.max(1, layout.canvasCssW);
      const safeH = Math.max(1, layout.canvasCssH);

      currentLayout = layout;
      currentDpr = clampedDpr;
      currentSafeTopPx = Number.isFinite(safeTopPx) ? Math.max(0, safeTopPx) : 0;

      canvas.width = Math.round(safeW * clampedDpr);
      canvas.height = Math.round(safeH * clampedDpr);
      if (canvas.style) {
        canvas.style.width = `${safeW}px`;
        canvas.style.height = `${safeH}px`;
      }
    },

    ingestEvents(state, events) {
      for (const event of events) {
        switch (event.type) {
          case 'TAP':
            particlePool.spawnTapPuff(state.rig.kiteX - 10, event.kiteY + 4);
            break;
          case 'SLICE':
            particlePool.spawnSliceBurst(event.x, event.y, event.multiplier);
            nudgeTimer = SLICE_NUDGE_SEC;
            break;
          case 'MULTI_SLICE':
            particlePool.spawnMultiSliceBurst(event.x, event.y, event.swoopCount);
            nudgeTimer = SLICE_NUDGE_SEC;
            break;
          case 'SKY_PHASE_CHANGE':
            phaseBanner = { timer: PHASE_BANNER_SEC, label: PHASE_LABELS[event.phase] };
            break;
          case 'GAME_OVER':
            particlePool.spawnGameOverBurst(event.x, event.y, event.cause);
            freezeTimer = GAME_OVER_FREEZE_SEC;
            shakeTimer = GAME_OVER_SHAKE_SEC;
            break;
          case 'SLING_SNAP':
          case 'LAUNCH_TELEGRAPH':
            break;
        }
      }
    },

    resetVisualState() {
      particlePool.reset();
      visualTimeSec = 0;
      nudgeTimer = 0;
      freezeTimer = 0;
      shakeTimer = 0;
      phaseBanner = null;
    },

    render(state, dt, options) {
      const safeDt = Math.max(0, Math.min(dt, 0.1));

      if (freezeTimer > 0) {
        freezeTimer = Math.max(0, freezeTimer - safeDt);
      } else {
        visualTimeSec += safeDt;
        particlePool.step(safeDt);
      }

      nudgeTimer = Math.max(0, nudgeTimer - safeDt);
      shakeTimer = Math.max(0, shakeTimer - safeDt);
      if (phaseBanner) {
        phaseBanner.timer = Math.max(0, phaseBanner.timer - safeDt);
        if (phaseBanner.timer <= 0) {
          phaseBanner = null;
        }
      }

      const backingW = Math.max(1, canvas.width);
      const backingH = Math.max(1, canvas.height);

      // Surround fill (#0B1026)
      renderingCtx.save();
      renderingCtx.fillStyle = SURROUND_BG;
      renderingCtx.fillRect(0, 0, backingW, backingH);

      const worldScale = currentLayout.scale * currentDpr;
      const worldOffsetX = currentLayout.offsetX * currentDpr;
      const worldOffsetY = currentLayout.offsetY * currentDpr;
      const leftX = -currentLayout.leftBleedWorld;
      const rightX = PLAYFIELD.width + currentLayout.rightBleedWorld;
      const topY = -currentLayout.topBleedWorld;
      const bottomY = PLAYFIELD.height + currentLayout.bottomBleedWorld;
      const overscan = 12;
      const bleedLeftX = leftX - overscan;
      const bleedRightX = rightX + overscan;
      const bleedTopY = topY - overscan;
      const bleedBottomY = bottomY + overscan;

      renderingCtx.save();
      renderingCtx.translate(worldOffsetX, worldOffsetY);
      renderingCtx.scale(worldScale, worldScale);

      // Screen nudge (70 ms 2 px on Slice) + decaying shake (250 ms 6 px on Game Over)
      const camOffset = { x: 0, y: 0 };
      addOscillatingOffset(camOffset, nudgeTimer, SLICE_NUDGE_SEC, SLICE_NUDGE_PX, 180, 140);
      addOscillatingOffset(camOffset, shakeTimer, GAME_OVER_SHAKE_SEC, GAME_OVER_SHAKE_PX, 160, 210);
      if (camOffset.x !== 0 || camOffset.y !== 0) {
        renderingCtx.translate(camOffset.x, camOffset.y);
      }

      const palette = getBlendedPalette(state.runTimeSec);

      // Strict 11-layer painter's order (SPEC.md §7.3)
      // Layers 1, 2, 3: Full-bleed sky & far/mid Rooftops across [leftX, rightX] x [topY, bottomY]
      drawSkyLayer(
        renderingCtx,
        palette,
        caches,
        visualTimeSec,
        state.distancePx,
        bleedTopY,
        bleedBottomY,
        bleedLeftX,
        bleedRightX,
      );
      drawFarRooftopsLayer(
        renderingCtx,
        palette,
        caches,
        visualTimeSec,
        state.distancePx,
        bleedLeftX,
        bleedRightX,
      );
      drawMidRooftopsLayer(
        renderingCtx,
        palette,
        caches,
        visualTimeSec,
        state.distancePx,
        bleedLeftX,
        bleedRightX,
      );

      // Layers 4, 5, 6, 7, 8: Active Playable Lane clipped strictly to [0, 720] x [topY, bottomY]
      withPlayfieldClip(renderingCtx, topY, bottomY, () => {
        drawWindCeilingLayer(renderingCtx, state.rig, palette, state.distancePx);
        drawSeveredKitesLayer(renderingCtx, state.rivalKites, palette.nightAmount);
        drawManjasAndTelegraphsLayer(renderingCtx, state.rivalKites, visualTimeSec);
        drawRivalKitesAndCloudsLayer(
          renderingCtx,
          state.rivalKites,
          state.thunderClouds,
          visualTimeSec,
          palette.nightAmount,
        );
        drawPlayerRigLayer(renderingCtx, state, visualTimeSec, palette.nightAmount);
      });

      // Layer 9: Full-bleed Foreground lethal Rooftops parapet (1.0x, y = 480)
      drawLethalRooftopsLayer(
        renderingCtx,
        palette,
        state.distancePx,
        bleedBottomY,
        bleedLeftX,
        bleedRightX,
      );

      // Wide-screen lane framing: subtle wing tint + crisp 2 px vertical rails at x = 0 and x = 720
      if (currentLayout.leftBleedWorld > 0.5 || currentLayout.rightBleedWorld > 0.5) {
        const spanH = bleedBottomY - bleedTopY;
        renderingCtx.save();
        renderingCtx.fillStyle = 'rgba(11, 16, 38, 0.18)';
        if (bleedLeftX < 0) {
          renderingCtx.fillRect(bleedLeftX, bleedTopY, -bleedLeftX, spanH);
        }
        if (bleedRightX > PLAYFIELD.width) {
          renderingCtx.fillRect(PLAYFIELD.width, bleedTopY, bleedRightX - PLAYFIELD.width, spanH);
        }

        renderingCtx.fillStyle = INK_COLOR;
        renderingCtx.fillRect(-1, bleedTopY, 2, spanH);
        renderingCtx.fillRect(PLAYFIELD.width - 1, bleedTopY, 2, spanH);

        if (palette.nightAmount > 0.02) {
          renderingCtx.fillStyle = 'rgba(216, 248, 255, 0.22)';
          renderingCtx.globalAlpha = palette.nightAmount;
          renderingCtx.fillRect(1, bleedTopY, 1, spanH);
          renderingCtx.fillRect(PLAYFIELD.width - 2, bleedTopY, 1, spanH);
        }
        renderingCtx.restore();
      }

      // Layer 10 & Hitbox Debug Overlay clipped strictly to [0, 720] x [topY, bottomY]
      withPlayfieldClip(renderingCtx, topY, bottomY, () => {
        drawParticlesAndCalloutsLayer(
          renderingCtx,
          particlePool.getActiveParticles(),
          particlePool.getActiveCallouts(),
        );
        if (options.showHitboxes) {
          drawHitboxOverlay(renderingCtx, state);
        }
      });
      renderingCtx.restore();

      // Layer 11: Minimal In-Run HUD in crisp CSS-pixel viewport space scaled by dpr
      const hudMetrics = resolveHudMetrics(state, currentLayout, currentSafeTopPx);
      renderingCtx.save();
      renderingCtx.scale(currentDpr, currentDpr);
      drawHudLayer(renderingCtx, state, options, phaseBanner, hudMetrics);
      renderingCtx.restore();

      // Attract-mode fade overlay across full backing canvas
      if (options.attractFadeAlpha > 0) {
        renderingCtx.save();
        renderingCtx.globalAlpha = clamp01(options.attractFadeAlpha);
        renderingCtx.fillStyle = SURROUND_BG;
        renderingCtx.fillRect(0, 0, backingW, backingH);
        renderingCtx.restore();
      }

      renderingCtx.restore();
    },
  };
}
