'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { onProgress } from '@/lib/achievements';

type Win = { reward_id: string; title: string; prize: string; claim_how: string; won_at: string };
const QUIET = /^\/(login|signup|reset|admin)(\/|$)/;

/** Ask the database to award any rewards this person now qualifies for. Returns new wins. */
export async function checkRewards(): Promise<Win[]> {
  if (!supabaseConfigured) return [];
  const sb = getSupabase();
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return [];
  const { data, error } = await sb.rpc('check_my_rewards');
  if (error || !data?.length) return [];
  window.dispatchEvent(new Event('povgo:rewards-changed'));
  return data as Win[];
}

/**
 * Watches for reward wins (after saves, follows, check-ins, new achievements, on focus and every minute) and
 * shows Dash's "You won!" card with the prize and how to claim it. Mounted once in the layout.
 */
export default function RewardsWatcher() {
  const pathname = usePathname() ?? '/';
  const [queue, setQueue] = useState<Win[]>([]);
  const busy = useRef(false);

  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try { const w = await checkRewards(); if (w.length) setQueue((q) => [...q, ...w]); } finally { busy.current = false; }
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) return;
    run();
    const off = onProgress(() => { run(); });
    const onVis = () => { if (document.visibilityState === 'visible') run(); };
    const onCheck = () => { setTimeout(run, 800); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('povgo:achievements-check', onCheck);
    window.addEventListener('povgo:rewards-check', onCheck);
    const t = setInterval(run, 60_000);
    const { data: sub } = getSupabase().auth.onAuthStateChange((e) => { if (e === 'SIGNED_IN') run(); });
    return () => {
      off(); document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('povgo:achievements-check', onCheck); window.removeEventListener('povgo:rewards-check', onCheck);
      clearInterval(t); sub.subscription.unsubscribe();
    };
  }, [run]);

  const win = queue[0];
  useEffect(() => {
    if (!win) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setQueue((q) => q.slice(1)); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [win]);

  if (!win || QUIET.test(pathname)) return null;
  const close = () => setQueue((q) => q.slice(1));

  return (
    <div className="fixed inset-0 z-[1650] grid place-items-center bg-ink/55 p-4" onClick={close}>
      <style>{`@keyframes povgo-win-in{from{opacity:0;transform:translateY(14px) scale(.96)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){.povgo-win{animation:none!important}}`}</style>
      <div role="dialog" aria-modal="true" aria-label={`You won ${win.title}`} onClick={(e) => e.stopPropagation()}
        className="povgo-win w-full max-w-[360px] overflow-hidden rounded-[28px] bg-white text-ink shadow-[0_18px_48px_rgba(19,41,58,.4)]"
        style={{ animation: 'povgo-win-in .35s cubic-bezier(.2,.9,.3,1.15)' }}>
        <div className="relative bg-sun px-5 pb-4 pt-6 text-center">
          <img src="/achievements/dash-hyped.webp" alt="Dash" width={84} height={84} className="mx-auto h-[84px] w-[84px] rounded-full border-4 border-white bg-white object-cover shadow-md" />
          <p className="mt-3 inline-block rounded-full bg-ink px-3 py-1 text-[11px] font-black tracking-wide text-sun">YOU WON A PRIZE!</p>
          <p className="mt-2 text-[20px] font-black leading-tight">{win.title}</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-[11px] font-black tracking-wide text-ink/55">YOUR PRIZE</p>
          <p className="text-[15px] font-extrabold leading-snug">{win.prize}</p>
          <p className="mt-3 text-[11px] font-black tracking-wide text-ink/55">HOW TO CLAIM</p>
          <p className="whitespace-pre-line rounded-2xl bg-frost px-3.5 py-2.5 text-[13.5px] font-bold leading-snug">{win.claim_how}</p>
          <p className="mt-2 text-[12px] font-semibold text-ink/60">You&apos;ll also find this anytime under the Prize badge at the top.</p>
          <div className="mt-4 flex gap-2">
            <Link href="/rewards" onClick={close} className="flex-1 rounded-full bg-ink py-2.5 text-center text-[14px] font-extrabold text-white">My prizes</Link>
            <button type="button" onClick={close} className="flex-1 rounded-full bg-sun py-2.5 text-[14px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">Got it</button>
          </div>
        </div>
      </div>
    </div>
  );
}
