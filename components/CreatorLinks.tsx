'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { inputClass } from '@/components/AuthCard';
import { LINK_PRESETS, linkIcon, normalizeUrl, type CreatorLink } from '@/lib/links';

const MAX = 10;
const NEEDS_SQL = /creator_links|relation|schema cache/i;

/**
 * "Your links" on the creator dashboard: add links to socials, a shop or a tip jar. They show as buttons on the
 * public creator page. Needs supabase/creator-links.sql; until it has been run this shows a short note instead.
 */
export default function CreatorLinks({ creatorId }: { creatorId: string }) {
  const [links, setLinks] = useState<CreatorLink[]>([]);
  const [ready, setReady] = useState(true);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().from('creator_links').select('id, label, url, position')
      .eq('creator_id', creatorId).order('position').order('created_at');
    if (error) { setReady(!NEEDS_SQL.test(error.message)); return; }
    setReady(true);
    setLinks((data ?? []) as CreatorLink[]);
  }, [creatorId]);
  useEffect(() => { load(); }, [load]);

  function preset(p: { label: string; prefix: string }) {
    setLabel(p.label);
    setUrl(p.prefix);
    setMsg(null);
    setTimeout(() => (document.getElementById('creator-link-url') as HTMLInputElement | null)?.focus(), 0);
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const name = label.trim();
    const href = normalizeUrl(url);
    if (!name) { setMsg({ text: 'Give the link a name, like Instagram or Tip jar.', ok: false }); return; }
    if (!href) { setMsg({ text: 'That doesn’t look like a web link. Try something like instagram.com/yourname.', ok: false }); return; }
    if (links.length >= MAX) { setMsg({ text: `You can add up to ${MAX} links.`, ok: false }); return; }
    setBusy(true); setMsg(null);
    const { error } = await getSupabase().from('creator_links')
      .insert({ creator_id: creatorId, label: name.slice(0, 30), url: href, position: links.length });
    setBusy(false);
    if (error) { setMsg({ text: NEEDS_SQL.test(error.message) ? 'Links aren’t switched on yet.' : error.message, ok: false }); return; }
    setLabel(''); setUrl('');
    setMsg({ text: 'Added. It shows on your public page now.', ok: true });
    load();
  }

  async function remove(l: CreatorLink) {
    const { error } = await getSupabase().from('creator_links').delete().eq('id', l.id);
    if (error) { setMsg({ text: error.message, ok: false }); return; }
    setLinks((ls) => ls.filter((x) => x.id !== l.id));
    setMsg(null);
  }

  async function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= links.length) return;
    const next = [...links];
    [next[i], next[j]] = [next[j], next[i]];
    setLinks(next.map((l, p) => ({ ...l, position: p })));
    const sb = getSupabase();
    const results = await Promise.all(next.map((l, p) => sb.from('creator_links').update({ position: p }).eq('id', l.id)));
    if (results.some((r) => r.error)) { setMsg({ text: 'Couldn’t save the new order.', ok: false }); load(); }
  }

  return (
    <section className="card p-5 mb-8 scroll-mt-20" aria-labelledby="links-heading" data-tour="links">
      <h2 id="links-heading" className="text-xl font-semibold">Your links</h2>
      <p className="text-sm text-gray-600 mt-1">
        Add your socials, shop or tip jar (Venmo, Cash App, PayPal). They show as buttons on your public page, so fans can find you everywhere.
      </p>
      {!ready ? (
        <p className="mt-3 text-sm text-amber-700">Links aren&apos;t switched on yet. Run <code>supabase/creator-links.sql</code> in Supabase, then refresh.</p>
      ) : (
        <>
          {links.length > 0 && (
            <ul className="mt-4 space-y-2">
              {links.map((l, i) => (
                <li key={l.id} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2">
                  <span aria-hidden="true" className="text-lg leading-none">{linkIcon(l.url)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{l.label}</p>
                    <p className="text-xs text-gray-500 truncate">{l.url.replace(/^https?:\/\//, '')}</p>
                  </div>
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${l.label} up`}
                    className="px-1.5 text-gray-500 disabled:opacity-30">▲</button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === links.length - 1} aria-label={`Move ${l.label} down`}
                    className="px-1.5 text-gray-500 disabled:opacity-30">▼</button>
                  <button type="button" onClick={() => remove(l)} className="text-xs text-gray-500 hover:text-red-600">Remove</button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Quick add">
            {LINK_PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => preset(p)} disabled={links.length >= MAX}
                className="rounded-full bg-frost px-3 py-1 text-xs font-extrabold text-ink ring-1 ring-black/5 hover:bg-white disabled:opacity-50">{p.label}</button>
            ))}
          </div>
          <form className="mt-3 grid gap-2 sm:grid-cols-[10rem_1fr_auto]" onSubmit={add}>
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={30} placeholder="Name (Instagram, Tip jar…)"
              aria-label="Link name" className={`${inputClass} w-full`} />
            <input id="creator-link-url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} inputMode="url"
              autoCapitalize="none" autoCorrect="off" placeholder="instagram.com/yourname" aria-label="Link address" className={`${inputClass} w-full`} />
            <button className="btn-sun px-5 py-2 text-sm" disabled={busy || links.length >= MAX}>+ Add link</button>
          </form>
          {msg && <p role="status" className={`mt-2 text-sm font-bold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}
          <p className="mt-2 text-xs text-gray-500">Up to {MAX} links. Only add links you own; fans will tap these to pay or follow you.</p>
        </>
      )}
    </section>
  );
}
