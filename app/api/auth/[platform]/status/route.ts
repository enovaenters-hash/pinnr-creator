import { NextResponse } from 'next/server';
import { getProvider } from '@/lib/platforms';
import { connectEnabled, loginOpen } from '@/lib/connect';

export const dynamic = 'force-dynamic';

/** `ready`: the platform's keys are set. `open`: everyone should see its button (after the platform approves the app). */
export async function GET(_request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const provider = getProvider((await params).platform);
  const ready = Boolean(provider?.oauth && connectEnabled(provider));
  return NextResponse.json({ ready, open: ready && loginOpen(provider!) }, { headers: { 'Cache-Control': 'no-store' } });
}
