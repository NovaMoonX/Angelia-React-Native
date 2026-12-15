import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADMIN_EMAIL, canSeeDebugDetails, isAdminAccount, toDebugProfileId } from '../debugProfiles';

describe('toDebugProfileId', () => {
  it('trims and lowercases, as the rules compare against token.email.lower()', () => {
    assert.equal(toDebugProfileId('  Sam@Angelia.Test '), 'sam@angelia.test');
  });
});

describe('isAdminAccount', () => {
  it('is the admin email only when verified', () => {
    assert.equal(isAdminAccount({ email: ADMIN_EMAIL.toUpperCase(), emailVerified: true }), true);
    assert.equal(isAdminAccount({ email: ADMIN_EMAIL, emailVerified: false }), false);
    assert.equal(isAdminAccount({ email: 'alex@angelia.test', emailVerified: true }), false);
    assert.equal(isAdminAccount({ email: null, emailVerified: true }), false);
  });

  it('is any account with the admin claim', () => {
    assert.equal(isAdminAccount({ email: 'alex@angelia.test', emailVerified: false, adminClaim: true }), true);
    assert.equal(isAdminAccount({ email: 'alex@angelia.test', emailVerified: true, adminClaim: 'true' }), false);
  });
});

describe('canSeeDebugDetails', () => {
  it('is development builds, the admin and listed people, nobody else', () => {
    assert.equal(canSeeDebugDetails({ isDevBuild: true, isAdmin: false, isListed: false }), true);
    assert.equal(canSeeDebugDetails({ isDevBuild: false, isAdmin: true, isListed: false }), true);
    assert.equal(canSeeDebugDetails({ isDevBuild: false, isAdmin: false, isListed: true }), true);
    assert.equal(canSeeDebugDetails({ isDevBuild: false, isAdmin: false, isListed: false }), false);
  });

  it("uses the phone's last answer when nobody is signed in, and fails closed when it is unknown", () => {
    const signedOut = { isDevBuild: false, isAdmin: false, isListed: false, signedIn: false };
    assert.equal(canSeeDebugDetails({ ...signedOut, deviceAnswer: true }), true);
    assert.equal(canSeeDebugDetails({ ...signedOut, deviceAnswer: false }), false);
    assert.equal(canSeeDebugDetails(signedOut), false);
  });

  it('ignores the phone answer once someone is signed in: their own answer decides', () => {
    const signedIn = { isDevBuild: false, isAdmin: false, isListed: false, signedIn: true };
    assert.equal(canSeeDebugDetails({ ...signedIn, deviceAnswer: true }), false);
    assert.equal(canSeeDebugDetails({ ...signedIn, isListed: true, deviceAnswer: false }), true);
  });
});
