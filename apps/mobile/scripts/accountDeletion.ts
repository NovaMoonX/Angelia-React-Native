import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import {
  FieldPath,
  FieldValue,
  getFirestore,
  type DocumentReference,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

import { ACCOUNT_DELETION_WINDOW_DAYS, DAILY_CHANNEL_SUFFIX } from '../src/models/constants';

/**
 * Our side of account deletion (docs/2026/12/13/ACCOUNT_DELETION.md): lists the requests people
 * made in the app and deletes an account, and everything of theirs, once it is confirmed.
 *
 *   npm run account-deletion:emulator -- list
 *   npm run account-deletion:emulator -- process <uid>           dry run: lists what it would delete
 *   npm run account-deletion:emulator -- process <uid> --apply   deletes it
 *
 * Production: `npm run account-deletion -- <same arguments> --production`, signed in with
 * `gcloud auth application-default login` (no key file). Without `--production` it refuses, so it
 * only touches production when you say so. Safe to re-run: every step finds what is left.
 */

const PROJECT_ID = 'angelia-020726';
const STORAGE_BUCKET = 'angelia-020726.firebasestorage.app';
const PAGE_SIZE = 500;
const EMULATOR_HOSTS = ['FIREBASE_AUTH_EMULATOR_HOST', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST'] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

// ── Plan: what a deletion would do, worked out first and only then done ─────────

type Category =
  | 'Profile and settings'
  | 'Inbox, tasks and connections'
  | 'Connection entries on other people'
  | 'Posts (author or Circle host)'
  | 'Reactions removed from posts'
  | 'Messages and private notes'
  | 'Message reactions removed'
  | 'Comments'
  | 'Inbox items on other people'
  | 'Requests, notifications and feedback'
  | 'Circles hosted'
  | 'Circle memberships removed'
  | 'Storage files';

interface TreeDelete {
  kind: 'delete-tree';
  category: Category;
  ref: DocumentReference;
  note?: string;
}
interface DocUpdate {
  kind: 'update';
  category: Category;
  ref: DocumentReference;
  /** Alternating field path and value, as `DocumentReference.update` takes them. */
  args: unknown[];
  note: string;
}
interface FilesDelete {
  kind: 'delete-files';
  category: Category;
  /** A Storage path prefix, e.g. `posts/<postId>/`. */
  prefix: string;
}
type Step = TreeDelete | DocUpdate | FilesDelete;

class Plan {
  readonly steps: Step[] = [];
  private readonly seen = new Set<string>();

  /** Adds a step once: scans and queries overlap (a post you wrote in a Circle you host). */
  add(step: Step): void {
    const key = step.kind === 'delete-files'
      ? `files:${step.prefix}`
      : step.kind === 'delete-tree'
        ? `tree:${step.ref.path}`
        : `update:${step.ref.path}:${step.note}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.steps.push(step);
  }

  hasTree(path: string): boolean {
    return this.seen.has(`tree:${path}`);
  }
}

interface Context {
  uid: string;
  db: Firestore;
  auth: Auth;
  bucket: ReturnType<ReturnType<typeof getStorage>['bucket']>;
  plan: Plan;
  /** Circles `uid` hosts (their Daily Circle and any custom Circles). */
  hostedChannelIds: Set<string>;
  /** Posts that will be deleted: written by `uid`, or posted in a Circle `uid` hosts. */
  deletedPostIds: Set<string>;
  /** `postId/noteId` of private notes that will be deleted. */
  deletedNoteKeys: Set<string>;
}

type Data = Record<string, unknown>;

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Reads every document of a collection (or collection group) a page at a time. */
async function scan(query: Query, onDoc: (doc: QueryDocumentSnapshot) => void): Promise<void> {
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    let page = query.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    if (last) page = page.startAfter(last);
    const snap = await page.get();
    snap.docs.forEach(onDoc);
    if (snap.size < PAGE_SIZE) return;
    last = snap.docs[snap.docs.length - 1];
  }
}

async function addQueryDeletes(
  context: Context,
  category: Category,
  collection: string,
  field: string,
  note: string,
): Promise<void> {
  const snap = await context.db.collection(collection).where(field, '==', context.uid).get();
  snap.docs.forEach((doc) => {
    context.plan.add({ kind: 'delete-tree', category, ref: doc.ref, note });
  });
}

/** Works out everything to delete or change. Reads only. */
async function buildPlan(context: Context): Promise<void> {
  const { uid, db, plan } = context;

  // 1. Their own documents.
  for (const collection of ['usersPublic', 'usersPrivate', 'usersSecret', 'userNotificationSettings']) {
    const ref = db.collection(collection).doc(uid);
    if ((await ref.get()).exists) {
      plan.add({ kind: 'delete-tree', category: 'Profile and settings', ref, note: collection === 'userNotificationSettings' ? 'push tokens (devices) and reminder settings' : undefined });
    }
  }
  for (const [collection, note] of [
    ['userInbox', 'their inbox'],
    ['tasks', 'their tasks'],
    ['connections', 'their connections list'],
  ] as const) {
    const ref = db.collection(collection).doc(uid);
    if ((await ref.listCollections()).length > 0 || (await ref.get()).exists) {
      plan.add({ kind: 'delete-tree', category: 'Inbox, tasks and connections', ref, note });
    }
  }

  // 2. The other side of each connection.
  const people = await db.collection('connections').doc(uid).collection('people').get();
  for (const person of people.docs) {
    const reverse = db.collection('connections').doc(person.id).collection('people').doc(uid);
    if ((await reverse.get()).exists) {
      plan.add({ kind: 'delete-tree', category: 'Connection entries on other people', ref: reverse });
    }
  }

  // 3. Circles they host (see the doc: deleted whole, with everything members posted in them).
  const hosted = await db.collection('channels').where('ownerId', '==', uid).get();
  hosted.docs.forEach((doc) => {
    context.hostedChannelIds.add(doc.id);
    plan.add({ kind: 'delete-tree', category: 'Circles hosted', ref: doc.ref, note: doc.get('isDaily') === true ? 'Daily Circle' : `custom Circle "${String(doc.get('name'))}"` });
  });
  // Their Daily Circle is deleted even if its document is already gone, so its posts still go.
  context.hostedChannelIds.add(`${uid}${DAILY_CHANNEL_SUFFIX}`);
  for (const channelId of context.hostedChannelIds) {
    for (const collection of ['channelJoinRequests', 'circleInviteRequests']) {
      const snap = await db.collection(collection).where('channelId', '==', channelId).get();
      snap.docs.forEach((doc) => {
        plan.add({ kind: 'delete-tree', category: 'Requests, notifications and feedback', ref: doc.ref, note: `${collection} for a Circle they host` });
      });
    }
    const previews = await db.collection('publicChannelInvites').where('channelId', '==', channelId).get();
    previews.docs.forEach((doc) => {
      plan.add({ kind: 'delete-tree', category: 'Circles hosted', ref: doc.ref, note: 'public invite preview' });
    });
  }
  await addQueryDeletes(context, 'Circles hosted', 'publicChannelInvites', 'ownerId', 'public invite preview');

  // 4. Circles of other people they belong to.
  const member = await db.collection('channels').where('subscribers', 'array-contains', uid).get();
  member.docs.forEach((doc) => {
    if (doc.get('ownerId') === uid) return;
    plan.add({ kind: 'update', category: 'Circle memberships removed', ref: doc.ref, args: ['subscribers', FieldValue.arrayRemove(uid)], note: `leaves "${String(doc.get('name'))}" (${doc.id})` });
  });

  // 5. Posts: theirs, those in Circles they host, and their reactions and conversation spots elsewhere.
  await scan(db.collection('posts'), (doc) => {
    const data = doc.data() as Data;
    const channelId = asString(data.channelId);
    if (data.authorId === uid || (channelId !== null && context.hostedChannelIds.has(channelId))) {
      context.deletedPostIds.add(doc.id);
      plan.add({ kind: 'delete-files', category: 'Storage files', prefix: `posts/${doc.id}/` });
      plan.add({ kind: 'delete-tree', category: 'Posts (author or Circle host)', ref: doc.ref, note: data.authorId === uid ? 'their post' : 'someone else\'s post in a Circle they host' });
      return;
    }
    const reactions = Array.isArray(data.reactions) ? (data.reactions as Data[]).filter((reaction) => { return reaction?.userId === uid; }) : [];
    if (reactions.length > 0) {
      plan.add({ kind: 'update', category: 'Reactions removed from posts', ref: doc.ref, args: ['reactions', FieldValue.arrayRemove(...reactions)], note: `${reactions.length} reaction(s)` });
    }
    if (Array.isArray(data.conversationEnrollees) && data.conversationEnrollees.includes(uid)) {
      plan.add({ kind: 'update', category: 'Reactions removed from posts', ref: doc.ref, args: ['conversationEnrollees', FieldValue.arrayRemove(uid)], note: 'conversation spot' });
    }
  });

  // 6. Private notes they wrote (or were sent), on posts that stay.
  await scan(db.collectionGroup('privateNotes'), (doc) => {
    const [, postId, , noteId] = doc.ref.path.split('/');
    if (context.deletedPostIds.has(postId)) return;
    if (doc.get('authorId') === uid || doc.get('hostId') === uid) {
      context.deletedNoteKeys.add(`${postId}/${noteId}`);
      plan.add({ kind: 'delete-files', category: 'Storage files', prefix: `posts/${postId}/privateNotes/${noteId}/` });
      plan.add({ kind: 'delete-tree', category: 'Messages and private notes', ref: doc.ref, note: 'private note and its thread' });
    }
  });

  // 7. Messages (conversation and private-note threads): theirs go, their reactions on others' go.
  await scan(db.collectionGroup('messages'), (doc) => {
    const parts = doc.ref.path.split('/');
    const postId = parts[1];
    const isNoteMessage = parts.length === 6 && parts[2] === 'privateNotes';
    if (parts[0] !== 'posts' || (parts.length !== 4 && !isNoteMessage)) return;
    if (context.deletedPostIds.has(postId)) return;
    if (isNoteMessage && context.deletedNoteKeys.has(`${postId}/${parts[3]}`)) return;

    if (doc.get('authorId') === uid) {
      const images = doc.get('images');
      if (Array.isArray(images)) {
        images.forEach((image: Data) => {
          const path = asString(image?.storagePath);
          if (path) plan.add({ kind: 'delete-files', category: 'Storage files', prefix: path });
        });
      }
      plan.add({ kind: 'delete-tree', category: 'Messages and private notes', ref: doc.ref, note: isNoteMessage ? 'private-note thread message' : 'conversation message' });
      return;
    }
    const reactions = doc.get('reactions') as Record<string, unknown> | undefined;
    if (reactions && typeof reactions === 'object') {
      Object.entries(reactions).forEach(([emoji, users]) => {
        if (!Array.isArray(users) || !users.includes(uid)) return;
        const remaining = users.filter((id) => { return id !== uid; });
        plan.add({
          kind: 'update',
          category: 'Message reactions removed',
          ref: doc.ref,
          args: [new FieldPath('reactions', emoji), remaining.length > 0 ? FieldValue.arrayRemove(uid) : FieldValue.delete()],
          note: emoji,
        });
      });
    }
  });

  // 8. Old-style comments.
  await scan(db.collectionGroup('comments'), (doc) => {
    const parts = doc.ref.path.split('/');
    if (parts[0] !== 'posts' || context.deletedPostIds.has(parts[1])) return;
    if (doc.get('authorId') === uid) {
      plan.add({ kind: 'delete-tree', category: 'Comments', ref: doc.ref });
    }
  });

  // 9. Other people's inbox items that name them, or point at what is being deleted.
  await scan(db.collectionGroup('items'), (doc) => {
    const parts = doc.ref.path.split('/');
    if (parts[0] !== 'userInbox' || parts[1] === uid) return;
    const data = doc.data() as Data;
    const namesThem = [data.actorId, data.requesterId, data.fromId, data.inviterId].includes(uid);
    const postId = asString(data.postId);
    const channelId = asString(data.channelId);
    const pointsAtDeleted = (postId !== null && context.deletedPostIds.has(postId))
      || (channelId !== null && context.hostedChannelIds.has(channelId));
    if (namesThem || pointsAtDeleted) {
      plan.add({ kind: 'delete-tree', category: 'Inbox items on other people', ref: doc.ref, note: `${String(data.type)} in ${parts[1]}'s inbox` });
    }
  });

  // 10. Requests, notifications, cooldowns and feedback.
  const note = 'mentions them';
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'connectionRequests', 'fromId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'connectionRequests', 'toId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'channelJoinRequests', 'requesterId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'channelJoinRequests', 'channelOwnerId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'circleInviteRequests', 'inviterId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'circleInviteRequests', 'inviteeId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'circleInviteRequests', 'channelOwnerId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'disconnectRequests', 'requesterId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'disconnectRequests', 'targetUserId', note);
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'notifications', 'actorId', 'unsent notification');
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'notificationCooldowns', 'actorId', 'push cooldown');
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'notificationCooldowns', 'targetUserId', 'push cooldown');
  await addQueryDeletes(context, 'Requests, notifications and feedback', 'feedback', 'userId', 'feedback they sent, which holds their email');
  const toThem = await db.collection('notifications').where('target.userId', '==', uid).get();
  toThem.docs.forEach((doc) => {
    plan.add({ kind: 'delete-tree', category: 'Requests, notifications and feedback', ref: doc.ref, note: 'unsent notification to them' });
  });

  // 11. Storage: their avatar, and photos they uploaded into other people's posts.
  const [avatars] = await context.bucket.getFiles({ prefix: `avatars/${uid}/` });
  if (avatars.length > 0) plan.add({ kind: 'delete-files', category: 'Storage files', prefix: `avatars/${uid}/` });
  const [files] = await context.bucket.getFiles({ prefix: 'posts/' });
  files.forEach((file) => {
    const parts = file.name.split('/');
    const inConversation = parts[2] === 'messages' && parts[3] === uid;
    const inPrivateNote = parts[2] === 'privateNotes' && parts[4] === uid;
    if ((inConversation || inPrivateNote) && !context.deletedPostIds.has(parts[1])) {
      plan.add({ kind: 'delete-files', category: 'Storage files', prefix: file.name });
    }
  });
}

// ── Carrying it out ──────────────────────────────────────────────────────────

async function applyPlan(context: Context, requestRef: DocumentReference, alreadyDeleted: boolean): Promise<void> {
  const { uid, db, auth, bucket, plan } = context;

  // Lock the account first so nothing new is written while we delete, and mark the request.
  try {
    await auth.updateUser(uid, { disabled: true });
    await auth.revokeRefreshTokens(uid);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
  }
  // A re-run on a finished request is a sweep: its record stays as it was.
  if (!alreadyDeleted) await requestRef.update({ status: 'processing', processedAt: Date.now() });

  // Files first: if one fails we stop with the documents intact, so a re-run still finds them.
  for (const step of plan.steps) {
    if (step.kind !== 'delete-files') continue;
    await bucket.deleteFiles({ prefix: step.prefix, force: true });
  }

  const writer = db.bulkWriter();
  writer.onWriteError((error) => { return error.failedAttempts < 5; });
  for (const step of plan.steps) {
    if (step.kind === 'update') {
      void writer.update(step.ref, ...(step.args as [string, unknown])).catch(() => { /* a vanished document is fine */ });
    }
  }
  await writer.close();

  for (const step of plan.steps) {
    if (step.kind === 'delete-tree') {
      await db.recursiveDelete(step.ref);
    }
  }

  // Last: the sign-in itself, then the request's final status.
  try {
    await auth.deleteUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
  }
  if (!alreadyDeleted) await requestRef.update({ status: 'deleted', processedAt: Date.now() });
}

// ── Command line ─────────────────────────────────────────────────────────────

function isLocal(host: string): boolean {
  const hostname = host.split(':')[0];
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function connect(production: boolean): { db: Firestore; auth: Auth; bucket: Context['bucket']; mode: string } {
  const configured = EMULATOR_HOSTS.filter((name) => { return !!process.env[name]; });
  if (configured.length > 0) {
    const missing = EMULATOR_HOSTS.filter((name) => { return !process.env[name]; });
    const remote = configured.filter((name) => { return !isLocal(process.env[name] as string); });
    if (missing.length > 0 || remote.length > 0) {
      throw new Error(`Emulator mode needs all of ${EMULATOR_HOSTS.join(', ')} set to local hosts (missing: ${missing.join(', ') || 'none'}; not local: ${remote.join(', ') || 'none'}).`);
    }
    if (production) throw new Error('--production with emulator hosts set: unset them (or drop --production).');
  } else if (!production) {
    throw new Error('No emulator hosts set, so this would touch PRODUCTION. Use `npm run account-deletion:emulator`, or add --production on purpose.');
  }

  const app = getApps()[0] ?? initializeApp({
    projectId: process.env.GCLOUD_PROJECT ?? PROJECT_ID,
    storageBucket: STORAGE_BUCKET,
    ...(production ? { credential: applicationDefault() } : {}),
  });
  return {
    db: getFirestore(app),
    auth: getAuth(app),
    bucket: getStorage(app).bucket(),
    mode: production ? `PRODUCTION (${PROJECT_ID})` : 'local emulators',
  };
}

async function emailFor(auth: Auth, uid: string): Promise<string> {
  try {
    return (await auth.getUser(uid)).email ?? '(no email)';
  } catch {
    return '(no sign-in left)';
  }
}

async function runList(db: Firestore, auth: Auth, all: boolean): Promise<void> {
  const requests = await db.collection('accountDeletionRequests').get();
  const rows = requests.docs
    .map((doc) => { return { ...(doc.data() as Data), uid: doc.id } as Data & { uid: string }; })
    .filter((row) => { return all || row.status === 'requested' || row.status === 'processing'; })
    .sort((a, b) => { return Number(a.requestedAt) - Number(b.requestedAt); });
  if (rows.length === 0) {
    console.log(all ? 'No deletion requests.' : 'No pending deletion requests.');
    return;
  }
  for (const row of rows) {
    const days = Math.floor((Date.now() - Number(row.requestedAt)) / DAY_MS);
    const overdue = (row.status === 'requested' || row.status === 'processing') && days >= ACCOUNT_DELETION_WINDOW_DAYS;
    console.log(
      `${String(row.status).padEnd(10)} ${row.uid}  ${await emailFor(auth, row.uid)}  requested ${new Date(Number(row.requestedAt)).toISOString().slice(0, 10)} (${days}d ago)  ${String(row.platform)} ${String(row.appVersion)}${overdue ? '  OVERDUE' : ''}`,
    );
  }
  console.log(`\nWe promise ${ACCOUNT_DELETION_WINDOW_DAYS} days. Review one with: process <uid>`);
}

async function runProcess(db: Firestore, auth: Auth, bucket: Context['bucket'], uid: string, apply: boolean): Promise<void> {
  const requestRef = db.collection('accountDeletionRequests').doc(uid);
  const request = await requestRef.get();
  if (!request.exists) throw new Error(`No deletion request for ${uid}. Only people who asked in the app are deleted.`);
  const status = request.get('status');
  if (status === 'cancelled') throw new Error(`${uid} cancelled their request. Nothing to do.`);
  if (status !== 'requested' && status !== 'processing' && status !== 'deleted') throw new Error(`Unexpected request status "${String(status)}".`);

  const days = Math.floor((Date.now() - Number(request.get('requestedAt'))) / DAY_MS);
  console.log(`Request: ${status}, made ${days} day(s) ago on ${String(request.get('platform'))} ${String(request.get('appVersion'))}`);
  console.log(`Person:  ${uid}  ${await emailFor(auth, uid)}`);

  const context: Context = {
    uid, db, auth, bucket,
    plan: new Plan(),
    hostedChannelIds: new Set(),
    deletedPostIds: new Set(),
    deletedNoteKeys: new Set(),
  };
  const hasSignIn = await auth.getUser(uid).then(() => { return true; }, () => { return false; });
  await buildPlan(context);

  const byCategory = new Map<Category, Step[]>();
  context.plan.steps.forEach((step) => {
    byCategory.set(step.category, [...(byCategory.get(step.category) ?? []), step]);
  });
  console.log(`\n${apply ? 'Deleting' : 'Would delete'}:`);
  if (hasSignIn) console.log('\n[Auth user]\n  the sign-in (disabled first, deleted last)');
  for (const [category, steps] of byCategory) {
    console.log(`\n[${category}] ${steps.length}`);
    steps.forEach((step) => {
      if (step.kind === 'delete-files') console.log(`  files  ${step.prefix}`);
      else if (step.kind === 'delete-tree') console.log(`  delete ${step.ref.path}${step.note ? `  (${step.note})` : ''}`);
      else console.log(`  edit   ${step.ref.path}  (${step.note})`);
    });
  }
  console.log(`\n${context.plan.steps.length + (hasSignIn ? 1 : 0)} step(s). Hosted Circles: ${[...context.hostedChannelIds].join(', ')}`);

  if (!apply) {
    console.log('\nDry run: nothing changed. Add --apply to delete.');
    return;
  }
  await applyPlan(context, requestRef, status === 'deleted');
  console.log(`\nDone. The request is marked "deleted" (${uid}).`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((arg) => { return arg.startsWith('--'); }));
  const [command, uid] = args.filter((arg) => { return !arg.startsWith('--'); });
  const { db, auth, bucket, mode } = connect(flags.has('--production'));
  console.log(`Account deletion: ${mode}\n`);

  if (command === 'list') {
    await runList(db, auth, flags.has('--all'));
  } else if (command === 'process' && uid) {
    await runProcess(db, auth, bucket, uid, flags.has('--apply'));
  } else {
    throw new Error('Usage: list [--all] | process <uid> [--apply]   (add --production for the real project)');
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
