import { expect, test, type Page } from '@playwright/test';

const SYNC_FILENAME = 'drummer-tracker-sync.json';
const SYNC_STORAGE_KEY = 'drummer-tracker:gist-sync:v1';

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

test.describe('Issue #36: Manual 1-Tap GitHub Gist Cloud Sync', () => {
  // @rule F6-R3, F6-R4
  test('creates private Sync Gist, pairs via pairing code, syncs via top-bar 1-tap button with tombstones, disconnects, and handles 401 errors at 1280x800', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let simulateUnauthorized = false;
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (simulateUnauthorized && text.includes('401')) return;
        consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    let gistContent = '';
    let requestCount = 0;

    await page.route('https://api.github.com/gists**', async (route) => {
      requestCount += 1;
      const req = route.request();
      const method = req.method();

      if (simulateUnauthorized) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Bad credentials' }),
        });
        return;
      }

      if (method === 'POST') {
        const payload = req.postDataJSON() as {
          public: boolean;
          files: Record<string, { content: string }>;
        };
        expect(payload.public).toBe(false);
        gistContent = payload.files[SYNC_FILENAME].content;
        // Credentials must never be embedded in the uploaded Gist JSON
        expect(gistContent).not.toContain('github_pat_e2e_secret');
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ id: 'e2e_gist_999' }),
        });
        return;
      }

      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'e2e_gist_999',
            files: {
              [SYNC_FILENAME]: {
                truncated: false,
                content: gistContent,
              },
            },
          }),
        });
        return;
      }

      if (method === 'PATCH') {
        const payload = req.postDataJSON() as { files: Record<string, { content: string }> };
        gistContent = payload.files[SYNC_FILENAME].content;
        expect(gistContent).not.toContain('github_pat_e2e_secret');
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: 'e2e_gist_999' }),
        });
        return;
      }

      await route.fulfill({ status: 404, body: '{}' });
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();

    // 1. Sync button is hidden before setup, and zero automatic requests occur on load
    await expect(page.getByRole('button', { name: /^Sync$/ })).toHaveCount(0);
    expect(requestCount).toBe(0);

    // 2. Open Settings -> Create Private Sync Gist
    await page.getByRole('button', { name: 'Settings' }).click();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel(/GitHub Token/i).fill('github_pat_e2e_secret');
    await dialog.getByRole('button', { name: /Create Private Sync Gist/i }).click();
    await expect(dialog.getByRole('status')).toContainText('Private Sync Gist created');
    await expect(dialog).toContainText('e2e_gist_999');

    await assertMinTouchTargets(page, '.modal-dialog .settings-actions button');

    // 3. Copy Pairing Code & grab code for second-device test
    await dialog.getByRole('button', { name: /Copy Pairing Code/i }).click();
    const pairingPreview = dialog.getByTestId('pairing-code-preview');
    await expect(pairingPreview).toBeVisible();
    const pairingCode = await pairingPreview.locator('input').inputValue();
    expect(pairingCode.length).toBeGreaterThan(10);

    await dialog.getByRole('button', { name: 'Close settings' }).click();

    // 4. Top header bar now displays compact >=44px Sync button with zero overflow
    const topSyncBtn = page.getByRole('button', { name: /^Sync$/ });
    await expect(topSyncBtn).toBeVisible();
    await assertMinTouchTargets(page, '.sync-button, .wake-button, .top-bar-actions .icon-button');
    await assertNoHorizontalOverflow(page);

    // 5. Simulate remote tablet adding a song and deleting Locked Out of Heaven via tombstone
    const parsedGist = JSON.parse(gistContent);
    parsedGist.songs.push({
      id: 'song-e2e-remote',
      title: 'Seven Nation Army',
      artist: 'The White Stripes',
      bpm: 124,
      status: 'backlog',
      externalLinks: {},
      l3PlayAlong: false,
      l4Drumless: false,
      l5ColdRecall: false,
      updatedAt: '2029-06-01T00:00:00.000Z',
    });
    parsedGist.tombstones = {
      songs: { 'song-locked-out-of-heaven': '2029-06-01T00:00:00.000Z' },
    };
    gistContent = JSON.stringify(parsedGist);

    // 1-tap Sync from top bar pulls remote song & applies tombstone
    await topSyncBtn.click();
    await expect(page.getByTestId('sync-feedback-banner')).toContainText('Synced');

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await nav.getByRole('button', { name: 'Songs' }).click();
    await expect(page.getByText('Seven Nation Army')).toBeVisible();
    await expect(page.getByText('Locked Out of Heaven')).toHaveCount(0);

    // 6. Disconnect Sync wipes credentials from localStorage & hides top-bar Sync button
    await page.getByRole('button', { name: 'Settings' }).click();
    await dialog.getByRole('button', { name: /Disconnect Sync/i }).click();
    await expect(dialog.getByRole('status')).toContainText('disconnected');
    const storedAfterDisconnect = await page.evaluate(
      (key) => localStorage.getItem(key),
      SYNC_STORAGE_KEY,
    );
    expect(storedAfterDisconnect).toBeNull();
    await dialog.getByRole('button', { name: 'Close settings' }).click();
    await expect(page.getByRole('button', { name: /^Sync$/ })).toHaveCount(0);

    // 7. Reconnect via Paste Pairing Code and verify 401 error alert preserves local data
    await page.getByRole('button', { name: 'Settings' }).click();
    await dialog.getByLabel(/Paste Pairing Code/i).fill(pairingCode);
    await dialog.getByRole('button', { name: /Apply Pairing Code/i }).click();
    await expect(dialog.getByRole('status')).toContainText('Pairing code applied');

    simulateUnauthorized = true;
    await dialog.getByRole('button', { name: /Sync Now/i }).click();
    await expect(dialog.getByRole('alert')).toContainText('401 Unauthorized');

    await dialog.getByRole('button', { name: 'Close settings' }).click();
    await expect(page.getByText('Seven Nation Army')).toBeVisible();

    expect(consoleErrors, 'Expected zero console errors').toEqual([]);
    expect(pageErrors, 'Expected zero uncaught page errors').toEqual([]);
  });
});
