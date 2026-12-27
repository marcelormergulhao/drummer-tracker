import { expect, test, type Page, type TestInfo } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-2';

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
    elements.map((el) => {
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

test.describe('Drummer Tracker App Shell (Redmi Pad 2 1280x800)', () => {
  test('boots cleanly, meets tablet ergonomics, captures screenshots, and reloads offline', async (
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
    await expect(page.getByRole('heading', { name: 'Pick an Active Song' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Choose Active Song/i })).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('nav-metronome-bar')).toBeVisible();

    // Touch targets & layout check on Today
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, 'header button, nav[aria-label="Primary"] button');
    await page.screenshot({ path: screenshotPath(testInfo, 'today.png') });

    // Switch to Songs (starts completely fresh with 0 pre-loaded songs)
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await expect(nav.getByRole('button', { name: 'Songs' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Repertoire Shelf', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Your repertoire shelf is empty/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /New Song/i })).toBeVisible();
    await expect(page.getByText('Holiday')).toHaveCount(0);
    await expect(page.getByText('Locked Out of Heaven')).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: screenshotPath(testInfo, 'songs.png') });

    // Switch to Feeders
    await nav.getByRole('button', { name: 'Feeders' }).tap();
    await expect(nav.getByRole('button', { name: 'Feeders' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('Moeller 8th/16th Stamina')).toBeVisible();
    await expect(page.getByText('Gap-Click Pocket Lock')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: screenshotPath(testInfo, 'feeders.png') });

    // Switch to Metronome
    await nav.getByRole('button', { name: 'Metronome' }).tap();
    await expect(nav.getByRole('button', { name: 'Metronome' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Precision Metronome' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Ensure Service Worker is active and controlling before opening Settings / going offline
    const swReady = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swReady).toBe(true);

    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {
      timeout: 15_000,
    });

    // Open Settings Modal (uses native <dialog>)
    await page.getByRole('button', { name: 'Settings' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('0 songs');
    await expect(dialog).toContainText('32 feeders');
    await expect(dialog).toContainText('Offline PWA cache ready');
    await assertMinTouchTargets(page, 'dialog button[aria-label="Close settings"]');
    await page.screenshot({ path: screenshotPath(testInfo, 'settings-modal.png') });

    await page.getByRole('button', { name: 'Close settings' }).tap();
    await expect(dialog).toBeHidden();

    // Simulate offline tablet reload
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: 'Pick an Active Song' })).toBeVisible();
    await nav.getByRole('button', { name: 'Feeders' }).tap();
    await expect(page.getByText('Moeller 8th/16th Stamina')).toBeVisible();
    await expect(page.getByText('Gap-Click Pocket Lock')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await context.setOffline(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
