import { PHYSICS, PLAYFIELD } from '../core/constants';
import { nextRandom } from '../core/rng';
import type {
  RigState,
  RivalKite,
  RunState,
  SkyPhase,
  ThunderCloud,
} from '../core/types';
import { clamp, lerpHexColor, SKY_PHASE_PALETTES, type ResolvedPalette } from './palette';
import type { FloatingCallout, Particle } from './particles';

const INK_COLOR = '#181425';
const ROOFTOP_STRIP_WIDTH = 960;
const FAR_STRIP_HEIGHT = 240;
const MID_STRIP_HEIGHT = 280;
const WIDE_FADE_MIN_ALPHA = 0.005;

export type PygmyHogExpression = 'cruise' | 'wind-rush' | 'tuck' | 'panicked' | 'dizzy';

export interface SpriteCaches {
  paperGrainPattern: CanvasPattern | null;
  farRooftops: Partial<Record<SkyPhase, HTMLCanvasElement>>;
  midRooftops: Partial<Record<SkyPhase, HTMLCanvasElement>>;
}

function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function buildPaperGrainPattern(targetCtx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = createOffscreenCanvas(128, 128);
  if (!tile || typeof targetCtx.createPattern !== 'function') {
    return null;
  }
  const ctx = tile.getContext('2d');
  if (!ctx) {
    return null;
  }

  let rng = 0x70a1e;
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const r = nextRandom(rng);
      rng = r.nextState;
      if (r.value < 0.34) {
        ctx.fillStyle = r.value < 0.17 ? 'rgba(255, 255, 255, 0.035)' : 'rgba(0, 0, 0, 0.035)';
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  return targetCtx.createPattern(tile, 'repeat');
}

function buildFarRooftopStrip(phase: SkyPhase): HTMLCanvasElement | null {
  const canvas = createOffscreenCanvas(ROOFTOP_STRIP_WIDTH, FAR_STRIP_HEIGHT);
  if (!canvas) {
    return null;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const palette = SKY_PHASE_PALETTES[phase];
  ctx.fillStyle = palette.farRooftops;

  const silhouettes = [
    { x: 0, w: 120, h: 112, roof: 'flat' },
    { x: 116, w: 96, h: 146, roof: 'dome' },
    { x: 208, w: 132, h: 98, roof: 'tank' },
    { x: 336, w: 108, h: 134, roof: 'flat' },
    { x: 440, w: 144, h: 158, roof: 'gable' },
    { x: 580, w: 112, h: 104, roof: 'flat' },
    { x: 688, w: 124, h: 142, roof: 'tank' },
    { x: 808, w: 154, h: 120, roof: 'flat' },
  ] as const;

  for (const b of silhouettes) {
    const topY = FAR_STRIP_HEIGHT - b.h;
    ctx.fillRect(b.x, topY, b.w, b.h);
    if (b.roof === 'dome') {
      ctx.beginPath();
      ctx.arc(b.x + b.w * 0.5, topY, 22, Math.PI, 0);
      ctx.fill();
    } else if (b.roof === 'gable') {
      ctx.beginPath();
      ctx.moveTo(b.x + 12, topY);
      ctx.lineTo(b.x + b.w * 0.5, topY - 22);
      ctx.lineTo(b.x + b.w - 12, topY);
      ctx.closePath();
      ctx.fill();
    } else if (b.roof === 'tank') {
      ctx.fillRect(b.x + 26, topY - 14, 4, 14);
      ctx.fillRect(b.x + 54, topY - 14, 4, 14);
      ctx.fillRect(b.x + 20, topY - 30, 44, 18);
    }
  }

  return canvas;
}

function buildMidRooftopStrip(phase: SkyPhase): HTMLCanvasElement | null {
  const canvas = createOffscreenCanvas(ROOFTOP_STRIP_WIDTH, MID_STRIP_HEIGHT);
  if (!canvas) {
    return null;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const palette = SKY_PHASE_PALETTES[phase];
  const isNight = phase === 'NEON_NIGHT';

  const rooftopStructures = [
    { x: 0, w: 150, h: 156, feature: 'tank' },
    { x: 146, w: 124, h: 128, feature: 'mumty' },
    { x: 266, w: 164, h: 172, feature: 'cutouts' },
    { x: 426, w: 136, h: 140, feature: 'tank' },
    { x: 558, w: 148, h: 184, feature: 'mumty' },
    { x: 702, w: 128, h: 132, feature: 'cutouts' },
    { x: 826, w: 136, h: 162, feature: 'mumty' },
  ] as const;

  for (const b of rooftopStructures) {
    const topY = MID_STRIP_HEIGHT - b.h;
    ctx.fillStyle = palette.midRooftops;
    ctx.fillRect(b.x, topY, b.w, b.h);

    // Parapet cutouts along roof edge
    if (b.feature === 'cutouts') {
      ctx.fillRect(b.x, topY - 10, b.w, 10);
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      for (let cx = b.x + 12; cx < b.x + b.w - 16; cx += 22) {
        ctx.fillRect(cx, topY - 8, 12, 6);
      }
      ctx.restore();
    }

    // Overhead water tank on stilts
    if (b.feature === 'tank') {
      const tx = b.x + b.w * 0.28;
      ctx.fillStyle = palette.midRooftops;
      ctx.fillRect(tx + 4, topY - 18, 5, 18);
      ctx.fillRect(tx + 35, topY - 18, 5, 18);
      ctx.fillRect(tx - 2, topY - 46, 48, 28);
      ctx.fillRect(tx - 5, topY - 49, 54, 4);
    }

    // Mumty stairwell hut
    if (b.feature === 'mumty') {
      const mx = b.x + b.w * 0.5 - 24;
      ctx.fillStyle = palette.midRooftops;
      ctx.fillRect(mx, topY - 30, 48, 30);
      ctx.fillRect(mx - 4, topY - 35, 56, 6);
    }

    // Lantern windows during NEON_NIGHT
    if (isNight) {
      ctx.fillStyle = '#FFC857';
      for (let wy = topY + 22; wy < MID_STRIP_HEIGHT - 40; wy += 30) {
        for (let wx = b.x + 18; wx < b.x + b.w - 22; wx += 28) {
          if (((wx + wy) % 5) !== 0) {
            ctx.fillRect(wx, wy, 12, 16);
          }
        }
      }
    }
  }

  // Clothesline poles & cords between rooftops
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 1.6;
  const spans = [
    { x0: 136, y0: MID_STRIP_HEIGHT - 164, x1: 274, y1: MID_STRIP_HEIGHT - 178 },
    { x0: 546, y0: MID_STRIP_HEIGHT - 190, x1: 714, y1: MID_STRIP_HEIGHT - 140 },
  ];
  for (const s of spans) {
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y0 + 10);
    ctx.lineTo(s.x0, s.y0 - 16);
    ctx.moveTo(s.x1, s.y1 + 10);
    ctx.lineTo(s.x1, s.y1 - 16);
    ctx.moveTo(s.x0, s.y0 - 14);
    ctx.quadraticCurveTo((s.x0 + s.x1) * 0.5, Math.max(s.y0, s.y1) + 4, s.x1, s.y1 - 14);
    ctx.stroke();
  }

  return canvas;
}

export function createSpriteCaches(ctx: CanvasRenderingContext2D): SpriteCaches {
  return {
    paperGrainPattern: buildPaperGrainPattern(ctx),
    farRooftops: {},
    midRooftops: {},
  };
}

function getCachedStrip(
  cache: Partial<Record<SkyPhase, HTMLCanvasElement>>,
  phase: SkyPhase,
  builder: (phase: SkyPhase) => HTMLCanvasElement | null,
): HTMLCanvasElement | null {
  if (!cache[phase]) {
    const built = builder(phase);
    if (built) {
      cache[phase] = built;
    }
  }
  return cache[phase] ?? null;
}

function resolveHorizontalSpan(
  leftX: number,
  rightX: number,
): { safeLeftX: number; safeRightX: number; totalW: number } {
  const safeLeftX = Math.min(0, leftX);
  const safeRightX = Math.max(PLAYFIELD.width, rightX);
  return { safeLeftX, safeRightX, totalW: safeRightX - safeLeftX };
}

/**
 * Computes wide-viewport entry/exit alpha so entities fade smoothly across x = 720 and x = 0.
 */
export function computeWideEdgeFade(
  x: number,
  halfSpan: number = 0,
  enterFadeSpan: number = 36,
  exitFadeSpan: number = 64,
): number {
  const enterAlpha = clamp((PLAYFIELD.width - (x - halfSpan)) / Math.max(1, enterFadeSpan), 0, 1);
  const exitAlpha = clamp((x + halfSpan + 48) / Math.max(1, exitFadeSpan), 0, 1);
  return Math.min(enterAlpha, exitAlpha);
}

function resolveWideFadeAlpha(
  wideEdgeFade: boolean,
  x: number,
  halfSpan: number = 0,
  enterFadeSpan: number = 36,
): number | null {
  if (!wideEdgeFade) {
    return 1;
  }
  const alpha = computeWideEdgeFade(x, halfSpan, enterFadeSpan);
  return alpha <= WIDE_FADE_MIN_ALPHA ? null : alpha;
}

function computeTileStart(
  leftX: number,
  scrollPx: number,
  period: number,
): { offset: number; firstIndex: number; firstTileX: number } {
  const offset = ((scrollPx % period) + period) % period;
  const firstIndex = Math.floor((leftX + offset) / period);
  return {
    offset,
    firstIndex,
    firstTileX: firstIndex * period - offset,
  };
}

function wrapHorizontalScrollX(
  index: number,
  spacing: number,
  phaseOffset: number,
  scrollPx: number,
  leftX: number,
  wrapW: number,
  margin: number,
): number {
  const raw = index * spacing + phaseOffset - scrollPx - leftX;
  return (((raw % wrapW) + wrapW) % wrapW) + leftX - margin;
}

function drawTiledStrip(
  ctx: CanvasRenderingContext2D,
  strip: HTMLCanvasElement,
  scrollPx: number,
  topY: number,
  leftX: number,
  rightX: number,
): void {
  const { firstTileX } = computeTileStart(leftX, scrollPx, ROOFTOP_STRIP_WIDTH);
  for (let x = firstTileX; x < rightX; x += ROOFTOP_STRIP_WIDTH) {
    ctx.drawImage(strip, x, topY);
  }
}

function drawCrossfadedParallaxStrip(
  ctx: CanvasRenderingContext2D,
  cache: Partial<Record<SkyPhase, HTMLCanvasElement>>,
  builder: (phase: SkyPhase) => HTMLCanvasElement | null,
  palette: ResolvedPalette,
  scrollPx: number,
  topY: number,
  leftX: number,
  rightX: number,
): void {
  const fromStrip = getCachedStrip(cache, palette.fromPhase, builder);
  const toStrip = getCachedStrip(cache, palette.toPhase, builder);

  if (fromStrip) {
    drawTiledStrip(ctx, fromStrip, scrollPx, topY, leftX, rightX);
  }
  if (toStrip && palette.fromPhase !== palette.toPhase && palette.blendT > 0) {
    ctx.save();
    ctx.globalAlpha = palette.blendT;
    drawTiledStrip(ctx, toStrip, scrollPx, topY, leftX, rightX);
    ctx.restore();
  }
}

function drawStarField(
  ctx: CanvasRenderingContext2D,
  visualTimeSec: number,
  nightAmount: number,
  skyAccent: string,
  count: number,
  seedMultX: number,
  seedOffsetX: number,
  phaseOffset: number,
  leftX: number,
  rightX: number,
  resolveY: (index: number) => number,
): void {
  ctx.fillStyle = skyAccent;
  const startTileX = Math.floor(leftX / PLAYFIELD.width) * PLAYFIELD.width;
  for (let tileX = startTileX; tileX < rightX; tileX += PLAYFIELD.width) {
    for (let i = 0; i < count; i++) {
      const sx = tileX + ((i * seedMultX + seedOffsetX) % (PLAYFIELD.width - 40)) + 20;
      if (sx < leftX - 4 || sx > rightX + 4) {
        continue;
      }
      const sy = resolveY(i);
      const twinkle = 0.55 + 0.45 * Math.sin(visualTimeSec * 2.4 + i * 1.7 + phaseOffset);
      ctx.globalAlpha = nightAmount * twinkle * 0.85;
      const size = i % 4 === 0 ? 3 : 2;
      ctx.fillRect(sx - size * 0.5, sy - size * 0.5, size, size);
    }
  }
}

/**
 * Layer 1: Sky Phase gradient, celestial body/stars/clouds, and cached 3.5% paper-grain tile.
 */
export function drawSkyLayer(
  ctx: CanvasRenderingContext2D,
  palette: ResolvedPalette,
  caches: SpriteCaches,
  visualTimeSec: number,
  distancePx: number,
  topY: number = 0,
  bottomY: number = PLAYFIELD.height,
  leftX: number = 0,
  rightX: number = PLAYFIELD.width,
): void {
  const { safeLeftX, safeRightX, totalW } = resolveHorizontalSpan(leftX, rightX);
  const safeTopY = Math.min(0, topY);
  const safeBottomY = Math.max(PLAYFIELD.height, bottomY);
  const totalH = safeBottomY - safeTopY;

  const grad = ctx.createLinearGradient(0, 0, 0, PLAYFIELD.height);
  grad.addColorStop(0, palette.skyTop);
  grad.addColorStop(0.55, palette.skyMid);
  grad.addColorStop(1, palette.skyHorizon);
  ctx.fillStyle = grad;
  ctx.fillRect(safeLeftX, safeTopY, totalW, totalH);

  // Twinkling geometric stars as NEON_NIGHT deepens
  if (palette.nightAmount > 0.02) {
    ctx.save();
    drawStarField(
      ctx,
      visualTimeSec,
      palette.nightAmount,
      palette.skyAccent,
      24,
      197,
      43,
      0,
      safeLeftX,
      safeRightX,
      (i) => ((i * 89 + 29) % 240) + 18,
    );
    if (safeTopY < -16) {
      const bleedSpan = Math.max(1, Math.floor(-safeTopY - 24));
      const extraStars = Math.min(32, Math.max(8, Math.floor(bleedSpan / 18)));
      drawStarField(
        ctx,
        visualTimeSec,
        palette.nightAmount,
        palette.skyAccent,
        extraStars,
        233,
        67,
        0.7,
        safeLeftX,
        safeRightX,
        (i) => safeTopY + 14 + ((i * 131 + 19) % bleedSpan),
      );
    }
    ctx.restore();
  }

  // Celestial sun / moon disc
  const celestialX = 560;
  const celestialY = palette.phase === 'GOLDEN_SUNSET' ? 245 : 108;
  const celestialR = palette.nightAmount > 0.5 ? 28 : 34;

  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = palette.celestial;
  ctx.beginPath();
  ctx.arc(celestialX, celestialY, celestialR + 14, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.95;
  ctx.beginPath();
  ctx.arc(celestialX, celestialY, celestialR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Soft distant festival sky clouds
  ctx.save();
  ctx.fillStyle = palette.skyAccent;
  ctx.globalAlpha = 0.24 - palette.nightAmount * 0.12;
  const cloudScroll = distancePx * 0.05;
  const cloudWrapW = Math.ceil((totalW + 240) / 280) * 280;
  const cloudCount = Math.max(4, Math.round(cloudWrapW / 280));
  for (let i = 0; i < cloudCount; i++) {
    const cx = wrapHorizontalScrollX(i, 280, 90, cloudScroll, safeLeftX, cloudWrapW, 100);
    const cy = 78 + (i % 3) * 46;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 48, 15, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 22, cy + 4, 28, 12, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 24, cy + 5, 30, 11, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Cached 128x128 3.5% monochrome paper-grain tile
  if (caches.paperGrainPattern) {
    ctx.save();
    ctx.fillStyle = caches.paperGrainPattern;
    ctx.fillRect(safeLeftX, safeTopY, totalW, totalH);
    ctx.restore();
  }
}

/**
 * Layer 2: Far Rooftops (0.18x parallax) + tiny ambient background festival kites.
 */
export function drawFarRooftopsLayer(
  ctx: CanvasRenderingContext2D,
  palette: ResolvedPalette,
  caches: SpriteCaches,
  visualTimeSec: number,
  distancePx: number,
  leftX: number = 0,
  rightX: number = PLAYFIELD.width,
): void {
  const { safeLeftX, safeRightX, totalW } = resolveHorizontalSpan(leftX, rightX);

  // Tiny ambient background festival kites
  const ambientColors = ['#FFD22E', '#FF3355', '#38BDF8', '#F49342', '#FFF4B8'];
  ctx.save();
  ctx.globalAlpha = 0.45 - palette.nightAmount * 0.15;
  const kiteWrapW = Math.ceil((totalW + 120) / 215) * 215;
  const kiteCount = Math.max(5, Math.round(kiteWrapW / 215));
  for (let i = 0; i < kiteCount; i++) {
    const scroll = distancePx * 0.1;
    const kx = wrapHorizontalScrollX(i, 215, 140, scroll, safeLeftX, kiteWrapW, 60);
    const ky = 120 + (i % 3) * 58 + Math.sin(visualTimeSec * 1.6 + i * 1.4) * 7;
    ctx.save();
    ctx.translate(kx, ky);
    ctx.rotate(0.28 + Math.sin(visualTimeSec * 2 + i) * 0.08);
    ctx.fillStyle = ambientColors[i % ambientColors.length] ?? '#FFD22E';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(6, 0);
    ctx.lineTo(0, 8);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const farTopY = PHYSICS.rooftopsY - FAR_STRIP_HEIGHT + 36;
  drawCrossfadedParallaxStrip(
    ctx,
    caches.farRooftops,
    buildFarRooftopStrip,
    palette,
    distancePx * 0.18,
    farTopY,
    safeLeftX,
    safeRightX,
  );
}

/**
 * Layer 3: Mid Rooftops (0.45x parallax) with tanks, mumty huts, clotheslines & fluttering pennants.
 */
export function drawMidRooftopsLayer(
  ctx: CanvasRenderingContext2D,
  palette: ResolvedPalette,
  caches: SpriteCaches,
  visualTimeSec: number,
  distancePx: number,
  leftX: number = 0,
  rightX: number = PLAYFIELD.width,
): void {
  const { safeLeftX, safeRightX } = resolveHorizontalSpan(leftX, rightX);
  const midTopY = PHYSICS.rooftopsY - MID_STRIP_HEIGHT + 44;
  const scrollPx = distancePx * 0.45;
  drawCrossfadedParallaxStrip(
    ctx,
    caches.midRooftops,
    buildMidRooftopStrip,
    palette,
    scrollPx,
    midTopY,
    safeLeftX,
    safeRightX,
  );

  // Animated fluttering triangular pennants along the clothesline spans
  const { firstTileX } = computeTileStart(safeLeftX, scrollPx, ROOFTOP_STRIP_WIDTH);
  const pennantColors = ['#FFD22E', '#FF3355', '#1DA1F2', '#F9FAFB', '#F49342'];
  const spans = [
    { x0: 148, y0: midTopY + MID_STRIP_HEIGHT - 178, x1: 262, y1: midTopY + MID_STRIP_HEIGHT - 190 },
    { x0: 558, y0: midTopY + MID_STRIP_HEIGHT - 204, x1: 702, y1: midTopY + MID_STRIP_HEIGHT - 154 },
  ];

  for (let tileShift = firstTileX; tileShift < safeRightX; tileShift += ROOFTOP_STRIP_WIDTH) {
    for (let sIdx = 0; sIdx < spans.length; sIdx++) {
      const span = spans[sIdx]!;
      for (let i = 0; i < 6; i++) {
        const t = (i + 0.5) / 6;
        const px = span.x0 + (span.x1 - span.x0) * t + tileShift;
        if (px < safeLeftX - 16 || px > safeRightX + 16) {
          continue;
        }
        const sag = 4 * t * (1 - t) * 18;
        const py = span.y0 + (span.y1 - span.y0) * t + sag;
        const flutter = Math.sin(visualTimeSec * 7.5 + i * 1.1 + sIdx) * 3.5;

        ctx.fillStyle = pennantColors[(i + sIdx) % pennantColors.length] ?? '#FFD22E';
        ctx.beginPath();
        ctx.moveTo(px - 4, py);
        ctx.lineTo(px + 4, py);
        ctx.lineTo(px + flutter, py + 11);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

/**
 * Layer 4: Wind Ceiling streaks (y = 0..36), brightening near kiteX near the ceiling.
 */
export function drawWindCeilingLayer(
  ctx: CanvasRenderingContext2D,
  rig: RigState,
  palette: ResolvedPalette,
  distancePx: number,
  leftX: number = 0,
  rightX: number = PLAYFIELD.width,
): void {
  const { safeLeftX, safeRightX, totalW } = resolveHorizontalSpan(leftX, rightX);
  const nearWindCeiling = rig.kiteY <= PHYSICS.windCeilingY + 8;
  const windCeilingProximity = nearWindCeiling
    ? clamp(1 - (rig.kiteY - PHYSICS.windCeilingY) / 8, 0.35, 1)
    : 0;

  ctx.save();
  ctx.lineCap = 'round';
  const scroll = distancePx * 0.9;
  const streakCount = Math.max(10, Math.ceil((totalW + 120) / 118));
  const streakWrapW = streakCount * 118;

  for (let i = 0; i < streakCount; i++) {
    const len = 46 + (i % 3) * 26;
    const x = wrapHorizontalScrollX(i, 118, 30, scroll, safeLeftX, streakWrapW, 60);
    if (x + len < safeLeftX - 4 || x > safeRightX + 4) {
      continue;
    }
    const y = 6 + (i % 5) * 6.5;
    const distToKite = Math.abs(x + len * 0.5 - rig.kiteX);
    const localBoost =
      nearWindCeiling && distToKite < 160
        ? (1 - distToKite / 160) * 0.48 * windCeilingProximity
        : 0;

    ctx.strokeStyle = palette.skyAccent;
    ctx.globalAlpha = 0.16 + localBoost;
    ctx.lineWidth = nearWindCeiling ? 2.2 : 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.stroke();
  }
  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  const clampedAlpha = Number(clamp(alpha, 0, 1).toFixed(4));
  return `rgba(${r}, ${g}, ${b}, ${clampedAlpha})`;
}

function fillHorizontalWingHaze(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  topY: number,
  height: number,
  stops: ReadonlyArray<readonly [number, string]>,
): void {
  const grad = ctx.createLinearGradient(x0, 0, x1, 0);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x0, topY, x1 - x0, height);
}

/**
 * Soft phase-matched atmospheric mist gradients over wide-viewport side wings.
 */
export function drawWideWingHazeLayer(
  ctx: CanvasRenderingContext2D,
  palette: ResolvedPalette,
  leftX: number,
  rightX: number,
  topY: number,
  bottomY: number,
): void {
  const spanH = bottomY - topY;
  if (spanH <= 0) {
    return;
  }
  const hazeHex = lerpHexColor(palette.skyMid, '#0B1026', palette.nightAmount);
  const edgeAlpha = 0.36 + palette.nightAmount * 0.14;
  const outerColor = hexToRgba(hazeHex, edgeAlpha);
  const midColor = hexToRgba(hazeHex, edgeAlpha * 0.3);
  const innerColor = hexToRgba(hazeHex, 0);

  ctx.save();
  if (leftX < -0.5) {
    fillHorizontalWingHaze(ctx, leftX, 40, topY, spanH, [
      [0, outerColor],
      [0.65, midColor],
      [1, innerColor],
    ]);
  }
  if (rightX > PLAYFIELD.width + 0.5) {
    fillHorizontalWingHaze(ctx, PLAYFIELD.width - 40, rightX, topY, spanH, [
      [0, innerColor],
      [0.35, midColor],
      [1, outerColor],
    ]);
  }
  ctx.restore();
}

interface KiteStyle {
  size: number;
  leftColor: string;
  rightColor: string;
  sparColor: string;
  tailColorA: string;
  tailColorB: string;
  leadingEdgeColor?: string;
  spiky?: boolean;
  doubleTassel?: boolean;
  xSpar?: boolean;
  nightAmount: number;
}

function traceWingHalf(
  ctx: CanvasRenderingContext2D,
  sideSign: -1 | 1,
  wingX: number,
  wingY: number,
  size: number,
  spiky: boolean,
  topToBottom: boolean,
): void {
  const xTip = sideSign * wingX;
  if (topToBottom) {
    if (spiky) {
      ctx.lineTo(xTip * 0.58, -size * 0.56);
      ctx.lineTo(xTip, wingY);
      ctx.lineTo(xTip * 0.55, size * 0.42);
    } else {
      ctx.lineTo(xTip, wingY);
    }
    ctx.lineTo(0, size * 1.08);
  } else {
    if (spiky) {
      ctx.lineTo(xTip * 0.55, size * 0.42);
      ctx.lineTo(xTip, wingY);
      ctx.lineTo(xTip * 0.58, -size * 0.56);
    } else {
      ctx.lineTo(xTip, wingY);
    }
  }
}

function drawKiteGeometry(ctx: CanvasRenderingContext2D, style: KiteStyle): void {
  const s = style.size;
  const topY = -s;
  const bottomY = s * 1.08;
  const wingX = s * 0.96;
  const wingY = -s * 0.08;
  const spiky = Boolean(style.spiky);

  // Left and right asymmetric 2-tone paper facets
  ctx.beginPath();
  ctx.moveTo(0, topY);
  traceWingHalf(ctx, -1, wingX, wingY, s, spiky, true);
  ctx.closePath();
  ctx.fillStyle = style.leftColor;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, topY);
  traceWingHalf(ctx, 1, wingX, wingY, s, spiky, true);
  ctx.closePath();
  ctx.fillStyle = style.rightColor;
  ctx.fill();

  // Outer #181425 ink outline
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, topY);
  traceWingHalf(ctx, 1, wingX, wingY, s, spiky, true);
  traceWingHalf(ctx, -1, wingX, wingY, s, spiky, false);
  ctx.closePath();
  ctx.stroke();

  // Vertical tadda spine & curved kaman bow
  ctx.strokeStyle = style.sparColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, topY + 2);
  ctx.lineTo(0, bottomY - 2);
  ctx.moveTo(-wingX + 2, wingY);
  ctx.quadraticCurveTo(0, -s * 0.55, wingX - 2, wingY);
  ctx.stroke();

  if (style.xSpar) {
    ctx.beginPath();
    ctx.moveTo(-wingX * 0.52, -s * 0.42);
    ctx.lineTo(wingX * 0.52, s * 0.46);
    ctx.moveTo(wingX * 0.52, -s * 0.42);
    ctx.lineTo(-wingX * 0.52, s * 0.46);
    ctx.stroke();
  }

  // Luminous leading cutting edge (Player Kite)
  if (style.leadingEdgeColor) {
    ctx.strokeStyle = style.leadingEdgeColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, topY);
    ctx.lineTo(wingX, wingY);
    ctx.lineTo(0, bottomY);
    ctx.stroke();
  }

  // NEON_NIGHT 25% #FFFFFF rim highlight (preserves parent alpha such as Severed Kite 0.62)
  if (style.nightAmount > 0.02) {
    ctx.save();
    ctx.strokeStyle = '#FFFFFF';
    ctx.globalAlpha *= 0.25 * style.nightAmount;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-wingX + 2, wingY);
    ctx.lineTo(0, topY + 1);
    ctx.lineTo(wingX - 2, wingY);
    ctx.stroke();
    ctx.restore();
  }

  // Notched ponch tail(s)
  ctx.fillStyle = style.tailColorA;
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, bottomY - 1);
  ctx.lineTo(-6, bottomY + 10);
  ctx.lineTo(0, bottomY + 7);
  ctx.lineTo(6, bottomY + 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (style.doubleTassel) {
    ctx.fillStyle = style.tailColorB;
    ctx.beginPath();
    ctx.moveTo(-4, bottomY + 8);
    ctx.lineTo(-9, bottomY + 18);
    ctx.lineTo(-2, bottomY + 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(4, bottomY + 8);
    ctx.lineTo(9, bottomY + 18);
    ctx.lineTo(2, bottomY + 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * Layer 5: Severed Kites (0.62 alpha, tumble, 28 px whipping upper Manja) & 0.45 s fading lower Manja.
 */
export function drawSeveredKitesLayer(
  ctx: CanvasRenderingContext2D,
  rivalKites: readonly RivalKite[],
  nightAmount: number,
  wideEdgeFade: boolean = false,
): void {
  for (const kite of rivalKites) {
    if (kite.lifecycle !== 'SEVERED') {
      continue;
    }

    const edgeAlpha = resolveWideFadeAlpha(wideEdgeFade, kite.headX, 24);
    if (edgeAlpha === null) {
      continue;
    }

    // Dissolving lower snapped Manja (0.45 s fade)
    if (kite.snapPoint && kite.severedTime < 0.45) {
      const fade = clamp(1 - kite.severedTime / 0.45, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.85 * fade * edgeAlpha;
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(kite.snapPoint.x, kite.snapPoint.y);
      ctx.lineTo(kite.anchorX, PHYSICS.rooftopsY);
      ctx.stroke();

      ctx.strokeStyle = '#FFE047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(kite.snapPoint.x, kite.snapPoint.y);
      ctx.lineTo(kite.anchorX, PHYSICS.rooftopsY);
      ctx.stroke();
      ctx.restore();
    }

    // Severed Kite (0.62 alpha, +180°/s tumble, 28 px whipping upper Manja)
    ctx.save();
    ctx.globalAlpha = 0.62 * edgeAlpha;
    ctx.translate(kite.headX, kite.headY);
    ctx.rotate(kite.severedRotation);

    const whip = Math.sin(kite.severedTime * 18) * 8;
    ctx.strokeStyle = '#FFF4B8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.quadraticCurveTo(whip, 24, -whip * 0.6, 42);
    ctx.stroke();

    drawKiteGeometry(ctx, {
      size: 16,
      leftColor: '#FFD22E',
      rightColor: '#FFF4B8',
      sparColor: INK_COLOR,
      tailColorA: '#FFD22E',
      tailColorB: '#FFF4B8',
      doubleTassel: true,
      nightAmount,
    });
    ctx.restore();
  }
}

function drawManjaSegment(
  ctx: CanvasRenderingContext2D,
  kite: RivalKite,
  visualTimeSec: number,
  edgeAlpha: number = 1,
): void {
  const x0 = kite.headX;
  const y0 = kite.headY;
  const x1 = kite.anchorX;
  const y1 = PHYSICS.rooftopsY;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len <= 1) {
    return;
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  ctx.save();
  ctx.globalAlpha *= edgeAlpha;
  ctx.lineCap = 'round';

  if (kite.kind === 'HAZARD') {
    // Dark ink backing + barbed/dashed #FF3355 + angled teeth every 14 px
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    ctx.strokeStyle = '#FF3355';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);

    // Angled glass-shard barbs every 14 px
    ctx.strokeStyle = '#FF3355';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let side = 1;
    for (let d = 14; d < len - 8; d += 14) {
      const bx = x0 + ux * d;
      const by = y0 + uy * d;
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + nx * 4.5 * side - ux * 3, by + ny * 4.5 * side - uy * 3);
      side *= -1;
    }
    ctx.stroke();
  } else {
    // Target Manja: dark outer casing + solid #FFE047 + upward #FFFFFF shimmer beads
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 5.0;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    ctx.strokeStyle = '#FFE047';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Upward traveling #FFFFFF shimmer beads
    ctx.fillStyle = '#FFFFFF';
    const beadOffset = (visualTimeSec * 95) % 28;
    for (let d = len - beadOffset; d > 12; d -= 28) {
      const bx = x0 + ux * d;
      const by = y0 + uy * d;
      ctx.beginPath();
      ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawLaunchTelegraph(
  ctx: CanvasRenderingContext2D,
  kite: RivalKite,
  visualTimeSec: number,
  edgeAlpha: number = 1,
): void {
  if (kite.anchorX > PLAYFIELD.width + 12) {
    return;
  }
  const pulse = 0.55 + 0.45 * Math.sin(visualTimeSec * 16);
  const accent = kite.kind === 'HAZARD' ? '#FF3355' : '#FFD22E';
  const bodyColor = kite.kind === 'HAZARD' ? '#E62E4D' : '#FFD22E';
  const dirX = Math.sin(kite.manjaAngleRad);
  const dirY = -Math.cos(kite.manjaAngleRad);

  ctx.save();
  // 36 px dashed trace
  ctx.strokeStyle = accent;
  ctx.globalAlpha = (0.45 + pulse * 0.45) * edgeAlpha;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(kite.anchorX, PHYSICS.rooftopsY);
  ctx.lineTo(kite.anchorX + dirX * 36, PHYSICS.rooftopsY + dirY * 36);
  ctx.stroke();
  ctx.setLineDash([]);

  // Pulsing chevron above rooftop edge
  const chevY = PHYSICS.rooftopsY - 22 - pulse * 4;
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(kite.anchorX - 7, chevY + 6);
  ctx.lineTo(kite.anchorX, chevY);
  ctx.lineTo(kite.anchorX + 7, chevY + 6);
  ctx.stroke();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // 10 px peeking kite nose
  ctx.globalAlpha = edgeAlpha;
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(kite.anchorX, PHYSICS.rooftopsY - 10);
  ctx.lineTo(kite.anchorX + 7, PHYSICS.rooftopsY);
  ctx.lineTo(kite.anchorX - 7, PHYSICS.rooftopsY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/**
 * Layer 6: Active Rival Manjas & Parapet Launch Telegraphs.
 */
export function drawManjasAndTelegraphsLayer(
  ctx: CanvasRenderingContext2D,
  rivalKites: readonly RivalKite[],
  visualTimeSec: number,
  wideEdgeFade: boolean = false,
): void {
  for (const kite of rivalKites) {
    if (kite.lifecycle === 'TELEGRAPH') {
      const edgeAlpha = resolveWideFadeAlpha(wideEdgeFade, kite.anchorX, 0, 24);
      if (edgeAlpha !== null) {
        drawLaunchTelegraph(ctx, kite, visualTimeSec, edgeAlpha);
      }
    } else if (kite.lifecycle === 'ASCENDING' || kite.lifecycle === 'ALOFT') {
      const edgeAlpha = resolveWideFadeAlpha(wideEdgeFade, kite.headX, 24);
      if (edgeAlpha !== null) {
        drawManjaSegment(ctx, kite, visualTimeSec, edgeAlpha);
      }
    }
  }
}

function drawThunderCloud(
  ctx: CanvasRenderingContext2D,
  cloud: ThunderCloud,
  visualTimeSec: number,
  edgeAlpha: number = 1,
): void {
  const { x, y, halfLength, radius } = cloud;

  ctx.save();
  // 12% opacity diagonal rain streaks beneath cloud
  ctx.strokeStyle = '#CFE8FF';
  ctx.globalAlpha = 0.12 * edgeAlpha;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  const rainShift = (visualTimeSec * 110) % 24;
  for (let rx = x - 40; rx <= x + 40; rx += 13) {
    const ry0 = y + 18 + (rainShift % 12);
    ctx.moveTo(rx, ry0);
    ctx.lineTo(rx - 8, ry0 + 26);
  }
  ctx.stroke();
  ctx.globalAlpha = edgeAlpha;

  // Bold-outlined 104x48 Thunder Cloud puffs (#2E344B / #1C2033)
  ctx.fillStyle = '#2E344B';
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(x - halfLength, y + 2, radius * 0.88, Math.PI * 0.5, Math.PI * 1.5);
  ctx.arc(x - 10, y - 10, 22, Math.PI * 0.9, Math.PI * 1.9);
  ctx.arc(x + 14, y - 8, 20, Math.PI * 1.1, Math.PI * 0.1);
  ctx.arc(x + halfLength, y + 2, radius * 0.88, Math.PI * 1.5, Math.PI * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Lower cel-shadow belly
  ctx.fillStyle = '#1C2033';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x - halfLength - 10, y + 3, (halfLength + 10) * 2, 16, 8);
  } else {
    ctx.rect(x - halfLength - 10, y + 3, (halfLength + 10) * 2, 16);
  }
  ctx.fill();

  // ~1.1 s periodic jagged electric-amber arc
  const cycle = (visualTimeSec + cloud.id * 0.37) % 1.1;
  if (cycle < 0.22) {
    ctx.strokeStyle = cycle < 0.11 ? '#FFF4B8' : '#FFD166';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 24, y + 10);
    ctx.lineTo(x - 8, y + 18);
    ctx.lineTo(x + 2, y + 11);
    ctx.lineTo(x + 18, y + 20);
    ctx.lineTo(x + 28, y + 13);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Layer 7: Active Rival Kites & Thunder Clouds.
 */
export function drawRivalKitesAndCloudsLayer(
  ctx: CanvasRenderingContext2D,
  rivalKites: readonly RivalKite[],
  thunderClouds: readonly ThunderCloud[],
  visualTimeSec: number,
  nightAmount: number,
  wideEdgeFade: boolean = false,
): void {
  for (const kite of rivalKites) {
    if (kite.lifecycle !== 'ASCENDING' && kite.lifecycle !== 'ALOFT') {
      continue;
    }
    const edgeAlpha = resolveWideFadeAlpha(wideEdgeFade, kite.headX, 24);
    if (edgeAlpha === null) {
      continue;
    }
    ctx.save();
    ctx.globalAlpha *= edgeAlpha;
    ctx.translate(kite.headX, kite.headY);
    const tilt = kite.kind === 'HAZARD' ? -0.18 : 0.16;
    ctx.rotate(tilt);

    if (kite.kind === 'HAZARD') {
      drawKiteGeometry(ctx, {
        size: 16,
        leftColor: '#E62E4D',
        rightColor: '#9E1432',
        sparColor: INK_COLOR,
        tailColorA: '#9E1432',
        tailColorB: '#E62E4D',
        spiky: true,
        xSpar: true,
        nightAmount,
      });
    } else {
      drawKiteGeometry(ctx, {
        size: 16,
        leftColor: '#FFD22E',
        rightColor: '#FFF4B8',
        sparColor: INK_COLOR,
        tailColorA: '#FFD22E',
        tailColorB: '#FFF4B8',
        doubleTassel: true,
        nightAmount,
      });
    }
    ctx.restore();
  }

  for (const cloud of thunderClouds) {
    const edgeAlpha = resolveWideFadeAlpha(wideEdgeFade, cloud.x, 52, 48);
    if (edgeAlpha !== null) {
      drawThunderCloud(ctx, cloud, visualTimeSec, edgeAlpha);
    }
  }
}

export function resolveHogExpression(state: RunState): PygmyHogExpression {
  if (state.isGameOver) {
    return 'dizzy';
  }
  if (state.rig.slingMode === 'HIGH_TENSION' || state.rig.tension >= PHYSICS.highTensionThreshold) {
    return 'panicked';
  }
  if (state.rig.kiteVy < -110) {
    return 'tuck';
  }
  if (state.rig.kiteVy > 220 || state.scrollSpeed >= 360) {
    return 'wind-rush';
  }
  return 'cruise';
}

function drawPygmyHog(
  ctx: CanvasRenderingContext2D,
  rig: RigState,
  expression: PygmyHogExpression,
  nightAmount: number,
): void {
  ctx.save();
  ctx.translate(rig.hogX, rig.hogY);
  ctx.rotate(-rig.theta * 0.45);

  // Curly little tail
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-12, -2);
  ctx.quadraticCurveTo(-18, -8, -14, -12);
  ctx.stroke();

  // Stout rounded body (#5E3A2E base)
  ctx.fillStyle = '#5E3A2E';
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, 1, 13, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm upper highlight (#825544)
  ctx.fillStyle = '#825544';
  ctx.beginPath();
  ctx.ellipse(-1, -2.5, 9.5, 5.5, -0.1, Math.PI, 0);
  ctx.fill();

  // Belly/ear pink accent (#F2A4A8)
  ctx.fillStyle = '#F2A4A8';
  ctx.beginPath();
  ctx.ellipse(0, 7, 7, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#5E3A2E';
  ctx.beginPath();
  ctx.ellipse(-4, -9, 3.5, 5, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#F2A4A8';
  ctx.beginPath();
  ctx.ellipse(-4, -9, 1.8, 3, -0.4, 0, Math.PI * 2);
  ctx.fill();

  // Sky-blue #1DA1F2 harness around torso
  ctx.strokeStyle = '#1DA1F2';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 1, 11, -Math.PI * 0.68, Math.PI * 0.68);
  ctx.stroke();

  // Snout (#F2A4A8)
  ctx.fillStyle = '#F2A4A8';
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(11, 2, 4.5, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK_COLOR;
  ctx.fillRect(10.5, 0.5, 1.6, 2);
  ctx.fillRect(12.8, 1.2, 1.6, 2);

  // Aviator goggles (#E5B85B rim, #9BE7FF cyan lens)
  ctx.fillStyle = '#E5B85B';
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(4, -3.5, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#9BE7FF';
  ctx.beginPath();
  ctx.arc(4, -3.5, 3.1, 0, Math.PI * 2);
  ctx.fill();

  // 5 telemetry expressions
  ctx.strokeStyle = INK_COLOR;
  ctx.fillStyle = INK_COLOR;
  ctx.lineWidth = 1.4;
  if (expression === 'dizzy') {
    ctx.beginPath();
    ctx.moveTo(2.4, -5.1);
    ctx.lineTo(5.6, -1.9);
    ctx.moveTo(5.6, -5.1);
    ctx.lineTo(2.4, -1.9);
    ctx.stroke();
  } else if (expression === 'panicked') {
    ctx.beginPath();
    ctx.arc(4.2, -3.5, 1.4, 0, Math.PI * 2);
    ctx.fill();
    // "O" mouth
    ctx.beginPath();
    ctx.arc(8, 5.5, 2, 0, Math.PI * 2);
    ctx.stroke();
    // Sweat drop
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.moveTo(-2, -14);
    ctx.lineTo(0.5, -10);
    ctx.arc(-2, -10, 2.5, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  } else if (expression === 'tuck') {
    ctx.fillRect(3.2, -4.2, 2.2, 1.8);
    ctx.beginPath();
    ctx.moveTo(1.5, -7.2);
    ctx.lineTo(6.8, -5.8);
    ctx.stroke();
  } else if (expression === 'wind-rush') {
    ctx.beginPath();
    ctx.moveTo(2.2, -3.5);
    ctx.lineTo(5.8, -4.5);
    ctx.moveTo(2.2, -3.5);
    ctx.lineTo(5.8, -2.5);
    ctx.stroke();
  } else {
    // cruise
    ctx.beginPath();
    ctx.arc(4, -3, 1.6, Math.PI, 0);
    ctx.stroke();
  }

  // NEON_NIGHT 25% #FFFFFF rim highlight
  if (nightAmount > 0.02) {
    ctx.save();
    ctx.strokeStyle = '#FFFFFF';
    ctx.globalAlpha *= 0.25 * nightAmount;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 1, 12.5, Math.PI * 1.1, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Layer 8: Player Rig (Curved Bézier Sling -> Pygmy Hog -> Player Kite).
 */
export function drawPlayerRigLayer(
  ctx: CanvasRenderingContext2D,
  state: RunState,
  visualTimeSec: number,
  nightAmount: number,
): void {
  const { rig } = state;

  // 1. Curved quadratic Bézier Sling
  let ctrlX = rig.slingCtrlX;
  let ctrlY = rig.slingCtrlY;
  if (rig.slingMode === 'HIGH_TENSION') {
    const dx = rig.hogX - rig.kiteX;
    const dy = rig.hogY - rig.kiteY;
    const len = Math.max(1, Math.hypot(dx, dy));
    const vib = Math.sin(visualTimeSec * 85) * 1.5;
    ctrlX += (-dy / len) * vib;
    ctrlY += (dx / len) * vib;
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK_COLOR;
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(rig.kiteX, rig.kiteY);
  ctx.quadraticCurveTo(ctrlX, ctrlY, rig.hogX, rig.hogY);
  ctx.stroke();

  if (rig.slingMode === 'HIGH_TENSION') {
    ctx.strokeStyle = '#FFD166';
    ctx.lineWidth = 2.8;
  } else if (rig.slingMode === 'TAUT') {
    ctx.strokeStyle = '#DDF7FF';
    ctx.lineWidth = 2.4;
  } else {
    ctx.strokeStyle = '#F3F4F6';
    ctx.lineWidth = 2.2;
  }
  ctx.stroke();

  if (rig.snapFlash > 0.01) {
    ctx.globalAlpha = clamp(rig.snapFlash, 0, 1);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4.5;
    ctx.stroke();
  }
  ctx.restore();

  // 2. Pygmy Hog
  drawPygmyHog(ctx, rig, resolveHogExpression(state), nightAmount);

  // 3. Player Kite (pitched to atan2(kiteVy, scrollSpeed))
  const pitch = clamp(Math.atan2(rig.kiteVy, Math.max(1, state.scrollSpeed)) * 0.55, -0.55, 0.55);
  ctx.save();
  ctx.translate(rig.kiteX, rig.kiteY);
  ctx.rotate(pitch + 0.35);

  // Twin #38BDF8 / #F9FAFB ribbon tails streaming behind
  const waveA = Math.sin(visualTimeSec * 14) * 5;
  const waveB = Math.cos(visualTimeSec * 13) * 5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-4, 15);
  ctx.quadraticCurveTo(-14, 24 + waveA, -28, 30 - waveA);
  ctx.stroke();

  ctx.strokeStyle = '#F9FAFB';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(3, 15);
  ctx.quadraticCurveTo(-8, 28 + waveB, -24, 36 - waveB);
  ctx.stroke();

  drawKiteGeometry(ctx, {
    size: 16,
    leftColor: '#1DA1F2',
    rightColor: '#F9FAFB',
    sparColor: INK_COLOR,
    tailColorA: '#38BDF8',
    tailColorB: '#F9FAFB',
    leadingEdgeColor: '#D8F8FF',
    nightAmount,
  });
  ctx.restore();
}

const PHASE_WINDOW_GLOW: Readonly<Record<SkyPhase, number>> = {
  MORNING: 0,
  AFTERNOON: 0,
  GOLDEN_SUNSET: 0.42,
  NEON_NIGHT: 0.85,
};

/**
 * Layer 9: Foreground lethal Rooftops parapet (1.0x scroll, exact lethal edge at y = 480).
 */
export function drawLethalRooftopsLayer(
  ctx: CanvasRenderingContext2D,
  palette: ResolvedPalette,
  distancePx: number,
  bottomY: number = PLAYFIELD.height,
  leftX: number = 0,
  rightX: number = PLAYFIELD.width,
): void {
  const { safeLeftX, safeRightX, totalW } = resolveHorizontalSpan(leftX, rightX);
  const y = PHYSICS.rooftopsY;
  const safeBottomY = Math.max(PLAYFIELD.height, bottomY);
  const h = safeBottomY - y;

  // Main masonry wall
  ctx.fillStyle = palette.lethalRooftops;
  ctx.fillRect(safeLeftX, y, totalW, h);

  // Parapet coping cap aligned strictly to lethal y = 480
  ctx.fillStyle = palette.lethalRooftopsCap;
  ctx.fillRect(safeLeftX, y, totalW, 9);

  // Crisp 2.5 px ink top border
  ctx.fillStyle = INK_COLOR;
  ctx.fillRect(safeLeftX, y, totalW, 2.5);

  // Scrolling parapet mortar joints & lower recessed architectural panels
  const tile = 64;
  const { firstTileX: startTileX } = computeTileStart(safeLeftX, distancePx, tile);
  ctx.fillStyle = INK_COLOR;
  for (let x = startTileX; x < safeRightX + tile; x += tile) {
    ctx.fillRect(x, y + 2, 2, 7);
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.fillRect(x + 10, y + 18, 44, 28);
    ctx.restore();
  }

  // Lower bleed: continuous scrolling rooftop façade columns & dusk/night windows
  if (safeBottomY > PLAYFIELD.height) {
    const facadeTopY = PLAYFIELD.height;
    const facadeH = safeBottomY - facadeTopY;
    const bayWidth = 192;
    const { firstIndex: firstBayK, firstTileX: startBx } = computeTileStart(
      safeLeftX,
      distancePx,
      bayWidth,
    );

    const fromWindowGlow = PHASE_WINDOW_GLOW[palette.fromPhase];
    const toWindowGlow = PHASE_WINDOW_GLOW[palette.toPhase];
    const windowGlow =
      palette.fromPhase === palette.toPhase
        ? fromWindowGlow
        : fromWindowGlow + (toWindowGlow - fromWindowGlow) * palette.blendT;

    ctx.save();
    ctx.fillStyle = INK_COLOR;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(safeLeftX, facadeTopY - 2, totalW, 3);
    for (let ledgeY = facadeTopY + 176; ledgeY < safeBottomY; ledgeY += 176) {
      ctx.fillRect(safeLeftX, ledgeY, totalW, 3);
    }
    ctx.restore();

    let bayIndex = Math.floor(distancePx / bayWidth) + firstBayK;
    for (let bx = startBx; bx < safeRightX + bayWidth; bx += bayWidth) {
      ctx.save();
      ctx.fillStyle = INK_COLOR;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(bx, facadeTopY, 3, facadeH);
      ctx.globalAlpha = 0.14;
      ctx.fillRect(bx + 3, facadeTopY, 12, facadeH);
      ctx.fillRect(bx + bayWidth - 15, facadeTopY, 12, facadeH);
      ctx.restore();

      const rowPitch = 88;
      const colOffsets = [34, 84, 134];
      let rowIdx = 0;
      for (let wy = facadeTopY + 28; wy < safeBottomY - 12; wy += rowPitch) {
        for (let c = 0; c < colOffsets.length; c++) {
          const wx = bx + colOffsets[c]!;
          ctx.save();
          ctx.fillStyle = INK_COLOR;
          ctx.globalAlpha = 0.34;
          ctx.fillRect(wx, wy, 24, 34);

          const litSeed = (((bayIndex + c * 3 + rowIdx * 5) % 5) + 5) % 5;
          if (windowGlow > 0.02 && litSeed !== 0) {
            ctx.fillStyle = litSeed % 2 === 0 ? '#FFC857' : '#F49342';
            ctx.globalAlpha = windowGlow * 0.55;
            ctx.fillRect(wx + 3, wy + 3, 18, 26);
          }

          ctx.fillStyle = palette.lethalRooftopsCap;
          ctx.globalAlpha = 0.22;
          ctx.fillRect(wx - 2, wy + 34, 28, 3);
          ctx.restore();
        }
        rowIdx += 1;
      }
      bayIndex += 1;
    }
  }
}

/**
 * Layer 10: Pooled particles (<= 80) + floating "KAI PO CHE!" / "<N>x MULTI-SLICE!" callouts.
 */
export function drawParticlesAndCalloutsLayer(
  ctx: CanvasRenderingContext2D,
  particles: readonly Particle[],
  callouts: readonly FloatingCallout[],
): void {
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i]!;
    if (!p.active) {
      continue;
    }
    const alpha = clamp(1 - p.age / p.life, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    ctx.fillStyle = p.color;

    if (p.kind === 'confetti') {
      ctx.fillRect(-p.size * 0.6, -p.size * 0.35, p.size * 1.2, p.size * 0.7);
    } else if (p.kind === 'shard') {
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.lineTo(p.size * 0.7, p.size * 0.6);
      ctx.lineTo(-p.size * 0.7, p.size * 0.3);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  for (let i = 0; i < callouts.length; i++) {
    const c = callouts[i]!;
    if (!c.active) {
      continue;
    }
    const progress = c.age / c.life;
    const alpha = progress < 0.7 ? 1 : clamp(1 - (progress - 0.7) / 0.3, 0, 1);
    const popScale = c.scale * (c.age < 0.1 ? 0.85 + (c.age / 0.1) * 0.25 : 1.0);
    const fontPx = Math.round(22 * popScale);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${fontPx}px "Bricolage Grotesque", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Solid +2, +2 px drop-offset
    ctx.fillStyle = INK_COLOR;
    ctx.fillText(c.text, c.x + 2, c.y + 2);

    // 3 px #181425 stroke + vibrant fill
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeText(c.text, c.x, c.y);

    ctx.fillStyle = c.color;
    ctx.fillText(c.text, c.x, c.y);
    ctx.restore();
  }
}
