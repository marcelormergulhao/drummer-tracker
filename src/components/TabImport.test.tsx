import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createSeededTestRepository } from '../test/sampleSongsFixture';
import App from '../App';

const SAMPLE_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>My Hero</work-title></work>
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
      <direction><direction-type><rehearsal>Intro Groove</rehearsal></direction-type><sound tempo="152"/></direction>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><chord/><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I43"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I47"/><type>quarter</type></note>
    </measure>
    <measure number="2">
      <direction><direction-type><rehearsal>Chorus Drive</rehearsal></direction-type></direction>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

function makeRepo() {
  return createSeededTestRepository(`test-tab-import-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
}

describe('Guided Tab Import UI: New Song Onboarding & Song Studio Import', () => {
  // @rule F4-R3
  it('onboards a new song from a MusicXML file, pre-fills metadata, shifts YouTube offset, and saves sections with grooves', async () => {
    const user = userEvent.setup();
    const repo = makeRepo();
    render(<App repository={repo} />);

    // Open Songs tab -> New Song
    await user.click(await screen.findByRole('button', { name: /^Songs$/i }));
    await user.click(await screen.findByRole('button', { name: /New Song/i }));

    const dialog = await screen.findByRole('dialog');
    const modal = within(dialog);

    // Ultimate Guitar search link is present
    const ugLink = modal.getByRole('link', { name: /Search Ultimate Guitar/i });
    expect(ugLink).toHaveAttribute('href', expect.stringContaining('ultimate-guitar.com'));

    // Upload a MusicXML file via the hidden input
    const fileInput = modal.getByLabelText(/Import Guitar Pro or MusicXML file/i) as HTMLInputElement;
    const xmlFile = new File([SAMPLE_MUSICXML], 'my-hero.musicxml', { type: 'application/xml' });
    await user.upload(fileInput, xmlFile);

    // Metadata auto-filled from score & review panel appears
    expect(await modal.findByTestId('tab-review-panel')).toBeInTheDocument();
    expect(modal.getByLabelText(/Title \*/i)).toHaveValue('My Hero');
    expect(modal.getByLabelText(/Artist \*/i)).toHaveValue('Foo Fighters');
    expect(modal.getByLabelText(/BPM \*/i)).toHaveValue(152);

    // Adjust global YouTube offset (+5s)
    const offsetInput = modal.getByLabelText(/YouTube video offset/i);
    await user.clear(offsetInput);
    await user.type(offsetInput, '5');

    // Save Song -> opens Song Studio with imported sections & drum staff
    await user.click(modal.getByRole('button', { name: /Save Song/i }));

    expect(await screen.findByTestId('song-studio')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My Hero' })).toBeInTheDocument();
    const sectionsPane = within(screen.getByLabelText('Song Sections'));
    expect(sectionsPane.getByText('Intro Groove')).toBeInTheDocument();
    expect(sectionsPane.getByText('Chorus Drive')).toBeInTheDocument();
    const savedSections = (await repo.getAllSections()).filter((s) => s.name === 'Intro Groove');
    expect(savedSections[0]?.startSec).toBe(5);
    expect(screen.getByTestId('drum-staff-svg')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show Details/i }));
    expect(screen.getByLabelText(/Start \(sec\)/i)).toHaveValue(5);

    await repo.close();
  });

  // @rule F4-R3 (guard)
  it('defaults to Append in Song Studio when existing sections have logged progress, and rejects unsupported files', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const repo = makeRepo();
    render(<App repository={repo} />);

    // Open starter Holiday (which already has bestCleanBpm > 0 on its sections)
    await user.click(await screen.findByRole('button', { name: /^Songs$/i }));
    await user.click(await screen.findByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByTestId('song-studio');

    await user.click(screen.getByRole('button', { name: /Import Tab File/i }));
    const dialog = await screen.findByRole('dialog');
    const modal = within(dialog);

    // Invalid extension is blocked with alert
    const fileInput = modal.getByLabelText(/Choose Guitar Pro or MusicXML file/i) as HTMLInputElement;
    const badFile = new File(['bad'], 'notes.txt', { type: 'text/plain' });
    await user.upload(fileInput, badFile);
    expect(await modal.findByRole('alert')).toHaveTextContent(/Unsupported file type/i);

    // Valid MusicXML loads and defaults to Append because Holiday has logged progress
    const xmlFile = new File([SAMPLE_MUSICXML], 'holiday-extra.musicxml', { type: 'application/xml' });
    await user.upload(fileInput, xmlFile);
    expect(await modal.findByTestId('tab-review-panel')).toBeInTheDocument();
    expect(modal.getByRole('radio', { name: /Append after existing/i })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    const spy = vi.spyOn(repo, 'putSections');
    await user.click(modal.getByRole('button', { name: /Import 2 Sections/i }));
    expect(spy).toHaveBeenCalledTimes(1);
    const sectionsPane = within(screen.getByLabelText('Song Sections'));
    expect(await sectionsPane.findByText('Intro Groove')).toBeInTheDocument();
    // Existing Holiday sections are preserved
    expect(sectionsPane.getByText('Intro & Tom March')).toBeInTheDocument();

    await repo.close();
  });
});
