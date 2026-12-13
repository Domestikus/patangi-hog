import { nextRandom } from '../core/rng';
import type { GameOverCause } from '../core/types';

export const MAX_PARTICLES = 80;
const MAX_CALLOUTS = 12;

export type ParticleKind = 'spark' | 'confetti' | 'puff' | 'shard';

export interface Particle {
  active: boolean;
  spawnOrder: number;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  rotation: number;
  rotSpeed: number;
  age: number;
  life: number;
  color: string;
}

export interface FloatingCallout {
  active: boolean;
  spawnOrder: number;
  text: string;
  x: number;
  y: number;
  vy: number;
  age: number;
  life: number;
  color: string;
  scale: number;
}

export interface ParticlePool {
  spawnSliceBurst(x: number, y: number, multiplier: number): void;
  spawnMultiSliceBurst(x: number, y: number, swoopCount: number): void;
  spawnTapPuff(x: number, y: number): void;
  spawnGameOverBurst(x: number, y: number, cause: GameOverCause): void;
  step(dt: number): void;
  reset(): void;
  getActiveParticleCount(): number;
  getActiveParticles(): readonly Particle[];
  getActiveCallouts(): readonly FloatingCallout[];
}

const SLICE_COLORS = ['#FFD22E', '#FFF4B8', '#38BDF8', '#FFFFFF'] as const;
const MULTI_SLICE_COLORS = ['#38BDF8', '#FFD22E', '#F49342', '#FFFFFF'] as const;
const PUFF_COLORS = ['#F9FAFB', '#D8F8FF', '#BDE8F5'] as const;

const GAME_OVER_COLORS: Readonly<Record<GameOverCause, readonly string[]>> = {
  rooftops: ['#E2D9C8', '#F2A4A8', '#825544', '#FFD22E'],
  thunder_cloud: ['#FFD166', '#FFF4B8', '#38BDF8', '#FFFFFF'],
  rival_kite: ['#FF3355', '#E62E4D', '#FFD22E', '#FFFFFF'],
  sling_snap: ['#DDF7FF', '#FFD166', '#F9FAFB', '#FF3355'],
};

function createEmptyParticle(): Particle {
  return {
    active: false,
    spawnOrder: 0,
    kind: 'spark',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    gravity: 0,
    size: 4,
    rotation: 0,
    rotSpeed: 0,
    age: 0,
    life: 0.5,
    color: '#FFFFFF',
  };
}

function createEmptyCallout(): FloatingCallout {
  return {
    active: false,
    spawnOrder: 0,
    text: '',
    x: 0,
    y: 0,
    vy: 0,
    age: 0,
    life: 0.8,
    color: '#FFD22E',
    scale: 1,
  };
}

/**
 * Fixed-size pooled particle and floating callout manager.
 * Hard-caps active particles at MAX_PARTICLES (80) by recycling the oldest slot.
 */
export function createParticlePool(initialSeed = 0x51a7e): ParticlePool {
  const particles: Particle[] = Array.from({ length: MAX_PARTICLES }, createEmptyParticle);
  const callouts: FloatingCallout[] = Array.from({ length: MAX_CALLOUTS }, createEmptyCallout);
  let rngState = initialSeed >>> 0;
  let nextOrder = 1;

  function rand(): number {
    const res = nextRandom(rngState);
    rngState = res.nextState;
    return res.value;
  }

  function randRange(min: number, max: number): number {
    return min + (max - min) * rand();
  }

  function pickColor(palette: readonly string[]): string {
    const idx = Math.min(palette.length - 1, Math.floor(rand() * palette.length));
    return palette[idx] ?? '#FFFFFF';
  }

  function acquireSlot<T extends { active: boolean; spawnOrder: number }>(pool: T[]): T {
    let oldest = pool[0]!;
    for (let i = 0; i < pool.length; i++) {
      const slot = pool[i]!;
      if (!slot.active) {
        return slot;
      }
      if (slot.spawnOrder < oldest.spawnOrder) {
        oldest = slot;
      }
    }
    return oldest;
  }

  function spawnParticle(config: Omit<Particle, 'active' | 'spawnOrder' | 'age'>): void {
    const slot = acquireSlot(particles);
    slot.active = true;
    slot.spawnOrder = nextOrder++;
    slot.kind = config.kind;
    slot.x = config.x;
    slot.y = config.y;
    slot.vx = config.vx;
    slot.vy = config.vy;
    slot.gravity = config.gravity;
    slot.size = config.size;
    slot.rotation = config.rotation;
    slot.rotSpeed = config.rotSpeed;
    slot.age = 0;
    slot.life = config.life;
    slot.color = config.color;
  }

  function spawnCallout(
    text: string,
    x: number,
    y: number,
    color: string,
    scale: number,
    life: number,
    vy: number,
  ): void {
    const slot = acquireSlot(callouts);
    slot.active = true;
    slot.spawnOrder = nextOrder++;
    slot.text = text;
    slot.x = x;
    slot.y = y;
    slot.vy = vy;
    slot.age = 0;
    slot.life = life;
    slot.color = color;
    slot.scale = scale;
  }

  return {
    spawnSliceBurst(x, y, multiplier) {
      const count = Math.min(18, 11 + Math.max(1, multiplier) * 2);
      for (let i = 0; i < count; i++) {
        const angle = randRange(0, Math.PI * 2);
        const speed = randRange(75, 240);
        const isConfetti = i % 3 === 0;
        spawnParticle({
          kind: isConfetti ? 'confetti' : 'spark',
          x,
          y,
          vx: Math.cos(angle) * speed - 35,
          vy: Math.sin(angle) * speed - 50,
          gravity: isConfetti ? 260 : 120,
          size: isConfetti ? randRange(5, 8) : randRange(3, 6),
          rotation: randRange(0, Math.PI * 2),
          rotSpeed: randRange(-10, 10),
          life: randRange(0.32, 0.62),
          color: pickColor(SLICE_COLORS),
        });
      }
      spawnCallout('KAI PO CHE!', x, y - 16, '#FFD22E', 1.0, 0.85, -46);
    },

    spawnMultiSliceBurst(x, y, swoopCount) {
      const count = 16;
      for (let i = 0; i < count; i++) {
        const angle = randRange(0, Math.PI * 2);
        const speed = randRange(120, 310);
        spawnParticle({
          kind: i % 2 === 0 ? 'confetti' : 'spark',
          x,
          y,
          vx: Math.cos(angle) * speed - 20,
          vy: Math.sin(angle) * speed - 75,
          gravity: 210,
          size: randRange(5, 9),
          rotation: randRange(0, Math.PI * 2),
          rotSpeed: randRange(-12, 12),
          life: randRange(0.45, 0.78),
          color: pickColor(MULTI_SLICE_COLORS),
        });
      }
      spawnCallout(`${swoopCount}× MULTI-SLICE!`, x, y - 44, '#38BDF8', 1.15, 1.05, -54);
    },

    spawnTapPuff(x, y) {
      const count = 5;
      for (let i = 0; i < count; i++) {
        spawnParticle({
          kind: 'puff',
          x: x + randRange(-4, 4),
          y: y + randRange(-3, 5),
          vx: randRange(-140, -65),
          vy: randRange(25, 85),
          gravity: -20,
          size: randRange(3, 6),
          rotation: 0,
          rotSpeed: 0,
          life: randRange(0.18, 0.32),
          color: pickColor(PUFF_COLORS),
        });
      }
    },

    spawnGameOverBurst(x, y, cause) {
      const palette = GAME_OVER_COLORS[cause];
      const count = 24;
      for (let i = 0; i < count; i++) {
        const angle = randRange(0, Math.PI * 2);
        const speed = randRange(80, 300);
        spawnParticle({
          kind: i % 2 === 0 ? 'shard' : 'spark',
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 80,
          gravity: 420,
          size: randRange(4, 9),
          rotation: randRange(0, Math.PI * 2),
          rotSpeed: randRange(-14, 14),
          life: randRange(0.45, 0.85),
          color: pickColor(palette),
        });
      }
    },

    step(dt) {
      if (dt <= 0) {
        return;
      }
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        if (!p.active) {
          continue;
        }
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          continue;
        }
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.rotSpeed * dt;
      }

      for (let i = 0; i < callouts.length; i++) {
        const c = callouts[i]!;
        if (!c.active) {
          continue;
        }
        c.age += dt;
        if (c.age >= c.life) {
          c.active = false;
          continue;
        }
        c.y += c.vy * dt;
      }
    },

    reset() {
      for (let i = 0; i < particles.length; i++) {
        particles[i]!.active = false;
      }
      for (let i = 0; i < callouts.length; i++) {
        callouts[i]!.active = false;
      }
      rngState = initialSeed >>> 0;
      nextOrder = 1;
    },

    getActiveParticleCount() {
      let count = 0;
      for (let i = 0; i < particles.length; i++) {
        if (particles[i]!.active) {
          count++;
        }
      }
      return count;
    },

    getActiveParticles() {
      return particles.filter((p) => p.active);
    },

    getActiveCallouts() {
      return callouts.filter((c) => c.active);
    },
  };
}
