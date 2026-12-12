const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR, kvGet, snapshot, reset } = require('./helpers');
const settings = require('../src/server/settings');

test.beforeEach(reset);
const SESSION = 'session=a-very-secret-value';
// Stands for the encryption of Windows
const vault = {
  encrypt: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 90)),
  decrypt: (b) => Buffer.from([...b].map((x) => x ^ 90)).toString(),
};
const has = (file) => fs.readFileSync(file).includes('a-very-secret');

test('an old plain session is encrypted and wiped from the database and its automatic copies', () => {
  settings.set('listenbrainzCookie', SESSION);
  const old = path.join(DATA_DIR, 'sonar-before-rebuild-1.db');
  db.prepare('VACUUM INTO ?').run(old);
  assert.ok(has(old));
  settings.useVault(vault);
  assert.equal(settings.get('listenbrainzCookie'), SESSION);
  assert.match(kvGet('setting:listenbrainzCookie'), /^enc:/);
  for (const f of fs.readdirSync(DATA_DIR).filter((x) => x.includes('.db'))) assert.ok(!has(path.join(DATA_DIR, f)), f);
  assert.equal(settings.publicSettings().listenbrainzCookie, undefined);
  assert.equal(settings.publicSettings().hasListenbrainzCookie, true);
});

test('a backup carries no session and can replace an existing file', () => {
  settings.set('listenbrainzCookie', SESSION);
  settings.set('listenbrainzUser', 'someone');
  const file = path.join(DATA_DIR, 'copy.db');
  snapshot(file);
  snapshot(file); // again over the same file
  const { DatabaseSync } = require('node:sqlite');
  const copy = new DatabaseSync(file);
  assert.equal(copy.prepare("SELECT count(*) n FROM kv WHERE key = 'setting:listenbrainzCookie'").get().n, 0);
  assert.equal(copy.prepare("SELECT value FROM kv WHERE key = 'setting:listenbrainzUser'").get().value, 'someone');
  copy.close();
  assert.ok(!fs.existsSync(`${file}.tmp`));
});

test('a session from another PC cannot be read and counts as missing', () => {
  db.prepare("INSERT INTO kv(key, value) VALUES ('setting:listenbrainzCookie', 'enc:AAAA')").run();
  settings.useVault({
    ...vault,
    decrypt: () => {
      throw new Error('other account');
    },
  });
  assert.equal(settings.get('listenbrainzCookie'), '');
});
