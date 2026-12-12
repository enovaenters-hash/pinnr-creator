'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { getProgress, onProgress } from '@/lib/achievements';

/**
 * Dash spotlight tour (guide option A) for the first fan achievements.
 * Dims the page, rings the exact thing to tap, and Dash says what to do in a speech bubble.
 * Moves on by itself as each achievement unlocks (progress comes from components/Achievements.tsx).
 *
 * Starts: when the Welcome!! card closes, on `window.dispatchEvent(new Event('povgo:tour-start'))`
 * (a future tutorial can fire this when it ends) or by tapping the header progress bar.
 * Picks up where it left off on the next visit. "Skip tour" stops it until it's started again.
 */

type Step = 'first-save' | 'five-spots' | 'fan-club' | 'curator';
const STEPS: Step[] = ['first-save', 'five-spots', 'fan-club', 'curator'];
// /dashboard has its own map (popups, no spot panel), so the fan steps can't be finished there.
const QUIET = /^\/(login|signup|reset|admin|settings|dashboard)(\/|$)/;
const KEY = 'povgo_tour_v1';
type Status = 'active' | 'skipped' | 'done';

const readStatus = (uid: string): Status | null => {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '{}')[uid] as Status) ?? null; } catch { return null; }
};
const writeStatus = (uid: string, s: Status) => {
  try { const m = JSON.parse(localStorage.getItem(KEY) ?? '{}'); m[uid] = s; localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* private mode */ }
};

type Candidate = { sel: string; text: string; nearestCenter?: boolean };
// Only pins on the fan map: other maps (e.g. the creator dashboard) never open a spot panel.
const PIN = '#pubmap .leaflet-marker-icon';
/** The group picker, only while the open spot isn't saved yet (it stays open after you pick a group). */
const UNSAVED_PICKER = '#pubRight:has(.rbtn.sv:not(.on)) .rlists:not([hidden])';
const OPEN_SPOT = 'Tap any pin to open a spot and see the POV.';

function candidates(step: Step, saves: number): Candidate[] {
  const more = Math.max(1, 5 - saves);
  switch (step) {
    case 'first-save': return [
      { sel: UNSAVED_PICKER, text: 'Pick a group for it (or make one, like "Date night"). That saves it to your map.' },
      { sel: '#pubRight .rbtn.sv:not(.on)', text: 'Tap ♡ Save to put this spot on your map!' },
      { sel: PIN, text: OPEN_SPOT, nearestCenter: true },
    ];
    case 'five-spots': return [
      { sel: UNSAVED_PICKER, text: 'Pick a group and it’s saved!' },
      { sel: '#pubRight .rbtn.sv:not(.on)', text: `Save ${more} more spot${more === 1 ? '' : 's'} to hit 5 Spots! Tap ♡ Save.` },
      // This one's saved: point at the next video instead of the picker that's still open.
      { sel: '#pubRight .clipbtn[aria-label^="Next"]', text: `Saved! Tap ▼ for the next spot. ${more} more to go!` },
      { sel: '#pubRight.show .mback', text: `Saved! Head back to the map for your next spot. ${more} more to go!` },
      { sel: PIN, text: `Find another spot you'd go to. ${more} more to go!`, nearestCenter: true },
    ];
    case 'fan-club': return [
      { sel: '[data-tour="follow"]', text: 'Tap + Follow to join their fan club!' },
      { sel: '#pubRight a.clink', text: 'Tap the creator’s name to visit their page.' },
      { sel: PIN, text: 'Open any spot to find a creator you like.', nearestCenter: true },
    ];
    case 'curator': return [
      { sel: '#pubRight .rlists:not([hidden])', text: 'Name your first group, like "Brunch spots", and tap Create.' },
      { sel: '#pubRight .rbtn.ls', text: 'Tap ＋ Add to a group to start your first group.' },
      { sel: PIN, text: OPEN_SPOT, nearestCenter: true },
    ];
  }
}

const onScreen = (el: Element) => {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  return r.bottom > 56 && r.top < window.innerHeight - 64 && r.right > 0 && r.left < window.innerWidth;
};

type Target = { rect: DOMRect | null; el: Element | null; text: string };

export default function AchievementTour() {
  const pathname = usePathname() ?? '/';
  const [uid, setUid] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [stepNo, setStepNo] = useState(2);
  const [saves, setSaves] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => setUid(data.session?.user.id ?? null));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setUid(s?.user.id ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => { setStatus(uid ? readStatus(uid) : null); }, [uid]);

  const setStat = useCallback((s: Status) => { if (uid) writeStatus(uid, s); setStatus(s); }, [uid]);

  // Which step is next, from what's been earned.
  useEffect(() => {
    const apply = () => {
      const p = getProgress();
      if (!p?.have) { setStep(null); return; }
      setSaves(p.saves ?? 0);
      const left = STEPS.filter((s) => !p.have!.includes(s));
      setStep(left[0] ?? null);
      setStepNo(2 + (STEPS.length - left.length));
    };
    apply();
    return onProgress(apply);
  }, []);

  // Start / pause signals.
  useEffect(() => {
    const onStart = () => setStat('active');
    const onModal = (e: Event) => {
      const d = (e as CustomEvent<{ open: boolean; id: string }>).detail;
      setModalOpen(d.open);
      if (!d.open) window.dispatchEvent(new Event('povgo:achievements-check'));
      if (!d.open && d.id === 'welcome' && uid && readStatus(uid) === null) setStat('active');
    };
    window.addEventListener('povgo:tour-start', onStart);
    window.addEventListener('povgo:achievement-modal', onModal);
    return () => { window.removeEventListener('povgo:tour-start', onStart); window.removeEventListener('povgo:achievement-modal', onModal); };
  }, [uid, setStat]);

  // All four done: the tour is finished.
  useEffect(() => { if (status === 'active' && step === null && getProgress()?.have) setStat('done'); }, [status, step, setStat]);

  const running = status === 'active' && step !== null && !modalOpen && !QUIET.test(pathname);

  // Find the thing to tap, and keep the ring on it as the page moves.
  useEffect(() => {
    clearInterval(timer.current);
    if (!running || !step) { setTarget(null); return; }
    const find = () => {
      // The creator dashboard (inside My Spots) has its own map with popups, so the fan steps can't be done there: no overlay.
      if (document.querySelector('[data-tour="sync"]') && !document.getElementById('pubmap')) { setTarget(null); return; }
      for (const c of candidates(step, saves)) {
        const all = [...document.querySelectorAll(c.sel)];
        if (!all.length) continue;
        let el: Element | null = all.find(onScreen) ?? null;
        if (c.nearestCenter && el) {
          const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
          el = all.filter(onScreen).sort((a, b) => {
            const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
            return Math.hypot(ra.x - cx, ra.y - cy) - Math.hypot(rb.x - cx, rb.y - cy);
          })[0];
        }
        setTarget({ rect: el ? el.getBoundingClientRect() : null, el: el ?? all[0], text: c.text });
        return;
      }
      setTarget({ rect: null, el: null, text: pathname === '/' ? 'Scroll to the map and tap any pin to open a spot.' : 'Let’s head to the map to find a spot!' });
    };
    find();
    timer.current = setInterval(find, 400);
    window.addEventListener('scroll', find, true);
    window.addEventListener('resize', find);
    return () => { clearInterval(timer.current); window.removeEventListener('scroll', find, true); window.removeEventListener('resize', find); };
  }, [running, step, saves, pathname]);

  if (!running || !target) return null;

  const showMe = () => {
    if (target.el) { target.el.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    const map = document.getElementById('pub');
    if (map) map.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else window.location.href = '/';
  };

  const r = target.rect;
  const pad = 6;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const bw = Math.min(330, vw - 24);
  // Bubble below the ring if there's room, else above; with no ring, near the bottom.
  let top: number, left: number;
  if (r) {
    const below = r.bottom + pad + 14;
    top = below + 150 < vh - 70 ? below : Math.max(64, r.top - pad - 14 - 140);
    left = Math.min(Math.max(12, r.left + r.width / 2 - bw / 2), vw - bw - 12);
  } else {
    top = vh - 320; left = (vw - bw) / 2;
  }

  return (
    <div className="fixed inset-0 z-[1450] pointer-events-none" aria-live="polite">
      <style>{`
        @keyframes povgo-tour-pulse { 0% { transform: scale(1); opacity: .9 } 100% { transform: scale(1.35); opacity: 0 } }
        @keyframes povgo-tour-in { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
        @media (prefers-reduced-motion: reduce) { .povgo-tour-anim { animation: none !important } }
      `}</style>
      {r ? (
        <div className="absolute rounded-2xl transition-all duration-300 ease-out"
          style={{ top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2,
            boxShadow: '0 0 0 3px #FFD23F, 0 0 0 9999px rgba(19,41,58,.55)' }}>
          <span className="absolute -inset-1 rounded-2xl border-[3px] border-sun povgo-tour-anim" style={{ animation: 'povgo-tour-pulse 1.4s ease-out infinite' }} />
        </div>
      ) : (
        <div className="absolute inset-0" style={{ background: 'rgba(19,41,58,.35)' }} />
      )}
      <div role="dialog" aria-label="Dash's tip" className="absolute pointer-events-auto flex items-end gap-2 povgo-tour-anim"
        style={{ top, left, width: bw, animation: 'povgo-tour-in .3s ease-out' }}>
        <img src="/achievements/dash-hyped.webp" alt="Dash" width={48} height={48}
          className="h-12 w-12 shrink-0 rounded-full border-[3px] border-white bg-white shadow-lg" />
        <div className="flex-1 rounded-2xl rounded-bl-md bg-white px-3.5 py-2.5 text-ink shadow-xl">
          <p className="text-[14px] font-extrabold leading-snug">{target.text}</p>
          <div className="mt-2 flex items-center gap-2 text-[12px] font-bold">
            <span className="text-glacier">Step {stepNo} of 5</span>
            {(!r) && (
              <button type="button" onClick={showMe} className="ml-auto rounded-full bg-sun px-3 py-1 text-ink shadow-[0_2px_0_#F2C21A]">Show me</button>
            )}
            <button type="button" onClick={() => setStat('skipped')} className={`${r ? 'ml-auto' : ''} text-gray-500 underline-offset-2 hover:underline`}>Skip tour</button>
          </div>
        </div>
      </div>
    </div>
  );
}
