import { describe, expect, it } from 'vitest';
import {
  createLeaderboardStore,
  LEADERBOARD_STORAGE_KEY,
  sanitizeInitials,
  SEEDED_LEADERBOARD_ENTRIES,
} from '../../src/storage/leaderboard';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(map.entries());
    },
  };
}

describe('sanitizeInitials', () => {
  it('normalizes input to 3 uppercase A-Z characters by stripping non-letters, padding, and clamping', () => {
    expect(sanitizeInitials('c9k')).toBe('CKA');
    expect(sanitizeInitials('ab')).toBe('ABA');
    expect(sanitizeInitials('')).toBe('AAA');
    expect(sanitizeInitials('abcd')).toBe('ABC');
    expect(sanitizeInitials('  x y z 1 ')).toBe('XYZ');
  });

  it('silently remaps built-in explicit 3-letter blocklist entries to HOG', () => {
    const blocked = ['ASS', 'fuk', 'SHT', 'cnt', 'WTF', 'fag', 'NIG', 'kkK', 'COK', 'DIK'];
    for (const raw of blocked) {
      expect(sanitizeInitials(raw)).toBe('HOG');
    }
    expect(sanitizeInitials('C9K')).toBe('CKA');
    expect(sanitizeInitials('JET')).toBe('JET');
  });
});

describe('createLeaderboardStore', () => {
  it('loads the 5 seeded arcade defaults when storage is empty', () => {
    const storage = createMemoryStorage();
    const store = createLeaderboardStore(storage);

    expect(SEEDED_LEADERBOARD_ENTRIES).toEqual([
      { initials: 'C9K', score: 4500, slices: 14, phase: 'NEON_NIGHT', isSeeded: true },
      { initials: 'JET', score: 3200, slices: 10, phase: 'GOLDEN_SUNSET', isSeeded: true },
      { initials: 'HOG', score: 2100, slices: 7, phase: 'GOLDEN_SUNSET', isSeeded: true },
      { initials: 'KPC', score: 1250, slices: 4, phase: 'AFTERNOON', isSeeded: true },
      { initials: 'SKY', score: 600, slices: 2, phase: 'MORNING', isSeeded: true },
    ]);
    expect(store.getEntries()).toEqual(SEEDED_LEADERBOARD_ENTRIES);
    expect(store.getBestScore()).toBe(4500);
  });

  it('falls back safely to in-memory seeded defaults on corrupt JSON or throwing storage', () => {
    const corruptStorage = createMemoryStorage({
      [LEADERBOARD_STORAGE_KEY]: '{not valid json',
    });
    const corruptStore = createLeaderboardStore(corruptStorage);
    expect(corruptStore.getEntries()).toEqual(SEEDED_LEADERBOARD_ENTRIES);

    const wrongVersionStorage = createMemoryStorage({
      [LEADERBOARD_STORAGE_KEY]: JSON.stringify({ version: 99, entries: [] }),
    });
    expect(createLeaderboardStore(wrongVersionStorage).getEntries()).toEqual(
      SEEDED_LEADERBOARD_ENTRIES,
    );

    const throwingStorage = {
      getItem(): string | null {
        throw new Error('SecurityError');
      },
      setItem(): void {
        throw new Error('QuotaExceededError');
      },
    };
    const safeStore = createLeaderboardStore(throwingStorage);
    expect(safeStore.getEntries()).toEqual(SEEDED_LEADERBOARD_ENTRIES);
    const added = safeStore.addEntry({
      initials: 'omi',
      score: 5000,
      slices: 18,
      phase: 'NEON_NIGHT',
    });
    expect(added.insertedIndex).toBe(0);
    expect(safeStore.getBestScore()).toBe(5000);
  });

  it('enforces strict > 5th place qualification and sorts ties by slices desc then existing entry first', () => {
    const storage = createMemoryStorage();
    const store = createLeaderboardStore(storage);

    // 5th place is SKY with 600 -> tying 600 does NOT qualify
    expect(store.qualifies(600)).toBe(false);
    expect(store.qualifies(599)).toBe(false);
    expect(store.qualifies(601)).toBe(true);

    // Exact tie on score (3200) and slices (10) with JET -> existing JET stays ahead
    const exactTie = store.addEntry({
      initials: 'TIE',
      score: 3200,
      slices: 10,
      phase: 'GOLDEN_SUNSET',
    });
    expect(exactTie.insertedIndex).toBe(2);
    expect(exactTie.entries[1]?.initials).toBe('JET');
    expect(exactTie.entries[2]?.initials).toBe('TIE');

    // Same score (3200) with higher slices (12 > 10) -> beats JET
    const higherSlices = store.addEntry({
      initials: 'SLI',
      score: 3200,
      slices: 12,
      phase: 'NEON_NIGHT',
    });
    expect(higherSlices.insertedIndex).toBe(1);
    expect(higherSlices.entries.map((e) => e.initials)).toEqual(['C9K', 'SLI', 'JET', 'TIE', 'HOG']);
    expect(higherSlices.entries).toHaveLength(5);

    // Non-qualifying score returns insertedIndex: -1 and does not displace Top 5
    const missed = store.addEntry({
      initials: 'LOW',
      score: 100,
      slices: 0,
      phase: 'MORNING',
    });
    expect(missed.insertedIndex).toBe(-1);
    expect(missed.entries).toHaveLength(5);

    // Tying 5th place (HOG = 2100, 7 slices) even with more slices does not qualify or displace
    const tiedFifth = store.addEntry({
      initials: 'EQ5',
      score: 2100,
      slices: 99,
      phase: 'NEON_NIGHT',
    });
    expect(tiedFifth.insertedIndex).toBe(-1);
    expect(tiedFifth.entries[4]?.initials).toBe('HOG');
  });

  it('persists sanitized entries under versioned schema and resets cleanly to seeded defaults', () => {
    const storage = createMemoryStorage();
    const store = createLeaderboardStore(storage);

    const res = store.addEntry({
      initials: 'fuk',
      score: 4800,
      slices: 15,
      phase: 'NEON_NIGHT',
    });
    expect(res.insertedIndex).toBe(0);
    expect(res.entries[0]).toEqual({
      initials: 'HOG',
      score: 4800,
      slices: 15,
      phase: 'NEON_NIGHT',
    });

    // Reload from same storage verifies persistence
    const reloaded = createLeaderboardStore(storage);
    expect(reloaded.getEntries()[0]?.initials).toBe('HOG');
    expect(reloaded.getBestScore()).toBe(4800);

    // Reset restores seeded Top-5
    const resetEntries = reloaded.resetToSeeded();
    expect(resetEntries).toEqual(SEEDED_LEADERBOARD_ENTRIES);
    expect(createLeaderboardStore(storage).getEntries()).toEqual(SEEDED_LEADERBOARD_ENTRIES);
  });
});
