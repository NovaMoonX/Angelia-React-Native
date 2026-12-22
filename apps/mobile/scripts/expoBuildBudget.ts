// Says whether one more Expo cloud build may start, from this month's cloud builds on the whole Expo account
// (docs/release-process.md, "Where the store builds run"). Store builds run on GitHub's machines and Expo's cloud is
// only their backup: the Free plan's monthly builds (15 Android, 15 iOS) are shared by every project on the account,
// Angelia and Waybi (NovaMoonX/moondreams-dev-apps) today, so the last few are kept for the owner to start by hand.
//   npm run --silent release:build-budget -- --platform android|ios   exit 0 may build, 10 too few left, 2 couldn't count
//   npm run --silent release:build-budget -- --report                 both platforms; always exits 0
// Needs EXPO_TOKEN. Under GitHub Actions --platform also writes allowed, used, limit, left, warn and note to $GITHUB_OUTPUT.
// Two counts, and the higher one wins: Expo's own usage figure for the account (eas account:usage), and the builds of
// each project in expoProjects.json since the billing period began. When neither can be read, the build is refused.
// It never decides a build on GitHub's machines: only whether the cloud backup may run.
// The same guard, with the same numbers, is in moondreams-dev-apps (scripts/native/expoBuildBudget.ts): keep both
// files' limits and project lists alike.

import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type Platform = 'android' | 'ios';

export type Budget = {
  account: string;
  limits: Record<Platform, number>;
  refuseWhenFewerLeftThan: number;
  warnAtUsed: number;
  projects: { name: string; repo: string; projectId: string }[];
};

/** One reading of the month's builds: `used` is null when it couldn't be read, with `why`. */
export type Reading = {
  source: string;
  used: number | null;
  limit: number | null;
  why: string;
};

export type Decision = {
  allowed: boolean;
  warn: boolean;
  used: number | null;
  limit: number;
  left: number | null;
  note: string;
};

const LABEL: Record<Platform, string> = { android: 'Android', ios: 'iOS' };
const GRAPHQL_URL = 'https://api.expo.dev/graphql';
const PAGE = 50;
const MAX_PAGES = 10;

/** Combines the readings into one yes or no for a cloud build of `platform`; no readable total refuses. */
export function decide(platform: Platform, readings: Reading[], budget: Budget, resetsOn: string): Decision {
  const read = readings.filter((r) => r.used !== null);
  const reportedLimits = read.map((r) => r.limit).filter((l): l is number => l !== null && l > 0);
  const limit = Math.min(budget.limits[platform], ...reportedLimits);
  const label = LABEL[platform];
  if (read.length === 0) {
    const why = readings.map((r) => `${r.source}: ${r.why}`).join('; ');
    return {
      allowed: false,
      warn: false,
      used: null,
      limit,
      left: null,
      note: `Couldn't count this month's ${label} Expo cloud builds (${why || 'nothing to read'}), so no ${label} cloud build was started. Builds on GitHub's machines aren't affected.`,
    };
  }
  const used = Math.max(...read.map((r) => r.used ?? 0));
  const left = limit - used;
  const counted = read.map((r) => `${r.source}: ${r.used}`).join('; ');
  const stopsAt = limit - budget.refuseWhenFewerLeftThan + 1;
  if (left < budget.refuseWhenFewerLeftThan) {
    return {
      allowed: false,
      warn: true,
      used,
      limit,
      left,
      note:
        left > 0
          ? `${used} of ${limit} ${label} Expo cloud builds are used this month (${counted}), so the cloud backup is off until ${resetsOn}, keeping the last ${left} for you to start by hand. Builds on GitHub's machines aren't affected.`
          : `${used} of ${limit} ${label} Expo cloud builds are used this month (${counted}), so none are left until ${resetsOn}. Builds on GitHub's machines aren't affected.`,
    };
  }
  const warn = used >= budget.warnAtUsed;
  return {
    allowed: true,
    warn,
    used,
    limit,
    left,
    note: warn
      ? `${used} of ${limit} ${label} Expo cloud builds are used this month (${counted}); the cloud backup stops at ${stopsAt} used, until ${resetsOn}.`
      : `${used} of ${limit} ${label} Expo cloud builds are used this month (${counted}).`,
  };
}

/** The first day of the next calendar month in UTC, as YYYY-MM-DD. */
export function nextMonthStart(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

type Usage = {
  account?: { billingPeriod?: { start?: string; end?: string } };
  builds?: Partial<Record<Platform, { plan?: { used?: number; limit?: number } } | null>>;
};

function readAccountUsage(budget: Budget): { usage: Usage | null; why: string } {
  const eas = process.env.EAS_BIN ?? 'eas';
  const result = spawnSync(eas, ['account:usage', budget.account, '--json', '--non-interactive'], {
    encoding: 'utf8',
    timeout: 90_000,
    cwd: process.env.RUNNER_TEMP ?? '/tmp',
  });
  if (result.error) return { usage: null, why: `couldn't run ${eas}: ${result.error.message}` };
  if (result.status !== 0) {
    const last = (result.stderr || result.stdout || '').trim().split('\n').slice(-1)[0];
    return { usage: null, why: `eas account:usage failed: ${last || `exit ${result.status}`}` };
  }
  const start = result.stdout.search(/[[{]/);
  if (start < 0) return { usage: null, why: 'eas account:usage printed no JSON' };
  try {
    return { usage: JSON.parse(result.stdout.slice(start)) as Usage, why: '' };
  } catch {
    return { usage: null, why: 'eas account:usage printed no JSON' };
  }
}

const BUILDS_QUERY = `query ViewBuildsOnApp($appId: String!, $offset: Int!, $limit: Int!, $filter: BuildFilter) {
  app { byId(appId: $appId) { id builds(offset: $offset, limit: $limit, filter: $filter) { id platform status createdAt } } }
}`;

type BuildsResponse = {
  data?: { app?: { byId?: { builds?: { createdAt: string }[] } | null } | null };
  errors?: { message: string }[];
};

/** Every cloud build of one project created since `since`, newest first, a page at a time. */
async function countProjectBuilds(projectId: string, platform: Platform, since: Date, token: string, page = 0): Promise<number> {
  if (page >= MAX_PAGES) throw new Error(`more than ${PAGE * MAX_PAGES} builds this month`);
  const response = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({
      query: BUILDS_QUERY,
      variables: { appId: projectId, offset: page * PAGE, limit: PAGE, filter: { platform: platform.toUpperCase() } },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Expo answered ${response.status}`);
  const body = (await response.json()) as BuildsResponse;
  const builds = body.data?.app?.byId?.builds;
  if (!builds) throw new Error(body.errors?.map((e) => e.message).join('; ') || 'no builds list');
  const recent = builds.filter((b) => new Date(b.createdAt) >= since).length;
  if (builds.length < PAGE || recent < builds.length) return recent;
  return recent + (await countProjectBuilds(projectId, platform, since, token, page + 1));
}

async function readProjects(budget: Budget, platform: Platform, since: Date): Promise<Reading> {
  const source = `the builds of ${budget.projects.map((p) => p.name).join(', ')}`;
  const token = process.env.EXPO_TOKEN ?? '';
  if (!token) return { source, used: null, limit: null, why: 'no EXPO_TOKEN' };
  try {
    const counts = await Promise.all(
      budget.projects.map((p) =>
        countProjectBuilds(p.projectId, platform, since, token).catch((error: unknown) => {
          throw new Error(`${p.name}: ${error instanceof Error ? error.message : String(error)}`);
        }),
      ),
    );
    return { source, used: counts.reduce((sum, n) => sum + n, 0), limit: null, why: '' };
  } catch (error) {
    return { source, used: null, limit: null, why: error instanceof Error ? error.message : String(error) };
  }
}

/** The budget, or the Free plan's numbers when expoProjects.json can't be read (only to word a refusal). */
function readBudgetOr(): Budget {
  try {
    return readBudget();
  } catch {
    return { account: 'novamoon', limits: { android: 15, ios: 15 }, refuseWhenFewerLeftThan: 4, warnAtUsed: 10, projects: [] };
  }
}

export function readBudget(): Budget {
  return JSON.parse(readFileSync(path.join(__dirname, 'expoProjects.json'), 'utf8')) as Budget;
}

/** Under GitHub Actions, the decision as step outputs (the build action reads allowed, warn and note). */
function writeOutputs(decision: Decision): void {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    [
      `allowed=${decision.allowed}`,
      `warn=${decision.warn}`,
      `used=${decision.used ?? ''}`,
      `limit=${decision.limit}`,
      `left=${decision.left ?? ''}`,
      `note=${decision.note.replace(/\n/g, ' ')}`,
      '',
    ].join('\n'),
  );
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const isReport = args.includes('--report');
  const asked = args[args.indexOf('--platform') + 1];
  if (!isReport && asked !== 'android' && asked !== 'ios') {
    console.error('Use: npm run --silent release:build-budget -- --platform android|ios, or --report');
    return 2;
  }
  const budget = readBudget();
  const now = new Date();
  const { usage, why } = readAccountUsage(budget);
  const periodStart = usage?.account?.billingPeriod?.start;
  const periodEnd = usage?.account?.billingPeriod?.end;
  const since = periodStart ? new Date(periodStart) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const resetsOn = periodEnd ? periodEnd.slice(0, 10) : nextMonthStart(now);
  const platforms: Platform[] = isReport ? ['android', 'ios'] : [asked as Platform];
  const decisions = await Promise.all(
    platforms.map(async (platform) => {
      const plan = usage?.builds?.[platform]?.plan;
      const accountReading: Reading = {
        source: `Expo's usage figure for ${budget.account}`,
        used: typeof plan?.used === 'number' ? plan.used : null,
        limit: typeof plan?.limit === 'number' ? plan.limit : null,
        why: usage ? `no ${LABEL[platform]} figure` : why,
      };
      const projectsReading = await readProjects(budget, platform, since);
      return decide(platform, [accountReading, projectsReading], budget, resetsOn);
    }),
  );
  decisions.forEach((decision) => console.log(decision.note));
  if (isReport) return 0;
  const decision = decisions[0];
  writeOutputs(decision);
  if (decision.allowed) return 0;
  return decision.used === null ? 2 : 10;
}

if (process.argv[1]?.endsWith('expoBuildBudget.ts')) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      // An unexpected failure still answers: no count means no cloud build.
      const why = error instanceof Error ? error.message : String(error);
      console.error(error);
      if (!process.argv.includes('--report')) {
        const platform: Platform = process.argv.includes('ios') ? 'ios' : 'android';
        const reading: Reading = { source: 'the budget check', used: null, limit: null, why };
        writeOutputs(decide(platform, [reading], readBudgetOr(), nextMonthStart(new Date())));
      }
      process.exitCode = 2;
    });
}
