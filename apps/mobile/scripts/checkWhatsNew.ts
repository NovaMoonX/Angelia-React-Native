import { WHATS_NEW } from '../src/constants/whatsNew';
import { APP_VERSION } from '../src/models/constants';

/**
 * Release check: the version being released has an entry in WHATS_NEW (src/constants/whatsNew.ts),
 * so a release that is built and published on every merge never ships without telling people what
 * changed. Run by the release workflow for a NEW version (before anything is deployed or built, and in
 * its dry run too) and by `npm run release:check`.
 *
 * env: APP_VERSION (default: APP_VERSION from src/models/constants.ts).
 * Exits 1 when the entry is missing or malformed. Under GitHub Actions it prints `::error::` lines.
 */
const version = process.env.APP_VERSION || APP_VERSION;
const MAX_ENTRIES = 5;

function fail(message: string): never {
  console.log(process.env.GITHUB_ACTIONS ? `::error::${message}` : `✗ ${message}`);
  process.exit(1);
}

const release = WHATS_NEW.find((r) => { return r.version === version; });
if (!release) {
  fail(`WHATS_NEW in src/constants/whatsNew.ts has no release for ${version}. Add one in the PR that bumps the version (showModal: false if people shouldn't get a modal for it).`);
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(release.date) || Number.isNaN(Date.parse(release.date))) {
  fail(`WHATS_NEW ${version}: date "${release.date}" must be a real YYYY-MM-DD date.`);
}
{
  // The modal only shows releases dated within 90 days, so a stale (copied) date would ship a
  // release nobody sees; a future date would hold it back. Date it the day the version is bumped.
  const DAY_MS = 24 * 60 * 60 * 1000;
  const ageDays = (Date.now() - Date.parse(release.date)) / DAY_MS;
  if (ageDays > 60) {
    fail(`WHATS_NEW ${version} is dated ${release.date}, ${Math.floor(ageDays)} days ago; the modal skips releases older than 90 days. Use the day you bump the version.`);
  }
  if (ageDays < -2) {
    fail(`WHATS_NEW ${version} is dated ${release.date}, in the future. Use the day you bump the version.`);
  }
}
if (release.entries.length === 0) {
  fail(`WHATS_NEW ${version} has no entries. Boil BETA_UPDATE_NOTES.txt down into at least one.`);
}
if (release.entries.length > MAX_ENTRIES) {
  fail(`WHATS_NEW ${version} has ${release.entries.length} entries; keep it to ${MAX_ENTRIES} (bug fixes get one "Fixes and polish" line).`);
}
const emptyEntry = release.entries.find((e) => { return !e.emoji.trim() || !e.title.trim(); });
if (emptyEntry) {
  fail(`WHATS_NEW ${version} has an entry without an emoji or title.`);
}

console.log(`✓ WHATS_NEW has ${release.entries.length} entries for ${version} (dated ${release.date}, modal ${release.showModal ? 'on' : 'off'})`);
