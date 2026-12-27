/** Renders a dark-mode 5-line multi-meter SVG drum staff with optional musical repeat barlines, ×N badge, and active playhead. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DrumPattern } from '../domain/types';
import {
  buildDrumStaffLayout,
  computeResponsiveDisplayBars,
  getStepsPerBar,
  normalizePatternSubdivision,
  resolveTimeSignature,
} from '../domain/drumNotation';

interface DrumStaffSvgProps {
  pattern: DrumPattern;
  activeStep?: number | null;
  title?: string;
  /** When true (read-only practice staves), visually repeats phrases to fill wider tablet/desktop layouts. */
  responsiveMeasures?: boolean;
  /** When > 1, frames the staff with standard musical repeat barlines (|: / :|) and a crisp ×N badge. */
  repeatCount?: number;
  /** Optional custom test ID (defaults to 'drum-staff-svg'). */
  testId?: string;
}

export function DrumStaffSvg({
  pattern,
  activeStep = null,
  title = 'Drum notation staff',
  responsiveMeasures = false,
  repeatCount,
  testId = 'drum-staff-svg',
}: DrumStaffSvgProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 0,
  );

  useEffect(() => {
    if (!responsiveMeasures) return;
    const el = frameRef.current;
    if (!el) return;

    const measure = () => {
      const width = el.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0);
      setContainerWidth(width);
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        const entryWidth = entries[0]?.contentRect?.width;
        if (entryWidth && entryWidth > 0) {
          setContainerWidth(entryWidth);
        }
      });
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [responsiveMeasures]);

  const timeSignature = resolveTimeSignature(pattern.timeSignature);
  const effectiveSub = normalizePatternSubdivision(pattern.subdivision, timeSignature);
  const stepsPerBar = getStepsPerBar(effectiveSub, timeSignature);
  const displayBars = responsiveMeasures
    ? computeResponsiveDisplayBars(pattern.bars, containerWidth, stepsPerBar)
    : pattern.bars;

  const layout = useMemo(
    () => buildDrumStaffLayout(pattern, { displayBars, repeatCount }),
    [pattern, displayBars, repeatCount],
  );
  const staffStartX = layout.barlines[0].x;
  const staffEndX = layout.barlines[layout.barlines.length - 1].x;
  const topStaffY = layout.staffLines[0];
  const bottomStaffY = layout.staffLines[4];

  return (
    <div ref={frameRef} className="drum-staff-frame">
      <svg
        className={`drum-staff-svg ${responsiveMeasures ? 'is-responsive' : ''}`}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        role="img"
        aria-label={title}
        data-testid={testId}
        data-bars={pattern.bars}
        data-display-bars={displayBars}
        data-subdivision={effectiveSub}
        data-time-signature={timeSignature}
        data-note-count={layout.noteheads.length}
        data-repeat-count={layout.repeat?.count}
      >
        {/* Active playhead step highlight */}
        {activeStep !== null && layout.stepColumns[activeStep] && (
          <rect
            className="staff-playhead"
            data-testid="staff-playhead"
            data-step={activeStep}
            x={layout.stepColumns[activeStep].x - layout.stepColumns[activeStep].width / 2}
            y={8}
            width={layout.stepColumns[activeStep].width}
            height={layout.height - 14}
            rx={6}
          />
        )}

        {/* Subtle beat-start vertical guides */}
        {layout.stepColumns.map((col) =>
          col.isBeatStart ? (
            <line
              key={`guide-${col.stepIndex}`}
              className="staff-beat-guide"
              x1={col.x}
              y1={topStaffY - 8}
              x2={col.x}
              y2={bottomStaffY + 8}
            />
          ) : null,
        )}

        {/* 5 Standard Staff Lines */}
        {layout.staffLines.map((y, idx) => (
          <line
            key={`line-${idx}`}
            className="staff-line"
            data-staff-line={idx + 1}
            x1={staffStartX}
            y1={y}
            x2={staffEndX}
            y2={y}
          />
        ))}

        {/* Barlines & Musical Repeat Signs */}
        {layout.barlines.map((bar, idx) => {
          if (bar.kind === 'repeat-start' && layout.repeat) {
            return (
              <g key={`bar-${idx}`} className="staff-repeat-barline" data-testid="staff-repeat-start">
                <line x1={bar.x} y1={topStaffY} x2={bar.x} y2={bottomStaffY} strokeWidth={4} />
                <line x1={bar.x + 5} y1={topStaffY} x2={bar.x + 5} y2={bottomStaffY} strokeWidth={1.5} />
                <circle className="staff-repeat-dot" cx={bar.x + 11} cy={layout.repeat.dotTopY} r={2.8} />
                <circle className="staff-repeat-dot" cx={bar.x + 11} cy={layout.repeat.dotBottomY} r={2.8} />
              </g>
            );
          }
          if (bar.kind === 'repeat-end' && layout.repeat) {
            return (
              <g key={`bar-${idx}`} className="staff-repeat-barline" data-testid="staff-repeat-end">
                <circle className="staff-repeat-dot" cx={bar.x - 11} cy={layout.repeat.dotTopY} r={2.8} />
                <circle className="staff-repeat-dot" cx={bar.x - 11} cy={layout.repeat.dotBottomY} r={2.8} />
                <line x1={bar.x - 5} y1={topStaffY} x2={bar.x - 5} y2={bottomStaffY} strokeWidth={1.5} />
                <line x1={bar.x} y1={topStaffY} x2={bar.x} y2={bottomStaffY} strokeWidth={4} />
              </g>
            );
          }
          if (bar.kind === 'end') {
            return (
              <g key={`bar-${idx}`} className="staff-barline-end">
                <line x1={bar.x - 5} y1={topStaffY} x2={bar.x - 5} y2={bottomStaffY} strokeWidth={1.5} />
                <line x1={bar.x} y1={topStaffY} x2={bar.x} y2={bottomStaffY} strokeWidth={4} />
              </g>
            );
          }
          return (
            <line
              key={`bar-${idx}`}
              className="staff-barline"
              x1={bar.x}
              y1={topStaffY}
              x2={bar.x}
              y2={bottomStaffY}
            />
          );
        })}

        {/* Repeat Count Badge (×N) */}
        {layout.repeat && (
          <g className="staff-repeat-badge" data-testid="staff-repeat-badge">
            <rect
              x={layout.repeat.badge.x}
              y={layout.repeat.badge.y}
              width={layout.repeat.badge.width}
              height={layout.repeat.badge.height}
              rx={6}
            />
            <text
              x={layout.repeat.badge.textX}
              y={layout.repeat.badge.textY}
              textAnchor="middle"
            >
              {layout.repeat.badge.label}
            </text>
          </g>
        )}

        {/* Neutral Percussion Clef */}
        <g className="staff-clef" aria-hidden="true">
          <rect
            x={layout.clef.x - 5}
            y={layout.clef.topY}
            width={3.5}
            height={layout.clef.bottomY - layout.clef.topY}
            rx={1}
          />
          <rect
            x={layout.clef.x + 2}
            y={layout.clef.topY}
            width={3.5}
            height={layout.clef.bottomY - layout.clef.topY}
            rx={1}
          />
        </g>

        {/* Time Signature */}
        <g className="staff-time-sig" data-testid="staff-time-sig" aria-hidden="true">
          <text
            x={layout.timeSignature.x}
            y={layout.timeSignature.topY}
            textAnchor="middle"
            className={layout.timeSignature.numerator.length > 1 ? 'is-wide-num' : undefined}
          >
            {layout.timeSignature.numerator}
          </text>
          <text x={layout.timeSignature.x} y={layout.timeSignature.bottomY} textAnchor="middle">
            {layout.timeSignature.denominator}
          </text>
        </g>

        {/* Triplet Brackets */}
        {layout.tripletBrackets.map((br) => (
          <g key={`tri-${br.barIndex}-${br.beatIndex}`} className="staff-triplet">
            <path
              d={`M ${br.x1} ${br.y + 5} L ${br.x1} ${br.y} L ${br.labelX - 7} ${br.y} M ${br.labelX + 7} ${br.y} L ${br.x2} ${br.y} L ${br.x2} ${br.y + 5}`}
              fill="none"
            />
            <text x={br.labelX} y={br.y + 4} textAnchor="middle">
              3
            </text>
          </g>
        ))}

        {/* Stems */}
        {layout.stems.map((stem) => (
          <line
            key={`stem-${stem.layer}-${stem.stepIndex}`}
            className={`staff-stem staff-stem-${stem.layer}`}
            x1={stem.x}
            y1={stem.y1}
            x2={stem.x}
            y2={stem.y2}
          />
        ))}

        {/* Beat Beams */}
        {layout.beams.map((beam, idx) => (
          <line
            key={`beam-${idx}`}
            className={`staff-beam staff-beam-${beam.layer}`}
            x1={beam.x1}
            y1={beam.y}
            x2={beam.x2}
            y2={beam.y}
            strokeWidth={beam.level === 1 ? 4 : 2.8}
          />
        ))}

        {/* Noteheads, Ledger Lines, Accents, Open Rings, Ghost Parens */}
        {layout.noteheads.map((note) => {
          const isCurrent = activeStep === note.stepIndex;
          return (
            <g
              key={`note-${note.voice}-${note.stepIndex}`}
              className={`staff-note staff-note-${note.voice} ${note.ghost ? 'is-ghost' : ''} ${note.hit === 'accent' ? 'is-accent' : ''} ${isCurrent ? 'is-active' : ''}`}
              data-note-voice={note.voice}
              data-note-hit={note.hit}
              data-note-step={note.stepIndex}
            >
              {note.ledgerLine && (
                <line
                  className="staff-ledger-line"
                  x1={note.x - 10}
                  y1={note.y}
                  x2={note.x + 10}
                  y2={note.y}
                />
              )}

              {note.shape === 'x' ? (
                <g className="staff-notehead-x">
                  <line x1={note.x - 5} y1={note.y - 5} x2={note.x + 5} y2={note.y + 5} />
                  <line x1={note.x + 5} y1={note.y - 5} x2={note.x - 5} y2={note.y + 5} />
                </g>
              ) : (
                <ellipse
                  className="staff-notehead-oval"
                  cx={note.x}
                  cy={note.y}
                  rx={note.ghost ? 4.4 : 6}
                  ry={note.ghost ? 3.5 : 4.6}
                  transform={`rotate(-18 ${note.x} ${note.y})`}
                />
              )}

              {note.ghost && (
                <g className="staff-ghost-parens" aria-hidden="true">
                  <text x={note.x - 8} y={note.y + 4} textAnchor="middle">
                    (
                  </text>
                  <text x={note.x + 8} y={note.y + 4} textAnchor="middle">
                    )
                  </text>
                </g>
              )}

              {note.openRing && (
                <circle
                  className="staff-open-ring"
                  cx={note.openRing.x}
                  cy={note.openRing.y}
                  r={4.2}
                />
              )}

              {note.accent && (
                <path
                  className="staff-accent-mark"
                  d={`M ${note.accent.x - 5} ${note.accent.y - 3.5} L ${note.accent.x + 5} ${note.accent.y} L ${note.accent.x - 5} ${note.accent.y + 3.5}`}
                  fill="none"
                />
              )}
            </g>
          );
        })}

        {/* Beat & Subdivision Labels */}
        {layout.stepColumns.map((col) => (
          <text
            key={`label-${col.stepIndex}`}
            className={`staff-beat-label ${col.isBeatStart ? 'is-beat' : ''} ${activeStep === col.stepIndex ? 'is-active' : ''}`}
            x={col.x}
            y={layout.beatLabelY}
            textAnchor="middle"
          >
            {col.label}
          </text>
        ))}

        {/* Sticking Row (R / L / K) */}
        {layout.hasSticking &&
          layout.stepColumns.map((col) =>
            col.sticking ? (
              <text
                key={`stick-${col.stepIndex}`}
                className={`staff-sticking staff-sticking-${col.sticking.toLowerCase()}`}
                x={col.x}
                y={layout.stickingY}
                textAnchor="middle"
              >
                {col.sticking}
              </text>
            ) : null,
          )}
      </svg>
    </div>
  );
}
