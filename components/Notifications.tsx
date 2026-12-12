'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { ACHIEVEMENTS } from '@/lib/achievements';
import { timeAgo } from '@/lib/fan';

/**
 * Notifications: a bell in the header with a yellow unread count, opening a list of short messages.
 * Each message has one job and its own button (Watch, Been here, See stats…). No replies, no chat.
 *
 * Messages are worked out from data the app already has, so there is no notifications table:
 *  - New spots from creators you follow (videos added to POVGo in the last 14 days).
 *  - "Been there yet?" for spots you saved 3–30 days ago (Been here / Not yet).
 *  - Creators: weekly saves on their spots, from a snapshot taken each week.
 *  - Achievements you unlocked (recorded when the card pops).
 * What's read, hidden, "been here" and the weekly snapshot live in the login's user_metadata.notif,
 * so it follows the person across devices.
 */

type Kind = 'new-spot' | 'been' | 'stats' | 'achievement';
type Note = {
  id: string; kind: Kind; at: string; text: string;
  href?: string; action?: string; avatar?: string | null; dash?: boolean; videoId?: string;
};
type State = {
  readAt?: string;
  hidden?: string[];
  been?: string[];
  notYet?: Record<string, string>;
  stats?: { at: string; total: number; last?: { id: string; gained: number; total: number; at: string } };
  ach?: { id: string; at: string }[];
};

const KEY = 'notif';
const DAY = 86_400_000;
const cap = <T,>(a: T[], n = 200) => a.slice(-n);
const DASH = '/achievements/dash-hyped.webp';

async function load(sb: SupabaseClient, uid: string, st: State): Promise<{ notes: Note[]; st: State; changed: boolean }> {
  const notes: Note[] = [];
  const hidden = new Set(st.hidden ?? []);
  let changed = false;
  const now = Date.now();

  // 1. New spots from creators you follow.
  const { data: fol } = await sb.from('follows').select('creator_id').eq('user_id', uid);
  const followIds = ((fol ?? []) as { creator_id: string }[]).map((f) => f.creator_id);
  if (followIds.length) {
    const since = new Date(now - 14 * DAY).toISOString();
    const { data: vids } = await sb.from('videos')
      .select('id, place_name, address, created_at, creators!inner(tiktok_username, display_name, avatar_url, hidden)')
      .in('creator_id', followIds).not('lat', 'is', null).gte('created_at', since)
      .order('created_at', { ascending: false }).limit(12);
    type V = { id: string; place_name: string | null; address: string | null; created_at: string; creators: { tiktok_username: string; display_name: string | null; avatar_url: string | null; hidden?: boolean } | null };
    for (const v of (vids ?? []) as unknown as V[]) {
      if (!v.creators || v.creators.hidden) continue;
      const who = v.creators.display_name || `@${v.creators.tiktok_username}`;
      notes.push({
        id: `new:${v.id}`, kind: 'new-spot', at: v.created_at, videoId: v.id,
        text: `${who} pinned a new spot: ${v.place_name || v.address || 'a new place'}`,
        href: `/?focus=${v.id}`, action: 'Watch', avatar: v.creators.avatar_url,
      });
    }
  }

  // 2. Been there yet? Spots saved 3–30 days ago.
  const { data: saved } = await sb.from('saved_videos')
    .select('video_id, created_at, videos(place_name, address)')
    .eq('user_id', uid)
    .lte('created_at', new Date(now - 3 * DAY).toISOString())
    .gte('created_at', new Date(now - 30 * DAY).toISOString())
    .order('created_at', { ascending: false }).limit(20);
  const been = new Set(st.been ?? []);
  type S = { video_id: string; created_at: string; videos: { place_name: string | null; address: string | null } | null };
  let asked = 0;
  for (const s of (saved ?? []) as unknown as S[]) {
    if (asked >= 3 || been.has(s.video_id) || st.notYet?.[s.video_id]) continue;
    const name = s.videos?.place_name || s.videos?.address;
    if (!name) continue;
    const days = Math.round((now - new Date(s.created_at).getTime()) / DAY);
    notes.push({
      id: `been:${s.video_id}`, kind: 'been', dash: true, videoId: s.video_id,
      at: new Date(new Date(s.created_at).getTime() + 3 * DAY).toISOString(),
      text: `You saved ${name} ${days} days ago. Been there yet?`,
    });
    asked++;
  }

  // 3. Creators: weekly saves on their spots.
  const { data: me } = await sb.from('creators').select('id').eq('id', uid).maybeSingle();
  if (me) {
    const { data: counts } = await sb.rpc('video_save_counts');
    const total = ((counts ?? []) as { saves: number }[]).reduce((n, r) => n + Number(r.saves), 0);
    const stats = st.stats;
    if (!stats) {
      st.stats = { at: new Date(now).toISOString(), total };
      changed = true;
    } else if (now - new Date(stats.at).getTime() >= 7 * DAY) {
      const at = new Date(new Date(stats.at).getTime() + 7 * DAY).toISOString();
      st.stats = { at: new Date(now).toISOString(), total, last: { id: `stats:${at}`, gained: Math.max(0, total - stats.total), total, at } };
      changed = true;
    }
    const last = st.stats?.last;
    if (last) {
      notes.push({
        id: last.id, kind: 'stats', dash: true, at: last.at, href: '/dashboard', action: 'See stats',
        text: last.gained > 0
          ? `Your week: ${last.gained} new save${last.gained === 1 ? '' : 's'} on your spots (${last.total} in all).`
          : `Quiet week: no new saves on your spots yet. Post a new spot to get back on the map.`,
      });
    }
  }

  // 4. Achievements.
  for (const a of st.ach ?? []) {
    const def = ACHIEVEMENTS.find((x) => x.id === a.id);
    if (!def) continue;
    notes.push({ id: `ach:${a.id}`, kind: 'achievement', at: a.at, text: `Achievement unlocked: ${def.title}` });
  }

  return { notes: notes.filter((n) => !hidden.has(n.id)).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 25), st, changed };
}

function Icon({ n }: { n: Note }) {
  if (n.dash) return <img src={DASH} alt="Dash" width={36} height={36} className="h-9 w-9 shrink-0 rounded-full bg-frost object-cover" />;
  if (n.kind === 'new-spot' && n.avatar) {
    return <img src={n.avatar} alt="" width={36} height={36} referrerPolicy="no-referrer" className="h-9 w-9 shrink-0 rounded-full bg-frost object-cover" />;
  }
  const path = n.kind === 'achievement'
    ? <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" /><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" /></>
    : <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></>;
  return (
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${n.kind === 'achievement' ? 'bg-sun/40' : 'bg-ink'}`}>
      <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true" fill="none" stroke={n.kind === 'achievement' ? '#13293A' : '#FFD23F'} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{path}</svg>
    </span>
  );
}

export default function Notifications({ compact = false }: { compact?: boolean }) {
  const [uid, setUid] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [st, setSt] = useState<State>({});
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState<string | undefined>(undefined); // readAt as it was when the list opened
  const [thanks, setThanks] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stRef = useRef<State>({});

  const save = useCallback(async (next: State) => {
    stRef.current = next; setSt(next);
    try { await getSupabase().auth.updateUser({ data: { [KEY]: next } }); } catch { /* try again next change */ }
  }, []);

  const refresh = useCallback(async () => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    const { data } = await sb.auth.getSession();
    const u = data.session?.user;
    if (!u) { setUid(null); setNotes([]); return; }
    setUid(u.id);
    const base: State = JSON.parse(JSON.stringify(u.user_metadata?.[KEY] ?? {}));
    // Keep anything recorded on this page since (achievements, Been here) that the session doesn't have yet.
    const cur = stRef.current;
    const merged: State = {
      ...base,
      hidden: [...new Set([...(base.hidden ?? []), ...(cur.hidden ?? [])])],
      been: [...new Set([...(base.been ?? []), ...(cur.been ?? [])])],
      notYet: { ...(base.notYet ?? {}), ...(cur.notYet ?? {}) },
      ach: [...(base.ach ?? []), ...(cur.ach ?? []).filter((a) => !(base.ach ?? []).some((b) => b.id === a.id))],
      readAt: [base.readAt, cur.readAt].filter(Boolean).sort().pop(),
      stats: cur.stats && (!base.stats || cur.stats.at > base.stats.at) ? cur.stats : base.stats,
    };
    try {
      const r = await load(sb, u.id, merged);
      setNotes(r.notes);
      if (r.changed) await save(r.st); else { stRef.current = r.st; setSt(r.st); }
    } catch { /* leave the last list */ }
  }, [save]);

  useEffect(() => {
    if (!supabaseConfigured) return;
    refresh();
    const sb = getSupabase();
    const { data: sub } = sb.auth.onAuthStateChange((e) => { if (e === 'SIGNED_IN' || e === 'SIGNED_OUT') refresh(); });
    const onFocus = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onFocus);
    const t = setInterval(refresh, 5 * 60_000);
    return () => { sub.subscription.unsubscribe(); document.removeEventListener('visibilitychange', onFocus); clearInterval(t); };
  }, [refresh]);

  // Record achievements as they pop, so they land here too.
  useEffect(() => {
    const onCard = (e: Event) => {
      const d = (e as CustomEvent<{ open: boolean; id: string }>).detail;
      if (!d?.open || !d.id || !uid) return;
      const cur = stRef.current;
      if ((cur.ach ?? []).some((a) => a.id === d.id)) return;
      const next = { ...cur, ach: cap([...(cur.ach ?? []), { id: d.id, at: new Date().toISOString() }], 30) };
      save(next).then(refresh);
    };
    window.addEventListener('povgo:achievement-modal', onCard);
    return () => window.removeEventListener('povgo:achievement-modal', onCard);
  }, [uid, save, refresh]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!uid) return null;

  const unread = notes.filter((n) => !st.readAt || n.at > st.readAt).length;

  const toggle = () => {
    if (open) { setOpen(false); return; }
    setSeenAt(st.readAt);
    setOpen(true);
    if (unread) save({ ...stRef.current, readAt: new Date().toISOString() });
  };
  const markAll = () => { setSeenAt(new Date().toISOString()); save({ ...stRef.current, readAt: new Date().toISOString() }); };
  const hide = (id: string, extra: Partial<State> = {}) => {
    const cur = stRef.current;
    setNotes((ns) => ns.filter((n) => n.id !== id));
    save({ ...cur, ...extra, hidden: cap([...(cur.hidden ?? []), id]) });
  };
  const beenHere = (n: Note) => {
    const cur = stRef.current;
    hide(n.id, { been: cap([...(cur.been ?? []), n.videoId!]) });
    setThanks('Nice! Marked as been there.');
    setTimeout(() => setThanks(null), 2500);
  };
  const notYet = (n: Note) => {
    const cur = stRef.current;
    hide(n.id, { notYet: { ...(cur.notYet ?? {}), [n.videoId!]: new Date().toISOString() } });
  };

  const fresh = notes.filter((n) => !seenAt || n.at > seenAt);
  const earlier = notes.filter((n) => seenAt && n.at <= seenAt);
  const size = compact ? 'h-8 w-8' : 'h-9 w-9';

  const row = (n: Note, isNew: boolean) => (
    <li key={n.id} className={`flex gap-2.5 px-3.5 py-3 border-b border-ink/5 last:border-0 ${isNew ? 'bg-[#FFFBEA]' : ''}`}>
      <Icon n={n} />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-bold leading-snug text-ink">{n.text}</p>
        <p className="mt-0.5 text-[11.5px] font-semibold text-ink/55">{n.dash ? 'Dash · ' : ''}{timeAgo(n.at)}</p>
        {(n.href || n.kind === 'been') && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {n.href && (
              <Link href={n.href} onClick={() => setOpen(false)}
                className="rounded-full bg-sun px-3 py-1 text-[12px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">{n.action}</Link>
            )}
            {n.kind === 'been' && (
              <>
                <button type="button" onClick={() => beenHere(n)} className="rounded-full bg-sun px-3 py-1 text-[12px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">Been here</button>
                <button type="button" onClick={() => notYet(n)} className="rounded-full bg-white px-3 py-1 text-[12px] font-extrabold text-ink ring-1 ring-ink/20">Not yet</button>
              </>
            )}
          </div>
        )}
      </div>
      {isNew && <span aria-hidden="true" className="mt-3 h-2 w-2 shrink-0 rounded-full bg-ice" />}
    </li>
  );

  return (
    <div ref={box} className="relative z-[1300] mr-1 sm:mr-0.5">
      <button type="button" onClick={toggle} aria-expanded={open} aria-haspopup="dialog"
        aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
        className={`relative grid ${size} place-items-center rounded-full bg-white text-ink shadow-sm`}>
        <svg viewBox="0 0 24 24" width={compact ? 17 : 19} height={compact ? 17 : 19} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6" /><path d="M9 17v1a3 3 0 0 0 6 0v-1" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] h-[18px] rounded-full border-2 border-ice bg-sun px-1 text-[10.5px] font-black leading-[14px] text-ink">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications"
          className="fixed left-2 right-2 top-14 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[370px] max-h-[75vh] overflow-y-auto rounded-2xl bg-white shadow-[0_12px_32px_rgba(19,41,58,.22)] ring-1 ring-black/5">
          <div className="sticky top-0 z-10 flex items-center border-b border-ink/10 bg-white px-3.5 py-2.5">
            <h2 className="text-[15px] font-black text-ink">Notifications</h2>
            {fresh.length > 0 && <button type="button" onClick={markAll} className="ml-auto text-[12px] font-extrabold text-glacier hover:underline">Mark all read</button>}
          </div>
          {thanks && <p role="status" className="bg-sun/30 px-3.5 py-2 text-[12.5px] font-extrabold text-ink">{thanks}</p>}
          {notes.length === 0 ? (
            <div className="flex items-center gap-3 px-4 py-6">
              <img src={DASH} alt="Dash" width={44} height={44} className="h-11 w-11 rounded-full bg-frost object-cover" />
              <p className="text-[13.5px] font-bold leading-snug text-ink/80">You&apos;re all caught up. Follow a creator or save a spot and news about them shows up here.</p>
            </div>
          ) : (
            <>
              {fresh.length > 0 && <p className="px-3.5 pt-2.5 text-[11px] font-extrabold tracking-wide text-ink/50">NEW</p>}
              <ul>{fresh.map((n) => row(n, true))}</ul>
              {earlier.length > 0 && <p className="px-3.5 pt-2.5 text-[11px] font-extrabold tracking-wide text-ink/50">EARLIER</p>}
              <ul>{earlier.map((n) => row(n, false))}</ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
