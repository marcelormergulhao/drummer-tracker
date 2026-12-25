import { expect, test, type Page, type TestInfo } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-32';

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

test.describe('Song Studio Collapsible Selected Section Details (#32, Redmi Pad 2 1280x800)', () => {
  // @rule F4-R5
  test('keeps Name & Drum Notation front-and-center while collapsed, expands Details below staff, preserves toggle across switches, and meets touch & overflow gates', async (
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

    const refCard = page.getByLabel('Selected Section Reference');
    await refCard.scrollIntoViewIfNeeded();

    // 1. Collapsed default: Name, Listen (disabled without YouTube URL), Hotspot, Show Details, summary & Drum Notation visible
    await expect(refCard.getByLabel('Section name')).toHaveValue('Intro & Tom March');
    await expect(refCard.getByRole('button', { name: 'Listen' })).toBeDisabled();
    await expect(refCard.getByRole('button', { name: 'Hotspot On' })).toHaveAttribute('aria-pressed', 'true');

    const detailsToggle = refCard.getByRole('button', { name: 'Show Details' });
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(detailsToggle).toHaveAttribute('aria-controls', 'selected-section-details');

    const summary = refCard.getByTestId('section-collapsed-summary');
    await expect(summary).toContainText('0:00–0:24');
    await expect(summary).toContainText('×8');
    await expect(summary).toContainText('2 tags');

    const notation = refCard.getByTestId('drum-notation-editor');
    await expect(notation).toBeVisible();
    await expect(refCard.getByRole('button', { name: 'Play Preview' })).toBeVisible();
    await expect(refCard.getByTestId('section-details-panel')).toBeHidden();
    await expect(refCard.getByLabel('Section Notes')).toBeHidden();

    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.reference-header-actions button, .notation-toolbar button');

    await refCard.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshotPath(testInfo, 'section-collapsed.png') });

    const notationBoxBefore = await notation.boundingBox();
    expect(notationBoxBefore).not.toBeNull();

    // 2. Expand Details -> opens BELOW Drum Notation without pushing Drum Notation down
    await detailsToggle.tap();
    await expect(refCard.getByRole('button', { name: 'Hide Details' })).toHaveAttribute('aria-expanded', 'true');
    await expect(summary).toBeHidden();

    const detailsPanel = refCard.getByTestId('section-details-panel');
    await expect(detailsPanel).toBeVisible();
    await expect(detailsPanel.getByLabel('Start (sec)')).toHaveValue('0');
    await expect(detailsPanel.getByLabel('End (sec)')).toHaveValue('24');
    await expect(detailsPanel.getByLabel('Repeats (×)')).toHaveValue('8');
    await expect(detailsPanel.getByLabel('Section Notes')).toBeVisible();
    await expect(detailsPanel.getByLabel('Section reference link')).toBeVisible();
    await expect(detailsPanel.getByText(/Attach Screenshot/i)).toBeVisible();

    const notationBoxAfter = await notation.boundingBox();
    const detailsBox = await detailsPanel.boundingBox();
    expect(notationBoxAfter).not.toBeNull();
    expect(detailsBox).not.toBeNull();
    // Details sits below Drum Notation, and Drum Notation never shifts downward
    expect(detailsBox!.y).toBeGreaterThanOrEqual(notationBoxAfter!.y + notationBoxAfter!.height - 2);
    expect(notationBoxAfter!.y).toBeLessThanOrEqual(notationBoxBefore!.y + 4);

    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(
      page,
      '.reference-header-actions button, .section-details-panel .tag-toggle-btn, .section-details-panel button',
    );

    await page.evaluate(() => {
      const card = document.querySelector('.section-reference-card');
      if (card) {
        const top = card.getBoundingClientRect().top + window.scrollY - 96;
        window.scrollTo(0, Math.max(0, top));
      }
    });
    await page.screenshot({ path: screenshotPath(testInfo, 'section-details-expanded.png') });

    // 3. Preserve expanded/collapsed state across section switches
    await page.locator('.studio-section-select', { hasText: 'Chorus & Crash-Ride Drive' }).tap();
    await expect(refCard.getByLabel('Section name')).toHaveValue('Chorus & Crash-Ride Drive');
    await expect(detailsPanel).toBeVisible();

    await refCard.getByRole('button', { name: 'Hide Details' }).tap();
    await expect(detailsPanel).toBeHidden();
    await page.locator('.studio-section-select', { hasText: 'Bridge Half-Time & Snare Build' }).tap();
    await expect(detailsPanel).toBeHidden();
    await expect(refCard.getByTestId('section-collapsed-summary')).toContainText('×4');

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
