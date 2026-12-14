import { createAudioEngine } from '../audio/audioEngine';
import {
  ATTRACT_FADE_DURATION,
  ATTRACT_MAX_DURATION,
  ATTRACT_SEEDS,
  ATTRACT_TAP_COOLDOWN,
  computeAttractTap,
} from '../core/attract';
import { PLAYFIELD } from '../core/constants';
import { createRunState, stepRun } from '../core/simulation';
import type { RunState } from '../core/types';
import { createInputController } from '../input/inputController';
import { createGameRenderer } from '../render/renderer';
import { computeViewportLayout } from '../render/viewport';
import { createLeaderboardStore } from '../storage/leaderboard';
import {
  createInitialKioskState,
  dispatchKioskAction,
  stepKioskTimers,
  type KioskAction,
  type KioskState,
} from './kioskFsm';
import { createOverlayController } from './overlays';

export interface GameApp {
  destroy(): void;
}

type AttractFadePhase = 'NONE' | 'OUT' | 'IN';

interface AttractFadeState {
  phase: AttractFadePhase;
  timer: number;
  alpha: number;
}

function nextPlaySeed(counter: number): number {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    try {
      const buf = new Uint32Array(1);
      cryptoObj.getRandomValues(buf);
      const value = buf[0] ?? 0;
      if (value !== 0) {
        return value >>> 0;
      }
    } catch {
      // Fall back to time/counter entropy if crypto.getRandomValues throws.
    }
  }
  const nowPart = Date.now() >>> 0;
  const perfPart =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? Math.floor(performance.now() * 1000) >>> 0
      : 0;
  const mix = Math.imul(counter + 1, 0x9e3779b9) >>> 0;
  return (nowPart ^ perfPart ^ mix) >>> 0 || 1;
}

function readSafeTopPx(el: HTMLElement): number {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return 0;
  }
  const parsed = Number.parseFloat(window.getComputedStyle(el).paddingTop);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Mounts the zero-step Patang kiosk application shell inside mountEl.
 */
export function createGameApp(mountEl: HTMLElement): GameApp {
  const viewportEl = document.createElement('div');
  viewportEl.className = 'kiosk-viewport';

  const stageEl = document.createElement('div');
  stageEl.className = 'kiosk-stage';

  const canvas = document.createElement('canvas');
  canvas.className = 'kiosk-canvas';

  const leaderboard = createLeaderboardStore();
  const audio = createAudioEngine();
  const renderer = createGameRenderer(canvas);

  let kioskState: KioskState = createInitialKioskState({ muted: audio.isMuted() });
  let cachedEntries = leaderboard.getEntries();
  let bestScore = leaderboard.getBestScore();

  let attractSeedIndex = nextPlaySeed(0) % ATTRACT_SEEDS.length;
  let attractTapCooldown = 0;
  const attractFade: AttractFadeState = {
    phase: 'NONE',
    timer: 0,
    alpha: 0,
  };

  let runCounter = 0;
  let runState: RunState = createRunState(getAttractSeed());
  let queuedFlap = false;
  let accumulator = 0;
  let lastFrameMs: number | null = null;
  let rafId: number | null = null;
  let destroyed = false;

  function getAttractSeed(): number {
    return ATTRACT_SEEDS[attractSeedIndex] ?? 101;
  }

  function resetAttractFade(): void {
    attractFade.phase = 'NONE';
    attractFade.timer = 0;
    attractFade.alpha = 0;
  }

  function resetRunSession(seed: number): void {
    runState = createRunState(seed);
    queuedFlap = false;
    accumulator = 0;
    renderer.resetVisualState();
  }

  const overlays = createOverlayController({
    onToggleMute() {
      audio.unlock();
      handleKioskAction({ type: 'TOGGLE_MUTE' });
    },
    onInitialsStep(index, delta) {
      audio.unlock();
      handleKioskAction({ type: 'INITIALS_STEP_AT', index, delta });
    },
    onInitialsSelectSlot(index) {
      audio.unlock();
      handleKioskAction({ type: 'INITIALS_SELECT_SLOT', index });
    },
    onInitialsSave() {
      audio.unlock();
      handleKioskAction({ type: 'INITIALS_CONFIRM' });
    },
    onInitialsSkip() {
      audio.unlock();
      handleKioskAction({ type: 'INITIALS_SKIP' });
    },
    onPlayAgain() {
      audio.unlock();
      handleKioskAction({ type: 'FLAP' });
    },
  });

  stageEl.append(canvas, overlays.element);
  viewportEl.appendChild(stageEl);
  mountEl.replaceChildren(viewportEl);

  function enterAttractRun(cycleSeed: boolean): void {
    if (cycleSeed) {
      attractSeedIndex = (attractSeedIndex + 1) % ATTRACT_SEEDS.length;
    }
    attractTapCooldown = 0;
    resetAttractFade();
    resetRunSession(getAttractSeed());
  }

  function startActiveRun(): void {
    runCounter += 1;
    resetAttractFade();
    resetRunSession(nextPlaySeed(runCounter));

    // Frame 0 applies the initiating tap immediately so the Rig climbs into the 1.1 s runway.
    const opening = stepRun(runState, { flapPressed: true }, PLAYFIELD.fixedDt);
    runState = opening.state;
    renderer.ingestEvents(runState, opening.events);
    audio.syncRun(runState, opening.events, true);
  }

  function syncAttractEntry(prevScreen: KioskState['screen']): void {
    if (prevScreen !== 'ATTRACT' && kioskState.screen === 'ATTRACT') {
      enterAttractRun(true);
    }
  }

  function handleKioskAction(action: KioskAction): void {
    if (destroyed) {
      return;
    }

    const prevScreen = kioskState.screen;
    if (action.type === 'FLAP' && prevScreen === 'PLAYING') {
      queuedFlap = true;
      audio.unlock();
      return;
    }

    const { state: nextState, effects } = dispatchKioskAction(kioskState, action, leaderboard);
    kioskState = nextState;

    if (effects.unlockAudio) {
      audio.unlock();
    }
    if (effects.mutedChangedTo !== undefined) {
      audio.setMuted(effects.mutedChangedTo);
    }
    if (effects.uiTick) {
      audio.playUiTick(effects.uiTick);
    }
    if (effects.leaderboardChanged) {
      cachedEntries = leaderboard.getEntries();
      bestScore = leaderboard.getBestScore();
    }
    if (effects.startRun) {
      startActiveRun();
    } else {
      syncAttractEntry(prevScreen);
    }

    overlays.update(kioskState, cachedEntries);
  }

  const input = createInputController({
    isInitialsEntry: () => kioskState.screen === 'INITIALS_ENTRY',
  });
  input.attach(viewportEl, (action) => {
    handleKioskAction(action);
  });

  function updateStageSize(): void {
    const vw = Math.max(1, viewportEl.clientWidth || window.innerWidth);
    const vh = Math.max(1, viewportEl.clientHeight || window.innerHeight);
    const layout = computeViewportLayout(vw, vh);
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
    const safeTopPx = readSafeTopPx(overlays.element);
    const wingDock = layout.sideWingCssPx >= 220 ? 'true' : 'false';
    const bottomTier =
      layout.bottomBleedCssPx >= 310
        ? 'spacious'
        : layout.bottomBleedCssPx >= 220
          ? 'compact'
          : 'tight';

    viewportEl.dataset.layout = layout.mode;
    viewportEl.dataset.wingDock = wingDock;
    viewportEl.dataset.bottomTier = bottomTier;

    stageEl.dataset.layout = layout.mode;
    stageEl.dataset.wingDock = wingDock;
    stageEl.dataset.bottomTier = bottomTier;

    stageEl.style.width = '100%';
    stageEl.style.height = '100%';
    stageEl.style.setProperty('--play-left', `${layout.offsetX}px`);
    stageEl.style.setProperty('--play-top', `${layout.offsetY}px`);
    stageEl.style.setProperty('--play-width', `${layout.playCssW}px`);
    stageEl.style.setProperty('--play-height', `${layout.playCssH}px`);
    stageEl.style.setProperty('--side-wing', `${layout.sideWingCssPx}px`);
    stageEl.style.setProperty('--top-bleed', `${layout.topBleedCssPx}px`);
    stageEl.style.setProperty('--bottom-bleed', `${layout.bottomBleedCssPx}px`);

    overlays.setLayoutMode(layout.mode);
    renderer.resize(layout, dpr, safeTopPx);
  }

  function stepAttractSimulation(): void {
    const flapPressed = computeAttractTap(runState, attractTapCooldown);
    attractTapCooldown = flapPressed
      ? ATTRACT_TAP_COOLDOWN
      : Math.max(0, attractTapCooldown - PLAYFIELD.fixedDt);

    const res = stepRun(runState, { flapPressed }, PLAYFIELD.fixedDt);
    runState = res.state;
    renderer.ingestEvents(runState, res.events);
    audio.syncRun(runState, res.events, false);

    if (
      attractFade.phase === 'NONE' &&
      (runState.runTimeSec >= ATTRACT_MAX_DURATION || runState.isGameOver)
    ) {
      attractFade.phase = 'OUT';
      attractFade.timer = 0;
    }
  }

  function updateAttractFade(frameDt: number): void {
    if (kioskState.screen !== 'ATTRACT' || attractFade.phase === 'NONE') {
      attractFade.alpha = 0;
      return;
    }

    attractFade.timer += frameDt;
    if (attractFade.phase === 'OUT') {
      attractFade.alpha = Math.min(1, attractFade.timer / ATTRACT_FADE_DURATION);
      if (attractFade.timer >= ATTRACT_FADE_DURATION) {
        attractSeedIndex = (attractSeedIndex + 1) % ATTRACT_SEEDS.length;
        attractTapCooldown = 0;
        resetRunSession(getAttractSeed());
        attractFade.phase = 'IN';
        attractFade.timer = 0;
        attractFade.alpha = 1;
      }
    } else {
      attractFade.alpha = Math.max(0, 1 - attractFade.timer / ATTRACT_FADE_DURATION);
      if (attractFade.timer >= ATTRACT_FADE_DURATION) {
        resetAttractFade();
      }
    }
  }

  function stepFixedLoop(frameDt: number): void {
    accumulator += frameDt;
    let steps = 0;

    while (accumulator >= PLAYFIELD.fixedDt && steps < PLAYFIELD.maxStepsPerFrame) {
      accumulator -= PLAYFIELD.fixedDt;
      steps += 1;

      if (kioskState.screen === 'ATTRACT') {
        if (attractFade.phase !== 'OUT') {
          stepAttractSimulation();
        }
      } else if (kioskState.screen === 'PLAYING') {
        const res = stepRun(runState, { flapPressed: queuedFlap }, PLAYFIELD.fixedDt);
        queuedFlap = false;
        runState = res.state;
        renderer.ingestEvents(runState, res.events);
        audio.syncRun(runState, res.events, true);

        if (runState.isGameOver) {
          handleKioskAction({
            type: 'RUN_ENDED',
            summary: {
              finalScore: runState.score.totalScore,
              slices: runState.score.slices,
              bestStreak: runState.score.bestStreak,
              phase: runState.skyPhase,
              cause: runState.gameOverCause ?? 'rooftops',
            },
          });
          break;
        }
      }
    }

    if (steps >= PLAYFIELD.maxStepsPerFrame) {
      accumulator = 0;
    }
  }

  function frame(nowMs: number): void {
    if (destroyed) {
      return;
    }

    rafId = window.requestAnimationFrame(frame);

    if (document.hidden) {
      lastFrameMs = null;
      return;
    }

    const rawDt = lastFrameMs === null ? 0 : Math.max(0, (nowMs - lastFrameMs) / 1000);
    lastFrameMs = nowMs;
    const frameDt = Math.min(rawDt, PLAYFIELD.maxFrameDt);

    input.pollGamepad();

    const prevScreen = kioskState.screen;
    kioskState = stepKioskTimers(kioskState, frameDt, leaderboard);
    syncAttractEntry(prevScreen);

    stepFixedLoop(frameDt);
    updateAttractFade(frameDt);

    if (kioskState.screen !== 'PLAYING') {
      audio.syncRun(runState, [], false);
    }

    overlays.update(kioskState, cachedEntries);
    renderer.render(runState, frameDt, {
      showHitboxes:
        kioskState.showHitboxes &&
        (kioskState.screen === 'ATTRACT' || kioskState.screen === 'PLAYING'),
      screen: kioskState.screen,
      bestScore,
      attractFadeAlpha: attractFade.alpha,
    });
  }

  function onVisibilityChange(): void {
    accumulator = 0;
    lastFrameMs = null;
    if (document.hidden) {
      queuedFlap = false;
    }
    audio.setVisibilitySuspended(document.hidden);
  }

  const resizeObserver =
    typeof ResizeObserver === 'function' ? new ResizeObserver(() => updateStageSize()) : null;
  resizeObserver?.observe(viewportEl);
  window.addEventListener('resize', updateStageSize);
  window.addEventListener('orientationchange', updateStageSize);
  document.addEventListener('visibilitychange', onVisibilityChange);

  updateStageSize();
  overlays.update(kioskState, cachedEntries);
  renderer.render(runState, 0, {
    showHitboxes: false,
    screen: kioskState.screen,
    bestScore,
    attractFadeAlpha: 0,
  });

  rafId = window.requestAnimationFrame(frame);

  return {
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateStageSize);
      window.removeEventListener('orientationchange', updateStageSize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      input.detach();
      audio.dispose();
      overlays.destroy();
      mountEl.replaceChildren();
    },
  };
}
