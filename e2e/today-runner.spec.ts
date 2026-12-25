import { expect, test, type Page, type TestInfo } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-7';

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

test.describe('Today 30-Min Session Runner & Repertoire Progress (Redmi Pad 2 1280x800)', () => {
  // @rule F3-R1, F3-R2
  test('runs weekday session, block timer, inline hotspot ladder, Pad-Only Day, session log, and persists across reload', async (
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

    // Block 1: matched warm-up feeder + wider 2-bar responsive SVG staff + synced compact metronome + Next Match cycle
    const warmup = page.getByTestId('today-block-warmup');
    const review = page.getByTestId('today-spaced-review');
    const hotspot = page.getByTestId('today-block-hotspot');
    const playalong = page.getByTestId('today-block-playalong');

    // Verify top-to-bottom single-column layout on 1280x800 tablet
    const b1Box = await warmup.boundingBox();
    const b2Box = await review.boundingBox();
    expect(b1Box && b2Box && b2Box.y > b1Box.y + b1Box.height - 2).toBe(true);

    const initialWarmup = (await warmup.getByTestId('warmup-selected-name').textContent()) ?? '';
    expect(initialWarmup.length).toBeGreaterThan(0);
    await expect(warmup.getByTestId('drum-staff-svg')).toBeVisible();
    await expect(warmup.getByTestId('drum-staff-svg')).toHaveAttribute('data-display-bars', '2');
    await expect(warmup.getByRole('button', { name: /Sync \d+ BPM/i })).toBeVisible();
    await warmup.getByRole('button', { name: /Next matched warm-up/i }).click();
    await expect(warmup.getByTestId('warmup-selected-name')).not.toHaveText(initialWarmup);

    // Check off Block 1 -> auto-collapses body while keeping timer and Show toggle accessible
    await warmup.getByLabel('Mark Warm-Up done').click();
    await expect(warmup.getByLabel('Mark Warm-Up done')).toBeChecked();
    await expect(warmup.getByTestId('drum-staff-svg')).toBeHidden();
    await expect(warmup.getByRole('button', { name: /Show Warm-Up details/i })).toBeVisible();

    await warmup.getByRole('button', { name: 'Start Warm-Up timer' }).tap();
    await expect(warmup.getByRole('button', { name: 'Pause Warm-Up timer' })).toBeVisible();
    await warmup.getByRole('button', { name: 'Pause Warm-Up timer' }).tap();
    await expect(warmup.getByRole('button', { name: 'Start Warm-Up timer' })).toBeVisible();

    // Block 3: inline Priority Hotspot Tempo Ladder (Bridge 108/148) + wider 2-bar Hotspot staff + 1-tap Sync BPM
    await expect(hotspot.getByTestId('drum-staff-svg')).toBeVisible();
    await expect(hotspot.getByTestId('drum-staff-svg')).toHaveAttribute('data-display-bars', '2');
    await hotspot.getByRole('button', { name: /Sync 108 BPM/i }).tap();
    await expect(page.getByTestId('nav-metronome-bpm')).toHaveText('108 BPM');
    await expect(hotspot).toContainText('108 BPM');
    const cleanBtn = hotspot.getByRole('button', { name: /Clean Rep/i });
    await cleanBtn.tap();
    await cleanBtn.tap();
    await expect(hotspot.getByText('2 / 5')).toBeVisible();
    await expect(playalong).toBeVisible();

    // Verify tablet layout & touch targets on weekday view
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.hero-actions button, .block-done-toggle, .timer-btn, .sync-bpm-btn', 44);
    await assertMinTouchTargets(page, '[data-testid="today-block-hotspot"] .ladder-actions button', 48);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'today-weekday.png') });

    // Toggle Pad-Only Day -> verify adapted Blocks 2-4 & logger defaults
    const padToggle = page.getByRole('button', { name: /Pad-Only Day/i });
    await padToggle.tap();
    await expect(padToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('today-spaced-review')).toContainText(/practice pad/i);
    await expect(hotspot).toContainText(/practice pad/i);
    await expect(page.getByTestId('today-block-playalong')).toContainText(/practice pad/i);

    const logger = page.getByTestId('session-logger-card');
    await expect(logger.getByRole('button', { name: 'Pad-Only' })).toHaveAttribute('aria-pressed', 'true');
    await expect(logger.getByLabel(/Kit \(min\)/i)).toHaveValue('0');
    await expect(logger.getByLabel(/Pad \(min\)/i)).toHaveValue('30');

    await assertNoHorizontalOverflow(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'today-pad-only.png') });

    // Toggle back to Weekday mode, set Kit 20 / Pad 10 + note, and log session
    await padToggle.tap();
    await expect(padToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(logger.getByLabel(/Kit \(min\)/i)).toHaveValue('25');
    await expect(logger.getByLabel(/Pad \(min\)/i)).toHaveValue('5');

    await logger.getByLabel(/Kit \(min\)/i).fill('20');
    await logger.getByLabel(/Pad \(min\)/i).fill('10');
    await logger.getByLabel(/Session note/i).fill('Bridge snare build locked at 108 BPM');
    await logger.getByRole('button', { name: /Log Session/i }).tap();

    // Verify stats strip, recent sessions list, and Repertoire Shelf updated
    const statsStrip = page.getByTestId('today-stats-strip');
    await expect(statsStrip).toContainText('1 d');
    await expect(statsStrip).toContainText('20 min');
    await expect(statsStrip).toContainText('10 min');
    await expect(logger).toContainText('Bridge snare build locked at 108 BPM');

    const shelf = page.getByTestId('repertoire-shelf-card');
    await expect(shelf).toContainText('0 / 12');
    await expect(shelf.getByRole('button', { name: /Holiday/i })).toBeVisible();

    await logger.scrollIntoViewIfNeeded();
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(
      page,
      '[data-testid="session-logger-card"] button, [data-testid="repertoire-shelf-card"] button',
      44,
    );
    await page.screenshot({ path: screenshotPath(testInfo, 'today-logged-repertoire.png') });

    // Reload page and confirm persistence in IndexedDB
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();

    const reloadedStats = page.getByTestId('today-stats-strip');
    await expect(reloadedStats).toContainText('1 d');
    await expect(reloadedStats).toContainText('20 min');
    await expect(reloadedStats).toContainText('10 min');
    await expect(page.getByTestId('today-block-hotspot').getByText('2 / 5')).toBeVisible();
    await expect(page.getByTestId('session-logger-card')).toContainText(
      'Bridge snare build locked at 108 BPM',
    );
    await expect(page.getByTestId('repertoire-shelf-card')).toContainText('0 / 12');

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
