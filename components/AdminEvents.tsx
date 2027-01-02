'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { EventForm, EventPeople } from '@/components/EventParts';
import { bySoonest, dateLabel, draftToRow, invitedText, isPast, rowToDraft, timeLabel, type EventDraft } from '@/lib/events';

type Row = {
  id: string; creator_id: string; title: string; event_date: string; event_time: string; location: string; details: string; capacity?: number | null;
  invite_fans: boolean; invite_creators: boolean; created_at: string;
  creators: { tiktok_username: string; display_name: string | null } | null;
};
type Counts = Record<string, { going: number; maybe: number; no: number }>;

/** Admin > Events: every event from every creator, with who's going. Edit or delete any of them. */
export default function AdminEvents() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    const [e, c] = await Promise.all([
      sb.from('events').select('*, creators(tiktok_username, display_name)').order('event_date', { ascending: true }).order('event_time', { ascending: true }),
      sb.rpc('event_counts_admin'),
    ]);
    if (e.error) { setFailed(true); setRows([]); return; }
    setFailed(false);
    setRows((e.data ?? []) as unknown as Row[]);
    const m: Counts = {};
    ((c.data ?? []) as { event_id: string; going: number; maybe: number; no: number }[]).forEach((r) => { m[r.event_id] = { going: Number(r.going), maybe: Number(r.maybe), no: Number(r.no) }; });
    setCounts(m);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(id: string, d: EventDraft): Promise<string | null> {
    const { error } = await getSupabase().from('events').update(draftToRow(d, Boolean(rows?.find((x) => x.id === id)?.capacity))).eq('id', id);
    if (error) return 'Couldn’t save. Try again.';
    setEditing(null); setMsg({ text: 'Event updated.', ok: true });
    await load();
    return null;
  }
  async function remove(id: string) {
    const { error } = await getSupabase().from('events').delete().eq('id', id);
    setAsking(null);
    if (error) { setMsg({ text: 'Couldn’t delete that event.', ok: false }); return; }
    setMsg({ text: 'Event deleted.', ok: true });
    await load();
  }

  if (rows === null) return <p className="text-sm font-bold text-gray-500">Loading events…</p>;
  if (failed) return <p className="rounded-2xl bg-white p-4 text-sm font-bold shadow-sm">Events aren’t set up yet. Run <code>supabase/events.sql</code> in the Supabase SQL editor.</p>;

  // Soonest first; past events newest first.
  const upcoming = bySoonest(rows.filter((r) => !isPast(r)));
  const past = bySoonest(rows.filter(isPast)).reverse();

  const card = (r: Row) => {
    const n = counts[r.id] ?? { going: 0, maybe: 0, no: 0 };
    if (editing === r.id) return <EventForm key={r.id} initial={rowToDraft(r)} submitLabel="Save changes" allowPast onSave={(d) => save(r.id, d)} onCancel={() => setEditing(null)} />;
    return (
      <article key={r.id} className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-start gap-2">
          <h3 className="min-w-0 flex-1 text-base font-black leading-tight">{r.title}</h3>
          <span className="shrink-0 rounded-full bg-frost px-2.5 py-1 text-[11px] font-extrabold text-glacier">{invitedText(r)}</span>
        </div>
        <p className="mt-1 text-xs font-bold text-gray-500">by @{r.creators?.tiktok_username ?? 'unknown'}{r.creators?.display_name ? ` · ${r.creators.display_name}` : ''}</p>
        <p className="mt-2 text-sm font-extrabold">{dateLabel(r.event_date)} · {timeLabel(r.event_time)}</p>
        <p className="text-sm font-bold text-ink/80">📍 {r.location}</p>
        <p className="mt-1 whitespace-pre-line text-sm text-ink/80">{r.details}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-extrabold text-ink/70">
          <span>{r.capacity ? `${n.going} of ${r.capacity} going${n.going >= r.capacity ? ' (FULL)' : ''}` : `${n.going} going`} · {n.maybe} maybe · {n.no} can’t go</span>
          <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id} className="text-glacier underline">{open === r.id ? 'Hide who' : 'See who'}</button>
        </div>
        {open === r.id && <div className="mt-2"><EventPeople eventId={r.id} refreshKey={0} /></div>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { setEditing(r.id); setMsg(null); }} className="rounded-full border-2 border-gray-200 px-3.5 py-1 text-[13px] font-extrabold">Edit</button>
          {asking === r.id ? (
            <>
              <span className="text-[13px] font-extrabold text-red-700">Delete for everyone? {n.going + n.maybe + n.no ? `${n.going + n.maybe + n.no} answers go too.` : ''}</span>
              <button type="button" onClick={() => remove(r.id)} className="rounded-full bg-red-600 px-3.5 py-1 text-[13px] font-extrabold text-white">Yes, delete</button>
              <button type="button" onClick={() => setAsking(null)} className="rounded-full border-2 border-gray-200 px-3.5 py-1 text-[13px] font-extrabold">No</button>
            </>
          ) : (
            <button type="button" onClick={() => setAsking(r.id)} className="rounded-full border-2 border-red-200 px-3.5 py-1 text-[13px] font-extrabold text-red-700">Delete</button>
          )}
        </div>
      </article>
    );
  };

  return (
    <section className="space-y-4">
      <p className="text-sm text-gray-600">{rows.length} event{rows.length === 1 ? '' : 's'} from creators. Edit or delete any of them.</p>
      {msg && <p role="status" className={`rounded-xl px-3 py-2 text-[13px] font-extrabold ${msg.ok ? 'bg-sun/40 text-ink' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      {upcoming.length === 0 && <p className="rounded-2xl border-2 border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-600">No upcoming events.</p>}
      <div className="grid gap-4">{upcoming.map(card)}</div>
      {past.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowPast((v) => !v)} aria-expanded={showPast} className="text-sm font-extrabold text-glacier">{showPast ? 'Hide' : 'Show'} past events ({past.length})</button>
          {showPast && <div className="mt-3 grid gap-4">{past.map(card)}</div>}
        </div>
      )}
    </section>
  );
}
