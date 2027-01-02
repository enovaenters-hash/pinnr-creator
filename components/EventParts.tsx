'use client';

import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { inputClass } from '@/components/AuthCard';
import { checkDraft, type EventDraft } from '@/lib/events';

const area = 'w-full px-4 py-2.5 border-2 border-gray-200 rounded-2xl text-sm text-ink bg-white focus:outline-none focus:border-ice focus:ring-4 focus:ring-frost';
const label = 'block text-xs font-bold text-gray-600 mb-1';

/**
 * The create / edit form. Every field is required. `onSave` returns an error sentence to show, or null when it saved.
 * `allowPast` is on for editing (an old event can still be fixed) and off for a new one.
 */
export function EventForm({ initial, submitLabel, allowPast, onSave, onCancel }: {
  initial: EventDraft; submitLabel: string; allowPast: boolean;
  onSave: (d: EventDraft) => Promise<string | null>; onCancel: () => void;
}) {
  const [d, setD] = useState<EventDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => setD((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const bad = checkDraft(d, { allowPast });
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr(null);
    const problem = await onSave(d);
    setBusy(false);
    if (problem) setErr(problem);
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm" noValidate>
      <div>
        <label className={label} htmlFor="ev-title">Event name *</label>
        <input id="ev-title" className={inputClass} value={d.title} maxLength={100} onChange={(e) => set('title', e.target.value)} placeholder="Taco crawl meetup" required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="ev-date">Date *</label>
          <input id="ev-date" type="date" className={inputClass} value={d.date} onChange={(e) => set('date', e.target.value)} required />
        </div>
        <div>
          <label className={label} htmlFor="ev-time">Time *</label>
          <input id="ev-time" type="time" className={inputClass} value={d.time} onChange={(e) => set('time', e.target.value)} required />
        </div>
      </div>
      <div>
        <label className={label} htmlFor="ev-loc">Location *</label>
        <input id="ev-loc" className={inputClass} value={d.location} maxLength={200} onChange={(e) => set('location', e.target.value)} placeholder="Place name and address" required />
      </div>
      <div>
        <label className={label} htmlFor="ev-details">Details *</label>
        <textarea id="ev-details" className={area} rows={4} value={d.details} maxLength={2000} onChange={(e) => set('details', e.target.value)} placeholder="What’s happening, what to bring, parking, cost…" required />
      </div>
      <fieldset>
        <legend className={label}>Who’s invited? * (pick at least one)</legend>
        <div className="flex gap-2">
          {([['fans', 'Fans'], ['creators', 'Creators']] as const).map(([k, text]) => (
            <label key={k} className={`flex-1 cursor-pointer rounded-full border-2 px-4 py-2 text-center text-sm font-extrabold ${d[k] ? 'border-ink bg-ink text-white' : 'border-gray-200 bg-white text-ink'}`}>
              <input type="checkbox" className="sr-only" checked={d[k]} onChange={(e) => set(k, e.target.checked)} />
              {d[k] ? '✓ ' : ''}{text}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className={label} htmlFor="ev-limit">Attendance limit (optional)</label>
        <input id="ev-limit" type="number" inputMode="numeric" min={1} max={100000} step={1} className={inputClass} value={d.limit} onChange={(e) => set('limit', e.target.value)} placeholder="Leave blank for no limit" />
        <p className="mt-1 text-[11.5px] font-semibold text-ink/55">When this many people say Going, the event shows as full. People who aren’t going then only see the name and date.</p>
      </div>
      {err && <p role="alert" className="text-sm font-bold text-red-600">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="btn-sun flex-1 py-2.5 text-sm disabled:opacity-60">{busy ? 'Saving…' : submitLabel}</button>
        <button type="button" onClick={onCancel} className="rounded-full border-2 border-gray-200 px-5 py-2.5 text-sm font-extrabold text-ink">Cancel</button>
      </div>
    </form>
  );
}

type Person = { name: string; handle: string | null; avatar_url: string | null; status: 'going' | 'maybe'; is_me: boolean };

/** Who said going or maybe (names as people set them; anyone who can see the event can see this). */
export function EventPeople({ eventId, refreshKey }: { eventId: string; refreshKey: number }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  useEffect(() => {
    let live = true;
    getSupabase().rpc('event_people', { p_event: eventId }).then(({ data }) => { if (live) setPeople((data ?? []) as Person[]); });
    return () => { live = false; };
  }, [eventId, refreshKey]);
  if (people === null) return <p className="text-xs font-bold text-gray-500">Loading…</p>;
  if (people.length === 0) return <p className="text-xs font-bold text-gray-500">Nobody has said yet. Be the first!</p>;
  const group = (s: 'going' | 'maybe', title: string) => {
    const list = people.filter((p) => p.status === s);
    if (!list.length) return null;
    return (
      <div>
        <p className="text-[11px] font-black tracking-wide text-ink/50">{title.toUpperCase()} · {list.length}</p>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {list.map((p, i) => (
            <li key={`${s}${i}`} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-extrabold ${p.is_me ? 'bg-sun/50 text-ink' : 'bg-frost text-ink'}`}>
              {p.avatar_url && /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.avatar_url} alt="" width={16} height={16} referrerPolicy="no-referrer" className="h-4 w-4 rounded-full object-cover" />}
              {p.name}{p.is_me ? ' (you)' : ''}
            </li>
          ))}
        </ul>
      </div>
    );
  };
  return <div className="grid gap-2">{group('going', 'Going')}{group('maybe', 'Maybe')}</div>;
}
