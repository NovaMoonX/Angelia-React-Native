// Run with: npx tsx --test scripts/__tests__/setKlipyKey.test.ts (from apps/mobile)
// Exercises the prompt path of scripts/setKlipyKey.sh with a stand-in `eas` on PATH: no real key, no network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

const SCRIPT = path.resolve(__dirname, '..', 'setKlipyKey.sh');
const FAKE_KEY = 'test_klipy_key_0123456789abcdef';

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

interface FakeEas {
  /** What `eas env:list` prints. */
  envList?: string;
  /** Exit code of `eas env:create`. */
  createExit?: number;
  /** Whether `eas whoami` succeeds. */
  signedIn?: boolean;
}

/** A directory with a fake `eas` that records its arguments to `calls.log` and prints, on a failed create, the key it was given. */
function setup(fake: FakeEas = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'klipy-key-test-'));
  dirs.push(dir);
  const log = path.join(dir, 'calls.log');
  const eas = [
    '#!/bin/bash',
    `echo "$*" >> "${log}"`,
    'case "$1" in',
    `  whoami) exit ${fake.signedIn === false ? 1 : 0} ;;`,
    `  env:list) printf '%s' '${fake.envList ?? ''}'; exit 0 ;;`,
    '  env:create)',
    '    while [ $# -gt 0 ]; do [ "$1" = "--value" ] && value="$2"; shift; done',
    `    if [ ${fake.createExit ?? 0} -ne 0 ]; then echo "Error: could not save $value" >&2; fi`,
    `    exit ${fake.createExit ?? 0} ;;`,
    'esac',
    '',
  ].join('\n');
  writeFileSync(path.join(dir, 'eas'), eas);
  chmodSync(path.join(dir, 'eas'), 0o755);
  return { dir, calls: () => { try { return readFileSync(log, 'utf8'); } catch { return ''; } } };
}

function run(input: string, args: string[], dir: string) {
  const result = spawnSync('bash', [SCRIPT, ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('setKlipyKey.sh prompt path', () => {
  it('dry run: accepts a plausible key, saves nothing and never prints it', () => {
    const { dir, calls } = setup();
    const { status, output } = run(`${FAKE_KEY}\n`, ['--dry-run'], dir);
    assert.equal(status, 0, output);
    assert.ok(output.includes('Dry run'), output);
    assert.ok(!output.includes(FAKE_KEY), 'the key must not be echoed');
    assert.equal(calls(), '', 'a dry run never calls eas');
  });

  it('refuses an empty key', () => {
    const { dir, calls } = setup();
    const { status, output } = run('\n', [], dir);
    assert.equal(status, 1, output);
    assert.ok(output.includes('No key entered'), output);
    assert.ok(!calls().includes('env:create'));
  });

  it('refuses a key with spaces or URL punctuation, without echoing it', () => {
    const { dir, calls } = setup();
    ['has a space in it 0123456789', 'bad/slash/0123456789abcdef', 'short'].forEach((bad) => {
      const { status, output } = run(`${bad}\n`, [], dir);
      assert.equal(status, 1, output);
      assert.ok(output.includes("doesn't look like a KLIPY key"), output);
      assert.ok(!output.includes(bad), 'the rejected key must not be echoed');
    });
    assert.ok(!calls().includes('env:create'));
  });

  it('saves the key as the sensitive production variable and never prints it', () => {
    const { dir, calls } = setup();
    const { status, output } = run(`${FAKE_KEY}\n`, [], dir);
    assert.equal(status, 0, output);
    assert.ok(!output.includes(FAKE_KEY), 'the key must not be echoed');
    const created = calls().split('\n').find((line) => line.startsWith('env:create')) ?? '';
    assert.ok(created.includes('--environment production'), created);
    assert.ok(created.includes('--name EXPO_PUBLIC_KLIPY_API_KEY'), created);
    assert.ok(created.includes('--visibility sensitive'), created);
    assert.ok(created.includes(`--value ${FAKE_KEY}`), created);
    assert.ok(!created.includes('--force'), created);
  });

  it('asks before replacing an existing variable, and leaves it when declined', () => {
    const { dir, calls } = setup({ envList: 'EXPO_PUBLIC_KLIPY_API_KEY=***\n' });
    const { status, output } = run(`${FAKE_KEY}\nn\n`, [], dir);
    assert.equal(status, 0, output);
    assert.ok(output.includes('already exists'), output);
    assert.ok(!calls().includes('env:create'));
  });

  it('replaces an existing variable with --force when confirmed', () => {
    const { dir, calls } = setup({ envList: 'EXPO_PUBLIC_KLIPY_API_KEY=***\n' });
    const { status, output } = run(`${FAKE_KEY}\ny\n`, [], dir);
    assert.equal(status, 0, output);
    assert.ok(calls().split('\n').some((line) => line.startsWith('env:create') && line.includes('--force')));
  });

  it('hides the key even when eas fails and repeats it in its error', () => {
    const { dir } = setup({ createExit: 1 });
    const { status, output } = run(`${FAKE_KEY}\n`, [], dir);
    assert.equal(status, 1, output);
    assert.ok(output.includes("couldn't save"), output);
    assert.ok(!output.includes(FAKE_KEY), 'the key must be scrubbed from eas output');
    assert.ok(output.includes('***'), output);
  });

  it('asks for a login instead of prompting when eas is signed out', () => {
    const { dir, calls } = setup({ signedIn: false });
    const { status, output } = run(`${FAKE_KEY}\n`, [], dir);
    assert.equal(status, 1, output);
    assert.ok(output.includes('eas login'), output);
    assert.ok(!calls().includes('env:create'));
  });
});
