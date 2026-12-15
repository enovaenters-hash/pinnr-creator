'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { getSupabase } from '@/lib/supabase';
import { catLabel, cityOf } from '@/lib/fan';
import type { MapPin } from '@/components/Map';

const Map = dynamic(() => import('@/components/Map'), { ssr: false });

/** Same starting view as every other map until there are places to fit. */
const PHOENIX = { center: [33.4484, -112.074] as [number, number], zoom: 10 };

type Vid = {
  id: string; tiktok_id: string; place_name: string | null; category: string | null; address: string | null;
  lat: number | null; lng: number | null; cover_url: string | null; hidden?: boolean | null;
  creators: { tiktok_username: string; display_name: string | null; hidden?: boolean | null } | null;
};
type Row = { created_at: string; reaction?: string | null; videos: Vid | null };
type Place = {
  key: string; name: string; address: string; lat: number; lng: number; cover: string | null; category: string | null;
  last: string; handles: string[]; videos: number; videoIds: string[]; reaction: string | null; tiktok: string;
};

const REACTIONS: Record<string, string> = { worth: 'Worth it', loved: 'Loved it', good: 'Good', meh: 'Meh' };
const FIELDS = 'id, tiktok_id, place_name, category, address, lat, lng, cover_url, hidden, creators(tiktok_username, display_name, hidden)';
const dateOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** One place per address, newest check-in first. */
function groupVisits(rows: Row[]): Place[] {
  const by: Record<string, Place> = {};
  for (const r of rows) {
    const v = r.videos;
    if (!v || v.hidden || v.creators?.hidden || v.lat == null || v.lng == null) continue;
    const addrKey = (v.address ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') || `${v.lat.toFixed(4)},${v.lng.toFixed(4)}`;
    const handle = v.creators?.tiktok_username ?? '';
    let p = by[addrKey];
    if (!p) {
      p = by[addrKey] = {
        key: addrKey, name: v.place_name || v.address || 'Spot', address: v.address ?? '', lat: v.lat, lng: v.lng,
        cover: v.cover_url, category: v.category, last: r.created_at, handles: [], videos: 0, videoIds: [], reaction: null,
        tiktok: handle ? `https://www.tiktok.com/@${encodeURIComponent(handle)}/video/${encodeURIComponent(v.tiktok_id)}` : '',
      };
    }
    p.videos++;
    p.videoIds.push(v.id);
    if (handle && !p.handles.includes(handle)) p.handles.push(handle);
    if (r.created_at > p.last) p.last = r.created_at;
    if (!p.cover && v.cover_url) p.cover = v.cover_url;
    if (r.reaction && !p.reaction) p.reaction = r.reaction;
  }
  return Object.values(by).sort((a, b) => (b.last > a.last ? 1 : -1));
}

/** Following → Visited: every place you have checked in at, on a map and in a list. */
export default function VisitedPlaces({ uid }: { uid: string | null }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<string | null>(null); // place waiting for "Yes, remove"
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!uid) { setRows([]); return; }
    let live = true;
    (async () => {
      const sb = getSupabase();
      const ask = (extra: string) => sb.from('visits').select(`created_at${extra}, videos(${FIELDS})`).eq('user_id', uid).order('created_at', { ascending: false }).limit(500);
      let res = await ask(', reaction');
      if (res.error) res = await ask(''); // older database without the reaction column
      if (!live) return;
      if (res.error) { setFailed(true); setRows([]); return; }
      setRows((res.data ?? []) as unknown as Row[]);
    })();
    return () => { live = false; };
  }, [uid]);

  const places = useMemo(() => groupVisits(rows ?? []), [rows]);
  const pins: MapPin[] = useMemo(() => places.map((p) => ({
    id: p.key, lat: p.lat, lng: p.lng, title: p.name, address: p.address, cover: p.cover, href: p.tiktok || null, color: '#2FA9E0',
    subtitle: `Checked in ${dateOf(p.last)}${p.handles.length ? ` · ${p.handles.map((h) => `@${h}`).join(', ')}` : ''}`,
  })), [places]);

  /** Un-check-in: drop every check-in this person has at the place (your own rows only). */
  async function remove(p: Place) {
    if (!uid) return;
    setBusy(p.key); setErr('');
    const { error } = await getSupabase().from('visits').delete().eq('user_id', uid).in('video_id', p.videoIds);
    setBusy(null);
    if (error) { setErr('Couldn’t remove that check-in. Try again.'); return; }
    const gone = new Set(p.videoIds);
    setRows((rs) => (rs ?? []).filter((r) => !(r.videos && gone.has(r.videos.id))));
    setAsking(null);
  }

  if (rows === null) return <p className="text-sm font-bold text-gray-500">Loading your places…</p>;

  return (
    <section>
      <h2 className="text-xl font-semibold mb-3 flex items-baseline gap-2">Places you’ve visited
        <span className="text-xs font-bold text-gray-500 font-sans">{places.length} place{places.length === 1 ? '' : 's'}</span></h2>
      <div className="rounded-2xl overflow-hidden border border-gray-200 mb-4" style={{ height: 360 }}>
        <Map pins={pins} view={places.length ? null : PHOENIX} />
      </div>
      {failed ? (
        <p className="rounded-xl border-2 border-dashed border-gray-300 text-sm text-gray-600 text-center px-4 py-8">Couldn’t load your places. Try again in a moment.</p>
      ) : places.length === 0 ? (
        <p className="rounded-xl border-2 border-dashed border-gray-300 text-sm text-gray-600 text-center px-4 py-8">
          {uid ? <>No check-ins yet. When you’re at a spot, tap <Link href="/checkin" className="font-extrabold text-glacier underline">Check in</Link> and it will show up here.</> : 'Log in to keep track of the places you’ve checked in at.'}
        </p>
      ) : (
        <>
        {err && <p role="alert" className="text-sm font-bold text-red-600 mb-2">{err}</p>}
        <ul className="grid gap-3">
          {places.map((p) => (
            <li key={p.key} className="flex gap-3 items-center rounded-2xl bg-white border border-gray-200 p-2.5">
              <span className="shrink-0 w-16 h-16 rounded-xl overflow-hidden bg-frost block">
                {p.cover && /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.cover} referrerPolicy="no-referrer" alt="" className="w-full h-full object-cover" loading="lazy" />}
              </span>
              <span className="min-w-0 flex-1">
                <b className="block font-display text-base leading-tight truncate">{p.name}</b>
                <span className="block text-xs font-bold text-gray-500 truncate">
                  {[cityOf(p.address), catLabel(p.category)].filter(Boolean).join(' · ')}
                </span>
                <span className="block text-xs font-bold text-glacier truncate">
                  Checked in {dateOf(p.last)}{p.handles.length ? ` · ${p.handles.map((h) => `@${h}`).join(', ')}` : ''}
                  {p.reaction && REACTIONS[p.reaction] ? ` · ${REACTIONS[p.reaction]}` : ''}
                </span>
              </span>
              <span className="shrink-0 grid gap-1.5 justify-items-stretch text-center">
                <a href={`https://www.google.com/maps/search/${encodeURIComponent(p.address || `${p.lat},${p.lng}`)}`} target="_blank" rel="noopener"
                  className="px-3 py-1.5 rounded-full bg-sun text-ink text-xs font-extrabold">Directions</a>
                {asking === p.key ? (
                  <span className="flex gap-1">
                    <button type="button" disabled={busy === p.key} onClick={() => remove(p)}
                      className="flex-1 px-2.5 py-1.5 rounded-full bg-red-600 text-white text-xs font-extrabold disabled:opacity-60">{busy === p.key ? '…' : 'Yes'}</button>
                    <button type="button" onClick={() => setAsking(null)}
                      className="flex-1 px-2.5 py-1.5 rounded-full border border-gray-300 text-ink text-xs font-extrabold">No</button>
                  </span>
                ) : (
                  <button type="button" onClick={() => { setAsking(p.key); setErr(''); }}
                    className="px-3 py-1.5 rounded-full border border-gray-300 text-gray-700 text-xs font-extrabold">Un-check in</button>
                )}
              </span>
            </li>
          ))}
        </ul>
        </>
      )}
    </section>
  );
}
