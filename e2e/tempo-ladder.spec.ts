import { expect, test, type Page, type TestInfo } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-31';

function shouldUpdateEvidence(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.UPDATE_PR_EVIDENCE === '1';
}

function evidenceScreenshotPath(testInfo: TestInfo, filename: string): string {
  return shouldUpdateEvidence() ? `${EVIDENCE_DIR}/${filename}` : testInfo.outputPath(filename);
}

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

async function assertMinTouchTargets(page: Page, selector: string, minSize = 44) {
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
    expect(box.height, `${box.label} height should be >= ${minSize}px`).toBeGreaterThanOrEqual(minSize);
    expect(box.width, `${box.label} width should be >= ${minSize}px`).toBeGreaterThanOrEqual(minSize);
  }
}

test.describe('Tempo Ladder, Mastery Gates (L0-L5) & SM-2 (Redmi Pad 2 1280x800)', () => {
  // @rule F1-R1, F1-R2, F1-R3
  test('completes 5-rep streak, preserves bestCleanBpm on miss, advances mastery gates to Mastered + Cold Recall, and persists across reload', async (
    { page },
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

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await page.getByRole('button', { name: 'Open Studio for Holiday' }).tap();
    const studio = page.getByTestId('song-studio');
    await expect(studio).toBeVisible();

    // Verify consolidated top Song Metadata tile is full-width and directly above the Full-Song Drum Chart
    const metaTile = page.getByTestId('song-metadata-tile');
    const chart = page.getByTestId('song-drum-chart');
    await expect(metaTile).toBeVisible();
    await expect(page.getByTestId('mastery-gates-panel')).toHaveCount(0);
    await expect(studio.locator('.status-badge')).toHaveCount(0);
    await expect(studio.locator('.mastery-badge')).toHaveCount(0);

    const metaBox = await metaTile.boundingBox();
    const chartBox = await chart.boundingBox();
    const leftBox = await page.locator('.studio-left').boundingBox();
    const rightBox = await page.locator('.studio-right').boundingBox();
    expect(metaBox).not.toBeNull();
    expect(chartBox).not.toBeNull();
    expect(leftBox).not.toBeNull();
    expect(rightBox).not.toBeNull();
    expect(metaBox!.width).toBeGreaterThan(leftBox!.width + rightBox!.width * 0.8);
    expect(metaBox!.y + metaBox!.height).toBeLessThanOrEqual(chartBox!.y + 4);

    // Verify L1 (reached/green) & L2 (unreached/grey), L3-L5 toggles, and Cold Recall SM-2 hidden in L0-L3
    await expect(metaTile.getByTestId('mastery-pill-l1')).toHaveAttribute('data-reached', 'true');
    await expect(metaTile.getByTestId('mastery-pill-l1')).toContainText('3/3');
    await expect(metaTile.getByTestId('mastery-pill-l2')).toHaveAttribute('data-reached', 'false');
    await expect(metaTile.getByTestId('mastery-pill-l2')).toContainText('0/3');
    await expect(metaTile.getByTestId('cold-recall-sm2-box')).toHaveCount(0);

    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(
      page,
      '.song-meta-back-btn, .mastery-pill.is-toggle, .song-meta-actions button, .song-meta-actions select',
      44,
    );

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: evidenceScreenshotPath(testInfo, 'song-metadata-top.png') });

    const ladder = page.getByTestId('tempo-ladder-card');
    await expect(ladder).toBeVisible();
    await expect(ladder.getByLabel('Working BPM', { exact: true })).toHaveValue('118');
    await expect(ladder.getByLabel('Best Clean BPM', { exact: true })).toHaveValue('118');
    await expect(ladder.getByLabel('Target BPM', { exact: true })).toHaveValue('148');

    await assertMinTouchTargets(page, '.ladder-actions button', 48);
    await assertMinTouchTargets(page, '.step-toggle-group button, .sm2-rating-row button', 44);

    // Tap Clean Rep (+1) 5 times -> steps up 118 -> 123, enrolls SM-2
    const cleanBtn = ladder.getByRole('button', { name: /Clean Rep/i });
    for (let i = 0; i < 5; i += 1) {
      await cleanBtn.tap();
    }
    await expect(ladder.getByLabel('Working BPM', { exact: true })).toHaveValue('123');
    await expect(ladder.getByText(/5\/5 clean! Stepped up to 123 BPM/i)).toBeVisible();

    // Tap 5 more clean reps at 123 -> bestCleanBpm updates to 123, workingBpm steps to 128
    for (let i = 0; i < 5; i += 1) {
      await cleanBtn.tap();
    }
    await expect(ladder.getByLabel('Best Clean BPM', { exact: true })).toHaveValue('123');
    await expect(ladder.getByLabel('Working BPM', { exact: true })).toHaveValue('128');

    // Add 3 clean reps so visual streak pips look lively in run output
    for (let i = 0; i < 3; i += 1) {
      await cleanBtn.tap();
    }
    await expect(ladder.getByText('3 / 5')).toBeVisible();

    await ladder.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('tempo-ladder.png') });

    // Tap Missed (-5 BPM) -> workingBpm drops 128 -> 123, streak resets 0/5, bestCleanBpm stays 123
    await ladder.getByRole('button', { name: /Missed/i }).tap();
    await expect(ladder.getByLabel('Working BPM', { exact: true })).toHaveValue('123');
    await expect(ladder.getByLabel('Best Clean BPM', { exact: true })).toHaveValue('123');
    await expect(ladder.getByText('0 / 5')).toBeVisible();

    // 1-tap toggle L3, L4, L5 Mastery Pills -> reveals Cold Recall SM-2 strip and promotes song to Mastered
    await page.evaluate(() => window.scrollTo(0, 0));
    const l3Btn = metaTile.getByTestId('mastery-pill-l3');
    const l4Btn = metaTile.getByTestId('mastery-pill-l4');
    const l5Btn = metaTile.getByTestId('mastery-pill-l5');

    await l3Btn.tap();
    await expect(l3Btn).toHaveAttribute('aria-pressed', 'true');
    await expect(metaTile.getByTestId('cold-recall-sm2-box')).toHaveCount(0);

    await l4Btn.tap();
    await expect(l4Btn).toHaveAttribute('aria-pressed', 'true');
    const coldRecallBox = metaTile.getByTestId('cold-recall-sm2-box');
    await expect(coldRecallBox).toBeVisible();

    await l5Btn.tap();
    await expect(l5Btn).toHaveAttribute('aria-pressed', 'true');
    await expect(metaTile.getByLabel('Status for Holiday')).toHaveValue('mastered');
    await expect(coldRecallBox).toContainText('14d interval');

    await page.evaluate(() => window.scrollTo(0, 0));
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.cold-recall-strip .sm2-rating-row button', 44);
    await page.screenshot({ path: evidenceScreenshotPath(testInfo, 'song-metadata-l5-recall.png') });

    // Return to Songs shelf and verify computed mastery badges remain intact (L0 Backlog, L5 Mastered)
    await metaTile.getByRole('button', { name: /Back to Songs/i }).tap();
    await expect(page.getByRole('heading', { name: 'Repertoire Shelf' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Mastered/i })).toBeVisible();

    const badges = page.getByTestId('song-mastery-badge');
    await expect(badges).toHaveCount(2);
    await expect(page.locator('.song-card', { hasText: 'Holiday' }).getByTestId('song-mastery-badge')).toHaveText('L5');
    await expect(page.locator('.song-card', { hasText: 'Locked Out of Heaven' }).getByTestId('song-mastery-badge')).toHaveText('L0');
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('songs-mastery-badges.png') });

    // Reload page and confirm all Tempo Ladder, L1-L5 Mastery Pills & Cold Recall SM-2 state persisted in IndexedDB
    await page.reload({ waitUntil: 'domcontentloaded' });
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await page.getByRole('button', { name: 'Open Studio for Holiday' }).tap();

    const reloadedLadder = page.getByTestId('tempo-ladder-card');
    await expect(reloadedLadder.getByLabel('Working BPM', { exact: true })).toHaveValue('123');
    await expect(reloadedLadder.getByLabel('Best Clean BPM', { exact: true })).toHaveValue('123');
    await expect(reloadedLadder.getByText('0 / 5')).toBeVisible();
    await expect(reloadedLadder.getByTestId('hotspot-sm2-box')).toContainText('1d interval');

    const reloadedMeta = page.getByTestId('song-metadata-tile');
    await expect(reloadedMeta.getByLabel('Status for Holiday')).toHaveValue('mastered');
    await expect(reloadedMeta.getByTestId('mastery-pill-l3')).toHaveAttribute('aria-pressed', 'true');
    await expect(reloadedMeta.getByTestId('mastery-pill-l4')).toHaveAttribute('aria-pressed', 'true');
    await expect(reloadedMeta.getByTestId('mastery-pill-l5')).toHaveAttribute('aria-pressed', 'true');
    await expect(reloadedMeta.getByTestId('cold-recall-sm2-box')).toContainText('14d interval');

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
