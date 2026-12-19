'use client';

import { useEffect, useState } from 'react';
import { loadLinks, setPrimary, startLink, visible, type LinkRow } from '@/lib/linkedLogins';

/** Account settings: which of TikTok / Instagram log in to this account, with a button to link the other. */
export default function LinkedLogins() {
  const [rows, setRows] = useState<LinkRow[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { loadLinks().then(setRows).catch(() => setRows([])); }, []);

  const shown = (rows ?? []).filter((r) => r.linked || visible(r));
  if (!rows) return <p className="text-sm text-gray-500">Loading…</p>;
  if (!shown.length) return <p className="text-sm text-gray-500">TikTok and Instagram login are coming soon.</p>;

  return (
    <div className="space-y-2">
      {shown.map((r) => (
        <div key={r.id} className="flex items-center gap-3 rounded-2xl bg-cloud px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-ink">{r.label}{r.linked && r.primary && <span className="ml-2 rounded-full bg-sun px-2 py-0.5 text-[10px] font-extrabold uppercase text-ink">Main</span>}</p>
            <p className="truncate text-xs text-gray-500">
              {r.linked ? `✓ ${r.handle ? `@${r.handle}` : 'Linked'} · you can log in with it` : r.id === 'instagram' ? 'Creator and business accounts' : 'Not linked'}
            </p>
          </div>
          {r.linked && !r.primary && shown.filter((x) => x.linked).length > 1 && (
            <button type="button" disabled={busy === r.id} className="shrink-0 text-xs font-bold text-glacier hover:underline"
              onClick={async () => { setBusy(r.id); setError(''); try { await setPrimary(r.id); setRows(await loadLinks()); } catch (e) { setError((e as Error).message); } setBusy(''); }}>
              Make main
            </button>
          )}
          {!r.linked && (
            <button type="button" disabled={busy === r.id} className="btn-ghost shrink-0 px-4 py-2 text-xs"
              onClick={async () => { setBusy(r.id); setError(''); try { await startLink(r.id, '/settings'); } catch (e) { setError((e as Error).message); setBusy(''); } }}>
              {busy === r.id ? 'Opening…' : `Link ${r.label}`}
            </button>
          )}
        </div>
      ))}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
