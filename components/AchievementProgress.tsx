'use client';

import { useEffect, useState } from 'react';
import { getProgress, onProgress, type AchievementProgress as Progress } from '@/lib/achievements';

/**
 * Achievement progress in the blue header, right of the logo (design option 7: a chunky pill with the
 * count inside).
 * Hidden when signed out or until the first check finishes. Progress comes from components/Achievements.tsx.
 */
export default function AchievementProgress({ compact = false }: { compact?: boolean }) {
  const [p, setP] = useState<Progress>(null);

  useEffect(() => {
    setP(getProgress());
    return onProgress(() => setP(getProgress()));
  }, []);

  // Done: fans at gold (Certified Star), creators at platinum. The pin by their account button replaces the bar.
  if (!p || p.total === 0 || (p.creator ? p.platinum : p.star)) return null;
  const done = Math.min(p.done, p.total);
  const pct = (done / p.total) * 100;

  return (
    <div role="progressbar" aria-label="Achievements unlocked" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={done}
      aria-valuetext={`${done} of ${p.total} achievements`} title="Show me how"
      onClick={() => window.dispatchEvent(new Event('povgo:tour-start'))}
      className={`relative ml-2 sm:ml-4 flex-1 min-w-[96px] max-w-[260px] ${compact ? 'h-[20px]' : 'h-[22px] sm:h-[26px]'} rounded-full bg-ink/20 overflow-hidden cursor-pointer`}>
      <div className="h-full rounded-full bg-sun transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
      <span className="absolute inset-0 grid place-items-center px-2 text-[11px] sm:text-[13px] font-extrabold leading-none text-ink whitespace-nowrap">
        <span>{done} of {p.total}<span className="hidden min-[370px]:inline"> achievements</span></span>
      </span>
    </div>
  );
}
