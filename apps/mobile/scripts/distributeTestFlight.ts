import { WHATS_NEW } from '../src/constants/whatsNew';
import { createAscToken } from './waitForTestFlight';

/**
 * Gives a processed iOS build to the external TestFlight group: sets its "What to Test" text from this
 * version's What's new entries, adds it to the group, and submits it for Beta App Review (Apple reviews
 * the first build of a version for external testers; later builds of the same version usually pass at once).
 * Runs in the release workflow right after waitForTestFlight.ts.
 *
 * `--status` instead reports whether the external group can install the version's build yet (exit 0: yes,
 * 3: not yet, e.g. waiting for Beta App Review). mobile-version-gate.yml uses it so the in-app update prompt
 * never appears before Family & Friends can actually update.
 *
 * env: ASC_APP_ID, APP_VERSION, ASC_API_KEY_ID, ASC_API_ISSUER_ID, ASC_API_KEY_P8,
 *      BUILD_NUMBER (optional: defaults to the newest build of APP_VERSION),
 *      TESTFLIGHT_EXTERNAL_GROUP (default "Family & Friends").
 * Safe to re-run: each step checks what is already done.
 */
const required = ['ASC_APP_ID', 'APP_VERSION', 'ASC_API_KEY_ID', 'ASC_API_ISSUER_ID', 'ASC_API_KEY_P8'] as const;
/** Exit code for `--status` when testers can't install it yet. */
const NOT_YET = 3;
/** External states in which testers in a group can install the build. */
const INSTALLABLE_STATES = new Set(['IN_BETA_TESTING', 'BETA_APPROVED']);
const env = process.env as unknown as Record<(typeof required)[number], string>;
const GROUP_NAME = process.env.TESTFLIGHT_EXTERNAL_GROUP?.trim() || 'Family & Friends';
const API = 'https://api.appstoreconnect.apple.com/v1';
/** App Store Connect's limit for "What to Test". */
const WHAT_TO_TEST_MAX = 4000;

type Resource = { id: string; type: string; attributes?: Record<string, unknown> };

async function asc(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${createAscToken(env.ASC_API_KEY_ID, env.ASC_API_ISSUER_ID, env.ASC_API_KEY_P8)}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`App Store Connect ${method} ${path.split('?')[0]} → ${response.status}: ${text.slice(0, 500)}`);
  }
  return { status: response.status, json: text ? (JSON.parse(text) as unknown) : null };
}

/**
 * App Store Connect rejects emoji in "What to Test" ("Text for whatsNew contains invalid characters"), even
 * ones like ❓. Removes them, then tidies what they leave: "quick picks like 😂 and ❓." → "quick picks."
 */
export function withoutEmoji(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0E\uFE0F\u20E3]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+(?:like|such as)(?:\s+(?:and|or|,))*\s*(?=[.,;:!?)]|$)/gim, '')
    .replace(/[ \t]+([.,;:!?)])/g, '$1')
    .replace(/\s*\(\s*(?:or|and)?\s*\)/g, '')
    .trim();
}

/** "What to Test": this version's What's new entries, one per line, without emoji. */
export function whatToTest(version: string): string {
  const release = WHATS_NEW.find((entry) => entry.version === version);
  if (!release || release.entries.length === 0) {
    return `Angelia ${version}. Tell us what you think with Share Beta Feedback in Account.`;
  }
  const lines = release.entries.map((entry) => `- ${withoutEmoji(entry.title)}: ${withoutEmoji(entry.description)}`);
  return [...lines, '', 'Tell us what you think with Share Beta Feedback in Account.'].join('\n').slice(0, WHAT_TO_TEST_MAX);
}

async function findBuild(): Promise<Resource> {
  const buildNumber = process.env.BUILD_NUMBER?.trim();
  const params = new URLSearchParams({
    'filter[app]': env.ASC_APP_ID,
    'filter[preReleaseVersion.version]': env.APP_VERSION,
    sort: '-uploadedDate',
    limit: '1',
  });
  if (buildNumber) params.set('filter[version]', buildNumber);
  const { json } = await asc('GET', `/builds?${params.toString()}`);
  const build = (json as { data: Resource[] }).data[0];
  if (!build) throw new Error(`Build ${env.APP_VERSION}${buildNumber ? ` (${buildNumber})` : ''} isn't in App Store Connect`);
  return build;
}

async function findGroup(): Promise<Resource> {
  const params = new URLSearchParams({ 'filter[app]': env.ASC_APP_ID, 'filter[name]': GROUP_NAME, limit: '5' });
  const { json } = await asc('GET', `/betaGroups?${params.toString()}`);
  const group = (json as { data: Resource[] }).data.find((g) => g.attributes?.name === GROUP_NAME);
  if (!group) throw new Error(`No TestFlight group named "${GROUP_NAME}" (App Store Connect → TestFlight)`);
  if (group.attributes?.isInternalGroup) {
    throw new Error(`"${GROUP_NAME}" is an internal group; this step is for an external group`);
  }
  return group;
}

async function setWhatToTest(buildId: string): Promise<void> {
  const whatsNew = whatToTest(env.APP_VERSION);
  const { json } = await asc('GET', `/builds/${buildId}/betaBuildLocalizations`);
  const existing = (json as { data: Resource[] }).data.find((l) => l.attributes?.locale === 'en-US');
  if (existing) {
    await asc('PATCH', `/betaBuildLocalizations/${existing.id}`, {
      data: { type: 'betaBuildLocalizations', id: existing.id, attributes: { whatsNew } },
    });
  } else {
    await asc('POST', '/betaBuildLocalizations', {
      data: {
        type: 'betaBuildLocalizations',
        attributes: { locale: 'en-US', whatsNew },
        relationships: { build: { data: { type: 'builds', id: buildId } } },
      },
    });
  }
  console.log(`What to Test set (${whatsNew.length} characters)`);
}

async function addToGroup(buildId: string, group: Resource): Promise<void> {
  // Adding a build that's already in the group is a no-op on Apple's side.
  await asc('POST', `/betaGroups/${group.id}/relationships/builds`, { data: [{ type: 'builds', id: buildId }] });
  console.log(`Added to "${GROUP_NAME}"`);
}

async function submitForReview(buildId: string): Promise<void> {
  const { json } = await asc('GET', `/builds/${buildId}/betaAppReviewSubmission`);
  const existing = (json as { data: Resource | null }).data;
  if (existing) {
    console.log(`Already submitted for Beta App Review (${String(existing.attributes?.betaReviewState ?? 'state unknown')})`);
    return;
  }
  await asc('POST', '/betaAppReviewSubmissions', {
    data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: buildId } } } },
  });
  console.log('Submitted for Beta App Review: external testers get it once Apple approves (usually within a day)');
}

/**
 * Whether the group's testers can install this version: some build of APP_VERSION is in the group and
 * Apple approved it. Any build counts, so a later PR build of the same version can't hide the release build.
 */
async function status(): Promise<number> {
  const group = await findGroup();
  const params = new URLSearchParams({
    'filter[app]': env.ASC_APP_ID,
    'filter[preReleaseVersion.version]': env.APP_VERSION,
    'filter[betaGroups]': group.id,
    sort: '-uploadedDate',
    include: 'buildBetaDetail',
    limit: '20',
  });
  const { json } = await asc('GET', `/builds?${params.toString()}`);
  const body = json as { data: Resource[]; included?: Resource[] };
  const details = new Map((body.included ?? []).filter((r) => r.type === 'buildBetaDetails').map((r) => [r.id, r]));
  let ready = false;
  for (const build of body.data) {
    const detailId = (build as Resource & { relationships?: { buildBetaDetail?: { data?: { id: string } } } })
      .relationships?.buildBetaDetail?.data?.id;
    const state = String((detailId && details.get(detailId)?.attributes?.externalBuildState) ?? 'UNKNOWN');
    console.log(`Build ${String(build.attributes?.version)} of ${env.APP_VERSION} in "${GROUP_NAME}": ${state}`);
    if (INSTALLABLE_STATES.has(state)) ready = true;
  }
  if (body.data.length === 0) console.log(`No build of ${env.APP_VERSION} is in "${GROUP_NAME}" yet`);
  return ready ? 0 : NOT_YET;
}

async function main(): Promise<number> {
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length > 0) throw new Error(`Missing env: ${missing.join(', ')}`);
  if (process.argv.includes('--status')) return status();
  const build = await findBuild();
  const group = await findGroup();
  await setWhatToTest(build.id);
  await addToGroup(build.id, group);
  await submitForReview(build.id);
  return 0;
}

if (process.argv[1]?.endsWith('distributeTestFlight.ts')) {
  main().then((code) => process.exit(code)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
