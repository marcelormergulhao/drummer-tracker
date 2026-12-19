import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Feeder, FeederSurface } from '../domain/types';
import { useDialog } from '../hooks/useDialog';

export interface FeederFormValues {
  name: string;
  surface: FeederSurface;
  defaultBpm: number;
  tags: string[];
  notes: string;
}

interface FeederFormModalProps {
  open: boolean;
  initialFeeder: Feeder | null;
  availableTags: string[];
  onClose: () => void;
  onSave: (values: FeederFormValues) => Promise<boolean> | boolean;
}

export function FeederFormModal({
  open,
  initialFeeder,
  availableTags,
  onClose,
  onSave,
}: FeederFormModalProps) {
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useDialog(open, onClose, nameInputRef);

  const [name, setName] = useState('');
  const [surface, setSurface] = useState<FeederSurface>('pad');
  const [defaultBpm, setDefaultBpm] = useState('100');
  const [tags, setTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initialFeeder?.name ?? '');
    setSurface(initialFeeder?.surface ?? 'pad');
    setDefaultBpm(String(initialFeeder?.defaultBpm ?? 100));
    setTags(initialFeeder ? [...initialFeeder.tags] : []);
    setCustomTag('');
    setNotes(initialFeeder?.notes ?? '');
    setError(null);
    setSaving(false);
  }, [open, initialFeeder]);

  if (!open) return null;

  const displayedTags = Array.from(new Set([...availableTags, ...tags]));

  function toggleTag(tag: string) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  function handleAddCustomTag() {
    const trimmed = customTag.trim();
    if (!trimmed) return;
    setTags((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    setCustomTag('');
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    const parsedBpm = Number(defaultBpm);

    if (!cleanName) {
      setError('Feeder name is required.');
      return;
    }
    if (!Number.isFinite(parsedBpm) || parsedBpm < 30 || parsedBpm > 300) {
      setError('Default BPM must be a number between 30 and 300.');
      return;
    }

    const pendingCustom = customTag.trim();
    const finalTags =
      pendingCustom && !tags.includes(pendingCustom) ? [...tags, pendingCustom] : tags;

    setSaving(true);
    setError(null);
    try {
      const ok = await onSave({
        name: cleanName,
        surface,
        defaultBpm: Math.round(parsedBpm),
        tags: finalTags,
        notes: notes.trim(),
      });
      if (ok) {
        onClose();
      } else {
        setError('Could not save feeder to local storage.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save feeder.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog modal-dialog-wide"
      aria-modal="true"
      aria-labelledby="feeder-form-modal-title"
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
          <h2 id="feeder-form-modal-title">{initialFeeder ? 'Edit Feeder' : 'New Feeder'}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close feeder form"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <form className="modal-body" onSubmit={(e) => void handleSubmit(e)} noValidate>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <label className="form-field">
            <span>Feeder Name *</span>
            <input
              ref={nameInputRef}
              type="text"
              className="text-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Paradiddle Accent Shift"
              required
            />
          </label>

          <div className="form-grid-two">
            <label className="form-field">
              <span>Surface</span>
              <select
                className="select-input"
                value={surface}
                onChange={(e) => setSurface(e.target.value as FeederSurface)}
              >
                <option value="pad">Pad</option>
                <option value="kit">Kit</option>
              </select>
            </label>

            <label className="form-field">
              <span>Default BPM *</span>
              <input
                type="number"
                className="text-input"
                min={30}
                max={300}
                value={defaultBpm}
                onChange={(e) => setDefaultBpm(e.target.value)}
                required
              />
            </label>
          </div>

          <div className="tags-editor">
            <span className="tags-editor-header">Technique Tags</span>
            <div className="tags-picker">
              {displayedTags.map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`tag-toggle-btn ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleTag(tag)}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <div className="custom-tag-form">
              <input
                type="text"
                className="text-input"
                aria-label="Add custom feeder tag"
                placeholder="Add custom tag (e.g. Paradiddle)…"
                value={customTag}
                onChange={(e) => setCustomTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomTag();
                  }
                }}
              />
              <button type="button" className="btn-secondary" onClick={handleAddCustomTag}>
                Add Tag
              </button>
            </div>
          </div>

          <label className="form-field">
            <span>Practice Notes</span>
            <textarea
              className="textarea-input"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Focus cues, stick heights, feel, or song linkage…"
            />
          </label>

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save Feeder'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
