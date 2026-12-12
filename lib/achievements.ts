// Achievements: the Dash & Dot celebration cards (see components/Achievements.tsx).
// Card art lives in /public/achievements/<id>-dash.webp and <id>-dot.webp (title and subtext are baked in;
// they are repeated here for alt text). Fan achievements show Dash, creator achievements show Dot.

import { getSupabase } from '@/lib/supabase';

export type AchievementId =
  | 'welcome' | 'first-save' | 'five-spots' | 'fan-club' | 'curator' | 'connector'
  | 'on-the-map' | 'top-3-set' | 'first-group' | 'shared' | 'first-fan-save' | 'recruiter' | 'top-pick' | 'certified-star';

export interface Achievement {
  id: AchievementId;
  title: string;
  sub: string;
  /** Who it is for. Fan cards use Dash, creator cards use Dot. */
  side: 'fan' | 'creator';
  /** False when the app has nothing to trigger it yet; the card art exists for later. */
  live: boolean;
  /** Who is on the card when it isn't the side's usual mascot. */
  mascot?: 'dash' | 'dot';
  /** A reward for finishing the set: not counted in the header progress bar. */
  bonus?: boolean;
}

/** In the order they should show when several are waiting. */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'welcome', title: 'Welcome!!', sub: "Welcome to POVGo! Let's find you a spot.", side: 'fan', live: true },
  { id: 'first-save', title: 'First Save', sub: 'The map is officially yours', side: 'fan', live: true },
  { id: 'five-spots', title: '5 Spots!', sub: "You're officially locked in!!", side: 'fan', live: true },
  { id: 'fan-club', title: 'Fan Club', sub: 'You followed your first creator!', side: 'fan', live: true },
  { id: 'curator', title: 'Curator', sub: 'Your first group is saved!!', side: 'fan', live: true },
  // Everyone (fans and creators) who finishes the 5 fan achievements: gold. Dot presents it. Earns the gold star pin by their account button.
  // Creators then start the Platinum missions (on-the-map, top-3-set, first-group, recruiter); finishing those swaps the pin for platinum.
  { id: 'certified-star', title: 'Certified Star', sub: "You're Officially a Certified Star", side: 'fan', live: true, mascot: 'dot', bonus: true },
  // Only creators have referral codes today, so a fan can't refer anyone yet. Turn on when fans get codes.
  { id: 'connector', title: 'Connector', sub: 'Your referral brought a new friend!!', side: 'fan', live: false },
  { id: 'on-the-map', title: 'On the Map', sub: "You're live! Fans can find you now.", side: 'creator', live: true },
  { id: 'top-3-set', title: 'Top 3 Set!', sub: 'Your page is looking fire!', side: 'creator', live: true },
  { id: 'first-group', title: 'First Group', sub: 'Your first group is live!!', side: 'creator', live: true },
  // Shared a group link or their whole map (Share on the dashboard). Counted when they tap Share; see markShared().
  { id: 'shared', title: 'Shared!', sub: 'Your map is out in the world!', side: 'creator', live: true },
  // Taken out of the Platinum missions (owner, Dec 8).
  { id: 'first-fan-save', title: 'First Fan Save', sub: 'Someone saved your spot!', side: 'creator', live: false },
  { id: 'recruiter', title: 'Recruiter', sub: "Your first referral, let's gooo", side: 'creator', live: true },
  // POVGo's weekly Top Pick isn't stored anywhere yet. Turn on once it is.
  { id: 'top-pick', title: 'Top Pick', sub: 'You made Top Pick this week.', side: 'creator', live: false },
];

export const achievementImage = (a: Achievement) =>
  `/achievements/${a.id}-${a.mascot ?? (a.side === 'creator' ? 'dot' : 'dash')}.webp`;

/**
 * Where each user's already-shown achievements are kept (Supabase auth user metadata).
 * Bumping the version resets everyone (the old key is simply ignored).
 */
export const SEEN_KEY = 'achievements_seen_v2';

/** "Shared!": remembered in auth user metadata (so it holds across devices) and in this browser. */
export const SHARED_KEY = 'povgo_shared_v1';
export const sharedLocal = (uid: string) => { try { return localStorage.getItem(`${SHARED_KEY}:${uid}`) === '1'; } catch { return false; } };

/** A creator tapped Share on a group or on their whole map: count it, and ask for an achievements check right away. */
export async function markShared() {
  try {
    const sb = getSupabase();
    const { data } = await sb.auth.getSession();
    const u = data.session?.user;
    if (!u) return;
    try { localStorage.setItem(`${SHARED_KEY}:${u.id}`, '1'); } catch { /* private mode */ }
    window.dispatchEvent(new Event('povgo:achievements-check'));
    if (!u.user_metadata?.[SHARED_KEY]) await sb.auth.updateUser({ data: { [SHARED_KEY]: true } });
  } catch { /* the local copy still counts */ }
}

/**
 * Fresh start (owner, Dec 6, 2026, 9:20 PM Phoenix): only activity from this moment counts.
 * Saves, follows, groups and pinned videos are counted by their created_at.
 */
export const RESET_AT = '2026-12-07T04:20:00Z';

/**
 * These have no timestamp to compare with RESET_AT, so anyone who already qualifies the first time we check
 * after the reset gets them marked as seen quietly; they only fire for new progress.
 */
export const BASELINE_ONLY: AchievementId[] = ['top-3-set', 'first-fan-save', 'recruiter'];
export const BASELINE_DONE = '_baseline';

// ─── Header progress ("3 of 9 achievements") ─────────────────────────────────
// components/Achievements.tsx works out progress on every check and shares it here;
// components/AchievementProgress.tsx (in the blue header) shows it.

/** null = signed out or not checked yet. `star` = a Certified Star (the bar hides, the star badge shows). */
export type AchievementProgress = {
  done: number; total: number; star?: boolean;
  /** Achievements earned or already shown (for the Dash tour). */
  have?: string[];
  /** Spots saved since the reset (for "Save N more"). */
  saves?: number;
  /** Has a creator profile (gets the Level 2 creator missions in the Dash helper). */
  creator?: boolean;
  /** A creator who finished the Platinum missions (platinum pin, no bar). */
  platinum?: boolean;
} | null;

let lastProgress: AchievementProgress = null;
const PROGRESS_EVENT = 'povgo:achievements-progress';

export function publishProgress(p: AchievementProgress) {
  if (p && lastProgress && JSON.stringify(p) === JSON.stringify(lastProgress)) return;
  lastProgress = p;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PROGRESS_EVENT));
}

/** Current progress plus a way to hear about changes (returns an unsubscribe). */
export const getProgress = () => lastProgress;
export function onProgress(fn: () => void) {
  window.addEventListener(PROGRESS_EVENT, fn);
  return () => window.removeEventListener(PROGRESS_EVENT, fn);
}
