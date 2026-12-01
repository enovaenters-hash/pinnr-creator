import type { Metadata } from 'next';

// A scratch page: nothing on it is saved, so there is nothing to index.
export const metadata: Metadata = { title: 'Map a creator · POVGo', robots: { index: false, follow: false } };

export default function CreatorLookupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
