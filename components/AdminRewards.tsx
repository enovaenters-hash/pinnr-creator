'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { inputClass } from '@/components/AuthCard';
import { REWARD_ACTIONS, ACH_CHOICES, actionDef, actionPhrase, type RewardAction } from '@/lib/rewards';

type Reward = {
  id: string; title: string; action: RewardAction; target_creator: string | null; target_video: string | null;
  target_achievement: string | null; target_name: string | null; target_address: string | null;
  target_lat: number | null; target_lng: number | null; target_url: string | null; threshold: number; winners_max: number; audience: 'all' | 'fans' | 'creators';
  prize: string; claim_how: string; starts_at: string; ends_at: string | null; active: boolean; created_at: string;
  claim_by?: string | null; claim_days?: number | null; require_follow?: string | null;
};
type Winner = { reward_id: string; user_id: string; name: string | null; email: string | null; won_at: string; sent_at: string | null; claimed_at?: string | null };
type Creator = { id: string; tiktok_username: string; display_name: string | null };
type Spot = { id: string; place_name: string | null; address: string | null; creators: { tiktok_username: string } | null };

const BLANK = {
  title: '', action: 'save_count' as RewardAction, target_creator: '', require_follow: '', target_video: '', target_achievement: 'certified-star',
  threshold: 5, winners_max: 10, audience: 'all' as Reward['audience'], prize: '', claim_how: '', ends_at: '',
  claim_mode: 'none' as 'none' | 'date' | 'days', claim_by: '', claim_days: 7,
};
const field = 'block text-xs font-bold text-gray-600 mb-1';
const area = 'w-full px-4 py-2.5 border-2 border-gray-200 rounded-2xl text-sm text-ink bg-white focus:outline-none focus:border-ice focus:ring-4 focus:ring-frost';

/**
 * Admin > Rewards: "the first X people who do Y win". Pick one of 10 actions, set the terms, the prize and how
 * to claim it. Winners are picked by the database in the order they qualify (supabase/rewards.sql). See who won
 * and mark prizes as sent.
 */
export default function AdminRewards() {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [winners, setWinners] = useState<Winner[]>([]);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [f, setF] = useState(BLANK);
  // The reward being edited (null = making a new one).
  const [editing, setEditing] = useState<Reward | null>(null);
  const formRef = useRef<HTMLElement>(null);
  const [spotQ, setSpotQ] = useState('');
  // A spot can be one that's already on POVGo, or any place from a Google Maps link.
  const [spotMode, setSpotMode] = useState<'existing' | 'link'>('existing');
  const [link, setLink] = useState('');
  const [place, setPlace] = useState<{ name: string; address: string | null; lat: number; lng: number; url: string } | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkErr, setLinkErr] = useState<string | null>(null);

  async function readLink() {
    setLinkErr(null); setPlace(null);
    if (!link.trim()) { setLinkErr('Paste a Google Maps link first.'); return; }
    setLinkBusy(true);
    try {
      const { data: s } = await getSupabase().auth.getSession();
      const res = await fetch('/api/admin/maps-link', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token ?? ''}` },
        body: JSON.stringify({ url: link.trim() }),
      });
      const j = await res.json();
      if (!res.ok) { setLinkErr(j.error || 'Couldn’t read that link.'); return; }
      setPlace({ name: j.name || '', address: j.address ?? null, lat: j.lat, lng: j.lng, url: j.url });
    } catch { setLinkErr('Couldn’t read that link. Try again.'); } finally { setLinkBusy(false); }
  }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [ready, setReady] = useState(true);

  const load = useCallback(async () => {
    const sb = getSupabase();
    const [r, w, c, s] = await Promise.all([
      sb.from('rewards').select('*').order('created_at', { ascending: false }),
      sb.from('reward_winners').select('*').order('won_at', { ascending: true }),
      sb.from('creators').select('id, tiktok_username, display_name').order('tiktok_username'),
      sb.from('videos').select('id, place_name, address, creators(tiktok_username)').not('lat', 'is', null).order('created_at', { ascending: false }).limit(2000),
    ]);
    if (r.error) { setReady(false); return; }
    setReady(true);
    setRewards((r.data ?? []) as Reward[]);
    setWinners((w.data ?? []) as Winner[]);
    setCreators((c.data ?? []) as Creator[]);
    setSpots((s.data ?? []) as unknown as Spot[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const def = actionDef(f.action)!;
  // Once someone has won, the challenge itself (what to do, where, how many) can't change under them.
  const lockedCore = Boolean(editing && winners.some((w) => w.reward_id === editing.id));
  const lockCls = lockedCore ? 'pointer-events-none opacity-60' : '';
  const set = <K extends keyof typeof BLANK>(k: K, v: (typeof BLANK)[K]) => setF((x) => ({ ...x, [k]: v }));

  const spotLabel = (s: Spot) => `${s.place_name || s.address || 'Spot'}${s.creators ? ` · @${s.creators.tiktok_username}` : ''}`;
  const spotMatches = useMemo(() => {
    const q = spotQ.trim().toLowerCase();
    const seen = new Set<string>();
    return spots.filter((s) => {
      const key = (s.place_name || s.address || '').toLowerCase();
      if (!key || seen.has(key + s.creators?.tiktok_username)) return false;
      seen.add(key + s.creators?.tiktok_username);
      return !q || spotLabel(s).toLowerCase().includes(q);
    }).slice(0, 60);
  }, [spots, spotQ]);

  const targetName = (r: { action: string; target_creator: string | null; target_video: string | null; target_achievement: string | null }) => {
    const t = actionDef(r.action)?.target;
    // Terms read the way users see them: creators by TikTok handle.
    if (t === 'creator') { const c = creators.find((x) => x.id === r.target_creator); return c ? `@${c.tiktok_username}` : null; }
    if (t === 'spot') {
      if ('target_name' in r && (r as Reward).target_name) return (r as Reward).target_name;
      const s = spots.find((x) => x.id === r.target_video); return s ? (s.place_name || s.address) : null;
    }
    if (t === 'achievement') return r.target_achievement;
    return null;
  };
  const handleOf = (id?: string | null) => { const c = id ? creators.find((x) => x.id === id) : null; return c ? `@${c.tiktok_username}` : null; };
  const terms = (r: { action: string; threshold: number; winners_max: number; target_creator: string | null; target_video: string | null; target_achievement: string | null; require_follow?: string | null }) =>
    `First ${r.winners_max} to ${actionPhrase(r.action, r.threshold, targetName(r)).replace(/^./, (c) => c.toLowerCase())} win`
    + (r.require_follow && handleOf(r.require_follow) ? ` (must follow ${handleOf(r.require_follow)})` : '');

  async function save() {
    setMsg(null);
    if (!f.title.trim()) { setMsg({ text: 'Give the reward a title.', ok: false }); return; }
    if (!f.prize.trim()) { setMsg({ text: 'Describe the prize.', ok: false }); return; }
    if (!f.claim_how.trim()) { setMsg({ text: 'Add how winners claim the prize.', ok: false }); return; }
    if (f.claim_mode === 'date' && !f.claim_by) { setMsg({ text: 'Pick the claim deadline date.', ok: false }); return; }
    if (def.target === 'creator' && !f.target_creator) { setMsg({ text: 'Pick the creator.', ok: false }); return; }
    if (def.target === 'spot' && spotMode === 'existing' && !f.target_video) { setMsg({ text: 'Pick the spot.', ok: false }); return; }
    if (def.target === 'spot' && spotMode === 'link' && (!place || !place.name.trim())) { setMsg({ text: 'Read a Google Maps link and give the place a name.', ok: false }); return; }
    if (editing) {
      const n = winners.filter((w) => w.reward_id === editing.id).length;
      if (Math.round(f.winners_max) < n) { setMsg({ text: `${n} people have already won, so winners can't go below ${n}.`, ok: false }); return; }
    }
    setBusy(true);
    const row = {
      ...(f.require_follow ? { require_follow: f.require_follow } : {}),
      title: f.title.trim().slice(0, 80), action: f.action,
      target_creator: def.target === 'creator' ? f.target_creator : null,
      target_video: def.target === 'spot' && spotMode === 'existing' ? f.target_video : null,
      ...(def.target === 'spot' && spotMode === 'link' && place
        ? { target_name: place.name.trim().slice(0, 120), target_address: place.address, target_lat: place.lat, target_lng: place.lng, target_url: place.url }
        : {}),
      target_achievement: def.target === 'achievement' ? f.target_achievement : null,
      threshold: def.counts ? Math.min(1000, Math.max(1, Math.round(f.threshold) || 1)) : 1,
      winners_max: Math.min(10000, Math.max(1, Math.round(f.winners_max) || 1)),
      audience: def.creatorsOnly ? 'creators' : f.audience,
      prize: f.prize.trim().slice(0, 300), claim_how: f.claim_how.trim().slice(0, 800),
      ends_at: f.ends_at ? new Date(`${f.ends_at}T23:59:59`).toISOString() : null,
      claim_by: f.claim_mode === 'date' && f.claim_by ? new Date(`${f.claim_by}T23:59:59`).toISOString() : null,
      claim_days: f.claim_mode === 'days' ? Math.min(365, Math.max(1, Math.round(f.claim_days) || 1)) : null,
      active: true,
    };
    if (editing) {
      // Editing: write every field (so cleared ones are really cleared). Winners keep their prizes.
      const spotLink = def.target === 'spot' && spotMode === 'link' && place;
      const upd: Record<string, unknown> = {
        ...row,
        require_follow: f.require_follow || null,
        target_name: spotLink ? place.name.trim().slice(0, 120) : null,
        target_address: spotLink ? place.address : null,
        target_lat: spotLink ? place.lat : null,
        target_lng: spotLink ? place.lng : null,
        target_url: spotLink ? place.url : null,
        active: editing.active,
      };
      // With winners, the challenge itself is locked, so nothing there changes.
      if (lockedCore) { for (const k of ['action', 'target_creator', 'target_video', 'target_achievement', 'target_name', 'target_address', 'target_lat', 'target_lng', 'target_url', 'threshold']) delete upd[k]; }
      // A changed challenge starts counting from now, so old activity doesn't win it instantly.
      const changed = !lockedCore && (editing.action !== row.action || editing.target_creator !== row.target_creator || editing.target_video !== row.target_video
        || editing.target_achievement !== row.target_achievement || editing.threshold !== row.threshold || (editing.target_lat ?? null) !== (upd.target_lat ?? null) || (editing.target_lng ?? null) !== (upd.target_lng ?? null));
      if (changed) upd.starts_at = new Date().toISOString();
      const { error } = await getSupabase().from('rewards').update(upd).eq('id', editing.id);
      setBusy(false);
      if (error) { setMsg({ text: error.message, ok: false }); return; }
      setMsg({ text: changed ? 'Saved. The challenge changed, so it counts from now.' : 'Saved. Changes show right away.', ok: true });
      stopEditing(false);
      load();
      return;
    }
    const { error } = await getSupabase().from('rewards').insert(row);
    setBusy(false);
    if (error) { setMsg({ text: error.message, ok: false }); return; }
    setMsg({ text: 'Reward is live. People get a Ping, and it shows on the Rewards page.', ok: true });
    setF(BLANK); setSpotQ(''); setLink(''); setPlace(null); setSpotMode('existing');
    load();
  }

  const dateInput = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-CA') : '');
  function startEdit(r: Reward) {
    const hasPlace = r.target_lat != null && r.target_lng != null && !r.target_video;
    setEditing(r); setMsg(null);
    setF({
      title: r.title, action: r.action, target_creator: r.target_creator ?? '', require_follow: r.require_follow ?? '', target_video: r.target_video ?? '',
      target_achievement: r.target_achievement ?? 'certified-star', threshold: r.threshold, winners_max: r.winners_max, audience: r.audience,
      prize: r.prize, claim_how: r.claim_how, ends_at: dateInput(r.ends_at),
      claim_mode: r.claim_by ? 'date' : r.claim_days ? 'days' : 'none', claim_by: dateInput(r.claim_by ?? null), claim_days: r.claim_days ?? 7,
    });
    setSpotQ(''); setLink('');
    setSpotMode(hasPlace ? 'link' : 'existing');
    setPlace(hasPlace ? { name: r.target_name ?? '', address: r.target_address, lat: r.target_lat as number, lng: r.target_lng as number, url: r.target_url ?? '' } : null);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }
  function stopEditing(clearMsg = true) {
    setEditing(null); setF(BLANK); setSpotQ(''); setLink(''); setPlace(null); setSpotMode('existing');
    if (clearMsg) setMsg(null);
  }

  async function setActive(r: Reward, active: boolean) {
    await getSupabase().from('rewards').update({ active }).eq('id', r.id);
    load();
  }
  async function remove(r: Reward) {
    if (!window.confirm(`Delete "${r.title}" and its winner list?`)) return;
    await getSupabase().from('rewards').delete().eq('id', r.id);
    load();
  }
  async function markSent(w: Winner, sent: boolean) {
    await getSupabase().from('reward_winners').update({ sent_at: sent ? new Date().toISOString() : null }).eq('reward_id', w.reward_id).eq('user_id', w.user_id);
    setWinners((ws) => ws.map((x) => (x.reward_id === w.reward_id && x.user_id === w.user_id ? { ...x, sent_at: sent ? new Date().toISOString() : null } : x)));
  }

  if (!ready) return <p className="text-sm text-gray-600">Rewards need <code>supabase/rewards.sql</code> run in Supabase first.</p>;

  const preview = f.title.trim()
    ? `${terms({ ...f, require_follow: f.require_follow || null, target_creator: f.target_creator || null, target_video: f.target_video || null, target_achievement: f.target_achievement, threshold: def.counts ? f.threshold : 1 })}: ${f.prize.trim() || '…'}`
      + (f.claim_mode === 'date' && f.claim_by ? ` · Claim by ${new Date(`${f.claim_by}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}`
        : f.claim_mode === 'days' ? ` · Claim within ${f.claim_days} day${f.claim_days === 1 ? '' : 's'} of winning` : '')
    : '';

  return (
    <div className="space-y-6">
      <section ref={formRef} className="rounded-2xl bg-white p-5 shadow-sm scroll-mt-20">
        <h2 className="text-lg font-black">{editing ? `Edit reward: ${editing.title}` : 'New reward'}</h2>
        <p className="mb-4 text-xs text-gray-500">{editing
          ? (lockedCore ? 'Someone has already won, so what to do, where and how many are locked. You can still change the title, prize, how to claim, winners, deadline and end date.'
            : 'Change anything. If you change what people have to do, it starts counting from now.')
          : 'The first people to do it win, in the order they qualify. Only what they do after the reward goes live counts (achievements count any time).'}</p>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className={field}>Title</span>
            <input className={inputClass} value={f.title} maxLength={80} placeholder="Taco Tuesday challenge" onChange={(e) => set('title', e.target.value)} /></label>

          <label className="sm:col-span-2"><span className={field}>What do they have to do?</span>
            <select className={inputClass} value={f.action} disabled={lockedCore} onChange={(e) => set('action', e.target.value as RewardAction)}>
              {REWARD_ACTIONS.map((a, i) => <option key={a.id} value={a.id}>{i + 1}. {a.label}</option>)}
            </select>
            <span className="mt-1 block text-xs text-gray-500">{def.hint}</span></label>

          {def.target === 'creator' && (
            <label className={`sm:col-span-2 ${lockCls}`}><span className={field}>Which creator?</span>
              <select className={inputClass} disabled={lockedCore} value={f.target_creator} onChange={(e) => set('target_creator', e.target.value)}>
                <option value="">Pick a creator…</option>
                {creators.map((c) => <option key={c.id} value={c.id}>{c.display_name ? `${c.display_name} (@${c.tiktok_username})` : `@${c.tiktok_username}`}</option>)}
              </select></label>
          )}
          {def.target === 'spot' && (
            <div className={`sm:col-span-2 ${lockCls}`}><span className={field}>Which spot?</span>
              <div className="mb-2 inline-flex max-w-full flex-wrap rounded-2xl bg-cloud p-1 text-xs font-extrabold" role="tablist" aria-label="Spot source">
                {([['existing', 'On POVGo'], ['link', 'New place (Google Maps link)']] as const).map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={spotMode === k} onClick={() => setSpotMode(k)}
                    className={`rounded-full px-3 py-1.5 ${spotMode === k ? 'bg-ink text-white' : 'text-ink/70'}`}>{l}</button>
                ))}
              </div>
              {spotMode === 'existing' ? (
                <>
                  <input className={inputClass} value={spotQ} placeholder="Search spots" onChange={(e) => setSpotQ(e.target.value)} />
                  <ul className="mt-2 max-h-56 overflow-y-auto rounded-2xl border-2 border-gray-200 bg-white" role="listbox" aria-label="Spots">
                    {spotMatches.length === 0 && <li className="px-4 py-3 text-sm text-gray-500">No spots match. Try a New place link instead.</li>}
                    {spotMatches.map((s) => (
                      <li key={s.id} role="option" aria-selected={f.target_video === s.id}>
                        <button type="button" onClick={() => set('target_video', s.id)}
                          className={`flex w-full items-center gap-2 border-b border-gray-100 px-4 py-2.5 text-left text-sm last:border-0 ${f.target_video === s.id ? 'bg-sun/40 font-extrabold' : 'hover:bg-frost'}`}>
                          <span className="min-w-0 flex-1 truncate">{s.place_name || s.address || 'Spot'}</span>
                          {s.creators && <span className="shrink-0 text-xs text-gray-500">@{s.creators.tiktok_username}</span>}
                          {f.target_video === s.id && <span aria-hidden="true">✓</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <div className="flex gap-2">
                    <input className={inputClass} value={link} placeholder="https://maps.app.goo.gl/…" onChange={(e) => setLink(e.target.value)} />
                    <button type="button" onClick={readLink} disabled={linkBusy} className="shrink-0 rounded-full bg-ink px-4 text-sm font-extrabold text-white">{linkBusy ? 'Reading…' : 'Use link'}</button>
                  </div>
                  <p className="mt-1 text-xs text-gray-500">In Google Maps, open the place, tap Share, then Copy link.</p>
                  {linkErr && <p className="mt-1 text-xs text-red-600">{linkErr}</p>}
                  {place && (
                    <div className="mt-2 rounded-2xl bg-frost p-3">
                      <label className="block"><span className={field}>Place name (users see this)</span>
                        <input className={inputClass} value={place.name} maxLength={120} placeholder="Name of the place" onChange={(e) => setPlace({ ...place, name: e.target.value })} /></label>
                      <p className="mt-2 text-xs text-ink/70">{place.address || 'Address not found'} · {place.lat.toFixed(5)}, {place.lng.toFixed(5)} · <a href={place.url} target="_blank" rel="noreferrer" className="font-bold text-glacier">Check on Google Maps</a></p>
                      <p className="mt-1 text-xs text-ink/60">Check-ins count within 150 m of this point; creator videos within about 90 m.</p>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          {def.target === 'achievement' && (
            <label className={`sm:col-span-2 ${lockCls}`}><span className={field}>Which achievement?</span>
              <select className={inputClass} disabled={lockedCore} value={f.target_achievement} onChange={(e) => set('target_achievement', e.target.value)}>
                {ACH_CHOICES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
          )}

          <label className="sm:col-span-2"><span className={field}>Must also follow (optional)</span>
            <select className={inputClass} value={f.require_follow} onChange={(e) => set('require_follow', e.target.value)}>
              <option value="">No follow needed</option>
              {creators.map((c) => <option key={c.id} value={c.id}>{c.display_name ? `${c.display_name} (@${c.tiktok_username})` : `@${c.tiktok_username}`}</option>)}
            </select>
            <span className="mt-1 block text-xs text-gray-500">Only fans of this creator can win. People who don&apos;t follow them yet see a Follow button and can&apos;t claim until they do.</span></label>

          {def.counts && (
            <label><span className={field}>X (how many)</span>
              <input type="number" min={1} max={1000} className={inputClass} disabled={lockedCore} value={f.threshold} onChange={(e) => set('threshold', Number(e.target.value))} /></label>
          )}
          <label><span className={field}>Number of winners</span>
            <input type="number" min={editing ? Math.max(1, winners.filter((w) => w.reward_id === editing.id).length) : 1} max={10000} className={inputClass} value={f.winners_max} onChange={(e) => set('winners_max', Number(e.target.value))} /></label>
          <label><span className={field}>Who can win?</span>
            <select className={inputClass} value={def.creatorsOnly ? 'creators' : f.audience} disabled={def.creatorsOnly} onChange={(e) => set('audience', e.target.value as Reward['audience'])}>
              <option value="all">Everyone</option><option value="fans">Fans only</option><option value="creators">Creators only</option>
            </select></label>
          <label><span className={field}>Ends (optional)</span>
            <input type="date" className={inputClass} value={f.ends_at} onChange={(e) => set('ends_at', e.target.value)} /></label>

          <label><span className={field}>Claim deadline</span>
            <select className={inputClass} value={f.claim_mode} onChange={(e) => set('claim_mode', e.target.value as typeof f.claim_mode)}>
              <option value="none">No deadline</option><option value="date">By a date</option><option value="days">Days after winning</option>
            </select></label>
          {f.claim_mode === 'date' && (
            <label><span className={field}>Claim by</span>
              <input type="date" className={inputClass} value={f.claim_by} onChange={(e) => set('claim_by', e.target.value)} /></label>
          )}
          {f.claim_mode === 'days' && (
            <label><span className={field}>Days to claim after winning</span>
              <input type="number" min={1} max={365} className={inputClass} value={f.claim_days} onChange={(e) => set('claim_days', Number(e.target.value))} /></label>
          )}
          {f.claim_mode !== 'none' && (
            <p className="text-xs text-gray-500 sm:col-span-2">Winners must tap Claim reward by then. After that, the Claim button turns off and they see "Claim deadline passed".</p>
          )}

          <label className="sm:col-span-2"><span className={field}>Prize (everyone sees this)</span>
            <textarea className={area} rows={2} maxLength={300} value={f.prize} placeholder="$25 Al Rahma gift card" onChange={(e) => set('prize', e.target.value)} /></label>
          <label className="sm:col-span-2"><span className={field}>How to claim (only winners see this)</span>
            <textarea className={area} rows={3} maxLength={800} value={f.claim_how} placeholder="DM @povgosocial on Instagram with a screenshot of this page. We'll send your gift card within 3 days." onChange={(e) => set('claim_how', e.target.value)} /></label>
        </div>
        {preview && <p className="mt-4 rounded-2xl bg-frost px-4 py-3 text-sm font-bold text-ink">{preview}</p>}
        <div className="mt-4 flex items-center gap-3">
          <button type="button" disabled={busy} onClick={save} className="btn-sun px-6 py-2.5 text-sm">{busy ? 'Saving…' : editing ? 'Save changes' : 'Go live'}</button>
          {editing && <button type="button" onClick={() => stopEditing()} className="rounded-full bg-gray-100 px-5 py-2.5 text-sm font-bold">Cancel</button>}
          {msg && <p className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-black">Rewards ({rewards.length})</h2>
        {rewards.length === 0 && <p className="text-sm text-gray-500">No rewards yet.</p>}
        {rewards.map((r) => {
          const ws = winners.filter((w) => w.reward_id === r.id);
          const ended = !r.active || (r.ends_at && new Date(r.ends_at) < new Date());
          const full = ws.length >= r.winners_max;
          const status = full ? 'Full' : ended ? 'Ended' : 'Live';
          return (
            <div key={r.id} className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-black">{r.title}
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${status === 'Live' ? 'bg-green-100 text-green-800' : status === 'Full' ? 'bg-sun/50 text-ink' : 'bg-gray-100 text-gray-600'}`}>{status}</span>
                    <span className="ml-1 rounded-full bg-frost px-2 py-0.5 text-[11px] font-extrabold text-glacier">{r.audience === 'all' ? 'Everyone' : r.audience === 'fans' ? 'Fans' : 'Creators'}</span>
                  </p>
                  <p className="text-sm text-gray-700">{terms(r)}: {r.prize}</p>
                  <p className="mt-1 text-xs text-gray-500">How to claim: {r.claim_how}</p>
                  <p className="text-xs text-gray-500">{ws.length} of {r.winners_max} winners · started {new Date(r.starts_at).toLocaleDateString()}{r.ends_at ? ` · ends ${new Date(r.ends_at).toLocaleDateString()}` : ''}{r.claim_by ? ` · claim by ${new Date(r.claim_by).toLocaleDateString()}` : r.claim_days ? ` · claim within ${r.claim_days} day${r.claim_days === 1 ? '' : 's'}` : ''}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => startEdit(r)} className="rounded-full bg-frost px-3 py-1.5 text-xs font-bold text-glacier">Edit</button>
                  {r.active
                    ? <button type="button" onClick={() => setActive(r, false)} className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold">End now</button>
                    : <button type="button" onClick={() => setActive(r, true)} className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold">Reopen</button>}
                  <button type="button" onClick={() => remove(r)} className="rounded-full bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700">Delete</button>
                </div>
              </div>
              {ws.length > 0 && (
                <table className="mt-3 w-full text-left text-sm">
                  <thead><tr className="text-xs text-gray-500"><th className="py-1">#</th><th>Winner</th><th className="hidden sm:table-cell">Email</th><th>Won</th><th>Claimed</th><th>Sent</th></tr></thead>
                  <tbody>
                    {ws.map((w, i) => (
                      <tr key={w.user_id} className="border-t border-gray-100">
                        <td className="py-1.5 pr-2 text-gray-500">{i + 1}</td>
                        <td className="font-bold">{w.name || 'Unnamed'}</td>
                        <td className="hidden sm:table-cell text-gray-600">{w.email}</td>
                        <td className="text-gray-600">{new Date(w.won_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                        {(() => {
                          const dl = r.claim_by ? new Date(r.claim_by) : r.claim_days ? new Date(new Date(w.won_at).getTime() + r.claim_days * 864e5) : null;
                          const missed = !w.claimed_at && !w.sent_at && dl && dl < new Date();
                          return (
                            <td className={w.claimed_at ? 'font-bold text-glacier' : missed ? 'font-bold text-red-600' : 'text-gray-400'}>
                              {w.claimed_at ? new Date(w.claimed_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
                                : missed ? 'Missed deadline' : dl ? `Not yet (by ${dl.toLocaleDateString([], { month: 'short', day: 'numeric' })})` : 'Not yet'}
                            </td>
                          );
                        })()}
                        <td><input type="checkbox" aria-label={`Prize sent to ${w.name || 'winner'}`} checked={Boolean(w.sent_at)} onChange={(e) => markSent(w, e.target.checked)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
