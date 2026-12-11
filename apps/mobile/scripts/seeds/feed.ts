import { dailyChannelId } from './core';
import { FIXTURE_USERS, HOUR, type SeedContext, type SeedResult } from './types';

const { jamie, sam, alex } = FIXTURE_USERS;

const LINES = [
  'Tried the new taco place on 5th. Verdict: the salsa is the whole personality.',
  'Garden update: the tomatoes have officially outnumbered us.',
  'Ran into our old neighbor at the farmers market — she says hi!',
  'Finally finished the puzzle. 1,000 pieces, 3 weeks, 1 missing piece (the dog).',
  'Rainy day = soup day. Accepting recipe suggestions.',
  'Movie night pick: something with a heist. Thoughts?',
  'First swim of the year. The lake was… brisk.',
  'Fixed the squeaky door. Feeling unstoppable.',
  'Book club picked a 700-page novel. Pray for me.',
  'Sunrise walk with the dog. Worth the alarm.',
  "Made pancakes shaped like the kids' initials. Nailed two of three.",
  'Car is back from the shop and somehow cleaner than when it left.',
];

/** A longer feed (12 older posts from Jamie and Sam) for scroll and scale checks. */
export async function seedFeed(context: SeedContext): Promise<SeedResult> {
  const batch = context.firestore.batch();
  LINES.forEach((text, i) => {
    const author = i % 2 === 0 ? jamie : sam;
    const id = `fixture-feed-${String(i + 1).padStart(2, '0')}`;
    batch.set(context.firestore.collection('posts').doc(id), {
      id,
      authorId: author.uid,
      channelId: dailyChannelId(author.uid),
      text,
      media: null,
      timestamp: context.now - (8 + i * 9) * HOUR,
      lastEditedAt: null,
      reactions: i % 3 === 0 ? [{ emoji: '❤️', userId: alex.uid, timestamp: context.now - (7 + i * 9) * HOUR }] : [],
      conversationEnrollees: [author.uid],
      markedForDeletionAt: null,
      status: 'ready',
      tier: 'everyday',
    });
  });
  await batch.commit();
  return { authUsers: 0, firestoreDocuments: LINES.length };
}
