'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import SiteNav from '@/components/SiteNav';
import BottomNav from '@/components/BottomNav';
import { EventCard } from '@/components/CheckinEvents';
import type { EventRow } from '@/lib/events';

/** One event on its own page: /events/<id>. This is where an event's share link goes. */
export default function EventRoute() {
  const { id } = useParams<{ id: string }>();
  const eventId = decodeURIComponent(id ?? '');
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [ev, setEv] = useState<EventRow | null | undefined>(undefined); // undefined = loading, null = not found / not allowed

  const load = useCallback(async () => {
    const sb = getSupabase();
    const { data: s } = await sb.auth.getSession();
    const me = s.session?.user.id ?? null;
    setUid(me);
    if (!me) return;
    const { data, error } = await sb.rpc('event_board');
    if (error) { setEv(null); return; }
    const row = ((data ?? []) as EventRow[]).find((e) => e.id === eventId);
    setEv(row ? { ...row, going: Number(row.going), maybe: Number(row.maybe) } : null);
  }, [eventId]);
  useEffect(() => { if (supabaseConfigured) load(); }, [load]);

  return (
    <>
      <SiteNav compact />
      <main className="flex-1 bg-cloud text-ink">
        <div className="mx-auto max-w-lg px-4 pt-5 pb-28 space-y-4">
          <Link href="/checkin?tab=events" className="inline-block text-sm font-extrabold text-glacier">← All events</Link>

          {uid === undefined && <p className="text-sm font-bold text-gray-500">Loading event…</p>}
          {uid === null && (
            <p className="rounded-2xl bg-white p-4 text-sm font-bold shadow-sm">
              <Link href={`/login?next=${encodeURIComponent(`/events/${eventId}`)}`} className="text-glacier">Sign in</Link> to see this event and say you’re going.
            </p>
          )}
          {uid && ev === undefined && <p className="text-sm font-bold text-gray-500">Loading event…</p>}
          {uid && ev === null && (
            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <p className="text-[15px] font-black">This event isn’t available to you.</p>
              <p className="mt-1 text-sm text-gray-600">It may have been removed, or it’s meant for a different group (fans or creators).</p>
              <Link href="/checkin?tab=events" className="btn-sun mt-3 inline-block px-5 py-2 text-sm">See your events</Link>
            </div>
          )}
          {uid && ev && (
            <>
              <EventCard e={ev} mine={false} showPeople onEdit={() => {}} onDelete={() => {}} onChanged={load} />
              {ev.creator_id === uid && (
                <p className="text-sm font-bold text-ink/70">This is your event. <Link href="/checkin?tab=events" className="text-glacier underline">Edit or delete it in Check in → Events.</Link></p>
              )}
            </>
          )}
        </div>
      </main>
      <BottomNav active="checkin" />
    </>
  );
}
