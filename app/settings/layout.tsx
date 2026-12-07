import type { Metadata } from 'next';

// Private page for a signed-in person: nothing here belongs in search results.
export const metadata: Metadata = { title: 'Account settings · POVGo', robots: { index: false, follow: false } };

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
