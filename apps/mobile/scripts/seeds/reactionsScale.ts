import { dailyChannelId } from './core';
import { FIXTURE_USERS, HOUR, MINUTE, type SeedContext, type SeedResult } from './types';

const { alex, jamie, sam } = FIXTURE_USERS;

/** Ten extra people connected to Alex, so reactions can be shot at scale. Profiles only (no sign-in). */
const EXTRA_PEOPLE = [
  ['riley', 'Riley', 'Park', 'moon'], ['morgan', 'Morgan', 'Lee', 'star'], ['casey', 'Casey', 'Diaz', 'galaxy'],
  ['jordan', 'Jordan', 'Kim', 'nebula'], ['taylor', 'Taylor', 'Brooks', 'planet'], ['avery', 'Avery', 'Shah', 'comet'],
  ['quinn', 'Quinn', 'Patel', 'aurora'], ['drew', 'Drew', 'Nguyen', 'twilight'], ['rowan', 'Rowan', 'Bell', 'satellite'],
  ['skyler', 'Skyler', 'Ito', 'lunar-moth'],
] as const;

export const SCALE_POST_ID = 'fixture-post-alex-party';
const uid = (key: string) => { return `fixture-${key}`; };

/**
 * Reaction states at scale on one of Alex's posts:
 *  - one emoji from 12 people (including Alex) on a message;
 *  - 12 different emoji on a message (three skin tones of 👍 among them);
 *  - the same emoji from two people, plus toned and untoned thumbs side by side.
 */
export async function seedReactionsScale(context: SeedContext): Promise<SeedResult> {
  const db = context.firestore;
  const batch = db.batch();
  const at = (msAgo: number) => { return context.now - msAgo; };
  let documents = 0;

  EXTRA_PEOPLE.forEach(([key, firstName, lastName, avatar]) => {
    const id = uid(key);
    batch.set(db.collection('usersPublic').doc(id), { id, firstName, lastName, avatar, avatarUrl: null, joinedAt: at(40 * 24 * HOUR) });
    batch.set(db.collection('usersPrivate').doc(id), { email: `${key}@angelia.test`, funFact: '', status: null });
    batch.set(db.collection('connections').doc(alex.uid).collection('people').doc(id), { userId: id, connectedAt: at(20 * 24 * HOUR) });
    batch.set(db.collection('connections').doc(id).collection('people').doc(alex.uid), { userId: alex.uid, connectedAt: at(20 * 24 * HOUR) });
    documents += 4;
  });
  const extra = EXTRA_PEOPLE.map(([key]) => { return uid(key); });

  batch.set(db.collection('posts').doc(SCALE_POST_ID), {
    id: SCALE_POST_ID,
    authorId: alex.uid,
    channelId: dailyChannelId(alex.uid),
    text: 'Housewarming at ours Saturday! 🏡 Bring yourselves (and snacks).',
    media: null,
    timestamp: at(2 * HOUR),
    lastEditedAt: null,
    reactions: [],
    conversationEnrollees: [alex.uid, jamie.uid, sam.uid],
    markedForDeletionAt: null,
    status: 'ready',
    tier: 'everyday',
  });
  documents += 1;

  const messages = db.collection('posts').doc(SCALE_POST_ID).collection('messages');
  const message = (id: string, authorId: string, text: string, minutesAgo: number, reactions: Record<string, string[]>) => {
    batch.set(messages.doc(id), {
      id, authorId, text, timestamp: at(minutesAgo * MINUTE), parentId: null, rootId: null, grandparentId: null, reactions,
    });
    documents += 1;
  };
  message('fixture-scale-msg-1', jamie.uid, "I'm in! What should I bring?", 110, {
    '❤️': [alex.uid, sam.uid, ...extra],
    '😂': [extra[0], extra[1]],
  });
  message('fixture-scale-msg-2', sam.uid, 'Wait — you finally got the house?! 🎉', 100, {
    '🎉': [extra[0]], '❤️': [extra[1]], '😂': [extra[2]], '👍🏻': [extra[3]], '👍🏽': [extra[4]], '👍🏿': [extra[5]],
    '‼️': [extra[6]], '😮': [extra[7]], '😢': [extra[8]], '🔥': [extra[9]], '🙌🏾': [jamie.uid], '👏': [alex.uid],
  });
  message('fixture-scale-msg-3', extra[0], 'Is the dog invited? Asking for the dog.', 90, {
    '😂': [jamie.uid, sam.uid],
    '👍🏾': [jamie.uid],
    '👍': [alex.uid],
  });

  await batch.commit();
  return { authUsers: 0, firestoreDocuments: documents };
}
