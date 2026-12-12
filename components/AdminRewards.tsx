'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { inputClass } from '@/components/AuthCard';
import { REWARD_ACTIONS, ACH_CHOICES, actionDef, actionPhrase, type RewardAction } from '@/lib/rewards';

type Reward = {
  id: string; title: string; action: RewardAction; target_creator: string | null; target_video: string | null;
  target_achievement: string | null; threshold: number; winners_max: number; audience: 'all' | 'fans' | 'creators';
  prize: string; claim_how: string; starts_at: string; ends_at: string | null; active: boolean; created_at: string;
};
type Winner = { reward_id: string; user_id: string; name: string | null; email: string | null; won_at: string; sent_at: string | null };
type Creator = { id: string; tiktok_username: string; display_name: string | null };
type Spot = { id: string; place_name: string | null; address: string | null; creators: { tiktok_username: string } | null };

const BLANK = {
  title: '', action: 'save_count' as RewardAction, target_creator: '', target_video: '', target_achievement: 'certified-star',
  threshold: 5, winners_max: 10, audience: 'all' as Reward['audience'], prize: '', claim_how: '', ends_at: '',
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
  const [spotQ, setSpotQ] = useState('');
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
    if (t === 'spot') { const s = spots.find((x) => x.id === r.target_video); return s ? (s.place_name || s.address) : null; }
    if (t === 'achievement') return r.target_achievement;
    return null;
  };
  const terms = (r: { action: string; threshold: number; winners_max: number; target_creator: string | null; target_video: string | null; target_achievement: string | null }) =>
    `First ${r.winners_max} to ${actionPhrase(r.action, r.threshold, targetName(r)).replace(/^./, (c) => c.toLowerCase())} win`;

  async function create() {
    setMsg(null);
    if (!f.title.trim()) { setMsg({ text: 'Give the reward a title.', ok: false }); return; }
    if (!f.prize.trim()) { setMsg({ text: 'Describe the prize.', ok: false }); return; }
    if (!f.claim_how.trim()) { setMsg({ text: 'Add how winners claim the prize.', ok: false }); return; }
    if (def.target === 'creator' && !f.target_creator) { setMsg({ text: 'Pick the creator.', ok: false }); return; }
    if (def.target === 'spot' && !f.target_video) { setMsg({ text: 'Pick the spot.', ok: false }); return; }
    setBusy(true);
    const row = {
      title: f.title.trim().slice(0, 80), action: f.action,
      target_creator: def.target === 'creator' ? f.target_creator : null,
      target_video: def.target === 'spot' ? f.target_video : null,
      target_achievement: def.target === 'achievement' ? f.target_achievement : null,
      threshold: def.counts ? Math.min(1000, Math.max(1, Math.round(f.threshold) || 1)) : 1,
      winners_max: Math.min(10000, Math.max(1, Math.round(f.winners_max) || 1)),
      audience: def.creatorsOnly ? 'creators' : f.audience,
      prize: f.prize.trim().slice(0, 300), claim_how: f.claim_how.trim().slice(0, 800),
      ends_at: f.ends_at ? new Date(`${f.ends_at}T23:59:59`).toISOString() : null,
      active: true,
    };
    const { error } = await getSupabase().from('rewards').insert(row);
    setBusy(false);
    if (error) { setMsg({ text: error.message, ok: false }); return; }
    setMsg({ text: 'Reward is live. People get a Ping, and it shows on the Rewards page.', ok: true });
    setF(BLANK); setSpotQ('');
    load();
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
    ? `${terms({ ...f, target_creator: f.target_creator || null, target_video: f.target_video || null, target_achievement: f.target_achievement, threshold: def.counts ? f.threshold : 1 })}: ${f.prize.trim() || '…'}`
    : '';

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-lg font-black">New reward</h2>
        <p className="mb-4 text-xs text-gray-500">The first people to do it win, in the order they qualify. Only what they do after the reward goes live counts (achievements count any time).</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className={field}>Title</span>
            <input className={inputClass} value={f.title} maxLength={80} placeholder="Taco Tuesday challenge" onChange={(e) => set('title', e.target.value)} /></label>

          <label className="sm:col-span-2"><span className={field}>What do they have to do?</span>
            <select className={inputClass} value={f.action} onChange={(e) => set('action', e.target.value as RewardAction)}>
              {REWARD_ACTIONS.map((a, i) => <option key={a.id} value={a.id}>{i + 1}. {a.label}</option>)}
            </select>
            <span className="mt-1 block text-xs text-gray-500">{def.hint}</span></label>

          {def.target === 'creator' && (
            <label className="sm:col-span-2"><span className={field}>Which creator?</span>
              <select className={inputClass} value={f.target_creator} onChange={(e) => set('target_creator', e.target.value)}>
                <option value="">Pick a creator…</option>
                {creators.map((c) => <option key={c.id} value={c.id}>{c.display_name ? `${c.display_name} (@${c.tiktok_username})` : `@${c.tiktok_username}`}</option>)}
              </select></label>
          )}
          {def.target === 'spot' && (
            <div className="sm:col-span-2"><span className={field}>Which spot?</span>
              <input className={inputClass} value={spotQ} placeholder="Search spots" onChange={(e) => setSpotQ(e.target.value)} />
              <select className={`${inputClass} mt-2`} size={5} value={f.target_video} onChange={(e) => set('target_video', e.target.value)}>
                {spotMatches.map((s) => <option key={s.id} value={s.id}>{spotLabel(s)}</option>)}
              </select></div>
          )}
          {def.target === 'achievement' && (
            <label className="sm:col-span-2"><span className={field}>Which achievement?</span>
              <select className={inputClass} value={f.target_achievement} onChange={(e) => set('target_achievement', e.target.value)}>
                {ACH_CHOICES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
          )}

          {def.counts && (
            <label><span className={field}>X (how many)</span>
              <input type="number" min={1} max={1000} className={inputClass} value={f.threshold} onChange={(e) => set('threshold', Number(e.target.value))} /></label>
          )}
          <label><span className={field}>Number of winners</span>
            <input type="number" min={1} max={10000} className={inputClass} value={f.winners_max} onChange={(e) => set('winners_max', Number(e.target.value))} /></label>
          <label><span className={field}>Who can win?</span>
            <select className={inputClass} value={def.creatorsOnly ? 'creators' : f.audience} disabled={def.creatorsOnly} onChange={(e) => set('audience', e.target.value as Reward['audience'])}>
              <option value="all">Everyone</option><option value="fans">Fans only</option><option value="creators">Creators only</option>
            </select></label>
          <label><span className={field}>Ends (optional)</span>
            <input type="date" className={inputClass} value={f.ends_at} onChange={(e) => set('ends_at', e.target.value)} /></label>

          <label className="sm:col-span-2"><span className={field}>Prize (everyone sees this)</span>
            <textarea className={area} rows={2} maxLength={300} value={f.prize} placeholder="$25 Al Rahma gift card" onChange={(e) => set('prize', e.target.value)} /></label>
          <label className="sm:col-span-2"><span className={field}>How to claim (only winners see this)</span>
            <textarea className={area} rows={3} maxLength={800} value={f.claim_how} placeholder="DM @povgosocial on Instagram with a screenshot of this page. We'll send your gift card within 3 days." onChange={(e) => set('claim_how', e.target.value)} /></label>
        </div>
        {preview && <p className="mt-4 rounded-2xl bg-frost px-4 py-3 text-sm font-bold text-ink">{preview}</p>}
        <div className="mt-4 flex items-center gap-3">
          <button type="button" disabled={busy} onClick={create} className="btn-sun px-6 py-2.5 text-sm">{busy ? 'Saving…' : 'Go live'}</button>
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
                  <p className="text-xs text-gray-500">{ws.length} of {r.winners_max} winners · started {new Date(r.starts_at).toLocaleDateString()}{r.ends_at ? ` · ends ${new Date(r.ends_at).toLocaleDateString()}` : ''}</p>
                </div>
                <div className="flex gap-2">
                  {r.active
                    ? <button type="button" onClick={() => setActive(r, false)} className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold">End now</button>
                    : <button type="button" onClick={() => setActive(r, true)} className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold">Reopen</button>}
                  <button type="button" onClick={() => remove(r)} className="rounded-full bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700">Delete</button>
                </div>
              </div>
              {ws.length > 0 && (
                <table className="mt-3 w-full text-left text-sm">
                  <thead><tr className="text-xs text-gray-500"><th className="py-1">#</th><th>Winner</th><th className="hidden sm:table-cell">Email</th><th>Won</th><th>Sent</th></tr></thead>
                  <tbody>
                    {ws.map((w, i) => (
                      <tr key={w.user_id} className="border-t border-gray-100">
                        <td className="py-1.5 pr-2 text-gray-500">{i + 1}</td>
                        <td className="font-bold">{w.name || 'Unnamed'}</td>
                        <td className="hidden sm:table-cell text-gray-600">{w.email}</td>
                        <td className="text-gray-600">{new Date(w.won_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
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
