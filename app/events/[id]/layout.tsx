import type { Metadata } from 'next';

// Events are only for the people invited, so the page isn't indexed and has a plain title.
export const metadata: Metadata = { title: 'Event · POVGo', robots: { index: false, follow: false } };

export default function EventLayout({ children }: { children: React.ReactNode }) {
  return children;
}
