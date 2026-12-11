import { FIXTURE_USERS, HOUR, type SeedContext, type SeedResult } from './types';

const { alex, jamie } = FIXTURE_USERS;

export const FIXTURE_CIRCLES = {
  /** Alex's custom circle; Jamie is a member, Sam isn't (so Sam can test the join link). */
  family: { id: 'fixture-circle-family', inviteCode: 'FAMDIN42' },
  /** A circle Alex deleted: its old link should show the "could not be found" modal. */
  deleted: { id: 'fixture-circle-deleted', inviteCode: 'GONE0001' },
} as const;

/** Custom circles and their public invite previews (publicChannelInvites) for join-link checks. */
export async function seedCircles(context: SeedContext): Promise<SeedResult> {
  const db = context.firestore;
  const batch = db.batch();
  const createdAt = context.now - 10 * 24 * HOUR;
  const family = {
    id: FIXTURE_CIRCLES.family.id,
    name: 'Family Dinners',
    description: 'Sunday dinner plans, recipes and photos.',
    color: 'ROSE',
    isDaily: false,
    isPrivate: false,
    ownerId: alex.uid,
    subscribers: [jamie.uid],
    inviteCode: FIXTURE_CIRCLES.family.inviteCode,
    createdAt,
    markedForDeletionAt: null,
  };
  batch.set(db.collection('channels').doc(family.id), family);
  batch.set(db.collection('publicChannelInvites').doc(family.inviteCode), {
    channelId: family.id,
    inviteCode: family.inviteCode,
    name: family.name,
    description: family.description,
    subscriberCount: family.subscribers.length,
    ownerId: alex.uid,
    markedForDeletionAt: null,
  });
  batch.set(db.collection('channels').doc(FIXTURE_CIRCLES.deleted.id), {
    ...family,
    id: FIXTURE_CIRCLES.deleted.id,
    name: 'Old Book Club',
    inviteCode: FIXTURE_CIRCLES.deleted.inviteCode,
    markedForDeletionAt: context.now - 2 * 24 * HOUR,
  });
  batch.set(db.collection('usersSecret').doc(alex.uid), { customChannelCount: 1 }, { merge: true });
  await batch.commit();
  return { authUsers: 0, firestoreDocuments: 4 };
}
