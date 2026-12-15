// Proves the debugProfiles rules (firestore.rules) against the Firestore emulator with user tokens:
// only the admin lists and writes; a person with a verified email may read only their own entry.
// `npm run test:rules` (runs inside `firebase emulators:exec`, which sets the host variables), or
// `npm run test:rules:debug-profiles` with `FIRESTORE_EMULATOR_HOST` set and the emulator running, or inside
// `firebase emulators:exec --only firestore`. Pass `base` to check the expectations of the rules before
// debugProfiles existed (everything denied). Prints one row per case; exits nonzero on any mismatch.
// Writes only to the emulator (it refuses to run without FIRESTORE_EMULATOR_HOST). Re-runnable against an emulator
// that keeps its data: it deletes what its create cases make before it starts.
const PROJECT = process.env.GCLOUD_PROJECT || 'angelia-020726';
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) {
  console.error('FIRESTORE_EMULATOR_HOST is not set: this test only runs against the emulator.');
  process.exit(2);
}
const BASE = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const MODE = process.argv[2] || 'new';

function b64(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

/** An unsigned ID token, which the emulator accepts. */
function token(uid, email, verified, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    iat: now,
    exp: now + 3600,
    auth_time: now,
    sub: uid,
    user_id: uid,
    email,
    email_verified: verified,
    firebase: { sign_in_provider: 'password', identities: { email: [email] } },
    ...extra,
  })}.`;
}

const USERS = {
  admin: token('admin-uid', 'nova@moondreams.dev', true),
  adminUnverified: token('admin-uid-2', 'nova@moondreams.dev', false),
  adminClaim: token('claim-uid', 'helper@angelia.test', true, { admin: true }),
  listed: token('sam-uid', 'sam@angelia.test', true),
  listedMixedCase: token('sam-uid', 'Sam@Angelia.Test', true),
  listedUnverified: token('sam-uid', 'sam@angelia.test', false),
  other: token('alex-uid', 'alex@angelia.test', true),
  signedOut: null,
};

async function call(user, method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (user) headers.Authorization = `Bearer ${user}`;
  const res = await fetch(`${BASE}/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return res.status;
}

function profile(email, addedBy, extra = {}) {
  return {
    fields: {
      email: { stringValue: email },
      addedAt: { integerValue: '1765792800000' },
      addedBy: { stringValue: addedBy },
      ...extra,
    },
  };
}

const doc = (id) => `debugProfiles/${encodeURIComponent(id)}`;
const create = (id) => `${doc(id)}?currentDocument.exists=false`;

// [name, user, method, path, body, expected under new rules, expected under base rules]
const ALLOW = 200;
const DENY = 403;
const CASES = [
  ['listed person reads own entry', 'listed', 'GET', doc('sam@angelia.test'), null, ALLOW, DENY],
  ['listed person, mixed-case token email, reads own entry', 'listedMixedCase', 'GET', doc('sam@angelia.test'), null, ALLOW, DENY],
  ['listed person with unverified email reads own entry', 'listedUnverified', 'GET', doc('sam@angelia.test'), null, DENY, DENY],
  ['other person reads someone else’s entry', 'other', 'GET', doc('sam@angelia.test'), null, DENY, DENY],
  ['other person reads own (missing) entry: allowed, not found', 'other', 'GET', doc('alex@angelia.test'), null, 404, DENY],
  ['signed out reads an entry', 'signedOut', 'GET', doc('sam@angelia.test'), null, DENY, DENY],
  ['non-admin lists the collection', 'listed', 'GET', 'debugProfiles', null, DENY, DENY],
  ['admin lists the collection', 'admin', 'GET', 'debugProfiles', null, ALLOW, DENY],
  ['admin-claim account lists the collection', 'adminClaim', 'GET', 'debugProfiles', null, ALLOW, DENY],
  ['admin email unverified lists the collection', 'adminUnverified', 'GET', 'debugProfiles', null, DENY, DENY],
  ['admin reads any entry', 'admin', 'GET', doc('jamie@angelia.test'), null, ALLOW, DENY],
  ['admin adds an email', 'admin', 'PATCH', create('new@angelia.test'), profile('new@angelia.test', 'admin-uid'), ALLOW, DENY],
  ['admin adds with email field not matching the id', 'admin', 'PATCH', create('x@angelia.test'), profile('y@angelia.test', 'admin-uid'), DENY, DENY],
  ['admin adds an uppercase id', 'admin', 'PATCH', create('Upper@angelia.test'), profile('Upper@angelia.test', 'admin-uid'), DENY, DENY],
  ['admin adds with an extra field', 'admin', 'PATCH', create('extra@angelia.test'), profile('extra@angelia.test', 'admin-uid', { role: { stringValue: 'x' } }), DENY, DENY],
  ['admin adds claiming another addedBy', 'admin', 'PATCH', create('by@angelia.test'), profile('by@angelia.test', 'someone-else'), DENY, DENY],
  ['admin adds with a string addedAt', 'admin', 'PATCH', create('when@angelia.test'), profile('when@angelia.test', 'admin-uid', { addedAt: { stringValue: 'now' } }), DENY, DENY],
  ['admin-claim account adds an email', 'adminClaim', 'PATCH', create('claim@angelia.test'), profile('claim@angelia.test', 'claim-uid'), ALLOW, DENY],
  ['unverified admin email adds an email', 'adminUnverified', 'PATCH', create('nope@angelia.test'), profile('nope@angelia.test', 'admin-uid-2'), DENY, DENY],
  ['person adds themselves', 'other', 'PATCH', create('alex@angelia.test'), profile('alex@angelia.test', 'alex-uid'), DENY, DENY],
  ['listed person rewrites own entry', 'listed', 'PATCH', doc('sam@angelia.test'), profile('sam@angelia.test', 'sam-uid'), DENY, DENY],
  ['listed person deletes own entry', 'listed', 'DELETE', doc('sam@angelia.test'), null, DENY, DENY],
  ['signed out adds an email', 'signedOut', 'PATCH', create('anon@angelia.test'), profile('anon@angelia.test', 'x'), DENY, DENY],
  ['admin removes an email', 'admin', 'DELETE', doc('jamie@angelia.test'), null, ALLOW, DENY],
];

// Start from a known state as the emulator owner (bypasses rules), so the script can run again against an
// emulator that keeps its data: remove every document a create case could have left behind, then seed.
const CREATE_SUFFIX = '?currentDocument.exists=false';
for (const [, , , path] of CASES) {
  if (path.endsWith(CREATE_SUFFIX)) await call('owner', 'DELETE', path.slice(0, -CREATE_SUFFIX.length));
}
await call('owner', 'PATCH', doc('sam@angelia.test'), profile('sam@angelia.test', 'admin-uid'));
await call('owner', 'PATCH', doc('jamie@angelia.test'), profile('jamie@angelia.test', 'admin-uid'));

let failures = 0;
for (const [name, user, method, path, body, expectNew, expectBase] of CASES) {
  const expected = MODE === 'base' ? expectBase : expectNew;
  const status = await call(USERS[user], method, path, body);
  const ok = status === expected;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${user} ${method} | expected ${expected} | got ${status}`);
}
console.log(`${MODE} rules: ${CASES.length - failures}/${CASES.length} as expected`);
process.exit(failures === 0 ? 0 : 1);
