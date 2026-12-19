'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { NONE_KEY, loadLinks, rememberPreview, setPrimary, startLink, visible, type LinkRow } from '@/lib/linkedLogins';

const HIDE_ON = /^\/(login|signup|reset|settings)(\/|$)/;
const LABEL: Record<string, string> = { tiktok: 'TikTok', instagram: 'Instagram' };

/**
 * "Claim your handle". After signing up or logging in with TikTok, people are asked to claim their Instagram too (and the
 * other way round): "Claim your handle on Instagram" or "I don't have another" (never asked again in this browser).
 * Claiming logs in to the other platform and links it to this account, so nobody else can link that account on POVGo.
 * Then they choose their main account (TikTok preselected). Both keep working as logins.
 */
export default function ClaimHandlePrompt() {
  const path = usePathname();
  const [offer, setOffer] = useState<{ want: LinkRow; have: LinkRow } | null>(null);
  const [choose, setChoose] = useState<LinkRow[] | null>(null); // both linked: pick the main one
  const [pick, setPick] = useState('tiktok');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const flash = (ok: boolean, text: string) => { setNote({ ok, text }); setTimeout(() => setNote(null), 6000); };

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    rememberPreview(q);
    const linked = q.get('linked'); const err = q.get('link_error');
    if (!linked && !err) return;
    q.delete('linked'); q.delete('link_error');
    window.history.replaceState(null, '', `${window.location.pathname}${q.size ? `?${q}` : ''}`);
    if (err) { flash(false, err); return; }
    // Just claimed the other one: choose the main account.
    loadLinks().then((rows) => {
      const both = rows.filter((r) => r.linked);
      if (both.length > 1) { setPick(both.find((r) => r.id === 'tiktok') ? 'tiktok' : both[0].id); setChoose(both); }
      else flash(true, `${LABEL[linked!] ?? 'Account'} linked. You can log in with it now.`);
    }).catch(() => flash(true, `${LABEL[linked!] ?? 'Account'} linked.`));
  }, [path]);

  useEffect(() => {
    setOffer(null);
    if (!supabaseConfigured || HIDE_ON.test(path ?? '')) return;
    let gone = false;
    (async () => {
      const { data } = await getSupabase().auth.getSession();
      if (!data.session) return;
      const rows = await loadLinks();
      const have = rows.find((r) => r.linked);
      const want = rows.find((r) => !r.linked && visible(r));
      if (!have || !want) return;
      try { if (localStorage.getItem(NONE_KEY(want.id))) return; } catch { /* storage off */ }
      if (!gone) setOffer({ want, have });
    })().catch(() => undefined);
    return () => { gone = true; };
  }, [path]);

  const none = () => {
    if (!offer) return;
    try { localStorage.setItem(NONE_KEY(offer.want.id), '1'); } catch { /* storage off */ }
    setOffer(null);
  };

  async function savePrimary() {
    setBusy(true);
    try { await setPrimary(pick); setChoose(null); flash(true, `Done. ${LABEL[pick]} is your main account, and both log you in.`); }
    catch (e) { flash(false, (e as Error).message); }
    setBusy(false);
  }

  return (
    <>
      {note && (
        <div role="status" className={`fixed left-1/2 top-4 z-[1600] w-max max-w-[92vw] -translate-x-1/2 rounded-full px-5 py-2.5 text-center text-sm font-bold shadow-lg ${note.ok ? 'bg-ink text-white' : 'bg-red-600 text-white'}`}>
          {note.text}
        </div>
      )}

      {choose && (
        <div className="fixed inset-0 z-[1550] flex items-end justify-center bg-ink/50 p-3 sm:items-center">
          <div role="dialog" aria-modal="true" aria-label="Choose your main account" className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <p className="font-display text-lg font-semibold text-ink">Choose your main account</p>
            <p className="mt-1 text-sm text-gray-600">Both are claimed and both log you in. Your main one is the handle POVGo shows as you.</p>
            <div className="mt-4 space-y-2" role="radiogroup">
              {choose.map((r) => (
                <label key={r.id} className={`flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3 ring-2 ${pick === r.id ? 'bg-frost ring-ice' : 'bg-cloud ring-transparent'}`}>
                  <input type="radio" name="main-account" value={r.id} checked={pick === r.id} onChange={() => setPick(r.id)} className="accent-[#2FA9E0]" />
                  <span className="text-sm font-extrabold text-ink">{r.label}</span>
                  {r.handle && <span className="truncate text-sm text-gray-500">@{r.handle}</span>}
                </label>
              ))}
            </div>
            <button type="button" disabled={busy} onClick={savePrimary} className="btn-sun mt-4 w-full py-3 text-sm">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}

      {offer && !choose && (
        <div role="dialog" aria-label={`Claim your handle on ${offer.want.label}`}
          className="fixed inset-x-3 bottom-24 z-[1350] mx-auto max-w-sm rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-frost">
          <p className="font-display text-lg font-semibold text-ink">Claim your handle on {offer.want.label}</p>
          <p className="mt-1 text-sm text-gray-600">
            You joined with {offer.have.label}{offer.have.handle ? ` (@${offer.have.handle})` : ''}. Claim your {offer.want.label} too, so it’s tied to you and nobody else can claim it on POVGo.
          </p>
          {offer.want.id === 'instagram' && <p className="mt-1 text-xs text-gray-500">Works with Instagram creator and business accounts.</p>}
          <div className="mt-4 flex flex-col gap-2">
            <button type="button" disabled={busy} className="btn-sun w-full py-2.5 text-sm"
              onClick={async () => { setBusy(true); try { await startLink(offer.want.id, `${window.location.pathname}${window.location.search}`); } catch (e) { flash(false, (e as Error).message); setBusy(false); } }}>
              {busy ? 'Opening…' : `Claim your handle on ${offer.want.label}`}
            </button>
            <button type="button" onClick={none} className="btn-ghost w-full py-2.5 text-sm">I don’t have another</button>
          </div>
        </div>
      )}
    </>
  );
}
