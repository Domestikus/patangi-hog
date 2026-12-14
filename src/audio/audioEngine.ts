import { OVERDRIVE, PHYSICS } from '../core/constants';
import type { GameOverCause, RunEvent, RunState, SkyPhase } from '../core/types';

export const MUTE_STORAGE_KEY = 'patang_muted_v1';

const MASTER_GAIN = 0.72;
const MAX_ACTIVE_VOICES = 12;
const MIN_RAMP_SEC = 0.004;
const NOISE_BUFFER_DURATION_SEC = 2.0;

// Raag Bhupali pentatonic frequencies (Hz)
const NOTE_C5 = 523.25;
const NOTE_D5 = 587.33;
const NOTE_E5 = 659.25;
const NOTE_G5 = 783.99;
const NOTE_A5 = 880.0;
const NOTE_C6 = 1046.5;
const NOTE_E6 = 1318.51;
const NOTE_G6 = 1567.98;

const SLICE_STREAK_NOTES = [NOTE_C5, NOTE_D5, NOTE_E5, NOTE_G5, NOTE_A5] as const;

const COOLDOWN_MS = {
  TAP: 45,
  SLING_SNAP: 180,
  SLICE: 30,
  LAUNCH_TELEGRAPH: 160,
  HOG_TENSION_SQUEAK: 2500,
} as const;

type CooldownCue = keyof typeof COOLDOWN_MS;
type SafeWaveform = 'sine' | 'triangle';

export interface AudioEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  syncRun(state: RunState, events: readonly RunEvent[], isActivePlay: boolean): void;
  playUiTick(kind: 'step' | 'confirm'): void;
  setVisibilitySuspended(hidden: boolean): void;
  dispose(): void;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface AudioEngineOptions {
  createContext?: () => AudioContext | null;
  storage?: StorageLike | null;
  getNowMs?: () => number;
}

interface GraphNodes {
  ctx: AudioContext;
  masterGain: GainNode;
  sfxBus: GainNode;
  windSource: AudioBufferSourceNode;
  windFilter: BiquadFilterNode;
  windGain: GainNode;
  compressor: DynamicsCompressorNode;
  noiseBuffer: AudioBuffer;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function defaultCreateContext(): AudioContext | null {
  if (typeof globalThis === 'undefined') {
    return null;
  }
  const ctor =
    (globalThis as { AudioContext?: typeof AudioContext }).AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof ctor !== 'function') {
    return null;
  }
  try {
    return new ctor();
  } catch {
    return null;
  }
}

function loadMutedState(storage: StorageLike | null): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveMutedState(storage: StorageLike | null, muted: boolean): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Safe no-op when storage is blocked
  }
}

function safeContextTransition(fn: (() => Promise<void>) | undefined): void {
  if (typeof fn !== 'function') {
    return;
  }
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Ignore autoplay policy or lifecycle transition errors
  }
}

/**
 * Creates the procedural Raag Bhupali Web Audio engine with lazy AudioContext
 * creation, velocity-scaled wind bed, voice ceiling, and mute persistence.
 */
export function createAudioEngine(options: AudioEngineOptions = {}): AudioEngine {
  const createContext = options.createContext ?? defaultCreateContext;
  const storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
  const getNowMs = options.getNowMs ?? (() => Date.now());

  let muted = loadMutedState(storage);
  let visibilitySuspended = false;
  let disposed = false;
  let unlockAttempted = false;
  let graph: GraphNodes | null = null;
  let activeVoices = 0;
  let prevHighTension = false;
  const lastPlayedAt: Partial<Record<CooldownCue, number>> = {};

  function buildAudioGraph(ctx: AudioContext): GraphNodes {
    const sampleRate = ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
    const bufferLength = Math.floor(sampleRate * NOISE_BUFFER_DURATION_SEC);
    const noiseBuffer = ctx.createBuffer(1, bufferLength, sampleRate);
    const channelData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferLength; i++) {
      channelData[i] = Math.random() * 2 - 1;
    }

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = 1;

    const masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : MASTER_GAIN;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 6;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.1;

    const windSource = ctx.createBufferSource();
    windSource.buffer = noiseBuffer;
    windSource.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.Q.value = 1.4;
    windFilter.frequency.value = 260;

    const windGain = ctx.createGain();
    windGain.gain.value = 0;

    sfxBus.connect(masterGain);
    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    windSource.start(ctx.currentTime);

    return {
      ctx,
      masterGain,
      sfxBus,
      windSource,
      windFilter,
      windGain,
      compressor,
      noiseBuffer,
    };
  }

  function canSchedule(highPriority: boolean): boolean {
    if (!graph || disposed || muted || visibilitySuspended) {
      return false;
    }
    if (!highPriority && activeVoices >= MAX_ACTIVE_VOICES) {
      return false;
    }
    return true;
  }

  function isOffCooldown(cue: CooldownCue, nowMs: number): boolean {
    const prev = lastPlayedAt[cue];
    if (prev !== undefined && nowMs - prev < COOLDOWN_MS[cue]) {
      return false;
    }
    lastPlayedAt[cue] = nowMs;
    return true;
  }

  function scheduleEnvelope(
    gainNode: GainNode,
    startTime: number,
    durationSec: number,
    peakGain: number,
    attackSec = 0.005,
  ): void {
    const safeAttack = Math.max(MIN_RAMP_SEC, Math.min(attackSec, durationSec * 0.45));
    const endTime = startTime + Math.max(safeAttack + MIN_RAMP_SEC, durationSec);
    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + safeAttack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, endTime);
  }

  function beginVoice(): () => void {
    activeVoices += 1;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        activeVoices = Math.max(0, activeVoices - 1);
      }
    };
  }

  function playTone(
    nodes: GraphNodes,
    opts: {
      waveform: SafeWaveform;
      startTime: number;
      durationSec: number;
      peakGain: number;
      attackSec?: number;
      startFreq: number;
      endFreq?: number;
      midFreq?: { freq: number; atRatio: number };
      filter?: { type: BiquadFilterType; freq: number; endFreq?: number; q?: number };
      onVoiceDone?: () => void;
    },
  ): void {
    const osc = nodes.ctx.createOscillator();
    osc.type = opts.waveform;
    osc.frequency.setValueAtTime(opts.startFreq, opts.startTime);
    if (opts.midFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        opts.midFreq.freq,
        opts.startTime + opts.durationSec * opts.midFreq.atRatio,
      );
    }
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(opts.endFreq, opts.startTime + opts.durationSec);
    }

    const env = nodes.ctx.createGain();
    scheduleEnvelope(env, opts.startTime, opts.durationSec, opts.peakGain, opts.attackSec);

    let filterNode: BiquadFilterNode | null = null;
    if (opts.filter) {
      filterNode = nodes.ctx.createBiquadFilter();
      filterNode.type = opts.filter.type;
      filterNode.Q.value = opts.filter.q ?? 1;
      filterNode.frequency.setValueAtTime(opts.filter.freq, opts.startTime);
      if (opts.filter.endFreq !== undefined) {
        filterNode.frequency.exponentialRampToValueAtTime(
          opts.filter.endFreq,
          opts.startTime + opts.durationSec,
        );
      }
      osc.connect(filterNode);
      filterNode.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(nodes.sfxBus);

    osc.onended = () => {
      osc.disconnect();
      filterNode?.disconnect();
      env.disconnect();
      opts.onVoiceDone?.();
    };

    osc.start(opts.startTime);
    osc.stop(opts.startTime + opts.durationSec);
  }

  function playNoise(
    nodes: GraphNodes,
    opts: {
      startTime: number;
      durationSec: number;
      peakGain: number;
      attackSec?: number;
      filterType: BiquadFilterType;
      startFreq: number;
      endFreq?: number;
      q?: number;
      onVoiceDone?: () => void;
    },
  ): void {
    const src = nodes.ctx.createBufferSource();
    src.buffer = nodes.noiseBuffer;

    const filter = nodes.ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.Q.value = opts.q ?? 1;
    filter.frequency.setValueAtTime(opts.startFreq, opts.startTime);
    if (opts.endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(opts.endFreq, opts.startTime + opts.durationSec);
    }

    const env = nodes.ctx.createGain();
    scheduleEnvelope(env, opts.startTime, opts.durationSec, opts.peakGain, opts.attackSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(nodes.sfxBus);

    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      env.disconnect();
      opts.onVoiceDone?.();
    };

    src.start(opts.startTime);
    src.stop(opts.startTime + opts.durationSec);
  }

  function playTap(nodes: GraphNodes): void {
    const now = nodes.ctx.currentTime;
    const jitter = 0.95 + Math.random() * 0.1;
    const releaseVoice = beginVoice();

    playNoise(nodes, {
      startTime: now,
      durationSec: 0.075,
      peakGain: 0.14,
      attackSec: 0.005,
      filterType: 'bandpass',
      startFreq: 900 * jitter,
      endFreq: 1650 * jitter,
      q: 2.2,
    });
    playTone(nodes, {
      waveform: 'triangle',
      startTime: now,
      durationSec: 0.075,
      peakGain: 0.24,
      attackSec: 0.005,
      startFreq: 190 * jitter,
      endFreq: 95 * jitter,
      onVoiceDone: releaseVoice,
    });
  }

  function playSlingSnap(nodes: GraphNodes): void {
    const now = nodes.ctx.currentTime;
    const releaseVoice = beginVoice();

    playTone(nodes, {
      waveform: 'triangle',
      startTime: now,
      durationSec: 0.11,
      peakGain: 0.22,
      attackSec: MIN_RAMP_SEC,
      startFreq: 320,
      endFreq: 175,
      filter: { type: 'lowpass', freq: 2200 },
      onVoiceDone: releaseVoice,
    });
    playTone(nodes, {
      waveform: 'sine',
      startTime: now,
      durationSec: 0.11,
      peakGain: 0.08,
      attackSec: MIN_RAMP_SEC,
      startFreq: 640,
      endFreq: 350,
      filter: { type: 'lowpass', freq: 2200 },
    });
  }

  function playSlice(nodes: GraphNodes, streakCount: number): void {
    const now = nodes.ctx.currentTime;
    const noteIndex = clamp(Math.floor(streakCount) - 1, 0, SLICE_STREAK_NOTES.length - 1);
    const rootFreq = SLICE_STREAK_NOTES[noteIndex] ?? NOTE_C5;
    const releaseVoice = beginVoice();

    playNoise(nodes, {
      startTime: now,
      durationSec: 0.045,
      peakGain: 0.16,
      attackSec: MIN_RAMP_SEC,
      filterType: 'highpass',
      startFreq: 2800,
    });
    playTone(nodes, {
      waveform: 'triangle',
      startTime: now,
      durationSec: 0.26,
      peakGain: 0.32,
      attackSec: MIN_RAMP_SEC,
      startFreq: rootFreq,
      onVoiceDone: releaseVoice,
    });
    playTone(nodes, {
      waveform: 'sine',
      startTime: now,
      durationSec: 0.26,
      peakGain: 0.14,
      attackSec: MIN_RAMP_SEC,
      startFreq: rootFreq * 2,
    });
  }

  function playMultiSlice(nodes: GraphNodes, swoopCount: number): void {
    const now = nodes.ctx.currentTime;
    const notes =
      swoopCount >= 3 ? [NOTE_A5, NOTE_C6, NOTE_E6, NOTE_G6] : [NOTE_G5, NOTE_C6, NOTE_E6];
    const releaseVoice = beginVoice();

    notes.forEach((freq, idx) => {
      const startTime = now + idx * 0.055;
      const isLast = idx === notes.length - 1;
      playTone(nodes, {
        waveform: 'sine',
        startTime,
        durationSec: 0.17,
        peakGain: 0.28,
        attackSec: MIN_RAMP_SEC,
        startFreq: freq,
        onVoiceDone: isLast ? releaseVoice : undefined,
      });
      playTone(nodes, {
        waveform: 'triangle',
        startTime,
        durationSec: 0.17,
        peakGain: 0.14,
        attackSec: MIN_RAMP_SEC,
        startFreq: freq,
      });
    });

    // Joyful Pygmy Hog double-chirp
    playTone(nodes, {
      waveform: 'triangle',
      startTime: now + 0.04,
      durationSec: 0.065,
      peakGain: 0.18,
      attackSec: MIN_RAMP_SEC,
      startFreq: 520,
      endFreq: 740,
      filter: { type: 'bandpass', freq: 630, q: 4.5 },
    });
    playTone(nodes, {
      waveform: 'triangle',
      startTime: now + 0.12,
      durationSec: 0.065,
      peakGain: 0.18,
      attackSec: MIN_RAMP_SEC,
      startFreq: 600,
      endFreq: 880,
      filter: { type: 'bandpass', freq: 740, q: 4.5 },
    });
  }

  function playLaunchTelegraph(nodes: GraphNodes, kind: 'HAZARD' | 'TARGET'): void {
    const now = nodes.ctx.currentTime;
    const releaseVoice = beginVoice();

    if (kind === 'HAZARD') {
      playTone(nodes, {
        waveform: 'triangle',
        startTime: now,
        durationSec: 0.065,
        peakGain: 0.13,
        attackSec: MIN_RAMP_SEC,
        startFreq: 220,
        endFreq: 185,
      });
      playTone(nodes, {
        waveform: 'triangle',
        startTime: now + 0.095,
        durationSec: 0.065,
        peakGain: 0.13,
        attackSec: MIN_RAMP_SEC,
        startFreq: 220,
        endFreq: 185,
        onVoiceDone: releaseVoice,
      });
    } else {
      playTone(nodes, {
        waveform: 'sine',
        startTime: now,
        durationSec: 0.16,
        peakGain: 0.13,
        attackSec: MIN_RAMP_SEC,
        startFreq: NOTE_C5,
        endFreq: NOTE_E5,
        onVoiceDone: releaseVoice,
      });
    }
  }

  function playSkyPhaseChange(nodes: GraphNodes, phase: SkyPhase): void {
    const now = nodes.ctx.currentTime;
    const releaseVoice = beginVoice();
    const motif =
      phase === 'GOLDEN_SUNSET'
        ? [NOTE_G5, NOTE_E5, NOTE_D5, NOTE_C5]
        : phase === 'NEON_NIGHT'
          ? [NOTE_C5, NOTE_G5, NOTE_C6]
          : [NOTE_C5, NOTE_E5, NOTE_G5];

    motif.forEach((freq, idx) => {
      const startTime = now + idx * 0.09;
      const isLast = idx === motif.length - 1;
      playTone(nodes, {
        waveform: 'triangle',
        startTime,
        durationSec: 0.21,
        peakGain: 0.22,
        attackSec: 0.006,
        startFreq: freq,
        filter: { type: 'lowpass', freq: 2600 },
        onVoiceDone: isLast ? releaseVoice : undefined,
      });
    });
  }

  function playGameOver(nodes: GraphNodes, cause: GameOverCause): void {
    const now = nodes.ctx.currentTime;
    const releaseVoice = beginVoice();

    if (cause === 'sling_snap') {
      playTone(nodes, {
        waveform: 'triangle',
        startTime: now,
        durationSec: 0.24,
        peakGain: 0.3,
        attackSec: MIN_RAMP_SEC,
        startFreq: 520,
        endFreq: 110,
      });
      playTone(nodes, {
        waveform: 'sine',
        startTime: now,
        durationSec: 0.42,
        peakGain: 0.36,
        attackSec: MIN_RAMP_SEC,
        startFreq: 110,
        endFreq: 45,
        onVoiceDone: releaseVoice,
      });
    } else if (cause === 'thunder_cloud') {
      playNoise(nodes, {
        startTime: now,
        durationSec: 0.26,
        peakGain: 0.24,
        attackSec: MIN_RAMP_SEC,
        filterType: 'bandpass',
        startFreq: 1400,
        q: 2.0,
      });
      playTone(nodes, {
        waveform: 'sine',
        startTime: now,
        durationSec: 0.42,
        peakGain: 0.36,
        attackSec: MIN_RAMP_SEC,
        startFreq: 90,
        endFreq: 38,
        onVoiceDone: releaseVoice,
      });
    } else {
      playNoise(nodes, {
        startTime: now,
        durationSec: 0.24,
        peakGain: 0.22,
        attackSec: MIN_RAMP_SEC,
        filterType: 'lowpass',
        startFreq: 420,
      });
      playTone(nodes, {
        waveform: 'sine',
        startTime: now,
        durationSec: 0.42,
        peakGain: 0.36,
        attackSec: MIN_RAMP_SEC,
        startFreq: 120,
        endFreq: 48,
        onVoiceDone: releaseVoice,
      });
    }

    // Pygmy Hog descending grunt
    playTone(nodes, {
      waveform: 'triangle',
      startTime: now + 0.04,
      durationSec: 0.32,
      peakGain: 0.24,
      attackSec: 0.008,
      startFreq: 360,
      endFreq: 165,
      filter: { type: 'bandpass', freq: 750, endFreq: 420, q: 5 },
    });
  }

  function playHogTensionSqueak(nodes: GraphNodes): void {
    const now = nodes.ctx.currentTime;
    const releaseVoice = beginVoice();

    playTone(nodes, {
      waveform: 'triangle',
      startTime: now,
      durationSec: 0.095,
      peakGain: 0.18,
      attackSec: MIN_RAMP_SEC,
      startFreq: 680,
      midFreq: { freq: 960, atRatio: 0.45 },
      endFreq: 790,
      filter: { type: 'bandpass', freq: 820, q: 4.5 },
      onVoiceDone: releaseVoice,
    });
  }

  function updateWindBed(nodes: GraphNodes, state: RunState, isActivePlay: boolean): void {
    const now = nodes.ctx.currentTime;
    if (!isActivePlay || muted || visibilitySuspended || state.isGameOver) {
      nodes.windGain.gain.setTargetAtTime(0, now, 0.04);
      return;
    }

    const speedSpan = Math.max(1, OVERDRIVE.maxSpeed - PHYSICS.scrollSpeed);
    const speedNorm = clamp((state.scrollSpeed - PHYSICS.scrollSpeed) / speedSpan, 0, 1);
    const diveNorm = clamp(Math.max(0, state.rig.kiteVy) / 540, 0, 1);
    const cutoff = 260 + 240 * speedNorm + 180 * diveNorm;
    const gain = Math.min(0.075, 0.032 + 0.02 * speedNorm + 0.023 * diveNorm);

    nodes.windFilter.frequency.setTargetAtTime(cutoff, now, 0.08);
    nodes.windGain.gain.setTargetAtTime(gain, now, 0.08);
  }

  return {
    unlock(): void {
      if (disposed) {
        return;
      }
      if (!graph && !unlockAttempted) {
        unlockAttempted = true;
        const ctx = createContext();
        if (ctx) {
          graph = buildAudioGraph(ctx);
        }
      }
      if (graph && !visibilitySuspended && graph.ctx.state === 'suspended') {
        safeContextTransition(() => graph!.ctx.resume());
      }
    },

    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
      saveMutedState(storage, muted);
      if (!graph || disposed) {
        return;
      }
      const now = graph.ctx.currentTime;
      const targetMaster = muted ? 0 : MASTER_GAIN;
      graph.masterGain.gain.cancelScheduledValues(now);
      graph.masterGain.gain.setValueAtTime(graph.masterGain.gain.value, now);
      graph.masterGain.gain.linearRampToValueAtTime(targetMaster, now + 0.02);
      if (muted) {
        graph.windGain.gain.setTargetAtTime(0, now, 0.04);
      }
    },

    isMuted(): boolean {
      return muted;
    },

    syncRun(state: RunState, events: readonly RunEvent[], isActivePlay: boolean): void {
      const isHighTension = state.rig.tension >= 0.85;
      const hogTensionRisingEdge =
        isActivePlay && !state.isGameOver && isHighTension && !prevHighTension;
      prevHighTension = isActivePlay && !state.isGameOver ? isHighTension : false;

      if (!graph || disposed) {
        return;
      }

      updateWindBed(graph, state, isActivePlay);

      if (!isActivePlay || muted || visibilitySuspended) {
        return;
      }

      const nowMs = getNowMs();
      for (const event of events) {
        switch (event.type) {
          case 'TAP':
            if (canSchedule(false) && isOffCooldown('TAP', nowMs)) {
              playTap(graph);
            }
            break;
          case 'SLING_SNAP':
            if (canSchedule(false) && isOffCooldown('SLING_SNAP', nowMs)) {
              playSlingSnap(graph);
            }
            break;
          case 'SLICE':
            if (canSchedule(true) && isOffCooldown('SLICE', nowMs)) {
              playSlice(graph, event.streakCount);
            }
            break;
          case 'MULTI_SLICE':
            if (canSchedule(true)) {
              playMultiSlice(graph, event.swoopCount);
            }
            break;
          case 'LAUNCH_TELEGRAPH':
            if (canSchedule(false) && isOffCooldown('LAUNCH_TELEGRAPH', nowMs)) {
              playLaunchTelegraph(graph, event.kind);
            }
            break;
          case 'SKY_PHASE_CHANGE':
            if (canSchedule(true)) {
              playSkyPhaseChange(graph, event.phase);
            }
            break;
          case 'GAME_OVER':
            if (canSchedule(true)) {
              playGameOver(graph, event.cause);
            }
            break;
        }
      }

      if (hogTensionRisingEdge && canSchedule(false) && isOffCooldown('HOG_TENSION_SQUEAK', nowMs)) {
        playHogTensionSqueak(graph);
      }
    },

    playUiTick(kind: 'step' | 'confirm'): void {
      if (!graph || disposed || muted || visibilitySuspended) {
        return;
      }
      const now = graph.ctx.currentTime;
      const nodes = graph;
      if (kind === 'step') {
        playTone(nodes, {
          waveform: 'sine',
          startTime: now,
          durationSec: 0.035,
          peakGain: 0.12,
          attackSec: MIN_RAMP_SEC,
          startFreq: 660,
        });
      } else {
        playTone(nodes, {
          waveform: 'sine',
          startTime: now,
          durationSec: 0.065,
          peakGain: 0.18,
          attackSec: MIN_RAMP_SEC,
          startFreq: NOTE_C5,
        });
        playTone(nodes, {
          waveform: 'sine',
          startTime: now + 0.055,
          durationSec: 0.075,
          peakGain: 0.18,
          attackSec: MIN_RAMP_SEC,
          startFreq: NOTE_G5,
        });
      }
    },

    setVisibilitySuspended(hidden: boolean): void {
      visibilitySuspended = hidden;
      if (!graph || disposed) {
        return;
      }
      const now = graph.ctx.currentTime;
      if (hidden) {
        graph.windGain.gain.setTargetAtTime(0, now, 0.04);
        safeContextTransition(() => graph!.ctx.suspend());
      } else if (graph.ctx.state === 'suspended') {
        safeContextTransition(() => graph!.ctx.resume());
      }
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      activeVoices = 0;
      if (!graph) {
        return;
      }
      const nodes = graph;
      graph = null;

      try {
        nodes.windSource.stop();
      } catch {
        // Ignore if already stopped
      }
      nodes.windSource.disconnect();
      nodes.windFilter.disconnect();
      nodes.windGain.disconnect();
      nodes.sfxBus.disconnect();
      nodes.masterGain.disconnect();
      nodes.compressor.disconnect();

      try {
        const result = nodes.ctx.close?.();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      } catch {
        // Ignore close errors
      }
    },
  };
}
