'use client';

import 'leaflet/dist/leaflet.css';
import type * as Leaflet from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { PIN_PATH, INK } from '@/lib/brand';
import { actionPhrase, claimDeadlineText, claimMissed, followNote, needsFollow, type BoardRow } from '@/lib/rewards';

type Pt = { r: BoardRow; lat: number; lng: number };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Gold reward pin with a gift on it. */
function giftPin(size: number, won: boolean) {
  return `<div style="position:relative;width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 48 48" style="display:block;overflow:visible;filter:drop-shadow(0 2px 4px rgba(19,41,58,.45))" aria-hidden="true">`
    + `<path d="${PIN_PATH}" fill="${won ? '#9BE3B4' : '#FFD23F'}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`
    + `<g transform="translate(14 8)" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="7" width="18" height="5" rx="1"/><path d="M3 12v8h14v-8M10 7v13M10 7S8.5 2 6 3s1 4 4 4Zm0 0s1.5-5 4-4-1 4-4 4Z"/></g></svg></div>`;
}

/**
 * Map of every live reward that has a place (a POVGo spot or a Google Maps place), plus ones you've won.
 * Tap a gift pin for the terms and prize. Optional `me` adds your blue dot. Hidden when no reward has a place.
 */
export default function RewardsMap({ rows, me, height = 260, onPick, onClaim }: {
  rows: BoardRow[]; me?: [number, number] | null; height?: number; onPick?: (lat: number, lng: number) => void;
  /** The Claim reward button in a popup. Returns the message to show under it. */
  onClaim?: (r: BoardRow) => Promise<{ ok: boolean; text: string }>;
}) {
  const [pts, setPts] = useState<Pt[] | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  // Keep a popup open (with its claim result) when the rewards reload after a claim.
  const openKey = useRef<string | null>(null);
  const msgs = useRef<Record<string, { ok: boolean; text: string }>>({});
  const rebuilding = useRef(false);

  // Places for rewards tied to a POVGo video come from that video.
  useEffect(() => {
    let alive = true;
    (async () => {
      const show = rows.filter((r) => r.live || r.won);
      const vids = [...new Set(show.filter((r) => r.target_lat == null && r.target_video).map((r) => r.target_video!))];
      const at: Record<string, [number, number]> = {};
      if (vids.length) {
        const { data } = await getSupabase().from('videos').select('id, lat, lng').in('id', vids);
        ((data ?? []) as { id: string; lat: number | null; lng: number | null }[]).forEach((v) => { if (v.lat != null && v.lng != null) at[v.id] = [v.lat, v.lng]; });
      }
      const out: Pt[] = [];
      for (const r of show) {
        if (r.target_lat != null && r.target_lng != null && Number.isFinite(r.target_lat)) out.push({ r, lat: r.target_lat, lng: r.target_lng });
        else if (r.target_video && at[r.target_video]) out.push({ r, lat: at[r.target_video][0], lng: at[r.target_video][1] });
      }
      if (alive) setPts(out);
    })();
    return () => { alive = false; };
  }, [rows]);

  useEffect(() => {
    if (!pts || !pts.length || !el.current) return;
    let alive = true;
    (async () => {
      const L = (await import('leaflet')).default;
      if (!alive || !el.current) return;
      if (!map.current) {
        map.current = L.map(el.current, { zoomControl: false, scrollWheelZoom: false });
        L.control.zoom({ position: 'bottomright' }).addTo(map.current); // keeps popups clear of the zoom buttons
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map.current);
      }
      const m = map.current;
      rebuilding.current = true;
      m.eachLayer((l) => { if (!(l instanceof L.TileLayer)) m.removeLayer(l); });
      rebuilding.current = false;
      let reopen: Leaflet.Marker | null = null;
      const bounds: [number, number][] = [];
      // One pin per place: rewards within 40 m of each other share it.
      const groups: Pt[][] = [];
      for (const p of pts) {
        const g = groups.find((x) => Math.abs(x[0].lat - p.lat) < 0.0004 && Math.abs(x[0].lng - p.lng) < 0.0004);
        if (g) g.push(p); else groups.push([p]);
      }
      const card = (p: Pt) => {
        const left = Math.max(0, p.r.winners_max - Number(p.r.winners));
        const terms = `First ${p.r.winners_max} to ${actionPhrase(p.r.action, p.r.threshold, p.r.target_label).replace(/^./, (c) => c.toLowerCase())} win`;
        return `<div style="padding:6px 0;border-top:1px solid #13293A14"><div style="font-size:11px;font-weight:900;letter-spacing:.04em;color:#13293A99">🎁 ${p.r.won ? 'YOU WON' : left ? `${left} OF ${p.r.winners_max} LEFT` : 'ALL WON'}</div>`
          + `<div style="font-size:14px;font-weight:900;color:#13293A;margin-top:2px">${esc(p.r.title)}</div>`
          + `<div style="font-size:12.5px;font-weight:700;color:#13293Acc;margin-top:2px">${esc(terms)}: <b>${esc(p.r.prize)}</b></div>`
          + (!p.r.won && followNote(p.r) ? `<div style="margin-top:4px;font-size:12px;font-weight:800">${needsFollow(p.r) ? '🔒' : '✓'} ${esc(followNote(p.r)!)}${needsFollow(p.r) && p.r.follow_handle ? ` · <a href="/c/${esc(p.r.follow_handle.replace(/^@/, ''))}" style="color:#1C7FB0">Follow</a>` : ''}</div>` : '')
          + (p.r.won ? '<div style="margin-top:4px;font-size:12.5px"><a href="/rewards#prizes" style="font-weight:800;color:#1C7FB0">How to claim</a></div>' : '')
          + (msgs.current[p.r.id] ? `<div role="status" style="margin-top:4px;font-size:12px;font-weight:800;color:${msgs.current[p.r.id].ok ? '#166534' : '#13293Acc'}">${esc(msgs.current[p.r.id].text)}</div>` : '')
          + (!p.r.sent_at && !p.r.claimed_at && !claimMissed(p.r) && claimDeadlineText(p.r) ? `<div style="margin-top:4px;font-size:12px;font-weight:800">⏰ ${esc(claimDeadlineText(p.r)!)}</div>` : '')
          + (claimMissed(p.r) ? '<div style="margin-top:4px;font-size:12px;font-weight:800;color:#6b7280">Claim deadline passed</div>' : '')
          + (onClaim && !p.r.sent_at && !p.r.claimed_at && !claimMissed(p.r) && (p.r.won || left > 0) && !msgs.current[p.r.id]?.ok
            ? `<button type="button" data-claim="${esc(p.r.id)}" style="margin-top:6px;width:100%;border:0;border-radius:999px;background:#FFD23F;color:#13293A;font-weight:800;font-size:13px;padding:6px 10px;box-shadow:0 2px 0 #E0B41C;cursor:pointer">Claim reward</button><div data-claim-msg="${esc(p.r.id)}" role="status" style="margin-top:4px;font-size:12px;font-weight:700;color:#13293Acc"></div>`
            : p.r.claimed_at && !p.r.sent_at ? '<div style="margin-top:4px;font-size:12px;font-weight:800;color:#1C7FB0">Claim sent</div>' : '')
          + '</div>';
      };
      for (const g of groups) {
        const p = g[0];
        const link = p.r.target_video
          ? `<a href="/?focus=${encodeURIComponent(p.r.target_video)}" style="font-weight:800;color:#1C7FB0">View spot</a>`
          : `<a href="${esc(p.r.target_url || `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`)}" target="_blank" rel="noreferrer" style="font-weight:800;color:#1C7FB0">Open in Maps</a>`;
        const html = `<div style="font-family:inherit;min-width:190px;max-width:240px"><div style="font-size:13px;font-weight:900;color:#13293A;margin-bottom:4px">${esc(p.r.target_label || 'Reward spot')}</div>`
          + g.map(card).join('') + `<div style="margin-top:6px;font-size:12.5px">${link}</div></div>`;
        const allWon = g.every((x) => x.r.won);
        const badge = g.length > 1 ? `<span style="position:absolute;top:-6px;right:-8px;min-width:18px;height:18px;border-radius:999px;background:#13293A;color:#fff;font-size:11px;font-weight:900;line-height:18px;text-align:center;border:2px solid #fff">${g.length}</span>` : '';
        const mk = L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 33], popupAnchor: [0, -30], html: giftPin(34, allWon).replace(/<\/div>$/, `${badge}</div>`) }),
          title: g.map((x) => x.r.title).join(', '),
        }).bindPopup(html, { maxWidth: 260 }).addTo(m);
        if (onPick) mk.on('click', () => onPick(p.lat, p.lng));
        const key = `${p.lat},${p.lng}`;
        mk.on('popupopen', () => { openKey.current = key; });
        mk.on('popupclose', () => { if (!rebuilding.current) openKey.current = null; });
        if (openKey.current === key) reopen = mk;
        bounds.push([p.lat, p.lng]);
      }
      // Claim buttons inside popups.
      m.off('popupopen');
      m.on('popupopen', (e: Leaflet.PopupEvent) => {
        const box = e.popup.getElement();
        box?.querySelectorAll<HTMLButtonElement>('button[data-claim]').forEach((b) => {
          b.onclick = async () => {
            const r = pts.find((x) => x.r.id === b.dataset.claim)?.r;
            if (!r || !onClaim) return;
            b.disabled = true; b.textContent = r.won ? 'Claiming…' : 'Checking…';
            const res = await onClaim(r);
            msgs.current[r.id] = res;
            const msg = box.querySelector<HTMLElement>(`[data-claim-msg="${b.dataset.claim}"]`);
            if (msg) { msg.textContent = res.text; msg.style.color = res.ok ? '#166534' : '#13293Acc'; }
            b.textContent = res.ok ? 'Done ✓' : 'Claim reward'; b.disabled = res.ok;
          };
        });
      });
      if (me) {
        L.marker(me, { icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="rw-me"><span></span></div>' }), zIndexOffset: 2000, interactive: false }).addTo(m);
        bounds.push(me);
      }
      if (reopen) { (reopen as Leaflet.Marker).openPopup(); }
      else if (bounds.length === 1) m.setView(bounds[0], 15);
      else m.fitBounds(L.latLngBounds(bounds).pad(0.25), { maxZoom: 16 });
      setTimeout(() => m.invalidateSize(), 60);
    })();
    return () => { alive = false; };
  }, [pts, me, onPick, onClaim]);
  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  if (!pts || !pts.length) return null;
  return (
    <section className="rounded-2xl bg-white p-3 shadow-sm">
      <style>{`.rw-me{position:relative;width:22px;height:22px}.rw-me span{position:absolute;inset:3px;border-radius:50%;background:#2FA9E0;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);box-sizing:border-box}`}</style>
      <div className="mb-2 flex items-center gap-2 px-1">
        <h2 className="text-[15px] font-black">Rewards map</h2>
        <span className="ml-auto text-[11.5px] font-bold text-ink/55">{pts.filter((p) => !p.r.won).length} live · tap a 🎁</span>
      </div>
      <div ref={el} style={{ height }} className="overflow-hidden rounded-xl bg-frost" aria-label="Map of rewards" />
    </section>
  );
}
