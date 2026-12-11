const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers');
const settings = require('../src/server/settings');

test('English is the default language', () => {
  assert.equal(settings.get('language'), 'en');
});

test('the ListenBrainz session is stored but never exposed to the interface', () => {
  settings.update({ listenbrainzCookie: 'secret-value', listenbrainzUser: ' someone ' });
  const pub = settings.publicSettings();
  assert.equal(pub.listenbrainzCookie, undefined);
  assert.equal(pub.hasListenbrainzCookie, true);
  assert.equal(pub.listenbrainzUser, 'someone');
  assert.equal(settings.get('listenbrainzCookie'), 'secret-value');
});

test('unknown settings are ignored', () => {
  settings.update({ evil: 'x' });
  assert.equal(settings.publicSettings().evil, undefined);
});
