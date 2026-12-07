// Achievements: the Dash & Dot celebration cards (see components/Achievements.tsx).
// Card art lives in /public/achievements/<id>-dash.webp and <id>-dot.webp (title and subtext are baked in;
// they are repeated here for alt text). Fan achievements show Dash, creator achievements show Dot.

export type AchievementId =
  | 'welcome' | 'first-save' | 'five-spots' | 'fan-club' | 'curator' | 'connector'
  | 'on-the-map' | 'top-3-set' | 'first-fan-save' | 'recruiter' | 'top-pick';

export interface Achievement {
  id: AchievementId;
  title: string;
  sub: string;
  /** Who it is for. Fan cards use Dash, creator cards use Dot. */
  side: 'fan' | 'creator';
  /** False when the app has nothing to trigger it yet; the card art exists for later. */
  live: boolean;
}

/** In the order they should show when several are waiting. */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'welcome', title: 'Welcome!!', sub: "Welcome to POVGo! Let's find you a spot.", side: 'fan', live: true },
  { id: 'first-save', title: 'First Save', sub: 'The map is officially yours', side: 'fan', live: true },
  { id: 'five-spots', title: '5 Spots!', sub: "You're officially locked in!!", side: 'fan', live: true },
  { id: 'fan-club', title: 'Fan Club', sub: 'You followed your first creator!', side: 'fan', live: true },
  { id: 'curator', title: 'Curator', sub: 'Your first group is saved!!', side: 'fan', live: true },
  // Only creators have referral codes today, so a fan can't refer anyone yet. Turn on when fans get codes.
  { id: 'connector', title: 'Connector', sub: 'Your referral brought a new friend!!', side: 'fan', live: false },
  { id: 'on-the-map', title: 'On the Map', sub: "You're live! Fans can find you now.", side: 'creator', live: true },
  { id: 'top-3-set', title: 'Top 3 Set!', sub: 'Your page is looking fire!', side: 'creator', live: true },
  { id: 'first-fan-save', title: 'First Fan Save', sub: 'Someone saved your spot!', side: 'creator', live: true },
  { id: 'recruiter', title: 'Recruiter', sub: "Your first referral, let's gooo", side: 'creator', live: true },
  // POVGo's weekly Top Pick isn't stored anywhere yet. Turn on once it is.
  { id: 'top-pick', title: 'Top Pick', sub: 'You made Top Pick this week.', side: 'creator', live: false },
];

export const achievementImage = (a: Achievement) =>
  `/achievements/${a.id}-${a.side === 'creator' ? 'dot' : 'dash'}.webp`;

/** Where each user's already-shown achievements are kept (Supabase auth user metadata). */
export const SEEN_KEY = 'achievements_seen';
