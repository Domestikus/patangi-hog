# Architecture, IDE Setup, and AI-Workflow Pipeline

Canonical repository contract for **Patang — Pygmy Hog Sky Runner** (Cloud9 × JetBrains *Sky's The Limit 2026* — Category 3: Event Mini Game & Best AI-Powered Workflow Story). All execution agents (Antigravity / Hydrogen) must follow these boundaries without improvising structure, tooling, or landing flow.

---

## 1. Repository & Module Architecture

The codebase is split into two strict zones: a **100% pure headless simulation core** (`src/core/`) and **thin browser adapters** (`src/render/`, `src/audio/`, `src/input/`, `src/storage/`, `src/app/`). Every module and exported identifier follows `GLOSSARY.md` canonical vocabulary (`Rig`, `Player Kite`, `Pygmy Hog`, `Sling`, `Rival Kite`, `Hazard Kite`, `Target Kite`, `Severed Kite`, `Manja`, `Sky Hazard`, `Thunder Cloud`, `Wind Ceiling`, `Rooftops`, `Slice`, `Run`).

```text
.
├── .github/
│   └── workflows/
│       ├── ci.yml                 # PR & main verification gate (npm ci && npm run verify)
│       └── deploy-pages.yml       # Auto-deploy dist/ (base: './') to GitHub Pages on main
├── .idea/
│   └── runConfigurations/         # Tracked shared WebStorm run/debug configs
│       ├── Dev_Server.xml
│       ├── Tests_Vitest.xml
│       ├── Verify_All.xml
│       ├── Booth_Preview.xml
│       └── Debug_Chrome.xml
├── docs/
│   ├── adr/                       # Architecture Decision Records
│   ├── agents/                    # Agent skill tracker/domain rules
│   ├── media/                     # Passive milestone screenshots/GIFs for README & demo video
│   ├── ARCHITECTURE_AND_WORKFLOW.md
│   ├── ISSUES_SNAPSHOT.json
│   └── NEON_CONTEXT.md
├── prototype/
│   └── physics-sandbox.html       # Tracked throwaway HTML5 Canvas physics sandbox
├── scripts/
│   └── sync-issues.sh
├── src/
│   ├── core/                      # Pure headless simulation (ZERO DOM/Canvas/Audio/storage imports)
│   │   ├── constants.ts           # Locked ADR-0003 physics/hitbox constants & 960×540 playfield
│   │   ├── types.ts               # RunState, RigState, RivalKite, SkyHazard, InputFrame, RunEvent
│   │   ├── rng.ts                 # Deterministic seeded PRNG (mulberry32) for spawning & tests
│   │   ├── rig.ts                 # Fixed-timestep (1/60s) Player Kite, Pygmy Hog & Sling integrator
│   │   ├── spawner.ts             # Rival Kite (Hazard/Target), Rooftop telegraph & Sky Hazard waves
│   │   ├── collision.ts           # Hitbox matrix, dual-radius Slice, 4-segment Bézier Sling checks
│   │   ├── scoring.ts             # Distance, Slice ("Kai Po Che!") combo, escalation tier math
│   │   ├── simulation.ts          # Pure stepRun(state, input, dt) -> nextState + emitted RunEvents
│   │   ├── attract.ts             # Pure deterministic kiosk attract-mode autopilot controller
│   │   └── index.ts               # Public headless barrel export
│   ├── render/                    # Pure HTML5 Canvas 2D renderer (reads RunState + RunEvents only)
│   ├── audio/                     # Procedural Web Audio synthesizer (reacts to RunEvents/tension)
│   ├── input/                     # Keyboard (Space/Up), pointer, touch & repeat-suppression adapter
│   ├── storage/                   # Local Top-5 arcade initials leaderboard (localStorage adapter)
│   ├── app/                       # Fixed-timestep rAF accumulator loop, kiosk states, DPR resize
│   └── main.ts                    # Thin bootstrap entry point
├── tests/
│   └── core/                      # Mirrors src/core/ (*.test.ts) + architecture.test.ts purity check
├── GLOSSARY.md
├── SPEC.md                        # Finalized implementation spec (created downstream)
├── tsconfig.json                  # Full app strict TypeScript config
├── tsconfig.core.json             # Pure headless core config (lib: ["ES2022"], NO "DOM")
├── vite.config.ts                 # base: './' for GitHub Pages + offline booth preview parity
└── package.json
```

### Strict Dependency Rules

| Layer | Allowed Imports | Forbidden Imports |
| :--- | :--- | :--- |
| `src/core/*` | Other `src/core/*` modules only | Any DOM/Canvas/Web Audio/Storage APIs, `src/render`, `src/audio`, `src/input`, `src/storage`, `src/app`, external runtime libraries |
| `src/render/*`, `src/audio/*`, `src/input/*`, `src/storage/*` | `src/core/*` (types/constants/public barrel) | Cross-adapter imports (e.g., `render` importing `audio` or `storage`) |
| `src/app/*` | `src/core/*` and browser adapters | Direct simulation math (physics, collision, spawning, and scoring stay exclusively in `src/core/`) |
| `src/main.ts` | `src/app/*` | Direct simulation or rendering logic |

---

## 2. Verification Gate & Headless Purity

No ESLint or Prettier plugin churn is used. Code quality, strictness, and headless purity are enforced by TypeScript compiler boundaries, Vitest, and the production Vite build behind one mandatory command:

```bash
npm run verify
```

`npm run verify` executes sequentially (fail-fast):

```bash
tsc -p tsconfig.core.json --noEmit && tsc --noEmit && vitest run && vite build
```

1. **Compile-time DOM ban (`tsconfig.core.json`):** Compiles `src/core/**/*` with `"lib": ["ES2022"]` and **no `"DOM"`**. Any accidental reference to `window`, `document`, `CanvasRenderingContext2D`, `AudioContext`, or `localStorage` inside `src/core/` fails compilation immediately.
2. **Full-app strictness (`tsconfig.json`):** Enables `strict: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, and `noUnusedParameters: true`.
3. **Static import purity (`tests/core/architecture.test.ts`):** Scans `src/core/**/*.ts` and fails if any file imports outside `src/core/` or references browser globals.
4. **Production bundle check (`vite build`):** Confirms clean bundling with `base: './'` for both GitHub Pages and offline booth preview.

---

## 3. Hydrogen Implementation-Issue Contract & Git Landing Flow

Every implementation issue handed to Antigravity (`agy` / Hydrogen) after `SPEC.md` is locked must follow this exact contract:

- **Labels:** Carry `ready-for-agent` (from `docs/agents/triage-labels.md`). Never carry `wayfinder:*` labels (reserved strictly for Wayfinder decision tickets).
- **Mandatory 6-Section Issue Body Template:**

```markdown
## 1. Goal & Context Links
- One-sentence objective + links to relevant sections of `SPEC.md`, `GLOSSARY.md`, and ADRs.

## 2. Files to Create / Modify
- Exact file paths (no surprise files outside this list).

## 3. Exact Interfaces, Signatures & Constants
- Verbatim TypeScript types, function signatures, and locked constant values.

## 4. Edge-Case Behavior Table
| Scenario | Input / State | Expected Output / State Transition |
| :--- | :--- | :--- |

## 5. TDD Test Cases (Write First)
- Numbered list of deterministic unit/integration test assertions to author before implementation.

## 6. Verification Command
- `npm run verify` (must exit 0 with zero warnings/errors).
```

### Branch & PR Landing Flow (One Issue = One PR)

1. Branch from `main`: `git checkout -b feat/issue-<n>-<slug>`
2. Write the specified Vitest TDD tests first (confirm red), implement the target files (confirm green), and run `npm run verify`.
3. Push branch and open a GitHub PR with `gh pr create` including `Closes #<n>` and the exact `npm run verify` output.
4. Wait for `.github/workflows/ci.yml` to pass, then squash-merge into `main` (`gh pr merge --squash --delete-branch`).
5. Run `./scripts/sync-issues.sh`, commit `docs/ISSUES_SNAPSHOT.json` and `docs/NEON_CONTEXT.md` (`chore: refresh GitHub issues snapshot`), and push `origin/main`.

---

## 4. JetBrains WebStorm `.idea/` Policy & Dual Distribution

### `.idea/` Tracking Policy (Junie Excluded)

- **Tracked (shared team & hackathon compliance config):**
  - `.idea/runConfigurations/Dev_Server.xml` (`npm run dev`)
  - `.idea/runConfigurations/Tests_Vitest.xml` (`vitest run`)
  - `.idea/runConfigurations/Verify_All.xml` (`npm run verify`)
  - `.idea/runConfigurations/Booth_Preview.xml` (`npm run build && npm run preview`)
  - `.idea/runConfigurations/Debug_Chrome.xml` (WebStorm JavaScript Debug attached to `http://localhost:5173` for live breakpoints and frame/memory profiling)
  - Optional shared `.idea/codeStyles/` or `.idea/inspectionProfiles/` if customized later.
- **Ignored (already configured in `.gitignore`):** `.idea/workspace.xml`, `.idea/usage.statistics.xml`, `.idea/shelf/`, `.idea/tasks.xml`, `.idea/httpRequests/`, `.idea/dataSources.local.xml`, `.idea/*.iws`.
- **CLI Parity:** Every build, typecheck, test, and preview command remains 100% runnable from plain CLI without WebStorm open.

### CI & Distribution Workflows

- **`.github/workflows/ci.yml`:** Triggers on every PR and push to `main`; runs `npm ci && npm run verify`.
- **`.github/workflows/deploy-pages.yml`:** Triggers on push to `main` (once app scaffold exists); runs `npm ci && npm run verify` and deploys `dist/` to GitHub Pages for zero-install judge access.
- **Offline Booth Kiosk:** Because `vite.config.ts` sets `base: './'`, running `npm run build && npm run preview` (or WebStorm's `Booth_Preview` config) serves the exact same production bundle offline in fullscreen browser kiosk mode.

---

## 5. Best AI-Powered Workflow Story — Passive Evidence Pipeline

Rather than keeping a manual daily dev log, evidence for the **Best AI-Powered Workflow Story** bonus track is produced naturally by the workflow itself and collected at 5 milestone checkpoints in `docs/media/`:

| Milestone | Built-In Repo Artifact | Passive Capture in `docs/media/` |
| :--- | :--- | :--- |
| 1. Wayfinder Architecture & Domain Modeling | Map issue, closed `wayfinder:*` tickets, `GLOSSARY.md`, `docs/adr/0001..0003` | `01-wayfinder-issue-graph.png` (GitHub sub-issues & blocking graph) |
| 2. Throwaway Physics Validation | Tracked `prototype/physics-sandbox.html` + ADR-0003 locked JSON | `02-physics-sandbox-playtest.gif` (hitbox overlay + slack/taut Sling snap) |
| 3. Spec-Driven TDD via Hydrogen PRs | `SPEC.md` + `ready-for-agent` issues → squash-merged PRs with green `ci.yml` | `03-hydrogen-pr-green-ci.png` (issue contract → PR diff → green CI) |
| 4. JetBrains WebStorm Debugging & Profiling | Committed `.idea/runConfigurations/*.xml` | `04-webstorm-debug-profiler.png` (live breakpoint / Vitest gutter / frame trace in WebStorm) |
| 5. Playable Judge Build & Booth Kiosk | GitHub Pages URL + offline `Booth_Preview` | `05-final-gameplay-booth.mp4` (raw footage for the ~3-minute public demo video) |
