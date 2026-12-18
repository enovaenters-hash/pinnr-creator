'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import type { Video } from '@/lib/types';

/**
 * Plays one of the creator's own videos in a popup on My Spots. Arrow buttons (or the arrow keys) step through the
 * list as it is filtered and sorted. Close with ✕, Escape, or a tap outside.
 */
export default function VideoPopup({ videos, id, onChange, onClose, onEdit, mapHref }: {
  videos: Video[]; id: string; onChange: (id: string) => void; onClose: () => void; onEdit: (id: string) => void;
  /** Link to this video's pin on the public map, or null when it has none. */
  mapHref: (v: Video) => string | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const i = videos.findIndex((v) => v.id === id);
  const v = videos[i];
  const prev = videos[i - 1];
  const next = videos[i + 1];

  // Lock the page behind it, focus the popup, and give focus back on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus();
    return () => { document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && prev) onChange(prev.id);
      else if (e.key === 'ArrowRight' && next) onChange(next.id);
      else if (e.key === 'Tab' && box.current) {
        const all = [...box.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], iframe')];
        const first = all[0]; const last = all[all.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [prev, next, onChange, onClose]);

  if (!v) return null;
  const onMap = mapHref(v);
  const step = 'grid h-10 w-10 place-items-center rounded-full bg-frost text-lg font-extrabold text-ink disabled:opacity-30 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ice';

  return (
    <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-ink/70 p-3" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={v.place_name || 'Your video'} tabIndex={-1}
        className="flex max-h-full w-full max-w-sm flex-col overflow-hidden rounded-3xl bg-white shadow-2xl outline-none">
        <div className="flex items-start gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-ink">{v.place_name || 'No place name'}</p>
            <p className={`truncate text-xs ${v.address ? 'text-gray-500' : 'text-amber-600'}`}>{v.address || 'Needs an address'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close video" className={`${step} shrink-0`}>✕</button>
        </div>
        {/* The key reloads the player for each video. allow="autoplay" lets the tap that opened this start it. */}
        <iframe key={v.id} title={v.place_name || 'TikTok video'} allow="autoplay; fullscreen; encrypted-media"
          src={`https://www.tiktok.com/player/v1/${encodeURIComponent(v.tiktok_id)}?autoplay=1&description=0&music_info=0&rel=0`}
          className="h-[min(66dvh,600px)] w-full bg-black" />
        <div className="flex items-center gap-2 px-4 py-3">
          <button type="button" disabled={!prev} onClick={() => prev && onChange(prev.id)} aria-label="Previous video" className={step}>‹</button>
          <button type="button" disabled={!next} onClick={() => next && onChange(next.id)} aria-label="Next video" className={step}>›</button>
          <span className="text-xs font-bold text-gray-500">{i + 1} of {videos.length}</span>
          <button type="button" onClick={() => onEdit(v.id)} className="ml-auto btn-ghost px-4 py-2 text-xs">Edit</button>
        </div>
        <div className="flex items-center gap-2 border-t border-frost px-4 py-3">
          {onMap
            ? <Link href={onMap} className="btn-sun flex-1 py-2 text-center text-sm">📍 View on map</Link>
            : <p className="flex-1 text-xs text-gray-500">{v.hidden ? 'Hidden from the map' : 'Not on the map yet. Add an address with Edit.'}</p>}
          {v.video_url && <a href={v.video_url} target="_blank" rel="noopener noreferrer" className="shrink-0 text-xs font-bold text-glacier hover:underline">Open in TikTok</a>}
        </div>
      </div>
    </div>
  );
}
