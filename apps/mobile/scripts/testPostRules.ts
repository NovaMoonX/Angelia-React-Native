/**
 * Checks the Firestore rules for post and conversation-message updates (emoji reactions, GIF
 * reactions, joining the conversation, edits) against the local emulators with real user ID tokens
 * (REST, no extra dependencies). Usage, from apps/mobile:
 *
 *   npm run test:rules:posts          (with `npm run emulators` running)
 *   npm run test:rules                (starts the emulators itself, runs every rules test)
 *
 * Why it exists: Firestore stops a request that evaluates more than 1000 rule expressions and
 * denies it. Someone who is BOTH a member of a Daily Circle AND connected to its Host (the normal
 * shape) passes two membership checks, and the long equality chains on the update rules used up the
 * budget before the GIF rule (the last one) could say yes, so GIF reactions were refused in
 * production. Every case below is run for the three shapes of reader (member only, connected only,
 * member and connected) so that a rule added or reordered later cannot starve another again.
 *
 * Writes go the way the app does: a transaction, with field-path updates (`mediaReactions.<uid>`)
 * for GIF reactions and an array append for joining. Refuses to run against anything but a local
 * emulator.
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

// ---- Firestore REST plumbing ------------------------------------------------

type Value = Record<string, unknown>;

/** Turns a plain JS value into a Firestore REST value. */
function encode(value: unknown): Value {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  const fields: Record<string, Value> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) fields[key] = encode(inner);
  return { mapValue: { fields } };
}

function encodeFields(data: Record<string, unknown>): Record<string, Value> {
  const fields: Record<string, Value> = {};
  for (const [key, inner] of Object.entries(data)) fields[key] = encode(inner);
  return fields;
}

const BASE = `http://${FIRESTORE_HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const DOC_NAME_PREFIX = `projects/${PROJECT}/databases/(default)/documents`;

function headers(token: string | null): Record<string, string> {
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

/** What the Admin SDK does: the emulator's "owner" token bypasses the rules. */
async function adminSet(path: string, data: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${BASE}/${path}`, {
    method: 'PATCH',
    headers: headers('owner'),
    body: JSON.stringify({ fields: encodeFields(data) }),
  });
  if (!response.ok) throw new Error(`Seeding ${path} failed: ${response.status} ${await response.text()}`);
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

interface Result {
  status: number;
  message: string;
}

/**
 * One write inside a transaction, the way the app does (`transaction.update(ref, 'a.b', value)`).
 * `set` keys are field paths; a `REMOVE` value deletes the field (like `deleteField()`);
 * `append` adds elements to an array only if missing (like `arrayUnion`).
 */
const REMOVE = Symbol('remove');
interface Write {
  set?: Record<string, unknown | typeof REMOVE>;
  append?: Record<string, unknown[]>;
}

async function update(token: string | null, path: string, write: Write): Promise<Result> {
  const quote = (segment: string): string => { return `\`${segment}\``; };
  const fieldPaths: string[] = [];
  const fields: Record<string, Value> = {};
  for (const [dotted, value] of Object.entries(write.set ?? {})) {
    const segments = dotted.split('.');
    fieldPaths.push(segments.map(quote).join('.'));
    if (value === REMOVE) continue;
    // Build the nested map the value sits in.
    let cursor = fields;
    segments.forEach((segment, index) => {
      if (index === segments.length - 1) {
        cursor[segment] = encode(value);
        return;
      }
      const existing = cursor[segment] as { mapValue: { fields: Record<string, Value> } } | undefined;
      if (!existing) cursor[segment] = { mapValue: { fields: {} } };
      cursor = (cursor[segment] as { mapValue: { fields: Record<string, Value> } }).mapValue.fields;
    });
  }
  const updateTransforms = Object.entries(write.append ?? {}).map(([fieldPath, values]) => {
    return { fieldPath, appendMissingElements: { values: values.map(encode) } };
  });

  const begin = await fetch(`${BASE}:beginTransaction`, { method: 'POST', headers: headers(token), body: '{}' });
  const transaction = begin.ok ? ((await begin.json()) as { transaction: string }).transaction : undefined;
  const response = await fetch(`${BASE}:commit`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({
      ...(transaction ? { transaction } : {}),
      writes: [
        {
          update: { name: `${DOC_NAME_PREFIX}/${path}`, fields },
          updateMask: { fieldPaths },
          ...(updateTransforms.length > 0 ? { updateTransforms } : {}),
          currentDocument: { exists: true },
        },
      ],
    }),
  });
  const body = (await response.json()) as { error?: { message?: string } };
  return { status: response.status, message: body.error?.message ?? '' };
}

// ---- Fixtures -----------------------------------------------------------------

interface Actors {
  host: { uid: string; token: string };
  /** In the Daily Circle only. */
  member: { uid: string; token: string };
  /** Another subscriber, who already holds a GIF on posts. */
  otherMember: { uid: string; token: string };
  /** Connected to the Host only. */
  connected: { uid: string; token: string };
  /** In the Daily Circle AND connected to the Host: the normal shape that failed in production. */
  both: { uid: string; token: string };
  outsider: { uid: string; token: string };
}

let counter = 0;
const nextId = (prefix: string): string => {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}`;
};

const gif = (providerId: string): Record<string, unknown> => {
  return { kind: 'gif', source: 'klipy', providerId, slug: `slug-${providerId}`, width: 220, height: 220, reactedAt: Date.now() };
};
/** One person's map of GIFs as stored under `mediaReactions[uid]`. */
const gifs = (...providerIds: string[]): Record<string, unknown> => {
  const map: Record<string, unknown> = {};
  for (const providerId of providerIds) map[`klipy:${providerId}`] = gif(providerId);
  return map;
};

/** Fixtures that are the same for every case: the Circles and the connections. */
async function seedWorld(a: Actors): Promise<{ dailyId: string; customId: string }> {
  const dailyId = nextId('daily');
  const customId = nextId('custom');
  const channel = (id: string, isDaily: boolean, subscribers: string[]): Record<string, unknown> => {
    return {
      id,
      name: isDaily ? 'Daily Circle' : 'Book Club',
      description: '',
      color: '#7C9885',
      isDaily,
      isPrivate: false,
      ownerId: a.host.uid,
      subscribers,
      inviteCode: isDaily ? null : 'ABC123',
      createdAt: Date.now(),
      markedForDeletionAt: null,
    };
  };
  await adminSet(`channels/${dailyId}`, channel(dailyId, true, [a.member.uid, a.otherMember.uid, a.both.uid]));
  await adminSet(`channels/${customId}`, channel(customId, false, [a.member.uid]));
  // Connections are mutual (the Cloud Function writes both sides). The post rules read
  // connections/{reader}/people/{host}; the message rules read connections/{host}/people/{reader}.
  for (const person of [a.connected, a.both]) {
    await adminSet(`connections/${person.uid}/people/${a.host.uid}`, { id: a.host.uid, connectedAt: Date.now() });
    await adminSet(`connections/${a.host.uid}/people/${person.uid}`, { id: person.uid, connectedAt: Date.now() });
  }
  return { dailyId, customId };
}

/** A post shaped like production: ready, everyday, null media title/caption, no `mediaReactions`. */
async function seedPost(a: Actors, channelId: string, extra: Record<string, unknown> = {}): Promise<string> {
  const id = nextId('post');
  await adminSet(`posts/${id}`, {
    id,
    authorId: a.host.uid,
    channelId,
    text: 'Took the long way home today.',
    media: [{ type: 'image', url: 'https://example.test/a.jpg', title: null, caption: null }],
    timestamp: Date.now(),
    lastEditedAt: null,
    reactions: [{ emoji: '❤️', userId: a.otherMember.uid, timestamp: Date.now() }],
    conversationEnrollees: [a.host.uid],
    markedForDeletionAt: null,
    status: 'ready',
    tier: 'everyday',
    ...extra,
  });
  return id;
}

/** A conversation message shaped like production: a reply by the Host, no `mediaReactions`. */
async function seedMessage(a: Actors, postId: string, extra: Record<string, unknown> = {}): Promise<string> {
  const id = nextId('msg');
  await adminSet(`posts/${postId}/messages/${id}`, {
    id,
    authorId: a.host.uid,
    text: 'Thanks for stopping by!',
    timestamp: Date.now(),
    parentId: null,
    rootId: null,
    grandparentId: null,
    reactions: {},
    ...extra,
  });
  return id;
}

// ---- Cases ----------------------------------------------------------------------

let failures = 0;
let checks = 0;
function expect(name: string, result: Result, allowed: boolean): void {
  checks += 1;
  const ok = allowed ? result.status === 200 : result.status === 403;
  if (!ok) failures += 1;
  const note = ok || !result.message ? '' : `  [${result.message}]`;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${allowed ? 'allow' : 'deny '}  ${name}  (HTTP ${result.status})${note}`);
}

type Person = { uid: string; token: string };

/** The three shapes of non-author reader every action must work for. */
function readers(a: Actors): Array<[string, Person]> {
  return [
    ['member only', a.member],
    ['connected only', a.connected],
    ['member AND connected (production shape)', a.both],
  ];
}

async function postCases(a: Actors, dailyId: string, customId: string): Promise<void> {
  const emoji = (uid: string, emojiChar: string): Record<string, unknown> => {
    return { emoji: emojiChar, userId: uid, timestamp: Date.now() };
  };
  const postUpdate = (token: string | null, postId: string, write: Write): Promise<Result> => {
    return update(token, `posts/${postId}`, write);
  };

  for (const [label, who] of readers(a)) {
    console.log(`-- post: ${label}`);
    // The Circle's own member can also be on a custom Circle post; "connected only" cannot.
    let postId = await seedPost(a, dailyId);
    expect(`${label}: adds a GIF reaction`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1') } }), true);

    postId = await seedPost(a, dailyId, { mediaReactions: { [who.uid]: gifs('1', '2') } });
    expect(`${label}: adds a second GIF`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1', '2', '3') } }), true);
    expect(`${label}: removes one GIF`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1') } }), true);
    expect(`${label}: removes their last GIF (deleteField)`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: REMOVE } }), true);

    postId = await seedPost(a, dailyId, { mediaReactions: { [a.otherMember.uid]: gifs('9') } });
    expect(`${label}: adds a GIF next to someone else's`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1') } }), true);
    expect(`${label}: holds exactly 10 GIFs`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1', '2', '3', '4', '5', '6', '7', '8', '9', '10') } }), true);
    expect(`${label}: holds 11 GIFs`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11') } }), false);
    expect(`${label}: writes another person's GIF key`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${a.otherMember.uid}`]: gifs('9', '8') } }), false);
    expect(`${label}: erases another person's GIFs`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${a.otherMember.uid}`]: REMOVE } }), false);
    expect(`${label}: replaces the whole mediaReactions map (wipes another person's)`, await postUpdate(who.token, postId, { set: { mediaReactions: { [who.uid]: gifs('1') } } }), false);
    expect(`${label}: adds a GIF and edits the text`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1'), text: 'changed' } }), false);
    expect(`${label}: adds a GIF and an emoji reaction in one write`, await postUpdate(who.token, postId, { set: { [`mediaReactions.${who.uid}`]: gifs('1'), reactions: [emoji(who.uid, '👍')] } }), false);

    postId = await seedPost(a, dailyId);
    expect(`${label}: adds an emoji reaction`, await postUpdate(who.token, postId, { set: { reactions: [emoji(a.otherMember.uid, '❤️'), emoji(who.uid, '👍')] } }), true);
    expect(`${label}: removes their emoji reaction`, await postUpdate(who.token, postId, { set: { reactions: [emoji(a.otherMember.uid, '❤️')] } }), true);
    expect(`${label}: emoji reaction and edits the text`, await postUpdate(who.token, postId, { set: { reactions: [emoji(who.uid, '👍')], text: 'changed' } }), false);
    expect(`${label}: emoji reaction and joins the conversation`, await postUpdate(who.token, postId, { set: { reactions: [emoji(who.uid, '👍')] }, append: { conversationEnrollees: [who.uid] } }), false);

    postId = await seedPost(a, dailyId);
    expect(`${label}: joins the conversation`, await postUpdate(who.token, postId, { append: { conversationEnrollees: [who.uid] } }), true);
    postId = await seedPost(a, dailyId);
    expect(`${label}: adds someone else to the conversation`, await postUpdate(who.token, postId, { append: { conversationEnrollees: [a.outsider.uid] } }), false);
    expect(`${label}: adds themselves and someone else`, await postUpdate(who.token, postId, { append: { conversationEnrollees: [who.uid, a.outsider.uid] } }), false);
    expect(`${label}: joins and edits the text`, await postUpdate(who.token, postId, { set: { text: 'changed' }, append: { conversationEnrollees: [who.uid] } }), false);

    postId = await seedPost(a, dailyId);
    expect(`${label}: edits the post text`, await postUpdate(who.token, postId, { set: { text: 'changed', lastEditedAt: Date.now() } }), false);
    expect(`${label}: changes the post's author`, await postUpdate(who.token, postId, { set: { authorId: who.uid } }), false);
    expect(`${label}: marks the post for deletion`, await postUpdate(who.token, postId, { set: { markedForDeletionAt: Date.now() } }), false);
  }

  console.log('-- post: the Host (author)');
  let postId = await seedPost(a, dailyId);
  expect('author: edits the text', await postUpdate(a.host.token, postId, { set: { text: 'edited', lastEditedAt: Date.now() } }), true);
  expect('author: marks the post for deletion', await postUpdate(a.host.token, postId, { set: { markedForDeletionAt: Date.now() } }), true);
  expect('author: reacts with an emoji', await postUpdate(a.host.token, postId, { set: { reactions: [{ emoji: '❤️', userId: a.host.uid, timestamp: Date.now() }] } }), true);
  expect('author: changes the post\'s authorId', await postUpdate(a.host.token, postId, { set: { authorId: a.member.uid } }), false);
  expect('author: edits the text and sneaks in a mediaReactions key', await postUpdate(a.host.token, postId, { set: { text: 'edited-with-a-gif', [`mediaReactions.${a.host.uid}`]: gifs('1') } }), false);
  expect('author: writes someone else\'s GIF key', await postUpdate(a.host.token, postId, { set: { [`mediaReactions.${a.member.uid}`]: gifs('1') } }), false);
  postId = await seedPost(a, dailyId);
  expect('author: adds their own GIF reaction (an owner is a member)', await postUpdate(a.host.token, postId, { set: { [`mediaReactions.${a.host.uid}`]: gifs('1') } }), true);

  console.log('-- post: not allowed in');
  postId = await seedPost(a, dailyId);
  const stranger = a.outsider;
  expect('outsider (not a member, not connected): GIF reaction', await postUpdate(stranger.token, postId, { set: { [`mediaReactions.${stranger.uid}`]: gifs('1') } }), false);
  expect('outsider: emoji reaction', await postUpdate(stranger.token, postId, { set: { reactions: [emoji(stranger.uid, '👍')] } }), false);
  expect('outsider: joins the conversation', await postUpdate(stranger.token, postId, { append: { conversationEnrollees: [stranger.uid] } }), false);
  expect('outsider: edits the text', await postUpdate(stranger.token, postId, { set: { text: 'changed' } }), false);
  expect('signed out: GIF reaction', await postUpdate(null, postId, { set: { [`mediaReactions.${a.both.uid}`]: gifs('1') } }), false);
  expect('signed out: emoji reaction', await postUpdate(null, postId, { set: { reactions: [emoji(a.both.uid, '👍')] } }), false);
  expect('signed out: joins the conversation', await postUpdate(null, postId, { append: { conversationEnrollees: [a.both.uid] } }), false);

  console.log('-- post: a custom (not Daily) Circle');
  const customPost = await seedPost(a, customId);
  expect('custom Circle member: adds a GIF reaction', await postUpdate(a.member.token, customPost, { set: { [`mediaReactions.${a.member.uid}`]: gifs('1') } }), true);
  expect('custom Circle member: emoji reaction', await postUpdate(a.member.token, customPost, { set: { reactions: [emoji(a.member.uid, '👍')] } }), true);
  expect('custom Circle member: joins the conversation', await postUpdate(a.member.token, customPost, { append: { conversationEnrollees: [a.member.uid] } }), true);
  expect('connected to the Host but not in the custom Circle: GIF reaction', await postUpdate(a.connected.token, customPost, { set: { [`mediaReactions.${a.connected.uid}`]: gifs('1') } }), false);
  expect('connected to the Host but not in the custom Circle: emoji reaction', await postUpdate(a.connected.token, customPost, { set: { reactions: [emoji(a.connected.uid, '👍')] } }), false);
  expect('connected to the Host but not in the custom Circle: joins the conversation', await postUpdate(a.connected.token, customPost, { append: { conversationEnrollees: [a.connected.uid] } }), false);
}

async function messageCases(a: Actors, dailyId: string): Promise<void> {
  const messageUpdate = (token: string | null, postId: string, messageId: string, write: Write): Promise<Result> => {
    return update(token, `posts/${postId}/messages/${messageId}`, write);
  };

  for (const [label, who] of readers(a)) {
    console.log(`-- message: ${label}`);
    const postId = await seedPost(a, dailyId);
    let messageId = await seedMessage(a, postId);
    expect(`${label}: adds a GIF reaction`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: gifs('1') } }), true);

    messageId = await seedMessage(a, postId, { mediaReactions: { [who.uid]: gifs('1', '2') } });
    expect(`${label}: adds a second GIF`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: gifs('1', '2', '3') } }), true);
    expect(`${label}: removes one GIF`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: gifs('1') } }), true);
    expect(`${label}: removes their last GIF (deleteField)`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: REMOVE } }), true);

    messageId = await seedMessage(a, postId, { mediaReactions: { [a.otherMember.uid]: gifs('9') } });
    expect(`${label}: adds a GIF next to someone else's`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: gifs('1') } }), true);
    expect(`${label}: holds exactly 10 GIFs`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: gifs('1', '2', '3', '4', '5', '6', '7', '8', '9', '10') } }), true);
    expect(`${label}: holds 11 GIFs`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: gifs('1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11') } }), false);
    expect(`${label}: writes another person's GIF key`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${a.otherMember.uid}`]: gifs('9', '8') } }), false);
    expect(`${label}: erases another person's GIFs`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${a.otherMember.uid}`]: REMOVE } }), false);
    expect(`${label}: adds a GIF and edits the text`, await messageUpdate(who.token, postId, messageId, { set: { [`mediaReactions.${who.uid}`]: gifs('1'), text: 'changed' } }), false);

    messageId = await seedMessage(a, postId);
    expect(`${label}: adds an emoji reaction`, await messageUpdate(who.token, postId, messageId, { set: { reactions: { '👍': [who.uid] } } }), true);
    expect(`${label}: removes their emoji reaction`, await messageUpdate(who.token, postId, messageId, { set: { reactions: {} } }), true);
    expect(`${label}: emoji reaction and edits the text`, await messageUpdate(who.token, postId, messageId, { set: { reactions: { '👍': [who.uid] }, text: 'changed' } }), false);
    expect(`${label}: emoji reaction and a GIF in one write`, await messageUpdate(who.token, postId, messageId, { set: { reactions: { '👍': [who.uid] }, [`mediaReactions.${who.uid}`]: gifs('1') } }), false);
    expect(`${label}: edits someone else's message text`, await messageUpdate(who.token, postId, messageId, { set: { text: 'changed' } }), false);
  }

  console.log('-- message: the message author (the Host)');
  const postId = await seedPost(a, dailyId);
  let messageId = await seedMessage(a, postId);
  expect('author: edits the text', await messageUpdate(a.host.token, postId, messageId, { set: { text: 'edited' } }), true);
  expect('author: edits the text and sneaks in a mediaReactions key', await messageUpdate(a.host.token, postId, messageId, { set: { text: 'edited-with-a-gif',[`mediaReactions.${a.host.uid}`]: gifs('1') } }), false);
  expect('author: reacts with an emoji', await messageUpdate(a.host.token, postId, messageId, { set: { reactions: { '👍': [a.host.uid] } } }), true);
  expect('author: adds their own GIF reaction', await messageUpdate(a.host.token, postId, messageId, { set: { [`mediaReactions.${a.host.uid}`]: gifs('1') } }), true);
  expect('author: rewrites the message author', await messageUpdate(a.host.token, postId, messageId, { set: { authorId: a.member.uid } }), false);
  const image = (n: number): Record<string, unknown> => {
    return { url: `https://example.test/${n}.jpg`, storagePath: `posts/${postId}/messages/${a.host.uid}/${n}.jpg`, width: 10, height: 10, mimeType: 'image/jpeg' };
  };
  messageId = await seedMessage(a, postId, { images: [image(1), image(2)] });
  expect('author: unsends one of two photos', await messageUpdate(a.host.token, postId, messageId, { set: { images: [image(1)] } }), true);
  expect('author: adds a photo through an edit', await messageUpdate(a.host.token, postId, messageId, { set: { images: [image(1), image(3)] } }), false);

  console.log('-- message: not allowed in');
  messageId = await seedMessage(a, postId);
  const stranger = a.outsider;
  expect('outsider: GIF reaction', await messageUpdate(stranger.token, postId, messageId, { set: { [`mediaReactions.${stranger.uid}`]: gifs('1') } }), false);
  expect('outsider: emoji reaction', await messageUpdate(stranger.token, postId, messageId, { set: { reactions: { '👍': [stranger.uid] } } }), false);
  expect('outsider: edits the text', await messageUpdate(stranger.token, postId, messageId, { set: { text: 'changed' } }), false);
  expect('signed out: GIF reaction', await messageUpdate(null, postId, messageId, { set: { [`mediaReactions.${a.both.uid}`]: gifs('1') } }), false);
  expect('signed out: emoji reaction', await messageUpdate(null, postId, messageId, { set: { reactions: { '👍': [a.both.uid] } } }), false);
}

async function privateNoteCases(a: Actors, dailyId: string): Promise<void> {
  console.log('-- private note thread message');
  const postId = await seedPost(a, dailyId);
  const noteId = nextId('note');
  await adminSet(`posts/${postId}/privateNotes/${noteId}`, {
    id: noteId,
    authorId: a.both.uid,
    hostId: a.host.uid,
    text: 'Thinking of you.',
    timestamp: Date.now(),
  });
  const messageId = nextId('msg');
  await adminSet(`posts/${postId}/privateNotes/${noteId}/messages/${messageId}`, {
    id: messageId,
    authorId: a.host.uid,
    text: 'That means a lot.',
    timestamp: Date.now(),
    parentId: null,
    reactions: {},
  });
  const path = `posts/${postId}/privateNotes/${noteId}/messages/${messageId}`;
  expect('note author (a visitor): emoji reaction on the Host\'s reply', await update(a.both.token, path, { set: { reactions: { '👍': [a.both.uid] } } }), true);
  expect('Host: emoji reaction on their own reply', await update(a.host.token, path, { set: { reactions: { '❤️': [a.host.uid] } } }), true);
  expect('note author: emoji reaction and edits the text', await update(a.both.token, path, { set: { reactions: { '👍': [a.both.uid] }, text: 'changed' } }), false);
  expect('note author: edits the Host\'s reply', await update(a.both.token, path, { set: { text: 'changed' } }), false);
  expect('another member: emoji reaction', await update(a.member.token, path, { set: { reactions: { '👍': [a.member.uid] } } }), false);
  expect('outsider: emoji reaction', await update(a.outsider.token, path, { set: { reactions: { '👍': [a.outsider.uid] } } }), false);
  expect('signed out: emoji reaction', await update(null, path, { set: { reactions: { '👍': [a.both.uid] } } }), false);
}

async function main(): Promise<void> {
  const actors: Actors = {
    host: await signUp('host'),
    member: await signUp('member'),
    otherMember: await signUp('other'),
    connected: await signUp('connected'),
    both: await signUp('both'),
    outsider: await signUp('outsider'),
  };
  const { dailyId, customId } = await seedWorld(actors);

  await postCases(actors, dailyId, customId);
  await messageCases(actors, dailyId);
  await privateNoteCases(actors, dailyId);

  console.log(`\n${checks - failures}/${checks} checks passed.`);
  if (failures > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
