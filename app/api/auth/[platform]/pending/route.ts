import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { PENDING_COOKIE, openPending } from '@/lib/socialLogin';
import { getProvider } from '@/lib/platforms';
import { canSyncWith } from '@/lib/platforms/types';

/** Who just came back from TikTok/Instagram without a linked POVGo account (public profile details only, never tokens). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const headers = { 'Cache-Control': 'no-store' };
  const p = openPending(request.cookies.get(PENDING_COOKIE)?.value);
  const admin = getSupabaseAdmin();
  const provider = getProvider(platform);
  if (!p || !admin || !provider || p.platform !== provider.id) return NextResponse.json({ pending: null }, { headers });
  const { handle, displayName, avatarUrl } = p.profile;
  // A creator with this handle (TikTok handles only, for now).
  const { data: taken } = handle && canSyncWith(provider)
    ? await admin.from('creators').select('id').eq('tiktok_username', handle).maybeSingle() : { data: null };
  return NextResponse.json({
    pending: { handle, displayName, avatarUrl, taken: Boolean(taken), creator: p.creator, canBeCreator: canSyncWith(provider), next: p.next },
  }, { headers });
}
