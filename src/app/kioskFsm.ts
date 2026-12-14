import type { GameOverCause, SkyPhase } from '../core/types';
import type { InputAction } from '../input/inputController';
import type { LeaderboardEntry } from '../storage/leaderboard';

export type KioskScreen =
  | 'ATTRACT'
  | 'PLAYING'
  | 'GAME_OVER_LOCKOUT'
  | 'INITIALS_ENTRY'
  | 'GAME_OVER';

export const GAME_OVER_LOCKOUT_SEC = 0.55;
export const INITIALS_IDLE_TIMEOUT_SEC = 20;
export const GAME_OVER_IDLE_TIMEOUT_SEC = 12;
export const TOAST_DURATION_SEC = 2.0;

const TIMER_EPSILON = 1e-9;
const ASCII_A = 65;
const ALPHABET_LEN = 26;

export type InitialsSlotIndex = 0 | 1 | 2;
export type InitialsTuple = [string, string, string];

export interface RunSummaryInput {
  finalScore: number;
  slices: number;
  bestStreak: number;
  phase: SkyPhase;
  cause: GameOverCause;
}

export interface RunSummary extends RunSummaryInput {
  highlightedRank: number | null;
}

export interface KioskState {
  screen: KioskScreen;
  lockoutTimer: number;
  idleTimer: number;
  toastMessage: string | null;
  toastTimer: number;
  showHitboxes: boolean;
  muted: boolean;
  initials: InitialsTuple;
  slotIndex: InitialsSlotIndex;
  runSummary: RunSummary | null;
}

export type KioskAction =
  | InputAction
  | { type: 'RUN_ENDED'; summary: RunSummaryInput }
  | { type: 'INITIALS_SKIP' }
  | { type: 'INITIALS_STEP_AT'; index: InitialsSlotIndex; delta: 1 | -1 }
  | { type: 'INITIALS_SELECT_SLOT'; index: InitialsSlotIndex };

export interface KioskLeaderboardPort {
  qualifies(score: number): boolean;
  addEntry(entry: Omit<LeaderboardEntry, 'isSeeded'>): {
    entries: readonly LeaderboardEntry[];
    insertedIndex: number;
  };
  resetToSeeded(): readonly LeaderboardEntry[];
}

export interface KioskEffects {
  startRun: boolean;
  unlockAudio: boolean;
  mutedChangedTo?: boolean;
  uiTick?: 'step' | 'confirm';
  leaderboardChanged: boolean;
}

export interface KioskTransitionResult {
  state: KioskState;
  effects: KioskEffects;
}

function defaultEffects(): KioskEffects {
  return {
    startRun: false,
    unlockAudio: false,
    leaderboardChanged: false,
  };
}

function stepLetter(char: string, delta: 1 | -1): string {
  const code = char.toUpperCase().charCodeAt(0) - ASCII_A;
  const base = Number.isFinite(code) && code >= 0 && code < ALPHABET_LEN ? code : 0;
  const next = (base + delta + ALPHABET_LEN) % ALPHABET_LEN;
  return String.fromCharCode(ASCII_A + next);
}

function clampSlotIndex(index: number): InitialsSlotIndex {
  if (index <= 0) {
    return 0;
  }
  if (index >= 2) {
    return 2;
  }
  return 1;
}

function resetInitials(): InitialsTuple {
  return ['A', 'A', 'A'];
}

function transitionToPlaying(state: KioskState): KioskTransitionResult {
  return {
    state: {
      ...state,
      screen: 'PLAYING',
      lockoutTimer: 0,
      idleTimer: 0,
      toastMessage: null,
      toastTimer: 0,
      runSummary: null,
    },
    effects: {
      startRun: true,
      unlockAudio: true,
      leaderboardChanged: false,
    },
  };
}

function transitionToAttract(state: KioskState): KioskState {
  return {
    ...state,
    screen: 'ATTRACT',
    lockoutTimer: 0,
    idleTimer: 0,
    initials: resetInitials(),
    slotIndex: 0,
    runSummary: null,
  };
}

function transitionToGameOver(state: KioskState, highlightedRank: number | null): KioskState {
  return {
    ...state,
    screen: 'GAME_OVER',
    lockoutTimer: 0,
    idleTimer: GAME_OVER_IDLE_TIMEOUT_SEC,
    runSummary: state.runSummary
      ? {
          ...state.runSummary,
          highlightedRank,
        }
      : null,
  };
}

function handleInitialsEdit(
  state: KioskState,
  action: Extract<
    KioskAction,
    | { type: 'INITIALS_CHAR' }
    | { type: 'INITIALS_STEP' }
    | { type: 'INITIALS_STEP_AT' }
    | { type: 'INITIALS_MOVE' }
    | { type: 'INITIALS_SELECT_SLOT' }
    | { type: 'INITIALS_BACKSPACE' }
  >,
): KioskTransitionResult {
  const nextInitials: InitialsTuple = [...state.initials];
  let nextSlot: InitialsSlotIndex = state.slotIndex;

  switch (action.type) {
    case 'INITIALS_CHAR': {
      const upper = action.char.toUpperCase();
      if (!/^[A-Z]$/.test(upper)) {
        return { state, effects: defaultEffects() };
      }
      nextInitials[state.slotIndex] = upper;
      nextSlot = clampSlotIndex(state.slotIndex + 1);
      break;
    }
    case 'INITIALS_STEP': {
      nextInitials[state.slotIndex] = stepLetter(nextInitials[state.slotIndex], action.delta);
      break;
    }
    case 'INITIALS_STEP_AT': {
      nextInitials[action.index] = stepLetter(nextInitials[action.index], action.delta);
      nextSlot = action.index;
      break;
    }
    case 'INITIALS_MOVE': {
      nextSlot = clampSlotIndex(state.slotIndex + action.delta);
      break;
    }
    case 'INITIALS_SELECT_SLOT': {
      nextSlot = action.index;
      break;
    }
    case 'INITIALS_BACKSPACE': {
      if (nextInitials[state.slotIndex] !== 'A') {
        nextInitials[state.slotIndex] = 'A';
      } else if (state.slotIndex > 0) {
        nextSlot = clampSlotIndex(state.slotIndex - 1);
        nextInitials[nextSlot] = 'A';
      }
      break;
    }
  }

  return {
    state: {
      ...state,
      initials: nextInitials,
      slotIndex: nextSlot,
      idleTimer: INITIALS_IDLE_TIMEOUT_SEC,
    },
    effects: {
      ...defaultEffects(),
      uiTick: 'step',
    },
  };
}

/**
 * Creates the initial kiosk state starting in live ATTRACT mode.
 */
export function createInitialKioskState(options: { muted?: boolean } = {}): KioskState {
  return {
    screen: 'ATTRACT',
    lockoutTimer: 0,
    idleTimer: 0,
    toastMessage: null,
    toastTimer: 0,
    showHitboxes: false,
    muted: options.muted ?? false,
    initials: resetInitials(),
    slotIndex: 0,
    runSummary: null,
  };
}

/**
 * Pure FSM reducer for the 5-state zero-step booth kiosk flow (SPEC.md §9.1).
 */
export function dispatchKioskAction(
  state: KioskState,
  action: KioskAction,
  leaderboard: KioskLeaderboardPort,
): KioskTransitionResult {
  if (action.type === 'TOGGLE_MUTE') {
    const nextMuted = !state.muted;
    return {
      state: {
        ...state,
        muted: nextMuted,
      },
      effects: {
        ...defaultEffects(),
        mutedChangedTo: nextMuted,
      },
    };
  }

  if (action.type === 'TOGGLE_HITBOX') {
    if (state.screen === 'ATTRACT' || state.screen === 'PLAYING') {
      return {
        state: {
          ...state,
          showHitboxes: !state.showHitboxes,
        },
        effects: defaultEffects(),
      };
    }
    return { state, effects: defaultEffects() };
  }

  switch (state.screen) {
    case 'ATTRACT': {
      if (action.type === 'FLAP') {
        return transitionToPlaying(state);
      }
      if (action.type === 'STAFF_RESET_LEADERBOARD') {
        leaderboard.resetToSeeded();
        return {
          state: {
            ...state,
            toastMessage: 'Leaderboard reset',
            toastTimer: TOAST_DURATION_SEC,
          },
          effects: {
            ...defaultEffects(),
            leaderboardChanged: true,
          },
        };
      }
      return { state, effects: defaultEffects() };
    }

    case 'PLAYING': {
      if (action.type === 'RUN_ENDED') {
        return {
          state: {
            ...state,
            screen: 'GAME_OVER_LOCKOUT',
            lockoutTimer: GAME_OVER_LOCKOUT_SEC,
            idleTimer: 0,
            runSummary: {
              ...action.summary,
              highlightedRank: null,
            },
          },
          effects: defaultEffects(),
        };
      }
      return { state, effects: defaultEffects() };
    }

    case 'GAME_OVER_LOCKOUT': {
      // Strictly ignore all flap/overlay inputs during the 550 ms lockout window.
      return { state, effects: defaultEffects() };
    }

    case 'INITIALS_ENTRY': {
      if (action.type === 'INITIALS_CONFIRM') {
        const summary = state.runSummary;
        let highlightedRank: number | null = null;
        let leaderboardChanged = false;
        if (summary) {
          const result = leaderboard.addEntry({
            initials: state.initials.join(''),
            score: summary.finalScore,
            slices: summary.slices,
            phase: summary.phase,
          });
          highlightedRank = result.insertedIndex >= 0 ? result.insertedIndex : null;
          leaderboardChanged = true;
        }
        return {
          state: transitionToGameOver(state, highlightedRank),
          effects: {
            startRun: false,
            unlockAudio: false,
            uiTick: 'confirm',
            leaderboardChanged,
          },
        };
      }

      if (action.type === 'ESCAPE' || action.type === 'INITIALS_SKIP') {
        return {
          state: transitionToGameOver(state, null),
          effects: defaultEffects(),
        };
      }

      if (
        action.type === 'INITIALS_CHAR' ||
        action.type === 'INITIALS_STEP' ||
        action.type === 'INITIALS_STEP_AT' ||
        action.type === 'INITIALS_MOVE' ||
        action.type === 'INITIALS_SELECT_SLOT' ||
        action.type === 'INITIALS_BACKSPACE'
      ) {
        return handleInitialsEdit(state, action);
      }

      return { state, effects: defaultEffects() };
    }

    case 'GAME_OVER': {
      if (action.type === 'FLAP') {
        return transitionToPlaying(state);
      }
      if (action.type === 'ESCAPE') {
        return {
          state: transitionToAttract(state),
          effects: defaultEffects(),
        };
      }
      return { state, effects: defaultEffects() };
    }
  }
}

/**
 * Advances lockout, idle, and toast timers by dt seconds.
 */
export function stepKioskTimers(
  state: KioskState,
  dt: number,
  leaderboard: Pick<KioskLeaderboardPort, 'qualifies'>,
): KioskState {
  const safeDt = Math.max(0, dt);

  let nextToastMessage = state.toastMessage;
  let nextToastTimer = state.toastTimer;
  if (nextToastTimer > 0) {
    nextToastTimer = Math.max(0, nextToastTimer - safeDt);
    if (nextToastTimer <= TIMER_EPSILON) {
      nextToastTimer = 0;
      nextToastMessage = null;
    }
  }

  let nextState: KioskState =
    nextToastTimer !== state.toastTimer || nextToastMessage !== state.toastMessage
      ? { ...state, toastMessage: nextToastMessage, toastTimer: nextToastTimer }
      : state;

  if (nextState.screen === 'GAME_OVER_LOCKOUT') {
    const remaining = nextState.lockoutTimer - safeDt;
    if (remaining <= TIMER_EPSILON) {
      const score = nextState.runSummary?.finalScore ?? 0;
      if (leaderboard.qualifies(score)) {
        return {
          ...nextState,
          screen: 'INITIALS_ENTRY',
          lockoutTimer: 0,
          idleTimer: INITIALS_IDLE_TIMEOUT_SEC,
          initials: resetInitials(),
          slotIndex: 0,
        };
      }
      return transitionToGameOver(nextState, null);
    }
    return {
      ...nextState,
      lockoutTimer: remaining,
    };
  }

  if (nextState.screen === 'INITIALS_ENTRY' || nextState.screen === 'GAME_OVER') {
    const remaining = nextState.idleTimer - safeDt;
    if (remaining <= TIMER_EPSILON) {
      return transitionToAttract(nextState);
    }
    return {
      ...nextState,
      idleTimer: remaining,
    };
  }

  return nextState;
}
