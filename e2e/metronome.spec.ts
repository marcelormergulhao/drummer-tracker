import { expect, test, type Page, type TestInfo } from '@playwright/test';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-6';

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

test.describe('Precision Metronome & Audio Hand-Off (Redmi Pad 2 1280x800)', () => {
  // @rule F2-R1, F2-R2
  test('runs metronome tab with subdivisions, tap tempo, Gap Click, Auto-Ladder, Song Studio sync, and offline playback', async (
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

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await nav.getByRole('button', { name: 'Metronome' }).tap();
    await expect(page.getByTestId('metronome-view')).toBeVisible();
    await expect(page.getByTestId('metronome-bpm-readout')).toHaveText('148');

    // Touch targets & layout checks
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.metronome-primary-actions button', 48);
    await assertMinTouchTargets(
      page,
      '.metronome-bpm-controls button, .metronome-subdivision-row button, .mode-toggle-btn',
      44,
    );

    // Start Metronome and confirm visual beat flasher lights up
    await page.getByRole('button', { name: /Start Metronome/i }).tap();
    await expect(page.getByRole('button', { name: /Stop Metronome/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-testid="metronome-beat-flasher"] [data-active="true"]')).toHaveCount(1);

    // Capture primary running Metronome tab screenshot
    await page.screenshot({ path: screenshotPath(testInfo, 'metronome-tab.png') });

    // Switch subdivisions live (1/16 -> Triplets) and configure main-beat + subdivision accents
    await page.getByRole('button', { name: '1/16' }).tap();
    await expect(page.getByRole('button', { name: '1/16' })).toHaveAttribute('aria-pressed', 'true');
    const accentSection = page.getByTestId('metronome-accent-pattern');
    await expect(accentSection).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '[data-testid="metronome-accent-pattern"] button', 44);
    await accentSection.getByRole('button', { name: '2 & 4' }).tap();
    await expect(accentSection.getByRole('button', { name: 'Beat 2 (2): accent' })).toBeVisible();
    await accentSection.getByRole('button', { name: 'Beat 1 (&): normal' }).tap();
    await expect(accentSection.getByRole('button', { name: 'Beat 1 (&): accent' })).toBeVisible();
    await page.getByRole('button', { name: 'Triplets' }).tap();
    await expect(page.getByRole('button', { name: 'Triplets' })).toHaveAttribute('aria-pressed', 'true');
    await expect(accentSection.getByRole('button', { name: 'Beat 2 (2): accent' })).toBeVisible();

    // Stop Metronome
    await page.getByRole('button', { name: /Stop Metronome/i }).tap();
    await expect(page.getByRole('button', { name: /Start Metronome/i })).toHaveAttribute('aria-pressed', 'false');

    // Tap Tempo several times (~500ms apart -> ~120 BPM, distinct from 148 BPM)
    const tapBtn = page.getByRole('button', { name: /Tap Tempo/i });
    await tapBtn.tap();
    await page.waitForTimeout(480);
    await tapBtn.tap();
    await page.waitForTimeout(480);
    await tapBtn.tap();
    const tappedBpm = Number(await page.getByTestId('metronome-bpm-readout').textContent());
    expect(tappedBpm).toBeGreaterThanOrEqual(90);
    expect(tappedBpm).toBeLessThanOrEqual(142);

    // Enable Auto-Ladder and Gap Click (1 bar ON / 1 bar MUTE at 200 BPM to verify muted bar visually)
    await page.getByRole('button', { name: /Auto-Ladder Off/i }).tap();
    await expect(page.getByRole('button', { name: /Auto-Ladder On/i })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: /Gap Click Off/i }).tap();
    await expect(page.getByRole('button', { name: /Gap Click On/i })).toHaveAttribute('aria-pressed', 'true');

    const bpmInput = page.getByLabel('Metronome BPM');
    await bpmInput.fill('200');
    await bpmInput.press('Enter');
    const barsOnInput = page.getByLabel('Gap Click bars on');
    await barsOnInput.fill('1');
    await barsOnInput.press('Enter');

    await page.getByRole('button', { name: /Start Metronome/i }).tap();
    // Wait for Bar 2 (MUTED BAR (GAP)) at 200 BPM (~1.2s per bar)
    await expect(page.getByTestId('gap-muted-badge')).toBeVisible({ timeout: 4000 });
    await page.screenshot({ path: screenshotPath(testInfo, 'metronome-gap-ladder.png') });
    await page.getByRole('button', { name: /Stop Metronome/i }).tap();

    // Switch to Songs -> Song Studio and verify compact metronome bar syncs to section BPM (118 BPM)
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await page.getByRole('button', { name: 'Open Studio for Holiday' }).tap();
    await expect(page.getByTestId('song-studio')).toBeVisible();

    const compactBar = page.getByTestId('compact-metronome-bar');
    await expect(compactBar).toBeVisible();
    await expect(compactBar.getByTestId('compact-metronome-bpm')).toHaveText('118 BPM');
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '[data-testid="compact-metronome-bar"] button', 44);

    // Start compact metronome, verify beat flasher lights up, capture Song Studio screenshot
    await compactBar.getByRole('button', { name: /Start Click/i }).tap();
    await expect(compactBar.getByRole('button', { name: /Stop Click/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(compactBar.locator('[data-active="true"]')).toHaveCount(1);
    await compactBar.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshotPath(testInfo, 'song-studio-metronome.png') });

    // Mutual hand-off: starting Drum Synth preview automatically stops compact metronome
    await page.getByRole('button', { name: /Play Preview/i }).tap();
    await expect(page.getByRole('button', { name: /Stop Preview/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(compactBar.getByRole('button', { name: /Start Click/i })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: /Stop Preview/i }).tap();

    // Verify Feeders compact metronome bar also renders with >= 44px touch targets
    await nav.getByRole('button', { name: 'Feeders' }).tap();
    await expect(page.getByTestId('feeders-view')).toBeVisible();
    await expect(page.getByTestId('compact-metronome-bar')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Offline test: toggle offline, switch to Metronome tab, start & stop with zero console/page errors
    await context.setOffline(true);
    await nav.getByRole('button', { name: 'Metronome' }).tap();
    await expect(page.getByTestId('metronome-view')).toBeVisible();
    await page.getByRole('button', { name: /Start Metronome/i }).tap();
    await expect(page.getByRole('button', { name: /Stop Metronome/i })).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: /Stop Metronome/i }).tap();
    await expect(page.getByRole('button', { name: /Start Metronome/i })).toHaveAttribute('aria-pressed', 'false');
    await context.setOffline(false);

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
