'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { getProgress, onProgress } from '@/lib/achievements';
import { PIN_PATH } from '@/lib/brand';

/**
 * Dash helper (helper option 1: mission pill → mission card), bottom right, for every signed-in
 * user working through their first 5 achievements. Creators then get Level 2: the creator missions.
 *  - Condensed: a navy pill, "MISSION 3 OF 5 · Save 4 more spots". Tap to open.
 *  - Open: a navy card with how to do it, a 5-part bar and Show me (starts the spotlight tour).
 *  - All 5 done (Certified Star): a yellow card explains the gold star pin that now sits next to
 *    their account icon (and rings it), then "Got it" removes Dash from the bottom for good.
 * Creators who finish Level 2 get a "you finished every mission" card instead, then Dash retires.
 * Hidden for signed-out visitors, while the video panel is open, while the
 * "you unlocked…" bubble is up, and while an achievement card is open.
 */

type Step = 'first-save' | 'five-spots' | 'fan-club' | 'curator';
type CreatorStep = 'on-the-map' | 'top-3-set' | 'first-fan-save' | 'recruiter';
const STEPS: Step[] = ['first-save', 'five-spots', 'fan-club', 'curator'];
const LEVEL2: CreatorStep[] = ['on-the-map', 'top-3-set', 'first-fan-save', 'recruiter'];
const LEVEL2_INTRO = 'povgo_dash_level2_intro';
const QUIET = /^\/(login|signup|reset|admin)(\/|$)/;
const DONE_META = 'dash_helper_done';
const DONE_LOCAL = 'povgo_dash_helper_done';
const STAR_PATH = 'M24 8.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L24 23.3l-5.8 3 1.1-6.4-4.7-4.6 6.5-.9Z';

function mission(step: Step | CreatorStep, saves: number) {
  const more = Math.max(1, 5 - saves);
  switch (step) {
    case 'on-the-map': return { title: 'Get your first spot on the map', how: 'On your dashboard, tap Sync Videos, then add a location to any video that needs one.' };
    case 'top-3-set': return { title: 'Pick your Top 3', how: 'On your dashboard, tap the ★ on 3 videos to make them your top picks.' };
    case 'first-fan-save': return { title: 'Get your first fan save', how: 'Tap Share on your dashboard and post your map link so fans can save your spots.' };
    case 'recruiter': return { title: 'Bring in your first referral', how: 'Make a referral code on your dashboard, tap Copy link and share it. When someone signs up with it, you’ve got it.' };
    case 'first-save': return { title: 'Save your first spot', how: 'Tap any pin to open a spot, then tap ♡ Save and pick a group.' };
    case 'five-spots': return { title: `Save ${more} more spot${more === 1 ? '' : 's'}`, how: `Keep saving spots you'd actually go to. ${more} to go for 5 Spots!` };
    case 'fan-club': return { title: 'Follow a creator you like', how: 'Open any spot, tap the creator’s name, then + Follow.' };
    case 'curator': return { title: 'Make your first group', how: 'On any spot, tap ＋ Add to a group, name it (like "Date night") and tap Create.' };
  }
}

const readLocal = (uid: string) => { try { return Boolean(JSON.parse(localStorage.getItem(DONE_LOCAL) ?? '{}')[uid]); } catch { return false; } };
const writeLocal = (uid: string) => { try { const m = JSON.parse(localStorage.getItem(DONE_LOCAL) ?? '{}'); m[uid] = true; localStorage.setItem(DONE_LOCAL, JSON.stringify(m)); } catch { /* private mode */ } };

function Face({ ring }: { ring: string }) {
  return (
    <img src="/achievements/dash-hyped.webp" alt="Dash" width={40} height={40}
      className="h-10 w-10 shrink-0 rounded-full bg-white object-cover shadow-md" style={{ border: `2px solid ${ring}` }} />
  );
}

export default function DashHelper() {
  const pathname = usePathname() ?? '/';
  const [uid, setUid] = useState<string | null>(null);
  const [retired, setRetired] = useState(true); // until we know
  const [step, setStep] = useState<Step | null>(null);
  const [num, setNum] = useState(2);
  const [done, setDone] = useState(0);
  const [saves, setSaves] = useState(0);
  const [ready, setReady] = useState(false);
  const [creator, setCreator] = useState(false);
  const [level2, setLevel2] = useState<CreatorStep | null>(null);
  const [num2, setNum2] = useState(1);
  const [done2, setDone2] = useState(0);
  const [intro, setIntro] = useState(false);
  const [star, setStar] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [modal, setModal] = useState(false);
  const [bubble, setBubble] = useState(false);
  const [panel, setPanel] = useState(false);
  const [badge, setBadge] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    const apply = (u: { id: string; user_metadata?: Record<string, unknown> } | null | undefined) => {
      setUid(u?.id ?? null);
      setRetired(!u || Boolean(u.user_metadata?.[DONE_META]) || readLocal(u.id));
    };
    sb.auth.getSession().then(({ data }) => apply(data.session?.user));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => apply(s?.user));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const apply = () => {
      const p = getProgress();
      if (!p?.have) { setReady(false); return; }
      setReady(true);
      setCreator(Boolean(p.creator));
      const left2 = LEVEL2.filter((s) => !p.have!.includes(s));
      setLevel2(left2[0] ?? null);
      setNum2(1 + LEVEL2.length - left2.length);
      setDone2(LEVEL2.length - left2.length);
      setStar(Boolean(p.star));
      setDone(Math.min(5, 1 + STEPS.filter((s) => p.have!.includes(s)).length));
      setSaves(p.saves ?? 0);
      const left = STEPS.filter((s) => !p.have!.includes(s));
      setStep(left[0] ?? null);
      setNum(2 + (STEPS.length - left.length));
    };
    apply();
    return onProgress(apply);
  }, []);

  useEffect(() => {
    const onModal = (e: Event) => { const d = (e as CustomEvent<{ open: boolean }>).detail; setModal(d.open); if (d.open) setExpanded(false); };
    const onBubble = (e: Event) => setBubble(Boolean((e as CustomEvent<{ shown: boolean }>).detail?.shown));
    window.addEventListener('povgo:achievement-modal', onModal);
    window.addEventListener('povgo:ach-bubble', onBubble);
    return () => { window.removeEventListener('povgo:achievement-modal', onModal); window.removeEventListener('povgo:ach-bubble', onBubble); };
  }, []);

  // The fan map's video panel covers the bottom of the screen on phones; step aside while it's open.
  useEffect(() => {
    const t = setInterval(() => setPanel(Boolean(document.querySelector('#pubRight.show'))), 500);
    return () => clearInterval(t);
  }, []);

  const levelOneDone = step === null;
  const onLevel2 = creator && levelOneDone && level2 !== null;
  const finished = creator ? levelOneDone && level2 === null : star || levelOneDone;
  const visible = Boolean(uid) && ready && !retired && !modal && !bubble && !panel && !QUIET.test(pathname);
  const showFinish = visible && finished && !creator;

  // First time a creator reaches Level 2, open the card once to announce it.
  useEffect(() => {
    if (!onLevel2 || !uid) return;
    try {
      const m = JSON.parse(localStorage.getItem(LEVEL2_INTRO) ?? '{}');
      if (!m[uid]) { setIntro(true); setExpanded(true); m[uid] = true; localStorage.setItem(LEVEL2_INTRO, JSON.stringify(m)); }
    } catch { /* private mode */ }
  }, [onLevel2, uid]);

  // Ring the gold star pin by the account icon while the "you did it" card is up.
  useEffect(() => {
    if (!showFinish) { setBadge(null); return; }
    const find = () => {
      const el = [...document.querySelectorAll('[data-tour="star-badge"]')].find((e) => e.getBoundingClientRect().width > 0);
      setBadge(el ? el.getBoundingClientRect() : null);
    };
    find();
    const t = setInterval(find, 400);
    window.addEventListener('scroll', find, true);
    return () => { clearInterval(t); window.removeEventListener('scroll', find, true); };
  }, [showFinish]);

  const retire = useCallback(async () => {
    setRetired(true);
    if (!uid) return;
    writeLocal(uid);
    try { await getSupabase().auth.updateUser({ data: { [DONE_META]: true } }); } catch { /* kept locally anyway */ }
  }, [uid]);

  if (!visible) return null;

  const wrap = 'fixed right-3 left-3 sm:left-auto sm:w-[340px] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[1250]';
  const anim = { animation: 'povgo-helper-in .35s cubic-bezier(.2,.9,.3,1.15)' };
  const styles = (
    <style>{`
      @keyframes povgo-helper-in { from { opacity: 0; transform: translateY(10px) scale(.97) } to { opacity: 1; transform: none } }
      @keyframes povgo-helper-ring { 0% { transform: scale(1); opacity: .95 } 100% { transform: scale(1.6); opacity: 0 } }
      @media (prefers-reduced-motion: reduce) { .povgo-helper-anim { animation: none !important } }
    `}</style>
  );

  if (finished) {
    return (
      <>
        {styles}
        {badge && (
          <span aria-hidden="true" className="fixed z-[1250] pointer-events-none rounded-full border-[3px] border-sun povgo-helper-anim"
            style={{ top: badge.top - 7, left: badge.left - 7, width: badge.width + 14, height: badge.height + 14,
              animation: 'povgo-helper-ring 1.3s ease-out infinite', boxShadow: '0 0 0 2px #13293A' }} />
        )}
        <div role="dialog" aria-label="You're a Certified Star" className={`${wrap} rounded-[20px] bg-sun p-3.5 text-ink shadow-[0_8px_24px_rgba(19,41,58,.35)] povgo-helper-anim`} style={anim}>
          <div className="flex items-center gap-2.5">
            <Face ring="#13293A" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-extrabold tracking-wide">{creator ? 'LEVEL 1 + LEVEL 2 DONE' : 'ALL 5 MISSIONS DONE'}</p>
              <p className="text-[15px] font-black leading-tight">{creator ? 'You finished every mission!' : <>You&apos;re a Certified Star!</>}</p>
            </div>
          </div>
          {creator ? (
            <p className="mt-2.5 rounded-2xl bg-white/70 px-3 py-2 text-[12.5px] font-bold leading-snug">Your map is live, your Top 3 is set, fans are saving your spots and your referrals are working.</p>
          ) : (
          <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-white/70 px-3 py-2">
            <svg viewBox="0 0 48 48" width={30} height={30} aria-hidden="true" className="shrink-0" style={{ overflow: 'visible' }}>
              <path d={PIN_PATH} fill="#FFD23F" stroke="#13293A" strokeWidth={3} strokeLinejoin="round" />
              <path d={STAR_PATH} fill="#13293A" />
            </svg>
            <p className="text-[12.5px] font-bold leading-snug">
              Your gold star pin now lives next to your account icon{badge ? ', up top' : ''}. It shows you finished every fan achievement.
            </p>
          </div>
          )}
          <p className="mt-2 text-[12px] font-semibold leading-snug text-ink/75">My work here is done, so I&apos;ll get out of your way. Happy exploring!</p>
          <div className="mt-2.5 flex justify-end">
            <button type="button" onClick={retire}
              className="rounded-full bg-ink px-4 py-1.5 text-[13px] font-extrabold text-white shadow-[0_2px_0_#0B1A26]">Got it</button>
          </div>
        </div>
      </>
    );
  }

  const cur: Step | CreatorStep | null = onLevel2 ? level2 : step;
  if (!cur) return null;
  const m = mission(cur, saves);
  const label = onLevel2 ? `LEVEL 2 · MISSION ${num2} OF 4` : `MISSION ${num} OF 5`;
  const segs = onLevel2 ? 4 : 5;
  const filled = onLevel2 ? done2 : done;
  const showMe = () => {
    setExpanded(false); setIntro(false);
    if (!onLevel2) { window.dispatchEvent(new Event('povgo:tour-start')); return; }
    if (!pathname.startsWith('/dashboard')) window.location.href = '/dashboard';
  };

  if (!expanded) {
    return (
      <>
        {styles}
        <button type="button" onClick={() => setExpanded(true)} aria-expanded="false" aria-label={`${label}: ${m.title}. Tap for help.`}
          className={`${wrap} flex items-center gap-2.5 rounded-full bg-ink py-1 pl-1 pr-3.5 text-left shadow-[0_6px_16px_rgba(19,41,58,.35)] povgo-helper-anim`} style={anim}>
          <Face ring="#FFD23F" />
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-extrabold tracking-wide text-sun">{label}</span>
            <span className="block truncate text-[13px] font-extrabold leading-tight text-white">{m.title}</span>
          </span>
          <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M6 15l6-6 6 6" /></svg>
        </button>
      </>
    );
  }

  return (
    <>
      {styles}
      <div role="dialog" aria-label={label} className={`${wrap} rounded-[20px] bg-ink p-3.5 text-white shadow-[0_8px_24px_rgba(19,41,58,.4)] povgo-helper-anim`} style={anim}>
        {intro && (
          <p className="mb-2.5 rounded-xl bg-sun px-3 py-1.5 text-[12px] font-extrabold leading-snug text-ink">Level 1 done! Level 2 unlocked: your creator missions.</p>
        )}
        <div className="flex items-center gap-2.5">
          <Face ring="#FFD23F" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-extrabold tracking-wide text-sun">{label}</p>
            <p className="text-[15px] font-black leading-tight">{m.title}</p>
          </div>
          <button type="button" onClick={() => { setExpanded(false); setIntro(false); }} aria-label="Close"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/10">
            <svg viewBox="0 0 24 24" width={14} height={14} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <p className="mt-2 text-[12.5px] font-semibold leading-snug text-white/80">{m.how}</p>
        <div className="mt-3 flex gap-1" aria-label={`${filled} of ${segs} done`}>
          {Array.from({ length: segs }, (_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i < filled ? 'bg-sun' : 'bg-white/20'}`} />
          ))}
        </div>
        <div className="mt-3 flex justify-end">
          <button type="button" onClick={showMe}
            className="rounded-full bg-sun px-4 py-1.5 text-[13px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">Show me</button>
        </div>
      </div>
    </>
  );
}
