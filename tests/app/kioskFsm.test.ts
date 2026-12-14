import { describe, expect, it } from 'vitest';
import {
  createInitialKioskState,
  dispatchKioskAction,
  GAME_OVER_IDLE_TIMEOUT_SEC,
  GAME_OVER_LOCKOUT_SEC,
  INITIALS_IDLE_TIMEOUT_SEC,
  stepKioskTimers,
  TOAST_DURATION_SEC,
} from '../../src/app/kioskFsm';
import { createLeaderboardStore, SEEDED_LEADERBOARD_ENTRIES } from '../../src/storage/leaderboard';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
  };
}

describe('kioskFsm', () => {
  it('locks the spec timing constants', () => {
    expect(GAME_OVER_LOCKOUT_SEC).toBe(0.55);
    expect(INITIALS_IDLE_TIMEOUT_SEC).toBe(20);
    expect(GAME_OVER_IDLE_TIMEOUT_SEC).toBe(12);
    expect(TOAST_DURATION_SEC).toBe(2.0);
  });

  it('launches directly from ATTRACT to PLAYING on first FLAP (zero-step launch)', () => {
    const leaderboard = createLeaderboardStore(createMemoryStorage());
    const initial = createInitialKioskState({ muted: false });

    expect(initial.screen).toBe('ATTRACT');
    expect(initial.initials).toEqual(['A', 'A', 'A']);
    expect(initial.slotIndex).toBe(0);

    const next = dispatchKioskAction(initial, { type: 'FLAP' }, leaderboard);
    expect(next.state.screen).toBe('PLAYING');
    expect(next.effects.startRun).toBe(true);
    expect(next.effects.unlockAudio).toBe(true);
  });

  it('enters GAME_OVER_LOCKOUT on RUN_ENDED and ignores FLAP for 550 ms', () => {
    const leaderboard = createLeaderboardStore(createMemoryStorage());
    let state = dispatchKioskAction(createInitialKioskState(), { type: 'FLAP' }, leaderboard).state;

    // Qualifying score (> 600)
    state = dispatchKioskAction(
      state,
      {
        type: 'RUN_ENDED',
        summary: {
          finalScore: 1500,
          slices: 5,
          bestStreak: 3,
          phase: 'AFTERNOON',
          cause: 'sling_snap',
        },
      },
      leaderboard,
    ).state;

    expect(state.screen).toBe('GAME_OVER_LOCKOUT');
    expect(state.lockoutTimer).toBeCloseTo(0.55, 6);

    // Frantic FLAP and ESCAPE during lockout must be ignored
    const afterFlap = dispatchKioskAction(state, { type: 'FLAP' }, leaderboard);
    expect(afterFlap.state.screen).toBe('GAME_OVER_LOCKOUT');
    expect(afterFlap.effects.startRun).toBe(false);

    const afterEsc = dispatchKioskAction(afterFlap.state, { type: 'ESCAPE' }, leaderboard);
    expect(afterEsc.state.screen).toBe('GAME_OVER_LOCKOUT');

    // Step 0.40 s -> still in lockout
    state = stepKioskTimers(afterEsc.state, 0.4, leaderboard);
    expect(state.screen).toBe('GAME_OVER_LOCKOUT');
    expect(state.lockoutTimer).toBeCloseTo(0.15, 6);

    // Step remaining 0.15 s -> transitions to INITIALS_ENTRY because 1500 qualifies
    state = stepKioskTimers(state, 0.15, leaderboard);
    expect(state.screen).toBe('INITIALS_ENTRY');
    expect(state.idleTimer).toBe(20);
    expect(state.initials).toEqual(['A', 'A', 'A']);
    expect(state.slotIndex).toBe(0);
  });

  it('routes non-qualifying score straight from GAME_OVER_LOCKOUT to GAME_OVER', () => {
    const leaderboard = createLeaderboardStore(createMemoryStorage());
    let state = dispatchKioskAction(createInitialKioskState(), { type: 'FLAP' }, leaderboard).state;

    // 5th place seeded score is 600; 600 does NOT qualify
    state = dispatchKioskAction(
      state,
      {
        type: 'RUN_ENDED',
        summary: {
          finalScore: 600,
          slices: 2,
          bestStreak: 1,
          phase: 'MORNING',
          cause: 'rooftops',
        },
      },
      leaderboard,
    ).state;

    state = stepKioskTimers(state, 0.55, leaderboard);
    expect(state.screen).toBe('GAME_OVER');
    expect(state.idleTimer).toBe(12);
    expect(state.runSummary?.highlightedRank).toBeNull();
  });

  it('supports INITIALS_ENTRY char typing, A<->Z wrap steppers, arrow moves, backspace, and SAVE highlight', () => {
    const leaderboard = createLeaderboardStore(createMemoryStorage());
    let state = dispatchKioskAction(createInitialKioskState(), { type: 'FLAP' }, leaderboard).state;
    state = dispatchKioskAction(
      state,
      {
        type: 'RUN_ENDED',
        summary: {
          finalScore: 3500,
          slices: 11,
          bestStreak: 4,
          phase: 'GOLDEN_SUNSET',
          cause: 'thunder_cloud',
        },
      },
      leaderboard,
    ).state;
    state = stepKioskTimers(state, 0.55, leaderboard);
    expect(state.screen).toBe('INITIALS_ENTRY');

    // Step down from 'A' wraps to 'Z'
    let res = dispatchKioskAction(state, { type: 'INITIALS_STEP', delta: -1 }, leaderboard);
    expect(res.state.initials).toEqual(['Z', 'A', 'A']);
    expect(res.effects.uiTick).toBe('step');

    // Step up from 'Z' wraps to 'A'
    res = dispatchKioskAction(res.state, { type: 'INITIALS_STEP', delta: 1 }, leaderboard);
    expect(res.state.initials).toEqual(['A', 'A', 'A']);

    // Type 'O', 'M', 'Z'
    res = dispatchKioskAction(res.state, { type: 'INITIALS_CHAR', char: 'o' }, leaderboard);
    expect(res.state.initials).toEqual(['O', 'A', 'A']);
    expect(res.state.slotIndex).toBe(1);

    res = dispatchKioskAction(res.state, { type: 'INITIALS_CHAR', char: 'M' }, leaderboard);
    expect(res.state.initials).toEqual(['O', 'M', 'A']);
    expect(res.state.slotIndex).toBe(2);

    res = dispatchKioskAction(res.state, { type: 'INITIALS_CHAR', char: 'Z' }, leaderboard);
    expect(res.state.initials).toEqual(['O', 'M', 'Z']);
    expect(res.state.slotIndex).toBe(2);

    // Backspace clears slot 2 to 'A', then another backspace moves to slot 1 and clears it
    res = dispatchKioskAction(res.state, { type: 'INITIALS_BACKSPACE' }, leaderboard);
    expect(res.state.initials).toEqual(['O', 'M', 'A']);
    expect(res.state.slotIndex).toBe(2);

    res = dispatchKioskAction(res.state, { type: 'INITIALS_BACKSPACE' }, leaderboard);
    expect(res.state.initials).toEqual(['O', 'A', 'A']);
    expect(res.state.slotIndex).toBe(1);

    // Arrow move onto non-'A' slot 0 clears slot 0 in place on Backspace
    res = dispatchKioskAction(res.state, { type: 'INITIALS_MOVE', delta: -1 }, leaderboard);
    expect(res.state.slotIndex).toBe(0);
    res = dispatchKioskAction(res.state, { type: 'INITIALS_BACKSPACE' }, leaderboard);
    expect(res.state.initials).toEqual(['A', 'A', 'A']);
    expect(res.state.slotIndex).toBe(0);

    // Arrow move + per-slot stepper + char entry to complete 'OMI'
    res = dispatchKioskAction(res.state, { type: 'INITIALS_CHAR', char: 'O' }, leaderboard);
    res = dispatchKioskAction(res.state, { type: 'INITIALS_CHAR', char: 'M' }, leaderboard);
    res = dispatchKioskAction(res.state, { type: 'INITIALS_MOVE', delta: -1 }, leaderboard);
    expect(res.state.slotIndex).toBe(1);
    res = dispatchKioskAction(
      res.state,
      { type: 'INITIALS_STEP_AT', index: 2, delta: 1 },
      leaderboard,
    );
    expect(res.state.initials).toEqual(['O', 'M', 'B']);
    res = dispatchKioskAction(res.state, { type: 'INITIALS_MOVE', delta: 1 }, leaderboard);
    res = dispatchKioskAction(res.state, { type: 'INITIALS_CHAR', char: 'I' }, leaderboard);
    expect(res.state.initials).toEqual(['O', 'M', 'I']);

    // Activity resets idle timer back to 20s
    const aged = stepKioskTimers(res.state, 15, leaderboard);
    expect(aged.idleTimer).toBeCloseTo(5, 6);
    const refreshed = dispatchKioskAction(aged, { type: 'INITIALS_STEP', delta: 1 }, leaderboard);
    expect(refreshed.state.idleTimer).toBe(20);
    const backToOmi = dispatchKioskAction(
      refreshed.state,
      { type: 'INITIALS_STEP', delta: -1 },
      leaderboard,
    );

    // FLAP in INITIALS_ENTRY must be ignored
    const afterFlap = dispatchKioskAction(backToOmi.state, { type: 'FLAP' }, leaderboard);
    expect(afterFlap.state.screen).toBe('INITIALS_ENTRY');

    // SAVE confirms, plays confirm tick, persists to leaderboard, highlights rank 1 (index 1)
    const saved = dispatchKioskAction(afterFlap.state, { type: 'INITIALS_CONFIRM' }, leaderboard);
    expect(saved.state.screen).toBe('GAME_OVER');
    expect(saved.state.idleTimer).toBe(12);
    expect(saved.effects.uiTick).toBe('confirm');
    expect(saved.effects.leaderboardChanged).toBe(true);
    expect(saved.state.runSummary?.highlightedRank).toBe(1);
    expect(leaderboard.getEntries()[1]).toEqual({
      initials: 'OMI',
      score: 3500,
      slices: 11,
      phase: 'GOLDEN_SUNSET',
    });
  });

  it('discards unsaved initials on SKIP / Escape or 20 s idle timeout', () => {
    const leaderboard = createLeaderboardStore(createMemoryStorage());
    let state = dispatchKioskAction(createInitialKioskState(), { type: 'FLAP' }, leaderboard).state;
    state = dispatchKioskAction(
      state,
      {
        type: 'RUN_ENDED',
        summary: {
          finalScore: 5000,
          slices: 15,
          bestStreak: 5,
          phase: 'NEON_NIGHT',
          cause: 'rival_kite',
        },
      },
      leaderboard,
    ).state;
    state = stepKioskTimers(state, 0.55, leaderboard);
    state = dispatchKioskAction(state, { type: 'INITIALS_CHAR', char: 'X' }, leaderboard).state;

    // Escape discards and enters GAME_OVER without saving
    const skipped = dispatchKioskAction(state, { type: 'ESCAPE' }, leaderboard);
    expect(skipped.state.screen).toBe('GAME_OVER');
    expect(skipped.state.idleTimer).toBe(12);
    expect(skipped.state.runSummary?.highlightedRank).toBeNull();
    expect(leaderboard.getEntries()).toEqual(SEEDED_LEADERBOARD_ENTRIES);

    // Also verify INITIALS_SKIP button and 20 s idle timeout -> ATTRACT
    let idleState = dispatchKioskAction(
      createInitialKioskState(),
      { type: 'FLAP' },
      leaderboard,
    ).state;
    idleState = dispatchKioskAction(
      idleState,
      {
        type: 'RUN_ENDED',
        summary: {
          finalScore: 5000,
          slices: 15,
          bestStreak: 5,
          phase: 'NEON_NIGHT',
          cause: 'rival_kite',
        },
      },
      leaderboard,
    ).state;
    idleState = stepKioskTimers(idleState, 0.55, leaderboard);
    idleState = dispatchKioskAction(idleState, { type: 'INITIALS_CHAR', char: 'Y' }, leaderboard).state;

    const skipBtn = dispatchKioskAction(idleState, { type: 'INITIALS_SKIP' }, leaderboard);
    expect(skipBtn.state.screen).toBe('GAME_OVER');

    idleState = stepKioskTimers(idleState, 20, leaderboard);
    expect(idleState.screen).toBe('ATTRACT');
    expect(leaderboard.getEntries()).toEqual(SEEDED_LEADERBOARD_ENTRIES);
  });

  it('supports GAME_OVER FLAP -> PLAYING, Escape -> ATTRACT, and 12 s idle -> ATTRACT', () => {
    const leaderboard = createLeaderboardStore(createMemoryStorage());
    const enterGameOver = () => {
      let s = dispatchKioskAction(createInitialKioskState(), { type: 'FLAP' }, leaderboard).state;
      s = dispatchKioskAction(
        s,
        {
          type: 'RUN_ENDED',
          summary: {
            finalScore: 200,
            slices: 0,
            bestStreak: 0,
            phase: 'MORNING',
            cause: 'rooftops',
          },
        },
        leaderboard,
      ).state;
      return stepKioskTimers(s, 0.55, leaderboard);
    };

    const s1 = enterGameOver();
    const relaunched = dispatchKioskAction(s1, { type: 'FLAP' }, leaderboard);
    expect(relaunched.state.screen).toBe('PLAYING');
    expect(relaunched.effects.startRun).toBe(true);

    const s2 = enterGameOver();
    const escaped = dispatchKioskAction(s2, { type: 'ESCAPE' }, leaderboard);
    expect(escaped.state.screen).toBe('ATTRACT');

    const s3 = enterGameOver();
    const timedOut = stepKioskTimers(s3, 12, leaderboard);
    expect(timedOut.screen).toBe('ATTRACT');
  });

  it('triggers STAFF_RESET_LEADERBOARD only in ATTRACT with a 2.0 s toast and preserves TOGGLE_MUTE/TOGGLE_HITBOX rules', () => {
    const leaderboard = createLeaderboardStore(createMemoryStorage());
    leaderboard.addEntry({ initials: 'ACE', score: 9000, slices: 20, phase: 'NEON_NIGHT' });
    expect(leaderboard.getBestScore()).toBe(9000);

    // Ignored while PLAYING
    const playing = dispatchKioskAction(createInitialKioskState(), { type: 'FLAP' }, leaderboard).state;
    const resetInPlaying = dispatchKioskAction(
      playing,
      { type: 'STAFF_RESET_LEADERBOARD' },
      leaderboard,
    );
    expect(resetInPlaying.effects.leaderboardChanged).toBe(false);
    expect(resetInPlaying.state.toastMessage).toBeNull();
    expect(leaderboard.getBestScore()).toBe(9000);

    // Toggle hitbox & mute in PLAYING without altering screen
    const hitboxInPlaying = dispatchKioskAction(
      playing,
      { type: 'TOGGLE_HITBOX' },
      leaderboard,
    );
    expect(hitboxInPlaying.state.screen).toBe('PLAYING');
    expect(hitboxInPlaying.state.showHitboxes).toBe(true);

    const muteInPlaying = dispatchKioskAction(
      hitboxInPlaying.state,
      { type: 'TOGGLE_MUTE' },
      leaderboard,
    );
    expect(muteInPlaying.state.screen).toBe('PLAYING');
    expect(muteInPlaying.state.muted).toBe(true);
    expect(muteInPlaying.effects.mutedChangedTo).toBe(true);

    // TOGGLE_HITBOX ignored in GAME_OVER, TOGGLE_MUTE works in GAME_OVER
    let gameOver = dispatchKioskAction(
      muteInPlaying.state,
      {
        type: 'RUN_ENDED',
        summary: {
          finalScore: 100,
          slices: 0,
          bestStreak: 0,
          phase: 'MORNING',
          cause: 'rooftops',
        },
      },
      leaderboard,
    ).state;
    gameOver = stepKioskTimers(gameOver, 0.55, leaderboard);
    expect(gameOver.screen).toBe('GAME_OVER');

    const hitboxIgnored = dispatchKioskAction(gameOver, { type: 'TOGGLE_HITBOX' }, leaderboard);
    expect(hitboxIgnored.state.showHitboxes).toBe(true);

    const unmuted = dispatchKioskAction(hitboxIgnored.state, { type: 'TOGGLE_MUTE' }, leaderboard);
    expect(unmuted.state.muted).toBe(false);
    expect(unmuted.effects.mutedChangedTo).toBe(false);

    // STAFF_RESET_LEADERBOARD triggers in ATTRACT
    const attract = dispatchKioskAction(unmuted.state, { type: 'ESCAPE' }, leaderboard).state;
    expect(attract.screen).toBe('ATTRACT');

    const resetInAttract = dispatchKioskAction(
      attract,
      { type: 'STAFF_RESET_LEADERBOARD' },
      leaderboard,
    );
    expect(resetInAttract.state.screen).toBe('ATTRACT');
    expect(resetInAttract.effects.leaderboardChanged).toBe(true);
    expect(resetInAttract.state.toastMessage).toBe('Leaderboard reset');
    expect(resetInAttract.state.toastTimer).toBe(2.0);
    expect(leaderboard.getEntries()).toEqual(SEEDED_LEADERBOARD_ENTRIES);

    // Toast expires after 2.0 s
    const afterToast = stepKioskTimers(resetInAttract.state, 2.0, leaderboard);
    expect(afterToast.toastMessage).toBeNull();
    expect(afterToast.toastTimer).toBe(0);
  });
});
