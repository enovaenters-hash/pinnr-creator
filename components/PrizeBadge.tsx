'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { claimMissed, type BoardRow } from '@/lib/rewards';

/**
 * "Prize" badge next to the gold pin in the header, shown while someone has a reward prize that hasn't been
 * sent yet. Tapping it opens their claiming instructions on the Rewards page.
 */
export default function PrizeBadge({ compact = false }: { compact?: boolean }) {
  const [n, setN] = useState(0);

  const load = useCallback(async () => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    const { data: s } = await sb.auth.getSession();
    const uid = s.session?.user.id;
    if (!uid) { setN(0); return; }
    // Prizes not sent yet, leaving out ones whose claim deadline passed.
    const { data, error } = await sb.rpc('rewards_board');
    setN(error ? 0 : ((data ?? []) as BoardRow[]).filter((r) => r.won && !r.sent_at && !claimMissed(r)).length);
  }, []);

  useEffect(() => {
    load();
    const on = () => load();
    window.addEventListener('povgo:rewards-changed', on);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('povgo:rewards-changed', on); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  if (!n) return null;
  return (
    <Link href="/rewards#prizes" title="Your prize: how to claim" aria-label={`Prize: ${n} to claim. See how to claim`}
      className={`mr-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-sun font-black text-ink shadow-[0_2px_0_#E0B41C] ring-2 ring-white ${compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[12px]'}`}>
      <svg viewBox="0 0 24 24" width={compact ? 13 : 14} height={compact ? 13 : 14} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3.5" y="8" width="17" height="4" rx="1" /><path d="M5 12v8h14v-8M12 8v12M12 8S10.5 3.5 8 4.5 9 8 12 8Zm0 0s1.5-4.5 4-3.5S15 8 12 8Z" />
      </svg>
      Prize
    </Link>
  );
}
