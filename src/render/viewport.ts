import { PLAYFIELD } from '../core/constants';

export type LayoutMode = 'landscape' | 'portrait';

export interface ViewportLayout {
  mode: LayoutMode;
  canvasCssW: number;
  canvasCssH: number;
  scale: number; // logical px -> CSS px scale
  offsetX: number; // CSS px X offset of logical (0, 0)
  offsetY: number; // CSS px Y offset of logical (0, 0)
  topBleedWorld: number; // logical world units visible above y = 0
  bottomBleedWorld: number; // logical world units visible below y = 540
}

const PORTRAIT_TOP_BLEED_SHARE = 0.35;

/**
 * Computes responsive landscape (16:9 fitted) or full-bleed portrait viewport
 * layout metrics while preserving the uncropped 960 px logical playfield width.
 */
export function computeViewportLayout(viewportW: number, viewportH: number): ViewportLayout {
  const vw = Number.isFinite(viewportW) ? Math.max(1, viewportW) : 1;
  const vh = Number.isFinite(viewportH) ? Math.max(1, viewportH) : 1;

  if (vw >= vh) {
    const scale = Math.min(vw / PLAYFIELD.width, vh / PLAYFIELD.height);
    const canvasCssW = Math.max(1, Math.floor(PLAYFIELD.width * scale));
    const canvasCssH = Math.max(1, Math.floor(PLAYFIELD.height * scale));
    return {
      mode: 'landscape',
      canvasCssW,
      canvasCssH,
      scale,
      offsetX: 0,
      offsetY: 0,
      topBleedWorld: 0,
      bottomBleedWorld: 0,
    };
  }

  const canvasCssW = Math.max(1, Math.floor(vw));
  const canvasCssH = Math.max(1, Math.floor(vh));
  const scale = canvasCssW / PLAYFIELD.width;
  const extraH = Math.max(0, canvasCssH - PLAYFIELD.height * scale);
  const offsetY = Math.round(extraH * PORTRAIT_TOP_BLEED_SHARE);
  const topBleedWorld = offsetY / scale;
  const bottomBleedWorld = Math.max(
    0,
    (canvasCssH - (offsetY + PLAYFIELD.height * scale)) / scale,
  );

  return {
    mode: 'portrait',
    canvasCssW,
    canvasCssH,
    scale,
    offsetX: 0,
    offsetY,
    topBleedWorld,
    bottomBleedWorld,
  };
}
