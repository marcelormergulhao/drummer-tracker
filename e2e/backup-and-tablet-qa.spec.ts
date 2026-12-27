import { expect, test, type Download, type Page, type TestInfo } from '@playwright/test';
import { gotoWithSampleSongs } from './helpers/seedSampleSongs';

function toJsonUpload(name: string, content: string) {
  const NodeBuffer = (
    globalThis as unknown as { Buffer: { from(input: string, encoding: string): Uint8Array } }
  ).Buffer;
  return {
    name,
    mimeType: 'application/json',
    buffer: NodeBuffer.from(content, 'utf8') as never,
  };
}

async function readDownloadText(download: Download): Promise<string> {
  const stream = await download.createReadStream();
  expect(stream).toBeTruthy();
  const chunks: string[] = [];
  for await (const chunk of stream as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk));
  }
  return chunks.join('');
}

const EVIDENCE_DIR = 'docs/pr-evidence/issue-8';

function shouldUpdateEvidence(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.UPDATE_PR_EVIDENCE === '1';
}

function screenshotPath(testInfo: TestInfo, filename: string): string {
  return shouldUpdateEvidence() ? `${EVIDENCE_DIR}/${filename}` : testInfo.outputPath(filename);
}

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

async function assertMinTouchTargets(page: Page, selector: string) {
  const boxes = await page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          label: el.getAttribute('aria-label') || el.textContent?.trim() || el.tagName,
          width: rect.width,
          height: rect.height,
        };
      }),
  );

  expect(boxes.length).toBeGreaterThan(0);
  for (const box of boxes) {
    expect(box.height, `${box.label} height should be >= 44px`).toBeGreaterThanOrEqual(44);
    expect(box.width, `${box.label} width should be >= 44px`).toBeGreaterThanOrEqual(44);
  }
}

test.describe('Issue #8: JSON Backup (Smart Merge) & 10-Inch Tablet QA Sweep', () => {
  // @rule F6-R1, F6-R2
  test('verifies all 4 tabs at 1280x800, JSON export/import Smart Merge, Reload Samples, and offline reload', async (
    { page, context },
    testInfo,
  ) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await gotoWithSampleSongs(page);

    // 1. Tablet QA sweep across all 4 tabs: zero horizontal overflow & >= 44px primary touch targets
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.tab-button, .wake-button, .top-bar-actions .icon-button');

    await nav.getByRole('button', { name: 'Songs' }).click();
    await expect(page.getByRole('heading', { name: 'Repertoire Shelf' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Open Song Studio split-pane & check overflow
    await page.getByRole('button', { name: /Open Studio/i }).first().click();
    await expect(page.getByTestId('tempo-ladder-card')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await nav.getByRole('button', { name: 'Feeders' }).click();
    await expect(page.getByRole('heading', { name: 'Technique Feeders' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await nav.getByRole('button', { name: 'Metronome' }).click();
    await expect(page.getByRole('button', { name: 'Start Metronome' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 2. Open Settings modal, verify touch targets, and export JSON backup
    await page.getByRole('button', { name: 'Settings' }).click();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog).toBeVisible();
    await assertMinTouchTargets(page, '.modal-dialog .settings-actions button');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: /Export JSON/i }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^drummer-tracker-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const exportedJson = JSON.parse(await readDownloadText(download));
    expect(exportedJson.schemaVersion).toBe(1);
    expect(exportedJson.songs.length).toBeGreaterThanOrEqual(2);

    await page.screenshot({ path: screenshotPath(testInfo, 'settings-backup-exported.png'), fullPage: false });

    // 3. Reject malformed JSON cleanly
    const fileInput = dialog.locator('input[type="file"]');
    await fileInput.setInputFiles(toJsonUpload('bad.json', '{bad json'));
    await expect(dialog.getByRole('alert')).toContainText('not valid JSON');

    // 4. Import modified backup via Smart Merge (adds a new song & updates Holiday title with newer timestamp)
    const mergedPayload = {
      ...exportedJson,
      songs: [
        {
          ...exportedJson.songs[0],
          title: 'Holiday (Synced)',
          updatedAt: '2029-05-01T00:00:00.000Z',
        },
        {
          id: 'song-qa-imported',
          title: 'Smells Like Teen Spirit',
          artist: 'Nirvana',
          bpm: 117,
          status: 'backlog',
          externalLinks: {},
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: '2029-05-01T00:00:00.000Z',
        },
      ],
    };

    await fileInput.setInputFiles(toJsonUpload('tablet-backup.json', JSON.stringify(mergedPayload)));
    await expect(dialog.getByTestId('import-confirm-box')).toBeVisible();
    await page.screenshot({ path: screenshotPath(testInfo, 'settings-import-confirm.png'), fullPage: false });

    await dialog.getByRole('button', { name: 'Confirm Import' }).click();
    await expect(dialog.getByRole('status')).toContainText('Smart Merge complete');
    await expect(dialog).toContainText('3 songs');

    // 5. Full Replace with 1 custom song, then Reload Starter Samples without losing custom song
    const replacePayload = {
      schemaVersion: 1,
      exportedAt: '2029-05-02T00:00:00.000Z',
      songs: [
        {
          id: 'song-custom-qa',
          title: 'Custom Tablet Song',
          artist: 'Local Drummer',
          bpm: 124,
          status: 'active',
          externalLinks: {},
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: '2029-05-02T00:00:00.000Z',
        },
      ],
      sections: [],
      feeders: [],
      practiceLogs: [],
    };
    await fileInput.setInputFiles(toJsonUpload('replace.json', JSON.stringify(replacePayload)));
    await dialog.getByRole('radio', { name: /Full Replace/i }).check();
    await dialog.getByRole('button', { name: 'Confirm Import' }).click();
    await expect(dialog.getByRole('status')).toContainText('Full Replace complete');
    await expect(dialog).toContainText('1 songs');

    await dialog.getByRole('button', { name: /Reload Built-in Feeders/i }).click();
    await expect(dialog.getByRole('status')).toContainText('Restored 32 built-in feeders');
    await expect(dialog).toContainText('1 songs');
    await expect(dialog).toContainText('32 feeders');

    await dialog.getByRole('button', { name: 'Close settings' }).click();

    // 6. Wait for SW activation, go offline, reload, and confirm synced data persists offline
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Custom Tablet Song' })).toBeVisible();

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Custom Tablet Song' })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: screenshotPath(testInfo, 'offline-synced-today.png'), fullPage: false });
    await context.setOffline(false);

    expect(consoleErrors, 'Expected zero console errors').toEqual([]);
    expect(pageErrors, 'Expected zero uncaught page errors').toEqual([]);
  });
});
