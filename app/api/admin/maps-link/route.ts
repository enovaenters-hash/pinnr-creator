import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { isGoogleMapsHost, parseMapsUrl } from '@/lib/mapsLink';
import { geocode } from '@/lib/geocode';

/**
 * Admin only. POST { url } with a Google Maps link (full or maps.app.goo.gl short link)
 * -> { name, lat, lng, address }. Short links are followed (Google hosts only), then the place's
 * name and pin are read from the URL. The street address comes from OpenStreetMap.
 */
export async function POST(request: Request) {
  const auth = await getRequestUser(request);
  if (!auth) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const { data: admin } = await auth.supabase.from('admins').select('user_id').eq('user_id', auth.user.id).maybeSingle();
  if (!admin) return NextResponse.json({ error: 'Admins only.' }, { status: 403 });

  const { url: raw } = (await request.json().catch(() => ({}))) as { url?: string };
  const found = (raw ?? '').match(/https?:\/\/\S+/);
  if (!found) return NextResponse.json({ error: 'Paste a Google Maps link (it starts with https://).' }, { status: 400 });
  let url = found[0];

  // Follow short links, staying on Google's own hosts.
  for (let hop = 0; hop < 6; hop++) {
    let u: URL;
    try { u = new URL(url); } catch { return NextResponse.json({ error: 'That link doesn’t look right.' }, { status: 400 }); }
    if (u.protocol !== 'https:' || !isGoogleMapsHost(u.hostname)) {
      return NextResponse.json({ error: 'That isn’t a Google Maps link.' }, { status: 400 });
    }
    if (/\/maps/.test(u.pathname) && !/goo\.gl$|g\.co$/.test(u.hostname)) break;
    try {
      const res = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (POVGo admin link reader)' }, cache: 'no-store' });
      const next = res.headers.get('location');
      if (!next) break;
      url = new URL(next, u).href;
    } catch {
      return NextResponse.json({ error: 'Couldn’t open that link. Try the full Google Maps address instead.' }, { status: 502 });
    }
  }

  const place = parseMapsUrl(url);
  let { lat, lng } = place;
  let address: string | null = null;
  if ((lat === null || lng === null) && place.query) {
    const g = await geocode(place.query);
    if (g) { lat = g.lat; lng = g.lng; address = g.displayName; }
  }
  if (lat === null || lng === null) {
    return NextResponse.json({ error: 'Couldn’t find a location in that link. In Google Maps, open the place itself, tap Share, and copy that link.' }, { status: 422 });
  }
  if (!address) {
    try {
      const r = new URL('https://nominatim.openstreetmap.org/reverse');
      r.searchParams.set('format', 'json'); r.searchParams.set('lat', String(lat)); r.searchParams.set('lon', String(lng)); r.searchParams.set('zoom', '18');
      const res = await fetch(r, { headers: { 'User-Agent': 'POVGo/0.3 (creator maps)' }, cache: 'no-store' });
      if (res.ok) {
        const j = (await res.json()) as { address?: Record<string, string>; display_name?: string };
        const a = j.address ?? {};
        const street = [a.house_number, a.road].filter(Boolean).join(' ');
        const city = a.city || a.town || a.village || a.suburb || '';
        address = [street, city, a.state].filter(Boolean).join(', ') || j.display_name || null;
      }
    } catch { /* address is optional */ }
  }
  return NextResponse.json({ name: place.name, lat, lng, address, url: found[0] });
}
