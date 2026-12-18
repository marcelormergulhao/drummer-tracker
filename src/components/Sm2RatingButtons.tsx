import { useRef, useState } from 'react';
import type { Sm2Rating } from '../domain/practiceEngine';

interface Sm2RatingButtonsProps {
  ariaLabel: string;
  onRate: (rating: Sm2Rating) => Promise<unknown> | void;
}

const RATINGS: { id: Sm2Rating; label: string; className: string }[] = [
  { id: 'hard', label: 'Hard', className: 'is-hard' },
  { id: 'good', label: 'Good', className: 'is-good' },
  { id: 'easy', label: 'Easy', className: 'is-easy' },
];

export function Sm2RatingButtons({ ariaLabel, onRate }: Sm2RatingButtonsProps) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function handleClick(rating: Sm2Rating) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onRate(rating);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="sm2-rating-row" role="group" aria-label={ariaLabel}>
      {RATINGS.map(({ id, label, className }) => (
        <button
          key={id}
          type="button"
          className={`sm2-rate-btn ${className}`}
          disabled={busy}
          onClick={() => void handleClick(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
