'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { getProgress, onProgress } from '@/lib/achievements';
import { PIN_PATH } from '@/lib/brand';
import { PlatinumPin } from '@/components/StarBadge';

/**
 * Dash helper (helper option 1: mission pill → mission card), bottom right, for every signed-in
 * user working through their first 5 achievements (gold). Creators then get the 4 Platinum missions.
 *  - Condensed: a navy pill, "MISSION 3 OF 5 · Save 4 more spots". Tap to open.
 *  - Open: a navy card with how to do it, a 5-part bar and Show me (starts the spotlight tour).
 *  - All 5 done (Certified Star): a yellow card explains the gold star pin that now sits next to
 *    their account icon (and rings it), then "Got it" removes Dash from the bottom for good.
 * Creators: the gold card's button starts the Platinum missions; finishing them shows the platinum card
 * (platinum pin, option #2), then Dash retires.
 * Hidden for signed-out visitors, while the video panel is open, while the
 * "you unlocked…" bubble is up, and while an achievement card is open.
 */

type Step = 'first-save' | 'five-spots' | 'fan-club' | 'curator';
type CreatorStep = 'on-the-map' | 'top-3-set' | 'first-group' | 'shared' | 'recruiter';
const STEPS: Step[] = ['first-save', 'five-spots', 'fan-club', 'curator'];
// Platinum missions (creators, after gold).
const LEVEL2: CreatorStep[] = ['on-the-map', 'top-3-set', 'first-group', 'shared', 'recruiter'];
const GOLD_SEEN = 'povgo_dash_gold_seen';
// "Show me" on a Platinum mission: scroll the dashboard to the part that mission is about.
const SCROLL_KEY = 'povgo_dash_scroll';
const SCROLL_TARGET: Record<CreatorStep, { sel: string; block: ScrollLogicalPosition }> = {
  'on-the-map': { sel: '[data-tour="sync"]', block: 'center' },
  'top-3-set': { sel: '[data-tour="star"]', block: 'center' },
  'first-group': { sel: '[data-tour="groups"]', block: 'start' },
  'shared': { sel: '[data-tour="share"]', block: 'center' },
  'recruiter': { sel: '[data-tour="referrals"]', block: 'start' },
};
/** Scroll to it and flash a yellow ring so it is obvious where to look. Returns false until the part is on the page. */
function scrollToStep(step: CreatorStep): boolean {
  const t = SCROLL_TARGET[step];
  const el = document.querySelector(t.sel) as HTMLElement | null;
  if (!el) return false;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: t.block });
  try {
    el.animate([{ boxShadow: '0 0 0 4px #FFD23F' }, { boxShadow: '0 0 0 4px #FFD23F', offset: 0.7 }, { boxShadow: '0 0 0 0 rgba(255,210,63,0)' }], { duration: 2400 });
  } catch { /* old browser: the scroll is enough */ }
  return true;
}
const QUIET = /^\/(login|signup|reset|admin)(\/|$)/;
const DONE_META = 'dash_helper_done';
const DONE_LOCAL = 'povgo_dash_helper_done';
const STAR_PATH = 'M24 8.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L24 23.3l-5.8 3 1.1-6.4-4.7-4.6 6.5-.9Z';

function mission(step: Step | CreatorStep, saves: number) {
  const more = Math.max(1, 5 - saves);
  switch (step) {
    case 'on-the-map': return { title: 'Get your first spot on the map', how: 'On your dashboard, tap Sync Videos, then add a location to any video that needs one. Don’t worry, you can hide any videos you don’t want on your map.' };
    case 'top-3-set': return { title: 'Pick your Top 3', how: 'On your dashboard, tap the ★ on 3 videos to make them your top picks.' };
    case 'first-group': return { title: 'Create your first Group', how: 'On your dashboard, type a name under "Your Groups" (like "Best tacos") and tap + Add group. Fans see it on your page.' };
    case 'shared': return { title: 'Share a group or your map', how: 'Tap Share to send your whole map, or Share on any group under "Your Groups". Post the link where your fans will see it.' };
    case 'recruiter': return { title: 'Bring in your first referral', how: 'Make a referral code on your dashboard, tap Copy link and share it. When someone signs up with it, you’ve got it.' };
    case 'first-save': return { title: 'Save your first spot', how: 'Tap any pin to open a spot, then tap ♡ Save and pick a group.' };
    case 'five-spots': return { title: `Save ${more} more spot${more === 1 ? '' : 's'}`, how: `Keep saving spots you'd actually go to. ${more} to go for 5 Spots!` };
    case 'fan-club': return { title: 'Follow a creator you like', how: 'Open any spot, tap the creator’s name, then + Follow.' };
    case 'curator': return { title: 'Make your first group', how: 'On any spot, tap ＋ Add to a group, name it (like "Date night") and tap Create.' };
  }
}

const readLocal = (uid: string) => { try { return Boolean(JSON.parse(localStorage.getItem(DONE_LOCAL) ?? '{}')[uid]); } catch { return false; } };
// The last Platinum mission (Recruiter) waits on other people signing up, so creators can hide its reminder for good.
// The achievement still unlocks when someone uses their code, and Dash comes back once to celebrate platinum.
const REC_HIDDEN_META = 'dash_recruiter_hidden';
const REC_HIDDEN_LOCAL = 'povgo_dash_recruiter_hidden';
const readRecHidden = (uid: string) => { try { return Boolean(JSON.parse(localStorage.getItem(REC_HIDDEN_LOCAL) ?? '{}')[uid]); } catch { return false; } };
const writeRecHidden = (uid: string) => { try { const m = JSON.parse(localStorage.getItem(REC_HIDDEN_LOCAL) ?? '{}'); m[uid] = true; localStorage.setItem(REC_HIDDEN_LOCAL, JSON.stringify(m)); } catch { /* private mode */ } };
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
  const [goldSeen, setGoldSeen] = useState(false);
  const [star, setStar] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [modal, setModal] = useState(false);
  const [bubble, setBubble] = useState(false);
  const [panel, setPanel] = useState(false);
  const [badge, setBadge] = useState<DOMRect | null>(null);
  const [recHidden, setRecHidden] = useState(false);
  const [leaving, setLeaving] = useState(false); // asking "remove the missions for good?"

  useEffect(() => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    const apply = (u: { id: string; user_metadata?: Record<string, unknown> } | null | undefined) => {
      setUid(u?.id ?? null);
      setRetired(!u || Boolean(u.user_metadata?.[DONE_META]) || readLocal(u.id));
      setRecHidden(Boolean(u && (u.user_metadata?.[REC_HIDDEN_META] || readRecHidden(u.id))));
      try { setGoldSeen(Boolean(u && JSON.parse(localStorage.getItem(GOLD_SEEN) ?? '{}')[u.id])); } catch { setGoldSeen(false); }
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

  // Arrived at My Spots from "Show me" elsewhere: the page loads its data first, so keep looking for a few seconds.
  useEffect(() => {
    let want: string | null = null;
    try { want = sessionStorage.getItem(SCROLL_KEY); } catch { /* private mode */ }
    if (!want || !(want in SCROLL_TARGET)) return;
    let tries = 0;
    const t = setInterval(() => {
      if (scrollToStep(want as CreatorStep) || ++tries > 25) {
        clearInterval(t);
        try { sessionStorage.removeItem(SCROLL_KEY); } catch { /* private mode */ }
      }
    }, 400);
    return () => clearInterval(t);
  }, [pathname]);

  const levelOneDone = step === null;
  // Which card shows: fans get gold and Dash retires; creators get gold, then the Platinum missions, then platinum.
  const card: 'gold' | 'platinum' | null =
    !creator ? (star || levelOneDone ? 'gold' : null)
    : levelOneDone && level2 === null ? 'platinum'
    : levelOneDone && !goldSeen ? 'gold'
    : null;
  const onLevel2 = creator && levelOneDone && goldSeen && level2 !== null;
  const visible = Boolean(uid) && ready && !retired && !modal && !bubble && !panel && !QUIET.test(pathname);
  const showFinish = visible && card !== null;

  const startPlatinum = () => {
    if (uid) { try { const m = JSON.parse(localStorage.getItem(GOLD_SEEN) ?? '{}'); m[uid] = true; localStorage.setItem(GOLD_SEEN, JSON.stringify(m)); } catch { /* private mode */ } }
    setGoldSeen(true); setIntro(true); setExpanded(true);
  };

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

  const hideRecruiter = async () => {
    setRecHidden(true); setExpanded(false); setIntro(false);
    if (!uid) return;
    writeRecHidden(uid);
    try { await getSupabase().auth.updateUser({ data: { [REC_HIDDEN_META]: true } }); } catch { /* kept locally anyway */ }
  };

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

  if (card) {
    const plat = card === 'platinum';
    return (
      <>
        {styles}
        {badge && (
          <span aria-hidden="true" className="fixed z-[1250] pointer-events-none rounded-full border-[3px] border-sun povgo-helper-anim"
            style={{ top: badge.top - 7, left: badge.left - 7, width: badge.width + 14, height: badge.height + 14,
              animation: 'povgo-helper-ring 1.3s ease-out infinite', boxShadow: '0 0 0 2px #13293A' }} />
        )}
        <div role="dialog" aria-label={plat ? "You're a Platinum Creator" : "You're a Certified Star"}
          className={`${wrap} rounded-[20px] p-3.5 text-ink shadow-[0_8px_24px_rgba(19,41,58,.35)] povgo-helper-anim ${plat ? '' : 'bg-sun'}`}
          style={{ ...anim, ...(plat ? { background: 'linear-gradient(135deg,#FBFBFA 0%,#E3E6E9 45%,#F4F5F6 55%,#C9CED3 100%)' } : {}) }}>
          <div className="flex items-center gap-2.5">
            <Face ring="#13293A" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-extrabold tracking-wide">{plat ? 'ALL PLATINUM MISSIONS DONE' : 'ALL 5 MISSIONS DONE · GOLD'}</p>
              <p className="text-[15px] font-black leading-tight">{plat ? <>You&apos;re a Platinum Creator!</> : <>You&apos;re a Certified Star!</>}</p>
            </div>
          </div>
          <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-white/70 px-3 py-2">
            {plat ? <PlatinumPin size={30} id="pv-plat-card" /> : (
              <svg viewBox="0 0 48 48" width={30} height={30} aria-hidden="true" className="shrink-0" style={{ overflow: 'visible' }}>
                <path d={PIN_PATH} fill="#FFD23F" stroke="#13293A" strokeWidth={3} strokeLinejoin="round" />
                <path d={STAR_PATH} fill="#13293A" />
              </svg>
            )}
            <p className="text-[12.5px] font-bold leading-snug">
              {plat
                ? <>Your gold star pin just went platinum. It lives next to your account icon{badge ? ', up top,' : ''} so everyone can see it.</>
                : <>Your gold star pin now lives next to your account icon{badge ? ', up top' : ''}. It shows you finished every fan achievement.</>}
            </p>
          </div>
          {creator && !plat ? (
            <p className="mt-2 text-[12px] font-semibold leading-snug text-ink/75">You&apos;re a creator, so there&apos;s one more level: 4 Platinum missions to turn your pin platinum.</p>
          ) : (
            <p className="mt-2 text-[12px] font-semibold leading-snug text-ink/75">My work here is done, so I&apos;ll get out of your way. Happy exploring!</p>
          )}
          <div className="mt-2.5 flex justify-end">
            <button type="button" onClick={creator && !plat ? startPlatinum : retire}
              className="rounded-full bg-ink px-4 py-1.5 text-[13px] font-extrabold text-white shadow-[0_2px_0_#0B1A26]">
              {creator && !plat ? 'Start Platinum missions' : 'Got it'}
            </button>
          </div>
        </div>
      </>
    );
  }

  const cur: Step | CreatorStep | null = onLevel2 ? level2 : step;
  if (!cur) return null;
  const isRec = onLevel2 && cur === 'recruiter';
  if (isRec && recHidden) return null;
  const m = mission(cur, saves);
  const label = onLevel2 ? `PLATINUM · MISSION ${num2} OF ${LEVEL2.length}` : `MISSION ${num} OF 5`;
  const segs = onLevel2 ? LEVEL2.length : 5;
  const filled = onLevel2 ? done2 : done;
  const showMe = () => {
    setExpanded(false); setIntro(false);
    if (!onLevel2) { window.dispatchEvent(new Event('povgo:tour-start')); return; }
    if (!cur) return;
    // The dashboard lives in My Spots (/fan?view=myspots). Already there: scroll to it. Anywhere else: go there, then scroll.
    if (scrollToStep(cur as CreatorStep)) return;
    try { sessionStorage.setItem(SCROLL_KEY, cur); } catch { /* private mode */ }
    window.location.href = '/fan?view=myspots';
  };

  if (!expanded) {
    return (
      <>
        {styles}
        {isRec && (
          <button type="button" onClick={hideRecruiter} aria-label="Hide this reminder for good. You'll still earn Recruiter when someone uses your code."
            className="fixed right-1.5 z-[1251] grid h-7 w-7 place-items-center rounded-full bg-white text-ink shadow-[0_2px_6px_rgba(19,41,58,.35)] bottom-[calc(4.75rem+env(safe-area-inset-bottom)+34px)] sm:right-[calc(0.75rem-10px)]">
            <svg viewBox="0 0 24 24" width={12} height={12} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        )}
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
          <p className="mb-2.5 rounded-xl bg-sun px-3 py-1.5 text-[12px] font-extrabold leading-snug text-ink">Platinum missions unlocked! Finish all 5 to turn your pin platinum.</p>
        )}
        <div className="flex items-center gap-2.5">
          <Face ring="#FFD23F" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-extrabold tracking-wide text-sun">{label}</p>
            <p className="text-[15px] font-black leading-tight">{m.title}</p>
          </div>
          <button type="button" onClick={() => { setExpanded(false); setIntro(false); setLeaving(false); }} aria-label="Close"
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
        {isRec && (
          <p className="mt-2.5 rounded-xl bg-white/10 px-3 py-1.5 text-[12px] font-semibold leading-snug text-white/85">Waiting on a sign-up? You can hide me. You&apos;ll still earn Recruiter when someone uses your code.</p>
        )}
        <div className="mt-3 flex items-center justify-end gap-3">
          {isRec && (
            <button type="button" onClick={hideRecruiter} className="text-[13px] font-extrabold text-white/80 underline underline-offset-2">Hide reminder</button>
          )}
          <button type="button" onClick={showMe}
            className="rounded-full bg-sun px-4 py-1.5 text-[13px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">Show me</button>
        </div>
        {/* Exit: remove the missions (and Dash) for good. Achievements you've earned stay; this only stops the reminders. */}
        <div className="mt-2.5 border-t border-white/15 pt-2.5">
          {leaving ? (
            <div role="alertdialog" aria-label="Remove the missions for good?">
              <p className="text-[12px] font-semibold leading-snug text-white/85">Remove the missions for good? You keep any achievements you&apos;ve earned, and this can&apos;t be undone.</p>
              <div className="mt-2 flex items-center justify-end gap-2">
                <button type="button" onClick={() => setLeaving(false)} className="rounded-full border-2 border-white/30 px-3.5 py-1 text-[13px] font-extrabold text-white">Keep them</button>
                <button type="button" onClick={() => { setExpanded(false); setIntro(false); setLeaving(false); void retire(); }}
                  className="rounded-full bg-red-600 px-3.5 py-1 text-[13px] font-extrabold text-white">Yes, remove</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setLeaving(true)} className="text-[12px] font-extrabold text-white/65 underline underline-offset-2">Remove missions for good</button>
          )}
        </div>
      </div>
    </>
  );
}
