import { execFileSync, spawn } from 'node:child_process';

import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

import { assertLocalEmulators } from './seeds/client';
import { SEED_PROJECT_ID, SEED_STORAGE_BUCKET, FIXTURE_PASSWORD, FIXTURE_USERS } from './seeds/types';

/**
 * End to end check of account deletion on the seeded emulators: Alex asks to delete his account
 * (as himself, through the rules), the script runs (dry run, apply, apply again), and nothing of
 * Alex remains while everybody else's data is untouched.
 *
 *   npm run seed:reset && npm run test:account-deletion      (with `npm run emulators` running)
 *
 * It adds a few extra documents and files first (in places the seed doesn't reach), and then
 * deletes Alex: run `npm run seed:reset` afterwards to get him back.
 */

assertLocalEmulators();
const { alex, jamie, sam } = FIXTURE_USERS;
const UID = alex.uid;
const FOREIGN_NOTE_PATH = 'posts/test-post-sam/privateNotes/test-note-foreign-host';
const FOREIGN_NOTE_ID = 'test-note-foreign-host';

const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? SEED_PROJECT_ID, storageBucket: SEED_STORAGE_BUCKET });
const db = getFirestore(app);
const auth = getAuth(app);
const bucket = getStorage(app).bucket();

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

// ── Extra data in places the seed doesn't reach ──────────────────────────────

async function addExtras(): Promise<void> {
  const now = Date.now();
  const jamiePost = 'test-post-jamie';
  const samPost = 'test-post-sam';
  const familyPost = 'test-post-family-jamie';
  const jamieCircle = 'test-circle-jamie';

  await db.collection('posts').doc(jamiePost).set({
    id: jamiePost, authorId: jamie.uid, channelId: `${jamie.uid}-daily`, text: 'Jamie post Alex reacted to', media: null,
    timestamp: now, lastEditedAt: null, reactions: [{ emoji: '❤️', userId: UID, timestamp: now }, { emoji: '🎉', userId: sam.uid, timestamp: now }],
    conversationEnrollees: [UID, sam.uid], markedForDeletionAt: null, status: 'ready', tier: 'everyday',
  });
  await db.collection('posts').doc(jamiePost).collection('messages').doc('m-alex').set({
    id: 'm-alex', authorId: UID, text: 'Alex message on Jamie post', timestamp: now, parentId: null, reactions: { '👍': [jamie.uid] },
    images: [{ url: 'http://127.0.0.1:9209/x', storagePath: `posts/${jamiePost}/messages/${UID}/alex-photo.jpg`, width: 1, height: 1, mimeType: 'image/jpeg' }],
  });
  // (a) Alex's message names a crafted Storage path: a prefix of everyone's files in Jamie's post.
  // The script must delete only Alex's own uploads (found by the uploader folder), never this prefix.
  await db.collection('posts').doc(jamiePost).collection('messages').doc('m-alex-crafted').set({
    id: 'm-alex-crafted', authorId: UID, text: 'Alex message with a crafted photo path', timestamp: now, parentId: null, reactions: {},
    images: [{ url: 'http://127.0.0.1:9209/x', storagePath: `posts/${jamiePost}/`, width: 1, height: 1, mimeType: 'image/jpeg' }],
  });
  // (b) A note Jamie wrote on Sam's post that claims Alex as its host (the rules don't tie `hostId`
  // to the post's author). It is Jamie's: it must survive.
  await db.collection('posts').doc(samPost).collection('privateNotes').doc(FOREIGN_NOTE_ID).set({
    id: FOREIGN_NOTE_ID, postId: samPost, authorId: jamie.uid, hostId: UID, text: 'Jamie note naming Alex as host', timestamp: now,
  });
  await db.collection('posts').doc(jamiePost).collection('messages').doc('m-sam').set({
    id: 'm-sam', authorId: sam.uid, text: 'Sam message Alex reacted to', timestamp: now, parentId: null, reactions: { '😂': [UID, sam.uid], '❤️': [UID] },
  });
  await db.collection('posts').doc(samPost).set({
    id: samPost, authorId: sam.uid, channelId: `${sam.uid}-daily`, text: 'Sam post', media: null, timestamp: now, lastEditedAt: null,
    reactions: [{ emoji: '🔥', userId: UID, timestamp: now }], conversationEnrollees: [UID], markedForDeletionAt: null, status: 'ready', tier: 'everyday',
  });
  // A Circle Jamie hosts; Alex and Sam are members: Alex only leaves it.
  await db.collection('channels').doc(jamieCircle).set({
    id: jamieCircle, name: 'Book Club', description: '', color: 'ROSE', isDaily: false, isPrivate: false, ownerId: jamie.uid,
    subscribers: [UID, sam.uid], inviteCode: 'BOOKCLUB', createdAt: now, markedForDeletionAt: null,
  });
  // A post Jamie made in Alex's custom Circle (with a photo): goes with the Circle.
  await db.collection('posts').doc(familyPost).set({
    id: familyPost, authorId: jamie.uid, channelId: 'fixture-circle-family', text: 'Jamie post in Alex Circle', media: null, timestamp: now,
    lastEditedAt: null, reactions: [], conversationEnrollees: [], markedForDeletionAt: null, status: 'ready', tier: 'everyday',
  });
  await db.collection('channelJoinRequests').doc('test-join').set({ id: 'test-join', channelId: 'fixture-circle-family', channelOwnerId: UID, requesterId: sam.uid, status: 'pending', createdAt: now, respondedAt: null, message: '' });
  await db.collection('connectionRequests').doc('test-conn').set({ id: 'test-conn', fromId: UID, toId: 'someone-else', status: 'pending', createdAt: now, respondedAt: null, note: null });
  await db.collection('feedback').doc('test-feedback').set({ id: 'test-feedback', userId: UID, userEmail: alex.email, category: 'bug', subcategory: null, text: 'hi', createdAt: now });
  await db.collection('notifications').doc('test-notification').set({ id: 'test-notification', type: 'post_reaction', actorId: UID, target: { type: 'user', userId: jamie.uid }, createdAt: now });
  await db.collection('notificationCooldowns').doc(`post_reaction__${jamie.uid}__${UID}__${jamiePost}`).set({ actorId: UID, targetUserId: jamie.uid, postId: jamiePost, lastSentAt: now });
  await db.collection('userInbox').doc(jamie.uid).collection('items').doc('test-inbox-alex').set({ id: 'test-inbox-alex', type: 'post_reaction', surface: 'post_activity', actorId: UID, postId: jamiePost, createdAt: now, readAt: null });
  await db.collection('userInbox').doc(sam.uid).collection('items').doc('test-inbox-family').set({ id: 'test-inbox-family', type: 'new_post', surface: 'notifications', actorId: jamie.uid, postId: familyPost, channelId: 'fixture-circle-family', createdAt: now, readAt: null });
  await db.collection('tasks').doc(UID).collection('items').doc('test-task').set({ id: 'test-task', userId: UID, type: 'set_status', createdAt: now, completedAt: null });

  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  for (const path of [
    `avatars/${UID}/avatar.jpg`,
    `posts/${jamiePost}/messages/${UID}/alex-photo.jpg`,
    `posts/${jamiePost}/messages/${jamie.uid}/jamie-photo.jpg`,
    `posts/${familyPost}/photo.jpg`,
    `avatars/${jamie.uid}/avatar.jpg`,
  ]) {
    await bucket.file(path).save(jpeg, { contentType: 'image/jpeg' });
  }
}

// ── Full snapshots of Firestore and Storage ──────────────────────────────────

async function dumpCollection(collectionRef: FirebaseFirestore.CollectionReference, into: Map<string, string>): Promise<void> {
  const docRefs = await collectionRef.listDocuments();
  for (const ref of docRefs) {
    const snap = await ref.get();
    if (snap.exists) into.set(ref.path, stable(snap.data()));
    for (const sub of await ref.listCollections()) await dumpCollection(sub, into);
  }
}

async function dumpFirestore(firestore: Firestore): Promise<Map<string, string>> {
  const into = new Map<string, string>();
  for (const collection of await firestore.listCollections()) await dumpCollection(collection, into);
  return into;
}

/** Stable JSON: nested keys sorted, so identical data compares equal. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => { return a.localeCompare(b); });
    return `{${entries.map(([key, inner]) => { return `${JSON.stringify(key)}:${stable(inner)}`; }).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function snapshotFirestore(): Promise<Map<string, string>> {
  return dumpFirestore(db);
}

async function snapshotFiles(): Promise<string[]> {
  const [files] = await bucket.getFiles();
  return files.map((file) => { return file.name; }).sort();
}

function runScript(args: string[]): string {
  return execFileSync('npx', ['tsx', 'scripts/accountDeletion.ts', ...args], { env: process.env, encoding: 'utf8' });
}

/** Runs the script without waiting, so the test can act while it works. */
function runScriptAsync(args: string[]): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn('npx', ['tsx', 'scripts/accountDeletion.ts', ...args], { env: process.env });
    let out = '';
    child.stdout.on('data', (chunk) => { out += String(chunk); });
    child.stderr.on('data', (chunk) => { out += String(chunk); });
    child.on('close', (code) => { resolve({ code, out }); });
  });
}

const firestoreRest = (path: string): string => {
  return `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${SEED_PROJECT_ID}/databases/(default)/documents/${path}`;
};

async function signInToken(email: string): Promise<string> {
  const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: FIXTURE_PASSWORD, returnSecureToken: true }),
  });
  return ((await response.json()) as { idToken: string }).idToken;
}

/** Cancels as the person, through the rules (what the app's "Cancel request" does). */
async function cancelAs(token: string, uid: string): Promise<number> {
  const response = await fetch(`${firestoreRest(`accountDeletionRequests/${uid}`)}?updateMask.fieldPaths=status&updateMask.fieldPaths=cancelledAt&currentDocument.exists=true`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields: { status: { stringValue: 'cancelled' }, cancelledAt: { integerValue: String(Date.now()) } } }),
  });
  return response.status;
}

async function requestAs(token: string, uid: string): Promise<number> {
  const response = await fetch(`${firestoreRest('accountDeletionRequests')}?documentId=${uid}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields: {
      status: { stringValue: 'requested' }, requestedAt: { integerValue: String(Date.now()) },
      platform: { stringValue: 'android' }, appVersion: { stringValue: '1.0.10' }, cancelledAt: { nullValue: null }, processedAt: { nullValue: null },
    } }),
  });
  return response.status;
}

/** (c) Someone who cancels before we start is not deleted: apply refuses and changes nothing. */
async function checkCancelBeforeLock(): Promise<void> {
  const uid = 'test-canceller';
  const email = 'canceller@angelia.test';
  await auth.createUser({ uid, email, password: FIXTURE_PASSWORD });
  await db.collection('usersPublic').doc(uid).set({ id: uid, firstName: 'Cancel', lastName: 'Ler', avatar: 'moon', avatarUrl: null, joinedAt: Date.now() });
  const token = await signInToken(email);
  check('a second person requests deletion as themselves', (await requestAs(token, uid)) === 200);
  check('and cancels it as themselves', (await cancelAs(token, uid)) === 200);
  const result = await runScriptAsync(['process', uid, '--apply']);
  check('--apply on a cancelled request refuses', result.code !== 0 && /cancelled/.test(result.out), `exit ${result.code}`);
  check('and deletes nothing (profile and sign-in stay, request stays cancelled)',
    (await db.collection('usersPublic').doc(uid).get()).exists
    && (await auth.getUser(uid).then(() => { return true; }, () => { return false; }))
    && (await db.collection('accountDeletionRequests').doc(uid).get()).get('status') === 'cancelled');
}

async function main(): Promise<void> {
  await addExtras();

  await checkCancelBeforeLock();

  // 1. Alex asks, as himself, through the rules (then the request is backdated, as if made 15 days ago).
  const idToken = await signInToken(alex.email);
  const created = await requestAs(idToken, UID);
  check('Alex creates his request as himself', created === 200, `HTTP ${created}`);
  await db.collection('accountDeletionRequests').doc(UID).update({ requestedAt: Date.now() - 15 * 24 * 60 * 60 * 1000 });

  console.log('\n-- list');
  console.log(runScript(['list']));

  const before = await snapshotFirestore();
  const filesBefore = await snapshotFiles();
  const hostedChannels = new Set<string>([`${UID}-daily`]);
  const doomedPosts = new Set<string>();
  const doomedNotePrefixes: string[] = [];
  for (const [path, json] of before) {
    const data = JSON.parse(json) as Record<string, unknown>;
    if (path.startsWith('channels/') && data.ownerId === UID) hostedChannels.add(path.split('/')[1]);
  }
  for (const [path, json] of before) {
    const data = JSON.parse(json) as Record<string, unknown>;
    const parts = path.split('/');
    if (parts.length === 2 && parts[0] === 'posts' && (data.authorId === UID || hostedChannels.has(String(data.channelId)))) doomedPosts.add(parts[1]);
    if (parts.length === 4 && parts[2] === 'privateNotes' && data.authorId === UID) doomedNotePrefixes.push(`${path}/`);
  }
  const involved = (path: string, json: string): boolean => {
    if (path === FOREIGN_NOTE_PATH) return false; // Jamie's note, merely naming Alex: must stay untouched
    return path.includes(UID)
      || json.includes(UID)
      || [...hostedChannels].some((id) => { return json.includes(id); })
      || (path.startsWith('posts/') && doomedPosts.has(path.split('/')[1]))
      || doomedNotePrefixes.some((prefix) => { return path.startsWith(prefix); });
  };
  const involvedCount = [...before].filter(([path, json]) => { return involved(path, json); }).length;
  console.log(`Before: ${before.size} documents (${involvedCount} involve Alex), ${filesBefore.length} files. Hosted Circles: ${[...hostedChannels].join(', ')}. Doomed posts: ${[...doomedPosts].join(', ')}`);

  // 2. Dry run changes nothing.
  console.log('\n-- dry run');
  const dryRun = runScript(['process', UID]);
  console.log(dryRun);
  const afterDry = await snapshotFirestore();
  check('dry run changed no document', afterDry.size === before.size && [...before].every(([path, json]) => { return afterDry.get(path) === json; }));
  check('dry run left every file', (await snapshotFiles()).join('|') === filesBefore.join('|'));
  check('dry run left the sign-in', await auth.getUser(UID).then(() => { return true; }, () => { return false; }));

  // 3. Apply.
  console.log('-- apply');
  // While it runs, Alex taps "Cancel request" as soon as the status flips to processing: the lock
  // is taken before the scan, so the rules refuse it and the deletion goes ahead.
  const applying = runScriptAsync(['process', UID, '--apply']);
  let cancelStatus = 0;
  for (let waited = 0; waited < 60000 && cancelStatus === 0; waited += 10) {
    const status = (await db.collection('accountDeletionRequests').doc(UID).get()).get('status');
    if (status === 'processing') cancelStatus = await cancelAs(idToken, UID);
    else if (status === 'deleted') break;
    else await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
  const applied = await applying;
  console.log(applied.out);
  check('--apply succeeded', applied.code === 0, `exit ${applied.code}`);
  check('a cancel landing after the lock is refused by the rules', cancelStatus !== 0 && cancelStatus !== 200, `HTTP ${cancelStatus}; 0 means the script finished before the test could try`);
  check('the applied summary and the "run again in an hour" note are printed', /Applied:/.test(applied.out) && /in an hour/.test(applied.out));
  const after = await snapshotFirestore();
  const filesAfter = await snapshotFiles();

  const request = after.get(`accountDeletionRequests/${UID}`);
  check('the request is kept and marked deleted', !!request && request.includes('"status":"deleted"') && !request.includes('"processedAt":null'));
  const leftovers = [...after].filter(([path, json]) => { return path !== `accountDeletionRequests/${UID}` && path !== FOREIGN_NOTE_PATH && (path.includes(UID) || json.includes(UID)); });
  check('no document path or field still names Alex', leftovers.length === 0, leftovers.map(([path]) => { return path; }).join(', '));
  check('Circles Alex hosted are gone', [...hostedChannels].every((id) => { return !after.has(`channels/${id}`); }));
  check('posts in them, and Alex\'s own, are gone', [...doomedPosts].every((id) => { return ![...after.keys()].some((path) => { return path === `posts/${id}` || path.startsWith(`posts/${id}/`); }); }));
  check('Alex\'s sign-in is gone', await auth.getUser(UID).then(() => { return false; }, () => { return true; }));
  const fileLeftovers = filesAfter.filter((name) => {
    return name.includes(UID) || [...doomedPosts].some((id) => { return name.startsWith(`posts/${id}/`); });
  });
  check('no Storage file of Alex\'s or of a deleted post remains', fileLeftovers.length === 0, fileLeftovers.join(', '));

  const untouched = [...before].filter(([path, json]) => { return !involved(path, json); });
  const changed = untouched.filter(([path, json]) => { return after.get(path) !== json; });
  check(`everyone else's other data is identical (${untouched.length} documents)`, changed.length === 0, changed.map(([path]) => { return path; }).join(', '));
  const lostFiles = filesBefore.filter((name) => {
    return !name.includes(UID) && ![...doomedPosts].some((id) => { return name.startsWith(`posts/${id}/`); }) && !filesAfter.includes(name);
  });
  check('other people\'s files are all still there', lostFiles.length === 0, lostFiles.join(', '));
  for (const survivor of [jamie.uid, sam.uid]) {
    check(`${survivor} still has a sign-in and profile`, await auth.getUser(survivor).then(() => { return true; }, () => { return false; }) && after.has(`usersPublic/${survivor}`));
    check(`${survivor}'s Daily Circle stays, without Alex`, after.has(`channels/${survivor}-daily`) && !after.get(`channels/${survivor}-daily`)?.includes(UID));
  }
  check('Book Club (hosted by Jamie) stays; Alex left it, Sam is still in', JSON.parse(after.get('channels/test-circle-jamie') ?? '{}').subscribers?.join() === sam.uid);
  const jamiePostAfter = JSON.parse(after.get('posts/test-post-jamie') ?? '{}') as { reactions?: Array<{ userId: string }>; conversationEnrollees?: string[] };
  check('Jamie\'s post stays; only Alex\'s reaction and conversation spot left it', jamiePostAfter.reactions?.length === 1 && jamiePostAfter.reactions[0].userId === sam.uid && jamiePostAfter.conversationEnrollees?.join() === sam.uid);
  const samMessage = JSON.parse(after.get('posts/test-post-jamie/messages/m-sam') ?? '{}') as { reactions?: Record<string, string[]> };
  check('Sam\'s message stays; Alex\'s reactions left it (an emptied emoji is removed)', JSON.stringify(samMessage.reactions) === JSON.stringify({ '😂': [sam.uid] }));
  check('Alex\'s message on Jamie\'s post is gone, with its photo', !after.has('posts/test-post-jamie/messages/m-alex') && !filesAfter.includes(`posts/test-post-jamie/messages/${UID}/alex-photo.jpg`));
  check('Jamie\'s photo on that post stays', filesAfter.includes(`posts/test-post-jamie/messages/${jamie.uid}/jamie-photo.jpg`));
  check('(a) a message naming a crafted Storage prefix deleted nothing of anyone else\'s: Jamie\'s photo and the other post folders survive',
    !after.has('posts/test-post-jamie/messages/m-alex-crafted')
    && filesAfter.includes(`posts/test-post-jamie/messages/${jamie.uid}/jamie-photo.jpg`)
    && filesBefore.filter((name) => { return name.startsWith('posts/test-post-jamie/') && !name.includes(UID); }).every((name) => { return filesAfter.includes(name); }));
  check('(b) a note by Jamie that names Alex as its host survives, untouched', after.get(FOREIGN_NOTE_PATH) === before.get(FOREIGN_NOTE_PATH) && after.has(FOREIGN_NOTE_PATH));
  check('Jamie\'s post in Alex\'s Circle went with the Circle', !after.has('posts/test-post-family-jamie'));

  // 4. Run it again: finds nothing, changes nothing.
  console.log('\n-- apply again (idempotent)');
  const again = runScript(['process', UID, '--apply']);
  console.log(again);
  const afterAgain = await snapshotFirestore();
  check('a second --apply changes nothing', afterAgain.size === after.size && [...after].every(([path, json]) => { return afterAgain.get(path) === json; }) && (await snapshotFiles()).join('|') === filesAfter.join('|'));
  check('and it found nothing left to do', /0 step\(s\)/.test(again));

  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
  if (failures > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
