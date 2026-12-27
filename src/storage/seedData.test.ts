import { describe, expect, it } from 'vitest';
import { createStarterSeed } from './seedData';
import { BUILT_IN_TECHNIQUE_TAGS } from '../domain/songStudio';
import { buildDrumStaffLayout, getTotalSteps } from '../domain/drumNotation';
import { createBackupPayload, parseAndValidateBackup } from '../domain/backup';

describe('Starter Feeder Catalog (#23)', () => {
  // @rule F5-R3
  it('provides 32 unique, playable built-in feeders covering all 12 built-in technique tags with zero pre-loaded songs', () => {
    const seed = createStarterSeed();
    expect(seed.songs).toEqual([]);
    expect(seed.sections).toEqual([]);
    expect(seed.feeders).toHaveLength(32);

    const padCount = seed.feeders.filter((f) => f.surface === 'pad').length;
    const kitCount = seed.feeders.filter((f) => f.surface === 'kit').length;
    expect(padCount).toBe(12);
    expect(kitCount).toBe(20);

    const ids = new Set(seed.feeders.map((f) => f.id));
    expect(ids.size).toBe(32);

    const builtInSet = new Set<string>(BUILT_IN_TECHNIQUE_TAGS);

    for (const feeder of seed.feeders) {
      expect(feeder.name.trim().length).toBeGreaterThan(0);
      expect(feeder.defaultBpm).toBeGreaterThanOrEqual(60);
      expect(feeder.defaultBpm).toBeLessThanOrEqual(200);
      expect(feeder.tags.length).toBeGreaterThan(0);
      for (const tag of feeder.tags) {
        expect(builtInSet.has(tag), `Unexpected tag "${tag}" on ${feeder.id}`).toBe(true);
      }

      expect(feeder.pattern, `${feeder.id} should include a playable DrumPattern`).toBeDefined();
      const pattern = feeder.pattern!;
      const expectedSteps = getTotalSteps(pattern.bars, pattern.subdivision);
      for (const [voice, row] of Object.entries(pattern.rows)) {
        expect(row?.length, `${feeder.id}.${voice} row length`).toBe(expectedSteps);
      }
      if (pattern.sticking) {
        expect(pattern.sticking.length, `${feeder.id} sticking length`).toBe(expectedSteps);
      }

      const layout = buildDrumStaffLayout(pattern);
      expect(layout.noteheads.length, `${feeder.id} should render >= 1 notehead`).toBeGreaterThan(0);
    }

    // Coverage guarantee: every one of the 12 built-in tags has >= 2 built-in drills
    for (const tag of BUILT_IN_TECHNIQUE_TAGS) {
      const matching = seed.feeders.filter((f) => f.tags.includes(tag));
      expect(matching.length, `Tag "${tag}" needs >= 2 built-in drills`).toBeGreaterThanOrEqual(2);
    }

    // Entire seed bundle passes strict JSON backup validation
    const payload = createBackupPayload({
      songs: seed.songs,
      sections: seed.sections,
      feeders: seed.feeders,
      practiceLogs: [],
    });
    const validated = parseAndValidateBackup(JSON.stringify(payload));
    expect(validated.ok).toBe(true);
  });
});
