---
status: accepted
date: 2026-12-09
updated: 2026-12-14
---

# Polar Pendulum with Unilateral Elastic Sling Slack/Tension, Dual-Radius Player Kite, and Bézier Sling Forgiveness

We will simulate the Rig at a deterministic fixed timestep (`dt = 1/60` s) inside a `960 × 540` logical playfield using semi-implicit Euler integration for Player Kite vertical flight paired with a constrained polar pendulum `(theta, r)` for the Pygmy Hog—combining an angle-clamped (`[0°, 85°]`) damped swing with unilateral elastic Sling tension (`slingLength = 84` px, max stretch `+8` px, min slack `60%` / `50.4` px), a curved 4-segment inner Bézier Sling hitbox (`t ∈ [0.20, 0.80]`), and a dual-radius Player Kite envelope (`13` px lethal vs. `21` px Target Manja Slice). Initial playtesting in `prototype/physics-sandbox.html` validated the elastic slack/tension model, and full-build playtesting (Issue #18) raised `maxTrailAngleDeg` from `76°` to `85°` (with `tapSwingKick: 4.8 → 5.6` and `climbTrailFactor: 5.5 → 6.5`) so climbing arcs tuck the Pygmy Hog nearly horizontal with the Player Kite without ever inverting overhead.

## Considered Options

- **Constrained polar `(theta, r)` with unilateral tension vs. rigid 1-DOF rod vs. multi-link Verlet chain (Chosen: Constrained polar with unilateral tension):** A pure rigid rod kept motion clean but felt slightly stiff on dives and rapid taps; a full Verlet chain introduced stretch jitter and unpredictable rebound whips. Adding a bounded radial coordinate `r ∈ [0.60·L, L + 8]` with unilateral pull-only spring-damper tension (`slingStiffness = 420`, `slingRadialDamping = 26`, `ζ_r ≈ 0.63`) and dive-coupled slack (`diveSlackCoupling = 0.55`, `yankTransfer = 0.28`) creates an authentic "tight kite line" snap without ever letting the Pygmy Hog loop overhead or lose predictability.
- **Near-horizontal `85°` clamp vs. original `76°` clamp vs. `90°` clamp (Chosen: `85°`):** At `76°`, the Pygmy Hog still hung `~20.3` px below the Player Kite at peak climb; a hard `90°` clamp risked visual flatness or numerical inversion. Capping at `85°` brings the Pygmy Hog within `~7.3` px of horizontal (`~76.7` px vertical tuck vs. hanging straight down) while strictly preserving `hogY > kiteY`.
- **Dual-radius Player Kite (`13` px lethal / `21` px Slice) vs. unified Player Kite hitbox (Chosen: Dual-radius):** Separating the lethal core (`13` px) from the cutting edge (`21` px) makes Slicing generous while keeping Hazard evasion honest.
- **4-segment inner quadratic Bézier Sling hitbox (`t ∈ [0.20, 0.80]`) vs. straight-line or full-length Sling hitbox (Chosen: 4-segment inner Bézier):** Sampling 4 segments strictly across `t ∈ [0.20, 0.80]` matches the slack curve visually while protecting `20%` at each junction.

## Consequences

- **Headless portability:** `SPEC.md` and `src/core/` implement the exact fixed-timestep (`1/60` s) equations with `maxTrailAngleDeg = 85`, `tapSwingKick = 5.6`, and `climbTrailFactor = 6.5` verbatim.
- **Deterministic obstacle clearance math:** Level spawning relies on the locked `450` px flight lane (`windCeilingY = 30` to `rooftopsY = 480`), `~56.3` px single-tap climb apex, `~17.1°` neutral cruise trail, `r ∈ [50.4, 92.0]` px radial envelope, and `~76.7` px max vertical hog tuck at `85°` (`hogY = kiteY + 7.3` px at rest length).
- **Audio & visual juice hooks built in:** The pure simulation exposes normalized `tension ∈ [0, 1]`, `slingMode`, `snapFlash`, and `(slingCtrlX, slingCtrlY)` with zero physics duplication.
- **No future "simplification" of asymmetric radii, unilateral tension, or angle clamp:** Future contributors must preserve the `[0°, 85°]` angular clamp, unilateral pull-only tension (`tensionAcc <= 0`), 4-segment Bézier Sling inner hitbox, and separate `kiteHitboxRadius` vs. `kiteSliceRadius` checks as deliberate game-feel decisions.
