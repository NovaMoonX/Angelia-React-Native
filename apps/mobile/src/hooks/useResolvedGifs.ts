import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { areFixtureGifsAllowed, fetchGifsBySlug, getGifProvider } from '@/lib/gif/klipyClient';
import { getFixtureGifBySlug } from '@/lib/gif/klipyFixtures';
import { FIXTURE_GIF_ID_PREFIX } from '@/lib/reaction/mediaReaction';
import { getResolvedGif, getResolvedGifsVersion, resolveGifSlugs, subscribeResolvedGifs } from '@/lib/gif/gifResolver';
import type { GifResult } from '@/lib/gif/klipy';
import { useAppSelector } from '@/store/hooks';

/** Whether the built-in swatch GIFs may be shown (demo, emulators, dev builds; never production). */
export function useAreFixtureGifsAllowed(): boolean {
  const isDemo = useAppSelector((state) => state.demo.isActive);
  return areFixtureGifsAllowed(isDemo);
}

/**
 * The current files for stored GIF reactions, by slug. A reaction keeps no URL, so this asks
 * KLIPY's Items API (one request for all slugs on screen, from the phone) and keeps the answers
 * in memory for the session. A slug maps to `null` while it loads, when KLIPY no longer returns
 * it, or when GIFs aren't set up: the caller shows the neutral placeholder.
 */
export function useResolvedGifs(slugs: string[]): Map<string, GifResult | null> {
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const provider = getGifProvider(isDemo);
  const fixturesAllowed = areFixtureGifsAllowed(isDemo);
  const version = useSyncExternalStore(subscribeResolvedGifs, getResolvedGifsVersion);
  const slugKey = slugs.join(',');

  useEffect(() => {
    if (provider !== 'klipy') {
      return;
    }
    const remote = slugKey.split(',').filter((slug) => slug && !slug.startsWith(FIXTURE_GIF_ID_PREFIX));
    if (remote.length > 0) {
      void resolveGifSlugs(remote, (batch) => fetchGifsBySlug(batch));
    }
  }, [provider, slugKey]);

  return useMemo(() => {
    const result = new Map<string, GifResult | null>();
    slugKey.split(',').filter(Boolean).forEach((slug) => {
      if (slug.startsWith(FIXTURE_GIF_ID_PREFIX)) {
        result.set(slug, fixturesAllowed ? getFixtureGifBySlug(slug) : null);
        return;
      }
      const known = getResolvedGif(slug);
      result.set(slug, known && known !== 'missing' ? known : null);
    });
    return result;
    // `version` changes whenever an answer arrives.
  }, [slugKey, fixturesAllowed, version]);
}
