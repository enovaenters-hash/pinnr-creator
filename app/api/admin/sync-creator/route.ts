import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { syncCreator, SyncError } from '@/lib/syncCreator';

export const maxDuration = 60;
const LOOKUPS = 30; // addresses placed per press (about 1 per second); anything left is placed on the next sync

/**
 * Admin only: pull a creator's latest videos (30 or 100) and add the ones we don't have yet.
 * Videos already uploaded are skipped, so pressing it again is safe.
 *   { creatorId, count }
 */
export async function POST(request: Request) {
  const auth = await getRequestUser(request);
  if (!auth) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const { data: admin } = await auth.supabase.from('admins').select('user_id').eq('user_id', auth.user.id).maybeSingle();
  if (!admin) return NextResponse.json({ error: 'Admins only.' }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { creatorId?: string; count?: number };
  if (!body.creatorId) return NextResponse.json({ error: 'Which creator?' }, { status: 400 });
  const count = body.count === 100 ? 100 : 30;

  // Writing videos for someone else needs the service key (the creator's own rows are theirs under RLS).
  const svc = getSupabaseAdmin();
  if (!svc) return NextResponse.json({ error: 'The server key (SUPABASE_SERVICE_ROLE_KEY) isn’t set in Vercel.' }, { status: 500 });
  const { data: creator } = await svc.from('creators').select('id, tiktok_username, display_name').eq('id', body.creatorId).maybeSingle();
  if (!creator) return NextResponse.json({ error: 'Creator not found.' }, { status: 404 });

  try {
    return NextResponse.json(await syncCreator(svc, creator, svc, LOOKUPS, count));
  } catch (e) {
    if (e instanceof SyncError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
