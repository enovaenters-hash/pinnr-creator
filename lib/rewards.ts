/**
 * Admin rewards: "the first X people who do Y win". The 10 actions an admin can pick from.
 * The database (supabase/rewards.sql) checks progress and picks winners; this file only describes them.
 */

export type RewardAction =
  | 'follow_creator' | 'follow_count' | 'save_spot' | 'save_count' | 'visit_spot' | 'visit_count'
  | 'make_group' | 'post_spot' | 'post_at_spot' | 'earn_achievement';

export type Target = 'creator' | 'spot' | 'achievement' | null;

export const REWARD_ACTIONS: {
  id: RewardAction; label: string; target: Target; counts: boolean; creatorsOnly?: boolean; hint: string;
}[] = [
  { id: 'follow_creator', label: 'Follow a creator', target: 'creator', counts: false, hint: 'Follow the creator you pick.' },
  { id: 'follow_count', label: 'Follow X creators', target: null, counts: true, hint: 'Follow any creators, X of them.' },
  { id: 'save_spot', label: 'Save a spot', target: 'spot', counts: false, hint: 'Save the spot you pick (a new place counts once a creator posts there).' },
  { id: 'save_count', label: 'Save X spots', target: null, counts: true, hint: 'Save any spots, X of them.' },
  { id: 'visit_spot', label: 'Visit a spot', target: 'spot', counts: false, hint: 'Check in at the spot you pick (their phone must be there).' },
  { id: 'visit_count', label: 'Visit X spots', target: null, counts: true, hint: 'Check in or tap Been here at X spots.' },
  { id: 'make_group', label: 'Make X groups', target: null, counts: true, hint: 'Make X saved groups (like "Date night").' },
  { id: 'post_spot', label: 'Pin X new spots (creators)', target: null, counts: true, creatorsOnly: true, hint: 'Creators: X new videos land on the map.' },
  { id: 'post_at_spot', label: 'Add a video at a spot (creators)', target: 'spot', counts: false, creatorsOnly: true, hint: 'Creators: post a POV at the spot you pick. Great with a new place: first POV there wins.' },
  { id: 'earn_achievement', label: 'Earn an achievement', target: 'achievement', counts: false, hint: 'Earn the achievement you pick (any time, even before the reward started).' },
];

export const actionDef = (a: string) => REWARD_ACTIONS.find((x) => x.id === a);

/** "Save 5 spots", "Follow Jasmine Jo", "Check in at Al Rahma Restaurant"… */
export function actionPhrase(action: string, threshold: number, target: string | null): string {
  const t = target || 'the spot';
  const n = threshold;
  const s = (w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  switch (action) {
    case 'follow_creator': return `Follow ${target || 'the creator'}`;
    case 'follow_count': return `Follow ${s('creator')}`;
    case 'save_spot': return `Save ${t}`;
    case 'save_count': return `Save ${s('spot')}`;
    case 'visit_spot': return `Check in at ${t}`;
    case 'visit_count': return `Check in at ${s('spot')}`;
    case 'make_group': return `Make ${s('group')}`;
    case 'post_spot': return `Pin ${s('new spot')} on the map`;
    case 'post_at_spot': return `Post a POV at ${t}`;
    case 'earn_achievement': return `Earn ${achievementName(target)}`;
    default: return 'Complete the challenge';
  }
}

export const ACH_CHOICES: [string, string][] = [
  ['first-save', 'First Save'], ['five-spots', '5 Spots!'], ['fan-club', 'Fan Club'], ['curator', 'Curator'],
  ['certified-star', 'Certified Star (gold)'], ['on-the-map', 'On the Map'], ['top-3-set', 'Top 3 Set!'],
  ['first-group', 'First Group'], ['recruiter', 'Recruiter'], ['platinum', 'Platinum (all creator missions)'],
];
export const achievementName = (id: string | null) => (ACH_CHOICES.find(([k]) => k === id)?.[1] ?? id ?? 'the achievement').replace(/ \(.*\)$/, '');

/** One row of rewards_board(). */
export type BoardRow = {
  id: string; title: string; action: string; threshold: number; winners_max: number; winners: number; audience: string;
  prize: string; starts_at: string; ends_at: string | null; live: boolean;
  target_label: string | null; target_video: string | null; target_url: string | null;
  target_lat: number | null; target_lng: number | null; progress: number;
  won: boolean; won_at: string | null; sent_at: string | null; claim_how: string | null; claimed_at?: string | null;
  /** When this winner must claim by (fixed date, or N days after they won). Null = no deadline. */
  claim_deadline?: string | null; claim_days?: number | null;
  /** Optional "must be following" requirement (supabase/rewards-follow-required.sql). */
  require_follow?: string | null; follow_handle?: string | null; follow_ok?: boolean | null;
};

const shortDate = (d: string) => new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
/** True when a winner can no longer claim. */
export const claimMissed = (r: Pick<BoardRow, 'claim_deadline' | 'claimed_at' | 'sent_at'>) =>
  Boolean(r.claim_deadline && !r.claimed_at && !r.sent_at && new Date(r.claim_deadline) < new Date());
/** "Claim by Dec 20", "Claim within 3 days of winning", or null. */
export function claimDeadlineText(r: Pick<BoardRow, 'claim_deadline' | 'claim_days' | 'won'>): string | null {
  if (r.claim_deadline) return `Claim by ${shortDate(r.claim_deadline)}`;
  if (r.claim_days) return `Claim within ${r.claim_days} day${r.claim_days === 1 ? '' : 's'} of winning`;
  return null;
}

/** Steps needed for this reward (yes/no actions need 1). */
export const goalOf = (r: { action: string; threshold: number }) => (actionDef(r.action)?.counts ? r.threshold : 1);

/** True when the reward needs a follow this person hasn't given yet. */
export const needsFollow = (r: Pick<BoardRow, 'require_follow' | 'follow_ok'>) => Boolean(r.require_follow) && r.follow_ok === false;
/** "Follow @name to qualify", or null when there is no requirement. */
export const followNote = (r: Pick<BoardRow, 'require_follow' | 'follow_handle'>) =>
  r.require_follow ? `You must follow ${r.follow_handle || 'the creator'} to win` : null;
