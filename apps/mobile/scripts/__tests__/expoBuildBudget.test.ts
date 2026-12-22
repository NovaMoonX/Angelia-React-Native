// Run with: npm run test:build-budget (from apps/mobile), or npx tsx --test scripts/__tests__/expoBuildBudget.test.ts
// The Expo cloud build guard (scripts/expoBuildBudget.ts): its thresholds, and that the account's projects are listed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { decide, nextMonthStart, readBudget, type Reading } from '../expoBuildBudget';

const budget = readBudget();
const account = (used: number | null, limit: number | null = 15): Reading => ({
  source: 'account',
  used,
  limit,
  why: used === null ? 'unreadable' : '',
});
const projects = (used: number | null): Reading => ({
  source: 'projects',
  used,
  limit: null,
  why: used === null ? 'unreadable' : '',
});

describe('the Expo cloud build guard', () => {
  it('keeps the numbers the owner chose (Dec 21): 15 a platform, refuse under 4 left, warn at 10 used', () => {
    assert.deepEqual(budget.limits, { android: 15, ios: 15 });
    assert.equal(budget.refuseWhenFewerLeftThan, 4);
    assert.equal(budget.warnAtUsed, 10);
    assert.equal(budget.account, 'novamoon');
  });

  it('lists Angelia (this app) and Waybi, which share the account', () => {
    const config = readFileSync(path.join(__dirname, '..', '..', 'app.config.js'), 'utf8');
    const projectId = /projectId: '([0-9a-f-]+)'/.exec(config)?.[1];
    assert.ok(projectId, "app.config.js has an EAS projectId");
    const ids = budget.projects.map((p) => p.projectId);
    assert.ok(ids.includes(projectId), `expoProjects.json lists this app's EAS project ${projectId}`);
    assert.ok(budget.projects.some((p) => p.name === 'Waybi'), 'expoProjects.json lists Waybi');
  });

  it('allows a cloud build with plenty left, without a warning', () => {
    const d = decide('android', [account(3), projects(3)], budget, 'x');
    assert.equal(d.allowed, true);
    assert.equal(d.warn, false);
  });

  it('warns from 10 used and still allows', () => {
    const d = decide('ios', [account(10), projects(9)], budget, 'x');
    assert.equal(d.allowed, true);
    assert.equal(d.warn, true);
    assert.match(d.note, /stops at 12 used/);
  });

  it('allows the 12th build (4 left) and refuses the 13th (3 left)', () => {
    assert.equal(decide('android', [account(11), projects(0)], budget, 'x').allowed, true);
    const refused = decide('android', [account(12), projects(0)], budget, 'x');
    assert.equal(refused.allowed, false);
    assert.equal(refused.left, 3);
    assert.match(refused.note, /keeping the last 3/);
  });

  it('takes the higher of the two counts', () => {
    const d = decide('android', [account(2), projects(13)], budget, 'x');
    assert.equal(d.used, 13);
    assert.equal(d.allowed, false);
  });

  it("uses Expo's lower limit when it reports one", () => {
    const d = decide('ios', [account(5, 8), projects(5)], budget, 'x');
    assert.equal(d.limit, 8);
    assert.equal(d.allowed, false);
  });

  it('counts with one reading when the other is unreadable', () => {
    const d = decide('ios', [account(null), projects(4)], budget, 'x');
    assert.equal(d.allowed, true);
    assert.equal(d.used, 4);
  });

  it('refuses when neither count can be read, and says builds on GitHub are not affected', () => {
    const d = decide('android', [account(null), projects(null)], budget, 'x');
    assert.equal(d.allowed, false);
    assert.equal(d.used, null);
    assert.match(d.note, /Couldn't count/);
    assert.match(d.note, /GitHub's machines aren't affected/);
  });

  it('says plainly when none are left', () => {
    const d = decide('android', [account(15), projects(15)], budget, '2027-01-01');
    assert.match(d.note, /none are left until 2027-01-01/);
  });

  it('resets on the first of next month', () => {
    assert.equal(nextMonthStart(new Date(Date.UTC(2026, 11, 22))), '2027-01-01');
    assert.equal(nextMonthStart(new Date(Date.UTC(2026, 0, 31))), '2026-02-01');
  });
});
