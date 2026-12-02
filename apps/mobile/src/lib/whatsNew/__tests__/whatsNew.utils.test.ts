// Run with: npx tsx --test src/lib/whatsNew/__tests__/whatsNew.utils.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { WhatsNewRelease } from '../../../models/types';
import { compareVersions } from '../../version/version.utils';
import {
  formatWhatsNewDate,
  getUnseenWhatsNew,
  resolveLastSeenWhatsNewVersion,
  WHATS_NEW_MAX_ENTRIES,
} from '../whatsNew.utils';

const NOW = Date.parse('2026-12-02T12:00:00Z');

function release(
  version: string,
  date: string,
  titles: string[],
  showModal = true,
): WhatsNewRelease {
  return {
    version,
    date,
    showModal,
    entries: titles.map((title) => { return { emoji: '✨', title }; }),
  };
}

function titles(result: { entries: { title: string }[] }): string[] {
  return result.entries.map((entry) => { return entry.title; });
}

describe('compareVersions', () => {
  it('compares numerically, not as text', () => {
    assert.equal(compareVersions('1.0.10', '1.0.9'), 1);
    assert.equal(compareVersions('1.0.2', '1.0.10'), -1);
    assert.equal(compareVersions('1.1.0', '1.0.99'), 1);
    assert.equal(compareVersions('1.0', '1.0.0'), 0);
  });
});

describe('getUnseenWhatsNew', () => {
  it('shows nothing to a new account created on the installed version', () => {
    const result = getUnseenWhatsNew({
      releases: [release('1.0.10', '2026-12-02', ['A'])],
      lastSeenVersion: '1.0.10',
      appVersion: '1.0.10',
      now: NOW,
    });
    assert.deepEqual(result.entries, []);
    assert.equal(result.markSeenVersion, '1.0.10');
  });

  it('shows the installed release to someone who has seen nothing yet', () => {
    const result = getUnseenWhatsNew({
      releases: [release('1.0.10', '2026-12-02', ['A', 'B'])],
      lastSeenVersion: null,
      appVersion: '1.0.10',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['A', 'B']);
    assert.equal(result.markSeenVersion, '1.0.10');
  });

  it('combines skipped versions newest first, and marks the installed version as seen', () => {
    const result = getUnseenWhatsNew({
      releases: [
        release('1.0.12', '2026-11-20', ['L']),
        release('1.0.11', '2026-11-10', ['K']),
        release('1.0.10', '2026-11-01', ['J']),
      ],
      lastSeenVersion: '1.0.10',
      appVersion: '1.0.12',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['L', 'K']);
    assert.equal(result.markSeenVersion, '1.0.12');
  });

  it('orders by version even when the array is not sorted', () => {
    const result = getUnseenWhatsNew({
      releases: [
        release('1.0.9', '2026-11-01', ['old']),
        release('1.0.10', '2026-11-10', ['new']),
      ],
      lastSeenVersion: null,
      appVersion: '1.0.10',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['new', 'old']);
  });

  it('ignores releases newer than the installed app', () => {
    const result = getUnseenWhatsNew({
      releases: [release('1.0.11', '2026-12-01', ['future']), release('1.0.10', '2026-11-01', ['now'])],
      lastSeenVersion: '1.0.9',
      appVersion: '1.0.10',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['now']);
  });

  it('drops releases dated more than 90 days ago', () => {
    const result = getUnseenWhatsNew({
      releases: [
        release('1.0.12', '2026-11-20', ['recent']),
        release('1.0.11', '2026-09-03', ['edge']), // exactly 90 days before 2026-12-02: still counts
        release('1.0.10', '2026-09-02', ['stale']), // 91 days: dropped
      ],
      lastSeenVersion: null,
      appVersion: '1.0.12',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['recent', 'edge']);
  });

  it('keeps only the newest 3 unseen releases', () => {
    const result = getUnseenWhatsNew({
      releases: [
        release('1.0.14', '2026-11-25', ['D']),
        release('1.0.13', '2026-11-20', ['C']),
        release('1.0.12', '2026-11-15', ['B']),
        release('1.0.11', '2026-11-10', ['A']),
      ],
      lastSeenVersion: null,
      appVersion: '1.0.14',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['D', 'C', 'B']);
  });

  it('takes the newest 3 among releases that pass the other checks', () => {
    const result = getUnseenWhatsNew({
      releases: [
        release('1.0.14', '2026-11-25', ['D'], false),
        release('1.0.13', '2026-11-20', ['C']),
        release('1.0.12', '2026-11-15', ['B']),
        release('1.0.11', '2026-11-10', ['A']),
        release('1.0.10', '2026-11-05', ['Z']),
      ],
      lastSeenVersion: null,
      appVersion: '1.0.14',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['C', 'B', 'A']);
  });

  it('caps the combined list at 5 entries, newest first', () => {
    const result = getUnseenWhatsNew({
      releases: [
        release('1.0.12', '2026-11-20', ['a1', 'a2', 'a3', 'a4']),
        release('1.0.11', '2026-11-10', ['b1', 'b2', 'b3']),
      ],
      lastSeenVersion: null,
      appVersion: '1.0.12',
      now: NOW,
    });
    assert.equal(result.entries.length, WHATS_NEW_MAX_ENTRIES);
    assert.deepEqual(titles(result), ['a1', 'a2', 'a3', 'a4', 'b1']);
  });

  it('dedupes by title, keeping the newest release’s entry', () => {
    const newest = release('1.0.12', '2026-11-20', ['Message menu']);
    newest.entries[0].description = 'newer copy';
    const result = getUnseenWhatsNew({
      releases: [
        newest,
        release('1.0.11', '2026-11-10', ['message menu ', 'Other']),
      ],
      lastSeenVersion: null,
      appVersion: '1.0.12',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['Message menu', 'Other']);
    assert.equal(result.entries[0].description, 'newer copy');
  });

  it('skips releases with showModal false', () => {
    const result = getUnseenWhatsNew({
      releases: [
        release('1.0.12', '2026-11-20', ['patch'], false),
        release('1.0.11', '2026-11-10', ['minor']),
      ],
      lastSeenVersion: null,
      appVersion: '1.0.12',
      now: NOW,
    });
    assert.deepEqual(titles(result), ['minor']);
  });

  it('shows nothing when the account has seen a newer version than the installed app (downgrade)', () => {
    const result = getUnseenWhatsNew({
      releases: [release('1.0.12', '2026-11-20', ['L']), release('1.0.11', '2026-11-10', ['K'])],
      lastSeenVersion: '1.0.12',
      appVersion: '1.0.11',
      now: NOW,
    });
    assert.deepEqual(result.entries, []);
  });

  it('ignores a release with an unreadable date', () => {
    const result = getUnseenWhatsNew({
      releases: [release('1.0.10', 'soon', ['A'])],
      lastSeenVersion: null,
      appVersion: '1.0.10',
      now: NOW,
    });
    assert.deepEqual(result.entries, []);
  });
});

describe('resolveLastSeenWhatsNewVersion', () => {
  it('prefers the account value', () => {
    assert.equal(resolveLastSeenWhatsNewVersion('1.0.12', true), '1.0.12');
  });

  it('treats a device that dismissed the old 1.0.10 modal as having seen 1.0.10', () => {
    assert.equal(resolveLastSeenWhatsNewVersion(null, true), '1.0.10');
    assert.equal(resolveLastSeenWhatsNewVersion(undefined, true), '1.0.10');
  });

  it('is null for an account that has seen nothing', () => {
    assert.equal(resolveLastSeenWhatsNewVersion(null, false), null);
  });
});

describe('formatWhatsNewDate', () => {
  it('formats a YYYY-MM-DD date without a time zone shift', () => {
    assert.equal(formatWhatsNewDate('2026-12-02'), 'Dec 2, 2026');
    assert.equal(formatWhatsNewDate('2027-01-31'), 'Jan 31, 2027');
  });

  it('returns anything else unchanged', () => {
    assert.equal(formatWhatsNewDate('soon'), 'soon');
    assert.equal(formatWhatsNewDate('2026-13-01'), '2026-13-01');
  });
});
