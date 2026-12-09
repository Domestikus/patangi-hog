---
status: accepted
date: 2026-12-09
---

# Polar Pendulum with Unilateral Elastic Sling Slack/Tension, Dual-Radius Player Kite, and Bézier Sling Forgiveness

We will simulate the Rig at a deterministic fixed timestep (`dt = 1/60` s) inside a `960 × 540` logical playfield using semi-implicit Euler integration for Player Kite vertical flight paired with a constrained polar pendulum `(theta, r)` for the Pygmy Hog—combining an angle-clamped (`[0°, 76°]`) damped swing with unilateral elastic Sling tension (`slingLength = 84` px, max stretch `+8` px, min slack `60%` / `50.4` px), a curved 4-segment inner Bézier Sling hitbox (`t ∈ [0.20, 0.80]`), and a dual-radius Player Kite envelope (`13` px lethal vs. `21` px Target Manja Slice). Playtesting in `prototype/physics-sandbox.html` confirmed this model delivers crisp arcade dive-and-tuck control with tactile slack/snap feedback while remaining trivial to unit-test headlessly.

## Considered Options

- **Constrained polar `(theta, r)` with unilateral tension vs. rigid 1-DOF rod vs. multi-link Verlet chain (Chosen: Constrained polar with unilateral tension):** A pure rigid rod kept motion clean but felt slightly stiff on dives and rapid taps; a full Verlet chain introduced stretch jitter and unpredictable rebound whips. Adding a bounded radial coordinate `r ∈ [0.60·L, L + 8]` with unilateral pull-only spring-damper tension (`slingStiffness = 420`, `slingRadialDamping = 26`, `ζ_r ≈ 0.63`) and dive-coupled slack (`diveSlackCoupling = 0.55`, `yankTransfer = 0.28`) creates an authentic "tight kite line" snap without ever letting the Pygmy Hog loop overhead or lose predictability.
- **Dual-radius Player Kite (`13` px lethal / `21` px Slice) vs. unified Player Kite hitbox (Chosen: Dual-radius):** A single radius forced an uncomfortable compromise—either making Hazard Kite avoidance feel punishingly bloated or making Target Manja Slicing feel pixel-fussy during fast swoops. Separating the lethal core (`13` px) from the cutting edge (`21` px) makes Slicing generous while keeping Hazard evasion honest.
- **4-segment inner quadratic Bézier Sling hitbox (`t ∈ [0.20, 0.80]`) vs. straight-line or full-length Sling hitbox (Chosen: 4-segment inner Bézier):** Once the Sling bows visibly during slack dives, a straight chord hitbox would diverge from the rendered curve, while checking the entire `[0, 1]` span triggered unfair-feeling snags where the Sling meets the Player Kite and Pygmy Hog circles. Sampling 4 segments strictly across `t ∈ [0.20, 0.80]` matches the slack curve visually while protecting `20%` at each junction.

## Consequences

- **Headless portability:** `SPEC.md` and the pure TypeScript simulation core must implement the exact fixed-timestep (`1/60` s) equations and locked JSON constants recorded in [Playtest Kite + Pygmy Hog lift and pendulum swing physics](https://github.com/Domestikus/patangi-hog/issues/5) verbatim, with zero frame-rate-dependent drift.
- **Deterministic obstacle clearance math:** Level spawning and difficulty pacing can rely directly on the locked flight envelope (`450` px vertical lane between `windCeilingY = 30` and `rooftopsY = 480`, `260` px/s base scroll speed, `~56.3` px single-tap climb apex, `~17.1°` neutral cruise trail at rest length `84` px, `r ∈ [50.4, 92.0]` px radial envelope, and `~63.7` px vertical hog tuck at `76°` rest length).
- **Audio & visual juice hooks built in:** The pure simulation exposes normalized `tension ∈ [0, 1]`, `slingMode` (`SLACK` / `TAUT` / `HIGH TENSION`), `snapFlash`, and `(slingCtrlX, slingCtrlY)` so rendering and Web Audio adapters can drive Sling bow, tension glow/vibration, and taut snap cues with zero physics duplication.
- **No future "simplification" of asymmetric radii, unilateral tension, or angle clamp:** Implementation agents and future contributors must preserve the `[0°, 76°]` angular clamp, unilateral pull-only tension (`tensionAcc <= 0`), 4-segment Bézier Sling inner hitbox, and separate `kiteHitboxRadius` vs. `kiteSliceRadius` checks as deliberate game-feel decisions.
