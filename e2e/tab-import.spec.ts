import { expect, test } from '@playwright/test';

const E2E_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Times Like These</work-title></work>
  <identification><creator type="composer">Foo Fighters</creator></identification>
  <part-list>
    <score-part id="P1">
      <part-name>Drumkit</part-name>
      <score-instrument id="P1-I37"><instrument-name>Bass Drum 1</instrument-name></score-instrument>
      <score-instrument id="P1-I39"><instrument-name>Acoustic Snare</instrument-name></score-instrument>
      <score-instrument id="P1-I43"><instrument-name>Closed Hi-Hat</instrument-name></score-instrument>
      <score-instrument id="P1-I47"><instrument-name>Open Hi-Hat</instrument-name></score-instrument>
      <midi-instrument id="P1-I37"><midi-channel>10</midi-channel><midi-unpitched>37</midi-unpitched></midi-instrument>
      <midi-instrument id="P1-I39"><midi-channel>10</midi-channel><midi-unpitched>39</midi-unpitched></midi-instrument>
      <midi-instrument id="P1-I43"><midi-channel>10</midi-channel><midi-unpitched>43</midi-unpitched></midi-instrument>
      <midi-instrument id="P1-I47"><midi-channel>10</midi-channel><midi-unpitched>47</midi-unpitched></midi-instrument>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
      <direction><direction-type><rehearsal>Intro Riff</rehearsal></direction-type><sound tempo="145"/></direction>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><chord/><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I43"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I47"/><type>quarter</type></note>
    </measure>
    <measure number="2">
      <direction><direction-type><rehearsal>Verse 1</rehearsal></direction-type></direction>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
    </measure>
    <measure number="3">
      <attributes><divisions>4</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <direction><direction-type><rehearsal>Bridge 6/8</rehearsal></direction-type></direction>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

test.describe('Guided Guitar Pro / MusicXML Song Onboarding (#22)', () => {
  // @rule F4-R3
  test('onboards a new song from a tab file on 1280x800 tablet and persists extracted sections and grooves', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Songs$/i }).click();
    await page.getByRole('button', { name: /New Song/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('link', { name: /Search Ultimate Guitar/i })).toBeVisible();

    const NodeBuffer = (
      globalThis as unknown as { Buffer: { from(input: string, encoding: string): Uint8Array } }
    ).Buffer;
    await dialog.getByLabel(/Import Guitar Pro or MusicXML file/i).setInputFiles({
      name: 'times-like-these.musicxml',
      mimeType: 'application/xml',
      buffer: NodeBuffer.from(E2E_MUSICXML, 'utf8') as never,
    });

    await expect(dialog.getByTestId('tab-review-panel')).toBeVisible();
    await expect(dialog.getByTestId('tab-review-panel').getByText('6/8', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel(/Title \*/i)).toHaveValue('Times Like These');
    await expect(dialog.getByLabel(/Artist \*/i)).toHaveValue('Foo Fighters');
    await expect(dialog.getByLabel(/BPM \*/i)).toHaveValue('145');

    await dialog.getByRole('button', { name: /Save Song/i }).click();

    await expect(page.getByTestId('song-studio')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Times Like These' })).toBeVisible();
    const sectionsPane = page.getByLabel('Song Sections');
    await expect(sectionsPane.getByText('Intro Riff')).toBeVisible();
    await expect(sectionsPane.getByText('Verse 1')).toBeVisible();
    await expect(sectionsPane.getByText('Bridge 6/8')).toBeVisible();
    await expect(page.getByTestId('drum-staff-svg')).toBeVisible();

    // Selecting Bridge 6/8 displays its 6/8 staff and auto-syncs nav-bar metronome to 6/8
    await sectionsPane.getByText('Bridge 6/8').click();
    await expect(page.getByTestId('drum-staff-svg')).toHaveAttribute('data-time-signature', '6/8');
    await expect(page.getByTestId('nav-metronome-meter')).toHaveText('6/8');

    // Persists across reload
    await page.reload();
    await page.getByRole('button', { name: /^Songs$/i }).click();
    await expect(page.getByRole('heading', { name: 'Times Like These' })).toBeVisible();
  });
});
