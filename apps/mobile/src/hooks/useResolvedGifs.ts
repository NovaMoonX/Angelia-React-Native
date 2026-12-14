import { useEffect, useMemo, useReducer, useSyncExternalStore } from 'react';
import { areFixtureGifsAllowed, fetchGifsBySlug, getGifProvider } from '@/lib/gif/klipyClient';
import { getFixtureGifBySlug } from '@/lib/gif/klipyFixtures';
import { FIXTURE_GIF_ID_PREFIX } from '@/lib/reaction/mediaReaction';
import { getResolvedGif, getResolvedGifsVersion, getSlugsHeldByLimit, queueGifSlugs, subscribeResolvedGifs } from '@/lib/gif/gifResolver';
import { getKlipyLimitSnapshot, subscribeKlipyLimit } from '@/lib/gif/klipyLimiter';
import type { GifResult } from '@/lib/gif/klipy';
import { useAppSelector } from '@/store/hooks';

/** Whether the built-in swatch GIFs may be shown (demo, emulators, dev builds; never production). */
export function useAreFixtureGifsAllowed(): boolean {
  const isDemo = useAppSelector((state) => state.demo.isActive);
  return areFixtureGifsAllowed(isDemo);
}

/**
 * When KLIPY's request limit ends, or `null` when it isn't limited. Re-renders when a limit starts
 * and again when it ends, so screens can show "taking a break" and try again afterwards.
 */
export function useKlipyLimitedUntil(): number | null {
  const until = useSyncExternalStore(subscribeKlipyLimit, getKlipyLimitSnapshot);
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const remaining = until - Date.now();
    if (remaining <= 0) {
      return undefined;
    }
    const handle = setTimeout(tick, remaining + 50);
    return () => { clearTimeout(handle); };
  }, [until]);
  return until > Date.now() ? until : null;
}

/**
 * The current files for stored GIF reactions, by slug. A reaction keeps no URL, so this asks
 * KLIPY's Items API (slugs from every row on screen are collected for 300ms and sent together,
 * from the phone) and keeps the answers in memory for the session; a slug already answered is never
 * asked again. While KLIPY's request limit is on nothing is sent and the slug stays unresolved;
 * it is asked for once the limit ends. A slug maps to `null` while it loads, when KLIPY no longer returns
 * it, or when GIFs aren't set up: the caller shows the neutral placeholder.
 */
export function useResolvedGifs(slugs: string[]): Map<string, GifResult | null> {
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const provider = getGifProvider(isDemo);
  const fixturesAllowed = areFixtureGifsAllowed(isDemo);
  const version = useSyncExternalStore(subscribeResolvedGifs, getResolvedGifsVersion);
  const slugKey = slugs.join(',');
  const limitedUntil = useKlipyLimitedUntil();

  useEffect(() => {
    if (provider !== 'klipy' || limitedUntil !== null) {
      return;
    }
    const remote = slugKey.split(',').filter((slug) => slug && !slug.startsWith(FIXTURE_GIF_ID_PREFIX));
    if (remote.length > 0) {
      queueGifSlugs(remote, (batch) => fetchGifsBySlug(batch));
    }
  }, [provider, slugKey, limitedUntil]);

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

/**
 * Which of these slugs show no GIF only because KLIPY's request limit is on (they load once it
 * ends), so a row can say "GIFs are taking a break" for them. A GIF KLIPY no longer has isn't one.
 */
export function useGifSlugsHeldByLimit(slugs: string[]): ReadonlySet<string> {
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const isKlipy = getGifProvider(isDemo) === 'klipy';
  const version = useSyncExternalStore(subscribeResolvedGifs, getResolvedGifsVersion);
  const limited = useKlipyLimitedUntil() !== null && isKlipy;
  const slugKey = slugs.join(',');
  return useMemo(() => {
    return getSlugsHeldByLimit(slugKey.split(',').filter(Boolean), limited);
    // `version` changes whenever an answer arrives.
  }, [slugKey, limited, version]);
}
