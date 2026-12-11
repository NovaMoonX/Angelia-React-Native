import * as Crypto from 'expo-crypto';
import { USE_FIREBASE_EMULATORS } from '@/services/firebase/emulators';
import {
  buildKlipyListUrl,
  buildKlipyShareUrl,
  mapKlipyResponse,
  regionFromLocale,
  type GifPage,
  type GifResult,
  type KlipyListKind,
} from './klipy';
import { FIXTURE_GIFS, searchFixtureGifs } from './klipyFixtures';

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

export class GifProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GifProviderError';
  }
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
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new GifProviderError(`KLIPY answered ${response.status}`);
  }
  const mapped = mapKlipyResponse(await response.json());
  if (!mapped) {
    throw new GifProviderError('KLIPY sent something unexpected');
  }
  return mapped;
}

/**
 * Tells KLIPY a GIF was picked (it feeds the person's recents and KLIPY's ranking). Best effort:
 * a failure never blocks the reaction.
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
    await fetch(buildKlipyShareUrl(KLIPY_API_KEY, gif.slug), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ customer_id: customerId, q: query.trim() }),
    });
  } catch {
    // Recents just won't include this one.
  }
}
