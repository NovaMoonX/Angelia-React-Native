import * as Crypto from 'expo-crypto';
import { USE_FIREBASE_EMULATORS } from '@/services/firebase/emulators';
import {
  KLIPY_ITEMS_BATCH_SIZE,
  buildKlipyItemsUrl,
  buildKlipyListUrl,
  buildKlipyShareUrl,
  isGifPlaceholder,
  mapKlipyResponse,
  regionFromLocale,
  type GifPage,
  type GifResult,
  type KlipyListKind,
  klipySlugMatches,
} from './klipy';
import { FIXTURE_GIFS, searchFixtureGifs } from './klipyFixtures';
import { KlipyLimitedError, assertKlipyNotLimited, noteKlipyStatus } from './klipyLimiter';

export { KlipyLimitedError } from './klipyLimiter';

// Keep the literal `process.env.EXPO_PUBLIC_*` form: Metro inlines it at export time.
const KLIPY_API_KEY = process.env.EXPO_PUBLIC_KLIPY_API_KEY?.trim() || null;

/**
 * Where the GIF tab gets its GIFs:
 * - `klipy`: KLIPY, when this build has an API key (and it isn't the demo);
 * - `fixtures`: a small built-in list, for the demo and the local emulators without a key;
 * - `unavailable`: no key and not a dev setup, so the tab says GIFs aren't set up.
 */
export type GifProvider = 'klipy' | 'fixtures' | 'unavailable';

export function getGifProvider(isDemo: boolean): GifProvider {
  if (isDemo) {
    return 'fixtures';
  }
  if (KLIPY_API_KEY) {
    return 'klipy';
  }
  return USE_FIREBASE_EMULATORS ? 'fixtures' : 'unavailable';
}

/**
 * Whether the built-in swatch GIFs (`fixture-` slugs) may be shown: only in the demo, on the
 * emulators and in dev builds, never in a production build, where only KLIPY's own GIFs appear.
 */
export function areFixtureGifsAllowed(isDemo: boolean): boolean {
  return isDemo || USE_FIREBASE_EMULATORS || __DEV__;
}

export class GifProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GifProviderError';
  }
}

/**
 * Every KLIPY request goes through here: it sends nothing while KLIPY is limited (throws
 * `KlipyLimitedError`), and reads the answer's status for the limiter (429, repeated 403/5xx).
 * Any other failure throws `GifProviderError`.
 */
async function klipyFetch(url: string, init: RequestInit): Promise<Response> {
  assertKlipyNotLimited();
  const response = await fetch(url, init);
  const limitedUntil = noteKlipyStatus(response.status, response.headers);
  if (limitedUntil !== null) {
    throw new KlipyLimitedError(limitedUntil);
  }
  if (!response.ok) {
    throw new GifProviderError(`KLIPY answered ${response.status}`);
  }
  return response;
}

const customerIdByUser = new Map<string, string>();

/**
 * The stable id KLIPY gets for a person: a SHA-256 of their uid with an app prefix, never the uid
 * or an email. It only has to stay the same for the same person (it feeds their recents).
 */
export async function getKlipyCustomerId(uid: string): Promise<string> {
  const cached = customerIdByUser.get(uid);
  if (cached) {
    return cached;
  }
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `angelia:klipy:${uid}`);
  customerIdByUser.set(uid, hash);
  return hash;
}

function deviceRegion(): string | null {
  try {
    return regionFromLocale(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return null;
  }
}

/** The GIFs the person picked this session, newest first: the "Recents" in fixture mode. */
let fixtureRecents: GifResult[] = [];

interface FetchGifsOptions {
  provider: GifProvider;
  kind: KlipyListKind;
  uid: string;
  query?: string;
  page?: number;
  signal?: AbortSignal;
}

/** One page of trending, search or recent GIFs, in the order the provider returns them. */
export async function fetchGifs({ provider, kind, uid, query, page = 1, signal }: FetchGifsOptions): Promise<GifPage> {
  if (provider === 'fixtures') {
    const results = kind === 'recent' ? fixtureRecents : kind === 'search' ? searchFixtureGifs(query ?? '') : FIXTURE_GIFS;
    return { results, page: 1, hasNext: false };
  }
  if (provider !== 'klipy' || !KLIPY_API_KEY || !uid) {
    throw new GifProviderError('GIFs are not set up');
  }
  const customerId = await getKlipyCustomerId(uid);
  const url = buildKlipyListUrl({ apiKey: KLIPY_API_KEY, kind, customerId, query, page, locale: deviceRegion() });
  const response = await klipyFetch(url, { signal, headers: { Accept: 'application/json' } });
  const mapped = mapKlipyResponse(await response.json());
  if (!mapped) {
    throw new GifProviderError('KLIPY sent something unexpected');
  }
  return mapped;
}

/**
 * The current files of up to `KLIPY_ITEMS_BATCH_SIZE` GIFs, by slug, from KLIPY's Items API (a
 * reaction stores no URL): one request, straight from the phone. `gifResolver` batches slugs from
 * the whole screen into calls of this size. A slug KLIPY doesn't return is left out of the answer:
 * the GIF is gone and shows the neutral placeholder. Throws `KlipyLimitedError` (nothing sent)
 * while KLIPY is limited, and `GifProviderError` or a network error otherwise.
 */
export async function fetchGifsBySlug(slugs: string[], signal?: AbortSignal): Promise<GifResult[]> {
  const batch = slugs.slice(0, KLIPY_ITEMS_BATCH_SIZE);
  if (!KLIPY_API_KEY || batch.length === 0) {
    return [];
  }
  const response = await klipyFetch(buildKlipyItemsUrl(KLIPY_API_KEY, batch), { signal, headers: { Accept: 'application/json' } });
  const mapped = mapKlipyResponse(await response.json());
  if (!mapped) {
    throw new GifProviderError('KLIPY sent something unexpected');
  }
  return mapped.results.filter((item): item is GifResult => !isGifPlaceholder(item) && batch.some((slug) => klipySlugMatches(slug, item.slug)));
}

/**
 * Tells KLIPY a GIF was picked (it feeds the person's recents and KLIPY's ranking). Best effort:
 * a failure (or the limit: nothing is sent then) never blocks the reaction.
 */
export async function reportGifShared(provider: GifProvider, uid: string, gif: GifResult, query: string): Promise<void> {
  if (provider === 'fixtures') {
    fixtureRecents = [gif, ...fixtureRecents.filter((item) => item.providerId !== gif.providerId)].slice(0, 24);
    return;
  }
  if (provider !== 'klipy' || !KLIPY_API_KEY || !gif.slug || !uid) {
    return;
  }
  try {
    const customerId = await getKlipyCustomerId(uid);
    await klipyFetch(buildKlipyShareUrl(KLIPY_API_KEY, gif.slug), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ customer_id: customerId, q: query.trim() }),
    });
  } catch {
    // Recents just won't include this one.
  }
}
