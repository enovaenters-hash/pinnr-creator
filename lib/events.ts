// Events: shared types and helpers (supabase/events.sql).
import { shareUrl } from '@/lib/brand';

export type RsvpStatus = 'going' | 'maybe' | 'no';

/** One row of event_board(): an event the signed-in person can see, with its host and the going / maybe counts. */
export interface EventRow {
  id: string; creator_id: string; handle: string; host_name: string; avatar_url: string | null;
  title: string; event_date: string; event_time: string; location: string; details: string;
  invite_fans: boolean; invite_creators: boolean; going: number; maybe: number; my_status: RsvpStatus | null; created_at: string;
}

/** What the create / edit form holds (all required). */
export interface EventDraft {
  title: string; date: string; time: string; location: string; details: string; fans: boolean; creators: boolean;
}
export const BLANK_EVENT: EventDraft = { title: '', date: '', time: '', location: '', details: '', fans: true, creators: false };

export const RSVP_CHOICES: { key: RsvpStatus; label: string }[] = [
  { key: 'going', label: 'Going' }, { key: 'maybe', label: 'Maybe' }, { key: 'no', label: 'Can’t go' },
];

const two = (n: number) => String(n).padStart(2, '0');
/** Today on this device, as YYYY-MM-DD. */
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

/** "Sat, Jan 10, 2027" from "2027-01-10". The date is the event's own, so no time zone shifts it. */
export function dateLabel(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  if (!y || !m || !day) return d;
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}
/** "6:30 PM" from "18:30:00". */
export function timeLabel(t: string): string {
  const [h, m] = t.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return t;
  return `${h % 12 || 12}:${two(m)} ${h >= 12 ? 'PM' : 'AM'}`;
}
export const isPast = (e: { event_date: string }) => e.event_date < todayStr();

export const invitedText = (e: { invite_fans: boolean; invite_creators: boolean }) =>
  e.invite_fans && e.invite_creators ? 'Fans and creators' : e.invite_creators ? 'Creators only' : 'Fans only';

/** An error sentence, or null when the draft is ready to save. */
export function checkDraft(d: EventDraft, opts: { allowPast: boolean }): string | null {
  if (!d.title.trim()) return 'Give the event a name.';
  if (!d.date) return 'Pick the date.';
  if (!opts.allowPast && d.date < todayStr()) return 'The date can’t be in the past.';
  if (!d.time) return 'Pick the time.';
  if (!d.location.trim()) return 'Add the location.';
  if (!d.details.trim()) return 'Add the details.';
  if (!d.fans && !d.creators) return 'Choose who is invited: fans, creators, or both.';
  return null;
}
/** Database columns for a draft. */
export const draftToRow = (d: EventDraft) => ({
  title: d.title.trim().slice(0, 100), event_date: d.date, event_time: d.time,
  location: d.location.trim().slice(0, 200), details: d.details.trim().slice(0, 2000),
  invite_fans: d.fans, invite_creators: d.creators,
});
export const rowToDraft = (e: { title: string; event_date: string; event_time: string; location: string; details: string; invite_fans: boolean; invite_creators: boolean }): EventDraft => ({
  title: e.title, date: e.event_date, time: e.event_time.slice(0, 5), location: e.location, details: e.details, fans: e.invite_fans, creators: e.invite_creators,
});
export const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

/** Link that opens Check in → Events on this event (people need to be signed in and invited to see it). */
export const eventLink = (id: string) => shareUrl(`/checkin?tab=events&event=${encodeURIComponent(id)}`);
/** The words that go with the link when sharing. */
export const eventShareText = (e: { title: string; event_date: string; event_time: string; location: string; handle: string }) =>
  `${e.title}\n${dateLabel(e.event_date)} at ${timeLabel(e.event_time)}\n${e.location}\nHosted by @${e.handle} on POVGo`;
