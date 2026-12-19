'use client';

import { api } from './api';

export interface LinkRow { id: 'tiktok' | 'instagram'; label: string; linked: boolean; handle: string | null; primary: boolean; ready: boolean; open: boolean }

const PREVIEW: Record<string, string> = { tiktok: 'tiktok', instagram: 'ig' };

/** ?tiktok=1 / ?ig=1 once in this browser lets you see a platform's buttons before it is open to everyone. */
export function rememberPreview(q: URLSearchParams) {
  try { for (const [id, k] of Object.entries(PREVIEW)) if (q.get(k) === '1') localStorage.setItem(`povgo_preview_${id}`, '1'); } catch { /* storage off */ }
}

/** Should this browser show the platform's login buttons? */
export function visible(row: { id: string; ready: boolean; open: boolean }): boolean {
  if (row.open) return true;
  if (!row.ready) return false;
  try { return localStorage.getItem(`povgo_preview_${row.id}`) === '1'; } catch { return false; }
}

export const loadLinks = async (): Promise<LinkRow[]> => (await api('/api/auth/links')).links ?? [];

/** Make one linked login the person's main account. */
export const setPrimary = (platform: string) => api('/api/auth/primary', { method: 'POST', body: JSON.stringify({ platform }) });

/** "I don't have another": never ask this browser to claim that platform again. */
export const NONE_KEY = (id: string) => `povgo_claim_none_${id}`;

/** Send the signed-in person to the platform to link it to their account; they come back to `next`. */
export async function startLink(id: string, next: string) {
  const { url } = await api(`/api/auth/${id}/link`, { method: 'POST', body: JSON.stringify({ next }) });
  window.location.href = url;
}
