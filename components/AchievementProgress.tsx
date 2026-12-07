'use client';

import { useEffect, useState } from 'react';
import { getProgress, onProgress, type AchievementProgress as Progress } from '@/lib/achievements';

/**
 * Achievement progress in the blue header, right of the logo (design option 7: a chunky pill with the
 * count inside). Small yellow ticks along the bottom edge of the empty part mark each step still to come,
 * so people can see where their next achievement moves the bar.
 * Hidden when signed out or until the first check finishes. Progress comes from components/Achievements.tsx.
 */
export default function AchievementProgress({ compact = false }: { compact?: boolean }) {
  const [p, setP] = useState<Progress>(null);

  useEffect(() => {
    setP(getProgress());
    return onProgress(() => setP(getProgress()));
  }, []);

  if (!p || p.total === 0) return null;
  const done = Math.min(p.done, p.total);
  const step = 100 / p.total;
  // Boundaries still ahead: after the current fill, up to (not including) the far end.
  const ahead = Array.from({ length: Math.max(0, p.total - 1 - done) }, (_, i) => (done + 1 + i) * step);

  return (
    <div role="progressbar" aria-label="Achievements unlocked" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={done}
      aria-valuetext={`${done} of ${p.total} achievements`}
      className={`relative ml-2 sm:ml-4 flex-1 min-w-[96px] max-w-[260px] ${compact ? 'h-[20px]' : 'h-[22px] sm:h-[26px]'} rounded-full bg-ink/20 overflow-hidden`}>
      <div className="h-full rounded-full bg-sun transition-[width] duration-700 ease-out" style={{ width: `${done * step}%` }} />
      {ahead.map((left) => (
        <span key={left} aria-hidden="true" className="absolute bottom-0 h-[6px] w-[2px] -ml-px rounded-t-full bg-sun" style={{ left: `${left}%` }} />
      ))}
      <span className="absolute inset-0 grid place-items-center px-2 text-[11px] sm:text-[13px] font-extrabold leading-none text-ink whitespace-nowrap">
        <span>{done} of {p.total}<span className="hidden min-[370px]:inline"> achievements</span></span>
      </span>
    </div>
  );
}
