import { PLAYFIELD } from '../core/constants';

export type LayoutMode = 'wide' | 'exact' | 'tall';

export interface ViewportLayout {
  mode: LayoutMode;
  canvasCssW: number;
  canvasCssH: number;
  scale: number; // logical px -> CSS px scale: Math.min(vw / 720, vh / 540)
  offsetX: number; // CSS px X offset of logical (0, 0)
  offsetY: number; // CSS px Y offset of logical (0, 0)
  playCssW: number; // CSS px width of 720 logical playfield
  playCssH: number; // CSS px height of 540 logical playfield
  leftBleedWorld: number; // logical world units visible left of x = 0
  rightBleedWorld: number; // logical world units visible right of x = 720
  topBleedWorld: number; // logical world units visible above y = 0
  bottomBleedWorld: number; // logical world units visible below y = 540
  sideWingCssPx: number; // Math.min(offsetX, canvasCssW - (offsetX + playCssW))
  topBleedCssPx: number; // offsetY
  bottomBleedCssPx: number; // Math.max(0, canvasCssH - (offsetY + playCssH))
}

const TALL_TOP_BLEED_SHARE = 0.3;

/**
 * Computes responsive full-bleed 4:3 (720x540) viewport layout metrics across
 * wide (> 4:3), exact (4:3), and tall (< 4:3) viewports.
 */
export function computeViewportLayout(viewportW: number, viewportH: number): ViewportLayout {
  const vw = Number.isFinite(viewportW) ? Math.max(1, viewportW) : 1;
  const vh = Number.isFinite(viewportH) ? Math.max(1, viewportH) : 1;

  const canvasCssW = Math.max(1, Math.floor(vw));
  const canvasCssH = Math.max(1, Math.floor(vh));
  const scale = Math.min(canvasCssW / PLAYFIELD.width, canvasCssH / PLAYFIELD.height);
  const playCssW = PLAYFIELD.width * scale;
  const playCssH = PLAYFIELD.height * scale;

  const extraW = Math.max(0, canvasCssW - playCssW);
  const extraH = Math.max(0, canvasCssH - playCssH);
  const mode: LayoutMode = extraW > 1 ? 'wide' : extraH > 1 ? 'tall' : 'exact';

  const offsetX = Math.round(extraW * 0.5);
  const offsetY = extraH > 1 ? Math.round(extraH * TALL_TOP_BLEED_SHARE) : 0;

  const leftBleedWorld = offsetX / scale;
  const rightBleedWorld = Math.max(0, (canvasCssW - (offsetX + playCssW)) / scale);
  const topBleedWorld = offsetY / scale;
  const bottomBleedWorld = Math.max(0, (canvasCssH - (offsetY + playCssH)) / scale);
  const sideWingCssPx = Math.max(0, Math.min(offsetX, canvasCssW - (offsetX + playCssW)));
  const topBleedCssPx = offsetY;
  const bottomBleedCssPx = Math.max(0, canvasCssH - (offsetY + playCssH));

  return {
    mode,
    canvasCssW,
    canvasCssH,
    scale,
    offsetX,
    offsetY,
    playCssW,
    playCssH,
    leftBleedWorld,
    rightBleedWorld,
    topBleedWorld,
    bottomBleedWorld,
    sideWingCssPx,
    topBleedCssPx,
    bottomBleedCssPx,
  };
}
