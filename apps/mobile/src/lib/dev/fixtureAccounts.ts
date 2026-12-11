/**
 * Fixture accounts for the local Firebase Emulator Suite. Shared by the seed scripts
 * (`scripts/seeds/`) and any dev-only UI, so both always agree on who exists.
 *
 * These accounts only ever exist in the emulators; the seed runner refuses to write
 * anywhere else. Never use them against the production project.
 */
export const FIXTURE_PASSWORD = 'angelia-fixture';

export const FIXTURE_USERS = {
  /** Main tester: hosts posts that get reactions, messages and private notes. */
  alex: {
    uid: 'fixture-alex',
    email: 'alex@angelia.test',
    firstName: 'Alex',
    lastName: 'Rivera',
    avatar: 'astronaut',
    funFact: 'Has a sourdough starter named Doug.',
  },
  /** Alex's connection: sends Alex private notes and replies in threads. */
  jamie: {
    uid: 'fixture-jamie',
    email: 'jamie@angelia.test',
    firstName: 'Jamie',
    lastName: 'Chen',
    avatar: 'cosmic-cat',
    funFact: 'Knows every word to every musical.',
  },
  /** Second connection: posts in their Daily Circle (loads last at startup). */
  sam: {
    uid: 'fixture-sam',
    email: 'sam@angelia.test',
    firstName: 'Sam',
    lastName: 'Okafor',
    avatar: 'rocket',
    funFact: 'Has run a marathon on every continent but one.',
  },
} as const;

export type FixtureUserKey = keyof typeof FIXTURE_USERS;
export type FixtureUser = (typeof FIXTURE_USERS)[FixtureUserKey];
