import { sign } from 'node:crypto';

/**
 * Waits until App Store Connect has finished processing an iOS build, so the release workflow
 * only publishes the in-app version gate once the build can actually be installed from TestFlight.
 *
 * env: ASC_APP_ID (App Store Connect "Apple ID" of the app), APP_VERSION (e.g. 1.0.10),
 *      BUILD_NUMBER (the EAS build's appBuildVersion), ASC_API_KEY_ID, ASC_API_ISSUER_ID,
 *      ASC_API_KEY_P8 (contents of the AuthKey_XXXX.p8 file), TIMEOUT_MINUTES (default 90).
 * Exits 0 when the build is VALID, 1 if it failed processing or the wait timed out.
 */
const required = ['ASC_APP_ID', 'APP_VERSION', 'BUILD_NUMBER', 'ASC_API_KEY_ID', 'ASC_API_ISSUER_ID', 'ASC_API_KEY_P8'] as const;
const env = process.env as unknown as Record<(typeof required)[number], string>;
const timeoutMs = Number(process.env.TIMEOUT_MINUTES ?? '90') * 60_000;
const POLL_MS = 60_000;

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/** App Store Connect API token: an ES256 JWT, valid for at most 20 minutes. */
export function createAscToken(keyId: string, issuerId: string, privateKeyPem: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ iss: issuerId, iat, exp: iat + 15 * 60, aud: 'appstoreconnect-v1' }));
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key: privateKeyPem, dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${base64url(signature)}`;
}

async function processingState(): Promise<string | null> {
  const params = new URLSearchParams({
    'filter[app]': env.ASC_APP_ID,
    'filter[version]': env.BUILD_NUMBER,
    'filter[preReleaseVersion.version]': env.APP_VERSION,
    'fields[builds]': 'processingState,version',
    limit: '1',
  });
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/builds?${params.toString()}`, {
    headers: { Authorization: `Bearer ${createAscToken(env.ASC_API_KEY_ID, env.ASC_API_ISSUER_ID, env.ASC_API_KEY_P8)}` },
  });
  if (!response.ok) {
    throw new Error(`App Store Connect API ${response.status}: ${await response.text()}`);
  }
  const body = (await response.json()) as { data: Array<{ attributes: { processingState: string } }> };
  return body.data[0]?.attributes.processingState ?? null;
}

async function main(): Promise<void> {
  const missing = required.filter((name) => { return !process.env[name]; });
  if (missing.length > 0) {
    throw new Error(`Missing env: ${missing.join(', ')}`);
  }
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const state = await processingState();
    console.log(`${new Date().toISOString()} build ${env.APP_VERSION} (${env.BUILD_NUMBER}): ${state ?? 'not visible yet'}`);
    if (state === 'VALID') return;
    if (state === 'FAILED' || state === 'INVALID') {
      throw new Error(`TestFlight processing ended in ${state}`);
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out after ${timeoutMs / 60_000} minutes waiting for TestFlight processing`);
    }
    await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
  }
}

if (process.argv[1]?.endsWith('waitForTestFlight.ts')) {
  main().then(() => { process.exit(0); }).catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
