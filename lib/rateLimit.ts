/**
 * Best-effort, in-memory rate limiting for public endpoints. Nothing is stored in a database. Each server instance
 * keeps its own counts, so this slows down abuse rather than guaranteeing a hard cap.
 */
const hits = new Map<string, number[]>();

/** True if this key may go ahead (and counts it); false if it has used up `max` calls in the last `windowMs`. */
export function allow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) { hits.set(key, recent); return false; }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return true;
}

/** Who is calling: the first address Vercel forwards. */
export function clientKey(request: Request): string {
  return (request.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim() || 'unknown';
}
