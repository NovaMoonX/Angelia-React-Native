import { createSeedContext, resetEmulatorData } from './seeds/client';
import { seedActivity } from './seeds/activity';
import { seedCircles } from './seeds/circles';
import { seedCore } from './seeds/core';
import { seedFeed } from './seeds/feed';
import { seedReactionsScale } from './seeds/reactionsScale';
import { combineSeedResults, FIXTURE_PASSWORD, FIXTURE_USERS, type SeedScope } from './seeds/types';

/**
 * Seeds the local Firebase Emulator Suite with fixture accounts and activity.
 * See SEEDING.md. Usage (from apps/mobile): `npm run seed`, `npm run seed:reset`,
 * `npm run seed -- --scope core`.
 */
function readScope(args: string[]): SeedScope {
  const index = args.indexOf('--scope');
  const scope = index >= 0 ? args[index + 1] : 'all';
  if (scope === 'all' || scope === 'core' || scope === 'activity' || scope === 'feed' || scope === 'circles' || scope === 'reactions-scale') {
    return scope;
  }
  throw new Error('Use --scope all, core, activity, feed, circles or reactions-scale.');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const scope = readScope(args);
  const context = createSeedContext();

  if (args.includes('--reset')) {
    await resetEmulatorData(context);
  }

  const results = [await seedCore(context)];
  if (scope === 'all' || scope === 'activity') {
    results.push(await seedActivity(context));
  }
  if (scope === 'all' || scope === 'feed') {
    results.push(await seedFeed(context));
  }
  if (scope === 'all' || scope === 'circles') {
    results.push(await seedCircles(context));
  }
  // Not part of 'all': ten extra connections would crowd other screens. Run it explicitly.
  if (scope === 'reactions-scale') {
    results.push(await seedReactionsScale(context));
  }

  const total = combineSeedResults(...results);
  console.log(`Seeded ${total.authUsers} auth users and ${total.firestoreDocuments} Firestore documents (${scope}).`);
  console.log(`Sign in with any fixture account, password "${FIXTURE_PASSWORD}":`);
  Object.values(FIXTURE_USERS).forEach((user) => {
    console.log(`  ${user.firstName.padEnd(6)} ${user.email}`);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
