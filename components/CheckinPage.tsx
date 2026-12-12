'use client';

import 'leaflet/dist/leaflet.css';
import type * as Leaflet from 'leaflet';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import SiteNav from '@/components/SiteNav';
import BottomNav from '@/components/BottomNav';
import { pinSvg, SUN } from '@/lib/brand';

const HERE_M = 150; // how close counts as "you're here"
const NEAR_DEG = 0.015; // ~1.6 km box of nearby spots
const DASH = '/achievements/dash-hyped.webp';
const REACTIONS: [string, string][] = [['worth', '🔥 Worth it'], ['loved', '😋 Loved it'], ['good', '👍 Good'], ['meh', '😐 Meh']];

type V = {
  id: string; tiktok_id: string; place_name: string | null; address: string | null; lat: number; lng: number;
  cover_url: string | null; posted_at: string | null; creator_id: string;
  creators: { tiktok_username: string; display_name: string | null; avatar_url: string | null; hidden?: boolean } | null;
};
type Place = { key: string; name: string; address: string | null; lat: number; lng: number; videos: V[]; m: number };

function meters(a: [number, number], b: [number, number]) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const norm = (s: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const dist = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m away` : `${(m / 1609).toFixed(1)} mi away`);

/** Group nearby videos into places: same address, or within 40 m of each other. */
function toPlaces(vs: V[], me: [number, number]): Place[] {
  const out: Place[] = [];
  for (const v of vs) {
    const a = norm(v.address);
    const p = out.find((x) => (a && norm(x.address) === a) || meters([x.lat, x.lng], [v.lat, v.lng]) < 40);
    if (p) p.videos.push(v);
    else out.push({ key: v.id, name: v.place_name || v.address || 'Spot', address: v.address, lat: v.lat, lng: v.lng, videos: [v], m: 0 });
  }
  out.forEach((p) => { p.m = meters(me, [p.lat, p.lng]); });
  return out.sort((x, y) => x.m - y.m);
}

/**
 * Check in (bottom nav tab): finds where you are, shows the POVGo spot you're at on a map, and lists the creators
 * who've posted there with their video (creators you follow first). Tap Credit to tell that creator you came because
 * of their POV, then say how it was. Credit only works at the spot (checked again by the server, 200 m).
 */
export default function CheckinPage() {
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  const [me, setMe] = useState<[number, number] | null>(null);
  const [acc, setAcc] = useState(0);
  const [locErr, setLocErr] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [follows, setFollows] = useState<Set<string>>(new Set());
  const [credited, setCredited] = useState<Record<string, string | null>>({}); // video id -> reaction
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) return;
    getSupabase().auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
  }, []);

  const load = useCallback(async (pos: [number, number]) => {
    const sb = getSupabase();
    const { data: s } = await sb.auth.getSession();
    const uid = s.session?.user.id;
    const [vids, fol] = await Promise.all([
      sb.from('videos').select('id, tiktok_id, place_name, address, lat, lng, cover_url, posted_at, creator_id, creators(tiktok_username, display_name, avatar_url, hidden)')
        .gte('lat', pos[0] - NEAR_DEG).lte('lat', pos[0] + NEAR_DEG).gte('lng', pos[1] - NEAR_DEG).lte('lng', pos[1] + NEAR_DEG)
        .not('lat', 'is', null).order('posted_at', { ascending: false }).limit(400),
      uid ? sb.from('follows').select('creator_id').eq('user_id', uid) : Promise.resolve({ data: [] }),
    ]);
    const vs = ((vids.data ?? []) as unknown as V[]).filter((v) => v.creators && !v.creators.hidden);
    const ps = toPlaces(vs, pos);
    setPlaces(ps);
    setFollows(new Set(((fol.data ?? []) as { creator_id: string }[]).map((f) => f.creator_id)));
    setSel((cur) => cur ?? ps[0]?.key ?? null);
    if (uid && vs.length) {
      const { data: mine } = await sb.from('visits').select('video_id, reaction').eq('user_id', uid).in('video_id', vs.map((v) => v.id));
      const c: Record<string, string | null> = {};
      ((mine ?? []) as { video_id: string; reaction: string | null }[]).forEach((r) => { c[r.video_id] = r.reaction; });
      setCredited(c);
    }
  }, []);

  const findMe = useCallback(() => {
    if (!('geolocation' in navigator)) { setLocErr('This browser can’t share your location.'); return; }
    setFinding(true); setLocErr(null);
    navigator.geolocation.getCurrentPosition((p) => {
      const pos: [number, number] = [p.coords.latitude, p.coords.longitude];
      setMe(pos); setAcc(Math.min(p.coords.accuracy || 0, 100)); setFinding(false);
      load(pos);
    }, (err) => {
      setFinding(false);
      setLocErr(err.code === 1 ? 'Location is off for POVGo. Turn it on in your browser settings to check in.' : 'Couldn’t find your location. Try again.');
    }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  }, [load]);

  // Already allowed? Find them right away.
  useEffect(() => {
    if (!signedIn) return;
    try {
      navigator.permissions?.query({ name: 'geolocation' as PermissionName }).then((r) => { if (r.state === 'granted') findMe(); }, () => {});
    } catch { /* older browsers */ }
  }, [signedIn, findMe]);

  const place = useMemo(() => places?.find((p) => p.key === sel) ?? null, [places, sel]);
  const here = place ? place.m <= HERE_M + acc : false;

  // The map: you, nearby spots, the selected spot in yellow.
  useEffect(() => {
    if (!me || !mapEl.current) return;
    let alive = true;
    (async () => {
      const L = (await import('leaflet')).default;
      if (!alive || !mapEl.current) return;
      if (!map.current) {
        map.current = L.map(mapEl.current, { zoomControl: false, attributionControl: true }).setView(me, 17);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
      }
      const g = layer.current!;
      g.clearLayers();
      L.circle(me, { radius: HERE_M, color: '#2FA9E0', weight: 1, opacity: 0.4, fillColor: '#2FA9E0', fillOpacity: 0.08, interactive: false }).addTo(g);
      L.marker(me, { icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="ck-me"><span></span></div>' }), zIndexOffset: 2000, interactive: false }).addTo(g);
      (places ?? []).slice(0, 40).forEach((p) => {
        const on = p.key === sel;
        const size = on ? 38 : 28;
        L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: '', iconSize: [size, size], iconAnchor: [size / 2, size - 1], html: pinSvg(size, on ? SUN : undefined) }),
          zIndexOffset: on ? 1000 : 0, title: p.name,
        }).on('click', () => { setSel(p.key); setNote(null); }).addTo(g);
      });
      const target = place && place.m < 1500 ? L.latLngBounds([me, [place.lat, place.lng]]) : null;
      if (target && place!.m > 60) map.current.fitBounds(target.pad(0.4), { maxZoom: 18 });
      else map.current.setView(me, 17);
    })();
    return () => { alive = false; };
  }, [me, places, sel, place]);
  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  async function credit(v: V) {
    if (!me) return;
    setBusy(v.id); setNote(null);
    const { data, error } = await getSupabase().rpc('credit_visit', { p_video: v.id, p_lat: me[0], p_lng: me[1] });
    setBusy(null);
    const r = ((data ?? []) as { ok: boolean; message: string | null; handle: string | null }[])[0];
    if (error || !r?.ok) { setNote({ text: r?.message || 'Couldn’t check you in. Try again.', ok: false }); return; }
    setCredited((c) => ({ ...c, [v.id]: null }));
    setNote({ text: `Checked in! @${r.handle} will see a fan came because of their POV.`, ok: true });
    window.dispatchEvent(new Event('povgo:rewards-check'));
    window.dispatchEvent(new Event('povgo:achievements-check'));
  }
  async function react(v: V, reaction: string) {
    setCredited((c) => ({ ...c, [v.id]: reaction }));
    await getSupabase().rpc('react_visit', { p_video: v.id, p_reaction: reaction });
  }

  // One row per creator at this place (their newest video here), people you follow first.
  const rows = useMemo(() => {
    if (!place) return { followed: [] as V[], others: [] as V[] };
    const by = new Map<string, V>();
    for (const v of place.videos) if (!by.has(v.creator_id)) by.set(v.creator_id, v);
    const all = [...by.values()];
    return { followed: all.filter((v) => follows.has(v.creator_id)), others: all.filter((v) => !follows.has(v.creator_id)) };
  }, [place, follows]);

  const row = (v: V) => {
    const c = v.creators!;
    const done = v.id in credited;
    return (
      <li key={v.id} className="flex items-center gap-3 border-b border-ink/5 py-3 last:border-0">
        <Link href={`/?focus=${v.id}`} aria-label={`Watch @${c.tiktok_username}'s video`} className="relative h-[72px] w-[54px] shrink-0 overflow-hidden rounded-xl bg-ink">
          {v.cover_url && <img src={v.cover_url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}
          <span aria-hidden="true" className="absolute inset-0 grid place-items-center"><span className="grid h-7 w-7 place-items-center rounded-full bg-sun text-[11px] text-ink shadow">▶</span></span>
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {c.avatar_url && <img src={c.avatar_url} alt="" width={22} height={22} referrerPolicy="no-referrer" className="h-[22px] w-[22px] rounded-full object-cover" />}
            <Link href={`/c/${encodeURIComponent(c.tiktok_username)}`} className="truncate text-[14.5px] font-black text-ink">@{c.tiktok_username}</Link>
          </div>
          {follows.has(v.creator_id) && <span className="mt-0.5 inline-block rounded-full bg-frost px-2 py-0.5 text-[10.5px] font-extrabold text-glacier">You follow</span>}
          {done && (
            <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label="How was it?">
              {REACTIONS.map(([k, label]) => (
                <button key={k} type="button" onClick={() => react(v, k)} aria-pressed={credited[v.id] === k}
                  className={`rounded-full px-2 py-0.5 text-[11.5px] font-extrabold ${credited[v.id] === k ? 'bg-sun text-ink' : 'bg-cloud text-ink/70 ring-1 ring-ink/10'}`}>{label}</button>
              ))}
            </div>
          )}
        </div>
        {done ? (
          <span className="shrink-0 rounded-full bg-green-100 px-3 py-1.5 text-[12px] font-extrabold text-green-800">Credited ✓</span>
        ) : (
          <button type="button" onClick={() => credit(v)} disabled={!here || busy === v.id}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-extrabold ${here ? 'bg-sun text-ink shadow-[0_2px_0_#E0B41C]' : 'bg-gray-100 text-gray-400'}`}>
            {busy === v.id ? '…' : 'Credit'}
          </button>
        )}
      </li>
    );
  };

  return (
    <>
      <SiteNav compact />
      <main className="flex-1 bg-cloud text-ink">
        <style>{`.ck-me{position:relative;width:22px;height:22px}.ck-me span{position:absolute;inset:3px;border-radius:50%;background:#2FA9E0;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);box-sizing:border-box}.ck-me::before{content:'';position:absolute;inset:0;border-radius:50%;background:rgba(47,169,224,.45);animation:ck-p 2s ease-out infinite}@keyframes ck-p{0%{transform:scale(.6);opacity:.9}100%{transform:scale(2.4);opacity:0}}@media (prefers-reduced-motion: reduce){.ck-me::before{animation:none}}`}</style>
        <div className="mx-auto max-w-lg px-4 pt-5 pb-28 space-y-4">
          <header>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold">Check in</h1>
            <p className="text-sm text-gray-500">At a spot? Tell the creator who brought you here.</p>
          </header>

          {signedIn === false && (
            <p className="rounded-2xl bg-white p-4 text-sm font-bold shadow-sm"><Link href="/login?next=/checkin" className="text-glacier">Sign in</Link> to check in and credit creators.</p>
          )}

          {signedIn && !me && (
            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="flex items-center gap-3">
                <img src={DASH} alt="Dash" width={52} height={52} className="h-[52px] w-[52px] rounded-full bg-frost object-cover" />
                <p className="text-[14px] font-bold leading-snug">I&apos;ll find the spot you&apos;re at and the creators who&apos;ve been here. Your location stays on your phone.</p>
              </div>
              <button type="button" onClick={findMe} disabled={finding} className="mt-3 w-full rounded-full bg-sun py-2.5 text-[15px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">
                {finding ? 'Finding you…' : 'Find where I am'}
              </button>
              {locErr && <p role="status" className="mt-2 text-sm font-bold text-red-600">{locErr}</p>}
            </div>
          )}

          {me && (
            <>
              <div ref={mapEl} className="h-[240px] overflow-hidden rounded-2xl bg-frost shadow-sm" aria-label="Map of spots near you" />
              {places === null && <p className="text-sm text-gray-500">Looking for spots…</p>}
              {places && places.length === 0 && (
                <div className="rounded-2xl bg-white p-4 text-sm font-bold shadow-sm">No POVGo spots near you yet. <Link href="/" className="text-glacier">Explore the map</Link></div>
              )}
              {place && (
                <section className="rounded-2xl bg-white p-4 shadow-sm">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-black tracking-wide text-ink/50">{here ? 'YOU’RE AT' : 'NEAREST SPOT'}</p>
                      <h2 className="text-lg font-black leading-tight">{place.name}</h2>
                      {place.address && <p className="truncate text-xs text-gray-500">{place.address}</p>}
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${here ? 'bg-green-100 text-green-800' : 'bg-frost text-glacier'}`}>{here ? 'You’re here' : dist(place.m)}</span>
                  </div>
                  {!here && <p className="mt-2 rounded-xl bg-cloud px-3 py-2 text-[12.5px] font-bold text-ink/70">Get within about {HERE_M} m to check in. Tap another pin if you&apos;re somewhere else.</p>}
                  {note && <p role="status" className={`mt-2 rounded-xl px-3 py-2 text-[13px] font-extrabold ${note.ok ? 'bg-sun/40 text-ink' : 'bg-red-50 text-red-700'}`}>{note.text}</p>}
                  {rows.followed.length > 0 && (
                    <>
                      <p className="mt-3 text-[11px] font-black tracking-wide text-ink/50">CREATORS YOU FOLLOW WHO&apos;VE BEEN HERE</p>
                      <ul>{rows.followed.map(row)}</ul>
                    </>
                  )}
                  {rows.others.length > 0 && (
                    <>
                      <p className="mt-3 text-[11px] font-black tracking-wide text-ink/50">{rows.followed.length ? 'OTHER CREATORS' : 'CREATORS WHO’VE BEEN HERE'}</p>
                      <ul>{rows.others.map(row)}</ul>
                    </>
                  )}
                  <p className="mt-2 text-[11.5px] font-semibold text-ink/50">Credit the creator whose POV brought you here. They see a count, never your name.</p>
                </section>
              )}
              {places && places.length > 1 && (
                <section className="rounded-2xl bg-white p-4 shadow-sm">
                  <p className="text-[11px] font-black tracking-wide text-ink/50">OTHER SPOTS NEARBY</p>
                  <ul>
                    {places.filter((p) => p.key !== sel).slice(0, 6).map((p) => (
                      <li key={p.key}>
                        <button type="button" onClick={() => { setSel(p.key); setNote(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                          className="flex w-full items-center gap-2 border-b border-ink/5 py-2.5 text-left last:border-0">
                          <span className="min-w-0 flex-1 truncate text-[14px] font-extrabold">{p.name}</span>
                          <span className="shrink-0 text-xs font-bold text-gray-500">{p.m <= HERE_M + acc ? 'Here' : dist(p.m)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <button type="button" onClick={findMe} className="w-full text-center text-sm font-extrabold text-glacier">{finding ? 'Updating…' : 'Update my location'}</button>
            </>
          )}
        </div>
      </main>
      <BottomNav active="checkin" />
    </>
  );
}
