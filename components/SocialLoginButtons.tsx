'use client';

import { useEffect, useState } from 'react';
import { rememberPreview } from '@/lib/linkedLogins';

type Id = 'tiktok' | 'instagram';
const ALL: Array<{ id: Id; name: string; preview: string; className: string }> = [
  { id: 'tiktok', name: 'TikTok', preview: 'tiktok', className: 'bg-ink text-white' },
  { id: 'instagram', name: 'Instagram', preview: 'ig', className: 'bg-gradient-to-r from-[#f58529] via-[#dd2a7b] to-[#8134af] text-white' },
];

/**
 * "Log in with TikTok" / "Log in with Instagram". Each button stays hidden until its platform has approved the app;
 * add ?tiktok=1 or ?ig=1 to the address to see it before then (only the platform's test accounts get through).
 */
export default function SocialLoginButtons({ creator = false, verb = 'Log in', divider = true, beforeGo }: {
  creator?: boolean; verb?: 'Log in' | 'Sign up'; divider?: boolean;
  /** Runs on tap; return false to stay on the page (signup checks the code first). */
  beforeGo?: () => Promise<boolean>;
}) {
  const [shown, setShown] = useState<Id[]>([]);
  const [next, setNext] = useState('');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setNext(q.get('next') ?? '');
    rememberPreview(q);
    Promise.all(ALL.map((p) => fetch(`/api/auth/${p.id}/status`).then((r) => r.json())
      .then((s) => (s.open || (s.ready && q.get(p.preview) === '1') ? p.id : null)).catch(() => null)))
      .then((ids) => setShown(ids.filter((x): x is Id => Boolean(x))));
  }, []);

  if (!shown.length) return null;
  return (
    <div className={`space-y-2.5 ${divider ? 'mb-4' : ''}`}>
      {ALL.filter((p) => shown.includes(p.id)).map((p) => {
        const q = new URLSearchParams({ ...(creator && p.id === 'tiktok' ? { as: 'creator' } : {}), ...(next ? { next } : {}) }).toString();
        const href = `/api/auth/${p.id}/start${q ? `?${q}` : ''}`;
        return (
          <div key={p.id}>
            {/* A plain link, not next/link: this address redirects to the platform and must not be prefetched. */}
            <a href={href} onClick={beforeGo ? async (e) => { e.preventDefault(); if (await beforeGo()) window.location.href = href; } : undefined}
              className={`block w-full rounded-full py-3 text-center text-sm font-extrabold hover:opacity-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-frost ${p.className}`}>
              {verb} with {p.name}
            </a>
            {p.id === 'instagram' && <p className="mt-1 text-center text-[11px] text-gray-500">For Instagram creator and business accounts</p>}
          </div>
        );
      })}
      {divider && (
        <div className="flex items-center gap-3 pt-1.5 text-xs font-bold text-gray-400" aria-hidden="true">
          <span className="h-px flex-1 bg-gray-200" />or use email<span className="h-px flex-1 bg-gray-200" />
        </div>
      )}
    </div>
  );
}
