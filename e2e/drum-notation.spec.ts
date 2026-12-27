import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { gotoWithSampleSongs } from './helpers/seedSampleSongs';

const EVIDENCE_DIR = 'docs/pr-evidence/issue-4';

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

async function makeSampleChartPngFile(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 480;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('Holiday — Chorus Crash-Ride Reference Chart (148 BPM)', 48, 66);

    // Draw 5 staff lines
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i += 1) {
      const y = 160 + i * 36;
      ctx.beginPath();
      ctx.moveTo(48, y);
      ctx.lineTo(1552, y);
      ctx.stroke();
    }

    // Draw sample crash x heads & snare/kick noteheads
    for (let step = 0; step < 8; step += 1) {
      const x = 180 + step * 170;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 14, 124 - 14);
      ctx.lineTo(x + 14, 124 + 14);
      ctx.moveTo(x + 14, 124 - 14);
      ctx.lineTo(x - 14, 124 + 14);
      ctx.stroke();

      if (step === 2 || step === 6) {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.ellipse(x, 214, 18, 13, -0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (step === 0 || step === 3 || step === 4 || step === 5) {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.ellipse(x, 286, 18, 13, -0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return canvas.toDataURL('image/png').split(',')[1];
  });

  const NodeBuffer = (
    globalThis as unknown as { Buffer: { from(input: string, encoding: string): Uint8Array } }
  ).Buffer;
  return {
    name: 'holiday-chorus-chart.png',
    mimeType: 'image/png',
    buffer: NodeBuffer.from(base64, 'base64') as never,
  };
}

test.describe('3-Way Drum Notation Studio & Custom Feeders (Redmi Pad 2 1280x800)', () => {
  // @rule F5-R1, F5-R2, F5-R3
  test('edits drum grid live, attaches & zooms chart screenshot, creates custom Feeder, and persists across reload', async (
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

    await gotoWithSampleSongs(page);

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await page.getByRole('button', { name: 'Open Studio for Holiday' }).tap();
    await expect(page.getByTestId('song-studio')).toBeVisible();

    // Select Chorus & Crash-Ride Drive section (seeded with Holiday chorus pattern)
    await page.locator('.studio-section-select', { hasText: 'Chorus & Crash-Ride Drive' }).tap();
    const staff = page.getByTestId('drum-staff-svg');
    await expect(staff).toBeVisible();
    await expect(staff.locator('[data-staff-line]')).toHaveCount(5);

    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.notation-toolbar button');
    await staff.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshotPath(testInfo, 'song-notation.png') });

    // Open tap-to-edit grid and tap Hi-Hat (closed -> open), Snare (normal -> accent -> ghost), Sticking (R), and 2 Bars
    await page.getByRole('button', { name: /Edit Grid/i }).tap();
    await expect(page.getByTestId('drum-grid-panel')).toBeVisible();

    const hhStep2 = page.getByRole('button', { name: /Hi-Hat bar 1 step 2 \(e\): off/i });
    await hhStep2.tap();
    await page.getByRole('button', { name: /Hi-Hat bar 1 step 2 \(e\): closed/i }).tap();
    await expect(
      page.getByRole('button', { name: /Hi-Hat bar 1 step 2 \(e\): open/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Snare bar 1 step 3 \(&\): off/i }).tap();
    await page.getByRole('button', { name: /Snare bar 1 step 3 \(&\): normal/i }).tap();
    await page.getByRole('button', { name: /Snare bar 1 step 3 \(&\): accent/i }).tap();
    await expect(
      page.getByRole('button', { name: /Snare bar 1 step 3 \(&\): ghost/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Sticking bar 1 step 1 \(1\): off/i }).tap();
    await expect(
      page.getByRole('button', { name: /Sticking bar 1 step 1 \(1\): R/i }),
    ).toBeVisible();

    // Verify 2 Bars (32 steps) stays inside scroll container with zero page horizontal overflow
    await page.getByRole('button', { name: '2 Bars' }).tap();
    await expect(staff).toHaveAttribute('data-bars', '2');
    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.drum-grid-cell >> nth=0');

    // Switch meter to 7/8 -> staff updates to 7/8, Triplets disables, nav-bar metronome syncs to 7/8 (7 dots) with zero overflow
    await page.getByTestId('drum-notation-editor').getByLabel('Time signature').selectOption('7/8');
    await expect(staff).toHaveAttribute('data-time-signature', '7/8');
    await expect(page.getByRole('button', { name: 'Triplets' })).toBeDisabled();
    await expect(page.getByTestId('nav-metronome-meter')).toHaveText('7/8');
    await expect(page.getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '7');
    await assertNoHorizontalOverflow(page);

    await page.getByTestId('drum-notation-editor').scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshotPath(testInfo, 'drum-grid-editor.png') });

    // Expand Details to attach a real chart PNG screenshot (1600px wide -> compressed client-side), tap to zoom lightbox
    await page.getByRole('button', { name: /Show Details/i }).tap();
    const samplePngFile = await makeSampleChartPngFile(page);
    const fileInput = page.getByLabel('Upload chart screenshots');
    await fileInput.setInputFiles(samplePngFile);

    const thumbBtn = page.getByRole('button', { name: 'Zoom screenshot holiday-chorus-chart.png' });
    await expect(thumbBtn).toBeVisible();
    await thumbBtn.tap();

    const lightbox = page.getByRole('dialog', { name: 'holiday-chorus-chart.png' });
    await expect(lightbox).toBeVisible();
    await assertMinTouchTargets(page, 'dialog button');
    await page.screenshot({ path: screenshotPath(testInfo, 'screenshot-lightbox.png') });

    await lightbox.getByRole('button', { name: 'Close screenshot lightbox' }).tap();
    await expect(lightbox).toBeHidden();

    // Navigate to Feeders tab, verify live SVG staff, create custom Feeder with custom tag & groove
    await nav.getByRole('button', { name: 'Feeders' }).tap();
    await expect(page.getByTestId('feeders-view')).toBeVisible();
    await expect(page.getByTestId('drum-staff-svg')).toBeVisible();
    await expect(page.getByTestId('feeders-result-count')).toHaveText('Showing 32 of 32');
    await page.getByLabel('Search feeders').fill('Purdie');
    await expect(page.getByTestId('feeders-result-count')).toHaveText('Showing 2 of 32');
    await page.getByRole('button', { name: 'Clear search' }).tap();
    await expect(page.getByTestId('feeders-result-count')).toHaveText('Showing 32 of 32');

    await page.getByRole('button', { name: /New Feeder/i }).tap();
    const feederDialog = page.getByRole('dialog', { name: 'New Feeder' });
    await expect(feederDialog).toBeVisible();

    await feederDialog.getByLabel(/Feeder Name/i).fill('Paradiddle Groove Builder');
    await feederDialog.getByLabel(/Surface/i).selectOption('kit');
    await feederDialog.getByLabel(/Default BPM/i).fill('112');
    await feederDialog.getByLabel('Add custom feeder tag').fill('Paradiddle');
    await feederDialog.getByRole('button', { name: 'Add Tag' }).tap();
    await feederDialog
      .getByLabel(/Practice Notes/i)
      .fill('Accent beat 1 & 3 on hi-hat/snare with relaxed ghost taps.');
    await feederDialog.getByRole('button', { name: 'Save Feeder' }).tap();
    await expect(feederDialog).toBeHidden();
    await expect(page.getByTestId('nav-metronome-bpm')).toHaveText('112 BPM');

    // Tap a realistic groove in the auto-opened grid
    await page.getByRole('button', { name: /Kick bar 1 step 1 \(1\): off/i }).tap();
    await page.getByRole('button', { name: /Snare bar 1 step 5 \(2\): off/i }).tap();
    await page.getByRole('button', { name: /Snare bar 1 step 5 \(2\): normal/i }).tap();
    await page.getByRole('button', { name: /Hi-Hat bar 1 step 3 \(&\): off/i }).tap();
    await page.getByRole('button', { name: /Hi-Hat bar 1 step 3 \(&\): closed/i }).tap();
    await page.getByRole('button', { name: /Sticking bar 1 step 1 \(1\): off/i }).tap();

    await assertNoHorizontalOverflow(page);
    await assertMinTouchTargets(page, '.feeders-filters button, .notation-toolbar button');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshotPath(testInfo, 'feeders-studio.png') });

    // Reload page and confirm both Feeder and Song Studio notation + screenshot persisted in IndexedDB
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();

    // Check persisted Feeder + custom tag filter
    await nav.getByRole('button', { name: 'Feeders' }).tap();
    await expect(page.getByText('Paradiddle Groove Builder')).toBeVisible();
    const tagFilterGroup = page.getByRole('group', { name: 'Technique tag filter' });
    await tagFilterGroup.getByRole('button', { name: 'Paradiddle' }).tap();
    await expect(page.getByText('Paradiddle Groove Builder')).toBeVisible();
    await expect(page.getByLabel('Selected feeder name')).toHaveValue('Paradiddle Groove Builder');
    await expect(
      page.getByTestId('drum-staff-svg').locator('[data-note-voice="hihat"][data-note-hit="open"]'),
    ).toHaveCount(1);

    // Check persisted Song Studio 2-bar edited groove + attached screenshot
    await nav.getByRole('button', { name: 'Songs' }).tap();
    await page.getByRole('button', { name: 'Open Studio for Holiday' }).tap();
    await page.locator('.studio-section-select', { hasText: 'Chorus & Crash-Ride Drive' }).tap();

    const reloadedStaff = page.getByTestId('drum-staff-svg');
    await expect(reloadedStaff).toHaveAttribute('data-bars', '2');
    await expect(reloadedStaff).toHaveAttribute('data-time-signature', '7/8');
    await expect(
      reloadedStaff.locator('[data-note-voice="hihat"][data-note-hit="open"][data-note-step="1"]'),
    ).toHaveCount(1);
    await expect(
      reloadedStaff.locator('[data-note-voice="snare"][data-note-hit="ghost"][data-note-step="2"]'),
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Zoom screenshot holiday-chorus-chart.png' }),
    ).toBeVisible();

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
