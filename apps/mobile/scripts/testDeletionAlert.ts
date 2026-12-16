import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Checks the Cloud Function `onAccountDeletionRequested` (the owner's deletion alert) on its own emulators:
 *
 *   npm run test:deletion-alert
 *
 * It builds the Functions, starts Firestore and Functions emulators on separate ports (so a running
 * `npm run emulators` is left alone), then creates, cancels and re-requests a deletion request and checks
 * the Function wrote exactly one `account_deletion_requested` log line for each request, with the uid and
 * no email or name, and none for anything else. Stops its emulators at the end.
 */

const PROJECT = 'angelia-020726';
const MARKER = 'account_deletion_requested';
const FUNCTION_ID = 'us-central1-onAccountDeletionRequested';
const PORTS = { firestore: 8190, firestoreWs: 9260, functions: 5111, hub: 4411, logging: 4511 };
const MOBILE = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(MOBILE, 'firebase.deletion-alert-test.json');

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const sleep = (ms: number): Promise<void> => { return new Promise((resolve) => { setTimeout(resolve, ms); }); };

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => { resolve(false); });
  });
}

let output = '';
let emulator: ChildProcess | null = null;

async function waitFor(what: string, done: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.\n${output.slice(-1500)}`);
    await sleep(200);
  }
}

const finishedRuns = (): number => { return output.split(`Finished "${FUNCTION_ID}"`).length - 1; };

/** The parsed JSON payloads of every marker line the Function wrote. */
function markerLines(): Array<Record<string, unknown>> {
  const lines: Array<Record<string, unknown>> = [];
  for (const line of output.split('\n')) {
    const start = line.indexOf('{');
    if (!line.includes(`"message":"${MARKER}"`) || start < 0) continue;
    lines.push(JSON.parse(line.slice(start)) as Record<string, unknown>);
  }
  return lines;
}
const linesFor = (uid: string): Array<Record<string, unknown>> => { return markerLines().filter((line) => { return line.uid === uid; }); };

async function startEmulators(): Promise<void> {
  for (const port of Object.values(PORTS)) {
    if (await portInUse(port)) throw new Error(`Port ${port} is in use; stop whatever uses it and run again.`);
  }
  // A generated config next to firebase.json (removed at the end): the project directory is where the config is, so the Functions source is just `functions`.
  // No rules or indexes: the writes below are by the Admin SDK, and the rules have their own test.
  const config = {
    functions: { source: 'functions' },
    firestore: { database: '(default)' },
    emulators: {
      singleProjectMode: true,
      firestore: { port: PORTS.firestore, websocketPort: PORTS.firestoreWs },
      functions: { port: PORTS.functions },
      hub: { port: PORTS.hub },
      logging: { port: PORTS.logging },
      ui: { enabled: false },
    },
  };
  const configPath = CONFIG_PATH;
  writeFileSync(configPath, JSON.stringify(config));
  emulator = spawn('firebase', ['emulators:start', '--config', configPath, '--project', PROJECT, '--only', 'firestore,functions'], {
    cwd: MOBILE,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  emulator.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
  emulator.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
  await waitFor('the emulators to be ready', () => { return output.includes('All emulators ready'); }, 120_000);
  await waitFor('the Function to be loaded', () => { return output.includes(`${FUNCTION_ID}]: firestore function initialized`); }, 30_000);
}

async function stopEmulators(): Promise<void> {
  const child = emulator;
  if (!child || child.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => { child.once('exit', () => { resolve(); }); });
  child.kill('SIGINT');
  await Promise.race([exited, sleep(30_000)]);
}

function request(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { status: 'requested', requestedAt: Date.now(), platform: 'ios', appVersion: '1.0.10', cancelledAt: null, processedAt: null, ...overrides };
}

async function main(): Promise<void> {
  console.log('Building the Functions...');
  execFileSync('npm', ['--prefix', path.join(MOBILE, 'functions'), 'run', 'build'], { stdio: 'ignore' });

  try {
    console.log('Starting the emulators (Firestore :%d, Functions :%d)...', PORTS.firestore, PORTS.functions);
    await startEmulators();

    // Written by the Admin SDK, which skips the rules (the rules have their own test); only the trigger is under test.
    process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${PORTS.firestore}`;
    const db = getFirestore(initializeApp({ projectId: PROJECT }));
    const requests = db.collection('accountDeletionRequests');

    /** Runs one write and waits for the Function to have run for it (it runs on every write to the document). */
    async function write(action: () => Promise<unknown>): Promise<void> {
      const before = finishedRuns();
      await action();
      await waitFor('the Function to run', () => { return finishedRuns() > before; }, 30_000);
    }

    const uid = `deletion-alert-test-${Date.now()}`;
    const other = `${uid}-other`;
    const ref = requests.doc(uid);

    await write(() => { return ref.set(request({ requestedAt: 1_765_700_000_000 })); });
    check('a new request writes one marker line', linesFor(uid).length === 1, `${linesFor(uid).length}`);
    const first = linesFor(uid)[0] ?? {};
    check('the line has the uid, platform, appVersion and requestedAt', first.uid === uid && first.platform === 'ios' && first.appVersion === '1.0.10' && first.requestedAt === 1_765_700_000_000, JSON.stringify(first));
    check('the line is a warning', first.severity === 'WARNING');
    check('the line holds only those fields (no email or name)', Object.keys(first).sort().join() === 'appVersion,message,platform,requestedAt,severity,uid', Object.keys(first).sort().join());

    await write(() => { return ref.update({ appVersion: '1.0.11' }); });
    check('an edit that leaves it requested adds no line', linesFor(uid).length === 1, `${linesFor(uid).length}`);

    await write(() => { return ref.update({ status: 'cancelled', cancelledAt: Date.now() }); });
    check('cancelling adds no line', linesFor(uid).length === 1, `${linesFor(uid).length}`);

    await write(() => { return ref.update({ status: 'requested', requestedAt: 1_765_800_000_000, cancelledAt: null, appVersion: '1.0.11', platform: 'android' }); });
    check('a re-request after a cancel writes a second line', linesFor(uid).length === 2, `${linesFor(uid).length}`);
    const second = linesFor(uid)[1] ?? {};
    check('the second line carries the new request', second.requestedAt === 1_765_800_000_000 && second.platform === 'android' && second.appVersion === '1.0.11', JSON.stringify(second));

    await write(() => { return ref.update({ status: 'processing', processedAt: Date.now() }); });
    await write(() => { return ref.update({ status: 'deleted', processedAt: Date.now() }); });
    check('the script starting and finishing (processing, deleted) adds no line', linesFor(uid).length === 2, `${linesFor(uid).length}`);

    await write(() => { return requests.doc(other).set(request({ status: 'cancelled', cancelledAt: Date.now() })); });
    check('a document created as cancelled writes no line', linesFor(other).length === 0, `${linesFor(other).length}`);

    check('exactly two marker lines in total', markerLines().length === 2, `${markerLines().length}`);
  } finally {
    await stopEmulators();
    rmSync(CONFIG_PATH, { force: true });
  }

  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(error);
  await stopEmulators();
  rmSync(CONFIG_PATH, { force: true });
  process.exit(1);
});
