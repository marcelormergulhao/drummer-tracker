import { expect, test, type Page } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-2';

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
  test('boots cleanly, meets tablet ergonomics, captures screenshots, and reloads offline', async ({
    page,
    context,
  }) => {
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
    await expect(page.getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true');

    // Touch targets & layout check on Today
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, 'header button, nav[role="tablist"] button');
    await page.screenshot({ path: `${EVIDENCE_DIR}/today.png` });

    // Switch to Songs
    await page.getByRole('tab', { name: 'Songs' }).tap();
    await expect(page.getByText('Locked Out of Heaven')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: `${EVIDENCE_DIR}/songs.png` });

    // Switch to Feeders
    await page.getByRole('tab', { name: 'Feeders' }).tap();
    await expect(page.getByText('Moeller 8th/16th Stamina')).toBeVisible();
    await expect(page.getByText('Gap-Click Pocket Lock')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: `${EVIDENCE_DIR}/feeders.png` });

    // Switch to Metronome
    await page.getByRole('tab', { name: 'Metronome' }).tap();
    await expect(page.getByRole('heading', { name: 'Precision Metronome' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Open Settings Modal
    await page.getByRole('button', { name: 'Settings' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('2 songs');
    await expect(dialog).toContainText('6 feeders');
    await assertMinTouchTargets(page, '[role="dialog"] button[aria-label="Close settings"]');
    await page.screenshot({ path: `${EVIDENCE_DIR}/settings-modal.png` });

    await page.getByRole('button', { name: 'Close settings' }).tap();
    await expect(dialog).toBeHidden();

    // Ensure Service Worker is active and controlling this client before going offline
    const swReady = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swReady).toBe(true);

    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {
      timeout: 15_000,
    });

    // Simulate offline tablet reload
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();
    await page.getByRole('tab', { name: 'Feeders' }).tap();
    await expect(page.getByText('Moeller 8th/16th Stamina')).toBeVisible();
    await expect(page.getByText('Gap-Click Pocket Lock')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await context.setOffline(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
