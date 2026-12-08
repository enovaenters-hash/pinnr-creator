'use client';

import { useEffect, useState } from 'react';
import { getProgress, onProgress } from '@/lib/achievements';
import { PIN_PATH } from '@/lib/brand';

// Five-point star cut into the pin's head (48×48 box, same spot as the play mark).
const STAR_PATH = 'M24 8.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L24 23.3l-5.8 3 1.1-6.4-4.7-4.6 6.5-.9Z';

/**
 * Certified Star badge (badge option 3): a yellow POV pin with a star in place of the play mark,
 * shown next to the account button once someone earns Certified Star (gold). Creators who then
 * finish the Platinum missions get the platinum pin instead. Progress comes from
 * components/Achievements.tsx.
 */
/** Platinum (badge option #2): platinum pin, gold star. Creators who finished the Platinum missions. */
export function PlatinumPin({ size = 24, id = 'pv-plat' }: { size?: number; id?: string }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} role="img" aria-label="Platinum Creator" style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FBFBFA" /><stop offset=".45" stopColor="#D9DCDF" /><stop offset=".55" stopColor="#EEF0F1" /><stop offset="1" stopColor="#AEB4BA" />
        </linearGradient>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFE680" /><stop offset=".55" stopColor="#FFD23F" /><stop offset="1" stopColor="#E9A800" />
        </linearGradient>
      </defs>
      <path d={PIN_PATH} fill={`url(#${id}-p)`} stroke="#13293A" strokeWidth={3} strokeLinejoin="round" />
      <path d={STAR_PATH} fill={`url(#${id}-g)`} stroke="#13293A" strokeWidth={1.8} strokeLinejoin="round"
        transform="translate(24 17.5) scale(1.08) translate(-24 -17.5)" />
    </svg>
  );
}

export default function StarBadge({ compact = false }: { compact?: boolean }) {
  const [level, setLevel] = useState<'gold' | 'platinum' | null>(null);
  useEffect(() => {
    const apply = () => { const p = getProgress(); setLevel(p?.platinum ? 'platinum' : p?.star ? 'gold' : null); };
    apply();
    return onProgress(apply);
  }, []);
  if (!level) return null;
  const size = compact ? 20 : 24;
  if (level === 'platinum') {
    return (
      <span title="Platinum Creator" data-tour="star-badge" className="inline-flex shrink-0 mr-1">
        <PlatinumPin size={size} id={compact ? 'pv-plat-c' : 'pv-plat'} />
      </span>
    );
  }
  return (
    <span title="Certified Star" data-tour="star-badge" className="inline-flex shrink-0 mr-1">
      <svg viewBox="0 0 48 48" width={size} height={size} role="img" aria-label="Certified Star" style={{ overflow: 'visible' }}>
        <path d={PIN_PATH} fill="#FFD23F" stroke="#13293A" strokeWidth={3} strokeLinejoin="round" />
        <path d={STAR_PATH} fill="#13293A" />
      </svg>
    </span>
  );
}
