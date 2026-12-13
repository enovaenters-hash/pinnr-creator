'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import SiteNav from '@/components/SiteNav';
import BottomNav from '@/components/BottomNav';
import { actionPhrase, claimDeadlineText, claimMissed, followNote, goalOf, needsFollow, type BoardRow } from '@/lib/rewards';
import { checkRewards, claimReward } from '@/components/RewardsWatcher';
import RewardsMap from '@/components/RewardsMap';

const CHECKIN_METERS = 150;
const DASH = '/achievements/dash-hyped.webp';

function meters(a: [number, number], b: [number, number]) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * /rewards: your prizes (with how to claim), then live rewards with your progress and spots left.
 * "Check in here" records a visit at the closest pinned spot, only if your phone is within 150m of it.
 */
export default function RewardsPage() {
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  const [check, setCheck] = useState<{ busy: boolean; text: string | null; ok?: boolean }>({ busy: false, text: null });
  const [claiming, setClaiming] = useState<string | null>(null);
  const [claimMsg, setClaimMsg] = useState<Record<string, { text: string; ok: boolean }>>({});
  const load = useCallback(async () => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    const { data: s } = await sb.auth.getSession();
    setSignedIn(Boolean(s.session));
    if (!s.session) { setRows([]); return; }
    await checkRewards();
    const { data, error } = await sb.rpc('rewards_board');
    setRows(error ? [] : ((data ?? []) as BoardRow[]));
  }, []);

  const [following, setFollowing] = useState<string | null>(null);
  const followNow = useCallback(async (r: BoardRow) => {
    if (!r.require_follow) return;
    setFollowing(r.id);
    const sb = getSupabase();
    const { data: s } = await sb.auth.getSession();
    const uid = s.session?.user.id;
    const { error } = uid ? await sb.from('follows').insert({ user_id: uid, creator_id: r.require_follow }) : { error: null };
    setFollowing(null);
    if (error && error.code !== '23505') { setClaimMsg((m) => ({ ...m, [r.id]: { ok: false, text: 'Couldn’t follow. Try again.' } })); return; }
    window.dispatchEvent(new Event('povgo:rewards-check'));
    load();
  }, [load]);

  const claim = useCallback(async (r: BoardRow) => {
    setClaiming(r.id);
    const res = await claimReward(r);
    setClaiming(null);
    setClaimMsg((m) => ({ ...m, [r.id]: res }));
    load();
    return res;
  }, [load]);

  useEffect(() => {
    load();
    const on = () => load();
    window.addEventListener('povgo:rewards-changed', on);
    return () => window.removeEventListener('povgo:rewards-changed', on);
  }, [load]);

  useEffect(() => {
    if (rows && location.hash === '#prizes') document.getElementById('prizes')?.scrollIntoView({ block: 'start' });
  }, [rows]);

  const checkIn = () => {
    if (!('geolocation' in navigator)) { setCheck({ busy: false, text: 'This browser can’t share your location.' }); return; }
    setCheck({ busy: true, text: 'Finding you…' });
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const me: [number, number] = [pos.coords.latitude, pos.coords.longitude];
      const sb = getSupabase();
      // Rewards at places from a Google Maps link (no video there yet): the server checks the distance.
      const { data: placeHits } = await sb.rpc('reward_check_in', { lat: me[0], lng: me[1] });
      const hit = ((placeHits ?? []) as { place: string }[])[0];
      if (hit) {
        setCheck({ busy: false, ok: true, text: `Checked in at ${hit.place}!` });
        window.dispatchEvent(new Event('povgo:rewards-check'));
        setTimeout(load, 1200);
        return;
      }
      const d = 0.004;
      const { data } = await sb.from('videos').select('id, place_name, address, lat, lng')
        .gte('lat', me[0] - d).lte('lat', me[0] + d).gte('lng', me[1] - d).lte('lng', me[1] + d).limit(200);
      type V = { id: string; place_name: string | null; address: string | null; lat: number; lng: number };
      const near = ((data ?? []) as V[]).map((v) => ({ v, m: meters(me, [v.lat, v.lng]) })).sort((a, b) => a.m - b.m)[0];
      if (!near || near.m > CHECKIN_METERS + Math.min(pos.coords.accuracy || 0, 100)) {
        setCheck({ busy: false, text: 'You’re not at a POVGo spot right now. Check in when you’re there.' });
        return;
      }
      const { error } = await sb.from('visits').upsert({ video_id: near.v.id }, { onConflict: 'user_id,video_id', ignoreDuplicates: true });
      if (error) { setCheck({ busy: false, text: 'Couldn’t check you in. Try again.' }); return; }
      setCheck({ busy: false, ok: true, text: `Checked in at ${near.v.place_name || near.v.address || 'this spot'}!` });
      window.dispatchEvent(new Event('povgo:rewards-check'));
      setTimeout(load, 1200);
    }, (err) => {
      setCheck({ busy: false, text: err.code === 1 ? 'Location is off for POVGo. Turn it on in your browser settings to check in.' : 'Couldn’t find your location. Try again.' });
    }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  };

  const won = (rows ?? []).filter((r) => r.won);
  const live = (rows ?? []).filter((r) => !r.won && r.live);
  const hasVisit = live.some((r) => r.action === 'visit_spot' || r.action === 'visit_count');

  return (
    <>
      <SiteNav compact />
      <main className="flex-1 bg-cloud text-ink">
        <div className="mx-auto max-w-lg px-4 pt-6 pb-28 space-y-5">
          <header className="flex items-center gap-3">
            <img src={DASH} alt="" width={52} height={52} className="h-[52px] w-[52px] rounded-full border-[3px] border-sun bg-white object-cover" />
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold">Rewards</h1>
              <p className="text-sm text-gray-500">Be one of the first to do it, and win.</p>
            </div>
          </header>

          {signedIn === false && (
            <p className="rounded-2xl bg-white p-4 text-sm font-bold shadow-sm"><Link href="/login?next=/rewards" className="text-glacier">Sign in</Link> to join rewards and see your prizes.</p>
          )}
          {signedIn && rows === null && <p className="text-sm text-gray-500">Loading…</p>}

          {won.length > 0 && (
            <section id="prizes" className="space-y-3 scroll-mt-20">
              <h2 className="text-lg font-black">Your prizes</h2>
              {won.map((r) => (
                <div key={r.id} className="rounded-2xl bg-white p-4 shadow-sm ring-2 ring-sun">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-sun px-2.5 py-0.5 text-[11px] font-black">WON</span>
                    <p className="font-black">{r.title}</p>
                    <span className={`ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${r.sent_at ? 'bg-green-100 text-green-800' : claimMissed(r) && !r.claimed_at ? 'bg-gray-100 text-gray-500' : 'bg-frost text-glacier'}`}>{r.sent_at ? 'Sent ✓' : r.claimed_at ? 'Claim sent' : claimMissed(r) ? 'Expired' : 'To claim'}</span>
                  </div>
                  <p className="mt-1 text-[15px] font-extrabold">{r.prize}</p>
                  <p className="mt-3 text-[11px] font-black tracking-wide text-ink/55">HOW TO CLAIM</p>
                  <p className="whitespace-pre-line rounded-2xl bg-frost px-3.5 py-2.5 text-sm font-bold leading-snug">{r.claim_how}</p>
                  {claimMissed(r) && <p className="mt-3 rounded-xl bg-gray-100 px-3 py-2 text-[13px] font-bold text-gray-600">Claim deadline passed ({new Date(r.claim_deadline!).toLocaleDateString([], { month: 'short', day: 'numeric' })}).</p>}
                  {!r.sent_at && !r.claimed_at && !claimMissed(r) && r.claim_deadline && <p className="mt-3 text-[13px] font-extrabold text-ink">⏰ {claimDeadlineText(r)}</p>}
                  {!r.sent_at && !r.claimed_at && !claimMissed(r) && (
                    <button type="button" onClick={() => claim(r)} disabled={claiming === r.id}
                      className="mt-3 w-full rounded-full bg-sun py-2 text-[14px] font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">{claiming === r.id ? 'Claiming…' : 'Claim reward'}</button>
                  )}
                  {claimMsg[r.id] && <p role="status" className={`mt-2 text-[13px] font-bold ${claimMsg[r.id].ok ? 'text-green-800' : 'text-ink/75'}`}>{claimMsg[r.id].text}</p>}
                  {r.won_at && <p className="mt-2 text-xs text-gray-500">Won {new Date(r.won_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}{r.claimed_at && !r.sent_at ? ` · claim sent ${new Date(r.claimed_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}</p>}
                </div>
              ))}
            </section>
          )}

          {hasVisit && (
            <section className="rounded-2xl bg-ink p-4 text-white shadow-sm">
              <p className="font-black">At a spot right now?</p>
              <p className="text-sm text-white/75">Check in to count your visit. Your phone needs to be there.</p>
              <button type="button" disabled={check.busy} onClick={checkIn}
                className="mt-3 rounded-full bg-sun px-5 py-2 text-sm font-extrabold text-ink shadow-[0_2px_0_#E0B41C]">{check.busy ? 'Checking…' : 'Check in here'}</button>
              {check.text && <p role="status" className={`mt-2 text-sm font-bold ${check.ok ? 'text-sun' : 'text-white/85'}`}>{check.text}</p>}
            </section>
          )}

          {signedIn && rows && rows.length > 0 && <RewardsMap rows={rows} onClaim={claim} />}

          {signedIn && rows !== null && (
            <section className="space-y-3">
              <h2 className="text-lg font-black">Live rewards</h2>
              {live.length === 0 && (
                <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
                  <img src={DASH} alt="" width={40} height={40} className="h-10 w-10 rounded-full bg-frost object-cover" />
                  <p className="text-sm font-bold text-ink/80">No live rewards right now. You&apos;ll get a Ping when the next one drops.</p>
                </div>
              )}
              {live.map((r) => {
                const goal = goalOf(r);
                const have = Math.min(r.progress, goal);
                const left = Math.max(0, r.winners_max - Number(r.winners));
                return (
                  <div key={r.id} className="rounded-2xl bg-white p-4 shadow-sm">
                    <div className="flex items-start gap-2">
                      <p className="flex-1 font-black">{r.title}</p>
                      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${left ? 'bg-sun/50' : 'bg-gray-100 text-gray-600'}`}>{left ? `${left} of ${r.winners_max} left` : 'All won'}</span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-ink/80">First {r.winners_max} to {actionPhrase(r.action, r.threshold, r.target_label).replace(/^./, (c) => c.toLowerCase())} win:</p>
                    <p className="text-[15px] font-extrabold">{r.prize}</p>
                    <div className="mt-3 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-frost" aria-hidden="true">
                        <div className="h-full rounded-full bg-sun transition-all" style={{ width: `${(have / goal) * 100}%` }} />
                      </div>
                      <span className="text-xs font-extrabold text-ink/70">{have} of {goal}</span>
                    </div>
                    {r.require_follow && (
                      <div className={`mt-3 flex items-center gap-2 rounded-2xl px-3 py-2 text-[13px] font-extrabold ${needsFollow(r) ? 'bg-sun/40' : 'bg-green-50 text-green-800'}`}>
                        <span className="flex-1">{needsFollow(r) ? `🔒 ${followNote(r)}` : `✓ You follow ${r.follow_handle || 'the creator'}`}</span>
                        {needsFollow(r) && (
                          <button type="button" onClick={() => followNow(r)} disabled={following === r.id} className="shrink-0 rounded-full bg-ink px-3 py-1 text-[12px] font-extrabold text-white">{following === r.id ? '…' : 'Follow'}</button>
                        )}
                      </div>
                    )}
                    <button type="button" onClick={() => claim(r)} disabled={claiming === r.id || !left}
                      className={`mt-3 w-full rounded-full py-2 text-[14px] font-extrabold ${left ? 'bg-sun text-ink shadow-[0_2px_0_#E0B41C]' : 'bg-gray-100 text-gray-400'}`}>
                      {claiming === r.id ? 'Checking…' : left ? 'Claim reward' : 'All prizes taken'}
                    </button>
                    {claimMsg[r.id] && <p role="status" className={`mt-2 text-[13px] font-bold ${claimMsg[r.id].ok ? 'text-green-800' : 'text-ink/75'}`}>{claimMsg[r.id].text}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                      {r.ends_at && <span>Ends {new Date(r.ends_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>}
                      {claimDeadlineText(r) && <span>⏰ {claimDeadlineText(r)}</span>}
                      {r.audience !== 'all' && <span>{r.audience === 'fans' ? 'Fans only' : 'Creators only'}</span>}
                      {r.target_video && <Link href={`/?focus=${r.target_video}`} className="ml-auto font-extrabold text-glacier">View spot</Link>}
                      {!r.target_video && r.target_lat !== null && r.target_lng !== null && (
                        <a href={r.target_url || `https://www.google.com/maps/search/?api=1&query=${r.target_lat},${r.target_lng}`} target="_blank" rel="noreferrer" className="ml-auto font-extrabold text-glacier">Open in Maps</a>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      </main>
      <BottomNav />
    </>
  );
}
