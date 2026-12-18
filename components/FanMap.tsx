'use client';

import { useEffect } from 'react';
import 'leaflet/dist/leaflet.css';
import type * as Leaflet from 'leaflet';
import { getSupabase, supabaseConfigured } from '@/lib/supabase';
import { categoryColor, videoTypes } from '@/lib/types';
import { FAN_CSS } from './fanMapStyles';
import { pinSvg, ICE, SUN, INK, PIN_PATH, PLAY_PATH } from '@/lib/brand';
import Logo from '@/components/Logo';
import NavLinks from '@/components/NavLinks';
import SiteNav from '@/components/SiteNav';

/**
 * The fan map, matching the original layout (keen-lollipop-93bfb2.netlify.app):
 * ice-blue POVGo bar · category chips · place list | map | TikTok player with clip navigation.
 * Data comes live from Supabase; videos at the same address are grouped into one place.
 */

type Row = {
  id: string; tiktok_id: string; posted_at: string | null; place_name: string | null; category: string | null;
  address: string | null; lat: number; lng: number; discount_code: string | null; featured: boolean; cover_url: string | null;
  creator_id: string; content_type?: string | null;
  creators: { tiktok_username: string; display_name: string | null; avatar_url: string | null; content_type?: string | null; content_types?: string[] | null } | null;
};
type Vid = { id: string; date: string; dbId: string; code: string | null; cover: string | null };
type Place = {
  name: string; cuisine: string; city: string; addr: string; lat: number; lon: number;
  videos: Vid[]; creator: string; creatorName: string; accent: string; featured: boolean; newest: string;
  /** Food / Fashion / Travel / Events / Other: every type any of this place's videos is tagged with. */
  types: string[];
  /** My-map only: the group this place is drawn in, and every group it belongs to. */
  gk?: string; gks?: string[];
};
type CreatorInfo = { handle: string; name: string; avatar: string | null; accent: string; count: number };

const LABELS: Record<string, string> = { soulfood: 'Soul Food', bbq: 'BBQ', cafe: 'Café', other: 'Other' };
const cLabel = (c: string) => LABELS[c] ?? c.charAt(0).toUpperCase() + c.slice(1);
const cColor = (c: string) => categoryColor(c);
const formatDate = (d: string) => { if (!d) return 'N/A'; const [y, m, day] = d.split('-'); return m && y ? `${m}/${day || '01'}/${y.slice(-2)}` : 'N/A'; };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
// Creator dots in the All Spots view.
const ACCENTS = ['#1c7fb0', '#f2a900', '#e8513b', '#7a5af8', '#13a877', '#d9468f', '#0e9fb5', '#6b8e23'];
const HOME_PIN = pinSvg(22, '#ffffff', ICE, '#000000');
/** Which of the newer database columns the live Supabase has (index into the field lists in the map loader). */
let rowFieldLevel = 0;
/** Map filter pills on Explore: All + the creator content types, in the same order as Explore videos. */
const TYPE_PILLS = [
  { key: 'all', label: 'All', icon: '' },
  { key: 'food', label: 'Food', icon: '🍔' },
  { key: 'fashion', label: 'Fashion', icon: '👗' },
  { key: 'travel', label: 'Travel', icon: '✈️' },
  { key: 'events', label: 'Events', icon: '🎟️' },
  { key: 'other', label: 'Other', icon: '✨' },
] as const;

function cityOf(addr: string): string {
  const parts = addr.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3) return parts[parts.length - 2];
  if (parts.length === 2) return /^[A-Z]{2}\b/.test(parts[1]) ? parts[0] : parts[1];
  return parts[0] ?? '';
}

/** One place per creator + address; its videos newest first. */
function groupPlaces(rows: Row[]): { places: Place[]; creators: CreatorInfo[] } {
  const creatorMap: Record<string, CreatorInfo> = {};
  const byKey: Record<string, Place> = {};
  for (const r of rows) {
    const handle = r.creators?.tiktok_username ?? 'unknown';
    creatorMap[handle] ??= {
      handle, name: r.creators?.display_name || handle, avatar: r.creators?.avatar_url ?? null,
      accent: ACCENTS[Object.keys(creatorMap).length % ACCENTS.length], count: 0,
    };
    const addrKey = (r.address ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') || `${r.lat.toFixed(4)},${r.lng.toFixed(4)}`;
    const key = `${handle}|${addrKey}`;
    const vid: Vid = { id: r.tiktok_id, date: (r.posted_at ?? '').slice(0, 10), dbId: r.id, code: r.discount_code, cover: r.cover_url };
    if (!byKey[key]) {
      creatorMap[handle].count++;
      byKey[key] = {
        name: r.place_name || r.address || 'Spot', cuisine: r.category || 'other', city: cityOf(r.address ?? ''),
        addr: r.address ?? '', lat: r.lat, lon: r.lng, videos: [], creator: handle,
        creatorName: creatorMap[handle].name, accent: creatorMap[handle].accent, featured: false, newest: r.posted_at ?? '', types: [],
      };
    }
    const p = byKey[key];
    for (const t of videoTypes(r)) if (!p.types.includes(t)) p.types.push(t);
    p.videos.push(vid);
    p.featured ||= r.featured;
  }
  const places = Object.values(byKey);
  places.forEach((p) => p.videos.sort((a, b) => (b.date > a.date ? 1 : -1)));
  places.sort((a, b) => Number(b.featured) - Number(a.featured) || (b.newest > a.newest ? 1 : -1));
  return { places, creators: Object.values(creatorMap).sort((a, b) => b.count - a.count) };
}

/**
 * Full page (/map): the site bar, then the map as a card, then search + category chips + the place list as a normal
 * scrolling page (no pop-up sheet). Tapping a place scrolls up to the map and opens its video.
 *
 * embedded: render inside a page (the creator page) instead of full screen. The top bar is hidden,
 * only `initialCreator`'s spots are shown, and other parts of the page can open a spot by firing
 * `window.dispatchEvent(new CustomEvent('povgo:focus', { detail: { id: <video id>, play: true } }))`.
 */
/** Where every map starts (Phoenix valley, zoom 10), no matter which creator's pins it shows. */
const START_VIEW: { center: [number, number]; zoom: number } = { center: [33.4484, -112.074], zoom: 10 };

export default function FanMap({ initialCreator = null, embedded = false, home = false, view = START_VIEW, mine = false, search = false, withList = false, children }: {
  initialCreator?: string | null; embedded?: boolean;
  /** Explore page: the home map plus the search box, category chips and scrolling place list under it. `children` sit beside the map (New POVs). */
  withList?: boolean; children?: React.ReactNode;
  /** Search tab: the full map, the category chips, and a scrolling list that shows 15 places at a time (15 more as you scroll). */
  search?: boolean;
  /**
   * "My Map" on the fan page: same layout as /map, but it shows only the signed-in fan's saved videos and the
   * dropdown picks one of their lists ("All saved" or a list). A panel under the map edits the chosen list.
   */
  mine?: boolean;
  /** Home-page map: just the map and its video panel (no bar, search or list) unless `withList`, same pins and behaviour as /map. */
  home?: boolean;
  /** Starting view. Every map opens on the Phoenix valley whichever creator it shows; pass null to fit the pins instead. */
  view?: { center: [number, number]; zoom: number } | null;
}) {
  const listy = search || withList; // the search tab and Explore both show the 15-at-a-time place list
  useEffect(() => {
    if (!supabaseConfigured) return;
    let disposed = false;
    const pageMode = !embedded;
    let pubmap: Leaflet.Map | null = null;
    // Live "you are here" dot (only after the person taps the locate button, or if they already allowed location).
    let meWatch: number | null = null;
    let meDot: Leaflet.Marker | null = null;
    let meRing: Leaflet.Circle | null = null;
    let meLast: [number, number] | null = null;
    let onPlayerMessage: ((e: MessageEvent) => void) | null = null;
    let onFocus: ((e: Event) => void) | null = null;
    let onDocClick: ((e: MouseEvent) => void) | null = null;
    let onGroup: ((e: Event) => void) | null = null;

    (async () => {
      const L = (await import('leaflet')).default;
      const ROW_BASE = 'id, tiktok_id, posted_at, place_name, category, address, lat, lng, discount_code, featured, cover_url, creator_id';
      // Newest columns first. content_type (per-video tag) and content_types (creator profile) only exist once their SQL has run,
      // so fall back to the older field lists rather than lose the map; the level that worked is remembered.
      const FIELD_SETS = [
        `${ROW_BASE}, content_type, creators!inner(tiktok_username, display_name, avatar_url, content_type, content_types)`,
        `${ROW_BASE}, creators!inner(tiktok_username, display_name, avatar_url, content_type, content_types)`,
        `${ROW_BASE}, creators!inner(tiktok_username, display_name, avatar_url, content_type)`,
        `${ROW_BASE}, creators!inner(tiktok_username, display_name, avatar_url)`,
      ];
      const fetchRows = async (build: (fields: string) => PromiseLike<{ data: unknown; error: unknown }>): Promise<unknown[] | null> => {
        for (let i = rowFieldLevel; i < FIELD_SETS.length; i++) {
          const res = await build(FIELD_SETS[i]);
          if (!res.error) { rowFieldLevel = i; return res.data as unknown[] | null; }
        }
        return null;
      };
      type MineList = { id: string; name: string; ids: Set<string> };
      let data: unknown[] | null = null;
      const LISTS: MineList[] = [];
      let mineUser: string | null = null;
      const SAVED_IDS = new Set<string>();   // videos the fan saved
      if (mine) {
        // Only this fan's saved videos, plus their lists.
        const sb = getSupabase();
        const { data: { session } } = await sb.auth.getSession();
        mineUser = session?.user.id ?? null;
        if (mineUser) {
          const [sv, ls] = await Promise.all([
            sb.from('saved_videos').select('video_id').eq('user_id', mineUser),
            sb.from('lists').select('id, name, list_items(video_id)').eq('user_id', mineUser).order('created_at'),
          ]);
          ((ls.data ?? []) as unknown as { id: string; name: string; list_items: { video_id: string }[] }[])
            .forEach((r) => LISTS.push({ id: r.id, name: r.name, ids: new Set((r.list_items ?? []).map((i) => i.video_id)) }));
          const ids = (sv.data ?? []).map((r) => r.video_id as string);
          ids.forEach((i) => SAVED_IDS.add(i));
          // Only what they saved or put in a group.
          const want = new Set<string>(ids);
          LISTS.forEach((l) => l.ids.forEach((i) => want.add(i)));
          if (want.size) {
            data = await fetchRows((f) => sb.from('videos').select(f).in('id', [...want]).eq('hidden', false).eq('creators.hidden', false).not('lat', 'is', null)
              .order('posted_at', { ascending: false }).limit(3000));
          }
        }
      } else {
        data = await fetchRows((f) => getSupabase().from('videos').select(f)
          .eq('hidden', false).eq('creators.hidden', false).not('lat', 'is', null)
          .order('posted_at', { ascending: false }).limit(5000));
      }
      if (disposed) return;

      // Who is signed in, and which videos they've already saved (for the Save button).
      const savedSet = new Set<string>();
      let userId: string | null = null;
      try {
        const { data: { session } } = await getSupabase().auth.getSession();
        if (session) {
          userId = session.user.id;
          const { data: sv } = await getSupabase().from('saved_videos').select('video_id').eq('user_id', userId);
          (sv ?? []).forEach((r) => savedSet.add(r.video_id as string));
        }
        // Their lists, so a video can be added to a group right from the player (My Map already loaded them).
        if (userId && !mine) {
          const { data: ls } = await getSupabase().from('lists').select('id, name, list_items(video_id)').eq('user_id', userId).order('created_at');
          ((ls ?? []) as unknown as { id: string; name: string; list_items: { video_id: string }[] }[])
            .forEach((r) => LISTS.push({ id: r.id, name: r.name, ids: new Set((r.list_items ?? []).map((i) => i.video_id)) }));
        }
      } catch { /* saving is optional; the map still works */ }
      if (disposed) return;

      const { places: ALL, creators: CREATORS } = groupPlaces((data ?? []) as unknown as Row[]);
      // Each creator's most recent spot gets a gold pin, on their own map and on the main map.
      const LATEST = new Set<Place>();
      {
        const best: Record<string, Place> = {};
        for (const p of ALL) if (p.newest && (!best[p.creator] || p.newest > best[p.creator].newest)) best[p.creator] = p;
        Object.values(best).forEach((p) => LATEST.add(p));
      }
      const params = new URLSearchParams(window.location.search);
      const focusId = params.get('focus');
      const pinId = params.get('pin'); // ?pin=<video id>: show that spot's pin on the map, without opening the video
      const want = (params.get('creator') ?? initialCreator ?? '').replace(/^@/, '').toLowerCase();

      const $ = (id: string) => document.getElementById(id) as HTMLElement;
      (window as unknown as { __povgoPin: string }).__povgoPin = HOME_PIN;
      $('pubLoading')?.remove();

      let ACCENT = SUN;
      let CUR: string | null = null; // creator handle, or null = all creators
      let combinedMode = true;
      let PUBSET: Place[] = [];
      const pubActive = new Set<string>();
      let pubType = 'all'; // Explore: the floating type filter on the map (only types that have creators) (separate from the Explore videos filter)
      // Search tab: how many cards the list shows. Starts at 15 and grows by 15 each time you scroll to the bottom.
      const SEARCH_STEP = 15;
      let searchLimit = SEARCH_STEP, searchSig = '';
      let pubMarkers: Leaflet.Marker[] = [];
      let pubSel = -1, pubQuery = '';
      // Creator groups (creator page only): the "Showing" menu narrows the map and list to one public group.
      type Group = { id: string; name: string; ids: string[] };
      let GROUPS: Group[] = [];
      const groupIdx = new Set<number>(); // PUBSET indexes in the chosen group; empty = all spots
      let groupOn = false;
      let groupSel = 'all';
      const metaCollapsedState: Record<string, boolean> = {};
      let lastMetaCollapsed = false;
      let allCreatorVids: Vid[] = [], allCreatorLocations: Place[] = [], pubVidP: Place | null = null;
      let curVid: Vid | null = null;
      let playMode = false; // true once ▶ is tapped; ▲/▼ and date buttons then load the next video directly

      // ── Creator selector in the bar ──
      const sel = $('pubCreator') as HTMLSelectElement;
      sel.innerHTML = `<option value="">All creators (${CREATORS.length})</option>` +
        CREATORS.map((c) => `<option value="${esc(c.handle)}">@${esc(c.handle)} · ${c.count}</option>`).join('');
      sel.onchange = () => {
        const h = sel.value || null;
        const url = new URL(window.location.href);
        url.searchParams.delete('focus');
        if (mine) { if (h) url.searchParams.set('list', h); else url.searchParams.delete('list'); }
        else if (h) url.searchParams.set('creator', h); else url.searchParams.delete('creator');
        window.history.replaceState(null, '', url);
        if (mine) openMine(h || 'all'); else openPub(h);
      };

      // ── Group Maps: the fan's own groups (lists) are photo buttons under the map ──
      // key: 'all' (every group at once), a list id, or NONE for spots saved before groups were required.
      type GDef = { key: string; name: string; color: string };
      const LIST_COLORS = ['#e8590c', '#2fb77a', '#8a5cf0', '#e05aa8', '#0ea5a4', '#d9480f', '#4263eb', '#a8872c'];
      const NONE = 'none', NONE_COLOR = '#7c8da0';
      const groupDefs = (): GDef[] => LISTS.map((l, i) => ({ key: l.id, name: l.name, color: LIST_COLORS[i % LIST_COLORS.length] }));
      const gdef = (k: string | null | undefined): GDef | undefined =>
        k === NONE ? { key: NONE, name: 'No group yet', color: NONE_COLOR } : groupDefs().find((g) => g.key === k);
      const inGroup = (k: string, _p: Place, v: Vid) =>
        k === NONE ? SAVED_IDS.has(v.dbId) && !LISTS.some((l) => l.ids.has(v.dbId)) : !!LISTS.find((l) => l.id === k)?.ids.has(v.dbId);
      /** Pin colour and section order under "All": the fan's groups in order, then spots with no group yet. */
      const colorOrder = () => [...LISTS.map((l) => l.id), NONE];
      const sectionOrder = () => colorOrder();
      const secKeys = (p: Place) => p.gks ?? [];
      const placesFor = (key: string): Place[] => {
        if (key === 'all') {
          const order = colorOrder();
          return ALL.map((p): Place | null => {
            const gks = order.filter((k) => p.videos.some((v) => inGroup(k, p, v)));
            if (!gks.length) return null;
            return { ...p, videos: p.videos.filter((v) => gks.some((k) => inGroup(k, p, v))), gk: gks[0], gks };
          }).filter((p): p is Place => p !== null);
        }
        return ALL.map((p) => ({ ...p, videos: p.videos.filter((v) => inGroup(key, p, v)), gk: key, gks: [key] })).filter((p) => p.videos.length);
      };
      const colorOf = (p: Place) => (mine ? gdef(p.gk)?.color ?? ICE : ICE);
      const defaultKey = () => 'all';
      const isList = (k: string | null) => !!k && LISTS.some((x) => x.id === k);
      const spotWord = (n: number) => `${n} spot${n === 1 ? '' : 's'}`;
      let gMode: 'idle' | 'new' | 'edit' = 'idle';
      let gRename: string | null = null, gDelete: string | null = null;
      let lpBusy = false;
      const changed = () => window.dispatchEvent(new CustomEvent('povgo:lists-changed'));
      /** Up to four cover photos from these places, as a little collage. */
      const coversOf = (ps: Place[]) => {
        const out: string[] = [];
        for (const p of ps) for (const v of p.videos) if (v.cover && !out.includes(v.cover) && out.length < 4) out.push(v.cover);
        return out;
      };
      const collage = (covers: string[]) => covers.length
        ? `<span class="gph n${covers.length}">${covers.map((c) => `<img src="${esc(c)}" referrerpolicy="no-referrer" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`).join('')}</span>`
        : `<span class="gph n0">${HOME_PIN}</span>`;
      function renderGroups() {
        const el = document.getElementById('pubGroups'); if (!el) return;
        const tile = (key: string, name: string, color: string, ps: Place[]) =>
          `<button type="button" class="gtile${CUR === key ? ' on' : ''}" data-g="${esc(key)}" style="--gc:${color}" aria-pressed="${CUR === key}">
            ${collage(coversOf(ps))}<span class="gnm">${esc(name)}</span><span class="gct">${spotWord(ps.length)}</span></button>`;
        const editTile = (g: GDef) => {
          const pics = collage(coversOf(placesFor(g.key)));
          let body: string;
          if (gDelete === g.key) body = `<span class="gnm">Delete?</span><span class="gct">Spots stay saved</span><span class="gbtns"><button type="button" class="gnb danger" data-ga="delete-yes" data-lid="${esc(g.key)}">Delete</button><button type="button" class="gnb" data-ga="cancel">Keep</button></span>`;
          else if (gRename === g.key) body = `<form class="gform" data-gform="rename" data-lid="${esc(g.key)}"><input name="n" value="${esc(g.name)}" maxlength="60" aria-label="Group name" autocomplete="off"><span class="gbtns"><button type="submit" class="gnb sun">Save</button><button type="button" class="gnb" data-ga="cancel">Cancel</button></span></form>`;
          else body = `<span class="gnm">${esc(g.name)}</span><span class="gbtns"><button type="button" class="gnb" data-ga="rename" data-lid="${esc(g.key)}">Rename</button><button type="button" class="gnb" data-ga="delete" data-lid="${esc(g.key)}">Delete</button></span>`;
          return `<div class="gtile ed" style="--gc:${g.color}">${pics}${body}</div>`;
        };
        const last = gMode === 'new'
          ? `<div class="gtile new form"><form class="gform" data-gform="new"><input name="n" placeholder="Date night" maxlength="60" aria-label="New group name" autocomplete="off"><span class="gbtns"><button type="submit" class="gnb sun">Create</button><button type="button" class="gnb" data-ga="cancel">Cancel</button></span></form></div>`
          : gMode === 'edit'
            ? `<div class="gtile new"><button type="button" class="gnb sun" data-ga="done">Done</button></div>`
            : `<div class="gtile new"><button type="button" class="gnb" data-ga="new">+ New list</button>${LISTS.length ? '<button type="button" class="gnb" data-ga="edit">Edit groups</button>' : ''}</div>`;
        el.innerHTML = tile('all', 'All', INK, placesFor('all'))
          + groupDefs().map((g) => (gMode === 'edit' ? editTile(g) : tile(g.key, g.name, g.color, placesFor(g.key)))).join('')
          + last;
        const inp = el.querySelector('input'); if (inp) { (inp as HTMLInputElement).focus(); (inp as HTMLInputElement).select(); }
      }
      function openMine(key: string) {
        CUR = key === 'all' || isList(key) ? key : 'all';
        combinedMode = true; ACCENT = SUN;
        $('pub').style.setProperty('--accent', ACCENT);
        PUBSET = placesFor(CUR);
        $('pubPfp').innerHTML = HOME_PIN;
        $('pubName').textContent = CUR === 'all' ? 'All' : gdef(CUR)?.name ?? 'All';
        $('pubHandle').textContent = `${spotWord(PUBSET.length)} · tap a pin to watch`;
        showPub();
        renderGroups();
      }
      // Group buttons under the map: pick one, make a new list, or edit (rename / delete) your groups.
      const groupsEl = document.getElementById('pubGroups');
      groupsEl?.addEventListener('click', async (e) => {
        const t = e.target as HTMLElement;
        const act = (t.closest('[data-ga]') as HTMLElement | null);
        if (act) {
          const a = act.dataset.ga!, lid = act.dataset.lid ?? null;
          if (a === 'new') { gMode = 'new'; gRename = gDelete = null; renderGroups(); return; }
          if (a === 'edit') { gMode = 'edit'; gRename = gDelete = null; renderGroups(); return; }
          if (a === 'done' || a === 'cancel') { gMode = a === 'cancel' && gMode === 'edit' ? 'edit' : 'idle'; gRename = gDelete = null; renderGroups(); return; }
          if (a === 'rename') { gRename = lid; gDelete = null; renderGroups(); return; }
          if (a === 'delete') { gDelete = lid; gRename = null; renderGroups(); return; }
          if (a === 'delete-yes' && lid && !lpBusy) {
            lpBusy = true;
            const { error } = await getSupabase().from('lists').delete().eq('id', lid);
            lpBusy = false;
            if (error) return;
            LISTS.splice(LISTS.findIndex((x) => x.id === lid), 1);
            gDelete = null; if (!LISTS.length) gMode = 'idle';
            const url = new URL(window.location.href); url.searchParams.delete('list'); window.history.replaceState(null, '', url);
            openMine(CUR === lid ? 'all' : CUR ?? 'all'); changed();
          }
          return;
        }
        const g = t.closest('[data-g]') as HTMLElement | null;
        if (g) {
          const key = g.dataset.g!;
          const url = new URL(window.location.href); url.searchParams.delete('focus');
          if (key === 'all') url.searchParams.delete('list'); else url.searchParams.set('list', key);
          window.history.replaceState(null, '', url);
          openMine(key);
        }
      });
      groupsEl?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target as HTMLFormElement;
        const name = ((form.elements.namedItem('n') as HTMLInputElement).value || '').trim().slice(0, 60);
        if (!name || lpBusy || !mineUser) return;
        lpBusy = true;
        const sb = getSupabase();
        if (form.dataset.gform === 'rename' && form.dataset.lid) {
          const l = LISTS.find((x) => x.id === form.dataset.lid);
          const { error } = await sb.from('lists').update({ name }).eq('id', form.dataset.lid);
          lpBusy = false;
          if (error || !l) return;
          l.name = name; gRename = null; openMine(CUR ?? 'all'); changed();
        } else {
          const { data: row, error } = await sb.from('lists').insert({ user_id: mineUser, name }).select('id, name').single();
          lpBusy = false;
          if (error || !row) return;
          LISTS.push({ id: row.id as string, name: row.name as string, ids: new Set() });
        window.dispatchEvent(new Event('povgo:achievements-check'));
          gMode = 'idle';
          const url = new URL(window.location.href); url.searchParams.set('list', row.id as string); window.history.replaceState(null, '', url);
          openMine(row.id as string); changed();
        }
      });
      // "Remove" on a card takes that place out of the chosen list (it stays saved).
      async function removeFromList(p: Place, listId: string) {
        const l = LISTS.find((x) => x.id === listId); if (!l) return;
        const vids = p.videos.map((v) => v.dbId);
        const { error } = await getSupabase().from('list_items').delete().eq('list_id', l.id).in('video_id', vids);
        if (error) return;
        vids.forEach((v) => l.ids.delete(v));
        openMine(CUR ?? 'all'); changed();
      }

      function openPub(handle: string | null) {
        const c = handle ? CREATORS.find((x) => x.handle === handle) : undefined;
        CUR = c ? c.handle : null;
        combinedMode = !CUR;
        ACCENT = SUN;
        $('pub').style.setProperty('--accent', ACCENT);
        PUBSET = CUR ? ALL.filter((p) => p.creator === CUR) : embedded ? [] : ALL;
        const view = document.getElementById('pubView') as HTMLAnchorElement | null;
        if (view) { view.hidden = !CUR; if (CUR) view.href = `/c/${encodeURIComponent(CUR)}`; }
        sel.value = CUR ?? '';
        const pfp = $('pubPfp');
        pfp.innerHTML = c?.avatar ? `<img src="${esc(c.avatar)}" referrerpolicy="no-referrer" alt="" onerror="this.parentNode.innerHTML=window.__povgoPin">` : HOME_PIN;
        $('pubName').textContent = c ? `@${c.handle}'s Spots` : 'All Spots';
        $('pubHandle').textContent = c ? `@${c.handle} · tap a pin to watch` : `${CREATORS.length} creator${CREATORS.length === 1 ? '' : 's'} · tap a pin to watch`;
        showPub();
      }

      // POVGo Play Pin markers: ice blue, and sunny yellow for the place being watched.
      function pin(count: number, selected = false, color = ICE, gold = false) {
        const size = selected ? 38 : gold ? 34 : 30;
        const badge = count > 1 ? `<span class="marker-badge">${count}</span>` : '';
        return L.divIcon({
          className: '', iconSize: [size, size], iconAnchor: [size / 2, size - 1], popupAnchor: [0, -size],
          html: `<div style="position:relative;width:${size}px;height:${size}px"${gold ? ' title="Newest spot"' : ''}>${gold ? goldPinSvg(size) : pinSvg(size, selected ? SUN : color)}${badge}</div>`,
        });
      }
      /** Gold pin: metallic gold, navy outline, white play mark and a little sparkle. */
      function goldPinSvg(size: number) {
        return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" style="display:block;overflow:visible;filter:drop-shadow(0 2px 4px rgba(19,41,58,.45))" aria-hidden="true">`
          + '<defs><linearGradient id="povgo-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFE9A0"/><stop offset=".35" stop-color="#E8A800"/><stop offset=".7" stop-color="#B97E00"/><stop offset="1" stop-color="#8F5F00"/></linearGradient></defs>'
          + `<path d="${PIN_PATH}" fill="url(#povgo-gold)" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`
          + '<path d="M14 12 Q18 6 25 5" fill="none" stroke="#FFF6D0" stroke-width="2.6" stroke-linecap="round" opacity=".85"/>'
          + `<path d="${PLAY_PATH}" fill="#ffffff"/>`
          + '<path d="M41 1l1.4 3.6 3.6 1.4-3.6 1.4L41 11l-1.4-3.6L36 6l3.6-1.4Z" fill="#ffffff" stroke="#D99A00" stroke-width=".8"/></svg>';
      }
      const iconFor = (p: Place, selected = false) => pin(p.videos.length, selected, colorOf(p), !mine && LATEST.has(p));
      const zFor = (p: Place) => (!mine && LATEST.has(p) ? 500 : 0);
      let litMarker = -1;
      function lightMarker(i: number) {
        if (litMarker >= 0 && pubMarkers[litMarker]) {
          pubMarkers[litMarker].setIcon(iconFor(PUBSET[litMarker])).setZIndexOffset(zFor(PUBSET[litMarker]));
        }
        litMarker = i;
        if (i >= 0 && pubMarkers[i]) pubMarkers[i].setIcon(iconFor(PUBSET[i], true)).setZIndexOffset(1000);
      }

      // On the home page the video panel floats over the right of the map, so aim the pin at the visible part.
      function fly(lat: number, lon: number) {
        if (!pubmap) return;
        let target: Leaflet.LatLngExpression = [lat, lon];
        if (home && window.innerWidth > 760 && $('pubRight').classList.contains('show')) {
          const pt = pubmap.project([lat, lon], 14); pt.x += 170;
          target = pubmap.unproject(pt, 14);
        }
        // Phone: the spot sheet covers the bottom of the screen, so aim the pin at the part of the map still showing.
        const sh = document.getElementById('pubSheet');
        if (sh?.classList.contains('show') && !sh.classList.contains('full') && window.innerWidth <= 760) {
          const mr = $('pubmap').getBoundingClientRect();
          const covered = Math.max(0, Math.min(mr.height / 2, mr.bottom - sh.getBoundingClientRect().top));
          if (covered > 0) { const pt = pubmap.project(target as Leaflet.LatLngExpression, 14); pt.y += covered / 2; target = pubmap.unproject(pt, 14); }
        }
        pubmap.flyTo(target, 14, { duration: 0.5 });
      }

      // ── Live location: a locate button on the map and a pulsing blue dot that follows you ──
      function addLocate(map: Leaflet.Map) {
        if (!('geolocation' in navigator)) return;
        const Ctl = L.Control.extend({
          onAdd() {
            const btn = L.DomUtil.create('button', 'me-btn') as HTMLButtonElement;
            btn.type = 'button';
            btn.setAttribute('aria-label', 'Show my location'); btn.title = 'Show my location';
            btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
            L.DomEvent.disableClickPropagation(btn);
            L.DomEvent.on(btn, 'click', () => {
              if (meWatch !== null && meLast) { map.flyTo(meLast, Math.max(map.getZoom(), 15), { duration: 0.5 }); return; }
              startMe(map, btn, true);
            });
            // Already allowed before? Show the dot right away, without moving the map.
            try {
              navigator.permissions?.query({ name: 'geolocation' as PermissionName }).then((r) => { if (r.state === 'granted' && meWatch === null) startMe(map, btn, false); }, () => {});
            } catch { /* older browsers */ }
            return btn;
          },
        });
        new Ctl({ position: 'topleft' }).addTo(map);
      }
      function meNote(map: Leaflet.Map, text: string) {
        const box = map.getContainer();
        box.querySelector('.me-note')?.remove();
        const n = document.createElement('div'); n.className = 'me-note'; n.setAttribute('role', 'status'); n.textContent = text;
        box.appendChild(n); setTimeout(() => n.remove(), 4000);
      }
      function startMe(map: Leaflet.Map, btn: HTMLButtonElement, fly: boolean) {
        btn.classList.add('wait');
        let first = true;
        meWatch = navigator.geolocation.watchPosition((pos) => {
          if (disposed) return;
          const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
          meLast = ll;
          const acc = Math.min(pos.coords.accuracy || 0, 2000);
          if (!meDot) {
            meRing = L.circle(ll, { radius: acc, color: '#2FA9E0', weight: 1, opacity: 0.5, fillColor: '#2FA9E0', fillOpacity: 0.12, interactive: false }).addTo(map);
            meDot = L.marker(ll, {
              icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="me-dot" title="You are here"><span></span></div>' }),
              zIndexOffset: 2000, keyboard: false, interactive: false,
            }).addTo(map);
          } else { meDot.setLatLng(ll); meRing?.setLatLng(ll).setRadius(acc); }
          btn.classList.remove('wait'); btn.classList.add('on');
          if (first && fly) map.flyTo(ll, Math.max(map.getZoom(), 15), { duration: 0.6 });
          first = false;
        }, (err) => {
          btn.classList.remove('wait', 'on');
          if (meWatch !== null) navigator.geolocation.clearWatch(meWatch);
          meWatch = null;
          if (fly) meNote(map, err.code === 1 ? 'Location is off for POVGo. Turn it on in your browser settings to see yourself on the map.' : 'Couldn’t find your location. Try again in a moment.');
        }, { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 });
      }

      function showPub() {
        if (!pubmap) {
          pubmap = L.map('pubmap', { zoomControl: true, scrollWheelZoom: false });
          L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).addTo(pubmap);
          pubmap.on('click', () => { if (sheetSpot && isPhone()) closeSheet(); });
          addLocate(pubmap);
        }
        pubActive.clear(); pubQuery = ''; pubSel = -1; pubVidP = null;
        ($('pubSearch') as HTMLInputElement).value = '';
        const chips = $('pubChips'); chips.innerHTML = '';
        const cuisineCounts: Record<string, number> = {};
        PUBSET.forEach((p) => { cuisineCounts[p.cuisine] = (cuisineCounts[p.cuisine] || 0) + 1; });
        // Alphabetical by the label you see, with Other first (far left).
        Object.keys(cuisineCounts).sort((a, b) => (a === 'other' ? -1 : b === 'other' ? 1 : cLabel(a).localeCompare(cLabel(b)))).forEach((c) => {
          const el = document.createElement('div'); el.className = 'pchip';
          el.innerHTML = `<span class="d" style="background:${cColor(c)}"></span>${esc(cLabel(c))}`;
          el.onclick = () => {
            if (pubActive.has(c)) pubActive.delete(c); else pubActive.add(c);
            el.classList.toggle('on'); el.style.background = el.classList.contains('on') ? cColor(c) : '';
            applyPubFilter();
          };
          chips.appendChild(el);
        });
        pubMarkers.forEach((m) => pubmap!.removeLayer(m)); pubMarkers = []; litMarker = -1;
        PUBSET.forEach((p, i) => {
          const m = L.marker([p.lat, p.lon], { icon: iconFor(p), zIndexOffset: zFor(p) }).addTo(pubmap!);
          m.on('click', () => selectPub(i)); pubMarkers[i] = m;
        });
        $('pubRight').innerHTML = PUBSET.length
          ? `<div class="empty"><div class="big">👈</div>Pick a place from the list — or a pin on the map — to watch its video right here.</div>`
          : `<div class="empty"><div class="big">📍</div>${mine ? 'Nothing here yet. Follow a creator or save a video and it will show up on this map.' : 'No spots on the map yet.'}</div>`;
        $('pubRight').classList.remove('show'); $('pubLeft').classList.remove('expanded');
        closeSheet();
        renderPubList();
        setTimeout(() => { pubmap!.invalidateSize(); applyPubFilter(true); }, 60);
      }

      function selectPub(i: number, dbId?: string, fromList?: boolean) {
        pubSel = i; const p = PUBSET[i];
        lightMarker(i);
        $('pubList').querySelectorAll('.pcard').forEach((x) => x.classList.toggle('on', Number((x as HTMLElement).dataset.i) === i));
        if (!pageMode) $('pubList').querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' });
        pubVidP = p;
        sheetSpot = null;
        // Phone: every pin shows its info sheet first (name, category, creator, videos); a tap on a cover plays it.
        // A deep link to a specific video still goes straight to the player.
        if (isPhone() && !dbId && spotVidCount(p) > 0) {
          $('pubRight').classList.remove('show');
          openSheet(p);
          if (pageMode && fromList) document.querySelector('#pub .pubmain')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        closeSheet(false);
        buildCreatorVideoList(p.creator);
        let g = allCreatorLocations.findIndex((loc) => loc === p);
        if (dbId) { const k = allCreatorVids.findIndex((v) => v.dbId === dbId); if (k >= 0) g = k; }
        playMode = false; // a new place starts on its cover; tap ▶ to load TikTok's player
        $('pubRight').classList.add('show');
        pubmap?.invalidateSize(); // the video panel changes the map's width
        renderPubVideo(g);
        // Picked from the list further down the page: scroll back up to the map and video.
        if (pageMode && fromList) document.querySelector('#pub .pubmain')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        fly(p.lat, p.lon);
      }

      function buildCreatorVideoList(creator: string) {
        allCreatorVids = []; allCreatorLocations = [];
        PUBSET.forEach((place) => {
          if (place.creator === creator) place.videos.forEach((vid) => { allCreatorVids.push(vid); allCreatorLocations.push(place); });
        });
      }

      // ── Phone: a spot with several videos opens a bottom sheet (peek / full) before the full-screen player ──
      // A "spot" is every place at the same address, so several creators who filmed the same venue share one sheet.
      type SpotVid = { v: Vid; p: Place };
      const isPhone = () => window.innerWidth <= 760;
      const addrKey = (a: string) => a.toLowerCase().replace(/[^a-z0-9]/g, '');
      const spotKeyOf = (p: Place) => addrKey(p.addr) || `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
      const spotPlaces = (p: Place) => { const k = spotKeyOf(p); return PUBSET.filter((q) => q === p || spotKeyOf(q) === k); };
      const spotVidCount = (p: Place) => spotPlaces(p).reduce((n, q) => n + q.videos.length, 0);
      let sheetSpot: { lead: Place; places: Place[]; vids: SpotVid[] } | null = null; // set while a sheet is open (also while its player is up)
      let sheetFull = false;
      let sheetTab = 'all'; // 'all' or a creator handle
      let sheetCtl: HTMLElement | null = null;
      const shDate = (v: Vid) => formatDate(v.date);
      const sheetVids = () => (!sheetSpot ? [] : sheetTab === 'all' ? sheetSpot.vids : sheetSpot.vids.filter((x) => x.p.creator === sheetTab));
      const creatorAvatar = (h: string) => {
        const c = CREATORS.find((x) => x.handle === h);
        return c?.avatar ? `<img src="${esc(c.avatar)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">` : esc(h.charAt(0).toUpperCase());
      };
      function ensureSheet(): HTMLElement {
        let el = document.getElementById('pubSheet');
        if (el) return el;
        el = document.createElement('aside'); el.id = 'pubSheet'; el.className = 'pubsheet';
        el.setAttribute('aria-label', 'Videos at this spot');
        document.body.appendChild(el); sheetCtl = el;
        el.onclick = (e) => {
          const t = (e.target as HTMLElement).closest('[data-sh]') as HTMLElement | null;
          if (!t) return;
          const a = t.dataset.sh;
          if (a === 'play' && t.dataset.id) openPlayerFromSheet(t.dataset.id);
          else if (a === 'tab') { sheetTab = t.dataset.tab || 'all'; renderSheet(); }
          else if (a === 'toggle') setSheetFull(!sheetFull);
          else if (a === 'close') closeSheet();
        };
        // Drag the handle or header: up = full list, down = back to peek, down again = close. A plain tap toggles.
        let drag: { y: number; id: number; done: boolean } | null = null;
        el.addEventListener('pointerdown', (e) => {
          const tg = e.target as HTMLElement;
          drag = tg.closest('.shhandle,.shhead') && !tg.closest('button') ? { y: e.clientY, id: e.pointerId, done: false } : null;
        });
        const verdict = (dy: number) => { if (dy < 0) setSheetFull(true); else if (sheetFull) setSheetFull(false); else closeSheet(); };
        el.addEventListener('pointermove', (e) => {
          const d = drag; if (!d || d.done || d.id !== e.pointerId) return;
          const dy = e.clientY - d.y;
          if (Math.abs(dy) >= 36) { d.done = true; verdict(dy); }
        });
        el.addEventListener('pointercancel', () => { drag = null; });
        el.addEventListener('pointerup', (e) => {
          const d = drag; drag = null;
          if (!d || d.done || d.id !== e.pointerId) return;
          const dy = e.clientY - d.y;
          if (Math.abs(dy) < 8) setSheetFull(!sheetFull); else if (Math.abs(dy) >= 24) verdict(dy);
        });
        return el;
      }
      function renderSheet() {
        if (!sheetSpot) return;
        const el = ensureSheet();
        const { lead, vids } = sheetSpot;
        const handles = [...new Set(vids.map((x) => x.p.creator))];
        const multi = handles.length > 1;
        const shown = sheetVids();
        const watched = curVid && vids.some((x) => x.v.dbId === curVid!.dbId) ? curVid.dbId : '';
        const newest = vids[0] ? shDate(vids[0].v) : '';
        const vw = `${vids.length} video${vids.length === 1 ? '' : 's'}`;
        const sub = multi ? `${vw} · ${handles.length} creators · newest ${newest}` : `${vw} · @${esc(handles[0])} · ${vids.length === 1 ? 'posted' : 'newest'} ${newest}`;
        // Category of this spot (every distinct one when creators filed it differently), as coloured chips.
        const cats = [...new Set(sheetSpot.places.map((q) => q.cuisine || 'other'))];
        const catChips = `<span class="shcats">${cats.map((c) => `<span class="shcat"><i style="background:${cColor(c)}"></i>${esc(cLabel(c))}</span>`).join('')}</span>`;
        // A cover. In the strip it is its own button; in a list row (already a button) it is only a picture.
        const thumb = (x: SpotVid, inRow = false) => {
          const img = x.v.cover ? `<img src="${esc(x.v.cover)}" referrerpolicy="no-referrer" alt="" loading="lazy" onerror="this.remove()">` : '';
          const inner = `${img}<span class="pl">▶</span>${inRow ? '' : `<span class="dt">${esc(shDate(x.v))}</span>`}`;
          return inRow
            ? `<span class="shth">${inner}</span>`
            : `<button type="button" class="shth${x.v.dbId === watched ? ' on' : ''}" data-sh="play" data-id="${esc(x.v.dbId)}" aria-label="Watch the ${esc(shDate(x.v))} video by @${esc(x.p.creator)}">${inner}</button>`;
        };
        const tabs = multi ? `<div class="shtabs" role="tablist" aria-label="Creators at this spot">
            <button type="button" role="tab" class="shtab all${sheetTab === 'all' ? ' on' : ''}" data-sh="tab" data-tab="all" aria-selected="${sheetTab === 'all'}">All ${vids.length}</button>
            ${handles.map((h) => `<button type="button" role="tab" class="shtab${sheetTab === h ? ' on' : ''}" data-sh="tab" data-tab="${esc(h)}" aria-selected="${sheetTab === h}"><span class="av">${creatorAvatar(h)}</span><span class="nm">@${esc(h)} · ${vids.filter((x) => x.p.creator === h).length}</span></button>`).join('')}
          </div>` : '';
        const rows = shown.map((x) => `<button type="button" class="shrow${x.v.dbId === watched ? ' on' : ''}" data-sh="play" data-id="${esc(x.v.dbId)}">
            ${thumb(x, true)}
            <span class="rt"><b>@${esc(x.p.creator)}</b><span>${esc(shDate(x.v))}${x.v === vids[0].v ? ' · <em class="new">NEWEST</em>' : ''}</span></span>
            <span class="go" aria-hidden="true">▶</span></button>`).join('');
        el.className = `pubsheet show${sheetFull ? ' full' : ''}${multi ? ' multi' : ''}`;
        el.innerHTML = `<div class="shhandle"><span></span></div>
          <div class="shhead"><div class="shtitle"><b>${esc(lead.name)}</b>${catChips}<span class="shsub">${sub}</span></div>
            <button type="button" class="shexp" data-sh="toggle" aria-label="${sheetFull ? 'Show less' : 'Show all videos'}">${sheetFull ? '▼' : '▲'}</button>
            <button type="button" class="shx" data-sh="close" aria-label="Close">✕</button></div>
          ${tabs}
          <div class="shstrip">${shown.map((x) => thumb(x)).join('')}</div>
          <div class="shbody"><div class="shaddr">📍 ${esc(lead.addr)}</div><div class="shlist">${rows}</div>
            <div class="shfoot"><a class="shgo" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(lead.addr)}">Directions</a></div></div>`;
      }
      function setSheetFull(on: boolean) {
        sheetFull = on;
        const el = document.getElementById('pubSheet'); if (!el) return;
        el.classList.toggle('full', on);
        const b = el.querySelector('.shexp'); if (b) { b.textContent = on ? '▼' : '▲'; b.setAttribute('aria-label', on ? 'Show less' : 'Show all videos'); }
        if (on) (el.querySelector('.shlist') as HTMLElement | null)?.scrollTo?.(0, 0);
      }
      function openSheet(p: Place) {
        const places = spotPlaces(p);
        const vids: SpotVid[] = [];
        places.forEach((q) => q.videos.forEach((v) => vids.push({ v, p: q })));
        vids.sort((a, b) => (b.v.date > a.v.date ? 1 : b.v.date < a.v.date ? -1 : 0));
        sheetSpot = { lead: p, places, vids }; sheetTab = 'all'; sheetFull = false;
        curVid = null;
        renderSheet();
        fly(p.lat, p.lon);
      }
      /** Hide the sheet. `clear` also drops the pin highlight (the map was tapped or ✕ pressed). */
      function closeSheet(clear = true) {
        sheetSpot = null; sheetFull = false;
        const el = document.getElementById('pubSheet');
        if (el) el.classList.remove('show', 'full');
        if (clear) {
          lightMarker(-1); pubSel = -1;
          document.getElementById('pubList')?.querySelectorAll('.pcard.on').forEach((x) => x.classList.remove('on'));
        }
      }
      /** A cover or row was tapped: play it full screen. Swiping and auto-advance then walk the videos at this spot (honouring the creator tab). */
      function openPlayerFromSheet(dbId: string) {
        if (!sheetSpot) return;
        const list = sheetVids();
        const g = list.findIndex((x) => x.v.dbId === dbId);
        if (g < 0) return;
        allCreatorVids = list.map((x) => x.v); allCreatorLocations = list.map((x) => x.p);
        playMode = true; // the tap that opened this is the gesture TikTok needs to autoplay
        $('pubRight').classList.add('show');
        renderPubVideo(g);
      }

      // Swipe / tap on the video: state for the gesture layer that sits over TikTok's frame.
      let curG = 0;                       // index of the video on screen in allCreatorVids
      let ttState = -1;                   // TikTok player state: -1 init, 0 ended, 1 playing, 2 paused, 3 buffering
      let swDir: '' | 'up' | 'down' = ''; // which way the next video should slide in
      const ttSend = (type: string, value?: number) => {
        const frame = $('pubRight').querySelector('iframe') as HTMLIFrameElement | null;
        frame?.contentWindow?.postMessage({ type, ...(value === undefined ? {} : { value }), 'x-tiktok-player': true }, 'https://www.tiktok.com');
      };
      // Sound: keep it on while swiping. A new TikTok player can start muted (browsers only allow sound after a tap),
      // so each one is asked to unmute as soon as it's ready. If it still reports muted, a "Tap for sound" pill appears.
      // Muting in TikTok's own volume control turns this off (and is remembered in this browser) until sound is turned back on.
      let soundOn = true;
      try { if (localStorage.getItem('povgo_sound') === 'off') soundOn = false; } catch { /* private mode */ }
      let ttMuted: boolean | null = null;  // what the player last reported (null = nothing yet)
      let sawUnmuted = false, lastUnmuteAt = 0, soundTok = 0;
      const saveSound = (on: boolean) => { soundOn = on; try { if (on) localStorage.removeItem('povgo_sound'); else localStorage.setItem('povgo_sound', 'off'); } catch { /* private mode */ } };
      const hideSoundPill = () => { $('pubRight')?.querySelector('.soundpill')?.remove(); };
      function showSoundPill() {
        const rv = $('pubRight')?.querySelector('.rv');
        if (!rv || rv.querySelector('.soundpill')) return;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'soundpill'; b.dataset.act = 'sound';
        b.innerHTML = '<span aria-hidden="true">🔇</span> Tap for sound';
        rv.appendChild(b);
      }
      /** Ask the current player to unmute, then check back: if it still says muted, show the pill. */
      function wantSound(tries = 0) {
        if (!soundOn) return;
        const tok = soundTok;
        lastUnmuteAt = Date.now();
        ttSend('unMute');
        setTimeout(() => {
          if (tok !== soundTok || !soundOn || ttMuted === false) return;
          if (tries < 1) wantSound(tries + 1);
          else if (ttMuted === true) showSoundPill();
        }, 900);
      }
      function stepClip(dir: 1 | -1) {
        const total = allCreatorVids.length;
        if (total < 2) return;
        swDir = dir === 1 ? 'up' : 'down';
        renderPubVideo(curG + dir);
      }

      function renderPubVideo(gIdx: number) {
        if (!allCreatorVids.length) return;
        const total = allCreatorVids.length;
        gIdx = ((gIdx % total) + total) % total;
        const v = allCreatorVids[gIdx];
        const p = allCreatorLocations[gIdx];
        pubVidP = p;
        curVid = v;
        fly(p.lat, p.lon);
        const nextIdx = (gIdx + 1) % total, prevIdx = (gIdx - 1 + total) % total;
        curG = gIdx; ttState = -1;
        ttMuted = null; sawUnmuted = false; soundTok++; hideSoundPill();
        const dirCls = swDir ? ` sw-${swDir}` : ''; swDir = '';
        // A solid pill sits over TikTok's own like / comment / share column (it cannot be hidden with a player setting),
        // and carries the up / down controls. With only one video there is nothing to swipe to, so it holds Directions.
        const chev = (up: boolean) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${up ? 'M6 14l6-6 6 6' : 'M6 10l6 6 6-6'}"/></svg>`;
        const swipepill = total > 1
          ? `<div class="swipepill">
            <button class="clipbtn" data-g="${prevIdx}" aria-label="Previous - Newer video" title="Previous (Newer)">${chev(true)}</button>
            <span class="clippos">${gIdx + 1}/${total}</span>
            <span class="swlabel">SWIPE</span>
            <button class="clipbtn" data-g="${nextIdx}" aria-label="Next - Older video" title="Next (Older)">${chev(false)}</button>
          </div>`
          : `<div class="swipepill solo"><a class="swgo" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(p.addr)}" aria-label="Directions"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8-8-2z"/></svg><span>GO</span></a></div>`;
        const locationId = `${p.creator}|${p.addr}`;
        const collapsed = metaCollapsedState[locationId] ?? lastMetaCollapsed;
        const right = $('pubRight');
        right.dataset.loc = locationId;
        right.innerHTML = `
          <div class="rv${dirCls}"><div class="rstage">${playMode ? playerHtml(v) : posterHtml(v)}</div><div class="swipelayer" aria-hidden="true"></div><button class="mback" data-act="back">${sheetSpot && isPhone() ? '← Back' : '← Back to Map'}</button>${swipepill}</div>
          <div class="rmeta ${collapsed ? 'collapsed' : ''}">
            <h3 data-act="toggle"><span>${esc(p.name)}</span><span class="tag-in-header" style="background:${cColor(p.cuisine)}">#${esc(p.cuisine)}</span><span class="toggle-arrow">▼</span></h3>
            ${combinedMode ? `<div class="rby"><span class="d" style="background:${p.accent}"></span><a class="clink" href="/c/${encodeURIComponent(p.creator)}">@${esc(p.creator)}</a> · ${esc(p.creatorName)}</div>` : ''}
            <div class="raddr">📍 ${esc(p.addr)}</div>
            ${v.code ? `<div class="rcode">🏷 Code: ${esc(v.code)}</div>` : ''}
            <div class="rbtns">
              <a class="rbtn go" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(p.addr)}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8-8-2z"/></svg>Directions</a>
              <a class="rbtn tt" target="_blank" rel="noopener" href="https://www.tiktok.com/@${encodeURIComponent(p.creator)}/video/${encodeURIComponent(v.id)}"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>TikTok</a>
              <button class="rbtn sv${savedSet.has(v.dbId) ? ' on' : ''}" data-act="save" data-id="${esc(v.dbId)}" aria-pressed="${savedSet.has(v.dbId)}">${savedSet.has(v.dbId) ? '♥ Saved' : '♡ Save'}</button>
            </div>
            <div class="rlists" hidden></div>
          </div>`;
        renderListPicker(v.dbId);
        if (playMode) watchForSlowPlayer();
      }

      // ── Tap to play: show the cover first, load TikTok's player only when ▶ is tapped ──
      function playerSrc(id: string, bust = false) {
        return `https://www.tiktok.com/player/v1/${encodeURIComponent(id)}?autoplay=1&description=1&music_info=0${bust ? `&r=${Date.now()}` : ''}`;
      }
      const coverImg = (v: Vid) =>
        v.cover ? `<img class="rcover" src="${esc(v.cover)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">` : '';
      function posterHtml(v: Vid) {
        return `<div class="rposter" data-act="play">${coverImg(v)}<button class="rplay" data-act="play" aria-label="Play video">▶</button><span class="rhint">Tap to play</span></div>`;
      }
      function playerHtml(v: Vid, bust = false) {
        // Lets the promo pop-up count plays (a retry of the same video isn't a new play).
        if (!bust) window.dispatchEvent(new CustomEvent('povgo:play', { detail: { id: v.id } }));
        return `<iframe src="${playerSrc(v.id, bust)}" allow="autoplay;encrypted-media;fullscreen" allowfullscreen></iframe>`;
      }
      function failHtml(v: Vid, creator: string) {
        return `<div class="rposter rfailed">${coverImg(v)}<div class="rfail">
            <p>This video won't play here right now.</p>
            <a class="rbtn tt" target="_blank" rel="noopener" href="https://www.tiktok.com/@${encodeURIComponent(creator)}/video/${encodeURIComponent(v.id)}">▶ Watch on TikTok</a>
            <button class="rtry" data-act="retry">↻ Try again</button>
          </div></div>`;
      }
      // If TikTok's player hasn't said it's ready after a while, offer a way out
      // (it can sit black when TikTok is limiting embeds) without removing the player.
      let slowTimer: ReturnType<typeof setTimeout> | null = null;
      function watchForSlowPlayer() {
        if (slowTimer) clearTimeout(slowTimer);
        slowTimer = setTimeout(() => {
          const stage = $('pubRight')?.querySelector('.rstage');
          if (!stage || !stage.querySelector('iframe') || stage.querySelector('.rslow') || !curVid || !pubVidP) return;
          stage.insertAdjacentHTML('beforeend', `<div class="rslow">Taking a while?
            <a target="_blank" rel="noopener" href="https://www.tiktok.com/@${encodeURIComponent(pubVidP.creator)}/video/${encodeURIComponent(curVid.id)}">▶ Watch on TikTok</a>
            <button data-act="retry">↻ Try again</button></div>`);
        }, 8000);
      }
      // Leaving the video view: swap TikTok's player back to the cover so playback (and sound) stops.
      function stopPlayer() {
        if (slowTimer) clearTimeout(slowTimer);
        playMode = false;
        const stage = $('pubRight')?.querySelector('.rstage');
        if (stage && curVid && stage.querySelector('iframe')) stage.innerHTML = posterHtml(curVid);
      }
      function startPlayer(bust = false) {
        if (!curVid) return;
        playMode = true;
        const stage = $('pubRight').querySelector('.rstage');
        if (stage) stage.innerHTML = playerHtml(curVid, bust);
        watchForSlowPlayer();
      }

      // TikTok's player reports errors (server error, playback error, autoplay blocked) via postMessage.
      onPlayerMessage = (e: MessageEvent) => {
        if (e.origin !== 'https://www.tiktok.com') return;
        let d = e.data;
        if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
        if (!d || !d['x-tiktok-player']) return;
        const frame = $('pubRight')?.querySelector('iframe');
        if (!frame || e.source !== frame.contentWindow) return;
        if (d.type === 'onPlayerReady' || d.type === 'onStateChange') {
          if (slowTimer) clearTimeout(slowTimer);
          $('pubRight').querySelector('.rslow')?.remove();
        }
        if (d.type === 'onPlayerReady') { ttMuted = null; sawUnmuted = false; soundTok++; hideSoundPill(); wantSound(); }
        if (d.type === 'onStateChange' && d.value === 1 && soundOn && ttMuted !== false && Date.now() - lastUnmuteAt > 1500) wantSound();
        if (d.type === 'onMute') {
          ttMuted = Boolean(d.value);
          if (!ttMuted) { sawUnmuted = true; hideSoundPill(); if (!soundOn && Date.now() - lastUnmuteAt > 1500) saveSound(true); }
          // Muted again after having sound, and not by us: the person muted it, so leave it muted from now on.
          else if (sawUnmuted && soundOn && Date.now() - lastUnmuteAt > 1500) { saveSound(false); hideSoundPill(); }
        }
        if (d.type === 'onStateChange' && typeof d.value === 'number') {
          ttState = d.value;
          // Finished: go straight to the next spot (or replay if there is only one) so TikTok's "More videos on TikTok" screen never shows.
          if (d.value === 0) { if (allCreatorVids.length > 1) stepClip(1); else { ttSend('seekTo', 0); ttSend('play'); } }
        }
        if (d.type === 'onPlayerError' && curVid && pubVidP) {
          if (slowTimer) clearTimeout(slowTimer);
          const stage = $('pubRight').querySelector('.rstage');
          if (stage) stage.innerHTML = failHtml(curVid, pubVidP.creator);
        }
      };
      window.addEventListener('message', onPlayerMessage);

      // Save a video to the signed-in fan's My Videos (sends signed-out visitors to sign in first).
      async function toggleSave(dbId: string, btn: HTMLElement) {
        if (!userId) { window.location.href = `/login?next=${encodeURIComponent(`/?focus=${dbId}`)}`; return; }
        // Every saved spot needs a group, so saving opens the group picker instead of saving straight away.
        if (!savedSet.has(dbId)) { listsOpenFor = dbId; listNew = false; renderListPicker(dbId); return; }
        const was = savedSet.has(dbId);
        if (was) savedSet.delete(dbId); else savedSet.add(dbId);
        const paint = () => {
          const on = savedSet.has(dbId);
          btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on));
          btn.textContent = on ? '♥ Saved' : '♡ Save';
        };
        paint();
        const supabase = getSupabase();
        const { error } = was
          ? await supabase.from('saved_videos').delete().eq('user_id', userId).eq('video_id', dbId)
          : await supabase.from('saved_videos').insert({ user_id: userId, video_id: dbId });
        if (error) { if (was) savedSet.add(dbId); else savedSet.delete(dbId); paint(); }
        else {
          window.dispatchEvent(new Event('povgo:achievements-check')); // achievements: count this save now
          if (was) {
            // Unsaving removes it from every group too.
            const lids = LISTS.filter((l) => l.ids.has(dbId)).map((l) => l.id);
            if (lids.length) {
              await supabase.from('list_items').delete().eq('video_id', dbId).in('list_id', lids);
              LISTS.forEach((l) => l.ids.delete(dbId));
            }
            if (mine) SAVED_IDS.delete(dbId);
          } else if (mine) SAVED_IDS.add(dbId);
          if (listsOpenFor === dbId) renderListPicker(dbId);
          if (mine) renderGroups();
          window.dispatchEvent(new CustomEvent('povgo:lists-changed'));
        }
      }

      // ── Add the video you're watching to one of your groups (lists) without leaving the map ──
      let listsOpenFor: string | null = null;
      let listNew = false;
      let listBusy = false;
      const goLogin = (dbId: string) => { window.location.href = `/login?next=${encodeURIComponent(`/?focus=${dbId}`)}`; };
      function renderListPicker(dbId: string) {
        const el = $('pubRight').querySelector('.rlists') as HTMLElement | null;
        const opener = $('pubRight').querySelector('[data-act="lists"]') as HTMLElement | null;
        if (!el) return;
        const open = listsOpenFor === dbId;
        el.hidden = !open;
        opener?.classList.toggle('open', open); opener?.setAttribute('aria-expanded', String(open));
        if (!open) return;
        const chips = LISTS.map((l) => {
          const has = l.ids.has(dbId);
          return `<button type="button" class="lchip${has ? ' on' : ''}" data-act="list" data-lid="${esc(l.id)}" data-id="${esc(dbId)}" aria-pressed="${has}">${has ? '✓ ' : ''}${esc(l.name)}</button>`;
        }).join('');
        const form = listNew || !LISTS.length
          ? `<form class="rl-form" data-id="${esc(dbId)}"><input name="n" placeholder="Date night" maxlength="60" aria-label="New group name" autocomplete="off"><button class="lchip on" type="submit">Create</button></form>` : '';
        el.innerHTML = `<div class="rl-h">${!savedSet.has(dbId) ? (LISTS.length ? 'Pick a group to save this spot' : 'Make a group to save this spot') : LISTS.length ? 'Add to a group' : 'Make your first group'}</div>
          <div class="rl-chips">${chips}${listNew || !LISTS.length ? '' : '<button type="button" class="lchip new" data-act="newlist">+ New group</button>'}</div>${form}`;
        if (listNew) (el.querySelector('input') as HTMLInputElement | null)?.focus();
      }
      /** Saving is what puts a video in My Videos, so adding it to a group saves it too. */
      async function ensureSaved(dbId: string): Promise<boolean> {
        if (savedSet.has(dbId)) return true;
        const { error } = await getSupabase().from('saved_videos').insert({ user_id: userId, video_id: dbId });
        if (error) return false;
        savedSet.add(dbId); if (mine) SAVED_IDS.add(dbId);
        window.dispatchEvent(new Event('povgo:achievements-check'));
        const sv = $('pubRight').querySelector(`.rbtn.sv[data-id="${dbId}"]`) as HTMLElement | null;
        if (sv) { sv.classList.add('on'); sv.setAttribute('aria-pressed', 'true'); sv.textContent = '♥ Saved'; }
        return true;
      }
      async function toggleListItem(dbId: string, listId: string) {
        if (!userId) { goLogin(dbId); return; }
        const l = LISTS.find((x) => x.id === listId); if (!l || listBusy) return;
        listBusy = true;
        const sb = getSupabase();
        let ok = true;
        if (l.ids.has(dbId)) {
          ok = !(await sb.from('list_items').delete().eq('list_id', listId).eq('video_id', dbId)).error;
          if (ok) l.ids.delete(dbId);
        } else if (await ensureSaved(dbId)) {
          ok = !(await sb.from('list_items').insert({ list_id: listId, video_id: dbId })).error;
          if (ok) l.ids.add(dbId);
        } else ok = false;
        listBusy = false;
        if (ok) { if (mine) renderGroups(); changed(); }
        renderListPicker(dbId);
      }
      async function createListFor(dbId: string, name: string) {
        if (!userId || listBusy) return;
        listBusy = true;
        const { data: row, error } = await getSupabase().from('lists').insert({ user_id: userId, name }).select('id, name').single();
        listBusy = false;
        if (error || !row) return;
        LISTS.push({ id: row.id as string, name: row.name as string, ids: new Set() });
        window.dispatchEvent(new Event('povgo:achievements-check'));
        listNew = false;
        await toggleListItem(dbId, row.id as string);
      }
      $('pubRight').onsubmit = (e) => {
        e.preventDefault();
        const form = e.target as HTMLFormElement;
        const name = ((form.elements.namedItem('n') as HTMLInputElement | null)?.value || '').trim().slice(0, 60);
        if (name && form.dataset.id) createListFor(form.dataset.id, name);
      };

      // Clicks inside the player panel (clip nav, date buttons, back, collapse, reload).
      $('pubRight').onclick = (e) => {
        const t = (e.target as HTMLElement).closest('[data-g],[data-act]') as HTMLElement | null;
        if (!t) return;
        if (t.dataset.g !== undefined) {
          if (t.classList.contains('clipbtn')) swDir = (t.getAttribute('aria-label') || '').startsWith('Next') ? 'up' : 'down';
          renderPubVideo(Number(t.dataset.g)); return;
        }
        if (t.dataset.act === 'back') {
          stopPlayer();
          $('pubRight').classList.remove('show');
          // Opened from a spot sheet: Back returns to that sheet (it never closed), with the video you watched marked.
          if (sheetSpot && isPhone()) { renderSheet(); if (sheetSpot) fly(sheetSpot.lead.lat, sheetSpot.lead.lon); return; }
          if (pubVidP) fly(pubVidP.lat, pubVidP.lon);
          pubmap?.invalidateSize();
        }
        if (t.dataset.act === 'save' && t.dataset.id) { toggleSave(t.dataset.id, t); return; }
        if (t.dataset.act === 'lists' && t.dataset.id) {
          if (!userId) { goLogin(t.dataset.id); return; }
          listsOpenFor = listsOpenFor === t.dataset.id ? null : t.dataset.id; listNew = false;
          renderListPicker(t.dataset.id); return;
        }
        if (t.dataset.act === 'list' && t.dataset.id && t.dataset.lid) { toggleListItem(t.dataset.id, t.dataset.lid); return; }
        if (t.dataset.act === 'newlist') { listNew = true; if (listsOpenFor) renderListPicker(listsOpenFor); return; }
        if (t.dataset.act === 'sound') { saveSound(true); hideSoundPill(); soundTok++; lastUnmuteAt = Date.now(); ttSend('unMute'); ttSend('play'); return; }
        if (t.dataset.act === 'play') startPlayer();
        if (t.dataset.act === 'retry') startPlayer(true);
        if (t.dataset.act === 'toggle') {
          const id = $('pubRight').dataset.loc ?? '';
          metaCollapsedState[id] = !(metaCollapsedState[id] ?? lastMetaCollapsed);
          lastMetaCollapsed = metaCollapsedState[id];
          $('pubRight').querySelector('.rmeta')?.classList.toggle('collapsed', metaCollapsedState[id]);
        }
      };

      // The gesture layer sits over the video (TikTok's frame would otherwise swallow touches). Swipe up = next spot,
      // swipe down = previous, a tap plays or pauses. The bottom 60px (TikTok's own controls) is left uncovered; Back to Map sits above the layer. Covering the top also stops taps on TikTok's profile header.
      let swStart: { x: number; y: number; id: number; tap: boolean; done: boolean } | null = null;
      let wheelAt = 0;
      // The pill counts as part of the gesture area too: it sits where a thumb naturally swipes. Only a tap on the bare video plays / pauses.
      const gestureEl = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.('.swipelayer, .swipepill') as HTMLElement | null;
      $('pubRight').addEventListener('pointerdown', (e) => {
        const g = gestureEl(e.target);
        swStart = g ? { x: e.clientX, y: e.clientY, id: e.pointerId, tap: g.classList.contains('swipelayer'), done: false } : null;
      });
      // A clear vertical drag counts as soon as it passes ~45px, so it still works if the browser never sends the finger-up.
      $('pubRight').addEventListener('pointermove', (e) => {
        const s = swStart;
        if (!s || s.done || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (Math.abs(dy) >= 45 && Math.abs(dy) > Math.abs(dx) * 1.4) { s.done = true; stepClip(dy < 0 ? 1 : -1); }
      });
      $('pubRight').addEventListener('pointercancel', () => { swStart = null; });
      $('pubRight').addEventListener('pointerup', (e) => {
        const s = swStart; swStart = null;
        if (!s || s.done || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (Math.abs(dy) >= 40 && Math.abs(dy) > Math.abs(dx) * 1.4) { stepClip(dy < 0 ? 1 : -1); return; }
        if (s.tap && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
          if (!playMode) startPlayer();
          else ttSend(ttState === 1 ? 'pause' : 'play');
        }
      });
      $('pubRight').addEventListener('wheel', (e) => {
        if (!gestureEl(e.target) || Math.abs(e.deltaY) < 30 || Date.now() - wheelAt < 700) return;
        wheelAt = Date.now(); stepClip(e.deltaY > 0 ? 1 : -1);
      }, { passive: true });

      function visiblePub(i: number) {
        const p = PUBSET[i];
        if (groupOn && !groupIdx.has(i)) return false;
        if (pubType !== 'all' && !p.types.includes(pubType)) return false;
        if (pubActive.size && !pubActive.has(p.cuisine)) return false;
        if (pubQuery) {
          const hay = `${p.name} ${p.city} ${p.addr} ${p.cuisine} ${p.creator} ${p.creatorName}`.toLowerCase();
          if (!hay.includes(pubQuery)) return false;
        }
        return true;
      }

      function renderPubList() {
        const el = $('pubList'); el.innerHTML = '';
        const mkCard = (p: Place, i: number, gk: string | null) => {
          const card = document.createElement('div'); card.className = 'pcard' + (i === pubSel ? ' on' : ''); card.dataset.i = String(i);
          const remove = mine && isList(gk) ? '<button class="premove" type="button">Remove</button>' : '';
          const by = combinedMode ? `<span class="by"><span class="d" style="background:${p.accent}"></span><a class="clink" href="/c/${encodeURIComponent(p.creator)}" onclick="event.stopPropagation()">@${esc(p.creator)}</a></span>` : '';
          const mt = `<span class="cz" style="background:${cColor(p.cuisine)}">${esc(cLabel(p.cuisine))}</span> ${esc(p.city)}${p.videos.length > 1 ? ` <span class="vcount">🔁 ${p.videos.length}</span>` : ''}${p.featured ? ' <span class="star">★ TOP PICK</span>' : ''}`;
          // Name (with Remove far right) on top; creator, label and city share the next line.
          card.innerHTML = `<div class="ctop"><h4>${esc(p.name)}</h4>${remove}</div>
            <div class="crow">${by}<span class="mt">${mt}</span></div>`;
          card.onclick = () => selectPub(i, undefined, true);
          const rm = card.querySelector('.premove') as HTMLElement | null;
          if (rm) rm.onclick = (ev) => { ev.stopPropagation(); removeFromList(p, gk!); };
          return card;
        };
        if (mine && CUR === 'all') {
          // Every group at once: a section per group, with its photo and name.
          sectionOrder().forEach((k) => {
            const idxs = PUBSET.map((_, i) => i).filter((i) => secKeys(PUBSET[i]).includes(k));
            const d = gdef(k); if (!idxs.length || !d) return;
            const sec = document.createElement('div'); sec.className = 'gsec';
            sec.innerHTML = `<div class="gsec-h" style="--gc:${d.color}">${collage(coversOf(idxs.map((i) => PUBSET[i])))}<h3>${esc(d.name)}</h3><span class="gsec-n">${spotWord(idxs.length)}</span></div><div class="gsec-cards"></div>`;
            const box = sec.querySelector('.gsec-cards')!;
            idxs.forEach((i) => box.appendChild(mkCard(PUBSET[i], i, k)));
            el.appendChild(sec);
          });
        } else PUBSET.forEach((p, i) => el.appendChild(mkCard(p, i, CUR)));
        if (mine && !PUBSET.length) {
          el.innerHTML = `<p class="lp-hint">${LISTS.length ? 'Nothing here yet. Tap Save on a video and pick this group.' : 'Make a group with + New list, then tap Save on any video and pick it.'}</p>`;
        }
      }

      // Group photo blocks under the creator's map, above the search: All + each public group.
      function renderCreatorGroups() {
        const el = document.getElementById('pubGroups'); if (!el || !embedded) return;
        if (!GROUPS.length) { el.hidden = true; $('pub').classList.remove('hasg'); return; }
        const inG = (g: Group | null) => PUBSET.filter((p) => !g || p.videos.some((v) => g.ids.includes(v.dbId)));
        const tile = (id: string, name: string, color: string, ps: Place[]) =>
          `<button type="button" class="gtile${groupSel === id ? ' on' : ''}" data-cg="${esc(id)}" style="--gc:${color}" aria-pressed="${groupSel === id}">
            ${collage(coversOf(ps))}<span class="gnm">${esc(name)}</span><span class="gct">${spotWord(ps.length)}</span></button>`;
        el.innerHTML = tile('all', 'All', INK, inG(null)) + GROUPS.map((g, i) => tile(g.id, g.name, LIST_COLORS[i % LIST_COLORS.length], inG(g))).join('');
        el.hidden = false; $('pub').classList.add('hasg');
      }
      document.getElementById('pubGroups')?.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest('[data-cg]') as HTMLElement | null;
        if (b) window.dispatchEvent(new CustomEvent('povgo:group', { detail: { id: b.dataset.cg === 'all' ? null : b.dataset.cg } }));
      });
      function setGroup(id: string) {
        const g = GROUPS.find((x) => x.id === id) ?? null;
        groupSel = g ? g.id : 'all'; renderCreatorGroups();
        groupOn = Boolean(g); groupIdx.clear();
        if (g) PUBSET.forEach((p, i) => { if (p.videos.some((v) => g.ids.includes(v.dbId))) groupIdx.add(i); });
        applyPubFilter(true);
      }

      let groupLinkDone = false;
      async function loadGroups(handle: string) {
        const { data } = await getSupabase().from('creator_groups')
          .select('id, name, creators!inner(tiktok_username), creator_group_items(video_id)')
          .eq('creators.tiktok_username', handle).eq('creators.hidden', false).eq('is_public', true).order('position').order('created_at');
        if (disposed) return;
        const onMap = new Set(PUBSET.flatMap((p) => p.videos.map((v) => v.dbId)));
        GROUPS = ((data ?? []) as unknown as { id: string; name: string; creator_group_items: { video_id: string }[] }[])
          .map((g) => ({ id: g.id, name: g.name, ids: (g.creator_group_items ?? []).map((x) => x.video_id).filter((id) => onMap.has(id)) }))
          .filter((g) => g.ids.length > 0);
        renderCreatorGroups();
        // A shared group link (/c/<handle>?group=<id>) opens with just that group showing.
        const wantG = new URLSearchParams(window.location.search).get('group');
        if (wantG && !groupLinkDone && GROUPS.some((g) => g.id === wantG)) {
          groupLinkDone = true;
          setGroup(wantG);
          document.getElementById('creator-map')?.scrollIntoView({ block: 'start' });
        }
      }

      // The type pills only list types that at least one place on the map has, and the whole bar stays hidden
      // until there are two or more of them (a filter with one choice is pointless). It fills in on its own
      // as creators are added to Fashion, Travel, Events...
      function syncTypePills() {
        const bar = document.getElementById('pubTypes');
        if (!bar) return;
        const present = new Set<string>();
        PUBSET.forEach((p) => p.types.forEach((t) => present.add(t)));
        const show = present.size >= 2;
        bar.style.display = show ? '' : 'none';
        bar.querySelectorAll<HTMLElement>('.ptype').forEach((b) => {
          const t = b.dataset.type ?? '';
          b.style.display = t === 'all' || present.has(t) ? '' : 'none';
        });
        if (pubType !== 'all' && !present.has(pubType)) {
          pubType = 'all';
          bar.querySelectorAll<HTMLElement>('.ptype').forEach((b) => {
            const on = b.dataset.type === 'all';
            b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
          });
        }
      }

      function applyPubFilter(fit?: boolean) {
        syncTypePills();
        let shown = 0, okCount = 0, listed = 0; const pts: [number, number][] = [];
        if (listy) {
          // A new search or category starts the list over at 15, back at the top.
          const sig = `${pubQuery}|${[...pubActive].sort().join(',')}|${groupOn}|${pubType}`;
          if (sig !== searchSig) { searchSig = sig; searchLimit = SEARCH_STEP; $('pubList').scrollTop = 0; }
        }
        PUBSET.forEach((p, i) => {
          const ok = visiblePub(i);
          const showPin = ok || pubVidP === p;
          if (ok) okCount++;
          const inList = ok && (!listy || listed++ < searchLimit);
          if (pubMarkers[i]) { if (showPin) pubmap!.addLayer(pubMarkers[i]); else pubmap!.removeLayer(pubMarkers[i]); }
          $('pubList').querySelectorAll(`.pcard[data-i="${i}"]`).forEach((c) => { (c as HTMLElement).style.display = inList ? '' : 'none'; });
          if (showPin) { shown++; pts.push([p.lat, p.lon]); }
        });
        $('pubList').querySelectorAll('.gsec').forEach((sec) => {
          const any = [...sec.querySelectorAll('.pcard')].some((c) => (c as HTMLElement).style.display !== 'none');
          (sec as HTMLElement).style.display = any ? '' : 'none';
        });
        $('pubCount').textContent = listy
          ? `Showing ${Math.min(searchLimit, okCount)} of ${okCount} place${okCount === 1 ? '' : 's'}`
          : `${shown} place${shown === 1 ? '' : 's'}`;
        if (fit && view) pubmap!.setView(view.center, view.zoom);
        else if (fit) {
          if (pts.length === 1) pubmap!.setView(pts[0], 13);
          else if (pts.length) pubmap!.fitBounds(L.latLngBounds(pts).pad(0.2));
          else pubmap!.setView([39.5, -98.35], 4);
        }
      }

      if (listy) {
        // Scrolled to the bottom of the list: show 15 more.
        $('pubList').addEventListener('scroll', () => {
          const l = $('pubList');
          if (l.scrollTop + l.clientHeight < l.scrollHeight - 60) return;
          const total = PUBSET.filter((_, i) => visiblePub(i)).length;
          if (searchLimit < total) { searchLimit += SEARCH_STEP; applyPubFilter(); }
        });
      }
      ($('pubSearch') as HTMLInputElement).oninput = (e) => { pubQuery = (e.target as HTMLInputElement).value.toLowerCase(); applyPubFilter(); };
      // Pop-up sheet controls exist only in the embedded layout.
      const sheetHandle = document.getElementById('sheetHandle'), srchToggle = document.getElementById('srchToggle');
      if (sheetHandle) sheetHandle.onclick = () => $('pubLeft').classList.toggle('expanded');
      if (srchToggle) srchToggle.onclick = () => $('pubLeft').classList.toggle('expanded');
      // Explore: the pills floating on the map. They only change the map (and its place list), never the Explore videos grid.
      const typesEl = document.getElementById('pubTypes');
      const showType = (t: string) => {
        pubType = t;
        typesEl?.querySelectorAll<HTMLElement>('.ptype').forEach((b) => {
          const on = b.dataset.type === t;
          b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
          if (on) b.scrollIntoView({ block: 'nearest', inline: 'center' });
        });
      };
      if (typesEl) typesEl.onclick = (e) => {
        const b = (e.target as Element).closest('.ptype') as HTMLElement | null;
        if (!b?.dataset.type) return;
        showType(b.dataset.type);
        applyPubFilter();
      };
      $('clearBtn').onclick = () => {
        pubActive.clear();
        showType('all');
        if (groupOn) setGroup('');
        document.querySelectorAll('#pubChips .pchip').forEach((chip) => { chip.classList.remove('on'); (chip as HTMLElement).style.background = ''; });
        applyPubFilter();
      };

      // ── Start: creator from URL, then focus a specific video if asked (?focus=<video id>) ──
      let start = CREATORS.some((c) => c.handle === want) ? want : null;
      const focusPlace = focusId ? ALL.find((p) => p.videos.some((v) => v.dbId === focusId)) : undefined;
      const pinPlace = !focusPlace && pinId ? ALL.find((p) => p.videos.some((v) => v.dbId === pinId)) : undefined;
      const wanted = focusPlace ?? pinPlace;
      if (wanted && start && wanted.creator !== start && !embedded) start = null;
      if (mine) {
        const wantList = params.get('list');
        openMine(wantList && (wantList === 'all' || isList(wantList)) ? wantList : defaultKey());
      } else openPub(start);
      if (embedded && CUR) loadGroups(CUR);
      if (!mine && focusPlace && PUBSET.includes(focusPlace)) setTimeout(() => selectPub(PUBSET.indexOf(focusPlace), focusId!), 150);
      if (!mine && pinPlace && PUBSET.includes(pinPlace)) setTimeout(() => {
        const i = PUBSET.indexOf(pinPlace);
        if (pubMarkers[i] && pubmap && !pubmap.hasLayer(pubMarkers[i])) pubmap.addLayer(pubMarkers[i]);
        lightMarker(i);
        document.getElementById('pubmap')?.scrollIntoView({ block: 'center' });
        pubmap?.flyTo([pinPlace.lat, pinPlace.lon], 16, { duration: 0.6 });
        const url = new URL(window.location.href); url.searchParams.delete('pin'); window.history.replaceState(null, '', url);
      }, 150);

      // Other parts of the page (the creator page's top 3) can open a spot here.
      onFocus = (e: Event) => {
        const { id, play } = (e as CustomEvent<{ id: string; play?: boolean }>).detail ?? {};
        const place = PUBSET.find((p) => p.videos.some((v) => v.dbId === id));
        if (!place) return;
        selectPub(PUBSET.indexOf(place), id);
        if (play) startPlayer();
      };
      window.addEventListener('povgo:focus', onFocus);
      // The group blocks under the creator's map (and the video grid below the page) narrow this map and list.
      onGroup = (e: Event) => setGroup(((e as CustomEvent<{ id: string | null }>).detail?.id) ?? '');
      window.addEventListener('povgo:group', onGroup);

      // Home page: tapping a spot card elsewhere on the page (/?focus=<id>) opens it on this map without a reload.
      if (home) {
        onDocClick = (e: MouseEvent) => {
          const a = (e.target as Element | null)?.closest?.('a[href^="/?focus="]') as HTMLAnchorElement | null;
          if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          const id = new URL(a.href).searchParams.get('focus');
          const place = id ? PUBSET.find((p) => p.videos.some((v) => v.dbId === id)) : undefined;
          if (!id || !place) return; // not on the map (no pin): let the link load normally
          e.preventDefault(); e.stopPropagation();
          window.scrollTo({ top: 0, behavior: 'smooth' });
          selectPub(PUBSET.indexOf(place), id);
        };
        document.addEventListener('click', onDocClick, true); // capture: runs before the Link's own handler
      }
    })();

    return () => {
      disposed = true;
      if (onPlayerMessage) window.removeEventListener('message', onPlayerMessage);
      if (onFocus) window.removeEventListener('povgo:focus', onFocus);
      if (onDocClick) document.removeEventListener('click', onDocClick, true);
      if (onGroup) window.removeEventListener('povgo:group', onGroup);
      document.getElementById('pubSheet')?.remove();
      if (meWatch !== null) navigator.geolocation.clearWatch(meWatch);
      meWatch = null; meDot = null; meRing = null;
      pubmap?.remove(); pubmap = null;
    };
  }, [initialCreator, embedded, home, view, mine, search, withList]);

  if (!supabaseConfigured) return <p className="p-6 text-sm">Supabase isn&apos;t connected yet.</p>;

  if (!embedded) {
    // Full page: nav, map card (+ video panel), then search, chips and the scrolling list.
    return (
      <>
        <style>{FAN_CSS}</style>
        {!home && !mine && <SiteNav active={search ? undefined : 'home'} />}
        <div id="pub" className={home ? (withList ? 'page home search withlist' : 'page home') : mine ? 'page mine' : search ? 'page search' : 'page'}>
          <div className="pagewrap">
            <div className="pubbar">
              <a className="pfp" id="pubPfp" href="/" title="POVGo home" />
              <div className="pubwho"><div className="nm" id="pubName">{mine ? 'All saved' : 'All Spots'}</div><div className="h" id="pubHandle">Loading…</div></div>
              <a className="pubview" id="pubView" href="/" hidden>View page</a>
              <select className="pubsel" id="pubCreator" style={mine ? { display: 'none' } : undefined} aria-label="Choose creator"><option>{mine ? 'All saved' : 'All creators'}</option></select>
            </div>
            {withList ? (
              <div className="exhero">
                <div className="pubmain">
                  <div id="pubmap"><div className="pubload" id="pubLoading">Loading map…</div></div>
                  <div className="ptypes" id="pubTypes" role="group" aria-label="Type of spot" style={{ display: "none" }}>
                    {TYPE_PILLS.map((t) => (
                      <button key={t.key} type="button" data-type={t.key} aria-pressed={t.key === 'all'} className={`ptype${t.key === 'all' ? ' on' : ''}`}>
                        {t.icon && <span aria-hidden="true">{t.icon}</span>}{t.label}
                      </button>
                    ))}
                  </div>
                  <aside className="pubright" id="pubRight" />
                </div>
                <div className="exside">{children}</div>
              </div>
            ) : (
            <div className="pubmain">
              <div id="pubmap"><div className="pubload" id="pubLoading">Loading map…</div></div>
              <aside className="pubright" id="pubRight" />
            </div>
            )}
            {mine && <section className="gpick" id="pubGroups" aria-label="Groups" />}
            <section className="publist" id="pubLeft" aria-label="Places">
              {search && (
                <a href="/search/creator" className="mb-3 flex items-center gap-3 rounded-2xl bg-frost px-4 py-3 no-underline" style={{ color: '#13293a' }}>
                  <span aria-hidden="true" className="text-xl">🔎</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-extrabold">Map a creator</span>
                    <span className="block text-xs font-bold" style={{ color: '#1c7fb0' }}>Type any TikTok @tag and see their spots. One-time, nothing saved.</span>
                  </span>
                  <span aria-hidden="true" className="font-extrabold">›</span>
                </a>
              )}
              <div className="srch"><input id="pubSearch" type="search" placeholder="Search places…" autoComplete="off" /></div>
              <div className="pubchips-wrapper">
                <button className="pchip clear-btn" id="clearBtn">✕ Clear</button>
                <div className="pubchips-bar" id="pubChips" />
              </div>
              <div id="pubCount" />
              <div id="pubList" />
            </section>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <style>{FAN_CSS}</style>
      <div id="pub" className={embedded ? 'embed' : undefined}>
        <div className="pubbar" hidden={embedded}>
          <a className="publogo" href="/" aria-label="POVGo home"><Logo tone="onIce" className="h-[30px] w-auto" /></a>
          <span className="pubdiv" aria-hidden="true" />
          <a className="pfp" id="pubPfp" href="/" title="POVGo home" />
          <div className="pubwho"><div className="nm" id="pubName">All Spots</div><div className="h" id="pubHandle">Loading…</div></div>
          <NavLinks className="pubnav" />
          <span className="pubbreak" aria-hidden="true" />
          <a className="pubview" id="pubView" href="/" hidden>View page</a>
          <select className="pubsel" id="pubCreator" aria-label="Choose creator"><option>All creators</option></select>
        </div>
        <div className="pubmain">
          <aside className="publeft" id="pubLeft">
            <div className="sheethandle" id="sheetHandle" />
            <div className="pubchips-wrapper">
              <button className="pchip clear-btn" id="clearBtn">✕ Clear</button>
              <div className="pubchips-bar" id="pubChips" />
            </div>
            <section className="gpick" id="pubGroups" aria-label="Groups" hidden />
            <div className="srch">
              <input id="pubSearch" placeholder="Search places…" autoComplete="off" />
              <button className="srch-toggle" id="srchToggle">▼</button>
            </div>
            <div id="pubCount" />
            <div id="pubList" />
          </aside>
          <div id="pubmap"><div className="pubload" id="pubLoading">Loading map…</div></div>
          <aside className="pubright" id="pubRight" />
        </div>
      </div>
    </>
  );
}
