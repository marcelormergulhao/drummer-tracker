/** Technique Feeders library with surface/tag/search filters, live drum notation studio, and automatic nav-bar metronome BPM sync. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Music2, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { DrumPattern, Feeder, FeederSurface, Section, TimeSignature } from '../domain/types';
import type { FeederPatch } from '../storage/db';
import { collectTechniqueTags } from '../domain/songStudio';
import { createEmptyPattern, resolveTimeSignature } from '../domain/drumNotation';
import { useDialog } from '../hooks/useDialog';
import { DrumNotationEditor } from './DrumNotationEditor';
import { FeederFormModal, type FeederFormValues } from './FeederFormModal';

interface FeedersViewProps {
  feeders: Feeder[];
  sections: Section[];
  initialFeederId?: string | null;
  onSaveFeeder: (feeder: Feeder) => Promise<boolean>;
  onPatchFeeder: (feederId: string, patch: FeederPatch) => Promise<boolean>;
  onDeleteFeeder: (feederId: string) => Promise<boolean>;
  onSyncMetronomeBpm?: (bpm: number, syncKey?: string, timeSignature?: TimeSignature) => void;
}

type SurfaceFilter = 'all' | FeederSurface;

export function FeedersView({
  feeders,
  sections,
  initialFeederId = null,
  onSaveFeeder,
  onPatchFeeder,
  onDeleteFeeder,
  onSyncMetronomeBpm,
}: FeedersViewProps) {
  const [surfaceFilter, setSurfaceFilter] = useState<SurfaceFilter>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFeederId, setSelectedFeederId] = useState<string | null>(
    () => initialFeederId ?? feeders[0]?.id ?? null,
  );
  const [formOpen, setFormOpen] = useState(false);
  const [editingFeeder, setEditingFeeder] = useState<Feeder | null>(null);
  const [deletingFeeder, setDeletingFeeder] = useState<Feeder | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [autoOpenGridId, setAutoOpenGridId] = useState<string | null>(null);

  useEffect(() => {
    if (initialFeederId && feeders.some((f) => f.id === initialFeederId)) {
      setSurfaceFilter('all');
      setTagFilter('all');
      setSearchQuery('');
      setSelectedFeederId(initialFeederId);
    }
  }, [initialFeederId, feeders]);

  const allTechniqueTags = useMemo(
    () => collectTechniqueTags(sections, feeders),
    [sections, feeders],
  );

  // Reset tag filter if the active custom tag was deleted
  useEffect(() => {
    if (tagFilter !== 'all' && !allTechniqueTags.includes(tagFilter)) {
      setTagFilter('all');
    }
  }, [allTechniqueTags, tagFilter]);

  const filteredFeeders = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return feeders.filter((f) => {
      if (surfaceFilter !== 'all' && f.surface !== surfaceFilter) return false;
      if (tagFilter !== 'all' && !f.tags.includes(tagFilter)) return false;
      if (query) {
        const haystack = `${f.name} ${f.tags.join(' ')} ${f.notes}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [feeders, surfaceFilter, tagFilter, searchQuery]);

  useEffect(() => {
    if (filteredFeeders.length === 0) {
      setSelectedFeederId(null);
      return;
    }
    if (!selectedFeederId || !filteredFeeders.some((f) => f.id === selectedFeederId)) {
      setSelectedFeederId(filteredFeeders[0].id);
    }
  }, [filteredFeeders, selectedFeederId]);

  const selectedFeeder = useMemo(
    () => filteredFeeders.find((f) => f.id === selectedFeederId) ?? null,
    [filteredFeeders, selectedFeederId],
  );

  // Auto-sync shared nav-bar metronome BPM & time signature whenever selected feeder changes
  const syncScopeId = useId();
  const syncedFeederId = selectedFeeder?.id;
  const syncedFeederBpm = selectedFeeder?.defaultBpm;
  const syncedFeederMeter = resolveTimeSignature(selectedFeeder?.pattern?.timeSignature);
  useEffect(() => {
    if (!syncedFeederId || syncedFeederBpm === undefined) return;
    onSyncMetronomeBpm?.(syncedFeederBpm, `${syncScopeId}:${syncedFeederId}`, syncedFeederMeter);
  }, [onSyncMetronomeBpm, syncedFeederId, syncedFeederBpm, syncedFeederMeter, syncScopeId]);

  const [draftName, setDraftName] = useState('');

  useEffect(() => {
    setDraftName(selectedFeeder?.name ?? '');
  }, [selectedFeeder?.id, selectedFeeder?.name]);

  function handleNameBlur() {
    if (!selectedFeeder) return;
    const trimmed = draftName.trim();
    if (!trimmed) {
      setDraftName(selectedFeeder.name);
      return;
    }
    if (trimmed !== selectedFeeder.name) {
      void onPatchFeeder(selectedFeeder.id, { name: trimmed });
    }
  }

  function openNewModal() {
    setEditingFeeder(null);
    setFormOpen(true);
  }

  function openEditModal(feeder: Feeder) {
    setEditingFeeder(feeder);
    setFormOpen(true);
  }

  async function handleSaveForm(values: FeederFormValues): Promise<boolean> {
    const now = new Date().toISOString();
    const record: Feeder = editingFeeder
      ? {
          ...editingFeeder,
          name: values.name,
          surface: values.surface,
          defaultBpm: values.defaultBpm,
          tags: values.tags,
          notes: values.notes,
          updatedAt: now,
        }
      : {
          id: `feeder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: values.name,
          surface: values.surface,
          defaultBpm: values.defaultBpm,
          tags: values.tags,
          notes: values.notes,
          pattern: createEmptyPattern(1, '16th'),
          updatedAt: now,
        };

    const ok = await onSaveFeeder(record);
    if (ok && !editingFeeder) {
      setSurfaceFilter('all');
      setTagFilter('all');
      setSearchQuery('');
      setSelectedFeederId(record.id);
      setAutoOpenGridId(record.id);
    }
    return ok;
  }

  function handlePatternChange(
    feederId: string,
    updater: (current: DrumPattern) => DrumPattern,
  ): Promise<boolean> {
    return onPatchFeeder(feederId, (cur) => ({
      ...cur,
      pattern: updater(cur.pattern ?? createEmptyPattern(1, '16th')),
    }));
  }

  async function handleAddPattern(feeder: Feeder) {
    setAutoOpenGridId(feeder.id);
    await onPatchFeeder(feeder.id, { pattern: createEmptyPattern(1, '16th') });
  }

  async function handleConfirmDelete() {
    if (!deletingFeeder || deletingBusy) return;
    const idToDelete = deletingFeeder.id;
    setDeletingBusy(true);
    try {
      const ok = await onDeleteFeeder(idToDelete);
      if (ok) {
        setDeletingFeeder(null);
      }
    } finally {
      setDeletingBusy(false);
    }
  }

  return (
    <div className="feeders-layout" data-testid="feeders-view">
      <div className="section-heading-row">
        <div>
          <h1>Technique Feeders</h1>
          <p className="muted-text">
            {feeders.length} Pad &amp; Kit drills · Live 5-line drum staff, synth preview &amp; tap-to-edit grooves
          </p>
        </div>

        <button type="button" className="btn-primary" onClick={openNewModal}>
          <Plus size={18} aria-hidden="true" />
          <span>New Feeder</span>
        </button>
      </div>

      {/* Surface, Search & Technique Tag Filters */}
      <div className="feeders-filters" role="region" aria-label="Filter feeders">
        <div className="feeders-filter-top-row">
          <div className="control-cluster" role="group" aria-label="Surface filter">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pad', label: 'Pad' },
                { id: 'kit', label: 'Kit' },
              ] as { id: SurfaceFilter; label: string }[]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`pill-btn ${surfaceFilter === item.id ? 'is-active' : ''}`}
                aria-pressed={surfaceFilter === item.id}
                onClick={() => setSurfaceFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="feeders-search-wrap">
            <Search size={16} aria-hidden="true" className="feeders-search-icon" />
            <input
              type="search"
              className="text-input feeders-search-input"
              aria-label="Search feeders"
              placeholder="Search drills, tags, or notes…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="icon-button feeders-search-clear"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          <span className="muted-inline feeders-result-count" data-testid="feeders-result-count">
            Showing {filteredFeeders.length} of {feeders.length}
          </span>
        </div>

        <div className="tags-picker" role="group" aria-label="Technique tag filter">
          <button
            type="button"
            className={`tag-toggle-btn ${tagFilter === 'all' ? 'is-active' : ''}`}
            aria-pressed={tagFilter === 'all'}
            onClick={() => setTagFilter('all')}
          >
            All Tags
          </button>
          {allTechniqueTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={`tag-toggle-btn ${tagFilter === tag ? 'is-active' : ''}`}
              aria-pressed={tagFilter === tag}
              onClick={() => setTagFilter(tag)}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      {filteredFeeders.length === 0 ? (
        <div className="studio-card empty-section-state">
          <h2>No feeders match the current filter</h2>
          <p className="muted-text">
            Clear a surface/tag filter or tap <strong>+ New Feeder</strong> to create a custom drill.
          </p>
        </div>
      ) : (
        <div className="feeders-studio-layout">
          {/* Left Column: Feeders List */}
          <div className="feeders-list-column" role="list" aria-label="Feeder drills">
            {filteredFeeders.map((feeder) => {
              const isSelected = feeder.id === selectedFeeder?.id;
              return (
                <article
                  key={feeder.id}
                  role="listitem"
                  className={`feeder-list-card ${isSelected ? 'is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="feeder-select-btn"
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => setSelectedFeederId(feeder.id)}
                  >
                    <div className="feeder-header">
                      <span className="feeder-card-title">{feeder.name}</span>
                      <span className={`surface-badge surface-${feeder.surface}`}>
                        {feeder.surface === 'pad' ? 'Pad' : 'Kit'}
                      </span>
                    </div>
                    <div className="feeder-meta">
                      <span className="bpm-chip">{feeder.defaultBpm} BPM</span>
                      {feeder.tags.map((tag) => (
                        <span key={tag} className="tag-chip">
                          {tag}
                        </span>
                      ))}
                    </div>
                    {feeder.notes && <p className="muted-text feeder-notes-preview">{feeder.notes}</p>}
                  </button>
                </article>
              );
            })}
          </div>

          {/* Right Column: Selected Feeder Live Drum Notation Studio */}
          {selectedFeeder && (
            <section className="studio-card feeder-detail-card" aria-label="Selected Feeder Studio">
              <div className="feeder-detail-header">
                <div className="feeder-detail-title-wrap">
                  <div className="feeder-detail-badges">
                    <span className={`surface-badge surface-${selectedFeeder.surface}`}>
                      {selectedFeeder.surface === 'pad' ? 'Pad Drill' : 'Kit Drill'}
                    </span>
                    <span className="bpm-chip">{selectedFeeder.defaultBpm} BPM</span>
                  </div>
                  <input
                    type="text"
                    className="text-input section-name-input"
                    aria-label="Selected feeder name"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={handleNameBlur}
                  />
                </div>

                <div className="studio-header-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    aria-label={`Edit ${selectedFeeder.name}`}
                    onClick={() => openEditModal(selectedFeeder)}
                  >
                    <Pencil size={16} aria-hidden="true" />
                    <span>Edit Feeder</span>
                  </button>
                  <button
                    type="button"
                    className="icon-button icon-button-danger"
                    aria-label={`Delete ${selectedFeeder.name}`}
                    title="Delete feeder"
                    onClick={() => setDeletingFeeder(selectedFeeder)}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {selectedFeeder.tags.length > 0 && (
                <div className="feeder-meta">
                  {selectedFeeder.tags.map((tag) => (
                    <span key={tag} className="tag-chip">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {selectedFeeder.notes && <p className="muted-text">{selectedFeeder.notes}</p>}

              {selectedFeeder.pattern ? (
                <DrumNotationEditor
                  key={selectedFeeder.id}
                  pattern={selectedFeeder.pattern}
                  bpm={selectedFeeder.defaultBpm}
                  title={selectedFeeder.name}
                  defaultGridOpen={autoOpenGridId === selectedFeeder.id}
                  onChange={(updater) => handlePatternChange(selectedFeeder.id, updater)}
                />
              ) : (
                <div className="notation-empty-card">
                  <Music2 size={20} aria-hidden="true" className="notation-placeholder-icon" />
                  <div className="notation-empty-body">
                    <strong>No drum pattern yet</strong>
                    <p className="muted-text">Add a 1- or 2-bar notation groove with live synth playback.</p>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void handleAddPattern(selectedFeeder)}
                  >
                    <Plus size={16} aria-hidden="true" />
                    <span>Add Drum Pattern</span>
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <FeederFormModal
        open={formOpen}
        initialFeeder={editingFeeder}
        availableTags={allTechniqueTags}
        onClose={() => setFormOpen(false)}
        onSave={handleSaveForm}
      />

      <DeleteFeederModal
        feeder={deletingFeeder}
        busy={deletingBusy}
        onClose={() => {
          if (!deletingBusy) setDeletingFeeder(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

interface DeleteFeederModalProps {
  feeder: Feeder | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

function DeleteFeederModal({ feeder, busy, onClose, onConfirm }: DeleteFeederModalProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useDialog(Boolean(feeder), onClose, cancelRef);

  if (!feeder) return null;

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-modal="true"
      aria-labelledby="delete-feeder-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="delete-feeder-title">Delete Feeder</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close delete feeder dialog"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <p className="muted-text">
            Delete <strong>{feeder.name}</strong> and its notation groove? This cannot be undone.
          </p>
          <div className="modal-footer">
            <button
              ref={cancelRef}
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={busy}
              onClick={() => void onConfirm()}
            >
              {busy ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
