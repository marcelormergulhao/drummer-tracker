/** Full-width lead-sheet concatenated song drum chart with musical repeats, inline placeholders, and bidirectional section selection. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Flame, Music2, Plus } from 'lucide-react';
import type { Section } from '../domain/types';
import { clampRepeatCount, resolveTimeSignature } from '../domain/drumNotation';
import { DrumStaffSvg } from './DrumStaffSvg';

export interface SongDrumChartProps {
  songTitle: string;
  songBpm: number;
  sections: Section[];
  selectedSectionId: string | null;
  onSelectSection: (sectionId: string) => void;
  onRequestAddPattern?: (sectionId: string) => void;
}

const METER_NOTE_RE = /\b([1-9]\d?\/(?:2|4|8|16|32))\b/;

function extractMeterBadge(note?: string): string | null {
  if (!note) return null;
  const match = METER_NOTE_RE.exec(note);
  return match ? match[1] : null;
}

export function SongDrumChart({
  songTitle,
  songBpm,
  sections,
  selectedSectionId,
  onSelectSection,
  onRequestAddPattern,
}: SongDrumChartProps) {
  const [expanded, setExpanded] = useState(true);
  const chartBodyId = useId();
  const blockRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const prevSelectedIdRef = useRef<string | null>(selectedSectionId);

  const totalBars = useMemo(
    () =>
      sections.reduce((sum, sec) => {
        const patternBars = sec.pattern?.bars ?? 1;
        const repeats = clampRepeatCount(sec.repeatCount ?? 1);
        return sum + patternBars * repeats;
      }, 0),
    [sections],
  );

  useEffect(() => {
    if (!expanded) {
      prevSelectedIdRef.current = selectedSectionId;
      return;
    }
    if (selectedSectionId && selectedSectionId !== prevSelectedIdRef.current) {
      const el = blockRefs.current.get(selectedSectionId);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    }
    prevSelectedIdRef.current = selectedSectionId;
  }, [selectedSectionId, expanded]);

  const partLabel = sections.length === 1 ? '1 part' : `${sections.length} parts`;
  const barLabel = totalBars === 1 ? '1 bar' : `${totalBars} bars`;

  function handleBlockClick(section: Section) {
    if (!section.pattern && section.id === selectedSectionId && onRequestAddPattern) {
      onRequestAddPattern(section.id);
      return;
    }
    onSelectSection(section.id);
  }

  return (
    <section
      className={`studio-card song-drum-chart ${expanded ? 'is-expanded' : 'is-collapsed'}`}
      aria-label={`Full-Song Drum Chart for ${songTitle}`}
      data-testid="song-drum-chart"
    >
      <div className="song-chart-header">
        <div className="song-chart-title-group">
          <div className="song-chart-heading">
            <Music2 size={17} aria-hidden="true" className="hotspot-icon" />
            <h2>Song Drum Chart</h2>
          </div>
          <span className="song-chart-summary" data-testid="song-chart-summary">
            {partLabel} · {barLabel}
          </span>
        </div>

        <button
          type="button"
          className="btn-secondary song-chart-toggle"
          aria-expanded={expanded}
          aria-controls={chartBodyId}
          onClick={() => setExpanded((prev) => !prev)}
        >
          <span>{expanded ? 'Hide Chart' : 'Show Chart'}</span>
          {expanded ? (
            <ChevronUp size={16} aria-hidden="true" />
          ) : (
            <ChevronDown size={16} aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <div id={chartBodyId}>
          {sections.length === 0 ? (
            <div className="song-chart-empty">
              <p className="muted-text">
                Add sections below to map the full-song drum chart and repeat structure.
              </p>
            </div>
          ) : (
            <div className="song-chart-flow" data-testid="song-chart-flow">
              {sections.map((sec, idx) => {
                const isSelected = sec.id === selectedSectionId;
                const effectiveRepeats = clampRepeatCount(sec.repeatCount ?? 1);
                const hasPattern = Boolean(sec.pattern);
                const isTwoBar = sec.pattern?.bars === 2;
                const patternMeter = sec.pattern ? resolveTimeSignature(sec.pattern.timeSignature) : null;
                const meterBadge =
                  patternMeter && patternMeter !== '4/4'
                    ? patternMeter
                    : !hasPattern
                      ? extractMeterBadge(sec.note)
                      : null;
                const hasLocalTempo = sec.targetBpm !== songBpm;

                return (
                  <button
                    key={sec.id}
                    ref={(node) => {
                      if (node) blockRefs.current.set(sec.id, node);
                      else blockRefs.current.delete(sec.id);
                    }}
                    type="button"
                    className={`song-chart-block ${isSelected ? 'is-selected' : ''} ${
                      hasPattern ? (isTwoBar ? 'is-two-bar' : 'is-one-bar') : 'is-placeholder'
                    }`}
                    aria-label={`Chart part ${idx + 1}: ${sec.name}${effectiveRepeats > 1 ? ` (×${effectiveRepeats})` : ''}`}
                    aria-current={isSelected ? 'true' : undefined}
                    data-testid="song-chart-block"
                    data-section-id={sec.id}
                    onClick={() => handleBlockClick(sec)}
                  >
                    <div className="song-chart-block-head">
                      <span className="section-index">{idx + 1}</span>
                      {sec.isHotspot && (
                        <span
                          className="chart-hotspot-badge"
                          data-testid="chart-hotspot-badge"
                          title="Hotspot section"
                        >
                          <Flame size={13} aria-hidden="true" />
                        </span>
                      )}
                      <span className="song-chart-block-name">{sec.name}</span>

                      <span className="song-chart-block-meta">
                        {hasLocalTempo && <span className="chart-meta-chip">{sec.targetBpm} BPM</span>}
                        {meterBadge && <span className="chart-meta-chip is-meter">{meterBadge}</span>}
                        {!hasPattern && effectiveRepeats > 1 && (
                          <span
                            className="chart-repeat-chip"
                            data-testid="chart-placeholder-repeat"
                          >
                            ×{effectiveRepeats}
                          </span>
                        )}
                      </span>
                    </div>

                    {sec.pattern ? (
                      <div className="song-chart-staff-wrap">
                        <DrumStaffSvg
                          pattern={sec.pattern}
                          repeatCount={effectiveRepeats}
                          title={`${sec.name} drum notation`}
                          testId="chart-drum-staff-svg"
                        />
                      </div>
                    ) : (
                      <div className="song-chart-placeholder-body">
                        <Plus size={15} aria-hidden="true" />
                        <span>
                          {isSelected ? 'No groove yet — tap again to add' : 'No groove yet — tap to add'}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
