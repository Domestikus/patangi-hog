---
status: accepted
date: 2026-12-15
supersedes: ADR-0004
---

# Universal 4:3 (720×540) Full-Bleed Playable Viewport with Aspect-Adaptive Framing

We will replace the `16:9` (`960 × 540`) playfield with a single canonical **`4:3` (`720 × 540`, `kiteX = 165`)** playable area surrounded by 100% full-bleed procedural sky and scrolling Rooftops across every screen aspect ratio (`wide > 4:3`, `exact ≈ 4:3`, `tall < 4:3`). Active gameplay entities (`Rival Kite`, `Manja`, `Thunder Cloud`, `Rig`) clip strictly to `[0, 720]` with subtle Neo-Patang vertical bamboo-ink framing rails on wide viewports, guaranteeing identical `555` px lookahead, physics, and leaderboard fairness across ultrawide/16:9 booths, tablets, square windows, and tall portrait phones—while switching DOM overlays and Layer 11 Canvas HUD to height- and wing-aware responsive rules that eliminate all overlap artifacts.

## Considered Options

- **Option A — Canonical `4:3` (`720 × 540`, `kiteX = 165`) + universal full-bleed procedural surround (Chosen):** Preserves 100% of ADR-0003 vertical physics (`height = 540`, `rooftopsY = 480`, `slingLength = 84`, `tapVelocity = 355`), eliminates the overly wide `16:9` dead air, enlarges mobile sprites by `+33%` vs. `960 × 540`, retains safe `1.07–2.13` s horizontal lookahead through `520` px/s Overdrive (longer than `0.45–0.78` s Launch Telegraphs), removes all black letterbox/pillarbox bars on every device, and keeps desktop vs. mobile lookahead 100% identical via `[0, 720]` gameplay clipping.
- **Option B — `4:5` (`432 × 540`, `kiteX = 108`) (Rejected):** Cuts lookahead to `324` px (`0.81` s at `400` px/s, `0.62` s at `520` px/s—shorter than rooftop Launch Telegraph + ascent) and shrinks desktop booth presence to 45% of screen width.
- **Option C — Taller `4:5` (`540 × 675`) (Rejected):** Still compresses Overdrive lookahead to `0.78` s and invalidates all locked ADR-0003 vertical physics and passability constants.

## Consequences

- **Vertical physics untouched:** All ADR-0003 constants (`height = 540`, `windCeilingY = 30`, `rooftopsY = 480`, `slingLength = 84`, hitboxes) remain unchanged; only `PLAYFIELD.width` (`960 → 720`), `PLAYFIELD.kiteX` (`240 → 165`), and relative `attract.ts` scan bounds adjust.
- **Universal full-bleed rendering:** `src/render/sprites.ts` and `src/render/renderer.ts` extend sky, paper grain, parallax Far/Mid Rooftops, and Foreground Rooftops horizontally (`[leftX, rightX]`) and vertically (`[topY, bottomY]`), while clipping active obstacles strictly to `[0, 720]` and drawing subtle vertical lane rails when `leftBleedWorld > 0 || rightBleedWorld > 0`.
- **Overlap-proof UI contract:** `.kiosk-screen[hidden]` enforces `display: none !important` (preventing tall/portrait flex rules from leaving `ATTRACT` / leaderboard visible during `PLAYING`), and CSS layout variables (`--play-left`, `--play-top`, `--play-width`, `--play-height`, `--side-wing`, `--top-bleed`, `--bottom-bleed`) drive non-overlapping overlay and HUD bands across all aspect ratios.
