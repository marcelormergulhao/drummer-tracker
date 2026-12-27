import { useMemo, useRef, useState } from 'react';
import { Flame, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import type { Feeder, Section, Song, SongStatus, TimeSignature } from '../domain/types';
import type { SectionPatch, SongPatch } from '../storage/db';
import { computeSongMastery } from '../domain/practiceEngine';
import { collectTechniqueTags } from '../domain/songStudio';
import { buildSectionsFromTabDrafts } from '../domain/tabImport';
import { useDialog } from '../hooks/useDialog';
import { RepertoireShelfCard } from './RepertoireShelfCard';
import { SongFormModal, type SongFormValues } from './SongFormModal';
import { SongStudio } from './SongStudio';

const STATUS_GROUPS: { status: SongStatus; label: string }[] = [
  { status: 'active', label: 'Active Focus' },
  { status: 'review', label: 'In Review' },
  { status: 'backlog', label: 'Backlog' },
  { status: 'mastered', label: 'Mastered' },
];

interface SongsViewProps {
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
  selectedSongId: string | null;
  isOnline: boolean;
  onSelectSong: (songId: string | null) => void;
  onSaveSong: (song: Song) => Promise<boolean>;
  onPatchSong: (songId: string, patch: SongPatch) => Promise<boolean>;
  onDeleteSong: (songId: string) => Promise<boolean>;
  onChangeSongStatus: (songId: string, status: SongStatus) => Promise<boolean>;
  onPutSection: (section: Section) => Promise<boolean>;
  onPatchSection: (sectionId: string, patch: SectionPatch) => Promise<boolean>;
  onPutSections: (sections: Section[]) => Promise<boolean>;
  onReplaceSongSections: (songId: string, sections: Section[]) => Promise<boolean>;
  onDeleteSection: (sectionId: string) => Promise<boolean>;
  onSyncMetronomeBpm?: (bpm: number, syncKey?: string, timeSignature?: TimeSignature) => void;
}

export function SongsView({
  songs,
  sections,
  feeders,
  selectedSongId,
  isOnline,
  onSelectSong,
  onSaveSong,
  onPatchSong,
  onDeleteSong,
  onChangeSongStatus,
  onPutSection,
  onPatchSection,
  onPutSections,
  onReplaceSongSections,
  onDeleteSection,
  onSyncMetronomeBpm,
}: SongsViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [deletingSong, setDeletingSong] = useState<Song | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const selectedSong = useMemo(
    () => (selectedSongId ? songs.find((s) => s.id === selectedSongId) ?? null : null),
    [songs, selectedSongId],
  );

  const allTechniqueTags = useMemo(
    () => collectTechniqueTags(sections, feeders),
    [sections, feeders],
  );

  function openNewSongForm() {
    setEditingSong(null);
    setFormOpen(true);
  }

  function openEditSongForm(song: Song) {
    setEditingSong(song);
    setFormOpen(true);
  }

  async function handleFormSave(values: SongFormValues): Promise<boolean> {
    const now = new Date().toISOString();
    const record: Song = editingSong
      ? {
          ...editingSong,
          title: values.title,
          artist: values.artist,
          bpm: values.bpm,
          status: values.status,
          youtubeUrl: values.youtubeUrl,
          externalLinks: values.externalLinks,
          updatedAt: now,
        }
      : {
          id: `song-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: values.title,
          artist: values.artist,
          bpm: values.bpm,
          status: values.status,
          youtubeUrl: values.youtubeUrl,
          externalLinks: values.externalLinks,
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: now,
        };
    const saved = await onSaveSong(record);
    if (!saved) return false;

    if (!editingSong && values.tabImport && values.tabImport.drafts.some((d) => d.included)) {
      const importedSections = buildSectionsFromTabDrafts({
        songId: record.id,
        drafts: values.tabImport.drafts,
        offsetSec: values.tabImport.offsetSec,
        startOrder: 1,
        now,
      });
      if (importedSections.length > 0) {
        const okSections = await onPutSections(importedSections);
        if (!okSections) return false;
      }
      onSelectSong(record.id);
    }

    return true;
  }

  async function handleConfirmDelete() {
    if (!deletingSong || deletingBusy) return;
    const idToDelete = deletingSong.id;
    setDeletingBusy(true);
    try {
      const ok = await onDeleteSong(idToDelete);
      if (ok) {
        setDeletingSong(null);
        if (selectedSongId === idToDelete) {
          onSelectSong(null);
        }
      }
    } finally {
      setDeletingBusy(false);
    }
  }

  const selectedSongSections = useMemo(
    () => (selectedSong ? sections.filter((sec) => sec.songId === selectedSong.id) : []),
    [selectedSong, sections],
  );

  return (
    <>
      {selectedSong ? (
        <SongStudio
          key={selectedSong.id}
          song={selectedSong}
          sections={selectedSongSections}
          allTechniqueTags={allTechniqueTags}
          isOnline={isOnline}
          onBack={() => onSelectSong(null)}
          onEditSong={() => openEditSongForm(selectedSong)}
          onDeleteSong={() => setDeletingSong(selectedSong)}
          onChangeStatus={(next) => onChangeSongStatus(selectedSong.id, next)}
          onUpdateSong={onSaveSong}
          onPatchSong={(patch) => onPatchSong(selectedSong.id, patch)}
          onPutSection={onPutSection}
          onPatchSection={onPatchSection}
          onPutSections={onPutSections}
          onReplaceSongSections={(next) => onReplaceSongSections(selectedSong.id, next)}
          onDeleteSection={onDeleteSection}
          onSyncMetronomeBpm={onSyncMetronomeBpm}
        />
      ) : (
        <div className="songs-layout">
          <div className="section-heading-row">
            <div>
              <h1>Repertoire Shelf</h1>
              <p className="muted-text">
                {songs.length} {songs.length === 1 ? 'song' : 'songs'} · 1 Active focus song at a time · Tap any song to open Song Studio
              </p>
            </div>
            <button type="button" className="btn-primary" onClick={openNewSongForm}>
              <Plus size={18} aria-hidden="true" />
              <span>New Song</span>
            </button>
          </div>

          <RepertoireShelfCard songs={songs} sections={sections} onOpenSong={onSelectSong} />

          {songs.length === 0 ? (
            <div className="studio-card empty-section-state">
              <h2>Your repertoire shelf is empty</h2>
              <p className="muted-text">Add your first song to start breaking down sections and Hotspots.</p>
            </div>
          ) : (
            STATUS_GROUPS.map(({ status, label }) => {
              const groupSongs = songs.filter((s) => s.status === status);
              if (groupSongs.length === 0) return null;
              return (
                <section key={status} className="song-group">
                  <h2 className="group-heading">
                    <span>{label}</span>
                    <span className="count-pill">{groupSongs.length}</span>
                  </h2>
                  <div className="song-cards">
                    {groupSongs.map((song) => {
                      const songSections = sections.filter((sec) => sec.songId === song.id);
                      const hotspotCount = songSections.filter((sec) => sec.isHotspot).length;
                      const mastery = computeSongMastery(song, songSections);
                      return (
                        <article key={song.id} className={`song-card status-${song.status}`}>
                          <div className="song-card-header">
                            <button
                              type="button"
                              className="song-card-title-btn"
                              onClick={() => onSelectSong(song.id)}
                            >
                              <h3>{song.title}</h3>
                              <p className="song-artist">{song.artist}</p>
                            </button>

                            <div className="song-badges">
                              <span
                                className={`mastery-badge mastery-level-${mastery.level}`}
                                data-testid="song-mastery-badge"
                                title={`Mastery ${mastery.label} · ${mastery.decodedCount}/${mastery.gateSectionCount} decoded · ${mastery.atSpeedCount}/${mastery.gateSectionCount} at speed`}
                              >
                                {mastery.label}
                              </span>
                              <span className="bpm-chip">{song.bpm} BPM</span>
                              <select
                                className="select-input status-select"
                                aria-label={`Status for ${song.title}`}
                                value={song.status}
                                onChange={(e) =>
                                  void onChangeSongStatus(song.id, e.target.value as SongStatus)
                                }
                              >
                                <option value="backlog">Backlog</option>
                                <option value="active">Active</option>
                                <option value="review">Review</option>
                                <option value="mastered">Mastered</option>
                              </select>
                            </div>
                          </div>

                          <p className="song-summary">
                            {songSections.length} sections · {hotspotCount} hotspots
                            {(song.l4Drumless || song.l5ColdRecall) && song.sm2
                              ? ` · Cold Recall due ${song.sm2.dueDate}`
                              : song.youtubeUrl
                                ? ' · YouTube linked'
                                : ' · Offline-ready'}
                          </p>

                          {songSections.length > 0 && (
                            <ul className="section-preview-list">
                              {songSections.slice(0, 5).map((sec) => (
                                <li key={sec.id}>
                                  <div className="section-row-main">
                                    {sec.isHotspot && (
                                      <Flame size={14} aria-hidden="true" className="hotspot-icon" />
                                    )}
                                    <span>{sec.name}</span>
                                  </div>
                                  <div className="section-row-meta">
                                    {sec.tags.slice(0, 2).map((tag) => (
                                      <span key={tag} className="tag-chip">
                                        {tag}
                                      </span>
                                    ))}
                                    <span className="bpm-text">
                                      {sec.bestCleanBpm}/{sec.targetBpm} BPM
                                    </span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}

                          <div className="song-card-actions">
                            <button
                              type="button"
                              className="btn-primary"
                              aria-label={`Open Studio for ${song.title}`}
                              onClick={() => onSelectSong(song.id)}
                            >
                              <Play size={16} aria-hidden="true" />
                              <span>Open Studio</span>
                            </button>

                            <div className="song-card-secondary-actions">
                              <button
                                type="button"
                                className="btn-secondary"
                                aria-label={`Edit ${song.title}`}
                                onClick={() => openEditSongForm(song)}
                              >
                                <Pencil size={15} aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                className="icon-button icon-button-danger"
                                aria-label={`Delete ${song.title}`}
                                onClick={() => setDeletingSong(song)}
                              >
                                <Trash2 size={17} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      )}

      <SongFormModal
        open={formOpen}
        initialSong={editingSong}
        onClose={() => setFormOpen(false)}
        onSave={handleFormSave}
      />

      <DeleteSongModal
        song={deletingSong}
        busy={deletingBusy}
        onClose={() => {
          if (!deletingBusy) setDeletingSong(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </>
  );
}

interface DeleteSongModalProps {
  song: Song | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

function DeleteSongModal({ song, busy, onClose, onConfirm }: DeleteSongModalProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useDialog(Boolean(song), onClose, cancelRef);

  if (!song) return null;

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-modal="true"
      aria-labelledby="delete-song-title"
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
          <h2 id="delete-song-title">Delete Song</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close delete dialog"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <p className="muted-text">
            Delete <strong>{song.title}</strong> by {song.artist} and all of its mapped sections?
            This cannot be undone.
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
