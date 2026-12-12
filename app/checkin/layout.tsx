import type { Metadata } from 'next';

// Uses your location and your account: keep it out of search results.
export const metadata: Metadata = { title: 'Check in · POVGo', robots: { index: false, follow: false } };

export default function CheckinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
