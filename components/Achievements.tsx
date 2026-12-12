'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { ACHIEVEMENTS, BASELINE_DONE, BASELINE_ONLY, RESET_AT, SEEN_KEY, SHARED_KEY, sharedLocal, achievementImage, publishProgress, type Achievement, type AchievementId } from '@/lib/achievements';

/** Pages where nothing pops up (signing in, admin tools). */
const QUIET = /^\/(login|signup|reset|admin)(\/|$)/;
/** A video started this recently counts as "still watching", so new cards wait in the bubble. */
const WATCHING_MS = 45_000;
const LOCAL_KEY = 'povgo_ach_seen_v2';

const readLocal = (uid: string): string[] => {
  try { const m = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}'); return Array.isArray(m[uid]) ? m[uid] : []; } catch { return []; }
};
const writeLocal = (uid: string, ids: string[]) => {
  try { const m = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}'); m[uid] = ids; localStorage.setItem(LOCAL_KEY, JSON.stringify(m)); } catch { /* private mode */ }
};

/** Which live achievements this account has earned right now. */
async function earnedFor(sb: SupabaseClient, uid: string): Promise<{ got: Set<AchievementId>; isCreator: boolean; saves: number }> {
  const got = new Set<AchievementId>(['welcome']);
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
    const { count: n, error } = await q;
    return error ? 0 : n ?? 0;
  };

  const [saves, follows, lists, creator] = await Promise.all([
    count(sb.from('saved_videos').select('video_id', { count: 'exact', head: true }).eq('user_id', uid).gte('created_at', RESET_AT)),
    count(sb.from('follows').select('creator_id', { count: 'exact', head: true }).eq('user_id', uid).gte('created_at', RESET_AT)),
    count(sb.from('lists').select('id', { count: 'exact', head: true }).eq('user_id', uid).gte('created_at', RESET_AT)),
    sb.from('creators').select('id').eq('id', uid).maybeSingle(),
  ]);
  if (saves >= 1) got.add('first-save');
  if (saves >= 5) got.add('five-spots');
  if (follows >= 1) got.add('fan-club');
  if (lists >= 1) got.add('curator');

  if (creator.data) {
    const [pinned, featured, groups, fanSaves, codes, refs] = await Promise.all([
      // No RESET_AT here: a creator whose spots were already on the map when achievements were reset is live now, and can't add "new" ones by syncing.
      count(sb.from('videos').select('id', { count: 'exact', head: true }).eq('creator_id', uid).not('lat', 'is', null)),
      count(sb.from('videos').select('id', { count: 'exact', head: true }).eq('creator_id', uid).eq('featured', true)),
      count(sb.from('creator_groups').select('id', { count: 'exact', head: true }).eq('creator_id', uid).gte('created_at', RESET_AT)),
      sb.rpc('video_save_counts'),
      sb.from('referral_codes').select('code').eq('creator_id', uid),
      sb.rpc('referral_stats'),
    ]);
    if (pinned >= 1) got.add('on-the-map');
    if (featured >= 3) got.add('top-3-set');
    if (groups >= 1) got.add('first-group');
    const { data: sess } = await sb.auth.getSession();
    if (sess.session?.user.user_metadata?.[SHARED_KEY] || sharedLocal(uid)) got.add('shared');
    if (((fanSaves.data ?? []) as { saves: number }[]).some((r) => Number(r.saves) > 0)) got.add('first-fan-save');
    // Only the creator's own codes (plus codes they deleted, code = null); admins also get house-code rows.
    const mine = new Set(((codes.data ?? []) as { code: string }[]).map((c) => c.code));
    const referred = ((refs.data ?? []) as { code: string | null; total: number }[])
      .filter((r) => r.code === null || mine.has(r.code))
      .reduce((n, r) => n + Number(r.total), 0);
    if (referred >= 1) got.add('recruiter');
  }
  return { got, isCreator: Boolean(creator.data), saves };
}

/**
 * Dash & Dot achievement celebrations.
 * - Checks what the signed-in account has earned on load, after taps (debounced), on focus and every minute.
 * - Each achievement shows once per account (kept in auth user metadata, so it holds across devices).
 * - At most one card pops up per page; any others wait in a floating Dash bubble with a count.
 * - Nothing pops up over a video that just started: it goes to the bubble instead.
 */
export default function Achievements() {
  const pathname = usePathname() ?? '/';
  const [user, setUser] = useState<User | null>(null);
  const [queue, setQueue] = useState<Achievement[]>([]);
  const [open, setOpen] = useState<Achievement | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const poppedOnPage = useRef(false);
  const lastPlay = useRef(0);
  const checking = useRef(false);
  const lastCheck = useRef(0);
  const recheck = useRef(false);

  const [preview, setPreview] = useState(false);
  const quiet = QUIET.test(pathname) && !preview;

  // Preview without earning anything: window.dispatchEvent(new CustomEvent('povgo:achievement-preview',
  // { detail: { id: 'first-save' } })), { detail: { bubble: 3 } } for the bubble with 3 waiting,
  // or { detail: { progress: { done: 3, total: 9 } } } for the header bar.
  useEffect(() => {
    const onPreview = (e: Event) => {
      const d = (e as CustomEvent<{ id?: AchievementId; bubble?: number; progress?: { done: number; total: number; star?: boolean } }>).detail ?? {};
      if (d.progress) { publishProgress(d.progress); return; }
      setPreview(true);
      if (d.bubble) { poppedOnPage.current = true; setOpen(null); setQueue(ACHIEVEMENTS.filter((a) => a.live).slice(0, d.bubble)); return; }
      const a = ACHIEVEMENTS.find((x) => x.id === d.id);
      if (a) setOpen(a);
    };
    window.addEventListener('povgo:achievement-preview', onPreview);
    return () => window.removeEventListener('povgo:achievement-preview', onPreview);
  }, []);

  // Signed-in user.
  useEffect(() => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => setUser(session?.user ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Load what this account has already seen.
  useEffect(() => {
    if (!user) { seen.current = new Set(); publishProgress(null); if (!preview) { setQueue([]); setOpen(null); } return; }
    const fromMeta = Array.isArray(user.user_metadata?.[SEEN_KEY]) ? (user.user_metadata[SEEN_KEY] as string[]) : [];
    seen.current = new Set([...fromMeta, ...readLocal(user.id)]);
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const markSeen = useCallback(async (ids: string[]) => {
    if (!user || !ids.length || preview) return;
    ids.forEach((id) => seen.current.add(id));
    const all = [...seen.current];
    writeLocal(user.id, all);
    try { await getSupabase().auth.updateUser({ data: { [SEEN_KEY]: all } }); } catch { /* kept locally anyway */ }
  }, [user, preview]);

  const check = useCallback(async () => {
    if (!user) return;
    // A check is already running: run once more right after it, so a save made meanwhile still counts.
    if (checking.current) { recheck.current = true; return; }
    checking.current = true;
    lastCheck.current = Date.now();
    try {
      const { got: earned, isCreator, saves } = await earnedFor(getSupabase(), user.id);
      // First check since the reset: quietly mark the no-timestamp ones they already had.
      if (!seen.current.has(BASELINE_DONE)) {
        await markSeen([...BASELINE_ONLY.filter((id) => earned.has(id)), BASELINE_DONE]);
      }
      // Header bar: fans count the fan achievements, creators count all of them (bonus rewards aren't counted).
      const mine = ACHIEVEMENTS.filter((a) => a.live && !a.bonus && (isCreator || a.side === 'fan'));
      const has = (id: AchievementId) => earned.has(id) || seen.current.has(id);
      const done = mine.filter((a) => has(a.id)).length;
      // Anyone who finishes the 5 fan achievements is a Certified Star (gold). Creators then go for Platinum.
      const fanSet = ACHIEVEMENTS.filter((a) => a.live && !a.bonus && a.side === 'fan');
      if (fanSet.every((a) => has(a.id))) earned.add('certified-star');
      const platinum = isCreator && ACHIEVEMENTS.filter((a) => a.live && !a.bonus && a.side === 'creator').every((a) => has(a.id));
      // Fans lose the progress bar at gold; creators at platinum. The pin by the account button shows the level.
      publishProgress({ done, total: mine.length, star: has('certified-star'), platinum, saves, creator: isCreator,
        have: ACHIEVEMENTS.filter((a) => has(a.id)).map((a) => a.id) });
      const waiting = ACHIEVEMENTS.filter((a) => a.live && earned.has(a.id) && !seen.current.has(a.id));
      setQueue((q) => {
        const ids = new Set(q.map((a) => a.id));
        return [...q, ...waiting.filter((a) => !ids.has(a.id))];
      });
    } finally {
      checking.current = false;
      if (recheck.current) { recheck.current = false; setTimeout(() => check(), 0); }
    }
  }, [user, markSeen]);

  // When to check: sign-in, page change, focus, a minute's interval, and shortly after any tap
  // (saving, following and making groups all start with a tap).
  useEffect(() => {
    if (!user) return;
    check();
    let tapTimer: ReturnType<typeof setTimeout> | undefined;
    const onTap = () => {
      clearTimeout(tapTimer);
      // Always re-check after the last tap settles (a save then a quick group pick both count).
      tapTimer = setTimeout(() => check(), 1500);
    };
    const onFocus = () => { if (document.visibilityState === 'visible') check(); };
    const onPlay = () => { lastPlay.current = Date.now(); };
    const onCheck = () => check();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') check(); }, 60_000);
    window.addEventListener('click', onTap, true);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('povgo:play', onPlay);
    window.addEventListener('povgo:achievements-check', onCheck);
    return () => {
      clearTimeout(tapTimer); clearInterval(timer);
      window.removeEventListener('click', onTap, true);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('povgo:play', onPlay);
      window.removeEventListener('povgo:achievements-check', onCheck);
    };
  }, [user, check]);

  // A new page gets one automatic pop-up again.
  useEffect(() => { poppedOnPage.current = false; }, [pathname]);

  const showNext = useCallback(() => {
    const [next, ...rest] = queue;
    if (!next) return;
    setQueue(rest);
    setOpen(next);
    markSeen([next.id]);
  }, [queue, markSeen]);

  // Pop the first waiting card once per page, unless a video just started or the page is a quiet one.
  useEffect(() => {
    if (open || quiet || poppedOnPage.current || !queue.length) return;
    if (Date.now() - lastPlay.current < WATCHING_MS) return;
    poppedOnPage.current = true;
    const t = setTimeout(showNext, 400);
    return () => clearTimeout(t);
  }, [queue, open, quiet, showNext]);

  const close = useCallback(() => setOpen(null), []);
  // Let the Dash tour pause while a card is up, and start once the Welcome card is closed.
  // Tell the Dash helper pill when the bubble is showing, so only one Dash sits in the corner.
  const bubbleShown = !open && queue.length > 0;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('povgo:ach-bubble', { detail: { shown: bubbleShown } }));
  }, [bubbleShown]);
  const lastOpen = useRef<AchievementId | null>(null);
  useEffect(() => {
    if (open) { lastOpen.current = open.id; window.dispatchEvent(new CustomEvent('povgo:achievement-modal', { detail: { open: true, id: open.id } })); }
    else if (lastOpen.current) { window.dispatchEvent(new CustomEvent('povgo:achievement-modal', { detail: { open: false, id: lastOpen.current } })); lastOpen.current = null; }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  if ((!user && !preview) || quiet) return null;

  return (
    <>
      <style>{`
        @keyframes povgo-ach-pop { 0% { transform: scale(.6) translateY(24px); opacity: 0 } 60% { transform: scale(1.04) translateY(0); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes povgo-ach-fade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes povgo-ach-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-4px) } }
        @media (prefers-reduced-motion: reduce) { .povgo-ach-anim { animation: none !important } }
      `}</style>

      {open && (
        <div role="dialog" aria-modal="true" aria-label={`Achievement unlocked: ${open.title}`}
          className="fixed inset-0 z-[1600] flex items-center justify-center bg-ink/55 p-4 povgo-ach-anim"
          style={{ animation: 'povgo-ach-fade .2s ease-out' }} onClick={close}>
          <div className="relative w-full max-w-[360px] povgo-ach-anim" style={{ animation: 'povgo-ach-pop .45s cubic-bezier(.2,.9,.3,1.2)' }}
            onClick={(e) => e.stopPropagation()}>
            {/* The card art already has the title, text and the "Nice!" button; tapping it closes. */}
            <button type="button" onClick={close} className="block w-full overflow-hidden rounded-[28px] shadow-2xl focus:outline-none focus-visible:ring-4 focus-visible:ring-sun">
              <img src={achievementImage(open)} alt={`${open.title}. ${open.sub}`} width={720} height={720} className="block w-full h-auto" />
            </button>
            <button type="button" onClick={close} aria-label="Close"
              className="absolute -top-3 -right-3 grid h-9 w-9 place-items-center rounded-full bg-white text-ink text-xl font-bold shadow-lg">×</button>
          </div>
        </div>
      )}

      {!open && queue.length > 0 && (
        <div className="fixed right-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[1300] flex items-end gap-2 povgo-ach-anim"
          style={{ animation: 'povgo-ach-pop .45s cubic-bezier(.2,.9,.3,1.2)' }}>
          <button type="button" onClick={showNext}
            className="mb-3 rounded-2xl bg-white px-3 py-2 text-left text-[13px] font-extrabold leading-tight text-ink shadow-lg">
            Psst… {queue.length === 1 ? 'you unlocked something!' : `you unlocked ${queue.length} things!`}
          </button>
          <button type="button" onClick={showNext} aria-label={`Open ${queue.length} new achievement${queue.length === 1 ? '' : 's'}`}
            className="relative h-16 w-16 shrink-0 povgo-ach-anim" style={{ animation: 'povgo-ach-bob 2.4s ease-in-out infinite' }}>
            <img src="/achievements/dash-hyped.webp" alt="" width={64} height={64}
              className="h-16 w-16 rounded-full border-[3px] border-white bg-white object-cover shadow-xl" />
            <span className="absolute -top-1 -right-1 grid h-6 min-w-6 place-items-center rounded-full bg-sun px-1 text-xs font-extrabold text-ink shadow">
              {queue.length}
            </span>
          </button>
        </div>
      )}
    </>
  );
}
