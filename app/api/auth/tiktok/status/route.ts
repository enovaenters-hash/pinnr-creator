import { NextResponse } from 'next/server';
import { getProvider } from '@/lib/platforms';
import { connectEnabled } from '@/lib/connect';

export const dynamic = 'force-dynamic';

/** `ready`: the keys are set. `open`: everyone should see the button (CONNECT_PUBLIC=true, after TikTok approves the app). */
export async function GET() {
  const provider = getProvider('tiktok');
  const ready = Boolean(provider && connectEnabled(provider));
  return NextResponse.json({ ready, open: ready && process.env.CONNECT_PUBLIC === 'true' }, { headers: { 'Cache-Control': 'no-store' } });
}
