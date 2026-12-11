import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createAscToken } from './waitForTestFlight';

/**
 * Read-only checks that the release pipeline's credentials work, without building, submitting or
 * deploying anything. Used by `scripts/releaseSetup.sh` on the owner's machine and by the release
 * workflow's dry run (`gh workflow run mobile-release.yml -f dry_run=true`).
 *
 *   tsx scripts/checkReleaseAccess.ts expo   EXPO_TOKEN → the token works, and EAS holds the build
 *                                            and submission credentials for @novamoon/angelia
 *   tsx scripts/checkReleaseAccess.ts asc    ASC_API_KEY_ID, ASC_API_ISSUER_ID, ASC_API_KEY_P8 (or
 *                                            ASC_API_KEY_P8_PATH), ASC_APP_ID → the key can read the app
 *   tsx scripts/checkReleaseAccess.ts gcp    GOOGLE_APPLICATION_CREDENTIALS (service account JSON) →
 *                                            it holds every permission the backend deploy and the
 *                                            version gate need, and can read appConfig/mobile
 *   tsx scripts/checkReleaseAccess.ts play   PLAY_KEY_PATH (service account JSON) → it can open (and
 *                                            then discards) a Play Console edit for com.angelia.app
 *   tsx scripts/checkReleaseAccess.ts ci     expo + asc + gcp, as the release workflow's dry run
 *
 * `expo --keys` also prints `@name=value` lines (token, iosBuild, ascKey, androidKeystore, playKey)
 * for releaseSetup.sh to read.
 * Never prints a secret. Exits 1 when any check fails.
 */
const PROJECT_ID = 'angelia-020726';
const EXPO_PROJECT = '@novamoon/angelia';
const BUNDLE_ID = 'com.angelia.app';

type Check = 'expo' | 'asc' | 'gcp' | 'play';

let failures = 0;
function ok(message: string): void {
  console.log(`✓ ${message}`);
}
function note(message: string): void {
  console.log(`• ${message}`);
}
function fail(message: string): void {
  failures += 1;
  console.log(`✗ ${message}`);
}

// ---- Expo / EAS

interface ExpoCredentials {
  data?: {
    meActor?: { __typename: string; username?: string; firstName?: string | null } | null;
    app?: {
      byFullName: {
        iosAppCredentials: Array<{
          appleAppIdentifier: { bundleIdentifier: string } | null;
          appStoreConnectApiKeyForSubmissions: { keyIdentifier: string } | null;
          iosAppBuildCredentialsList: Array<{
            iosDistributionType: string;
            distributionCertificate: { id: string } | null;
            provisioningProfile: { id: string } | null;
          }>;
        }>;
        androidAppCredentials: Array<{
          applicationIdentifier: string | null;
          googleServiceAccountKeyForSubmissions: { clientEmail: string } | null;
          androidAppBuildCredentialsList: Array<{ isDefault: boolean; androidKeystore: { id: string } | null }>;
        }>;
      };
    } | null;
  };
  errors?: Array<{ message: string }>;
}

const EXPO_QUERY = `query ReleaseCredentials($fullName: String!) {
  meActor { __typename ... on User { username } ... on Robot { firstName } }
  app {
    byFullName(fullName: $fullName) {
      iosAppCredentials {
        appleAppIdentifier { bundleIdentifier }
        appStoreConnectApiKeyForSubmissions { keyIdentifier }
        iosAppBuildCredentialsList { iosDistributionType distributionCertificate { id } provisioningProfile { id } }
      }
      androidAppCredentials {
        applicationIdentifier
        googleServiceAccountKeyForSubmissions { clientEmail }
        androidAppBuildCredentialsList { isDefault androidKeystore { id } }
      }
    }
  }
}`;

async function checkExpo(): Promise<void> {
  const token = process.env.EXPO_TOKEN;
  if (!token) {
    fail('EXPO_TOKEN is not set, so the EAS credentials could not be checked.');
    return;
  }
  const response = await fetch('https://api.expo.dev/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ query: EXPO_QUERY, variables: { fullName: EXPO_PROJECT } }),
  });
  if (response.status === 401 || response.status === 403) {
    fail(`Expo rejected EXPO_TOKEN (${response.status}): it was revoked, expired, or mistyped. Make a new one at https://expo.dev/accounts/novamoon/settings/access-tokens.`);
    return;
  }
  const body = (await response.json()) as ExpoCredentials;
  const app = body.data?.app?.byFullName;
  if (!app) {
    const reason = body.errors?.map((e) => { return e.message; }).join('; ') ?? `HTTP ${response.status}`;
    fail(`EXPO_TOKEN can't read ${EXPO_PROJECT}: ${reason}. The token's account needs access to the novamoon account.`);
    return;
  }
  const actor = body.data?.meActor;
  const who = actor?.__typename === 'Robot' ? `robot ${actor.firstName ?? ''}`.trim() : (actor?.username ?? 'unknown');
  ok(`EXPO_TOKEN works (${who}) and can read ${EXPO_PROJECT}`);

  const ios = app.iosAppCredentials.find((c) => { return c.appleAppIdentifier?.bundleIdentifier === BUNDLE_ID; }) ?? null;
  const storeBuild = ios?.iosAppBuildCredentialsList.find((b) => {
    return b.iosDistributionType === 'APP_STORE' && b.distributionCertificate !== null && b.provisioningProfile !== null;
  });
  if (storeBuild) ok('EAS has an iOS App Store distribution certificate and provisioning profile');
  else fail('EAS has no iOS App Store build credentials. Run: cd apps/mobile && eas credentials --platform ios → production → "Build Credentials: Manage everything needed to build your project" → "All: Set up all the required credentials to build your project".');

  const ascKey = ios?.appStoreConnectApiKeyForSubmissions?.keyIdentifier ?? null;
  if (ascKey) ok(`EAS submits to TestFlight with App Store Connect API key ${ascKey}`);
  else fail('EAS has no App Store Connect API key for submissions. Run: npm run release:setup (step "App Store Connect key on EAS").');

  const android = app.androidAppCredentials.find((c) => { return c.applicationIdentifier === BUNDLE_ID; }) ?? null;
  const keystore = android?.androidAppBuildCredentialsList.find((b) => { return b.isDefault && b.androidKeystore !== null; });
  if (keystore) ok('EAS has the default Android upload keystore');
  else fail('EAS has no default Android keystore. Run: cd apps/mobile && eas credentials --platform android → production → "Keystore: Manage everything needed to build your project" → "Set up a new keystore" (only if this app has never been built on EAS; otherwise restore the existing one).');

  const playKey = android?.googleServiceAccountKeyForSubmissions?.clientEmail ?? null;
  if (playKey) ok(`EAS submits to Google Play as ${playKey}`);
  else fail('EAS has no Google service account key for Play submissions. Run: npm run release:setup (step "Google Play service account on EAS").');

  // Machine-readable lines for releaseSetup.sh, which reads them with: grep '^@name='.
  if (process.argv.includes('--keys')) {
    console.log(`@token=ok\n@iosBuild=${storeBuild ? 'yes' : ''}\n@ascKey=${ascKey ?? ''}\n@androidKeystore=${keystore ? 'yes' : ''}\n@playKey=${playKey ?? ''}`);
  }
}

// ---- App Store Connect

async function checkAsc(): Promise<void> {
  const { ASC_API_KEY_ID: keyId, ASC_API_ISSUER_ID: issuerId, ASC_APP_ID: appId } = process.env;
  const p8 = process.env.ASC_API_KEY_P8 ?? (process.env.ASC_API_KEY_P8_PATH ? readFileSync(process.env.ASC_API_KEY_P8_PATH, 'utf8') : '');
  if (!keyId || !issuerId || !p8) {
    note('The App Store Connect API secrets are not set, so the release waits a fixed 45 minutes for TestFlight processing instead of checking.');
    return;
  }
  if (!appId) {
    fail('ASC_APP_ID is not set (App Store Connect → Apps → Angelia → App Information → Apple ID).');
    return;
  }
  let token: string;
  try {
    token = createAscToken(keyId, issuerId, p8);
  } catch {
    fail('The App Store Connect .p8 key could not be read as a private key. Use the AuthKey_<KEY ID>.p8 file exactly as downloaded.');
    return;
  }
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/apps/${encodeURIComponent(appId)}?fields[apps]=bundleId,name`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (response.status === 401) {
    fail('App Store Connect rejected the API key (401): the key ID, issuer ID and .p8 file do not belong together, or the key was revoked.');
    return;
  }
  if (response.status === 403) {
    fail('The App Store Connect API key has no access to this app (403). Give the key the App Manager (or Admin) role.');
    return;
  }
  if (response.status === 404) {
    fail(`App Store Connect has no app with Apple ID ${appId}. Check ASC_APP_ID (App Information → Apple ID).`);
    return;
  }
  if (!response.ok) {
    fail(`App Store Connect answered ${response.status}.`);
    return;
  }
  const body = (await response.json()) as { data: { attributes: { bundleId: string; name: string } } };
  if (body.data.attributes.bundleId !== BUNDLE_ID) {
    fail(`ASC_APP_ID ${appId} is "${body.data.attributes.name}" (${body.data.attributes.bundleId}), not ${BUNDLE_ID}.`);
    return;
  }
  ok(`The App Store Connect API key can read ${body.data.attributes.name} (${BUNDLE_ID}, Apple ID ${appId})`);
}

// ---- Google (service account JSON → OAuth token)

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function readServiceAccount(path: string): ServiceAccountKey | null {
  try {
    const key = JSON.parse(readFileSync(path, 'utf8')) as Partial<ServiceAccountKey> & { type?: string };
    if (key.type !== 'service_account' || !key.client_email || !key.private_key) return null;
    return { client_email: key.client_email, private_key: key.private_key, token_uri: key.token_uri };
  } catch {
    return null;
  }
}

async function googleAccessToken(key: ServiceAccountKey, scope: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const audience = key.token_uri ?? 'https://oauth2.googleapis.com/token';
  const encode = (value: object): string => { return Buffer.from(JSON.stringify(value)).toString('base64url'); };
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: key.client_email, scope, aud: audience, iat: now, exp: now + 3600 })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key).toString('base64url');
  const response = await fetch(audience, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  });
  const body = (await response.json()) as { access_token?: string; error_description?: string };
  if (!body.access_token) {
    throw new Error(`Google refused the service account key: ${body.error_description ?? response.status} (the key may be deleted or disabled).`);
  }
  return body.access_token;
}

// Each permission the release workflow uses, and the role that grants it.
export const CI_PERMISSIONS: Array<[permission: string, role: string, usedFor: string]> = [
  ['firebaserules.rulesets.create', 'roles/firebaserules.admin', 'Firestore and Storage rules'],
  ['firebaserules.releases.update', 'roles/firebaserules.admin', 'Firestore and Storage rules'],
  ['datastore.indexes.create', 'roles/datastore.indexAdmin', 'Firestore indexes'],
  ['datastore.entities.update', 'roles/datastore.user', 'the appConfig/mobile version gate'],
  ['cloudfunctions.functions.create', 'roles/cloudfunctions.admin', 'Cloud Functions'],
  ['cloudfunctions.functions.update', 'roles/cloudfunctions.admin', 'Cloud Functions'],
  ['iam.serviceAccounts.actAs', 'roles/iam.serviceAccountUser', 'Cloud Functions (they run as the default compute account)'],
  ['run.services.setIamPolicy', 'roles/run.admin', 'public HTTPS functions (2nd gen run on Cloud Run)'],
  ['cloudscheduler.jobs.create', 'roles/cloudscheduler.admin', 'scheduled functions'],
  ['artifactregistry.repositories.update', 'roles/artifactregistry.admin', 'the functions image cleanup policy'],
  ['serviceusage.services.get', 'roles/serviceusage.serviceUsageConsumer', 'the Firebase CLI API checks'],
  ['firebase.projects.get', 'roles/firebase.viewer', 'the Firebase CLI project lookup'],
  ['firebasehosting.sites.update', 'roles/firebasehosting.admin', 'the web app deploys (firebase-hosting-*.yml) that share this account'],
];

async function checkGcp(): Promise<void> {
  const path = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const key = path ? readServiceAccount(path) : null;
  if (!key) {
    fail('GOOGLE_APPLICATION_CREDENTIALS does not point at a service account JSON key (the FIREBASE_SERVICE_ACCOUNT_ANGELIA_020726 secret).');
    return;
  }
  let token: string;
  try {
    token = await googleAccessToken(key, 'https://www.googleapis.com/auth/cloud-platform');
  } catch (error) {
    fail(`${key.client_email}: ${(error as Error).message}`);
    return;
  }
  ok(`The Firebase deploy key is a working key for ${key.client_email}`);

  const permissions = [...new Set(CI_PERMISSIONS.map(([permission]) => { return permission; }))];
  const response = await fetch(`https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT_ID}:testIamPermissions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ permissions }),
  });
  if (!response.ok) {
    fail(`Could not test ${key.client_email}'s permissions on ${PROJECT_ID} (HTTP ${response.status}).`);
  } else {
    const held = new Set(((await response.json()) as { permissions?: string[] }).permissions ?? []);
    const missing = CI_PERMISSIONS.filter(([permission]) => { return !held.has(permission); });
    if (missing.length === 0) {
      ok(`${key.client_email} holds every permission the backend deploy and version gate use`);
    } else {
      const roles = [...new Set(missing.map(([, role]) => { return role; }))];
      for (const [permission, role, usedFor] of missing) {
        fail(`${key.client_email} lacks ${permission} (${role}), needed for ${usedFor}`);
      }
      console.log(`  Fix: npm run release:setup grants them, or: for r in ${roles.join(' ')}; do gcloud projects add-iam-policy-binding ${PROJECT_ID} --member=serviceAccount:${key.client_email} --role=$r --condition=None; done`);
    }
  }

  const doc = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/appConfig/mobile`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (doc.ok) {
    const fields = ((await doc.json()) as { fields?: Record<string, { stringValue?: string }> }).fields ?? {};
    ok(`Read appConfig/mobile: iosVersion ${fields.iosVersion?.stringValue ?? '(unset)'}, androidVersion ${fields.androidVersion?.stringValue ?? '(unset)'}`);
  } else if (doc.status === 404) {
    note('appConfig/mobile does not exist yet; the first new version creates it.');
  } else {
    fail(`${key.client_email} can't read appConfig/mobile (HTTP ${doc.status}); give it roles/datastore.user.`);
  }
}

// ---- Google Play

async function checkPlay(): Promise<void> {
  const path = process.env.PLAY_KEY_PATH;
  const key = path ? readServiceAccount(path) : null;
  if (!key) {
    fail('PLAY_KEY_PATH does not point at a service account JSON key.');
    return;
  }
  let token: string;
  try {
    token = await googleAccessToken(key, 'https://www.googleapis.com/auth/androidpublisher');
  } catch (error) {
    fail(`${key.client_email}: ${(error as Error).message}`);
    return;
  }
  // An edit is a private draft: opening one and deleting it changes nothing in the Play Console.
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${BUNDLE_ID}/edits`;
  const response = await fetch(base, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  if (response.ok) {
    const { id } = (await response.json()) as { id: string };
    await fetch(`${base}/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
    ok(`${key.client_email} can publish ${BUNDLE_ID} on Google Play`);
    return;
  }
  const text = await response.text();
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(text)) {
    fail('The Google Play Android Developer API is off in the key\'s Google Cloud project. Turn it on: gcloud services enable androidpublisher.googleapis.com --project=<that project>');
  } else if (response.status === 401 || response.status === 403) {
    fail(`Google Play refused ${key.client_email} (${response.status}). Invite it in Play Console → Users and permissions with the release permissions; a new invite can take a few minutes (rarely up to a day) to apply.`);
  } else if (response.status === 404) {
    fail(`Google Play has no app ${BUNDLE_ID} that ${key.client_email} can see.`);
  } else {
    fail(`Google Play answered ${response.status} for ${key.client_email}.`);
  }
}

const runners: Record<Check, () => Promise<void>> = { expo: checkExpo, asc: checkAsc, gcp: checkGcp, play: checkPlay };

async function main(): Promise<void> {
  const mode = process.argv[2] ?? '';
  const checks: Check[] = mode === 'ci' ? ['expo', 'asc', 'gcp'] : (mode in runners ? [mode as Check] : []);
  if (checks.length === 0) {
    throw new Error('Use: tsx scripts/checkReleaseAccess.ts expo | asc | gcp | play | ci');
  }
  for (const check of checks) {
    try {
      await runners[check]();
    } catch (error) {
      fail(`${check}: ${(error as Error).message}`);
    }
  }
}

if (process.argv[1]?.endsWith('checkReleaseAccess.ts')) {
  main().then(() => { process.exit(failures > 0 ? 1 : 0); }).catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
