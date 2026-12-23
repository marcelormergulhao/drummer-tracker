import { expect, test, type Page, type TestInfo } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-3';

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
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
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

test.describe('Song Intake & YouTube Decomposition Studio (Redmi Pad 2 1280x800)', () => {
  // @rule F4-R1, F4-R2
  test('adds offline song, pastes chapters, flags Hotspot + custom tag, reorders, verifies split-pane & offline persistence', async (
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

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();

    // Wait for Service Worker so offline reload later works deterministically
    await page.waitForFunction(
      async () => {
        if (!('serviceWorker' in navigator)) return false;
        const reg = await navigator.serviceWorker.ready;
        return Boolean(reg.active && navigator.serviceWorker.controller);
      },
      null,
      { timeout: 15_000 },
    );

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await expect(page.getByRole('heading', { name: 'Repertoire Shelf' })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: screenshotPath(testInfo, 'songs-shelf.png') });

    // Add a new song WITHOUT a YouTube URL
    await page.getByRole('button', { name: /New Song/i }).tap();
    const songDialog = page.getByRole('dialog', { name: 'New Song' });
    await expect(songDialog).toBeVisible();

    await songDialog.getByLabel(/^Title/i).fill('Everlong');
    await songDialog.getByLabel(/^Artist/i).fill('Foo Fighters');
    await songDialog.getByLabel(/^BPM/i).fill('158');
    await songDialog
      .getByLabel(/Songsterr URL/i)
      .fill('https://www.songsterr.com/?pattern=Foo+Fighters+Everlong');
    await songDialog.getByLabel(/Moises URL/i).fill('https://studio.moises.ai/');
    await songDialog.getByRole('button', { name: 'Save Song' }).tap();

    await expect(songDialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Everlong' })).toBeVisible();

    // Open Song Studio for Everlong
    await page.getByRole('button', { name: 'Open Studio for Everlong' }).tap();
    const studio = page.getByTestId('song-studio');
    await expect(studio).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Assert landscape split-pane layout at 1280x800 (left and right panes side-by-side)
    const leftBox = await page.locator('.studio-left').boundingBox();
    const rightBox = await page.locator('.studio-right').boundingBox();
    expect(leftBox).not.toBeNull();
    expect(rightBox).not.toBeNull();
    expect(leftBox!.x).toBeLessThan(rightBox!.x);
    expect(Math.abs(leftBox!.y - rightBox!.y)).toBeLessThan(40);

    // Paste YouTube Chapters
    await page.getByRole('button', { name: /Paste Chapters/i }).tap();
    const chaptersDialog = page.getByRole('dialog', { name: 'Paste YouTube Chapters' });
    await expect(chaptersDialog).toBeVisible();

    await chaptersDialog
      .getByLabel(/Chapter Timestamps/i)
      .fill(
        '0:00 Intro\n0:32 - Verse 1\n1:08 Chorus\n1:45–2:15 Bridge\n2:15 Outro',
      );
    await expect(chaptersDialog.getByText('5 sections detected')).toBeVisible();
    await page.screenshot({ path: screenshotPath(testInfo, 'chapter-import.png') });

    await chaptersDialog.getByRole('button', { name: 'Import 5 Sections' }).tap();
    await expect(chaptersDialog).toBeHidden();

    // Select Chorus, flag Hotspot, expand Details, add custom technique tag, add note
    await page.getByRole('button', { name: /Chorus 1:08 – 1:45/i }).tap();
    const hotspotBtn = page.getByRole('button', { name: /Hotspot/i });
    await hotspotBtn.tap();
    await expect(hotspotBtn).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: /Show Details/i }).tap();
    await page.getByLabel('Add custom technique tag').fill('16th Hi-Hat Drive');
    await page.getByRole('button', { name: 'Add Tag' }).tap();
    await expect(
      page.getByRole('button', { name: '16th Hi-Hat Drive', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');

    const noteField = page.getByLabel('Section Notes');
    await noteField.fill('Keep right-hand 16ths relaxed through the chorus accents.');
    await noteField.blur();

    // Reorder Chorus up one slot (from position 3 to position 2)
    await page.getByRole('button', { name: 'Move Chorus up' }).tap();
    await expect(page.locator('.studio-section-name')).toHaveText([
      'Intro',
      'Chorus',
      'Verse 1',
      'Bridge',
      'Outro',
    ]);

    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(
      page,
      '.studio-quick-actions button, .studio-section-controls button, .hotspot-toggle, .tag-toggle-btn',
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'song-studio.png'), fullPage: true });

    // Switch to Offline Mode and verify fallback + external links + URL swapper + reload persistence
    await context.setOffline(true);
    await expect(page.getByText(/Offline Mode — YouTube unavailable/i)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Songsterr' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Moises' })).toBeVisible();
    await expect(page.getByLabel('Swap YouTube URL')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'offline-fallback.png') });

    // Reload offline and confirm IndexedDB persistence
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();

    await nav.getByRole('button', { name: 'Songs' }).tap();
    await expect(page.getByRole('heading', { name: 'Everlong' })).toBeVisible();
    await page.getByRole('button', { name: 'Open Studio for Everlong' }).tap();

    await expect(page.locator('.studio-section-name')).toHaveText([
      'Intro',
      'Chorus',
      'Verse 1',
      'Bridge',
      'Outro',
    ]);

    await page.getByRole('button', { name: /Chorus 1:08 – 1:45/i }).tap();
    await expect(page.getByRole('button', { name: /Hotspot/i })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /Show Details/i }).tap();
    await expect(
      page.getByRole('button', { name: '16th Hi-Hat Drive', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Section Notes')).toHaveValue(
      'Keep right-hand 16ths relaxed through the chorus accents.',
    );

    await context.setOffline(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
