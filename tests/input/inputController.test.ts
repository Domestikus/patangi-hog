import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInputController, type InputAction } from '../../src/input/inputController';

function makeKeyboardEvent(init: {
  code: string;
  key: string;
  repeat?: boolean;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}) {
  const event = new Event('keydown');
  const preventDefault = vi.fn();
  Object.assign(event, {
    code: init.code,
    key: init.key,
    repeat: init.repeat ?? false,
    shiftKey: init.shiftKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
    preventDefault,
  });
  return { event, preventDefault };
}

function makePointerEvent(init: {
  button?: number;
  pointerType?: string;
  target?: unknown;
}) {
  const event = new Event('pointerdown');
  Object.assign(event, {
    button: init.button ?? 0,
    pointerType: init.pointerType ?? 'mouse',
  });
  Object.defineProperty(event, 'target', {
    value: init.target ?? null,
    configurable: true,
  });
  return event;
}

describe('createInputController', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('emits FLAP on Space, ArrowUp, KeyW, primary pointer, and Gamepad Button 0 rising edge', () => {
    const windowTarget = new EventTarget();
    const stageEl = new EventTarget() as unknown as HTMLElement;
    let gamepadPressed = false;

    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('navigator', {
      getGamepads: () => [{ buttons: [{ pressed: gamepadPressed }] }],
    });

    const actions: InputAction[] = [];
    const controller = createInputController();
    controller.attach(stageEl, (action) => actions.push(action));

    const space = makeKeyboardEvent({ code: 'Space', key: ' ' });
    windowTarget.dispatchEvent(space.event);
    expect(space.preventDefault).toHaveBeenCalledTimes(1);

    const arrowUp = makeKeyboardEvent({ code: 'ArrowUp', key: 'ArrowUp' });
    windowTarget.dispatchEvent(arrowUp.event);
    expect(arrowUp.preventDefault).toHaveBeenCalledTimes(1);

    const keyW = makeKeyboardEvent({ code: 'KeyW', key: 'w' });
    windowTarget.dispatchEvent(keyW.event);
    expect(keyW.preventDefault).not.toHaveBeenCalled();

    (stageEl as unknown as EventTarget).dispatchEvent(makePointerEvent({ button: 0, pointerType: 'mouse' }));
    (stageEl as unknown as EventTarget).dispatchEvent(makePointerEvent({ button: 2, pointerType: 'mouse' }));
    (stageEl as unknown as EventTarget).dispatchEvent(makePointerEvent({ button: 0, pointerType: 'touch' }));

    // Gamepad rising-edge check
    controller.pollGamepad();
    gamepadPressed = true;
    controller.pollGamepad();
    controller.pollGamepad(); // held frame should NOT re-fire
    gamepadPressed = false;
    controller.pollGamepad();
    gamepadPressed = true;
    controller.pollGamepad();

    expect(actions).toEqual([
      { type: 'FLAP' },
      { type: 'FLAP' },
      { type: 'FLAP' },
      { type: 'FLAP' },
      { type: 'FLAP' },
      { type: 'FLAP' },
      { type: 'FLAP' },
    ]);

    controller.detach();
  });

  it('suppresses held key repeat while still calling preventDefault on Space and ArrowUp', () => {
    const windowTarget = new EventTarget();
    const stageEl = new EventTarget() as unknown as HTMLElement;
    vi.stubGlobal('window', windowTarget);

    const actions: InputAction[] = [];
    const controller = createInputController();
    controller.attach(stageEl, (action) => actions.push(action));

    const spaceRepeat = makeKeyboardEvent({ code: 'Space', key: ' ', repeat: true });
    windowTarget.dispatchEvent(spaceRepeat.event);
    expect(spaceRepeat.preventDefault).toHaveBeenCalledTimes(1);

    const upRepeat = makeKeyboardEvent({ code: 'ArrowUp', key: 'ArrowUp', repeat: true });
    windowTarget.dispatchEvent(upRepeat.event);
    expect(upRepeat.preventDefault).toHaveBeenCalledTimes(1);

    const wRepeat = makeKeyboardEvent({ code: 'KeyW', key: 'w', repeat: true });
    windowTarget.dispatchEvent(wRepeat.event);

    expect(actions).toEqual([]);
    controller.detach();
  });

  it('ignores pointerdown originating inside [data-ui-control]', () => {
    const windowTarget = new EventTarget();
    const stageEl = new EventTarget() as unknown as HTMLElement;
    vi.stubGlobal('window', windowTarget);

    const actions: InputAction[] = [];
    const controller = createInputController();
    controller.attach(stageEl, (action) => actions.push(action));

    const controlTarget = {
      closest: (selector: string) => (selector === '[data-ui-control]' ? {} : null),
    };
    const stageTarget = {
      closest: () => null,
    };

    (stageEl as unknown as EventTarget).dispatchEvent(makePointerEvent({ target: controlTarget }));
    (stageEl as unknown as EventTarget).dispatchEvent(makePointerEvent({ target: stageTarget }));

    expect(actions).toEqual([{ type: 'FLAP' }]);
    controller.detach();
  });

  it('suppresses Space and handles A-Z, Arrows, Backspace, Enter, and Escape during INITIALS_ENTRY', () => {
    const windowTarget = new EventTarget();
    const stageEl = new EventTarget() as unknown as HTMLElement;
    vi.stubGlobal('window', windowTarget);

    const actions: InputAction[] = [];
    const controller = createInputController({
      isInitialsEntry: () => true,
    });
    controller.attach(stageEl, (action) => actions.push(action));

    const space = makeKeyboardEvent({ code: 'Space', key: ' ' });
    windowTarget.dispatchEvent(space.event);
    expect(space.preventDefault).toHaveBeenCalledTimes(1);

    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyA', key: 'a' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyM', key: 'm' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyW', key: 'W', shiftKey: true }).event);
    const up = makeKeyboardEvent({ code: 'ArrowUp', key: 'ArrowUp' });
    windowTarget.dispatchEvent(up.event);
    expect(up.preventDefault).toHaveBeenCalledTimes(1);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'ArrowDown', key: 'ArrowDown' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'ArrowLeft', key: 'ArrowLeft' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'ArrowRight', key: 'ArrowRight' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'Backspace', key: 'Backspace' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'Enter', key: 'Enter' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'Escape', key: 'Escape' }).event);

    expect(actions).toEqual([
      { type: 'INITIALS_CHAR', char: 'A' },
      { type: 'INITIALS_CHAR', char: 'M' },
      { type: 'INITIALS_CHAR', char: 'W' },
      { type: 'INITIALS_STEP', delta: 1 },
      { type: 'INITIALS_STEP', delta: -1 },
      { type: 'INITIALS_MOVE', delta: -1 },
      { type: 'INITIALS_MOVE', delta: 1 },
      { type: 'INITIALS_BACKSPACE' },
      { type: 'INITIALS_CONFIRM' },
      { type: 'ESCAPE' },
    ]);

    controller.detach();
  });

  it('emits global hotkeys and Shift+R twice within 2.0 s (ignoring > 2.0 s gaps)', () => {
    const windowTarget = new EventTarget();
    const stageEl = new EventTarget() as unknown as HTMLElement;
    vi.stubGlobal('window', windowTarget);

    let nowMs = 1000;
    const actions: InputAction[] = [];
    const controller = createInputController({
      getNowMs: () => nowMs,
      isInitialsEntry: () => false,
    });
    controller.attach(stageEl, (action) => actions.push(action));

    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyM', key: 'm' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyH', key: 'h' }).event);
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'Escape', key: 'Escape' }).event);

    // First Shift+R at 1000 ms -> nothing yet
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyR', key: 'R', shiftKey: true }).event);
    // Second Shift+R at 3500 ms (> 2000 ms later) -> expires first, starts new window
    nowMs = 3500;
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyR', key: 'R', shiftKey: true }).event);
    expect(actions.filter((a) => a.type === 'STAFF_RESET_LEADERBOARD')).toEqual([]);

    // Third Shift+R at 5200 ms (1700 ms after 3500 ms <= 2000 ms) -> emits!
    nowMs = 5200;
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'KeyR', key: 'R', shiftKey: true }).event);

    expect(actions).toEqual([
      { type: 'TOGGLE_MUTE' },
      { type: 'TOGGLE_HITBOX' },
      { type: 'ESCAPE' },
      { type: 'STAFF_RESET_LEADERBOARD' },
    ]);

    controller.detach();

    // After detach, events no longer fire
    windowTarget.dispatchEvent(makeKeyboardEvent({ code: 'Space', key: ' ' }).event);
    expect(actions).toHaveLength(4);
  });
});
