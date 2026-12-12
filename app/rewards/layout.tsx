import type { Metadata } from 'next';

// Personal page (your progress and prizes): keep it out of search results.
export const metadata: Metadata = { title: 'Rewards · POVGo', robots: { index: false, follow: false } };

export default function RewardsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
