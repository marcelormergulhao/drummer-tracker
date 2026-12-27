import { expect, type Page } from '@playwright/test';
import { createSampleSongsFixture } from '../../src/test/sampleSongsFixture';

/**
 * Seeds the real IndexedDB ('drummer-tracker') with sample songs & sections for feature E2E specs
 * without shipping any mock songs or test backdoors in the production bundle.
 */
export async function gotoWithSampleSongs(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pick an Active Song' })).toBeVisible();

  const fixture = createSampleSongsFixture();
  await page.evaluate(async ({ songs, sections }) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('drummer-tracker', 1);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['songs', 'sections'], 'readwrite');
        const songStore = tx.objectStore('songs');
        const sectionStore = tx.objectStore('sections');
        for (const song of songs) songStore.put(song);
        for (const section of sections) sectionStore.put(section);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('Failed to seed sample songs'));
        };
      };
    });
  }, fixture);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();
}
