---
status: accepted
date: 2026-12-09
---

# Use TypeScript, Vite, Pure HTML5 Canvas 2D, Vitest, and JetBrains WebStorm

We will build *Patang — Pygmy Hog Sky Runner* as a zero-dependency browser web application using strict TypeScript, Vite, and Pure HTML5 Canvas 2D over a 100% pure, headless simulation core (`state + input + dt -> nextState`), tested with Vitest via npm, developed and profiled in JetBrains WebStorm, and distributed via GitHub Pages (judges) plus offline local static serving (booth kiosk). This maximizes judge accessibility, offline booth reliability, deterministic CLI-agent TDD accuracy, and 1:1 math transfer from our standalone HTML physics prototype ahead of the Jan 12, 2027 deadline.

## Considered Options

- **Option 1A — WebStorm + TypeScript + Vite + Pure HTML5 Canvas 2D (Chosen):** Zero runtime engine dependencies, instant zero-install judge URL, deterministic headless simulation core testable in milliseconds with Vitest, crisp procedural/vector 2D rendering, full `devicePixelRatio` control, and direct code parity with standalone HTML physics prototypes.
- **Option 1B — WebStorm + TypeScript + Vite + Phaser 3 (Rejected):** Redundant scene/physics lifecycle overhead once simulation logic is isolated in a headless core; adds ~1 MB bundle weight and a large multi-version API surface where CLI execution agents frequently introduce API drift.
- **Option 2A — Rider + Godot C# (Rejected):** Godot 4 C# lacks official HTML5/Web export (forcing OS-specific native binaries and higher judge friction), and `.tscn`/inspector scene wiring is brittle for text-based CLI coding agents.
- **Option 2B — Rider + MonoGame C# (Rejected):** Desktop-first content pipeline and downloadable binaries add judge and booth setup friction compared to an instant browser URL, with no physics advantage for a custom 1-button pendulum runner.
- **PWA / Service Worker offline caching (Rejected):** Unnecessary cache-invalidation risk during hackathon crunch when `vite` with `base: './'` plus local `npm run preview` provides deterministic offline booth operation.

## Consequences

- **Strict headless core boundary:** All physics (kite lift, suspended hog pendulum, hitboxes), hazard spawning, difficulty pacing, scoring, and state transitions must live in pure TypeScript modules with zero DOM, Canvas, or Web Audio imports. Rendering and audio act strictly as thin adapters.
- **Toolchain & TDD contract:** Package management uses `npm`; verification uses strict `tsc --noEmit` and `vitest` so both Antigravity (`agy`) CLI and WebStorm's built-in test runner share one zero-friction pipeline.
- **JetBrains WebStorm role (without Junie):** Shared `.idea/` run/debug configurations are committed to the repo. WebStorm is used for live breakpoint debugging, frame/memory profiling, static inspections/refactoring, and running `agy` CLI in the integrated terminal, while every build, typecheck, and test command remains 100% executable from plain CLI without the IDE open.
- **Dual distribution:** GitHub Actions auto-deploys `dist/` to GitHub Pages for judges; `base: './'` ensures the exact same production build runs offline on a booth laptop via `npm run preview` in fullscreen kiosk mode (and drops cleanly onto itch.io if desired).
