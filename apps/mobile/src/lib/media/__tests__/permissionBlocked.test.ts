import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isPermissionBlocked } from '../permissionBlocked';

describe('iOS', () => {
  it('never asked ("not-determined"): ask, not Settings', () => {
    assert.equal(isPermissionBlocked({ platform: 'ios', status: 'not-determined', requested: false }), false);
  });
  it('asked and refused ("denied"): Settings, even on a fresh launch', () => {
    assert.equal(isPermissionBlocked({ platform: 'ios', status: 'denied', requested: true }), true);
    assert.equal(isPermissionBlocked({ platform: 'ios', status: 'denied', requested: false }), true);
  });
  it('restricted: Settings', () => {
    assert.equal(isPermissionBlocked({ platform: 'ios', status: 'restricted', requested: false }), true);
  });
  it('granted: not blocked', () => {
    assert.equal(isPermissionBlocked({ platform: 'ios', status: 'granted', requested: true }), false);
  });
});

describe('Android', () => {
  it('never asked (reported as "denied"): ask first, no Settings', () => {
    assert.equal(isPermissionBlocked({ platform: 'android', status: 'denied', requested: false }), false);
  });
  it('asked and refused once (system would still ask: "not-determined"): ask again', () => {
    assert.equal(isPermissionBlocked({ platform: 'android', status: 'not-determined', requested: true }), false);
  });
  it('asked and refused for good ("denied" after a request): Settings', () => {
    assert.equal(isPermissionBlocked({ platform: 'android', status: 'denied', requested: true }), true);
  });
  it('granted: not blocked', () => {
    assert.equal(isPermissionBlocked({ platform: 'android', status: 'granted', requested: true }), false);
    assert.equal(isPermissionBlocked({ platform: 'android', status: 'granted', requested: false }), false);
  });
});
