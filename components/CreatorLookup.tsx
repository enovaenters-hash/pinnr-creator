'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { categoryColor } from '@/lib/types';
import type { MapPin } from '@/components/Map';
import type { LookupSpot } from '@/app/api/lookup/route';
import SiteNav from '@/components/SiteNav';
import BottomNav from '@/components/BottomNav';
import { inputClass } from '@/components/AuthCard';

const PinMap = dynamic(() => import('@/components/Map'), { ssr: false });

type Spot = LookupSpot & { tried?: boolean };
interface Found { handle: string; name: string | null; avatar: string | null; checked: number }

/** "@name", "name" or a tiktok.com/@name link -> "name" */
function parseHandle(raw: string): string {
  const m = raw.trim().match(/tiktok\.com\/@([A-Za-z0-9._]+)/i);
  return (m ? m[1] : raw.trim().replace(/^@/, '').split(/[\s,]+/)[0] ?? '').toLowerCase();
}

const directionsTo = (s: LookupSpot) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(s.address || `${s.lat},${s.lng}`)}`;

/**
 * Map a creator (Search tab): a fan types any TikTok @tag and gets a map of the spots in that creator's recent videos.
 * It is one-time: the result lives only in this page's memory (no database, no storage, no URL), so refreshing or
 * leaving clears it.
 */
export default function CreatorLookup() {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [focus, setFocus] = useState<string | null>(null);

  async function post<T>(payload: unknown): Promise<T> {
    const res = await fetch('/api/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const j = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(j.error ?? 'Something went wrong. Try again.');
    return j;
  }

  async function run(e: React.FormEvent) {
    e.preventDefault();
    const handle = parseHandle(input);
    if (!/^[a-z0-9._]{2,40}$/.test(handle)) { setError('Enter a TikTok @username, like @robbyspov1.'); return; }
    setBusy(true); setError(''); setFound(null); setSpots([]); setFocus(null);
    setStatus(`Finding @${handle}'s spots…`);
    try {
      const r = await post<{ handle: string; checked: number; displayName: string | null; avatar: string | null; spots: LookupSpot[] }>({ action: 'find', handle });
      setFound({ handle: r.handle, name: r.displayName, avatar: r.avatar, checked: r.checked });
      let list: Spot[] = r.spots;
      setSpots(list);
      if (!list.length) { setStatus(''); setBusy(false); return; }
      // Place addresses that came without coordinates, a few at a time. Results show up as they land.
      for (let round = 0; round < 8; round++) {
        const pending = list.filter((s) => s.lat === null && s.address && !s.tried);
        if (!pending.length) break;
        setStatus(`Placing ${pending.length} more address${pending.length === 1 ? '' : 'es'} on the map…`);
        const batch = pending.slice(0, 10);
        const g = await post<{ results: { key: string; lat: number | null; lng: number | null }[] }>({
          action: 'geocode', items: batch.map((s) => ({ key: s.id, address: s.address, place_name: s.place_name })),
        });
        const byKey: Record<string, { lat: number | null; lng: number | null }> = {};
        g.results.forEach((x) => { byKey[x.key] = x; });
        list = list.map((s) => {
          if (!batch.some((b) => b.id === s.id)) return s;
          const hit = byKey[s.id];
          return { ...s, lat: hit?.lat ?? null, lng: hit?.lng ?? null, tried: true };
        });
        setSpots(list);
      }
      setStatus('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      setStatus('');
    }
    setBusy(false);
  }

  function reset() { setFound(null); setSpots([]); setFocus(null); setError(''); setInput(''); setStatus(''); }

  const mapped = useMemo(() => spots.filter((s) => s.lat !== null && s.lng !== null), [spots]);
  const pins = useMemo<MapPin[]>(() => mapped.map((s) => ({
    id: s.id, lat: s.lat!, lng: s.lng!, title: s.place_name || 'Spot', subtitle: s.address, address: s.address,
    cover: s.cover_url, href: s.video_url, color: categoryColor(s.category),
  })), [mapped]);

  function show(id: string) {
    setFocus(id);
    document.getElementById('lookup-map')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <>
      <SiteNav compact />
      <main className="flex-1 bg-cloud text-ink">
        <div className="max-w-5xl mx-auto px-4 pb-28">
          <header className="pt-5 pb-3">
            <p className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-glacier">One-time search</p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold leading-tight">Map a creator</h1>
            <p className="mt-1 text-sm font-bold text-gray-600">
              Type any TikTok creator&apos;s @tag and we&apos;ll map the spots in their recent videos.
            </p>
          </header>

          <form onSubmit={run} className="flex gap-2">
            <input className={`${inputClass} flex-1`} value={input} onChange={(e) => setInput(e.target.value)} disabled={busy}
              placeholder="@creator or tiktok.com/@creator" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="TikTok @username" />
            <button className="btn-sun px-5 py-2 text-sm disabled:opacity-50" disabled={busy || !input.trim()}>{busy ? 'Working…' : 'Map it'}</button>
          </form>

          <p className="mt-2 rounded-xl bg-frost px-3 py-2 text-xs font-bold text-glacier">
            This map isn&apos;t saved. If you leave or refresh this page, it&apos;s gone. Nothing you search is stored.
          </p>

          {error && <p role="alert" className="mt-3 text-sm font-bold text-red-700">{error}</p>}
          {status && <p role="status" className="mt-3 text-sm font-bold text-gray-600">{status}</p>}

          {found && (
            <>
              <section className="mt-5 flex items-center gap-3">
                <div className="relative w-12 h-12 rounded-full bg-frost text-glacier font-display text-xl font-semibold flex items-center justify-center shrink-0 overflow-hidden border-[3px] border-white shadow">
                  {found.handle.charAt(0).toUpperCase()}
                  {found.avatar && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={found.avatar} referrerPolicy="no-referrer" alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      className="absolute inset-0 w-full h-full object-cover" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-xl font-semibold truncate">@{found.handle}</h2>
                  <p className="text-xs font-bold text-gray-500">
                    {spots.length} spot{spots.length === 1 ? '' : 's'} in their last {found.checked} videos{!busy && mapped.length < spots.length ? ` · ${mapped.length} placed on the map` : ''}
                  </p>
                </div>
                <a href={`https://www.tiktok.com/@${encodeURIComponent(found.handle)}`} target="_blank" rel="noopener" className="btn-ghost px-3 py-1.5 text-xs">▶ TikTok</a>
                <button type="button" onClick={reset} className="btn-ghost px-3 py-1.5 text-xs">Clear</button>
              </section>

              {spots.length === 0 && !busy && (
                <p className="mt-4 card p-4 text-sm font-bold text-gray-600">
                  We didn&apos;t find any spots in @{found.handle}&apos;s recent videos. We look for a TikTok location tag or an address in the caption.
                </p>
              )}

              {mapped.length > 0 && (
                <section id="lookup-map" aria-label={`@${found.handle}'s map`} className="mt-3 scroll-mt-4">
                  <div className="h-[55vh] min-h-[300px] rounded-2xl overflow-hidden shadow-[0_6px_20px_rgba(19,41,58,.1)] bg-frost">
                    <PinMap pins={pins} focusId={focus} />
                  </div>
                </section>
              )}

              {spots.length > 0 && (
                <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {spots.map((s) => (
                    <li key={s.id} className="card p-2 flex items-center gap-3 min-w-0">
                      <button onClick={() => s.lat !== null && show(s.id)} className="relative w-14 h-16 shrink-0 rounded-lg overflow-hidden bg-frost" aria-label={`Show ${s.place_name || 'spot'} on the map`}>
                        {s.cover_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={s.cover_url} referrerPolicy="no-referrer" alt="" className="absolute inset-0 w-full h-full object-cover"
                            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                        )}
                      </button>
                      <button onClick={() => s.lat !== null && show(s.id)} className="min-w-0 flex-1 text-left">
                        <span className="block font-bold truncate">{s.place_name || 'Spot'}</span>
                        <span className="block text-xs text-gray-500 truncate">{s.address}{s.lat === null && !busy ? ' · not on the map' : ''}</span>
                      </button>
                      <div className="flex flex-col gap-1 shrink-0">
                        <a href={s.video_url} target="_blank" rel="noopener" className="btn-ghost px-2.5 py-0.5 text-[11px] text-center">▶ Watch</a>
                        <a href={directionsTo(s)} target="_blank" rel="noopener" className="btn-sun px-2.5 py-0.5 text-[11px] text-center">Directions</a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {!busy && spots.length > 0 && (
                <p className="mt-5 text-center text-sm font-bold text-gray-600">
                  Want to keep spots? <Link href="/signup" className="text-glacier underline">Make a free POVGo account</Link>, then save places to My Spots.
                </p>
              )}
            </>
          )}
        </div>
      </main>
      <BottomNav active="search" />
    </>
  );
}
