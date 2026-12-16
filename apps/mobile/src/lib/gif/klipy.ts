import { isTrustedMediaUrl, type MediaReactionChoice } from '../reaction/mediaReaction';

/**
 * KLIPY's GIF API, the parts that need no phone: building request URLs and reading responses.
 * Docs: https://docs.klipy.com (GIF Search, Trending, Recent Items, Share Trigger). The calls
 * themselves, with the key and the person's id, are in `klipyClient.ts`.
 *
 * KLIPY's integration rules this follows (https://docs.klipy.com/integration-requirements):
 * requests go straight from the phone to KLIPY (never through our servers); results are shown in
 * the order and make-up KLIPY returns them, with nothing removed, reordered or filtered by the app
 * (filtering belongs in KLIPY's Partner Panel, and ads must stay off for our key there); and media
 * URLs are used as the API gave them and never stored (a reaction keeps only the id and slug, and
 * the Items API gives the current URLs back).
 */

export const KLIPY_API_ORIGIN = 'https://api.klipy.com';
/** Strictest filter KLIPY offers; the app is used with family and friends. */
export const KLIPY_CONTENT_FILTER = 'high';
/** Only WebP renditions are asked for: expo-image plays animated WebP and they are far smaller than GIF. */
export const KLIPY_FORMAT_FILTER = 'webp';
export const KLIPY_PAGE_SIZE = 24;
/** The recent-items endpoint allows at most 32 per page. */
export const KLIPY_RECENT_PAGE_SIZE = 24;

/**
 * A GIF as the API returns it: the choice a reaction stores (id, slug, size) plus the URLs to show
 * it with, which are used as given and never stored. The slug also tells KLIPY the GIF was shared
 * (it feeds the person's recents).
 */
export interface GifResult extends MediaReactionChoice {
  title: string;
  /** Small WebP for thumbnails (the reaction row, the picker grid). */
  previewUrl: string;
  /** Larger WebP for the full-size preview. */
  fullUrl: string;
}

/**
 * Something in a result list that isn't a GIF the app can show (an advertisement, or an item
 * without a usable WebP). It keeps its place in the list as a neutral, non-tappable cell: results
 * are never removed or reordered.
 */
export interface GifPlaceholder {
  placeholder: true;
}

export type GifListItem = GifResult | GifPlaceholder;

export function isGifPlaceholder(item: GifListItem): item is GifPlaceholder {
  return 'placeholder' in item;
}

export interface GifPage {
  results: GifListItem[];
  page: number;
  hasNext: boolean;
}

export type KlipyListKind = 'trending' | 'search' | 'recent';

interface KlipyFile {
  url?: unknown;
  width?: unknown;
  height?: unknown;
}

function readFile(value: unknown): { url: string; width: number; height: number } | null {
  const file = value as KlipyFile | null | undefined;
  if (!file || typeof file.url !== 'string') {
    return null;
  }
  const width = typeof file.width === 'number' ? file.width : 0;
  const height = typeof file.height === 'number' ? file.height : 0;
  return { url: file.url, width, height };
}

type KlipyFileSet = Record<string, Record<string, unknown> | undefined>;

/**
 * One item of KLIPY's `data.data` list as a GIF, or null when it isn't one the app can show (an
 * ad, or one without an id, slug or WebP rendition on KLIPY's servers). Small WebP for thumbnails,
 * medium for full view.
 */
export function mapKlipyItem(item: unknown): GifResult | null {
  if (!item || typeof item !== 'object') {
    return null;
  }
  const raw = item as { id?: unknown; slug?: unknown; title?: unknown; type?: unknown; file?: KlipyFileSet };
  if (raw.type !== undefined && raw.type !== 'gif') {
    return null;
  }
  const idValue = typeof raw.id === 'number' || typeof raw.id === 'string' ? String(raw.id) : '';
  if (!idValue || !raw.file || typeof raw.slug !== 'string' || !raw.slug) {
    return null;
  }
  const preview = readFile(raw.file.sm?.webp) ?? readFile(raw.file.xs?.webp) ?? readFile(raw.file.md?.webp);
  const full = readFile(raw.file.md?.webp) ?? readFile(raw.file.hd?.webp) ?? readFile(raw.file.sm?.webp);
  if (!preview || !full) {
    return null;
  }
  if (!isTrustedMediaUrl(preview.url) || !isTrustedMediaUrl(full.url)) {
    return null;
  }
  const width = full.width || preview.width;
  const height = full.height || preview.height;
  if (width <= 0 || height <= 0) {
    return null;
  }
  return {
    source: 'klipy',
    providerId: idValue,
    slug: raw.slug,
    title: typeof raw.title === 'string' ? raw.title : '',
    previewUrl: preview.url,
    fullUrl: full.url,
    width,
    height,
  };
}

/**
 * KLIPY's list response (`{ result, data: { data: [...], current_page, has_next } }`) as a page.
 * Every item keeps its place: one the app can't show (an ad, which should be off for our key in the
 * Partner Panel, or an item without a usable WebP) becomes a `GifPlaceholder`, never dropped.
 * `log` is told about each (default `console.warn`).
 */
export function mapKlipyResponse(json: unknown, log: (message: string) => void = console.warn): GifPage | null {
  const body = json as { result?: unknown; data?: { data?: unknown; current_page?: unknown; has_next?: unknown } } | null;
  if (!body || body.result === false || !body.data || !Array.isArray(body.data.data)) {
    return null;
  }
  const results: GifListItem[] = body.data.data.map((item) => {
    const mapped = mapKlipyItem(item);
    if (mapped) {
      return mapped;
    }
    const type = (item as { type?: unknown } | null)?.type;
    log(type === 'ad'
      ? '[klipy] An ad came back in the results: turn ads off for this API key in the KLIPY Partner Panel. Showing an empty cell in its place.'
      : '[klipy] An item without a usable GIF came back in the results. Showing an empty cell in its place.');
    return { placeholder: true };
  });
  return {
    results,
    page: typeof body.data.current_page === 'number' ? body.data.current_page : 1,
    hasNext: body.data.has_next === true,
  };
}

/** KLIPY's `locale` is a lowercase country code ("us"); the device's locale tag gives it ("en-US"). */
export function regionFromLocale(localeTag: string | null | undefined): string | null {
  const match = /[-_]([A-Za-z]{2})(?:[-_]|$)/.exec(localeTag ?? '');
  return match ? match[1].toLowerCase() : null;
}

interface KlipyListUrlOptions {
  apiKey: string;
  kind: KlipyListKind;
  customerId: string;
  query?: string;
  page?: number;
  locale?: string | null;
}

/** The GET URL for trending, search or the person's recents. */
export function buildKlipyListUrl({ apiKey, kind, customerId, query, page = 1, locale }: KlipyListUrlOptions): string {
  const key = encodeURIComponent(apiKey);
  const params = new URLSearchParams();
  params.set('page', String(page));
  if (kind === 'recent') {
    params.set('per_page', String(KLIPY_RECENT_PAGE_SIZE));
    return `${KLIPY_API_ORIGIN}/api/v1/${key}/gifs/recent/${encodeURIComponent(customerId)}?${params.toString()}`;
  }
  params.set('per_page', String(KLIPY_PAGE_SIZE));
  params.set('customer_id', customerId);
  params.set('content_filter', KLIPY_CONTENT_FILTER);
  params.set('format_filter', KLIPY_FORMAT_FILTER);
  if (locale) {
    params.set('locale', locale);
  }
  if (kind === 'search') {
    params.set('q', (query ?? '').trim());
  }
  return `${KLIPY_API_ORIGIN}/api/v1/${key}/gifs/${kind}?${params.toString()}`;
}

/** How many slugs one Items API request carries (they go in the query string). */
export const KLIPY_ITEMS_BATCH_SIZE = 24;

/**
 * The GET URL for the current files of specific GIFs, by slug (Items API, comma-separated; up to
 * `KLIPY_ITEMS_BATCH_SIZE`). Slugs are plain characters (`isDisplayableMediaReaction` checks).
 */
/**
 * Whether a slug KLIPY's Items API returned is the GIF that was asked for. Search and trending give
 * slugs with a suffix (`persona-hana-2--kKkpLfPiC`) while the Items API answers with the base slug
 * (`persona-hana-2`), so an exact match drops every answer (seen on the simulator, 2026-12-11).
 */
export function klipySlugMatches(requested: string, returned: string): boolean {
  if (!requested || !returned) return false;
  return requested === returned || requested.startsWith(`${returned}--`) || returned.startsWith(`${requested}--`);
}

export function buildKlipyItemsUrl(apiKey: string, slugs: string[]): string {
  return `${KLIPY_API_ORIGIN}/api/v1/${encodeURIComponent(apiKey)}/gifs/items?slugs=${slugs.map(encodeURIComponent).join(',')}`;
}

/** The POST URL that tells KLIPY a GIF was shared. */
export function buildKlipyShareUrl(apiKey: string, slug: string): string {
  return `${KLIPY_API_ORIGIN}/api/v1/${encodeURIComponent(apiKey)}/gifs/share/${encodeURIComponent(slug)}`;
}

/** What a person picked, as the reaction stores it (the id, slug and size: no URLs). */
export function toMediaReactionChoice(gif: GifResult): MediaReactionChoice {
  return {
    source: gif.source,
    providerId: gif.providerId,
    slug: gif.slug,
    width: gif.width,
    height: gif.height,
  };
}
