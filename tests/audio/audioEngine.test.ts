import { describe, expect, it, vi } from 'vitest';
import { createRunState } from '../../src/core/simulation';
import type { RunEvent, RunState } from '../../src/core/types';
import { createAudioEngine, MUTE_STORAGE_KEY } from '../../src/audio/audioEngine';

interface RecordedParamCall {
  method: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime' | 'setTargetAtTime';
  value: number;
  time: number;
  timeConstant?: number;
}

class MockAudioParam {
  value: number;
  readonly calls: RecordedParamCall[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime = vi.fn((value: number, startTime: number) => {
    this.value = value;
    this.calls.push({ method: 'setValueAtTime', value, time: startTime });
    return this;
  });

  linearRampToValueAtTime = vi.fn((value: number, endTime: number) => {
    this.value = value;
    this.calls.push({ method: 'linearRampToValueAtTime', value, time: endTime });
    return this;
  });

  exponentialRampToValueAtTime = vi.fn((value: number, endTime: number) => {
    this.value = value;
    this.calls.push({ method: 'exponentialRampToValueAtTime', value, time: endTime });
    return this;
  });

  setTargetAtTime = vi.fn((target: number, startTime: number, timeConstant: number) => {
    this.value = target;
    this.calls.push({ method: 'setTargetAtTime', value: target, time: startTime, timeConstant });
    return this;
  });

  cancelScheduledValues = vi.fn(() => this);
}

class MockAudioNode {
  readonly connectedTo: unknown[] = [];
  readonly connect = vi.fn((dest: unknown) => {
    this.connectedTo.push(dest);
    return dest;
  });
  readonly disconnect = vi.fn();
}

class MockGainNode extends MockAudioNode {
  readonly gain: MockAudioParam;
  constructor(initial = 1) {
    super();
    this.gain = new MockAudioParam(initial);
  }
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockAudioParam(350);
  readonly Q = new MockAudioParam(1);
}

class MockDynamicsCompressorNode extends MockAudioNode {
  readonly threshold = new MockAudioParam(-24);
  readonly knee = new MockAudioParam(30);
  readonly ratio = new MockAudioParam(12);
  readonly attack = new MockAudioParam(0.003);
  readonly release = new MockAudioParam(0.25);
}

class MockOscillatorNode extends MockAudioNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockAudioParam(440);
  onended: (() => void) | null = null;
  readonly start = vi.fn();
  readonly stop = vi.fn();
}

class MockBufferSourceNode extends MockAudioNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  onended: (() => void) | null = null;
  readonly start = vi.fn();
  readonly stop = vi.fn();
}

function createMockAudioContext() {
  const oscillators: MockOscillatorNode[] = [];
  const bufferSources: MockBufferSourceNode[] = [];
  const gains: MockGainNode[] = [];
  const filters: MockBiquadFilterNode[] = [];
  const compressors: MockDynamicsCompressorNode[] = [];
  const buffers: Array<{ channels: number; length: number; sampleRate: number; data: Float32Array }> = [];

  const ctx = {
    currentTime: 10,
    sampleRate: 44100,
    state: 'suspended' as AudioContextState,
    destination: { kind: 'destination' } as unknown as AudioDestinationNode,

    createGain: vi.fn(() => {
      const node = new MockGainNode(1);
      gains.push(node);
      return node;
    }),

    createBiquadFilter: vi.fn(() => {
      const node = new MockBiquadFilterNode();
      filters.push(node);
      return node;
    }),

    createDynamicsCompressor: vi.fn(() => {
      const node = new MockDynamicsCompressorNode();
      compressors.push(node);
      return node;
    }),

    createOscillator: vi.fn(() => {
      const node = new MockOscillatorNode();
      oscillators.push(node);
      return node;
    }),

    createBufferSource: vi.fn(() => {
      const node = new MockBufferSourceNode();
      bufferSources.push(node);
      return node;
    }),

    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      buffers.push({ channels, length, sampleRate, data });
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    }),

    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),

    suspend: vi.fn(async () => {
      ctx.state = 'suspended';
    }),

    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    raw: ctx,
    oscillators,
    bufferSources,
    gains,
    filters,
    compressors,
    buffers,
  };
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
    dump: () => Object.fromEntries(map.entries()),
  };
}

function makeState(overrides: Partial<RunState> = {}): RunState {
  const base = createRunState(101);
  return {
    ...base,
    ...overrides,
    rig: {
      ...base.rig,
      ...(overrides.rig ?? {}),
    },
  };
}

describe('createAudioEngine', () => {
  it('lazily creates AudioContext on unlock() and degrades safely when Web Audio is unavailable', () => {
    const createContextNull = vi.fn(() => null);
    const noopEngine = createAudioEngine({ createContext: createContextNull, storage: null });
    expect(createContextNull).not.toHaveBeenCalled();

    noopEngine.unlock();
    expect(createContextNull).toHaveBeenCalledTimes(1);
    expect(() => {
      noopEngine.setMuted(true);
      noopEngine.syncRun(makeState(), [{ type: 'TAP', kiteY: 220 }], true);
      noopEngine.playUiTick('confirm');
      noopEngine.setVisibilitySuspended(true);
      noopEngine.dispose();
    }).not.toThrow();

    const mock = createMockAudioContext();
    const createContext = vi.fn(() => mock.ctx);
    const engine = createAudioEngine({ createContext, storage: null });
    expect(createContext).not.toHaveBeenCalled();

    engine.unlock();
    engine.unlock(); // idempotent
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(mock.raw.resume).toHaveBeenCalled();

    // Shared 2.0s noise buffer & Master Bus compressor parameters
    expect(mock.buffers).toHaveLength(1);
    expect(mock.buffers[0]?.length).toBe(44100 * 2);
    expect(mock.compressors).toHaveLength(1);
    expect(mock.compressors[0]?.threshold.value).toBe(-12);
    expect(mock.compressors[0]?.knee.value).toBe(6);
    expect(mock.compressors[0]?.ratio.value).toBe(12);
    expect(mock.compressors[0]?.attack.value).toBeCloseTo(0.003, 5);
    expect(mock.compressors[0]?.release.value).toBeCloseTo(0.1, 5);
    expect(mock.compressors[0]?.connectedTo).toContain(mock.raw.destination);

    // Looped wind bed started
    expect(mock.bufferSources.some((src) => src.loop)).toBe(true);
    engine.dispose();
  });

  it('emits zero SFX during ATTRACT (isActivePlay = false) and modulates wind bed safely in PLAY', () => {
    const mock = createMockAudioContext();
    const engine = createAudioEngine({ createContext: () => mock.ctx, storage: null });
    engine.unlock();

    const initialOscCount = mock.oscillators.length;
    const initialSourceCount = mock.bufferSources.length;

    const events: RunEvent[] = [
      { type: 'TAP', kiteY: 220 },
      { type: 'SLICE', kiteId: 1, x: 240, y: 200, streakCount: 2, multiplier: 2, pointsAwarded: 200 },
      { type: 'GAME_OVER', cause: 'rooftops', x: 240, y: 467, finalScore: 500 },
    ];
    engine.syncRun(makeState({ scrollSpeed: 430 }), events, false);

    // Zero one-shot SFX scheduled during ATTRACT
    expect(mock.oscillators).toHaveLength(initialOscCount);
    expect(mock.bufferSources).toHaveLength(initialSourceCount);

    // Wind gain ramps to 0 during ATTRACT
    const windGain = mock.gains.find((g) =>
      g.gain.calls.some((c) => c.method === 'setTargetAtTime' && c.value === 0),
    );
    expect(windGain).toBeDefined();

    // During active play with max scrollSpeed (520 px/s overdrive ceiling) and max dive, wind gain stays <= 0.075
    engine.syncRun(
      makeState({
        scrollSpeed: 430,
        rig: { ...makeState().rig, kiteVy: 0 },
      }),
      [],
      true,
    );
    const gainAt430 = mock.gains
      .flatMap((g) => g.gain.calls)
      .filter((c) => c.method === 'setTargetAtTime' && c.value > 0)
      .at(-1)?.value;

    engine.syncRun(
      makeState({
        scrollSpeed: 520,
        rig: { ...makeState().rig, kiteVy: 0 },
      }),
      [],
      true,
    );
    const gainAt520 = mock.gains
      .flatMap((g) => g.gain.calls)
      .filter((c) => c.method === 'setTargetAtTime' && c.value > 0)
      .at(-1)?.value;

    expect(gainAt430).toBeDefined();
    expect(gainAt520).toBeDefined();
    expect(gainAt520!).toBeGreaterThan(gainAt430!);
    expect(gainAt520!).toBeCloseTo(0.052, 6);

    engine.syncRun(
      makeState({
        scrollSpeed: 520,
        rig: { ...makeState().rig, kiteVy: 540 },
      }),
      [],
      true,
    );
    const windCalls = mock.gains
      .flatMap((g) => g.gain.calls)
      .filter((c) => c.method === 'setTargetAtTime' && c.value > 0);
    expect(windCalls.length).toBeGreaterThan(0);
    for (const c of windCalls) {
      expect(c.value).toBeLessThanOrEqual(0.075);
    }

    engine.dispose();
  });

  it('schedules all 7 RunEvents, rising-edge Hog squeak, and UI ticks without square or sawtooth waveforms', () => {
    const mock = createMockAudioContext();
    let nowMs = 10_000;
    const engine = createAudioEngine({
      createContext: () => mock.ctx,
      storage: null,
      getNowMs: () => nowMs,
    });
    engine.unlock();

    const base = makeState();
    const events: RunEvent[] = [
      { type: 'TAP', kiteY: 220 },
      { type: 'SLING_SNAP', tension: 0.9 },
      { type: 'SLICE', kiteId: 1, x: 240, y: 200, streakCount: 4, multiplier: 4, pointsAwarded: 400 },
      { type: 'MULTI_SLICE', swoopCount: 3, bonusPoints: 300, x: 240, y: 200 },
      { type: 'LAUNCH_TELEGRAPH', kiteId: 2, kind: 'HAZARD', anchorX: 960 },
      { type: 'SKY_PHASE_CHANGE', phase: 'GOLDEN_SUNSET' },
      { type: 'GAME_OVER', cause: 'thunder_cloud', x: 240, y: 90, finalScore: 2200 },
    ];

    engine.syncRun(
      { ...base, rig: { ...base.rig, tension: 0.9 } },
      events,
      true,
    );
    nowMs += 300;
    engine.syncRun(
      base,
      [{ type: 'LAUNCH_TELEGRAPH', kiteId: 3, kind: 'TARGET', anchorX: 960 }],
      true,
    );
    engine.playUiTick('step');
    engine.playUiTick('confirm');

    expect(mock.oscillators.length).toBeGreaterThan(10);
    for (const osc of mock.oscillators) {
      expect(osc.type).not.toBe('square');
      expect(osc.type).not.toBe('sawtooth');
    }

    // Verify 4th-streak SLICE includes Raag Bhupali G5 (783.99 Hz)
    const hasG5 = mock.oscillators.some((osc) =>
      osc.frequency.calls.some((c) => Math.abs(c.value - 783.99) < 0.1) ||
      Math.abs(osc.frequency.value - 783.99) < 0.1,
    );
    expect(hasG5).toBe(true);

    // Verify >= 4 ms attack ramps on envelope gains
    const envelopeGains = mock.gains.filter((g) =>
      g.gain.calls.some((c) => c.method === 'linearRampToValueAtTime' && c.value > 0),
    );
    expect(envelopeGains.length).toBeGreaterThan(0);
    for (const g of envelopeGains) {
      const startCall = g.gain.calls.find((c) => c.method === 'setValueAtTime');
      const attackCall = g.gain.calls.find(
        (c) => c.method === 'linearRampToValueAtTime' && c.value > 0,
      );
      if (startCall && attackCall) {
        expect(attackCall.time - startCall.time).toBeGreaterThanOrEqual(0.004 - 1e-6);
      }
    }

    engine.dispose();
  });

  it('enforces per-cue cooldowns and rising-edge tension squeak cooldown', () => {
    const mock = createMockAudioContext();
    let nowMs = 1000;
    const engine = createAudioEngine({
      createContext: () => mock.ctx,
      storage: null,
      getNowMs: () => nowMs,
    });
    engine.unlock();

    // TAP cooldown is 45 ms
    engine.syncRun(makeState(), [{ type: 'TAP', kiteY: 200 }], true);
    const afterFirstTap = mock.oscillators.length;

    nowMs += 20;
    engine.syncRun(makeState(), [{ type: 'TAP', kiteY: 200 }], true);
    expect(mock.oscillators).toHaveLength(afterFirstTap); // suppressed inside 45 ms

    nowMs += 30; // total 50 ms >= 45 ms
    engine.syncRun(makeState(), [{ type: 'TAP', kiteY: 200 }], true);
    expect(mock.oscillators.length).toBeGreaterThan(afterFirstTap);

    // Rising-edge Hog squeak (tension >= 0.85) + 2500 ms cooldown
    const base = makeState();
    const oscBeforeSqueak = mock.oscillators.length;
    engine.syncRun({ ...base, rig: { ...base.rig, tension: 0.9 } }, [], true);
    const oscAfterFirstSqueak = mock.oscillators.length;
    expect(oscAfterFirstSqueak).toBeGreaterThan(oscBeforeSqueak);

    // Drops < 0.85 then rises again inside 2500 ms -> suppressed
    engine.syncRun({ ...base, rig: { ...base.rig, tension: 0.5 } }, [], true);
    nowMs += 1000;
    engine.syncRun({ ...base, rig: { ...base.rig, tension: 0.9 } }, [], true);
    expect(mock.oscillators).toHaveLength(oscAfterFirstSqueak);

    // Held >= 0.85 does NOT re-trigger even after cooldown (> 2500 ms)
    nowMs += 3000;
    engine.syncRun({ ...base, rig: { ...base.rig, tension: 0.95 } }, [], true);
    expect(mock.oscillators).toHaveLength(oscAfterFirstSqueak);

    // Drops < 0.85 then rises again after cooldown -> fires
    engine.syncRun({ ...base, rig: { ...base.rig, tension: 0.5 } }, [], true);
    nowMs += 2600;
    engine.syncRun({ ...base, rig: { ...base.rig, tension: 0.9 } }, [], true);
    expect(mock.oscillators.length).toBeGreaterThan(oscAfterFirstSqueak);

    engine.dispose();
  });

  it('caps active voices at 12 by dropping low-priority cues while preserving SLICE and GAME_OVER', () => {
    const mock = createMockAudioContext();
    let nowMs = 1000;
    const engine = createAudioEngine({
      createContext: () => mock.ctx,
      storage: null,
      getNowMs: () => nowMs,
    });
    engine.unlock();

    // Fill all 12 active voice slots with TAP cues (spaced > 45 ms cooldown)
    for (let i = 0; i < 12; i++) {
      nowMs += 100;
      engine.syncRun(makeState(), [{ type: 'TAP', kiteY: 200 }], true);
    }

    const oscAtCap = mock.oscillators.length;
    const srcAtCap = mock.bufferSources.length;

    // 13th low-priority TAP / SLING_SNAP / LAUNCH_TELEGRAPH is dropped
    nowMs += 300;
    engine.syncRun(
      makeState(),
      [
        { type: 'TAP', kiteY: 200 },
        { type: 'SLING_SNAP', tension: 0.8 },
        { type: 'LAUNCH_TELEGRAPH', kiteId: 1, kind: 'HAZARD', anchorX: 960 },
      ],
      true,
    );
    expect(mock.oscillators).toHaveLength(oscAtCap);
    expect(mock.bufferSources).toHaveLength(srcAtCap);

    // High-priority SLICE and GAME_OVER still play at 12-voice saturation
    nowMs += 300;
    engine.syncRun(
      makeState(),
      [{ type: 'SLICE', kiteId: 2, x: 240, y: 200, streakCount: 1, multiplier: 1, pointsAwarded: 100 }],
      true,
    );
    expect(mock.oscillators.length).toBeGreaterThan(oscAtCap);

    const oscAfterSlice = mock.oscillators.length;
    nowMs += 300;
    engine.syncRun(
      makeState(),
      [{ type: 'GAME_OVER', cause: 'sling_snap', x: 240, y: 220, finalScore: 900 }],
      true,
    );
    expect(mock.oscillators.length).toBeGreaterThan(oscAfterSlice);

    // Firing onended frees slots and disconnects nodes
    for (const osc of mock.oscillators) {
      osc.onended?.();
    }
    for (const src of mock.bufferSources) {
      if (!src.loop) {
        src.onended?.();
      }
    }

    const oscAfterCleanup = mock.oscillators.length;
    nowMs += 300;
    engine.syncRun(makeState(), [{ type: 'TAP', kiteY: 200 }], true);
    expect(mock.oscillators.length).toBeGreaterThan(oscAfterCleanup);

    engine.dispose();
  });

  it('persists mute under patang_muted_v1 and handles visibilitychange suspend/resume', () => {
    const mock = createMockAudioContext();
    const storage = createMemoryStorage({ [MUTE_STORAGE_KEY]: 'true' });

    const engine = createAudioEngine({
      createContext: () => mock.ctx,
      storage,
    });
    expect(engine.isMuted()).toBe(true);
    engine.unlock();

    // While muted, SFX and UI ticks are suppressed
    const oscBeforeMuted = mock.oscillators.length;
    engine.syncRun(makeState(), [{ type: 'SLICE', kiteId: 1, x: 240, y: 200, streakCount: 1, multiplier: 1, pointsAwarded: 100 }], true);
    engine.playUiTick('confirm');
    expect(mock.oscillators).toHaveLength(oscBeforeMuted);

    // Unmute persists and restores master gain
    engine.setMuted(false);
    expect(engine.isMuted()).toBe(false);
    expect(storage.setItem).toHaveBeenCalledWith(MUTE_STORAGE_KEY, 'false');

    // Visibility hidden suspends context; visible resumes
    engine.setVisibilitySuspended(true);
    expect(mock.raw.suspend).toHaveBeenCalledTimes(1);
    const oscWhileHidden = mock.oscillators.length;
    engine.playUiTick('step');
    expect(mock.oscillators).toHaveLength(oscWhileHidden);

    engine.setVisibilitySuspended(false);
    expect(mock.raw.resume).toHaveBeenCalled();

    engine.dispose();
    expect(mock.raw.close).toHaveBeenCalledTimes(1);
  });
});
