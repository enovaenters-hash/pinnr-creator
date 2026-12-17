'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getSupabase } from '@/lib/supabase';
import { AuthCard, PasswordField, Switch, inputClass, primaryBtn } from '@/components/AuthCard';
import EmailCode from '@/components/EmailCode';
import { cleanRef, savedRef } from '@/lib/referral';

interface Pending { handle: string | null; displayName: string | null; avatarUrl: string | null; taken: boolean; creator: boolean; next: string | null }

const PROBLEMS: Record<string, string> = {
  off: 'TikTok login isn’t switched on yet.',
  cancelled: 'You cancelled, or TikTok said no. Nothing was shared.',
  expired: 'That link expired. Please try again.',
  failed: 'Something went wrong talking to TikTok. Please try again.',
};
const safe = (n: string | null | undefined) => (n && /^\/(?![/\\])/.test(n) ? n : '/fan');

/** A password nobody needs to know: they log in with TikTok, and "Forgot password?" sets a real one any time. */
function randomPassword() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return `${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}aA1!`;
}

/**
 * Where "Log in with TikTok" lands. A TikTok account we know is signed in straight away (single-use token after the #).
 * A new one adds an email and referral code, or signs in once to the POVGo account they already have to link it.
 */
export default function TikTokLoginPage() {
  const router = useRouter();
  const started = useRef(false);
  const [view, setView] = useState<'loading' | 'problem' | 'new' | 'existing' | 'code'>('loading');
  const [me, setMe] = useState<Pending | null>(null);
  const [problem, setProblem] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referral, setReferral] = useState('');
  const [codeSaved, setCodeSaved] = useState(false); // already typed on the signup page
  const [creator, setCreator] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (started.current) return; // the token only works once
    started.current = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const code = new URLSearchParams(window.location.search).get('problem');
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
      const { pending } = await fetch('/api/auth/tiktok/pending').then((r) => r.json());
      if (!pending) return stop(PROBLEMS.expired);
      setMe(pending);
      setCreator(pending.creator && !pending.taken);
      const ref = savedRef();
      setReferral(ref); setCodeSaved(Boolean(ref));
      setView(pending.taken ? 'existing' : 'new');
    })().catch(() => stop(PROBLEMS.failed));
  }, [router]);

  /** Signed in now: link TikTok to this account, then go in. */
  async function finish(asCreator: boolean) {
    setBusy(true); setError('');
    try {
      const r = await api('/api/auth/tiktok/finish', { method: 'POST', body: JSON.stringify({ creator: asCreator }) });
      router.replace(r.next ? safe(r.next) : asCreator && !r.creatorTaken ? '/fan?view=myspots' : '/fan');
    } catch (e) {
      setProblem((e as Error).message); setView('problem'); setBusy(false);
    }
  }

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const code = cleanRef(referral);
    if (code.length < 3) { setCodeSaved(false); setError('Enter the referral code from the creator who invited you.'); return; }
    setBusy(true);
    const sb = getSupabase();
    const { data: ok, error: codeErr } = await sb.rpc('check_referral_code', { p_code: code });
    if (!codeErr && ok === false) { setBusy(false); setCodeSaved(false); setError('That referral code isn’t valid. Check it with the person who invited you.'); return; }
    const name = (me?.displayName || me?.handle || 'Friend').slice(0, 40);
    const { data, error: bad } = await sb.auth.signUp({
      email, password: randomPassword(), options: { data: { display_name: name, referral_code: code } },
    });
    setBusy(false);
    if (bad) { setError(/database error/i.test(bad.message) ? 'Couldn’t create your account. Double-check your referral code and try again.' : bad.message); return; }
    if (data.user && data.user.identities?.length === 0) {
      setView('existing'); setError('That email already has a POVGo account. Sign in to link TikTok to it.'); return;
    }
    if (data.session) finish(creator); else setView('code');
  }

  async function link(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setBusy(true);
    const { error: bad } = await getSupabase().auth.signInWithPassword({ email, password });
    if (bad) { setBusy(false); setError(bad.message); return; }
    finish(false);
  }

  const who = me?.handle ? `@${me.handle}` : me?.displayName ?? 'your TikTok';
  const title = view === 'loading' ? 'Signing you in…' : view === 'problem' ? 'TikTok login didn’t finish' : view === 'existing' ? 'Link your account' : 'Almost there';
  const subtitle = view === 'loading' ? 'One second.' : view === 'problem' ? problem
    : view === 'existing' ? (me?.taken ? `${who} already has a POVGo account. Sign in once and next time TikTok is all you need.` : `Sign in once to link ${who}. Next time TikTok is all you need.`)
    : 'Add an email so you can always get back in.';

  return (
    <AuthCard title={title} subtitle={subtitle} footer={null}>
      {me && view !== 'problem' && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-frost px-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {me.avatarUrl && <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full object-cover" />}
          <div className="min-w-0 text-sm text-ink">
            <p className="truncate font-extrabold">{me.displayName || who}</p>
            <p className="truncate text-xs font-bold text-glacier">✓ {who} on TikTok</p>
          </div>
        </div>
      )}

      {view === 'problem' && (
        <div className="space-y-3">
          <a href="/api/auth/tiktok/start" className={`${primaryBtn} block text-center`}>Try TikTok again</a>
          <Link href="/login" className="block text-center text-sm font-bold text-glacier hover:underline">Sign in with email instead</Link>
        </div>
      )}

      {view === 'new' && (
        <form onSubmit={join} className="space-y-3">
          <label className="block">
            <span className="text-xs font-medium text-gray-600">Email</span>
            <input className={`${inputClass} mt-1`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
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
          {me?.handle && !me.taken && (
            <Switch id="tiktok-creator" on={creator} onChange={setCreator} label="I’m a creator" hint={`Put the spots from ${who} on the map.`} />
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button className={primaryBtn} disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
          <button type="button" onClick={() => { setView('existing'); setError(''); }} className="mx-auto block text-sm font-bold text-glacier hover:underline">I already have a POVGo account</button>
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
          <button className={primaryBtn} disabled={busy}>{busy ? 'Linking…' : 'Sign in and link TikTok'}</button>
          <button type="button" onClick={() => { setView('new'); setError(''); }} className="mx-auto block text-sm font-bold text-glacier hover:underline">I’m new to POVGo</button>
        </form>
      )}

      {view === 'code' && <EmailCode email={email} onBack={() => setView('new')} onVerified={() => finish(creator)} />}
    </AuthCard>
  );
}
