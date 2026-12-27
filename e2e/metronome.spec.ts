import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { gotoWithSampleSongs } from './helpers/seedSampleSongs';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-33';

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

test.describe('Persistent Nav-Bar Metronome & Audio Hand-Off (Redmi Pad 2 1280x800)', () => {
  // @rule F2-R1, F2-R2
  test('renders sticky nav-bar metronome across tabs with shared state, 1-tap Today sync, Song Studio/Feeders auto-sync, Gap pulse, and offline playback', async (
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

    const nav = page.getByRole('navigation', { name: 'Primary' });
    const navMetro = page.getByTestId('nav-metronome-bar');
    await expect(navMetro).toBeVisible();
    await expect(navMetro.getByTestId('nav-metronome-bpm')).toHaveText('148 BPM');
    await expect(page.getByTestId('compact-metronome-bar')).toHaveCount(0);

    // Sticky nav bar fits on 1 crisp row at 1280x800 with >= 44px touch targets and zero overflow
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, 'nav[aria-label="Primary"] button', 44);
    const navBox = await nav.boundingBox();
    expect(navBox && navBox.height).toBeLessThanOrEqual(76);

    // Today Block 1 & Block 3 1-tap Sync BPM snaps nav-bar BPM cleanly
    const warmup = page.getByTestId('today-block-warmup');
    await warmup.getByLabel('Select warm-up feeder').selectOption('feeder-crash-ride-drive');
    await warmup.getByRole('button', { name: /Sync 132 BPM/i }).tap();
    await expect(navMetro.getByTestId('nav-metronome-bpm')).toHaveText('132 BPM');

    const hotspot = page.getByTestId('today-block-hotspot');
    await hotspot.getByRole('button', { name: /Sync 108 BPM/i }).tap();
    await expect(navMetro.getByTestId('nav-metronome-bpm')).toHaveText('108 BPM');

    // Scroll down Today and confirm sticky .tab-nav stays pinned at top: 0
    await page.evaluate(() => window.scrollTo(0, 420));
    const stickyTop = await nav.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    expect(stickyTop).toBe(0);

    // Capture scrolled Today screenshot showing sticky nav-bar metronome + Sync BPM button
    await page.evaluate(() => window.scrollTo(0, 0));
    await navMetro.getByRole('button', { name: /Start click/i }).tap();
    await expect(navMetro.getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(navMetro.locator('[data-testid="nav-metronome-pulse"] [data-active="true"]')).toHaveCount(1);
    await page.screenshot({ path: screenshotPath(testInfo, 'nav-metronome-today.png') });
    await navMetro.getByRole('button', { name: /Stop click/i }).tap();

    // Switch to Metronome tab -> BPM (108) persisted from Today!
    await nav.getByRole('button', { name: 'Metronome' }).tap();
    await expect(page.getByTestId('metronome-view')).toBeVisible();
    await expect(page.getByTestId('metronome-bpm-readout')).toHaveText('108');

    // Touch targets & layout checks on Metronome tab
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.metronome-primary-actions button', 48);
    await assertMinTouchTargets(
      page,
      '.metronome-bpm-controls button, .metronome-subdivision-row button, .mode-toggle-btn',
      44,
    );

    // Multi-meter verification: 7/8 (7 pads & 7 nav dots) and 12/8 (4 compound pads & 4 nav dots) with zero overflow
    const meterSelector = page.getByTestId('metronome-meter-selector');
    await meterSelector.getByRole('button', { name: '7/8' }).tap();
    await expect(page.getByTestId('metronome-beat-flasher')).toHaveAttribute('data-beats', '7');
    await expect(navMetro.getByTestId('nav-metronome-meter')).toHaveText('7/8');
    await expect(navMetro.getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '7');
    await expect(page.getByTestId('metronome-accent-pattern').getByRole('button', { name: '2+2+3 (1, 3, 5)' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await meterSelector.getByRole('button', { name: '12/8' }).tap();
    await expect(page.getByTestId('metronome-beat-flasher')).toHaveAttribute('data-beats', '4');
    await expect(navMetro.getByTestId('nav-metronome-meter')).toHaveText('12/8');
    await expect(navMetro.getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '4');
    await expect(page.getByRole('button', { name: '1/4.' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Return to 4/4 for the subdivision & accent tests below
    await meterSelector.getByRole('button', { name: '4/4' }).tap();
    await expect(page.getByTestId('metronome-beat-flasher')).toHaveAttribute('data-beats', '4');

    // Configure 1/16 subdivision & accents, then verify Triplets preserves Beat 2 accent
    await page.getByRole('button', { name: '1/16' }).tap();
    await expect(page.getByRole('button', { name: '1/16' })).toHaveAttribute('aria-pressed', 'true');
    const accentSection = page.getByTestId('metronome-accent-pattern');
    await expect(accentSection).toBeVisible();
    await assertMinTouchTargets(page, '[data-testid="metronome-accent-pattern"] button', 44);
    await accentSection.getByRole('button', { name: '2 & 4' }).tap();
    await expect(accentSection.getByRole('button', { name: 'Beat 2 (2): accent' })).toBeVisible();
    await page.getByRole('button', { name: 'Triplets' }).tap();
    await expect(accentSection.getByRole('button', { name: 'Beat 2 (2): accent' })).toBeVisible();

    // Tap Tempo several times (~480ms apart -> ~125 BPM)
    const tapBtn = page.getByRole('button', { name: /Tap Tempo/i });
    await tapBtn.tap();
    await page.waitForTimeout(480);
    await tapBtn.tap();
    await page.waitForTimeout(480);
    await tapBtn.tap();
    const tappedBpm = Number(await page.getByTestId('metronome-bpm-readout').textContent());
    expect(tappedBpm).toBeGreaterThanOrEqual(90);
    expect(tappedBpm).toBeLessThanOrEqual(142);

    // Enable Auto-Ladder & Gap Click (1 bar ON / 1 bar MUTE at 200 BPM), start, and verify muted Gap pulse in nav bar
    await page.getByRole('button', { name: /Auto-Ladder Off/i }).tap();
    await expect(page.getByRole('button', { name: /Auto-Ladder On/i })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /Gap Click Off/i }).tap();
    await expect(navMetro.getByRole('button', { name: /Gap mode on/i })).toHaveAttribute('aria-pressed', 'true');

    const bpmInput = page.getByLabel('Metronome BPM');
    await bpmInput.fill('200');
    await bpmInput.press('Enter');
    const barsOnInput = page.getByLabel('Gap Click bars on');
    await barsOnInput.fill('1');
    await barsOnInput.press('Enter');

    await page.getByRole('button', { name: /Start Metronome/i }).tap();
    await expect(page.getByTestId('gap-muted-badge')).toBeVisible({ timeout: 4000 });
    await expect(navMetro.getByTestId('nav-metronome-pulse')).toHaveAttribute('data-muted-bar', 'true');
    await page.screenshot({ path: screenshotPath(testInfo, 'nav-metronome-gap-active.png') });

    // Switch to Songs -> Song Studio while metronome is still running!
    // Active click stays running across tab switches, and BPM auto-syncs to Intro (118 BPM)
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await expect(navMetro.getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Open Studio for Holiday' }).tap();
    await expect(page.getByTestId('song-studio')).toBeVisible();
    await expect(page.getByTestId('compact-metronome-bar')).toHaveCount(0);
    await expect(navMetro.getByTestId('nav-metronome-bpm')).toHaveText('118 BPM');
    await expect(navMetro.getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');
    await assertNoHorizontalOverflow(page);

    // Capture Song Studio screenshot with persistent nav-bar metronome active (disable Gap so green/amber pulse clears muted-bar immediately)
    await navMetro.getByRole('button', { name: /Gap mode on/i }).tap();
    await expect(navMetro.getByRole('button', { name: /Gap mode off/i })).toHaveAttribute('aria-pressed', 'false');
    await expect(navMetro.getByTestId('nav-metronome-pulse')).toHaveAttribute('data-muted-bar', 'false');
    await page.screenshot({ path: screenshotPath(testInfo, 'nav-metronome-studio.png') });

    // Mutual audio hand-off: starting Drum Synth preview automatically stops persistent nav-bar metronome
    await page.getByRole('button', { name: /Play Preview/i }).tap();
    await expect(page.getByRole('button', { name: /Stop Preview/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(navMetro.getByRole('button', { name: /Start click/i })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: /Stop Preview/i }).tap();

    // Verify Feeders auto-syncs nav-bar BPM with zero duplicate compact bar
    await nav.getByRole('button', { name: 'Feeders' }).tap();
    await expect(page.getByTestId('feeders-view')).toBeVisible();
    await expect(page.getByTestId('compact-metronome-bar')).toHaveCount(0);
    await expect(navMetro.getByTestId('nav-metronome-bpm')).toHaveText('132 BPM');
    await assertNoHorizontalOverflow(page);

    // Offline test: toggle offline, start & stop directly from sticky nav-bar metronome with zero console/page errors
    await context.setOffline(true);
    await navMetro.getByRole('button', { name: /Start click/i }).tap();
    await expect(navMetro.getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(250);
    await navMetro.getByRole('button', { name: /Stop click/i }).tap();
    await expect(navMetro.getByRole('button', { name: /Start click/i })).toHaveAttribute('aria-pressed', 'false');
    await context.setOffline(false);

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
