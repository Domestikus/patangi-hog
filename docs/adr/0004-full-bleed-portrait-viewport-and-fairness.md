---
status: superseded by ADR-0005
date: 2026-12-14
---

# Full-Bleed Portrait Viewport with Uncropped 960×540 Lookahead and Responsive Mobile UI

We will support portrait mobile screens (`viewport aspect < 1`) by expanding the canvas to `100% × 100dvh` with procedural full-bleed sky above (`~35%` of extra vertical space) and extended layered Rooftops façades below (`~65%` of extra vertical space) while preserving the entire `960 × 540` logical flight lane width uncropped, paired with viewport-scaled upper-bleed Canvas HUD and unscaled responsive vertical DOM overlays. Landscape viewports (`aspect >= 1`) preserve the exact `16:9` booth kiosk stage while widening tap capture to the full viewport.

## Considered Options

- **Option B — Full-bleed responsive canvas with uncropped `960 × 540` lookahead (Chosen):** Guarantees 100% identical physics, obstacle sightlines (`720` px lookahead), passability invariants, and leaderboard fairness between desktop/booth kiosks and portrait phones, eliminates black letterbox bars with thematic sky/rooftop bleed, keeps the lower `~65%` rooftop bleed as an unobstructed thumb tap zone, and avoids off-screen Launch Telegraph workarounds.
- **Option C — Hybrid cropped portrait camera (`x ∈ [110, 750]`) (Rejected):** Makes sprites ~50% larger on narrow phones, but cuts horizontal lookahead from `720` px to `510` px (`~1.0s` at overdrive speeds) and pushes rooftop Launch Telegraphs (`anchorX = 960`) off-screen, requiring synthetic edge-pin indicators and creating a harder game on phones than on desktop.
- **Option A — Narrow portrait-specific physics/speed scale (Rejected):** Breaks shared-core determinism and splits desktop vs. mobile balance/leaderboard fairness.

## Consequences

- **Zero changes to `src/core/`:** All simulation math, spawn bounds, and passability invariants remain strictly `960 × 540` viewport-agnostic.
- **Portrait readability contract:** Because scaling `960` px to a `~390` px phone width shrinks `960 × 540` DOM overlays if naively CSS-scaled, portrait mode (`aspect < 1`) switches `.kiosk-overlays` to unscaled responsive vertical CSS layouts (`>= 44` px touch targets, safe-area inset padding) and draws the Layer 11 In-Run HUD (`Score`, `BEST`, **Slice Streak**, **Sky Phase** banner) at crisp viewport-scaled size inside the upper sky bleed.
- **Procedural bleed continuity:** `src/render/sprites.ts` and `src/render/renderer.ts` must paint sky gradients, paper grain, and foreground building façades seamlessly into the vertical bleed regions (`y < 0` and `y > 540`) without breaking the exact lethal **Rooftops** parapet edge at `y = 480`.
