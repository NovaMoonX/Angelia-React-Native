/**
 * Checks the `accountDeletionRequests` Firestore rules against the local emulators with real user
 * ID tokens (REST, no extra dependencies). Usage, from apps/mobile with `npm run emulators` running:
 *
 *   npm run test:rules:account-deletion
 *
 * It signs up two throwaway users in the Auth emulator, then tries each action as a person, as
 * another person and signed out. Refuses to run against anything but a local emulator.
 */
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9109';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8090';
const PROJECT = process.env.GCLOUD_PROJECT ?? 'angelia-020726';

function assertLocal(host: string): void {
  const hostname = host.split(':')[0];
  if (hostname !== '127.0.0.1' && hostname !== 'localhost' && hostname !== '::1') {
    throw new Error(`Refusing to run: ${host} is not a local emulator.`);
  }
}
assertLocal(AUTH_HOST);
assertLocal(FIRESTORE_HOST);

type FieldValue = { stringValue: string } | { integerValue: string } | { nullValue: null };
type Fields = Record<string, FieldValue>;

const str = (value: string): FieldValue => { return { stringValue: value }; };
const int = (value: number): FieldValue => { return { integerValue: String(value) }; };
const nul = (): FieldValue => { return { nullValue: null }; };

function validRequest(overrides: Fields = {}): Fields {
  return {
    status: str('requested'),
    requestedAt: int(Date.now()),
    platform: str('ios'),
    appVersion: str('1.0.10'),
    cancelledAt: nul(),
    processedAt: nul(),
    ...overrides,
  };
}

async function signUp(label: string): Promise<{ uid: string; token: string }> {
  const response = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `rules-${label}-${Date.now()}@angelia.test`,
      password: 'angelia-fixture',
      returnSecureToken: true,
    }),
  });
  const body = (await response.json()) as { localId: string; idToken: string };
  return { uid: body.localId, token: body.idToken };
}

const docUrl = (uid: string): string => {
  return `http://${FIRESTORE_HOST}/v1/projects/${PROJECT}/databases/(default)/documents/accountDeletionRequests/${uid}`;
};
const collectionUrl = `http://${FIRESTORE_HOST}/v1/projects/${PROJECT}/databases/(default)/documents/accountDeletionRequests`;

function headers(token: string | null): Record<string, string> {
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

async function create(token: string | null, uid: string, fields: Fields): Promise<number> {
  const response = await fetch(`${collectionUrl}?documentId=${uid}`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ fields }),
  });
  return response.status;
}

/** Patches only the given fields (an update mask), like the app's updateDoc. */
async function update(token: string | null, uid: string, fields: Fields): Promise<number> {
  const mask = Object.keys(fields).map((key) => { return `updateMask.fieldPaths=${key}`; }).join('&');
  const response = await fetch(`${docUrl(uid)}?${mask}&currentDocument.exists=true`, {
    method: 'PATCH',
    headers: headers(token),
    body: JSON.stringify({ fields }),
  });
  return response.status;
}

async function read(token: string | null, uid: string): Promise<number> {
  return (await fetch(docUrl(uid), { headers: headers(token) })).status;
}

async function remove(token: string | null, uid: string): Promise<number> {
  return (await fetch(docUrl(uid), { method: 'DELETE', headers: headers(token) })).status;
}

async function list(token: string | null): Promise<number> {
  return (await fetch(collectionUrl, { headers: headers(token) })).status;
}

/** What the Admin SDK does (the emulator's "owner" token bypasses the rules). */
async function adminSet(uid: string, fields: Fields): Promise<void> {
  const mask = Object.keys(fields).map((key) => { return `updateMask.fieldPaths=${key}`; }).join('&');
  await fetch(`${docUrl(uid)}?${mask}`, { method: 'PATCH', headers: headers('owner'), body: JSON.stringify({ fields }) });
}

let failures = 0;
let checks = 0;
function expect(name: string, status: number, allowed: boolean): void {
  checks += 1;
  const ok = allowed ? status === 200 : status === 403;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${allowed ? 'allow' : 'deny '}  ${name}  (HTTP ${status})`);
}

async function main(): Promise<void> {
  const alex = await signUp('alex');
  const sam = await signUp('sam');
  const kit = await signUp('kit');
  const noAuth = null;

  console.log('-- create');
  expect('Alex requests deletion for himself', await create(alex.token, alex.uid, validRequest()), true);
  expect('Sam creates one in Alex\'s name', await create(sam.token, `${alex.uid}-x`, validRequest()), false);
  expect('Sam creates one for Alex\'s uid (already exists, other user)', await create(sam.token, alex.uid, validRequest()), false);
  expect('Signed out creates one', await create(noAuth, `${sam.uid}`, validRequest()), false);
  expect('Sam creates one already marked deleted', await create(sam.token, sam.uid, validRequest({ status: str('deleted') })), false);
  expect('Sam creates one already marked processing', await create(sam.token, sam.uid, validRequest({ status: str('processing') })), false);
  expect('Sam creates one with an extra field', await create(sam.token, sam.uid, validRequest({ note: str('hi') })), false);
  expect('Sam creates one with platform "web"', await create(sam.token, sam.uid, validRequest({ platform: str('web') })), false);
  expect('Sam creates one with processedAt already set', await create(sam.token, sam.uid, validRequest({ processedAt: int(1) })), false);
  expect('Sam creates one with a string requestedAt', await create(sam.token, sam.uid, validRequest({ requestedAt: str('today') })), false);
  expect('Sam creates one with requestedAt 25 hours in the past (backdated)', await create(sam.token, sam.uid, validRequest({ requestedAt: int(Date.now() - 25 * 60 * 60 * 1000) })), false);
  expect('Sam creates one with requestedAt 25 hours in the future', await create(sam.token, sam.uid, validRequest({ requestedAt: int(Date.now() + 25 * 60 * 60 * 1000) })), false);
  expect('Sam creates one with requestedAt a week in the past (backdated by weeks)', await create(sam.token, sam.uid, validRequest({ requestedAt: int(Date.now() - 7 * 24 * 60 * 60 * 1000) })), false);
  expect('Sam creates one with requestedAt 11 minutes off (phone clock a little wrong)', await create(sam.token, sam.uid, validRequest({ requestedAt: int(Date.now() - 11 * 60 * 1000) })), true);
  expect('Kit creates one with an appVersion of 40 characters', await create(kit.token, kit.uid, validRequest({ appVersion: str('x'.repeat(40)) })), false);
  expect('Kit creates one with an appVersion of 31 characters', await create(kit.token, kit.uid, validRequest({ appVersion: str('x'.repeat(31)) })), true);
  await adminSet(kit.uid, { status: str('cancelled'), cancelledAt: int(Date.now()) });
  expect('Kit re-requests with requestedAt 25 hours old (backdated)', await update(kit.token, kit.uid, validRequest({ requestedAt: int(Date.now() - 25 * 60 * 60 * 1000) })), false);
  expect('Kit re-requests with an appVersion of 40 characters', await update(kit.token, kit.uid, validRequest({ appVersion: str('x'.repeat(40)) })), false);
  expect('Kit re-requests properly', await update(kit.token, kit.uid, validRequest()), true);
  // Sam's request from the 11-minutes-off check above is the one used below.

  console.log('-- read');
  expect('Alex reads his own', await read(alex.token, alex.uid), true);
  expect('Sam reads Alex\'s', await read(sam.token, alex.uid), false);
  expect('Kit reads Alex\'s (never made one)', await read(kit.token, alex.uid), false);
  expect('Signed out reads Alex\'s', await read(noAuth, alex.uid), false);
  expect('Alex lists every request', await list(alex.token), false);
  expect('Signed out lists every request', await list(noAuth), false);

  console.log('-- cancel');
  expect('Sam cancels Alex\'s request', await update(sam.token, alex.uid, { status: str('cancelled'), cancelledAt: int(Date.now()) }), false);
  expect('Sam cancels his own but also rewrites requestedAt', await update(sam.token, sam.uid, { status: str('cancelled'), cancelledAt: int(Date.now()), requestedAt: int(1) }), false);
  expect('Sam marks his own request deleted', await update(sam.token, sam.uid, { status: str('deleted') }), false);
  expect('Sam marks his own request processing', await update(sam.token, sam.uid, { status: str('processing'), processedAt: int(Date.now()) }), false);
  expect('Sam sets processedAt on his own while cancelling', await update(sam.token, sam.uid, { status: str('cancelled'), cancelledAt: int(Date.now()), processedAt: int(Date.now()) }), false);
  expect('Alex cancels his own while requested', await update(alex.token, alex.uid, { status: str('cancelled'), cancelledAt: int(Date.now()) }), true);

  console.log('-- ask again after cancelling');
  expect('Alex requests again with a fresh request', await update(alex.token, alex.uid, validRequest({ requestedAt: int(Date.now()) })), true);
  expect('Alex cancels again', await update(alex.token, alex.uid, { status: str('cancelled'), cancelledAt: int(Date.now()) }), true);
  expect('Alex re-requests but sets status deleted', await update(alex.token, alex.uid, validRequest({ status: str('deleted') })), false);
  expect('Alex re-requests with processedAt set', await update(alex.token, alex.uid, validRequest({ processedAt: int(5) })), false);
  expect('Alex re-requests properly', await update(alex.token, alex.uid, validRequest()), true);

  console.log('-- once we start (Admin SDK moves it to processing)');
  await adminSet(alex.uid, { status: str('processing'), processedAt: int(Date.now()) });
  expect('Alex still reads it', await read(alex.token, alex.uid), true);
  expect('Alex cancels while processing', await update(alex.token, alex.uid, { status: str('cancelled'), cancelledAt: int(Date.now()) }), false);
  expect('Alex sets it back to requested while processing', await update(alex.token, alex.uid, { status: str('requested') }), false);
  await adminSet(alex.uid, { status: str('deleted') });
  expect('Alex cancels after it is deleted', await update(alex.token, alex.uid, { status: str('cancelled'), cancelledAt: int(Date.now()) }), false);
  expect('Alex re-requests after it is deleted', await update(alex.token, alex.uid, validRequest()), false);

  console.log('-- delete');
  expect('Alex deletes his own request', await remove(alex.token, alex.uid), false);
  expect('Sam deletes his own request', await remove(sam.token, sam.uid), false);
  expect('Signed out deletes one', await remove(noAuth, sam.uid), false);

  console.log(`\n${checks - failures}/${checks} checks passed.`);
  if (failures > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
