import type { Platform, PlatformProvider } from './types';
import { tiktok } from './tiktok';
import { instagram } from './instagram';

/** Every platform POVGo can log in with or read from. */
export const providers: Partial<Record<Platform, PlatformProvider>> = {
  tiktok,
  instagram,
};

export function getProvider(id: string): PlatformProvider | null {
  return (providers as Record<string, PlatformProvider | undefined>)[id] ?? null;
}

export const allProviders = (): PlatformProvider[] => Object.values(providers) as PlatformProvider[];
