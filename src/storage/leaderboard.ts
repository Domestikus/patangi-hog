import type { SkyPhase } from '../core/types';

export const LEADERBOARD_STORAGE_KEY = 'patang_leaderboard_v1';

const MAX_LEADERBOARD_ENTRIES = 5;
const STORAGE_VERSION = 1;

const VALID_SKY_PHASES: ReadonlySet<string> = new Set<SkyPhase>([
  'MORNING',
  'AFTERNOON',
  'GOLDEN_SUNSET',
  'NEON_NIGHT',
]);

// Compact explicit 3-letter booth profanity blocklist; matches remap silently to 'HOG'.
const PROFANITY_BLOCKLIST: ReadonlySet<string> = new Set([
  'ASS',
  'BCH',
  'CNT',
  'COK',
  'CUM',
  'DCK',
  'DIK',
  'FAG',
  'FCK',
  'FUC',
  'FUK',
  'JIZ',
  'KKK',
  'NGR',
  'NIG',
  'SEX',
  'SHT',
  'TIT',
  'WTF',
]);

export interface LeaderboardEntry {
  initials: string; // 3 uppercase A-Z characters
  score: number;    // non-negative integer
  slices: number;   // non-negative integer
  phase: SkyPhase;
  isSeeded?: boolean;
}

export interface LeaderboardStore {
  getEntries(): readonly LeaderboardEntry[];
  getBestScore(): number;
  qualifies(score: number): boolean;
  addEntry(entry: Omit<LeaderboardEntry, 'isSeeded'>): {
    entries: readonly LeaderboardEntry[];
    insertedIndex: number;
  };
  resetToSeeded(): readonly LeaderboardEntry[];
}

export const SEEDED_LEADERBOARD_ENTRIES: readonly LeaderboardEntry[] = [
  { initials: 'C9K', score: 4500, slices: 14, phase: 'NEON_NIGHT', isSeeded: true },
  { initials: 'JET', score: 3200, slices: 10, phase: 'GOLDEN_SUNSET', isSeeded: true },
  { initials: 'HOG', score: 2100, slices: 7, phase: 'GOLDEN_SUNSET', isSeeded: true },
  { initials: 'KPC', score: 1250, slices: 4, phase: 'AFTERNOON', isSeeded: true },
  { initials: 'SKY', score: 600, slices: 2, phase: 'MORNING', isSeeded: true },
];

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

interface StoredPayload {
  version: number;
  entries: unknown[];
}

/**
 * Normalizes player initials to 3 uppercase A-Z characters and silently
 * remaps blocked explicit 3-letter words to 'HOG' for booth safety.
 */
export function sanitizeInitials(raw: string): string {
  const lettersOnly = raw.toUpperCase().replace(/[^A-Z]/g, '');
  const normalized = lettersOnly.slice(0, 3).padEnd(3, 'A');
  return PROFANITY_BLOCKLIST.has(normalized) ? 'HOG' : normalized;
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

function cloneEntry(entry: LeaderboardEntry): LeaderboardEntry {
  return entry.isSeeded !== undefined
    ? {
        initials: entry.initials,
        score: entry.score,
        slices: entry.slices,
        phase: entry.phase,
        isSeeded: entry.isSeeded,
      }
    : {
        initials: entry.initials,
        score: entry.score,
        slices: entry.slices,
        phase: entry.phase,
      };
}

function cloneEntries(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return entries.map(cloneEntry);
}

function normalizeNonNegativeInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

function isValidSkyPhase(value: unknown): value is SkyPhase {
  return typeof value === 'string' && VALID_SKY_PHASES.has(value);
}

function parseStoredEntry(raw: unknown): LeaderboardEntry | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate['initials'] !== 'string' || !isValidSkyPhase(candidate['phase'])) {
    return null;
  }
  const score = normalizeNonNegativeInt(candidate['score']);
  const slices = normalizeNonNegativeInt(candidate['slices']);
  if (score === null || slices === null) {
    return null;
  }
  const isSeeded = candidate['isSeeded'] === true;
  const initials =
    isSeeded && /^[A-Z0-9]{3}$/.test(candidate['initials'])
      ? candidate['initials']
      : sanitizeInitials(candidate['initials']);
  const parsed: LeaderboardEntry = {
    initials,
    score,
    slices,
    phase: candidate['phase'],
  };
  if (isSeeded) {
    parsed.isSeeded = true;
  }
  return parsed;
}

function sortAndTruncate(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries]
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return b.slices - a.slices;
    })
    .slice(0, MAX_LEADERBOARD_ENTRIES);
}

function loadInitialEntries(storage: StorageLike | null): LeaderboardEntry[] {
  if (!storage) {
    return cloneEntries(SEEDED_LEADERBOARD_ENTRIES);
  }
  try {
    const raw = storage.getItem(LEADERBOARD_STORAGE_KEY);
    if (!raw) {
      return cloneEntries(SEEDED_LEADERBOARD_ENTRIES);
    }
    const parsed = JSON.parse(raw) as Partial<StoredPayload>;
    if (parsed?.version !== STORAGE_VERSION || !Array.isArray(parsed.entries)) {
      return cloneEntries(SEEDED_LEADERBOARD_ENTRIES);
    }
    const validEntries: LeaderboardEntry[] = [];
    for (const item of parsed.entries) {
      const entry = parseStoredEntry(item);
      if (entry) {
        validEntries.push(entry);
      }
    }
    if (parsed.entries.length > 0 && validEntries.length === 0) {
      return cloneEntries(SEEDED_LEADERBOARD_ENTRIES);
    }
    return sortAndTruncate(validEntries);
  } catch {
    return cloneEntries(SEEDED_LEADERBOARD_ENTRIES);
  }
}

function persistEntries(storage: StorageLike | null, entries: readonly LeaderboardEntry[]): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      LEADERBOARD_STORAGE_KEY,
      JSON.stringify({
        version: STORAGE_VERSION,
        entries,
      }),
    );
  } catch {
    // Graceful no-op when storage is blocked or quota-exceeded
  }
}

/**
 * Creates an offline Top-5 leaderboard store backed by localStorage with
 * safe in-memory fallback when storage is unavailable or corrupt.
 */
export function createLeaderboardStore(storage?: StorageLike | null): LeaderboardStore {
  const backingStorage = storage === undefined ? resolveDefaultStorage() : storage;
  let entries = loadInitialEntries(backingStorage);

  return {
    getEntries(): readonly LeaderboardEntry[] {
      return cloneEntries(entries);
    },

    getBestScore(): number {
      return entries[0]?.score ?? 0;
    },

    qualifies(score: number): boolean {
      if (!Number.isFinite(score) || score < 0) {
        return false;
      }
      const floorScore = Math.floor(score);
      if (entries.length < MAX_LEADERBOARD_ENTRIES) {
        return true;
      }
      const fifth = entries[entries.length - 1];
      return fifth === undefined || floorScore > fifth.score;
    },

    addEntry(entry: Omit<LeaderboardEntry, 'isSeeded'>): {
      entries: readonly LeaderboardEntry[];
      insertedIndex: number;
    } {
      const normalizedScore = normalizeNonNegativeInt(entry.score) ?? 0;
      if (!this.qualifies(normalizedScore)) {
        return {
          entries: cloneEntries(entries),
          insertedIndex: -1,
        };
      }
      const normalizedSlices = normalizeNonNegativeInt(entry.slices) ?? 0;
      const candidate: LeaderboardEntry = {
        initials: sanitizeInitials(entry.initials),
        score: normalizedScore,
        slices: normalizedSlices,
        phase: entry.phase,
      };

      // Appending candidate after existing entries ensures stable sort keeps existing entries first on exact ties.
      const nextEntries = sortAndTruncate([...entries, candidate]);
      const insertedIndex = nextEntries.indexOf(candidate);

      if (insertedIndex !== -1) {
        entries = nextEntries;
        persistEntries(backingStorage, entries);
      }

      return {
        entries: cloneEntries(entries),
        insertedIndex,
      };
    },

    resetToSeeded(): readonly LeaderboardEntry[] {
      entries = cloneEntries(SEEDED_LEADERBOARD_ENTRIES);
      persistEntries(backingStorage, entries);
      return cloneEntries(entries);
    },
  };
}
