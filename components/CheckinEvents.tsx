'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { getSupabase } from '@/lib/supabase';
import { EventForm, EventPeople } from '@/components/EventParts';
import {
  BLANK_EVENT, RSVP_CHOICES, bySoonest, dateLabel, draftToRow, eventLink, eventShareText, invitedText, isPast, mapsUrl, rowToDraft, spotsText, timeLabel,
  type EventDraft, type EventRow, type RsvpStatus,
} from '@/lib/events';

/**
 * Check in → Events. Creators can create events (date, time, location, details, who's invited) and edit or delete their own.
 * Everyone invited sees the host and all the details, can say Going / Maybe / Can't go (and change it any time),
 * and can see who is coming.
 */
export default function CheckinEvents() {
  const [uid, setUid] = useState<string | null>(null);
  const [isCreator, setIsCreator] = useState(false);
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  // A shared link (/checkin?tab=events&event=<id>) lands on that event.
  const [focusId, setFocusId] = useState<string | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const focused = useRef(false);
  useEffect(() => { setFocusId(new URLSearchParams(window.location.search).get('event')); }, []);

  const load = useCallback(async () => {
    const sb = getSupabase();
    const { data: s } = await sb.auth.getSession();
    const id = s.session?.user.id ?? null;
    setUid(id);
    if (!id) { setEvents([]); return; }
    const [board, me] = await Promise.all([
      sb.rpc('event_board'),
      sb.from('creators').select('id').eq('id', id).maybeSingle(),
    ]);
    setIsCreator(Boolean(me.data));
    if (board.error) { setFailed(true); setEvents([]); return; }
    setFailed(false);
    setEvents(((board.data ?? []) as EventRow[]).map((e) => ({ ...e, going: Number(e.going), maybe: Number(e.maybe) })));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function create(d: EventDraft): Promise<string | null> {
    if (!uid) return 'Sign in first.';
    const { error } = await getSupabase().from('events').insert({ creator_id: uid, ...draftToRow(d) });
    if (error) return 'Couldn’t save the event. Try again.';
    setCreating(false); setMsg({ text: 'Event created.', ok: true });
    await load();
    return null;
  }
  async function update(id: string, d: EventDraft): Promise<string | null> {
    const { error } = await getSupabase().from('events').update(draftToRow(d, Boolean(events?.find((x) => x.id === id)?.capacity))).eq('id', id);
    if (error) return 'Couldn’t save your changes. Try again.';
    setEditing(null); setMsg({ text: 'Event updated.', ok: true });
    await load();
    return null;
  }
  async function remove(id: string) {
    const { error } = await getSupabase().from('events').delete().eq('id', id);
    if (error) { setMsg({ text: 'Couldn’t delete that event. Try again.', ok: false }); return; }
    setMsg({ text: 'Event deleted.', ok: true });
    await load();
  }

  // Opened from a shared link: show past events if that's where it is, scroll to it and highlight it once.
  const target = focusId && events ? events.find((e) => e.id === focusId) : undefined;
  useEffect(() => {
    if (!target || focused.current) return;
    if (isPast(target)) setShowPast(true);
    const t = setTimeout(() => {
      const el = document.getElementById(`event-${target.id}`);
      if (!el) return;
      focused.current = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setLit(target.id);
      setTimeout(() => setLit(null), 3500);
    }, 150);
    return () => clearTimeout(t);
  }, [target, showPast]);

  if (events === null) return <p className="text-sm font-bold text-gray-500">Loading events…</p>;
  if (!uid) {
    const next = encodeURIComponent(`/checkin?tab=events${focusId ? `&event=${encodeURIComponent(focusId)}` : ''}`);
    return <p className="rounded-2xl bg-white p-4 text-sm font-bold shadow-sm"><Link href={`/login?next=${next}`} className="text-glacier">Sign in</Link> to see events and say you’re going.</p>;
  }

  // Soonest first; past events (behind the toggle) newest first.
  const upcoming = bySoonest(events.filter((e) => !isPast(e)));
  const past = bySoonest(events.filter(isPast)).reverse();

  return (
    <div className="space-y-4">
      {isCreator && !creating && (
        <button type="button" onClick={() => { setCreating(true); setMsg(null); setEditing(null); }}
          className="btn-sun w-full py-2.5 text-sm">+ Create an event</button>
      )}
      {creating && <EventForm initial={BLANK_EVENT} submitLabel="Create event" allowPast={false} onSave={create} onCancel={() => setCreating(false)} />}
      {msg && <p role="status" className={`rounded-xl px-3 py-2 text-[13px] font-extrabold ${msg.ok ? 'bg-sun/40 text-ink' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      {focusId && !failed && !target && (
        <p role="status" className="rounded-xl bg-white px-3 py-2 text-[13px] font-extrabold text-ink/80 shadow-sm">That event isn’t available to you. It may have been removed, or it’s for a different group.</p>
      )}
      {failed && <p className="rounded-2xl bg-white p-4 text-sm font-bold shadow-sm">Events aren’t switched on yet. Check back soon.</p>}

      {!failed && upcoming.length === 0 && (
        <p className="rounded-2xl border-2 border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-600">
          No upcoming events yet.{isCreator ? ' Tap “Create an event” to add the first one.' : ' When a creator posts one for you, it shows up here.'}
        </p>
      )}
      {upcoming.map((e) => editing === e.id ? (
        <EventForm key={e.id} initial={rowToDraft(e)} submitLabel="Save changes" allowPast onSave={(d) => update(e.id, d)} onCancel={() => setEditing(null)} />
      ) : (
        <EventCard key={e.id} lit={lit === e.id} e={e} mine={e.creator_id === uid} onEdit={() => { setEditing(e.id); setCreating(false); setMsg(null); }} onDelete={() => remove(e.id)} onChanged={load} />
      ))}

      {past.length > 0 && (
        <section>
          <button type="button" onClick={() => setShowPast((v) => !v)} aria-expanded={showPast} className="text-sm font-extrabold text-glacier">
            {showPast ? 'Hide' : 'Show'} past events ({past.length})
          </button>
          {showPast && (
            <div className="mt-3 space-y-4">
              {past.map((e) => editing === e.id ? (
                <EventForm key={e.id} initial={rowToDraft(e)} submitLabel="Save changes" allowPast onSave={(d) => update(e.id, d)} onCancel={() => setEditing(null)} />
              ) : (
                <EventCard key={e.id} lit={lit === e.id} e={e} past mine={e.creator_id === uid} onEdit={() => { setEditing(e.id); setCreating(false); setMsg(null); }} onDelete={() => remove(e.id)} onChanged={load} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export function EventCard({ e, mine, past, lit, showPeople, onEdit, onDelete, onChanged }: {
  e: EventRow; mine: boolean; past?: boolean; lit?: boolean; showPeople?: boolean; onEdit: () => void; onDelete: () => void | Promise<void>; onChanged: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [people, setPeople] = useState(Boolean(showPeople));
  const [tick, setTick] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  /** Share sheet on phones; copies the link where there isn't one. */
  async function share() {
    const url = eventLink(e.id);
    try {
      if (navigator.share) { await navigator.share({ title: e.title, text: eventShareText(e), url }); return; }
      await navigator.clipboard.writeText(`${eventShareText(e)}\n${url}`);
      setCopied(true); setTimeout(() => setCopied(false), 2500);
    } catch { /* closed the share sheet */ }
  }

  async function rsvp(next: RsvpStatus | null) {
    setBusy(true); setErr(null);
    const { data, error } = await getSupabase().rpc('set_event_rsvp', { p_event: e.id, p_status: next });
    setBusy(false);
    if (error) { setErr('Couldn’t save that. Try again.'); return; }
    if (data === 'full') setErr('Sorry, this event just filled up.');
    setTick((t) => t + 1);
    await onChanged();
  }

  return (
    <article id={`event-${e.id}`} className={`rounded-2xl bg-white p-4 shadow-sm transition-shadow ${past ? 'opacity-80' : ''} ${lit ? 'ring-4 ring-sun' : ''}`}>
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-lg font-black leading-tight">{e.title}</h3>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {e.is_full && <span className="rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-white">FULL</span>}
          <span className="rounded-full bg-frost px-2.5 py-1 text-[11px] font-extrabold text-glacier">{invitedText(e)}</span>
        </div>
      </div>
      <Link href={`/c/${encodeURIComponent(e.handle)}`} className="mt-2 inline-flex items-center gap-2">
        {e.avatar_url && /* eslint-disable-next-line @next/next/no-img-element */ <img src={e.avatar_url} alt="" width={26} height={26} referrerPolicy="no-referrer" className="h-[26px] w-[26px] rounded-full object-cover" />}
        <span className="text-[13px] font-bold text-ink/70">Hosted by <span className="font-black text-ink">{e.host_name}</span> <span className="text-glacier">@{e.handle}</span></span>
      </Link>
      {e.info_hidden ? (
        <div className="mt-3 grid gap-1 text-[14px]">
          <p className="flex gap-2"><span aria-hidden="true">🗓️</span><span className="font-extrabold">{dateLabel(e.event_date)}</span></p>
          <p role="status" className="rounded-xl bg-red-50 px-3 py-2 text-[13px] font-extrabold text-red-700">This event is full. The time and location are only shown to people who are going.</p>
        </div>
      ) : (
        <>
          <dl className="mt-3 grid gap-1 text-[14px]">
            <div className="flex gap-2"><dt aria-label="Date and time">🗓️</dt><dd className="font-extrabold">{dateLabel(e.event_date)} · {timeLabel(e.event_time ?? '')}</dd></div>
            <div className="flex gap-2"><dt aria-label="Location">📍</dt><dd className="min-w-0 flex-1"><span className="font-extrabold">{e.location}</span>{' '}
              {e.location && <a href={mapsUrl(e.location)} target="_blank" rel="noopener" className="whitespace-nowrap text-[12.5px] font-extrabold text-glacier underline">Directions</a>}</dd></div>
          </dl>
          <p className="mt-2 whitespace-pre-line text-[14px] leading-snug text-ink/85">{e.details}</p>
        </>
      )}

      <div className="mt-3 rounded-xl bg-cloud p-3">
        <div className="flex items-center gap-2">
          <p className="text-[12.5px] font-extrabold text-ink/80">{e.capacity ? `${e.going} of ${e.capacity} going` : `${e.going} going`} · {e.maybe} maybe{spotsText(e) && !e.is_full ? ` · ${spotsText(e)}` : ''}</p>
          <button type="button" onClick={() => setPeople((v) => !v)} aria-expanded={people} className="ml-auto text-[12.5px] font-extrabold text-glacier underline">
            {people ? 'Hide who’s coming' : 'See who’s coming'}
          </button>
        </div>
        {people && <div className="mt-2"><EventPeople eventId={e.id} refreshKey={tick} /></div>}
        <div className="mt-2 flex gap-1.5" role="group" aria-label="Are you going?">
          {RSVP_CHOICES.map((c) => {
            const closed = c.key === 'going' && Boolean(e.is_full) && e.my_status !== 'going';
            return (
            <button key={c.key} type="button" disabled={busy || closed} onClick={() => rsvp(e.my_status === c.key ? null : c.key)} aria-pressed={e.my_status === c.key}
              className={`flex-1 rounded-full px-2 py-1.5 text-[13px] font-extrabold disabled:opacity-60 ${e.my_status === c.key ? 'bg-ink text-white' : 'bg-white text-ink ring-1 ring-ink/15'}`}>
              {e.my_status === c.key ? '✓ ' : ''}{closed ? 'Full' : c.label}
            </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11.5px] font-semibold text-ink/55">{e.my_status ? 'Tap another to change your answer, or tap yours again to clear it.' : 'Tell the host if you’re coming.'}</p>
        {err && <p role="alert" className="mt-1 text-[12.5px] font-bold text-red-600">{err}</p>}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={share} className="inline-flex items-center gap-1.5 rounded-full bg-sun px-4 py-1.5 text-[13px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" /><path d="M16 6l-4-4-4 4" /><path d="M12 2v13" /></svg>
          Share event
        </button>
        {copied && <span role="status" className="text-[12.5px] font-extrabold text-green-800">Link copied!</span>}
        {e.invite_fans && e.invite_creators ? null : <span className="text-[11.5px] font-semibold text-ink/55">{e.invite_creators ? 'Only creators can open this one.' : 'Only fans can open this one.'}</span>}
      </div>

      {mine && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-black tracking-wide text-ink/50">YOUR EVENT</span>
          <button type="button" onClick={onEdit} className="rounded-full border-2 border-gray-200 px-3.5 py-1 text-[13px] font-extrabold text-ink">Edit</button>
          {asking ? (
            <>
              <span className="text-[13px] font-extrabold text-red-700">Delete this event?</span>
              <button type="button" onClick={() => { void onDelete(); }} className="rounded-full bg-red-600 px-3.5 py-1 text-[13px] font-extrabold text-white">Yes, delete</button>
              <button type="button" onClick={() => setAsking(false)} className="rounded-full border-2 border-gray-200 px-3.5 py-1 text-[13px] font-extrabold text-ink">No</button>
            </>
          ) : (
            <button type="button" onClick={() => setAsking(true)} className="rounded-full border-2 border-red-200 px-3.5 py-1 text-[13px] font-extrabold text-red-700">Delete</button>
          )}
        </div>
      )}
    </article>
  );
}
