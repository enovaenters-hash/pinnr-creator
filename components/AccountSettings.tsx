'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { CONTACT_EMAIL } from '@/lib/brand';
import { NotConfigured, PasswordField, inputClass, primaryBtn } from '@/components/AuthCard';
import { socialOnlyPlatform } from '@/lib/socialOnly';
import SiteNav from '@/components/SiteNav';
import LinkedLogins from '@/components/LinkedLogins';
import BottomNav from '@/components/BottomNav';

type Msg = { kind: 'ok' | 'err'; text: string } | null;

function Note({ msg }: { msg: Msg }) {
  return (
    <p aria-live="polite" className={`min-h-[1.25rem] text-sm ${msg?.kind === 'err' ? 'text-red-600' : 'text-green-700 font-bold'}`}>
      {msg?.text ?? ''}
    </p>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>
      {hint && <p className="text-sm text-gray-500 mt-0.5 mb-4">{hint}</p>}
      {!hint && <div className="mb-3" />}
      {children}
    </section>
  );
}

/**
 * Account settings for fans and creators: display name, email, password, and deleting the account.
 * Email changes are confirmed by a link Supabase emails out; password changes ask for the current password first.
 */
export default function AccountSettings() {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined); // undefined = checking, null = signed out
  const [isCreator, setIsCreator] = useState(false);

  useEffect(() => {
    if (!supabaseConfigured) { setUser(null); return; }
    const supabase = getSupabase();
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setUser(session?.user ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (user === null) router.replace('/login');
  }, [user, router]);

  useEffect(() => {
    if (!user) return;
    getSupabase().from('creators').select('id').eq('id', user.id).maybeSingle().then(({ data }) => setIsCreator(Boolean(data)));
  }, [user]);

  if (!supabaseConfigured) {
    return (<><SiteNav compact /><main className="flex-1 bg-cloud p-6"><NotConfigured /></main></>);
  }

  return (
    <>
      <SiteNav compact />
      <main className="flex-1 bg-cloud text-ink">
        <div className="mx-auto max-w-lg px-4 pt-6 pb-28 space-y-4">
          <header>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold">Account settings</h1>
            <p className="text-sm text-gray-500 mt-1">Change how you sign in and how your name shows.</p>
          </header>

          {!user ? (
            <p className="text-sm text-gray-500">{user === undefined ? 'Loading…' : 'Taking you to sign in…'}</p>
          ) : (
            <>
              <NameSection user={user} isCreator={isCreator} />
              <Section title="Linked logins" hint="Claim your handle: link TikTok and Instagram so you can log in with either, and nobody else can claim them.">
                <LinkedLogins />
              </Section>
              {socialOnlyPlatform(user.email) ? (
                <Section title="Sign-in" hint={`You sign in with ${socialOnlyPlatform(user.email)}, so there’s no password to remember.`}>
                  <p className="text-sm">To get back in, tap <strong>Log in with {socialOnlyPlatform(user.email)}</strong> and use the same {socialOnlyPlatform(user.email)} account.</p>
                </Section>
              ) : (
                <>
                  <EmailSection user={user} />
                  <PasswordSection user={user} />
                </>
              )}
              <DeleteSection />
              <p className="text-center text-sm text-gray-500 pt-2">
                <Link href="/fan" className="text-glacier font-extrabold">Back to My Spots</Link>
              </p>
            </>
          )}
        </div>
      </main>
      <BottomNav />
    </>
  );
}

function NameSection({ user, isCreator }: { user: User; isCreator: boolean }) {
  const meta = user.user_metadata as { display_name?: string } | undefined;
  const [name, setName] = useState(meta?.display_name ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [touched, setTouched] = useState(false);

  // Creators keep their public name on their creator row; start from that when it differs.
  useEffect(() => {
    if (!isCreator || touched) return;
    getSupabase().from('creators').select('display_name').eq('id', user.id).maybeSingle()
      .then(({ data }) => { if (data?.display_name && !touched) setName(data.display_name); });
  }, [isCreator, user.id, touched]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const value = name.trim();
    if (value.length < 1 || value.length > 50) { setMsg({ kind: 'err', text: 'Use between 1 and 50 characters.' }); return; }
    setBusy(true); setMsg(null);
    const supabase = getSupabase();
    const { error } = await supabase.auth.updateUser({ data: { display_name: value } });
    if (error) { setBusy(false); setMsg({ kind: 'err', text: error.message }); return; }
    if (isCreator) {
      const { error: e2 } = await supabase.from('creators').update({ display_name: value }).eq('id', user.id);
      if (e2) { setBusy(false); setMsg({ kind: 'err', text: e2.message }); return; }
    }
    setBusy(false); setName(value); setMsg({ kind: 'ok', text: 'Saved.' });
  }

  return (
    <Section title="Display name" hint={isCreator ? 'Shown on your creator page and map.' : 'The name shown on your account.'}>
      <form onSubmit={save} className="space-y-3">
        <label className="block">
          <span className="text-xs font-medium text-gray-600">Name</span>
          <input className={`${inputClass} mt-1`} value={name} maxLength={50} autoComplete="name"
            onChange={(e) => { setName(e.target.value); setTouched(true); setMsg(null); }} />
        </label>
        <Note msg={msg} />
        <button className={primaryBtn} disabled={busy}>{busy ? 'Saving…' : 'Save name'}</button>
      </form>
    </Section>
  );
}

function EmailSection({ user }: { user: User }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const pending = (user as User & { new_email?: string }).new_email;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) { setMsg({ kind: 'err', text: 'Enter a valid email address.' }); return; }
    if (value === (user.email ?? '').toLowerCase()) { setMsg({ kind: 'err', text: 'That is already your email.' }); return; }
    setBusy(true); setMsg(null);
    const { error } = await getSupabase().auth.updateUser({ email: value }, { emailRedirectTo: `${window.location.origin}/settings` });
    setBusy(false);
    if (error) { setMsg({ kind: 'err', text: error.message }); return; }
    setEmail('');
    setMsg({ kind: 'ok', text: `We emailed a confirmation link to ${value}. Tap it to finish. If we also emailed your current address, tap that link too.` });
  }

  return (
    <Section title="Email" hint="The address you sign in with.">
      <p className="text-sm mb-3">Current: <strong className="break-all">{user.email}</strong></p>
      {pending && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3">Waiting for you to confirm <strong className="break-all">{pending}</strong>. Check that inbox for the link.</p>}
      <form onSubmit={save} className="space-y-3">
        <label className="block">
          <span className="text-xs font-medium text-gray-600">New email</span>
          <input className={`${inputClass} mt-1`} type="email" value={email} autoComplete="email" autoCapitalize="none" spellCheck={false}
            onChange={(e) => { setEmail(e.target.value); setMsg(null); }} required />
        </label>
        <Note msg={msg} />
        <button className={primaryBtn} disabled={busy}>{busy ? 'Sending…' : 'Change email'}</button>
      </form>
    </Section>
  );
}

function PasswordSection({ user }: { user: User }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (next.length < 6) { setMsg({ kind: 'err', text: 'Use at least 6 characters for the new password.' }); return; }
    if (next === current) { setMsg({ kind: 'err', text: 'The new password is the same as the old one.' }); return; }
    if (!user.email) { setMsg({ kind: 'err', text: 'This account has no email to check against.' }); return; }
    setBusy(true); setMsg(null);
    const supabase = getSupabase();
    // Check the current password first, so a borrowed phone can't change it.
    const { error: bad } = await supabase.auth.signInWithPassword({ email: user.email, password: current });
    if (bad) { setBusy(false); setMsg({ kind: 'err', text: 'Your current password isn’t right.' }); return; }
    const { error } = await supabase.auth.updateUser({ password: next });
    setBusy(false);
    if (error) { setMsg({ kind: 'err', text: error.message }); return; }
    setCurrent(''); setNext('');
    setMsg({ kind: 'ok', text: 'Password changed.' });
  }

  return (
    <Section title="Password" hint="Forgot it instead? Sign out and tap “Forgot password?” on the sign-in page.">
      <form onSubmit={save} className="space-y-3">
        <label className="block">
          <span className="text-xs font-medium text-gray-600">Current password</span>
          <PasswordField id="current-password" value={current} onChange={(v) => { setCurrent(v); setMsg(null); }} autoComplete="current-password" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-gray-600">New password</span>
          <PasswordField id="new-password" value={next} onChange={(v) => { setNext(v); setMsg(null); }} autoComplete="new-password" minLength={6} />
        </label>
        <Note msg={msg} />
        <button className={primaryBtn} disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
      </form>
    </Section>
  );
}

function DeleteSection() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    if (text !== 'DELETE') { setMsg({ kind: 'err', text: 'Type DELETE in capital letters to confirm.' }); return; }
    setBusy(true); setMsg(null);
    const supabase = getSupabase();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) { setBusy(false); setMsg({ kind: 'err', text: 'Please sign in again.' }); return; }
    const res = await fetch('/api/account/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ confirm: 'DELETE' }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    if (!res || !res.ok) {
      setBusy(false);
      if (res?.status === 503) {
        setMsg({ kind: 'err', text: `Deleting from here isn’t switched on yet. Email ${CONTACT_EMAIL || 'us'} from this account’s address and we’ll delete it.` });
      } else setMsg({ kind: 'err', text: body?.error ?? 'Something went wrong. Please try again.' });
      return;
    }
    await supabase.auth.signOut();
    window.location.href = '/';
  }

  return (
    <Section title="Delete account">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="btn-ghost px-5 py-2 text-sm text-red-700">Delete my account…</button>
      ) : (
        <form onSubmit={remove} className="space-y-3">
          <p className="text-sm text-gray-700">
            This permanently deletes your login and everything saved with it: your following, saved videos and lists, and, if you are a creator, your creator page, map and videos. It can’t be undone.
          </p>
          <label className="block">
            <span className="text-xs font-medium text-gray-600">Type DELETE to confirm</span>
            <input className={`${inputClass} mt-1`} value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }}
              autoCapitalize="characters" autoComplete="off" spellCheck={false} />
          </label>
          <Note msg={msg} />
          <div className="flex gap-2">
            <button type="button" onClick={() => { setOpen(false); setText(''); setMsg(null); }} className="btn-ghost px-5 py-2.5 text-sm flex-1">Cancel</button>
            <button disabled={busy || text !== 'DELETE'} className="flex-1 rounded-full bg-red-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-500">
              {busy ? 'Deleting…' : 'Delete forever'}
            </button>
          </div>
        </form>
      )}
    </Section>
  );
}
