'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getSupabase } from '@/lib/supabase';
import { AuthCard, PasswordField, Switch, inputClass, primaryBtn } from '@/components/AuthCard';
import { cleanRef, savedRef } from '@/lib/referral';
import { visible } from '@/lib/linkedLogins';

interface Pending { handle: string | null; displayName: string | null; avatarUrl: string | null; taken: boolean; creator: boolean; canBeCreator: boolean; next: string | null }

const LABELS: Record<string, string> = { tiktok: 'TikTok', instagram: 'Instagram' };

const problems = (name: string): Record<string, string> => ({
  off: `${name} login isn’t switched on yet.`,
  cancelled: name === 'Instagram'
    ? 'You cancelled, or Instagram said no. Nothing was shared. Instagram login only works with creator and business accounts.'
    : `You cancelled, or ${name} said no. Nothing was shared.`,
  expired: 'That link expired. Please try again.',
  failed: `Something went wrong talking to ${name}. Please try again.`,
});
const safe = (n: string | null | undefined) => (n && /^\/(?![/\\])/.test(n) ? n : '/fan');

/**
 * Where "Log in with TikTok / Instagram" lands (/login/tiktok, /login/instagram). An account we know is signed in straight away (single-use token after the #).
 * A new one confirms with a referral code (no email or password), or signs in once to the POVGo account they have to link it.
 */
export default function SocialLoginPage() {
  const router = useRouter();
  const platform = String(useParams<{ platform: string }>().platform ?? 'tiktok');
  const name = LABELS[platform] ?? 'TikTok';
  const PROBLEMS = problems(name);
  const started = useRef(false);
  const [view, setView] = useState<'loading' | 'problem' | 'new' | 'existing'>('loading');
  const [me, setMe] = useState<Pending | null>(null);
  const [problem, setProblem] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referral, setReferral] = useState('');
  const [codeSaved, setCodeSaved] = useState(false); // already typed on the signup page
  const [creator, setCreator] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [other, setOther] = useState<string | null>(null); // the other platform, when it can be used here

  useEffect(() => {
    if (started.current) return; // the token only works once
    started.current = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const search = new URLSearchParams(window.location.search);
    const code = search.get('problem');
    const attach = search.get('attach') === '1'; // back from logging in with the other platform
    const token = hash.get('t');
    window.history.replaceState(null, '', window.location.pathname);
    const stop = (text: string) => { setProblem(text); setView('problem'); };
    (async () => {
      if (code) return stop(PROBLEMS[code] ?? PROBLEMS.failed);
      if (token) {
        const { error: bad } = await getSupabase().auth.verifyOtp({ token_hash: token, type: 'magiclink' });
        if (bad) return stop(PROBLEMS.expired);
        return router.replace(safe(hash.get('next')));
      }
      const { pending } = await fetch(`/api/auth/${platform}/pending`).then((r) => r.json());
      if (!pending) return stop(PROBLEMS.expired);
      if (attach && (await getSupabase().auth.getSession()).data.session) return attachTo();
      setMe(pending);
      const otherId = platform === 'tiktok' ? 'instagram' : 'tiktok';
      fetch(`/api/auth/${otherId}/status`).then((x) => x.json())
        .then((st) => { if (visible({ id: otherId, ...st })) setOther(otherId); }).catch(() => undefined);
      setCreator(pending.creator && pending.canBeCreator && !pending.taken);
      const ref = savedRef();
      setReferral(ref); setCodeSaved(Boolean(ref));
      setView(pending.taken ? 'existing' : 'new');
    })().catch(() => stop(PROBLEMS.failed));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, platform]);

  /** New here: make the account (the platform proves who they are, so no email or password) and sign in. */
  async function join(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const code = cleanRef(referral);
    if (code.length < 3) { setCodeSaved(false); setError('Enter the code from the creator who invited you.'); return; }
    setBusy(true);
    const res = await fetch(`/api/auth/${platform}/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, creator }),
    }).catch(() => null);
    const r = await res?.json().catch(() => null);
    if (!res?.ok || !r?.token) {
      setBusy(false);
      if (res?.status === 410) { setProblem(r.error); setView('problem'); return; }
      if (r?.field === 'code') setCodeSaved(false);
      setError(r?.error ?? PROBLEMS.failed);
      return;
    }
    const { error: bad } = await getSupabase().auth.verifyOtp({ token_hash: r.token, type: 'magiclink' });
    if (bad) { setProblem(`Your account is ready. Log in with ${name} to open it.`); setView('problem'); return; }
    router.replace(r.next ? safe(r.next) : creator && !r.creatorTaken ? '/fan?view=myspots' : '/fan');
  }

  /** Signed in (just now, with the other platform): link this one to that account and go in. */
  async function attachTo() {
    try {
      const r = await api(`/api/auth/${platform}/finish`, { method: 'POST' });
      router.replace(`${safe(r.next)}${safe(r.next).includes('?') ? '&' : '?'}linked=${platform}`);
    } catch (err) {
      setProblem((err as Error).message); setView('problem');
    }
  }

  /** Already on POVGo: sign in once, then link this platform to that account. */
  async function link(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setBusy(true);
    const { error: bad } = await getSupabase().auth.signInWithPassword({ email, password });
    if (bad) { setBusy(false); setError(bad.message); return; }
    try {
      const r = await api(`/api/auth/${platform}/finish`, { method: 'POST' });
      router.replace(safe(r.next));
    } catch (err) {
      setProblem((err as Error).message); setView('problem'); setBusy(false);
    }
  }

  const who = me?.handle ? `@${me.handle}` : me?.displayName ?? `your ${name}`;
  const title = view === 'loading' ? 'Signing you in…' : view === 'problem' ? `${name} login didn’t finish` : view === 'existing' ? 'Link your account' : 'Almost there';
  const subtitle = view === 'loading' ? 'One second.' : view === 'problem' ? problem
    : view === 'existing' ? (me?.taken ? `${who} already has a POVGo account. Sign in once and next time ${name} is all you need.` : `Sign in once to link ${who}. Next time ${name} is all you need.`)
    : `Check this is you, then jump in. ${name} is your login from now on.`;

  return (
    <AuthCard title={title} subtitle={subtitle} footer={null}>
      {me && view !== 'problem' && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-frost px-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {me.avatarUrl && <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full object-cover" />}
          <div className="min-w-0 text-sm text-ink">
            <p className="truncate font-extrabold">{me.displayName || who}</p>
            <p className="truncate text-xs font-bold text-glacier">✓ {who} on {name}</p>
          </div>
        </div>
      )}

      {view === 'problem' && (
        <div className="space-y-3">
          <a href={`/api/auth/${platform}/start`} className={`${primaryBtn} block text-center`}>Try {name} again</a>
          <Link href="/login" className="block text-center text-sm font-bold text-glacier hover:underline">Sign in with email instead</Link>
        </div>
      )}

      {view === 'new' && (
        <form onSubmit={join} className="space-y-3">
          {codeSaved ? (
            <p className="rounded-2xl bg-cloud px-4 py-2.5 text-sm font-bold text-ink">
              ✓ Code <span className="tracking-wide">{referral}</span>{' '}
              <button type="button" onClick={() => setCodeSaved(false)} className="font-semibold text-glacier underline">Change</button>
            </p>
          ) : (
            <label className="block">
              <span className="text-xs font-medium text-gray-600">Enter code</span>
              <input className={`${inputClass} mt-1 uppercase tracking-wide`} value={referral} onChange={(e) => setReferral(cleanRef(e.target.value))}
                placeholder="Invite code" autoCapitalize="characters" autoCorrect="off" maxLength={20} required />
            </label>
          )}
          {me?.handle && me.canBeCreator && !me.taken && (
            <Switch id="tiktok-creator" on={creator} onChange={setCreator} label="I’m a creator" hint={`Put the spots from ${who} on the map.`} />
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button className={primaryBtn} disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
          <button type="button" onClick={() => { setView('existing'); setError(''); }} className="mx-auto block text-sm font-bold text-glacier hover:underline">I already have a POVGo account</button>
          {other && (
            <a href={`/api/auth/${other}/start?next=${encodeURIComponent(`/login/${platform}?attach=1`)}`} className="mx-auto block text-center text-sm font-bold text-glacier hover:underline">
              I joined POVGo with {LABELS[other]}
            </a>
          )}
        </form>
      )}

      {view === 'existing' && (
        <form onSubmit={link} className="space-y-3">
          <label className="block">
            <span className="text-xs font-medium text-gray-600">Email</span>
            <input className={`${inputClass} mt-1`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-gray-600">Password</span>
            <PasswordField value={password} onChange={setPassword} autoComplete="current-password" />
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button className={primaryBtn} disabled={busy}>{busy ? 'Linking…' : `Sign in and link ${name}`}</button>
          <button type="button" onClick={() => { setView('new'); setError(''); }} className="mx-auto block text-sm font-bold text-glacier hover:underline">I’m new to POVGo</button>
          {other && (
            <a href={`/api/auth/${other}/start?next=${encodeURIComponent(`/login/${platform}?attach=1`)}`} className="mx-auto block text-center text-sm font-bold text-glacier hover:underline">
              I joined POVGo with {LABELS[other]}
            </a>
          )}
        </form>
      )}

    </AuthCard>
  );
}
