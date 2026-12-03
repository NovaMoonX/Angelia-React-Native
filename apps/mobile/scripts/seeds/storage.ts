import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { MessageImage } from '../../src/models/types';
import type { SeedContext } from './types';

const ASSETS_DIR = join(__dirname, 'assets');

/** Small bundled files the activity seed uploads to the Storage emulator. */
export const FIXTURE_IMAGES = {
  snowWalk: { file: 'snow-walk.jpg', mimeType: 'image/jpeg', width: 600, height: 400 },
  cocoaLoop: { file: 'cocoa-loop.gif', mimeType: 'image/gif', width: 240, height: 180 },
  thursdayPlans: { file: 'thursday-plans.jpg', mimeType: 'image/jpeg', width: 400, height: 500 },
} as const;

type FixtureImage = (typeof FIXTURE_IMAGES)[keyof typeof FIXTURE_IMAGES];

/**
 * Uploads a bundled file to the Storage emulator at `storagePath` (the same path shapes the app
 * writes: `posts/{postId}/messages/{uploaderId}/{fileName}` or
 * `posts/{postId}/privateNotes/{noteId}/{uploaderId}/{fileName}`) and returns the `MessageImage` a
 * message stores. The download URL points at the emulator on 127.0.0.1 (on the Android emulator
 * run `adb reverse tcp:9209 tcp:9209` so it resolves; see SEEDING.md). Re-running overwrites the
 * same object and keeps the same token, so the seed is idempotent.
 */
export async function uploadFixtureImage(
  context: SeedContext,
  storagePath: string,
  fixture: FixtureImage,
): Promise<MessageImage> {
  const token = `fixture-${storagePath.replace(/[^a-z0-9]+/gi, '-')}`;
  const bytes = await readFile(join(ASSETS_DIR, fixture.file));
  await context.bucket.file(storagePath).save(bytes, {
    resumable: false,
    metadata: {
      contentType: fixture.mimeType,
      metadata: { firebaseStorageDownloadTokens: token },
    },
  });

  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const url = `http://${host}/v0/b/${context.bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${token}`;
  return {
    url,
    storagePath,
    width: fixture.width,
    height: fixture.height,
    mimeType: fixture.mimeType,
  };
}
