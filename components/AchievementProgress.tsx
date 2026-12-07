'use client';

import { useEffect, useState } from 'react';
import { getProgress, onProgress, type AchievementProgress as Progress } from '@/lib/achievements';

/**
 * Achievement progress along the top edge of the blue header (design option 1: a hairline),
 * with a tick at every achievement step across the whole width. The next step is lightly
 * highlighted so people can see how far their next achievement moves the bar.
 * Hidden when signed out or until the first check finishes. Progress comes from components/Achievements.tsx.
 * Sits inside SiteNav's outer (relative) box.
 */
export default function AchievementProgress() {
  const [p, setP] = useState<Progress>(null);

  useEffect(() => {
    setP(getProgress());
    return onProgress(() => setP(getProgress()));
  }, []);

  if (!p || p.total === 0) return null;
  const step = 100 / p.total;
  const done = Math.min(p.done, p.total);

  return (
    <div role="progressbar" aria-label="Achievements unlocked" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={done}
      aria-valuetext={`${done} of ${p.total} achievements`} title={`${done} of ${p.total} achievements`}
      className="absolute inset-x-0 top-0 h-[6px] bg-white/35 pointer-events-auto">
      {/* Earned so far */}
      <div className="absolute inset-y-0 left-0 bg-sun transition-[width] duration-700 ease-out" style={{ width: `${done * step}%` }} />
      {/* Where the next achievement takes it */}
      {done < p.total && (
        <div className="absolute inset-y-0 bg-white/55" style={{ left: `${done * step}%`, width: `${step}%` }} />
      )}
      {/* A tick at every step, all the way across */}
      {Array.from({ length: p.total - 1 }, (_, i) => (
        <span key={i} aria-hidden="true" className="absolute inset-y-0 w-[2px] -ml-[1px] bg-ice" style={{ left: `${(i + 1) * step}%` }} />
      ))}
    </div>
  );
}
