'use client';

import { useEffect, useState } from 'react';
import { getProgress, onProgress } from '@/lib/achievements';
import { PIN_PATH } from '@/lib/brand';

// Five-point star cut into the pin's head (48×48 box, same spot as the play mark).
const STAR_PATH = 'M24 8.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L24 23.3l-5.8 3 1.1-6.4-4.7-4.6 6.5-.9Z';

/**
 * Certified Star badge (badge option 3): a yellow POV pin with a star in place of the play mark,
 * shown next to the account button once a fan has earned Certified Star. Progress comes from
 * components/Achievements.tsx.
 */
export default function StarBadge({ compact = false }: { compact?: boolean }) {
  const [star, setStar] = useState(false);
  useEffect(() => {
    setStar(Boolean(getProgress()?.star));
    return onProgress(() => setStar(Boolean(getProgress()?.star)));
  }, []);
  if (!star) return null;
  const size = compact ? 20 : 24;
  return (
    <span title="Certified Star" data-tour="star-badge" className="inline-flex shrink-0 mr-1">
      <svg viewBox="0 0 48 48" width={size} height={size} role="img" aria-label="Certified Star" style={{ overflow: 'visible' }}>
        <path d={PIN_PATH} fill="#FFD23F" stroke="#13293A" strokeWidth={3} strokeLinejoin="round" />
        <path d={STAR_PATH} fill="#13293A" />
      </svg>
    </span>
  );
}
