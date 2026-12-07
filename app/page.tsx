'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import type { Creator } from '@/lib/types';
import type { PublicVideo } from '@/components/PublicMap';
import PosterTile from '@/components/PosterTile';
import ExploreVideos from '@/components/ExploreVideos';
import SiteNav from '@/components/SiteNav';
import BottomNav from '@/components/BottomNav';

// The home map is the same map the old /map page had (pins open the video), starting on Phoenix.
const FanMap = dynamic(() => import('@/components/FanMap'), { ssr: false });
const PHOENIX = { center: [33.4484, -112.074] as [number, number], zoom: 10 };

type NewCreator = Creator & { spots: number };

const VIDEO_FIELDS = '*, creators!inner(tiktok_username, display_name, avatar_url)';
// The map + Explore grid also need each creator's content types. content_types only exists once multi-types.sql
// has been run, so fall back to the older single column rather than lose the map.
const VIDEO_FIELDS_TYPES = '*, creators!inner(tiktok_username, display_name, avatar_url, content_type, content_types)';
const VIDEO_FIELDS_TYPES_OLD = '*, creators!inner(tiktok_username, display_name, avatar_url, content_type)';

/** Home screen: choose a view, plus Featured Locations, New POVs and New Creators. */
export default function Home() {
  const [featured, setFeatured] = useState<PublicVideo[] | null>(null);
  const [newPovs, setNewPovs] = useState<PublicVideo[] | null>(null);
  const [newCreators, setNewCreators] = useState<NewCreator[] | null>(null);
  /** "See all" on New Creators: every creator, newest first. Loaded the first time it's opened. */
  const [allCreators, setAllCreators] = useState<Creator[] | null>(null);
  const [showAllCreators, setShowAllCreators] = useState(false);
  const [mapVideos, setMapVideos] = useState<PublicVideo[] | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const supabase = getSupabase();

    const loadAll = (fields: string) => supabase.from('videos').select(fields).eq('hidden', false).eq('creators.hidden', false).not('lat', 'is', null)
      .order('created_at', { ascending: false }).order('posted_at', { ascending: false }).limit(1000);
    loadAll(VIDEO_FIELDS_TYPES).then(async ({ data, error }) => {
      if (error) ({ data } = await loadAll(VIDEO_FIELDS_TYPES_OLD));
      setMapVideos((data as unknown as PublicVideo[]) ?? []);
    });

    supabase.from('featured_locations').select(`slot, video:videos(*, creators(tiktok_username, display_name, avatar_url, hidden))`).order('slot')
      .then(({ data }) => setFeatured(
        ((data ?? []) as unknown as { video: PublicVideo | null }[])
          .map((r) => r.video).filter((v): v is PublicVideo => Boolean(v && v.lat !== null && !v.hidden && !(v.creators as { hidden?: boolean } | null)?.hidden)),
      ));

    supabase.from('videos').select(VIDEO_FIELDS)
      .eq('hidden', false).eq('creators.hidden', false).not('lat', 'is', null)
      .order('created_at', { ascending: false }).order('posted_at', { ascending: false }).limit(3)
      .then(({ data }) => setNewPovs((data as PublicVideo[]) ?? []));

    (async () => {
      const { data } = await supabase.from('creators').select('*').eq('hidden', false).order('created_at', { ascending: false }).limit(3);
      const rows = (data as Creator[]) ?? [];
      const withCounts = await Promise.all(rows.map(async (c) => {
        const { count } = await supabase.from('videos').select('id', { count: 'exact', head: true })
          .eq('creator_id', c.id).eq('hidden', false).not('lat', 'is', null);
        return { ...c, spots: count ?? 0 };
      }));
      setNewCreators(withCounts);
    })();
  }, []);

  async function toggleAllCreators() {
    const next = !showAllCreators;
    setShowAllCreators(next);
    if (next && allCreators === null && supabaseConfigured) {
      const { data } = await getSupabase().from('creators').select('*').eq('hidden', false).order('created_at', { ascending: false }).limit(500);
      setAllCreators((data as Creator[]) ?? []);
    }
  }

  // Spot counts for the full list come from the map videos already loaded, so "See all" costs one query.
  const creatorList: NewCreator[] | null = useMemo(() => {
    if (!showAllCreators) return newCreators;
    if (allCreators === null) return null;
    const counts = new Map<string, number>();
    for (const v of mapVideos ?? []) counts.set(v.creator_id, (counts.get(v.creator_id) ?? 0) + 1);
    return allCreators.map((c) => ({ ...c, spots: counts.get(c.id) ?? 0 }));
  }, [showAllCreators, newCreators, allCreators, mapVideos]);

  return (
    <>
    <SiteNav active="home" />
    <main className="flex-1 bg-cloud text-ink">
      {/* Color blocking: each section is a full-width band (frost, sun, ice, cloud), with the content kept to the page width. */}
      <div className="bg-frost">
      <div className="max-w-5xl mx-auto px-4 pb-10">
        {/* Hero: tagline, then the Phoenix map + newest pins, then search */}
        <header className="pt-8 sm:pt-12 pb-2">
          <h1 className="font-display font-bold tracking-tight leading-[1.05] whitespace-nowrap text-[clamp(1.4rem,6.4vw,3.75rem)]">
            Map It. Tap It. <span className="text-glacier">Live It.</span>
          </h1>

          <div className="mt-5">
            {/* Phoenix map with the newest pins beside it (a swipe row on phones), then search + category chips + the place list */}
            <FanMap home withList view={PHOENIX}>
              <div className="flex items-baseline justify-between mb-2">
                <p className="text-[11px] font-extrabold uppercase tracking-widest text-gray-500">New POVs</p>
                <Link href="/#explore" className="text-xs font-bold text-glacier hover:underline">See all →</Link>
              </div>
              {newPovs === null && <div className="h-16 rounded-2xl bg-white animate-pulse" />}
              {newPovs?.length === 0 && <p className="text-sm text-gray-500">No videos synced yet.</p>}
              <div className="flex gap-2.5 overflow-x-auto -mx-4 px-4 pb-1 lg:mx-0 lg:px-0 lg:flex-col lg:overflow-visible">
                {newPovs?.map((v) => <PovMini key={v.id} video={v} />)}
              </div>
            </FanMap>
          </div>
        </header>
      </div>
      </div>

      {/* POVGo Featured: the 3 featured slots, always on one line */}
      <div className="bg-sun-soft">
      <div className="max-w-5xl mx-auto px-4 py-10">
        <section id="explore" className="scroll-mt-4">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-2xl font-semibold">POVGo Featured</h2>
            <Link href="/" className="text-sm font-bold text-glacier hover:underline">See on map →</Link>
          </div>
          {featured === null && (
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              {[0, 1, 2].map((i) => <div key={i} className="rounded-2xl bg-white animate-pulse aspect-[4/5] sm:aspect-[4/3]" />)}
            </div>
          )}
          {featured?.length === 0 && <p className="text-sm text-gray-500">No featured spots yet.</p>}
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            {featured?.slice(0, 3).map((v, i) => <PosterTile key={v.id} video={v} rank={i + 1} />)}
          </div>
        </section>
      </div>
      </div>

      <div className="bg-ice">
      <div className="max-w-5xl mx-auto px-4 py-10">
        <section>
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-2xl font-semibold text-white">{showAllCreators ? 'All Creators' : 'New Creators'}</h2>
            <button type="button" onClick={toggleAllCreators} aria-expanded={showAllCreators}
              className="text-sm font-bold text-white hover:underline">
              {showAllCreators ? 'Show less' : 'See all →'}
            </button>
          </div>
          {creatorList === null && <Skeleton rows />}
          {creatorList?.length === 0 && <p className="text-sm text-white/90">No creators yet.</p>}
          <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {creatorList?.map((c) => (
              <li key={c.id}>
                <Link href={`/c/${c.tiktok_username}`}
                  className="card flex items-center gap-3 p-3 border-2 border-transparent hover:border-sun transition-colors">
                  <Avatar creator={c} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{c.display_name || c.tiktok_username}</p>
                    <p className="text-xs text-gray-500 truncate">@{c.tiktok_username} · {c.spots} spot{c.spots === 1 ? '' : 's'}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
      </div>

      <div className="bg-cloud">
      <div className="max-w-5xl mx-auto px-4 py-10">
        <ExploreVideos videos={mapVideos} />
      </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 pb-28">
        <footer className="pt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs font-semibold text-gray-500">
          <Link href="/signup" className="hover:text-ink">Become a creator</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-ink">Terms of Service</Link>
          <Link href="/admin" className="hover:text-ink">Admin</Link>
        </footer>
      </div>
    </main>
    <BottomNav active="explore" />
    </>
  );
}

function PovMini({ video }: { video: PublicVideo }) {
  return (
    <Link href={`/?focus=${video.id}`}
      className="card flex w-[220px] shrink-0 items-center gap-3 p-2.5 border-2 border-transparent hover:border-ice transition-colors lg:w-auto">
      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-ice to-frost">
        {video.cover_url && (
          <img src={video.cover_url} referrerPolicy="no-referrer" alt=""
            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
            className="absolute inset-0 h-full w-full object-cover" />
        )}
      </div>
      <div className="min-w-0">
        <p className="font-display text-base font-semibold leading-tight truncate">{video.place_name || 'Spot'}</p>
        <p className="text-xs font-bold text-gray-500 truncate">
          {[video.category, video.creators ? `@${video.creators.tiktok_username}` : null].filter(Boolean).join(' · ')}
        </p>
      </div>
    </Link>
  );
}

function Avatar({ creator }: { creator: Creator }) {
  const letter = (creator.display_name || creator.tiktok_username).charAt(0).toUpperCase();
  return (
    <div className="relative w-11 h-11 rounded-full bg-frost text-glacier font-bold flex items-center justify-center shrink-0 overflow-hidden">
      {letter}
      {creator.avatar_url && (
        <img src={creator.avatar_url} referrerPolicy="no-referrer" alt=""
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
          className="absolute inset-0 w-full h-full object-cover" />
      )}
    </div>
  );
}

function Skeleton({ rows }: { rows?: boolean }) {
  return (
    <div className={`grid gap-3 ${rows ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'}`}>
      {[0, 1, 2].map((i) => (
        <div key={i} className={`rounded-xl bg-white animate-pulse ${rows ? 'h-16' : 'aspect-[4/5]'}`} />
      ))}
    </div>
  );
}
