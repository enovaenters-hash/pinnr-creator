/** Reads a place out of a Google Maps link (used for admin rewards at places nobody has posted yet). */

export type MapsPlace = { name: string | null; lat: number | null; lng: number | null; query: string | null };

const GOOGLE_HOSTS = /^(?:www\.)?(?:google\.[a-z.]+|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl|g\.co)$/i;

export function isGoogleMapsHost(host: string) { return GOOGLE_HOSTS.test(host); }

const num = (s: string | undefined) => (s === undefined ? null : Number(s));
const okLL = (lat: number | null, lng: number | null) =>
  lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

/** Pulls name and coordinates from a full google.com/maps URL. */
export function parseMapsUrl(raw: string): MapsPlace {
  let u: URL;
  try { u = new URL(raw); } catch { return { name: null, lat: null, lng: null, query: null }; }
  const s = decodeURIComponent(u.href);
  let lat: number | null = null, lng: number | null = null;
  // The place's own pin (!3d<lat>!4d<lng>) beats the camera position (@lat,lng).
  const pin = [...s.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)].pop();
  if (pin) { lat = num(pin[1]); lng = num(pin[2]); }
  if (!okLL(lat, lng)) {
    const p = u.searchParams;
    for (const k of ['q', 'query', 'll', 'center', 'destination', 'daddr']) {
      const m = (p.get(k) ?? '').match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
      if (m) { lat = num(m[1]); lng = num(m[2]); break; }
    }
  }
  if (!okLL(lat, lng)) {
    const at = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (at) { lat = num(at[1]); lng = num(at[2]); }
  }
  const placeSeg = u.pathname.match(/\/maps\/place\/([^/]+)/);
  let name = placeSeg ? decodeURIComponent(placeSeg[1].replace(/\+/g, ' ')).trim() : null;
  const q = u.searchParams.get('q') ?? u.searchParams.get('query');
  const query = q && !/^\s*-?\d+(\.\d+)?\s*,/.test(q) ? q.replace(/\+/g, ' ').trim() : null;
  if (!name && query) name = query.split(',')[0].trim();
  if (name && /^-?\d+(\.\d+)?,/.test(name)) name = null;
  return okLL(lat, lng) ? { name, lat, lng, query } : { name, lat: null, lng: null, query: query ?? name };
}
