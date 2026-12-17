'use client';

import { useEffect, useState } from 'react';

/**
 * "Log in with TikTok". Hidden until it's open to everyone; add ?tiktok=1 to the address to see it before then
 * (TikTok only lets the app's test accounts through until the app is approved).
 */
export default function TikTokLoginButton({ creator = false, label = 'Log in with TikTok', divider = true, beforeGo }: {
  creator?: boolean; label?: string; divider?: boolean;
  /** Runs on tap; return false to stay on the page (signup checks the code first). */
  beforeGo?: () => Promise<boolean>;
}) {
  const [show, setShow] = useState(false);
  const [next, setNext] = useState('');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setNext(q.get('next') ?? '');
    fetch('/api/auth/tiktok/status').then((r) => r.json())
      .then((s) => setShow(Boolean(s.open || (s.ready && q.get('tiktok') === '1')))).catch(() => undefined);
  }, []);

  if (!show) return null;
  const q = new URLSearchParams({ ...(creator ? { as: 'creator' } : {}), ...(next ? { next } : {}) }).toString();
  const href = `/api/auth/tiktok/start${q ? `?${q}` : ''}`;
  return (
    <div className={divider ? 'mb-4' : ''}>
      {/* A plain link, not next/link: this address redirects to TikTok and must not be prefetched. */}
      <a href={href} onClick={beforeGo ? async (e) => { e.preventDefault(); if (await beforeGo()) window.location.href = href; } : undefined}
        className="block w-full rounded-full bg-ink py-3 text-center text-sm font-extrabold text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-frost">
        {label}
      </a>
      {divider && (
        <div className="mt-4 flex items-center gap-3 text-xs font-bold text-gray-400" aria-hidden="true">
          <span className="h-px flex-1 bg-gray-200" />or use email<span className="h-px flex-1 bg-gray-200" />
        </div>
      )}
    </div>
  );
}
