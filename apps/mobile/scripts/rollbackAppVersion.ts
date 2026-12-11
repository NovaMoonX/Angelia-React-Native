import { execFileSync } from 'node:child_process';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Lowers the app version gate in `appConfig/mobile` back to an earlier version, so nobody is
 * prompted to update onto a broken release (see docs/rollback.md). Devices already on the broken
 * version are not affected by the gate: it only prompts devices strictly behind the target.
 *
 *   npm run release:rollback-version -- --from 1.0.11 --to 1.0.10 --dry-run
 *   npm run release:rollback-version -- --from 1.0.11 --to 1.0.10 [--platforms ios]
 *
 * Both versions are required and must be x.y.z: --from must be what the doc holds now (so a stale
 * command can't undo a newer release), and --to must be lower. Only iosVersion / androidVersion
 * change; androidStoreUrl and every other field are left alone.
 *
 * env: GOOGLE_APPLICATION_CREDENTIALS (service account with Firestore write access), or
 *      FIRESTORE_EMULATOR_HOST to try it against the local emulators.
 */
const PROJECT_ID = 'angelia-020726';
const SEMVER = /^\d+\.\d+\.\d+$/;
type Platform = 'ios' | 'android';
const FIELD: Record<Platform, 'iosVersion' | 'androidVersion'> = { ios: 'iosVersion', android: 'androidVersion' };

function readFlag(args: string[], name: string): string | null {
  const index = args.indexOf(name);
  if (index < 0) return null;
  const value = args[index + 1];
  return value && !value.startsWith('--') ? value : '';
}

function compare(a: string, b: string): number {
  const left = a.split('.').map((n) => { return Number(n); });
  const right = b.split('.').map((n) => { return Number(n); });
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

function tagExists(version: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '-q', '--verify', `refs/tags/mobile-v${version}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const from = readFlag(args, '--from');
  const to = readFlag(args, '--to');
  const dryRun = args.includes('--dry-run');
  const platforms = (readFlag(args, '--platforms') ?? 'ios,android').split(',').map((p) => { return p.trim(); });

  if (!from || !SEMVER.test(from) || !to || !SEMVER.test(to)) {
    throw new Error('Name both versions explicitly: --from <the broken version now published> --to <the version to fall back to>, e.g. --from 1.0.11 --to 1.0.10.');
  }
  if (compare(to, from) >= 0) {
    throw new Error(`--to ${to} is not lower than --from ${from}. To move the gate forward, use npm run release:publish-version.`);
  }
  if (platforms.length === 0 || platforms.some((p) => { return p !== 'ios' && p !== 'android'; })) {
    throw new Error(`--platforms must be ios, android or ios,android (got "${platforms.join(',')}").`);
  }
  if (!tagExists(to)) {
    console.warn(`• There is no local mobile-v${to} tag (run git fetch --tags if it exists on GitHub). Make sure ${to} is a build people can actually install.`);
  }

  const app = getApps()[0] ?? initializeApp(
    process.env.FIRESTORE_EMULATOR_HOST
      ? { projectId: PROJECT_ID }
      : { credential: applicationDefault(), projectId: PROJECT_ID },
  );
  const db = getFirestore(app);
  const ref = db.collection('appConfig').doc('mobile');
  const where = process.env.FIRESTORE_EMULATOR_HOST ? ' (emulator)' : '';

  const snap = await ref.get();
  const data = snap.data() ?? {};
  const update: Record<string, string> = {};
  for (const platform of platforms as Platform[]) {
    const field = FIELD[platform];
    const current = typeof data[field] === 'string' ? (data[field] as string) : null;
    if (current !== from) {
      throw new Error(`appConfig/mobile.${field} is ${current === null ? 'unset' : `"${current}"`}, not "${from}". Nothing was changed; re-check which version is live.`);
    }
    update[field] = to;
  }
  if (data.minVersions && typeof data.minVersions === 'object') {
    console.warn('• The doc also has a legacy minVersions map; the app reads it only when iosVersion / androidVersion are empty, so it is left alone.');
  }
  console.log(`${dryRun ? 'Would set' : 'Setting'} appConfig/mobile${where} ${JSON.stringify(update)} (was ${from})`);
  if (!dryRun) {
    // Fails instead of overwriting if anything changed the doc since it was read (e.g. a release publishing meanwhile).
    await ref.update(update, { lastUpdateTime: snap.updateTime });
  }
  console.log(dryRun ? 'Dry run: nothing was written.' : 'Done. Devices behind the new value still see the update prompt; nobody is prompted onto the broken version.');
}

main().then(() => { process.exit(0); }).catch((error: unknown) => {
  console.error(`✗ ${(error as Error).message}`);
  process.exit(1);
});
