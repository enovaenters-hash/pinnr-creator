import { NextResponse } from 'next/server';
import { fetchLatestVideos } from '@/lib/tiktok';
import { extractLocation, geocodeCandidates, guessCategory } from '@/lib/location';
import { geocode, sleep } from '@/lib/geocode';
import { allow, clientKey } from '@/lib/rateLimit';

export const maxDuration = 60;
const LOOKUPS_PER_CALL = 10; // Nominatim allows ~1 request/second
const HOUR = 3_600_000;

export interface LookupSpot {
  id: string; caption: string; cover_url: string | null; video_url: string; posted_at: string | null;
  place_name: string | null; address: string | null; lat: number | null; lng: number | null; category: string | null;
}

/**
 * One-time creator search for fans. Nothing is written anywhere: the browser keeps the result in memory only.
 *   find     { handle }          -> the creator's latest public TikToks that name a place (some still need placing)
 *   geocode  { items: [{ key, address, place_name }] } -> coordinates for a few addresses
 * Public (no sign-in), so it is rate limited per visitor and across the site.
 */
export async function POST(request: Request) {
  const ip = clientKey(request);
  const body = (await request.json().catch(() => ({}))) as {
    action?: string; handle?: string; items?: { key?: string; address?: string; place_name?: string | null }[];
  };
  const noStore = { headers: { 'Cache-Control': 'no-store' } };

  if (body.action === 'find') {
    const handle = (body.handle ?? '').replace(/^@/, '').trim().toLowerCase();
    if (!/^[a-z0-9._]{2,40}$/.test(handle)) return NextResponse.json({ error: 'Enter a TikTok @username.' }, { status: 400 });
    // 4 searches an hour per visitor, 400 a day across the site (best effort).
    if (!allow(`find:${ip}`, 4, HOUR)) return NextResponse.json({ error: "You've searched a few times already. Try again in an hour." }, { status: 429 });
    if (!allow('find:all', Number(process.env.LOOKUP_DAILY_CAP) || 400, 24 * HOUR)) {
      return NextResponse.json({ error: 'Creator search is busy right now. Try again later today.' }, { status: 429 });
    }
    let latest;
    try { latest = await fetchLatestVideos(handle, 35); }
    catch { return NextResponse.json({ error: `Couldn't reach @${handle} right now. Check the spelling, or try again in a bit.` }, { status: 502 }); }
    if (!latest.length) return NextResponse.json({ error: `No public videos found for @${handle}.` }, { status: 404 });

    const spots: LookupSpot[] = [];
    for (const v of latest) {
      const loc = extractLocation(v.caption);
      const poi = v.poi;
      const placed = poi !== null && poi.lat !== null && poi.lng !== null;
      const address = poi?.address ?? loc?.address ?? null;
      if (!placed && !address) continue; // no place named: not a spot
      const place = poi?.name || loc?.placeName || null;
      spots.push({
        id: v.tiktokId, caption: v.caption.slice(0, 300), cover_url: v.coverUrl, video_url: v.videoUrl, posted_at: v.postedAt,
        place_name: place, address, lat: placed ? poi!.lat : null, lng: placed ? poi!.lng : null,
        category: guessCategory(`${v.caption} ${place ?? ''} ${poi?.kind ?? ''}`),
      });
    }
    return NextResponse.json({
      handle, checked: latest.length, displayName: latest[0].authorNickname, avatar: latest[0].authorAvatar, spots,
    }, noStore);
  }

  if (body.action === 'geocode') {
    if (!allow(`geo:${ip}`, 40, HOUR)) return NextResponse.json({ error: 'Slow down a little and try again soon.' }, { status: 429 });
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, LOOKUPS_PER_CALL).filter((i) => i?.key && i.address);
    const results: { key: string; lat: number | null; lng: number | null }[] = [];
    let lookups = 0;
    for (const it of items) {
      let hit = null;
      for (const q of geocodeCandidates(String(it.address).slice(0, 200), it.place_name ? String(it.place_name).slice(0, 80) : null)) {
        if (lookups >= LOOKUPS_PER_CALL) break;
        if (lookups) await sleep(1100);
        lookups++;
        hit = await geocode(q);
        if (hit) break;
      }
      results.push({ key: String(it.key), lat: hit?.lat ?? null, lng: hit?.lng ?? null });
      if (lookups >= LOOKUPS_PER_CALL) break;
    }
    return NextResponse.json({ results }, noStore);
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
