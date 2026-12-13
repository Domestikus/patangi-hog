export type InputAction =
  | { type: 'FLAP' }
  | { type: 'TOGGLE_MUTE' }
  | { type: 'TOGGLE_HITBOX' }
  | { type: 'ESCAPE' }
  | { type: 'STAFF_RESET_LEADERBOARD' }
  | { type: 'INITIALS_CHAR'; char: string }
  | { type: 'INITIALS_STEP'; delta: 1 | -1 }
  | { type: 'INITIALS_MOVE'; delta: 1 | -1 }
  | { type: 'INITIALS_BACKSPACE' }
  | { type: 'INITIALS_CONFIRM' };

export interface InputController {
  attach(stageEl: HTMLElement, onAction: (action: InputAction) => void): void;
  pollGamepad(): void;
  detach(): void;
}

export interface InputControllerOptions {
  getNowMs?: () => number;
  isInitialsEntry?: () => boolean;
}

const STAFF_RESET_WINDOW_MS = 2000;

function isSpaceKey(e: KeyboardEvent): boolean {
  return e.code === 'Space' || e.key === ' ';
}

function isArrowUpKey(e: KeyboardEvent): boolean {
  return e.code === 'ArrowUp' || e.key === 'ArrowUp';
}

function extractLetter(e: KeyboardEvent): string | null {
  if (/^[a-zA-Z]$/.test(e.key)) {
    return e.key.toUpperCase();
  }
  if (/^Key[A-Z]$/.test(e.code)) {
    return e.code.slice(3);
  }
  return null;
}

function isInsideUiControl(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const maybeElement = target as { closest?: (selector: string) => unknown };
  return typeof maybeElement.closest === 'function'
    ? Boolean(maybeElement.closest('[data-ui-control]'))
    : false;
}

function hasBlockingModifier(e: KeyboardEvent): boolean {
  return Boolean(e.ctrlKey || e.metaKey || e.altKey);
}

/**
 * Creates a unified keyboard, pointer, and gamepad input adapter decoupled
 * from simulation and rendering modules.
 */
export function createInputController(options: InputControllerOptions = {}): InputController {
  const getNowMs = options.getNowMs ?? (() => Date.now());
  const isInitialsEntry = options.isInitialsEntry ?? (() => false);

  let attachedStage: HTMLElement | null = null;
  let attachedKeyTarget: EventTarget | null = null;
  let actionHandler: ((action: InputAction) => void) | null = null;
  let prevGamepadPressed = false;
  let lastShiftRMs: number | null = null;

  function emit(action: InputAction): void {
    actionHandler?.(action);
  }

  function handleInitialsKey(e: KeyboardEvent): void {
    // Space is strictly ignored during INITIALS_ENTRY so lingering flaps never save 'AAA'.
    if (isSpaceKey(e)) {
      return;
    }
    if (e.code === 'Enter' || e.key === 'Enter') {
      emit({ type: 'INITIALS_CONFIRM' });
      return;
    }
    if (e.code === 'Escape' || e.key === 'Escape') {
      emit({ type: 'ESCAPE' });
      return;
    }
    if (e.code === 'Backspace' || e.key === 'Backspace') {
      emit({ type: 'INITIALS_BACKSPACE' });
      return;
    }
    if (isArrowUpKey(e)) {
      emit({ type: 'INITIALS_STEP', delta: 1 });
      return;
    }
    if (e.code === 'ArrowDown' || e.key === 'ArrowDown') {
      emit({ type: 'INITIALS_STEP', delta: -1 });
      return;
    }
    if (e.code === 'ArrowLeft' || e.key === 'ArrowLeft') {
      emit({ type: 'INITIALS_MOVE', delta: -1 });
      return;
    }
    if (e.code === 'ArrowRight' || e.key === 'ArrowRight') {
      emit({ type: 'INITIALS_MOVE', delta: 1 });
      return;
    }
    if (hasBlockingModifier(e)) {
      return;
    }
    const letter = extractLetter(e);
    if (letter) {
      emit({ type: 'INITIALS_CHAR', char: letter });
    }
  }

  function handleGameplayKey(e: KeyboardEvent): void {
    if (e.code === 'Escape' || e.key === 'Escape') {
      emit({ type: 'ESCAPE' });
      return;
    }
    if (hasBlockingModifier(e)) {
      return;
    }

    if (isSpaceKey(e) || isArrowUpKey(e) || e.code === 'KeyW' || e.key === 'w' || e.key === 'W') {
      emit({ type: 'FLAP' });
      return;
    }

    if (e.code === 'KeyM' || e.key === 'm' || e.key === 'M') {
      emit({ type: 'TOGGLE_MUTE' });
      return;
    }

    if (e.code === 'KeyH' || e.key === 'h' || e.key === 'H') {
      emit({ type: 'TOGGLE_HITBOX' });
      return;
    }

    if (e.shiftKey && (e.code === 'KeyR' || e.key === 'r' || e.key === 'R')) {
      const now = getNowMs();
      if (lastShiftRMs !== null && now - lastShiftRMs <= STAFF_RESET_WINDOW_MS) {
        lastShiftRMs = null;
        emit({ type: 'STAFF_RESET_LEADERBOARD' });
      } else {
        lastShiftRMs = now;
      }
    }
  }

  function onKeyDown(rawEvent: Event): void {
    const e = rawEvent as KeyboardEvent;
    if (isSpaceKey(e) || isArrowUpKey(e)) {
      e.preventDefault();
    }
    if (e.repeat) {
      return;
    }

    if (isInitialsEntry()) {
      handleInitialsKey(e);
    } else {
      handleGameplayKey(e);
    }
  }

  function onPointerDown(rawEvent: Event): void {
    const e = rawEvent as PointerEvent;
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen' && e.button !== 0) {
      return;
    }
    if (isInsideUiControl(e.target)) {
      return;
    }
    emit({ type: 'FLAP' });
  }

  function detach(): void {
    if (attachedKeyTarget) {
      attachedKeyTarget.removeEventListener('keydown', onKeyDown);
      attachedKeyTarget = null;
    }
    if (attachedStage) {
      attachedStage.removeEventListener('pointerdown', onPointerDown);
      attachedStage = null;
    }
    actionHandler = null;
    prevGamepadPressed = false;
    lastShiftRMs = null;
  }

  function attach(stageEl: HTMLElement, onAction: (action: InputAction) => void): void {
    detach();
    actionHandler = onAction;
    attachedStage = stageEl;
    attachedKeyTarget =
      typeof window !== 'undefined' ? (window as unknown as EventTarget) : stageEl;

    attachedKeyTarget.addEventListener('keydown', onKeyDown);
    attachedStage.addEventListener('pointerdown', onPointerDown);
  }

  function pollGamepad(): void {
    if (!actionHandler) {
      return;
    }
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      prevGamepadPressed = false;
      return;
    }
    let gamepads: readonly (Gamepad | null)[] | null | undefined;
    try {
      gamepads = navigator.getGamepads();
    } catch {
      prevGamepadPressed = false;
      return;
    }

    let isPressed = false;
    if (gamepads) {
      for (const pad of gamepads) {
        if (pad?.buttons?.[0]?.pressed) {
          isPressed = true;
          break;
        }
      }
    }

    if (isPressed && !prevGamepadPressed) {
      emit({ type: 'FLAP' });
    }
    prevGamepadPressed = isPressed;
  }

  return {
    attach,
    pollGamepad,
    detach,
  };
}
