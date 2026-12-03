import { FIXTURE_PASSWORD, FIXTURE_USERS, HOUR, type SeedContext, type SeedResult } from './types';
import { APP_VERSION } from '../../src/models/constants';

const DAILY_CHANNEL_SUFFIX = '-daily';

export function dailyChannelId(uid: string): string {
  return `${uid}${DAILY_CHANNEL_SUFFIX}`;
}

async function upsertAuthUser(
  context: SeedContext,
  fixture: (typeof FIXTURE_USERS)[keyof typeof FIXTURE_USERS],
): Promise<void> {
  const properties = {
    email: fixture.email,
    displayName: `${fixture.firstName} ${fixture.lastName}`,
    // Verified, so the app's verify-email gate lets the fixture straight in.
    emailVerified: true,
  };

  try {
    // Existing users keep their password: re-setting it revokes the app's signed-in session,
    // and the app's next writes then stall until it re-authenticates.
    await context.auth.updateUser(fixture.uid, properties);
  } catch {
    await context.auth.createUser({ uid: fixture.uid, password: FIXTURE_PASSWORD, ...properties });
  }
}

/**
 * Core fixtures: three fully onboarded users, each with a Daily Circle, all mutually
 * connected (each is a subscriber of the others' Daily Circles, exactly as
 * `onConnectionRequestAccepted` leaves them).
 */
export async function seedCore(context: SeedContext): Promise<SeedResult> {
  const fixtures = Object.values(FIXTURE_USERS);
  const joinedAt = context.now - 30 * 24 * HOUR;
  const batch = context.firestore.batch();
  let documents = 0;

  await Promise.all(fixtures.map((fixture) => { return upsertAuthUser(context, fixture); }));

  fixtures.forEach((fixture) => {
    const others = fixtures.filter((other) => { return other.uid !== fixture.uid; });

    batch.set(context.firestore.collection('usersPublic').doc(fixture.uid), {
      id: fixture.uid,
      firstName: fixture.firstName,
      lastName: fixture.lastName,
      avatar: fixture.avatar,
      avatarUrl: null,
      joinedAt,
    });
    batch.set(context.firestore.collection('usersPrivate').doc(fixture.uid), {
      email: fixture.email,
      funFact: fixture.funFact,
      status: null,
    });
    batch.set(context.firestore.collection('usersSecret').doc(fixture.uid), {
      accountProgress: {
        signUpComplete: true,
        emailVerified: true,
        dailyChannelCreated: true,
        onboardingComplete: true,
      },
      customChannelCount: 0,
      // Jamie uses a skin tone so her reactions show one; Alex starts on the default.
      emojiSkinTone: fixture.uid === FIXTURE_USERS.jamie.uid ? 'medium-dark' : null,
      // Up to date, so the What's new modal doesn't cover QA screenshots. To check the modal, set
      // this to an older version (or delete it) in the Emulator UI.
      lastSeenWhatsNewVersion: APP_VERSION,
    });
    batch.set(context.firestore.collection('channels').doc(dailyChannelId(fixture.uid)), {
      id: dailyChannelId(fixture.uid),
      name: 'Daily',
      description: 'Your daily updates channel',
      color: 'AMBER',
      isDaily: true,
      isPrivate: false,
      ownerId: fixture.uid,
      subscribers: others.map((other) => { return other.uid; }),
      inviteCode: null,
      createdAt: joinedAt,
      markedForDeletionAt: null,
    });
    others.forEach((other) => {
      batch.set(
        context.firestore.collection('connections').doc(fixture.uid).collection('people').doc(other.uid),
        { userId: other.uid, connectedAt: joinedAt + HOUR },
      );
      documents += 1;
    });
    // Reminders off so a scheduled prompt never covers a screenshot.
    batch.set(context.firestore.collection('userNotificationSettings').doc(fixture.uid), {
      fcmTokens: [],
      dailyPrompt: { enabled: false, hour: 12, minute: 0 },
      windDownPrompt: { enabled: false, hour: 21, minute: 30 },
      postActivity: {
        reactionsEnabled: true,
        privateNotesEnabled: true,
        conversationMessagesEnabled: true,
        replyMessagesEnabled: true,
      },
      postByCircle: {},
      timeZone: 'America/Los_Angeles',
      autoDetectTimeZone: false,
    });
    documents += 5;
  });

  await batch.commit();
  return { authUsers: fixtures.length, firestoreDocuments: documents };
}
