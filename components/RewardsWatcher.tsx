'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { onProgress } from '@/lib/achievements';
import { actionPhrase, goalOf, needsFollow, type BoardRow } from '@/lib/rewards';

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
  // The watcher shows Dash's "You won!" card for these, whoever asked.
  window.dispatchEvent(new CustomEvent('povgo:rewards-won', { detail: data }));
  return data as Win[];
}

const here = (): Promise<[number, number]> => new Promise((ok, no) => {
  if (!('geolocation' in navigator)) { no(new Error('nogeo')); return; }
  navigator.geolocation.getCurrentPosition((p) => ok([p.coords.latitude, p.coords.longitude]), (e) => no(e), { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
});

/**
 * The "Claim reward" button.
 *  - Already won: records the claim (admin sees it) and points to the How to claim steps.
 *  - Not yet: tries to win it now (visit rewards check your location first) or says what's left.
 */
export async function claimReward(r: BoardRow): Promise<{ ok: boolean; text: string }> {
  const sb = getSupabase();
  if (r.won) {
    if (r.claim_deadline && new Date(r.claim_deadline) < new Date()) return { ok: false, text: 'The claim deadline for this prize has passed.' };
    const { data: ok } = await sb.rpc('claim_prize', { p_reward: r.id });
    if (!ok) return { ok: false, text: 'The claim deadline for this prize has passed.' };
    window.dispatchEvent(new Event('povgo:rewards-changed'));
    return { ok: true, text: 'Claim sent! Follow the How to claim steps for your prize.' };
  }
  if (Number(r.winners) >= r.winners_max) return { ok: false, text: 'All the prizes for this one are taken.' };
  if (needsFollow(r)) return { ok: false, text: `Follow ${r.follow_handle || 'the creator'} first. This prize is for their fans.` };
  if (r.action === 'visit_spot') {
    let pos: [number, number];
    try { pos = await here(); } catch (e) {
      return { ok: false, text: (e as GeolocationPositionError)?.code === 1 ? 'Turn on location for POVGo to claim a visit reward.' : 'Couldn’t find your location. Try again.' };
    }
    if (r.target_video) await sb.rpc('credit_visit', { p_video: r.target_video, p_lat: pos[0], p_lng: pos[1] });
    else await sb.rpc('reward_check_in', { lat: pos[0], lng: pos[1] });
  }
  const wins = await checkRewards();
  if (wins.some((w) => w.reward_id === r.id)) return { ok: true, text: 'You won! 🎉' };
  // Not yet: say what's left.
  const { data } = await sb.rpc('rewards_board');
  const now = ((data ?? []) as BoardRow[]).find((x) => x.id === r.id) ?? r;
  if (now.won) return { ok: true, text: 'You won! 🎉' };
  if (Number(now.winners) >= now.winners_max) return { ok: false, text: 'So close! All the prizes were just taken.' };
  if (needsFollow(now)) return { ok: false, text: `Follow ${now.follow_handle || 'the creator'} first. This prize is for their fans.` };
  const goal = goalOf(now); const have = Math.min(now.progress, goal);
  const todo = actionPhrase(now.action, now.threshold, now.target_label);
  if (now.action === 'visit_spot') return { ok: false, text: `You need to be at ${now.target_label || 'the spot'} to claim this. Check in when you’re there.` };
  return { ok: false, text: goal > 1 ? `Not yet: you’re at ${have} of ${goal}. ${todo} to claim it.` : `Not yet. ${todo} to claim it.` };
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
    try { await checkRewards(); } finally { busy.current = false; }
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) return;
    run();
    const off = onProgress(() => { run(); });
    const onVis = () => { if (document.visibilityState === 'visible') run(); };
    const onCheck = () => { setTimeout(run, 800); };
    const onWon = (e: Event) => {
      const w = ((e as CustomEvent<Win[]>).detail ?? []);
      setQueue((q) => [...q, ...w.filter((x) => !q.some((y) => y.reward_id === x.reward_id))]);
    };
    window.addEventListener('povgo:rewards-won', onWon);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('povgo:achievements-check', onCheck);
    window.addEventListener('povgo:rewards-check', onCheck);
    const t = setInterval(run, 60_000);
    const { data: sub } = getSupabase().auth.onAuthStateChange((e) => { if (e === 'SIGNED_IN') run(); });
    return () => {
      off(); document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('povgo:achievements-check', onCheck); window.removeEventListener('povgo:rewards-check', onCheck);
      window.removeEventListener('povgo:rewards-won', onWon);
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
