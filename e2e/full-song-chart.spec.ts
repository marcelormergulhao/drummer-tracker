import { expect, test, type Page, type TestInfo } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-30';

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

test.describe('Song Studio Full-Width Concatenated Drum Chart (#30, Redmi Pad 2 1280x800)', () => {
  // @rule F4-R4
  test('renders full-width chart with repeat barlines, inline placeholders, bidirectional selection sync, Repeats edit persistence, and collapse toggle', async (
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
    await expect(page.getByTestId('song-studio')).toBeVisible();

    // 1. Verify full-width concatenated chart is expanded above the split-pane workspace
    const chart = page.getByTestId('song-drum-chart');
    await expect(chart).toBeVisible();
    await expect(chart.getByTestId('song-chart-summary')).toHaveText('5 parts · 36 bars');

    const chartBox = await chart.boundingBox();
    const leftBox = await page.locator('.studio-left').boundingBox();
    const rightBox = await page.locator('.studio-right').boundingBox();
    expect(chartBox).not.toBeNull();
    expect(leftBox).not.toBeNull();
    expect(rightBox).not.toBeNull();
    // Chart spans full width across both columns above the split-pane workspace
    expect(chartBox!.width).toBeGreaterThan(leftBox!.width + rightBox!.width * 0.8);
    expect(chartBox!.y + chartBox!.height).toBeLessThanOrEqual(leftBox!.y + 4);
    expect(chartBox!.y + chartBox!.height).toBeLessThanOrEqual(rightBox!.y + 4);

    // Verify repeat barlines, ×N badges, Hotspot badges, and inline placeholder in chronological order
    const blocks = chart.getByTestId('song-chart-block');
    await expect(blocks).toHaveCount(5);

    const introBlock = blocks.nth(0);
    await expect(introBlock).toHaveAttribute('aria-current', 'true');
    await expect(introBlock.getByTestId('staff-repeat-start')).toBeVisible();
    await expect(introBlock.getByTestId('staff-repeat-end')).toBeVisible();
    await expect(introBlock.getByTestId('staff-repeat-badge')).toHaveText('×8');
    await expect(introBlock.getByTestId('chart-hotspot-badge')).toBeVisible();

    const verseBlock = blocks.nth(1);
    await expect(verseBlock.getByTestId('chart-placeholder-repeat')).toHaveText('×8');
    await expect(verseBlock.getByText('No groove yet — tap to add')).toBeVisible();

    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.song-chart-toggle, .song-chart-block');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'full-song-chart.png') });

    // 2. Tap Bridge block inside Full-Song Chart -> updates Selected Section & Tempo Ladder (108 BPM)
    const bridgeBlock = blocks.nth(3);
    await bridgeBlock.tap();
    await expect(bridgeBlock).toHaveAttribute('aria-current', 'true');
    await expect(page.getByLabel('Section name')).toHaveValue('Bridge Half-Time & Snare Build');
    const ladder = page.getByTestId('tempo-ladder-card');
    await expect(ladder.getByLabel('Working BPM', { exact: true })).toHaveValue('108');

    // Verify bidirectional sync: select Chorus from Sections list -> highlights Chorus in Full-Song Chart
    await page.locator('.studio-section-select', { hasText: 'Chorus & Crash-Ride Drive' }).tap();
    const chorusBlock = blocks.nth(2);
    await expect(chorusBlock).toHaveAttribute('aria-current', 'true');
    await expect(page.getByLabel('Section name')).toHaveValue('Chorus & Crash-Ride Drive');

    // 3. Expand Details, edit Repeats (×) on Chorus (8 -> 12), and verify live chart update + reload persistence
    await page.getByRole('button', { name: /Show Details/i }).tap();
    const repeatsInput = page.getByLabel('Repeats (×)');
    await expect(repeatsInput).toHaveValue('8');
    await repeatsInput.fill('12');
    await repeatsInput.press('Enter');

    await expect(chorusBlock.getByTestId('staff-repeat-badge')).toHaveText('×12');
    await expect(chart.getByTestId('song-chart-summary')).toHaveText('5 parts · 40 bars');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'chart-selection-sync.png') });

    // 4. Verify 1-tap Hide Chart / Show Chart toggle
    await chart.getByRole('button', { name: 'Hide Chart' }).tap();
    await expect(chart.getByTestId('song-chart-flow')).toBeHidden();
    await assertNoHorizontalOverflow(page);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'chart-collapsed.png') });

    await chart.getByRole('button', { name: 'Show Chart' }).tap();
    await expect(chart.getByTestId('song-chart-flow')).toBeVisible();

    // 5. Reload page and verify updated Repeats (×12) persisted in IndexedDB
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await page.getByRole('button', { name: 'Open Studio for Holiday' }).tap();

    const reloadedChart = page.getByTestId('song-drum-chart');
    await expect(reloadedChart.getByTestId('song-chart-summary')).toHaveText('5 parts · 40 bars');
    await expect(
      reloadedChart.getByTestId('song-chart-block').nth(2).getByTestId('staff-repeat-badge'),
    ).toHaveText('×12');

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
