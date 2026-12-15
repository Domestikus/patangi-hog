# Patang — Pygmy Hog Sky Runner — Implementation Specification

Single-source-of-truth engineering specification for **Patang — Pygmy Hog Sky Runner** (Cloud9 × JetBrains *Sky's The Limit 2026* — Category 3: Event Mini Game).

All code identifiers, UI copy, tests, and comments MUST follow canonical vocabulary in `GLOSSARY.md` (`Rig`, `Player Kite`, `Pygmy Hog`, `Sling`, `Rival Kite`, `Hazard Kite`, `Target Kite`, `Severed Kite`, `Manja`, `Hazard Manja`, `Target Manja`, `Launch Telegraph`, `Sky Hazard`, `Thunder Cloud`, `Sky Phase`, `Wind Ceiling`, `Rooftops`, `Slice`, `Multi-Slice`, `Slice Streak`, `Run`). Architectural boundaries and verification gates are governed by `docs/ARCHITECTURE_AND_WORKFLOW.md` and `docs/adr/0001..0003`.

---

## 1. Playfield, Fixed Timestep & Locked Physics Constants (`src/core/constants.ts`)

- **Logical Playfield:** `720 × 540` (`4:3`) coordinate space (`x = 0` left, `y = 0` top).
- **Fixed Simulation Step:** `FIXED_DT = 1 / 60` s (`MAX_FRAME_DT = 0.05` s, `MAX_STEPS_PER_FRAME = 3`).
- **Opening Rig Pose (`t = 0`):** `kiteX = 165`, `kiteY = 225`, `kiteVy = 0`, `theta = degToRad(17.1)`, `thetaVel = 0`, `r = 84`, `rVel = 0`, `tension = 0`, `slingMode = 'TAUT'`, `snapFlash = 0`.
  - When a player launches from `ATTRACT` or `GAME_OVER` into `PLAYING`, the initiating tap is passed as `flapPressed: true` on frame 0 so the Rig climbs immediately into the `1.1` s clear launch runway.

```ts
export const PLAYFIELD = {
  width: 720,
  height: 540,
  fixedDt: 1 / 60,
  maxFrameDt: 0.05,
  maxStepsPerFrame: 3,
  kiteX: 165,
  initialKiteY: 225,
  initialThetaDeg: 17.1,
} as const;

export const PHYSICS = {
  tapVelocity: 355,
  gravity: 1120,
  maxFallSpeed: 540,
  scrollSpeed: 260,
  slingLength: 84,
  pendulumGravity: 1150,
  angularDamping: 6.2,
  windDragTorque: 4.2,
  tapSwingKick: 5.6,
  climbTrailFactor: 6.5,
  maxTrailAngleDeg: 85,
  kiteHitboxRadius: 13,
  kiteSliceRadius: 21,
  hogHitboxRadius: 13,
  rivalHitboxRadius: 16,
  slingForgivenessRatio: 0.2,
  manjaThickness: 3,
  windCeilingY: 30,
  rooftopsY: 480,
  slackTensionEnabled: true,
  slingStiffness: 420,
  slingRadialDamping: 26,
  maxSlingStretch: 8,
  minSlackRatio: 0.6,
  yankTransfer: 0.28,
  diveSlackCoupling: 0.55,
  slackAirDrag: 4,
  maxRadialVel: 650,
  tensionNormDivisor: 4500,
  highTensionThreshold: 0.62,
  slackEpsilon: 0.5,
  snapFlashDecayRate: 5,
export const SKY_PHASE_THRESHOLDS = {
  MORNING: 0,
  AFTERNOON: 15,
  GOLDEN_SUNSET: 35,
  NEON_NIGHT: 60,
} as const;

export const OVERDRIVE = {
  startSec: 100,
  timeConstantSec: 90,
  baseSpeed: 450,
  maxSpeed: 520,
  minGap: [0.64, 0.88] as const,
  minTelegraphSec: 0.45,
  minAscentSec: 0.40,
  minCloudCadence: [4.2, 6.4] as const,
} as const;

---

## 2. Canonical Domain Types (`src/core/types.ts`)

```ts
export type SkyPhase = 'MORNING' | 'AFTERNOON' | 'GOLDEN_SUNSET' | 'NEON_NIGHT';
export type SlingMode = 'SLACK' | 'TAUT' | 'HIGH_TENSION';
export type RivalKiteKind = 'HAZARD' | 'TARGET';
export type RivalKiteLifecycle = 'TELEGRAPH' | 'ASCENDING' | 'ALOFT' | 'SEVERED';
export type GameOverCause = 'rooftops' | 'thunder_cloud' | 'rival_kite' | 'sling_snap';

export type ArchetypeId =
  | 'single-hazard'
  | 'single-target'
  | 'double-target-swoop'
  | 'hazard-target-weave'
  | 'split-altitude-pair'
  | 'high-low-gate'
  | 'hazard-staircase'
  | 'rooftop-ambush'
  | 'target-feint-weave'
  | 'cloud-dive-swoop'
  | 'target-sandwich'
  | 'triple-slice-cascade'
  | 'twin-rooftop-stagger';

export type ArchetypeFamily = 'SOLO' | 'PAIR_WEAVE' | 'ROOFTOP' | 'MULTI_CHAIN';

export interface Vec2 {
  x: number;
  y: number;
}

export interface InputFrame {
  flapPressed: boolean;
}

export interface RigState {
  kiteX: number;
  kiteY: number;
  kiteVy: number;
  kiteAy: number;
  theta: number;          // radians; 0 = straight down, positive = trailing left/up
  thetaVel: number;
  r: number;              // current Sling length [50.4, 92.0]
  rVel: number;
  tension: number;        // normalized [0, 1]
  slingMode: SlingMode;
  snapFlash: number;      // [0, 1] visual flash on SLACK -> TAUT snap
  hogX: number;
  hogY: number;
  slingCtrlX: number;
  slingCtrlY: number;
}

export interface RivalKite {
  id: number;
  kind: RivalKiteKind;
  lifecycle: RivalKiteLifecycle;
  headX: number;
  headY: number;
  baseY: number;          // target aloft Y (used for fixed anchorOffsetX & bobbing center)
  anchorX: number;        // rooftop anchor X (scrolls left at scrollSpeed * driftSpeedFactor)
  anchorOffsetX: number;  // (rooftopsY - baseY) * tan(manjaAngleRad)
  manjaAngleRad: number;  // [11°, 27°] in radians
  bobPhase: number;       // [0, 2π)
  bobAmplitude: number;   // [6, 22] px
  bobFrequency: number;   // [0.42, 0.92] Hz
  driftSpeedFactor: number; // [0.92, 1.10] (1.0 on rooftop launchers)
  telegraphRemaining: number;
  telegraphDuration: number;
  ascentElapsed: number;
  ascentDuration: number;
  severedTime: number;
  severedRotation: number;
  severedVx: number;
  severedVy: number;
  snapPoint: Vec2 | null; // point where Target Manja was sliced (for lower-string fade)
}

export interface ThunderCloud {
  id: number;
  x: number;              // capsule center X
  y: number;              // capsule center Y ∈ [66, 92]
  halfLength: number;     // 28
  radius: number;         // 24 (total 104 × 48 px)
}

export interface ScoreState {
  distancePoints: number;
  slicePoints: number;
  multiSliceBonusPoints: number;
  totalScore: number;     // Math.floor(distancePoints) + slicePoints + multiSliceBonusPoints
  slices: number;
  streakCount: number;
  bestStreak: number;
  streakTimer: number;    // 0..6.0 s
  swoopCount: number;
  swoopTimer: number;     // 0..0.65 s
}

export interface SpawnerState {
  openingSpawned: boolean;
  openingDelaySec: number | null;
  nextFormationTimer: number;
  nextCloudTimer: number;
  lastCorridorCenterY: number;
  lastFormationX: number;
  recentArchetypes: [ArchetypeId | null, ArchetypeId | null];
  lastFamily: ArchetypeFamily | null;
  flurryRemaining: number;
  nextEntityId: number;
}

export type RunEvent =
  | { type: 'TAP'; kiteY: number }
  | { type: 'SLING_SNAP'; tension: number }
  | {
      type: 'SLICE';
      kiteId: number;
      x: number;
      y: number;
      streakCount: number;
      multiplier: number;
      pointsAwarded: number;
    }
  | { type: 'MULTI_SLICE'; swoopCount: number; bonusPoints: number; x: number; y: number }
  | { type: 'LAUNCH_TELEGRAPH'; kiteId: number; kind: RivalKiteKind; anchorX: number }
  | { type: 'SKY_PHASE_CHANGE'; phase: SkyPhase }
  | { type: 'GAME_OVER'; cause: GameOverCause; x: number; y: number; finalScore: number };

export interface RunState {
  seed: number;
  rngState: number;
  runTimeSec: number;
  distancePx: number;
  scrollSpeed: number;
  skyPhase: SkyPhase;
  rig: RigState;
  rivalKites: RivalKite[];
  thunderClouds: ThunderCloud[];
  score: ScoreState;
  spawner: SpawnerState;
  isGameOver: boolean;
  gameOverCause: GameOverCause | null;
  gameOverPoint: Vec2 | null;
}

export interface StepResult {
  state: RunState;
  events: RunEvent[];
}
```

---

## 3. Rig Physics Integrator (`src/core/rig.ts`)

Exact ADR-0003 fixed-timestep (`dt = 1/60` s) equations. Must execute in this exact order on every `stepRig(rig, flapPressed, dt)`:

1. **Discrete Tap Impulse (when `flapPressed === true`):**
   - `prevKiteVy = rig.kiteVy`
   - `kiteVy = -PHYSICS.tapVelocity` (`-355`)
   - `thetaVel += PHYSICS.tapSwingKick` (`+5.6`)
   - `tapDeltaVy = kiteVy - prevKiteVy`
   - If `PHYSICS.slackTensionEnabled`: `rVel = clamp(rVel + (-tapDeltaVy) * Math.cos(theta) * PHYSICS.yankTransfer, -650, 650)`
   - Emit `{ type: 'TAP', kiteY: rig.kiteY }`.
2. **Player Kite Vertical Integration (semi-implicit Euler):**
   - `vyBeforeStep = kiteVy`
   - `kiteVy = Math.min(kiteVy + PHYSICS.gravity * dt, PHYSICS.maxFallSpeed)`
   - `kiteY += kiteVy * dt`
   - **Soft Wind Ceiling clamp (non-lethal):** if `kiteY < PHYSICS.windCeilingY`, set `kiteY = PHYSICS.windCeilingY` and `kiteVy = Math.max(0, kiteVy)`.
   - `kiteAy = (kiteVy - vyBeforeStep) / dt`
3. **Pygmy Hog Angular Pendulum (`theta ∈ [0, degToRad(85)]`):**
   - `climbRatio = kiteVy < 0 ? (-kiteVy / PHYSICS.tapVelocity) : 0`
   - `effL = Math.max(20, PHYSICS.slackTensionEnabled ? r : PHYSICS.slingLength)`
   - `slackTorqueScale = (PHYSICS.slackTensionEnabled && r < PHYSICS.slingLength - 0.5) ? 0.55 : 1.0`
   - `alpha = -slackTorqueScale * (PHYSICS.pendulumGravity / effL) * Math.sin(theta) + (PHYSICS.windDragTorque + PHYSICS.climbTrailFactor * climbRatio) * Math.cos(theta) - PHYSICS.angularDamping * thetaVel`
   - `thetaVel += alpha * dt`
   - `theta += thetaVel * dt`
   - Clamp `theta` to `[0, maxTrailAngleRad]`; if `theta === 0 && thetaVel < 0` or `theta === maxTrailAngleRad && thetaVel > 0`, set `thetaVel = 0`.
4. **Unilateral Sling Slack & Elastic Tension (`slackTensionEnabled === true`):**
   - `wasSlack = r < PHYSICS.slingLength - PHYSICS.slackEpsilon`
   - `gEff = PHYSICS.pendulumGravity - kiteAy * PHYSICS.diveSlackCoupling`
   - `centrifugal = r * thetaVel * thetaVel`
   - `rAcc = gEff * Math.cos(theta) + centrifugal`
   - **If `r >= PHYSICS.slingLength` (Taut / Stretched):**
     - `stretch = r - PHYSICS.slingLength`
     - `springDamperAcc = -PHYSICS.slingStiffness * stretch - PHYSICS.slingRadialDamping * rVel`
     - `tensionAcc = Math.min(0, springDamperAcc)` *(unilateral: pulls only, never pushes)*
     - `rAcc += tensionAcc`
     - `tension = clamp(-tensionAcc / 4500, 0, 1)`
     - `slingMode = tension > 0.62 ? 'HIGH_TENSION' : 'TAUT'`
   - **Else (Slack):**
     - `rAcc += -PHYSICS.slackAirDrag * rVel`
     - `tension = 0`
     - `slingMode = 'SLACK'`
   - Radial integration & clamping:
     - `rVel += rAcc * dt`
     - `r += rVel * dt`
     - `minR = PHYSICS.slingLength * PHYSICS.minSlackRatio` (`50.4`), `maxR = PHYSICS.slingLength + PHYSICS.maxSlingStretch` (`92.0`).
     - If `r <= minR`: `r = minR`; if `rVel < 0` then `rVel = 0`.
     - If `r >= maxR`: `r = maxR`; if `rVel > 0` then `rVel = 0`; `tension = 1`; `slingMode = 'HIGH_TENSION'`.
   - **Snap transition:**
     - `snappedNow = wasSlack && r >= PHYSICS.slingLength`
     - `snapFlash = snappedNow ? 1.0 : Math.max(0, snapFlash - dt * 5)`
     - If `snappedNow`, emit `{ type: 'SLING_SNAP', tension }`.
5. **Derived Pygmy Hog Position & Curved Sling Bézier Geometry:**
   - `hogX = kiteX - r * Math.sin(theta)`
   - `hogY = kiteY + r * Math.cos(theta)`
   - `mx = (kiteX + hogX) * 0.5`, `my = (kiteY + hogY) * 0.5`
   - If `PHYSICS.slackTensionEnabled && r < PHYSICS.slingLength`:
     - `sag = Math.sqrt(Math.max(0, PHYSICS.slingLength * PHYSICS.slingLength - r * r)) * 0.52`
     - `slingCtrlX = mx - sag * 0.35`, `slingCtrlY = my + sag * 0.94`
   - Else: `slingCtrlX = mx`, `slingCtrlY = my`.

---

## 4. Collision Matrix & Geometry (`src/core/collision.ts`)

### 4.1 Complete Interaction Matrix

| Rig Part | Hazard Kite (body) | Hazard Manja | Target Kite (intact body) | Target Manja | Severed Kite & slack Manja | Thunder Cloud | Rooftops |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Player Kite** | Lethal (`r=13`) | Lethal (`r=13`) | Lethal (`r=13`) | **Slice** (`r=21`) | Safe | Lethal (`r=13`) | Lethal (`r=13`) |
| **Pygmy Hog** | Lethal (`r=13`) | Lethal (`r=13`) | Lethal (`r=13`) | Safe | Safe | Lethal (`r=13`) | Lethal (`r=13`) |
| **Sling** (4-seg inner Bézier) | Lethal (`sling_snap`) | Lethal (`sling_snap`) | Lethal (`sling_snap`) | Safe | Safe | Lethal (`sling_snap`) | Lethal *(unreachable first)* |

### 4.2 Geometry Primitives & Same-Frame Priority

- **Collidable predicate:** A `RivalKite` is collidable iff `lifecycle === 'ALOFT'` OR (`lifecycle === 'ASCENDING' && headY < PHYSICS.rooftopsY - 12`). `'TELEGRAPH'` and `'SEVERED'` are non-collidable.
- **Curved Sling Polyline:** Sample 5 points along quadratic Bézier `B(t) = (1-t)^2 * P0 + 2(1-t)t * P1 + t^2 * P2` (`P0 = kite`, `P1 = slingCtrl`, `P2 = hog`) at `t ∈ [0.20, 0.35, 0.50, 0.65, 0.80]`, producing 4 segments (`slingForgivenessRatio = 0.20` protects 20% at each junction).
- **Manja Segment:** `(headX, headY) → (anchorX, rooftopsY)` with capsule half-width `manjaHalfWidth = PHYSICS.manjaThickness * 0.5` (`1.5` px).
- **Thunder Cloud Capsule:** Segment `(x - 28, y) → (x + 28, y)` with radius `24` px.
- **Phase A (Evaluate First — Target Manja Slices):** For every collidable `Target Kite`, check point-to-segment distance from `(kiteX, kiteY)` to its Target Manja `<= PHYSICS.kiteSliceRadius + 1.5` (`22.5` px). Every matching kite converts immediately to `'SEVERED'` on the same frame before lethal checks run (enabling generous clutch swoops and Multi-Slices).
- **Phase B (Evaluate Second — Lethal Priority Order):**
  1. `'rooftops'`: `kiteY + 13 >= 480 || hogY + 13 >= 480`
  2. `'thunder_cloud'`: Player Kite (`r = 13`) or Pygmy Hog (`r = 13`) within `13 + 24 = 37` px of any Thunder Cloud segment.
  3. `'rival_kite'`: Player Kite (`r = 13`) or Pygmy Hog (`r = 13`) within `13 + 16 = 29` px of any collidable Rival Kite body (Hazard or intact Target) OR within `13 + 1.5 = 14.5` px of any collidable Hazard Manja segment.
  4. `'sling_snap'`: Any of the 4 Sling polyline segments within `16` px of any collidable Rival Kite body, within `1.5` px of any collidable Hazard Manja segment (segment-to-segment distance), or within `24` px of any Thunder Cloud capsule segment.

---

## 5. Sky Phase Escalation, Spawner Grammar & Scoring (`src/core/spawner.ts`, `src/core/scoring.ts`)

### 5.1 Deterministic PRNG (`src/core/rng.ts`)

- Seeded `mulberry32` pure functional PRNG: `nextRandom(rngState: number): { value: number; nextState: number }` returning `value ∈ [0, 1)`. Zero `Math.random()` anywhere in `src/core/`.

### 5.2 Time-Driven Sky Phases & Endless Overdrive

| Sky Phase | `runTimeSec` | `scrollSpeed` (linear ramp) | Inter-Formation Gap (s) | Launch Telegraph / Ascent (s) | Independent Thunder Cloud Cadence (s) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `MORNING` | `[0, 15)` | `260 → 295` | `[1.12, 1.44]` | None (`< 8` s) / `0.78` / `0.56` (`>= 8` s) | None |
| `AFTERNOON` | `[15, 35)` | `295 → 345` | `[0.98, 1.30]` | `0.66` / `0.50` | `[8.5, 12.0]` |
| `GOLDEN_SUNSET` | `[35, 60)` | `345 → 400` | `[0.84, 1.12]` | `0.58` / `0.46` | `[6.2, 9.0]` |
| `NEON_NIGHT` | `[60, 100)` | `400 → 450` | `[0.74, 0.98]` | `0.50` / `0.44` | `[5.0, 7.6]` |

- **Endless Overdrive (`runTimeSec >= 100`, inside `NEON_NIGHT`):** `overdrive = 1 - Math.exp(-(runTimeSec - 100) / 90)` smoothly interpolates:
  - `scrollSpeed = 450 + 70 * overdrive` (asymptotic ceiling `520` px/s)
  - Inter-formation gap from `[0.74, 0.98]` s toward `[0.64, 0.88]` s
  - Launch Telegraph / Ascent from `0.50 / 0.44` s toward floor `0.45 / 0.40` s
  - Thunder Cloud cadence from `[5.0, 7.6]` s toward `[4.2, 6.4]` s

### 5.3 Rival Kite Kinematics, Kinetic Personality & Four Hard Passability Invariants

- **Spawn Anchors:** `SPAWN_X = PLAYFIELD.width + 24` (`744`), `CLOUD_SPAWN_X = PLAYFIELD.width + 52` (`772`).
- **Aloft Bob & Kinetic Personality:** `headY = baseY + Math.sin(2 * Math.PI * kite.bobFrequency * runTimeSec + bobPhase) * kite.bobAmplitude`, `anchorX -= scrollSpeed * kite.driftSpeedFactor * dt`, `headX = anchorX + anchorOffsetX` where `anchorOffsetX = (rooftopsY - baseY) * Math.tan(manjaAngleRad)`. Per-kite kinetic parameters are sampled deterministically: `bobAmplitude ∈ [6, 22]` px, `bobFrequency ∈ [0.42, 0.92]` Hz, `manjaAngleRad ∈ [degToRad(11), degToRad(27)]`, and per-formation `driftSpeedFactor ∈ [0.92, 1.10]` (`1.0` for any formation containing a rooftop launcher).
- **Hard Zero-Overtake Clamp:** Before committing a formation with `driftSpeedFactor > 1`, inspect all active non-`SEVERED` `rivalKites` with `headX > 0`. If the new formation's entry kite (`entryX`) would close within `< 120` px of an active kite `k` (`k.headX < entryX`) before `k` reaches `x = 0` (`timeToZero = k.headX / (scrollSpeed * k.driftSpeedFactor)`), clamp `driftSpeedFactor = Math.min(driftSpeedFactor, k.driftSpeedFactor + Math.max(0, (entryX - k.headX - 120)) / Math.max(1, scrollSpeed * timeToZero))`, floored at `0.92`.
- **Rooftop Launch (`TELEGRAPH` → `ASCENDING` → `ALOFT`):**
  - Gentle late-Morning rooftop launch unlocks for `runTimeSec >= 8` s (`telegraphDuration: 0.78`, `ascentDuration: 0.56`, lone launcher `60% TARGET / 40% HAZARD`).
  - Lone launchers spawn at `anchorX = PLAYFIELD.width` (`720`), `headX = anchorX`, `headY = rooftopsY`, emitting `LAUNCH_TELEGRAPH`. Staggered launchers spawn at `anchorX = PLAYFIELD.width + blueprint.offsetX` with `telegraphRemaining = telegraphDuration + blueprint.offsetX / Math.max(1, scrollSpeed)` (and render parapet markers once `anchorX <= PLAYFIELD.width + 12`). Rooftop launchers use `driftSpeedFactor = 1.0`.
  - During `TELEGRAPH`: `anchorX -= scrollSpeed * dt`, `headX = anchorX`, `headY = rooftopsY`, `telegraphRemaining -= dt`. When `<= 0`, transition to `ASCENDING`.
  - During `ASCENDING`: `anchorX -= scrollSpeed * dt`, `ascentElapsed += dt`, `p = clamp(ascentElapsed / ascentDuration, 0, 1)`, `eased = 1 - Math.pow(1 - p, 3)`, `headY = rooftopsY + (baseY - rooftopsY) * eased`, `headX = anchorX + (rooftopsY - headY) * Math.tan(manjaAngleRad)`. When `p >= 1`, transition to `ALOFT` with `bobPhase = -2 * Math.PI * kite.bobFrequency * runTimeSec` (continuous zero-jump entry into sinusoidal bob).
- **Severed Kite:** On Slice, set `lifecycle = 'SEVERED'`, `severedTime = 0`, `severedRotation = 0`, `severedVx = 55`, `severedVy = -95`, `snapPoint = closestPointOnManja`. Each step: `severedTime += dt`, `headX += severedVx * dt`, `headY += severedVy * dt`, `severedRotation += Math.PI * dt` (`+180°/s`), `anchorX -= scrollSpeed * dt`. Cull when `headY < -120 || headX > PLAYFIELD.width + 160 || severedTime > 2.5`.
- **Four Hard Passability Invariants (enforced prior to emission with dynamic `bobAmplitude` padding):**
  Let `extraBob = Math.max(0, bobAmplitude - 12)`.
  1. **Over-Hazard clearance:** Hazard Kite `baseY ∈ [210 + extraBob, 370 - extraBob]`.
  2. **Under-Target Slice corridor:** Target Kite `baseY ∈ [120 + extraBob, 275 - extraBob]`.
  3. **Consecutive vertical transition cap:** Between consecutive formations separated by `dt = Math.max(0.25, (spawnX - lastFormationX) / scrollSpeed)`, clamp the new formation's safe corridor center delta to `<= 0.70 * (200 * dt)` upward and `<= 0.70 * Math.min(0.5 * PHYSICS.gravity * dt * dt, PHYSICS.maxFallSpeed * dt)` downward (shifting `baseY` while remaining inside padded Invariants #1 and #2).
  4. **Thunder Cloud non-trap rule:** Within `±140` px horizontally of any active Thunder Cloud center `x`, overlapping Hazard Kites enforce `baseY ∈ [305 + extraBob, 370 - extraBob]` (`baseY >= 305 + extraBob`) and overlapping Target Kites enforce `baseY ∈ [175 + extraBob, 260 - extraBob]`. Conversely, when `nextCloudTimer <= 0`, if spawning a Thunder Cloud at `x = CLOUD_SPAWN_X` (`772`) would violate this against any active Rival Kite within `±140` px, defer `nextCloudTimer = 0.35` s and re-check.

### 5.4 Opening Beat, 13 Parametric Archetypes, Anti-Repetition & Flurry-Breather Pacing

- **Seeded Opening Beat:** On the first tick when `openingDelaySec === null`, roll `openingDelaySec ∈ [0.85, 1.25]` s from `rngState`. At `runTimeSec >= openingDelaySec`, spawn from a 4-option equal-weight (25% each) fair opening pool (zero Thunder Clouds / rooftop launches, all Passability Invariants enforced) and schedule `nextFormationTimer = formationSpanSec + randomRange(1.25, 1.55)`:
  1. Solo `Target Kite` (`baseY ∈ [150, 235]`)
  2. Gentle `double-target-swoop` (ascending or descending pair)
  3. Low `Hazard Kite` (`[295, 355]`) → high `Target Kite` (`[145, 215]`)
  4. High `Target Kite` (`[145, 215]`) → low `Hazard Kite` (`[295, 355]`)
- **Archetype Families (`ArchetypeFamily`):**
  - `'SOLO'`: `single-hazard`, `single-target`
  - `'PAIR_WEAVE'`: `double-target-swoop`, `hazard-target-weave`, `split-altitude-pair`, `high-low-gate`, `hazard-staircase`, `cloud-dive-swoop`
  - `'ROOFTOP'`: `rooftop-ambush`, `twin-rooftop-stagger`
  - `'MULTI_CHAIN'`: `target-feint-weave`, `target-sandwich`, `triple-slice-cascade`
- **13 Parametric Archetypes:**
  1. `single-hazard`: 1 Hazard Kite (`baseY ∈ [210, 370]`).
  2. `single-target`: 1 Target Kite (`baseY ∈ [120, 275]`).
  3. `double-target-swoop`: 2 Target Kites spaced `scrollSpeed * [0.30, 0.45]`, ascending / level / descending pair (`baseY ∈ [130, 250]`).
  4. `hazard-target-weave`: Low Hazard (`baseY ∈ [285, 355]`) + high Target (`baseY ∈ [130, 220]`) spaced `scrollSpeed * [0.68, 0.82]`, 50/50 order (`Hazard → Target` or `Target → Hazard`).
  5. `split-altitude-pair` (`MORNING+`): Staggered high Target (`[125, 185]`) + low Hazard (`[295, 365]`), spaced `scrollSpeed * [0.22, 0.34]`, 50/50 order (safe climb over Hazard vs. greedy dive under Target).
  6. `high-low-gate` (`MORNING+`): High Target (`[120, 155]`) + low Hazard (`[325, 370]`) staggered `scrollSpeed * [0.10, 0.18]` in 50/50 order (tight slalom gate; guaranteed `>= 150` px vertical corridor between bodies).
  7. `hazard-staircase`: 2 Hazard Kites spaced `scrollSpeed * [0.72, 0.86]`, stepping `Δy ∈ [-80, -55]` or `[+55, +95]`, clamped to `[210, 370]`.
  8. `rooftop-ambush`: Rooftop launcher (`baseY ∈ [230, 330]`). Late Morning (`runTimeSec >= 8` s): lone launcher (`60% Target / 40% Hazard`). Afternoon: lone launcher (`60% Hazard / 40% Target`). Golden Sunset & Neon Night: 50% lone launcher (`60% Hazard / 40% Target`) or 50% paired aloft Target (`baseY ∈ [145, 220]`) + delayed launching Hazard behind it (`baseY ∈ [250, 330]`).
  9. `target-feint-weave` (`AFTERNOON+`): Target (`[135, 205]`) → Low Hazard (`[295, 355]`) → Target (`[135, 210]`), legs spaced `scrollSpeed * [0.58, 0.72]` each.
  10. `cloud-dive-swoop` (`AFTERNOON+`): Descending 2× Target swoop (`baseY1 ∈ [175, 205]`, `baseY2 = clamp(baseY1 + [32, 48], 205, 255)`, spacing `scrollSpeed * [0.32, 0.44]`) safe even beneath Thunder Clouds.
  11. `target-sandwich`: Hazard (`[265, 330]`) → Target (`[195, 250]`) → Hazard (`[265, 330]`), asymmetric legs spaced `scrollSpeed * [0.64, 0.80]` each.
  12. `triple-slice-cascade`: 3 Target Kites spaced `[120, 135]` px apart, randomly picking descending (`+35..50` px steps), ascending (`-35..-50` px steps), or shallow V-arch (`+35..48`, then `-35..-48`), all clamped to `[120, 275]`.
  13. `twin-rooftop-stagger` (`GOLDEN_SUNSET` / `NEON_NIGHT`): 2 staggered rooftop launchers spaced `scrollSpeed * [0.55, 0.70]` apart (1 Hazard `[230, 325]` + 1 Target `[180, 260]` in random order).
- **Per-Phase Archetype Weights (sum = 100):**

| Archetype | `MORNING` | `AFTERNOON` | `GOLDEN_SUNSET` | `NEON_NIGHT` |
| :--- | :---: | :---: | :---: | :---: |
| `single-hazard` | 10 | 8 | 5 | 4 |
| `single-target` | 10 | 8 | 5 | 4 |
| `double-target-swoop` | 16 | 10 | 8 | 7 |
| `hazard-target-weave` | 18 | 12 | 9 | 9 |
| `split-altitude-pair` | 16 | 11 | 9 | 9 |
| `high-low-gate` | 14 | 11 | 9 | 9 |
| `hazard-staircase` | 10 | 10 | 9 | 10 |
| `rooftop-ambush` | 6 *(0 if `t < 8` s)* | 10 | 9 | 9 |
| `target-feint-weave` | 0 | 10 | 9 | 10 |
| `cloud-dive-swoop` | 0 | 10 | 8 | 8 |
| `target-sandwich` | 0 | 0 | 8 | 9 |
| `triple-slice-cascade` | 0 | 0 | 6 | 6 |
| `twin-rooftop-stagger` | 0 | 0 | 6 | 6 |

- **2-Step Anti-Repetition Cooldown & Family Penalty:** `recentArchetypes[0]` (immediately previous) receives `0×` weight; `recentArchetypes[1]` receives `0.35×` weight; `ARCHETYPE_FAMILY[id] === lastFamily` receives `0.45×` weight.
- **Flurry-Breather Pacing:** When `flurryRemaining > 0`, multiply sampled inter-formation gap by `0.78` and decrement `flurryRemaining`; when `flurryRemaining === 0`, roll `25%` chance to start a 2-formation flurry (`flurryRemaining = 1`, next gap `0.78×`) or `25%` chance for a breather (`1.25×` gap), else `1.0×`.

### 5.5 Scoring, Slice Streak & Multi-Slice (`src/core/scoring.ts`)

- **Distance:** `distancePoints += (scrollSpeed * dt) / 26`.
- **Slice & Slice Streak (`1×–5×`, `6.0` s window):** On each Slice: `slices += 1`, `streakCount += 1`, `bestStreak = Math.max(bestStreak, streakCount)`, `multiplier = Math.min(5, streakCount)`, `pointsAwarded = 100 * multiplier`, `slicePoints += pointsAwarded`, `streakTimer = 6.0`. Each tick: if `streakTimer > 0`, decrement by `dt`; if `streakTimer <= 0`, set `streakCount = 0`, `streakTimer = 0`.
- **Multi-Slice (`0.65` s rolling window):** On each Slice: `swoopCount = swoopTimer > 0 ? swoopCount + 1 : 1`, `swoopTimer = 0.65`. If `swoopCount >= 2`: `bonusPoints = 150 * (swoopCount - 1)`, `multiSliceBonusPoints += bonusPoints`, emit `MULTI_SLICE`. Each tick: decrement `swoopTimer` clamped to `0`; when `0`, set `swoopCount = 0`.
- **Total Score:** `totalScore = Math.floor(distancePoints) + slicePoints + multiSliceBonusPoints`.

---

## 6. Pure Deterministic Attract Autopilot (`src/core/attract.ts`)

- **Signature:** `computeAttractTap(state: RunState, cooldownRemaining: number): boolean`
- **Constants:** `ATTRACT_SEEDS = [101, 202, 303, 404, 505] as const`, `ATTRACT_TAP_COOLDOWN = 0.14` s, `ATTRACT_MAX_DURATION = 45` s, `ATTRACT_FADE_DURATION = 0.30` s.
- **Policy:**
  1. If `cooldownRemaining > 0 || state.isGameOver`, return `false`.
  2. Scan non-`'SEVERED'` Rival Kites with `headX ∈ [kiteX - 30, kiteX + 310]` (ignoring `'TELEGRAPH'` kites); pick the one with minimum `headX`.
  3. Set `desiredY`:
     - Closest is `HAZARD`: `clamp(headY - 82, PHYSICS.windCeilingY + 28, 220)`
     - Closest is `TARGET`: `clamp(headY + 58, 175, PHYSICS.rooftopsY - 120)`
     - None in window: `235`
  4. If any `ThunderCloud` has `x ∈ [kiteX - 40, kiteX + 220]`, enforce `desiredY = Math.max(desiredY, 155)`.
  5. Return `(kiteY > desiredY + 14 && kiteVy > -40) || (hogY > PHYSICS.rooftopsY - 58 && kiteVy > 0)`.

---

## 7. Procedural Canvas 2D "Neo-Patang Arcade" Renderer (`src/render/`)

### 7.1 Craft Guardrails & Performance Budget

- **100% Procedural Canvas 2D:** Zero external sprites/PNGs/SVGs. Cache static parallax Rooftop strips and one startup-generated `128 × 128` monochrome paper-grain tile (`3.5%` opacity) in offscreen `<canvas>` instances.
- **Hard ban on `ctx.shadowBlur`:** Zero `shadowBlur` calls anywhere in `src/render/`. Use `#181425` ink outlines (`2–2.5` px; `#FFFFFF` `25%` rim highlight during `NEON_NIGHT`) and crisp 2-tone cel shading.
- **Typography:** Offline `@fontsource/bricolage-grotesque` (`700` & `800`). Floating callouts use `3` px `#181425` stroke + solid `+2, +2` px drop-offset.
- **Viewport, DPR & Particle Cap (`src/render/viewport.ts`, ADR-0005):**
  - **Universal `4:3` (`720 × 540`) Full-Bleed Canvas (`viewport-fit=cover`, `100% × 100dvh`):** `ViewportLayout` computes `scale = Math.min(canvasCssW / 720, canvasCssH / 540)`, `playCssW = 720 * scale`, `playCssH = 540 * scale`, `extraW = Math.max(0, canvasCssW - playCssW)`, `extraH = Math.max(0, canvasCssH - playCssH)`, and `mode: 'wide' | 'exact' | 'tall'` (`extraW > 1 ? 'wide' : extraH > 1 ? 'tall' : 'exact'`).
  - `offsetX = Math.round(extraW * 0.5)`, `offsetY = extraH > 1 ? Math.round(extraH * 0.30) : 0`, exposing `leftBleedWorld`, `rightBleedWorld`, `topBleedWorld`, `bottomBleedWorld`, `sideWingCssPx`, `topBleedCssPx`, and `bottomBleedCssPx`.
  - Every screen aspect ratio renders seamless procedural sky and Rooftops across `[leftX, rightX] × [topY, bottomY]` with zero black letterbox/pillarbox bars (`celestialX = 560`).
  - `dpr = Math.min(window.devicePixelRatio || 1, 2)`; pooled particles hard-capped at `80`.
- **Juice Timings:** Slice = zero hit-stop pause + golden spark burst + `2` px micro screen-nudge (`70` ms) + `"KAI PO CHE!"` / `"<N>× MULTI-SLICE!"` callout. Game Over = `120` ms freeze-frame + `6` px decaying shake (`250` ms).

### 7.2 Curated 4-Sky-Phase Palette (`3.0` s Linear RGB Cross-Fade at `15s`, `35s`, `60s`)

| Element | `MORNING` | `AFTERNOON` | `GOLDEN_SUNSET` | `NEON_NIGHT` |
| :--- | :--- | :--- | :--- | :--- |
| **Sky Top → Mid → Horizon** | `#6CC4E8` → `#BDE8F5` → `#FFF3D6` | `#2489C9` → `#5BBCE0` → `#D6F0F2` | `#2D1E4F` → `#7C3A6B` → `#F49342` | `#0B1026` → `#162044` → `#263563` |
| **Celestial / Sky Accent** | `#FFF6CC` | `#FFFFFF` / `#F4FAFC` | `#FFD166` / `#A95A7A` | `#F2F0D8` / `#CFE8FF` |
| **Far Rooftops (`0.18×`)** | `#8FB8CE` | `#4E96B8` | `#462652` | `#121936` |
| **Mid Rooftops (`0.45×`)** | `#5A7D95` | `#36688A` | `#311A3F` | `#19244A` + `#FFC857` windows |
| **Lethal Rooftops (`1.0×`, `y=480`)** | `#2C364A` (cap `#E2D9C8`) | `#233044` (cap `#D9E4EC`) | `#1E132B` (cap `#E89268`) | `#0D1122` (cap `#38BDF8`) |

### 7.3 Strict 11-Layer Painter's Order (Back → Front)

1. Sky Phase gradient + celestial body (`celestialX = 560`) / stars / distant clouds + cached `3.5%` paper-grain tile (seamlessly spanning `[leftX, rightX] × [topY, bottomY]`, with `±12` px overscan for screen shake).
2. Far Rooftops (`0.18×` scroll) + tiny ambient background festival kites, tiled seamlessly across `[leftX, rightX]`.
3. Mid Rooftops (`0.45×` scroll: overhead water tanks on stilts, *mumty* stairwell huts, parapet cutouts, clotheslines, fluttering triangular pennants, lantern windows in `NEON_NIGHT`), tiled seamlessly across `[leftX, rightX]`.
4. Wind Ceiling streaks (`y = 0..36`, brightening near `kiteX` when `kiteY <= windCeilingY + 8`), tiled seamlessly across `[leftX, rightX]` on wide viewports (no horizontal `[0, 720]` clipping).
5. Severed Kites (`0.62` alpha, `+180°/s` tumble, `28` px whipping upper string) & dissolving lower snapped Manjas (`0.45` s fade), rendered without a hard horizontal `[0, 720]` clip and applying `computeWideEdgeFade` on wide viewports (`leftBleedWorld > 0.5 || rightBleedWorld > 0.5`).
6. Active Rival Manjas (Hazard: barbed/dashed `#FF3355` with dark backing & angled teeth every `14` px; Target: solid `#FFE047` with dark outer casing & upward `#FFFFFF` shimmer beads) + parapet Launch Telegraphs (pulsing chevron + `36` px dashed trace + `10` px peeking kite nose, drawn once `anchorX <= PLAYFIELD.width + 12`), rendered without a hard horizontal `[0, 720]` clip. On wide viewports (`leftBleedWorld > 0.5 || rightBleedWorld > 0.5`), apply smooth per-entity edge alpha (`computeWideEdgeFade`): `Launch Telegraph` (`anchorX`, `halfSpan = 0`, fade span `24` px → `0` at `>= 720`, `1` by `696`) and `ASCENDING`/`ALOFT` Manja (`headX`, `halfSpan = 24`, fade span `36` px → `0` at spawn `744`, `1` by `708`, matching its kite body), with smooth left-exit dissolve (`exitAlpha = clamp((x + halfSpan + 48) / 64, 0, 1)`).
7. Active Rival Kites (authentic curved *kaman* bow + *tadda* spine + notched *ponch* tail; Hazard: spiky/notched `#E62E4D`/`#9E1432` with X-spar; Target: double-tassel `#FFD22E`/`#FFF4B8`) & Thunder Clouds (`104 × 48` bold-outlined `#2E344B`/`#1C2033` + `~1.1` s jagged electric-amber arc + `12%` diagonal rain streaks), rendered without a hard horizontal `[0, 720]` clip. On wide viewports (`leftBleedWorld > 0.5 || rightBleedWorld > 0.5`), apply `computeWideEdgeFade`:
   - Right entry (`0 → 1`, zero pop-in, zero extra lookahead): Aloft Rival Kite (`headX`, `halfSpan = 24`, fade span `36` px → `0` at spawn `744`, `1` by `708`); `Thunder Cloud` (`x`, `halfSpan = 52`, fade span `48` px → `0` at spawn `772`, `1` by `724`).
   - Left exit (`1 → 0`): Smooth dissolve as entities drift left past `x = 0` into the left wing (`exitAlpha = clamp((x + halfSpan + 48) / 64, 0, 1)`), reaching `0` well before `-120` px culling.
   - On `exact` and `tall` viewports (`leftBleedWorld <= 0.5 && rightBleedWorld <= 0.5`), entity edge fade stays disabled (`alpha = 1`) because the viewport bezel naturally frames `[0, 720]`.
8. Player Rig *(unclipped horizontally)*: curved quadratic Bézier **Sling** (`#F3F4F6` SLACK → `#DDF7FF` TAUT → `#FFD166` pulsing `±1.5` px vibration HIGH TENSION + `#FFFFFF` `snapFlash`) → **Pygmy Hog** (`#5E3A2E`/`#825544`/`#F2A4A8`, sky-blue `#1DA1F2` harness, `#E5B85B`/`#9BE7FF` aviator goggles, 5 telemetry expressions: cruise / wind-rush / focused tuck / panicked sweat-drop / dizzy X-eyes) → **Player Kite** (pitched to `atan2(kiteVy, scrollSpeed)`, `#1DA1F2`/`#F9FAFB`, `#D8F8FF` luminous leading cutting edge, twin `#38BDF8`/`#F9FAFB` ribbon tails).
9. Foreground lethal **Rooftops** parapet (`1.0×` scroll, exact lethal edge at `y = 480`, extending masonry wall, coping cap, mortar joints, and building façades/columns/windows seamlessly across `[leftX, rightX]` and down to `bottomY`) + **Wide-Screen Atmospheric Wing Haze**: when `leftBleedWorld > 0.5 || rightBleedWorld > 0.5`, paint soft horizontal `createLinearGradient` atmospheric mist fades over the left (`[leftX, 40]`) and right (`[PLAYFIELD.width - 40, rightX]`) outer wings transitioning smoothly from `0` alpha inside the playfield to phase-matched haze (`palette.skyMid` at `0.38` alpha in daytime/sunset, blended to `#0B1026` at `0.50` alpha as `nightAmount → 1`) at the outer screen edges—zero hard vertical border rails, zero flat wing boxes, and zero `shadowBlur`.
10. Pooled particle FX (`<= 80`) + floating `"KAI PO CHE!"` / `"<N>× MULTI-SLICE!"` callouts, unclipped horizontally so Slice sparks and `"KAI PO CHE!"` callouts never shear at the edges.
11. **Overlap-Proof Minimal In-Run HUD & DOM Overlays:**
    - Layer 11 Canvas HUD renders in crisp CSS-pixel viewport space scaled by `dpr`, anchored inside `[layout.offsetX, layout.offsetX + layout.playCssW]`. `Score` + `BEST` sit at `(playLeft + 14, hudTop)`; `STREAK` pill and `Sky Phase` banner use height-aware row placement (dedicated upper-bleed rows when `mode === 'tall' && topBleedCssPx - safeTopPx >= 96`, otherwise compact row 1 pill between `Score` and `Mute` + banner below Wind Ceiling); `HITBOX (H)` badge sits cleanly below `Mute` so elements never collide.
    - Toggleable `H`-key **Hitbox Debug Overlay** (clipped to `[0, 720]`: dual-radius Kite `13`/`21`, 4-segment Bézier Sling, Hog `13`, Rival Kite `16`, Manja, Thunder Cloud capsule).
    - Unscaled full-viewport `.kiosk-overlays` (`100% × 100%`, `>= 44` px touch targets) enforce `.kiosk-screen[hidden] { display: none !important; }` and scope every `.kiosk-screen[data-screen='...']` layout rule with `:not([hidden])`. CSS layout variables (`--play-left`, `--play-top`, `--play-width`, `--play-height`, `--side-wing`, `--top-bleed`, `--bottom-bleed`) plus `data-layout`, `data-wing-dock`, and `data-bottom-tier` (`spacious` / `compact` / `tight`) drive non-overlapping `ATTRACT`, `INITIALS_ENTRY`, and `GAME_OVER` placement across wide, exact, square, and tall viewports.

---

## 8. Procedural Web Audio Engine (`src/audio/audioEngine.ts`)

- **Zero External Files:** 100% Web Audio API synthesis + one shared `2.0` s white-noise `AudioBuffer`. Hard ban on raw `square` / `sawtooth` on melodic/kite cues; all envelopes use `>= 4` ms ramps. Zero looping background music; silent during `ATTRACT` / `GAME_OVER` / `INITIALS_ENTRY`.
- **Master Bus:** `[SFX Bus + Wind Bus] → Master Gain (0.72) → DynamicsCompressorNode (threshold -12 dB, knee 6 dB, ratio 12, attack 0.003 s, release 0.10 s) → destination`.
- **Voice Cap & Cooldowns:** `maxActiveVoices = 12` (drop `TAP` / `LAUNCH_TELEGRAPH` / `SLING_SNAP` when full; preserve `SLICE`, `MULTI_SLICE`, `SKY_PHASE_CHANGE`, `GAME_OVER`; disconnect nodes on `onended`). Cooldowns: `TAP` `45` ms, `SLING_SNAP` `180` ms, `SLICE` `30` ms, `LAUNCH_TELEGRAPH` `160` ms, `HOG_TENSION_SQUEAK` `2500` ms (rising edge `rig.tension >= 0.85`).
- **Wind Bed (`isActivePlay === true` only):** Looped white noise → bandpass (`Q = 1.4`) → `windGain`. `speedNorm = clamp((scrollSpeed - 260) / 260, 0, 1)`, `diveNorm = clamp(max(0, kiteVy) / 540, 0, 1)`, `cutoff = 260 + 240 * speedNorm + 180 * diveNorm`, `gain = 0.032 + 0.020 * speedNorm + 0.023 * diveNorm` (`<= 0.075`), smoothed via `setTargetAtTime(..., 0.08)` (`0.04` s ramp to `0` when inactive/muted/hidden).
- **Cue Recipes (*Raag Bhupali*: `C5=523.25`, `D5=587.33`, `E5=659.25`, `G5=783.99`, `A5=880.00`, `C6=1046.50`, `E6=1318.51`, `G6=1567.98`):**
  - `TAP`: BP noise `900→1650` Hz (`Q=2.2`) + triangle `190→95` Hz (`±5%` jitter), `75` ms (`5` ms atk), gain `0.24`.
  - `SLING_SNAP`: triangle + quiet 2nd harmonic sine → LP `2200` Hz, `320→175` Hz exp, `110` ms, gain `0.22`.
  - `SLICE`: HP noise `2800` Hz (`45` ms) + triangle+octave sine at `[C5, D5, E5, G5, A5][min(5, streakCount) - 1]`, `260` ms, gain `0.32`.
  - `MULTI_SLICE`: 3-note ascending arpeggio `0/55/110` ms (`G5→C6→E6`, or `A5→C6→E6→G6` on `3×+`) `340` ms gain `0.28` + Pygmy Hog joyful double-chirp (BP `Q=4.5` triangle `520→740` & `600→880` Hz, `65` ms each, `80` ms apart, gain `0.18`).
  - `LAUNCH_TELEGRAPH`: Hazard = muted triangle double-pulse `0/95` ms `220→185` Hz; Target = upward sine pluck `523.25→659.25` Hz; `160` ms, gain `0.13`.
  - `SKY_PHASE_CHANGE`: LP `2600` Hz triangle motif (`90` ms spacing, `480` ms, gain `0.22`) — `AFTERNOON`: `C5–E5–G5`, `GOLDEN_SUNSET`: `G5–E5–D5–C5`, `NEON_NIGHT`: `C5–G5–C6`.
  - `GAME_OVER`: `sling_snap` (`520→110` triangle + `110→45` sine), `thunder_cloud` (`1400` Hz BP crackle + `90→38` sine), `rooftops`/`rival_kite` (`420` Hz LP noise + `120→48` sine) + Hog descending grunt (BP `Q=5`, `750→420` formant, `360→165` triangle); `420` ms, gain `0.36`.
  - `HOG_TENSION_SQUEAK`: BP `Q=4.5` triangle `680→960→790` Hz, `95` ms, gain `0.18`.
  - `playUiTick`: `'step'` = `660` Hz sine (`35` ms, `0.12`); `'confirm'` = `523.25→783.99` Hz sine (`130` ms, `0.18`).
- **Autoplay & Mute:** Lazy `AudioContext` creation/resume on first gesture (`unlock()`), no-op graceful fallback if unsupported, `localStorage` persistence under `'patang_muted_v1'` (`20` ms ramp), `visibilitychange` suspend.

```ts
export interface AudioEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  syncRun(state: RunState, events: readonly RunEvent[], isActivePlay: boolean): void;
  playUiTick(kind: 'step' | 'confirm'): void;
  setVisibilitySuspended(hidden: boolean): void;
  dispose(): void;
}
```

---

## 9. Kiosk FSM, Input Adapter & Offline Top-5 Leaderboard (`src/input/`, `src/storage/`, `src/app/`)

### 9.1 5-State Kiosk FSM (`src/app/kioskFsm.ts`)

States: `'ATTRACT' | 'PLAYING' | 'GAME_OVER_LOCKOUT' | 'INITIALS_ENTRY' | 'GAME_OVER'` (no `READY` screen, no manual pause). Active Runs seed `mulberry32` via `crypto.getRandomValues` (falling back to `(Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0`), and initial `ATTRACT` seed index is randomized on boot.

| Current State | Trigger | Next State & Effect |
| :--- | :--- | :--- |
| `ATTRACT` | `FLAP` | `PLAYING` (fresh Run with opening flap applied on frame 0) |
| `ATTRACT` | `STAFF_RESET_LEADERBOARD` | Stay `ATTRACT` (reset seeded Top-5, show `2.0` s `"Leaderboard reset"` toast) |
| `PLAYING` | `state.isGameOver === true` | `GAME_OVER_LOCKOUT` (`lockoutTimer = 0.55` s; ignore all flap/overlay inputs) |
| `GAME_OVER_LOCKOUT` | `lockoutTimer <= 0` | `INITIALS_ENTRY` (`idleTimer = 20` s) if `leaderboard.qualifies(score)`, else `GAME_OVER` (`idleTimer = 12` s) |
| `INITIALS_ENTRY` | `INITIALS_CONFIRM` / Save btn | Sanitize & save entry, `playUiTick('confirm')`, transition to `GAME_OVER` (`idleTimer = 12` s, highlight saved rank) |
| `INITIALS_ENTRY` | `ESCAPE` / Skip btn | Discard unsaved initials, transition to `GAME_OVER` (`idleTimer = 12` s) |
| `INITIALS_ENTRY` | `idleTimer <= 0` (`20` s) | Discard unsaved initials, transition to `ATTRACT` |
| `GAME_OVER` | `FLAP` | `PLAYING` (1-tap instant launch with opening flap on frame 0) |
| `GAME_OVER` | `ESCAPE` or `idleTimer <= 0` (`12` s) | `ATTRACT` |
| Any state | `TOGGLE_MUTE` | Toggle mute (`patang_muted_v1`) without altering FSM state |
| `ATTRACT` / `PLAYING` | `TOGGLE_HITBOX` | Toggle `showHitboxes` without altering FSM state |

### 9.2 Input Ergonomics (`src/input/inputController.ts`)

- **Flap bindings:** `Space`, `ArrowUp`, `KeyW`, primary playfield `pointerdown` (`button === 0` for mouse; touch/pen — attached to full viewport `viewportEl` so landscape margins and portrait lower rooftop bleed trigger `FLAP`), Gamepad Button `0` rising edge (`pollGamepad()`).
- **Guards:** Ignore `e.repeat === true`; `e.preventDefault()` on `Space` and `ArrowUp`; ignore `pointerdown` originating inside `[data-ui-control]`; strictly ignore `Space` during `INITIALS_ENTRY`; `Shift + R` twice within `2.0` s emits `STAFF_RESET_LEADERBOARD`.
- **Failure-Cause Copy:** `sling_snap` → `"Sling Snapped!"`, `thunder_cloud` → `"Zapped by Thunder Cloud!"`, `rooftops` → `"Hit the Rooftops!"`, `rival_kite` → `"Clipped a Rival Kite!"`.

### 9.3 Offline Top-5 Leaderboard (`src/storage/leaderboard.ts`)

- **Key & Schema:** `localStorage` key `'patang_leaderboard_v1'`, JSON `{ version: 1, entries: LeaderboardEntry[] }`, max `5` entries, sorted `score` desc → `slices` desc → existing first on ties. Safe in-memory fallback on storage errors/corrupt JSON.
- **Qualification:** `entries.length < 5 || score > entries[entries.length - 1].score`.
- **Seeded Defaults:** `C9K` `4500` (`14`, `NEON_NIGHT`), `JET` `3200` (`10`, `GOLDEN_SUNSET`), `HOG` `2100` (`7`, `GOLDEN_SUNSET`), `KPC` `1250` (`4`, `AFTERNOON`), `SKY` `600` (`2`, `MORNING`).
- **Profanity Guard:** Normalize initials to 3 uppercase `A–Z` letters; silently remap built-in explicit 3-letter blocklist matches (~15 entries) to `'HOG'` on save.
