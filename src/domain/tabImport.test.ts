import { describe, expect, it } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import {
  MAX_TAB_FILE_BYTES,
  analyzeTabTrack,
  applyVideoOffset,
  buildSectionsFromTabDrafts,
  getDefaultImportMode,
  mapMidiToDrumHit,
  validateTabFile,
  type ParsedTabBar,
  type ParsedTabHit,
  type ParsedTabScore,
} from './tabImport';
import { parseTabFileBytes } from './tabFileLoader';
import { BUILT_IN_TECHNIQUE_TAGS, buildUltimateGuitarSearchUrl, makeSectionRecord } from './songStudio';

function makeRockBar(
  index: number,
  opts: {
    bpm?: number;
    numerator?: number;
    denominator?: number;
    marker?: string;
    extraHits?: ParsedTabHit[];
    useRide?: boolean;
    useCrash?: boolean;
    openHihat?: boolean;
  } = {},
): ParsedTabBar {
  const bpm = opts.bpm ?? 140;
  const numerator = opts.numerator ?? 4;
  const denominator = opts.denominator ?? 4;
  const durationSec = (numerator * (4 / denominator)) * (60 / bpm);
  const hits: ParsedTabHit[] = [];

  for (let i = 0; i < 8; i += 1) {
    const pos = i / 8;
    if (opts.useRide) {
      hits.push({ posInBar: pos, voice: 'ride', hit: 'hit' });
    } else if (opts.useCrash) {
      hits.push({ posInBar: pos, voice: 'crash', hit: 'hit' });
    } else {
      hits.push({
        posInBar: pos,
        voice: 'hihat',
        hit: opts.openHihat && i === 7 ? 'open' : 'hit',
      });
    }
  }
  hits.push({ posInBar: 0, voice: 'kick', hit: 'hit' });
  hits.push({ posInBar: 0.5, voice: 'kick', hit: 'hit' });
  hits.push({ posInBar: 0.25, voice: 'snare', hit: 'accent' });
  hits.push({ posInBar: 0.75, voice: 'snare', hit: 'accent' });
  if (opts.extraHits) hits.push(...opts.extraHits);

  return {
    index,
    numerator,
    denominator,
    bpm,
    startSec: index * durationSec,
    durationSec,
    marker: opts.marker,
    hits,
  };
}

function makeSampleMusicXml(options: { withDrums?: boolean; oddBridge?: boolean } = {}): string {
  const { withDrums = true, oddBridge = false } = options;
  if (!withDrums) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Guitar Only</work-title></work>
  <part-list><score-part id="P1"><part-name>Lead Guitar</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
  }

  const measureXml = (num: number, marker: string | null, tempo: number | null, beats = 4, beatType = 4) => `
    <measure number="${num}">
      ${num === 1 || beats !== 4 ? `<attributes><divisions>4</divisions><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>${num === 1 ? '<clef><sign>percussion</sign></clef>' : ''}</attributes>` : ''}
      ${marker || tempo ? `<direction>${marker ? `<direction-type><rehearsal>${marker}</rehearsal></direction-type>` : ''}${tempo ? `<sound tempo="${tempo}"/>` : ''}</direction>` : ''}
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      <note><chord/><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I43"/><type>quarter</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I39"/><type>quarter</type></note>
      <note><chord/><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I43"/><type>quarter</type></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I37"/><type>quarter</type></note>
      ${beats >= 4 ? '<note><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><instrument id="P1-I47"/><type>quarter</type></note>' : ''}
    </measure>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Everlong Demo</work-title></work>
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
    ${measureXml(1, 'Verse 1', 158)}
    ${measureXml(2, null, null)}
    ${measureXml(3, 'Chorus 1', 158)}
    ${measureXml(4, null, null)}
    ${oddBridge ? measureXml(5, 'Bridge 6/8', 130, 6, 8) : measureXml(5, 'Outro', 142)}
    ${oddBridge ? measureXml(6, null, null, 6, 8) : measureXml(6, null, null)}
  </part>
</score-partwise>`;
}

describe('tabImport validation, mapping, and helpers', () => {
  // @rule F4-R3 (guard)
  it('validates supported extensions, non-empty size, and 10 MB file cap', () => {
    expect(validateTabFile({ name: 'Everlong.gp5', size: 2048 })).toBeNull();
    expect(validateTabFile({ name: 'chart.musicxml', size: 1024 })).toBeNull();
    expect(validateTabFile({ name: 'track.mid', size: 1024 })).toMatch(/Unsupported file type/i);
    expect(validateTabFile({ name: 'empty.gp', size: 0 })).toMatch(/empty/i);
    expect(validateTabFile({ name: 'huge.gp', size: MAX_TAB_FILE_BYTES + 1 })).toMatch(/10 MB/i);
  });

  it('builds Ultimate Guitar Guitar Pro search URLs', () => {
    expect(buildUltimateGuitarSearchUrl('Everlong', 'Foo Fighters')).toBe(
      'https://www.ultimate-guitar.com/search.php?search_type=title&type=500&value=Foo%20Fighters%20Everlong',
    );
  });

  it('maps GM percussion MIDI notes and ghost/accent articulations', () => {
    expect(mapMidiToDrumHit(36)).toEqual({ voice: 'kick', hit: 'hit' });
    expect(mapMidiToDrumHit(38, { isGhost: true })).toEqual({ voice: 'snare', hit: 'ghost' });
    expect(mapMidiToDrumHit(38, { isAccent: true })).toEqual({ voice: 'snare', hit: 'accent' });
    expect(mapMidiToDrumHit(42)).toEqual({ voice: 'hihat', hit: 'hit' });
    expect(mapMidiToDrumHit(46)).toEqual({ voice: 'hihat', hit: 'open' });
    expect(mapMidiToDrumHit(51)).toEqual({ voice: 'ride', hit: 'hit' });
    expect(mapMidiToDrumHit(49)).toEqual({ voice: 'crash', hit: 'hit' });
    expect(mapMidiToDrumHit(43)).toEqual({ voice: 'floorTom', hit: 'hit' });
  });

  // @rule F4-R3 (guard)
  it('shifts YouTube timestamps by offset while clamping >= 0 and defaults Replace vs Append safely', () => {
    expect(applyVideoOffset(10, 35, 5)).toEqual({ startSec: 15, endSec: 40 });
    expect(applyVideoOffset(3, 12, -10)).toEqual({ startSec: 0, endSec: 2 });

    const untouched = [makeSectionRecord({ id: 's1', songId: 'song-1', name: 'Intro', order: 1, targetBpm: 120 })];
    expect(getDefaultImportMode(untouched)).toBe('replace');

    const practiced = [{ ...untouched[0], bestCleanBpm: 100 }];
    expect(getDefaultImportMode(practiced)).toBe('append');

    const withShot = [
      {
        ...untouched[0],
        screenshots: [{ id: 'img1', name: 'a.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: '' }],
      },
    ];
    expect(getDefaultImportMode(withShot)).toBe('append');
  });
});

describe('analyzeTabTrack segmentation, grooves, tags, and hotspots', () => {
  // @rule F4-R3
  it('extracts chronological markers, local tempos, 4/4 grooves, tags, and top hotspots with reasons', () => {
    const bars: ParsedTabBar[] = [
      makeRockBar(0, { marker: 'Verse 1', bpm: 140 }),
      makeRockBar(1, { bpm: 140 }),
      makeRockBar(2, { bpm: 140 }),
      makeRockBar(3, { bpm: 140 }),
      makeRockBar(4, {
        marker: 'Chorus 1',
        bpm: 140,
        useCrash: true,
        extraHits: [
          { posInBar: 0.0625, voice: 'kick', hit: 'hit' }, // Kick double with pos 0
          { posInBar: 0.4375, voice: 'snare', hit: 'ghost' },
        ],
      }),
      makeRockBar(5, {
        bpm: 140,
        useCrash: true,
        extraHits: [
          { posInBar: 0.0625, voice: 'kick', hit: 'hit' },
          { posInBar: 0.4375, voice: 'snare', hit: 'ghost' },
        ],
      }),
      makeRockBar(6, {
        marker: 'Bridge 6/8',
        bpm: 120,
        numerator: 6,
        denominator: 8,
      }),
      makeRockBar(7, { bpm: 120, numerator: 6, denominator: 8 }),
      makeRockBar(8, { marker: 'Chorus 2', bpm: 140, useCrash: true }),
      makeRockBar(9, { bpm: 140, useCrash: true }),
    ];

    const score: ParsedTabScore = {
      title: 'Test Track',
      artist: 'Test Band',
      defaultBpm: 140,
      tracks: [{ index: 0, name: 'Drums', noteCount: 120, bars }],
    };

    const analysis = analyzeTabTrack(score, 0);
    expect(analysis.usedAutoSegmentation).toBe(false);
    expect(analysis.sections.map((s) => s.name)).toEqual([
      'Verse 1',
      'Chorus 1',
      'Bridge 6/8',
      'Chorus 2',
    ]);

    const chorus1 = analysis.sections[1];
    expect(chorus1.pattern).toBeDefined();
    expect(chorus1.pattern?.bars).toBe(1);
    expect(chorus1.tags).toEqual(expect.arrayContaining(['Kick Doubles', 'Ghost Notes', 'Crash Ride']));
    expect(chorus1.tags.every((t) => (BUILT_IN_TECHNIQUE_TAGS as readonly string[]).includes(t))).toBe(true);
    expect(chorus1.isHotspot).toBe(true);
    expect(chorus1.hotspotReasons.length).toBeGreaterThan(0);

    // 6/8 section now extracts a real 12-step 6/8 DrumPattern (no meterNote, not flagged as Odd meter)
    const bridge = analysis.sections[2];
    expect(bridge.targetBpm).toBe(120);
    expect(bridge.pattern).toBeDefined();
    expect(bridge.pattern?.timeSignature).toBe('6/8');
    expect(bridge.pattern?.subdivision).toBe('16th');
    expect(bridge.pattern?.rows.kick).toHaveLength(12);
    expect(bridge.meterNote).toBeUndefined();
    expect(bridge.hotspotReasons).not.toContain('Odd meter');

    const built = buildSectionsFromTabDrafts({
      songId: 'song-test',
      drafts: analysis.sections,
      offsetSec: 4,
    });
    expect(built).toHaveLength(4);
    expect(built[0].startSec).toBe(4);
    expect(built[2].targetBpm).toBe(120);
    expect(built[2].workingBpm).toBe(90);
    expect(built[2].pattern?.timeSignature).toBe('6/8');
  });

  // @rule F4-R3 (guard)
  it('extracts multi-meter grooves for 3/4, 5/4, 7/8, and 12/8, narrows Odd meter to asymmetric/unsupported meters, and falls back cleanly on 9/8', () => {
    const bars: ParsedTabBar[] = [
      makeRockBar(0, { marker: 'Waltz 3/4', numerator: 3, denominator: 4 }),
      makeRockBar(1, { numerator: 3, denominator: 4 }),
      makeRockBar(2, { marker: 'Riff 7/8', numerator: 7, denominator: 8 }),
      makeRockBar(3, { numerator: 7, denominator: 8 }),
      makeRockBar(4, { marker: 'Take 5/4', numerator: 5, denominator: 4 }),
      makeRockBar(5, { numerator: 5, denominator: 4 }),
      makeRockBar(6, { marker: 'Blues 12/8', numerator: 12, denominator: 8 }),
      makeRockBar(7, { numerator: 12, denominator: 8 }),
      makeRockBar(8, { marker: 'Prog 9/8', numerator: 9, denominator: 8 }),
      makeRockBar(9, { numerator: 9, denominator: 8 }),
    ];

    const score: ParsedTabScore = {
      title: 'Multi-Meter Suite',
      artist: 'Prog Band',
      defaultBpm: 140,
      tracks: [{ index: 0, name: 'Drums', noteCount: 160, bars }],
    };

    const analysis = analyzeTabTrack(score, 0);
    const [waltz, riff78, take54, blues128, prog98] = analysis.sections;

    expect(waltz.pattern?.timeSignature).toBe('3/4');
    expect(waltz.pattern?.rows.kick).toHaveLength(12);
    expect(waltz.hotspotReasons).not.toContain('Odd meter');

    expect(riff78.pattern?.timeSignature).toBe('7/8');
    expect(riff78.pattern?.rows.kick).toHaveLength(14);
    expect(riff78.hotspotReasons).toContain('Odd meter');

    expect(take54.pattern?.timeSignature).toBe('5/4');
    expect(take54.pattern?.rows.kick).toHaveLength(20);
    expect(take54.hotspotReasons).toContain('Odd meter');

    expect(blues128.pattern?.timeSignature).toBe('12/8');
    expect(blues128.pattern?.rows.kick).toHaveLength(24);
    expect(blues128.hotspotReasons).not.toContain('Odd meter');

    // Straight 8th-note 12/8 blues groove (12 hi-hat hits, 20 total hits over 6 quarters) must NOT false-positive as 16th Stamina or Fast fills
    const straight128Hits: ParsedTabHit[] = [
      ...Array.from({ length: 12 }, (_, i) => ({ posInBar: i / 12, voice: 'hihat' as const, hit: 'hit' as const })),
      { posInBar: 0, voice: 'kick', hit: 'hit' },
      { posInBar: 6 / 12, voice: 'kick', hit: 'hit' },
      { posInBar: 3 / 12, voice: 'snare', hit: 'accent' },
      { posInBar: 9 / 12, voice: 'snare', hit: 'accent' },
      { posInBar: 2 / 12, voice: 'kick', hit: 'hit' },
      { posInBar: 5 / 12, voice: 'kick', hit: 'hit' },
      { posInBar: 8 / 12, voice: 'kick', hit: 'hit' },
      { posInBar: 11 / 12, voice: 'kick', hit: 'hit' },
    ];
    const bluesBar = (index: number): ParsedTabBar => ({
      index,
      numerator: 12,
      denominator: 8,
      bpm: 130,
      startSec: index * 2.77,
      durationSec: 2.77,
      marker: index === 0 ? 'Slow Blues' : undefined,
      hits: straight128Hits,
    });
    const straight128Analysis = analyzeTabTrack(
      {
        title: 'Straight 12/8',
        artist: 'Blues Trio',
        defaultBpm: 130,
        tracks: [{ index: 0, name: 'Drums', noteCount: 40, bars: [bluesBar(0), bluesBar(1)] }],
      },
      0,
    );
    expect(straight128Analysis.sections[0].tags).not.toContain('16th Stamina');
    expect(straight128Analysis.sections[0].hotspotReasons).not.toContain('Fast fills');

    // Unsupported meter (9/8) leaves pattern empty with meterNote & Odd meter reason
    expect(prog98.pattern).toBeUndefined();
    expect(prog98.meterNote).toContain('9/8');
    expect(prog98.hotspotReasons).toContain('Odd meter');
  });

  // @rule F4-R3
  it('auto-segments markerless tabs by groove changes into Part 1, Part 2, ...', () => {
    const bars: ParsedTabBar[] = [
      makeRockBar(0),
      makeRockBar(1),
      makeRockBar(2),
      makeRockBar(3),
      makeRockBar(4, { useRide: true }),
      makeRockBar(5, { useRide: true }),
      makeRockBar(6, { useRide: true }),
      makeRockBar(7, { useRide: true }),
    ];

    const score: ParsedTabScore = {
      title: 'No Markers',
      artist: 'Indie',
      defaultBpm: 140,
      tracks: [{ index: 0, name: 'Drums', noteCount: 96, bars }],
    };

    const analysis = analyzeTabTrack(score, 0);
    expect(analysis.usedAutoSegmentation).toBe(true);
    expect(analysis.sections.map((s) => s.name)).toEqual(['Part 1', 'Part 2']);
    expect(analysis.sections[1].tags).toContain('Ride Control');
  });

  // @rule F4-R4 (guard)
  it('auto-computes repeatCount from sectionBarSpan / patternBars (rounding and clamping 1..64)', () => {
    // 1) 4-bar 1-bar-groove section -> repeatCount = 4
    // 2) 8-bar alternating 2-bar-groove section -> pattern.bars = 2, repeatCount = 4
    // 3) 70-bar marathon section -> clamped to 64
    const barA = (idx: number, marker?: string) => makeRockBar(idx, { marker });
    const barB = (idx: number) =>
      makeRockBar(idx, {
        extraHits: [{ posInBar: 0.375, voice: 'kick', hit: 'hit' }],
      });

    const bars: ParsedTabBar[] = [
      makeRockBar(0, { marker: 'Verse' }),
      makeRockBar(1),
      makeRockBar(2),
      makeRockBar(3),
      barA(4, 'Alternating Chorus'),
      barB(5),
      barA(6),
      barB(7),
      barA(8),
      barB(9),
      barA(10),
      barB(11),
      ...Array.from({ length: 70 }, (_, k) =>
        makeRockBar(12 + k, { marker: k === 0 ? 'Marathon Vamp' : undefined, useRide: true }),
      ),
    ];

    const score: ParsedTabScore = {
      title: 'Repeat Math',
      artist: 'Test Band',
      defaultBpm: 140,
      tracks: [{ index: 0, name: 'Drums', noteCount: 500, bars }],
    };

    const analysis = analyzeTabTrack(score, 0);
    expect(analysis.sections[0].pattern?.bars).toBe(1);
    expect(analysis.sections[0].repeatCount).toBe(4);
    expect(analysis.sections[1].pattern?.bars).toBe(2);
    expect(analysis.sections[1].repeatCount).toBe(4);
    expect(analysis.sections[2].pattern?.bars).toBe(1);
    expect(analysis.sections[2].repeatCount).toBe(64);

    const built = buildSectionsFromTabDrafts({
      songId: 'song-repeat',
      drafts: analysis.sections,
      offsetSec: 0,
    });
    expect(built.map((s) => s.repeatCount)).toEqual([4, 4, 64]);
  });
});

describe('parseTabFileBytes real MusicXML & Guitar Pro (.gp) parsing', () => {
  // @rule F4-R3
  it('parses real MusicXML and Guitar Pro 7 (.gp) bytes via @coderline/alphatab', async () => {
    const xml = makeSampleMusicXml({ withDrums: true, oddBridge: true });
    const xmlBytes = new TextEncoder().encode(xml);

    const parsedXml = await parseTabFileBytes(xmlBytes, 'everlong.musicxml');
    expect(parsedXml.title).toBe('Everlong Demo');
    expect(parsedXml.artist).toBe('Foo Fighters');
    expect(parsedXml.tracks).toHaveLength(1);
    expect(parsedXml.tracks[0].noteCount).toBeGreaterThan(0);

    const analysis = analyzeTabTrack(parsedXml, parsedXml.tracks[0].index);
    expect(analysis.sections.map((s) => s.name)).toEqual(['Verse 1', 'Chorus 1', 'Bridge 6/8']);
    expect(analysis.sections[0].pattern?.rows.kick?.[0]).toBe('hit');
    expect(analysis.sections[0].pattern?.rows.snare?.[4]).toBe('hit');
    expect(analysis.sections[0].pattern?.rows.hihat?.[12]).toBe('open');
    expect(analysis.sections[0].tags).toContain('Open Hi-Hat');
    expect(analysis.sections[2].pattern).toBeDefined();
    expect(analysis.sections[2].pattern?.timeSignature).toBe('6/8');
    expect(analysis.sections[2].meterNote).toBeUndefined();

    // Also verify real binary Guitar Pro (.gp) parsing via Gp7Exporter round-trip
    const scoreObj = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
      xmlBytes,
      new alphaTab.Settings(),
    );
    const gpBytes = new alphaTab.exporter.Gp7Exporter().export(scoreObj, new alphaTab.Settings());
    const parsedGp = await parseTabFileBytes(gpBytes, 'everlong.gp');
    expect(parsedGp.tracks.length).toBeGreaterThanOrEqual(1);
    expect(parsedGp.tracks[0].noteCount).toBeGreaterThan(0);
  });

  // @rule F4-R3 (guard)
  it('rejects files with no drum track and corrupted binary payloads cleanly', async () => {
    const guitarOnlyBytes = new TextEncoder().encode(makeSampleMusicXml({ withDrums: false }));
    await expect(parseTabFileBytes(guitarOnlyBytes, 'guitar.musicxml')).rejects.toThrow(
      /No drum track found/i,
    );

    const corruptBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7]);
    await expect(parseTabFileBytes(corruptBytes, 'broken.gp5')).rejects.toThrow(/Could not parse/i);
  });
});
