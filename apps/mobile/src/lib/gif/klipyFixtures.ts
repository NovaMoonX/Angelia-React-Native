import { FIXTURE_GIF_ID_PREFIX } from '../reaction/mediaReaction';
import type { GifResult } from './klipy';

/**
 * A small built-in list for the demo and the local emulators, so the GIF tab can be tried without
 * a KLIPY key or a network. Each "GIF" is a one-pixel colour swatch (stretched to a tile); the
 * picker writes its title over it. Ids and slugs start with `fixture-` (`FIXTURE_GIF_ID_PREFIX`);
 * a stored reaction with one is shown only where `areFixtureGifsAllowed` (demo, emulators, dev).
 */
function swatch(base64: string): string {
  return `data:image/gif;base64,${base64}`;
}

const FIXTURE_SWATCHES: Array<{ id: string; title: string; base64: string }> = [
  { id: 'fixture-thumbs-up', title: 'Thumbs up', base64: 'R0lGODlhAQABAIAAAPWeCwAAACwAAAAAAQABAAACAkQBADs=' },
  { id: 'fixture-party', title: 'Party time', base64: 'R0lGODlhAQABAIAAAOxImQAAACwAAAAAAQABAAACAkQBADs=' },
  { id: 'fixture-laughing', title: 'Laughing', base64: 'R0lGODlhAQABAIAAADuC9gAAACwAAAAAAQABAAACAkQBADs=' },
  { id: 'fixture-wow', title: 'Wow', base64: 'R0lGODlhAQABAIAAAItc9gAAACwAAAAAAQABAAACAkQBADs=' },
  { id: 'fixture-hug', title: 'Big hug', base64: 'R0lGODlhAQABAIAAABC5gQAAACwAAAAAAQABAAACAkQBADs=' },
  { id: 'fixture-cheers', title: 'Cheers', base64: 'R0lGODlhAQABAIAAAO9ERAAAACwAAAAAAQABAAACAkQBADs=' },
];

export const FIXTURE_GIFS: GifResult[] = FIXTURE_SWATCHES.map((item) => {
  const url = swatch(item.base64);
  return {
    source: 'klipy',
    providerId: item.id,
    slug: item.id,
    title: item.title,
    previewUrl: url,
    fullUrl: url,
    width: 1,
    height: 1,
  };
});

/** The fixtures a search matches (by title), in their fixed order; the trending list is all of them. */
export function searchFixtureGifs(query: string): GifResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return FIXTURE_GIFS;
  }
  return FIXTURE_GIFS.filter((gif) => gif.title.toLowerCase().includes(needle));
}

export function isFixtureGif(providerId: string): boolean {
  return providerId.startsWith(FIXTURE_GIF_ID_PREFIX);
}

/** A built-in swatch by its slug, for showing a stored fixture reaction (which keeps no URL). */
export function getFixtureGifBySlug(slug: string): GifResult | null {
  return FIXTURE_GIFS.find((gif) => gif.slug === slug) ?? null;
}
